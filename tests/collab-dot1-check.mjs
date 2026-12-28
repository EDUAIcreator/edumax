// Kiểm tra hiển thị + hành vi thật của public/js/collab.js sau sửa đợt 1 (b)+(c).
// Chạy trong TIẾN TRÌNH RIÊNG (mẫu tests/collab-esc-check.mjs): collab.js cần
// addEventListener/document của trình duyệt ở top-level, import trực tiếp trong
// file test sẽ treo runner. Tiến trình này thoát ngay bằng process.exit().
// Biến môi trường do tests/collab-dot1.test.mjs đặt: DOT1_BASE, DOT1_PID,
// DOT1_GID, DOT1_TASK (id việc đã chuyển Xong ở test API), DOT1_USER, DOT1_PASS.
// Được gọi từ tests/collab-dot1.test.mjs bằng spawnSync; thoát 0 + DOT1-OK = đạt.
import assert from 'node:assert/strict';
const B = process.env.DOT1_BASE, PID = process.env.DOT1_PID, GID = process.env.DOT1_GID;
const TASK = process.env.DOT1_TASK, USER = process.env.DOT1_USER, PASS = process.env.DOT1_PASS;
assert.ok(B && PID && GID && TASK && USER && PASS, 'thiếu biến môi trường DOT1_*');
// --- Stub tối thiểu cho trình duyệt ---
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.window = globalThis;
globalThis.location = { search: '', hash: '#/du-an/' + PID };
globalThis.localStorage = { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); }, removeItem(k) { delete this._s[k]; } };
const fakeInputs = { '#nt': { value: 'Việc kiểm tra dot1 (giao diện)' }, '#na': { value: '' }, '#nb': { value: '' }, '#toasts': { append() {} } };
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
const el = { innerHTML: '' };
const acts = await project(el, [PID]);
const html0 = el.innerHTML;
// (b) Tiêu chí chấm: giữa </li> và <li> phải có dấu xuống dòng, không dính liền.
const crit = /<h2>Tiêu chí chấm<\/h2><ul>([\s\S]*?)<\/ul>/.exec(html0);
assert.ok(crit, 'không tìm thấy danh sách tiêu chí chấm trên trang dự án');
assert.ok(crit[1].includes('</li>\n<li>'), 'tiêu chí chấm phải tách nhau bằng dấu xuống dòng trong HTML, vẫn giữ dạng danh sách có dấu đầu dòng');
assert.ok(!crit[1].includes('</li><li>'), 'tiêu chí chấm không được dính liền </li><li>');
assert.ok(crit[1].includes('Hoàn thành đủ các việc trong nhóm') && crit[1].includes('Phối hợp nhóm tốt'), 'đủ 2 tiêu chí');
// (b) rà soát: các hàng danh sách nhóm cũng tách dòng, không dính liền.
assert.ok(!/<ul class="list">[\s\S]*?<\/li><li>/.test(html0), 'các hàng danh sách (mốc/nhóm) không được dính liền </li><li>');
// Số đếm ban đầu: việc ở test API đã chuyển Xong (1/1) — trang vừa mở phải thấy đúng.
assert.ok(html0.includes('1/1 việc xong'), `mở trang dự án phải thấy "1/1 việc xong", thực tế: ${html0.match(/[\d]+\/[\d]+ việc xong/g)}`);
// (c) Mở không gian nhóm rồi thêm việc qua đúng nút giao diện: số đếm đổi NGAY, không tải lại.
// Lúc này đã có 1 việc Xong (từ test API) + 1 việc mới thêm (Cần làm) → phải thấy 1/2 việc xong.
await acts.open({ dataset: { i: GID } });
assert.ok(el.innerHTML.includes('Việc kiểm tra dot1'), 'không gian nhóm phải hiện việc đã có từ test API');
await acts.addT();
assert.ok(el.innerHTML.includes('1/2 việc xong'), `sau khi thêm việc, số đếm trong tiêu đề nhóm phải đổi ngay thành "1/2 việc xong", thực tế: ${el.innerHTML.match(/[\d]+\/[\d]+ việc xong/g)}`);
// Chuyển việc mới thêm sang Xong: số đếm phải thành 2/2 ngay, không tải lại trang.
const added = await api('groupDetail', { group_id: GID });
const nt = added.tasks.find(t => t.title === 'Việc kiểm tra dot1 (giao diện)');
assert.ok(nt, 'không tìm thấy việc vừa thêm qua giao diện');
await acts.mvT({ dataset: { i: nt.id, k: 'done' } });
assert.ok(el.innerHTML.includes('2/2 việc xong'), `sau khi chuyển việc sang Xong, số đếm phải là "2/2 việc xong" ngay, thực tế: ${el.innerHTML.match(/[\d]+\/[\d]+ việc xong/g)}`);
// Tải lại trang (mô phỏng): số đếm vẫn 2/2 — khớp trạng thái thật, không đổi sau tải lại.
const el2 = { innerHTML: '' };
await project(el2, [PID]);
assert.ok(el2.innerHTML.includes('2/2 việc xong'), 'tải lại trang vẫn phải thấy 2/2 việc xong');
console.log('DOT1-OK');
process.exit(0);
