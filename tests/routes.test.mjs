// Bảng đường dẫn duy nhất (giai đoạn A, public/js/routes.js): tính toàn
// vẹn bảng, nhãn song ngữ, alias + phân giải, menu ẩn mục thiếu quyền,
// không còn địa chỉ cứng trong app.js/mobile.js/bell.js, và chuyển hướng
// 302/404 ở máy chủ thật (DATA_DIR tạm).
// Cập nhật 28/12 sau đợt 1: chuyển hướng (lưu đích sau đăng nhập, alias,
// 302 máy chủ) do redirect.js + app.js (ALIASES) + server/index.mjs
// (serverTarget cục bộ) giữ — file này KHÔNG kiểm saveNext/serverTarget
// của routes.js nữa (đã bỏ); /xep-hang đã gộp vào Bảng vàng tab Chăm học,
// không còn route 'rank'.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { ROUTES, ORDER, routeByKey, findRoute, resolveHash, url, canView, navRoutes, bottomRoutes, moreRoutes, createRoutes, isActive, labelFor, pickByRole, positionalArgs } from '../public/js/routes.js';
import { saveNext, takeNext, clearNext } from '../public/js/redirect.js'; // đợt 1 mục 4: em-next do redirect.js giữ
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';

const ROLES = ['s', 't', 'a'];
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const keysOf = v => typeof v === 'string' ? [v] : Object.values(v);

/* ---------- Tính toàn vẹn bảng ---------- */
test('bảng: khóa và đường dẫn duy nhất, đủ trường', () => {
  assert.equal(new Set(ROUTES.map(r => r.key)).size, ROUTES.length, 'khóa trùng');
  assert.equal(new Set(ROUTES.map(r => r.path)).size, ROUTES.length, 'đường dẫn trùng');
  for (const r of ROUTES) {
    assert.ok(r.key && r.path && r.label, r.key + ' thiếu key/path/label');
    assert.ok(typeof r.roles === 'string', r.key + ' thiếu roles');
    if (!r.roles) assert.ok(['login', 'register'].includes(r.key), r.key + ' roles rỗng mà không phải trang khách');
    if (!r.external) assert.ok(r.icon || r.key === 'code', r.key + ' thiếu icon');
  }
  assert.ok(ROUTES.length >= 39, 'bảng phải có ít nhất 39 route, hiện có ' + ROUTES.length);
});

test('bảng: ba route R-002 đều có mặt; /hom-nay là trang thật (quyết định 18:15 ngày 27/12)', () => {
  assert.equal(routeByKey('rank'), null, '/xep-hang đã gộp vào Bảng vàng tab Chăm học (đợt 1, 28/12), không còn route rank');
  assert.equal(routeByKey('streak')?.path, '/chuoi');
  assert.equal(routeByKey('today')?.path, '/hom-nay', '/hom-nay là trang Hôm nay thật, không còn alias về Tổng quan');
  assert.equal(routeByKey('today')?.aliases.includes('/de-hom-nay'), true, '/de-hom-nay cũ chuyển về Hôm nay');
  assert.equal(routeByKey('dashboard')?.aliases.includes('/hom-nay'), false, '/hom-nay không còn là alias');
  assert.equal(routeByKey('pendingGrading')?.path, '/cho-cham', 'route Chờ chấm (31d5e6c)');
  assert.equal(routeByKey('arena')?.path, '/dau-truong', 'route Đấu trường phần 1');
  assert.equal(routeByKey('examSet')?.path, '/bo-de/:id', 'route Bộ đề (WIRING de-cua-toi)');
  assert.equal(routeByKey('gradeRoom')?.path, '/cho-cham/cham/:kind/:ref', 'route Phòng chấm B');
});

test('menu: mọi mục nav/bottom/more/create đều đủ quyền đúng vai trò, ORDER khớp tập đã lọc', () => {
  for (const role of ROLES) {
    assert.deepEqual(navRoutes(role).map(r => r.key), ORDER.nav[role], 'ORDER.nav.' + role + ' lệch');
    assert.deepEqual(moreRoutes(role).map(r => r.key), ORDER.more[role], 'ORDER.more.' + role + ' lệch');
    assert.deepEqual(createRoutes(role).map(r => r.key), ORDER.create[role] || [], 'ORDER.create.' + role + ' lệch (vai trò không có mục tạo mới thì rỗng)');
    for (const r of [...navRoutes(role), ...bottomRoutes(role), ...moreRoutes(role), ...createRoutes(role)]) {
      assert.ok(canView(r, role), `mục ${r.key} hiện ở menu ${role} nhưng roles='${r.roles}' không cho xem`);
    }
  }
});

