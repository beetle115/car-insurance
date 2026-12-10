// ===== 老闆專用：夥伴帳號（開客戶群、加人、改名字、停用）=====
// 名單存在 Firestore config/access，只有老闆能改；權限規則與每日推播都讀這份。
const ACCESS_REF = () => db.doc("config/access");
const normEmail = (e) => String(e || "").trim().toLowerCase();
const isEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

// 讀最新名單 → 修改 → 寫回（交易，避免兩台裝置同時改互相蓋掉）
async function editAccess(fn) {
  const ref = ACCESS_REF();
  const a = await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    const cur = d.exists ? d.data() : builtinAccess();
    const next = { teams: Object.assign({}, cur.teams), members: Object.assign({}, cur.members), names: Object.assign({}, cur.names) };
    fn(next);
    tx.set(ref, Object.assign({}, next, { updatedAt: FV.serverTimestamp() }));
    return next;
  });
  S.access = a; applyAccess(a);
  try { localStorage.setItem("CAR_ACCESS", JSON.stringify({ teams: a.teams, names: a.names })); } catch (e) {}
  if (S.isOwner) { const ids = Object.keys(TEAM_LABELS); S.teams = ids; setTeams(ids); }
  return a;
}
const membersOf = (a, t) => Object.keys(a.members || {}).filter(e => (a.members[e] || []).includes(t));

function openPartners() {
  const L = openLayer("modal", `${head("夥伴帳號", "只有你看得到，改完立刻生效")}
    <button type="button" class="btn" id="ptAdd">＋ 新增夥伴</button>
    <div id="ptList" style="display:flex;flex-direction:column;gap:10px"><div class="muted">讀取中…</div></div>`);
  const box = L.el.querySelector("#ptList");
  const draw = (a) => {
    const ids = Object.keys(a.teams || {}).sort((x, y) => (a.teams[x].order ?? 999) - (a.teams[y].order ?? 999));
    box.innerHTML = ids.map(t => {
      const tm = a.teams[t], on = tm.active !== false, mem = membersOf(a, t);
      return `<div style="border:1px solid var(--line2);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;${on ? "" : "opacity:.7"}">
        <div class="row" style="justify-content:space-between"><b>${escHtml(tm.label || t)}</b>
          <span style="font-size:11px;border-radius:999px;padding:2px 8px;${on ? "background:rgba(5,150,105,.2);color:#6ee7b7" : "background:rgba(148,163,184,.15);color:#94a3b8"}">${on ? "使用中" : "已停用"}</span></div>
        <div style="font-size:12px;color:var(--muted);line-height:1.7">${mem.length ? mem.map(e => `<div class="row" style="justify-content:space-between;gap:6px"><span style="overflow:hidden;text-overflow:ellipsis">${escHtml(e)}${a.names && a.names[e] ? `（${escHtml(a.names[e])}）` : ""}</span><button type="button" class="btn2 btn-sm" style="height:26px;padding:0 8px;font-size:12px" data-rm="${t}" data-e="${escHtml(e)}">移除</button></div>`).join("") : "還沒有人"}${t === "beetle" ? `<div>＋ 你（老闆，看得到全部）</div>` : ""}</div>
        <div class="row" style="flex-wrap:wrap">${on ? `<button type="button" class="btn2 btn-sm" data-ren="${t}">改名字</button><button type="button" class="btn2 btn-sm" data-addp="${t}">加人</button>${t === "beetle" ? "" : `<button type="button" class="btn2 btn-sm btn-ghost-red" data-off="${t}">停用</button>`}` : `<button type="button" class="btn2 btn-sm" data-on="${t}">重新啟用</button>`}</div>
      </div>`;
    }).join("");
  };
  const run = async (fn, msg) => { try { draw(await editAccess(fn)); if (msg) toast(msg); } catch (e) { toast("儲存失敗：" + (e.code === "permission-denied" ? "資料庫權限規則還沒更新" : e.message || e)); } };
  ACCESS_REF().get().then(d => draw(d.exists ? d.data() : builtinAccess())).catch(() => draw(builtinAccess()));

  L.el.querySelector("#ptAdd").addEventListener("click", () => openAddPartner((name, email) => run(a => {
    const id = "p" + Date.now().toString(36);
    const order = Math.max(-1, ...Object.values(a.teams).map(x => x.order ?? 0)) + 1;
    a.teams[id] = { label: `${name}的客戶`, active: true, order, createdAt: new Date().toISOString() };
    a.members[email] = [...(a.members[email] || []).filter(x => x !== id), id];
    a.names[email] = name;
  }, `已建立「${name}的客戶」，請${name}用 ${email} 登入`)));

  box.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const a = S.access || builtinAccess();
    if (b.dataset.ren) {
      const t = b.dataset.ren, cur = (a.teams[t] && a.teams[t].label) || "";
      const v = prompt("客戶群的名字", cur); if (v === null || !v.trim() || v.trim() === cur) return;
      run(x => { x.teams[t] = Object.assign({}, x.teams[t], { label: v.trim() }); }, "已改名");
    } else if (b.dataset.addp) {
      const t = b.dataset.addp;
      openAddPartner((name, email) => run(x => {
        x.members[email] = [...(x.members[email] || []).filter(y => y !== t), t];
        if (name) x.names[email] = name;
      }, `已讓 ${name || email} 加入「${TEAM_LABELS[t]}」`), { team: t });
    } else if (b.dataset.rm) {
      const t = b.dataset.rm, e = b.dataset.e;
      if (!(await confirmBox("移除這個人？", `${escHtml(e)} 之後就看不到「${escHtml(TEAM_LABELS[t] || t)}」。客戶資料不會刪掉。`, "移除", true))) return;
      run(x => { const l = (x.members[e] || []).filter(y => y !== t); if (l.length) x.members[e] = l; else delete x.members[e]; }, "已移除");
    } else if (b.dataset.off) {
      const t = b.dataset.off;
      if (!(await confirmBox("停用這個客戶群？", `「${escHtml(TEAM_LABELS[t] || t)}」的夥伴會無法登入使用。客戶資料都會留著，隨時可以重新啟用。`, "停用", true))) return;
      run(x => { x.teams[t] = Object.assign({}, x.teams[t], { active: false }); }, "已停用");
    } else if (b.dataset.on) {
      const t = b.dataset.on;
      run(x => { x.teams[t] = Object.assign({}, x.teams[t], { active: true }); }, "已重新啟用");
    }
  });
}

