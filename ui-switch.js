// ===== 使用紀錄（2026-12-17 起舊版已關閉，只剩新版）=====
// userPrefs/{uid}: { email, ui: "new", ... }
// usage/{auto}:    { uid, email, ui, kind: "open"|"ai", day, ms?, changed?, at }
(function () {
  const here = "new";
  try { localStorage.setItem("CAR_UI", "new"); } catch (e) {}   // 清掉以前記住的「舊版」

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

  window.UISwitch = { here, logUsage, today };

  firebase.auth().onAuthStateChanged(async (user) => {
    if (!user) return;
    // 以前選過舊版的人，改記成新版（舊版已關閉）
    try {
      const ref = fs().collection("userPrefs").doc(user.uid);
      const d = await ref.get();
      if (!d.exists || d.data().ui !== "new") await ref.set({ email: user.email || "", ui: "new", updatedAt: ts() }, { merge: true });
    } catch (e) {}
    logUsage(user);
  });
})();
