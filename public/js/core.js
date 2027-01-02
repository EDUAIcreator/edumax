import { t, tStr, fmtNum, fmtDate, fmtTime, errText } from './i18n.js'; // song ngữ: t() trong html``; tStr() cho chuỗi thường; fmt* cho ngày/giờ/số theo ngôn ngữ
import { saveNext } from './redirect.js'; // Đợt 1 mục 4: mất phiên giữa chừng (401) thì lưu đích rồi mới về Đăng nhập.
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const val = v => v === null || v === undefined || v === false ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Raw ? v.s : v && v.__edumax_raw === true ? v.s : esc(v); // __edumax_raw: kết quả t() (i18n.js) — đã escape biến một lần, không escape lại
/** Mẫu HTML tự thoát ký tự; chỉ kết quả của html`` hoặc raw() được giữ nguyên. */
export const html = (p, ...v) => new Raw(p.reduce((a, s, i) => a + s + (i < v.length ? (typeof v[i] === 'boolean' && s.endsWith('="') ? v[i] : val(v[i])) : ''), ''));
export const put = (el, h) => { el.innerHTML = val(h); return el; };
export const st = { me: null };
/* --- Bảng đường dẫn dùng chung (sửa iPhone 27/12, R-024): mọi link MỚI hoặc
 * link chạm tới trong lần sửa này đi qua PATHS + link() thay vì viết tay
 * từng hash — tránh gõ sai đường dẫn rồi rơi vào trang "Không tìm thấy".
 * Phạm vi: chỉ các link sửa lần này (trang lỗi, redirect, banner GV, thanh
 * dưới điện thoại); phần còn lại của app vẫn dùng hash viết tay, chưa refactor. */
