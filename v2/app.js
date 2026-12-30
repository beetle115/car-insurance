// ===== 車險追蹤 新版介面 =====
const $ = (id) => document.getElementById(id);
const S = {
  user: null, isOwner: false, teams: [], team: "beetle", records: [], trash: [], unsub: null, sharedKey: "",
  view: "urgency", veh: "", tile: "", search: "", openGroups: new Set(["overdue", "week", "month"]), openMonths: new Set([new Date().getMonth() + 1]),
  rate: Number(localStorage.getItem("CAR_RATE") || 15)
};
const isMobile = () => window.matchMedia("(max-width: 760px)").matches;
// 手機和 iPad（含橫式）建檔用「滑出面板」，只有電腦大螢幕右側常駐建檔欄
const useSheet = () => window.matchMedia("(max-width: 1199px)").matches;
function apiKey() { return S.sharedKey || localStorage.getItem("GEMINI_API_KEY") || ""; }
function defaultRemind() { try { const v = JSON.parse(localStorage.getItem("CAR_DEFAULT_REMIND") || "null"); if (Array.isArray(v) && v.length) return v; } catch (e) {} return DEFAULT_REMIND; }
setGlobalRemind(defaultRemind());
function toast(msg, actLabel, onAct) {
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  if (actLabel) { const b = document.createElement("button"); b.type = "button"; b.className = "toast-act"; b.textContent = actLabel; b.addEventListener("click", () => { t.remove(); onAct(); }); t.appendChild(b); }
  setTimeout(() => t.remove(), actLabel ? 6000 : 2600);
}
// 不續保的資料也找得到（打開內容用）
function byId(id) { return S.records.find(r => r.id === id) || (S.trash || []).find(r => r.id === id); }

// ---------- 疊層（抽屜、彈窗） ----------
const layers = [];
// 有面板/彈窗開著時鎖住背景（iPhone Safari 只設 overflow:hidden 鎖不住，要把 body 固定住再還原捲動位置）
let lockN = 0, lockY = 0;
function lockScroll() {
  if (lockN++ > 0) return;
  lockY = window.scrollY; document.body.style.top = `-${lockY}px`; document.body.classList.add("scroll-lock");
}
function unlockScroll() {
  if (lockN === 0 || --lockN > 0) return;
  document.body.classList.remove("scroll-lock"); document.body.style.top = ""; window.scrollTo(0, lockY);
}
function openLayer(kind, html, onClose) {
  const ov = document.createElement("div"); ov.className = "overlay" + (kind === "modal" ? " modal-ov" : "");
  const el = document.createElement("div"); el.className = kind === "drawer" ? "drawer" : kind === "popover" ? "card popover" : kind === "wide" ? "modal wide" : "modal";
  el.setAttribute("role", "dialog"); el.innerHTML = html;
  if (kind === "popover") ov.style.background = "transparent";
  $("layer").append(ov, el);
  const L = { ov, el, onClose };
  layers.push(L); lockScroll();
  ov.addEventListener("click", () => closeLayer(L));
  el.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => closeLayer(L)));
  return L;
}
function closeLayer(L) {
  const i = layers.indexOf(L); if (i < 0) return;
  layers.splice(i, 1); L.ov.remove(); L.el.remove(); unlockScroll(); if (L.onClose) L.onClose();
}
function closeAll(kind) { [...layers].reverse().forEach(L => { if (!kind || L.el.classList.contains(kind)) closeLayer(L); }); }
const head = (title, sub) => `<div class="modal-head"><div><h3>${title}</h3>${sub ? `<div class="muted">${sub}</div>` : ""}</div><button type="button" class="x-btn" data-close aria-label="關閉">×</button></div>`;
function confirmBox(title, text, okText, danger) {
  return new Promise(res => {
    const L = openLayer("modal", `${head(escHtml(title))}<div style="font-size:14px;color:#cbd5e1;line-height:1.6">${text}</div>
      <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn ${danger ? "btn-red" : ""}" id="cbOk">${okText}</button></div>`, () => res(false));
    if ($("build").classList.contains("sheet")) { L.ov.classList.add("over-sheet"); L.el.classList.add("over-sheet"); }   // 手機建檔表單是全螢幕，要蓋在它上面
    L.el.querySelector("#cbOk").addEventListener("click", () => { L.onClose = null; closeLayer(L); res(true); });
  });
}

// ---------- 登入 ----------
auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
if (/Line\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent)) $("loginMsg").textContent = "你在 LINE（或 FB）內建瀏覽器，Google 不允許在這裡登入。請點右上角「⋯」→ 用 Safari / Chrome 開啟。";
$("loginBtn").addEventListener("click", async () => {
  $("loginBtn").disabled = true; $("loginMsg").textContent = "登入中…";
  const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
  try { await auth.signInWithPopup(p); }
  catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") { try { await auth.signInWithRedirect(p); return; } catch (e2) { err = e2; } }
    $("loginMsg").textContent = err.code === "auth/popup-closed-by-user" ? "登入視窗被關閉了，請再按一次。" : "登入失敗：" + (err.message || err.code);
    $("loginBtn").disabled = false;
  }
});
auth.getRedirectResult().catch(err => { $("loginMsg").textContent = "登入失敗：" + (err.message || err.code); });
auth.onAuthStateChanged(async (u) => {
  S.user = u;
  if (!u) { stopSync(); S.records = []; S.trash = []; S.teams = []; render(); $("login").classList.remove("hidden"); return; }
  if (await dropOthersCache(u)) return;
  $("login").classList.add("hidden"); $("loginBtn").disabled = false;
  S.isOwner = u.email === OWNER_EMAIL;
  loadSharedKey();
  loadPrefs();
  const accessP = loadAccess();
  // 先用這台裝置記住的客戶群直接開始讀資料，權限檢查在背景跑完再更正
  let saved = null, known = null;
  try { saved = localStorage.getItem("CAR_TEAM"); known = JSON.parse(localStorage.getItem("CAR_TEAMS2_" + u.uid) || "null"); } catch (e) {}
  const fast = Array.isArray(known) && known.includes(saved);
  if (fast) { setTeams(known); switchTeam(saved); }
  await accessP;
  if (S.user !== u) return;
  const teams = allowedTeams(u.email) || known;
  if (!teams) { $("login").classList.remove("hidden"); $("loginMsg").textContent = "網路不穩，暫時讀不到你的權限。請確認網路後重新整理。"; return; }
  if (!teams.length) { stopSync(); S.records = []; render(); $("loginMsg").textContent = `此帳號（${u.email}）沒有使用權限，請聯絡管理者開通。`; auth.signOut(); return; }
  try { localStorage.setItem("CAR_TEAMS2_" + u.uid, JSON.stringify(teams)); } catch (e) {}
  setTeams(teams);
  if (!fast || !teams.includes(S.team)) switchTeam(teams.includes(saved) ? saved : teams[0]);
});
function setTeams(teams) {
  S.teams = teams;
  const sel = $("teamSelect");
  sel.innerHTML = teams.map(t => `<option value="${t}">${TEAM_LABELS[t]}</option>`).join("");
  sel.classList.toggle("hidden", teams.length < 2);
  if (teams.includes(S.team)) sel.value = S.team;
}
// 這個帳號能看哪些客戶群：照夥伴名單判斷，與資料庫規則、每日推播同一份。
// 不能用「試讀看看有沒有被擋」判斷：網路不穩時 Firestore 會改回傳手機暫存的空結果而不報錯，看起來就像每一群都有權限。
// 回傳 null＝名單讀不到、內建名單也沒有這個人，無法判斷。
function allowedTeams(email) {
  if (S.isOwner) return Object.keys(TEAM_LABELS);
  const a = S.access || builtinAccess(), mine = (a.members || {})[String(email || "").toLowerCase()] || [];
  const ok = Object.keys(TEAM_LABELS).filter(t => mine.includes(t) && a.teams[t] && a.teams[t].active !== false);
  return ok.length || S.access || S.accessDenied ? ok : null;
}
// 同一台裝置換人登入：先清掉上一個人留在裝置裡的客戶資料，再重新載入
async function dropOthersCache(u) {
  let other = false;
  try {
    const last = localStorage.getItem("CAR_CACHE_UID");
    const old = Object.keys(localStorage).filter(k => /^CAR_TEAMS2?_/.test(k) && !k.endsWith("_" + u.uid));
    other = last ? last !== u.uid : old.length > 0;
    old.forEach(k => localStorage.removeItem(k));
    localStorage.setItem("CAR_CACHE_UID", u.uid);
  } catch (e) { return false; }
  if (!other) return false;
  await clearLocalData(); location.reload();
  return true;
}
async function clearLocalData() {
  stopSync();
  try { await db.terminate(); await db.clearPersistence(); } catch (e) { /* 另一個分頁還開著時清不掉 */ }
}
async function doLogout() {
  const synced = await Promise.race([db.waitForPendingWrites().then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 4000))]);
  if (!synced && !(await confirmBox("還有資料沒上傳", "網路不穩，剛才的修改可能還沒存到雲端，現在登出會遺失。", "仍要登出", true))) return;
  await auth.signOut(); await clearLocalData(); location.reload();
}
// 夥伴名單（config/access）：老闆第一次登入時，若資料庫還沒有名單，就用程式內建的現有夥伴建一份
async function loadAccess() {
  S.access = null; S.accessDenied = false;
  try {
    const ref = db.doc("config/access"), d = await ref.get();
    let a = d.exists ? d.data() : null;
    if (!a && S.isOwner) { a = builtinAccess(); await ref.set(Object.assign({}, a, { updatedAt: FV.serverTimestamp() })); }
    if (a) { S.access = a; applyAccess(a); try { localStorage.setItem("CAR_ACCESS", JSON.stringify({ teams: a.teams, names: a.names })); } catch (e) {} }
  } catch (e) { S.accessDenied = e.code === "permission-denied"; /* 讀不到名單：沿用內建名單 */ }
}
async function loadSharedKey() { try { const d = await db.doc("config/gemini").get(); if (d.exists && d.data().key) S.sharedKey = d.data().key; } catch (e) {} }
async function loadPrefs() {
  try {
    const d = await db.collection("userPrefs").doc(S.user.uid).get();
    S.prefs = d.exists ? d.data() : {};
    if (d.exists && Array.isArray(d.data().defaultRemind) && d.data().defaultRemind.length) { localStorage.setItem("CAR_DEFAULT_REMIND", JSON.stringify(d.data().defaultRemind)); setGlobalRemind(d.data().defaultRemind); render(); }
  } catch (e) {}
}
$("teamSelect").addEventListener("change", (e) => switchTeam(e.target.value));
function switchTeam(t) {
  S.team = t; $("teamSelect").value = t; try { localStorage.setItem("CAR_TEAM", t); } catch (e) {}
  stopSync(); S.records = []; render();
  S.unsub = recordsCol.where("team", "==", t).onSnapshot(snap => {
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    S.records = all.filter(r => !r.deletedAt); S.trash = all.filter(r => r.deletedAt);
    render(); refreshOpenDrawer();
  }, err => { S.records = []; S.trash = []; render(); toast("資料讀取失敗：" + (err.message || "")); });
}
function stopSync() { if (S.unsub) { S.unsub(); S.unsub = null; } }

// ---------- 首頁：數字卡＋清單 ----------
function filtered() {
  const q = S.search.trim().toLowerCase();
  const today = todayIso();
  return tabRecords(S.biz).filter(r => {
    if (S.biz) { if (!bizMatches(r, q)) return false; }
    else if (q && ![r.clientName, r.plateNumber, r.company, normPlate(r.plateNumber), r.note, isHome(r) ? HOME_NAME : isCompOnly(r) ? "單強" : ""].some(v => (v || "").toLowerCase().includes(q))) return false;
    if (S.pros && !r.prospect) return false;
    if (S.only && !isCompOnly(r)) return false;
    if (S.veh === "car" && !isCar(r)) return false;
    if (S.veh === "moto" && isCar(r)) return false;
    if (S.tile) {
      if (isPaid(r) && compFirst(r, today) === null) return false;
      const n = daysLeft(r, today);
      if (S.tile === "overdue" && !(n !== null && n < 0 && n >= -60)) return false;
      if (S.tile === "week" && !(n !== null && n >= 0 && n <= 7)) return false;
      if (S.tile === "month30" && !(n !== null && n >= 0 && n <= 30)) return false;
    }
    return true;
  });
}
function render() {
  const today = todayIso();
  if (!bizOn()) S.biz = false;
  const all = tabRecords(S.biz);
  const tally = (list) => { let ov = 0, wk = 0, mo = 0; list.forEach(r => { if (isPaid(r) && compFirst(r, today) === null) return; const n = daysLeft(r, today); if (n === null) return; if (n < 0 && n >= -60) ov++; else if (n >= 0 && n <= 7) wk++; if (n >= 0 && n <= 30) mo++; }); return { ov, wk, mo }; };
  const { ov, wk, mo } = tally(all), oth = tally(bizOn() ? tabRecords(!S.biz) : []);   // 今天要處理＝兩個分頁合計
  $("kOverdue").textContent = ov; $("kWeek").textContent = wk; $("kMonth").textContent = mo;
  const tr = $("uTrack").children, rest = Math.max(all.length - ov - mo, 0), tot = Math.max(all.length, 1);
  [ov, wk, Math.max(mo - wk, 0), rest].forEach((v, i) => { tr[i].style.flexGrow = v / tot; tr[i].style.display = v ? "" : "none"; });
  $("kTotal").textContent = all.length; $("kRate").textContent = S.rate;
  $("kIncome").textContent = "NT$ " + Math.round(all.reduce((t, r) => t + (r.prospect ? 0 : recordFee(r)), 0) * S.rate / 100).toLocaleString();
  const d = new Date();
  $("todayDate").textContent = `${d.getMonth() + 1} 月 ${d.getDate()} 日 星期${"日一二三四五六"[d.getDay()]}`;
  $("todayLine").innerHTML = `今天要處理<span class="num">${ov + wk + oth.ov + oth.wk}</span>件`;
  renderTabs(S.biz ? { biz: ov + wk, car: oth.ov + oth.wk } : { car: ov + wk, biz: oth.ov + oth.wk });
  const alerting = S.records.filter(r => isAlerting(r, today) && !notifiedThisTerm(r)).length;
  $("alertsBadge").textContent = alerting; $("alertsBadge").classList.toggle("hidden", !alerting);
  document.querySelectorAll(".tile[data-filter]").forEach(t => t.classList.toggle("on", t.dataset.filter === S.tile));
  document.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("on", b.dataset.view === S.view));
  document.querySelectorAll("[data-veh]").forEach(b => b.classList.toggle("on", b.dataset.veh === S.veh));
  $("prosPill").classList.toggle("on", !!S.pros); $("prosN").textContent = all.filter(r => r.prospect).length;
  $("onlyPill").classList.toggle("on", !!S.only); $("onlyN").textContent = all.filter(isCompOnly).length;
  $("filterNote").textContent = S.tile ? "已篩選（再點一次數字卡取消）" : `共 ${all.length} 筆`;
  renderList(); renderSortHint();
}
const ICON = {
  msg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M10 12h5M10 16h5"/></svg>',
  chk: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l4 4 10-10"/></svg>'
};
// 還沒投保車險（只有個資）的客戶：沒有通知／繳費，主要按鈕是「補車險」
function recRowNoPolicy(r) {
  const more = `<button type="button" class="a-x" data-act="edit">編輯</button>${canMove() ? '<button type="button" class="a-x" data-act="move">移到誰的客戶</button>' : ""}<button type="button" class="a-x a-del" data-act="delete">不續保</button>
      <button type="button" class="a-more" data-act="more" aria-label="更多"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>`;
  return `<article class="rec nopol" data-id="${r.id}" style="--u:var(--calm)">
    <div class="r1"><span class="name">${escHtml(r.clientName || "（無姓名）")}</span>${r.plateNumber ? `<span class="plate">${escHtml(r.plateNumber)}</span>` : ""}${r.prospect ? '<span class="pros">潛在客戶</span>' : ""}<span class="status">未投保</span></div>
    <div class="r2"><span>${r.plateNumber ? (isCar(r) ? "汽車" : "機車") : "還沒有車牌"}</span><span>${r.hasProfile ? "資料卡已建" : "資料卡未填"}</span></div>
    <div class="acts">
      <button type="button" class="a-notice" data-act="addPolicy">${ICON.cam}補車險</button>
      <button type="button" data-act="profile">資料卡</button>
      ${more}
    </div></article>`;
}
// 搜尋命中備註（例如實際騎車的人）時，才在第二行帶出那段備註
function noteHit(r) { const q = S.search.trim().toLowerCase(); return q && r.note && r.note.toLowerCase().includes(q) && ![r.clientName, r.plateNumber, r.company].some(v => (v || "").toLowerCase().includes(q)) ? `<span class="note-hit">${escHtml(r.note)}</span>` : ""; }
// 車種、保險公司：清單上用小圖示省空間（滑鼠移上去／長按看全名）
const VEH_SVG = {
  car: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 16v-5l2-5h10l2 5v5"/><rect x="3" y="11" width="18" height="5" rx="1.5"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/></svg>',
  moto: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="17" r="2.5"/><circle cx="18.5" cy="17" r="2.5"/><path d="M8 17h7l3-6h-4"/><path d="M14 6h2l2 5"/><path d="M5.5 14.5L8 11h5"/></svg>'
};
const HOME_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 9.8V20h13V9.8"/><path d="M12 17.2l-2.6-2.5a1.6 1.6 0 0 1 2.6-1.8 1.6 1.6 0 0 1 2.6 1.8z"/></svg>';
function kindTag(r) { return isBiz(r) ? bizTag(r) : isHome(r) ? '<span class="home-tag">家庭責任</span>' : isCompOnly(r) ? '<span class="comp-tag">單強</span>' : ""; }
function vehName(r) { if (isBiz(r)) return bizName(r); const v = isCar(r) ? "汽車" : "機車"; return isHome(r) ? `${HOME_NAME}（${v}）` : v; }
function vehIcon(r) { if (isHome(r)) return `<span class="vic home" title="${vehName(r)}" aria-label="${vehName(r)}">${HOME_SVG}</span>`; const car = isCar(r); return `<span class="vic" title="${car ? "汽車" : "機車"}" aria-label="${car ? "汽車" : "機車"}">${car ? VEH_SVG.car : VEH_SVG.moto}</span>`; }
const CO_BADGE = [[/富邦/, "富", "#0e7c86"], [/國泰/, "國", "#16a34a"], [/新安|東京海上/, "東", "#be123c"], [/新光/, "新", "#d9363e"], [/和泰/, "和", "#ea580c"], [/明台/, "明", "#2563eb"], [/泰安/, "泰", "#7c3aed"], [/旺旺|友聯/, "旺", "#e11d48"], [/華南/, "華", "#0891b2"], [/第一/, "一", "#0d9488"], [/兆豐/, "兆", "#b45309"], [/台灣產|臺灣產|台產|臺產/, "台", "#4f46e5"], [/南山/, "南", "#65a30d"], [/安達/, "達", "#475569"], [/中國信託|中信/, "中", "#15803d"]];
function coBadge(c) {
  c = (c || "").trim();
  const hit = c && CO_BADGE.find(([re]) => re.test(c));
  return hit ? `<span class="cob" title="${escHtml(c)}" aria-label="${escHtml(c)}" style="background:${hit[2]}">${hit[1]}</span>` : `<span>${escHtml(c || "-")}</span>`;
}
function recRow(r, today) {
  if (!dueDate(r)) return recRowNoPolicy(r);
  const n = daysLeft(r, today), due = dueDate(r), paid = isPaid(r);
  let u = paid ? "var(--green)" : n === null ? "var(--calm)" : n < 0 ? "var(--red)" : n <= 7 ? "var(--amber)" : n <= 30 ? "var(--indigo)" : "var(--calm)";
  let status;
  if (paid) status = "已繳費";
  else if (n === null) status = "未投保";
  else if (n < 0) status = `過起保<span class="num">${-n}</span>天`;
  else if (n === 0) status = "今天起保";
  else if (n === 1) status = "明天起保";
  else status = `剩<span class="num">${n}</span>天`;
  const cf = compFirst(r, today);
  if (cf !== null) u = cf < 0 ? "var(--red)" : cf <= 7 ? "var(--amber)" : "var(--indigo)";
  if (cf !== null) status = cf < 0 ? `強制過期<span class="num">${-cf}</span>天` : cf === 0 ? "強制今天到期" : `強制剩<span class="num">${cf}</span>天`;
  if (isBiz(r)) return bizRow(r, u, status, due);
  const cs = compState(r), end = policyEnd(r), cEnd = compEnd(r);
  const warn = (!cs.has ? '<span class="warn">未含強</span>' : "") + (!cs.aligned ? '<span class="warn">強未切齊</span>' : "") + (isShortTerm(r) ? `<span class="short">短期・到 ${fmtYMD(end).slice(5)}</span>` : "");
  const notified = notifiedThisTerm(r) ? `<span class="nt">已通知</span>` : "";
  const ph = photoCountOf(r), cov = r.coverageCount || coverageCount(r.coverage);
  return `<article class="rec" data-id="${r.id}" style="--u:${u}">
    <div class="r1"><span class="name">${escHtml(r.clientName || "（無姓名）")}</span>${r.plateNumber ? `<span class="plate">${escHtml(r.plateNumber)}</span>` : ""}${r.prospect ? '<span class="pros">潛在客戶</span>' : ""}${kindTag(r)}${warn}<span class="status">${status}</span></div>
    <div class="r2">${vehIcon(r)}${coBadge(r.company)}<span>起保 <span class="d">${fmtYMD(due) || "—"}</span></span>${cEnd && cEnd !== end ? `<span class="comp-d">強制到期 <span class="d">${fmtYMD(cEnd)}</span></span>` : ""}${notified}${noteHit(r)}</div>
    <div class="acts">
      <button type="button" class="a-notice" data-act="notice">${ICON.msg}通知</button>
      <button type="button" data-act="photos">${ICON.cam}照片${ph ? ` <span class="c">${ph}</span>` : ""}</button>
      ${paid ? `<button type="button" class="a-paid" data-act="renew" aria-pressed="true">${ICON.chk}已繳費</button>` : `<button type="button" data-act="renew" aria-pressed="false">繳費</button>`}
      <button type="button" data-act="coverage">${ICON.doc}內容${cov ? ` <span class="c">${cov}</span>` : ""}</button>
      <button type="button" class="a-x" data-act="profile">資料卡</button><button type="button" class="a-x" data-act="edit">編輯</button><button type="button" class="a-x" data-act="log">紀錄</button>${canMove() ? '<button type="button" class="a-x" data-act="move">移到誰的客戶</button>' : ""}<button type="button" class="a-x a-del" data-act="delete">不續保</button>
      <button type="button" class="a-more" data-act="more" aria-label="更多：資料卡、編輯、紀錄、不續保"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>
    </div></article>`;
}
function openMoreMenu(btn, id) {
  document.querySelectorAll(".more-menu").forEach(m => m.remove());
  const m = document.createElement("div"); m.className = "more-menu";
  const biz = isBiz(byId(id));
  m.innerHTML = `${biz ? "" : '<button type="button" data-m="profile">資料卡</button>'}<button type="button" data-m="edit">編輯</button><button type="button" data-m="log">紀錄</button>${canMove() && !biz ? '<button type="button" data-m="move">移到誰的客戶</button>' : ""}<button type="button" data-m="delete" class="danger">不續保</button>`;
  document.body.appendChild(m);
  const rc = btn.getBoundingClientRect();
  m.style.top = Math.min(rc.bottom + 6, innerHeight - m.offsetHeight - 10) + "px";
  m.style.left = Math.max(10, Math.min(rc.right - m.offsetWidth, innerWidth - m.offsetWidth - 10)) + "px";
  const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("click", off, true); } };
  setTimeout(() => document.addEventListener("click", off, true), 0);
  m.addEventListener("click", (e) => {
    const k = (e.target.closest("[data-m]") || {}).dataset?.m; if (!k) return;
    m.remove(); document.removeEventListener("click", off, true);
    if (k === "edit") editRecord(id); else if (k === "delete") deleteRecord(id); else if (k === "move") openMove(id); else openDrawer(id, k);
  });
}
function paidBtn(r, attr) {
  return isPaid(r) ? `<button type="button" class="btn btn-sm btn-green" ${attr}="renew" aria-pressed="true">✓ 已繳費</button>`
    : `<button type="button" class="btn2 btn-sm btn-unpaid" ${attr}="renew" aria-pressed="false">已繳費</button>`;
}
// 已繳費而且強制險也沒有要先處理的
function isPaidDone(r, today) { return isPaid(r) && !!dueDate(r) && compFirst(r, today) === null; }
// 清單順序：還沒繳的在前、已繳費的往後，各自照起保日（含年份）由近到遠
function byDueUnpaidFirst(today) {
  return (a, b) => isPaidDone(a, today) - isPaidDone(b, today) || dueDate(a).localeCompare(dueDate(b));
}
function renderList() {
  const box = $("list");
  if (!S.user) { box.innerHTML = '<div class="empty">請先登入</div>'; return; }
  const list = filtered(), today = todayIso();
  if (!list.length) { box.innerHTML = `<div class="empty">${tabRecords(S.biz).length ? "沒有符合的資料" : "還沒有資料，從上面拍照或手動輸入建立第一筆"}</div>`; return; }
  let html = "";
  if (S.view === "month") {
    const groups = {}; for (let i = 1; i <= 12; i++) groups[i] = [];
    const noPol = [];
    list.forEach(r => { if (!dueDate(r)) { noPol.push(r); return; } const d = policyEnd(r); const m = parseInt(d.split("-")[1], 10); (groups[m] || groups[1]).push(r); });
    for (let k = 0; k < 12; k++) {
      const m = ((new Date().getMonth()) + k) % 12 + 1;   // 從這個月開始排
      const g = groups[m].sort(byDueUnpaidFirst(today));
      if (!g.length && S.search) continue;
      const open = S.openMonths.has(m);
      const inc = Math.round(g.reduce((t, r) => t + recordFee(r), 0) * S.rate / 100);
      html += `<button type="button" class="month-h" data-month="${m}"><span class="row" style="gap:10px"><b>${m} 月</b><span class="chip chip-gray">${g.length} 筆</span>${g.length ? `<span style="font-size:13px;color:#34d399">推估收入 NT$ ${inc.toLocaleString()}</span>` : ""}</span><span class="muted">${open ? "▲" : "▼"}</span></button>`;
      if (open && g.length) html += `<div class="rgroup">${g.map(r => recRow(r, today)).join("")}</div>`;
    }
    if (noPol.length) {
      const open = S.openMonths.has(0);
      html += `<button type="button" class="month-h" data-month="0"><span class="row" style="gap:10px"><b>未投保車險</b><span class="chip chip-gray">${noPol.length} 筆</span><span class="muted" style="font-size:13px">只有個資，拍保單後自動歸到月份</span></span><span class="muted">${open ? "▲" : "▼"}</span></button>`;
      if (open) html += `<div class="rgroup">${noPol.map(r => recRow(r, today)).join("")}</div>`;
    }
  } else {
    const order = [["overdue", "已過起保日未繳"], ["week", "這週要處理（7 天內）"], ["month", "30 天內"], ["later", "之後"], ["lost", "過起保日超過 60 天（可能已沒續保）"], ["paid", "已繳費"], ["nodate", "未投保車險（只有個資）"]];
    const groups = {}; order.forEach(([k]) => groups[k] = []);
    list.forEach(r => groups[isPaidDone(r, today) ? "paid" : urgencyGroup(daysLeft(r, today))].push(r));
    groups.paid.sort(byDueUnpaidFirst(today));
    groups.overdue.sort((a, b) => daysLeft(a, today) - daysLeft(b, today));
    ["week", "month", "later"].forEach(k => groups[k].sort((a, b) => daysLeft(a, today) - daysLeft(b, today)));
    groups.lost.sort((a, b) => daysLeft(b, today) - daysLeft(a, today));
    order.forEach(([k, label]) => {
      const g = groups[k]; if (!g.length) return;
      const open = S.openGroups.has(k) || !!S.search || !!S.tile || !!S.pros || !!S.only || !!S.bk;
      const limit = k === "later" && !S.search ? 30 : Infinity;
      html += `<div class="grp-title ${k}"><span>${label} · ${g.length} 件</span><button type="button" class="grp-toggle" data-grp="${k}">${open ? "收合" : "展開"}</button></div>`;
      if (open) {
        html += `<div class="rgroup">${g.slice(0, limit).map(r => recRow(r, today)).join("")}</div>`;
        if (g.length > limit) html += `<div class="more-row">還有 ${g.length - limit} 件，用搜尋或「依月份」查看</div>`;
      }
    });
  }
  box.innerHTML = html;
  schedulePhotoPrefetch();
}
// 背景預先下載最急的幾位客戶的照片（過起保未繳、7 天內），點「通知」「照片」時就不用等；省流量模式不做
let prefetchT = null;
function schedulePhotoPrefetch() {
  clearTimeout(prefetchT);
  if (navigator.connection && navigator.connection.saveData) return;
  prefetchT = setTimeout(async () => {
    const today = todayIso();
    const hot = S.records.filter(r => photoCountOf(r) && !inlinePhotos(r) && !isPaid(r) && (() => { const n = daysLeft(r, today); return n !== null && n >= -60 && n <= 7; })())
      .sort((a, b) => daysLeft(a, today) - daysLeft(b, today)).slice(0, 5);
    for (const r of hot) { try { await loadPhotos(r); } catch (e) {} }
  }, 2000);
}
// 手指一碰到「照片」或「通知」就先開始下載照片
$("list").addEventListener("pointerdown", (e) => {
  const b = e.target.closest('[data-act="photos"],[data-act="notice"]'); const row = b && b.closest(".rec");
  if (row) prefetchPhotos(byId(row.dataset.id));
});
$("list").addEventListener("click", (e) => {
  const mh = e.target.closest(".month-h");
  if (mh) { const m = Number(mh.dataset.month); S.openMonths.has(m) ? S.openMonths.delete(m) : S.openMonths.add(m); renderList(); return; }
  const gt = e.target.closest("[data-grp]");
  if (gt) { const k = gt.dataset.grp; S.openGroups.has(k) ? S.openGroups.delete(k) : S.openGroups.add(k); renderList(); return; }
  const row = e.target.closest(".rec"); if (!row) return;
  const id = row.dataset.id, act = (e.target.closest("[data-act]") || {}).dataset?.act;
  if (act === "addPolicy") addPolicyFor(id);
  else if (act === "notice") openNotice(id);
  else if (act === "renew") openRenew(id);
  else if (act === "photos" || act === "coverage") openDrawer(id, act);
  else if (act === "more") openMoreMenu(e.target.closest("[data-act]"), id);
  else if (act === "edit") editRecord(id);
  else if (act === "delete") deleteRecord(id);
  else if (act === "move") openMove(id);
  else if (act === "profile" || act === "log") openDrawer(id, act);
  else openDrawer(id);
});
document.querySelectorAll(".tile[data-filter]").forEach(t => t.addEventListener("click", () => { S.tile = S.tile === t.dataset.filter ? "" : t.dataset.filter; S.view = "urgency"; render(); }));
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => { S.view = b.dataset.view; render(); }));
document.querySelectorAll("[data-veh]").forEach(b => b.addEventListener("click", () => { S.veh = S.veh === b.dataset.veh ? "" : b.dataset.veh; render(); }));
$("prosPill").addEventListener("click", () => { S.pros = !S.pros; render(); });
$("onlyPill").addEventListener("click", () => { S.only = !S.only; render(); });
$("searchInput").addEventListener("input", (e) => { S.search = e.target.value; renderList(); });
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || "");
  if (e.key === "/" && !typing) { e.preventDefault(); $("searchInput").focus(); }
  if (e.key === "Escape" && layers.length) closeLayer(layers[layers.length - 1]);
});

