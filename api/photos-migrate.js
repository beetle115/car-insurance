// 一次性：把客戶資料裡內嵌的保單照片搬到 recordPhotos/{id}，客戶資料只留 photoCount。
// 只有老闆能執行。每筆搬之前先把整筆原始資料備份到 photoBackup/{id}（前端規則讀不到，只有後台看得到）。
// 分批處理：前端帶 after（上一批最後一筆的 id）重複呼叫，直到 done。
import { admin, verifyUser, OWNER } from "./_shared.js";
import { FieldPath } from "firebase-admin/firestore";

const BATCH = 8;

function inline(d) { return Array.isArray(d.photos) ? d.photos : (d.photo ? [d.photo] : null); }
const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  try {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const user = await verifyUser(token);
    if (user.email !== OWNER) { res.status(403).json({ error: "只有老闆能執行" }); return; }
    const { db, FieldValue } = admin();
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const col = db.collection("car_insurances");

    // 先只拿 id（不下載照片），再一筆一筆讀完整資料
    let q = col.orderBy(FieldPath.documentId()).select().limit(BATCH);
    if (body.after) q = q.startAfter(String(body.after));
    const ids = (await q.get()).docs.map(d => d.id);

    const out = { checked: 0, moved: 0, photos: 0, tagged: 0, errors: [] };
    for (const id of ids) {
      out.checked++;
      try {
        const ref = col.doc(id);
        const snap = await ref.get();
        if (!snap.exists) continue;
        const d = snap.data();
        const team = d.team || "beetle";
        const list = inline(d);
        if (!list) {
          if (!d.team) { await ref.update({ team: "beetle" }, { lastUpdateTime: snap.updateTime }); out.tagged++; }
          continue;
        }
        // 1) 備份整筆原始資料
        await db.collection("photoBackup").doc(id).set({ ...d, _backupAt: FieldValue.serverTimestamp() });
        // 2) 照片寫到新位置，讀回來確認一模一樣
        const pref = db.collection("recordPhotos").doc(id);
        if (list.length) {
          await pref.set({ team, photos: list, updatedAt: FieldValue.serverTimestamp() });
          const back = await pref.get();
          if (!back.exists || !same(back.data().photos, list)) throw new Error("照片寫入後核對不符，這筆沒有動");
        }
        // 3) 客戶資料拿掉內嵌照片（期間有人改過這筆就不動，下次再搬）
        await ref.update({ photoCount: list.length, photos: FieldValue.delete(), photo: FieldValue.delete(), ...(d.team ? {} : { team }) }, { lastUpdateTime: snap.updateTime });
        out.moved++; out.photos += list.length;
      } catch (e) {
        out.errors.push({ id, error: e.message });
      }
    }
    res.status(200).json({ ...out, next: ids.length === BATCH ? ids[ids.length - 1] : null, done: ids.length < BATCH });
  } catch (e) {
    res.status(String(e.code || "").startsWith("auth/") ? 401 : 500).json({ error: e.message });
  }
}
