// 系統更新說明影片：每個人進系統只播一次（這台裝置記住＋userPrefs.newsSeen 跨裝置）
// 第一次自動播放、不能快轉、播完才出現「我知道了」；中途關掉網頁，下次進來會再播。
// 新的使用者先看首次導覽（tourDone），之後的下一次登入才會看到。
// 換下一支更新影片：覆蓋 /v2/news.mp4＋news-cover.jpg，改 NEWS_ID 和 ITEMS，index.html 的 ?v 加一。
(function () {
  const NEWS_ID = "2026-12-15";
  const VIDEO = "/v2/news.mp4?v=" + NEWS_ID, POSTER = "/v2/news-cover.jpg?v=" + NEWS_ID;
  const ITEMS = [
    ["按「繳費」後，任意險、強制險都一起往後一年", "以前強制險要跟任意險同一天到期才會一起換，現在都會換（強制險還沒到期的不動）。"],
    ["「刪除」改名為「不續保」", "放入時可以填原因：點常用原因，或選「其他」自己打，打過的下次會變成標籤（長按可刪）。"],
    ["不續保保留 365 天，顯示倒數", "到「設定 › 不續保」查看：最新放入的在最上面，直接看到原因和還剩幾天，剩 30 天內變紅色。點一下可以看完整內容，隨時可以救回。"],
    ["一鍵通知可以存成自己的樣式", "改完通知文字按「儲存」，以後都照這個內容通知，姓名、車牌、公司、日期、保費自動代入。每個人各存各的，可到「設定 › 通知樣式」改回原本的。"],
  ];
  const css = `
  .nw-wel{position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,.85);display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom))}
  .nw-card{background:#fff;color:#0f172a;border-radius:22px;padding:16px;width:100%;max-width:440px;text-align:center;max-height:100%;overflow:auto;overscroll-behavior:contain}
  .nw-t{font-size:19px;font-weight:900} .nw-s{color:#475569;font-size:13.5px;margin-top:4px}
  .nw-vbox{position:relative;margin:12px auto;width:fit-content;max-width:100%}
  .nw-card video{display:block;height:min(68vh,620px);max-width:100%;aspect-ratio:9/16;border-radius:14px;background:#F7F3EE;object-fit:contain}
  .nw-sound{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);border:0;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;font-weight:800;font-size:16px;padding:12px 20px;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.3);animation:nwpulse 1.4s ease-in-out infinite}
  @keyframes nwpulse{50%{transform:translateX(-50%) scale(1.06)}}
  .nw-bigplay{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px;border-radius:50%;border:0;background:rgba(232,113,74,.95);color:#fff;font-size:30px}
  .nw-prog{position:absolute;left:10px;right:10px;bottom:8px;height:4px;border-radius:2px;background:rgba(15,23,42,.15);overflow:hidden}
  .nw-prog i{display:block;height:100%;width:0;background:#E8714A}
  .nw-wait{color:#64748b;font-size:14px;padding:6px 0 2px}
  .nw-btn{width:100%;height:46px;border-radius:12px;border:0;background:#4f46e5;color:#fff;font-weight:800;font-size:16px}
  .nw-more{background:none;border:0;color:#4f46e5;font-size:14px;padding:10px 6px 2px;text-decoration:underline}
  .nw-list{margin:8px 0 0;padding-left:22px;text-align:left;display:flex;flex-direction:column;gap:10px;font-size:14px;line-height:1.6}
  .nw-list b{display:block;color:#0f172a} .nw-list span{color:#475569;font-size:13px}`;
  let styled = false;
  function style() { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }
  const uid = () => (S.user && S.user.uid) || "";
  const key = () => `CAR_NEWS_${NEWS_ID}_${uid()}`;
  async function markSeen() {
    try { localStorage.setItem(key(), "1"); } catch (e) {}
    try { await db.collection("userPrefs").doc(uid()).set({ newsSeen: NEWS_ID, newsSeenAt: FV.serverTimestamp() }, { merge: true }); } catch (e) {}
  }

  // 第一次（forced）：沒有控制列、不能快轉、播完才出現按鈕。選單重看：有控制列、按鈕直接出現。
  // 有聲自動播放被擋（iPhone）就先靜音播＋「點一下開聲音」；連靜音都不讓播（省電模式）就顯示大播放鍵。
  function show(fromMenu) {
    style(); document.querySelectorAll(".nw-wel").forEach(e => e.remove());
    const forced = !fromMenu;
    const w = document.createElement("div"); w.className = "nw-wel";
    w.innerHTML = `<div class="nw-card"><div class="nw-t">系統更新了 🎉</div>
      <div class="nw-s">${NEWS_ID.replace(/-/g, "/")} 更新，花 45 秒看一下改了什麼</div>
      <div class="nw-vbox"><video src="${VIDEO}" poster="${POSTER}" playsinline preload="auto" ${forced ? "" : "controls"}></video>
        <button type="button" class="nw-sound hidden" data-sound>🔊 點一下開聲音</button>
        <button type="button" class="nw-bigplay hidden" data-play aria-label="播放">▶</button>
        ${forced ? '<div class="nw-prog"><i></i></div>' : ""}</div>
      <div class="nw-wait ${forced ? "" : "hidden"}" data-wait>影片播完就可以開始使用</div>
      <div class="${forced ? "hidden" : ""}" data-acts>
        <button type="button" class="nw-btn" data-ok>${forced ? "看完了，開始使用" : "關閉"}</button>
        <button type="button" class="nw-more" data-more>看文字說明</button>
        <ol class="nw-list hidden">${ITEMS.map(([t, d]) => `<li><b>${escHtml(t)}</b><span>${escHtml(d)}</span></li>`).join("")}</ol></div></div>`;
    document.body.appendChild(w);
    const v = w.querySelector("video"), snd = w.querySelector("[data-sound]"), big = w.querySelector("[data-play]");
    const acts = w.querySelector("[data-acts]"), wait = w.querySelector("[data-wait]"), bar = w.querySelector(".nw-prog i");
    const reveal = () => { acts.classList.remove("hidden"); wait.classList.add("hidden"); };
    let maxT = 0;
    const tryPlay = async () => {
      big.classList.add("hidden");
      v.muted = false;
      try { await v.play(); snd.classList.add("hidden"); return; } catch (e) {}
      v.muted = true;
      try { await v.play(); snd.classList.remove("hidden"); } catch (e) { big.classList.remove("hidden"); }
    };
    snd.addEventListener("click", () => { v.muted = false; snd.classList.add("hidden"); v.play().catch(() => {}); });
    big.addEventListener("click", () => { v.muted = false; v.play().then(() => big.classList.add("hidden")).catch(() => {}); });
    v.addEventListener("click", () => { if (v.muted) snd.click(); else if (v.paused) v.play().catch(() => {}); });
    v.addEventListener("timeupdate", () => {
      if (forced) { if (v.currentTime > maxT + 1.5) v.currentTime = maxT; else maxT = Math.max(maxT, v.currentTime); }   // 不能往後跳
      if (bar && v.duration) bar.style.width = (v.currentTime / v.duration * 100) + "%";
      if (forced && v.duration) wait.textContent = `影片播完就可以開始使用（還有 ${Math.max(0, Math.ceil(v.duration - v.currentTime))} 秒）`;
    });
    v.addEventListener("pause", () => { if (forced && !v.ended) setTimeout(() => { if (v.paused && !v.ended && acts.classList.contains("hidden") && document.body.contains(w)) big.classList.remove("hidden"); }, 300); });
    v.addEventListener("play", () => big.classList.add("hidden"));
    v.addEventListener("ended", () => { snd.classList.add("hidden"); big.classList.add("hidden"); reveal(); });
    v.addEventListener("error", () => { reveal(); w.querySelector(".nw-list").classList.remove("hidden"); w.querySelector("[data-more]").classList.add("hidden"); });   // 影片載不到就改看文字，不要卡住人
    w.querySelector("[data-more]").addEventListener("click", (e) => { w.querySelector(".nw-list").classList.remove("hidden"); e.target.classList.add("hidden"); });
    w.querySelector("[data-ok]").addEventListener("click", () => { v.pause(); w.remove(); if (forced) markSeen(); });
    tryPlay();
  }

  async function maybeShow() {
    try { if (localStorage.getItem(key())) return; } catch (e) {}
    let d = null;
    try { d = await db.collection("userPrefs").doc(uid()).get(); } catch (e) { return; }   // 讀不到就不打擾
    const p = d && d.exists ? d.data() : {};
    if (p.newsSeen && p.newsSeen >= NEWS_ID) { try { localStorage.setItem(key(), "1"); } catch (e) {} return; }
    if (!p.tourDone) return;   // 新的人先走首次導覽
    if (document.querySelector(".tr-wel,.tr-tip,.nw-wel,.modal")) return;
    show(false);
  }
  auth.onAuthStateChanged((u) => {
    if (!u) return;
    let n = 0;
    const wait = setInterval(() => {
      n++;
      const ready = document.querySelector(".rec") || (document.querySelector("#list .empty") && !/載入/.test(document.querySelector("#list .empty").textContent));
      if (ready || n > 40) { clearInterval(wait); if (S.user === u) setTimeout(maybeShow, 600); }
    }, 250);
  });
  window.openNews = () => show(true);
})();
