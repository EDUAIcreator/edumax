// Kiểm tra hiển thị sau khi GỠ khóa tạm chia lại nhóm (mục 1, 28/12).
// Chạy trong TIẾN TRÌNH RIÊNG (mẫu tests/collab-dot1-check.mjs): collab.js cần
// addEventListener/document của trình duyệt ở top-level, import trực tiếp trong
// file test sẽ treo runner. Tiến trình này thoát ngay bằng process.exit().
// Biến môi trường do tests/khoa-chia-dot1.test.mjs đặt: KHOA_BASE,
// KHOA_LOCKED (dự án đã có điểm, đã chia lại có tick → có 1 bản lưu
// "1 nhóm · 0 việc · 0 tệp · 1 điểm"), KHOA_OPEN (dự án trống, đã chia lại
// ngẫu nhiên 3 nhóm → bản lưu giữ trạng thái cũ "1 nhóm · 0 việc · 0 tệp ·
// 0 điểm"), KHOA_USER, KHOA_PASS, KHOA_S1_USER, KHOA_S1_PASS (học sinh).
// Được gọi từ tests/khoa-chia-dot1.test.mjs bằng spawnSync; thoát 0 +
// KHOACHIA-OK = đạt.
import assert from 'node:assert/strict';
const B = process.env.KHOA_BASE, LOCKED = process.env.KHOA_LOCKED, OPEN = process.env.KHOA_OPEN;
const USER = process.env.KHOA_USER, PASS = process.env.KHOA_PASS;
const S1_USER = process.env.KHOA_S1_USER, S1_PASS = process.env.KHOA_S1_PASS;
assert.ok(B && LOCKED && OPEN && USER && PASS && S1_USER && S1_PASS, 'thiếu biến môi trường KHOA_*');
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
const loginAs = async (user, pass) => { jar = ''; await api('login', { username: user, pass }); st.me = await api('me'); };
// --- VI, giáo viên: dự án đã có điểm → nút MỞ (không disabled), không còn dòng khóa tạm; mục Bản lưu liệt kê đúng bản lưu + nút Khôi phục ---
await setLang('vi', { persist: false });
await loginAs(USER, PASS);
const el = { innerHTML: '' };
await project(el, [LOCKED]);
assert.ok(el.innerHTML.includes('data-a="grp">'), 'nút chia nhóm của dự án đã có điểm phải bấm được (không disabled)');
assert.ok(!el.innerHTML.includes('data-a="grp" disabled'), 'không được còn nút chia nhóm disabled');
assert.ok(!el.innerHTML.includes('Tạm khóa'), 'không được còn dòng "Tạm khóa…"');
assert.ok(el.innerHTML.includes('Bản lưu'), 'giáo viên phải thấy mục Bản lưu');
assert.ok(el.innerHTML.includes('1 nhóm · 0 việc · 0 tệp · 1 điểm'), 'bản lưu phải liệt kê đúng tóm tắt 1 nhóm/0 việc/0 tệp/1 điểm');
assert.ok(el.innerHTML.includes('data-a="restoreSnap"'), 'bản lưu phải có nút Khôi phục');
assert.ok(!el.innerHTML.includes('[object Object]') && !el.innerHTML.includes('undefined'), 'trang dự án không được hiện [object Object]/undefined');
// --- EN, giáo viên: cùng dự án → nút mở, tóm tắt bản lưu bằng tiếng Anh, không còn chữ Việt của khóa tạm ---
await setLang('en', { persist: false });
const elEn = { innerHTML: '' };
await project(elEn, [LOCKED]);
assert.ok(elEn.innerHTML.includes('data-a="grp">'), 'nút chia nhóm phải bấm được cả ở EN');
assert.ok(elEn.innerHTML.includes('1 groups · 0 tasks · 0 files · 1 grades'), 'tóm tắt bản lưu phải bằng tiếng Anh ở EN');
assert.ok(!elEn.innerHTML.includes('Tạm khóa'), 'ở EN không được hiện chữ khóa tạm tiếng Việt');
// --- VI, giáo viên: dự án trống đã chia lại 3 nhóm → nút mở, bản lưu giữ trạng thái cũ "1 nhóm · 0 việc · 0 tệp · 0 điểm" ---
await setLang('vi', { persist: false });
const el2 = { innerHTML: '' };
await project(el2, [OPEN]);
assert.ok(el2.innerHTML.includes('data-a="grp">'), 'nút chia nhóm của dự án sạch phải bấm được (không disabled)');
assert.ok(el2.innerHTML.includes('1 nhóm · 0 việc · 0 tệp · 0 điểm'), 'bản lưu của dự án trống phải liệt kê đúng trạng thái cũ 1 nhóm');
assert.ok(!el2.innerHTML.includes('Tạm khóa'), 'dự án sạch không được hiện dòng khóa tạm');
// --- Học sinh: không thấy mục Bản lưu, không có nút Khôi phục ---
await loginAs(S1_USER, S1_PASS);
const el3 = { innerHTML: '' };
await project(el3, [LOCKED]);
assert.ok(!el3.innerHTML.includes('Bản lưu'), 'học sinh không được thấy mục Bản lưu');
assert.ok(!el3.innerHTML.includes('data-a="restoreSnap"'), 'học sinh không được thấy nút Khôi phục');
console.log('KHOACHIA-OK');
process.exit(0);