// ---------- 建檔表單（手動／AI 確認／編輯 共用） ----------
const FORM = { mode: "manual", editId: null, item: null, matched: null, aiMode: "new", locked: false, photos: [], coverage: null, dirty: false, touched: new Set() };
const F = { clientName: "fName", plateNumber: "fPlate", company: "fCompany", startDate: "fStart", fee: "fFee", vehicleType: "fType" };
function setField(k, v) { $(F[k]).value = v == null ? "" : v; }
function getForm() {
  return {
    clientName: $("fName").value.trim(), plateNumber: $("fPlate").value.trim().toUpperCase(), company: cleanCompany($("fCompany").value.trim()),
    vehicleType: $("fType").value, startDate: $("fStart").value, fee: Number($("fFee").value) || 0
  };
}
function markWarn(set) { document.querySelectorAll("#entryForm .field[data-f]").forEach(el => el.classList.toggle("warn", !!(set && set.has(el.dataset.f)))); }
// ---------- 保期：任意險／強制險 起保＋到期 ----------
// 自動帶入的日期標 data-auto="1"，自己改過就變 "0"，之後不再被自動蓋掉
const TERM_IDS = ["fEnd", "fCFrom", "fCTo"];
function isAuto(id) { return !$(id).value || $(id).dataset.auto === "1"; }
function setAuto(id, v) { $(id).value = v || ""; $(id).dataset.auto = "1"; }
function setManual(id, v) { $(id).value = v || ""; $(id).dataset.auto = v ? "0" : "1"; }
function syncTerm(src) {
  // 單強：只填強制險日期，任意險那組跟著存成一樣的
  if ($("fOnly").checked) {
    if (isAuto("fCTo")) setAuto("fCTo", $("fCFrom").value ? addYearsIso($("fCFrom").value, 1) : "");
    $("fStart").value = $("fCFrom").value; $("fEnd").value = $("fCTo").value; $("fEnd").dataset.auto = $("fCTo").dataset.auto;
    renderTerm(); return;
  }
  const has = $("fHasComp").checked, al = $("fAligned").checked, vs = $("fStart").value, ct = $("fCTo").value;
  if (vs && isAuto("fEnd")) setAuto("fEnd", addYearsIso(vs, 1));
  // 切齊強制險：任意險到期日跟著強制險到期日（強制險日期是自己填或 AI 讀到的才跟）
  if (al && ct && !isAuto("fCTo") && (src === "cTo" || src === "aligned" || src === "start" || (src === "load" && isAuto("fEnd")))) setAuto("fEnd", ct);
  // 強制險沒跟我們買：自動帶的日期不算數，清掉讓你自己填
  if (!has) { if ($("fCFrom").dataset.auto === "1") setAuto("fCFrom", ""); if ($("fCTo").dataset.auto === "1") setAuto("fCTo", ""); }
  // 強制險跟我們買又切齊：強制險日期就是任意險日期
  if (has && al) {
    if (isAuto("fCFrom")) setAuto("fCFrom", vs);
    if (isAuto("fCTo")) setAuto("fCTo", $("fEnd").value);
  }
  renderTerm();
}
function renderTerm() {
  const vs = $("fStart").value, ve = $("fEnd").value, cf = $("fCFrom").value, ct = $("fCTo").value;
  const has = $("fHasComp").checked, al = $("fAligned").checked;
  const vt = termLabel(vs, ve), short = vs && ve && termMonths(vs, ve) < 12;
  $("fVTag").textContent = vt; $("fVTag").className = "term-tag" + (short ? " short" : "");
  const ctl = termLabel(cf, ct);
  $("fCTag").textContent = [ctl, has ? "" : "沒跟我們買，日期要自己填"].filter(Boolean).join("・");
  $("fCCoWrap").classList.toggle("hidden", has);
  const st = $("fTermSt");
  let html = "", cls = "";
  if (ct && ve) {
    if (ct === ve) { cls = "ok"; html = `✓ 已切齊：任意險和強制險同一天到期 <b>${fmtYMD(ve)}</b>${short ? `（${vt}）` : ""}`; }
    else if (ct < ve) {
      const m = termMonths(ct, ve);
      cls = "bad";
      html = al ? `⚠ 強制險 <b>${fmtYMD(ct)}</b> 到期，跟任意險到期日不一樣。要切齊的話，把任意險到期日改成同一天。`
        : `⚠ 強制險 <b>${fmtYMD(ct)}</b> 先到期${m ? `，比任意險早 ${m} 個月` : ""}。<br>打開「切齊強制險」，任意險就會縮短到同一天。`;
    } else { cls = "info"; html = `強制險比任意險晚到期（${fmtYMD(ct)}），任意險到期時再一起切齊。`; }
  } else if (al && !has && !ct && vs) { cls = "info"; html = "填上強制險到期日，任意險到期日就會自動切齊。"; }
  st.className = "term-st" + (html ? " " + cls : " hidden"); st.innerHTML = html;
}
// 強制險在別家買：記下是哪一家（跟我們買就不用填）
function compCoInput() { const v = $("fCCo").value.trim(); return $("fHasComp").checked || !v ? "" : cleanCompany(v); }
// 舊資料把它寫在備註裡（例如「強制險：旺旺友聯」），編輯時先幫忙帶進欄位
function compCoOf(r) {
  if (r.compulsoryCompany) return r.compulsoryCompany;
  const m = /強制險?\s*[:：]\s*([^\s,，、;；()（）]+)/.exec(r.note || "");
  return m && !/^(有|無|沒|未|含|已)/.test(m[1]) ? cleanCompany(m[1]) : "";
}
function setComp(st) { $("fHasComp").checked = !!st.has; $("fAligned").checked = !!st.aligned; renderTerm(); }
// 把一組日期帶進表單（AI 讀到的、或舊資料），然後自動補齊其他日期
function setTerm(t) {
  setManual("fEnd", t.end); setManual("fCFrom", t.cFrom); setManual("fCTo", t.cTo);
  syncTerm("load");
}
function renderPros() { const on = $("fProspect").checked; $("prosHint").classList.toggle("hidden", !on); renderDateReq(); $("fPlate").required = !on; $("fCompany").required = !on; }
// 起保日必填：單強時任意險那格藏起來，改成強制險那格必填
function renderDateReq() {
  const need = !$("fProspect").checked && !$("entryForm").classList.contains("doc-mode"), only = $("fOnly").checked;
  $("fStart").required = need && !only; $("fCFrom").required = need && only;
  $("fCFromLbl").textContent = only ? "起保日 *" : "起保日";
}
// 單強（只有強制險）：開了就關掉任意險效期，關掉時還原原本的任意險日期
function setOnly(on) {
  on = !!on;
  const was = $("entryForm").classList.contains("comp-only");
  $("fOnly").checked = on; $("entryForm").classList.toggle("comp-only", on);
  if (on && !was) {
    FORM.preOnly = { has: $("fHasComp").checked, al: $("fAligned").checked, start: $("fStart").value, t: TERM_IDS.map(id => [id, $(id).value, $(id).dataset.auto]) };
    $("fHasComp").checked = true; $("fAligned").checked = true;
    if (!$("fCFrom").value) setManual("fCFrom", $("fStart").value);
    if (!$("fCTo").value) setManual("fCTo", isAuto("fEnd") ? "" : $("fEnd").value);
    const cw = $("fCFrom").closest(".field"), sw = $("fStart").closest(".field"); if (sw.classList.contains("warn")) cw.classList.add("warn");
    syncTerm("only");
  } else if (!on && was) {
    const p = FORM.preOnly; FORM.preOnly = null;
    // 打開期間沒改過日期才還原；改過就保留現在的，讓你自己調整
    if (p && p.start && $("fCFrom").value === (p.t[1][1] || p.start)) {
      $("fHasComp").checked = p.has; $("fAligned").checked = p.al; $("fStart").value = p.start;
      p.t.forEach(([id, v, a]) => { $(id).value = v; $(id).dataset.auto = a; });
    }
    renderTerm();
  }
  renderDateReq();
}
$("fOnly").addEventListener("change", () => { setOnly($("fOnly").checked); if (FORM.mode === "ai" && FORM.item) { FORM.item.onlyChoice = $("fOnly").checked; renderMatch(); } });
$("fProspect").addEventListener("change", renderPros);
$("fHasComp").addEventListener("change", () => syncTerm("has"));
$("fAligned").addEventListener("change", () => syncTerm("aligned"));
$("fStart").addEventListener("input", () => syncTerm("start"));
$("fEnd").addEventListener("input", () => { $("fEnd").dataset.auto = $("fEnd").value ? "0" : "1"; syncTerm("end"); });
$("fCFrom").addEventListener("input", () => { $("fCFrom").dataset.auto = $("fCFrom").value ? "0" : "1"; syncTerm("cFrom"); });
$("fCTo").addEventListener("input", () => { $("fCTo").dataset.auto = $("fCTo").value ? "0" : "1"; syncTerm("cTo"); });
// iPhone 的日期選單有時只送 change
["fStart", "fEnd", "fCFrom", "fCTo"].forEach(id => $(id).addEventListener("change", (e) => $(id).dispatchEvent(new Event("input", { bubbles: true }))));
$("entryForm").addEventListener("input", (e) => {
  FORM.dirty = true;
  const f = e.target.closest(".field[data-f]"); if (f) { FORM.touched.add(f.dataset.f); f.classList.remove("warn"); }
  if (FORM.mode === "ai" && (e.target.id === "fPlate" || e.target.id === "fName")) refreshMatch();
});
function showBuildSheet(on) {
  const b = $("build"), was = b.classList.contains("sheet"); b.classList.toggle("sheet", on);
  if (on && !was) lockScroll(); else if (!on && was) unlockScroll();
}
$("formCloseBtn").addEventListener("click", () => { showBuildSheet(false); });

// 險種：開「家庭責任險」就只留一組日期，比對也只跟家庭責任險比
function setHome(on) {
  if (on) setOnly(false);
  $("fHome").checked = !!on; $("entryForm").classList.toggle("home-mode", !!on);
  $("fVTitle").textContent = on ? HOME_NAME : "任意險"; $("fHomeTag").classList.toggle("hidden", !on);
}
$("fHome").addEventListener("change", () => {
  setHome($("fHome").checked);
  if (FORM.mode !== "ai" || !FORM.item) return;
  FORM.item.homeChoice = $("fHome").checked; FORM.item.homeManual = true; FORM.locked = false; refreshMatch();
});
// AI 讀完（含加拍的頁面）後判斷險種；自己選過就照自己選的
function applyKind(it) {
  if (!it || it.kind === "doc" || it.kind === "biz" || !it.parsed) return;
  // 加拍的頁面上有車險項目 → 同一張單有車險，當車險（除非自己切過開關）
  const carPage = !it.homeManual && (it.extra || []).some(x => Object.keys(x.coverage || {}).some(k => k !== "home" && k !== "other"));
  const auto = it.homeChoice === undefined, on = carPage ? false : auto ? detectHome(it.parsed, itemCoverage(it)) : it.homeChoice;
  if (on !== $("fHome").checked) { setHome(on); FORM.locked = false; }
  setOnly(!on && (it.onlyChoice === undefined ? detectCompOnly(it.parsed, itemCoverage(it)) : it.onlyChoice));
  if (auto && on && !(it.extra || []).some(x => !x.coverage)) askHome(it);
}
// 同車牌的車險（家庭責任險建單時，用來說明那張不會被動到）
function sameCarRecord() { return S.records.find(r => dueDate(r) && samePolicy(r, { plateNumber: $("fPlate").value })); }
function recBrief(r) { return [r.company, recordFee(r) ? `NT$${recordFee(r).toLocaleString()}` : ""].filter(Boolean).map(escHtml).join("，"); }
function askHome(it) {
  if (it.homeAsked) return;
  it.homeAsked = true;
  const plate = $("fPlate").value, name = $("fName").value, car = sameCarRecord(), old = findMatchedRecord(S.records, plate, name, true);
  const chips = coverageChips(itemCoverage(it));
  const L = openLayer("modal", `${head(`這張是${HOME_NAME}`, [name, plate].filter(Boolean).map(escHtml).join(" · "))}
    <div class="home-note">讀到的投保內容：${chips.length ? chips.join("、") : HOME_NAME}</div>
    ${car ? `<div class="home-p">這位客戶已經有一張同車牌的車險（${recBrief(car)}），那張不會被更動。</div>` : ""}
    <div class="dup-opt"><button type="button" class="btn" data-hk="1">${old ? `更新原有的${HOME_NAME}<small>找到之前那張，存檔會更新，不會多一張</small>` : `另外建立${HOME_NAME}<small>姓名、車牌相同，保費和日期分開記</small>`}</button>
      <button type="button" class="btn2" data-hk="0">不是，這張是車險<small>照原本的方式比對舊客戶</small></button></div>`);
  L.ov.classList.add("over-sheet"); L.el.classList.add("over-sheet");
  L.el.querySelectorAll("[data-hk]").forEach(b => b.addEventListener("click", () => {
    closeLayer(L);
    it.homeChoice = b.dataset.hk === "1";
    if (FORM.item === it) { setHome(it.homeChoice); FORM.locked = false; refreshMatch(); }
  }));
  L.el.querySelector("[data-hk]").focus();
}
function resetForm() {
  resetBizForm(); showForm(S.biz);
  $("fToBiz").classList.add("hidden");
  FORM.mode = "manual"; FORM.editId = null; FORM.item = null; FORM.matched = null; FORM.aiMode = "new"; FORM.locked = false;
  FORM.photos = []; FORM.coverage = null; FORM.dirty = false; FORM.touched = new Set();
  $("entryForm").reset(); $("entryForm").classList.remove("comp-only"); FORM.preOnly = null; setHome(false); TERM_IDS.forEach(id => setAuto(id, "")); setComp({ has: true, aligned: true }); renderPros(); markWarn(null);
  $("formTitle").textContent = "手動輸入"; $("modeSeg").classList.add("hidden"); $("formHint").classList.add("hidden");
  setDocMode(false); $("fDocs").classList.add("hidden"); $("fDocs").innerHTML = "";
  $("fCoverage").classList.add("hidden"); $("fPhotosWrap").classList.add("hidden"); $("fPay").classList.add("hidden"); $("fPay").innerHTML = "";
  $("formCancelBtn").textContent = "清空"; $("formSaveBtn").textContent = useSheet() ? "儲存" : "儲存（Enter）"; $("formSaveBtn").disabled = false;
  renderQueue();
}
$("formCancelBtn").addEventListener("click", () => {
  if (FORM.mode === "ai" && FORM.item) { FORM.item.status = "skipped"; nextFromQueue(); return; }
  resetForm(); showBuildSheet(false);
});
$("mobManualBtn").addEventListener("click", () => { resetForm(); showBuildSheet(true); setTimeout(() => $(S.biz ? "gName" : "fName").focus(), 50); });

