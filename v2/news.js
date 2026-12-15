// 系統更新重點說明：每個人進系統只跳一次（這台裝置記住＋userPrefs.newsSeen 跨裝置）
// 新的使用者先看首次導覽，看完導覽之後的下一次登入才會看到
(function () {
  const NEWS_ID = "2026-12-15";
  const ITEMS = [
    ["按「繳費」後，任意險、強制險都一起往後一年", "以前強制險要跟任意險同一天到期才會一起換，現在都會換（強制險還沒到期的不動）。"],
    ["「刪除」改名為「不續保」", "放入時可以填原因：點常用原因，或選「其他」自己打，打過的下次會變成標籤（長按可刪）。"],
    ["不續保保留 365 天，顯示倒數", "到「設定 › 不續保」查看：最新放入的在最上面，直接看到原因和還剩幾天，剩 30 天內變紅色。點一下可以看完整內容，隨時可以救回。"],
    ["一鍵通知可以存成自己的樣式", "改完通知文字按「儲存」，以後都照這個內容通知，姓名、車牌、公司、日期、保費自動代入。每個人各存各的，可到「設定 › 通知樣式」改回原本的。"],
  ];
  const uid = () => (S.user && S.user.uid) || "";
  const key = () => `CAR_NEWS_${NEWS_ID}_${uid()}`;
  async function markSeen() {
    try { localStorage.setItem(key(), "1"); } catch (e) {}
    try { await db.collection("userPrefs").doc(uid()).set({ newsSeen: NEWS_ID, newsSeenAt: FV.serverTimestamp() }, { merge: true }); } catch (e) {}
  }
  function show() {
    const L = openLayer("modal", `${head("本次系統更新重點說明", `${NEWS_ID.replace(/-/g, "/")} 更新`)}
      <ol class="news-list">${ITEMS.map(([t, d]) => `<li><b>${escHtml(t)}</b><span>${escHtml(d)}</span></li>`).join("")}</ol>
      <div class="modal-acts"><button type="button" class="btn" id="newsOk">我知道了</button></div>`, () => markSeen());
    L.el.querySelector("#newsOk").addEventListener("click", () => closeLayer(L));
  }
  async function maybeShow() {
    try { if (localStorage.getItem(key())) return; } catch (e) {}
    let d = null;
    try { d = await db.collection("userPrefs").doc(uid()).get(); } catch (e) { return; }   // 讀不到就不打擾
    const p = d && d.exists ? d.data() : {};
    if (p.newsSeen && p.newsSeen >= NEWS_ID) { try { localStorage.setItem(key(), "1"); } catch (e) {} return; }
    if (!p.tourDone) return;   // 新的人先走首次導覽
    if (document.querySelector(".tr-wel,.tr-tip,.modal")) return;
    show();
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
  window.openNews = show;
})();
