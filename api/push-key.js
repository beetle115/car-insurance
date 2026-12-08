// 前端開啟推播時，取得推播用的公開金鑰
import { admin, vapid } from "./_shared.js";

export default async function handler(req, res) {
  try {
    const { db } = admin();
    const v = await vapid(db);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ publicKey: v.publicKey });
  } catch (e) {
    res.status(503).json({ error: e.message });
  }
}