// 舊客戶比對
function refreshMatch() {
  const p = $("fPlate").value, n = $("fName").value;
  const home = $("fHome").checked;
  const tgt = !home && FORM.item && FORM.item.target ? byId(FORM.item.target) : null;   // 「補車險」是補車險，家庭責任險另外建單
  // 只有姓名時：證件 → 同名客戶；保單 → 同名、還沒投保車險的客戶（先用證件建的）
  const isDoc = !!(FORM.item && FORM.item.kind === "doc");
  const names = n.trim() && !home ? S.records.filter(r => !isBiz(r) && (r.clientName || "").trim() === n.trim() && (isDoc || !dueDate(r))) : [];
  const byName = names.find(r => !isHome(r)) || names[0] || null;
  FORM.matched = tgt || findMatchedRecord(S.records, p, n, home) || (FORM.item && FORM.item.parsed && !isDoc ? findMatchedRecord(S.records, FORM.item.parsed.plateNumber, n, home) : null) || byName
    || (isDoc ? findMatchedRecord(S.records, p, n, true) : null);
  if (tgt && !FORM.locked) { FORM.aiMode = "old"; renderMatch(); return; }
  if (!FORM.locked) {
    const m = FORM.matched;
    FORM.aiMode = m && (normPlate(m.plateNumber) === normPlate(p) || (n.trim() && (m.clientName || "").trim() === n.trim())) ? "old" : "new";
  }
  renderMatch();
}
function renderMatch() {
  const seg = $("modeSeg"), hint = $("formHint"), m = FORM.matched;
  const home = $("fHome").checked;
  seg.classList.toggle("hidden", FORM.mode !== "ai" || (home && !m));
  seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.mode === FORM.aiMode));
  if (FORM.mode !== "ai") return;
  const desc = m ? [m.clientName || "（無姓名）", m.plateNumber, dueDate(m) ? m.company : "未投保車險"].filter(Boolean).map(escHtml).join("｜") : "";
  hint.classList.remove("hidden");
  if (!(FORM.item && FORM.item.kind === "doc")) $("formSaveBtn").textContent = home ? `${FORM.aiMode === "old" && m ? "更新" : "建立"}${HOME_NAME}` : useSheet() ? "確認存檔" : "確認存檔（Enter）";
  if (home && !(FORM.aiMode === "old" && m)) {
    const car = sameCarRecord();
    hint.className = "home-note";
    hint.innerHTML = `存檔會<b>另外建立一張新單</b>。${car ? `同車牌的車險（${recBrief(car)}）不會被更動。` : ""}${m ? `<br>有相似的${HOME_NAME}：${desc}。如果是同一位，請切到「舊客戶續保」` : ""}`;
  } else if (FORM.aiMode === "old" && m) {
    const cur = $("fName").value.trim(), diff = cur && m.clientName && m.clientName.trim() !== cur;
    hint.className = "hint " + (diff ? "warn" : "ok");
    hint.innerHTML = diff ? `姓名不同（舊資料：${escHtml(m.clientName)}／這次：${escHtml(cur)}）。如果是新客戶，請切到「新客戶」` : `找到${home ? `原有的${HOME_NAME}` : "舊客戶"}：${desc}，${!dueDate(m) && FORM.item && FORM.item.kind !== "doc" ? "存檔會補上車險，移到對應月份" : "存檔會更新這筆"}`;
  } else if (FORM.aiMode === "old") { hint.className = "hint warn"; hint.textContent = "找不到相符的舊客戶，存檔時會建立新客戶"; }
  else if (m) { hint.className = "hint info"; hint.innerHTML = `有相似的舊客戶：${desc}。如果是同一位，請切到「舊客戶續保」`; }
  else hint.classList.add("hidden");
}
$("modeSeg").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]"); if (!b) return;
  FORM.aiMode = b.dataset.mode; FORM.locked = true;
  if (FORM.aiMode === "old" && FORM.matched) { if (FORM.matched.plateNumber) $("fPlate").value = FORM.matched.plateNumber; }
  else if (FORM.aiMode === "new" && FORM.item && FORM.item.parsed) $("fPlate").value = (FORM.item.parsed.plateNumber || "").toUpperCase();
  renderMatch();
});

// 保期欄位 → 存檔（沒填到期日就當一年期）
function termForSave(start) {
  return { endDate: $("fEnd").value || (start ? addYearsIso(start, 1) : ""), compulsoryFrom: $("fCFrom").value || "", compulsoryTo: $("fCTo").value || "" };
}
// 存檔
$("entryForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = getForm();
  if (FORM.mode === "ai" && FORM.item && FORM.item.kind === "doc") return saveDocCustomer(v);
  const pros = $("fProspect").checked;
  if (!v.clientName || (!pros && (!v.plateNumber || !v.startDate))) { toast(pros ? "姓名要填" : "姓名、車牌、起保日要填"); return; }
  const term = termForSave(v.startDate);
  if (term.endDate && v.startDate && term.endDate <= v.startDate) { toast($("fOnly").checked ? "到期日要在起保日之後" : "任意險到期日要在起保日之後"); return; }
  const home = $("fHome").checked;
  const comp = home ? { ...compFields(false, true, ""), compulsoryFrom: "", compulsoryTo: "", compulsoryCompany: "" }
    : { ...compFields($("fHasComp").checked, $("fAligned").checked, term.compulsoryTo), compulsoryCompany: compCoInput() };
  const only = !home && $("fOnly").checked;
  // 原本有任意險的那筆要被改成單強：先問一次，免得任意險日期被蓋掉
  if (only && FORM.mode !== "edit") {
    const old = FORM.mode === "ai" ? (FORM.aiMode === "old" ? FORM.matched : null) : S.records.find(r => samePolicy(r, v));
    if (old && dueDate(old) && !isCompOnly(old) && !(await confirmBox("這筆改成單強？", `${escHtml(old.clientName || "")} ${escHtml(old.plateNumber || "")} 原本登記的不是單強（${recBrief(old)}），存檔後任意險日期會換成這次的強制險日期。`, "改成單強", true))) return;
  }
  const data = { ...v, policyKind: home ? "home" : "", compOnly: only, expiryDate: v.startDate, premium: v.fee, ...term, ...comp, note: $("fNote").value.trim(), prospect: pros };
  $("formSaveBtn").disabled = true;
  try {
    if (FORM.mode === "edit") {
      let note = "";
      if (FORM.photosChanged) {
        const cur = byId(FORM.editId);
        const list = FORM.photosReady ? FORM.photos : (await loadPhotos(cur || { id: FORM.editId })).concat(FORM.photos);
        const sp = await savePhotos(FORM.editId, (cur && cur.team) || S.team, list);
        Object.assign(data, sp.fields);
        if (sp.dropped) note = "（照片較多，已移除最舊的）";
      }
      await recordsCol.doc(FORM.editId).update(data);
      toast("已更新" + note);
    } else if (FORM.mode === "ai") {
      const it = FORM.item;
      const existId = FORM.aiMode === "old" && FORM.matched ? FORM.matched.id : null;
      if (FORM.coverage && coverageCount(FORM.coverage)) { data.coverage = FORM.coverage; data.coverageCount = coverageCount(FORM.coverage); }
      let note = "";
      const ref = existId ? recordsCol.doc(existId) : recordsCol.doc();
      let pay = null;
      if ((it && it.stored) || payForSave(it, 0, 0)) {
        const old = existId ? byId(existId) : null;
        const oldList = old ? await loadPhotos(old) : [];
        const policy = it && it.stored ? [it.stored].concat((it.extra || []).map(x => x.stored)) : [];
        pay = payForSave(it, oldList.length, policy.length);
        const list = oldList.concat(policy, pay ? pay.photos : []);
        const sp = await savePhotos(ref.id, (old && old.team) || S.team, list, policy.map((p, i) => oldList.length + i));
        if (existId) Object.assign(data, sp.fields); else data.photoCount = sp.fields.photoCount;
        if (pay) {
          const fitted = sp.list;
          data.payInfo = { ...pay.info, kinds: pay.kinds.slice(pay.kinds.length - fitted.length), sig: photoSig(fitted), short: "" };
        }
        note = sp.dropped ? "（照片較多，已移除最舊的照片）" : pay ? "，保單和繳費單已保存" : "，保單照片已保存";
      }
      if (existId) { await ref.update({ ...data, renewedAt: FV.serverTimestamp() }); toast((home ? `已更新${HOME_NAME}` : "已更新舊客戶") + note); }
      else { await ref.set({ ...data, team: S.team, createdAt: FV.serverTimestamp() }); toast((home ? `已另外建立${HOME_NAME}` : "已建立新客戶") + note); }
      // 跟保單一起選到的證件 → 存進資料卡（失敗不影響保單）
      if (it && (it.docs || []).length) saveItemProfile(ref.id, existId ? ((byId(existId) || {}).team || S.team) : S.team, it).catch(e => toast("證件存進資料卡失敗：" + e.message));
      // 存好後再建短網址（後台要確認這筆客戶存在）
      if (data.payInfo && data.payInfo.url) makeShortLink(S.user, ref.id, data.payInfo.url).then(sh => ref.update({ "payInfo.short": sh })).catch(() => {});
      logAi(it, v);
      it.status = "saved";
      $("formSaveBtn").disabled = false;
      nextFromQueue();
      return;
    } else {
      const exist = S.records.find(r => samePolicy(r, data));
      if (exist) { await recordsCol.doc(exist.id).update(data); toast(home ? `同車牌的${HOME_NAME}已更新` : "同車牌的舊客戶已更新"); }
      else { await recordsCol.add({ ...data, team: S.team, createdAt: FV.serverTimestamp() }); toast(home ? `已另外建立${HOME_NAME}` : "已建立新客戶"); }
    }
    resetForm(); showBuildSheet(false);
  } catch (err) { alert("存檔失敗：" + err.message); }
  $("formSaveBtn").disabled = false;
});
// 證件 → 資料卡：讀到的欄位只補空的（不蓋掉資料卡已經填好的），證件照片全部加進資料卡照片
async function saveItemProfile(id, team, it) {
  if (!it || !(it.docs || []).length) return;
  const ref = profilesCol.doc(id);
  const snap = await ref.get(), cur = snap.exists ? snap.data() : {};
  const data = { team, recordId: id, updatedAt: FV.serverTimestamp() };
  Object.entries(it.profile || {}).forEach(([k, v]) => { if (k[0] !== "_" && v && !cur[k]) data[k] = v; });
  await ref.set(data, { merge: true });
  for (const d of it.docs) await ref.collection("photos").add({ team, label: d.label, data: d.stored, createdAt: FV.serverTimestamp() });
  await recordsCol.doc(id).update({ hasProfile: true });
}
// 只拍了證件：先建客戶資料（沒有起保日 → 「未投保車險」），之後拍保單再補
async function saveDocCustomer(v) {
  const it = FORM.item;
  if (!v.clientName) { toast("姓名要填"); return; }
  const old = FORM.aiMode === "old" && FORM.matched ? FORM.matched : null;
  $("formSaveBtn").disabled = true;
  try {
    let id, team;
    if (old) {
      id = old.id; team = old.team || S.team;
      if (!old.plateNumber && v.plateNumber) await recordsCol.doc(id).update({ plateNumber: v.plateNumber });
    } else {
      const ref = recordsCol.doc(); id = ref.id; team = S.team;
      await ref.set({ clientName: v.clientName, plateNumber: v.plateNumber, vehicleType: v.vehicleType, company: "", startDate: "", expiryDate: "", fee: 0, premium: 0,
        note: $("fNote").value.trim(), team, hasProfile: true, createdAt: FV.serverTimestamp() });
    }
    await saveItemProfile(id, team, it);
    toast(old ? `證件已存進「${old.clientName || "客戶"}」的資料卡` : "已建立客戶資料，放在「未投保車險」");
    it.status = "saved";
    $("formSaveBtn").disabled = false;
    nextFromQueue();
  } catch (err) { alert("存檔失敗：" + err.message); $("formSaveBtn").disabled = false; }
}
function logAi(it, final) {
  if (!it || !it.parsed || !window.UISwitch) return;
  const p = it.parsed;
  const orig = { clientName: (p.clientName || "").trim(), plateNumber: (p.plateNumber || "").trim().toUpperCase(), company: cleanCompany(p.company || ""), startDate: cleanDate(p.startDate), fee: Number(p.fee) || 0, vehicleType: p.vehicleType || "" };
  const changed = Object.keys(orig).filter(k => k === "plateNumber" ? normPlate(orig[k]) !== normPlate(final[k]) : String(orig[k]) !== String(final[k])).length;
  UISwitch.logUsage(S.user, { kind: "ai", ms: it.ms || 0, changed, fields: 6 });
}

// 編輯：把一筆資料帶進同一張表
function editRecord(id) {
  const r = byId(id); if (!r) return;
  closeAll();
  if (isBiz(r)) { editBiz(r); return; }
  resetForm();
  FORM.mode = "edit"; FORM.editId = id; FORM.photos = []; FORM.photosChanged = false;
  setField("clientName", r.clientName); setField("plateNumber", r.plateNumber); setField("company", r.company);
  setField("startDate", r.startDate || r.expiryDate); setField("fee", recordFee(r) || ""); $("fType").value = isCar(r) ? "汽車 🚗" : "機車 🛵";
  setHome(isHome(r)); setComp(compState(r)); setTerm(recordTerm(r)); setOnly(isCompOnly(r)); FORM.preOnly = null; $("fCCo").value = compState(r).has ? "" : compCoOf(r); $("fNote").value = r.note || r.coverageDetails || ""; $("fProspect").checked = !!r.prospect; renderPros();
  $("formTitle").textContent = `編輯：${r.clientName || ""}`; $("formCancelBtn").textContent = "取消"; $("formSaveBtn").textContent = "更新儲存";
  $("fPhotosWrap").classList.remove("hidden");
  if (photoCountOf(r)) $("fPhotos").innerHTML = '<span class="muted" style="font-size:12px">照片載入中…</span>'; else renderFormPhotos();
  FORM.photosReady = !photoCountOf(r);
  loadPhotos(r).then(l => { if (FORM.editId !== id) return; FORM.photos = l.concat(FORM.photos); FORM.photosReady = true; renderFormPhotos(); })
    .catch(() => { if (FORM.editId === id) $("fPhotos").innerHTML = '<span class="muted" style="font-size:12px">照片載入失敗，這次編輯不會動到照片</span>'; });
  if (useSheet()) showBuildSheet(true); else window.scrollTo({ top: 0, behavior: "smooth" });
}
function renderFormPhotos() {
  $("fPhotos").innerHTML = FORM.photos.map((p, i) => `<div class="thumb"><img src="${p}" data-i="${i}" alt="照片 ${i + 1}"><button type="button" class="del" data-del="${i}" aria-label="刪除照片">×</button></div>`).join("") +
    `<button type="button" class="add-thumb" id="fAddPhoto">＋ 新增</button>`;
}
$("fPhotos").addEventListener("click", (e) => {
  const d = e.target.closest("[data-del]"); if (d) { FORM.photos.splice(Number(d.dataset.del), 1); FORM.photosChanged = true; renderFormPhotos(); return; }
  const img = e.target.closest("img[data-i]"); if (img) { openLightbox(FORM.photos, Number(img.dataset.i)); return; }
  if (e.target.closest("#fAddPhoto")) pickPhotos((list) => { FORM.photos.push(...list); FORM.photosChanged = true; renderFormPhotos(); });
});
let photoCb = null;
function pickPhotos(cb) { photoCb = cb; $("photoInput").value = ""; $("photoInput").click(); }
$("photoInput").addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []); if (!files.length || !photoCb) return;
  const out = []; for (const f of files) out.push(await compressImage(f, 1000, 0.7));
  photoCb(out, files); photoCb = null;
});

// ---------- 建檔時拍繳費單：條碼、QR Code 分開拍，各自辨識、各自重拍；存檔時一起存 ----------
function renderPayBox() {
  const el = $("fPay"), it = FORM.item;
  if (FORM.mode !== "ai" || !it || it.kind === "doc") { el.classList.add("hidden"); el.innerHTML = ""; return; }
  const p = it.pay || {}, bar = p.bar, qr = p.qr;
  el.className = "pay-box" + (bar && bar.info && bar.info.ok && qr && qr.url ? " ok" : "");
  let barHtml, qrHtml;
  if (!bar) barHtml = `<button type="button" class="btn" data-shot="bar">📷 拍超商條碼</button>`;
  else if (bar.busy) barHtml = `<div class="s">正在讀條碼…</div>`;
  else {
    const i = bar.info;
    barHtml = `<div class="pay-res"><img src="${bar.barcodeUrl || bar.stored}" alt="超商條碼" data-pv="bar"><div class="s">${i.ok
      ? `✓ 3 段條碼驗算通過<br>NT$${i.amount.toLocaleString()}${i.deadline ? `・期限 ${fmtMD(i.deadline)}` : ""}${i.plan ? `<br>已用「原投保組合」${(i.others || []).length ? `（建議組合 NT$${i.others.map(n => n.toLocaleString()).join("／")} 沒用）` : ""}` : ""}`
      : `⚠️ 條碼沒辦法確認（${escHtml(i.reason || "")}），請靠近一點、對準 3 條條碼重拍`}</div></div>
      <div class="row" style="gap:8px"><button type="button" class="btn2 btn-sm" style="flex:1" data-shot="bar">重拍條碼</button><button type="button" class="btn2 btn-sm" style="flex:1" data-del="bar">移除</button></div>`;
  }
  if (!qr) qrHtml = `<button type="button" class="btn" data-shot="qr">📷 拍 QR Code</button>`;
  else if (qr.busy) qrHtml = `<div class="s">正在讀 QR Code…</div>`;
  else qrHtml = `<div class="pay-res"><img src="${qr.stored}" alt="QR Code" data-pv="qr"><div class="s">${qr.url ? "✓ 已讀到繳費網址（存檔後縮成短網址）" : "⚠️ 沒讀到 QR Code，請靠近一點、讓 QR Code 佔畫面大一點重拍"}</div></div>
      <div class="row" style="gap:8px"><button type="button" class="btn2 btn-sm" style="flex:1" data-shot="qr">重拍 QR Code</button><button type="button" class="btn2 btn-sm" style="flex:1" data-del="qr">移除</button></div>`;
  el.innerHTML = `<b>繳費單</b><div class="s">條碼和 QR Code 分開拍，哪個沒讀到就只重拍那個。</div>
    <div class="pay-part${bar && bar.info && bar.info.ok ? " ok" : ""}"><div class="pt">超商條碼${bar && bar.info && bar.info.ok ? " ✓" : ""}</div>${barHtml}</div>
    <div class="pay-part${qr && qr.url ? " ok" : ""}"><div class="pt">QR Code（線上繳費）${qr && qr.url ? " ✓" : ""}</div>${qrHtml}</div>`;
}
$("fPay").addEventListener("click", (e) => {
  const it = FORM.item; if (!it) return;
  it.pay = it.pay || {};
  const pv = e.target.closest("[data-pv]");
  if (pv) { const x = it.pay[pv.dataset.pv]; openLightbox([x.barcodeUrl, x.stored].filter(Boolean), 0); return; }
  const del = e.target.closest("[data-del]"); if (del) { it.pay[del.dataset.del] = null; renderPayBox(); return; }
  const shot = e.target.closest("[data-shot]"); if (!shot) return;
  const kind = shot.dataset.shot;
  pickPhotos(async (list, files) => {
    const stored = list[0], orig = files && files[0]; if (!stored) return;
    it.pay[kind] = { stored, busy: true }; if (FORM.item === it) renderPayBox();
    if (kind === "bar") {
      let info, barcodeUrl = "";
      try {
        info = await readStoreBarcode([orig, stored], apiKey());
        if (info.ok) barcodeUrl = URL.createObjectURL(await storeBarcodeFile(info, "繳費"));
      } catch (err) { info = { ok: false, segs: [], reason: err.message || "辨識失敗" }; }
      it.pay.bar = { stored, info, barcodeUrl };
    } else {
      let url = ""; try { url = await readQRUrl([orig, stored]); } catch (err) {}
      it.pay.qr = { stored, url };
    }
    if (FORM.item === it) renderPayBox();
  });
});
// 存檔用：要附加的照片（條碼、QR 各一張），以及對應的 payInfo 內容
function payForSave(it, oldCount, policyCount) {
  const p = it && it.pay; if (!p) return null;
  const bar = p.bar && !p.bar.busy ? p.bar : null, qr = p.qr && !p.qr.busy ? p.qr : null;
  const photos = [bar && bar.stored, qr && qr.stored].filter(Boolean);
  if (!photos.length) return null;
  const bi = bar ? bar.info : { ok: false, segs: [], reason: "沒拍條碼" };
  const info = { rule: PAY_RULE, plan: bi.plan || "", ok: !!bi.ok, segs: bi.segs || [], amount: bi.amount || 0, deadline: bi.deadline || "", reason: bi.ok ? "" : (bi.reason || ""), url: (qr && qr.url) || "", short: "" };
  return { photos, kinds: Array(oldCount).fill("other").concat(Array(policyCount || 0).fill("policy"), photos.map(() => "payslip")), info };
}

