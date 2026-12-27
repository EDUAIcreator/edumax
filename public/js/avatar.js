// Ảnh đại diện khung tròn — thành phần dùng chung + hộp thoại chọn ảnh.
// Dùng chung bộ 8 hình mẫu của Bảng vàng (public/js/golden.js), mở rộng thêm
// 4 hình chung (sách, bút, tên lửa, máy tính) và 6 hình giáo viên. Khung tròn
// làm bằng CSS; ảnh tải lên được cắt/thu nhỏ ở trình duyệt trước khi gửi
// (xem fileToSquares; phần 2 thay bước cắt tự động bằng khung cắt tương tác).
import { $, api, esc, html, modal, toast, st, confirm, reload, raw } from './core.js';
import { avatarSvg, AVATARS } from './golden.js';
import { t, tHtml, tStr } from './i18n.js';

/* --- 10 hình mới: 4 hình chung + 6 hình giáo viên (SVG tự vẽ, nền xem
 * server/avatar.mjs STOCK_BG — giữ hai nơi giống nhau). --- */
const NEW_AVATARS = [
  { key: 'sach', labelKey: 'avatar.stock.sach', bg: '#1D4E89', glyph: '<path d="M12 6C10 4.8 7 4.3 4 4.3v13.4c3 0 6 .5 8 1.8 2-1.3 5-1.8 8-1.8V4.3c-3 0-6 .5-8 1.7Z" fill="#fff"/><path d="M12 6v13.5" stroke="#1D4E89" stroke-width="1.3"/>' },
  { key: 'but', labelKey: 'avatar.stock.but', bg: '#7C3AED', glyph: '<path d="M4 20l1.2-4.2L16.6 4.4a2.05 2.05 0 0 1 2.9 2.9L8.1 18.7 4 20Z" fill="#fff"/><path d="M14.5 6.5l3 3" stroke="#7C3AED" stroke-width="1.3"/>' },
  { key: 'ten-lua', labelKey: 'avatar.stock.ten_lua', bg: '#DC2626', glyph: '<path d="M12 2.5c2.8 1.8 4.3 5 4.3 8.6l2.2 2.6-3 .6c-.7 1.8-1.9 3.3-3.5 4.2-1.6-.9-2.8-2.4-3.5-4.2l-3-.6 2.2-2.6c0-3.6 1.5-6.8 4.3-8.6Z" fill="#fff"/><circle cx="12" cy="9.5" r="1.8" fill="#DC2626"/><path d="M12 18.5c1 1.2 1.2 2.2.5 3.5-.9-1-1.2-2.3-.5-3.5Z" fill="#fff"/>' },
  { key: 'may-tinh', labelKey: 'avatar.stock.may_tinh', bg: '#0891B2', glyph: '<rect x="3" y="4.5" width="18" height="11" rx="1.5" fill="#fff"/><rect x="6" y="7.5" width="12" height="5" rx="1" fill="#0891B2"/><path d="M9.5 19.5h5M12 15.5v4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
  { key: 'bang', labelKey: 'avatar.stock.bang', bg: '#14532D', glyph: '<rect x="3" y="4" width="18" height="12" rx="1.5" fill="#fff"/><path d="M7 9.5h7M7 12.5h4" stroke="#14532D" stroke-width="1.4" stroke-linecap="round"/><path d="M8.5 20l1.5-4M15.5 20l-1.5-4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
  { key: 'thuoc', labelKey: 'avatar.stock.thuoc', bg: '#92400E', glyph: '<path d="M3.5 15.5L15.5 3.5l5 5L8.5 20.5l-5-5Z" fill="#fff"/><path d="M8 16l1.5 1.5M11 13l1.5 1.5M14 10l1.5 1.5" stroke="#92400E" stroke-width="1.3" stroke-linecap="round"/>' },
  { key: 'cup', labelKey: 'avatar.stock.cup', bg: '#A16207', glyph: '<path d="M7 3.5h10V9a5 5 0 0 1-10 0V3.5Z" fill="#fff"/><path d="M7 5H4.5v1.5a3 3 0 0 0 3 3.5M17 5h2.5v1.5a3 3 0 0 1-3 3.5" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M12 14v3.5M8.5 20.5h7M10 17.5h4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
  { key: 'den', labelKey: 'avatar.stock.den', bg: '#BE185D', glyph: '<path d="M9 3.5h6l2 5.5H7l2-5.5Z" fill="#fff"/><path d="M12 9v5M8.5 17.5h7M9.5 14h5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M12 17.5v3" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
  { key: 'kinh-lup', labelKey: 'avatar.stock.kinh_lup', bg: '#1E40AF', glyph: '<circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="10.5" cy="10.5" r="3" fill="#fff" opacity=".35"/><path d="M15.3 15.3L20.5 20.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>' },
  { key: 'mu-tot-nghiep', labelKey: 'avatar.stock.mu_tot_nghiep', bg: '#4C1D95', glyph: '<path d="M12 4L2.5 9 12 14l9.5-5L12 4Z" fill="#fff"/><path d="M6.5 11.5v4c0 1.6 2.5 3 5.5 3s5.5-1.4 5.5-3v-4" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M21.5 9.5v5" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>' },
];
export const STOCK_COMMON = [...AVATARS.map(a => a.key), 'sach', 'but', 'ten-lua', 'may-tinh'];
export const STOCK_TEACHER = ['bang', 'thuoc', 'cup', 'den', 'kinh-lup', 'mu-tot-nghiep'];
export const STOCK_ALL = [...STOCK_COMMON, ...STOCK_TEACHER];
/* Nhãn dịch lười: NEW_AVATARS/AVATARS chỉ lưu khóa ở cấp module (từ điển
 * chưa tải lúc import — gọi tStr() ở đây sẽ ra chuỗi rỗng + lỗi console).
 * Dịch khi mở hộp chọn ảnh, lúc đó từ điển đã sẵn sàng. */
const STOCK_LABEL = k => {
  const a = AVATARS.find(x => x.key === k);
  if (a) return a.label;
  const n = NEW_AVATARS.find(x => x.key === k);
  return n ? tStr(n.labelKey) : '';
};

/** SVG hình có sẵn (8 hình Bảng vàng dùng lại avatarSvg, 10 hình mới vẽ cùng kiểu). */
export function stockSvg(key, frameColor) {
  if (AVATARS.some(a => a.key === key)) return avatarSvg(key, frameColor);
  const a = NEW_AVATARS.find(x => x.key === key) || NEW_AVATARS[0];
  const ring = frameColor ? `<circle cx="12" cy="12" r="10.5" fill="none" stroke="${frameColor}" stroke-width="2.5"/>` : '';
  return raw(`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${a.bg}"/>${a.glyph}${ring}</svg>`);
}

/** Thành phần avatar dùng chung. d = mô tả từ máy chủ {kind, initial, color,
 * stock, file, status, role}. 5 cỡ: 24/32/40/64/128. Ảnh lỗi hoặc đang tải
 * hiện chữ cái đầu, không nhảy bố cục (kích thước cố định, chữ nằm sau ảnh).
 * o.frame: màu khung huy hiệu — vòng ngoài, không che mặt. */
export function avatarHtml(d, size = 40, o = {}) {
  d = d || { kind: 'initial', initial: '?', color: '#64748B' };
  const style = `--s:${size}px;` + (d.kind === 'initial' ? `background:${d.color};` : '');
  const str = v => (v && typeof v === 'object' && 's' in v) ? v.s : v; // Raw -> chuỗi
  let inner;
  if (d.kind === 'upload' && d.file) inner = `<span class="avt-ini" aria-hidden="true">${esc(d.initial)}</span><img src="/file/${d.file}" alt="" loading="lazy" decoding="async">`;
  else if (d.kind === 'stock' && d.stock) inner = str(stockSvg(d.stock, null));
  else inner = `<span class="avt-ini">${esc(d.initial)}</span>`;
  const el = `<span class="avt" style="${style}" role="img" aria-label="${tHtml('avatar.anh_dai_dien')}">${inner}</span>`;
  return raw(o.frame ? `<span class="avt-frame" style="--fc:${o.frame}">${el}</span>` : el);
}
/** Nhãn "Giáo viên" cạnh tên — chỉ lấy từ vai trò máy chủ, học sinh không
 * thể có nhãn này dù đặt tên hay ảnh giống giáo viên. */
export const teacherTag = role => role === 'teacher' ? raw(`<span class="tag">${tHtml('mobile.giao_vien')}</span>`) : '';

/** Ảnh tải lỗi thì gỡ thẻ img để lộ chữ cái đầu (sự kiện error không nổi bọt
 * nên bắt ở pha capture). Gọi một lần khi khởi động (xem WIRING.md). */
export function installAvatarFallback() {
  if (installAvatarFallback.done) return; installAvatarFallback.done = true;
  document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.closest('.avt')) t.remove(); }, true);
}

/* --- Phần 2: khung cắt tròn tương tác --- */
/** Toán cắt thuần (test được bằng Node): ảnh phải luôn phủ kín ô vuông cắt.
 * base: tỉ lệ để cạnh ngắn vừa phủ kín ô (ô = 1 đơn vị); zoom nhân thêm. */
export function cropBase(imgW, imgH, rot) {
  const w = rot % 180 === 0 ? imgW : imgH, h = rot % 180 === 0 ? imgH : imgW;
  return Math.max(1 / w, 1 / h);
}
export function clampPan(tx, ty, scale, rot, imgW, imgH) {
  const w = rot % 180 === 0 ? imgW : imgH, h = rot % 180 === 0 ? imgH : imgW;
  const mx = Math.max(0, (w * scale) / 2 - 0.5), my = Math.max(0, (h * scale) / 2 - 0.5);
  const r = v => Math.round(v * 1e9) / 1e9 || 0; // tránh bụi số thực và -0
  return [r(Math.max(-mx, Math.min(mx, tx))), r(Math.max(-my, Math.min(my, ty)))];
}
function drawCrop(ctx, S, bmp, st, circle = false) {
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  if (circle) { ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip(); }
  ctx.translate(S / 2 + st.tx * S, S / 2 + st.ty * S);
  ctx.rotate((st.rot * Math.PI) / 180);
  const k = S * st.scale;
  ctx.scale(k, k);
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  ctx.restore();
}
function drawMask(ctx, S) {
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, S, S); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,20,35,.55)'; ctx.fill('evenodd');
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}
function exportSquares(bmp, st, keepPng) {
  return Promise.all([512, 128].map(size => new Promise(res => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    drawCrop(c.getContext('2d'), size, bmp, st, true);
    c.toBlob(b => res(b), keepPng ? 'image/png' : 'image/jpeg', 0.85);
  })));
}
/** Khung cắt tròn: kéo di chuyển, chụm 2 ngón/lăn chuột/thanh trượt để phóng to,
 * nút xoay 90°, Đặt lại, dùng được bằng bàn phím (mũi tên di chuyển, +/−
 * phóng to, R xoay). Trả về cặp blob 512×512 + 128×128, hoặc null khi hủy. */
