// Kiểm thử Nhóm 1 (trước 20:00 03/01/2027) trên DATA_DIR tạm (100% dữ liệu giả):
// 1. Giờ thi 24h & cảnh báo ngoài 06:00-18:00 bắt xác nhận.
// 2. Sơ đồ thi mobile hiện đủ SBD (không cắt 3 số cuối).
// 3. Ô "Đợt thi đang chọn" responsive không tràn mobile.
// 4. Khối "Thi sắp tới" trên trang Hôm nay cho cả GV và HS (tự ẩn khi HS đang làm bài).
// 5. Tab Lịch thi chỉ 1 nguồn dữ liệu duy nhất (không chồng lịch cũ).
// 6. 48 học sinh giả vào thi đồng thời, lưu bài, mất mạng/tải lại, hết giờ không mất đáp án;
//    câu lỗi không làm trắng trang & API reloadAttemptQuestion tải lại đúng 1 câu lỗi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

const PORT = 48300 + Math.floor(Math.random() * 200);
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

test('Kiểm tra mã nguồn Nhóm 1 (lỗi 2, 3, 5, 6)', () => {
  const thiSrc = readFileSync(join(process.cwd(), 'public/js/thi.js'), 'utf8');
  assert.ok(!thiSrc.includes('s.sbd.slice(-3)'), 'Không được cắt SBD còn 3 số cuối trên điện thoại');
  assert.ok(thiSrc.includes('thi-term-bar') && thiSrc.includes('thi-term-sel'), 'Ô chọn đợt thi dùng lớp responsive');
  assert.ok(!thiSrc.includes('legacySched') && !thiSrc.includes('S.schedule(leg'), 'Không chồng lịch cũ ở tab Lịch thi');
  const examSrc = readFileSync(join(process.cwd(), 'public/js/exam.js'), 'utf8');
  assert.ok(examSrc.includes('Tải lại câu này'), 'Câu lỗi phải có nút Tải lại câu này');
  assert.ok(examSrc.includes('reloadAttemptQuestion'), 'Gọi API tải lại đúng 1 câu lỗi');
});

