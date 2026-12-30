// 每天早上（台灣時間 9 點左右）由 Vercel Cron 呼叫：依每筆的提醒設定推播
import { admin, vapid, push, teamsOf, loadAccess, taipeiToday, daysLeft, dueText, compText, compFirst, isPaid, isHome, bizName } from "./_shared.js";

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const authed = !!secret && req.headers.authorization === `Bearer ${secret}`;
  if (secret && !authed) { res.status(401).json({ error: "unauthorized" }); return; }
  try {
    const { db } = admin();
    const today = taipeiToday();
    // 同一天只跑一次（避免重複推播）
    const stateRef = db.doc("secrets/cronState");
    const force = authed && req.query && req.query.force === "1";
    const already = await db.runTransaction(async (tx) => {
      const s = await tx.get(stateRef);
      if (!force && s.exists && s.data().lastRun === today) return true;
      tx.set(stateRef, { lastRun: today, at: new Date() }, { merge: true });
      return false;
    });
    if (already) { res.status(200).json({ skipped: "already ran today", today }); return; }

    await vapid(db);
    const subs = await db.collection("pushSubs").get();
    const access = await loadAccess(db);
    const cache = {};
    const recordsOf = async (team) => {
      if (!cache[team]) cache[team] = (await db.collection("car_insurances").where("team", "==", team).get()).docs.map(d => ({ id: d.id, ...d.data() }));
      return cache[team];
    };
    let sent = 0, items = 0;
    for (const s of subs.docs) {
      const d = s.data();
      const allowed = teamsOf(d.email, access);
      const wanted = (Array.isArray(d.teams) && d.teams.length ? d.teams : allowed).filter(t => allowed.includes(t));
      // 提醒時間：每個人在新版「設定」裡統一設定（userPrefs.defaultRemind），沒設就用前 1 天
      const pref = d.uid ? await db.doc(`userPrefs/${d.uid}`).get().catch(() => null) : null;
      const pl = pref && pref.exists ? pref.data().defaultRemind : null;
      const remind = Array.isArray(pl) && pl.length ? pl : [1];
      const hits = [];
      for (const t of wanted) {
        for (const r of await recordsOf(t)) {
          if (r.deletedAt) continue;
          // 強制險先到期：任意險繳過了也照樣提醒
          const cf = compFirst(r, today);
          if (isPaid(r, today) && cf === null) continue;
          const n = daysLeft(r, today);
          if (n !== null && remind.includes(n)) hits.push({ r, n, comp: cf !== null && cf === n });
        }
      }
      if (!hits.length) continue;
      hits.sort((a, b) => a.n - b.n);
      items += hits.length;
      let payload;
      if (hits.length === 1) {
        const { r, n } = hits[0];
        const fee = Number(r.fee || r.premium || 0);
        payload = { title: `${bizName(r) || (isHome(r) ? "家庭責任險" : "")}${hits[0].comp ? compText(n) : dueText(n)}：${r.clientName || ""} ${r.plateNumber || ""}`, body: `${r.company || ""}${fee ? ` · NT$${fee.toLocaleString()}` : ""} · 點開傳續保通知`, url: `/v2/?r=${r.id}`, tag: "due-" + today };
      } else {
        const names = hits.slice(0, 3).map(h => `${h.r.clientName || h.r.plateNumber}（${bizName(h.r) || (isHome(h.r) ? "家庭責任險" : "")}${h.comp ? compText(h.n) : dueText(h.n)}）`).join("、");
        payload = { title: `今天有 ${hits.length} 件${hits.some(h => isHome(h.r) || bizName(h.r)) ? "保單" : "車險"}要提醒`, body: names + (hits.length > 3 ? ` 等 ${hits.length} 件` : "") + " · 點開看清單", url: "/v2/", tag: "due-" + today };
      }
      if (await push(s, payload)) sent++;
    }
    res.status(200).json({ today, devices: subs.size, sent, items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
