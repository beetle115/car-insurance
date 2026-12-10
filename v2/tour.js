// ===== 首次登入：歡迎影片＋逐步導覽 =====
// 看過（看完、略過或「以後再說」）就記在 userPrefs/{uid}.tourDone，換手機也不會再跳；選單「使用教學」可隨時重看。
(function () {
  const VIDEO = "/v2/tutorial.mp4", POSTER = "/v2/tutorial-cover.jpg";
  const isMob = () => window.matchMedia("(max-width: 1199px)").matches;  // iPad 也用底部按鈕建檔
  const STEPS = [
    { sel: () => isMob() ? "#mobCameraBtn" : "#aiCameraBtn", title: "① 拍保單建檔", text: "新客戶拍一張保單，名字、車牌、起保日、保費會自己帶出來，看一下沒錯就存檔。繳費單也可以順便拍。" },
    { sel: () => ".utrack", title: "② 今天要做什麼", text: "紅色是過了起保日還沒繳，黃色是 7 天內要起保。點下面的數字可以只看那一類。" },
    { sel: () => ".rec [data-act=\"notice\"]", title: "③ 傳續保通知", text: "按「通知」，保單、繳費條碼、繳費連結都幫你備好，一鍵傳 LINE 給客戶。", empty: "建好客戶之後，每位客戶下面都有「通知」，保單、繳費條碼、繳費連結都幫你備好，一鍵傳 LINE。" },
    { sel: () => ".rec [data-act=\"renew\"]", title: "④ 客戶繳費了", text: "按「繳費」確認，狀態變綠，起保日自己跳到明年。", empty: "客戶繳費後，按客戶下面的「繳費」，狀態變綠，起保日自己跳到明年。" },
    { sel: () => "#settingsBtn", title: "⑤ 選單", text: "在這裡開啟「手機推播」，每天早上 9 點提醒你今天要聯絡誰。教學影片和導覽也可以在這裡重看。" }
  ];
  const css = `
  .tr-hole{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(2,6,23,.72);outline:3px solid #fbbf24;outline-offset:3px;z-index:9998;pointer-events:none;transition:all .25s}
  .tr-block{position:fixed;inset:0;z-index:9997}
  .tr-tip{position:fixed;z-index:9999;background:#fff;color:#0f172a;border-radius:16px;padding:16px 16px 12px;box-shadow:0 20px 40px rgba(0,0,0,.4);width:min(420px,calc(100vw - 32px))}
  .tr-tip b{font-size:17px;display:block;margin-bottom:6px} .tr-tip p{margin:0;font-size:14.5px;line-height:1.6;color:#334155}
  .tr-foot{display:flex;align-items:center;justify-content:space-between;margin-top:12px;gap:8px}
  .tr-dots i{display:inline-block;width:7px;height:7px;border-radius:50%;background:#cbd5e1;margin-right:5px} .tr-dots i.on{background:#4f46e5;width:18px;border-radius:4px}
  .tr-btn{height:38px;padding:0 16px;border-radius:10px;border:0;background:#4f46e5;color:#fff;font-weight:800;font-size:15px}
  .tr-skip{background:none;border:0;color:#64748b;font-size:14px;padding:6px}
  .tr-wel{position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,.8);display:flex;align-items:center;justify-content:center;padding:16px}
  .tr-card{background:#fff;color:#0f172a;border-radius:22px;padding:20px;width:100%;max-width:420px;text-align:center;max-height:calc(100vh - 32px);overflow:auto}
  .tr-vbox{position:relative;margin:14px 0}
  .tr-card video{width:100%;max-height:58vh;border-radius:14px;background:#F7F3EE;display:block}
  .tr-sound{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);border:0;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;font-weight:800;font-size:16px;padding:12px 20px;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.3);animation:trpulse 1.4s ease-in-out infinite}
  @keyframes trpulse{50%{transform:translateX(-50%) scale(1.06)}}
  .tr-bigplay{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px;border-radius:50%;border:0;background:rgba(232,113,74,.95);color:#fff;font-size:30px}
  .tr-prog{position:absolute;left:10px;right:10px;bottom:8px;height:4px;border-radius:2px;background:rgba(15,23,42,.15);overflow:hidden}
  .tr-prog i{display:block;height:100%;width:0;background:#E8714A}
  .tr-wait{color:#64748b;font-size:14px;padding:12px 0 4px}`;
  let styled = false, cur = null;
  function style() { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }
  const uid = () => (S.user && S.user.uid) || "";
  const localKey = () => "CAR_TOUR_DONE_" + uid();
  async function markDone() {
    try { localStorage.setItem(localKey(), "1"); } catch (e) {}
    try { await db.collection("userPrefs").doc(uid()).set({ tourDone: true, tourDoneAt: FV.serverTimestamp() }, { merge: true }); } catch (e) {}
  }
  function clear() { document.querySelectorAll(".tr-hole,.tr-tip,.tr-wel,.tr-block").forEach(e => e.remove()); window.removeEventListener("resize", onResize); cur = null; }
  function onResize() { if (cur !== null) place(cur); }

  // 第一次：自動播放、播完才出現「帶我走一遍」（不能快轉、不能先關）。選單重看：有控制列、按鈕直接出現。
  // iPhone 不允許有聲自動播放時，先靜音播並顯示「點一下開聲音」；連靜音都不讓播（省電模式）就顯示大播放鍵。
  function welcome(fromMenu) {
    style(); clear();
    const w = document.createElement("div"); w.className = "tr-wel";
    w.innerHTML = `<div class="tr-card"><div style="font-size:21px;font-weight:900">${fromMenu ? "使用教學" : "歡迎使用車險追蹤系統 👋"}</div>
      <div style="color:#475569;font-size:14.5px;margin-top:6px">先花 80 秒看一下怎麼用，之後就很順手</div>
      <div class="tr-vbox"><video src="${VIDEO}" poster="${POSTER}" playsinline preload="auto" ${fromMenu ? "controls" : ""}></video>
        <button type="button" class="tr-sound hidden" data-sound>🔊 點一下開聲音</button>
        <button type="button" class="tr-bigplay hidden" data-play aria-label="播放">▶</button>
        ${fromMenu ? "" : '<div class="tr-prog"><i></i></div>'}</div>
      <div class="tr-wait ${fromMenu ? "hidden" : ""}" data-wait>影片播完就可以開始導覽</div>
      <div class="${fromMenu ? "" : "hidden"}" data-acts>
        <button type="button" class="tr-btn" data-go style="width:100%;height:46px;font-size:16px">帶我走一遍</button>
        <div style="display:flex;justify-content:space-between;margin-top:10px"><span></span><button type="button" class="tr-skip" data-later>${fromMenu ? "關閉" : "以後再說"}</button></div></div></div>`;
    document.body.appendChild(w);
    const v = w.querySelector("video"), snd = w.querySelector("[data-sound]"), big = w.querySelector("[data-play]");
    const acts = w.querySelector("[data-acts]"), wait = w.querySelector("[data-wait]"), bar = w.querySelector(".tr-prog i");
    const reveal = (txt) => { acts.classList.remove("hidden"); wait.classList.add("hidden"); if (txt) w.querySelector("[data-go]").textContent = txt; };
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
      if (bar && v.duration) bar.style.width = (v.currentTime / v.duration * 100) + "%";
      if (!fromMenu && v.duration) wait.textContent = `影片播完就可以開始導覽（還有 ${Math.max(0, Math.ceil(v.duration - v.currentTime))} 秒）`;
    });
    v.addEventListener("ended", () => { snd.classList.add("hidden"); reveal("看完了，帶我走一遍"); });
    v.addEventListener("error", () => reveal());   // 影片載不到就不要卡住人
    w.querySelector("[data-go]").addEventListener("click", () => { v.pause(); start(); });
    w.querySelector("[data-later]").addEventListener("click", () => { v.pause(); clear(); markDone(); });
    tryPlay();
  }

  function start() { style(); clear(); window.scrollTo(0, 0); window.addEventListener("resize", onResize); show(0); }
  function show(i) {
    if (i >= STEPS.length) { clear(); markDone(); return; }
    cur = i;
    const el = document.querySelector(STEPS[i].sel());
    if (el) { el.scrollIntoView({ block: "center", behavior: "instant" }); }
    setTimeout(() => place(i), 80);
  }
  function place(i) {
    document.querySelectorAll(".tr-hole,.tr-tip,.tr-block").forEach(e => e.remove());
    const st = STEPS[i], el = document.querySelector(st.sel());
    const r = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
    const blk = document.createElement("div"); blk.className = "tr-block"; document.body.appendChild(blk);
    const h = document.createElement("div"); h.className = "tr-hole";
    if (r) Object.assign(h.style, { left: r.left - 4 + "px", top: r.top - 4 + "px", width: r.width + 8 + "px", height: r.height + 8 + "px" });
    else Object.assign(h.style, { left: "50%", top: "50%", width: "0px", height: "0px", outline: "none" });
    document.body.appendChild(h);
    const last = i === STEPS.length - 1;
    const t = document.createElement("div"); t.className = "tr-tip";
    t.innerHTML = `<b>${st.title}</b><p>${r ? st.text : (st.empty || st.text)}</p><div class="tr-foot"><span class="tr-dots">${STEPS.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</span><span style="display:flex;align-items:center">${last ? "" : `<button type="button" class="tr-skip" data-skip>略過</button>`}<button type="button" class="tr-btn" data-next>${last ? "開始使用" : "下一步"}</button></span></div>`;
    document.body.appendChild(t);
    const tw = t.offsetWidth, th = t.offsetHeight, vw = innerWidth, vh = innerHeight;
    if (r) {
      const left = Math.min(Math.max(16, r.left + r.width / 2 - tw / 2), vw - tw - 16);
      t.style.left = left + "px";
      if (r.bottom + 18 + th < vh - 8) t.style.top = r.bottom + 18 + "px"; else t.style.top = Math.max(8, r.top - 18 - th) + "px";
    } else { t.style.left = (vw - tw) / 2 + "px"; t.style.top = (vh - th) / 2 + "px"; }
    t.querySelector("[data-next]").addEventListener("click", () => show(i + 1));
    const sk = t.querySelector("[data-skip]"); if (sk) sk.addEventListener("click", () => { clear(); markDone(); });
  }

  async function maybeFirst() {
    try { if (localStorage.getItem(localKey())) return; } catch (e) {}
    try {
      const d = await db.collection("userPrefs").doc(uid()).get();
      if (d.exists && d.data().tourDone) { try { localStorage.setItem(localKey(), "1"); } catch (e) {} return; }
    } catch (e) { return; }   // 讀不到就不打擾
    if (document.querySelector(".tr-wel,.tr-tip")) return;
    welcome(false);
  }
  // 登入後、清單畫好再判斷要不要跳
  auth.onAuthStateChanged((u) => {
    if (!u) { clear(); return; }
    let n = 0;
    const wait = setInterval(() => {
      n++;
      const ready = document.querySelector(".rec") || (document.querySelector("#list .empty") && !/載入/.test(document.querySelector("#list .empty").textContent));
      if (ready || n > 40) { clearInterval(wait); if (S.user === u) maybeFirst(); }
    }, 250);
  });
  window.openTutorial = () => welcome(true);
  window.startTour = start;
})();
