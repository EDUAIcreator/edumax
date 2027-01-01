/* --- Công thức (phần 3): ô làm bài tự luận của học sinh. ---
 * File này KHÔNG import core.js để test Node import được trực tiếp: mọi phụ
 * thuộc trình duyệt (upload, rich, toast, t) được truyền vào lúc mount.
 * Bài làm tự luận lưu dạng chuỗi (như trước): ảnh bài viết tay chèn vào chữ
 * bằng dấu `![ảnh bài làm](/file/<id>)`, rich() ở core.js vẽ thành <img>
 * (chỉ chấp nhận đường dẫn /file/, không nhận ảnh ngoài). */

/* ---------- Chuyển chỉ số Unicode ---------- */
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '(': '₍', ')': '₎' };
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾' };
export const toSub = s => String(s ?? '').split('').map(c => SUB[c] ?? c).join('');
export const toSup = s => String(s ?? '').split('').map(c => SUP[c] ?? c).join('');

/* ---------- Gợi ý công thức Hóa: gõ H2SO4 → gợi ý H₂SO₄ ----------
 * Chỉ gợi ý, học sinh tự chọn. Quy tắc: token bắt đầu bằng chữ hoa, có ít
 * nhất một chữ số; cụm chữ số cuối trước dấu +/− là điện tích (viết lên
 * trên), các cụm số khác là chỉ số dưới. Ví dụ: H2SO4 → H₂SO₄,
 * SO42- → SO₄²⁻, Ca2+ → Ca²⁺, Al2(SO4)3 → Al₂(SO₄)₃, NH4+ → NH₄⁺. */
export function chemUnicode(word) {
  let sign = '', base = String(word || '');
  const m = base.match(/^(.+?)([+-])$/);
  if (m) { base = m[1]; sign = m[2]; }
  if (!/^[A-Z(][A-Za-z0-9()]*$/.test(base) || (!/\d/.test(base) && !sign)) return null;
  /* Cụm số cuối trước dấu điện tích là số điện tích khi: công thức chỉ còn
   * một nguyên tố đơn (Ca2+ → Ca²⁺), hoặc cụm số có từ 2 chữ số trở lên thì
   * chữ số cuối là điện tích, phần còn lại là chỉ số dưới (SO42- → SO₄²⁻,
   * Fe(CN)63- → Fe(CN)₆³⁻). Còn NH4+ thì 4 là chỉ số dưới (NH₄⁺). */
  let charge = '';
  if (sign) {
    const dm = base.match(/^(.*?)(\d*)$/), pre = dm[1], tail = dm[2];
    if (tail) {
      if (/^[A-Z][a-z]?$/.test(pre)) { charge = tail; base = pre; }
      else if (tail.length >= 2) { charge = tail.slice(-1); base = pre + tail.slice(0, -1); }
    }
  }
  const out = subBase(base) + (sign ? toSup(charge) + (sign === '+' ? '⁺' : '⁻') : '');
  return out === word ? null : out;
}
/** Đổi chữ số sau nguyên tố/nhóm ngoặc thành chỉ số dưới (đệ quy vào ngoặc). */
function subBase(base) {
  let out = '', i = 0;
  while (i < base.length) {
    const ch = base[i];
    if (/[A-Z]/.test(ch)) {
      let sym = ch; i++;
      if (i < base.length && /[a-z]/.test(base[i])) { sym += base[i]; i++; }
      out += sym;
      let d = ''; while (i < base.length && /\d/.test(base[i])) { d += base[i]; i++; }
      if (d) out += toSub(d);
    } else if (ch === '(') {
      const j = base.indexOf(')', i);
      if (j < 0) { out += ch; i++; continue; }
      out += '(' + subBase(base.slice(i + 1, j)) + ')'; i = j + 1;
      let d = ''; while (i < base.length && /\d/.test(base[i])) { d += base[i]; i++; }
      if (d) out += toSub(d);
    } else { out += ch; i++; }
  }
  return out;
}
/** Phát hiện các ý a), b), c), d) trong đề câu tự luận. */
export function detectSubParts(questionText) {
  const out = [];
  for (const m of String(questionText ?? '').matchAll(/(?:^|\n)\s*([a-f])\)\s+([^\n]+)/g)) {
    out.push({ key: m[1], label: `${m[1]})`, text: m[2].trim().slice(0, 80) });
  }
  return out.length >= 2 ? out : [];
}

/** Gõ nhanh công thức (kích hoạt khi bấm Space, bỏ qua khi đang gõ dấu Telex/VNI).
 *  Trả { start, end, from, to } hoặc null. */
export function quickShortcut(text, pos, kb) {
  const before = String(text ?? '').slice(0, pos);
  // Chỉ xử lý ngay trước con trỏ khi vừa gõ dấu cách
  if (!before.endsWith(' ')) return null;
  const wordM = /(\S+) $/.exec(before);
  if (!wordM) return null;
  const w = wordM[1], start = pos - w.length - 1, end = pos - 1;
  if (w.includes('$')) return null;
  // Hóa học: H2O, H2SO4, SO42- (CHỈ khi đang ở môn Hóa)
  if (kb === 'chem') {
    const ch = chemUnicode(w);
    if (ch) return { start, end, from: w, to: ch };
    return null;
  }
  if (kb === 'cs') return null;
  // Căn: sqrt hoặc sqrt(x)
  const sq = /^sqrt(?:\(([^()]+)\))?$/i.exec(w);
  if (sq) return { start, end, from: w, to: sq[1] ? `$\\sqrt{${sq[1]}}$` : '$\\sqrt{}$' };
  // Lũy thừa: x^2, 10^-3, a^n
  const pw = /^([a-zA-Z0-9]+)\^([a-zA-Z0-9+-]+)$/.exec(w);
  if (pw) return { start, end, from: w, to: `$${pw[1]}^{${pw[2]}}$` };
  // Phân số đơn giản: 1/2, a/b (tránh ngày tháng 10/05/2011 hoặc đơn vị m/s)
  const fr = /^(\d+|[a-zA-Z])\/(\d+|[a-zA-Z])$/.exec(w);
  if (fr && !/^(m|km|cm|mm|g|kg|l|mol|h|s)$/i.test(fr[1])) {
    return { start, end, from: w, to: `$\\frac{${fr[1]}}{${fr[2]}}$` };
  }
  return null;
}

