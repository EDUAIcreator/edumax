// Bảng vàng người học — phần 4 (bảng trường/lớp) + phần 1/6 (trang chủ, giao diện).
// Chạy riêng một file (không chạy song song với file test khác vì sẽ kẹt cổng).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4500 + Math.floor(Math.random() * 80), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-golden46-')); let srv, db;
process.env.DATA_DIR = dir; // để import trực tiếp server/*.mjs trong tiến trình test cũng đọc đúng DB tạm này
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const get = async (path, cookie = '') => { const r = await fetch(B + path, { headers: cookie ? { cookie } : {} }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client();
let clsA1, clsA2, clsB, clsC, clsD, clsE, schXG, schSH, schBG, schSD;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const mkStudents = async (teacher, cls, prefix, n) => {
const SO = ['Một','Hai','Ba','Bốn','Năm','Sáu','Bảy','Tám','Chín','Mười','Mười Một','Mười Hai','Mười Ba','Mười Bốn','Mười Lăm','Mười Sáu','Mười Bảy','Mười Tám','Mười Chín','Hai Mươi','Hai Mươi Một','Hai Mươi Hai','Hai Mươi Ba','Hai Mươi Bốn','Hai Mươi Lăm','Hai Mươi Sáu','Hai Mươi Bảy','Hai Mươi Tám','Hai Mươi Chín','Ba Mươi','Ba Mươi Một','Ba Mươi Hai','Ba Mươi Ba','Ba Mươi Bốn','Ba Mươi Lăm','Ba Mươi Sáu','Ba Mươi Bảy','Ba Mươi Tám','Ba Mươi Chín','Bốn Mươi','Bốn Mươi Một','Bốn Mươi Hai','Bốn Mươi Ba','Bốn Mươi Bốn','Bốn Mươi Lăm','Bốn Mươi Sáu','Bốn Mươi Bảy','Bốn Mươi Tám','Bốn Mươi Chín','Năm Mươi']; // so bang chu (muc 4: ten hien thi khong duoc chua chu so)
  const rows = Array.from({ length: n }, (_, i) => [prefix + '.' + String(i + 1).padStart(2, '0'), 'Học Sinh ' + prefix.toUpperCase().replace(/[0-9]/g, '') + ' ' + SO[i]]);
  const b = await teacher('bulkStudents', { class_id: cls, rows, confirm: true });
  return rows.map((r, i) => ({ username: r[0], pass: b.rows[i].pass }));
};
const loginAs = async (username, pass) => { const c = client(); await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return c; };
const seedPoints = (userId, points, day = vnToday()) => {
  db.prepare(`INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`).run('sd-' + userId.slice(0, 8) + '-' + day + '-' + points + '-' + Math.random().toString(36).slice(2, 8), userId, 'material', points, null, day, Date.now(), 'sd:' + userId + ':' + day + ':' + points + ':' + Math.random().toString(36).slice(2, 8));
  db.prepare(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total,updated=excluded.updated`).run(userId, points, Date.now());
};
const userIdOf = username => db.prepare('SELECT id FROM users WHERE username=?').get(username)?.id;
const schoolTotals = () => db.prepare('SELECT coalesce(SUM(total),0) s FROM golden_totals').get().s;

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  // Trường: đề nghị rồi duyệt (đi đúng luồng giáo viên -> quản trị viên).
  const px = await A('schoolPropose', { name: 'THPT Xuân Giang', province: 'Hà Nội' }); assert.ok(px.pending);
  const rq = await admin('schoolRequests'); const rx = rq.list.find(r => r.name === 'THPT Xuân Giang');
  schXG = (await admin('schoolDecide', { id: rx.id, ok: true })).school;
  const ps = await Bt('schoolPropose', { name: 'THPT Sông Hồng', province: 'Hải Phòng' }); assert.ok(ps.pending);
  const rq2 = await admin('schoolRequests'); const rs = rq2.list.find(r => r.name === 'THPT Sông Hồng');
  schSH = (await admin('schoolDecide', { id: rs.id, ok: true })).school;
  const pb = await Bt('schoolPropose', { name: 'THPT Bắc Giang', province: 'Bắc Giang' });
  const rq3 = await admin('schoolRequests'); const rb = rq3.list.find(r => r.name === 'THPT Bắc Giang');
  schBG = (await admin('schoolDecide', { id: rb.id, ok: true })).school;
  const pd = await Bt('schoolPropose', { name: 'THPT Sông Đà', province: 'Hòa Bình' });
  const rq4 = await admin('schoolRequests'); const rd = rq4.list.find(r => r.name === 'THPT Sông Đà');
  schSD = (await admin('schoolDecide', { id: rd.id, ok: true })).school;
  // Lớp + học sinh.
  clsA1 = (await A('saveClass', { name: '12A1', grade: 12, school: 'THPT Xuân Giang' })).id;
  clsA2 = (await A('saveClass', { name: '12A2', grade: 12, school: 'THPT Xuân Giang' })).id;
  clsB = (await Bt('saveClass', { name: '11B1', grade: 11, school: 'THPT Sông Hồng' })).id;
  clsC = (await A('saveClass', { name: '12C1', grade: 12, school: 'THPT Xuân Giang' })).id;
  clsD = (await Bt('saveClass', { name: '10D1', grade: 10, school: 'THPT Sông Đà' })).id;
  clsE = (await Bt('saveClass', { name: '10E1', grade: 10, school: 'THPT Bắc Giang' })).id;
  const sA1 = await mkStudents(A, clsA1, 'a1', 12), sA2 = await mkStudents(A, clsA2, 'a2', 12), sB = await mkStudents(Bt, clsB, 'b1', 12), sC = await mkStudents(A, clsC, 'c1', 4), sD = await mkStudents(Bt, clsD, 'd1', 3), sE = await mkStudents(Bt, clsE, 'e1', 10);
  // Gắn lớp với trường chuẩn (đi đúng API giáo viên).
  for (const [t, cls, sch] of [[A, clsA1, schXG], [A, clsA2, schXG], [Bt, clsB, schSH], [A, clsC, schXG], [Bt, clsD, schSD], [Bt, clsE, schBG]]) {
    const list = await admin('schoolList'); const row = list.list.find(s => s.slug === sch.slug);
    await t('schoolSetClass', { class_id: cls, school_id: row.id });
  }
  // Ghi điểm trực tiếp vào sổ (số liệu kiểm chứng tay):
  // Xuân Giang: A1 645 + A2 600 + C 100 = 1345 (28 em, TB 48.0)
  // Sông Hồng: 720 (12 em, TB 60) — Bắc Giang: 600 (10 em, TB 60) -> đồng hạng 1
  // Sông Đà: 30 (3 em) -> dưới 10, không hiện công khai.
  const pts = (list, arr) => list.forEach((s, i) => seedPoints(userIdOf(s.username), arr[i]));
  pts(sA1, [100, 90, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5]);
  pts(sA2, Array(12).fill(50));
  pts(sC, [25, 25, 25, 25]);
  pts(sB, Array(12).fill(60));
  pts(sE, Array(10).fill(60));
  pts(sD, [10, 10, 10]);
  // Top lớp chỉ hiện học sinh đang công khai: bật công khai cho mọi học sinh đã gieo điểm.
  const profIns = db.prepare(`INSERT INTO golden_profiles(user_id,nickname,nick_fold,avatar,public,updated) VALUES(?,?,?,?,1,?)`);
  const AVS = ['ca-heo', 'sao-bien', 'rua', 'ca', 'so', 'ngoc-trai', 'thuyen', 'mat-troi'];
  [...sA1, ...sA2, ...sB, ...sC, ...sD, ...sE].forEach((s, i) => {
    profIns.run(userIdOf(s.username), 'Nick ' + s.username.replace('.', ''), 'nick' + s.username.replace('.', ''), AVS[i % AVS.length], Date.now());
  });
  globalThis.__seed = { sA1, sB, sE };
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Phần 4: bảng trường ---------- */
test('tìm trường không dấu: "xuan giang", "song hong" đều tìm thấy; gõ lạ không có kết quả', async () => {
  const r1 = await A('schoolSearch', { q: 'xuan giang' });
  assert.ok(r1.some(s => s.name === 'THPT Xuân Giang'));
  const r2 = await Bt('schoolSearch', { q: 'SÔNG HỒNG' });
  assert.ok(r2.some(s => s.name === 'THPT Sông Hồng'));
  const r3 = await A('schoolSearch', { q: 'zzzqqq' });
  assert.equal(r3.length, 0);
});

test('đề nghị trường: trùng tên trả về trường đã có; đề nghị mới chờ duyệt; duyệt/từ chối', async () => {
  const dup = await A('schoolPropose', { name: 'thpt xuan giang', province: 'Hà Nội' });
  assert.equal(dup.exists, true); assert.equal(dup.school.name, 'THPT Xuân Giang');
  const p = await A('schoolPropose', { name: 'THPT Mới Lập', province: 'Hà Nội' });
  assert.ok(p.pending);
  const list = await admin('schoolRequests');
  const row = list.list.find(r => r.name === 'THPT Mới Lập');
  assert.equal(row.status, 'pending');
  const ok = await admin('schoolDecide', { id: row.id, ok: true });
  assert.equal(ok.school.name, 'THPT Mới Lập');
  const p2 = await A('schoolPropose', { name: 'THPT Không Duyệt', province: '' });
  const list2 = await admin('schoolRequests');
  const row2 = list2.list.find(r => r.name === 'THPT Không Duyệt');
  await admin('schoolDecide', { id: row2.id, ok: false });
  const list3 = await admin('schoolRequests');
  assert.equal(list3.list.find(r => r.id === row2.id).status, 'rejected');
});

test('lưu lớp bằng tên trường gõ không dấu thì tự gắn trường chuẩn; tên lạ thì để trống', async () => {
  const c1 = await A('saveClass', { name: '12F1', grade: 12, school: 'thpt xuan giang' });
  const row1 = db.prepare('SELECT school_id,school FROM classes WHERE id=?').get(c1.id);
  assert.ok(row1.school_id, 'phải gắn school_id khi tên khớp chính xác không dấu');
  assert.equal(row1.school, 'THPT Xuân Giang');
  const c2 = await A('saveClass', { name: '12F2', grade: 12, school: 'THPT Không Có Thật' });
  const row2 = db.prepare('SELECT school_id FROM classes WHERE id=?').get(c2.id);
  assert.equal(row2.school_id, null);
});

test('học sinh hai lớp khác trường chỉ tính một trường chính; đổi trường không nhân đôi điểm', async () => {
  // Học sinh a1.01 (Xuân Giang, 100 điểm) xin vào thêm lớp B (Sông Hồng).
  const s = globalThis.__seed.sA1[0];
  await Bt('addMembers', { class_id: clsB, names: [s.username] });
  const c = await loginAs(s.username, s.pass);
  const mine1 = await c('schoolMine');
  assert.ok(mine1.school, 'phải có trường chính');
  const before = schoolTotals();
  const list = await admin('schoolList');
  const xg = list.list.find(x => x.slug === schXG.slug), sh = list.list.find(x => x.slug === schSH.slug);
  // Đang ở trường nào thì đổi sang trường còn lại, rồi đổi lại để khôi phục số liệu.
  const other = mine1.school.slug === schXG.slug ? sh : xg;
  await admin('schoolSetUser', { user_id: userIdOf(s.username), school_id: other.id });
  const mine2 = await c('schoolMine');
  assert.equal(mine2.school.slug, other.slug);
  assert.equal(db.prepare('SELECT count(*) n FROM user_schools WHERE user_id=?').get(userIdOf(s.username)).n, 1, 'mỗi học sinh chỉ có một trường chính');
  assert.equal(schoolTotals(), before, 'tổng điểm toàn hệ không đổi khi đổi trường');
  await admin('schoolSetUser', { user_id: userIdOf(s.username), school_id: (mine1.school.slug === schXG.slug ? xg : sh).id });
  assert.equal((await c('schoolMine')).school.slug, mine1.school.slug);
});

test('bảng trường công khai: mặc định trung bình, đồng hạng 1,1,3; chế độ tổng khác thứ tự; dưới 10 em không hiện', async () => {
  const { status, body } = await get('/api/golden-schools');
  assert.equal(status, 200);
  assert.equal(body.mode, 'avg');
  const names = body.schools.map(s => s.name);
  assert.deepEqual(names, ['THPT Bắc Giang', 'THPT Sông Hồng', 'THPT Xuân Giang'], 'đồng hạng 60 điểm thì xếp theo tên');
  assert.deepEqual(body.schools.map(s => s.rank), [1, 1, 3]);
  assert.deepEqual(body.schools.map(s => s.avg), [60, 60, 48]);
  assert.ok(!names.includes('THPT Sông Đà'), 'trường 3 em có điểm không được hiện công khai');
  assert.equal(body.schools.find(s => s.name === 'THPT Xuân Giang').students, 28);
  const t = await get('/api/golden-schools?mode=total');
  assert.deepEqual(t.body.schools.map(s => s.name), ['THPT Xuân Giang', 'THPT Sông Hồng', 'THPT Bắc Giang']);
  assert.deepEqual(t.body.schools.map(s => s.rank), [1, 2, 3]);
  assert.equal(t.body.schools[0].total, 1345);
});

test('chi tiết trường: điểm theo khối; khách và người ngoài trường không thấy tên lớp/học sinh; người trong trường thấy lớp và top; lớp dưới 5 em không có top', async () => {
  const guest = await get('/api/golden-schools/' + schXG.slug);
  assert.equal(guest.status, 200);
  assert.equal(guest.body.classes, null, 'khách không thấy lớp');
  assert.equal(guest.body.grades.find(g => g.grade === 12).students, 28);
  assert.equal(guest.body.grades.find(g => g.grade === 12).total, 1345);
  assert.ok(!JSON.stringify(guest.body).includes('12A1') && !JSON.stringify(guest.body).includes('Học Sinh'), 'chi tiết khách không chứa tên lớp/học sinh');
  // Học sinh Sông Hồng xem trường Xuân Giang: không thấy lớp.
  const sb = globalThis.__seed.sB[0];
  const outsider = await loginAs(sb.username, sb.pass);
  const dOut = await outsider('schoolDetail', { slug: schXG.slug });
  assert.equal(dOut.classes, null);
  // Học sinh Xuân Giang xem trường mình: thấy lớp; A1 có top 5, C (4 em) không có top.
  const sa = globalThis.__seed.sA1[1];
  const insider = await loginAs(sa.username, sa.pass);
  const dIn = await insider('schoolDetail', { slug: schXG.slug });
  assert.ok(Array.isArray(dIn.classes) && dIn.classes.length >= 3);
  const a1 = dIn.classes.find(c => c.name === '12A1');
  assert.equal(a1.students, 12);
  assert.equal(a1.top.length, 5);
  assert.equal(a1.top[0].points, 100);
  assert.ok(a1.top.every(x => x.nickname && x.avatar), 'top lớp chỉ hiện biệt danh + ảnh mẫu');
  const c1 = dIn.classes.find(c => c.name === '12C1');
  assert.equal(c1.students, 4);
  assert.equal(c1.top, null, 'lớp dưới 5 em có điểm thì không hiện top');
});

test('API công khai không lộ họ tên, tên đăng nhập, tên lớp hay id nội bộ', async () => {
  const b = await get('/api/golden-schools');
  const d = await get('/api/golden-schools/' + schSH.slug);
  const txt = JSON.stringify(b.body) + JSON.stringify(d.body);
  for (const bad of ['Học Sinh', 'hs.', 'a1.01', 'b1.01', '12A1', '11B1', '"id":', 'user_id']) assert.ok(!txt.includes(bad), 'rò rỉ: ' + bad);
  assert.ok(!/\"id\"/.test(JSON.stringify(b.body.schools)), 'bảng trường công khai không trả id');
});

test('ranh giới tuần/tháng: điểm Chủ nhật tuần trước không tính tuần này; điểm tháng 11 không tính tháng 12', async () => {
  // Học sinh mới ở A1: 40 điểm ngày Chủ nhật tuần trước (2026-12-20), 30 điểm tháng 11.
  const rows = await A('bulkStudents', { class_id: clsA1, rows: [['z9.boundary', 'Học Sinh Biên']], confirm: true });
  const zid = userIdOf('z9.boundary');
  seedPoints(zid, 40, '2026-12-20');
  seedPoints(zid, 30, '2026-11-15');
  const week = await A('schoolBoard', { period: 'week' });
  const month = await A('schoolBoard', { period: 'month' });
  const all = await A('schoolBoard', { period: 'all' });
  const xgW = week.schools.find(s => s.slug === schXG.slug);
  const xgM = month.schools.find(s => s.slug === schXG.slug);
  const xgA = all.schools.find(s => s.slug === schXG.slug);
  assert.equal(xgW.total, 1345, 'tuần này không tính điểm 20/12');
  assert.equal(xgM.total, 1385, 'tháng 12 tính điểm 20/12 nhưng không tính tháng 11');
  assert.equal(xgA.total, 1415, 'tất cả tính cả điểm tháng 11');
});

test('gợi ý ghép trường gõ tay: tên gần giống được gợi ý; áp gợi ý gắn lớp', async () => {
  const c = await A('saveClass', { name: '12G1', grade: 12, school: 'THPT Xuân Giang - Cơ sở 2' });
  assert.equal(db.prepare('SELECT school_id FROM classes WHERE id=?').get(c.id).school_id, null);
  const sug = await admin('schoolSuggestions');
  const row = sug.list.find(r => r.text === 'THPT Xuân Giang - Cơ sở 2');
  assert.ok(row, 'phải gợi ý tên trường tự do chưa gắn');
  assert.ok(row.suggestions.some(s => s.name === 'THPT Xuân Giang' && s.match === 'near'));
  const list = await admin('schoolList');
  const xg = list.list.find(x => x.slug === schXG.slug);
  const r = await admin('schoolApplySuggestion', { text: 'THPT Xuân Giang - Cơ sở 2', school_id: xg.id });
  assert.equal(r.classes, 1);
  assert.ok(db.prepare('SELECT school_id FROM classes WHERE id=?').get(c.id).school_id, 'lớp đã được gắn trường chuẩn');
  const sug2 = await admin('schoolSuggestions');
  assert.ok(!sug2.list.some(x => x.text === 'THPT Xuân Giang - Cơ sở 2'), 'đã gắn thì không còn trong danh sách gợi ý');
});

test('gộp trường: xem trước đúng số; gộp xong điểm không đổi, không nhân đôi; hoàn tác khôi phục', async () => {
  const list = await admin('schoolList');
  const sd = list.list.find(x => x.slug === schSD.slug), sh = list.list.find(x => x.slug === schSH.slug);
  const pv = await admin('schoolMergePreview', { from_id: sd.id, to_id: sh.id });
  assert.equal(pv.users, 3); assert.equal(pv.classes, 1); assert.equal(pv.points, 30);
  const before = schoolTotals();
  const m = await admin('schoolMerge', { from_id: sd.id, to_id: sh.id });
  assert.equal(m.users, 3); assert.equal(m.classes, 1);
  assert.equal(schoolTotals(), before, 'tổng điểm không đổi sau khi gộp');
  const after = await admin('schoolList');
  assert.ok(!after.list.some(x => x.slug === schSD.slug), 'trường nguồn đã biến mất khỏi danh sách');
  const b = await get('/api/golden-schools');
  assert.equal(b.body.schools.find(s => s.slug === schSH.slug).students, 15);
  assert.equal(b.body.schools.find(s => s.slug === schSH.slug).total, 750);
  const merges = await admin('schoolMerges');
  const row = merges.list.find(x => x.from_name === 'THPT Sông Đà');
  const u = await admin('schoolMergeUndo', { id: row.id });
  assert.equal(u.users, 3); assert.equal(u.classes, 1);
  assert.equal(schoolTotals(), before);
  const back = await admin('schoolList');
  assert.ok(back.list.some(x => x.slug === schSD.slug), 'hoàn tác dựng lại trường nguồn');
  const b2 = await get('/api/golden-schools');
  assert.equal(b2.body.schools.find(s => s.slug === schSH.slug).students, 12);
  const no2 = await admin.no('schoolMergeUndo', { id: row.id });
  assert.match(no2, /đã được hoàn tác/);
});

test('điểm học tập và chuỗi học tập không thay đổi sau gộp trường và đổi trường', async () => {
  // Bảng streak_days thuộc về agent chuỗi học tập (chưa vào HEAD): nếu chưa
  // có bảng thì không có gì để động vào — chỉ kiểm tra khi bảng tồn tại.
  const has = t => db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name=?").get(t).n > 0;
  const snap = () => ({ att: db.prepare('SELECT count(*) n FROM attempts').get().n, streak: has('streak_days') ? db.prepare('SELECT count(*) n FROM streak_days').get().n : null, totals: schoolTotals() });
  const a = snap();
  const list = await admin('schoolList');
  const sd = list.list.find(x => x.slug === schSD.slug), sh = list.list.find(x => x.slug === schSH.slug);
  const m = await admin('schoolMerge', { from_id: sd.id, to_id: sh.id });
  const merges = await admin('schoolMerges');
  await admin('schoolMergeUndo', { id: merges.list[0].id });
  const b = snap();
  assert.deepEqual(b, a, 'gộp + hoàn tác không động vào attempts/streak_days/tổng điểm');
});

test('100.000 lượt cộng điểm: bảng trường và bảng cá nhân vẫn tải nhanh (số đo thật)', async () => {
  // 200 học sinh hiệu năng (ghi trực tiếp vào DB), mỗi em 500 dòng sổ điểm.
  const S = await import('../server/schools.mjs');
  const G = await import('../server/golden.mjs');
  const xg = (await admin('schoolList')).list.find(x => x.slug === schXG.slug);
  const insU = db.prepare(`INSERT INTO users(id,username,name,role,status,pass,created) VALUES(?,?,?,?,?,?,?)`);
  const insS = db.prepare(`INSERT INTO user_schools(user_id,school_id,source,updated) VALUES(?,?,?,?)`);
  const insL = db.prepare(`INSERT INTO golden_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`);
  const insT = db.prepare(`INSERT INTO golden_totals(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=excluded.total`);
  const today = vnToday();
  db.exec('BEGIN IMMEDIATE');
  const users = [];
  for (let i = 0; i < 200; i++) {
    const id = 'perf-' + i;
    insU.run(id, 'perf' + i, 'Perf ' + i, 'student', 'active', 'x', Date.now());
    insS.run(id, xg.id, 'auto', Date.now());
    users.push(id);
  }
  let k = 0;
  for (const u of users) for (let j = 0; j < 500; j++, k++) {
    const d = new Date(Date.now() + 7 * 36e5 - (j % 30) * 864e5).toISOString().slice(0, 10);
    insL.run('pf' + k, u, 'material', 1, null, d, Date.now(), 'pf:' + k);
  }
  for (const u of users) insT.run(u, 500, Date.now());
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT count(*) n FROM golden_ledger').get().n >= 100000, true);
  const t0 = Date.now(); S.schoolBoardData('week', 'avg'); const tBoard = Date.now() - t0;
  const t1 = Date.now(); S.schoolBoardData('all', 'total'); const tBoardAll = Date.now() - t1;
  const t2 = Date.now(); G.publicGoldenBoard('week', '127.0.0.1'); const tGold = Date.now() - t2;
  console.log(`  [perf] 100k dòng sổ điểm: bảng trường tuần ${tBoard} ms, tất cả ${tBoardAll} ms, bảng cá nhân ${tGold} ms`);
  assert.ok(tBoard < 5000 && tBoardAll < 5000 && tGold < 5000, 'bảng phải tải dưới 5 giây với 100k dòng');
});

test('mức điểm chỉ-đọc cho modal "Cách tích điểm" (phần 6): học sinh/giáo viên đọc được, không ghi được', async () => {
  const s = globalThis.__seed.sA1[2]; // a1.03: chưa test nào đăng nhập nên mật khẩu tạm còn hiệu lực
  const c = await loginAs(s.username, s.pass);
  const mine = await c('goldenRatesPublic');
  assert.equal(mine.rates.attendance, 1);
  assert.equal(mine.rates.exam, 2);
  assert.equal(mine.rates.daily_cap, 30);
  assert.ok(!('defs' in mine), 'không trả min/max hay nhãn cấu hình');
  const t = await A('goldenRatesPublic');
  assert.deepEqual(t.rates, mine.rates, 'giáo viên thấy cùng mức với học sinh');
  // Gửi kèm rates cũng không đổi được gì (chỉ đọc).
  const again = await c('goldenRatesPublic', { rates: { attendance: 99 } });
  assert.equal(again.rates.attendance, 1, 'gửi rates vào API chỉ-đọc không làm đổi mức');
  const adminRates = await admin('goldenRates');
  assert.equal(adminRates.rates.attendance, mine.rates.attendance, 'khớp mức thật của quản trị viên');
});

test('giới hạn tần suất API công khai bảng trường (chạy cuối vì dùng chung hạn mức theo IP)', async () => {
  let last = 0, saw429 = false;
  for (let i = 0; i < 31; i++) { const r = await get('/api/golden-schools'); last = r.status; if (r.status === 429) saw429 = true; }
  assert.equal(last, 429, 'vượt 30 lần/phút/IP thì bị chặn');
  assert.ok(saw429);
});