export function openCropper(bmp, keepPng) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; resolve(v); };
    const st = { zoom: 1, tx: 0, ty: 0, rot: 0, scale: cropBase(bmp.width, bmp.height, 0) };
    const rescale = () => { st.scale = cropBase(bmp.width, bmp.height, st.rot) * st.zoom; [st.tx, st.ty] = clampPan(st.tx, st.ty, st.scale, st.rot, bmp.width, bmp.height); };
    const d = modal({
      title: tStr('avatar.cat_anh_tron'), wide: true, foot: false,
      body: html`<p class="mut">${t('avatar.keo_de_di_chuyen_lan_chuot')}</p>
      <div class="avt-crop"><canvas id="avCrop" width="480" height="480" tabindex="0" role="application" aria-label="${t('avatar.aria_label_khung_cat_anh')}"></canvas></div>
      <div class="row avt-zoom"><label class="f grow" style="margin:0"><span>${t('avatar.phong_to')}</span><input type="range" id="avZoom" min="1" max="8" step="0.01" value="1" aria-label="${t('avatar.phong_to')}"></label><button type="button" class="btn" data-a="rot">${t('avatar.xoay_90')}</button><button type="button" class="btn" data-a="reset">${t('avatar.dat_lai')}</button></div>
      <p class="lab">${t('avatar.xem_truoc')}</p>
      <div class="row avt-prev"><span><canvas id="avP96" width="96" height="96"></canvas><small>96 px</small></span><span><canvas id="avP40" width="40" height="40"></canvas><small>40 px</small></span><span><canvas id="avP28" width="28" height="28"></canvas><small>28 px</small></span></div>
      <div class="row mt"><button type="button" class="btn pri" data-a="ok">${t('avatar.dung_anh_nay')}</button><button type="button" class="btn" data-a="cancel">${t('common.cancel')}</button></div>`,
      acts: {
        rot: () => { st.rot = (st.rot + 90) % 360; rescale(); render(); },
        reset: () => { st.zoom = 1; st.tx = 0; st.ty = 0; st.rot = 0; rescale(); $('#avZoom', d).value = '1'; render(); },
        ok: async b => { b.disabled = true; const blobs = await exportSquares(bmp, st, keepPng); finish(blobs); d.close(); },
        cancel: () => { finish(null); d.close(); },
      },
    });
    const cv = $('#avCrop', d), ctx = cv.getContext('2d');
    const prevs = [['#avP96', 96], ['#avP40', 40], ['#avP28', 28]].map(([s, n]) => [$(s, d).getContext('2d'), n]);
    let raf = 0;
    const render = () => {
      if (raf) return; raf = requestAnimationFrame(() => {
        raf = 0;
        drawCrop(ctx, 480, bmp, st); drawMask(ctx, 480);
        for (const [pctx, n] of prevs) drawCrop(pctx, n, bmp, st, true);
      });
    };
    const ptrs = new Map(); let pinchD = 0, pinchZoom = 1;
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); pinchZoom = st.zoom; }
      cv.style.cursor = 'grabbing';
    });
    cv.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD > 0) { st.zoom = Math.max(1, Math.min(8, pinchZoom * dd / pinchD)); $('#avZoom', d).value = String(st.zoom); rescale(); }
      } else {
        const r = cv.getBoundingClientRect();
        st.tx += (e.clientX - prev.x) / r.width; st.ty += (e.clientY - prev.y) / r.width;
        [st.tx, st.ty] = clampPan(st.tx, st.ty, st.scale, st.rot, bmp.width, bmp.height);
      }
      render();
    });
    const endPtr = e => { ptrs.delete(e.pointerId); if (!ptrs.size) cv.style.cursor = 'grab'; };
    cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
    cv.addEventListener('wheel', e => { e.preventDefault(); st.zoom = Math.max(1, Math.min(8, st.zoom * Math.exp(-e.deltaY * 0.0012))); $('#avZoom', d).value = String(st.zoom); rescale(); render(); }, { passive: false });
    $('#avZoom', d).addEventListener('input', e => { st.zoom = +e.target.value; rescale(); render(); });
    d.addEventListener('keydown', e => {
      if (e.target.matches('input,textarea,select') && !['+', '-', '=', 'r', 'R'].includes(e.key)) return;
      const step = e.shiftKey ? 0.1 : 0.02; let used = true;
      if (e.key === 'ArrowLeft') st.tx -= step; else if (e.key === 'ArrowRight') st.tx += step;
      else if (e.key === 'ArrowUp') st.ty -= step; else if (e.key === 'ArrowDown') st.ty += step;
      else if (e.key === '+' || e.key === '=') st.zoom = Math.min(8, st.zoom * 1.1);
      else if (e.key === '-') st.zoom = Math.max(1, st.zoom / 1.1);
      else if (e.key === 'r' || e.key === 'R') st.rot = (st.rot + 90) % 360;
      else used = false;
      if (used) { e.preventDefault(); $('#avZoom', d).value = String(st.zoom); rescale(); render(); }
    });
    d.addEventListener('close', () => finish(null));
    render(); cv.focus();
  });
}

