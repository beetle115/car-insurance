// /p/{code} → 轉到原本的繳費網址，並記錄客戶點開的時間（客戶資料的 payLinkOpenedAt）
import { admin } from "./_shared.js";

export default async function handler(req, res) {
  const code = String(req.query.c || "").replace(/[^0-9A-Za-z]/g, "");
  try {
    const { db, FieldValue } = admin();
    const snap = code ? await db.collection("shortLinks").doc(code).get() : null;
    if (!snap || !snap.exists) { res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send("<p style='font:18px sans-serif;padding:24px'>找不到這個繳費連結，請聯絡您的保險業務員。</p>"); return; }
    const d = snap.data();
    const now = FieldValue.serverTimestamp();
    await Promise.all([
      snap.ref.update({ clicks: FieldValue.increment(1), lastClickAt: now }).catch(() => {}),
      d.recordId ? db.collection("car_insurances").doc(d.recordId).update({ payLinkOpenedAt: now }).catch(() => {}) : null
    ]);
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, d.url);
  } catch (e) {
    res.status(500).send("暫時無法開啟，請稍後再試");
  }
}