// ---------- AI 拍照：排隊讀取 ----------
const QUEUE = [];
let qBusy = false;
function needKey() {
  if (apiKey()) return false;
  alert("還沒有 AI 金鑰，請到「選單 › AI 金鑰」設定"); openSettings(); return true;
}
$("aiCameraBtn").addEventListener("click", () => { if (!needKey()) { POLICY_FOR = null; $("camInput").value = ""; $("camInput").click(); } });
$("aiAlbumBtn").addEventListener("click", () => { if (!needKey()) { POLICY_FOR = null; $("albumInput").value = ""; $("albumInput").click(); } });
// 手機按「拍保單建檔」：直接開 iPhone 原生選單（照片圖庫／拍照／選擇檔案），可多選
$("mobCameraBtn").addEventListener("click", () => { if (!needKey()) { POLICY_FOR = null; $("albumInput").value = ""; $("albumInput").click(); } });
$("dropZone").addEventListener("click", (e) => { if (e.target === $("dropZone") && !needKey()) { $("albumInput").value = ""; $("albumInput").click(); } });
$("camInput").addEventListener("change", (e) => addFiles(e.target.files));
$("albumInput").addEventListener("change", (e) => addFiles(e.target.files));
["dragenter", "dragover"].forEach(t => $("dropZone").addEventListener(t, (e) => { e.preventDefault(); $("dropZone").classList.add("over"); }));
["dragleave", "drop"].forEach(t => $("dropZone").addEventListener(t, (e) => { e.preventDefault(); $("dropZone").classList.remove("over"); }));
$("dropZone").addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
document.addEventListener("paste", (e) => {
  if (layers.length) return;
  const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith("image/") || isPdf(f));
  if (files.length) { e.preventDefault(); addFiles(files); }
});
let qSeq = 0, POLICY_FOR = null;
// 「補車險」：幫這位客戶拍保單，存檔時直接更新這位（不用再比對）
function addPolicyFor(id) {
  if (needKey()) return;
  POLICY_FOR = id; $("albumInput").value = ""; $("albumInput").click();
}
async function addFiles(fileList) {
  const picked = Array.from(fileList || []).filter(f => f.type.startsWith("image/") || !f.type || isPdf(f));
  if (!picked.length || needKey()) return;
  const target = POLICY_FOR, fromBiz = !!S.biz; POLICY_FOR = null;
  // PDF 先選頁，選到的頁變成照片，後面都一樣
  const files = [];
  for (const f of picked) { if (isPdf(f)) files.push(...await pdfToImages(f)); else files.push(f); }
  if (!files.length) return;
  // 一次選多張＝同一位客戶的多頁保單：第 1 張讀客戶資料，全部一起讀投保內容
  QUEUE.push({ id: ++qSeq, file: files[0], extraFiles: files.slice(1), files, fromPdf: files.some(f => f.fromPdf), bizHint: fromBiz && !target, status: "wait", thumb: "", stored: "", parsed: null, warn: new Set(), ms: 0, target });
  renderQueue();
  // 表單空著就直接打開第一張
  if (!(FORM.mode === "ai" && FORM.item) && !(FORM.dirty && FORM.mode !== "ai") && !GF.dirty && !GF.editId) loadItem(QUEUE.find(q => q.status === "wait" || q.status === "reading" || q.status === "done"));
  processQueue();
}
async function processQueue() {
  if (qBusy) return; qBusy = true;
  try {
    for (;;) {
      const it = QUEUE.find(q => q.status === "wait"); if (!it) break;
      await readItem(it);
    }
  } finally { qBusy = false; }
}
async function readItem(it) {
  if (it.kind === "biz") it.kind = undefined;   // 重試：重新判斷
  it.status = "reading"; renderQueue(); if (FORM.item === it && !GF.item) renderItemState();
  const t0 = performance.now();
  try {
    const img = await loadImage(it.file);
    it.stored = drawJpeg(img, 1000, 0.7);       // 存檔＆送 AI 用同一張，只壓縮一次
    it.thumb = drawJpeg(img, 240, 0.6);
    renderQueue();
    const key = apiKey();
    // 車險還是團險・其他：在團險分頁上傳就先判斷；在車險分頁邊讀邊判斷，不拖慢車險
    let kindP = null;
    if (it.forceKind && it.forceKind !== "car") { await readBiz(it, key, it.forceKind, t0); return; }
    if (!it.forceKind && !it.target && bizOn()) {
      kindP = detectKind(key, it.stored).catch(() => it.bizHint ? "group" : "car");
      if (it.bizHint) { const k = await kindP; if (k !== "car") { await readBiz(it, key, k, t0); return; } kindP = null; it.bizHint = false; if (FORM.item === it) loadItem(it); }
    }
    it.docs = it.docs || [];
    // 一起選的其他張：先分辨是證件還是保單其他頁（證件 → 資料卡；保單頁 → 投保內容）
    const extraDone = [];
    if (it.extraFiles && it.extraFiles.length) {
      it.extra = it.extra || [];
      for (const f of it.extraFiles) {
        const stored = drawJpeg(await loadImage(f), 1000, 0.7);
        extraDone.push(geminiCall(key, PROFILE_AI_PROMPT, stored, 600).catch(() => ({})).then(p => {
          if (isDocType(p && p.docType)) { it.docs.push({ stored, label: DOC_LABEL[p.docType], prof: p }); return; }
          const page = { stored, coverage: null };
          it.extra.push(page);
          geminiCall(key, COVERAGE_PROMPT, page.stored, 700).then(normalizeCoverage).catch(() => ({})).then(c => {
            page.coverage = c;
            if (FORM.item === it) { FORM.coverage = itemCoverage(it); renderCoverage(); renderPages(); if (it.status === "done") { applyKind(it); refreshMatch(); } }
          });
          if (FORM.item === it) renderPages();
        }));
      }
      it.extraFiles = null;
    }
    const covP = geminiCall(key, COVERAGE_PROMPT, it.stored, 700).then(normalizeCoverage).catch(() => ({}));
    covP.then(c => { if (it.kind === "doc" || it.mainWasDoc) return; it.coverage = c; if (FORM.item === it) { FORM.coverage = itemCoverage(it); renderCoverage(); } });
    let parsed = await geminiCall(key, POLICY_PROMPT, it.stored, 500, (txt) => { if (FORM.item === it && !/"docType":"(?!policy)/.test(txt)) fillPartial(partialFields(txt)); });
    if (kindP) { const k = await kindP; if (k !== "car") { await Promise.all(extraDone); await readBiz(it, key, k, t0); return; } }
    await Promise.all(extraDone);
    if (isDocType(parsed.docType)) {
      // 第一張是證件：證件內容存進資料卡；有一起選到保單就改用那張當保單，沒有就只建客戶資料
      it.mainWasDoc = true;
      const prof = await geminiCall(key, PROFILE_AI_PROMPT, it.stored, 600).catch(() => ({ docType: parsed.docType }));
      it.docs.unshift({ stored: it.stored, label: DOC_LABEL[isDocType(prof.docType) ? prof.docType : parsed.docType], prof });
      const pol = (it.extra || []).shift();
      if (pol) {
        it.stored = pol.stored;
        parsed = await geminiCall(key, POLICY_PROMPT, it.stored, 500);
        it.coverage = pol.coverage || await geminiCall(key, COVERAGE_PROMPT, it.stored, 700).then(normalizeCoverage).catch(() => ({}));
      } else { it.kind = "doc"; it.stored = ""; it.coverage = null; it.extra = []; }
    } else it.coverage = it.coverage || await covP;
    if (it.docs.length) it.profile = profileFromAi(it.docs.map(d => d.prof), S.team);
    it.kind = it.kind || "policy";
    it.ms = Math.round(performance.now() - t0);
    it.parsed = parsed; it.warn = it.kind === "doc" ? new Set() : checkPolicy(parsed); it.status = "done";
    $("aiStat").textContent = `上一張讀完 ${(it.ms / 1000).toFixed(1)} 秒`;
    renderQueue();
    if (FORM.item === it) applyParsed(it);
    else if (!FORM.item && !(FORM.dirty && FORM.mode !== "ai") && !GF.dirty && !GF.editId) loadItem(it);
  } catch (err) {
    it.status = "error"; it.error = err.message; renderQueue();
    if (FORM.item === it) { if (GF.item === it) loadBizItem(it); else renderItemState(); }
    toast("辨識失敗：" + err.message);
  }
}
function renderQueue() {
  const q = QUEUE.filter(x => x.status !== "saved" && x.status !== "skipped");
  $("aiQueue").classList.toggle("hidden", !q.length);
  $("aiQueue").innerHTML = q.map((x, i) => {
    const st = x.status === "reading" ? '<span class="chip" style="background:rgba(255,255,255,.18)">讀取中…</span>' : x.status === "done" ? `<span class="chip chip-green">讀完 ${(x.ms / 1000).toFixed(1)} 秒</span>` : x.status === "error" ? '<span class="chip chip-red">失敗，點我重試</span>' : '<span class="chip chip-gray">排隊中</span>';
    return `<div class="qitem ${FORM.item === x ? "active" : ""}" data-q="${x.id}"><div class="${x.status === "reading" ? "scan" : ""}">${x.thumb ? `<img src="${x.thumb}" alt="保單 ${i + 1}">` : '<div style="height:90px;border-radius:6px;background:#cbd5e1"></div>'}</div><div class="row" style="justify-content:space-between"><b>${x.kind === "doc" ? "證件" : "保單"} ${i + 1}${(x.extra || []).length + (x.extraFiles || []).length ? `・${1 + (x.extra || []).length + (x.extraFiles || []).length} 頁` : ""}</b>${st}</div></div>`;
  }).join("");
}
$("aiQueue").addEventListener("click", (e) => {
  const el = e.target.closest("[data-q]"); if (!el) return;
  const it = QUEUE.find(x => x.id === Number(el.dataset.q)); if (!it) return;
  if (it.status === "error") { it.status = "wait"; processQueue(); }
  loadItem(it);
});
function loadItem(it) {
  if (!it) return;
  resetForm();
  FORM.mode = "ai"; FORM.item = it; FORM.coverage = itemCoverage(it);
  if (it.kind === "biz" || (it.bizHint && !it.kind && !it.parsed && it.forceKind !== "car")) {
    loadBizItem(it); renderQueue();
    if (useSheet()) showBuildSheet(true);
    return;
  }
  showForm(false);
  $("formCancelBtn").textContent = "略過"; $("formSaveBtn").textContent = useSheet() ? "確認存檔" : "確認存檔（Enter）";
  renderItemState(); renderPayBox(); renderPages();
  if (it.status === "done") applyParsed(it);
  renderQueue();
  if (useSheet()) showBuildSheet(true);
}
function renderItemState() {
  const it = FORM.item; if (!it) return;
  const n = QUEUE.filter(x => x.status !== "saved" && x.status !== "skipped").indexOf(it) + 1;
  $("formTitle").textContent = it.status === "reading" || it.status === "wait" ? `AI 讀取中…（第 ${n} 位）` : it.status === "error" ? `第 ${n} 張讀取失敗` : it.kind === "doc" ? `確認客戶資料（證件 ${n}）` : `確認保單 ${n}`;
  if (it.status === "error") { $("formHint").className = "hint warn"; $("formHint").textContent = "讀取失敗：" + (it.error || "") + "。可以直接手動填，或點上方縮圖重試。"; }
}
function fillPartial(p) {
  Object.entries({ clientName: p.clientName, plateNumber: p.plateNumber, company: p.company }).forEach(([k, v]) => {
    if (v && !FORM.touched.has(k)) setField(k, k === "plateNumber" ? String(v).toUpperCase() : k === "company" ? cleanCompany(v) : v);
  });
}
// 拍到的是證件（不是保單）：先建客戶資料，起保日、保費之後補
function setDocMode(on) {
  $("entryForm").classList.toggle("doc-mode", on);
  ["fCompany", "fStart", "fPlate"].forEach(id => { $(id).required = !on; });
  $("fPlate").closest(".field").querySelector("span").textContent = on ? "車牌（行照上有就會帶入）" : "車牌 *";
  $("modeSeg").querySelector('[data-mode="old"]').textContent = on ? "已有的客戶" : "舊客戶續保";
}
function renderDocs() {
  const el = $("fDocs"), it = FORM.item;
  if (FORM.mode !== "ai" || !it || !(it.docs || []).length) { el.classList.add("hidden"); el.innerHTML = ""; return; }
  const pr = it.profile || {};
  const rows = [["pIdNo", "身分證／居留證"], ["pBirth", "生日"], ["pGender", "性別"], ["pAddress", "地址"], ["pOwner", "車主"], ["pModel", "廠牌"], ["pMfg", "出廠"], ["pCc", "排氣量"]].filter(([k]) => pr[k]);
  el.classList.remove("hidden");
  el.innerHTML = `<div class="dh"><b>證件 ${it.docs.length} 張 → 自動存進「資料卡」</b></div>
    <div class="dthumbs">${it.docs.map((d, i) => `<figure><img src="${d.stored}" data-dv="${i}" alt="${escHtml(d.label)}"><figcaption>${escHtml(d.label)}</figcaption></figure>`).join("")}</div>
    ${rows.length ? `<div class="dkv">${rows.map(([k, l]) => `<span>${l}</span><b class="${k === "pIdNo" ? "mono" : ""}">${escHtml(pr[k])}</b>`).join("")}</div>` : ""}
    <div class="s">${it.kind === "doc" ? "還沒有車險，會放在「未投保車險」分類。之後拍保單，系統會自動對到這位客戶補上。" : "存檔時一起存進這位客戶的資料卡，之後可在資料卡修改。"}</div>`;
}
$("fDocs").addEventListener("click", (e) => { const img = e.target.closest("[data-dv]"); if (img && FORM.item) openLightbox(FORM.item.docs.map(d => d.stored), Number(img.dataset.dv)); });
function applyDocItem(it) {
  const pr = it.profile || {};
  const set = (k, v) => { if (v && !FORM.touched.has(k)) setField(k, v); };
  set("clientName", pr.pName); set("plateNumber", pr.pPlate);
  if (pr._veh && !FORM.touched.has("vehicleType")) $("fType").value = pr._veh;
  setDocMode(true); renderDocs(); renderCoverage(); renderPages(); renderPayBox();
  refreshMatch();
  const n = QUEUE.filter(x => x.status !== "saved" && x.status !== "skipped").indexOf(it) + 1;
  $("formTitle").textContent = `確認客戶資料（證件 ${n}）`;
  $("formSaveBtn").textContent = "建立客戶資料";
}
function applyParsed(it) {
  if (it.kind === "doc") return applyDocItem(it);
  setDocMode(false); renderDocs();
  const p = it.parsed || {};
  const set = (k, v) => { if (!FORM.touched.has(k)) setField(k, v); };
  set("clientName", (p.clientName || "").trim());
  set("plateNumber", (p.plateNumber || "").trim().toUpperCase());
  set("company", cleanCompany(p.company || ""));
  set("startDate", cleanDate(p.startDate));
  set("fee", Number(p.fee) || "");
  if (!FORM.touched.has("vehicleType")) $("fType").value = String(p.vehicleType || "").includes("汽") ? "汽車 🚗" : "機車 🛵";
  setComp(compFromAi(p));
  if (!FORM.touched.has("endDate") && !FORM.touched.has("compTo")) {
    const has = $("fHasComp").checked;
    setTerm({ end: cleanDate(p.endDate), cFrom: has ? cleanDate(p.compulsoryStartDate || "") : "", cTo: has ? cleanDate(p.compulsoryEndDate || "") : "" });
  } else syncTerm("start");
  markWarn(it.warn);
  FORM.coverage = itemCoverage(it) || FORM.coverage; renderCoverage(); renderPages();
  $("fToBiz").classList.toggle("hidden", !bizOn() || !!it.target);
  renderItemState(); applyKind(it); refreshMatch();
  if (FORM.aiMode === "old" && FORM.matched) { if (FORM.matched.plateNumber) $("fPlate").value = FORM.matched.plateNumber; }
  const warnN = it.warn.size;
  $("formTitle").textContent += warnN ? `（${warnN} 個欄位請看一眼）` : "";
}
function renderCoverage() {
  const el = $("fCoverage");
  if (FORM.mode !== "ai" || (FORM.item && FORM.item.kind === "doc")) { el.classList.add("hidden"); return; }
  el.classList.remove("hidden");
  const it = FORM.item, pages = 1 + ((it && it.extra) || []).length;
  if (!FORM.coverage || (it && (it.extra || []).some(x => !x.coverage))) { el.textContent = "投保內容讀取中…"; return; }
  const chips = coverageChips(FORM.coverage);
  const head = pages > 1 ? `投保內容（${pages} 頁一起讀）` : "投保內容";
  el.textContent = chips.length ? `${head}：${chips.length} 項（${chips.join("、")}）` : `${head}：沒讀到險種，存檔後可在「投保內容」補上`;
}
// 第 1 頁＋加拍的頁面，讀到的投保內容合併
function itemCoverage(it) {
  if (!it || !it.coverage) return null;
  return (it.extra || []).length ? mergeCoverage([it.coverage].concat(it.extra.map(x => x.coverage))) : it.coverage;
}
// 保單一張拍不完：加拍第 2 頁以後（跟繳費單分開）
function renderPages() {
  const el = $("fPages"), it = FORM.item;
  if (FORM.mode !== "ai" || !it || !it.stored || it.kind === "doc") { el.classList.add("hidden"); el.innerHTML = ""; return; }
  el.classList.remove("hidden");
  const ex = it.extra || [];
  el.innerHTML = ex.map((x, i) => `<span class="chip"><img src="${x.stored}" alt="保單第 ${i + 2} 頁" data-pv="${i}">保單第 ${i + 2} 頁 ${x.coverage ? "✓" : "讀取中…"}<button type="button" class="x" data-pdel="${i}" aria-label="刪除">✕</button></span>`).join("")
    + (ex.length ? "" : "保單一張拍不完？")
    + `<button type="button" class="lnk" data-padd>＋ ${ex.length ? `第 ${ex.length + 2} 頁` : "加拍保單第 2 頁"}</button>`;
}
$("fPages").addEventListener("click", (e) => {
  const it = FORM.item; if (!it) return;
  it.extra = it.extra || [];
  const pv = e.target.closest("[data-pv]"); if (pv) { openLightbox(it.extra.map(x => x.stored), Number(pv.dataset.pv)); return; }
  const del = e.target.closest("[data-pdel]");
  if (del) { it.extra.splice(Number(del.dataset.pdel), 1); if (FORM.item === it) { FORM.coverage = itemCoverage(it); renderCoverage(); renderPages(); } return; }
  if (!e.target.closest("[data-padd]") || needKey()) return;
  pickPhotos((list) => {
    for (const stored of list) {
      const page = { stored, coverage: null };
      it.extra.push(page);
      geminiCall(apiKey(), COVERAGE_PROMPT, stored, 700).then(normalizeCoverage).catch(() => ({})).then(c => {
        page.coverage = c;
        if (FORM.item === it) { FORM.coverage = itemCoverage(it); renderCoverage(); renderPages(); if (it.status === "done") { applyKind(it); refreshMatch(); } }
      });
    }
    if (FORM.item === it) { renderCoverage(); renderPages(); }
  });
});
function nextFromQueue() {
  const nx = QUEUE.find(x => x.status === "done") || QUEUE.find(x => x.status === "reading" || x.status === "wait");
  if (nx) loadItem(nx); else { resetForm(); showBuildSheet(false); }
}
window.addEventListener("beforeunload", (e) => { if (QUEUE.some(x => x.status === "done" || x.status === "reading" || x.status === "wait")) { e.preventDefault(); e.returnValue = ""; } });

// ---------- 客戶詳細（抽屜） ----------
let DR = null;   // { L, id, tab }
function openDrawer(id, tab) {
  const r = byId(id); if (!r) return;
  if (DR) closeLayer(DR.L);
  const L = openLayer("drawer", `<div class="drawer-head" id="drHead"></div>
    <div class="tabs" id="drTabs">${isBiz(r) ? "" : '<button type="button" data-tab="profile">資料卡</button>'}<button type="button" data-tab="coverage">投保內容</button><button type="button" data-tab="photos">${isBiz(r) ? "文件" : "照片"}</button><button type="button" data-tab="log">紀錄</button></div>
    <div class="drawer-body" id="drBody"></div>`, () => { DR = null; });
  DR = { L, id, tab: tab || (isBiz(r) ? "coverage" : "profile") };
  if (DR.tab !== "photos") prefetchPhotos(r);
  L.el.querySelector("#drTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { DR.tab = b.dataset.tab; renderDrawerBody(); } });
  renderDrawerHead(); renderDrawerBody();
}
function refreshOpenDrawer() { if (DR) { if (!byId(DR.id)) { closeLayer(DR.L); return; } renderDrawerHead(); if (DR.tab === "log" || (DR.tab === "coverage" && isBiz(byId(DR.id)))) renderDrawerBody(); } }
function renderDrawerHead() {
  const r = byId(DR.id), n = daysLeft(r), el = DR.L.el.querySelector("#drHead");
  const chip = n === null || r.deletedAt ? "" : isPaid(r) ? '<span class="chip chip-green">✓ 已繳費</span>' : `<span class="chip ${n < 0 ? "chip-red" : n <= 7 ? "chip-orange" : "chip-blue"}">${dueLabel(n)}</span>`;
  el.innerHTML = `<div class="drawer-title"><div><h2>${escHtml(r.clientName || "（無姓名）")} <span class="mono" style="font-size:16px;color:#cbd5e1">${escHtml(isBiz(r) ? r.taxId || "" : r.plateNumber || "")}</span></h2>
    <div class="muted" style="font-size:13px;margin-top:4px">${vehName(r)} · ${escHtml(r.company || "-")} · ${recordFee(r) ? "NT$ " + recordFee(r).toLocaleString() : "保費未填"} · 起保 ${fmtYMD(dueDate(r))} ${chip}</div></div>
    <button type="button" class="x-btn" data-close aria-label="關閉">×</button></div>
    ${r.deletedAt ? `<div class="nr-banner"><b>不續保</b> · 還剩 ${trashLeft(r)} 天自動刪除<br>${escHtml(notRenewReasonText(r) ? "原因：" + notRenewReasonText(r) : "（沒填原因）")}<div class="muted" style="font-size:12px">${fmtStamp(r)} ${escHtml(PEOPLE[r.deletedBy] || r.deletedBy || "")}放入</div></div>
    <div class="drawer-acts"><button type="button" class="btn btn-sm" data-d="restore">救回</button><button type="button" class="btn2 btn-sm btn-ghost-red" data-d="purge">永久刪除</button></div>`
    : `<div class="drawer-acts">
      <button type="button" class="btn2 btn-sm btn-notice" data-d="notice">複製通知</button>
      ${paidBtn(r, "data-d")}
      <button type="button" class="btn2 btn-sm" data-d="edit">編輯</button>
      ${canMove() && !isBiz(r) ? '<button type="button" class="btn2 btn-sm" data-d="move">移到誰的客戶</button>' : ""}
      <button type="button" class="btn2 btn-sm btn-ghost-red" data-d="delete">不續保</button></div>`}`;
  el.querySelector("[data-close]").addEventListener("click", () => closeLayer(DR.L));
  el.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", () => {
    const a = b.dataset.d, id = DR.id;
    if (a === "notice") openNotice(id); else if (a === "renew") openRenew(id); else if (a === "edit") editRecord(id);
    else if (a === "delete") deleteRecord(id); else if (a === "move") openMove(id);
    else if (a === "restore") restoreRecord(id);
    else if (a === "purge") purgeRecord(id).then(ok => { if (ok && DR) closeLayer(DR.L); });
  }));
}
function renderDrawerBody() {
  DR.L.el.querySelectorAll("#drTabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === DR.tab));
  const body = DR.L.el.querySelector("#drBody");
  body.onclick = null; PROF = null;
  ({ profile: tabProfile, coverage: tabCoverage, photos: tabPhotos, log: tabLog })[DR.tab](body, byId(DR.id));
}

// 資料卡
const PF = [["pName", "姓名"], ["pBirth", "生日（民國）"], ["pIdNo", "身分證／居留證", "mono"], ["pGender", "性別"], ["pPhone", "手機", "mono"], ["pLine", "LINE ID"], ["pEmail", "Email"], ["pAddress", "地址"],
  ["pOwner", "車主"], ["pPlate", "車牌", "mono"], ["pModel", "廠牌／型式"], ["pMfg", "出廠年月（西元）"], ["pCc", "排氣量"], ["pIssue", "發照日期"], ["pEngine", "引擎號碼", "mono"], ["pChassis", "車身號碼", "mono"]];
const PROF_SOURCES = ["轉介紹", "網路", "自己客戶", "其他"];
let PROF = null;
async function tabProfile(body, r) {
  PROF = { id: r.id, team: r.team || S.team, photos: [], deleted: [], source: "", showId: false };
  const inp = ([k, l, cls]) => k === "pGender" ? `<label class="field"><span>${l}</span><select class="inp" id="${k}"><option value=""></option><option>男</option><option>女</option></select></label>`
    : `<label class="field"><span>${l}</span><input class="inp ${cls || ""}" id="${k}"></label>`;
  body.innerHTML = `<div class="row" style="flex-wrap:wrap"><button type="button" class="btn2 btn-sm" id="pSnap">拍身分證／行照</button><button type="button" class="btn2 btn-sm" id="pAlbum">從相簿選</button><span class="muted" style="font-size:12px" id="pMsg">AI 讀完自動填入，可再修改</span></div>
    <div class="photos" id="pPhotos"><span class="muted" style="font-size:12px">載入中…</span></div>
    <div class="sec">基本資料</div><div class="g2">${PF.slice(0, 8).map(inp).join("")}</div>
    <div class="sec">客戶來源</div><div class="row" style="flex-wrap:wrap" id="pSources">${PROF_SOURCES.map(s => `<button type="button" class="pill" data-src="${s}">${s}</button>`).join("")}</div>
    <div class="g2"><label class="field"><span>介紹人</span><input class="inp" id="pReferrer"></label><label class="field"><span>備註</span><input class="inp" id="pNote" placeholder="例：只用 LINE 聯絡"></label></div>
    <div class="sec">車籍資料（行照）</div><div class="g2">${PF.slice(8).map(inp).join("")}</div>
    <div class="modal-acts"><button type="button" class="btn" id="pSave">儲存資料卡</button></div>`;
  const q = (id) => body.querySelector("#" + id);
  q("pName").value = r.clientName || ""; q("pPlate").value = r.plateNumber || "";
  q("pBirth").placeholder = PROF.team === "hoang" ? "例：820417" : "例：82/04/17";
  const renderSrc = () => body.querySelectorAll("#pSources [data-src]").forEach(b => b.classList.toggle("on", b.dataset.src === PROF.source));
  const renderPh = () => {
    q("pPhotos").innerHTML = PROF.photos.length ? PROF.photos.map((p, i) => `<div class="thumb"><img src="${p.data}" data-i="${i}" alt="${escHtml(p.label)}"><button type="button" class="del" data-del="${i}" aria-label="刪除">×</button><span class="lbl">${escHtml(p.label)}</span></div>`).join("") : '<span class="muted" style="font-size:12px">還沒有證件照片</span>';
  };
  q("pSources").addEventListener("click", (e) => { const b = e.target.closest("[data-src]"); if (b) { PROF.source = PROF.source === b.dataset.src ? "" : b.dataset.src; renderSrc(); } });
  q("pPhotos").addEventListener("click", async (e) => {
    const d = e.target.closest("[data-del]");
    if (d) { const i = Number(d.dataset.del); if (!(await confirmBox("刪除照片", `刪除這張「${escHtml(PROF.photos[i].label)}」？按儲存後生效。`, "刪除", true))) return; if (PROF.photos[i].id) PROF.deleted.push(PROF.photos[i].id); PROF.photos.splice(i, 1); renderPh(); return; }
    const img = e.target.closest("img[data-i]"); if (img) openLightbox(PROF.photos.map(p => p.data), Number(img.dataset.i));
  });
  q("pSnap").addEventListener("click", () => { if (!needKey()) { $("profCamInput").value = ""; $("profCamInput").click(); } });
  q("pAlbum").addEventListener("click", () => { if (!needKey()) { $("profAlbumInput").value = ""; $("profAlbumInput").click(); } });
  PROF.handle = async (files) => {
    for (const f of files) {
      q("pMsg").textContent = "辨識中…";
      const img = await loadImage(f);
      const stored = drawJpeg(img, 1200, 0.72);
      let label = "證件";
      try {
        const p = await geminiCall(apiKey(), PROFILE_AI_PROMPT, stored, 600);
        label = DOC_LABEL[p.docType] || "證件";
        const put = (id, v) => { v = String(v || "").trim(); if (v) q(id).value = v; };
        put("pName", p.name); put("pBirth", fmtBirthFor(PROF.team, p.birthday));
        if (p.docType !== "license") put("pAddress", p.address);
        if (p.gender && /[男女]/.test(p.gender)) q("pGender").value = p.gender.includes("男") ? "男" : "女";
        if (p.idNumber && /[A-Z][0-9A-Z][0-9]{8}/i.test(p.idNumber.replace(/\s/g, ""))) q("pIdNo").value = p.idNumber.replace(/\s/g, "").toUpperCase();
        put("pOwner", p.owner); put("pPlate", (p.plate || "").toUpperCase()); put("pModel", p.model); put("pMfg", toWesternDate(p.mfgDate, true));
        put("pCc", p.cc); put("pIssue", p.issueDate); put("pEngine", p.engineNo); put("pChassis", p.chassisNo);
        q("pMsg").textContent = `已讀到「${label}」並填入，請核對後按儲存`;
      } catch (e) { q("pMsg").textContent = "辨識失敗（照片仍會保存）：" + e.message; }
      PROF.photos.push({ label, data: stored }); renderPh();
    }
  };
  q("pSave").addEventListener("click", async () => {
    const btn = q("pSave"); btn.disabled = true; btn.textContent = "儲存中…";
    const data = { team: PROF.team, recordId: PROF.id, pSource: PROF.source, updatedAt: FV.serverTimestamp() };
    PF.forEach(([k]) => data[k] = q(k).value.trim());
    ["pReferrer", "pNote"].forEach(k => data[k] = q(k).value.trim());
    data.pIdNo = data.pIdNo.toUpperCase(); data.pBirth = fmtBirthFor(PROF.team, data.pBirth); data.pMfg = toWesternDate(data.pMfg, true);
    try {
      const ref = profilesCol.doc(PROF.id);
      await ref.set(data, { merge: true });
      for (const pid of PROF.deleted) await ref.collection("photos").doc(pid).delete();
      for (const p of PROF.photos.filter(x => !x.id)) { const a = await ref.collection("photos").add({ team: PROF.team, label: p.label, data: p.data, createdAt: FV.serverTimestamp() }); p.id = a.id; }
      PROF.deleted = [];
      await recordsCol.doc(PROF.id).update({ hasProfile: true });
      toast("資料卡已儲存");
    } catch (e) { alert("儲存失敗：" + e.message); }
    btn.disabled = false; btn.textContent = "儲存資料卡";
  });
  renderSrc();
  try {
    const snap = await profilesCol.doc(r.id).get();
    if (!PROF || PROF.id !== r.id) return;
    if (snap.exists) {
      const d = snap.data();
      PF.forEach(([k]) => { if (d[k] !== undefined && q(k)) q(k).value = d[k]; });
      ["pReferrer", "pNote"].forEach(k => { if (d[k] !== undefined) q(k).value = d[k]; });
      q("pBirth").value = fmtBirthFor(PROF.team, d.pBirth); q("pMfg").value = toWesternDate(d.pMfg, true);
      PROF.source = d.pSource || ""; renderSrc();
    }
    const ps = await profilesCol.doc(r.id).collection("photos").where("team", "==", PROF.team).get();
    PROF.photos = ps.docs.map(x => ({ id: x.id, label: x.data().label || "照片", data: x.data().data, at: x.data().createdAt })).sort((a, b) => (a.at?.seconds || 0) - (b.at?.seconds || 0));
  } catch (e) { q("pMsg").textContent = "資料卡讀取失敗：" + e.message; }
  renderPh();
}
$("profCamInput").addEventListener("change", (e) => PROF && PROF.handle(Array.from(e.target.files || [])));
$("profAlbumInput").addEventListener("change", (e) => PROF && PROF.handle(Array.from(e.target.files || [])));

// 投保內容：平常只列出有投保的項目；還沒填但有照片時，自動用 AI 讀所有投保內容照片並存起來（可再按「修改」改）
// 多張照片讀到的投保內容合併成一份
function mergeCoverage(list) {
  const out = {};
  for (const c of list) for (const [k, v] of Object.entries(c || {})) {
    if (!out[k]) out[k] = { ...v };
    else { if (!out[k].amount && v.amount) out[k].amount = v.amount; if ("type" in v && !out[k].type && v.type) out[k].type = v.type; }
  }
  return out;
}
async function readCoverageFromPhotos(r) {
  const key = apiKey(); if (!key) throw new Error("還沒設定 AI 金鑰");
  const photos = await loadPhotos(r); if (!photos.length) throw new Error("沒有照片");
  // 有辨識過照片類型就只讀投保內容那幾張，否則每張都讀
  const kinds = r.payInfo && r.payInfo.sig === photoSig(photos) ? r.payInfo.kinds : null;
  const use = photos.filter((p, i) => !kinds || kinds[i] === "policy" || kinds[i] === "both");
  const res = await Promise.all((use.length ? use : photos).map(p => geminiCall(key, COVERAGE_PROMPT, p, 700).then(normalizeCoverage).catch(() => ({}))));
  const out = mergeCoverage(res);
  const fields = { coverage: out, coverageCount: coverageCount(out), coverageAI: true, coverageReadSig: photoSig(photos), coverageReadAt: FV.serverTimestamp() };
  await recordsCol.doc(r.id).update(fields);
  return fields;
}
function tabCoverage(body, r, opts) {
  if (isBiz(r)) { tabBiz(body, r); return; }
  opts = opts || {};
  const cov = r.coverage || {}, cs = compState(r), n = coverageCount(cov);
  const ce = compEnd(r);
  const compTxt = isHome(r) ? HOME_NAME : isCompOnly(r) ? "單強（只有強制險）" : `強制險：${cs.has ? "有" : r.compulsoryCompany ? `在${r.compulsoryCompany}買` : "未含"}（${cs.aligned ? "已切齊" : "未切齊"}${ce && ce !== policyEnd(r) ? "，" + fmtRocMD(ce) + " 到期" : ""}）`;
  const again = () => { if (DR && DR.id === r.id && DR.tab === "coverage") tabCoverage(body, r, opts.next || {}); };
  body.onclick = null;
  // 自動讀取：沒有投保內容、有照片、這組照片還沒讀過
  if (!opts.edit && !n && photoCountOf(r) > 0 && apiKey() && !r.coverageReadSig && !opts.tried) {
    body.innerHTML = `<div class="muted" style="padding:20px 0">正在從照片讀取投保內容…</div>`;
    readCoverageFromPhotos(r).then(f => { Object.assign(r, f); toast(f.coverageCount ? `已從照片讀到 ${f.coverageCount} 項` : "照片上沒有讀到投保項目"); })
      .catch(e => toast("讀取失敗：" + (e.message || "")))
      .finally(() => { opts.next = { tried: true }; again(); });
    return;
  }
  if (!opts.edit) {
    const items = COVERAGE_ITEMS.filter(it => cov[it.key] && cov[it.key].on);
    body.innerHTML = `<div class="row" style="justify-content:space-between"><span class="sec">已投保 ${n} 項${n && r.coverageAI ? ' <span class="ai-tag">AI 讀取</span>' : ""}</span><span class="muted" style="font-size:12px">${compTxt}</span></div>
      ${items.length ? `<div class="check-list">${items.map(it => { const v = cov[it.key]; return `<div class="cov-view"><span>${it.name}${it.hasType && v.type ? ` <b>${escHtml(v.type)}</b>` : ""}</span><span class="muted">${escHtml(v.amount || "")}</span></div>`; }).join("")}</div>`
        : `<div class="muted" style="padding:12px 0">${photoCountOf(r) ? "照片上沒有讀到投保項目，可以按「修改」自己填" : "還沒有投保內容，可以到「照片」加保單照片，或按「修改」自己填"}</div>`}
      ${r.coverageNote ? `<div class="muted" style="font-size:13px">備註：${escHtml(r.coverageNote)}</div>` : ""}
      <div class="modal-acts">${photoCountOf(r) && apiKey() ? '<button type="button" class="btn2" id="covReread">從照片重新讀取</button>' : ""}<button type="button" class="btn" id="covEdit">修改</button></div>`;
    body.onclick = (e) => {
      if (e.target.closest("#covEdit")) tabCoverage(body, byId(r.id) || r, { edit: true });
      else if (e.target.closest("#covReread")) {
        body.innerHTML = `<div class="muted" style="padding:20px 0">正在從照片讀取投保內容…</div>`;
        readCoverageFromPhotos(byId(r.id) || r).then(f => { Object.assign(r, f); toast(`已從照片讀到 ${f.coverageCount} 項`); })
          .catch(err => toast("讀取失敗：" + (err.message || ""))).finally(() => { opts.next = { tried: true }; again(); });
      }
    };
    return;
  }
  // 修改：列出全部項目，可勾選、填保額
  body.innerHTML = `<div class="row" style="justify-content:space-between"><span class="sec" id="covCount"></span><span class="muted" style="font-size:12px">${compTxt}</span></div>
    <div class="check-list" id="covList">${COVERAGE_ITEMS.map(it => {
      const v = cov[it.key] || {};
      return `<div class="cov-row"><label class="nm"><input type="checkbox" data-k="${it.key}" ${v.on ? "checked" : ""}>${it.name}</label>
        ${it.hasType ? `<select class="inp" data-t="${it.key}" aria-label="式別">${["", ...BODY_TYPES].map(t => `<option value="${t}" ${v.type === t ? "selected" : ""}>${t || "式別"}</option>`).join("")}</select>` : ""}
        <input class="inp" data-a="${it.key}" value="${escHtml(v.amount || "")}" placeholder="${it.ph}" aria-label="${it.name}保額"></div>`;
    }).join("")}</div>
    <label class="field"><span>投保備註</span><input class="inp" id="covNote" value="${escHtml(r.coverageNote || "")}" placeholder="例：明年考慮加竊盜險"></label>
    <div class="modal-acts"><button type="button" class="btn2" id="covCancel">取消</button><button type="button" class="btn" id="covSave">儲存</button></div>`;
  const read = () => {
    const out = {};
    COVERAGE_ITEMS.forEach(it => {
      if (!body.querySelector(`[data-k="${it.key}"]`).checked) return;
      const o = { on: true, amount: body.querySelector(`[data-a="${it.key}"]`).value.trim() };
      if (it.hasType) o.type = body.querySelector(`[data-t="${it.key}"]`).value;
      out[it.key] = o;
    });
    return out;
  };
  const upd = () => { body.querySelector("#covCount").textContent = `已投保 ${coverageCount(read())} 項`; };
  body.querySelector("#covList").addEventListener("input", (e) => {
    if (e.target.dataset.a && e.target.value.trim()) body.querySelector(`[data-k="${e.target.dataset.a}"]`).checked = true;
    upd();
  });
  body.querySelector("#covList").addEventListener("change", upd);
  body.querySelector("#covCancel").addEventListener("click", () => tabCoverage(body, byId(r.id) || r, { tried: true }));
  body.querySelector("#covSave").addEventListener("click", async () => {
    const c = read(), note = body.querySelector("#covNote").value.trim();
    try {
      await recordsCol.doc(r.id).update({ coverage: c, coverageCount: coverageCount(c), coverageNote: note, coverageAI: false });
      Object.assign(r, { coverage: c, coverageCount: coverageCount(c), coverageNote: note, coverageAI: false });
      toast("投保內容已儲存"); tabCoverage(body, r, { tried: true });
    } catch (e) { alert("儲存失敗：" + e.message); }
  });
  upd();
}

// 照片
function tabPhotos(body, r) {
  let list = [];
  if (photoCountOf(r)) {
    body.innerHTML = '<div class="muted" style="padding:20px 0">照片載入中…</div>';
    body.onclick = null;
    loadPhotos(r).then(l => { if (!DR || DR.id !== r.id || DR.tab !== "photos") return; list = l; ready(); })
      .catch(err => { body.innerHTML = `<div class="muted" style="padding:20px 0">照片載入失敗：${escHtml(err.message || "")}</div>`; });
  } else ready();
  function ready() {
  const draw = () => {
    body.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><div class="sec">保單照片（點開放大）</div>${list.length ? `<button type="button" class="btn btn-sm" id="phDownload">下載全部（${list.length} 張）</button>` : ""}</div><div class="photos">${list.map((p, i) => `<div class="thumb" style="width:110px;height:140px"><img src="${p}" data-i="${i}" alt="保單照片 ${i + 1}"><button type="button" class="del" data-del="${i}" aria-label="刪除">×</button></div>`).join("")}<button type="button" class="add-thumb" style="width:110px;height:140px" id="phAdd">＋ 新增</button></div>
      <div class="muted" style="font-size:12px">每位客戶的照片最多約 1MB，照片太多時存檔會自動移除最舊的。</div>
      <div class="modal-acts"><button type="button" class="btn" id="phSave">儲存照片</button></div>`;
  };
  draw();
  body.onclick = async (e) => {
    const d = e.target.closest("[data-del]"); if (d) { list.splice(Number(d.dataset.del), 1); draw(); return; }
    const img = e.target.closest("img[data-i]"); if (img) { openLightbox(list, Number(img.dataset.i)); return; }
    if (e.target.closest("#phDownload")) { downloadPhotos(list, `${r.plateNumber || r.clientName || "保單"}`); return; }
    if (e.target.closest("#phAdd")) pickPhotos((l) => { list.push(...l); draw(); });
    if (e.target.closest("#phSave")) {
      const cur = byId(r.id) || r;
      try {
        const sp = await savePhotos(r.id, cur.team || S.team, list);
        await recordsCol.doc(r.id).update(sp.fields);
        list = sp.list; toast(sp.dropped ? "照片已儲存（照片較多，已移除最舊的）" : "照片已儲存"); draw();
      } catch (err) { alert("儲存失敗：" + err.message); }
    }
  };
  }
}
// 下載全部照片：手機用分享表單（可選「儲存 N 張影像」存進相簿），電腦直接下載檔案
async function downloadPhotos(list, base) {
  const name = String(base).replace(/[\\/:*?"<>|\s]+/g, "-");
  const files = await Promise.all(list.map(async (src, i) => {
    const blob = await (await fetch(src)).blob();
    const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
    return new File([blob], `${name}-${i + 1}.${ext}`, { type: blob.type || "image/jpeg" });
  }));
  if (navigator.canShare && navigator.canShare({ files }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f), a = document.createElement("a");
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    await new Promise(res => setTimeout(res, 250));
  }
  toast(`已下載 ${files.length} 張照片`);
}
function tabLog(body, r) {
  const t = (x) => x && x.toDate ? x.toDate().toLocaleString("zh-TW", { hour12: false }) : "—";
  body.onclick = null;
  body.innerHTML = `<div class="check-list">
    <label>建立時間<span class="muted">${t(r.createdAt)}</span></label>
    <label>最近一次續保／更新<span class="muted">${t(r.renewedAt)}</span></label>
    <label>最近一次通知<span class="muted">${t(r.notifiedAt)}${notifiedThisTerm(r) ? "（這期已通知）" : ""}</span></label>
    <label>客戶點開繳費連結<span class="muted">${t(r.payLinkOpenedAt)}</span></label>
    ${isCompOnly(r) ? "" : `<label>${isBiz(r) ? "保險期間" : isHome(r) ? HOME_NAME : "任意險"}<span class="muted">${dueDate(r) ? `${fmtYMD(dueDate(r))} → ${fmtYMD(policyEnd(r))}${r.endDate ? "" : "（一年期）"}` : "—"}</span></label>`}
    ${isHome(r) || isBiz(r) ? "" : `<label>強制險<span class="muted">${r.compulsoryTo ? `${fmtYMD(r.compulsoryFrom) || "—"} → ${fmtYMD(r.compulsoryTo)}` : compEnd(r) ? `${fmtYMD(compEnd(r))} 到期` : "—"}${!compState(r).has && r.compulsoryCompany ? `（${escHtml(r.compulsoryCompany)}）` : ""}</span></label>`}
    <label>客戶群<span class="muted">${TEAM_LABELS[r.team] || r.team || "—"}</span></label></div>
    <div class="sec">備註</div><div style="font-size:14px;color:#cbd5e1;white-space:pre-wrap">${escHtml(r.note || r.coverageDetails || "（沒有備註）")}</div>`;
}

// ---------- 繳費：標記這一期已繳，起保日自動 +1 年（下一期）；可以改回未繳費 ----------
// 繳費：這一期（起保～到期）繳好了，自動換到下一期
// 下一期起保日＝這期到期日；到期日＝再一年。切齊強制險而且強制險在這一年內到期 → 下一期縮短到強制險到期日
// 強制險：只要在這期到期日（含）以前到期，就一起往後一年（2026-12-15 甲霖：任意險、強制險都要往後一年）
// 強制險還沒到期（例如在別家保兩年）就不動
function nextTerm(r) {
  const due = dueDate(r), end = policyEnd(r), cs = compState(r);
  const from = end, yearTo = addYearsIso(from, 1);
  const ct = r.compulsoryTo || "", cf = r.compulsoryFrom || "";
  let to = yearTo, short = false;
  if (cs.aligned && ct && ct > from && ct < yearTo) { to = ct; short = true; }
  const up = { startDate: from, expiryDate: from, endDate: to };
  let compRoll = false;
  let cFrom = "", cTo = "";
  if (ct && end && ct <= end) { cFrom = ct; cTo = addYearsIso(ct, 1); up.compulsoryFrom = cFrom; up.compulsoryTo = cTo; compRoll = true; }
  return { due, end, from, to, short, compRoll, ct, cf, cFrom, cTo, up };
}
async function openRenew(id) {
  const r = byId(id); if (!r) return;
  const due = dueDate(r);
  if (!due) { toast("這筆沒有起保日，請先編輯補上"); return; }
  if (isPaid(r)) {
    const prev = r.paidPrev || null;
    const back = prev ? prev.startDate : (isRolledPaid(r) ? r.paidFor : due);
    if (!(await confirmBox("改回未繳費？", `${escHtml(r.clientName || r.plateNumber || "這筆")} 的起保日會改回 ${fmtYMD(back)}。`, "改回未繳費"))) return;
    const up = { startDate: back, expiryDate: back, paidFor: FV.delete(), paidAt: FV.delete(), paidTo: FV.delete(), paidPrev: FV.delete() };
    if (prev) { up.endDate = prev.endDate || FV.delete(); up.compulsoryFrom = prev.compulsoryFrom || FV.delete(); up.compulsoryTo = prev.compulsoryTo || FV.delete(); }
    else if (r.endDate) up.endDate = addYearsIso(back, 1);
    try { await recordsCol.doc(id).update(up); toast("已改回未繳費"); } catch (e) { alert("更新失敗：" + e.message); }
    return;
  }
  const nt = nextTerm(r);
  const cs = compState(r);
  const compLine = isCompOnly(r) ? "" : nt.compRoll ? `強制險 <b style="color:#fff">${fmtYMD(nt.cFrom)} → ${fmtYMD(nt.cTo)}</b>（往後一年）`
    : nt.ct ? `強制險 ${fmtYMD(nt.ct)} 到期，還沒到期所以日期不變` : "";
  const L = openLayer("modal", `${head("確認已繳費", `${escHtml(r.clientName || "")} · ${escHtml(subOf(r))} · 起保 ${fmtYMD(due)}`)}
    <label class="field"><span>這期保費</span><input class="inp" type="number" inputmode="numeric" id="rnFee" value="${recordFee(r) || ""}"></label>
    <label class="field"><span>備註</span><input class="inp" id="rnNote" value="${escHtml(r.note || `${due.slice(0, 4)}已繳費完成`)}"></label>
    <div class="rn-next">下一期會自動換成：<br>${isBiz(r) ? bizName(r) : isHome(r) ? HOME_NAME : isCompOnly(r) ? COMP_NAME : "任意險"} <b>${fmtYMD(nt.from)} → ${fmtYMD(nt.to)}</b>${nt.short ? `（短期 ${termMonths(nt.from, nt.to)} 個月，切齊強制險）` : ""}${compLine ? "<br>" + compLine : ""}<br><span class="muted">${fmtYMD(nt.from)} 前 ${PAID_HIDE_DAYS} 天再開始提醒。</span></div>
    <label class="row" style="font-size:13px;color:#cbd5e1"><input type="checkbox" id="rnPhoto">順便拍新保單存檔</label>
    <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn btn-green" id="rnOk">確定已繳費</button></div>`);
  L.el.querySelector("#rnOk").addEventListener("click", async () => {
    const fee = Number(L.el.querySelector("#rnFee").value) || 0;
    const withPhoto = L.el.querySelector("#rnPhoto").checked;
    const prev = { startDate: due, endDate: r.endDate || "", compulsoryFrom: r.compulsoryFrom || "", compulsoryTo: r.compulsoryTo || "" };
    try {
      await recordsCol.doc(id).update({ ...nt.up, paidFor: due, paidTo: nt.from, paidPrev: prev, paidAt: FV.serverTimestamp(), fee, premium: fee, note: L.el.querySelector("#rnNote").value.trim() });
      closeLayer(L); toast(`已繳費，下一期起保日 ${fmtYMD(nt.from)}`);
      if (withPhoto) pickPhotos(async (list) => {
        try {
          const cur = byId(id);
          const sp = await savePhotos(id, cur.team || S.team, (await loadPhotos(cur)).concat(list));
          await recordsCol.doc(id).update(sp.fields); toast("新保單照片已保存");
        } catch (e) { alert("照片儲存失敗：" + e.message); }
      });
    } catch (e) { alert("更新失敗：" + e.message); }
  });
}

// ---------- 續保通知 ----------
// 自訂通知樣式：每個人各存一份（userPrefs.noticeTpl.zh / .vi）
function noticeTplOf(lang) { const t = (S.prefs || {}).noticeTpl; return t && t[lang] ? t[lang] : ""; }
async function setNoticeTpl(lang, tpl) {
  const all = Object.assign({}, (S.prefs || {}).noticeTpl); if (tpl) all[lang] = tpl; else delete all[lang];
  S.prefs = Object.assign({}, S.prefs, { noticeTpl: all });
  await db.collection("userPrefs").doc(S.user.uid).set({ email: S.user.email, noticeTpl: all, updatedAt: FV.serverTimestamp() }, { merge: true });
}
function tplPreviewHtml(tpl) { return escHtml(tpl).replace(/\{(姓名|車牌|公司|日期|保費)\}/g, '<span class="tk">$1</span>'); }
async function askSaveNoticeTpl(text, r, lang, payExtra) {
  const tpl = makeNoticeTpl(text, r, lang, payExtra);
  if (!tpl) { toast("通知內容是空的"); return false; }
  const ok = await confirmBox("以後都按照這個內容通知嗎？", `<div style="margin-bottom:8px">個資會自動代入每位客戶自己的資料。</div><div class="tpl-prev">${tplPreviewHtml(tpl)}</div>
    <div class="muted" style="font-size:12px;margin-top:8px">黃底的地方每個客戶會自動換成他的資料；繳費網址、強制險提醒還是照常自動加上。之後可到「設定 › 通知樣式」改回原本的。</div>`, "以後都這樣");
  if (!ok) return false;
  try { await setNoticeTpl(lang, tpl); toast("已儲存，以後通知都用這個內容"); return true; } catch (e) { alert("儲存失敗：" + e.message); return false; }
}

// 一鍵傳送：文字＋投保內容照片＋重畫好的超商條碼，QR Code 繳費網址縮成短網址放進文字
// 手機／平板才有分享選單（iPad 的 Safari 會假裝成 Mac，用觸控點判斷）
function isPhoneLike() { return /iPhone|iPad|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); }
// 電腦：LINE 的分享連結和 line:// 都只支援手機，電腦版 LINE 會跳出「LINE應用程式專用功能」QR 視窗，所以電腦只複製＋下載，不開 LINE
function openNotice(id) {
  const r = byId(id); if (!r) return;
  const phone = isPhoneLike();
  // 越南文只給阮氏秋恒的客戶群（NOTICE_LANG），其他人只有中文、不顯示切換
  const viTeam = NOTICE_LANG[r.team || S.team] === "vi";
  let lang = viTeam ? noticeLangOf(r, S.team) : "zh", info = null, items = [], edited = false, busy = photoCountOf(r) > 0;
  const biz = isBiz(r);
  const name = String(r.plateNumber || r.clientName || "保單").replace(/[\\/:*?"<>|\s]+/g, "-");
  const L = openLayer("modal", `${head("續保通知", `${escHtml(r.clientName || "")} · ${escHtml(subOf(r))} · 起保 ${fmtMD(dueDate(r))}`)}
    <div class="row">${viTeam ? `<div class="seg" id="ntLang"><button type="button" data-l="zh">中文</button><button type="button" data-l="vi">越南文</button></div>` : ""}<span class="muted" style="font-size:12px;margin-left:auto">可直接修改文字</span></div>
    <textarea class="inp" id="ntText" rows="8" aria-label="通知內容"></textarea>
    <div class="nt-save-row${biz ? " hidden" : ""}"><button type="button" class="btn2 btn-sm" id="ntSave" disabled>💾 儲存</button></div>
    <div id="ntAtt"></div>
    <label class="row" style="font-size:14px;color:#cbd5e1"><input type="checkbox" id="ntMark" checked>記錄為「已通知」（清單上會顯示通知日期）</label>
    <button type="button" class="btn btn-line nt-big" id="ntShare"></button>
    <div class="muted nt-hint">${phone ? "按下後文字會自動複製好，手機跳出分享選單 → 選 LINE → 選客戶 → 送出。若 LINE 只帶圖片沒帶文字，在輸入框長按「貼上」即可。" : "電腦版：按下後文字自動複製、圖片下載到電腦 → 切到 LINE 點客戶 → 貼上文字（⌘V／Ctrl+V）→ 把下載的圖片一起選起來拖進對話框 → 送出。"}</div>
    <div class="nt-sub"><button type="button" class="btn2" id="ntCopy">只複製文字</button>${phone ? '<button type="button" class="btn2" id="ntLine">只傳文字到 LINE</button>' : ""}</div>`);
  const ta = L.el.querySelector("#ntText"), att = L.el.querySelector("#ntAtt"), shareBtn = L.el.querySelector("#ntShare");
  const saveBtn = L.el.querySelector("#ntSave");
  ta.addEventListener("input", () => { edited = true; saveBtn.disabled = false; });
  saveBtn.addEventListener("click", () => askSaveNoticeTpl(ta.value, r, lang, payNoticeLines(info, lang)).then(ok => { if (ok) saveBtn.disabled = true; }));
  const drawText = () => { if (!edited) { const t = buildNotice(r, lang, noticeTplOf(lang)), extra = payNoticeLines(info, lang), cut = t.lastIndexOf("\n"); ta.value = extra && cut > 0 ? t.slice(0, cut) + extra + t.slice(cut) : t + extra; } L.el.querySelectorAll("#ntLang button").forEach(b => b.classList.toggle("on", b.dataset.l === lang)); };
  const drawAtt = () => {
    const on = items.filter(x => x.on).length;
    shareBtn.disabled = busy;
    shareBtn.textContent = busy ? "整理圖片中…" : !phone ? (on ? `複製文字＋下載 ${on} 張圖片` : "複製文字") : on ? `一鍵傳送（文字＋${on} 張圖片）` : "一鍵傳送（文字）";
    if (busy) { att.innerHTML = `<div class="nt-info">${biz ? "文件載入中…" : "正在辨識繳費單（條碼、QR Code）…"}</div>`; return; }
    if (!items.length) { att.innerHTML = ""; return; }
    const notes = [];
    if (info) {
      if (info.ok) notes.push(`✓ 超商條碼 3 段已讀出並通過檢查碼驗算（NT$${info.amount.toLocaleString()}），已重畫成清楚的條碼`);
      else if (info.kinds.some(k => k === "payslip" || k === "both")) notes.push(`⚠️ 超商條碼沒辦法確認（${escHtml(info.reason)}），改附原本的繳款單照片，建議請助理重拍清楚一點`);
      if (info.short) notes.push(`🔗 QR Code 繳費網址已縮成 <b>${escHtml(info.short.replace(/^https?:\/\//, ""))}</b> 放進文字`);
      else if (info.url) notes.push("🔗 QR Code 繳費網址已放進文字（短網址建立失敗，用原網址）");
    }
    att.innerHTML = `<div class="sec nt-sec">一起傳的圖片 <span class="muted">（${biz ? "點一下就會一起傳" : "點一下可取消"}）</span></div>
      <div class="nt-att">${items.map((x, i) => `<button type="button" class="nt-t${x.on ? "" : " off"}${x.wide ? " wide" : ""}" data-t="${i}" aria-pressed="${x.on}"><img src="${x.src}" alt="${escHtml(x.label)}"><span class="ck">${x.on ? "✓" : ""}</span><span class="lb">${escHtml(x.label)}</span></button>`).join("")}</div>
      ${notes.length ? `<div class="nt-info">${notes.join("<br>")}</div>` : ""}`;
  };
  att.addEventListener("click", (e) => { const t = e.target.closest("[data-t]"); if (t) { const x = items[Number(t.dataset.t)]; x.on = !x.on; drawAtt(); } });
  if (viTeam) L.el.querySelector("#ntLang").addEventListener("click", (e) => { const b = e.target.closest("[data-l]"); if (b) { lang = b.dataset.l; edited = false; drawText(); } });
  drawText(); drawAtt();
  (async () => {
    if (!busy) return;
    try {
      const photos = await loadPhotos(r);
      if (biz) {
        // 要保書上的 QR Code 是條款、上傳文件用的，不是繳費連結：不辨識，文件預設不傳，要傳再點
        items = await Promise.all(photos.map(async (src, i) => { const b = await (await fetch(src)).blob(); return { src, file: new File([b], `${name}-${i + 1}.jpg`, { type: b.type || "image/jpeg" }), label: `文件 ${i + 1}`, on: false }; }));
        busy = false; if (L.el.isConnected) { drawText(); drawAtt(); }
        return;
      }
      const key = apiKey();
      // 新光繳費單有「建議／原投保」兩組條碼：舊規則讀過的重讀一次，改用原投保組合
      const stale = /新光/.test(r.company || "") && r.payInfo && r.payInfo.rule !== PAY_RULE && key;
      info = r.payInfo && r.payInfo.sig === photoSig(photos) && !stale ? r.payInfo : await analyzePayment(r, photos, key, S.user);
      if (key && info !== r.payInfo) recordsCol.doc(id).update({ payInfo: info }).catch(() => {});
      const files = await Promise.all(photos.map(async (src, i) => { const b = await (await fetch(src)).blob(); return new File([b], `${name}-${i + 1}.jpg`, { type: b.type || "image/jpeg" }); }));
      const LABEL = { policy: "投保內容", payslip: "繳款單", both: "投保內容", other: "其他照片" };
      items = photos.map((src, i) => {
        const k = info.kinds[i] || "other";
        return { src, file: files[i], label: LABEL[k] || "其他照片", on: k === "policy" || k === "both" || (k === "payslip" && !info.ok) };
      });
      if (info.ok) {
        const f = await storeBarcodeFile(info, name);
        const at = items.findIndex(x => !x.on);
        items.splice(at < 0 ? items.length : at, 0, { src: URL.createObjectURL(f), file: f, label: "超商條碼", on: true, wide: true });
      }
      if (!items.some(x => x.on)) items.forEach(x => { x.on = true; });  // 都分辨不出來就全部附上
    } catch (e) { toast("圖片整理失敗：" + (e.message || "")); }
    busy = false; if (L.el.isConnected) { drawText(); drawAtt(); }
  })();
  const mark = async () => { if (L.el.querySelector("#ntMark").checked) { try { await recordsCol.doc(id).update({ notifiedAt: FV.serverTimestamp(), notifiedFor: dueDate(r) }); } catch (e) {} } };
  const copyText = () => navigator.clipboard.writeText(ta.value).catch(() => { ta.select(); document.execCommand("copy"); });
  shareBtn.addEventListener("click", async () => {
    const files = items.filter(x => x.on).map(x => x.file), text = ta.value;
    copyText();  // 先複製好：LINE 若只收圖片，貼上就有文字
    if (phone && navigator.share) {
      const data = files.length ? { files, text } : { text };
      try {
        if (files.length && !(navigator.canShare && navigator.canShare(data))) throw new Error("這台手機不支援一次分享多個檔案");
        await navigator.share(data);
        await mark(); closeLayer(L); toast(`已傳送【${r.clientName || r.plateNumber}】續保通知`); return;
      } catch (e) { if (e.name === "AbortError") return; toast(e.message || "分享失敗，改用下載"); }
    }
    // 電腦：文字已複製，圖片直接下載
    for (const f of files) {
      const url = URL.createObjectURL(f), a = document.createElement("a");
      a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      await new Promise(res => setTimeout(res, 250));
    }
    await mark(); closeLayer(L); toast(files.length ? `文字已複製、${files.length} 張圖片已下載，到 LINE 點客戶貼上，再把圖片拖進去` : "文字已複製，到 LINE 點客戶貼上");
  });
  L.el.querySelector("#ntCopy").addEventListener("click", async () => {
    await copyText(); await mark(); closeLayer(L); toast(`已複製【${r.clientName || r.plateNumber}】續保通知`);
  });
  if (phone) L.el.querySelector("#ntLine").addEventListener("click", async () => {
    if (phone) window.open("https://line.me/R/share?text=" + encodeURIComponent(ta.value), "_blank");
    else { await copyText(); toast("文字已複製，到 LINE 點客戶貼上"); }
    await mark(); closeLayer(L);
  });
}

// ---------- 不續保（原本的垃圾桶） ----------
// 放入不續保＝deletedAt＋notRenewReason；365 天後打開清單時自動永久刪除，期間可救回（2026-12-15 甲霖）
const TRASH_DAYS = 365;
const NR_TAGS_BIZ = ["公司歇業", "保費太貴", "轉給別家業務", "聯絡不到"];
const NR_TAGS = ["車子賣掉／報廢", "保費太貴", "轉給別家業務", "聯絡不到"];
function myReasonTags() { return ((S.prefs || {}).reasonTags || []).filter(t => t && !NR_TAGS.includes(t)); }
async function saveReasonTags(list) {
  S.prefs = Object.assign({}, S.prefs, { reasonTags: list });
  try { await db.collection("userPrefs").doc(S.user.uid).set({ email: S.user.email, reasonTags: list, updatedAt: FV.serverTimestamp() }, { merge: true }); } catch (e) {}
}
function askNotRenew(r) {
  return new Promise(res => {
    let other = false;
    const TAGS = isBiz(r) ? NR_TAGS_BIZ : NR_TAGS;
    const L = openLayer("modal", `${head(`放入不續保：${escHtml(r.clientName || "")} ${escHtml(r.plateNumber || "")}？`, `${TRASH_DAYS} 天後自動刪除，期間可以到「設定 › 不續保」救回來。`)}
      <label class="field"><span>不續保原因</span><textarea class="inp" id="nrText" rows="2" placeholder="可以點下面的原因，或自己打字（可空白）"></textarea></label>
      <div class="nr-chips" id="nrChips"></div>
      <div class="muted" style="font-size:12px;margin-top:-4px" id="nrHint"></div>
      <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn btn-red" id="nrOk">放入不續保</button></div>`, () => res(null));
    const ta = L.el.querySelector("#nrText"), box = L.el.querySelector("#nrChips");
    const draw = () => {
      const mine = myReasonTags(), v = ta.value.trim();
      box.innerHTML = TAGS.map(t => `<button type="button" data-t="${escHtml(t)}" class="${!other && v === t ? "on" : ""}">${escHtml(t)}</button>`).join("")
        + mine.map(t => `<button type="button" data-t="${escHtml(t)}" data-mine="1" class="mine${!other && v === t ? " on" : ""}">${escHtml(t)}</button>`).join("")
        + `<button type="button" data-t="" class="${other ? "on" : ""}">其他</button>`;
      L.el.querySelector("#nrHint").textContent = mine.length ? "自己加的原因長按可以刪掉" : "選「其他」自己打的原因，下次會變成標籤";
    };
    draw();
    let pressT = null, longDone = false;
    box.addEventListener("pointerdown", (e) => {
      const b = e.target.closest("[data-mine]"); longDone = false; if (!b) return;
      pressT = setTimeout(async () => {
        longDone = true;
        if (await confirmBox("刪除這個原因標籤？", `「${escHtml(b.dataset.t)}」以後不會再出現（已經填過的不受影響）。`, "刪除", true)) { await saveReasonTags(myReasonTags().filter(t => t !== b.dataset.t)); draw(); }
      }, 650);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => box.addEventListener(ev, () => clearTimeout(pressT)));
    box.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-mine]")) e.preventDefault(); });
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-t]"); if (!b || longDone) return;
      if (b.dataset.t) { other = false; ta.value = b.dataset.t; } else { other = true; ta.value = ""; ta.focus(); }
      draw();
    });
    ta.addEventListener("input", () => { if (![...TAGS, ...myReasonTags()].includes(ta.value.trim())) other = true; draw(); });
    L.el.querySelector("#nrOk").addEventListener("click", async () => {
      const v = ta.value.trim().slice(0, 200);
      // 自己打的原因 → 存成標籤，下次直接點
      if (v && v.length <= 20 && ![...TAGS, ...myReasonTags()].includes(v)) saveReasonTags([...myReasonTags(), v].slice(-12));
      L.onClose = null; closeLayer(L); res(v);
    });
  });
}
async function deleteRecord(id) {
  const r = byId(id); if (!r) return;
  const reason = await askNotRenew(r); if (reason === null) return;
  try {
    await recordsCol.doc(id).update({ deletedAt: FV.serverTimestamp(), deletedBy: S.user.email, notRenewReason: reason });
    closeAll("drawer"); toast("已放入不續保", "復原", () => restoreRecord(id));
  } catch (e) { alert("放入不續保失敗：" + e.message); }
}
async function restoreRecord(id) {
  try { await recordsCol.doc(id).update({ deletedAt: FV.delete(), deletedBy: FV.delete(), notRenewReason: FV.delete() }); toast("已救回"); } catch (e) { alert("救回失敗：" + e.message); }
}
async function purgeRecord(id) {
  if (!(await confirmBox("永久刪除", "永久刪除後就救不回來了。", "永久刪除", true))) return false;
  try { await recordsCol.doc(id).delete(); await deletePhotos(id); toast("已永久刪除"); return true; } catch (err) { alert("刪除失敗：" + err.message); return false; }
}
function trashTime(r) { const t = r.deletedAt && r.deletedAt.toDate ? r.deletedAt.toDate() : null; return t ? t.getTime() : Date.now(); }
function trashAgeDays(r) { return Math.floor((Date.now() - trashTime(r)) / 86400000); }
function trashLeft(r) { return Math.max(0, TRASH_DAYS - trashAgeDays(r)); }
function notRenewReasonText(r) {
  if (r.notRenewReason) return r.notRenewReason;
  if (r.dupOf) return "移客戶時對方已有同車牌";
  if (r.replacedBy) return "被別人的同車牌資料覆蓋";
  return "";
}
function fmtStamp(r) { const d = new Date(trashTime(r)); return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`; }
function notRenewBox(r) {
  const why = notRenewReasonText(r);
  return `<div class="nr-reason${why ? "" : " none"}">${why ? "原因：" + escHtml(why) : "（沒填原因）"}</div>`;
}
async function openTrash() {
  const old = (S.trash || []).filter(r => trashAgeDays(r) >= TRASH_DAYS);
  for (const r of old) { try { await recordsCol.doc(r.id).delete(); await deletePhotos(r.id); } catch (e) {} }
  const L = openLayer("modal", `${head("不續保", `${TEAM_LABELS[S.team]} · 放入後保留 ${TRASH_DAYS} 天自動刪除 · 點一下看內容`)}<div id="trList"></div>`);
  const draw = () => {
    if (!L.el.isConnected) return;
    // 最新放進來的在最上面
    const list = (S.trash || []).filter(r => trashAgeDays(r) < TRASH_DAYS).sort((a, b) => trashTime(b) - trashTime(a));
    L.el.querySelector("#trList").innerHTML = list.length ? list.map(r => { const left = trashLeft(r); return `<div class="alert-item nr-item" data-id="${r.id}"><div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:700">${escHtml(r.clientName || "（無姓名）")} <span class="mono">${escHtml(r.plateNumber || "")}</span> ${kindTag(r)} <span class="chip ${left <= 30 ? "chip-red" : "chip-gray"}">還剩 ${left} 天</span></div>
      <div class="muted" style="font-size:12px;margin-top:2px">${fmtStamp(r)} ${escHtml(PEOPLE[r.deletedBy] || r.deletedBy || "")}放入 · 起保 ${fmtYMD(dueDate(r)) || "—"}</div>${notRenewBox(r)}</div>
      <span class="row" style="gap:6px;flex-direction:column;align-items:stretch"><button type="button" class="btn btn-sm" data-tr="restore">救回</button><button type="button" class="btn2 btn-sm btn-ghost-red" data-tr="purge">永久刪除</button></span></div>`; }).join("") : '<div class="empty">目前沒有不續保的資料</div>';
  };
  draw();
  L.el.querySelector("#trList").addEventListener("click", async (e) => {
    const row = e.target.closest("[data-id]"); if (!row) return;
    const id = row.dataset.id, b = e.target.closest("[data-tr]");
    if (!b) { closeLayer(L); openDrawer(id); return; }
    if (b.dataset.tr === "restore") await restoreRecord(id);
    else await purgeRecord(id);
    setTimeout(draw, 400);
  });
}

// ---------- 移到誰的客戶（只有在「甲霖的客戶」裡才有） ----------
const MOVE_FROM_TEAM = "beetle";
function canMove() { return S.team === MOVE_FROM_TEAM; }
function openMove(id) {
  const r = byId(id); if (!r || !canMove() || isBiz(r)) return;
  const targets = Object.keys(TEAM_LABELS).filter(t => t !== S.team);
  const L = openLayer("modal", `${head("移到誰的客戶", `${escHtml(r.clientName || "")} · ${escHtml(r.plateNumber || "")}`)}
    <div class="muted" style="font-size:13px">移過去之後，這筆會從「${TEAM_LABELS[S.team]}」消失，出現在對方的清單裡（照片、資料卡一起搬）。</div>
    <div class="move-list">${targets.map(t => `<button type="button" class="btn2" data-t="${t}">${TEAM_LABELS[t]}</button>`).join("")}</div>`);
  L.el.querySelector(".move-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-t]"); if (!b) return;
    const to = b.dataset.t;
    b.disabled = true; const label = b.textContent; b.textContent = "比對中…";
    let dups = null;
    try {
      const plate = normPlate(r.plateNumber);
      if (plate) {
        const snap = await recordsCol.where("team", "==", to).get();
        dups = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => x.id !== id && !x.deletedAt && samePolicy(x, r));
      } else dups = [];
    } catch (err) { dups = null; }
    b.disabled = false; b.textContent = label;
    let toTrash = false, replace = false;
    if (dups && dups.length) {
      const pick = await dupBox(r, dups[0], dups.length, to);
      if (!pick) return;
      toTrash = pick === "trash"; replace = pick === "replace";
    } else {
      const note = dups === null ? "<br><span class=\"muted\">（沒辦法讀取對方清單，這次沒有比對重複）</span>" : "";
      if (!(await confirmBox("確定移過去？", `把 ${escHtml(r.clientName || r.plateNumber || "這筆")} 移到「${TEAM_LABELS[to]}」。${note}`, "確定移過去"))) return;
    }
    if (!(await doMove(r, to, toTrash, toTrash ? dups[0].id : null))) return;
    if (replace) await trashReplaced(dups[0].id, id);
    closeAll("drawer"); closeLayer(L); toast(toTrash ? `已移到「${TEAM_LABELS[to]}」的不續保（${TRASH_DAYS} 天內可救回）` : replace ? `已覆蓋「${TEAM_LABELS[to]}」原有的資料（舊的在對方不續保）` : `已移到「${TEAM_LABELS[to]}」`);
  });
}
// 覆蓋：對方原本那筆放進對方不續保（可救回）
async function trashReplaced(oldId, newId) {
  try { await recordsCol.doc(oldId).update({ deletedAt: FV.serverTimestamp(), deletedBy: S.user.email, replacedBy: newId }); }
  catch (err) { alert("新資料已移過去，但對方原本那筆沒放進不續保：" + err.message); }
}
// 實際搬移：主資料＋資料卡＋照片；toTrash 時直接放進對方不續保（救回時回到對方客戶群）
async function doMove(r, to, toTrash, dupId) {
  const id = r.id, from = r.team || S.team;
  const upd = { team: to, movedFrom: from, movedBy: S.user.email, movedAt: FV.serverTimestamp() };
  if (toTrash) Object.assign(upd, { deletedAt: FV.serverTimestamp(), deletedBy: S.user.email, dupOf: dupId || "" });
  try {
    await recordsCol.doc(id).update(upd);
  } catch (err) { alert("移動失敗：" + (/permission/i.test(err.message) ? "這個帳號沒有權限寫入對方的客戶群，請用甲霖的帳號操作。" : err.message)); return false; }
  try {
    const pref = profilesCol.doc(id); const ps = await pref.get();
    if (ps.exists) {
      await pref.update({ team: to });
      const photos = await pref.collection("photos").where("team", "==", from).get();
      for (const d of photos.docs) await d.ref.update({ team: to });
    }
  } catch (err) { /* 資料卡搬移失敗不影響主資料 */ }
  try { if (r.photoCount && !inlinePhotos(r)) await photosCol.doc(id).update({ team: to }); } catch (err) { /* 照片搬移失敗不影響主資料 */ }
  return true;
}
// 移過去前發現對方已有同車牌：讓甲霖選「移到對方不續保」／「兩筆都留」／取消
function dupBox(mine, theirs, count, to) {
  const who = TEAM_LABELS[to], whoName = who.replace(/的客戶$/, "");
  const card = (tag, x) => {
    const made = x.createdAt && x.createdAt.toDate ? fmtYMD(x.createdAt.toDate().toISOString().slice(0, 10)) : "";
    return `<div><span class="tag">${tag}</span><b>${escHtml(x.clientName || "—")} · ${escHtml(x.plateNumber || "")}</b>${kindTag(x)} ${escHtml(x.company || "—")} · 起保 ${fmtYMD(dueDate(x)) || "—"}<br>照片 ${photoCountOf(x)} 張${made ? ` · ${made} 建立` : ""}</div>`;
  };
  return new Promise(res => {
    const L = openLayer("modal", `${head(`${escHtml(whoName)}那邊已經有${isHome(mine) ? `這張${HOME_NAME}` : "這台車"}`, `移到「${escHtml(who)}」前比對到重複（車牌${isHome(mine) ? "、險種" : ""}相同）`)}
      <div class="dup-warn">「${escHtml(who)}」裡已經有 <b>${escHtml(theirs.plateNumber || "")}</b>${count > 1 ? `（共 ${count} 筆）` : ""}，你要怎麼處理這一筆？</div>
      <div class="dup-cmp">${card("你要移過去的", mine)}${card("對方已經有的", theirs)}</div>
      <div class="dup-opt">
        <button type="button" class="btn" data-p="trash">移到${escHtml(whoName)}的不續保<small>這筆移過去後直接放進對方的不續保，${TRASH_DAYS} 天內可救回；救回時回到${escHtml(who)}</small></button>
        <button type="button" class="btn2" data-p="replace">覆蓋對方原有的資料<small>用你這筆取代；對方原本那筆放進對方不續保，${TRASH_DAYS} 天內可救回</small></button>
        <button type="button" class="btn2" data-p="keep">兩筆都留<small>照常移過去，對方清單會有兩筆</small></button>
        <button type="button" class="btn2 dup-cancel" data-close>取消，不移了</button>
      </div>`, () => res(null));
    L.el.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", () => { L.onClose = null; closeLayer(L); res(b.dataset.p); }));
  });
}

// ---------- 整理：可能是夥伴的客戶（助理用甲霖帳號建檔，混進別人的客戶） ----------
// 只在「甲霖的客戶」顯示；只給建議，一律按了才移（不自動移）
function sortOn() { return S.isOwner && S.team === MOVE_FROM_TEAM; }
const OTHERS = { at: 0, list: [], loading: null };
function loadOthers(force) {
  if (!force && OTHERS.at && Date.now() - OTHERS.at < 10 * 60 * 1000) return Promise.resolve(OTHERS.list);
  if (OTHERS.loading) return OTHERS.loading;
  OTHERS.loading = (async () => {
    const list = [];
    await Promise.all(S.teams.filter(t => t !== MOVE_FROM_TEAM).map(async t => {
      try { const snap = await recordsCol.where("team", "==", t).get(); snap.docs.forEach(d => { const x = d.data(); if (!x.deletedAt) list.push({ id: d.id, ...x }); }); } catch (e) {}
    }));
    OTHERS.list = list; OTHERS.at = Date.now(); OTHERS.loading = null; return list;
  })();
  return OTHERS.loading;
}
const normName = (n) => (n || "").replace(/\s+/g, "").toLowerCase();
function sortCandidates() {
  if (!sortOn() || !OTHERS.at) return [];
  const byPlate = new Map(), byName = new Map();
  const add = (m, k, x) => { if (!m.has(k)) m.set(k, []); m.get(k).push(x); };
  OTHERS.list.forEach(x => { const p = normPlate(x.plateNumber); if (p) add(byPlate, p, x); const n = normName(x.clientName); if (n.length >= 2) add(byName, n, x); });
  const out = [];
  S.records.forEach(r => {
    if (r.mineConfirmed || isBiz(r)) return;
    const p = normPlate(r.plateNumber), hp = p && byPlate.get(p);
    const same = hp && hp.filter(x => isHome(x) === isHome(r));
    if (same && same.length) { out.push({ r, m: same[0], kind: "plate", n: same.filter(x => x.team === same[0].team).length }); return; }
    if (hp) { out.push({ r, m: hp[0], kind: "plateOther", n: 0 }); return; }   // 同車牌、不同險種：可能是同一位客戶，但兩張不算重複
    const hn = byName.get(normName(r.clientName));
    if (hn) out.push({ r, m: hn[0], kind: "name", n: hn.length });
  });
  return out;
}
function renderSortHint() {
  const el = $("sortHint"); if (!el) return;
  if (!sortOn()) { el.classList.add("hidden"); return; }
  if (!OTHERS.at) { if (!OTHERS.loading) loadOthers().then(() => renderSortHint()); el.classList.add("hidden"); return; }
  const n = sortCandidates().length;
  el.classList.toggle("hidden", !n);
  if (n) el.innerHTML = `<span>有 <b class="num">${n}</b> 筆可能是夥伴的客戶</span><button type="button" class="btn btn-sm" id="sortGo">去整理</button>`;
}
document.addEventListener("click", (e) => { if (e.target.closest("#sortGo")) openSort(); });
async function openSort() {
  const L = openLayer("modal", `${head("整理：可能是夥伴的客戶", "比對所有夥伴的客戶群，車牌相同或姓名相同")}<div id="soList" class="so-list"><div class="muted">比對中…</div></div>`);
  await loadOthers(true);
  const box = L.el.querySelector("#soList");
  const draw = () => {
    const list = sortCandidates();
    renderSortHint();
    box.innerHTML = list.length ? list.map(({ r, m, kind }) => {
      const who = TEAM_LABELS[m.team] || m.team, whoName = who.replace(/的客戶$/, "");
      const why = kind === "plateOther" ? `${escHtml(who)}裡有同車牌的${isHome(m) ? HOME_NAME : "車險"}（起保 ${fmtYMD(dueDate(m)) || "—"}）` : kind === "plate" ? `${escHtml(who)}裡也有這台車（起保 ${fmtYMD(dueDate(m)) || "—"}）` : `${escHtml(who)}裡有同名客戶（車牌 ${escHtml(m.plateNumber || "—")}）`;
      return `<div class="so-row" data-id="${r.id}"><b>${escHtml(r.clientName || "—")} · ${escHtml(r.plateNumber || "")}</b>${kindTag(r)}<span class="so-chip ${kind === "name" ? "name" : "plate"}">${kind !== "name" ? "車牌相同" : "只有姓名相同"}</span>
        <div>${why}</div><div class="so-acts"><button type="button" class="btn btn-sm" data-so="move">移給${escHtml(whoName)}</button><button type="button" class="btn2 btn-sm" data-so="mine">是我的客戶</button></div></div>`;
    }).join("") : '<div class="empty">沒有需要整理的資料</div>';
  };
  draw();
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-so]"); if (!b) return;
    const id = b.closest(".so-row").dataset.id;
    const c = sortCandidates().find(x => x.r.id === id); if (!c) return draw();
    const { r, m, kind, n } = c;
    if (b.dataset.so === "mine") {
      try { await recordsCol.doc(id).update({ mineConfirmed: true }); r.mineConfirmed = true; toast("已標記為你的客戶，不會再提醒"); } catch (err) { alert("儲存失敗：" + err.message); }
      return draw();
    }
    let toTrash = false, replace = false;
    if (kind === "plate") {
      const pick = await dupBox(r, m, n, m.team); if (!pick) return;
      toTrash = pick === "trash"; replace = pick === "replace";
    } else if (!(await confirmBox("確定移過去？", `把 ${escHtml(r.clientName || r.plateNumber || "這筆")} 移到「${TEAM_LABELS[m.team]}」。<br><span class="muted">${kind === "plateOther" ? "對方有同車牌的另一種保險，移過去後兩張會分開。" : "只有姓名相同，請確認是同一個人。"}</span>`, "確定移過去"))) return;
    b.disabled = true;
    if (!(await doMove(r, m.team, toTrash, toTrash ? m.id : null))) { b.disabled = false; return; }
    if (replace) { await trashReplaced(m.id, id); OTHERS.list = OTHERS.list.filter(x => x.id !== m.id); }
    S.records = S.records.filter(x => x.id !== id);
    toast(toTrash ? `已移到「${TEAM_LABELS[m.team]}」的不續保（${TRASH_DAYS} 天內可救回）` : replace ? `已覆蓋「${TEAM_LABELS[m.team]}」原有的資料（舊的在對方不續保）` : `已移到「${TEAM_LABELS[m.team]}」`);
    draw(); render();
  });
}
// ---------- 起保提醒設定 ----------
function openRemind({ list, title, sub, onSave }) {
  const sel = new Set(list || DEFAULT_REMIND);
  const L = openLayer("modal", `${head(title || "起保提醒", sub || "")}
    <div class="check-list" id="rmList"></div>
    <div class="row" style="align-items:flex-end"><label class="field" style="flex:1"><span>自訂：提前</span><span class="row"><input class="inp" type="number" min="0" max="365" id="rmN" style="width:80px" placeholder="10"><select class="inp" id="rmU" style="width:90px"><option value="1">天</option><option value="7">週</option><option value="30">個月</option></select></span></label><button type="button" class="btn2" id="rmAdd">加入</button></div>
    <div class="muted" style="font-size:12px;line-height:1.6">套用到所有客戶。可以勾選多個，例如「前 1 週」加「前 1 天」，在起保日前的那幾天早上 9 點左右推播。</div>
    <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn" id="rmOk">完成</button></div>`);
  const draw = () => {
    const opts = new Map(REMIND_OPTIONS); [...sel].forEach(n => { if (!opts.has(n)) opts.set(n, remindLabel([n])); });
    L.el.querySelector("#rmList").innerHTML = [...opts.entries()].sort((a, b) => a[0] - b[0]).map(([n, l]) => `<label><span>${l}</span><input type="checkbox" data-n="${n}" ${sel.has(n) ? "checked" : ""}></label>`).join("");
  };
  draw();
  L.el.querySelector("#rmList").addEventListener("change", (e) => { const n = Number(e.target.dataset.n); e.target.checked ? sel.add(n) : sel.delete(n); });
  L.el.querySelector("#rmAdd").addEventListener("click", () => { const n = Number(L.el.querySelector("#rmN").value) * Number(L.el.querySelector("#rmU").value); if (n >= 0 && n <= 365 && L.el.querySelector("#rmN").value !== "") { sel.add(n); L.el.querySelector("#rmN").value = ""; draw(); } });
  L.el.querySelector("#rmOk").addEventListener("click", async () => {
    const l = [...sel].sort((a, b) => b - a);
    if (!l.length) { toast("至少要選一個提醒時間"); return; }
    closeLayer(L); onSave && onSave(l);
  });
}

// ---------- 提醒中心 ----------
$("alertsBtn").addEventListener("click", openAlerts);
function openAlerts() {
  const today = todayIso();
  const list = S.records.filter(r => isAlerting(r, today)).sort((a, b) => daysLeft(a, today) - daysLeft(b, today));
  const L = openLayer("popover", `<div class="row" style="justify-content:space-between;padding:14px 16px"><b style="font-size:16px">提醒中心</b><button type="button" class="x-btn" data-close aria-label="關閉">×</button></div>
    ${list.length ? list.map(r => { const n = daysLeft(r, today), done = notifiedThisTerm(r); return `<div class="alert-item" data-id="${r.id}"><span class="dot ${done ? "" : "on"}"></span><div style="flex:1;cursor:pointer" data-open><div style="font-size:14px;font-weight:700">${escHtml(r.clientName || "")} ${escHtml(r.plateNumber || "")} ${kindTag(r)} ${dueLabel(n)}</div><div class="muted" style="font-size:12px;margin-top:2px">${remindLabel(remindOf(r))}提醒 · ${done ? "已通知" : "尚未通知"}</div></div><button type="button" class="btn2 btn-sm" data-nt>傳通知</button></div>`; }).join("") : '<div class="empty">目前沒有需要提醒的客戶</div>'}
    <div class="row" style="justify-content:space-between;padding:12px 16px;border-top:1px solid rgba(255,255,255,.06);font-size:13px;flex-wrap:wrap"><span class="muted" id="pushLine">推播狀態檢查中…</span><button type="button" class="btn2 btn-sm" id="pushGo">設定推播</button></div>`);
  L.el.addEventListener("click", (e) => {
    const it = e.target.closest(".alert-item"); if (!it) return;
    if (e.target.closest("[data-nt]")) openNotice(it.dataset.id); else if (e.target.closest("[data-open]")) { closeLayer(L); openDrawer(it.dataset.id); }
  });
  L.el.querySelector("#pushGo").addEventListener("click", () => { closeLayer(L); openSettings("push"); });
  pushStatus().then(s => { const el = L.el.querySelector("#pushLine"); if (el) el.textContent = s.text; });
}

// ---------- 手機推播 ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
function urlB64ToUint8(b64) { const p = "=".repeat((4 - b64.length % 4) % 4); const s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...s].map(c => c.charCodeAt(0))); }
async function subHash(endpoint) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)); return [...new Uint8Array(b)].slice(0, 16).map(x => x.toString(16).padStart(2, "0")).join(""); }
async function pushStatus() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return { ok: false, text: isIOS && !standalone ? "iPhone 要先「加入主畫面」，從主畫面打開才能開推播" : "這個瀏覽器不支援推播" };
  if (Notification.permission === "denied") return { ok: false, text: "通知被關掉了，請到手機設定 › 通知 打開" };
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) return { ok: true, on: true, text: "這台裝置已開啟推播（每天早上 9 點左右）" };
  } catch (e) {}
  return { ok: true, on: false, text: "這台裝置還沒開啟推播" };
}
async function enablePush(teamsWanted) {
  const st = await pushStatus(); if (!st.ok) { alert(st.text); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { alert("沒有允許通知，無法推播"); return false; }
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const kr = await fetch("/api/push-key").then(r => r.json()).catch(() => ({}));
  if (!kr.publicKey) { alert("推播後台還沒設定完成（" + (kr.error || "無法取得金鑰") + "），請聯絡管理者"); return false; }
  let sub = await reg.pushManager.getSubscription();
  if (sub) { try { await sub.unsubscribe(); } catch (e) {} }
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(kr.publicKey) });
  const id = await subHash(sub.endpoint);
  await db.collection("pushSubs").doc(id).set({ uid: S.user.uid, email: S.user.email, sub: JSON.parse(JSON.stringify(sub)), teams: teamsWanted, ua: navigator.userAgent.slice(0, 200), updatedAt: FV.serverTimestamp() });
  localStorage.setItem("CAR_PUSH_TEAMS", JSON.stringify(teamsWanted));
  return true;
}
async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration("/"); const sub = reg && await reg.pushManager.getSubscription();
  if (!sub) return;
  try { await db.collection("pushSubs").doc(await subHash(sub.endpoint)).delete(); } catch (e) {}
  await sub.unsubscribe();
}
async function testPush() {
  const token = await S.user.getIdToken();
  const r = await fetch("/api/push-test", { method: "POST", headers: { Authorization: "Bearer " + token } }).then(x => x.json()).catch(e => ({ error: e.message }));
  if (r.sent) toast(`已送出測試推播到 ${r.sent} 台裝置`); else alert("測試推播失敗：" + (r.error || "沒有已開啟推播的裝置"));
}
function pushTeamsDefault() {
  try { const v = JSON.parse(localStorage.getItem("CAR_PUSH_TEAMS") || "null"); const mine = Array.isArray(v) ? v.filter(t => S.teams.includes(t)) : []; if (mine.length) return mine; } catch (e) {}
  return S.isOwner ? ["beetle"] : S.teams.slice();
}

