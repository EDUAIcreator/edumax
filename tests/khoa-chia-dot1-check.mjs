// Kiểm tra hiển thị nút khóa chia lại nhóm sau sửa khóa tạm.
// Chạy trong TIẾN TRÌNH RIÊNG (mẫu tests/collab-dot1-check.mjs): collab.js cần
// addEventListener/document của trình duyệt ở top-level, import trực tiếp trong
// file test sẽ treo runner. Tiến trình này thoát ngay bằng process.exit().
// Biến môi trường do tests/khoa-chia-dot1.test.mjs đặt: KHOA_BASE,
// KHOA_LOCKED (dự án đã có điểm → phải khóa), KHOA_OPEN (dự án chưa có
// điểm/bài nộp → nút mở bình thường), KHOA_USER, KHOA_PASS.
// Được gọi từ tests/khoa-chia-dot1.test.mjs bằng spawnSync; thoát 0 +
// KHOACHIA-OK = đạt.
import assert from 'node:assert/strict';
const B = process.env.KHOA_BASE, LOCKED = process.env.KHOA_LOCKED, OPEN = process.env.KHOA_OPEN;
const USER = process.env.KHOA_USER, PASS = process.env.KHOA_PASS;
assert.ok(B && LOCKED && OPEN && USER && PASS, 'thiếu biến môi trường KHOA_*');
// --- Stub tối thiểu cho trình duyệt ---
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.window = globalThis;
globalThis.location = { search: '', hash: '#/du-an/' + LOCKED };
globalThis.localStorage = { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); }, removeItem(k) { delete this._s[k]; } };
const fakeInputs = { '#nt': { value: '' }, '#na': { value: '' }, '#nb': { value: '' }, '#toasts': { append() {} } };
globalThis.document = { hidden: true, documentElement: {}, addEventListener: () => {}, querySelector: s => fakeInputs[s] || null, querySelectorAll: () => [], createElement: () => ({ style: {}, setAttribute() {}, append() {} }), body: { append() {} } };
// --- fetch qua máy chủ thử, giữ cookie phiên như trình duyệt ---
let jar = '';
const rawFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url).startsWith('/api/') ? B + url : String(url);
  const h = { ...(opts.headers || {}), ...(jar ? { cookie: jar } : {}) };
  const r = await rawFetch(u, { ...opts, headers: h });
  const s = r.headers.get('set-cookie'); if (s) jar = s.split(';')[0];
  return r;
};
const { st, api } = await import(new URL('../public/js/core.js', import.meta.url));
const { setLang } = await import(new URL('../public/js/i18n.js', import.meta.url));
const { project } = await import(new URL('../public/js/collab.js', import.meta.url));
await setLang('vi', { persist: false });
await api('login', { username: USER, pass: PASS });
const me = await api('me');
st.me = me;
const VI_NOTE = 'Tạm khóa — đang chờ xong chức năng lưu bản cũ và khôi phục.';
const EN_NOTE = 'Temporarily locked — regrouping will reopen once saving and restoring old groups is ready.';
// --- VI: dự án đã có điểm → nút disabled + đúng chữ giải thích ---
const el = { innerHTML: '' };
await project(el, [LOCKED]);
assert.ok(el.innerHTML.includes('data-a="grp" disabled'), 'nút chia nhóm của dự án đã có điểm phải disabled');
assert.ok(el.innerHTML.includes(VI_NOTE), 'phải hiện dòng giải thích khóa tạm (VI)');
assert.ok(!el.innerHTML.includes('[object Object]') && !el.innerHTML.includes('undefined'), 'trang khóa không được hiện [object Object]/undefined');
// --- EN: cùng dự án → nút vẫn disabled, chữ giải thích bằng tiếng Anh ---
await setLang('en', { persist: false });
const elEn = { innerHTML: '' };
await project(elEn, [LOCKED]);
assert.ok(elEn.innerHTML.includes('data-a="grp" disabled'), 'nút chia nhóm phải disabled cả ở EN');
assert.ok(elEn.innerHTML.includes(EN_NOTE), 'phải hiện dòng giải thích khóa tạm (EN)');
assert.ok(!elEn.innerHTML.includes(VI_NOTE), 'ở EN không được hiện chữ giải thích tiếng Việt');
// --- Dự án chưa có điểm/bài nộp → nút mở bình thường, không có dòng khóa ---
await setLang('vi', { persist: false });
const el2 = { innerHTML: '' };
await project(el2, [OPEN]);
assert.ok(el2.innerHTML.includes('data-a="grp">'), 'nút chia nhóm của dự án sạch phải bấm được (không disabled)');
assert.ok(!el2.innerHTML.includes(' disabled'), 'trang dự án sạch không được có nút disabled nào ở thẻ chia nhóm');
assert.ok(!el2.innerHTML.includes(VI_NOTE) && !el2.innerHTML.includes(EN_NOTE), 'dự án sạch không được hiện dòng giải thích khóa tạm');
console.log('KHOACHIA-OK');
process.exit(0);
