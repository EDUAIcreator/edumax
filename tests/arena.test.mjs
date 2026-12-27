// Đấu trường — phần 1: Luyện với cá heo.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
// Chạy RIÊNG file này (không chạy song song với file test khác vì kẹt cổng).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
let botDraw, scoreArenaAnswer, rankFor, BOT_LEVELS;
const PORT = 4400 + Math.floor(Math.random() * 80), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-arena-')); let srv, db;
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error || j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), T = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client(), s5 = client();
let cls, sid, ex, exSmall, u1, u2, u3, u4, u5;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
// 25 câu MC + 4 câu TF, lời giải chứa chuỗi riêng để kiểm tra rò đáp án.
const Q = [...Array.from({ length: 25 }, (_, i) => ({ type: 'mc', id: 'q-mc-' + i, text: 'Câu MC ' + (i + 1) + ': 2+' + i + ' bằng bao nhiêu?', options: ['A' + i, 'B' + i, 'C' + i, 'D' + i], answer: i % 4, explain: 'GIAI-THICH-RIENG-XYZ-' + i })),
  ...Array.from({ length: 4 }, (_, i) => ({ type: 'tf', id: 'q-tf-' + i, text: 'Câu Đúng/Sai ' + (i + 1), options: ['Ý a' + i, 'Ý b' + i, 'Ý c' + i, 'Ý d' + i], answer: [true, false, true, false], explain: 'GIAI-THICH-RIENG-XYZ-tf' + i }))];
