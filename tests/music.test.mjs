// Trình phát nhạc nền — phần 5 (kỹ thuật) + phần 4 (quản lý).
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Chỉ test phía máy chủ/API ở đây; test trình duyệt (tự phát, chuyển trang,
// vào thi) ở phần 7.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-music-')); let srv, db, M;
process.env.DATA_DIR = dir;
const mkClient = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = mkClient(), A = mkClient(), s1 = mkClient(), s2 = mkClient();
const up = async (c, kind, name, buf) => { const r = await fetch(`${B}/api/upload?kind=${kind}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c.cookie() }, body: buf }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || ('upload ' + r.status)); e.status = r.status; throw e; } return j; };
const getFile = (c, id, headers = {}) => fetch(`${B}/file/${id}`, { headers: { cookie: c ? c.cookie() : '', ...headers } });
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const shiftDay = n => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'X' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'X' }, { type: 'short', text: 'n', answer: '3,14', explain: 'X' }];
const GROUPS = { mc: 6, tf: 3, short: 1 };
let cls, ex, con, conP, conM, sample, sampleId, track1, track2, file2;
const mkStudent = async (c, username, name) => { const b = await A('bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
const startAttempt = async (c, contestId) => { const m = await A('monitor', { id: contestId }), i = await c('contestInfo', { code: m.code }); return (await c('startAttempt', { set_id: i.sets[0].id, agree: true })).id; };

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  M = await import('../server/music.mjs');
  const script = fileURLToPath(new URL('../scripts/make-sample-music.mjs', import.meta.url));
  execSync(`${process.execPath} ${script} ${join(dir, 'sample-test.mp3')}`);
  sample = readFileSync(join(dir, 'sample-test.mp3'));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.nhac', name: 'GV Nhạc', role: 'teacher' });
  await A('login', { username: 'gv.nhac', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  await mkStudent(s1, 'hs.nhac1', 'Học Sinh Nhạc Một'); await mkStudent(s2, 'hs.nhac2', 'Học Sinh Nhạc Hai');
  const sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề nhạc', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: GROUPS, status: 'ready' });
  con = (await A('createContest', { title: 'KT nhạc', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after' })).id;
  conP = (await A('createContest', { title: 'Luyện nhạc', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after', config: { mode: 'practice' } })).id;
  conM = (await A('createContest', { title: 'KT tắt nhạc', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after', music_off: 1 })).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Kỹ thuật: tệp mẫu + tải lên ---------- */
test('mẫu MP3 tự tạo bằng mã: đúng chữ ký khung MP3, ~3 giây', () => {
  assert.equal(sample.length, 417 * 115);
  assert.equal(sample[0], 0xFF); assert.equal(sample[1], 0xFB); assert.equal(sample[2], 0x90);
});
test('ranh giới ngày Việt Nam (mùa tính theo ngày VN)', () => {
  assert.equal(M.vnDay(Date.parse('2026-12-31T16:59:00Z')), '2026-12-31');
  assert.equal(M.vnDay(Date.parse('2026-12-31T17:01:00Z')), '2027-01-01');
});
test('quản trị viên tải MP3 lên được; học sinh và giáo viên tải loại music bị từ chối 403', async () => {
  const r = await up(admin, 'music', 'sample-test.mp3', sample);
  assert.ok(r.id); sampleId = r.id;
  assert.equal(db.prepare("SELECT kind,mime FROM files WHERE id=?").get(r.id).kind, 'music');
  assert.equal(db.prepare("SELECT mime FROM files WHERE id=?").get(r.id).mime, 'audio/mpeg');
  for (const c of [s1, A]) { let st = 0; try { await up(c, 'music', 'sample-test.mp3', sample); } catch (e) { st = e.status; } assert.equal(st, 403); }
});
test('tệp .exe đổi tên thành .mp3 bị từ chối (chữ ký không khớp)', async () => {
  const fake = Buffer.concat([Buffer.from('MZ' + 'x'.repeat(100)), Buffer.alloc(1000)]);
  let msg = ''; try { await up(admin, 'music', 'fake.mp3', fake); } catch (e) { msg = e.message; }
  assert.match(msg, /không khớp/);
});
test('tệp vượt 10 MB bị từ chối 413', async () => {
  const big = Buffer.concat([sample, Buffer.alloc(10 * 1048576)]);
  let st = 0; try { await up(admin, 'music', 'big.mp3', big); } catch (e) { st = e.status; }
  assert.equal(st, 413);
});
test('tệp .m4a giả (không có ftyp) bị từ chối; đuôi khác .mp3/.m4a bị từ chối', async () => {
  let n = 0; try { await up(admin, 'music', 'x.m4a', Buffer.alloc(1000)); } catch { n++; }
  try { await up(admin, 'music', 'x.wav', Buffer.from('RIFF' + 'x'.repeat(100))); } catch { n++; }
  assert.equal(n, 2);
});

/* ---------- Quản lý: bắt buộc nguồn + giấy phép ---------- */
test('đăng bài thiếu nguồn/giấy phép bị từ chối; đủ thì đăng được', async () => {
  await admin.no('musicSave', { file_id: sampleId, title: 'Bài thử', artist: 'EduMax', grp: 'focus' });
  await admin.no('musicSave', { file_id: sampleId, title: 'Bài thử', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã' });
  await admin.no('musicSave', { file_id: sampleId, title: 'Bài thử', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'ftp://x/y' });
  const r = await admin('musicSave', { file_id: sampleId, title: 'Bài thử — tự tạo bằng mã', artist: 'EduMax (bản im lặng để thử)', grp: 'focus', source: 'Tự tạo bằng mã — khung MP3 im lặng', license_url: 'https://edumax.id.vn/' });
  track1 = r.id;
  const p = await s1('musicPlayer');
  assert.equal(p.enabled, true);
  assert.equal(p.groups.length, 1); assert.equal(p.groups[0].key, 'focus');
  assert.equal(p.groups[0].tracks[0].title, 'Bài thử — tự tạo bằng mã');
  assert.equal(p.credits[0].source, 'Tự tạo bằng mã — khung MP3 im lặng');
});
test('học sinh gọi API quản lý nhạc bị từ chối', async () => {
  await s1.no('musicList'); await s1.no('musicSave', { file_id: sampleId, title: 'x', artist: 'x', grp: 'focus', source: 'x', license_url: 'https://x.vn/' });
  await s1.no('musicDelete', { id: track1 }); await s1.no('musicEnabled', { enabled: false });
  await s1.no('musicSeasonSave', { label: 'Tết', start_day: vnToday(), end_day: vnToday() });
  await s1.no('setContestMusic', { id: con, music_off: true });
});

/* ---------- Phục vụ tệp: Range, quyền xem ---------- */
test('Range: 206 đúng đoạn, 416 khi vượt, 200 khi không có Range; có nosniff + Accept-Ranges', async () => {
  const size = sample.length;
  const r1 = await getFile(s1, sampleId, { Range: 'bytes=0-99' });
  assert.equal(r1.status, 206); assert.equal(r1.headers.get('content-range'), `bytes 0-99/${size}`); assert.equal(r1.headers.get('content-length'), '100');
  assert.equal((await r1.arrayBuffer()).byteLength, 100);
  const r2 = await getFile(s1, sampleId, { Range: `bytes=${size}-` });
  assert.equal(r2.status, 416); assert.equal(r2.headers.get('content-range'), `bytes */${size}`);
  const r3 = await getFile(s1, sampleId);
  assert.equal(r3.status, 200); assert.equal(r3.headers.get('accept-ranges'), 'bytes');
  assert.equal(r3.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r3.headers.get('content-type'), 'audio/mpeg');
});
test('chưa đăng nhập không mở được tệp nhạc (401)', async () => {
  const r = await getFile(null, sampleId);
  assert.equal(r.status, 401);
});
test('ẩn bài: bảng nhạc không còn bài, học sinh mở tệp bị 404, quản trị viên vẫn mở được', async () => {
  await admin('musicToggle', { id: track1, hidden: true });
  assert.equal((await s1('musicPlayer')).groups.length, 0);
  assert.equal((await getFile(s1, sampleId)).status, 404);
  assert.equal((await getFile(admin, sampleId)).status, 200);
  await admin('musicToggle', { id: track1, hidden: false });
  assert.equal((await s1('musicPlayer')).groups.length, 1);
});
test('tắt toàn bộ nhạc: bảng nhạc trống và tệp không mở được; bật lại thì nghe được', async () => {
  await admin('musicEnabled', { enabled: false });
  const p = await s1('musicPlayer');
  assert.equal(p.enabled, false); assert.deepEqual(p.groups, []);
  assert.equal((await getFile(s1, sampleId)).status, 404);
  await admin('musicEnabled', { enabled: true });
  assert.equal((await s1('musicPlayer')).groups.length, 1);
});

/* ---------- Mùa ---------- */
test('mùa: bài theo mùa chỉ hiện đúng dịp và lên đầu danh sách; hết ngày tự ẩn', async () => {
  const season = await admin('musicSeasonSave', { label: 'Giáng sinh', start_day: shiftDay(-1), end_day: shiftDay(1) });
  const up2 = await up(admin, 'music', 'sample2.mp3', sample); file2 = up2.id;
  track2 = (await admin('musicSave', { file_id: file2, title: 'Bài mùa', artist: 'EduMax', grp: 'season', season_id: season.id, source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' })).id;
  let p = await s1('musicPlayer');
  assert.equal(p.groups[0].key, 'season'); assert.match(p.groups[0].label, /Giáng sinh/);
  assert.equal(p.groups[1].key, 'focus');
  await admin('musicSeasonSave', { id: season.id, label: 'Giáng sinh', start_day: shiftDay(-10), end_day: shiftDay(-5) });
  p = await s1('musicPlayer');
  assert.ok(!p.groups.some(g => g.key === 'season'));
  await admin.no('musicSeasonDelete', { id: season.id }); // còn bài thuộc mùa này
  await admin('musicDelete', { id: track2 });
  assert.equal(existsSync(join(dir, 'files', file2)), false);
  await admin('musicSeasonDelete', { id: season.id });
  assert.equal((await admin('musicList')).seasons.length, 0);
});

/* ---------- Sắp xếp + cờ tắt nhạc kỳ thi + trạng thái thi ---------- */
test('sắp xếp: đổi thứ tự đổi luôn thứ tự bảng nhạc', async () => {
  const up3 = await up(admin, 'music', 'sample3.mp3', sample);
  const t3 = (await admin('musicSave', { file_id: up3.id, title: 'Bài thứ hai', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' })).id;
  let titles = (await s1('musicPlayer')).groups[0].tracks.map(t => t.title);
  assert.deepEqual(titles, ['Bài thử — tự tạo bằng mã', 'Bài thứ hai']);
  await admin('musicReorder', { ids: [t3, track1] });
  titles = (await s1('musicPlayer')).groups[0].tracks.map(t => t.title);
  assert.deepEqual(titles, ['Bài thứ hai', 'Bài thử — tự tạo bằng mã']);
  await admin('musicDelete', { id: t3 });
});
test('cờ tắt nhạc lưu khi tạo kỳ thi; giáo viên đổi được cờ của kỳ thi mình tạo', async () => {
  assert.equal(db.prepare('SELECT music_off FROM contests WHERE id=?').get(conM).music_off, 1);
  assert.equal(db.prepare('SELECT music_off FROM contests WHERE id=?').get(con).music_off, 0);
  const r = await A('setContestMusic', { id: con, music_off: true });
  assert.equal(r.music_off, true);
  assert.equal(db.prepare('SELECT music_off FROM contests WHERE id=?').get(con).music_off, 1);
  await A('setContestMusic', { id: con, music_off: false });
});
test('musicExamState: thi → exam; luyện tập → practice; tắt nhạc → musicOff; lượt người khác/không có → không thi', async () => {
  const aExam = await startAttempt(s1, con);
  let st = await s1('musicExamState', { attempt_id: aExam });
  assert.deepEqual(st, { inExam: true, mode: 'exam', musicOff: false });
  const aPrac = await startAttempt(s1, conP);
  st = await s1('musicExamState', { attempt_id: aPrac });
  assert.deepEqual(st, { inExam: true, mode: 'practice', musicOff: false });
  const aOff = await startAttempt(s1, conM);
  st = await s1('musicExamState', { attempt_id: aOff });
  assert.deepEqual(st, { inExam: true, mode: 'exam', musicOff: true });
  // Lượt của học sinh khác và id không có: không lộ, trả "không thi".
  assert.deepEqual(await s2('musicExamState', { attempt_id: aExam }), { inExam: false });
  assert.deepEqual(await s1('musicExamState', { attempt_id: 'khong-co' }), { inExam: false });
  // Nộp xong thì không còn đang thi.
  await s1('submitAttempt', { id: aExam });
  assert.deepEqual(await s1('musicExamState', { attempt_id: aExam }), { inExam: false });
});
