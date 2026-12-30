// ===== 團險・其他（一年一約、沒有車牌的保單） =====
// 跟車險放在同一個資料表（car_insurances），用 policyKind 區分：
//   group＝團險、fire＝火險、liability＝公共責任、misc＝其他。以公司名稱＋統編辨認，不用車牌。
// 起保日、繳費換下一期、提醒、不續保的規則都跟車險一樣（共用 startDate／endDate／paidFor…）
// 員工名冊有身分證字號：只記人數，不辨識、不存個資（2026-12-29 甲霖）
// 函式在 app.js 執行時才呼叫；事件在 initBiz() 掛上（app.js 啟動時呼叫）

const BIZ_TAGS = { group: "", fire: " fire", liability: " liab", misc: " misc" };
function bizTag(r) { return `<span class="g-tag${BIZ_TAGS[r.policyKind] || ""}">${bizName(r)}</span>`; }
function bizOn() { return BIZ_TEAMS.includes(S.team); }
function tabRecords(biz) { return S.records.filter(r => isBiz(r) === !!biz); }
function subOf(r) { return isBiz(r) ? (r.taxId ? "統編 " + r.taxId : bizName(r)) : (r.plateNumber || ""); }

// ---------- 分頁切換 ----------
function setTab(biz) {
  biz = !!biz && bizOn();
  if (biz === !!S.biz) return;
  S.biz = biz; S.tile = ""; S.veh = ""; S.pros = false; S.only = false; S.bk = ""; S.search = ""; $("searchInput").value = "";
  render();
  // 右邊（或手動輸入）的表單跟著換；正在確認、編輯、打到一半的不動
  if (FORM.mode === "manual" && !FORM.dirty && !GF.editId && !GF.dirty) showForm(biz);
}
function renderTabs(counts) {
  const on = bizOn();
  if (!on) S.biz = false;
  $("kindTabs").classList.toggle("hidden", !on);
  document.querySelectorAll("#kindTabs [data-kt]").forEach(b => {
    const biz = b.dataset.kt === "biz", n = biz ? counts.biz : counts.car;
    b.classList.toggle("on", biz === !!S.biz); b.setAttribute("aria-pressed", biz === !!S.biz);
    b.querySelector(".n").textContent = n; b.querySelector(".n").classList.toggle("hidden", !n);
  });
  $("searchInput").placeholder = isMobile() && on ? "搜尋" : S.biz ? "搜尋公司名稱、統編、聯絡人" : "搜尋車牌、姓名、公司、備註（按 / 快速搜尋）";
  document.querySelectorAll(".list-bar .car-only").forEach(e => e.classList.toggle("hidden", !!S.biz));
  document.querySelectorAll(".list-bar [data-bk]").forEach(e => {
    const n = tabRecords(true).filter(r => r.policyKind === e.dataset.bk).length;
    e.classList.toggle("hidden", !S.biz || (e.dataset.bk === "misc" && !n)); e.classList.toggle("on", S.bk === e.dataset.bk);
    e.querySelector("span").textContent = n;
  });
}
function bizMatches(r, q) {
  if (S.bk && r.policyKind !== S.bk) return false;
  return !q || [r.clientName, r.taxId, r.contactName, r.contactPhone, r.company, r.note, bizName(r), ...(r.items || []).map(x => x.name)].some(v => String(v || "").toLowerCase().includes(q));
}
// 清單上的險種簡稱：雇主補償契約責任險 → 雇主補償
function shortItem(n) { return /火險$/.test(n || "") ? n : String(n || "").replace(/(契約)?(責任)?(保險|險)$/, "") || String(n || ""); }
function bizRow(r, u, status, due) {
  const items = (r.items || []).filter(x => x.name), fee = recordFee(r), ph = photoCountOf(r), paid = isPaid(r);
  const sum = [items.map(x => escHtml(shortItem(x.name))).join("・"), fee ? `<b>NT$${fee.toLocaleString()}</b>` : ""].filter(Boolean).join("　");
  return `<article class="rec" data-id="${r.id}" style="--u:${u}">
    <div class="r1"><span class="name">${escHtml(r.clientName || "（沒有名稱）")}</span>${bizTag(r)}<span class="status">${status}</span></div>
    <div class="r2">${coBadge(r.company)}${r.headcount ? `<span><span class="d">${r.headcount}</span> 人</span>` : ""}<span>起保 <span class="d">${fmtYMD(due) || "—"}</span></span>${notifiedThisTerm(r) ? '<span class="nt">已通知</span>' : ""}</div>
    ${sum ? `<div class="g-sum">${sum}</div>` : ""}
    <div class="acts">
      <button type="button" class="a-notice" data-act="notice">${ICON.msg}通知</button>
      <button type="button" data-act="photos">${ICON.cam}文件${ph ? ` <span class="c">${ph}</span>` : ""}</button>
      ${paid ? `<button type="button" class="a-paid" data-act="renew" aria-pressed="true">${ICON.chk}已繳費</button>` : `<button type="button" data-act="renew" aria-pressed="false">繳費</button>`}
      <button type="button" data-act="coverage">${ICON.doc}內容</button>
      <button type="button" class="a-x" data-act="edit">編輯</button><button type="button" class="a-x" data-act="log">紀錄</button><button type="button" class="a-x a-del" data-act="delete">不續保</button>
      <button type="button" class="a-more" data-act="more" aria-label="更多：編輯、紀錄、不續保"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>
    </div></article>`;
}
// 抽屜「內容」：險種、保費、人數、聯絡人
function tabBiz(body, r) {
  body.onclick = null;
  const items = (r.items || []).filter(x => x.name), sum = items.reduce((t, x) => t + (Number(x.fee) || 0), 0), fee = recordFee(r);
  const row = (l, v) => v ? `<div class="cov-view"><span>${l}</span><span class="muted">${escHtml(v)}</span></div>` : "";
  body.innerHTML = `<div class="sec">險種和保費</div>
    <div class="check-list">${items.map(x => `<div class="cov-view"><span>${escHtml(x.name)}</span><span class="muted">${x.fee ? "NT$ " + Number(x.fee).toLocaleString() : ""}</span></div>`).join("")}
      <div class="cov-view"><span><b style="margin:0">總保費</b></span><span>${fee ? "NT$ " + fee.toLocaleString() : "未填"}</span></div></div>
    ${sum && sum !== fee ? `<div class="hint warn">各險種加起來是 NT$ ${sum.toLocaleString()}，和總保費不一樣，可以按「編輯」修改</div>` : ""}
    <div class="sec">投保資料</div>
    <div class="check-list">${row("統一編號", r.taxId)}${row("投保人數", r.headcount ? r.headcount + " 人" : "")}${row("聯絡人", r.contactName)}${row("聯絡電話", r.contactPhone)}${row("保險期間", dueDate(r) ? `${fmtYMD(dueDate(r))} → ${fmtYMD(policyEnd(r))}` : "")}</div>`;
}

