// Tô mục menu đang mở (app.js, go()): suy ra từ bảng đường dẫn duy nhất
// (public/js/routes.js) qua isActive(). Link ngoài hash như /code/ không
// bao giờ được tô đang mở — isActive() trả false với route external.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isActive, navRoutes, routeByKey } from '../public/js/routes.js';

const lit = (role, path) => navRoutes(role).filter(r => isActive(r, path, 'nav')).map(r => r.path);

test('mã nguồn app.js tô menu bằng khớp hash (bản live) + Hôm nay sáng ở /', () => {
  const src = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const line = src.split('\n').find(l => l.includes("$$('.nav a').forEach"));
  assert.ok(line, 'không tìm thấy vòng tô menu trong app.js');
  // Bản live tô bằng a.hash (không dùng isActive/data-r); giữ nguyên khi gộp.
  assert.ok(line.includes('a.hash'), 'vòng tô menu phải đọc a.hash: ' + line);
  assert.ok(line.includes("p === '/hom-nay' && path === '/'"), 'Hôm nay phải sáng khi ở /: ' + line);
});

test('/code/ không bao giờ sáng, ở mọi trang, cả hai vai trò', () => {
  const paths = ['/', '/lop-hoc', '/thu-vien', '/ky-thi', '/bo-de/0501', '/de/abc', '/nhap-word', '/luyen/xyz', '/ngan-hang/abc', '/lop-hoc/10a1', '/ky-thi/moi', '/tai-lieu', '/bang-vang'];
  for (const role of ['t', 's']) for (const path of paths) {
    assert.ok(!lit(role, path).includes('/code/'), `/code/ sáng ở ${path} (${role}): ` + JSON.stringify(lit(role, path)));
  }
  for (const path of paths) assert.equal(isActive(routeByKey('code'), path), false, '/code/ sáng ở ' + path);
});

test('chỉ đúng 1 mục sáng ở mỗi trang chính', () => {
  assert.deepEqual(lit('t', '/'), ['/hom-nay'], 'Hôm nay sáng ở /');
  assert.deepEqual(lit('t', '/hom-nay'), ['/hom-nay']);
  assert.deepEqual(lit('t', '/lop-hoc'), ['/lop-hoc']);
  assert.deepEqual(lit('t', '/thu-vien'), ['/thu-vien']);
  assert.deepEqual(lit('t', '/ky-thi'), ['/ky-thi']);
  assert.deepEqual(lit('t', '/luyen-de'), ['/luyen-de']);
  assert.deepEqual(lit('t', '/tai-lieu'), ['/tai-lieu']);
  assert.deepEqual(lit('t', '/bang-vang'), ['/bang-vang']);
  assert.deepEqual(lit('s', '/'), ['/hom-nay'], 'Hôm nay sáng ở /');
  assert.deepEqual(lit('s', '/hom-nay'), ['/hom-nay']);
  assert.deepEqual(lit('s', '/ky-thi'), ['/ky-thi']);
  assert.deepEqual(lit('s', '/luyen-de'), ['/luyen-de']);
});

test('ngoại lệ giữ nguyên: /thu-vien sáng ở /de/... và /nhap-word; /luyen-de sáng ở /luyen/... và /ngan-hang/...', () => {
  assert.deepEqual(lit('t', '/de/abc'), ['/thu-vien']);
  assert.deepEqual(lit('t', '/nhap-word'), ['/thu-vien']);
  assert.deepEqual(lit('t', '/nhap-word/xyz'), ['/thu-vien']);
  assert.deepEqual(lit('t', '/luyen/xyz'), ['/luyen-de']);
  assert.deepEqual(lit('t', '/ngan-hang/abc'), ['/luyen-de']);
  assert.deepEqual(lit('t', '/lop-hoc/10a1'), ['/lop-hoc']);
  assert.deepEqual(lit('t', '/ky-thi/moi'), ['/ky-thi']);
  assert.deepEqual(lit('t', '/bo-de/0501'), [], 'trang bộ đề không thuộc mục menu nào');
});