// ---------- 選單與設定 ----------
$("settingsBtn").addEventListener("click", () => openSettings());
async function openSettings(focus) {
  const u = S.user; if (!u) return;
  const ptDefault = pushTeamsDefault();
  const L = openLayer("modal", `${head("選單與設定")}
    <div class="row" style="gap:12px"><div style="width:44px;height:44px;border-radius:22px;background:#4f46e5;display:flex;align-items:center;justify-content:center;font-weight:800">${escHtml((PEOPLE[u.email] || u.displayName || "我").slice(0, 1))}</div>
      <div style="flex:1;min-width:0"><div style="font-weight:800">${escHtml(PEOPLE[u.email] || u.displayName || "")}</div><div class="muted" style="font-size:12px;overflow:hidden;text-overflow:ellipsis">${escHtml(u.email)}</div></div><button type="button" class="btn2 btn-sm" id="stLogout">登出</button></div>
    <div>
      ${S.teams.length > 1 ? `<div class="set-row"><span>目前客戶群</span><select class="inp" id="stTeam" style="width:200px">${S.teams.map(t => `<option value="${t}" ${t === S.team ? "selected" : ""}>${TEAM_LABELS[t]}</option>`).join("")}</select></div>` : ""}
      <div class="set-row"><span>使用教學<div class="muted" style="font-size:12px">80 秒影片＋一步步帶你走</div></span><span class="row"><button type="button" class="btn2 btn-sm" id="stTutVideo">看影片</button><button type="button" class="btn2 btn-sm" id="stTutTour">走一遍導覽</button><button type="button" class="btn2 btn-sm" id="stNews">本次更新</button></span></div>
      <div class="set-row"><span>提醒時間（所有客戶）</span><button type="button" class="btn2 btn-sm" id="stRemind">${remindLabel(defaultRemind())} ›</button></div>
      <div class="set-row"><span>通知樣式<div class="muted" style="font-size:12px" id="stTplTxt">${noticeTplOf("zh") || noticeTplOf("vi") ? "用你自己存的內容" : "原本的內容（在一鍵通知改完按「儲存」就能換）"}</div></span>${noticeTplOf("zh") || noticeTplOf("vi") ? '<span class="row"><button type="button" class="btn2 btn-sm" id="stTplView">看內容</button><button type="button" class="btn2 btn-sm" id="stTplReset">改回原本的</button></span>' : ""}</div>
      <div class="set-row" id="stPushRow"><span>手機推播<div class="muted" style="font-size:12px" id="stPushTxt">檢查中…</div></span><span class="row"><button type="button" class="btn2 btn-sm" id="stPushTest">測試</button><button type="button" class="btn btn-sm" id="stPush">開啟推播</button></span></div>
      ${S.teams.length > 1 ? `<div class="set-row"><span>要收到哪些客戶群的推播</span><span class="row" style="flex-wrap:wrap" id="stPushTeams">${S.teams.map(t => `<label class="row" style="font-size:13px"><input type="checkbox" value="${t}" ${ptDefault.includes(t) ? "checked" : ""}>${TEAM_LABELS[t]}</label>`).join("")}</span></div>` : ""}
      <div class="set-row"><span>推估收入比例</span><span class="row"><input class="inp" type="number" id="stRate" value="${S.rate}" style="width:80px;text-align:center">%</span></div>
      <div class="set-row"><span>AI 金鑰${S.sharedKey ? "（大家共用）" : ""}</span><button type="button" class="btn2 btn-sm" id="stKey">${apiKey() ? "更換金鑰" : "設定金鑰"}</button></div>
      <div class="set-row"><span>資料</span><span class="row" style="flex-wrap:wrap"><button type="button" class="btn2 btn-sm" id="stImport">匯入</button><button type="button" class="btn2 btn-sm" id="stExport">匯出 CSV</button><button type="button" class="btn2 btn-sm" id="stTrash">不續保${(S.trash || []).length ? `（${S.trash.length}）` : ""}</button><button type="button" class="btn2 btn-sm btn-ghost-red" id="stClear">清除全部</button></span></div>
      ${S.isOwner ? `<div class="set-row"><span>老闆專用<div class="muted" style="font-size:12px">只有你看得到</div></span><span class="row" style="flex-wrap:wrap"><button type="button" class="btn2 btn-sm" id="stPartners">夥伴帳號</button><button type="button" class="btn2 btn-sm" id="stStats">新舊版使用統計</button><button type="button" class="btn2 btn-sm" id="stMigrate">照片搬家（先備份）</button></span></div>` : ""}
    </div>`);
  const q = (id) => L.el.querySelector("#" + id);
  q("stLogout").addEventListener("click", async () => { if (await confirmBox("登出", "確定要登出嗎？", "登出")) { closeLayer(L); doLogout(); } });
  if (q("stTeam")) q("stTeam").addEventListener("change", (e) => switchTeam(e.target.value));
  q("stTutVideo").addEventListener("click", () => { closeLayer(L); if (window.openTutorial) window.openTutorial(); });
  q("stNews").addEventListener("click", () => { closeLayer(L); if (window.openNews) window.openNews(); });
  q("stTutTour").addEventListener("click", () => { closeLayer(L); if (window.startTour) window.startTour(); });
  q("stRemind").addEventListener("click", () => openRemind({ list: defaultRemind(), title: "提醒時間", sub: "所有客戶統一", onSave: async (l) => {
    localStorage.setItem("CAR_DEFAULT_REMIND", JSON.stringify(l)); setGlobalRemind(l); render(); q("stRemind").textContent = remindLabel(l) + " ›";
    try { await db.collection("userPrefs").doc(S.user.uid).set({ email: S.user.email, defaultRemind: l, updatedAt: FV.serverTimestamp() }, { merge: true }); } catch (e) {}
  } }));
  const wanted = () => q("stPushTeams") ? [...q("stPushTeams").querySelectorAll("input:checked")].map(i => i.value) : S.teams.slice();
  const refreshPush = async () => { const s = await pushStatus(); q("stPushTxt").textContent = s.text; q("stPush").textContent = s.on ? "關閉推播" : "開啟推播"; q("stPush").dataset.on = s.on ? "1" : ""; q("stPush").disabled = !s.ok; q("stPushTest").disabled = !s.on; };
  refreshPush();
  q("stPush").addEventListener("click", async () => {
    q("stPush").disabled = true;
    try { if (q("stPush").dataset.on) { await disablePush(); toast("已關閉這台裝置的推播"); } else if (await enablePush(wanted())) toast("推播已開啟"); }
    catch (e) { alert("推播設定失敗：" + e.message); }
    refreshPush();
  });
  if (q("stPushTeams")) q("stPushTeams").addEventListener("change", async () => {
    const t = wanted(); localStorage.setItem("CAR_PUSH_TEAMS", JSON.stringify(t));
    const s = await pushStatus(); if (s.on) { try { await enablePush(t); toast("推播客戶群已更新"); } catch (e) {} }
  });
  q("stPushTest").addEventListener("click", testPush);
  q("stRate").addEventListener("change", (e) => { const v = Number(e.target.value); if (v > 0 && v < 100) { S.rate = v; localStorage.setItem("CAR_RATE", String(v)); render(); } });
  q("stKey").addEventListener("click", async () => {
    const v = prompt("貼上 Google Gemini API 金鑰（老闆設定的會變成大家共用）", apiKey());
    if (v === null) return;
    const k = v.trim(); localStorage.setItem("GEMINI_API_KEY", k);
    if (k) { try { await db.doc("config/gemini").set({ key: k, updatedAt: FV.serverTimestamp() }); S.sharedKey = k; toast("已設為大家共用的金鑰"); } catch (e) { toast("金鑰存在這台裝置（只有老闆能設共用金鑰）"); } }
  });
  q("stTrash").addEventListener("click", () => { closeLayer(L); openTrash(); });
  if (q("stTplView")) q("stTplView").addEventListener("click", () => {
    const t = noticeTplOf("zh") || noticeTplOf("vi");
    const V = openLayer("modal", `${head("我的通知樣式", "黃底的地方會自動代入每位客戶的資料")}<div class="tpl-prev">${tplPreviewHtml(t)}</div><div class="modal-acts"><button type="button" class="btn" data-close>關閉</button></div>`);
  });
  if (q("stTplReset")) q("stTplReset").addEventListener("click", async () => {
    if (!(await confirmBox("改回原本的通知內容？", "你存的通知樣式會刪掉，以後用系統原本的寫法。", "改回原本的", true))) return;
    try { await setNoticeTpl("zh", ""); await setNoticeTpl("vi", ""); toast("已改回原本的通知內容"); q("stTplTxt").textContent = "原本的內容（在一鍵通知改完按「儲存」就能換）"; q("stTplView").parentNode.remove(); } catch (e) { alert("改回失敗：" + e.message); }
  });
  q("stImport").addEventListener("click", () => { $("csvInput").value = ""; $("csvInput").click(); });
  q("stExport").addEventListener("click", () => {
    const list = tabRecords(S.biz);   // 匯出目前分頁那一種
    if (!list.length) { toast("沒有資料可以匯出"); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([S.biz ? exportBizCsv(list) : exportCsv(list)], { type: "text/csv;charset=utf-8;" }));
    a.download = `客戶${S.biz ? "團險" : "車險"}名冊_${todayIso()}.csv`; a.click();
  });
  q("stClear").addEventListener("click", async () => {
    const name = TEAM_LABELS[S.team];
    if (!(await confirmBox("清除全部資料", `會把「${escHtml(name)}」全部 ${S.records.length} 筆資料${S.records.some(isBiz) ? "（車險和團險都會）" : ""}移到不續保（${TRASH_DAYS} 天內可救回）。`, "我確定要清除", true))) return;
    if (prompt(`請輸入「${name}」確認清除`) !== name) { toast("沒有清除"); return; }
    const snap = await recordsCol.where("team", "==", S.team).get();
    for (let i = 0; i < snap.docs.length; i += 400) { const b = db.batch(); snap.docs.slice(i, i + 400).forEach(d => { if (!d.data().deletedAt) b.update(d.ref, { deletedAt: FV.serverTimestamp(), deletedBy: S.user.email }); }); await b.commit(); }
    toast("已移到不續保");
  });
  if (q("stPartners")) q("stPartners").addEventListener("click", () => { closeLayer(L); openPartners(); });
  if (q("stStats")) q("stStats").addEventListener("click", () => openStats());
  if (q("stMigrate")) q("stMigrate").addEventListener("click", () => { closeLayer(L); openMigrate(); });
  if (focus === "push") q("stPushRow").scrollIntoView({ block: "center" });
}