// ---------- AI 辨識 ----------
const KIND_PROMPT = '看這張台灣保險文件是哪一種，只輸出JSON：{"kind":"代號"}\n代號：\ncar＝跟車輛有關（有車牌、汽車或機車保險、強制險、行照），或家庭綜合保險、家庭日常生活責任，或個人證件（身分證、居留證、駕照），或繳費單\ngroup＝公司替員工投保（團體傷害、團體保險、雇主補償契約責任、雇主意外責任）\nfire＝火災保險（住宅火險、商業火險、地震）\nliability＝公共意外責任、產品責任等對第三人的責任保險\nmisc＝其他沒有車牌的保險（工程、貨物、現金、旅遊等）\n看不清楚或沒把握就填 car。';
const BIZ_PROMPT = '這是同一份台灣保險要保書或保單的照片（可能多頁，跟車險無關）。全部看完後只輸出一個JSON：\n{"policyKind":"公司替員工投保(團體傷害、雇主補償、雇主意外)填 group；火災保險填 fire；公共意外或產品責任填 liability；其他填 misc","clientName":"要保人或被保險人的名稱，通常是公司全名","taxId":"公司統一編號，只能是8位數字；如果是個人身分證字號就填空字串","contactName":"聯絡人，沒有就填法人代表人","contactPhone":"公司聯絡電話","company":"承保的保險公司簡稱(去除產物保險、產險等字)","headcount":投保或承保的總人數純數字,沒有填0,"startDate":"保險期間開始日YYYY-MM-DD(民國年+1911，例如民國115年=2026)","endDate":"保險期間到期日YYYY-MM-DD","items":[{"name":"險種名稱(不要加保險公司名稱，例如 雇主補償契約責任險)","fee":這個險種的保險費純數字,看不到填0}],"fee":文件上印的總保險費純數字,沒有印填0,"unsure":["看不清楚或沒把握的欄位名稱"]}\n注意：items 是有保費的主要險種，不要列附加條款、承保項目或每位員工。不要輸出任何員工的姓名、身分證字號、生日。';
async function detectKind(key, img) {
  const r = await geminiCall(key, KIND_PROMPT, img, 60);
  return Object.prototype.hasOwnProperty.call(BIZ_KINDS, r && r.kind) ? r.kind : "car";
}
function cleanTaxId(v) { const d = String(v || "").replace(/\D/g, ""); return d.length === 8 ? d : ""; }
function normalizeBiz(p, kind) {
  p = p || {};
  const n = (v) => Math.round(Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0);
  return {
    policyKind: BIZ_KINDS[p.policyKind] ? p.policyKind : (BIZ_KINDS[kind] ? kind : "group"),
    clientName: String(p.clientName || "").trim(), taxId: cleanTaxId(p.taxId), contactName: String(p.contactName || "").trim(), contactPhone: String(p.contactPhone || "").trim(),
    company: p.company ? cleanCompany(String(p.company)) : "", headcount: n(p.headcount), startDate: cleanDate(p.startDate), endDate: cleanDate(p.endDate),
    items: (Array.isArray(p.items) ? p.items : []).filter(x => x && x.name).map(x => ({ name: String(x.name).trim(), fee: n(x.fee) })), fee: n(p.fee),
    unsure: Array.isArray(p.unsure) ? p.unsure : []
  };
}
// 團險的讀取：全部頁一次送，總保費常在最後一頁
async function readBiz(it, key, kind, t0) {
  it.kind = "biz"; it.docs = [];
  if (FORM.item === it) loadItem(it);
  const files = it.files, ai = [], pages = [];
  for (const f of files) { const img = await loadImage(f); ai.push(drawJpeg(img, 1600, 0.75)); pages.push(drawJpeg(img, 1200, 0.65)); }
  it.pages = pages;
  const parsed = normalizeBiz(await geminiCall(key, BIZ_PROMPT, ai, 1200), kind);
  it.biz = parsed; it.parsed = null; it.extra = []; it.stored = "";
  it.ms = Math.round(performance.now() - t0); it.status = "done";
  $("aiStat").textContent = `上一份讀完 ${(it.ms / 1000).toFixed(1)} 秒`;
  renderQueue();
  if (FORM.item === it) loadItem(it);
  else if (!FORM.item && !(FORM.dirty && FORM.mode !== "ai") && !GF.dirty && !GF.editId) loadItem(it);
}

