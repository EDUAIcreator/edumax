// Gộp Xếp hạng vào Bảng vàng (ĐỢT 1 lỗi 2, 28/12) — chống tái phát.
// - Không còn route /xep-hang, không còn mục "Xếp hạng" trong NAV (cả 3 vai
//   trò — NAV.a lấy từ NAV.t nên quản trị cũng hết), không còn link
//   #/xep-hang nào trong mã client; #/xep-hang là alias trong ALIASES của
//   app.js (replaceState, mẫu đợt 1 mục 4) sang #/bang-vang?tab=cham-hoc,
//   và là alias 302 trong HASH_ALIAS của server/index.mjs (GET /xep-hang
//   → 302 '/#/bang-vang?tab=cham-hoc', giữ query bằng '&').
// - Tab Chăm học trong #/bang-vang vẫn đọc được bảng Chăm học qua API
//   rankData cho cả 3 vai trò (quản trị xem như giáo viên, chỉ xem).
// - Logic tính điểm Bảng vàng không đổi: tổng toàn trường bằng đúng số điểm
//   điểm danh đã gieo (3 em × 1 điểm = 3), bảng Chăm học cùng tổng đó.
// Chạy một file một mình: node --test tests/dot1-2-xep-hang.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const appJs = src('../public/js/app.js'), dailyJs = src('../public/js/daily.js'), goldenJs = src('../public/js/golden.js'), mobJs = src('../public/js/mobile.js');
const shellVi = src('../public/i18n/frag.shell.js');

/* ---------- Mức mã nguồn: không còn route/menu/link Xếp hạng ---------- */
// Rút bảng route thật trong app.js (theo mẫu iphone-khan.test.mjs).
const rBlock = appJs.slice(appJs.indexOf('const R = ['), appJs.indexOf('];', appJs.indexOf('const R = [')));
const routes = [];
for (let i = 0; i < rBlock.length; i++) {
  if (rBlock[i] !== '/' || rBlock[i + 1] !== '^') continue;
  let j = i + 2;
  while (j < rBlock.length && !(rBlock[j] === '/' && rBlock[j - 1] !== '\\')) j++;
  routes.push(eval(rBlock.slice(i, j + 1)));
  i = j;
}
const hit = p => routes.find(re => re.test(p));

test('mã nguồn: không còn route /xep-hang; #/xep-hang là alias replaceState', () => {
  assert.ok(routes.length > 30, 'đọc được quá ít route từ app.js: ' + routes.length);
  assert.ok(!hit('/xep-hang'), '/xep-hang vẫn khớp route — phải gỡ route');
  assert.ok(appJs.includes("'/xep-hang': '/bang-vang?tab=cham-hoc'"), '/xep-hang phải là alias trong ALIASES của go()');
  assert.ok(appJs.includes('history.replaceState'), 'alias phải dùng history.replaceState (mẫu mục 4)');
  assert.ok(!appJs.includes("location.hash = '#/bang-vang?tab=cham-hoc'"), 'alias không được gán location.hash (kẹt nút Quay lại)');
  assert.ok(hit('/bang-vang'), '/bang-vang phải còn route');
});

