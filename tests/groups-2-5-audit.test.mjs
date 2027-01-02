// Rà soát tự động Nhóm 2–5 & kiểm quyền API (DATA_DIR tạm, 100% tài khoản giả)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { GAMES_108, SAMPLE_PACKS_BY_ENGINE } from '../server/arena-catalog.mjs';

test('Kiểm tra mã nguồn Nhóm 2–5 (Đấu trường, Hôm nay, Lớp học, Người dùng)', () => {
  // Nhóm 2: Đấu trường
  const g29 = GAMES_108.find(g => g.id === 29);
  assert.equal(g29.status, 'wip', 'Trò #29 Ném xiên trúng đích chưa đủ mô phỏng -> phải ở trạng thái wip');
  for (const eid of [1, 2, 5, 14]) {
    assert.ok(SAMPLE_PACKS_BY_ENGINE[eid].cau.length >= 10, `Bộ mẫu bộ máy #${eid} phải có ít nhất 10 câu`);
  }
  const a108Src = readFileSync(join(process.cwd(), 'public/js/arena-108.js'), 'utf8');
  assert.ok(!a108Src.includes('Hoàn thiện trọn bộ'), 'Không ghi Hoàn thiện 108/108 khi còn trò Đang làm');
  assert.ok(a108Src.includes('Học sinh thấy trò này'), 'Có nhãn rõ Học sinh thấy trò này');
  assert.ok(a108Src.includes('sigOf(prev) === sigOf(stt)'), 'Không vẽ lại toàn trang mỗi giây khi đang chơi');
  const aClassSrc = readFileSync(join(process.cwd(), 'public/js/arena-class.js'), 'utf8');
  assert.ok(!aClassSrc.includes("api('exams')"), 'Không gọi endpoint /api/exams không tồn tại (gây lỗi 404 Console)');
  assert.ok(aClassSrc.includes('Kho Lý thuyết đang trống'), 'Kho Lý thuyết trống phải có hướng dẫn cách thêm');

  // Nhóm 3: Hôm nay & Điều hướng
  const appSrc = readFileSync(join(process.cwd(), 'public/js/app.js'), 'utf8');
  assert.ok(appSrc.includes('/phong-code'), 'Đã nối đường dẫn #/phong-code');
  assert.ok(!appSrc.includes('mountTetBanner(m,'), 'Không nhân đôi dải đỏ Tết lên mọi trang');
  const dailySrc = readFileSync(join(process.cwd(), 'public/js/daily.js'), 'utf8');
  assert.ok(dailySrc.includes('Chưa từng đăng nhập') && dailySrc.includes('dismissBanner'), 'Tách Chưa từng đăng nhập và có nút đóng banner vĩnh viễn');
  const vibSrc = readFileSync(join(process.cwd(), 'public/js/today-vibrant.js'), 'utf8');
  assert.ok(vibSrc.includes('Tắt hiệu ứng (Yên tĩnh)'), 'Nút hiệu ứng ghi đúng trạng thái');

  // Nhóm 4: Lớp học & Người dùng
  const tcSrc = readFileSync(join(process.cwd(), 'public/js/teacher.js'), 'utf8');
  assert.ok(!tcSrc.includes('Tài liệu & TB') && !tcSrc.includes('Phân tích & CĐ'), 'Không dùng viết tắt khó hiểu trong tab lớp');
  assert.ok(tcSrc.includes('moreTabs') && tcSrc.includes('Tất cả trường') && tcSrc.includes('Tất cả giáo viên'), 'Gộp tab phụ vào Thêm và có bộ lọc Trường/GV cho Admin');
  const cssSrc = readFileSync(join(process.cwd(), 'public/style.css'), 'utf8');
  assert.ok(cssSrc.includes('.cellbtn') && cssSrc.includes('main#main:focus{outline:none}'), 'Tên HS dạng liên kết và bỏ đường viền xanh thừa');
  const uhSrc = readFileSync(join(process.cwd(), 'public/js/users-hub.js'), 'utf8');
  assert.ok(uhSrc.includes('aria-label="Chọn ${u.name}"') && !uhSrc.includes('Xóa tài khoản:'), 'Nhãn ô chọn Người dùng là Chọn ...');
});

const PORT = 48600 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
async function call(action, body = {}, cookie = '') {
  const res = await fetch(`${BASE}/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie };
}

test('Tích hợp Nhóm 2–5: ẩn trò wip với HS, tách Chưa từng đăng nhập & kiểm quyền API 403', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-g25-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-g25-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-g25-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-g25-test', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo lớp giả + 2 HS giả (1 em chưa từng đăng nhập, 1 em có đăng nhập)
  const clsId = (await call('saveClass', { name: '10T1', grade: 10, school: 'THPT A', school_year: '2026-2027' }, admCk)).data.id;
  const bk = await call('bulkStudents', { class_id: clsId, rows: [['Nguyễn Văn An', '05/04/2011', 'Nam', '10T1', 'THPT A', 'hsg25a', ''], ['Trần Thị Bình', '06/05/2011', 'Nữ', '10T1', 'THPT A', 'hsg25b', '']], mode: 'dob', confirm: true }, admCk);
  const stu1 = await call('login', { username: bk.data.rows[0].username, pass: bk.data.rows[0].pass });
  if (stu1.data.must) await call('changePassword', { old: bk.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, stu1.cookie);
  const stuCk = stu1.cookie;

  // Nhóm 2: học sinh gọi a108Catalog KHÔNG thấy trò #29 (wip); admin thấy status='wip'
  const catStu = (await call('a108Catalog', {}, stuCk)).data;
  assert.ok(!catStu.games.some(g => g.id === 29), 'Học sinh không được thấy trò #29 đang làm');
  const catAdm = (await call('a108Catalog', {}, admCk)).data;
  assert.equal(catAdm.games.find(g => g.id === 29)?.status, 'wip');

  // Nhóm 3: teacherToday tách riêng neverLoggedIn (Trần Thị Bình chưa đăng nhập) khỏi absent
  const tt = (await call('teacherToday', {}, admCk)).data;
  assert.ok(Array.isArray(tt.neverLoggedIn), 'teacherToday phải trả mảng neverLoggedIn riêng');
  assert.ok(tt.neverLoggedIn.some(x => x.name === 'Trần Thị Bình'), 'Trần Thị Bình nằm ở Chưa từng đăng nhập');
  assert.ok(!tt.absent.some(x => x.name === 'Trần Thị Bình'), 'Trần Thị Bình không bị gộp nhầm vào Vắng học');

  // Kiểm quyền API: học sinh gọi các API quản trị/giáo viên đều bị chặn 403
  assert.equal((await call('a108AdminToggle', { game_id: 1, enabled: false }, stuCk)).status, 403);
  assert.equal((await call('teacherToday', {}, stuCk)).status, 403);
  assert.equal((await call('usersQuery', {}, stuCk)).status, 403);
});