// ---------- 續保比對：統編（沒有統編就用公司名稱）＋險種類別 ----------
const normCorp = (s) => String(s || "").replace(/\s+/g, "").replace(/臺/g, "台");
const itemKey = (n) => shortItem(String(n || "").replace(/^.{2,6}產物/, "").replace(/\s+/g, ""));
function sameItems(a, b) {
  const A = (a || []).map(x => itemKey(x.name)).filter(Boolean), B = (b || []).map(x => itemKey(x.name)).filter(Boolean);
  return !A.length || !B.length || A.some(x => B.some(y => x.includes(y) || y.includes(x)));
}
// 同一家公司可能有兩張不同的團險：險種要有重疊、日期要接得上，才自動當成續保；不然只提示
function findBizMatch(v) {
  const list = S.records.filter(r => isBiz(r) && r.policyKind === v.policyKind && (v.taxId && r.taxId ? r.taxId === v.taxId : normCorp(v.clientName) && normCorp(r.clientName) === normCorp(v.clientName)));
  const near = (r) => !v.startDate || [dueDate(r), policyEnd(r), r.paidFor].some(d => d && Math.abs(daysBetween(d, v.startDate)) <= 45);
  const score = (r) => (sameItems(r.items, v.items) ? 2 : 0) + (near(r) ? 1 : 0);
  const best = list.sort((a, b) => score(b) - score(a))[0];
  return best ? { rec: best, sure: score(best) === 3 } : null;
}

