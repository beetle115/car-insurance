// ===== 繳費單辨識：超商三段條碼重畫、QR Code 繳費網址縮短 =====
// 助理照常拍「投保內容」和「繳款單」；按「通知」時系統會：
//  1) 用 AI 分辨哪張是投保內容、哪張是繳款單，並讀出超商三段條碼下方印的文字
//  2) 用超商代收的官方檢查碼驗算（加上金額比對），通過才重畫成乾淨的黑白條碼
//  3) 讀繳款單上的 QR Code，把繳費網址縮成 /p/xxxx 短網址
// 結果存在客戶資料的 payInfo（照片沒變就不重算）。

const PAY_PROMPT = `這是台灣汽車保險的照片。請判斷照片類型並只回 JSON：
{"kind":"policy|payslip|both|other","store1":"","store2":"","store3":"","amount":0,"deadline":""}
- kind：policy=要保書／續保通知書／投保內容；payslip=繳款單（有「超商」代收三段條碼）；both=同一張同時有投保內容和超商條碼；other=其他（行照、證件等）。
- 如果有超商代收三段條碼（通常在「超商／便利商店 繳款區」，由上到下三條），把每條條碼「正下方印的文字」逐字照抄到 store1、store2、store3：只要英文大寫和數字，不要空白或符號。不要抄銀行、郵局、ATM 區的條碼。
- amount：繳款金額（數字），deadline：最後繳款期限，西元 YYYY-MM-DD。沒有就留空。`;

// ---------- 超商三段條碼檢查碼 ----------
function storeCharVal(c) {
  if (/\d/.test(c)) return Number(c);
  const o = c.charCodeAt(0);
  if (o >= 65 && o <= 73) return o - 64;        // A-I → 1-9
  if (o >= 74 && o <= 82) return o - 73;        // J-R → 1-9
  if (o >= 83 && o <= 90) return o - 81;        // S-Z → 2-9
  return 0;
}
function storeCheck(s1, s2, s3) {
  const s3x = s3.slice(0, 4) + "00" + s3.slice(6);
  let odd = 0, even = 0;
  for (const s of [s1, s2, s3x]) for (let i = 0; i < s.length; i++) (i % 2 === 0 ? (odd += storeCharVal(s[i])) : (even += storeCharVal(s[i])));
  const o = odd % 11, e = even % 11;
  return (o === 0 ? "A" : o === 10 ? "B" : String(o)) + (e === 0 ? "X" : e === 10 ? "Y" : String(e));
}
// AI 常把 O 看成 0、I 看成 1：只在「一定是數字」的位置修正
const toDigits = (s) => s.replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
function cleanStore(a, b, c) {
  const up = (x) => String(x || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  let s1 = up(a), s2 = up(b), s3 = up(c);
  if (s1.length >= 6) s1 = toDigits(s1.slice(0, 6)) + s1.slice(6);                 // 第一段前 6 碼：繳費期限 YYMMDD
  if (s3.length === 15) s3 = toDigits(s3.slice(0, 4)) + s3.slice(4, 6) + toDigits(s3.slice(6)); // 第三段：月日＋檢查碼＋金額
  return [s1, s2, s3];
}
// 回傳 { ok, segs, amount, deadline, reason }
function validateStore(raw) {
  const [s1, s2, s3] = cleanStore(raw.store1, raw.store2, raw.store3);
  const segs = [s1, s2, s3];
  if (!s1 && !s2 && !s3) return { ok: false, segs, reason: "照片上找不到超商條碼" };
  if (s1.length !== 9 || s2.length !== 16 || s3.length !== 15) return { ok: false, segs, reason: "條碼位數不對（應為 9／16／15 碼）" };
  if (storeCheck(s1, s2, s3) !== s3.slice(4, 6)) return { ok: false, segs, reason: "條碼檢查碼驗算不符" };
  const amount = parseInt(s3.slice(6), 10);
  const aiAmt = Number(String(raw.amount || "").replace(/[^\d.]/g, "")) || 0;
  if (aiAmt && Math.round(aiAmt) !== amount) return { ok: false, segs, reason: `條碼金額 ${amount} 和單據金額 ${aiAmt} 不同` };
  // 第一段前 6 碼 = 繳費期限（民國年後兩碼＋月日，例 151217 → 115/12/17 → 2026-12-17）
  const deadline = /^\d{6}/.test(s1) ? `${2011 + parseInt(s1.slice(0, 2), 10)}-${s1.slice(2, 4)}-${s1.slice(4, 6)}` : (raw.deadline || "");
  return { ok: true, segs, amount, deadline };
}

// ---------- Code 39 重畫 ----------
const C39 = { "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn",
  A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn", K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn",
  N: "nnnnwnnww", O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn", U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn", "-": "nwnnnnwnw", "*": "nwnnwnwnn" };
function drawC39(ctx, text, x, y, h, n) {
  const w = Math.round(n * 2.8);
  for (const ch of "*" + text + "*") {
    const p = C39[ch]; if (!p) continue;
    for (let i = 0; i < 9; i++) { const ww = p[i] === "w" ? w : n; if (i % 2 === 0) ctx.fillRect(x, y, ww, h); x += ww; }
    x += n;
  }
  return x;
}
function c39Width(text, n) { return (text.length + 2) * (6 * n + 3 * Math.round(n * 2.8) + n); }
// 產生一張白底黑條碼的 PNG（含標題、金額、期限）
async function storeBarcodeFile(info, name) {
  const n = 3, pad = 48, barH = 150, gap = 70;
  const W = Math.max(...info.segs.map(s => c39Width(s, n))) + pad * 2;
  const H = 110 + info.segs.length * (barH + 44 + gap) + 30;
  const c = document.createElement("canvas"); c.width = Math.max(W, 900); c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, H);
  ctx.fillStyle = "#000";
  ctx.font = 'bold 34px -apple-system, "PingFang TC", "Noto Sans TC", sans-serif';
  ctx.fillText("超商繳費條碼（7-11／全家／萊爾富／OK）", pad, 56);
  ctx.font = '28px -apple-system, "PingFang TC", "Noto Sans TC", sans-serif';
  ctx.fillText(`繳費金額 NT$${info.amount.toLocaleString()}${info.deadline ? ` ・ 期限 ${info.deadline.replace(/-/g, "/")}` : ""}`, pad, 98);
  let y = 140;
  for (const s of info.segs) {
    drawC39(ctx, s, pad, y, barH, n);
    ctx.font = '32px "SF Mono", Menlo, Consolas, monospace';
    ctx.fillText(s.split("").join(" "), pad, y + barH + 40);
    y += barH + 44 + gap;
  }
  const blob = await new Promise(res => c.toBlob(res, "image/png"));
  return new File([blob], `${name}-超商條碼.png`, { type: "image/png" });
}