test('menu: học sinh không thấy mục quản trị; quản trị không thấy Xếp hạng (403)', () => {
  const s = navRoutes('s').map(r => r.key), t = navRoutes('t').map(r => r.key), a = navRoutes('a').map(r => r.key);
  for (const k of ['users', 'review', 'subjects', 'trash', 'library']) assert.ok(!s.includes(k), 'học sinh thấy ' + k);
  assert.ok(!s.includes('rank') && s.includes('arena'), 'Xếp hạng đã gộp vào Bảng vàng (không còn mục riêng); học sinh thấy Đấu trường');
  assert.ok(!s.includes('streak'), 'Chuỗi không có mục menu riêng (vào từ thẻ chuỗi)');
  assert.ok(!t.includes('rank') && !t.includes('streak') && !t.includes('arena'), 'giáo viên không thấy Xếp hạng/Chuỗi/Đấu trường');
  assert.ok(t.includes('avatarPending') && a.includes('avatarPending'), 'Ảnh chờ duyệt ở menu giáo viên + quản trị');
  assert.ok(!a.includes('rank'), 'không vai trò nào còn mục Xếp hạng riêng');
  assert.ok(a.includes('pendingGrading') && t.includes('pendingGrading') && !s.includes('pendingGrading'), 'Chờ chấm chỉ GV+QT');
  assert.ok(!s.includes('pendingGrading') && a.includes('users'), 'quản trị thấy Người dùng');
  // Thứ tự: Chờ chấm ngay sau Tự luận (WIRING 31d5e6c).
  assert.equal(t.indexOf('pendingGrading'), t.indexOf('essays') + 1);
  assert.equal(a.indexOf('pendingGrading'), a.indexOf('essays') + 1);
  // Thanh dưới: Hôm nay là mục đầu (không còn "Trang chủ"), không có mục thiếu quyền.
  assert.deepEqual(bottomRoutes('s').map(r => r.key), ['today', 'contests', 'bank', 'materials']);
  assert.deepEqual(bottomRoutes('t').map(r => r.key), ['today', 'classes', 'contests']);
  assert.equal(labelFor(routeByKey('dashboard'), 's'), 'nav.dashboard');
});

test('nhãn: mọi khóa nhãn trong bảng đều có trong cả hai từ điển vi+en', () => {
  const missing = [];
  for (const r of ROUTES) {
    const keys = [...keysOf(r.label), ...(r.bottom ? keysOf(r.bottom.label || []) : []), ...(r.more ? [...keysOf(r.more.label || []), ...keysOf(r.more.sub || [])] : []), ...(r.create ? [...keysOf(r.create.label || []), ...keysOf(r.create.sub || [])] : [])];
    for (const k of keys) if (k && (vi[k] === undefined || en[k] === undefined)) missing.push(r.key + ':' + k);
  }
  assert.deepEqual(missing, [], 'nhãn thiếu trong từ điển: ' + missing.join(', '));
  assert.equal(vi['nav.pending_grading'], 'Chờ chấm');
  assert.equal(en['nav.pending_grading'], 'Pending grading');
});

/* ---------- Alias + phân giải ---------- */
test('alias: địa chỉ cũ phân giải đúng về Tổng quan; /hom-nay là trang thật', () => {
  for (const a of ['/tong-quan', '/trang-chu', '/home']) {
    const res = resolveHash('#' + a);
    assert.equal(res.route?.key, 'dashboard', a + ' không về Tổng quan');
    assert.equal(res.alias, a, a + ' phải được đánh dấu alias');
  }
  assert.equal(resolveHash('#/hom-nay').route?.key, 'today', '/hom-nay là trang Hôm nay thật');
  assert.equal(resolveHash('#/de-hom-nay').route?.key, 'today', '/de-hom-nay cũ về Hôm nay');
  assert.equal(resolveHash('#/de-hom-nay').alias, '/de-hom-nay', '/de-hom-nay phải được đánh dấu alias');
  assert.equal(resolveHash('#/').route?.key, 'dashboard');
  assert.equal(resolveHash('#/xep-hang').route, null, '/xep-hang không còn trong bảng — chuyển hướng do app.js ALIASES giữ');
  assert.equal(resolveHash('#/chuoi').route?.key, 'streak');
  assert.equal(resolveHash('#/cho-cham?class=abc&from=cho-cham').route?.key, 'pendingGrading');
  assert.deepEqual(Object.fromEntries(resolveHash('#/cho-cham?class=abc').query), { class: 'abc' });
  assert.equal(resolveHash('#/khong-ton-tai').route, null, 'đường không tồn tại phải null');
  assert.equal(resolveHash('#/lam-bai/abc').route?.bare, true, 'phòng thi là bare route (R-003)');
  assert.deepEqual(resolveHash('#/lop-hoc/abc?tab=hs').params, { id: 'abc' });
});