export const PATHS = { home: '/', today: '/hom-nay', classes: '/lop-hoc', klass: id => '/lop-hoc/' + id, users: '/nguoi-dung', review: '/duyet-de' };
export const link = p => '#' + p;
export async function api(name, d = {}, opts = {}) {
  const hdrs = { 'X-EduMax': '1', 'Content-Type': 'application/json' };
  if (opts?.idempotencyKey) hdrs['X-Idempotency-Key'] = String(opts.idempotencyKey);
  let r; try { r = await fetch('/api/' + name, { method: 'POST', headers: hdrs, body: JSON.stringify(d) }); } catch { const e = new Error('Không kết nối được máy chủ. Hãy kiểm tra mạng.'); e.net = true; /* --- Song ngữ (phần a): mã lỗi để giao diện dịch. --- */ e.errCode = 'common_no_network'; throw e; }
  const j = await r.json().catch(() => ({})); if (!r.ok) { const msg = r.status === 409 ? (j.error || 'Nội dung vừa được người khác đổi. Hãy tải lại để xem bản mới trước khi lưu.') : (j.error || 'Có lỗi xảy ra.'); const e = new Error(msg); e.status = r.status; e.errCode = j.code || null; e.vars = j.vars || {}; if (r.status === 401 && st.me && name !== 'login') { st.me = null; saveNext(location.hash); location.hash = '#/dang-nhap'; } throw e; }
  if (name === 'logout') {
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('edumax-my-exam') || k.startsWith('edumax-slip-') || k.startsWith('edumax-thi-') || k.startsWith('edumax-exam-')) localStorage.removeItem(k);
      }
      sessionStorage.clear();
    } catch { }
    dispatchEvent(new Event('edumax-logout'));
  }
  return j;
}
export async function upload(kind, file) { const r = await fetch(`/api/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'X-EduMax': '1' }, body: file }).catch(() => { throw new Error(tStr('core.upload_failed')); }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || tStr('core.upload_failed_short')); return j; }
export function toast(m, bad) {
  const box = $('#toasts');
  if (!box) return;
  const msg = String(m ?? '');
  const isBad = !!bad;
  const dup = [...box.children].find(el => el.dataset.msg === msg && el.dataset.bad === String(isBad));
  if (dup) {
    const cnt = (Number(dup.dataset.cnt) || 1) + 1;
    dup.dataset.cnt = String(cnt);
    dup.textContent = `${msg} (×${cnt})`;
    clearTimeout(dup._tm);
    dup._tm = setTimeout(() => dup.remove(), isBad ? 7000 : 3200);
    return;
  }
  const e = document.createElement('div');
  e.className = 'toast' + (isBad ? ' bad' : '');
  e.dataset.msg = msg;
  e.dataset.bad = String(isBad);
  e.dataset.cnt = '1';
  e.textContent = msg;
  box.append(e);
  e._tm = setTimeout(() => e.remove(), isBad ? 7000 : 3200);
}
export const guard = async (f, btn) => {
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  try { return await f(); }
  catch (e) {
    const isRuntimeBug = e instanceof ReferenceError || e instanceof TypeError || e instanceof SyntaxError || e instanceof RangeError;
    if (isRuntimeBug) {
      const ref = 'CL-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      console.error(`[${ref}]`, e);
      toast(`Chưa lưu được, vui lòng thử lại (Mã lỗi: ${ref})`, true);
    } else {
      toast(errText(e), true);
      if (e?.constructor !== Error) console.error(e);
    }
  } finally { if (btn) btn.disabled = false; }
};
export const num = (n, d = 2) => fmtNum(n, d);
export const day = t => fmtDate(t);
export const dt = t => t ? fmtTime(t) + ' · ' + fmtDate(t) : '';
export const toLocal = t => t ? new Date(t + 7 * 36e5).toISOString().slice(0, 16) : '';
export const fromLocal = v => v ? Date.parse(v + ':00+07:00') : null;
/* --- Chờ chấm C: dur() thêm giờ (≥60 phút → "1 giờ 5 phút"), dùng chung với formatWork() phía máy chủ. --- */
export const dur = ms => { const s = Math.round(ms / 1000); if (s < 60) return tStr('core.seconds', { count: s }); const m = Math.floor(s / 60); if (m < 60) return tStr('core.minutes', { count: m }) + (s % 60 ? ' ' + tStr('core.seconds', { count: s % 60 }) : ''); const h = Math.floor(m / 60); return tStr('core.hours', { count: h }) + (m % 60 ? ' ' + tStr('core.minutes', { count: m % 60 }) : ''); };
export const size = n => n > 1048576 ? num(n / 1048576, 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
export const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const I = { home: 'M3 11l9-7 9 7v9H3zM9 20v-6h6v6', cls: 'M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5', folder: 'M3 6h7l2 2h9v11H3z', cal: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 1 0 0 18zM12 7v5l3 2', pen: 'M4 20l1-5L16 4l4 4L9 19z', book: 'M5 4h14v16H7a2 2 0 010-4h12', bank: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3', chat: 'M4 5h16v11H9l-5 4z', tag: 'M3 4h8l10 10-7 7L3 11zM7.5 8.5h.01', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', find: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L21 21', out: 'M10 4H4v16h6M9 12h12M17 8l4 4-4 4', sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19', moon: 'M20 14A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14z', plus: 'M12 5v14M5 12h14', dots: 'M12 4a1 1 0 100 2 1 1 0 000-2M12 11a1 1 0 100 2 1 1 0 000-2M12 18a1 1 0 100 2 1 1 0 000-2', x: 'M6 6l12 12M18 6L6 18', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-4 3-6 6.5-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 010 6M18 14.500c2.300.700 3.500 2.500 3.500 5.500', key: 'M8 19a5 5 0 100-10 5 5 0 000 10zM11.500 10.500L20 2M16 6l3 3', star: 'M12 3l2.800 5.800 6.200.900-4.500 4.400 1.100 6.300L12 17.400l-5.600 3 1.100-6.300L3 9.700l6.200-.900z', redo: 'M4 12a8 8 0 108-8H5M8 1L5 4l3 3', check: 'M4 12l5 5L20 6', menu: 'M4 6h16M4 12h16M4 18h16', img: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M15.500 9h.010', flag: 'M5 21V4h13l-3 4 3 4H5', user: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6', lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6z', eyeoff: 'M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24M1 1l22 22', code: 'M8 6L2 12l6 6M16 6l6 6-6 6', swords: 'M4.5 2.5l2 2L14 12l-2 2L4.5 4.5zM19.5 2.5l-2 2L10 12l2 2 7.5-7.5zM10.5 13.5l2 2-2.5 2.5-2-2zM13.5 13.5l-2 2 2.5 2.5 2-2z' , flame: 'M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z' };
export const ic = n => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n] || ''}"/></svg>`);
/* --- Công thức (phần 2): hiển thị KaTeX + mhchem.
 * - Công thức đúng hiện như thường; công thức dài được bọc .fx để cuộn riêng
 *   trong ô của nó (không vỡ trang, không cuộn ngang cả trang trên điện thoại).
 * - Công thức lỗi cú pháp: giáo viên/quản trị thấy huy hiệu đỏ ghi rõ lỗi gì
 *   (kèm mã nguồn trong title); học sinh chỉ thấy dòng chữ thay thế, không
 *   bao giờ thấy công thức vỡ hay mã LaTeX thô.
 * - mhchem (phần mở rộng của KaTeX, vendored) cho \\ce{...}; nếu chưa nạp
 *   được thì công thức \\ce không bị kết luận lỗi. --- */
let MHCHEM = null;
export function mhchemOk() {
  if (MHCHEM === null) {
    try { MHCHEM = typeof window !== 'undefined' && !!window.katex && (katex.renderToString('\\ce{H2O}', { throwOnError: true }), true); } catch { MHCHEM = false; }
  }
  return MHCHEM;
}
const katexErr = e => String(e?.message || e).replace(/^KaTeX parse error:\s*/, '');
const katexOpts = disp => ({ displayMode: disp, throwOnError: true, trust: false, maxExpand: 200 });
/** Liệt kê công thức lỗi trong một đoạn chữ: [{src, err}]. */
export function formulaBad(s) {
  const out = [];
  if (typeof window === 'undefined' || !window.katex) return out;
  for (const p of String(s ?? '').split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/)) {
    const m = /^(\$\$?)([\s\S]+)\1$/.exec(p); if (!m) continue;
    if (/\\ce\s*\{/.test(m[2]) && !mhchemOk()) continue; // mhchem chưa nạp: không kết luận lỗi
    try { katex.renderToString(m[2], katexOpts(m[1] === '$$')); }
    catch (e) { out.push({ src: m[2], err: katexErr(e) }); }
  }
  return out;
}
/** Văn bản có $LaTeX$, `mã` và khối \`\`\`; mọi phần khác được thoát ký tự.
 * Ảnh bài làm `![chú thích](/file/<id>)` (Công thức phần 3) vẽ thành <img>;
 * chỉ chấp nhận đường dẫn /file/ nội bộ, mọi thứ khác hiện nguyên dạng chữ. */
export function rich(s, o = {}) {
  const teacher = o.teacher ?? (st.me?.role === 'teacher' || st.me?.role === 'admin');
  const renderInline = str => String(str ?? '').split(/(```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]+?\$\$|\$[^$\n]+\$|!\[[^\]\n]*\]\(\/file\/[\w-]+\))/).map(p => {
    if (p.startsWith('```') && p.length > 5) return `<pre>${esc(p.slice(3, -3).replace(/^\w*\n/, '').replace(/\n$/, ''))}</pre>`; if (/^`[^`]+`$/.test(p)) return `<code>${esc(p.slice(1, -1))}</code>`;
    if (p.startsWith('![')) { const im = /^!\[([^\]\n]*)\]\(\/file\/([\w-]+)\)$/.exec(p); return im ? `<img class="qimg" src="/file/${im[2]}" alt="${esc(im[1] || 'Ảnh bài làm')}" loading="lazy">` : esc(p); }
    const m = /^(\$\$?)([\s\S]+)\1$/.exec(p);
    if (m && window.katex) {
      try { return `<span class="fx${m[1] === '$$' ? ' fx-d' : ''}">${katex.renderToString(m[2], katexOpts(m[1] === '$$'))}</span>`; }
      catch (e) {
        if (teacher) return `<span class="fx-bad" role="alert" title="${esc(m[2])}">${esc(tStr('formula.bad_badge') || 'Công thức lỗi:')} ${esc(katexErr(e))}</span>`;
        return `<span class="fx-miss" title="${esc(m[2])}">${esc(tStr('formula.bad_hidden') || '[công thức đang được sửa]')}</span>`;
      }
    }
    return esc(p);
  }).join('');
  /* Hỗ trợ bảng Markdown (| a | b |\n| --- | --- |\n| c | d |) từ Word/soạn đề */
  const text = String(s ?? '');
  if (/^\|.+\|\s*\n\|\s*---/m.test(text)) {
    const out = text.replace(/((?:^\|.+\|[ \t]*\n?){2,})/gm, blk => {
      const rows = blk.trim().split('\n').map(l => l.trim()).filter(Boolean);
      if (rows.length < 2 || !/^\|[\s:|-]+\|$/.test(rows[1])) return renderInline(blk);
      const cells = row => row.slice(1, -1).split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
      const th = cells(rows[0]).map(c => `<th>${renderInline(c)}</th>`).join('');
      const tb = rows.slice(2).map(r => `<tr>${cells(r).map(c => `<td>${renderInline(c)}</td>`).join('')}</tr>`).join('');
      return `<div class="tw" style="margin:8px 0"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`;
    });
    // Render inline parts outside table HTML
    const parts = out.split(/(<div class="tw" style="margin:8px 0"><table>[\s\S]*?<\/table><\/div>)/);
    return raw(`<div class="q">${parts.map(p => p.startsWith('<div class="tw"') ? p : renderInline(p)).join('')}</div>`);
  }
  return raw(`<div class="q">${renderInline(text)}</div>`);
}
export const qimg = id => id ? html`<img class="qimg" src="/file/${id}" alt="${t('core.qimg_alt')}">` : '';
export function modal({ title, body, ok, okText = null, wide, acts = {}, danger, cancel = null, foot = true }) {
  if (okText === null) okText = tStr('common.save'); if (cancel === null) cancel = tStr('common.cancel');
  const d = document.createElement('dialog'); if (wide) d.className = 'w'; put(d, html`<form method="dialog" novalidate><header><h2>${title}</h2><button type="button" class="ic" data-x aria-label="${t('common.close')}">${ic('x')}</button></header><div class="bd">${body}</div>${foot && html`<footer><button type="button" class="btn" data-x>${cancel}</button>${ok && html`<button class="btn pri ${danger ? 'dan' : ''}">${okText}</button>`}</footer>`}</form>`);
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target.closest('[data-x]')) return d.close(); const a = e.target.closest('[data-a]'); if (a && acts[a.dataset.a]) guard(() => acts[a.dataset.a](a, e, d)); });
  $('form', d).addEventListener('submit', e => { e.preventDefault(); const okBtn = $('footer .pri', d); if (ok && !okBtn?.disabled) guard(async () => { if (await ok(Object.fromEntries(new FormData(e.target)), d) !== false) d.close(); }, okBtn); }); d.showModal(); $('.bd input,.bd textarea,.bd select', d)?.focus(); return d;
}
export const confirm = (title, text, okText, fn, danger = true) => modal({ title, body: html`<p>${text}</p>`, okText, danger, ok: fn });
export function menu(btn, items) {
  $('.menu')?.remove(); const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu'); items = items.filter(Boolean); put(m, items.map(([t, , c], i) => html`<button role="menuitem" data-i="${i}" class="${c || ''}">${t}</button>`)); document.body.append(m); const r = btn.getBoundingClientRect(); m.style.top = Math.max(8, r.bottom + m.offsetHeight + 6 > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4) + 'px'; m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  const end = f => { m.remove(); document.removeEventListener('pointerdown', o, true); removeEventListener('scroll', end0, true); if (f) btn.focus(); }, end0 = () => end(), o = e => { if (!m.contains(e.target)) end(); }; document.addEventListener('pointerdown', o, true); addEventListener('scroll', end0, true); m.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { end(); guard(() => items[b.dataset.i][1]()); } };
  m.onkeydown = e => { const a = $$('button', m), i = a.indexOf(document.activeElement); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); end(true); } if (e.key === 'ArrowDown') { e.preventDefault(); a[(i + 1) % a.length].focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); a[(i - 1 + a.length) % a.length].focus(); } }; $('button', m).focus();
}
export const copy = async (t, msg) => { try { await navigator.clipboard.writeText(t); } catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } toast(msg || tStr('core.copied')); };
export const empty = (t, p, b) => html`<div class="empty"><h3>${t}</h3><p>${p}</p>${b}</div>`;
export const head = (ti, p, acts, crumb) => html`<div class="hd">${crumb && html`<nav class="crumb" aria-label="${t('core.breadcrumb')}">${crumb.map(([n, h], i) => html`${i ? ' › ' : ''}${h ? html`<a href="${h}">${n}</a>` : n}`)}</nav>`}<div class="grow"><h1>${ti}</h1>${p && html`<p>${p}</p>`}</div>${acts && html`<div class="row">${acts}</div>`}</div>`;
export const opts = (list, v) => list.map(([k, t]) => html`<option value="${k}" ${String(k) === String(v ?? '') ? 'selected' : ''}>${t}</option>`);
/* Nhãn khối lớp theo ngôn ngữ. Label là getter — dịch lúc ĐỌC (sau khi từ
   điển đã tải) nên các chỗ dùng grades (opts, spread, map) không phải đổi.
   Đừng thay bằng mảng chuỗi tĩnh: lúc load module từ điển chưa có. */