/** Kiểm tra bài lập trình chỉ chứa khung mẫu chưa điền (không tính là đã làm). */
export function isEmptyTemplate(text) {
  const s = String(text ?? '').trim();
  if (!s) return true;
  const stripped = s
    .replace(/```[a-zA-Z0-9+#-]*\s*```/g, '')
    .replace(/\b(?:if\s*:|def\s*\(\)\s*:|for\s+i\s+in\s+range\(\)\s*:|print\(\s*\))/g, '')
    .trim();
  return stripped.length === 0;
}

/** Tìm công thức Hóa ngay trước vị trí con trỏ. Trả {start,end,from,to} hoặc null. */
export function chemSuggest(text, pos) {
  const before = String(text ?? '').slice(0, pos);
  const m = /([A-Za-z0-9()+-]{2,})$/.exec(before);
  if (!m) return null;
  const from = m[1], to = chemUnicode(from);
  if (!to) return null;
  return { start: pos - from.length, end: pos, from, to };
}

/* ---------- Chèn đoạn vào ô nhập (dấu | là vị trí con trỏ sau khi chèn) ---------- */
export function insertAt(text, start, end, snippet) {
  const i = snippet.indexOf('|');
  const ins = i < 0 ? snippet : snippet.slice(0, i) + snippet.slice(i + 1);
  const at = start + (i < 0 ? ins.length : i);
  return { text: String(text ?? '').slice(0, start) + ins + String(text ?? '').slice(end), start: at, end: at };
}

/** Mã ảnh trong bài làm: `![...](/file/<id>)` → danh sách id. */
export function photoMarkers(text) {
  const out = [], re = /!\[[^\]\n]*\]\(\/file\/([\w-]+)\)/g;
  let m; while ((m = re.exec(String(text ?? '')))) out.push(m[1]);
  return out;
}

/* ---------- Bàn phím công thức theo môn ----------
 * ins: chuỗi chèn (| là vị trí con trỏ), hoặc {fn:'sub'|'code'|'punnett'}.
 * k: khóa i18n cho nhãn chữ (nhãn ký hiệu thì để label trực tiếp).
 * Nút công thức Toán/Lý chèn kèm $...$ để xem trước vẽ ngay; Hóa/Sinh dùng
 * Unicode (khớp cách đề thi hiển thị H₂SO₄, F₁). */
const B = (k, label, ins) => ({ k, label, ins });
export const KEYBOARDS = {
  math: [
    B('essay.kb_frac', 'a⁄b', '$\\frac{|}{}$'), B('essay.kb_sqrt', '√', '$\\sqrt{|}$'),
    B('essay.kb_pow', 'x²', '$x^{|}$'), B('essay.kb_sub', 'x₁', '$x_{|}$'),
    B('essay.kb_int', '∫', '$\\int_{|}^{}$'), B('essay.kb_lim', 'lim', '$\\lim_{x \\to |}$'),
    B('essay.kb_vec', null, '$\\vec{|}$'), B('essay.kb_sys', null, '$\\left\\{\\begin{aligned}|\\\\ \\\\ \\end{aligned}\\right.$'),
    B(null, '[Ma trận]', '$\\begin{pmatrix}| & \\\\ & \\end{pmatrix}$'),
    B('essay.kb_angle', '∠', '$\\angle$'),
    B(null, '≤', '≤'), B(null, '≥', '≥'), B(null, '≠', '≠'), B(null, '∈', '∈'), B(null, '⊂', '⊂'), B(null, '∪', '∪'), B(null, '∩', '∩'), B(null, '⇒', '⇒'), B(null, '⇔', '⇔'),
  ],
  physics: [
    B('essay.kb_vec', null, '$\\vec{|}$'), B('essay.kb_sub', 'x₁', '$x_{|}$'),
    B('essay.kb_pow10', '×10ⁿ', '$\\times 10^{|}$'),
    B(null, 'Δ', 'Δ'), B(null, 'λ', 'λ'), B(null, 'ω', 'ω'), B(null, 'Ω', ' Ω'),
    B(null, 'm/s', ' m/s'), B(null, 'm/s²', ' m/s²'), B(null, 'kg', ' kg'), B(null, 'N', ' N'),
    B(null, 'J', ' J'), B(null, 'W', ' W'), B(null, 'Pa', ' Pa'),
    B(null, 'μ', 'μ'), B(null, 'φ', 'φ'), B(null, 'Đồng vị', '$_{Z}^{A}\\text{|}$'),
  ],
  chem: [
    B('essay.kb_sub2', null, { fn: 'sub' }),
    B(null, '²⁺', '²⁺'), B(null, '²⁻', '²⁻'), B(null, '⁺', '⁺'), B(null, '⁻', '⁻'),
    B(null, '→', '→'), B(null, '⇌', '⇌'), B(null, '↑', '↑'), B(null, '↓', '↓'),
    B('essay.kb_arrow', null, '$\\xrightarrow{|}$'),
  ],
  bio: [
    B(null, '♂', '♂'), B(null, '♀', '♀'), B(null, '×', '×'),
    B(null, 'P', 'P '), B(null, 'F₁', 'F₁ '), B(null, 'F₂', 'F₂ '),
    B('essay.kb_sub2', null, { fn: 'sub' }),
    B('essay.kb_punnett', null, { fn: 'punnett' }),
  ],
  cs: [
    B('essay.kb_code', null, { fn: 'code' }),
    B(null, '```', '```\n|\n```'),
    B(null, 'print()', 'print(|)'),
    B(null, 'for', 'for i in range(|):'),
    B(null, 'if', 'if |:'),
    B(null, 'def', 'def |():'),
    B('essay.kb_indent', null, '  '),
    B(null, '""', '"|"'),
    B('essay.kb_inline_code', null, '`|`'),
  ],
  general: [
    B('essay.kb_frac', 'a⁄b', '$\\frac{|}{}$'), B('essay.kb_sub', 'x₁', '$x_{|}$'),
    B('essay.kb_pow', 'x²', '$x^{|}$'),
    B(null, '≤', '≤'), B(null, '≥', '≥'), B(null, '≠', '≠'), B(null, '→', '→'), B(null, 'π', 'π'), B(null, 'Δ', 'Δ'),
  ],
};
export const KB_SUBJECTS = [['math', 'essay.kb_math'], ['physics', 'essay.kb_physics'], ['chem', 'essay.kb_chem'], ['bio', 'essay.kb_bio'], ['cs', 'essay.kb_cs'], ['general', 'essay.kb_general']];
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
/** Tên môn (Tiếng Việt) → bàn phím. Không nhận ra thì dùng bàn phím chung. */
export function subjectFor(name) {
  const n = fold(name);
  if (/toan/.test(n)) return 'math';
  if (/vat|ly|li/.test(n)) return 'physics';
  if (/hoa/.test(n)) return 'chem';
  if (/sinh/.test(n)) return 'bio';
  if (/tin/.test(n)) return 'cs';
  return 'general';
}