// ---------- 匯入 ----------
$("csvInput").addEventListener("change", (e) => {
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    const txt = String(rd.result || "");
    if (/^\uFEFF?"?類型"?,"?公司名稱/.test(txt)) { alert("這是團險的匯出檔，目前只能匯入車險名冊"); return; }
    openImport(planImport(txt, S.records));
  };
  rd.readAsText(f);
});
function openImport(plan) {
  if (!plan.length) { alert("檔案裡沒有看得懂的資料"); return; }
  const n = { add: 0, update: 0, skip: 0 }; plan.forEach(x => n[x.action]++);
  const tag = { add: '<span class="chip chip-green">新增</span>', update: '<span class="chip chip-blue">更新</span>', skip: '<span class="chip chip-gray">略過</span>' };
  const go = n.add + n.update;
  const L = openLayer("wide", `${head("匯入預覽", `匯入到：${escHtml(TEAM_LABELS[S.team])}｜新增 ${n.add}、更新 ${n.update}、略過 ${n.skip}`)}
    <div class="muted" style="font-size:13px">車險和家庭責任險分開比對；同車牌同起保日會略過；同車牌但日期較新的當作續保更新；身分證、電話等會存進資料卡。</div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>動作</th><th>姓名</th><th>車牌</th><th>起保日</th><th>保費</th><th>車種</th><th>提醒</th></tr></thead><tbody>
    ${plan.map(x => `<tr style="${x.action === "skip" ? "opacity:.55" : ""}"><td>${tag[x.action]}</td><td>${escHtml(x.record.clientName || "—")}</td><td class="mono">${escHtml(x.record.plateNumber)}</td><td>${escHtml(fmtYMD(x.record.startDate))}</td><td>${x.record.fee || ""}</td><td>${escHtml((x.record.vehicleType || "").replace(/ .*/, ""))}</td><td style="color:#fbbf24;font-size:12px">${escHtml([x.reason, ...x.warns].filter(Boolean).join("、"))}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn" id="impGo" ${go ? "" : "disabled"}>${go ? `匯入 ${go} 筆` : "沒有要匯入的資料"}</button></div>`);
  L.el.querySelector("#impGo").addEventListener("click", async () => {
    const btn = L.el.querySelector("#impGo"); btn.disabled = true;
    const team = S.team, todo = plan.filter(x => x.action !== "skip"); let ok = 0, fail = 0;
    for (const x of todo) {
      btn.textContent = `匯入中… ${ok + fail + 1}/${todo.length}`;
      try {
        let id = x.existId;
        const extra = x.profile ? { hasProfile: true } : {};
        if (x.action === "update") await recordsCol.doc(id).update({ ...x.record, ...extra, renewedAt: FV.serverTimestamp() });
        else id = (await recordsCol.add({ ...x.record, ...extra, team, createdAt: FV.serverTimestamp() })).id;
        if (x.profile) {
          const p = {}; Object.entries(x.profile).forEach(([k, v]) => { if (v) p[k] = v; });
          await profilesCol.doc(id).set({ ...p, team, recordId: id, updatedAt: FV.serverTimestamp() }, { merge: true });
        }
        ok++;
      } catch (e) { console.error(e); fail++; }
    }
    closeLayer(L); alert(`匯入完成：成功 ${ok} 筆${fail ? `，失敗 ${fail} 筆` : ""}`);
  });
}

// ---------- 照片放大 ----------
function openLightbox(list, idx) {
  if (!list || !list.length) return;
  let i = idx || 0;
  const el = document.createElement("div"); el.className = "lightbox"; el.setAttribute("role", "dialog");
  const draw = () => {
    el.innerHTML = `<div class="muted" style="font-size:13px">第 ${i + 1} / ${list.length} 張</div>
      <div class="row" style="gap:14px">${list.length > 1 ? '<button type="button" class="btn2" data-p aria-label="上一張" style="width:48px;padding:0;font-size:22px">‹</button>' : ""}<img class="main" src="${list[i]}" alt="照片"> ${list.length > 1 ? '<button type="button" class="btn2" data-n aria-label="下一張" style="width:48px;padding:0;font-size:22px">›</button>' : ""}</div>
      ${list.length > 1 ? `<div class="thumbs">${list.map((p, k) => `<img src="${p}" data-k="${k}" class="${k === i ? "on" : ""}" alt="">`).join("")}</div>` : ""}
      <div class="row"><button type="button" class="btn2" data-o>看原始大小</button><button type="button" class="btn" data-x>關閉</button></div>`;
  };
  draw(); document.body.appendChild(el); lockScroll();
  const close = () => { el.remove(); unlockScroll(); document.removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowLeft") { i = (i - 1 + list.length) % list.length; draw(); } if (e.key === "ArrowRight") { i = (i + 1) % list.length; draw(); } };
  document.addEventListener("keydown", key);
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-x]") || e.target === el) close();
    else if (e.target.closest("[data-p]")) { i = (i - 1 + list.length) % list.length; draw(); }
    else if (e.target.closest("[data-n]")) { i = (i + 1) % list.length; draw(); }
    else if (e.target.dataset.k) { i = Number(e.target.dataset.k); draw(); }
    else if (e.target.closest("[data-o]")) { const img = el.querySelector("img.main"); img.style.maxWidth = img.style.maxWidth ? "" : "none"; img.style.maxHeight = img.style.maxHeight ? "" : "none"; el.style.overflow = "auto"; el.style.justifyContent = "flex-start"; }
  });
}