// ---------- 建檔／編輯表單 ----------
const GF = { editId: null, item: null, matched: null, sure: false, aiMode: "new", locked: false, kind: "group", items: [], docFee: 0, dirty: false };
function showForm(biz) { $("entryForm").classList.toggle("hidden", !!biz); $("groupForm").classList.toggle("hidden", !biz); }
function resetBizForm() {
  Object.assign(GF, { editId: null, item: null, matched: null, sure: false, aiMode: "new", locked: false, kind: S.bk || "group", items: [{ name: "", fee: 0 }], docFee: 0, dirty: false });
  $("groupForm").reset(); $("gEnd").dataset.auto = "1";
  document.querySelectorAll("#groupForm .field.warn").forEach(e => e.classList.remove("warn"));
  $("gTitle").textContent = "手動輸入"; $("gHint").classList.add("hidden"); $("gSeg").classList.add("hidden"); $("gPages").classList.add("hidden"); $("gPages").innerHTML = "";
  $("gCancel").textContent = "清空"; $("gSave").disabled = false; $("gBody").classList.remove("hidden"); $("gKindLbl").textContent = "這張是什麼";
  drawKinds(); drawItems(); renderBizSave();
}
function drawKinds() {
  // 「車險」只有 AI 建檔時才能選：選了就改用車險的方式重讀
  $("gKinds").innerHTML = (GF.item ? [["car", "車險"]] : []).concat(Object.entries(BIZ_KINDS)).map(([k, l]) => `<button type="button" data-k="${k}" class="${GF.kind === k ? "on" : ""}" aria-pressed="${GF.kind === k}">${l}</button>`).join("");
  $("gTag").textContent = BIZ_KINDS[GF.kind]; $("gTag").className = "g-tag" + (BIZ_TAGS[GF.kind] || "");
  $("gCountWrap").classList.toggle("hidden", GF.kind !== "group");
}
function drawItems() {
  $("gItems").innerHTML = GF.items.map((x, i) => `<div class="k"><input class="inp" data-n="${i}" value="${escHtml(x.name)}" placeholder="險種名稱" list="gItemList" aria-label="險種名稱"><input class="inp" type="number" inputmode="numeric" data-v="${i}" value="${x.fee || ""}" placeholder="保費" aria-label="保費"><button type="button" data-rm="${i}" aria-label="刪除這個險種">✕</button></div>`).join("");
  drawTotal();
}
function bizSum() { return GF.items.reduce((t, x) => t + (Number(x.fee) || 0), 0); }
function drawTotal() {
  const sum = bizSum(), doc = GF.docFee, bad = doc && sum && sum !== doc, el = $("gTotal");
  el.classList.toggle("bad", !!bad);
  el.innerHTML = `<span>${bad ? `⚠ 保單上的總保費是 NT$${doc.toLocaleString()}，請核對` : doc && sum === doc && GF.item ? "✓ 加總和保單上的總保費相同" : "總保費"}</span><b>NT$${(sum || doc).toLocaleString()}</b>`;
}
function bizValues() {
  const start = $("gStart").value;
  return {
    policyKind: GF.kind, clientName: $("gName").value.trim(), taxId: $("gTax").value.replace(/\D/g, ""), contactName: $("gContact").value.trim(), contactPhone: $("gPhone").value.trim(),
    company: $("gCompany").value.trim() ? cleanCompany($("gCompany").value.trim()) : "", headcount: GF.kind === "group" ? Number($("gCount").value) || 0 : 0,
    startDate: start, endDate: $("gEnd").value || (start ? addYearsIso(start, 1) : ""),
    items: GF.items.map(x => ({ name: x.name.trim(), fee: Number(x.fee) || 0 })).filter(x => x.name || x.fee).map(x => ({ name: x.name || BIZ_KINDS[GF.kind], fee: x.fee })), fee: bizSum() || GF.docFee || 0
  };
}
function fillBiz(v) {
  GF.kind = v.policyKind; GF.items = v.items && v.items.length ? v.items.map(x => ({ name: x.name || "", fee: Number(x.fee) || 0 })) : [{ name: "", fee: 0 }]; GF.docFee = v.fee || 0;
  $("gName").value = v.clientName || ""; $("gTax").value = v.taxId || ""; $("gCount").value = v.headcount || ""; $("gContact").value = v.contactName || ""; $("gPhone").value = v.contactPhone || "";
  $("gCompany").value = v.company || ""; $("gStart").value = v.startDate || "";
  $("gEnd").value = v.endDate || (v.startDate ? addYearsIso(v.startDate, 1) : ""); $("gEnd").dataset.auto = v.endDate ? "0" : "1";
  drawKinds(); drawItems();
}
function renderBizSave() {
  const old = GF.item && GF.aiMode === "old" && GF.matched;
  $("gSave").textContent = GF.editId ? "更新儲存" : old ? `更新這筆${BIZ_KINDS[GF.kind]}` : `建立${BIZ_KINDS[GF.kind]}`;
}
function refreshBizMatch() {
  if (!GF.item || GF.item.status !== "done") return;
  const m = findBizMatch(bizValues());
  GF.matched = m && m.rec; GF.sure = !!(m && m.sure);
  if (!GF.matched) { GF.aiMode = "new"; GF.locked = false; } else if (!GF.locked) GF.aiMode = GF.sure ? "old" : "new";
  renderBizMatch();
}
function renderBizMatch() {
  const m = GF.matched, h = $("gHint");
  $("gSeg").classList.toggle("hidden", !GF.item || !m);
  $("gSeg").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.mode === GF.aiMode));
  h.classList.toggle("hidden", !m);
  if (m) {
    const d = `${escHtml(m.clientName || "")}（${[bizName(m), m.company, dueDate(m) ? "起保 " + fmtYMD(dueDate(m)) : ""].filter(Boolean).map(escHtml).join("，")}）`;
    h.className = "hint " + (GF.aiMode === "old" ? "ok" : "info");
    h.innerHTML = GF.aiMode === "old" ? `找到原本那筆：${d}，存檔會更新它` : `這家公司已經有一筆：${d}。這次會另外建一筆，如果是同一張續保，請切到「舊客戶續保」`;
  }
  renderBizSave();
}
function renderBizPages() {
  const it = GF.item, el = $("gPages"), pages = (it && it.pages) || [];
  el.classList.toggle("hidden", !pages.length);
  el.innerHTML = pages.length ? `<div class="g-thumbs">${pages.map((p, i) => `<div class="thumb"><img src="${p}" data-i="${i}" alt="第 ${i + 1} 頁"><button type="button" class="del" data-del="${i}" aria-label="不存這一頁">×</button></div>`).join("")}</div>
    <div class="safe">會存這 ${pages.length} 頁。${it.fromPdf ? "沒打勾的頁不會存，也沒有送去辨識。" : ""}有員工身分證字號的頁，按 × 就不會存。</div>` : "";
}
// AI 佇列：讀取中、失敗、讀完都走這裡
function loadBizItem(it) {
  resetBizForm(); showForm(true);
  GF.item = it; $("gCancel").textContent = "略過";
  const busy = it.status === "wait" || it.status === "reading";
  $("gTitle").textContent = busy ? "AI 讀取中…" : it.status === "error" ? "讀取失敗" : "確認保單";
  $("gBody").classList.toggle("hidden", busy); $("gSave").disabled = busy;
  if (it.status === "error") { $("gHint").className = "hint warn"; $("gHint").textContent = "讀取失敗：" + (it.error || "") + "。可以直接手動填，或點上方縮圖重試。"; }
  if (it.status === "done") {
    fillBiz(it.biz);
    const F_ = { clientName: "gName", taxId: "gTax", contactName: "gContact", contactPhone: "gPhone", company: "gCompany", headcount: "gCount", startDate: "gStart", endDate: "gEnd" };
    const warn = new Set(it.biz.unsure.filter(k => F_[k])); ["clientName", "company", "startDate"].forEach(k => { if (!it.biz[k]) warn.add(k); });
    if (it.biz.startDate && it.biz.endDate && it.biz.endDate <= it.biz.startDate) warn.add("endDate");
    warn.forEach(k => $(F_[k]).closest(".field").classList.add("warn"));
    if (warn.size) $("gTitle").textContent = `確認保單（${warn.size} 個欄位請看一眼）`;
    $("gKindLbl").textContent = "這張是什麼（AI 判斷，可以改）";
    refreshBizMatch();
  } else drawKinds();
  renderBizPages(); renderBizSave();
}
function editBiz(r) {
  resetForm(); resetBizForm(); showForm(true);
  GF.editId = r.id;
  fillBiz({ ...r, startDate: dueDate(r), endDate: r.endDate || "", fee: recordFee(r), items: (r.items || []).length ? r.items : [{ name: bizName(r), fee: recordFee(r) }] });
  $("gNote").value = r.note || "";
  $("gTitle").textContent = "編輯"; $("gCancel").textContent = "取消"; renderBizSave();
  if (useSheet()) showBuildSheet(true); else window.scrollTo({ top: 0, behavior: "smooth" });
}
async function saveBiz() {
  const v = bizValues(), it = GF.item;
  if (!v.clientName || !v.startDate) { toast("公司名稱、起保日要填"); return; }
  if (v.taxId && v.taxId.length !== 8) { toast("統一編號要 8 位數字"); return; }
  if (v.endDate <= v.startDate) { toast("到期日要在起保日之後"); return; }
  const data = { ...v, plateNumber: "", vehicleType: "", expiryDate: v.startDate, premium: v.fee, note: $("gNote").value.trim() };
  $("gSave").disabled = true;
  try {
    if (GF.editId) { await recordsCol.doc(GF.editId).update(data); toast("已更新"); }
    else {
      const old = it && GF.aiMode === "old" ? GF.matched : null;
      const ref = old ? recordsCol.doc(old.id) : recordsCol.doc();
      // 已經繳費、換到下一期之後才補拍這一期的保單：日期不要倒退
      if (old && isRolledPaid(old) && old.paidFor === v.startDate) ["startDate", "endDate", "expiryDate"].forEach(k => delete data[k]);
      if (old && !data.note) delete data.note;   // 沒填備註就留原本的
      let note = "";
      const pages = (it && it.pages) || [];
      if (pages.length) {
        const before = old ? await loadPhotos(old) : [];
        const sp = await savePhotos(ref.id, (old && old.team) || S.team, before.concat(pages), pages.map((p, i) => before.length + i));
        if (old) Object.assign(data, sp.fields); else data.photoCount = sp.fields.photoCount;
        note = sp.dropped ? "（文件較多，已移除最舊的）" : "，文件已保存";
      }
      if (old) await ref.update({ ...data, renewedAt: FV.serverTimestamp() });
      else await ref.set({ ...data, team: S.team, createdAt: FV.serverTimestamp() });
      toast((old ? "已更新原本那筆" : `已建立${BIZ_KINDS[v.policyKind]}`) + note);
      if (it) { it.status = "saved"; GF.dirty = false; if (!S.biz) setTab(true); nextFromQueue(); return; }
    }
    resetForm(); showBuildSheet(false);
  } catch (e) { alert("存檔失敗：" + e.message); $("gSave").disabled = false; }
}
// AI 分錯類時改用另一種方式重讀
function rereadAs(it, kind) {
  it.forceKind = kind; it.kind = undefined; it.file = it.files[0]; it.extraFiles = it.files.slice(1);
  it.stored = ""; it.extra = []; it.docs = []; it.coverage = null; it.parsed = null; it.biz = null; it.pages = null; it.mainWasDoc = false;
  it.status = "wait"; loadItem(it); processQueue();
}
function initBiz() {
  $("kindTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-kt]"); if (b) setTab(b.dataset.kt === "biz"); });
  document.querySelectorAll(".list-bar [data-bk]").forEach(b => b.addEventListener("click", () => { S.bk = S.bk === b.dataset.bk ? "" : b.dataset.bk; render(); }));
  // 手機：點搜尋時展開成整排
  $("searchInput").addEventListener("focus", () => $("bar3").classList.add("searching"));
  $("searchInput").addEventListener("blur", () => $("bar3").classList.remove("searching"));
  const f = $("groupForm");
  f.addEventListener("submit", (e) => { e.preventDefault(); if (!$("gSave").disabled) saveBiz(); });
  f.addEventListener("input", (e) => {
    GF.dirty = true;
    const fl = e.target.closest(".field"); if (fl) fl.classList.remove("warn");
    const d = e.target.dataset;
    if (d.n !== undefined) GF.items[d.n].name = e.target.value;
    else if (d.v !== undefined) { GF.items[d.v].fee = Number(e.target.value) || 0; drawTotal(); }
    else if (e.target.id === "gStart" && $("gEnd").dataset.auto === "1") $("gEnd").value = $("gStart").value ? addYearsIso($("gStart").value, 1) : "";
    else if (e.target.id === "gEnd") $("gEnd").dataset.auto = $("gEnd").value ? "0" : "1";
    if (["gName", "gTax", "gStart"].includes(e.target.id)) refreshBizMatch();
  });
  f.addEventListener("click", (e) => {
    const k = e.target.closest("#gKinds [data-k]");
    if (k) {
      if (k.dataset.k === "car") { if (GF.item) rereadAs(GF.item, "car"); return; }
      GF.kind = k.dataset.k; drawKinds(); refreshBizMatch(); renderBizSave(); return;
    }
    const rm = e.target.closest("[data-rm]"); if (rm) { GF.items.splice(Number(rm.dataset.rm), 1); GF.dirty = true; drawItems(); return; }
    const m = e.target.closest("#gSeg [data-mode]"); if (m) { GF.aiMode = m.dataset.mode; GF.locked = true; renderBizMatch(); return; }
    const del = e.target.closest("#gPages [data-del]"); if (del) { GF.item.pages.splice(Number(del.dataset.del), 1); renderBizPages(); return; }
    const img = e.target.closest("#gPages img"); if (img) openLightbox(GF.item.pages, Number(img.dataset.i));
  });
  $("gAdd").addEventListener("click", () => { GF.items.push({ name: "", fee: 0 }); drawItems(); const l = $("gItems").querySelectorAll("[data-n]"); l[l.length - 1].focus(); });
  $("gClose").addEventListener("click", () => showBuildSheet(false));
  $("gCancel").addEventListener("click", () => { if (GF.item) { GF.item.status = "skipped"; GF.dirty = false; nextFromQueue(); return; } resetForm(); showBuildSheet(false); });
  $("fToBiz").addEventListener("click", () => { if (FORM.item) rereadAs(FORM.item, "group"); });
}

