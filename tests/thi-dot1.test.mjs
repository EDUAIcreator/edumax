// Kiểm thử Đợt 1 — Danh mục "Thi": Đợt thi, Lịch thi, Số báo danh (DATA_DIR tạm).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { compareViName, formatSbd } from '../server/exam-ops.mjs';

const PORT = 4960 + Math.floor(Math.random() * 35), B = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edumax-thi1-'));
const P = 'MatKhauThiDot1!';
let srv, db;

const client = () => {
  let ck = '';
  const f = async (name, d = {}, expectErr = false) => {
    const r = await fetch(`${B}/api/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(ck ? { Cookie: ck } : {}) },
      body: JSON.stringify(d),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) ck = sc.split(';')[0];
    const j = await r.json();
    f.status = r.status;
    if (!r.ok && !expectErr) throw new Error(`${name} (${r.status}): ${JSON.stringify(j)}`);
    return j;
  };
  return f;
};

const admin = client(), stuClient = client();

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db'));
  db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P });
  await admin('changePassword', { old: P, pass: P + '9' });
  await admin('login', { username: 'admin', pass: P + '9' });
});

after(async () => {
  try { db?.close(); } catch {}
  if (srv) {
    const done = new Promise(r => srv.once('exit', r));
    srv.kill();
    await done;
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('xếp tên tiếng Việt: tên -> tên đệm -> họ, Đ sau D, đúng thứ tự dấu', () => {
  const names = ['Trần Đức Anh', 'Nguyễn Văn Đức', 'Lê Minh Dũng', 'Phạm Thị An', 'Nguyễn Văn An', 'Hoàng Thị Ánh', 'Vũ Công Dần'];
  const sorted = [...names].sort(compareViName);
  assert.deepEqual(sorted, [
    'Phạm Thị An',
    'Nguyễn Văn An',
    'Trần Đức Anh',
    'Hoàng Thị Ánh',
    'Vũ Công Dần',
    'Lê Minh Dũng',
    'Nguyễn Văn Đức',
  ]);
  assert.equal(formatSbd('K10-', 1, 4), 'K10-0001');
  assert.equal(formatSbd('', 100001, 6), '100001');
});

test('235 em khối 10 (5 lớp), trùng tên, em học 2 lớp, loại tài khoản thử/khóa, SBD + khóa sau công bố + bảo mật HS', async () => {
  // Tạo 5 lớp khối 10
  const clsIds = [];
  for (let i = 1; i <= 5; i++) {
    const c = await admin('saveClass', { name: `10A${i}`, grade: 10 });
    clsIds.push(c.id);
  }
  // Nạp trực tiếp 235 học sinh thật vào 5 lớp (47 em/lớp), có 2 em trùng họ tên "Nguyễn Minh Anh" ở 10A1 và 10A2
  const firsts = ['An', 'Anh', 'Bình', 'Chi', 'Dũng', 'Đức', 'Giang', 'Hà', 'Hùng', 'Khánh', 'Linh', 'Long', 'Mai', 'Minh', 'Nam', 'Ngọc', 'Oanh', 'Phúc', 'Quân', 'Sơn', 'Thảo', 'Trang', 'Tuấn', 'Uyên', 'Vinh', 'Xuân', 'Yến', 'Bảo', 'Châu', 'Đạt', 'Hạnh', 'Khang', 'Lâm', 'Nga', 'Nhung', 'Phong', 'Phương', 'Quốc', 'Quỳnh', 'Tâm', 'Thành', 'Thắng', 'Trâm', 'Tùng', 'Vân', 'Việt', 'Yên'];
  const fams = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng'];
  const nowMs = Date.now();
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,dob,created) VALUES(?,?,?,'student',?,?,0,'2011-05-10',?)");
  const insM = db.prepare("INSERT OR IGNORE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  const dummyPass = db.prepare("SELECT pass FROM users WHERE username='admin'").get().pass;

  let firstStuId = null, extraStuId = null;
  db.exec('BEGIN');
  for (let cIdx = 0; cIdx < 5; cIdx++) {
    for (let j = 0; j < 47; j++) {
      const uid = `u10_${cIdx}_${j}`;
      const nm = (j === 0 && cIdx <= 1) ? 'Nguyễn Minh Anh' : `${fams[cIdx]} Văn ${firsts[j]}`;
      insU.run(uid, `hs10_${cIdx}_${j}`, nm, 'active', dummyPass, nowMs);
      insM.run(clsIds[cIdx], uid, nowMs);
      if (!firstStuId) firstStuId = uid;
    }
  }
  // Em học 2 lớp (10A1 và 10A2) -> chỉ được tính 1 lần!
  insM.run(clsIds[1], firstStuId, nowMs);
  // Tài khoản bị khóa + tài khoản thử -> phải bị loại!
  insU.run('u_locked', 'hslocked1', 'Trần Bị Khóa', 'locked', dummyPass, nowMs);
  insM.run(clsIds[0], 'u_locked', nowMs);
  insU.run('u_test', 'hs_test1', 'Học Sinh Test', 'active', dummyPass, nowMs);
  insM.run(clsIds[0], 'u_test', nowMs);
  // 1 em ngoài đợt để thêm sau khi công bố
  extraStuId = 'u_late1';
  insU.run(extraStuId, 'hslate1', 'Đỗ Muộn Một', 'active', dummyPass, nowMs);
  db.exec('COMMIT');

  // 1. Tạo đợt thi -> gom đủ đúng 235 em (không trùng, loại khóa + test)
  const term = await admin('saveExamTerm', {
    title: 'Kiểm tra cuối học kỳ I, 2026-2027',
    school_year: '2026-2027',
    grades: [10],
    class_ids: clsIds,
    start_date: '2027-01-15',
    end_date: '2027-01-20',
  });
  assert.equal(term.status, 'draft');
  assert.equal(term.steps[0].count, 235, 'phải gom đủ đúng 235 học sinh');

  // 2. Tạo 2 buổi thi trùng giờ -> báo trùng 235 học sinh; kiểm tra gắn kỳ thi không tự đổi giờ
  const subId = (await admin('subjects'))[0].id;
  const ex = await admin('saveExam', { title: 'Đề Tin HK1', subject_id: subId, grade: 10, duration: 45, status: 'ready', groups: { mc: 10 }, questions: [{ type: 'mc', text: '1+1?', options: ['1', '2'], answer: 1 }] });
  const origOpen = Date.parse('2027-01-15T07:00:00+07:00');
  const ct = await admin('createContest', { title: 'Thi Tin HK1', sets: [{ exam_id: ex.id, duration: 45 }], class_ids: clsIds, open_at: origOpen, max_attempts: 1, monitor: 'none', reveal: 'after' });

  const s1 = await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Toán', grade: 10, exam_date: '2027-01-15', arrive_time: '07:15', start_time: '07:30', duration_min: 90, mode: 'paper' });
  const s2 = await admin('saveExamTermSession', { term_id: term.id, subject_name: 'Tin học', grade: 10, exam_date: '2027-01-15', arrive_time: '07:45', start_time: '08:00', duration_min: 45, mode: 'online', contest_id: ct.id });
  assert.ok(s2.conflicts.some(c => c.kind === 'student' && c.count === 235), 'phải báo trùng giờ 235 học sinh');

  // Sửa giờ buổi Tin học (không tick sync_contest_time) -> open_at kỳ thi KHÔNG tự đổi
  await admin('saveExamTermSession', { id: s2.id, term_id: term.id, subject_name: 'Tin học', grade: 10, exam_date: '2027-01-16', arrive_time: '08:15', start_time: '08:30', duration_min: 45, mode: 'online', contest_id: ct.id, sync_contest_time: false });
  assert.equal(db.prepare('SELECT open_at FROM contests WHERE id=?').get(ct.id).open_at, origOpen, 'không tự đổi giờ mở đề');

  // Sửa giờ CÓ sync_contest_time: true -> open_at kỳ thi đổi đúng
  await admin('saveExamTermSession', { id: s2.id, term_id: term.id, subject_name: 'Tin học', grade: 10, exam_date: '2027-01-16', arrive_time: '08:15', start_time: '08:30', duration_min: 45, mode: 'online', contest_id: ct.id, sync_contest_time: true });
  assert.equal(db.prepare('SELECT open_at FROM contests WHERE id=?').get(ct.id).open_at, Date.parse('2027-01-16T08:30:00+07:00'));

  // Xuất Excel lịch thi trả về file .xlsx hợp lệ (PK header)
  const exp = await admin('exportExamTermSessions', { term_id: term.id });
  assert.equal(Buffer.from(exp.xlsx, 'base64').slice(0, 2).toString(), 'PK');

  // 3. Đánh SBD tự động (100001..100235)
  const pv = await admin('previewExamSbd', { term_id: term.id, prefix: '', start: 100001, digits: 6 });
  assert.equal(pv.count, 235);
  assert.equal(pv.all[0].new_sbd, '100001');
  const gen = await admin('generateExamSbd', { term_id: term.id, prefix: '', start: 100001, digits: 6 });
  assert.equal(gen.count, 235);
  assert.equal(gen.first, '100001');
  assert.equal(gen.last, '100235');

  // 4. Nhân bản đợt thi -> bản sao ở trạng thái Nháp, giữ lịch thi
  const cloned = await admin('cloneExamTerm', { id: term.id });
  assert.equal(cloned.status, 'draft');
  assert.equal(cloned.steps[1].count, 2);

  // 5. Công bố đợt thi -> khóa SBD; thêm em mới sau công bố cấp số 100236, không đánh lại từ đầu
  await admin('saveExamTerm', { id: term.id, title: term.title, school_year: term.school_year, grades: [10], class_ids: clsIds, start_date: term.start_date, end_date: term.end_date, status: 'published', sync_students: false });
  const noRenum = await admin('generateExamSbd', { term_id: term.id, prefix: '', start: 100001, digits: 6 }, true);
  assert.equal(admin.status, 400, 'đánh lại SBD sau công bố phải yêu cầu xác nhận');
  assert.ok(noRenum.error);

  const lateAdd = await admin('toggleExamTermStudent', { term_id: term.id, user_id: extraStuId, class_id: clsIds[0], remove: false });
  assert.equal(lateAdd.sbd, '100236', 'thêm em sau công bố phải cấp số tiếp theo 100236');

  // 6. Bảo mật học sinh: gọi API giáo viên bị 403; myExamSchedule chỉ trả SBD của CHÍNH MÌNH
  const rs = await admin('resetPassword', { id: firstStuId });
  await stuClient('login', { username: rs.username, pass: rs.pass });
  await stuClient('changePassword', { old: rs.pass, pass: 'HocSinhThi1!' });
  await stuClient('login', { username: rs.username, pass: 'HocSinhThi1!' });

  await stuClient('examTerms', {}, true);
  assert.equal(stuClient.status, 403, 'học sinh không được gọi examTerms');
  await stuClient('examTermStudents', { term_id: term.id }, true);
  assert.equal(stuClient.status, 403, 'học sinh không được xem danh sách phòng/SBD của bạn khác');

  const mine = await stuClient('myExamSchedule');
  assert.equal(mine.terms.length, 1, 'học sinh chỉ thấy đợt Đã công bố (không thấy bản sao Nháp)');
  assert.ok(mine.terms[0].sbd, 'học sinh thấy SBD của chính mình');
  assert.ok(!JSON.stringify(mine).includes('100236'), 'không lộ SBD của bạn khác');
  assert.equal(mine.terms[0].sessions.length, 2);
});