// ---------- QR Code ----------
let jsQRReady = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve();
  if (!jsQRReady) jsQRReady = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";
    s.onload = res; s.onerror = () => { jsQRReady = null; rej(new Error("QR 讀取元件載入失敗")); }; document.head.appendChild(s);
  });
  return jsQRReady;
}
async function readQR(dataUrl) {
  const img = new Image(); img.src = dataUrl; await img.decode();
  if ("BarcodeDetector" in window) {
    try { const r = await new BarcodeDetector({ formats: ["qr_code"] }).detect(img); if (r[0] && r[0].rawValue) return r[0].rawValue; } catch (e) {}
  }
  await loadJsQR();
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const r = window.jsQR(d.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
  return r ? r.data : "";
}

// ---------- 短網址（自己的 /p/xxxx，後台記錄客戶有沒有點開） ----------
async function makeShortLink(user, recordId, url) {
  const token = await user.getIdToken();
  const r = await fetch("/api/short", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ recordId, url }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.code) throw new Error(j.error || "短網址建立失敗");
  return `${location.origin}/p/${j.code}`;
}

// ---------- 整體流程 ----------
function photoSig(list) { return list.map(p => p.length).join(","); }
// 回傳 payInfo：{ sig, kinds:[每張照片類型], ok, segs, amount, deadline, reason, url, short }
async function analyzePayment(r, photos, apiKey, user) {
  const info = { sig: photoSig(photos), kinds: photos.map(() => "other"), ok: false, segs: [], amount: 0, deadline: "", reason: "", url: "", short: "" };
  if (!photos.length) return info;
  const ai = apiKey ? photos.map(p => geminiCall(apiKey, PAY_PROMPT, p, 300).catch(() => null)) : photos.map(() => Promise.resolve(null));
  const qr = photos.map(p => readQR(p).catch(() => ""));
  const aiRes = await Promise.all(ai);
  aiRes.forEach((a, i) => { if (a && /^(policy|payslip|both|other)$/.test(a.kind)) info.kinds[i] = a.kind; });
  // 條碼：從標成繳款單的照片裡找第一組驗算通過的
  let firstFail = "";
  for (let i = 0; i < photos.length; i++) {
    const a = aiRes[i]; if (!a || !(a.store1 || a.store2 || a.store3)) continue;
    if (info.kinds[i] === "policy" || info.kinds[i] === "other") info.kinds[i] = "both";
    const v = validateStore(a);
    if (v.ok) { Object.assign(info, { ok: true, segs: v.segs, amount: v.amount, deadline: v.deadline, reason: "" }); break; }
    if (!firstFail) firstFail = v.reason;
  }
  if (!info.ok) info.reason = !apiKey ? "沒有設定 AI 金鑰，無法讀條碼" : (firstFail || "照片上找不到超商條碼");
  // QR：只收 http(s) 網址
  const qrRes = await Promise.all(qr);
  const url = qrRes.find(u => /^https?:\/\//i.test(u || ""));
  if (url) {
    info.url = url;
    qrRes.forEach((u, i) => { if (u && info.kinds[i] === "other") info.kinds[i] = "payslip"; });
    try { info.short = await makeShortLink(user, r.id, url); } catch (e) { info.short = ""; }
  }
  return info;
}
// 通知文字最後加上繳費方式
function payNoticeLines(info, lang) {
  if (!info) return "";
  const out = [];
  if (lang === "vi") {
    if (info.ok) out.push(`🏪 Mã vạch thanh toán tại cửa hàng tiện lợi (7-11 / FamilyMart / Hi-Life / OK) ở ảnh đính kèm${info.amount ? `, số tiền NT$${info.amount.toLocaleString()}` : ""}${info.deadline ? `, hạn chót ${fmtMD(info.deadline)}` : ""}.`);
    if (info.short || info.url) out.push(`💳 Thanh toán online: ${info.short || info.url}`);
  } else {
    if (info.ok) out.push(`🏪 超商繳費：附上繳費條碼，到 7-11／全家／萊爾富／OK 出示即可${info.amount ? `（NT$${info.amount.toLocaleString()}` : ""}${info.deadline ? `，期限 ${fmtMD(info.deadline)}` : ""}${info.amount ? "）" : ""}`);
    if (info.short || info.url) out.push(`💳 線上繳費（LINE Pay／信用卡）：${info.short || info.url}`);
  }
  return out.length ? "\n" + out.join("\n") : "";
}
