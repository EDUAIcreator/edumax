// Học tập hợp tác: dự án nhóm + hỏi đáp của lớp.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, spawnSync } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
// Không import public/js/core.js ở đây: file đó cần addEventListener/document
// của trình duyệt ở top-level (nhịp tim activity) và đặt setInterval 60s —
// import trực tiếp sẽ treo runner. Kiểm tra hiển thị chạy trong tiến trình
// riêng: tests/collab-esc-check.mjs.
const PORT = 4400 + Math.floor(Math.random() * 50), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-collab-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client();
let cls, pid, g1, g2, u1, u2, u3;
const pdf = Buffer.from('%PDF-1.4 file nhom').toString('base64');
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('dự án: tạo, chia nhóm tay, học sinh ngoài lớp không thấy', async () => {
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  for (const [c, n, nm] of [[s1, 'hs.mot', 'Học Sinh Một'], [s2, 'hs.hai', 'Học Sinh Hai'], [s3, 'hs.ba', 'Học Sinh Ba']]) {
    await c('register', { username: n, name: nm, pass: P, code }); await c('login', { username: n, pass: P });
  }
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true }); await A('approveMember', { class_id: cls, user_id: u2, ok: true }); await A('approveMember', { class_id: cls, user_id: u3, ok: true });
  await s4('register', { username: 'hs.ngoai', name: 'Học Sinh Ngoài', pass: P }); const id4 = (await admin('users')).find(x => x.username === 'hs.ngoai').id; await admin('setUserStatus', { id: id4, status: 'active' }); await s4('login', { username: 'hs.ngoai', pass: P });
  pid = (await A('saveProject', { class_id: cls, title: 'Dự án: Làm phim ngắn', goal: 'Hiểu quy trình làm phim', product: 'Video 3 phút', criteria: ['Kịch bản', 'Quay dựng', 'Thuyết trình'], due: Date.now() + 7 * 864e5 })).id;
  await Bt.no('saveProject', { class_id: cls, title: 'x' }); await s1.no('saveProject', { class_id: cls, title: 'x' });
  await A('saveMilestone', { project_id: pid, title: 'Nộp kịch bản' });
  const r = await A('groupize', { project_id: pid, mode: 'manual', groups: [{ name: 'Nhóm A', members: [u1, u2] }, { name: 'Nhóm B', members: [u3] }] });
  assert.equal(r.groups, 2);
  await A.no('groupize', { project_id: pid, mode: 'manual', groups: [{ name: 'Nhóm A', members: [u1, u1] }] });
  const p = await A('collabProject', { id: pid }); g1 = p.groups.find(g => g.name === 'Nhóm A').id; g2 = p.groups.find(g => g.name === 'Nhóm B').id;
  assert.equal(p.groups.find(g => g.id === g1).members.length, 2);
  assert.equal((await s4('collabProjects')).length, 0); await s4.no('collabProject', { id: pid }); await Bt.no('collabProject', { id: pid });
  assert.equal((await s1('collabProjects'))[0].myGroup, g1);
});

test('không gian nhóm: việc, ghi chú chống ghi đè, tệp chỉ nhóm mình', async () => {
  const t = await s1('saveTask', { group_id: g1, title: 'Viết kịch bản' });
  await s1('moveTask', { id: t.id, status: 'doing' }); await s2('moveTask', { id: t.id, status: 'done' });
  await s3.no('moveTask', { id: t.id, status: 'todo' }); await s3.no('saveTask', { group_id: g1, title: 'x' });
  // Ghi chú: hai lần lưu cùng số phiên bản nền → lần sau báo xung đột, giữ cả hai bản.
  const n1 = await s1('saveGroupNote', { group_id: g1, base_ver: 0, body: 'Bản nháp đầu của nhóm' });
  assert.equal(n1.conflict, false); assert.equal(n1.ver, 1);
  const c = await s2('saveGroupNote', { group_id: g1, base_ver: 0, body: 'Bản của em B' });
  assert.equal(c.conflict, true); assert.equal(c.current.body, 'Bản nháp đầu của nhóm'); assert.equal(c.current.ver, 1);
  const n2 = await s2('saveGroupNote', { group_id: g1, base_ver: 1, body: 'Bản gộp: nháp đầu + ý của em B' });
  assert.equal(n2.conflict, false); assert.equal(n2.ver, 2);
  assert.equal((await s1('groupNote', { group_id: g1 })).body, 'Bản gộp: nháp đầu + ý của em B');
  await s3.no('groupNote', { group_id: g1 });
  // Tệp nhóm: cùng nhóm xem được, nhóm khác / ngoài lớp / giáo viên khác thì không.
  const up = await s1('collabUpload', { group_id: g1, name: 'kich-ban.pdf', data: pdf });
  assert.equal((await s2.get('/file/' + up.file_id)).status, 200);
  assert.equal((await s3.get('/file/' + up.file_id)).status, 404);
  assert.equal((await s4.get('/file/' + up.file_id)).status, 404);
  assert.equal((await Bt.get('/file/' + up.file_id)).status, 404);
  assert.equal((await A.get('/file/' + up.file_id)).status, 200);
  assert.equal((await s2('groupDetail', { group_id: g1 })).files.length, 1);
  await s3.no('groupDetail', { group_id: g1 });
  await s1.no('collabUpload', { group_id: g1, name: 'x.txt', data: Buffer.from('hello').toString('base64') });
});

