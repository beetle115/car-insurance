// 後台共用：Firebase Admin、推播金鑰、起保日計算（與前端 v2/lib.js 同規則）
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { generateVAPIDKeys, setVapidDetails, sendNotification } from "web-push";

export const OWNER = "beetle115.chen@gmail.com";
// 與 Firestore 規則一致：每個帳號可以看的客戶群（老闆全部）
export const TEAM_MEMBERS = {
  beetle: ["as41877056@gmail.com"],
  hoang: ["thuhangnguyen205@gmail.com"],
  jimmy: ["jimmy7290@gmail.com"],
  p0911: ["t0911688187@gmail.com"],
  angel: ["angel21535@gmail.com"],
  yiqi: ["lawbigma@gmail.com", "as41877056@gmail.com"],
  diao: ["briskly0405@gmail.com", "iso900235@gmail.com"],
  kairou: ["rouuu12@gmail.com"],
  qiuqiu: ["jerry19950407@gmail.com"],
  yumin: ["kitty24272003@gmail.com"],
  yishao: ["yishaohuang@gmail.com"],
  rouyu: ["iam941349@gmail.com"]
};
// 夥伴名單以 Firestore config/access 為準（老闆在新版「設定 › 夥伴帳號」維護）；還沒建名單時用上面的內建值
export async function loadAccess(db) {
  try { const d = await db.doc("config/access").get(); return d.exists ? d.data() : null; } catch (e) { return null; }
}
export function teamsOf(email, access) {
  const e = String(email || "").toLowerCase();
  if (access && access.teams) {
    if (e === OWNER) return Object.keys(access.teams);
    return ((access.members || {})[e] || []).filter(t => access.teams[t] && access.teams[t].active !== false);
  }
  if (e === OWNER) return Object.keys(TEAM_MEMBERS);
  return Object.keys(TEAM_MEMBERS).filter(t => TEAM_MEMBERS[t].includes(e));
}

export function admin() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 環境變數還沒設定");
  if (!getApps().length) {
    const txt = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    initializeApp({ credential: cert(JSON.parse(txt)) });
  }
  return { db: getFirestore(), FieldValue };
}

// 驗證前端送來的 Firebase 登入憑證。
// 不用 firebase-admin/auth：它依賴的 jwks-rsa 會 require() ESM 版的 jose，在 Vercel 上整個函式載入就崩潰。
// 改用 Identity Toolkit 查詢（Google 會驗證憑證簽章與期限）。網頁版 API key 本來就是公開的。
const WEB_API_KEY = "AIzaSyDSY6f7x1OojDowvM8mXhYofJtLBI0NiIM";
export async function verifyUser(idToken) {
  if (!idToken) { const e = new Error("沒有登入憑證"); e.code = "auth/missing"; throw e; }
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken })
  });
  const j = await r.json().catch(() => ({}));
  const u = j.users && j.users[0];
  if (!r.ok || !u) { const e = new Error("登入憑證無效或已過期，請重新登入"); e.code = "auth/invalid"; throw e; }
  return { uid: u.localId, email: u.email || "" };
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
function days(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
// 倒數以起保日為準
export function dueDate(r) {
  const s = r.startDate || r.expiryDate || "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}
function addYear(iso) { const [y, m, d] = iso.split("-").map(Number); return `${y + 1}-${String(m).padStart(2, "0")}-${String(m === 2 && d === 29 ? 28 : d).padStart(2, "0")}`; }
// 繳費後起保日自動 +1 年（paidFor = 上一期起保日）；離新一期 60 天內恢復提醒
export function isPaid(r, today) {
  const d = dueDate(r); if (!d || !r.paidFor) return false;
  if (r.paidFor === d) return true;
  return (addYear(r.paidFor) === d || r.paidTo === d) && days(today || taipeiToday(), d) > 60;
}
// 強制險比任意險先到期（例如在外面保兩年）：30 天內開始算，過期超過 30 天不再提醒
export function compFirst(r, today) {
  const c = r.compulsoryTo, d = dueDate(r);
  if (!c || !d || c >= d) return null;
  const n = days(today, c);
  return n <= 30 && n >= -30 ? n : null;
}
export function daysLeft(r, today) {
  const d = dueDate(r); if (!d) return null;
  const n = days(today, d), c = compFirst(r, today);
  return c !== null && c < n ? c : n;
}
// 家庭責任險（掛在車牌下、自己一張單）
// 團險・其他（沒有車牌，用公司名稱）：與 v2/lib.js BIZ_KINDS 同一份
const BIZ_KINDS = { group: "團險", fire: "火險", liability: "公共責任險", misc: "保單" };
export function bizName(r) { return (r && BIZ_KINDS[r.policyKind]) || ""; }
export function isHome(r) { return !!r && r.policyKind === "home"; }
export function remindOf(r) { return Array.isArray(r.remind) && r.remind.length ? r.remind : [1]; }
export function compText(n) { return n === 0 ? "強制險今天到期" : n < 0 ? `強制險已過期 ${-n} 天` : `強制險 ${n} 天後到期`; }
export function dueText(n) { return n === 0 ? "今天起保" : n === 1 ? "明天起保" : n < 0 ? `已過起保日 ${-n} 天` : `${n} 天後起保`; }