test('url(): dựng địa chỉ từ bảng, external giữ nguyên', () => {
  assert.equal(url('dashboard'), '#/');
  assert.equal(url('klass', { id: 'abc' }), '#/lop-hoc/abc');
  assert.equal(url('classes', {}, { tao: '1' }), '#/lop-hoc?tao=1');
  assert.equal(url('pendingGrading', {}, { class: 'lop1', from: 'cho-cham' }), '#/cho-cham?class=lop1&from=cho-cham');
  assert.equal(url('code'), '/code/');
  assert.throws(() => url('khong-co'), /không có route/);
});

test('isActive(): tô đúng mục đang mở, /code/ không bao giờ sáng', () => {
  assert.equal(isActive(routeByKey('today'), '/'), true, 'Hôm nay sáng ở /');
  assert.equal(isActive(routeByKey('today'), '/lop-hoc'), false, 'Hôm nay KHÔNG sáng ở trang khác (nav-active 28/12: navMatchAlso [\'/\'] cũ khớp mọi trang)');
  assert.equal(isActive(routeByKey('dashboard'), '/'), true);
  assert.equal(isActive(routeByKey('dashboard'), '/lop-hoc'), false);
  assert.equal(isActive(routeByKey('library'), '/de/abc', 'nav'), true);
  assert.equal(isActive(routeByKey('library'), '/nhap-word', 'nav'), true);
  assert.equal(isActive(routeByKey('bank'), '/luyen/xyz', 'nav'), true);
  assert.equal(isActive(routeByKey('bank'), '/ngan-hang/abc', 'nav'), true);
  assert.equal(isActive(routeByKey('contests'), '/ky-thi/moi', 'nav'), true);
  assert.equal(isActive(routeByKey('contests'), '/vao-thi', 'bottom'), true, 'thanh dưới: Bài tập sáng ở /vao-thi');
  assert.equal(isActive(routeByKey('code'), '/'), false);
  assert.equal(isActive(routeByKey('code'), '/lop-hoc'), false);
  assert.equal(isActive(routeByKey('take'), '/lam-bai/abc', 'nav'), true);
});

/* ---------- Link đích sau đăng nhập (trường hợp a) — redirect.js ---------- */
test('em-next: lưu/quay lại đúng link, không ghi đè, bỏ qua trang auth và /', () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  saveNext('#/lam-bai/abc'); saveNext('#/lop-hoc'); // không ghi đè đích đã lưu
  assert.equal(takeNext(), '#/lam-bai/abc');
  assert.equal(takeNext(), null, 'takeNext lấy ra rồi xóa');
  saveNext('#/dang-nhap'); assert.equal(takeNext(), null, 'không lưu đích là trang đăng nhập');
  saveNext('#/dang-ky'); assert.equal(takeNext(), null);
  saveNext('#/'); assert.equal(takeNext(), null, 'không lưu đích là /');
  saveNext('#/ky-thi/abc'); clearNext(); assert.equal(takeNext(), null, 'clearNext xóa đích (đăng xuất)');
});

/* ---------- Handler nối dây ---------- */
test('positionalArgs(): mảng tham số vị trí theo thứ tự path', () => {
  assert.deepEqual(positionalArgs(routeByKey('klass'), { id: 'abc' }), ['abc']);
  assert.deepEqual(positionalArgs(routeByKey('wordImport'), {}), [undefined], 'tham số tùy chọn vắng -> [undefined] như regex cũ');
  assert.deepEqual(positionalArgs(routeByKey('wordImport'), { id: 'x' }), ['x']);
  assert.deepEqual(positionalArgs(routeByKey('dashboard'), {}), []);
});