export const grades = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => [g, '']);
grades.forEach(p => { const g = p[0]; Object.defineProperty(p, 1, { enumerable: true, get: () => tStr('core.grade', { grade: g }) }); });
/* Các map nhãn hiển thị: giá trị là getter để dịch lúc đọc (cùng lý do như
   grades). Khóa (open/soon/closed, mc/tf/...) là dữ liệu, KHÔNG dịch. */
export const STATE = { get open() { return [tStr('core.state_open'), 'ok']; }, get soon() { return [tStr('core.state_soon'), 'warn']; }, get closed() { return [tStr('core.state_closed'), '']; } };
export const REVEAL = { get after() { return tStr('core.reveal_after'); }, get closed() { return tStr('core.reveal_closed'); }, get never() { return tStr('core.reveal_never'); } }, MON = { get log() { return tStr('core.mon_log'); }, get full() { return tStr('core.mon_full'); }, get none() { return tStr('core.mon_none'); } };
export const tag = (t, c = '') => html`<span class="tag ${c}">${t}</span>`;
export const save = (name, text, type = 'text/csv') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
export const TYPE = { get mc() { return tStr('core.type_mc'); }, get tf() { return tStr('core.type_tf'); }, get short() { return tStr('core.type_short'); }, get essay() { return tStr('core.type_essay'); } };
export const PART = { get mc() { return tStr('core.part_mc'); }, get tf() { return tStr('core.part_tf'); }, get short() { return tStr('core.part_short'); }, get essay() { return tStr('core.part_essay'); } };
export const tabs = (list, cur) => html`<div class="tabs" role="tablist">${list.map(([k, t]) => html`<button role="tab" data-a="tab" data-k="${k}" aria-selected="${k === cur}">${t}</button>`)}</div>`;
export const seg = (list, cur, a = 'seg') => html`<div class="seg">${list.map(([k, t]) => html`<button type="button" data-a="${a}" data-k="${k}" aria-pressed="${String(k) === String(cur)}">${t}</button>`)}</div>`;
export const reload = () => dispatchEvent(new Event('edumax-reload'));
/* --- Chờ chấm (phần A): chế độ "Dịu mắt" — nền ấm, chữ giữ nguyên độ
 * tương phản. Lưu cùng chỗ với bảng màu/tối (localStorage 'edumax-theme'
 * + users.prefs qua API setPrefs); dataset.gentle để CSS đổi nền. --- */