test('mã nguồn: máy chủ 302 /xep-hang sang tab Chăm học, giữ query', () => {
  const serverIndex = src('../server/index.mjs');
  const topList = (serverIndex.match(/const HASH_TOP = new Set\('([^']+)'/) || [])[1]?.split(' ') || [];
  assert.ok(!topList.includes('xep-hang'), '/xep-hang không còn là route máy chủ — phải gỡ khỏi HASH_TOP');
  assert.ok(serverIndex.includes("'xep-hang': '#/bang-vang?tab=cham-hoc'"), 'HASH_ALIAS trong server/index.mjs thiếu /xep-hang');
  assert.ok(serverIndex.includes('serverTarget(path)'), 'server phải dùng serverTarget cho đường không #');
});

test('mã nguồn: menu không còn mục Xếp hạng (cả 3 vai trò, desktop + mobile)', () => {
  assert.ok(!appJs.includes("['/xep-hang'"), 'NAV trong app.js vẫn còn mục /xep-hang');
  assert.ok(!appJs.includes('nav.rank'), 'app.js vẫn còn nhắc khóa nav.rank');
  // Tìm nhanh (palette) lấy mục từ NAV nên hết NAV là hết Tìm nhanh; menu
  // điện thoại (mobile.js) vốn không liệt kê Xếp hạng — khóa lại để sau này
  // không ai thêm vào mà quên gộp.
  assert.ok(!mobJs.includes('/xep-hang'), 'mobile.js nhắc tới /xep-hang');
  assert.ok(!mobJs.includes('nav.rank'), 'mobile.js nhắc tới nav.rank');
  for (const f of readdirSync(new URL('../public/js/', import.meta.url)).filter(f => f.endsWith('.js'))) {
    const s = src('../public/js/' + f);
    assert.ok(!s.includes('href="#/xep-hang"'), 'link chết href="#/xep-hang" trong public/js/' + f);
    assert.ok(!s.includes("location.hash = '#/xep-hang'"), 'link chết location.hash #/xep-hang trong public/js/' + f);
  }
});

test('mã nguồn: tab Chăm học có trong Bảng vàng; khóa nav.rank đã bỏ', () => {
  assert.ok(goldenJs.includes("['cham-hoc', tStr('daily.cham_hoc_tab')]"), 'GOLD_TABS trong golden.js thiếu tab cham-hoc');
  assert.ok(goldenJs.includes('rankSection'), 'golden.js phải gọi rankSection của daily.js cho tab Chăm học');
  assert.ok(dailyJs.includes('export async function rankSection('), 'daily.js phải export rankSection');
  assert.ok(!dailyJs.includes('export async function rank('), 'daily.js vẫn còn trang rank() riêng');
  assert.ok(!shellVi.includes('nav.rank'), 'khóa nav.rank còn trong frag.shell.js (đã bỏ mục menu thì phải bỏ khóa)');
  assert.equal(vi['daily.cham_hoc_tab'], 'Chăm học');
  assert.equal(en['daily.cham_hoc_tab'], 'Diligence');
});

/* ---------- Mức máy chủ: rankData cho cả 3 vai trò, tổng không đổi ---------- */
const PORT = 4700 + Math.floor(Math.random() * 20), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-dot1-2-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), G = client();
const S = {};
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '1' });
  await admin('login', { username: 'admin', pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.thu', name: 'GV Thử', role: 'teacher' });
  await G('login', { username: 'gv.thu', pass });
  await G('changePassword', { old: pass, pass: P });
  await G('login', { username: 'gv.thu', pass: P });
  const cls = await G('saveClass', { name: '10A1', grade: 10 });
  const rows = await G('bulkStudents', { class_id: cls.id, rows: [['hs-mot', 'Học Sinh Một'], ['hs-hai', 'Học Sinh Hai'], ['hs-ba', 'Học Sinh Ba']], confirm: true });
  for (const row of rows.rows) {
    const c = client();
    await c('login', { username: row.username, pass: row.pass });
    await c('changePassword', { old: row.pass, pass: P });
    await c('login', { username: row.username, pass: P });
    S[row.username] = c;
    await c('goldenAttend'); // mỗi em +1 điểm Bảng vàng (điểm danh)
    await c('goldenSetProfile', { nickname: 'Bạn ' + row.username.slice(3), public: true });
  }
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('rankData bảng Chăm học đọc được cho cả 3 vai trò, cùng tổng 3 điểm', async () => {
  for (const [name, c] of [['học sinh', S['hs-mot']], ['giáo viên', G], ['quản trị', admin]]) {
    const d = await c('rankData', { board: 'golden', period: 'week', scope: 'class' });
    assert.equal(d.total, 3, 'rankData ' + name + ' phải thấy 3 em có điểm');
    assert.equal(d.podium.length, 3, 'rankData ' + name + ' phải có bục 3 em');
    assert.deepEqual(d.podium.map(r => r.points), [1, 1, 1], 'mỗi em 1 điểm điểm danh');
  }
});

test('tổng Bảng vàng toàn trường không đổi logic: đúng 3 điểm đã gieo', async () => {
  const b = await S['hs-mot']('goldenBoard', { period: 'week' });
  assert.equal(b.school, 3, 'tổng toàn trường phải bằng 3 điểm điểm danh, không được giảm khi gộp');
  assert.equal(b.top.length, 3, 'top Bảng vàng tuần phải có 3 em');
  assert.deepEqual(b.top.map(r => r.rank), [1, 1, 1], '3 em bằng điểm thì đồng hạng 1');
  const guest = await (await fetch(`${B}/api/golden-board?period=week`)).json();
  assert.equal(guest.total, 3, 'API công khai Bảng vàng cũng phải tổng 3');
});

test('máy chủ: GET /xep-hang 302 sang tab Chăm học, giữ query; /xep-hang/abc 404', async () => {
  const get = async p => { const r = await fetch(B + p, { redirect: 'manual' }); return { status: r.status, loc: r.headers.get('location') }; };
  assert.deepEqual(await get('/xep-hang'), { status: 302, loc: '/#/bang-vang?tab=cham-hoc' });
  assert.deepEqual(await get('/xep-hang?lang=en'), { status: 302, loc: '/#/bang-vang?tab=cham-hoc&lang=en' });
  assert.deepEqual(await get('/bang-vang'), { status: 302, loc: '/#/bang-vang' });
  assert.deepEqual(await get('/tong-quan'), { status: 302, loc: '/#/' }, 'alias của mục 4 vẫn phải chạy');
  const bad = await get('/xep-hang/abc');
  assert.equal(bad.status, 404, '/xep-hang/abc không phải alias cũng không phải route — phải 404');
});
