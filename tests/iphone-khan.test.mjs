// Lỗi iPhone 27/12 (R-024): bấm đề / bấm link chết thì hiện trang lỗi nhưng thanh
// trên giữ tên trang cũ; chuông điện thoại sai icon + badge 0 vẫn hiện; thanh
// dưới ghi "Trang chủ" và không sáng mục nào ở #/hom-nay.
// Kiểm tra ở mức mã nguồn (theo mẫu nav-active.test.mjs) + đọc bảng route thật
// trong app.js: mọi link trên điện thoại phải khớp route hoặc redirect.
// Chạy một file một mình: node --test tests/iphone-khan.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const appJs = src('../public/js/app.js'), mobJs = src('../public/js/mobile.js');
const teaJs = src('../public/js/teacher.js'), examJs = src('../public/js/exam.js');
const bellJs = src('../public/js/bell.js'), coreJs = src('../public/js/core.js');
const mobCss = src('../public/mobile.css'), indexHtml = src('../public/index.html');

/* ---------- Bảng route thật trong app.js ---------- */
// Rút từng regex literal trong `const R = [...]` bằng cách quét tới dấu `/`
// đóng không có `\` trước nó (literal chứa `\/` nên không cắt bằng regex được),
// rồi đọc vai trò (phần tử thứ 3, mặc định 'sta') ở cuối mỗi mục.
const rBlock = appJs.slice(appJs.indexOf('const R = ['), appJs.indexOf('];', appJs.indexOf('const R = [')));
const routes = [];
for (let i = 0; i < rBlock.length; i++) {
  if (rBlock[i] !== '/' || rBlock[i + 1] !== '^') continue;
  let j = i + 2;
  while (j < rBlock.length && !(rBlock[j] === '/' && rBlock[j - 1] !== '\\')) j++;
  const re = eval(rBlock.slice(i, j + 1));
  const next = rBlock.indexOf('/^', j + 1);
  const seg = rBlock.slice(j + 1, next === -1 ? rBlock.length : next);
  // Vai trò là phần tử cuối của mục: 'a' / 'sta' … đứng ngay trước `]` (có thể
  // kèm `, 1` ở mục /lam-bai). Hàm trong mục có chuỗi 'student'/'teacher'
  // nhưng không đứng trước `]` nên không nhầm được.
  const roles = (seg.match(/,\s*'([a-z]+)'\s*(?:,\s*\d+)?\s*\]/) || [])[1] || 'sta';
  routes.push({ re, roles });
  i = j;
}
assert.ok(routes.length > 30, 'đọc được quá ít route từ app.js: ' + routes.length);
const hit = p => routes.find(r => r.re.test(p));
const can = (p, role) => { const r = hit(p); return !!r && r.roles.includes(role); };

test('route: mọi đường trong luồng đề của GV đều khớp route', () => {
  for (const p of ['/thu-vien', '/de/abc-123', '/de/abc-123/sua', '/de/moi', '/luyen/abc-123', '/ky-thi/moi', '/ky-thi/abc-123', '/bo-de/abc-123', '/ngan-hang/abc-123', '/nhap-word/abc-123', '/ket-qua/abc-123', '/lam-bai/abc-123', '/vao-thi/ABC123', '/tu-luan/abc-123/cham/xyz', '/cham/abc-123/xyz', '/lop-hoc/abc-123'])
    assert.ok(hit(p), p + ' không khớp route nào');
  for (const p of ['/hom-nay']) assert.ok(hit(p), p + ' không khớp route (mục 2 đợt 10)');
  // Gộp Xếp hạng vào Bảng vàng (ĐỢT 1 lỗi 2, 28/12): /xep-hang không còn
  // route — go() chuyển sang tab Chăm học của #/bang-vang.
  assert.ok(!hit('/xep-hang'), '/xep-hang vẫn khớp route — phải gỡ route');
  assert.ok(appJs.includes("'/xep-hang': '/bang-vang?tab=cham-hoc'"), '/xep-hang phải là alias trong ALIASES của go() (mẫu mục 4)');
  assert.ok(!appJs.includes("location.hash = '#/bang-vang?tab=cham-hoc'"), 'alias /xep-hang không được gán location.hash (kẹt nút Quay lại) — phải dùng replaceState');
  // Bỏ "Đề hôm nay" (28/12): /de-hom-nay không còn route — go() chuyển về /hom-nay.
  assert.ok(!hit('/de-hom-nay'), '/de-hom-nay vẫn khớp route — phải gỡ route');
  assert.ok(appJs.includes("if (path === '/de-hom-nay')") && appJs.includes('link(PATHS.today)'), '/de-hom-nay phải redirect về Hôm nay trong go()');
});

