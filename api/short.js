// 建立繳費短網址：POST { recordId, url } → { code }，網址為 /p/{code}
// 只有能看這位客戶的人可以建立；同一筆客戶同一個網址會重用同一個短碼。
import { randomBytes } from "node:crypto";
import { admin, verifyUser, teamsOf, loadAccess } from "./_shared.js";

const ABC = "23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
function newCode(n = 5) { return Array.from(randomBytes(n), b => ABC[b % ABC.length]).join(""); }

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  try {
    const { db, FieldValue } = admin();
    const user = await verifyUser(String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const recordId = String(body.recordId || ""), url = String(body.url || "");
    if (!recordId || !/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2000) { res.status(400).json({ error: "網址格式不對" }); return; }
    const rec = await db.collection("car_insurances").doc(recordId).get();
    if (!rec.exists || !teamsOf(user.email, await loadAccess(db)).includes(rec.data().team)) { res.status(403).json({ error: "沒有權限" }); return; }
    const col = db.collection("shortLinks");
    const old = await col.where("recordId", "==", recordId).where("url", "==", url).limit(1).get();
    if (!old.empty) { res.status(200).json({ code: old.docs[0].id }); return; }
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      try {
        await col.doc(code).create({ url, recordId, team: rec.data().team, createdBy: user.email, createdAt: FieldValue.serverTimestamp(), clicks: 0 });
        res.status(200).json({ code }); return;
      } catch (e) { if (e.code !== 6) throw e; } // 6 = ALREADY_EXISTS，換一個
    }
    throw new Error("短碼產生失敗，請再試一次");
  } catch (e) {
    res.status(String(e.code || "").startsWith("auth/") ? 401 : 500).json({ error: e.message });
  }
}