// ---------- 新舊版使用統計（老闆） ----------
// ---------- 老闆專用：照片搬家（一次性）----------
// 1) 把所有客戶群的完整資料（含照片）下載成 JSON 存在這台電腦 2) 後台逐筆備份並把照片搬到 recordPhotos
async function openMigrate() {
  const L = openLayer("modal", `${head("照片搬家", "照片搬到另外的位置，打開系統時就不用下載全部照片")}
    <div style="font-size:13px;color:#cbd5e1;line-height:1.7" id="mgLog">會先把所有客戶群的完整資料下載成備份檔存到這台電腦，再一筆一筆搬（每筆搬之前資料庫裡也會再備份一份）。搬的過程中大家照常使用不受影響。</div>
    <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn" id="mgGo">開始</button></div>`);
  const log = L.el.querySelector("#mgLog"), go = L.el.querySelector("#mgGo");
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      log.textContent = "下載備份中…";
      const all = [];
      for (const t of S.teams) { const snap = await recordsCol.where("team", "==", t).get(); snap.docs.forEach(d => all.push({ id: d.id, ...d.data() })); }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ at: new Date().toISOString(), teams: S.teams, records: all })], { type: "application/json" }));
      a.download = `車險完整備份_${todayIso()}.json`; a.click();
      log.textContent = `備份檔已下載（${all.length} 筆）。開始搬照片…`;
      let after = null, moved = 0, photos = 0, checked = 0; const errors = [];
      for (;;) {
        const token = await S.user.getIdToken();
        const r = await fetch("/api/photos-migrate", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ after }) }).then(x => x.json());
        if (r.error) throw new Error(r.error);
        checked += r.checked; moved += r.moved; photos += r.photos; errors.push(...r.errors);
        log.textContent = `已檢查 ${checked} 筆，搬好 ${moved} 筆（${photos} 張照片）${errors.length ? `，${errors.length} 筆沒搬（資料沒動）` : ""}…`;
        if (r.done) break;
        after = r.next;
      }
      log.innerHTML = `完成：檢查 ${checked} 筆，搬好 ${moved} 筆、${photos} 張照片。${errors.length ? `<br>${errors.length} 筆沒搬，原資料沒動，可以再按一次重試：<br>${errors.map(e => escHtml(e.id + "：" + e.error)).join("<br>")}` : ""}`;
      go.textContent = "再跑一次"; go.disabled = false;
    } catch (e) { log.textContent = "中斷：" + e.message + "（已搬的不受影響，可以再按一次繼續）"; go.disabled = false; }
  });
}