test('route: Học tập hợp tác đã nối route — /du-an và /hoi-dap mở được (28/12)', () => {
  // Trước collab: 4 hash này chết, phải redirect/ẩn tab. Nay đã có route thật.
  for (const p of ['/du-an', '/du-an/moi', '/du-an/abc-123', '/hoi-dap/abc-123'])
    assert.ok(hit(p), p + ' không khớp route nào');
  // Quyền: xem dự án + hỏi đáp cho cả 3 vai trò; tạo/sửa dự án chỉ GV + quản trị.
  assert.ok(can('/du-an', 's') && can('/du-an', 't') && can('/du-an', 'a'), '/du-an phải cho cả 3 vai trò');
  assert.ok(can('/du-an/moi', 't') && can('/du-an/moi', 'a') && !can('/du-an/moi', 's'), '/du-an/moi chỉ GV + quản trị');
  assert.ok(can('/hoi-dap/abc-123', 's') && can('/hoi-dap/abc-123', 't'), '/hoi-dap/:id phải cho HS + GV');
});

test('route: /nguoi-dung và /duyet-de chỉ cho admin (ROLE-BLOCK với GV)', () => {
  for (const p of ['/nguoi-dung', '/duyet-de']) {
    assert.ok(can(p, 'a'), p + ' phải cho admin');
    assert.ok(!can(p, 't'), p + ' phải chặn giáo viên');
    assert.ok(!can(p, 's'), p + ' phải chặn học sinh');
  }
});

test('redirect: hash collab cũ KHÔNG còn redirect — đã có route thật (28/12)', () => {
  // Lệnh redirect R-024 đã gỡ khi nối route collab; /du-an và /hoi-dap không
  // được chuyển về trang lớp / Hôm nay nữa.
  assert.ok(!/\/\^\\\/(du-an\|hoi-dap)/.test(appJs), 'app.js vẫn còn redirect cũ cho /du-an|/hoi-dap');
  assert.ok(appJs.includes("import * as C from './collab.js'"), 'app.js chưa import collab.js');
  assert.ok(appJs.includes("['/du-an', 'users', 'collab.du_an_nhom']"), 'menu chưa có mục Dự án nhóm');
});

/* ---------- Tiêu đề trang lỗi ---------- */
test('trang lỗi đổi tiêu đề, không giữ tên đề cũ', () => {
  const nf = appJs.indexOf("t('app.not_found')");
  assert.ok(nf > 0);
  const branch = appJs.slice(appJs.indexOf('if (!hit'), appJs.indexOf('if (!hit') + 700);
  assert.ok(branch.includes("document.title = tStr('app.not_found')"), 'nhánh not-found phải gán document.title trước return: ' + branch.slice(0, 200));
  assert.ok(branch.includes("t('app.not_found_path'"), 'trang lỗi phải ghi địa chỉ đã mở');
  assert.ok(branch.includes('data-g="back"'), 'trang lỗi phải có nút Quay lại');
  assert.ok(branch.includes("t('app.back_today')"), 'trang lỗi phải có nút Về Hôm nay');
  assert.ok(appJs.includes("document.title = tStr('app.load_failed')"), 'nhánh tải lỗi cũng phải đổi tiêu đề');
  assert.ok(appJs.includes('back: () =>'), 'G.back (nút Quay lại) chưa có trong app.js');
});