/** Bảng Punnett 2×2 kẻ sẵn (khối mã để giữ thẳng cột khi hiển thị). */
export const PUNNETT = '```\nP: Aa × Aa\n| × | A | a |\n|---|---|---|\n| A | AA | Aa |\n| a | Aa | aa |\nF₁: AA, Aa, aa\n```';

/* ---------- Hết giờ mà ảnh đang tải: +2 phút chỉ để tải nốt ----------
 * Trả {action:'wait'} (chưa hết giờ, hoặc đang trong 2 phút và còn ảnh),
 * {action:'grace'} (vừa hết giờ, còn ảnh đã chọn trước giờ — bắt đầu 2 phút),
 * {action:'submit'} (hết giờ và không còn ảnh chờ, hoặc hết 2 phút). */
export function graceDecision({ now, deadline, pending, graceUntil }) {
  if (now < deadline) return { action: 'wait' };
  if (pending > 0 && !graceUntil) return { action: 'grace' };
  if (graceUntil && now < graceUntil && pending > 0) return { action: 'wait', graceLeft: graceUntil - now };
  return { action: 'submit' };
}

/** R-023: chờ cho đến khi không còn ảnh ĐANG TẢI (poll getPending): true
 * nếu hết ảnh chờ trong timeoutMs, false nếu hết thời gian. Ảnh lỗi/chờ
 * mạng (queued/error) không tính là "đang tải" — chúng không tự xong được,
 * người dùng phải bấm thử lại; phía gọi kiểm tra pendingCount() sau khi
 * chờ để báo rõ thay vì nộp thiếu ảnh. */
export function waitForIdle(getPending, { timeoutMs = 120000, stepMs = 250 } = {}) {
  return new Promise(ok => {
    const t0 = Date.now();
    const check = () => {
      let n;
      try { n = getPending(); } catch { return ok(true); }
      if (n === 0) return ok(true);
      if (Date.now() - t0 >= timeoutMs) return ok(false);
      setTimeout(check, stepMs);
    };
    check();
  });
}

/* ---------- Ảnh: giảm dung lượng, xoay, cắt (trình duyệt) ---------- */
const MAX_DIM = 1600, JPEG_Q = 0.82;
let T = k => k; // translator dùng chung cho lỗi ảnh; mountEssayBox đặt từ opts.t.
function loadImage(blob) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); ok(im); };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error(T('essay.img_unreadable'))); };
    im.src = url;
  });
}
function canvasBlob(cv, type = 'image/jpeg', q = JPEG_Q) {
  return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error(T('essay.img_process_fail'))), type, q));
}
/** Thu nhỏ ảnh về tối đa 1600 px cạnh dài, chuyển sang JPEG. */
export async function downscale(blob) {
  const im = await loadImage(blob);
  const s = Math.min(1, MAX_DIM / Math.max(im.naturalWidth, im.naturalHeight));
  if (s >= 1) return blob; // ảnh đã nhỏ: giữ nguyên bytes (PNG vẫn là PNG, tên file mới khớp định dạng máy chủ kiểm tra)
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(im.naturalWidth * s)); cv.height = Math.max(1, Math.round(im.naturalHeight * s));
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(im, 0, 0, cv.width, cv.height);
  return canvasBlob(cv);
}
/** Xoay ảnh 90° (dir=1 phải, -1 trái). */
export async function rotateBlob(blob, dir = 1) {
  const im = await loadImage(blob), cv = document.createElement('canvas');
  cv.width = im.naturalHeight; cv.height = im.naturalWidth;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.translate(cv.width / 2, cv.height / 2); cx.rotate(dir * Math.PI / 2);
  cx.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
  return canvasBlob(cv);
}
/** Cắt ảnh theo khung (tọa độ ảnh gốc). */
export async function cropBlob(blob, r) {
  const im = await loadImage(blob), cv = document.createElement('canvas');
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
  cv.width = Math.max(1, Math.min(im.naturalWidth - x, Math.round(r.w)));
  cv.height = Math.max(1, Math.min(im.naturalHeight - y, Math.round(r.h)));
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(im, x, y, cv.width, cv.height, 0, 0, cv.width, cv.height);
  return canvasBlob(cv);
}

/* ---------- Hàng đợi ảnh chờ mạng (IndexedDB) ----------
 * Ảnh đã chọn nhưng chưa tải lên được (mất mạng) thì giữ blob trên máy,
 * tự tải lại khi có mạng. Mục quá 24 giờ thì dọn. */
