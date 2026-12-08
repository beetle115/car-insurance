// 後台共用：Firebase Admin、推播金鑰、到期計算（與前端 v2/lib.js 同規則）
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { generateVAPIDKeys, setVapidDetails, sendNotification } from "web-push";

export const OWNER = "beetle115.chen@gmail.com";
// 與 Firestore 規則一致：每個帳號可以看的客戶群（老闆全部）
export const TEAM_MEMBERS = {
  beetle: ["as41877056@gmail.com"],
  hoang: ["thuhangnguyen205@gmail.com"],
  jimmy: ["jimmy7290@gmail.com"],
  p0911: ["t0911688187@gmail.com"],
  angel: ["angel21535@gmail.com"],
  yiqi: ["lawbigma@gmail.com", "as41877056@gmail.com"]
};
export function teamsOf(email) {
  if (email === OWNER) return Object.keys(TEAM_MEMBERS);
  return Object.keys(TEAM_MEMBERS).filter(t => TEAM_MEMBERS[t].includes(email));
}

export function admin() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 環境變數還沒設定");
  if (!getApps().length) {
    const txt = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    initializeApp({ credential: cert(JSON.parse(txt)) });
  }
  return { db: getFirestore(), auth: getAuth(), FieldValue };
}

// VAPID 金鑰：第一次用時自動產生，存在 secrets/vapid（前端規則讀不到）
export async function vapid(db) {
  const ref = db.doc("secrets/vapid");
  let snap = await ref.get();
  if (!snap.exists) {
    const k = generateVAPIDKeys();
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) tx.set(ref, { publicKey: k.publicKey, privateKey: k.privateKey, createdAt: new Date() });
    });
    snap = await ref.get();
  }
  const v = snap.data();
  setVapidDetails("mailto:" + OWNER, v.publicKey, v.privateKey);
  return v;
}

// 送一則推播；裝置已失效（404/410）就把訂閱移掉
export async function push(docSnap, payload) {
  try {
    await sendNotification(docSnap.data().sub, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
    return true;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) await docSnap.ref.delete().catch(() => {});
    return false;
  }
}

// ---- 日期（台灣時間）----
const pad2 = (n) => String(n).padStart(2, "0");
export function taipeiToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
function addYears(iso, n) { const [y, m, d] = iso.split("-").map(Number); return `${y + n}-${pad2(m)}-${pad2(m === 2 && d === 29 ? 28 : d)}`; }
function days(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
export function dueDate(r) {
  const s = r.startDate || r.expiryDate || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  if (r.expiryDate && r.startDate && r.expiryDate > r.startDate) return r.expiryDate;
  return addYears(s, 1);
}
export function daysLeft(r, today) { const d = dueDate(r); return d ? days(today, d) : null; }
export function remindOf(r) { return Array.isArray(r.remind) && r.remind.length ? r.remind : [1]; }
export function dueText(n) { return n === 0 ? "今天到期" : n === 1 ? "明天到期" : n < 0 ? `已過期 ${-n} 天` : `${n} 天後到期`; }
