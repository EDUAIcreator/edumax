// Kiểm thử Đợt 1 trang Người dùng (A1–A4) trên DATA_DIR tạm (100% tài khoản giả):
// - A1: So khớp "Lần vào gần nhất" của 20 tài khoản giữa trang Người dùng và trang Lớp học (20/20 khớp),
//       tài khoản có bài làm nhưng thiếu lịch sử đăng nhập hiện "Có hoạt động", tổng thẻ "Chưa từng đăng nhập" khớp số dòng lọc.
// - A2: Mỗi dòng trả về avatar descriptor; giao diện tách 2 dòng họ tên & tên đăng nhập + ảnh 36px.
// - A3: Số giáo viên (5) khớp Tab Quyền (5) và tách rõ số quản trị viên (1).
// - A4: "Tên A-Z" xếp theo TÊN trước (An -> Bình -> Dũng -> Đạt, Đ sau D).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 48800 + Math.floor(Math.random() * 200);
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

test('Kiểm thử Đợt 1 trang Người dùng (A1–A4): so khớp 20 tài khoản, avatar, GV 5 vs 1 QT, xếp tên tiếng Việt', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-usrfix1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-usrfix1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-usrfix1' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-usrfix1', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo lớp giả + 20 học sinh giả + 5 giáo viên giả (1 admin + 5 GV = 6 tổng, 5 ở Tab Quyền)
  const clsId = (await call('saveClass', { name: '10U1', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk)).data.id;
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const t0 = Date.now();
  const names20 = [
    'Trần Văn Dũng', 'Nguyễn Thị An', 'Lê Minh Đạt', 'Phạm Hoàng Bình', 'Hoàng Gia Bảo',
    'Vũ Thị Chi', 'Đặng Quốc Cường', 'Bùi Thu Hà', 'Đỗ Minh Hải', 'Ngô Phương Hằng',
    'Dương Văn Khoa', 'Lý Ngọc Lan', 'Phan Đức Long', 'Trịnh Thị Mai', 'Võ Minh Nam',
    'Tô Thị Nga', 'Chu Văn Phong', 'Đinh Thị Quỳnh', 'Mai Quốc Sơn', 'Hà Thị Trang',
  ];
  db.exec('BEGIN');
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,?,'active','x','2011-05-01',0,?)");
  const insM = db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  const insLog = db.prepare('INSERT INTO activity_logins(user_id,last_login) VALUES(?,?)');
  const insDay = db.prepare('INSERT INTO activity_days(user_id,day,minutes,first_at,last_at) VALUES(?,?,5,?,?)');
  const insExam = db.prepare("INSERT INTO exams(id,owner,title,subject_id,grade,duration,status,questions,groups,created,updated) VALUES('ex_u1',(SELECT id FROM users WHERE username='admin'),'Đề mẫu',(SELECT id FROM subjects LIMIT 1),10,45,'ready','[]','{}',?,?)");
  insExam.run(t0, t0);
  db.prepare("INSERT INTO sets(id,exam_id,title,content,answers,groups,ver,duration) VALUES('set_u1','ex_u1','Đề mẫu','[]','{}','{}',1,45)").run();
  const insAtt = db.prepare("INSERT INTO attempts(id,user_id,set_id,kind,started,deadline,submitted,ord,saved,times,flags) VALUES(?,?,'set_u1','practice',?,?,?,'{}','{}','{}','[]')");

  for (let i = 0; i < 20; i++) {
    const uid = `u20_${i + 1}`;
    insU.run(uid, `hs20_${i + 1}`, names20[i], 'student', t0 - 864e5 * 10);
    insM.run(clsId, uid, t0 - 864e5 * 10);
    if (i < 6) {
      // 6 em có activity_logins.last_login
      insLog.run(uid, t0 - (i + 1) * 3600e3);
    } else if (i < 11) {
      // 5 em có activity_days.last_at
      const ts = t0 - (i + 1) * 1800e3;
      insDay.run(uid, new Date(ts + 7 * 36e5).toISOString().slice(0, 10), ts - 600e3, ts);
    } else if (i < 14) {
      // 3 em có bài đã nộp trong attempts
      const ts = t0 - (i + 1) * 7200e3;
      insAtt.run(`att_s_${i}`, uid, ts - 1800e3, ts + 1800e3, ts);
    } else if (i < 16) {
      // 2 em chỉ có bài đang làm dở (submitted IS NULL, không có activity_logins) -> phải hiện "Có hoạt động", KHÔNG "Chưa vào"!
      insAtt.run(`att_o_${i}`, uid, t0 - 600e3, t0 + 1800e3, null);
    }
    // 4 em còn lại (i = 16..19): chưa từng đăng nhập / chưa có hoạt động -> "Chưa vào"
  }
  // 5 giáo viên giả
  for (let g = 1; g <= 5; g++) {
    insU.run(`gv_${g}`, `gv_test_${g}`, `Giáo Viên ${g}`, 'teacher', t0 - 864e5);
    insLog.run(`gv_${g}`, t0 - g * 3600e3);
  }
  db.exec('COMMIT');
  db.close();

  // A1: So khớp 20 tài khoản giữa usersQuery (Người dùng) và classDetail.presence (Lớp học)
  const uq = (await call('usersQuery', { tab: 'students', sort: 'name', page_size: 50 }, admCk)).data;
  const cd = (await call('classDetail', { id: clsId }, admCk)).data;
  const pres = cd.presence || {};
  assert.equal(uq.rows.length, 20);

  let matched = 0;
  for (const r of uq.rows) {
    const cr = pres[r.id];
    assert.ok(cr, `Thiếu ${r.id} ở classDetail.presence`);
    assert.equal(r.last_login || null, cr.last || null, `Lệch mốc last_login của ${r.username}`);
    // 2 em chỉ có bài đang làm dở phải hiện "Có hoạt động"
    if (r.id === 'u20_15' || r.id === 'u20_16') {
      assert.equal(r.last_seen_label, 'Có hoạt động');
      assert.equal(r.has_activity, true);
    }
    // A2: phải có avatar descriptor
    assert.ok(r.avatar && typeof r.avatar === 'object', 'Mỗi dòng phải có avatar descriptor');
    matched++;
  }
  assert.equal(matched, 20, 'Khớp đủ 20/20 tài khoản với trang Lớp học');

  // Tổng thẻ "Chưa từng đăng nhập" phải bằng đúng số dòng khi lọc never_logged=true (4 em: u20_17..20)
  const nev = (await call('usersQuery', { tab: 'students', never_logged: true, page_size: 50 }, admCk)).data;
  assert.equal(uq.counts.never_logged, 4, 'Đúng 4 tài khoản chưa từng vào');
  assert.equal(nev.total, uq.counts.never_logged, 'Số dòng lọc never_logged phải bằng đúng số trên thẻ KPI');

  // A3: Số giáo viên (5) khớp Tab Quyền (5) và tách riêng 1 Quản trị viên
  assert.equal(uq.counts.teachers, 5);
  assert.equal(uq.counts.admins, 1);
  const permsList = (await call('teacherPermsList', {}, admCk)).data;
  assert.equal(permsList.length, uq.counts.teachers, 'Tab Quyền phải khớp đúng số Giáo viên');

  // A4: Sắp xếp Tên A-Z theo TÊN tiếng Việt (An -> Bảo -> Bình -> ... -> Dũng -> Đạt)
  const namesOrdered = uq.rows.map(r => r.name);
  const idxAn = namesOrdered.indexOf('Nguyễn Thị An');
  const idxBinh = namesOrdered.indexOf('Phạm Hoàng Bình');
  const idxDung = namesOrdered.indexOf('Trần Văn Dũng');
  const idxDat = namesOrdered.indexOf('Lê Minh Đạt');
  assert.ok(idxAn < idxBinh && idxBinh < idxDung && idxDung < idxDat, `Thứ tự tên tiếng Việt sai: An=${idxAn}, Bình=${idxBinh}, Dũng=${idxDung}, Đạt=${idxDat}`);

  // Kiểm tra CSS & giao diện A2 không còn nút xám dính liền
  const css = readFileSync(join(process.cwd(), 'public/style.css'), 'utf8');
  assert.ok(css.includes('.uh-user-cell') && css.includes('.uh-name-btn'));
  const js = readFileSync(join(process.cwd(), 'public/js/users-hub.js'), 'utf8');
  assert.ok(js.includes('avatarHtml(u.avatar, 36)') && js.includes('uh-name-btn'));
});