/* --- Tải ảnh lên: cắt vuông ở trình duyệt rồi mới gửi --- */
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SRC = 10 * 1024 * 1024; // ảnh gốc tối đa 10 MB
async function fileToSquares(file) {
  if (!ACCEPT.includes(file.type)) throw new Error(tStr('avatar.chi_nhan_anh_jpg_png_hoac_webp_anh_heic_hay_d'));
  if (file.size > MAX_SRC) throw new Error(tStr('avatar.anh_toi_da_10_mb_hay_nen_anh_nho_lai_roi_tai_'));
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } // tự xoay đúng chiều theo EXIF
  catch { throw new Error(tStr('avatar.trinh_duyet_khong_doc_duoc_anh_nay_vi_du_anh_')); }
  try { return await openCropper(bmp, file.type === 'image/png'); } // hủy -> null, giữ ảnh cũ
  finally { bmp.close?.(); }
}
function uploadAvatarBlob(blob, name, onProgress, signal) {
  return new Promise((res, rej) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?kind=avatar&name=' + encodeURIComponent(name));
    xhr.setRequestHeader('X-EduMax', '1');
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => { try { const j = JSON.parse(xhr.responseText); xhr.status >= 200 && xhr.status < 300 ? res(j) : rej(new Error(j.error || tStr('avatar.tai_len_that_bai'))); } catch { rej(new Error(tStr('avatar.tai_len_that_bai'))); } };
    xhr.onerror = () => rej(new Error(tStr('avatar.mat_mang_khi_tai_len_anh_cu_van_giu_nguyen')));
    xhr.onabort = () => rej(new Error(tStr('avatar.da_huy_tai_len_anh_cu_van_giu_nguyen')));
    if (signal) signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}
/** Gửi cặp ảnh đã cắt: thanh tiến trình + nút Hủy; lỗi ở bước nào cũng giữ ảnh cũ. */
async function sendSquares(blobs, keepPng, dlg) {
  const bar = $('.avt-prog', dlg), fill = $('.avt-prog i', dlg), cancel = $('[data-a=cancelUp]', dlg);
  const ctrl = new AbortController(); cancel.hidden = false; bar.hidden = false;
  cancel.onclick = () => ctrl.abort();
  try {
    const ext = keepPng ? 'png' : 'jpg';
    const up = async (blob, name) => uploadAvatarBlob(blob, name, p => { fill.style.width = Math.round(p * 100) + '%'; }, ctrl.signal);
    const f512 = await up(blobs[0], 'avatar-512.' + ext);
    fill.style.width = '0%';
    const f128 = await up(blobs[1], 'avatar-128.' + ext);
    const d = await api('avatarSetUpload', { f512: f512.id, f128: f128.id });
    toast(d.status === 'pending' ? tStr('avatar.da_gui_anh_anh_dang_cho_thay_co_duyet') : tStr('avatar.da_doi_anh_dai_dien'));
    st.me = await api('me'); reload();
  } finally { bar.hidden = true; cancel.hidden = true; }
}

/** Hộp thoại chọn ảnh ở trang Tài khoản: Tải ảnh lên | Chụp ảnh | Chọn hình
 * có sẵn | Xóa ảnh. Hình có sẵn dùng ngay, không cần duyệt. */
export async function openAvatarDialog() {
  installAvatarFallback();
  const me = await api('avatarMe');
  const isStudent = st.me.role === 'student';
  const keys = isStudent ? STOCK_COMMON : STOCK_ALL;
  const d = modal({
    title: tStr('avatar.anh_dai_dien'), wide: true, foot: false,
    body: html`<div class="avt-top">${avatarHtml(me, 128)}<div><b lang="vi" data-user-content>${st.me.name}</b><p class="mut sm" style="margin:4px 0 0">${me.pending ? tStr('avatar.pending_note') : me.kind === 'upload' ? tStr('avatar.approved_note') : me.kind === 'stock' ? tStr('avatar.using_stock') : tStr('avatar.no_photo')}</p>${me.locked ? html`<p class="mut sm" style="margin:4px 0 0">${t('avatar.locked_note')}</p>` : ''}</div></div>
    <h3 class="mt">${t('avatar.chon_hinh_co_san')}</h3>
    <div class="avt-grid" role="listbox" aria-label="${t('avatar.hinh_co_san')}">${keys.map(k => html`<button type="button" class="avt-opt ${me.stock === k ? 'sel' : ''}" data-a="pick" data-k="${k}" role="option" aria-selected="${me.stock === k}" aria-label="${t('avatar.aria_label_chon_hinh')} ${STOCK_LABEL(k)}"><span class="avt-svg">${stockSvg(k, null)}</span><span>${STOCK_LABEL(k)}</span></button>`)}</div>
    <h3 class="mt">${t('avatar.tai_anh_len')}</h3>
    <div class="row"><button type="button" class="btn pri" data-a="upload">${t('avatar.chon_anh_tu_may')}</button><button type="button" class="btn" data-a="camera">${t('avatar.chup_anh')}</button></div>
    <input type="file" id="avFile" accept=".jpg,.jpeg,.png,.webp" hidden aria-label="${t('avatar.chon_anh_tu_may')}">
    <div class="avt-cam" hidden><video id="avVideo" autoplay playsinline muted></video><div class="row"><button type="button" class="btn pri" data-a="shoot">${t('avatar.chup')}</button><button type="button" class="btn" data-a="camOff">${t('avatar.dong_may_anh')}</button></div></div>
    <div class="avt-prog" hidden><i></i></div><button type="button" class="btn" data-a="cancelUp" hidden>${t('avatar.huy_tai_len')}</button>
    ${isStudent ? html`<p class="mut sm avt-note">${t('avatar.note_student')}</p>` : html`<p class="mut sm avt-note">${t('avatar.note_teacher')}</p>`}
    <p class="mut sm">${t('avatar.nhan_anh_jpg_png_webp_toi')}</p>
    <div class="row mt"><button type="button" class="btn dan" data-a="del">${t('avatar.xoa_anh')}</button></div>`,
    acts: {
      pick: async b => { await api('avatarSetStock', { stock: b.dataset.k }); toast(tStr('avatar.da_doi_anh_dai_dien')); st.me = await api('me'); d.close(); reload(); },
      upload: () => $('#avFile', d).click(),
      camera: async () => {
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }); }
        catch { toast(tStr('avatar.khong_mo_duoc_may_anh_hay_kiem_tra_quyen_may_'), true); return; }
        const box = $('.avt-cam', d), v = $('#avVideo', d); box.hidden = false; v.srcObject = stream; d._cam = stream;
        try { await v.play(); } catch { }
      },
      camOff: () => { d._cam?.getTracks().forEach(t => t.stop()); d._cam = null; $('.avt-cam', d).hidden = true; },
      shoot: async () => {
        const v = $('#avVideo', d); if (!v.videoWidth) { toast(tStr('avatar.may_anh_chua_san_sang_hay_thu_lai'), true); return; }
        try {
          const bmp = await createImageBitmap(v);
          let blobs = null;
          try { blobs = await openCropper(bmp, false); } finally { bmp.close?.(); }
          if (!blobs) return; // hủy cắt -> giữ ảnh cũ
          d._cam?.getTracks().forEach(t => t.stop()); d._cam = null; $('.avt-cam', d).hidden = true;
          await sendSquares(blobs, false, d); d.close();
        } catch (e) { toast(e.message || tStr('avatar.khong_chup_duoc_anh'), true); }
      },
      cancelUp: () => { },
      del: () => confirm(tStr('avatar.xoa_anh_dai_dien'), tStr('avatar.anh_se_ve_chu_cai_dau_cua_ten_tep_anh_cu_bi_x'), tStr('avatar.xoa_anh'), async () => { await api('avatarDelete'); toast(tStr('avatar.da_xoa_anh_dai_dien')); st.me = await api('me'); d.close(); reload(); }),
    },
  });
  d.addEventListener('close', () => d._cam?.getTracks().forEach(t => t.stop()));
  $('#avFile', d).addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const blobs = await fileToSquares(f);
      if (!blobs) return; // hủy cắt -> giữ ảnh cũ
      await sendSquares(blobs, f.type === 'image/png', d); d.close();
    }
    catch (err) { toast(err.message || tStr('avatar.khong_tai_duoc_anh'), true); }
    e.target.value = '';
  });
}