const IDB_NAME = 'edumax-essay', IDB_STORE = 'photos';
function idb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(IDB_STORE)) r.result.createObjectStore(IDB_STORE, { keyPath: 'lid' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function idbPut(v) {
  const db = await idb();
  return new Promise((ok, no) => { const t = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(v); t.onsuccess = () => { db.close(); ok(); }; t.onerror = () => { db.close(); no(t.error); }; });
}
async function idbDel(lid) {
  const db = await idb();
  return new Promise((ok) => { const t = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).delete(lid); t.onsuccess = () => { db.close(); ok(); }; t.onerror = () => { db.close(); ok(); }; });
}
async function idbAll() {
  const db = await idb();
  return new Promise((ok, no) => { const t = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).getAll(); t.onsuccess = () => { db.close(); ok(t.result || []); }; t.onerror = () => { db.close(); no(t.error); }; });
}
export async function prunePhotoQueue() {
  try { for (const v of await idbAll()) if (Date.now() - (v.at || 0) > 864e5) await idbDel(v.lid); } catch { /* không chặn làm bài */ }
}

const lid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const escA = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MARKER = id => `![ảnh bài làm](/file/${id})`;

/* ---------- Ô làm bài tự luận ----------
 * opts: { subject (tên môn hoặc null → hiện ô chọn môn), mode: 'inline' |
 *   'array', images (mảng id ban đầu, chỉ mode 'array'), maxPhotos (mặc
 *   định 6), uploadFn (kind, file) → {id}, renderFn (text) → HTML an toàn
 *   (rich()), t (khóa i18n) → chuỗi, toast (msg, bad), onText (text),
 *   onImages (ids, chỉ mode 'array'), deadline () → ms (phòng thi, để đếm
 *   ảnh đã chọn trước giờ cho +2 phút; không có thì mọi ảnh đang chờ đều tính).
 * Trả { pendingCount, setLocked, destroy }. */
