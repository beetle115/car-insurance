// 設定頁的「測試」按鈕：推一則測試通知到自己開了推播的裝置
import { admin, vapid, push } from "./_shared.js";

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  try {
    const { db, auth } = admin();
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const user = await auth.verifyIdToken(token);
    await vapid(db);
    const subs = await db.collection("pushSubs").where("uid", "==", user.uid).get();
    let sent = 0;
    for (const d of subs.docs) {
      if (await push(d, { title: "車險追蹤：測試推播", body: "收到這則就代表到期提醒會正常推播到這台裝置。", url: "/v2/", tag: "test" })) sent++;
    }
    res.status(200).json(sent ? { sent } : { sent: 0, error: "沒有已開啟推播的裝置" });
  } catch (e) {
    res.status(String(e.code || "").startsWith("auth/") ? 401 : 500).json({ error: e.message });
  }
}