/* ---------- Thanh dưới điện thoại ---------- */
// NAV_S/NAV_T/MORE_*/CREATE trong mobile.js nay là HÀM trả mảng (song ngữ
// toàn bộ f5149326, 27/12: nhãn tStr() phải tính lúc vẽ theo ngôn ngữ hiện
// tại, không thể đóng cứng lúc nạp module). grab() eval ra hàm rồi GỌI.
// link/PATHS/tStr là tên dùng trong file nên phải có sẵn dưới dạng biến
// thường khi eval; tStr stub trả đúng khóa để assert nhãn theo khóa.
const link = p => '#' + p;
const PATHS = { today: '/hom-nay', classes: '/lop-hoc', klass: id => '/lop-hoc/' + id, users: '/nguoi-dung', review: '/duyet-de' };
const tStr = k => k;
const grab = name => { const s = mobJs.slice(mobJs.indexOf(`const ${name} = `)); return eval(s.slice(0, s.indexOf('];') + 2).replace(`const ${name} = `, '')); };
const NAV_S = grab('NAV_S'), NAV_T = grab('NAV_T');
const MORE_S = grab('MORE_S'), MORE_T = grab('MORE_T'), MORE_A = grab('MORE_A');
const litMob = (nav, more, p) => {
  const on = nav.filter(x => !x.plus && x.match(p)).map(x => x.h);
  if (on.length) return on;
  // Nút "Thêm" sáng khi trang nằm trong một mục của nó — kể cả trang con không
  // có địa chỉ trùng tiền tố (giống quy tắc tô menu desktop trong app.js:
  // /de/* và /nhap-word* thuộc "Đề của tôi", /luyen/* và /ngan-hang/* thuộc
  // "Ngân hàng đề chung").
  const inMore = more.some(([h]) => p === h || p.startsWith(h + '/') || (h === '/thu-vien' && /^\/(de|nhap-word)/.test(p)) || (h === '/luyen-de' && /^\/(luyen|ngan-hang)\//.test(p)));
  return inMore ? ['more'] : [];
};
test('thanh dưới: mục đầu là Hôm nay, trỏ #/hom-nay, sáng ở cả / và /hom-nay', () => {
  // Nhãn là chuỗi thường qua tStr() — t() trả Raw object, gán vào template
  // literal thường sẽ hiện "[object Object]" trên thanh dưới. Từ song ngữ
  // toàn bộ (f5149326) mỗi mục mang sẵn `label: tStr('khóa')` (không còn
  // trường `i18n` + `tStr(it.i18n)` lúc vẽ), và ensureNav vẽ `${it.label}`.
  assert.ok(mobJs.includes("label: tStr('mobile.today')"), 'mục Hôm nay phải có label: tStr(mobile.today)');
  assert.ok(mobJs.includes('${it.label}'), 'thanh dưới phải vẽ ${it.label} (chuỗi thường), không phải t(it.i18n)');
  assert.ok(!mobJs.includes('it.i18n'), 'mobile.js không còn dùng it.i18n (hình cũ đã bỏ)');
  for (const nav of [NAV_S(), NAV_T()]) {
    assert.equal(nav[0].h, '/hom-nay');
    assert.equal(nav[0].label, 'mobile.today');
    assert.ok(nav[0].match('/'), 'Hôm nay phải sáng ở /');
    assert.ok(nav[0].match('/hom-nay'), 'Hôm nay phải sáng ở /hom-nay');
    assert.ok(!nav[0].match('/lop-hoc'), 'Hôm nay không được sáng ở trang khác');
    for (const x of nav) if (!x.plus) assert.equal(typeof x.label, 'string', 'nhãn mục thanh dưới phải là chuỗi thường, không phải Raw: ' + x.h);
  }
  // Hồi quy lỗi hai dấu # (R-024): h trong NAV KHÔNG được bắt đầu bằng '#'
  // vì template đã thêm '#' — href="##/..." khiến bấm thanh dưới rơi vào
  // trang "Không tìm thấy trang" (đã tái hiện bằng click thật trên Chromium).
  for (const nav of [NAV_S(), NAV_T()]) for (const x of nav)
    if (x.h) assert.ok(x.h.startsWith('/') && !x.h.startsWith('#'), 'h thanh dưới sai: ' + x.h);
});
test('thanh dưới: sáng đúng tối đa 1 mục ở mọi trang chính, cả mở bằng địa chỉ trực tiếp', () => {
  const navT = NAV_T(), navS = NAV_S(), moreT = MORE_T(), moreS = MORE_S();
  const paths = ['/', '/hom-nay', '/lop-hoc', '/lop-hoc/abc', '/ky-thi', '/ky-thi/moi', '/ky-thi/abc', '/luyen-de', '/luyen/abc', '/ngan-hang/abc', '/tai-lieu', '/tai-lieu/abc', '/de/abc', '/de-hom-nay', '/xep-hang', '/bo-de/abc', '/thu-vien'];
  for (const p of paths) {
    assert.ok(litMob(navT, moreT, p).length <= 1, `GV sáng ${litMob(navT, moreT, p)} ở ${p}`);
    assert.ok(litMob(navS, moreS, p).length <= 1, `HS sáng ${litMob(navS, moreS, p)} ở ${p}`);
  }
  assert.deepEqual(litMob(navT, moreT, '/'), ['/hom-nay']);
  assert.deepEqual(litMob(navT, moreT, '/hom-nay'), ['/hom-nay']);
  assert.deepEqual(litMob(navS, moreS, '/hom-nay'), ['/hom-nay']);
  assert.deepEqual(litMob(navT, moreT, '/de/abc'), ['more'], 'trang đề thuộc "Đề của tôi" trong Thêm');
  assert.deepEqual(litMob(navT, moreT, '/nhap-word'), ['more']);
  assert.deepEqual(litMob(navT, moreT, '/luyen/abc'), ['more'], 'trang luyện thuộc "Ngân hàng đề chung" trong Thêm');
  assert.deepEqual(litMob(navS, moreS, '/luyen/abc'), ['/luyen-de']);
});
test('mọi link trong NAV/MORE/CREATE trên điện thoại đều khớp route hoặc redirect', () => {
  const hrefs = new Set();
  for (const nav of [NAV_S(), NAV_T()]) for (const x of nav) if (x.h) hrefs.add(x.h.replace(/^#/, '').split('?')[0]);
  for (const more of [MORE_S(), MORE_T(), MORE_A()]) for (const [h] of more) hrefs.add(h.split('?')[0]);
  const create = grab('CREATE')();
  for (const [h] of create) hrefs.add(h.split('?')[0]);
  for (const h of hrefs) assert.ok(hit(h), 'link điện thoại chết: ' + h);
});

/* ---------- Chuông điện thoại ---------- */
test('chuông điện thoại dùng icon chuông, không phải bong bóng chat', () => {
  assert.ok(bellJs.includes('export const BELL'), 'bell.js phải export BELL');
  assert.ok(mobJs.includes('raw(BELL)'), 'mobile.js phải dùng raw(BELL)');
  assert.ok(!/mbell[\s\S]{0,200}ic\('chat'\)/.test(mobJs), 'nút chuông điện thoại vẫn dùng ic(chat)');
});
test('badge chuông ẩn hẳn khi bằng 0 ([hidden] không bị display:grid ghi đè)', () => {
  assert.ok(/\.mbell \.bdg\[hidden\]\s*\{\s*display:\s*none/.test(mobCss), 'mobile.css thiếu quy tắc .mbell .bdg[hidden]{display:none}');
});

/* ---------- Trang đề + trang lớp ---------- */
test('trang đề: view() tải đề trước khi vẽ (lỗi "e is not defined" không tái phát)', () => {
  const v = examJs.slice(examJs.indexOf('export async function view'));
  assert.ok(v.includes("const e = await api('exam', { id }), ks ="), 'view() thiếu dòng tải đề');
  assert.ok(v.indexOf("const e = await api('exam'") < v.indexOf('const fb = e.questions'), 'phải tải đề trước khi dùng e.questions');
});
test('trang lớp: tab Dự án & Hỏi đáp đã mở lại khi collab nối route (28/12)', () => {
  assert.ok(teaJs.includes("['duan', t('teacher.du_an_hoi_dap')]"), 'tab duan chưa có trong danh sách tab');
  assert.ok(!teaJs.includes("k === 'duan' ||"), 'guard vẫn ép ?tab=duan về Tổng quan');
  // views.duan + loadProj đã nối lại: tab mở được, ?tab=duan ở lại tab.
});
test('banner trang chủ GV: link /nguoi-dung và /duyet-de chỉ admin thấy', () => {
  assert.ok(teaJs.includes("st.me.role === 'admin' && (h.pendingUsers || h.pendingExams)"), 'banner chưa khóa link chờ duyệt cho admin');
  assert.ok(teaJs.includes('link(PATHS.users)') && teaJs.includes('link(PATHS.review)'), 'banner phải dùng link()/PATHS');
});

/* ---------- Cache-busting, phiên bản, i18n ---------- */
test('index.html gắn ?v= vào file app để chẩn đoán cache', () => {
  for (const f of ['/style.css', '/mobile.css', '/theme.js', '/js/app.js', '/js/music.js'])
    assert.ok(indexHtml.includes(`${f}?v=`), 'thiếu ?v= ở ' + f);
  assert.ok(mobJs.includes("const APP_VERSION = '2026.12.30-chamhangloat.1'"), 'thiếu APP_VERSION trong mobile.js');
  assert.ok(mobJs.includes('phiên bản ${APP_VERSION}'), 'mục Thêm chưa hiện số phiên bản');
});
test('khóa dịch mới có đủ cả hai ngôn ngữ', async () => {
  const shell = (await import('../public/i18n/frag.shell.js')).default;
  for (const k of ['app.not_found_path', 'app.back_today', 'mobile.today'])
    assert.ok(shell.vi[k] && shell.en[k], 'thiếu khóa ' + k);
  assert.ok(src('../public/i18n/vi.js').includes("'common.back'"), 'thiếu common.back (vi)');
  assert.ok(src('../public/i18n/en.js').includes("'common.back'"), 'thiếu common.back (en)');
});
test('hàm link dùng chung tồn tại trong core.js', () => {
  assert.ok(coreJs.includes('export const PATHS'), 'core.js thiếu PATHS');
  assert.ok(coreJs.includes("export const link = p => '#' + p"), 'core.js thiếu link()');
  assert.ok(appJs.includes('link, PATHS'), 'app.js chưa import link/PATHS');
});
