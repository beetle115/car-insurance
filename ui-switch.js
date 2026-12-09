// ===== 新舊版切換＋使用紀錄（新版、舊版都會載入）=====
// userPrefs/{uid}: { email, ui: "new"|"old", defaultRemind:[], updatedAt }
// usage/{auto}:    { uid, email, ui, kind: "open"|"ai", day, ms?, changed?, at }
// uiFeedback/{auto}: { uid, email, from, to, reasons:[], note, at }
// config/ui:       { trial: true/false（舊版是否顯示「試用新版」）, default: "old"|"new"（沒設定＝新版） }
(function () {
  const KEY = "CAR_UI";
  const isV2 = location.pathname.startsWith("/v2");
  const here = isV2 ? "new" : "old";
  const params = new URLSearchParams(location.search);
  const stay = params.has("stay");

  function go(ui) {
    try { localStorage.setItem(KEY, ui); } catch (e) {}
    location.replace(ui === "new" ? "/v2/" : "/?stay=1");
  }
  // 1) 先用這台裝置記住的選擇，避免畫面閃一下
  let local = null;
  try { local = localStorage.getItem(KEY); } catch (e) {}
  if (!stay && local && local !== here) { go(local); return; }

  const fs = () => firebase.firestore();
  const ts = () => firebase.firestore.FieldValue.serverTimestamp();
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  async function logUsage(user, extra) {
    try {
      const k = "CAR_UI_LOG_" + here;
      const last = Number(localStorage.getItem(k) || 0);
      if (!extra && Date.now() - last < 30 * 60 * 1000) return;   // 30 分鐘內重複開啟只算一次
      if (!extra) localStorage.setItem(k, String(Date.now()));
      await fs().collection("usage").add({ uid: user.uid, email: user.email || "", ui: here, kind: "open", day: today(), at: ts(), ...(extra || {}) });
    } catch (e) { /* 規則還沒開放就略過 */ }
  }

  async function savePref(ui, feedback) {
    const user = firebase.auth().currentUser;
    try { localStorage.setItem(KEY, ui); } catch (e) {}
    if (!user) return;
    try { await fs().collection("userPrefs").doc(user.uid).set({ email: user.email || "", ui, updatedAt: ts() }, { merge: true }); } catch (e) {}
    if (feedback) {
      try { await fs().collection("uiFeedback").add({ uid: user.uid, email: user.email || "", from: here, to: ui, reasons: feedback.reasons || [], note: feedback.note || "", at: ts() }); } catch (e) {}
    }
  }

  function showTrialBanner(defNew) {
    if (document.getElementById("uiTrialBanner")) return;
    const bar = document.createElement("div");
    bar.id = "uiTrialBanner";
    bar.style.cssText = "display:flex;align-items:center;gap:10px;background:#4f46e5;color:#fff;border-radius:12px;padding:10px 14px;margin:0 auto 12px;max-width:1240px;font-size:14px;";
    bar.innerHTML = defNew ? '<span style="flex:1">你正在用舊版。新版是預設版本，隨時可以回去。</span>' : '<span style="flex:1">新版上線了：拍照更快、起保日前會推播提醒。隨時可以切回來。</span>';
    const b = document.createElement("button");
    b.type = "button"; b.textContent = defNew ? "回到新版" : "試用新版";
    b.style.cssText = "background:#fff;color:#312e81;border:0;border-radius:10px;padding:8px 14px;font-weight:800;font-size:14px;cursor:pointer;";
    b.addEventListener("click", async () => { b.disabled = true; await savePref("new"); go("new"); });
    bar.appendChild(b);
    const c = document.querySelector(".container") || document.body;
    c.insertBefore(bar, c.firstChild);
  }

  window.UISwitch = { here, savePref, go, logUsage, today };

  firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) return;
    let pref = null, cfg = {};
    try { const d = await fs().collection("userPrefs").doc(user.uid).get(); if (d.exists) pref = d.data().ui || null; } catch (e) {}
    try { const d = await fs().doc("config/ui").get(); if (d.exists) cfg = d.data() || {}; } catch (e) {}
    if (!stay && pref && pref !== here) { go(pref); return; }
    const defNew = cfg.default !== "old";   // 2026-12-09 起預設新版，想用舊版的人可以在新版設定裡切回
    if (!stay && !pref && here === "old" && defNew) { go("new"); return; }
    // 直接打開新版網址、還沒選過的人，就當作選了新版
    if (!pref && here === "new") await savePref("new");
    try { if (pref) localStorage.setItem(KEY, pref); } catch (e) {}
    logUsage(user);
    if (here === "old" && (defNew || cfg.trial || user.email === "beetle115.chen@gmail.com")) showTrialBanner(defNew);
  });
})();