test('import tĩnh: mọi tên import có tên trong các file đều được export ở file đích (chống lỗi module không nạp được)', () => {
  const exportsOf = f => {
    const s = src(f);
    const names = new Set([...s.matchAll(/export (?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g)].map(m => m[1]));
    for (const line of s.split('\n')) if (line.trimStart().startsWith('export const')) for (const m of line.matchAll(/([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
    for (const m of s.matchAll(/export \{([^}]*)\}/g)) for (const n of m[1].split(',')) { const t = n.trim().split(/\s+as\s+/); names.add(t[1] || t[0]); }
    return names;
  };
  for (const f of ['public/js/app.js', 'public/js/mobile.js', 'public/js/bell.js', 'public/js/core.js', 'public/js/student.js', 'public/js/teacher.js', 'public/js/daily.js']) {
    const s = src(f);
    for (const m of s.matchAll(/import \{([^}]*)\} from '(\.[^']*)'/g)) {
      const raw = m[2];
      const target = raw.endsWith('.js') || raw.endsWith('.mjs') ? raw : raw + '.js';
      const resolved = (f.slice(0, f.lastIndexOf('/') + 1) + target).replace(/\/\.\//g, '/');
      const ex = exportsOf(resolved);
      for (const n of m[1].split(',')) {
        const name = n.trim().split(/\s+as\s+/)[0].trim();
        if (name) assert.ok(ex.has(name), `${f} import '${name}' từ ${raw} nhưng ${resolved} không export`);
      }
    }
  }
});
test('mọi route đều có handler trong app.js (bảng R), trừ các ngoại lệ ghi rõ', () => {
  const app = src('public/js/app.js');
  const block = app.slice(app.indexOf('const R = ['), app.indexOf('];', app.indexOf('const R = [')));
  const res = [...block.matchAll(/\/\^(.+?)\$\//g)].map(m => new RegExp('^' + m[1] + '$'));
  assert.ok(res.length >= 40, 'bảng R phải có ít nhất 40 regex, hiện có ' + res.length);
  const sample = r => r.path.replace(/:([A-Za-z_$][\w$]*)\?/g, 'abc').replace(/:([A-Za-z_$][\w$]*)/g, 'abc');
  const NO_HANDLER = {
    login: 'trang auth, xử lý inline trong go()',
    register: 'trang auth, xử lý inline trong go()',
    code: 'external, không qua go()',
  };
  for (const r of ROUTES) {
    if (NO_HANDLER[r.key]) continue;
    assert.ok(res.some(re => re.test(sample(r))), 'app.js R thiếu route ' + r.key + ' (' + r.path + ')');
  }
  assert.ok(res.some(re => re.test('/')), 'R phải có route /');
});

/* ---------- Không còn địa chỉ cứng ---------- */
test('mã nguồn: chuyển hướng do redirect.js + ALIASES giữ (đợt 1); routes.js chỉ còn bảng + url()/goTo()', () => {
  // app.js/core.js lấy saveNext/takeNext/clearNext từ redirect.js, không
  // từ routes.js nữa; alias /xep-hang -> tab Chăm học nằm ở ALIASES.
  assert.ok(src('public/js/app.js').includes("from './redirect.js'"), 'app.js: saveNext/takeNext lấy từ redirect.js');
  assert.ok(src('public/js/app.js').includes('saveNext(location.hash)'), 'app.js: khách mở link trong phải saveNext');
  assert.ok(src('public/js/app.js').includes('takeNext()'), 'app.js: phải takeNext sau đăng nhập');
  assert.ok(src('public/js/app.js').includes('knownRoute(path)'), 'app.js: khách chỉ saveNext khi là route thật (knownRoute)');
  assert.ok(src('public/js/app.js').includes("'/xep-hang': '/bang-vang?tab=cham-hoc'"), 'app.js: /xep-hang alias về tab Chăm học');
  assert.ok(src('public/js/app.js').includes('history.replaceState'), 'alias phải replaceState (không kẹt nút Quay lại)');
  assert.ok(src('public/js/app.js').includes("url('dashboard')"), 'logo dùng url() cho trang đầu');
  assert.ok(src('public/js/core.js').includes("from './redirect.js'"), 'core.js: 401 saveNext lấy từ redirect.js');
  assert.ok(src('public/js/core.js').includes('saveNext(location.hash)'), 'core.js: 401 phải saveNext trước khi về đăng nhập');
  assert.ok(src('public/js/streak-ui.js').includes("url('streak')"), 'chip chuỗi link về trang chuỗi qua url()');
  assert.ok(src('public/js/app.js').includes("import { url, goTo } from './routes.js'"), 'app.js import url/goTo từ routes.js (logo, đăng nhập, palette)');
  assert.ok(!src('public/js/core.js').includes("from './routes.js'"), 'core.js không còn import routes.js');
});

test('mã nguồn: go() tách ba trường hợp; mobile.js + bell.js giữ bản live; server 302 cục bộ', () => {
  const app = src('public/js/app.js');
  assert.ok(app.includes('saveNext(location.hash)'), 'go(): khách mở link trong phải saveNext');
  assert.ok(app.includes('takeNext()'), 'go()/loginPage: phải takeNext sau đăng nhập');
  assert.ok(app.includes('history.replaceState'), 'alias phải replaceState (không kẹt nút Quay lại)');
  assert.ok(app.includes("t('app.forbidden')") && app.includes("t('app.not_found')"), 'go() phải có cả trang không-đủ-quyền và không-tìm-thấy');
  assert.ok(app.includes("import './mobile.js'"), 'app.js nạp mobile.js');
  assert.ok(app.includes("data-g=\"back\"") && app.includes("data-g=\"find\""), 'trang lỗi phải có nút Quay lại + Tìm nhanh');
  // mobile.js/bell.js giữ bản live (menu + link viết tay đã kiểm chứng);
  // routes.js không phải nguồn duy nhất cho hai file này trong lần gộp này.
  const mob = src('public/js/mobile.js');
  assert.ok(mob.includes('NAV_S') && mob.includes('MORE_T') && mob.includes('CREATE'), 'mobile.js giữ danh sách menu live');
  assert.ok(!mob.includes("'Trang chủ'") && !mob.includes('"Trang chủ"'), 'mobile.js không còn chuỗi cứng "Trang chủ"');
  const bell = src('public/js/bell.js');
  assert.ok(bell.includes("link('/hom-nay')"), 'bell.js: link chân bảng về Hôm nay');
  assert.ok(bell.includes('link(`/tu-luan/'), 'bell.js dùng link() cho đích thông báo');
  // Máy chủ: serverTarget định nghĩa cục bộ trong server/index.mjs (đợt 1),
  // HASH_ALIAS giữ /xep-hang -> tab Chăm học; không import từ routes.js.
  const srv = src('server/index.mjs');
  assert.ok(srv.includes('function serverTarget(pathname)'), 'server có serverTarget cục bộ');
  assert.ok(srv.includes("serverTarget(path)"), 'server dùng serverTarget cho đường không #');
  assert.ok(srv.includes("'xep-hang': '#/bang-vang?tab=cham-hoc'"), 'server: /xep-hang 302 về tab Chăm học');
  assert.ok(!srv.includes("from '../public/js/routes.js'"), 'server không import routes.js');
});

/* ---------- Máy chủ thật: 302 / 404 ---------- */
const PORT = 4800 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-routes-')); let srv;
const get = p => fetch(B + p, { redirect: 'manual' });
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-kiem-thu' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('máy chủ: đường không # chuyển 302 đúng trang, giữ query', async () => {
  const cases = [['/tong-quan', '/#/'], ['/hom-nay', '/#/hom-nay'], ['/de-hom-nay', '/#/hom-nay'], ['/lop-hoc', '/#/lop-hoc'], ['/dang-nhap', '/#/dang-nhap'], ['/cho-cham?class=abc', '/#/cho-cham?class=abc'], ['/xep-hang', '/#/bang-vang?tab=cham-hoc']];
  for (const [path, loc] of cases) {
    const r = await get(path);
    assert.equal(r.status, 302, path + ' phải 302');
    assert.equal(r.headers.get('location'), loc, path + ' sai Location');
  }
});

test('máy chủ: tệp thiếu vẫn 404 thật; /api/ sai không chuyển hướng (GET 405, POST 404); / và /code/ vẫn 200', async () => {
  for (const p of ['/xyz', '/logo-thieu.png']) {
    const r = await get(p);
    assert.equal(r.status, 404, p + ' phải 404, nhận ' + r.status);
  }
  // /api/ chỉ nhận POST: GET sai phương thức trả 405 (hành vi cũ, không
  // phải chuyển hướng); POST tên API không có trả 404.
  assert.equal((await get('/api/xyz')).status, 405);
  for (const p of ['/api/xyz', '/api/khong-co']) {
    const r = await fetch(B + p, { method: 'POST', headers: { 'X-EduMax': '1' }, body: '{}' });
    assert.equal(r.status, 404, p + ' POST phải 404, nhận ' + r.status);
  }
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/code/')).status, 200);
  assert.equal((await get('/js/routes.js')).status, 200);
});