test('Tích hợp Nhóm 1: cảnh báo giờ 00:45, Thi sắp tới ở Hôm nay, 48 HS giả thi đồng thời & tải lại câu lỗi', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-g1-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-g1-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  // Đăng nhập quản trị viên
  const lg = await call('login', { username: 'admin', pass: 'matkhau-g1-test' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-g1-test', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Bơm nhanh 48 học sinh giả + phiên đăng nhập vào DB tạm (không chậm scrypt lúc chuẩn bị),
  // rồi test 48 kết nối HTTP đồng thời thật sự qua startAttempt / attempt / saveAttempt / submitAttempt!
  const clsId = (await call('saveClass', { name: '10G1', grade: 10, school: 'THPT Thử Nghiệm', school_year: '2026-2027' }, admCk)).data.id;
  const dbSeed = new DatabaseSync(join(dataDir, 'edumax.db'));
  const tsSeed = Date.now();
  const stuCookies = [];
  const ho = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi'];
  const ten = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khánh'];
  dbSeed.exec('BEGIN');
  const insU = dbSeed.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-05-01',0,?)");
  const insM = dbSeed.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  const insS = dbSeed.prepare('INSERT INTO sessions(token,user_id,created,expires) VALUES(?,?,?,?)');
  const ckName = admCk.split('=')[0];
  for (let i = 0; i < 48; i++) {
    const uid2 = `stu_g1_${i + 1}`;
    const tok = `tok_g1_${i + 1}_${tsSeed}`;
    const hashTok = createHash('sha256').update(tok).digest('hex');
    insU.run(uid2, `hsgia${String(i + 1).padStart(2, '0')}`, `${ho[i % 8]} Văn ${ten[Math.floor(i / 8)]}`, tsSeed);
    insM.run(clsId, uid2, tsSeed);
    insS.run(hashTok, uid2, tsSeed, tsSeed + 864e5);
    stuCookies.push(`${ckName}=${tok}`);
  }
  const subjId = dbSeed.prepare('SELECT id FROM subjects LIMIT 1').get().id;
  dbSeed.exec('COMMIT');
  dbSeed.close();

  // --- LỖI 1: Cảnh báo giờ thi ngoài 06:00-18:00 ---
  const vnToday = new Date(Date.now() + 7 * 36e5);
  const tomorrowIso = new Date(vnToday.getTime() + 864e5).toISOString().slice(0, 10);
  const tm = (await call('saveExamTerm', { title: 'Đợt thi Nhóm 1', school_year: '2026-2027', grades: [10], class_ids: [clsId], start_date: tomorrowIso, end_date: tomorrowIso }, admCk)).data;

  const oddFail = await call('saveExamTermSession', {
    term_id: tm.id, subject_name: 'Tin học', scope: 'class', class_ids: [clsId],
    exam_date: tomorrowIso, arrive_time: '00:30', start_time: '00:45', duration_min: 45, mode: 'lab',
  }, admCk);
  assert.equal(oddFail.status, 400, 'Giờ 00:45 không xác nhận phải bị chặn');
  assert.equal(oddFail.data.code, 'need_confirm_odd_time');

  const oddOk = await call('saveExamTermSession', {
    term_id: tm.id, subject_name: 'Tin học', scope: 'class', class_ids: [clsId],
    exam_date: tomorrowIso, arrive_time: '00:30', start_time: '00:45', duration_min: 45, mode: 'lab', confirm_odd_time: true,
  }, admCk);
  assert.equal(oddOk.status, 200, 'Có xác nhận thì lưu được');

  const normalOk = await call('saveExamTermSession', {
    term_id: tm.id, subject_name: 'Toán', scope: 'class', class_ids: [clsId],
    exam_date: tomorrowIso, arrive_time: '12:45', start_time: '13:00', duration_min: 45, mode: 'paper',
  }, admCk);
  assert.equal(normalOk.status, 200, 'Giờ 13:00 lưu thẳng không cần xác nhận');

  // Cấp SBD, chia phòng, công bố đợt thi để kiểm tra khối "Thi sắp tới" ở Hôm nay
  await call('generateExamSbd', { term_id: tm.id, prefix: '11', start: 1, digits: 2 }, admCk);
  await call('autoAssignExamRooms', { term_id: tm.id, max_per_room: 48, mode: 'by_class' }, admCk);
  const rms = (await call('examTermRooms', { term_id: tm.id }, admCk)).data.rooms;
  await call('autoArrangeExamSeats', { term_id: tm.id, room_id: rms[0].id, pattern: 'snake', variants: '101, 102, 103, 104' }, admCk);
  await call('publishExamTerm', { term_id: tm.id }, admCk);

  // --- LỖI 4: Khối "Thi sắp tới" trên trang Hôm nay cho cả GV và HS ---
  const sumAdm = (await call('todayHubSummary', {}, admCk)).data;
  assert.ok(Array.isArray(sumAdm.upcomingExams) && sumAdm.upcomingExams.length >= 2, 'GV/Admin phải thấy các buổi thi sắp tới');
  assert.ok(sumAdm.upcomingExams.some(e => e.start_time === '00:45' && e.odd_time === true), 'GV thấy cờ cảnh báo odd_time cho buổi 00:45');

  const sumStu = (await call('todayHubSummary', {}, stuCookies[0])).data;
  assert.ok(Array.isArray(sumStu.upcomingExams) && sumStu.upcomingExams.length >= 2, 'Học sinh phải thấy các buổi thi sắp tới');
  assert.ok(sumStu.upcomingExams[0].sbd && sumStu.upcomingExams[0].room_name, 'Học sinh thấy đúng SBD & phòng của mình');

  // --- LỖI 6: 48 học sinh giả vào thi đồng thời + lưu + tải lại + hết giờ + reloadAttemptQuestion ---
  const qs = [
    { id: 'q1', type: 'mc', text: '1 + 1 = ?', options: ['1', '2', '3', '4'], answer: 1 },
    { id: 'q2', type: 'mc', text: '2 + 2 = ?', options: ['2', '3', '4', '5'], answer: 2 },
    { id: 'q3', type: 'tf', text: 'Đúng sai', options: ['A', 'B', 'C', 'D'], answer: [true, false, true, false] },
    { id: 'q4', type: 'short', text: 'Số nguyên tố chẵn duy nhất?', answer: '2' }, // không có mảng options -> kiểm lỗi crash
    { id: 'q5', type: 'essay', text: 'Trình bày ngắn gọn' },
  ];
  const exRes = await call('saveExam', { title: 'Đề kiểm thử 48 HS', subject_id: subjId, grade: 10, duration: 45, status: 'ready', questions: qs, groups: { mc: 4, tf: 2, short: 2, essay: 2 } }, admCk);
  assert.equal(exRes.status, 200, `saveExam lỗi: ${JSON.stringify(exRes.data)}`);
  const ex = exRes.data;
  const ctRes = await call('createContest', { title: 'Thi thử 48 HS', class_ids: [clsId], sets: [{ exam_id: ex.id }], monitor: 'none', reveal: 'after', max_attempts: 1, open_at: Date.now() - 6e4, close_at: Date.now() + 36e5 }, admCk);
  assert.equal(ctRes.status, 200, `createContest lỗi: ${JSON.stringify(ctRes.data)}`);
  const ct = ctRes.data;
  const dbLookup = new DatabaseSync(join(dataDir, 'edumax.db'));
  const ctCode = dbLookup.prepare('SELECT code FROM contests WHERE id=?').get(ct.id).code;
  dbLookup.close();
  const entRes = await call('contestInfo', { code: ctCode }, stuCookies[0]);
  assert.equal(entRes.status, 200, `contestInfo lỗi: ${JSON.stringify(entRes.data)}`);
  const ent = entRes.data;
  const setId = ent.sets[0].id;

  // 48 học sinh bắt đầu làm bài đồng thời
  const started = await Promise.all(stuCookies.map(ck => call('startAttempt', { set_id: setId, agree: true }, ck)));
  for (const r of started) assert.equal(r.status, 200);

  // 48 học sinh tải đề đồng thời
  const loaded = await Promise.all(started.map((r, i) => call('attempt', { id: r.data.id }, stuCookies[i])));
  for (const r of loaded) {
    assert.equal(r.status, 200);
    assert.equal(r.data.questions.length, 5);
    assert.equal(r.data.broken.length, 0);
  }
  const qByType = tp => loaded[0].data.questions.find(x => x.type === tp).id;
  const qMc = qByType('mc'), qTf = qByType('tf'), qShort = qByType('short'), qEssay = qByType('essay');

  // Khi đang làm bài, Hôm nay của HS phải ẩn thông báo/sự kiện & upcomingExams
  const sumDoing = (await call('todayHubSummary', {}, stuCookies[0])).data;
  assert.equal(sumDoing.examActive, true);
  assert.equal(sumDoing.upcomingExams.length, 0);

  // 48 học sinh lưu câu trả lời đồng thời
  const tNow = Date.now();
  const savedRes = await Promise.all(started.map((r, i) => call('saveAttempt', {
    id: r.data.id,
    changes: [
      { id: qMc, v: 1, t: tNow + i + 10 },
      { id: qShort, v: '2', t: tNow + i + 30 },
      { id: qEssay, v: `Bài làm của HS ${i + 1}`, t: tNow + i + 40 },
    ],
    flags: [qTf],
    seen: [qMc, qShort, qEssay],
  }, stuCookies[i])));
  for (const r of savedRes) assert.equal(r.status, 200);

  // Mô phỏng mất mạng / tải lại trang cho cả 48 HS -> mọi câu trả lời vẫn còn nguyên 100%!
  const reloaded = await Promise.all(started.map((r, i) => call('attempt', { id: r.data.id }, stuCookies[i])));
  for (let i = 0; i < 48; i++) {
    assert.equal(reloaded[i].data.saved[qMc], 1);
    assert.equal(reloaded[i].data.saved[qShort], '2');
    assert.equal(reloaded[i].data.saved[qEssay], `Bài làm của HS ${i + 1}`);
  }

  // Kiểm thử 1 câu bị lỗi dữ liệu -> không làm trắng trang & reloadAttemptQuestion phục hồi tại chỗ!
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const origContent = db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content;
  const badQs = JSON.parse(origContent);
  const targetIdx = badQs.findIndex(x => x.id === qMc);
  badQs[targetIdx].options = null; // làm hỏng riêng 1 câu MC
  db.prepare('UPDATE sets SET content=? WHERE id=?').run(JSON.stringify(badQs), setId);

  const attBad = await call('attempt', { id: started[0].data.id }, stuCookies[0]);
  assert.equal(attBad.status, 200, '1 câu lỗi không được làm sập trang làm bài');
  assert.equal(attBad.data.broken.length, 1);
  assert.equal(attBad.data.questions.filter(q => !q.broken).length, 4);

  // Khôi phục lại câu lỗi rồi gọi reloadAttemptQuestion
  db.prepare('UPDATE sets SET content=? WHERE id=?').run(origContent, setId);
  db.close();
  const relQ = await call('reloadAttemptQuestion', { id: started[0].data.id, qid: qMc, pos: 0 }, stuCookies[0]);
  assert.equal(relQ.status, 200);
  assert.equal(relQ.data.ok, true);
  assert.equal(relQ.data.question.id, qMc);

  // 48 học sinh nộp bài đồng thời (24 nộp tay + 24 hết giờ auto=true)
  const submitted = await Promise.all(started.map((r, i) => call('submitAttempt', { id: r.data.id, auto: i >= 24 }, stuCookies[i])));
  for (const r of submitted) assert.equal(r.status, 200);
});
