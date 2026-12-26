// Tô mục menu đang mở (app.js, go()): link ngoài hash như /code/ không bao giờ
// được tô đang mở — trước đây a.hash rỗng làm path.startsWith('/') đúng mọi trang.
// Kiểm tra bằng mô phỏng: vị từ dưới đây sao chép đúng biểu thức trong app.js
// (dòng đánh dấu trong go()), cộng kiểm tra mã nguồn thật có guard !a.hash.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Biểu thức `on` trong app.js (go()). hash là a.hash của link ('#/thu-vien',
// '' với link /code/), path là đường dẫn hiện tại (đã bỏ '#').
const navOn = (hash, path) => {
  const p = hash.slice(1);
  return !hash ? false : p === '/' ? path === '/' : path === p || path.startsWith(p + '/') || (p === '/thu-vien' && /^\/(de|nhap-word)/.test(path)) || (p === '/luyen-de' && /^\/(luyen|ngan-hang)\//.test(path));
};
// Vị từ CŨ (trước khi sửa, không có guard) — để chứng minh lỗi đã thật sự tồn tại.
const navOnOld = (hash, path) => {
  const p = hash.slice(1);
  return p === '/' ? path === '/' : path === p || path.startsWith(p + '/') || (p === '/thu-vien' && /^\/(de|nhap-word)/.test(path)) || (p === '/luyen-de' && /^\/(luyen|ngan-hang)\//.test(path));
};
// Menu giáo viên / học sinh sau khi nối dây Phòng code (WIRING.md): /code/ nằm
// sau /luyen-de, render href tuyệt đối nên a.hash rỗng.
const NAV_T = ['/', '/lop-hoc', '/thu-vien', '/ky-thi', '/tu-luan', '/tai-lieu', '/luyen-de', '/code/', '/bang-vang', '/gop-y', '/mon-hoc', '/thung-rac'];
const NAV_S = ['/', '/lop-hoc', '/ky-thi', '/vao-thi', '/luyen-de', '/code/', '/bang-vang', '/so-cau-sai', '/tu-luan', '/tai-lieu', '/ket-qua', '/gop-y'];
const hashOf = p => p === '/code/' ? '' : '#' + p;
const lit = (nav, path) => nav.filter(p => navOn(hashOf(p), path));

test('mã nguồn app.js có guard !a.hash trong vòng tô menu', () => {
  const src = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const line = src.split('\n').find(l => l.includes("$$('.nav a').forEach"));
  assert.ok(line, 'không tìm thấy vòng tô menu trong app.js');
  assert.ok(line.includes('!a.hash ? false'), 'vòng tô menu thiếu guard !a.hash ? false: ' + line);
});

test('/code/ không bao giờ sáng, ở mọi trang, cả hai vai trò', () => {
  const paths = ['/', '/lop-hoc', '/thu-vien', '/ky-thi', '/bo-de/0501', '/de/abc', '/nhap-word', '/luyen/xyz', '/ngan-hang/abc', '/lop-hoc/10a1', '/ky-thi/moi', '/tai-lieu', '/bang-vang'];
  for (const nav of [NAV_T, NAV_S]) for (const path of paths) {
    assert.ok(!lit(nav, path).includes('/code/'), `/code/ sáng ở ${path}: ` + JSON.stringify(lit(nav, path)));
  }
});

test('chỉ đúng 1 mục sáng ở mỗi trang chính', () => {
  assert.deepEqual(lit(NAV_T, '/'), ['/']);
  assert.deepEqual(lit(NAV_T, '/lop-hoc'), ['/lop-hoc']);
  assert.deepEqual(lit(NAV_T, '/thu-vien'), ['/thu-vien']);
  assert.deepEqual(lit(NAV_T, '/ky-thi'), ['/ky-thi']);
  assert.deepEqual(lit(NAV_T, '/luyen-de'), ['/luyen-de']);
  assert.deepEqual(lit(NAV_T, '/tai-lieu'), ['/tai-lieu']);
  assert.deepEqual(lit(NAV_T, '/bang-vang'), ['/bang-vang']);
  assert.deepEqual(lit(NAV_S, '/'), ['/']);
  assert.deepEqual(lit(NAV_S, '/ky-thi'), ['/ky-thi']);
  assert.deepEqual(lit(NAV_S, '/luyen-de'), ['/luyen-de']);
});

test('ngoại lệ cũ giữ nguyên: /thu-vien sáng ở /de/... và /nhap-word; /luyen-de sáng ở /luyen/... và /ngan-hang/...', () => {
  assert.deepEqual(lit(NAV_T, '/de/abc'), ['/thu-vien']);
  assert.deepEqual(lit(NAV_T, '/nhap-word'), ['/thu-vien']);
  assert.deepEqual(lit(NAV_T, '/nhap-word/xyz'), ['/thu-vien']);
  assert.deepEqual(lit(NAV_T, '/luyen/xyz'), ['/luyen-de']);
  assert.deepEqual(lit(NAV_T, '/ngan-hang/abc'), ['/luyen-de']);
  assert.deepEqual(lit(NAV_T, '/lop-hoc/10a1'), ['/lop-hoc']);
  assert.deepEqual(lit(NAV_T, '/ky-thi/moi'), ['/ky-thi']);
  assert.deepEqual(lit(NAV_T, '/bo-de/0501'), [], 'trang bộ đề không thuộc mục menu nào');
});

test('lỗi cũ: không có guard thì /code/ sáng ở mọi trang', () => {
  for (const path of ['/', '/lop-hoc', '/thu-vien', '/ky-thi', '/bo-de/0501']) {
    assert.equal(navOnOld('', path), true, 'lỗi cũ không tái hiện ở ' + path);
  }
});