export function mountEssayBox(el, opts) {
  const ta = el.querySelector('textarea');
  const ui = el.querySelector('.essay-ui');
  const t = opts.t || (k => k);
  if (opts.t) T = opts.t; // lỗi ảnh ở module-level dùng chung T.
  const maxPhotos = opts.maxPhotos || 6;
  const mode = opts.mode || 'inline';
  let kb = opts.subject ? subjectFor(opts.subject) : 'general';
  let photos = []; // {lid, fileId, url, state:'ready'|'uploading'|'queued'|'error', at, blob?}
  let locked = false, dead = false;
  const scope = el.dataset.scope || lid();
  const attemptId = el.dataset.attempt || '';
  const qid = el.dataset.qid || '';
  if (mode === 'array') for (const id of (opts.images || [])) photos.push({ lid: lid(), fileId: id, url: '/file/' + id, state: 'ready', at: Date.now() });

  const pendingCount = () => photos.filter(p => (p.state === 'uploading' || p.state === 'queued' || p.state === 'error') && (!opts.deadline || p.at <= opts.deadline())).length;
  const emitText = () => opts.onText && opts.onText(ta.value);
  const emitImages = () => { if (mode === 'array' && opts.onImages) opts.onImages(photos.filter(p => p.fileId).map(p => p.fileId)); };

  /* --- Xem trước --- */
  let pvTimer = null;
  const preview = () => {
    const pv = ui.querySelector('.essay-prev');
    if (!pv) return;
    pv.innerHTML = '';
    if (!ta.value.trim()) { pv.textContent = t('essay.preview_empty'); return; }
    try { pv.innerHTML = String(opts.renderFn(ta.value)); } catch { pv.textContent = ta.value; }
  };
  const schedulePreview = () => { clearTimeout(pvTimer); pvTimer = setTimeout(preview, 250); };

  /* --- Gợi ý Hóa --- */
  const sugEl = () => ui.querySelector('.chem-sug');
  const checkChem = () => {
    const s = sugEl(); if (!s) return;
    if (kb !== 'chem') { s.hidden = true; return; }
    const r = chemSuggest(ta.value, ta.selectionStart);
    if (!r) { s.hidden = true; return; }
    s.hidden = false;
    s.querySelector('b').textContent = r.to;
    s.querySelector('button').onclick = () => {
      const v = ta.value; ta.value = v.slice(0, r.start) + r.to + v.slice(r.end);
      ta.selectionStart = ta.selectionEnd = r.start + r.to.length;
      s.hidden = true; ta.focus(); emitText(); schedulePreview();
    };
  };

  /* --- Chèn đoạn công thức --- */
  const insertSnippet = sn => {
    const r = insertAt(ta.value, ta.selectionStart, ta.selectionEnd, sn);
    ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start;
    ta.focus(); emitText(); schedulePreview(); checkChem();
  };
  const applyBtn = b => {
    const ins = b.ins;
    if (typeof ins === 'string') { insertSnippet(ins); return; }
    if (ins.fn === 'sub') {
      const { selectionStart: s0, selectionEnd: s1 } = ta;
      if (s1 > s0) { const r = insertAt(ta.value, s0, s1, toSub(ta.value.slice(s0, s1))); ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start; }
      else insertSnippet('₂');
      ta.focus(); emitText(); schedulePreview(); return;
    }
    if (ins.fn === 'code') { insertSnippet('```python\n|\n```'); return; }
    if (ins.fn === 'punnett') { insertSnippet(PUNNETT); return; }
  };

  /* --- Ảnh --- */
  const drawStrip = () => {
    const st = ui.querySelector('.ph-strip'); if (!st) return;
    st.innerHTML = '';
    photos.forEach((p, i) => {
      const d = document.createElement('div');
      d.className = 'ph' + (p.state === 'ready' ? '' : ' ph-' + p.state);
      d.innerHTML = `<img src="${escA(p.url)}" alt="${escA(t('essay.photo_alt'))}"><span class="ph-st">${p.state === 'ready' ? '' : p.state === 'uploading' ? escA(t('essay.photo_uploading')) : p.state === 'queued' ? escA(t('essay.photo_queued')) : escA(t('essay.photo_error'))}</span>
        <span class="ph-btns"><button type="button" data-ph="up" ${i === 0 || locked ? 'disabled' : ''} aria-label="${escA(t('essay.photo_up'))}">↑</button><button type="button" data-ph="down" ${i === photos.length - 1 || locked ? 'disabled' : ''} aria-label="${escA(t('essay.photo_down'))}">↓</button><button type="button" data-ph="rot" ${locked ? 'disabled' : ''} aria-label="${escA(t('essay.photo_rotate'))}">↻</button><button type="button" data-ph="crop" ${locked ? 'disabled' : ''} aria-label="${escA(t('essay.photo_crop'))}">✂</button><button type="button" data-ph="del" ${locked ? 'disabled' : ''} aria-label="${escA(t('essay.photo_del'))}">✕</button>${['error', 'queued'].includes(p.state) ? `<button type="button" data-ph="retry">${escA(t('essay.photo_retry'))}</button>` : ''}</span>`;
      d.querySelectorAll('[data-ph]').forEach(btn => btn.addEventListener('click', ev => { ev.preventDefault(); photoAction(p, btn.dataset.ph); }));
      st.appendChild(d);
    });
  };
  const insertMarker = p => {
    if (mode !== 'inline' || !p.fileId) return;
    const at = ta.selectionStart;
    const r = insertAt(ta.value, at, at, '\n' + MARKER(p.fileId) + '\n');
    ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start;
    emitText(); schedulePreview();
  };
  const removeMarker = p => {
    if (mode !== 'inline' || !p.fileId) return;
    const re = new RegExp('!\\[[^\\]\\n]*\\]\\(\\/file\\/' + p.fileId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\)\\n?', 'g');
    ta.value = ta.value.replace(re, '');
    emitText(); schedulePreview();
  };
  const moveMarker = (p, dir) => {
    if (mode !== 'inline' || !p.fileId) return;
    const re = /!\[[^\]\n]*\]\(\/file\/([\w-]+)\)\n?/g;
    const ms = [...ta.value.matchAll(re)];
    const idx = ms.findIndex(m => m[1] === p.fileId);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= ms.length) return;
    const a = ms[idx], b = ms[j];
    const spans = ms.map(m => ({ s: m.index, e: m.index + m[0].length, txt: m[0] }));
    const lo = Math.min(idx, j), hi = Math.max(idx, j);
    ta.value = ta.value.slice(0, spans[lo].s) + spans[hi].txt + ta.value.slice(spans[lo].e, spans[hi].s) + spans[lo].txt + ta.value.slice(spans[hi].e);
    emitText(); schedulePreview();
  };
  const tryUpload = async p => {
    if (p.state === 'ready' || !p.blob) return;
    p.state = 'uploading'; drawStrip();
    try {
      /* Tên file phải khớp đúng định dạng bytes thật (máy chủ kiểm tra magic):
       * ảnh nhỏ giữ nguyên (PNG/WebP/GIF), ảnh lớn/vẽ/cắt/xoay đã đổi sang JPEG. */
      const ext = p.blob.type === 'image/png' ? '.png' : p.blob.type === 'image/webp' ? '.webp' : p.blob.type === 'image/gif' ? '.gif' : '.jpg';
      const f = new File([p.blob], (p.name || 'anh-bai-lam').replace(/\.[^.]+$/, '') + ext, { type: p.blob.type || 'image/jpeg' });
      const r = await opts.uploadFn('img', f);
      p.fileId = r.id; p.blob = null; p.state = 'ready';
      await idbDel(p.lid).catch(() => {});
      if (mode === 'inline') insertMarker(p); else emitImages();
    } catch (e) {
      p.state = 'error';
      /* Mất mạng (fetch bị từ chối, hoặc upload() báo 'mất mạng') thì xếp hàng
       * + lưu IndexedDB để thử lại khi có mạng; lỗi khác (sai định dạng, quá
       * lớn…) mới báo cứng vì thử lại cũng không được. */
      const net = e instanceof TypeError || /mất mạng|Failed to fetch|NetworkError|network|offline/i.test(e?.message || '');
      if (net) { p.state = 'queued'; await idbPut({ lid: p.lid, attemptId, qid, blob: p.blob, name: p.name, at: p.at }).catch(() => {}); }
      else if (opts.toast) opts.toast(e.message || t('essay.photo_failed'), true);
    }
    drawStrip();
  };
  const addFiles = async files => {
    if (locked) return;
    const list = [...files].filter(f => /^image\//.test(f.type));
    if (list.length < files.length && opts.toast) opts.toast(t('essay.only_images'), true);
    for (const f of list) {
      if (photos.length >= maxPhotos) { if (opts.toast) opts.toast(t('essay.max_photos', { n: maxPhotos }), true); break; }
      const p = { lid: lid(), fileId: null, url: '', state: 'uploading', at: Date.now(), blob: null, name: f.name };
      try { p.blob = await downscale(f); p.url = URL.createObjectURL(p.blob); }
      catch (e) { if (opts.toast) opts.toast(e.message, true); continue; }
      photos.push(p); drawStrip(); tryUpload(p);
    }
  };
  const photoAction = async (p, act) => {
    if (act === 'del') {
      photos = photos.filter(x => x !== p);
      if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
      await idbDel(p.lid).catch(() => {});
      removeMarker(p); emitImages(); drawStrip(); return;
    }
    if (act === 'retry') { p.state = 'uploading'; drawStrip(); tryUpload(p); return; }
    if (act === 'up' || act === 'down') {
      const i = photos.indexOf(p), j = i + (act === 'up' ? -1 : 1);
      if (j < 0 || j >= photos.length) return;
      [photos[i], photos[j]] = [photos[j], photos[i]];
      if (mode === 'inline') moveMarker(p, act === 'up' ? -1 : 1);
      else emitImages();
      drawStrip(); return;
    }
    if (act === 'rot') {
      if (!p.blob) { // ảnh đã tải lên: tải lại blob từ máy chủ rồi xoay, tải lên bản mới
        try { p.blob = await (await fetch(p.url)).blob(); } catch { if (opts.toast) opts.toast(t('essay.photo_failed'), true); return; }
      }
      try {
        const nb = await rotateBlob(p.blob, 1);
        const oldId = p.fileId;
        p.blob = nb; p.url = URL.createObjectURL(nb); p.fileId = null; p.state = 'uploading';
        if (oldId && mode === 'inline') { p.fileId = oldId; removeMarker(p); p.fileId = null; }
        drawStrip(); tryUpload(p);
      } catch (e) { if (opts.toast) opts.toast(e.message, true); }
      return;
    }
    if (act === 'crop') { openCrop(p); return; }
  };

  /* --- Khôi phục ảnh chờ mạng của lần làm này --- */
  const restoreQueued = async () => {
    try {
      const all = await idbAll();
      for (const v of all) {
        if (v.attemptId !== attemptId || v.qid !== qid) continue;
        const p = { lid: v.lid, fileId: null, url: URL.createObjectURL(v.blob), state: 'queued', at: v.at, blob: v.blob, name: v.name };
        photos.push(p);
      }
      if (photos.length) { drawStrip(); for (const p of photos.filter(x => x.state === 'queued')) tryUpload(p); }
    } catch { /* không chặn làm bài */ }
  };

  /* --- Vẽ hình --- */
  const openDraw = () => {
    if (locked) return;
    const d = document.createElement('dialog'); d.className = 'essay-dlg';
    d.innerHTML = `<form method="dialog"><header><h2>${escA(t('essay.draw_title'))}</h2><button type="button" class="ic" data-x aria-label="${escA(t('essay.close'))}">✕</button></header>
      <div class="bd"><div class="draw-tools" role="toolbar" aria-label="${escA(t('essay.draw_title'))}">
        <button type="button" data-tool="pen" class="on">${escA(t('essay.draw_pen'))}</button><button type="button" data-tool="line">${escA(t('essay.draw_line'))}</button><button type="button" data-tool="circle">${escA(t('essay.draw_circle'))}</button><button type="button" data-tool="axes">${escA(t('essay.draw_axes'))}</button>
        <button type="button" data-act="undo">${escA(t('essay.draw_undo'))}</button><button type="button" data-act="clear">${escA(t('essay.draw_clear'))}</button></div>
      <canvas width="900" height="520" style="width:100%;background:#fff;border:1px solid var(--line);border-radius:10px;touch-action:none"></canvas>
      <p class="mut sm">${escA(t('essay.draw_hint'))}</p></div>
      <footer><button type="button" class="btn" data-x>${escA(t('essay.cancel'))}</button><button type="button" class="btn pri" data-save>${escA(t('essay.draw_save'))}</button></footer></form>`;
    document.body.append(d); d.showModal();
    const cv = d.querySelector('canvas'), cx = cv.getContext('2d');
    let tool = 'pen', strokes = [], cur = null;
    const redraw = () => {
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.lineWidth = 2.5; cx.strokeStyle = '#1a3a6b'; cx.fillStyle = '#1a3a6b'; cx.lineCap = 'round'; cx.lineJoin = 'round';
      for (const s of strokes) {
        cx.beginPath();
        if (s.tool === 'pen') { s.pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.stroke(); }
        else if (s.tool === 'line') { cx.moveTo(s.a[0], s.a[1]); cx.lineTo(s.b[0], s.b[1]); cx.stroke(); }
        else if (s.tool === 'circle') { cx.ellipse((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, Math.abs(s.b[0] - s.a[0]) / 2, Math.abs(s.b[1] - s.a[1]) / 2, 0, 0, Math.PI * 2); cx.stroke(); }
        else if (s.tool === 'axes') {
          const [x, y] = s.a;
          cx.beginPath(); cx.moveTo(20, y); cx.lineTo(cv.width - 20, y); cx.moveTo(x, 20); cx.lineTo(x, cv.height - 20); cx.stroke();
          cx.beginPath(); cx.moveTo(cv.width - 20, y); cx.lineTo(cv.width - 34, y - 6); cx.moveTo(cv.width - 20, y); cx.lineTo(cv.width - 34, y + 6); cx.moveTo(x, 20); cx.lineTo(x - 6, 34); cx.moveTo(x, 20); cx.lineTo(x + 6, 34); cx.stroke();
          cx.font = '16px sans-serif'; cx.fillText('x', cv.width - 18, y - 8); cx.fillText('y', x + 8, 30); cx.fillText('O', x - 16, y + 16);
        }
      }
      if (cur) {
        cx.beginPath();
        if (cur.tool === 'pen') { cur.pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); }
        else if (cur.tool === 'line') { cx.moveTo(cur.a[0], cur.a[1]); cx.lineTo(cur.b[0], cur.b[1]); }
        else if (cur.tool === 'circle') { cx.ellipse((cur.a[0] + cur.b[0]) / 2, (cur.a[1] + cur.b[1]) / 2, Math.abs(cur.b[0] - cur.a[0]) / 2, Math.abs(cur.b[1] - cur.a[1]) / 2, 0, 0, Math.PI * 2); }
        cx.stroke();
      }
    };
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); const p = pos(e); cur = tool === 'pen' ? { tool, pts: [p] } : { tool, a: p, b: p }; redraw(); });
    cv.addEventListener('pointermove', e => { if (!cur) return; const p = pos(e); if (cur.tool === 'pen') cur.pts.push(p); else cur.b = p; redraw(); });
    cv.addEventListener('pointerup', () => { if (!cur) return; if (cur.tool === 'axes') cur.b = cur.a; strokes.push(cur); cur = null; redraw(); });
    d.addEventListener('click', e => {
      if (e.target.closest('[data-x]')) { d.close(); return; }
      const tb = e.target.closest('[data-tool]'); if (tb) { tool = tb.dataset.tool; d.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x === tb)); return; }
      const ab = e.target.closest('[data-act]'); if (ab) { if (ab.dataset.act === 'undo') strokes.pop(); else strokes = []; redraw(); return; }
      if (e.target.closest('[data-save]')) {
        if (!strokes.length) { d.close(); return; }
        cv.toBlob(async b => { if (b) await addFiles([new File([b], 'hinh-ve.jpg', { type: 'image/jpeg' })]); d.close(); }, 'image/jpeg', 0.9);
      }
    });
    d.addEventListener('close', () => d.remove());
    redraw();
  };

  /* --- Cắt ảnh --- */
  const openCrop = async p => {
    if (!p.blob) {
      try { p.blob = await (await fetch(p.url)).blob(); } catch { if (opts.toast) opts.toast(t('essay.photo_failed'), true); return; }
    }
    let blob = p.blob, rect = null;
    const d = document.createElement('dialog'); d.className = 'essay-dlg';
    d.innerHTML = `<form method="dialog"><header><h2>${escA(t('essay.crop_title'))}</h2><button type="button" class="ic" data-x aria-label="${escA(t('essay.close'))}">✕</button></header>
      <div class="bd"><canvas style="width:100%;background:#fff;border:1px solid var(--line);border-radius:10px;touch-action:none"></canvas>
      <p class="mut sm">${escA(t('essay.crop_hint'))}</p></div>
      <footer><button type="button" class="btn" data-rot>↻ ${escA(t('essay.photo_rotate'))}</button><span class="grow"></span><button type="button" class="btn" data-x>${escA(t('essay.cancel'))}</button><button type="button" class="btn pri" data-save>${escA(t('essay.crop_apply'))}</button></footer></form>`;
    document.body.append(d); d.showModal();
    const cv = d.querySelector('canvas'), cx = cv.getContext('2d');
    const draw = async () => {
      const im = await loadImage(blob);
      cv.width = Math.min(900, im.naturalWidth); cv.height = Math.round(cv.width * im.naturalHeight / im.naturalWidth);
      cx.drawImage(im, 0, 0, cv.width, cv.height);
      if (rect) { cx.strokeStyle = '#e4572e'; cx.lineWidth = 2; cx.setLineDash([6, 4]); cx.strokeRect(rect.x, rect.y, rect.w, rect.h); cx.setLineDash([]); }
    };
    await draw();
    let start = null;
    cv.addEventListener('pointerdown', e => { const r = cv.getBoundingClientRect(); start = [(e.clientX - r.left), (e.clientY - r.top)]; rect = { x: start[0], y: start[1], w: 0, h: 0 }; });
    cv.addEventListener('pointermove', e => { if (!start) return; const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; rect = { x: Math.min(start[0], x), y: Math.min(start[1], y), w: Math.abs(x - start[0]), h: Math.abs(y - start[1]) }; draw(); });
    cv.addEventListener('pointerup', () => { start = null; });
    d.addEventListener('click', async e => {
      if (e.target.closest('[data-x]')) { d.close(); return; }
      if (e.target.closest('[data-rot]')) { blob = await rotateBlob(blob, 1); rect = null; draw(); return; }
      if (e.target.closest('[data-save]')) {
        try {
          let nb = blob;
          if (rect && rect.w > 10 && rect.h > 10) {
            const im = await loadImage(blob), s = im.naturalWidth / cv.width;
            nb = await cropBlob(blob, { x: rect.x * s, y: rect.y * s, w: rect.w * s, h: rect.h * s });
          }
          const oldId = p.fileId;
          p.blob = nb; p.url = URL.createObjectURL(nb); p.fileId = null; p.state = 'uploading';
          if (oldId && mode === 'inline') { p.fileId = oldId; removeMarker(p); p.fileId = null; }
          d.close(); drawStrip(); tryUpload(p);
        } catch (err) { if (opts.toast) opts.toast(err.message, true); }
      }
    });
    d.addEventListener('close', () => d.remove());
  };

  /* --- Vẽ khung (chia ý a/b/c, thanh 7 nút hay dùng + Thêm, gõ nhanh có Hoàn tác) --- */
  const subParts = detectSubParts(opts.questionText || '');
  const subPartsHtml = subParts.length ? `<div class="row mb" style="gap:6px;flex-wrap:wrap"><span class="mut sm">Chèn nhanh ý:</span>${subParts.map(sp => `<button type="button" class="btn min" data-subpart="${escA(sp.key)}">Ý ${escA(sp.label)}</button>`).join('')}</div>` : '';
  const subjSel = opts.subject ? '' : `<label class="f" style="max-width:260px"><span>${escA(t('essay.kb_subject'))}</span><select data-subj>${KB_SUBJECTS.map(([k, kk]) => `<option value="${k}" ${k === kb ? 'selected' : ''}>${escA(t(kk))}</option>`).join('')}</select></label>`;
  ui.innerHTML = `
    ${subPartsHtml}
    <div class="essay-kb" role="toolbar" aria-label="${escA(t('essay.kb_label'))}">${subjSel}<div class="kb-row"></div></div>
    <div class="chem-sug" hidden><span>${escA(t('essay.chem_suggest'))} <b></b></span> <button type="button">${escA(t('essay.chem_apply'))}</button></div>
    <div class="quick-undo" hidden><span class="mut sm">Đã đổi nhanh công thức.</span> <button type="button" class="btn min" data-qundo>Hoàn tác</button></div>
    <div class="essay-prev" aria-live="polite"><span class="mut">${escA(t('essay.preview_empty'))}</span></div>
    <div class="ph-row"><button type="button" class="btn min" data-phbtn="cam">${escA(t('essay.photo_cam'))}</button><button type="button" class="btn min" data-phbtn="lib">${escA(t('essay.photo_lib'))}</button><button type="button" class="btn min" data-phbtn="draw">${escA(t('essay.draw_title'))}</button><span class="mut sm grow">${escA(t('essay.photo_note'))}</span></div>
    <div class="ph-strip"></div>
    <input type="file" accept="image/*" capture="environment" hidden data-cam><input type="file" accept="image/*" multiple hidden data-lib>`;
  let kbExpanded = false;
  const syncCodeStyle = () => { ta.classList.toggle('essay-code', kb === 'cs'); };
  syncCodeStyle();
  const drawKb = () => {
    const row = ui.querySelector('.kb-row'); row.innerHTML = '';
    const list = KEYBOARDS[kb] || KEYBOARDS.general;
    const shown = kbExpanded ? list : list.slice(0, 7);
    for (const b of shown) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'kb';
      btn.textContent = b.k ? t(b.k) : (b.label ?? '');
      btn.addEventListener('click', ev => { ev.preventDefault(); if (locked) return; applyBtn(b); });
      row.appendChild(btn);
    }
    if (list.length > 7) {
      const more = document.createElement('button');
      more.type = 'button'; more.className = 'kb kb-more';
      more.textContent = kbExpanded ? 'Thu gọn ▴' : `Thêm (${list.length - 7}) ▾`;
      more.addEventListener('click', ev => { ev.preventDefault(); kbExpanded = !kbExpanded; drawKb(); });
      row.appendChild(more);
    }
  };
  drawKb();
  ui.querySelectorAll('[data-subpart]').forEach(btn => btn.addEventListener('click', ev => {
    ev.preventDefault(); if (locked) return;
    const tagStr = `${btn.dataset.subpart}) `;
    if (!ta.value.includes(tagStr)) {
      const pre = ta.value && !ta.value.endsWith('\n') ? '\n' : '';
      const r = insertAt(ta.value, ta.value.length, ta.value.length, pre + tagStr + '|');
      ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start;
    } else {
      const idx = ta.value.indexOf(tagStr) + tagStr.length;
      ta.selectionStart = ta.selectionEnd = idx;
    }
    ta.focus(); emitText(); schedulePreview();
  }));
  const subj = ui.querySelector('[data-subj]');
  if (subj) subj.addEventListener('change', () => { kb = subj.value; kbExpanded = false; syncCodeStyle(); drawKb(); checkChem(); });
  const cam = ui.querySelector('[data-cam]'), lib = ui.querySelector('[data-lib]');
  ui.querySelector('[data-phbtn="cam"]').addEventListener('click', () => { if (!locked) cam.click(); });
  ui.querySelector('[data-phbtn="lib"]').addEventListener('click', () => { if (!locked) lib.click(); });
  ui.querySelector('[data-phbtn="draw"]').addEventListener('click', openDraw);
  cam.addEventListener('change', () => { addFiles(cam.files); cam.value = ''; });
  lib.addEventListener('change', () => { addFiles(lib.files); lib.value = ''; });

  /* --- Gõ chữ: bảo vệ IME tiếng Việt (Telex/VNI), gõ nhanh có Hoàn tác, Tab & tự thụt dòng --- */
  let composing = false, lastQuick = null;
  const quEl = ui.querySelector('.quick-undo');
  const quBtn = ui.querySelector('[data-qundo]');
  if (quBtn) quBtn.addEventListener('click', () => {
    if (!lastQuick) return;
    ta.value = lastQuick.prevText; ta.selectionStart = ta.selectionEnd = lastQuick.prevPos;
    lastQuick = null; if (quEl) quEl.hidden = true;
    ta.focus(); emitText(); schedulePreview();
  });
  ta.addEventListener('compositionstart', () => { composing = true; });
  ta.addEventListener('compositionend', () => { composing = false; });
  ta.addEventListener('input', () => {
    if (!composing && !locked) {
      const pos = ta.selectionStart;
      const qr = quickShortcut(ta.value, pos, kb);
      if (qr) {
        lastQuick = { prevText: ta.value, prevPos: pos };
        ta.value = ta.value.slice(0, qr.start) + qr.to + ta.value.slice(qr.end);
        const np = qr.start + qr.to.length + 1;
        ta.selectionStart = ta.selectionEnd = np;
        if (quEl) quEl.hidden = false;
      }
    }
    emitText(); schedulePreview(); checkChem();
  });
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab' && (kb === 'cs' || ((ta.value.slice(0, ta.selectionStart).match(/```/g) || []).length % 2 === 1))) {
      e.preventDefault();
      const r = insertAt(ta.value, ta.selectionStart, ta.selectionEnd, '  ');
      ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start;
      emitText(); schedulePreview();
    } else if (e.key === 'Enter' && kb === 'cs' && !composing) {
      const v = ta.value, s = ta.selectionStart;
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const curLine = v.slice(lineStart, s);
      const indent = (/^\s*/.exec(curLine)?.[0] || '') + (/[:{]\s*$/.test(curLine) ? '  ' : '');
      if (indent) {
        e.preventDefault();
        const r = insertAt(v, s, ta.selectionEnd, '\n' + indent);
        ta.value = r.text; ta.selectionStart = ta.selectionEnd = r.start;
        emitText(); schedulePreview();
      }
    }
  });
  const onOnline = () => { for (const p of photos.filter(x => x.state === 'queued' || x.state === 'error')) tryUpload(p); };
  addEventListener('online', onOnline);

  preview(); drawStrip(); restoreQueued(); prunePhotoQueue();
  return {
    pendingCount,
    /* R-023: số ảnh đang tải lên dở (chỉ state 'uploading') + chờ chúng xong.
     * pendingCount() còn đếm cả ảnh lỗi/chờ mạng — những ảnh đó không tự
     * xong nên submit() chờ riêng uploading rồi kiểm tra lại pendingCount. */
    pendingUploading: () => photos.filter(p => p.state === 'uploading').length,
    waitUploads: (timeoutMs = 120000) => waitForIdle(() => photos.filter(p => p.state === 'uploading').length, { timeoutMs }),
    /* Khóa khi hết giờ (trong 2 phút tải ảnh): không gõ/chèn/xoay/cắt/xóa/thêm
     * ảnh mới — NHƯNG nút thử tải lại vẫn bấm được, vì đó chính là việc 2 phút
     * này dành cho. drawStrip() cũng tôn trọng locked khi vẽ lại. */
    setLocked: v => {
      locked = v;
      ta.readOnly = v;
      ui.querySelectorAll('button, select, input').forEach(x => { x.disabled = v; });
      if (v) ui.querySelectorAll('button[data-ph=retry]').forEach(x => { x.disabled = false; });
    },
    destroy: () => { dead = true; removeEventListener('online', onOnline); clearTimeout(pvTimer); },
  };
}
