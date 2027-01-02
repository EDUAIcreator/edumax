// Kiểm thử Đợt 2 & Đợt 3 Thông báo (Mục D, E, F, G) trên DATA_DIR tạm (100% tài khoản giả).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49500 + Math.floor(Math.random() * 200);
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

test('Đợt 2 & 3 Thông báo: Soạn/Sửa/Nhắc/Thu hồi/Chống trùng (D), Cài đặt & khóa đổi lịch thi (E), Chặn nhắc giờ 00:45 (F), Web Push (G)', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-ntf23-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-ntf23' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-ntf23' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-ntf23', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo lớp giả + 2 học sinh giả + 1 giáo viên khác (không sở hữu lớp này)
  const cls = await call('saveClass', { name: '10A3', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const s1 = await call('createUser', { name: 'Nguyễn Văn Một', username: 'hsmot01', role: 'student', dob: '2011-01-01' }, admCk);
  const s2 = await call('createUser', { name: 'Trần Thị Hai', username: 'hshai02', role: 'student', dob: '2011-02-02' }, admCk);
  const gv2 = await call('createUser', { name: 'Giáo Viên Khác', username: 'gvkhac01', role: 'teacher' }, admCk);
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const s1Id = db.prepare("SELECT id FROM users WHERE username='hsmot01'").get().id;
  const s2Id = db.prepare("SELECT id FROM users WHERE username='hshai02'").get().id;
  db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(cls.data.id, s1Id, Date.now());
  db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(cls.data.id, s2Id, Date.now());

  // D6: Giáo viên khác không được gửi thông báo vào lớp không phải của mình
  let gvLg = await call('login', { username: 'gvkhac01', pass: gv2.data.pass });
  if (gvLg.data.must) {
    await call('changePassword', { old: gv2.data.pass, pass: 'GvKhac12345!', pass2: 'GvKhac12345!' }, gvLg.cookie);
    gvLg = await call('login', { username: 'gvkhac01', pass: 'GvKhac12345!' });
  }
  const forbiddenSend = await call('noticeCampaignPreview', { class_ids: [cls.data.id], title: 'Thử', body: 'Thử' }, gvLg.cookie);
  assert.equal(forbiddenSend.status, 403, 'Giáo viên không được gửi tin cho lớp người khác');

  // D1–D5: Preview -> Send -> Chống gửi trùng trong 10 phút -> Đã xem / Nhắc chưa xem -> Sửa -> Thu hồi
  const pv = await call('noticeCampaignPreview', { class_ids: [cls.data.id], title: 'Nhắc ôn bài', body: 'Các em làm bài ôn tập nhé', link_url: '#/ky-thi' }, admCk);
  assert.equal(pv.status, 200);
  assert.equal(pv.data.recipient_count, 2);
  assert.match(pv.data.summary, /2 học sinh của 1 lớp/);

  const sent = await call('noticeCampaignSend', { class_ids: [cls.data.id], title: 'Nhắc ôn bài', body: 'Các em làm bài ôn tập nhé', link_url: '#/ky-thi' }, admCk);
  assert.equal(sent.status, 200);
  assert.equal(sent.data.recipient_count, 2);

  // Chống gửi trùng 10 phút
  const dup = await call('noticeCampaignSend', { class_ids: [cls.data.id], title: 'Nhắc ôn bài', body: 'Các em làm bài ôn tập nhé' }, admCk);
  assert.equal(dup.status, 409, 'Gửi trùng nội dung trong 10 phút phải bị cảnh báo 409');

  // HS 1 đăng nhập và đọc tin -> seen_count = 1/2
  let s1Lg = await call('login', { username: 'hsmot01', pass: s1.data.pass });
  assert.equal(s1Lg.status, 200, `s1 login 1: ${JSON.stringify(s1Lg.data)}`);
  if (s1Lg.data.must) {
    const ch = await call('changePassword', { old: s1.data.pass, pass: 'HsMot12345!', pass2: 'HsMot12345!' }, s1Lg.cookie);
    assert.equal(ch.status, 200, `s1 chpw: ${JSON.stringify(ch.data)}`);
    s1Lg = await call('login', { username: 'hsmot01', pass: 'HsMot12345!' });
    assert.equal(s1Lg.status, 200, `s1 login 2: ${JSON.stringify(s1Lg.data)}`);
  }
  const s1N = await call('notices', {}, s1Lg.cookie);
  assert.equal(s1N.status, 200, JSON.stringify(s1N.data));
  const campN = s1N.data.list.find(x => x.title === 'Nhắc ôn bài');
  assert.ok(campN, 'HS 1 phải nhận được thông báo giáo viên gửi');
  await call('noticeDetail', { id: campN.id }, s1Lg.cookie);

  const list1 = await call('noticeCampaignList', {}, admCk);
  assert.equal(list1.data[0].seen_count, 1);
  assert.equal(list1.data[0].recipient_count, 2);

  // Nhắc riêng em chưa xem (chỉ 1 em: HS 2)
  const rem = await call('noticeCampaignRemindUnread', { id: sent.data.id }, admCk);
  assert.equal(rem.status, 200);
  assert.equal(rem.data.reminded, 1, 'Chỉ nhắc đúng 1 em chưa xem');

  // Sửa thông báo -> học sinh thấy "(Đã sửa)"
  await call('noticeCampaignEdit', { id: sent.data.id, title: 'Nhắc ôn bài HK1', body: 'Nội dung cập nhật' }, admCk);
  const s1AfterEdit = await call('notices', {}, s1Lg.cookie);
  assert.ok(s1AfterEdit.data.list.some(x => x.title.includes('(Đã sửa)')), 'Thông báo đã sửa phải gắn nhãn (Đã sửa)');

  // Thu hồi thông báo -> biến mất khỏi hộp thư HS
  await call('noticeCampaignRecall', { id: sent.data.id }, admCk);
  const s1AfterRecall = await call('notices', {}, s1Lg.cookie);
  assert.ok(!s1AfterRecall.data.list.some(x => x.id === campN.id), 'Thông báo đã thu hồi phải biến mất khỏi hộp thư HS');

  // E: Cài đặt thông báo cá nhân — không tắt được lịch thi thay đổi
  const p0 = await call('noticePrefsGet', {}, s1Lg.cookie);
  assert.equal(p0.data.quiet_start, '21:30');
  assert.equal(p0.data.quiet_end, '06:00');
  assert.equal(p0.data.exam_change, true);
  const p1 = await call('noticePrefsSave', { score: false, exam_change: false, morning_digest: true }, s1Lg.cookie);
  assert.equal(p1.data.score, false);
  assert.equal(p1.data.morning_digest, true);
  assert.equal(p1.data.exam_change, true, 'Lịch thi thay đổi KHÔNG bao giờ được tắt');

  // F: Chặn nhắc lịch thi có giờ bất thường (00:45) — báo giáo viên/quản trị thay vì nhắc HS
  const term = await call('saveExamTerm', { title: 'Thi thử (Bản sao)', school_year: '2026-2027', grade: 10, class_ids: [cls.data.id] }, admCk);
  assert.equal(term.status, 200, JSON.stringify(term.data));
  const termId = term.data.id || term.data.term?.id;
  // D5: Công bố đợt BẢN SAO có send_notify=true mà chưa xác nhận riêng -> 409
  const pubCloneBlock = await call('publishExamTerm', { term_id: termId, send_notify: true }, admCk);
  assert.equal(pubCloneBlock.status, 409, 'Công bố đợt BẢN SAO phải hỏi xác nhận riêng trước khi gửi thông báo');
  await call('publishExamTerm', { term_id: termId, send_notify: false }, admCk);

  // Chèn 1 buổi thi giờ bất thường 00:45 trực tiếp vào DB (giả lập buổi thi cũ chưa sửa)
  const nowT = Date.now();
  db.prepare(`INSERT INTO exam_term_sessions(id,term_id,subject_name,grade,exam_date,arrive_time,start_time,duration_min,mode,created,updated)
              VALUES('sess-odd-0045',?,'Tin học',10,'2027-01-04','00:30','00:45',45,'lab',?,?)`).run(termId, nowT, nowT);
  db.close();

  const sw = await call('sweepExamTermReminders', {}, admCk);
  assert.equal(sw.status, 200);
  assert.ok(sw.data.warnedOdd >= 1, 'Phải cảnh báo GV/QT về buổi thi giờ bất thường 00:45');
  assert.equal(sw.data.remindedStudents, 0, 'KHÔNG được gửi nhắc giờ bất thường 00:45 tới học sinh');

  // G: Kiểm tra mã nguồn Web Push (chỉ xin quyền khi bấm nút, hướng dẫn iPhone, không hiện điểm trên màn hình khóa)
  const compSrc = readFileSync('public/js/notices-compose.js', 'utf8');
  const pushSrc = readFileSync('server/push.mjs', 'utf8');
  assert.match(compSrc, /Bật thông báo trên máy này/);
  assert.match(compSrc, /Thêm vào MH chính/);
  assert.match(pushSrc, /kind === 'score'/);
});
