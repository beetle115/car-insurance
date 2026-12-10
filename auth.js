// ===== 登入控管：只有登入且被 Firestore 規則允許的帳號才能看到資料 =====
const auth = firebase.auth();
auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});

const loginOverlay = document.getElementById("loginOverlay");
const loginBtn = document.getElementById("googleLoginBtn");
const loginMsg = document.getElementById("loginMsg");
const userBadge = document.getElementById("userBadge");
const logoutBtn = document.getElementById("logoutBtn");

function setLoginMsg(text, isInfo) {
loginMsg.textContent = text || "";
loginMsg.className = "login-msg" + (isInfo ? " info" : "");
}

// LINE / FB / IG 內建瀏覽器不能用 Google 登入，提示改用 Safari / Chrome
const inAppBrowser = /Line\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);
if (inAppBrowser) {
setLoginMsg("你目前在 LINE（或 FB）內建瀏覽器，Google 不允許在這裡登入。請點右上角「⋯」→「用預設瀏覽器開啟」（Safari / Chrome）。");
}

const AUTH_ERRORS = {
"auth/operation-not-allowed": "Firebase 尚未開啟 Google 登入（後台設定）。",
"auth/unauthorized-domain": "這個網址尚未加入 Firebase 的授權網域（後台設定）。",
"auth/popup-blocked": "瀏覽器擋住了登入視窗，請允許此網站彈出視窗後再試。",
"auth/popup-closed-by-user": "登入視窗被關閉了，請再按一次。",
"auth/cancelled-popup-request": "",
"auth/network-request-failed": "網路連線失敗，請確認網路後再試。"
};

loginBtn.addEventListener("click", async () => {
loginBtn.disabled = true;
setLoginMsg("登入中…", true);
const provider = new firebase.auth.GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });
try {
await auth.signInWithPopup(provider);
} catch (err) {
if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
try { await auth.signInWithRedirect(provider); return; } catch (e2) { err = e2; }
}
const msg = AUTH_ERRORS[err.code];
setLoginMsg(msg === undefined ? "登入失敗：" + (err.message || err.code) : msg);
loginBtn.disabled = false;
}
});

auth.getRedirectResult().catch((err) => {
const msg = AUTH_ERRORS[err.code];
setLoginMsg(msg === undefined ? "登入失敗：" + (err.message || err.code) : msg);
});

logoutBtn.addEventListener("click", async () => {
if (!confirm("確定要登出嗎？")) return;
await auth.signOut();
});

auth.onAuthStateChanged((user) => {
if (user) {
loginOverlay.classList.add("hidden");
loginBtn.disabled = false;
const name = user.displayName || (user.email || "").split("@")[0];
userBadge.textContent = "👤 " + name;
userBadge.title = user.email || "";
logoutBtn.style.display = "";
loadSharedGeminiKey();
setupTeams(user);
} else {
sharedGeminiKey = "";
teamSelect.style.display = "none";
stopRecordsSyncNow();
renderList();
updateKpis();
userBadge.textContent = "⚡ 連線";
logoutBtn.style.display = "none";
loginOverlay.classList.remove("hidden");
}
});

// ===== 客戶群（甲霖 / 夥伴）：資料依 team 欄位分開，權限由 Firestore 規則把關 =====
const teamSelect = document.getElementById("teamSelect");

function onSyncError(user) {
return (err) => {
if (err && err.code === "permission-denied") {
setLoginMsg("此帳號（" + (user.email || "") + "）沒有使用權限，請聯絡管理者開通，或換一個帳號登入。");
auth.signOut();
} else {
showToast("資料讀取失敗：" + (err && err.message || "請重新整理"));
}
};
}

// 夥伴名單（老闆在新版「設定 › 夥伴帳號」維護）：把新開的客戶群名稱補進來
async function loadAccessLabels() {
try {
const d = await db.doc("config/access").get();
const a = d.exists ? d.data() : null;
if (!a || !a.teams) return;
Object.keys(a.teams).sort((x, y) => (a.teams[x].order ?? 999) - (a.teams[y].order ?? 999))
.forEach(t => { TEAM_LABELS[t] = a.teams[t].label || t; });
} catch (e) { /* 沒有權限或規則未更新：沿用內建名單 */ }
}

async function detectTeams() {
await loadAccessLabels();
const TEAM_IDS = Object.keys(TEAM_LABELS);
const ok = [];
await Promise.all(TEAM_IDS.map(async t => {
try { await recordsCol.where("team", "==", t).limit(1).get(); ok.push(t); }
catch (e) { /* 無權限 */ }
}));
return TEAM_IDS.filter(t => ok.includes(t));
}

function switchTeam(t) {
currentTeam = t;
teamSelect.value = t;
try { localStorage.setItem("CAR_TEAM", t); } catch (e) {}
stopRecordsSyncNow();
renderList();
updateKpis();
startRecordsSync(onSyncError(auth.currentUser));
}

function showTeams(teams) {
if (teams.length > 1) {
teamSelect.innerHTML = teams.map(t => `<option value="${t}">${TEAM_LABELS[t]}</option>`).join("");
teamSelect.value = currentTeam;
teamSelect.style.display = "";
} else {
teamSelect.style.display = "none";
}
}

// 先用這台裝置記住的客戶群直接開始讀資料，權限檢查在背景跑完再更正
async function setupTeams(user) {
let saved = null, known = null;
try { saved = localStorage.getItem("CAR_TEAM"); known = JSON.parse(localStorage.getItem("CAR_TEAMS_" + user.uid) || "null"); } catch (e) {}
const fast = Array.isArray(known) && known.includes(saved);
if (fast) { currentTeam = saved; showTeams(known); switchTeam(saved); }
const teams = await detectTeams();
if (auth.currentUser !== user) return;
if (!teams.length) { onSyncError(user)({ code: "permission-denied" }); return; }
try { localStorage.setItem("CAR_TEAMS_" + user.uid, JSON.stringify(teams)); } catch (e) {}
if (teams.includes("hoang")) migrateHoangBirth();
const start = fast && teams.includes(currentTeam) ? currentTeam : (teams.includes(saved) ? saved : teams[0]);
currentTeam = start;
showTeams(teams);
if (!fast || start !== saved) switchTeam(start);
}

teamSelect.addEventListener("change", () => switchTeam(teamSelect.value));

// ===== 共用 Gemini 金鑰：存在 Firestore config/gemini，只有授權帳號讀得到、只有管理者能寫 =====
async function loadSharedGeminiKey() {
try {
const d = await db.doc("config/gemini").get();
if (d.exists && d.data().key) { sharedGeminiKey = d.data().key; return; }
const local = localStorage.getItem("GEMINI_API_KEY");
if (local) {
try {
await db.doc("config/gemini").set({ key: local, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
sharedGeminiKey = local;
showToast("已把這台裝置的 Gemini 金鑰設為大家共用");
} catch (e) { /* 非管理者，略過 */ }
}
} catch (e) { /* 規則尚未開放，沿用本機金鑰 */ }
}