const QSMALL = Array.from({ length: 5 }, (_, i) => ({ type: 'mc', id: 'q-s-' + i, text: 'Câu ít ' + i, options: ['a', 'b', 'c', 'd'], answer: 0, explain: 'X' }));
const mkStudent = async (c, username, name) => { const b = await T('bulkStudents', { class_id: cls, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };

before(async () => {
  ({ botDraw, scoreArenaAnswer, rankFor, BOT_LEVELS } = await import('../server/arena.mjs'));
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
  await T('login', { username: 'gv.a', pass }); await T('changePassword', { old: pass, pass: P });
  cls = (await T('saveClass', { name: '12A1', grade: 12 })).id;
  u1 = await mkStudent(s1, 'hs.mot', 'Học Sinh Một'); u2 = await mkStudent(s2, 'hs.hai', 'Học Sinh Hai'); u3 = await mkStudent(s3, 'hs.ba', 'Học Sinh Ba'); u4 = await mkStudent(s4, 'hs.bon', 'Học Sinh Bốn'); u5 = await mkStudent(s5, 'hs.nam', 'Học Sinh Năm');
  sid = (await T('subjects')).find(x => x.name === 'Tin học').id;
  ex = await T('saveExam', { title: 'Đề đấu trường', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: { mc: 6, tf: 4 }, status: 'ready' });
  exSmall = await T('saveExam', { title: 'Đề ít câu', subject_id: sid, grade: 11, duration: 30, questions: QSMALL, groups: { mc: 10 }, status: 'ready' });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Logic thuần ---------- */
test('bot 3 mức: tỉ lệ đúng sau 1000 lần bốc thăm nằm trong ±10% của 55/75/90; thời gian trong khoảng', () => {
  for (const [level, want] of [[1, 0.55], [2, 0.75], [3, 0.90]]) {
    let ok = 0; const L = BOT_LEVELS[level];
    for (let i = 0; i < 1000; i++) { const d = botDraw('match-' + i, 0, level); if (d.correct) ok++; assert.ok(d.delayMs >= L.min * 1000 && d.delayMs <= L.max * 1000, 'delay ngoài khoảng mức ' + level); }
    const rate = ok / 1000;
    assert.ok(Math.abs(rate - want) <= 0.10, `mức ${level}: tỉ lệ đúng ${rate}, kỳ vọng ${want} ±0.10`);
  }
});
test('chấm điểm: đúng 100 + thưởng nhanh tối đa 20; dưới 1 giây thì thưởng 0 + đáng ngờ; TF 25/ý, thưởng nhanh chỉ khi 4/4', () => {
  const mc = { type: 'mc', options: ['a', 'b'] }, keyMc = { answer: 1 };
  assert.deepEqual(scoreArenaAnswer(mc, keyMc, 1, 500, 20000), { pct: 100, bonus: 0, points: 100, suspicious: true });
  assert.deepEqual(scoreArenaAnswer(mc, keyMc, 1, 10000, 20000), { pct: 100, bonus: 10, points: 110, suspicious: false });
  assert.deepEqual(scoreArenaAnswer(mc, keyMc, 1, 19900, 20000), { pct: 100, bonus: 0, points: 100, suspicious: false });
  assert.deepEqual(scoreArenaAnswer(mc, keyMc, 0, 2000, 20000), { pct: 0, bonus: 0, points: 0, suspicious: false });
  const tf = { type: 'tf', options: ['1', '2', '3', '4'] }, keyTf = { answer: [true, false, true, false] };
  assert.equal(scoreArenaAnswer(tf, keyTf, [true, false, true, true], 5000, 20000).pct, 75);
  assert.equal(scoreArenaAnswer(tf, keyTf, [true, false, true, true], 5000, 20000).points, 75); // 3/4 ý: không thưởng nhanh
  assert.deepEqual(scoreArenaAnswer(tf, keyTf, [true, false, true, false], 5000, 20000), { pct: 100, bonus: 15, points: 115, suspicious: false });
});
test('chống chọn bừa: đoán bừa kỳ vọng ~30 điểm/câu, làm chắc ~88 điểm/câu', () => {
  const mc = { type: 'mc', options: ['a', 'b', 'c', 'd'] }, key = { answer: 2 };
  const guess = 0.25 * scoreArenaAnswer(mc, key, 2, 0, 20000).points + 0.75 * 0; // đúng 25%, trả lời ngay (dưới 1s → thưởng 0)
  assert.equal(guess, 25); // 0,25 × 100 = 25 (không thưởng nhanh vì dưới 1 giây)
  const sure = 0.8 * scoreArenaAnswer(mc, key, 2, 10000, 20000).points; // đúng 80%, trả lời nửa thời gian
  assert.equal(sure, 88); // 0,8 × 110 = 88 — gấp ~3,5 lần đoán bừa
});
test('hạng theo tổng điểm đấu: 0/100/250/450/750', () => {
  assert.equal(rankFor(0).key, 'tap-boi'); assert.equal(rankFor(99).key, 'tap-boi');
  assert.equal(rankFor(100).key, 'vuot-song'); assert.equal(rankFor(249).key, 'vuot-song');
  assert.equal(rankFor(250).key, 'but-pha'); assert.equal(rankFor(449).key, 'but-pha');
  assert.equal(rankFor(450).key, 'vua-bien'); assert.equal(rankFor(749).key, 'vua-bien');
  assert.equal(rankFor(750).key, 'huyen-thoai'); assert.equal(rankFor(10000).key, 'huyen-thoai');
});

/* ---------- API ---------- */
test('hồ sơ + chủ đề: hạng Tập bơi, còn 10 trận; chủ đề đủ 29 câu, chủ đề 5 câu chưa cho chọn', async () => {
  const h = await s1('arenaHome');
  assert.equal(h.total, 0); assert.equal(h.rank.key, 'tap-boi'); assert.equal(h.left_today, 10); assert.equal(h.wins, 0);
  const topics = await s1('arenaTopics');
  const tin12 = topics.find(t => t.subject_id === sid && t.grade === 12);
  assert.ok(tin12 && tin12.have >= 20, 'Tin 12 phải đủ câu: ' + JSON.stringify(tin12));
  assert.ok(!topics.some(t => t.grade === 11), 'chủ đề khối khác không hiện cho học sinh khối 12');
  await s1.no('arenaBotStart', { level: 2, subject_id: sid, grade: 11, qcount: 5 }); // chỉ 5 câu < 20
  const rooms = await s1('arenaRooms');
  assert.deepEqual(rooms, { rooms: [], count: 0 }); // phần 1 chưa có phòng người–người
});

/** Đưa trận về trạng thái đang hỏi câu hiện tại (đã qua đếm ngược). */
const forceQuestion = id => db.prepare('UPDATE arena_matches SET question_started_at=?, question_deadline=? WHERE id=?').run(Date.now() - 2000, Date.now() + 18000, id);
/** Đóng câu hiện tại rồi sang câu tiếp (qua màn hình hiện đáp án). */
const advanceOne = async (c, id) => {
  db.prepare('UPDATE arena_matches SET question_deadline=? WHERE id=?').run(Date.now() - 1000, id);
  let st = await c('arenaBotState', { match_id: id });
  assert.equal(st.phase, 'reveal', 'sau hết giờ phải hiện đáp án');
  db.prepare('UPDATE arena_matches SET reveal_until=? WHERE id=?').run(Date.now() - 1000, id);
  st = await c('arenaBotState', { match_id: id });
  return st;
};
/** Đáp án đúng theo thứ tự hiển thị (đọc từ DB phía máy chủ — test được
 * phép đọc, còn API client thì không thấy đáp án). */
const correctDisplayed = (c, st) => {
  const keys = JSON.parse(db.prepare('SELECT answers_json FROM arena_matches WHERE id=?').get(st.match_id).answers_json);
  const ord = JSON.parse(db.prepare("SELECT ord FROM arena_players WHERE match_id=? AND user_id IS NOT NULL").get(st.match_id).ord);
  const q = st.question, perm = ord.o[q.id], key = keys[q.id];
  if (q.type === 'mc') return perm.indexOf(key.answer);
  return perm.map(orig => key.answer[orig]);
};
const startMatch = async (c, level = 2, qcount = 5) => {
  const r = await c('arenaBotStart', { level, subject_id: sid, grade: 12, qcount });
  assert.ok(r.match_id);
  forceQuestion(r.match_id);
  return r.match_id;
};

test('đấu trọn trận với máy: trả lời đúng, gửi 2 lần chỉ tính 1, câu sai vào Sổ câu sai, giữ chuỗi, điểm đấu tách riêng', async () => {
  const id = await startMatch(s1, 1, 5);
  let st = await s1('arenaBotState', { match_id: id });
  assert.equal(st.phase, 'question');
  assert.equal(st.qcount, 5);
  assert.ok(!('answer' in st.question), 'câu gửi xuống không được có đáp án');
  assert.ok(!JSON.stringify(st).includes('GIAI-THICH-RIENG-XYZ'), 'API trạng thái không được lộ lời giải/đáp án');
  // Câu 1: trả lời đúng ở giây ~2 (thưởng nhanh 18).
  const a1 = await s1('arenaBotAnswer', { match_id: id, value: correctDisplayed(s1, st) });
  assert.equal(a1.pct, 100); assert.ok(a1.points >= 100 && a1.points <= 120, 'điểm câu 1: ' + a1.points);
  assert.equal(a1.suspicious, false);
  // Gửi đáp án 2 lần: chỉ 1 dòng, điểm cộng 1 lần.
  const a1b = await s1('arenaBotAnswer', { match_id: id, value: correctDisplayed(s1, st) });
  assert.equal(a1b.duplicate, true); assert.equal(a1b.points, a1.points);
  assert.equal(db.prepare('SELECT count(*) n FROM arena_answers WHERE match_id=? AND user_id=?').get(id, u1).n, 1);
  st = await advanceOne(s1, id);
  // Câu 2: trả lời SAI cố ý (chọn phương án khác đáp án đúng).
  const wrong = st.question.type === 'mc' ? (correctDisplayed(s1, st) + 1) % st.question.options.length : correctDisplayed(s1, st).map(v => !v); // TF: lật hết 4 ý đúng theo thứ tự hiển thị thì chắc chắn 0 điểm
  const a2 = await s1('arenaBotAnswer', { match_id: id, value: wrong });
  assert.equal(a2.pct, 0); assert.equal(a2.points, 0);
  st = await advanceOne(s1, id);
  // Câu 3–5: trả lời đúng.
  for (let i = 0; i < 3; i++) {
    const a = await s1('arenaBotAnswer', { match_id: id, value: correctDisplayed(s1, st) });
    assert.equal(a.pct, 100);
    st = await advanceOne(s1, id);
  }
  assert.equal(st.phase, 'finished');
  const res = await s1('arenaResult', { match_id: id });
  assert.ok(['win', 'draw', 'loss'].includes(res.outcome));
  assert.equal(res.questions.length, 5);
  assert.ok(res.questions.every(q => q.explain !== undefined), 'xem lại có lời giải');
  assert.ok(res.points_awarded === 5 || res.points_awarded === 2 || res.points_awarded === 1, 'điểm bot thắng/hòa/thua: ' + res.points_awarded);
  // Sổ điểm đấu + Sổ câu sai + chuỗi; Bảng vàng học tập không đổi.
  assert.equal(db.prepare("SELECT count(*) n FROM arena_ledger WHERE user_id=? AND kind LIKE 'bot_%'").get(u1).n, 1);
  assert.equal(db.prepare('SELECT total FROM arena_points WHERE user_id=?').get(u1).total, res.points_awarded);
  assert.equal(db.prepare("SELECT count(*) n FROM mistakes WHERE user_id=? AND source LIKE 'Đấu trường%'").get(u1).n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM streak_days WHERE user_id=? AND day=? AND source='arena'").get(u1, vnToday()).n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM golden_ledger WHERE user_id=?').get(u1).n, 0);
  // Tải lại / vào lại trận đã xong: vẫn thấy kết quả, không mất điểm.
  const again = await s1('arenaBotState', { match_id: id });
  assert.equal(again.phase, 'finished'); assert.equal(again.result.my_score, res.my_score);
});

test('trả lời ở giây cuối được tính; sau deadline bị từ chối too_late', async () => {
  const id = await startMatch(s2, 2, 5);
  // Giây cuối: deadline còn 100 ms → trả lời ngay phải được tính.
  db.prepare('UPDATE arena_matches SET question_deadline=? WHERE id=?').run(Date.now() + 100, id);
  const st = await s2('arenaBotState', { match_id: id });
  assert.equal(st.phase, 'question');
  const a = await s2('arenaBotAnswer', { match_id: id, value: correctDisplayed(s2, st) });
  assert.equal(a.pct, 100);
  // Câu tiếp: để quá hạn rồi mới trả lời → too_late, 0 điểm.
  const st2 = await advanceOne(s2, id);
  db.prepare('UPDATE arena_matches SET question_deadline=? WHERE id=?').run(Date.now() - 1000, id);
  await s2('arenaBotState', { match_id: id }); // chuyển sang hiện đáp án
  const err = await s2.no('arenaBotAnswer', { match_id: id, value: 0 });
  assert.match(String(err), /hết giờ|too_late/i);
  void st2;
});

test('đang làm bài thi thì không đấu được (khóa theo doingNow)', async () => {
  const con = (await T('createContest', { title: 'KT đấu trường', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const info = await s5('contestInfo', { code: (await T('monitor', { id: con })).code });
  const att = await s5('startAttempt', { set_id: info.sets[0].id, agree: true });
  assert.ok(att.id);
  const err = await s5.no('arenaBotStart', { level: 2, subject_id: sid, grade: 12, qcount: 5 });
  assert.match(String(err), /đang làm bài/);
  await s5('submitAttempt', { id: att.id });
  await T('closeContest', { id: con }); // đóng lại để đề trở lại nguồn câu cho các test sau
  const ok = await s5('arenaBotStart', { level: 2, subject_id: sid, grade: 12, qcount: 5 });
  assert.ok(ok.match_id);
});

test('đề đang thi thì câu biến khỏi nguồn; đóng kỳ thi + công bố thì câu trở lại', async () => {
  const before = (await s3('arenaTopics')).find(t => t.grade === 12);
  assert.ok(before.have >= 20);
  const con = (await T('createContest', { title: 'KT nguồn câu', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const during = (await s3('arenaTopics')).find(t => t.grade === 12);
  assert.ok(!during || during.have === 0, 'đề đang thi phải biến khỏi nguồn câu: ' + JSON.stringify(during));
  await s3.no('arenaBotStart', { level: 2, subject_id: sid, grade: 12, qcount: 5 });
  await T('closeContest', { id: con });
  const afterClose = (await s3('arenaTopics')).find(t => t.grade === 12);
  assert.ok(afterClose && afterClose.have >= 20, 'đóng kỳ thi rồi thì câu trở lại nguồn');
});

test('bỏ trận: 15 giây không thấy người chơi thì bot thắng, +0 điểm', async () => {
  const id = await startMatch(s4, 2, 5);
  db.prepare("UPDATE arena_players SET last_seen=? WHERE match_id=? AND user_id=?").run(Date.now() - 20000, id, u4);
  await new Promise(r => setTimeout(r, 1600)); // tick 500 ms của máy chủ xử lý bỏ trận
  const st = await s4('arenaBotState', { match_id: id });
  assert.equal(st.phase, 'finished');
  assert.equal(st.result.outcome, 'loss');
  assert.equal(st.result.points_awarded, 0);
  assert.equal(db.prepare("SELECT points FROM arena_ledger WHERE ref=? AND user_id=?").get(id, u4).points, 0);
});

test('giới hạn 10 trận tính điểm/ngày: trận thứ 11 trở đi +0', async () => {
  for (let i = 0; i < 10; i++) {
    db.prepare('INSERT INTO arena_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)')
      .run('seed-' + u3.slice(0, 4) + '-' + i, u3, 'bot_win', 5, 'seed-' + i, vnToday(), Date.now(), 'seed:' + u3 + ':' + i);
  }
  const id = await startMatch(s3, 1, 5);
  let st = await s3('arenaBotState', { match_id: id });
  for (let i = 0; i < 5; i++) {
    await s3('arenaBotAnswer', { match_id: id, value: correctDisplayed(s3, st) });
    st = await advanceOne(s3, id);
  }
  const res = await s3('arenaResult', { match_id: id });
  assert.equal(res.points_awarded, 0);
  assert.equal(res.left_today, 0);
});

test('50 trận cùng lúc: 5 học sinh × 10 trận bot, không lỗi 5xx', async () => {
  const clients = [s1, s2, s3, s4, s5];
  const t0 = Date.now();
  const starts = await Promise.all(clients.flatMap(c => Array.from({ length: 10 }, () => c('arenaBotStart', { level: 2, subject_id: sid, grade: 12, qcount: 5 }))));
  const dtStart = Date.now() - t0;
  assert.equal(starts.length, 50);
  assert.ok(starts.every(r => r.match_id), 'mọi trận đều tạo được');
  const t1 = Date.now();
  const states = await Promise.all(starts.map(r => s1('arenaBotState', { match_id: r.match_id }).catch(e => ({ error: String(e) }))));
  const dtState = Date.now() - t1;
  // arenaBotState chỉ cho đúng người chơi: các trận của s2..s5 sẽ bị từ chối 404 — đếm riêng.
  const okStates = states.filter(s => s.phase === 'countdown' || s.phase === 'question');
  assert.ok(okStates.length >= 10, 'ít nhất các trận của s1 đọc được trạng thái, thực tế ' + okStates.length);
  const own = await Promise.all(starts.slice(0, 10).map(r => s1('arenaBotState', { match_id: r.match_id })));
  assert.ok(own.every(s => s.phase === 'countdown' || s.phase === 'question'));
  console.log(`[arena-load] 50 trận bot: tạo ${dtStart} ms, đọc trạng thái ${dtState} ms, ${okStates.length}/50 đọc được (phần còn lại 404 do khác người chơi — đúng luật)`);
});