async function openStats(days) {
  days = days || 30;
  const L = openLayer("wide", `${head("新舊版使用統計", "只有老闆看得到")}<div id="stBody" class="muted">讀取中…</div>`);
  const body = L.el.querySelector("#stBody");
  try {
    const since = new Date(Date.now() - days * 86400000);
    const [us, ps, fb, cfgD] = await Promise.all([
      db.collection("usage").where("at", ">=", since).get(),
      db.collection("userPrefs").get(),
      db.collection("uiFeedback").where("at", ">=", since).get(),
      db.doc("config/ui").get()
    ]);
    const cfg = cfgD.exists ? cfgD.data() : {};
    const P = {};
    const who = (email) => P[email] = P[email] || { email, name: PEOPLE[email] || email.split("@")[0], ui: "", newN: 0, oldN: 0, ai: 0, ms: 0, changed: 0, fields: 0, reasons: [] };
    ps.docs.forEach(d => { const x = d.data(); if (x.email) who(x.email).ui = x.ui || ""; });
    us.docs.forEach(d => {
      const x = d.data(); if (!x.email) return; const p = who(x.email);
      if (x.kind === "ai") { p.ai++; p.ms += x.ms || 0; p.changed += x.changed || 0; p.fields += x.fields || 0; }
      else if (x.ui === "new") p.newN++; else p.oldN++;
    });
    fb.docs.forEach(d => { const x = d.data(); if (x.email && x.to === "old") who(x.email).reasons.push([...(x.reasons || []), x.note].filter(Boolean).join("、") || "（沒寫原因）"); });
    const rows = Object.values(P).sort((a, b) => (b.newN + b.oldN) - (a.newN + a.oldN));
    const tn = rows.reduce((t, p) => t + p.newN, 0), to = rows.reduce((t, p) => t + p.oldN, 0);
    const chosenNew = rows.filter(p => p.ui === "new").length;
    const aiN = rows.reduce((t, p) => t + p.ai, 0), aiMs = rows.reduce((t, p) => t + p.ms, 0);
    const fields = rows.reduce((t, p) => t + p.fields, 0), changed = rows.reduce((t, p) => t + p.changed, 0);
    const pct = (a, b) => b ? Math.round(a * 100 / b) + "%" : "—";
    body.className = "";
    body.innerHTML = `<div class="row" style="justify-content:flex-end"><div class="seg" id="stDays">${[7, 30, 90].map(d => `<button type="button" data-d="${d}" class="${d === days ? "on" : ""}">${d} 天</button>`).join("")}</div></div>
      <div class="kpis" style="margin-top:10px">
        <div class="tile"><div class="t">目前選新版的人</div><div class="v">${chosenNew} / ${rows.filter(p => p.ui).length}</div></div>
        <div class="tile"><div class="t">新版開啟次數</div><div class="v">${tn}</div><div class="muted" style="font-size:12px">佔全部 ${pct(tn, tn + to)}</div></div>
        <div class="tile"><div class="t">舊版開啟次數</div><div class="v">${to}</div><div class="muted" style="font-size:12px">佔全部 ${pct(to, tn + to)}</div></div>
        <div class="tile"><div class="t">AI 讀取（新版）</div><div class="v">${aiN ? (aiMs / aiN / 1000).toFixed(1) + " 秒" : "—"}</div><div class="muted" style="font-size:12px">${aiN} 張 · 欄位不用改的比例 ${fields ? pct(fields - changed, fields) : "—"}</div></div>
      </div>
      <div class="tbl-wrap" style="margin-top:12px"><table class="tbl"><thead><tr><th>夥伴</th><th>目前用</th><th>新版開啟</th><th>舊版開啟</th><th>AI 讀取</th><th>回舊版原因</th></tr></thead><tbody>
      ${rows.length ? rows.map(p => `<tr><td style="font-weight:700">${escHtml(p.name)}</td><td>${p.ui ? `<span class="chip ${p.ui === "new" ? "chip-blue" : "chip-gray"}">${p.ui === "new" ? "新版" : "舊版"}</span>` : '<span class="muted">還沒選</span>'}</td><td>${p.newN}</td><td>${p.oldN}</td><td>${p.ai ? `${p.ai} 張 · ${(p.ms / p.ai / 1000).toFixed(1)} 秒` : "—"}</td><td class="muted">${escHtml(p.reasons.join("；") || "—")}</td></tr>`).join("") : '<tr><td colspan="6" class="muted">還沒有紀錄</td></tr>'}
      </tbody></table></div>`;
    body.querySelector("#stDays").addEventListener("click", (e) => { const b = e.target.closest("[data-d]"); if (b) { closeLayer(L); openStats(Number(b.dataset.d)); } });
  } catch (e) {
    body.textContent = "讀取失敗：" + e.message + "（如果是權限問題，代表資料庫規則還沒更新）";
  }
}

// ---------- 啟動 ----------
initBiz();
resetForm();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
const qp = new URLSearchParams(location.search);
if (qp.get("r")) { const want = qp.get("r"); const t = setInterval(() => { if (byId(want)) { clearInterval(t); openDrawer(want); } }, 400); setTimeout(() => clearInterval(t), 15000); }