export const gentleOn = () => { try { return !!JSON.parse(localStorage.getItem('edumax-theme') || '{}').gentle; } catch { return false; } };
export async function setGentle(on) {
  const local = () => { try { return JSON.parse(localStorage.getItem('edumax-theme')) || {}; } catch { return {}; } };
  const p = { theme: 0, dark: false, ...(st.me?.prefs || local()), gentle: !!on };
  document.documentElement.dataset.gentle = p.gentle ? 1 : 0;
  try { localStorage.setItem('edumax-theme', JSON.stringify(p)); } catch { }
  if (st.me) { st.me.prefs = p; try { await api('setPrefs', p); } catch { /* vẫn đổi giao diện, lưu sau */ } }
  return p.gentle;
}
export const onLeave = f => dispatchEvent(new CustomEvent('edumax-leave', { detail: f }));

/* ================= Trạng thái hoạt động — nhịp tim (phần 2) — bắt đầu ================
 * Trình duyệt báo hoạt động tối đa mỗi phút một lần, chỉ khi tab đang mở phía
 * trước VÀ có bấm/gõ/cuộn trong 2 phút qua. Đang làm bài thi hoặc đang xem
 * video trong học liệu thì vẫn tính (không cần bấm thêm). Máy chủ dùng giờ
 * của máy chủ và chỉ cộng 1 phút mỗi nhịp — không gửi số phút lên. Mở nhiều
 * tab hay nhiều máy cũng chỉ tính một lần (máy chủ chặn trùng trong 55 giây).
 * Mất mạng thì nhịp đó bỏ qua, không làm hỏng trang. */
let actLastInput = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { actLastInput = Date.now(); }, { passive: true });
addEventListener('scroll', () => { actLastInput = Date.now(); }, { passive: true, capture: true });
function actShouldPing() {
  if (document.hidden || !st.me || st.me.role !== 'student' || st.me.must) return false;
  if (location.hash.startsWith('#/lam-bai/')) return true; // đang làm bài thi
  if (document.querySelector('#main iframe')) return true; // đang xem video trong học liệu
  return Date.now() - actLastInput < 120e3;
}
function actTick() { if (actShouldPing()) api('activityPing', {}).catch(() => { }); }
setInterval(actTick, 60e3); setTimeout(actTick, 15e3);
/* ================= Trạng thái hoạt động — nhịp tim — hết ================= */
