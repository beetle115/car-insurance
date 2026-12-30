// ===== 新版共用：資料與規則（不碰畫面）=====
const firebaseConfig = {
  apiKey: "AIzaSyDSY6f7x1OojDowvM8mXhYofJtLBI0NiIM",
  authDomain: "codeartifact-omega-ten.vercel.app",
  projectId: "carinsurance-d84b5",
  storageBucket: "carinsurance-d84b5.firebasestorage.app",
  messagingSenderId: "754004537582",
  appId: "1:754004537582:web:f31e387d02ca8c39bfc3ff"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
// 手機本機快取：第二次打開先顯示上次的資料，再背景同步差異
db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
const auth = firebase.auth();
const FV = firebase.firestore.FieldValue;
const recordsCol = db.collection("car_insurances");
const profilesCol = db.collection("profiles");
const photosCol = db.collection("recordPhotos");   // 保單照片另外存，點「照片」才下載

const OWNER_EMAIL = "beetle115.chen@gmail.com";
const TEAM_LABELS = { beetle: "甲霖的客戶", hoang: "阮氏秋恒的客戶", jimmy: "俊諺的客戶", p0911: "東東的客戶", angel: "湘的客戶", yiqi: "翊淇的客戶", diao: "刁哥的客戶", kairou: "凱柔的客戶", qiuqiu: "邱邱的客戶", yumin: "玉敏的客戶", yishao: "奕韶的客戶", rouyu: "柔鈺的客戶" };
const PEOPLE = {
  "beetle115.chen@gmail.com": "甲霖", "as41877056@gmail.com": "助理", "thuhangnguyen205@gmail.com": "阮氏秋恒",
  "jimmy7290@gmail.com": "俊諺", "t0911688187@gmail.com": "東東", "angel21535@gmail.com": "湘", "lawbigma@gmail.com": "翊淇",
  "briskly0405@gmail.com": "刁哥", "iso900235@gmail.com": "刁哥太太",
  "rouuu12@gmail.com": "凱柔", "jerry19950407@gmail.com": "邱邱", "kitty24272003@gmail.com": "玉敏", "yishaohuang@gmail.com": "奕韶", "iam941349@gmail.com": "柔鈺"
};
// 夥伴名單：以 Firestore config/access 為準（老闆在「設定 › 夥伴帳號」自己改）；上面兩份是還沒建名單前的預設值。
// 名單格式：{ teams: { id: { label, active } }, members: { email: [teamId…] }, names: { email: 名字 } }
const BUILTIN_MEMBERS = {
  beetle: ["as41877056@gmail.com"], hoang: ["thuhangnguyen205@gmail.com"], jimmy: ["jimmy7290@gmail.com"],
  p0911: ["t0911688187@gmail.com"], angel: ["angel21535@gmail.com"], yiqi: ["lawbigma@gmail.com", "as41877056@gmail.com"],
  diao: ["briskly0405@gmail.com", "iso900235@gmail.com"], kairou: ["rouuu12@gmail.com"], qiuqiu: ["jerry19950407@gmail.com"],
  yumin: ["kitty24272003@gmail.com"], yishao: ["yishaohuang@gmail.com"], rouyu: ["iam941349@gmail.com"]
};
const BUILTIN_LABELS = Object.assign({}, TEAM_LABELS), BUILTIN_PEOPLE = Object.assign({}, PEOPLE);
function builtinAccess() {
  const teams = {}, members = {}, names = {};
  Object.keys(BUILTIN_LABELS).forEach((t, i) => { teams[t] = { label: BUILTIN_LABELS[t], active: true, order: i }; });
  Object.keys(BUILTIN_MEMBERS).forEach(t => BUILTIN_MEMBERS[t].forEach(e => { (members[e] = members[e] || []).push(t); }));
  Object.keys(BUILTIN_PEOPLE).forEach(e => { if (e !== OWNER_EMAIL) names[e] = BUILTIN_PEOPLE[e]; });
  return { teams, members, names };
}
// 把名單套進 TEAM_LABELS / PEOPLE（照 order 排）
function applyAccess(a) {
  if (!a || !a.teams) return;
  const ids = Object.keys(a.teams).sort((x, y) => (a.teams[x].order ?? 999) - (a.teams[y].order ?? 999));
  Object.keys(TEAM_LABELS).forEach(k => delete TEAM_LABELS[k]);
  ids.forEach(t => { TEAM_LABELS[t] = a.teams[t].label || t; });
  Object.assign(PEOPLE, a.names || {});
}
try { applyAccess(JSON.parse(localStorage.getItem("CAR_ACCESS") || "null")); } catch (e) {}
const NOTICE_LANG = { hoang: "vi" };
const DEFAULT_REMIND = [1];            // 預設：起保日前 1 天
const REMIND_OPTIONS = [[0, "起保當天"], [1, "前 1 天"], [3, "前 3 天"], [7, "前 1 週"], [14, "前 2 週"], [30, "前 1 個月"]];
const GEMINI_MODEL = "gemini-3.5-flash-lite";

const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normPlate = (p) => (p || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
const pad2 = (n) => String(n).padStart(2, "0");

// ---------- 日期 ----------
function todayIso() { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function isoToDate(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }
function addYearsIso(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const dd = (m === 2 && d === 29) ? 28 : d;
  return `${y + n}-${pad2(m)}-${pad2(dd)}`;
}
function daysBetween(fromIso, toIso) { return Math.round((isoToDate(toIso) - isoToDate(fromIso)) / 86400000); }
function fmtMD(iso) { if (!iso) return ""; const [, m, d] = iso.split("-"); return `${parseInt(m, 10)}/${parseInt(d, 10)}`; }
function fmtYMD(iso) { return iso ? iso.replace(/-/g, "/") : ""; }
function fmtRocMD(d) {
  if (!d || !d.includes("-")) return d || "";
  const [y, m, dd] = d.split("-");
  return `${parseInt(y, 10) - 1911}/${parseInt(m, 10)}/${parseInt(dd, 10)}`;
}
function cleanDate(dStr) {
  if (!dStr) return "";
  let m = String(dStr).match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = String(dStr).match(/(\d{2,3})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return `${parseInt(m[1], 10) + 1911}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return "";
}

// ---------- 保單照片 ----------
// 照片存在 recordPhotos/{客戶資料 id}：{ team, photos: [dataURL], updatedAt }；客戶資料只記 photoCount。
// 舊資料的照片還在客戶資料的 photos / photo 欄位裡，讀取時兩種都認得。
const PHOTO_DOC_MAX = 900000;
function inlinePhotos(r) { return r && Array.isArray(r.photos) ? r.photos : (r && r.photo ? [r.photo] : null); }
function photoCountOf(r) { const l = inlinePhotos(r); return l ? l.length : (Number(r && r.photoCount) || 0); }
// 照片快取：同一位客戶看過就不重抓；先用手機裡存過的（離線快取），張數對得上就直接顯示，同時在背景向伺服器更新
const PHOTO_MEM = new Map();   // id -> { n: 張數, list }
const PHOTO_INFLIGHT = new Map();
const docPhotos = (d) => d && d.exists && Array.isArray(d.data().photos) ? d.data().photos : [];
async function fetchPhotos(id, n) {
  const ref = photosCol.doc(id);
  let fromCache = null;
  try { fromCache = docPhotos(await ref.get({ source: "cache" })); } catch (e) {}
  const server = ref.get().then(d => { const l = docPhotos(d); PHOTO_MEM.set(id, { n: l.length, list: l }); return l; });
  if (fromCache && fromCache.length && fromCache.length === n) { server.catch(() => {}); PHOTO_MEM.set(id, { n, list: fromCache }); return fromCache; }
  return server;
}
async function loadPhotos(r) {
  const l = inlinePhotos(r); if (l) return [...l];
  if (!r || !r.photoCount) return [];
  const n = Number(r.photoCount), hit = PHOTO_MEM.get(r.id);
  if (hit && hit.n === n) return [...hit.list];
  if (!PHOTO_INFLIGHT.has(r.id)) PHOTO_INFLIGHT.set(r.id, fetchPhotos(r.id, n).finally(() => PHOTO_INFLIGHT.delete(r.id)));
  return [...(await PHOTO_INFLIGHT.get(r.id))];
}
// 預先下載（打開客戶、手指碰到「照片」按鈕時），等真的要看時就已經好了
function prefetchPhotos(r) { if (r && !inlinePhotos(r) && r.photoCount) loadPhotos(r).catch(() => {}); }
function fitPhotos(list) {
  const out = [...list];
  while (out.length > 1 && JSON.stringify(out).length > PHOTO_DOC_MAX) out.shift();
  return out;
}
// 先寫照片，再回傳要一起寫進客戶資料的欄位（photoCount，並清掉舊的內嵌照片）
// 超過上限時先把照片縮小重存（從最大張開始），縮到最小還放不下才移除最舊的
const SHRINK_STEPS = [[900, 0.62], [800, 0.55], [700, 0.5], [600, 0.45]];
function photoSize(list) { return JSON.stringify(list).length; }
// keep：要盡量保持清楚的照片（例如會傳給客戶的投保內容），其他照片全部縮完還不夠才縮它
async function shrinkPhotos(list, keep) {
  let out = [...list];
  const keepSet = new Set(keep || []);
  const groups = [out.map((p, i) => i).filter(i => !keepSet.has(i)), [...keepSet].filter(i => i < out.length)];
  for (const group of groups) for (const [dim, q] of SHRINK_STEPS) {
    if (photoSize(out) <= PHOTO_DOC_MAX) break;
    const order = [...group].sort((a, b) => out[b].length - out[a].length);
    for (const i of order) {
      if (photoSize(out) <= PHOTO_DOC_MAX) break;
      try {
        const img = new Image(); img.src = out[i]; await img.decode();
        const smaller = drawJpeg(img, dim, q);
        if (smaller.length < out[i].length) out[i] = smaller;
      } catch (e) {}
    }
  }
  return out;
}
async function savePhotos(id, team, list, keep) {
  const fit = fitPhotos(await shrinkPhotos(list || [], keep));
  if (fit.length) await photosCol.doc(id).set({ team, photos: fit, updatedAt: FV.serverTimestamp() });
  else { try { await photosCol.doc(id).delete(); } catch (e) {} }
  PHOTO_MEM.set(id, { n: fit.length, list: [...fit] });
  return { fields: { photoCount: fit.length, photos: FV.delete(), photo: FV.delete() }, dropped: (list || []).length - fit.length, list: fit };
}
async function deletePhotos(id) { PHOTO_MEM.delete(id); try { await photosCol.doc(id).delete(); } catch (e) {} }

// 倒數以「起保日」為準：先登記續保通知單，客戶繳費後保期才正式啟動
function dueDate(r) { return r.startDate || r.expiryDate || ""; }
// 這一期（這個起保日）是否已繳費
// 繳費後起保日自動 +1 年，paidFor 記上一期的起保日；離新一期起保日 60 天內就回到「未繳」開始提醒
const PAID_HIDE_DAYS = 60;
function isPaid(r) {
  const d = dueDate(r); if (!d || !r.paidFor) return false;
  if (r.paidFor === d) return true;                       // 舊資料：標記已繳但沒加年
  return (addYearsIso(r.paidFor, 1) === d || r.paidTo === d) && daysBetween(todayIso(), d) > PAID_HIDE_DAYS;
}
// 這筆是「繳費後自動換到下一期」的（可以復原）
function isRolledPaid(r) { const d = dueDate(r); return !!(d && r.paidFor && r.paidFor !== d && (addYearsIso(r.paidFor, 1) === d || r.paidTo === d)); }

// ---------- 保期：任意險起保／到期、強制險起保／到期 ----------
// startDate＝任意險這一期的起保日（也是要客戶繳費的日子，倒數算到這天）；endDate＝任意險到期日
// 舊資料沒有 endDate：當作一年期。強制險日期只有新資料才有（compulsoryFrom／compulsoryTo）
// 到期日不在起保日之後（例如舊版按繳費只把起保日加一年）就當作一年期
function policyEnd(r) { const s = dueDate(r); return r.endDate && (!s || r.endDate > s) ? r.endDate : (s ? addYearsIso(s, 1) : ""); }
// 強制險到期日：新欄位優先；舊資料「沒切齊」時記的強制險起保日（＝舊的到期日）只拿來顯示
function compEnd(r) {
  if (r.compulsoryTo) return r.compulsoryTo;
  const cs = compState(r);
  if (!cs.aligned && cs.compStart) return cs.compStart;
  return "";
}
// 強制險比任意險先到期（例如在外面保兩年）：30 天內開始提醒；過期超過 30 天就不再提醒（請改日期）
const COMP_REMIND_DAYS = 30;
function compFirst(r, today) {
  const c = r.compulsoryTo, d = dueDate(r);
  if (!c || !d || c >= d) return null;
  const n = daysBetween(today || todayIso(), c);
  return n <= COMP_REMIND_DAYS && n >= -30 ? n : null;
}
// 月數（大約）：一年期 12、兩年期 24、短期 8…
function termMonths(a, b) {
  if (!a || !b) return 0;
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) + (d2 - d1 >= 15 ? 1 : d2 - d1 <= -15 ? -1 : 0));
}
function termLabel(a, b) {
  const m = termMonths(a, b);
  if (!m) return "";
  if (m === 12) return "一年期";
  if (m === 24) return "兩年期";
  if (m % 12 === 0) return `${m / 12} 年期`;
  return m < 12 ? `短期 ${m} 個月` : `${m} 個月`;
}
function isShortTerm(r) { const s = dueDate(r), e = r.endDate; return !!(s && e && e > s && termMonths(s, e) < 12); }
function daysLeft(r, today) {
  const d = dueDate(r); if (!d) return null;
  const n = daysBetween(today || todayIso(), d), c = compFirst(r, today);
  return c !== null && c < n ? c : n;
}
function urgencyGroup(n) {
  if (n === null) return "nodate";
  if (n < -60) return "lost";
  if (n < 0) return "overdue";
  if (n <= 7) return "week";
  if (n <= 30) return "month";
  return "later";
}
function dueLabel(n) {
  if (n === null) return "未投保車險";
  if (n < 0) return `過起保 ${-n} 天`;
  if (n === 0) return "今天起保";
  if (n === 1) return "明天起保";
  return `剩 ${n} 天`;
}
// 提醒時間統一設定（每個人在「設定」裡設一次，套用到所有客戶）
let GLOBAL_REMIND = DEFAULT_REMIND;
function setGlobalRemind(l) { GLOBAL_REMIND = Array.isArray(l) && l.length ? l : DEFAULT_REMIND; }
function remindOf() { return GLOBAL_REMIND; }
function remindLabel(list) {
  const s = [...list].sort((a, b) => b - a).map(n => n === 0 ? "當天" : n % 30 === 0 ? `前 ${n / 30} 個月` : n % 7 === 0 ? `前 ${n / 7} 週` : `前 ${n} 天`);
  return s.join("、");
}
function isAlerting(r, today) {
  if (isPaid(r) && compFirst(r, today) === null) return false;   // 強制險先到期：任意險繳了也要提醒
  const n = daysLeft(r, today);
  if (n === null || n < -30) return false;
  return n <= Math.max(...remindOf(r));
}
function notifiedThisTerm(r) { return r.notifiedFor && r.notifiedFor === dueDate(r); }

// ---------- 其他欄位 ----------
function cleanCompany(c) {
  return (c || "").replace(/(產物保險股份有限公司|產物保險|產險|股份有限公司|保險)/g, "").trim() || "富邦";
}
function recordFee(r) {
  const val = Number(r.fee !== undefined ? r.fee : (r.premium !== undefined ? r.premium : (r.totalFee || 0)));
  return !isNaN(val) && val > 0 ? val : 0;
}
// 險種：家庭責任險掛在車牌下，但自己一張繳費單。policyKind "home"＝家庭責任險；沒有這個欄位就是車險
// 凡是用車牌比對的地方都要連險種一起比（2026-12-24 甲霖）
function isHome(r) { return !!r && r.policyKind === "home"; }
const HOME_NAME = "家庭責任險";
// 單強：只有強制險、沒有任意險。startDate／endDate 跟強制險日期存成一樣，倒數、依月份、繳費就照常
function isCompOnly(r) { return !!r && !!r.compOnly && !isHome(r); }
const COMP_NAME = "強制險";
// 團險・其他：沒有車牌的一年一約保單，自己一個分頁（邏輯在 group.js）；先開給甲霖和助理（2026-12-30）
const BIZ_KINDS = { group: "團險", fire: "火險", liability: "公共責任", misc: "其他" };
const BIZ_TEAMS = ["beetle"];
function isBiz(r) { return !!r && Object.prototype.hasOwnProperty.call(BIZ_KINDS, r.policyKind || ""); }
function bizName(r) { return BIZ_KINDS[r.policyKind] || ""; }
function samePolicy(a, b) { const p = normPlate(a.plateNumber); return !!p && p === normPlate(b.plateNumber) && isHome(a) === isHome(b) && !isBiz(a) && !isBiz(b); }
function isCar(r) { return (r.vehicleType || "").includes("汽"); }
function compState(r) {
  if (isHome(r) || isBiz(r)) return { has: true, aligned: true, compStart: "" };   // 家庭責任險跟強制險無關：不提醒未含強、未切齊
  const has = r.hasCompulsory !== undefined ? !!r.hasCompulsory : !r.uncompulsory;
  // 「含強制險」＝強制險是不是在我這裡買的；「切齊」＝強制險日期有沒有跟任意險切齊。兩個各自獨立
  // 舊資料（沒有 compIndep）在「未含強」時切齊被強制關掉，那個值沒有意義，當作切齊
  const aligned = r.compulsoryAligned === undefined || (!has && !r.compIndep) ? true : !!r.compulsoryAligned;
  return { has, aligned, compStart: r.compulsoryStartDate || "" };
}
function compFields(has, aligned, compStart) {
  return { hasCompulsory: !!has, compulsoryAligned: !!aligned, compIndep: true, compulsoryStartDate: !aligned ? (compStart || "") : "", uncompulsory: !(has && aligned) };
}
function compFromAi(p) {
  const has = p.hasCompulsory !== undefined ? !!p.hasCompulsory : !p.uncompulsory;
  if (!has) return { has: false, aligned: true, compStart: "" };   // 保單上沒有強制險：切齊與否讀不到，預設切齊，可自己關
  const cs = cleanDate(p.compulsoryStartDate || ""), ce = cleanDate(p.compulsoryEndDate || "");
  const vs = cleanDate(p.startDate || ""), ve = cleanDate(p.endDate || "");
  let aligned = true;
  if (ce && ve) aligned = ce === ve; else if (cs && vs) aligned = cs === vs;
  return { has: true, aligned, compStart: aligned ? "" : cs };
}

function findMatchedRecord(records, plate, name, home) {
  if (!plate && !name) return null;
  records = records.filter(r => !isBiz(r) && isHome(r) === !!home);
  const cp = normPlate(plate), numOnly = cp.replace(/[^0-9]/g, "");
  let hit = records.find(r => normPlate(r.plateNumber) === cp && cp);
  if (hit) return hit;
  if (name && numOnly.length >= 3) {
    hit = records.find(r => (r.clientName || "").trim() === name.trim() && (r.plateNumber || "").replace(/[^0-9]/g, "") === numOnly);
    if (hit) return hit;
  }
  if (numOnly.length >= 3) {
    hit = records.find(r => {
      const rp = normPlate(r.plateNumber);
      if (rp.replace(/[^0-9]/g, "") !== numOnly || rp.length !== cp.length) return false;
      let diff = 0; for (let i = 0; i < cp.length; i++) if (cp[i] !== rp[i]) diff++;
      return diff <= 1;
    });
    if (hit) return hit;
  }
  return null;
}

// ---------- 投保內容 ----------
const COVERAGE_ITEMS = [
  { key: "body", name: "車體險", short: "車體", hasType: true, ph: "保額，例：31.8萬" },
  { key: "tpBodily", name: "第三人責任－體傷", short: "第三人體傷", ph: "例：每人200萬/每事故2000萬" },
  { key: "tpProperty", name: "第三人責任－財損", short: "財損", ph: "例：20萬" },
  { key: "excess", name: "超額責任", short: "超額", ph: "例：1000萬" },
  { key: "driver", name: "駕駛人傷害", short: "駕駛人", ph: "例：200萬" },
  { key: "rental", name: "代步費用", short: "代步", ph: "例：每日1000元" },
  { key: "passenger", name: "乘客險", short: "乘客", ph: "例：每人200萬/每事故800萬" },
  { key: "consolation", name: "慰問金", short: "慰問金", ph: "例：每人5萬" },
  { key: "legal", name: "訴訟費用", short: "訴訟", ph: "例：20萬" },
  { key: "tow", name: "道路救援／拖吊", short: "拖吊", ph: "例：100公里" },
  { key: "home", name: "家庭責任險", short: "家庭責任", ph: "例：200萬" },
  { key: "other", name: "其他", short: "其他", ph: "自由填寫" }
];
// 這張是不是家庭責任險：看投保內容，不看標題（車險也可能用「汽車暨家庭綜合保險」同一種表格）
// 同一張單有車險項目或強制險 → 當車險，家庭責任險列在投保內容裡
function detectHome(p, cov) {
  if (!p || p.hasCompulsory === true) return false;
  if (p.policyKind === "home") return true;
  const on = Object.keys(cov || {}).filter(k => cov[k] && cov[k].on);
  return on.includes("home") && on.every(k => k === "home" || k === "other");
}
// 這張是不是單強：AI 要明確說沒有任意險；任意險日期跟強制險不同、或投保內容讀到任意險項目就不算
// （強制險常被讀成第三人體傷、也可附加駕駛人傷害，這兩項不拿來判斷）
function detectCompOnly(p, cov) {
  if (!p || p.hasCompulsory !== true || p.hasVoluntary !== false || p.policyKind === "home") return false;
  const s = cleanDate(p.startDate || ""), e = cleanDate(p.endDate || ""), cs = cleanDate(p.compulsoryStartDate || ""), ce = cleanDate(p.compulsoryEndDate || "");
  if ((s && cs && s !== cs) || (e && ce && e !== ce)) return false;
  return !["body", "tpProperty", "excess", "passenger", "rental"].some(k => cov && cov[k] && cov[k].on);
}
const BODY_TYPES = ["甲式", "乙式", "丙式"];
function normalizeCoverage(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  COVERAGE_ITEMS.forEach(it => {
    const v = raw[it.key];
    if (!v) return;
    const on = typeof v === "object" ? !!v.on : !!v;
    if (!on) return;
    const o = { on: true, amount: typeof v === "object" ? String(v.amount || "").trim() : "" };
    if (it.hasType) { const t = String(v.type || ""); o.type = BODY_TYPES.find(b => t.includes(b[0])) || ""; }
    out[it.key] = o;
  });
  return out;
}
function coverageCount(cov) { return Object.values(cov || {}).filter(v => v && v.on).length; }
function coverageChips(cov) {
  return COVERAGE_ITEMS.filter(it => cov && cov[it.key] && cov[it.key].on)
    .map(it => it.key === "body" && cov.body.type ? `車體${cov.body.type}` : it.short);
}

// ---------- 續保通知文字（與舊版相同） ----------
function givenNameOf(rawName) {
  rawName = (rawName || "").trim();
  if (!rawName) return "車主";
  const compound = ["歐陽", "司馬", "上官", "諸葛", "東方", "皇甫", "尉遲", "公孫", "令狐", "宇文", "長孫", "慕容", "司徒", "司空", "端木", "百里", "東郭", "南宮", "呼延", "軒轅", "范姜", "張簡"];
  const c = compound.find(s => rawName.startsWith(s) && rawName.length > s.length);
  if (c) return rawName.slice(c.length);
  return rawName.length >= 2 ? rawName.slice(1) : rawName;
}
function noticeLangOf(r, team) { return NOTICE_LANG[r.team || team] || "zh"; }
// ---------- 自訂通知樣式（2026-12-15 甲霖）：個資用 {姓名}{車牌}{公司}{日期}{保費} 代入 ----------
const TPL_KEYS = ["姓名", "車牌", "公司", "日期", "保費"];
function noticeVars(r, lang) {
  const due = dueDate(r) || r.startDate || r.expiryDate || "";
  let date = due;
  if (due) { const p = due.split("-"); date = lang === "vi" ? `${parseInt(p[2], 10)}/${parseInt(p[1], 10)}` : `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日`; }
  const fee = recordFee(r);
  return { 姓名: lang === "vi" ? "" : givenNameOf(r.clientName), 車牌: r.plateNumber || "", 公司: r.company || "產險", 日期: date, 保費: fee > 0 ? fee.toLocaleString(lang === "vi" ? "vi-VN" : undefined) : "", _fee: fee > 0 ? String(fee) : "" };
}
// 強制險提醒（⚠️ 那行）一律自動產生，不存進樣式
const COMP_ONLY_TIP = "💡 強制險不賠對方的車損，建議這次加保第三責任險";
function noticeWarn(r, lang) {
  const cst = compState(r);
  if (lang === "vi") return "";
  if (isCompOnly(r)) return COMP_ONLY_TIP;
  if (!cst.has) return "⚠️ 原本沒有強制險，建議這次一起保";
  if (!cst.aligned) return "⚠️ 強制險到期日不同，建議這次一起切齊";
  return "";
}
// 把這次改好的通知文字變成樣式：拿掉自動加的繳費行與強制險提醒，個資換成 {欄位}
function makeNoticeTpl(text, r, lang, payExtra) {
  if (isHome(r)) text = swapKind(text, lang, false);   // 樣式是車險、家庭責任險共用的，存成車險的說法
  let t = String(text || "").replace(/\r/g, "");
  if (isCompOnly(r) && lang !== "vi") t = t.split("\n").filter(l => !/^\s*💡\s*強制險/.test(l)).join("\n").split(COMP_NAME).join("車險");
  if (payExtra) t = t.split(payExtra).join("");
  t = t.split("\n").filter(l => !/^\s*⚠️/.test(l)).join("\n");
  const v = noticeVars(r, lang);
  const pairs = [["車牌", v.車牌], ["日期", v.日期], ["保費", v.保費], ["保費", v._fee], ["公司", v.公司], ["姓名", v.姓名]]
    .filter(([, val]) => val && String(val).length >= 1).sort((a, b) => String(b[1]).length - String(a[1]).length);
  for (const [k, val] of pairs) t = t.split(String(val)).join(`{${k}}`);
  return t.replace(/\n{3,}/g, "\n\n").trim();
}
// 通知文字的險種名稱：車險 ⇄ 家庭責任險
const KIND_WORDS = { zh: ["車險", HOME_NAME], vi: ["bảo hiểm của xe", "bảo hiểm trách nhiệm gia đình của xe"] };
function swapKind(text, lang, toHome) { const [car, home] = KIND_WORDS[lang === "vi" ? "vi" : "zh"]; return String(text || "").split(toHome ? car : home).join(toHome ? home : car); }
// 用樣式產生通知：沒有保費的客戶，含 {保費} 的那行整行拿掉；強制險提醒放在最後一行之前
function fillNoticeTpl(tpl, r, lang) {
  const v = noticeVars(r, lang);
  let lines = (isHome(r) ? swapKind(tpl, lang, true) : isCompOnly(r) && lang !== "vi" ? String(tpl).split("車險").join(COMP_NAME) : String(tpl)).split("\n").filter(l => !(l.includes("{保費}") && !v.保費));
  let t = lines.join("\n").replace(/\{(姓名|車牌|公司|日期|保費)\}/g, (m, k) => v[k] || "");
  const w = noticeWarn(r, lang);
  if (w) { const cut = t.lastIndexOf("\n"); t = cut > 0 ? t.slice(0, cut) + "\n" + w + t.slice(cut) : t + "\n" + w; }
  return t;
}
// 團險・其他：對公司窗口說話，不提車牌、強制險，也不套車險的通知樣式
function buildBizNotice(r) {
  const p = (dueDate(r) || "").split("-"), date = p.length === 3 ? `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日` : "", fee = recordFee(r);
  const items = (r.items || []).map(x => x.name).filter(Boolean), kind = r.policyKind === "misc" ? (items[0] || "保險") : r.policyKind === "liability" ? "公共責任險" : bizName(r);
  return `${r.contactName ? r.contactName + " " : ""}您好🌸\n` +
    `【${r.clientName || ""}】的${kind}（${r.company || "產險"}）即將於 ${date} 到期囉！\n` +
    (items.length > 1 ? `📋 投保險種：${items.join("、")}\n` : "") +
    (fee ? `💰 續保保費：約 NT$${fee.toLocaleString()}\n` : "") +
    (r.policyKind === "group" ? `👥 目前投保 ${r.headcount ? r.headcount + " 人" : "人數"}，如果員工有異動請先跟我說\n` : "") +
    `有問題隨時找我，繳完幫我拍收據喔 😊`;
}
function buildNotice(r, lang, tpl) {
  if (isBiz(r)) return buildBizNotice(r);
  if (tpl) return fillNoticeTpl(tpl, r, lang);
  const dateStr = r.startDate || r.expiryDate || "";
  const due = dueDate(r) || dateStr;
  const feeNum = recordFee(r);
  const cst = compState(r);
  if (lang === "vi") {
    let viDate = due; if (due) { const p = due.split("-"); viDate = `${parseInt(p[2], 10)}/${parseInt(p[1], 10)}`; }
    const viFee = feeNum > 0 ? `💰 Phí gia hạn bảo hiểm là NT$ ${feeNum.toLocaleString("vi-VN")}\n` : "";
    let viWarn = "";
    if (!cst.has) viWarn = "⚠️ Lưu ý: xe này trước đây chưa có bảo hiểm bắt buộc, lần này anh/chị nên mua kèm để được bảo vệ đầy đủ.\n";
    else if (!cst.aligned) {
      let cs = ""; if (cst.compStart) { const q = cst.compStart.split("-"); cs = ` (bắt đầu từ ${parseInt(q[2], 10)}/${parseInt(q[1], 10)}/${q[0]})`; }
      viWarn = `⚠️ Lưu ý: bảo hiểm bắt buộc${cs} của anh/chị hết hạn khác ngày với bảo hiểm tự nguyện, lần này nên gộp chung một ngày để sau này chỉ cần nhớ một ngày hết hạn.\n`;
    }
    return `Xin chào anh/chị! 🌸\n` +
      `Em xin nhắc: ${KIND_WORDS.vi[isHome(r) ? 1 : 0]} 【${r.plateNumber || ""}】${r.company ? "（" + r.company + "）" : ""} sẽ hết hạn vào ngày ${viDate} ạ!\n` + viFee +
      `Để xe của anh/chị luôn được bảo hiểm liên tục, em xin gửi hóa đơn gia hạn bảo hiểm. Nếu muốn điều chỉnh gói bảo hiểm hoặc có thắc mắc gì, anh/chị cứ nhắn cho em nhé! Chúc anh/chị lái xe bình an, thuận lợi 😊\n` +
      `Đóng phí xong anh/chị nhớ chụp giúp em biên lai hoặc ảnh màn hình nhé.`;
  }
  let monthDay = ""; if (due) { const p = due.split("-"); monthDay = `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日`; }
  // 中文短版（2026-12-09 甲霖要求整段改短）；繳費方式兩行會插在最後一行之前
  const feeLine = feeNum > 0 ? `💰 續保保費：約 NT$${feeNum.toLocaleString()}\n` : "";
  const w = noticeWarn(r, "zh"), warn = w ? w + "\n" : "";
  return `${givenNameOf(r.clientName)}您好🌸\n` +
    (isHome(r) ? `您的${HOME_NAME}（${r.company || "產險"}，車牌【${r.plateNumber || ""}】）` : `您的愛車【${r.plateNumber || ""}】（${r.company || "產險"}）${isCompOnly(r) ? COMP_NAME : "車險"}`) + `即將於 ${monthDay || dateStr} 到期囉！\n` +
    feeLine + warn +
    `有問題隨時找我，繳完幫我拍收據喔 😊`;
}

// ---------- 資料卡日期 ----------
function toWesternDate(s, monthOnly) {
  s = String(s || "").trim().replace(/^(民國|民|西元)\s*/, "");
  if (!s) return "";
  let m = s.match(/^0*(\d{2,4})\s*[\/.年-]\s*(\d{1,2})(?:\s*[\/.月-]\s*(\d{1,2}))?/);
  if (!m) { const c = s.match(/^0*(\d{2,3})(\d{2})(\d{2})$/); if (c) m = [c[0], c[1], c[2], c[3]]; }
  if (!m) return s;
  let y = parseInt(m[1], 10); if (y < 1911) y += 1911;
  const mm = String(parseInt(m[2], 10)).padStart(2, "0");
  if (monthOnly || !m[3]) return `${y}/${mm}`;
  return `${y}/${mm}/${String(parseInt(m[3], 10)).padStart(2, "0")}`;
}
function toRocDate(s) {
  const w = toWesternDate(s);
  const m = w.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  return m ? `${parseInt(m[1], 10) - 1911}/${m[2]}/${m[3]}` : w;
}
function fmtBirthFor(team, v) { const r = toRocDate(v); return team === "hoang" ? r.replace(/\//g, "") : r; }

// ---------- 照片壓縮：只讀一次檔案，同時產生存檔與 AI 用的圖 ----------
async function loadImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { /* 改用 Image */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode(); return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function drawJpeg(img, maxDim, quality) {
  let w = img.width, h = img.height;
  if (w > maxDim || h > maxDim) { if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; } else { w = Math.round(w * maxDim / h); h = maxDim; } }
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", quality);
}
async function compressImage(file, maxDim, quality) { return drawJpeg(await loadImage(file), maxDim, quality); }

// ---------- Gemini：不思考、JSON 輸出、串流（先讀到的先顯示） ----------
async function geminiCall(apiKey, prompt, b64, maxTokens, onText) {
  const body = {
    contents: [{ parts: [{ text: prompt }].concat([].concat(b64 || []).map(b => ({ inline_data: { mime_type: "image/jpeg", data: b.split(",")[1] } }))) }],
    generationConfig: { temperature: 0, maxOutputTokens: maxTokens, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "minimal" } }
  };
  const base = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}`;
  const headers = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
  let text = "";
  if (onText && window.ReadableStream && window.TextDecoder) {
    try {
      const resp = await fetch(`${base}:streamGenerateContent?alt=sse`, { method: "POST", headers, body: JSON.stringify(body) });
      if (!resp.ok) { const e = await resp.json().catch(() => ({})); throw new Error(e.error?.message || "辨識請求失敗"); }
      const reader = resp.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          try {
            const j = JSON.parse(line.slice(5));
            const t = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
            if (t) { text += t; onText(text); }
          } catch (e) { /* 半行，略過 */ }
        }
      }
      return parseJsonLoose(text);
    } catch (e) {
      if (text) return parseJsonLoose(text);
      if (/key|API|permission|quota/i.test(e.message)) throw e;
      // 串流失敗就改一般呼叫
    }
  }
  const resp = await fetch(`${base}:generateContent`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!resp.ok) { const e = await resp.json().catch(() => ({})); throw new Error(e.error?.message || "辨識請求失敗"); }
  const data = await resp.json();
  text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("") || "{}";
  return parseJsonLoose(text);
}
function parseJsonLoose(text) {
  text = String(text || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a >= 0 && b > a) text = text.slice(a, b + 1);
  return JSON.parse(text || "{}");
}
// 從還沒讀完的 JSON 文字裡，先抓出已經完整的字串欄位
function partialFields(text) {
  const out = {};
  const re = /"(\w+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g; let m;
  while ((m = re.exec(text))) out[m[1]] = m[2];
  const re2 = /"(\w+)"\s*:\s*(-?\d+(?:\.\d+)?|true|false)\s*[,}]/g;
  while ((m = re2.exec(text))) out[m[1]] = m[2] === "true" ? true : m[2] === "false" ? false : Number(m[2]);
  return out;
}

const POLICY_PROMPT = '解析此台灣車險保單照片。只輸出JSON：\n{"docType":"照片是車險保單/要保書/續保通知/繳費單填 policy；如果其實是證件：身分證正面 idFront、身分證反面 idBack、居留證 residence、行照 license、駕照 driver、其他證件 other","policyKind":"只看「投保內容」表格列出的險種，不要看標題：全部都是家庭責任類（例如 享安心家庭綜合保險、家庭日常生活責任）填 home；只要有任何車險項目（車體、第三人責任、駕駛人傷害、強制險等）就填 car","clientName":"被保險人姓名","plateNumber":"牌照號碼(大寫英數加破折號)","company":"承保公司簡稱(去除產險二字)","vehicleType":"機車 🛵或汽車 🚗","startDate":"任意險保險期間開始日YYYY-MM-DD(民國年+1911，例如民國115年=2026)","endDate":"任意險保險期間到期日YYYY-MM-DD","fee":總保險費純數字(任意險加強制險合計，沒有填0),"hasCompulsory":有強制汽(機)車責任保險填true否則false,"hasVoluntary":有任意險項目(車體、第三人責任傷害或財損、超額、乘客等，強制險不算)填true，整張只有強制險填false,"compulsoryStartDate":"強制險保險期間開始日YYYY-MM-DD,沒有填空字串","compulsoryEndDate":"強制險保險期間到期日YYYY-MM-DD,沒有填空字串","unsure":["看不清楚或沒把握的欄位名稱"]}\n注意:startDate/endDate取任意險(車體、第三人責任等)的期間;若只有強制險則填強制險期間;家庭責任險填表上的保險期間。看不到的欄位給空字串，不要猜。';
const COVERAGE_PROMPT = '這是台灣車險保單照片。只輸出JSON，列出有投保的險種：\n{"body":{"on":有無車體損失險(含車對車碰撞),"type":"甲式/乙式/丙式","amount":"保額"},"tpBodily":{"on":有無任意險的第三人責任傷害(強制汽機車責任保險不算),"amount":"每人/每事故"},"tpProperty":{"on":有無第三人責任財損,"amount":""},"excess":{"on":有無超額責任,"amount":""},"driver":{"on":有無駕駛人傷害,"amount":""},"rental":{"on":有無代步費用,"amount":""},"passenger":{"on":有無乘客體傷/乘客險,"amount":""},"consolation":{"on":有無慰問金/慰問保險金,"amount":""},"legal":{"on":有無訴訟/律師費用,"amount":""},"tow":{"on":有無道路救援/拖吊,"amount":""},"home":{"on":有無家庭責任險(例如家庭綜合保險、家庭日常生活責任;這種不要算成第三人責任、也不要放other),"amount":"保額"},"other":{"on":有無其他附加險,"amount":"險種名稱與保額"}}';
const PROFILE_AI_PROMPT = '這是台灣的證件照片（身分證正面/背面、居留證、行車執照、駕照或其他）。只輸出JSON，看不到的欄位給空字串，不要猜：\n{"docType":"idFront/idBack/residence/license/driver/other（居留證填 residence、駕照填 driver；如果其實是車險保單、要保書或繳費單填 policy）","name":"姓名（含外文姓名）","idNumber":"身分證統一編號或居留證統一證號","birthday":"出生日期，一律民國 YYY/MM/DD（西元年減1911）","gender":"男或女","address":"身分證或居留證上的住址；行照上的地址不要填在這裡","owner":"行照車主","plate":"牌照號碼(大寫英數加破折號)","vehicleKind":"行照上的車種：汽車或機車","model":"廠牌與型式","mfgDate":"出廠年月，一律西元 YYYY/MM","cc":"排氣量","issueDate":"發照日期(民國 YYY/MM/DD)","engineNo":"引擎號碼","chassisNo":"車身號碼"}';
const DOC_LABEL = { idFront: "身分證正面", idBack: "身分證反面", residence: "居留證", license: "行照", driver: "駕照", other: "證件" };
// 拍保單建檔時，AI 判斷這張是不是個人證件（不是保單）
function isDocType(t) { return !!t && t !== "policy" && Object.prototype.hasOwnProperty.call(DOC_LABEL, t); }
// 證件 AI 讀到的內容 → 資料卡欄位（多張證件合併：先讀到的優先，住址不取行照上的）
function profileFromAi(list, team) {
  const out = {};
  const put = (k, v) => { v = String(v || "").trim(); if (v && !out[k]) out[k] = v; };
  for (const p of list) {
    if (!p) continue;
    put("pName", p.name); put("pBirth", fmtBirthFor(team, p.birthday));
    if (p.docType !== "license") put("pAddress", p.address);
    if (p.gender && /[男女]/.test(p.gender)) put("pGender", p.gender.includes("男") ? "男" : "女");
    const idn = String(p.idNumber || "").replace(/\s/g, "").toUpperCase();
    if (/^[A-Z][0-9A-Z][0-9]{8}$/.test(idn)) put("pIdNo", idn);
    put("pOwner", p.owner); put("pPlate", String(p.plate || "").toUpperCase()); put("pModel", p.model); put("pMfg", toWesternDate(p.mfgDate, true));
    put("pCc", p.cc); put("pIssue", p.issueDate); put("pEngine", p.engineNo); put("pChassis", p.chassisNo);
    if (/汽|機/.test(p.vehicleKind || "")) put("_veh", p.vehicleKind.includes("汽") ? "汽車 🚗" : "機車 🛵");
  }
  return out;
}

// ---------- AI 結果自動檢查：沒把握的欄位標橘色 ----------
function checkPolicy(p, today) {
  const warn = new Set((Array.isArray(p.unsure) ? p.unsure : []).map(String));
  const plate = normPlate(p.plateNumber);
  if (!/^[A-Z0-9]{2,4}-?[A-Z0-9]{2,4}$/.test((p.plateNumber || "").toUpperCase().replace(/\s/g, "")) || plate.length < 5 || plate.length > 7) warn.add("plateNumber");
  const name = (p.clientName || "").trim();
  if (!name || name.length > 30 || /\d/.test(name)) warn.add("clientName");
  const s = cleanDate(p.startDate), e = cleanDate(p.endDate);
  if (!s) warn.add("startDate");
  else {
    const off = daysBetween(today || todayIso(), s);
    if (off > 400 || off < -800) warn.add("startDate");
    if (e && e !== cleanDate(p.compulsoryEndDate || "")) { const span = daysBetween(s, e); if (!((span >= 360 && span <= 370) || (span >= 725 && span <= 735))) warn.add("startDate"); }
  }
  const fee = Number(p.fee) || 0;
  const car = String(p.vehicleType || "").includes("汽");
  if (fee <= 0 || fee > 300000 || (!car && fee > 8000) || (car && fee < 700)) warn.add("fee");
  if (!p.company) warn.add("company");
  return warn;
}

// ---------- 匯入 ----------
function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(c => c.replace(/^﻿/, "").trim()));
}
const rocToIso = (y, m, d) => { y = parseInt(y, 10); if (y < 1911) y += 1911; return `${y}-${pad2(parseInt(m, 10))}-${pad2(parseInt(d, 10))}`; };
const DATE_RE = "0*(\\d{2,4})\\s*[\\/.年-]\\s*(\\d{1,2})\\s*[\\/.月-]\\s*(\\d{1,2})";
function parseOneDate(s) { const m = String(s || "").match(new RegExp(DATE_RE)); return m ? rocToIso(m[1], m[2], m[3]) : ""; }
function parsePeriod(s) {
  const m = String(s || "").match(new RegExp(DATE_RE + "\\D+" + DATE_RE));
  if (!m) return { start: "", end: "", years: 0 };
  const start = rocToIso(m[1], m[2], m[3]), end = rocToIso(m[4], m[5], m[6]);
  return { start, end, years: parseInt(end.slice(0, 4), 10) - parseInt(start.slice(0, 4), 10) };
}
function normBirth(s) {
  s = String(s || "").trim();
  let m = s.match(/^0*(\d{2,3})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  if (m) return `${m[1]}/${m[2].padStart(2, "0")}/${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{2,3})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  return s;
}
function normPhone(s) {
  let d = String(s || "").replace(/\D/g, "");
  if (d.length === 9 && d[0] === "9") d = "0" + d;
  return d.length === 10 ? `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}` : String(s || "").trim();
}
// 回傳 [{action:add|update|skip, reason, warns, existId, record, profile}]
function planImport(text, records) {
  const rows = parseCsv(text).filter(r => r.some(c => c));
  const out = [];
  const hi = rows.findIndex(r => r.some(c => c.includes("車牌")) && r.some(c => c.includes("投保期間")));
  if (hi >= 0) {
    const h = rows[hi];
    const col = (kw) => h.findIndex(c => c.includes(kw));
    const C = { sold: col("投保日期"), name: col("名字"), id: col("證"), birth: col("生日"), phone: col("電話"), plate: col("車牌"), period: col("投保期間"), kind: col("種類"), fee: col("金額"), contact: col("聯絡") };
    const get = (r, k) => (C[k] >= 0 ? (r[C[k]] || "") : "").trim();
    rows.slice(hi + 1).forEach(r => {
      const plate = get(r, "plate").toUpperCase().replace(/\s/g, ""), name = get(r, "name");
      if (!plate && !name) return;
      let per = parsePeriod(get(r, "period"));
      const soldIso = parseOneDate(get(r, "sold"));
      let noPeriod = false;
      if (!per.start && soldIso) { per = { start: soldIso, end: addYearsIso(soldIso, 1), years: 1 }; noPeriod = true; }
      const fee = Number(get(r, "fee").replace(/[^\d.]/g, "")) || 0;
      const kind = get(r, "kind"), home = kind.includes("家庭"), isVoluntary = !home && kind.includes("任意");
      const contact = get(r, "contact"), lower = contact.toLowerCase();
      const exist = records.find(x => normPlate(x.plateNumber) === normPlate(plate) && plate && isHome(x) === home);
      let action = "add", reason = "";
      if (exist && exist.startDate === per.start) { action = "skip"; reason = "已存在"; }
      else if (exist && per.start && (exist.startDate || "") < per.start) { action = "update"; reason = "續保更新"; }
      else if (exist) { action = "skip"; reason = "系統內資料較新"; }
      const warns = [];
      if (!name) warns.push("缺姓名");
      if (!per.start) warns.push("投保期間看不懂");
      if (noPeriod) warns.push("沒填投保期間，暫用投保日期");
      if (plate && normPlate(plate).length < 5) warns.push("車牌不完整");
      if (isVoluntary) warns.push("任意險：請到「投保內容」補險種");
      if (per.years >= 2) warns.push(`${per.years}年期`);
      out.push({
        action, reason, warns, existId: exist ? exist.id : null,
        record: {
          clientName: name, plateNumber: plate, vehicleType: fee >= 2000 ? "汽車 🚗" : "機車 🛵",
          company: "", startDate: per.start, expiryDate: per.end || per.start, fee, premium: fee,
          soldDate: soldIso || get(r, "sold"), policyYears: per.years || 1,
          ...(home ? { policyKind: "home", ...compFields(false, true, "") } : isVoluntary ? { coverage: { other: { on: true, amount: "任意險（險種待補）" } }, coverageCount: 1 } : compFields(true, true, "")),
          note: [contact, per.years >= 2 ? `${per.years}年期，到期 ${fmtRocMD(per.end)}` : ""].filter(Boolean).join("｜")
        },
        profile: {
          pName: name, pIdNo: get(r, "id").toUpperCase(), pBirth: toRocDate(normBirth(get(r, "birth"))),
          pPhone: normPhone(get(r, "phone")), pLine: lower.startsWith("line") ? contact.replace(/^line\s*/i, "").trim() : "",
          pSource: /^(fb|facebook|tiktok|ig|instagram)/i.test(contact) ? "網路" : "", pNote: contact, pPlate: plate
        }
      });
    });
    return out;
  }
  // 系統匯出的格式：車種,客戶姓名,車牌號碼,承保公司,起保日,保費,強制險,備註（或 姓名,車牌,車種,...）
  rows.slice(1).forEach(cols => {
    if (cols.length < 2) return;
    let vehicleType, clientName, plateNumber;
    if (cols[0].includes("車") && !cols[1].includes("車")) { vehicleType = cols[0]; clientName = cols[1]; plateNumber = cols[2]; }
    else { clientName = cols[0]; plateNumber = cols[1]; vehicleType = cols[2]; }
    plateNumber = (plateNumber || "").toUpperCase();
    if (!plateNumber && !clientName) return;
    const date = cleanDate(cols[4] || ""), fee = Number(cols[5]) || 0, c6 = cols[6] || "";
    const has = !(c6 === "未含強" || c6 === "true" || c6 === "1"), aligned = has && c6 !== "強未切齊";
    const home = (cols[8] || "").includes("家庭");
    const exist = findMatchedRecord(records, plateNumber, clientName, home);
    out.push({
      action: exist ? "update" : "add", reason: exist ? "覆蓋更新" : "", warns: date ? [] : ["起保日看不懂"], existId: exist ? exist.id : null,
      record: { clientName, plateNumber, vehicleType: vehicleType || "機車 🛵", company: cleanCompany(cols[3] || ""), startDate: date, expiryDate: date, fee, premium: fee, ...(home ? { policyKind: "home", ...compFields(false, true, "") } : compFields(has, aligned, "")), ...(cols[8] ? { compOnly: cols[8].includes("單強") } : {}), note: cols[7] || "" },
      profile: null
    });
  });
  return out;
}
// 團險・其他匯出（只供查看，不能匯入）
function exportBizCsv(records) {
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  let csv = "\uFEFF類型,公司名稱,統一編號,聯絡人,聯絡電話,承保公司,投保人數,起保日,到期日,總保費,險種,備註\n";
  records.forEach(r => { csv += [bizName(r), r.clientName, r.taxId, r.contactName, r.contactPhone, r.company, r.headcount || "", dueDate(r), policyEnd(r), recordFee(r) || "", (r.items || []).map(x => `${x.name}${x.fee ? " " + x.fee : ""}`).join("；"), r.note || ""].map(q).join(",") + "\n"; });
  return csv;
}
function exportCsv(records) {
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  let csv = "﻿車種,客戶姓名,車牌號碼,承保公司,起保日,保費,強制險,備註,險種\n";
  records.forEach(r => {
    const c = compState(r);
    csv += [r.vehicleType, r.clientName, r.plateNumber, r.company, r.startDate || r.expiryDate, recordFee(r) || "", !c.has ? "未含強" : !c.aligned ? "強未切齊" : "", r.note || r.coverageDetails || "", isHome(r) ? HOME_NAME : isCompOnly(r) ? "單強" : "車險"].map(q).join(",") + "\n";
  });
  return csv;
}

// 舊資料／新資料 → 表單上的四個日期（舊資料沒有就留空，讓表單自動補）
function recordTerm(r) {
  const cs = compState(r);
  return {
    end: r.endDate && r.endDate > (dueDate(r) || "") ? r.endDate : "",
    cFrom: r.compulsoryFrom || "",
    cTo: r.compulsoryTo || (!cs.aligned && cs.compStart ? cs.compStart : "")
  };
}