// 新增夥伴（或在既有客戶群加人）的表單
function openAddPartner(onOk, opt) {
  const team = opt && opt.team;
  const L = openLayer("modal", `${head(team ? "加人" : "新增夥伴", team ? `加入「${escHtml(TEAM_LABELS[team])}」` : "會幫他開一個自己的客戶群")}
    <label class="field"><span>${team ? "這個人的名字（選填）" : "夥伴的名字"}</span><input class="inp" id="apName" placeholder="例如：小美"></label>
    <label class="field"><span>他登入用的 Google 帳號（Gmail）</span><input class="inp" id="apEmail" type="email" inputmode="email" autocapitalize="off" placeholder="xxx@gmail.com"></label>
    ${team ? "" : `<div id="apPrev" style="border:1px solid var(--line2);border-radius:12px;padding:12px;background:rgba(79,70,229,.08);font-size:13px"></div>`}
    <div class="muted" id="apErr" style="color:#fca5a5;font-size:13px"></div>
    <div class="modal-acts"><button type="button" class="btn2" data-close>取消</button><button type="button" class="btn" id="apOk">${team ? "加入" : "建立帳號"}</button></div>
    <div style="font-size:12px;color:#fed7aa;background:rgba(251,146,60,.1);border:1px solid rgba(251,146,60,.3);border-radius:10px;padding:10px;line-height:1.6">建立後，請對方打開系統網址，用這個 Gmail 登入就能用了。不用寄邀請信、不用設密碼。</div>`);
  const q = (id) => L.el.querySelector("#" + id);
  const prev = () => { if (q("apPrev")) { const n = q("apName").value.trim() || "○○"; q("apPrev").innerHTML = `<div class="muted">會建立</div><div style="font-weight:800;margin:4px 0">「${escHtml(n)}的客戶」</div><div class="muted">只有${escHtml(n)}和你看得到這個客戶群</div>`; } };
  q("apName").addEventListener("input", prev); prev();
  q("apOk").addEventListener("click", () => {
    const name = q("apName").value.trim(), email = normEmail(q("apEmail").value);
    if (!team && !name) { q("apErr").textContent = "請填名字"; return; }
    if (!isEmail(email)) { q("apErr").textContent = "Gmail 格式不對"; return; }
    if (email === OWNER_EMAIL) { q("apErr").textContent = "這是你自己的帳號，本來就看得到全部"; return; }
    closeLayer(L); onOk(name, email);
  });
  setTimeout(() => q("apName").focus(), 50);
}