// ---------- PDF：先選頁，再當成照片處理 ----------
// 沒打勾的頁留在這台裝置，不送 AI、不存檔（員工名冊有身分證字號）
const PDF_MAX_PICK = 10;
let PDFJS = null;
const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
function loadPdfJs() {
  if (!PDFJS) PDFJS = import("/v2/vendor/pdfjs/pdf.min.js").then(m => { m.GlobalWorkerOptions.workerSrc = "/v2/vendor/pdfjs/pdf.worker.min.js"; return m; }).catch(e => { PDFJS = null; throw e; });
  return PDFJS;
}
async function renderPdfPage(doc, n, maxDim) {
  const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: maxDim / Math.max(v1.width, v1.height) });
  const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp, background: "#fff" }).promise;
  page.cleanup();
  return c;
}
async function pdfToImages(file) {
  let doc, task, cancelled = false;
  try {
    const lib = await loadPdfJs();
    task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: "/v2/vendor/pdfjs/cmaps/", cMapPacked: true, isEvalSupported: false });
    task.onPassword = (cb, reason) => {
      const pw = prompt(reason === 2 ? "密碼不對，請再輸入一次" : "這份 PDF 有密碼，請輸入密碼");
      if (pw === null) { cancelled = true; task.destroy(); } else cb(pw);
    };
    doc = await task.promise;
  } catch (e) {
    if (!cancelled) toast("PDF 打不開：" + (e.message || "檔案可能壞了"));
    return [];
  }
  try {
    const picked = await pickPdfPages(doc);
    const out = [];
    for (const n of picked) {
      const c = await renderPdfPage(doc, n, 1800);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
      const f = new File([blob], `page-${n}.jpg`, { type: "image/jpeg" }); f.fromPdf = true; out.push(f);
    }
    return out;
  } catch (e) { toast("PDF 讀取失敗：" + (e.message || "")); return []; }
  finally { task.destroy(); }
}
function pickPdfPages(doc) {
  const n = doc.numPages;
  if (n === 1) return Promise.resolve([1]);
  return new Promise(res => {
    const sel = new Set(Array.from({ length: Math.min(3, n) }, (_, i) => i + 1));
    const L = openLayer("modal", `${head("選要建檔的頁", `<span id="pgSub"></span>`)}
      <div class="pgs">${Array.from({ length: n }, (_, i) => `<button type="button" class="pg" data-p="${i + 1}"><s>✓</s><em>第 ${i + 1} 頁</em></button>`).join("")}</div>
      <div class="safe">只有打勾的頁會送去辨識和存檔。${bizOn() ? "團險選要保書就好，員工名冊有身分證字號，請不要勾。" : ""}</div>
      <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn" id="pgOk"></button></div>`, () => res([]));
    if ($("build").classList.contains("sheet")) { L.ov.classList.add("over-sheet"); L.el.classList.add("over-sheet"); }
    const draw = () => {
      L.el.querySelectorAll(".pg").forEach(b => { const on = sel.has(Number(b.dataset.p)); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      L.el.querySelector("#pgSub").textContent = `PDF 共 ${n} 頁，已選 ${sel.size} 頁`;
      const ok = L.el.querySelector("#pgOk"); ok.disabled = !sel.size; ok.textContent = sel.size ? `辨識這 ${sel.size} 頁` : "請先選頁";
    };
    draw();
    L.el.querySelector(".pgs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-p]"); if (!b) return;
      const p = Number(b.dataset.p);
      if (sel.has(p)) sel.delete(p); else if (sel.size >= PDF_MAX_PICK) { toast(`一次最多 ${PDF_MAX_PICK} 頁`); return; } else sel.add(p);
      draw();
    });
    L.el.querySelector("#pgOk").addEventListener("click", () => { L.onClose = null; closeLayer(L); res([...sel].sort((a, b) => a - b)); });
    (async () => {
      for (let i = 1; i <= n && L.el.isConnected; i++) {
        try { const c = await renderPdfPage(doc, i, 360); const b = L.el.querySelector(`[data-p="${i}"]`); if (b) b.prepend(c); } catch (e) {}
      }
    })();
  });
}