test('rời lớp hoặc chuyển nhóm thì mất quyền ngay', async () => {
  const up = (await s1('groupDetail', { group_id: g1 })).files[0];
  await A('removeMember', { class_id: cls, user_id: u2 });
  await s2.no('groupDetail', { group_id: g1 });
  assert.equal((await s2.get('/file/' + up.file_id)).status, 404);
  await A('addMembers', { class_id: cls, names: ['hs.hai'] });
  assert.equal((await s2('groupDetail', { group_id: g1 })).files.length, 1);
  // Chuyển s2 sang Nhóm B: mất quyền nhóm A ngay, có quyền nhóm B ngay.
  await A('moveMember', { group_id: g1, user_id: u2, to_group_id: g2 });
  await s2.no('groupDetail', { group_id: g1 });
  assert.equal((await s2.get('/file/' + up.file_id)).status, 404);
  assert.equal((await s2('groupDetail', { group_id: g2 })).group.name, 'Nhóm B');
  await A('moveMember', { group_id: g2, user_id: u2, to_group_id: g1 });
});

test('chèn mã HTML/JS không chạy: lưu nguyên văn, hiển thị đã thoát', async () => {
  const evil = `<script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">bấm</a>`;
  await s1('saveGroupNote', { group_id: g1, base_ver: 2, body: evil });
  const n = await s1('groupNote', { group_id: g1 });
  assert.equal(n.body, evil); // máy chủ lưu nguyên văn (JSON, không phải HTML)
  // Lớp hiển thị thoát ký tự: chạy core.js thật trong tiến trình con riêng
  // (xem tests/collab-esc-check.mjs) — không import trực tiếp vì core.js
  // cần API trình duyệt ở top-level và đặt setInterval 60s.
  const chk = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('./collab-esc-check.mjs', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(chk.status, 0, (chk.stderr || '') + (chk.stdout || ''));
  assert.match(chk.stdout, /ESC-OK/);
  const q = await s1('qaAsk', { class_id: cls, lesson: 'Bài 1', title: evil, body: 'nội dung', anon: false });
  const t = await s2('qaThread', { id: q.id });
  assert.equal(t.title, evil); // tiêu đề câu hỏi cũng lưu nguyên văn, hiển thị qua html`` đã thoát
});

test('hỏi đáp: ẩn tên, bình chọn, báo cáo và xử lý, khóa, tạm dừng đăng', async () => {
  // Ẩn tên: bạn học chỉ thấy "Bạn ẩn danh", giáo viên thấy tên thật.
  const q = await s1('qaAsk', { class_id: cls, lesson: 'Bài 2: Mạng máy tính', title: 'Địa chỉ IP là gì?', body: 'Em chưa hiểu rõ.', anon: true });
  const seen = (await s2('qaList', { class_id: cls })).list.find(x => x.id === q.id);
  assert.equal(seen.author, 'Bạn ẩn danh');
  const seenT = (await A('qaList', { class_id: cls })).list.find(x => x.id === q.id);
  assert.equal(seenT.author, 'Học Sinh Một');
  const a = await s2('qaAnswer', { thread_id: q.id, body: 'IP là địa chỉ của máy trong mạng.' });
  await s3('qaVote', { target: 'answer', id: a.id }); await s3('qaVote', { target: 'answer', id: a.id });
  assert.equal((await s1('qaThread', { id: q.id })).answers[0].votes, 0); // bấm 2 lần = bật rồi tắt
  await s3('qaVote', { target: 'answer', id: a.id });
  assert.equal((await s1('qaThread', { id: q.id })).answers[0].votes, 1);
  await A('qaCorrect', { id: a.id });
  assert.equal((await s1('qaThread', { id: q.id })).answers[0].correct, 1);
  await s4.no('qaList', { class_id: cls }); await s4.no('qaAsk', { class_id: cls, title: 'x', body: 'x' });
  // Báo cáo → giáo viên thấy → ẩn bài → học sinh khác không thấy, người viết vẫn thấy.
  await s3('qaReport', { target: 'answer', id: a.id, reason: 'Câu trả lời sai' });
  const reps = await A('qaReports', { class_id: cls });
  assert.equal(reps.length, 1); assert.equal(reps[0].reason, 'Câu trả lời sai');
  await A('qaHide', { target: 'answer', id: a.id, hidden: true });
  assert.equal((await s1('qaThread', { id: q.id })).answers.length, 0);
  const mine = (await s2('qaThread', { id: q.id })).answers;
  assert.equal(mine.length, 1); assert.equal(mine[0].hidden, 1); // người viết vẫn thấy bài của mình
  await A('qaHide', { target: 'answer', id: a.id, hidden: false });
  assert.equal((await s1('qaThread', { id: q.id })).answers.length, 1);
  // Khóa bình luận: không trả lời thêm được.
  await A('qaLock', { thread_id: q.id, locked: true });
  await s2.no('qaAnswer', { thread_id: q.id, body: 'thêm' });
  await A('qaLock', { thread_id: q.id, locked: false });
  await s2('qaAnswer', { thread_id: q.id, body: 'thêm sau khi mở khóa' });
  // Tạm dừng quyền đăng của một em.
  await A('qaMute', { class_id: cls, user_id: u3, reason: 'Đăng nhiều câu trùng' });
  assert.equal(await s3.no('qaAsk', { class_id: cls, title: 'x', body: 'x' }), 'Bạn đang bị tạm dừng quyền đăng trong lớp này. Hãy hỏi giáo viên.');
  await A('qaUnmute', { class_id: cls, user_id: u3 });
  await s3('qaAsk', { class_id: cls, title: 'Câu sau khi mở lại', body: 'ok' });
});

test('chấm: điểm nhóm + điều chỉnh có lý do; đánh giá chéo chỉ giáo viên xem', async () => {
  await A('gradeGroup', { project_id: pid, group_id: g1, group_score: 8, adjustments: [{ user_id: u1, adj: 1, reason: 'Làm kịch bản chính' }, { user_id: u2, adj: -0.5, reason: 'Nộp muộn phần quay' }] });
  const mine = await s1('myGroupScore', { project_id: pid });
  assert.equal(mine.group_score, 8); assert.equal(mine.adj, 1); assert.equal(mine.final, 9); assert.equal(mine.reason, 'Làm kịch bản chính');
  assert.equal((await s2('myGroupScore', { project_id: pid })).final, 7.5);
  assert.equal((await s3('myGroupScore', { project_id: pid })).final, null); // nhóm khác chưa chấm
  await A.no('gradeGroup', { project_id: pid, group_id: g1, group_score: 11, adjustments: [] });
  await s3.no('gradeGroup', { project_id: pid, group_id: g1, group_score: 8, adjustments: [] });
  // Đánh giá chéo: học sinh gửi được, chỉ giáo viên đọc được.
  await s1('peerReview', { project_id: pid, to_id: u2, body: 'Bạn làm tốt phần quay.' });
  await s1('peerReview', { project_id: pid, to_id: u1, body: 'Tự đánh giá: mình làm kịch bản.' });
  await s1.no('peerReview', { project_id: pid, to_id: u3, body: 'Không cùng nhóm' });
  await s2.no('peerReviews', { project_id: pid });
  const rv = await A('peerReviews', { project_id: pid });
  assert.equal(rv.length, 2);
  assert.ok(rv.some(r => r.from_name === 'Học Sinh Một' && r.to_name === 'Học Sinh Hai'));
});

test('quản trị xem được mọi dự án; trang Hôm nay trả kèm lớp cho thẻ dự án', async () => {
  // Lỗi từng có: nhánh quản trị trong projVisible truyền 2 tham số cho 1 dấu
  // ? nên máy chủ lỗi "column index out of range" — quản trị không mở được #/du-an.
  const all = await admin('collabProjects');
  assert.equal(all.length, 1);
  assert.equal(all[0].title, 'Dự án: Làm phim ngắn');
  assert.equal((await Bt('collabProjects')).length, 0); // giáo viên khác lớp không thấy
  const d = await s1('todayData');
  assert.ok(Array.isArray(d.classes));
  assert.equal(d.classes.find(c => c.id === cls)?.name, '12A1');
});
