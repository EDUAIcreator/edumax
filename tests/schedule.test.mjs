// Lịch thi + thông báo lịch thi (server/schedule.mjs).
// Bộ quét nhắc chỉ chạy qua lazySweep() (mỗi lần gọi action lịch thi, tối đa
// 1 lần/55s trong một tiến trình server) nên mỗi lần cần quét mới thì khởi
// động lại server bằng restart() với cùng DATA_DIR — đồng thời kiểm tra luôn
// hành vi khởi động lại (gửi bù, bỏ buổi đã bắt đầu, không trùng).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { zip } from './zip.mjs';
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-sched-')); let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.jar = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client();
let cls, clsB, sid, ex, u1;
async function start() { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); }
async function restart() { srv.kill(); await new Promise(r => srv.on('exit', r)); await start(); }
const mkStudent = async (c, t, username, name, clsId) => { const b = await t('bulkStudents', { class_id: clsId, rows: [[username, name]], confirm: true }); const pass = b.rows[0].pass; await c('login', { username, pass }); await c('changePassword', { old: pass, pass: P }); return (await c('me')).id; };
const Q = [...[1, 2, 3, 4, 5, 6].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i % 4, explain: 'X' }))];
const G = { mc: 10 };
// Gọi một action lịch thi để kích hoạt quét lười (lần đầu trong tiến trình).
const sweep = () => A('schedule', {});
const notices = async c => (await c('notices')).list;
const ofKind = (list, kind) => list.filter(n => n.kind === kind);
const remindFor = (list, kind, id) => list.filter(n => n.kind === 'sched_remind' && n.ref.startsWith(`schedrem:${kind}:${id}:`));
const vn = s => Date.parse(s + '+07:00'); // '2027-01-15T07:00:00' -> ms epoch
const dayStr = t => new Date(t + 7 * 36e5).toISOString().slice(0, 10);
const atDay = (days, hm = '07:00') => vn(dayStr(Date.now() + days * 864e5) + 'T' + hm + ':00');
before(async () => {
  await start(); db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  u1 = await mkStudent(s1, A, 'hs.mot', 'Học Sinh Một', cls);
  await mkStudent(s2, A, 'hs.hai', 'Học Sinh Hai', cls);
  await mkStudent(s3, Bt, 'hs.ba', 'Học Sinh Ba', clsB);
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề mạng', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: G, status: 'ready' });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('lịch thi tại trường: tạo, xem theo quyền, sửa ghi rõ cũ→mới, hủy', async () => {
  const start = Date.now() + 2 * 36e5;
  const { id } = await A('saveSession', { title: 'Kiểm tra Tin học', subject_id: sid, class_id: cls, start_at: start, duration_min: 60, room: '201', notes: 'Ôn chương 1', items: 'Máy tính', remind: ['1d', '1h'] });
  assert.ok((await s1('schedule', { from: Date.now(), to: Date.now() + 7 * 864e5 })).some(s => s.id === id));
  assert.equal((await s1('scheduleUpcoming')).length, 1);
  assert.ok(!(await s3('schedule', { from: Date.now(), to: Date.now() + 7 * 864e5 })).some(s => s.id === id));
  await s3.no('scheduleSession', { key: 'school:' + id });
  await Bt.no('saveSession', { id, title: 'X', class_id: cls, start_at: start });
  await s1.no('saveSession', { title: 'X', class_id: cls, start_at: start });
  // Giáo viên khác không tạo được lịch cho lớp không phụ trách.
  await Bt.no('saveSession', { title: 'X', class_id: cls, start_at: start, duration_min: 60 });
  // Quản trị viên tạo được lịch chung toàn trường; giáo viên thì không.
  const wide = (await admin('saveSession', { title: 'Thi chung toàn trường', class_id: null, start_at: Date.now() + 3 * 36e5, duration_min: 60 })).id;
  assert.ok((await s1('schedule', { from: Date.now(), to: Date.now() + 7 * 864e5 })).some(s => s.id === wide));
  assert.ok((await s3('schedule', { from: Date.now(), to: Date.now() + 7 * 864e5 })).some(s => s.id === wide));
  await A.no('saveSession', { title: 'X', class_id: null, start_at: start, duration_min: 60 });
  // Sửa giờ + phòng: thông báo đổi lịch ghi rõ cũ → mới.
  const r = await A('saveSession', { id, title: 'Kiểm tra Tin học', subject_id: sid, class_id: cls, start_at: start + 36e5, duration_min: 60, room: '202', remind: ['1d', '1h'] });
  assert.equal(r.id, id);
  const ch = ofKind(await notices(s1), 'sched_change');
  assert.equal(ch.length, 1); assert.match(ch[0].body, /201/); assert.match(ch[0].body, /202/);
  await A('cancelSession', { id });
  assert.ok(!(await s1('schedule', { from: Date.now(), to: Date.now() + 7 * 864e5 })).some(s => s.id === id));
  assert.equal(ofKind(await notices(s1), 'sched_cancel').length, 1);
  await admin('cancelSession', { id: wide }); // lịch chung chỉ quản trị viên hủy được
});

test('mốc nhắc 3d/1d/1h đúng, quét hai lần không trùng, chưa đến mốc thì không nhắc', async () => {
  const mk = async (title, start) => (await A('saveSession', { title, subject_id: sid, class_id: cls, start_at: start, duration_min: 60, remind: ['3d', '1d', '1h'] })).id;
  const t3 = Date.now() + 3 * 864e5 - 30000, t1 = Date.now() + 864e5 - 30000, tH = Date.now() + 36e5 - 30000;
  const [i3, i1, iH] = [await mk('Thi 3 ngày', t3), await mk('Thi 1 ngày', t1), await mk('Thi 1 giờ', tH)];
  const late = await mk('Thi chưa đến mốc', Date.now() + 36e5 + 180000); // mốc 1h còn 3 phút nữa mới đến
  await restart(); await sweep();
  const l1 = await notices(s1);
  assert.equal(remindFor(l1, 'school', i3).length, 1); assert.match(remindFor(l1, 'school', i3)[0].ref, /:3d:/);
  assert.equal(remindFor(l1, 'school', i1).length, 1); assert.match(remindFor(l1, 'school', i1)[0].ref, /:1d:/);
  assert.equal(remindFor(l1, 'school', iH).length, 1); assert.match(remindFor(l1, 'school', iH)[0].ref, /:1h:/);
  assert.equal(remindFor(l1, 'school', late).length, 0);
  await restart(); await sweep();
  const l2 = await notices(s1);
  assert.equal(remindFor(l2, 'school', i3).length, 1); assert.equal(remindFor(l2, 'school', i1).length, 1); assert.equal(remindFor(l2, 'school', iH).length, 1);
  for (const id of [i3, i1, iH, late]) await A('cancelSession', { id });
});

test('đổi giờ sau khi đã nhắc: bỏ nhắc cũ chưa đọc, nhắc mới theo giờ mới', async () => {
  const { id } = await A('saveSession', { title: 'Thi đổi giờ', subject_id: sid, class_id: cls, start_at: Date.now() + 59 * 60000, duration_min: 60, remind: ['1h'] });
  await restart(); await sweep();
  assert.equal(remindFor(await notices(s1), 'school', id).length, 1);
  await A('saveSession', { id, title: 'Thi đổi giờ', subject_id: sid, class_id: cls, start_at: Date.now() + 2 * 36e5, duration_min: 60, room: '203', remind: ['1h'] });
  let l = await notices(s1);
  assert.equal(remindFor(l, 'school', id).length, 0); // nhắc cũ v1 đã bị bỏ
  assert.ok(ofKind(l, 'sched_change').some(n => /203/.test(n.body)));
  // Giả lập thời gian trôi: dời giờ thi về 59 phút nữa (giữ phiên bản v2).
  db.prepare('UPDATE sched_sessions SET start_at=? WHERE id=?').run(Date.now() + 59 * 60000, id);
  await restart(); await sweep();
  l = await notices(s1);
  assert.equal(remindFor(l, 'school', id).length, 1); assert.match(remindFor(l, 'school', id)[0].ref, /:v2$/);
  await A('cancelSession', { id });
  assert.equal(remindFor(await notices(s1), 'school', id).length, 0); // hủy thì bỏ nhắc cũ
});

test('khởi động lại: gửi bù nhắc còn ý nghĩa, bỏ buổi đã bắt đầu', async () => {
  const mk = async title => (await A('saveSession', { title, subject_id: sid, class_id: cls, start_at: Date.now() + 59 * 60000, duration_min: 60, remind: ['1h'] })).id;
  const x = await mk('Thi X'), y = await mk('Thi Y');
  await restart(); await sweep();
  assert.equal(remindFor(await notices(s1), 'school', x).length, 1);
  assert.equal(remindFor(await notices(s1), 'school', y).length, 1);
  db.prepare('UPDATE sched_sessions SET start_at=? WHERE id=?').run(Date.now() - 30000, y); // Y đã bắt đầu trong lúc máy chủ tắt
  const z = await mk('Thi Z');
  await restart(); await sweep();
  const l = await notices(s1);
  assert.equal(remindFor(l, 'school', x).length, 1); // không trùng
  assert.equal(remindFor(l, 'school', y).length, 1); // không nhắc thêm cho buổi đã bắt đầu
  assert.equal(remindFor(l, 'school', z).length, 1); // gửi bù cho buổi mới
  for (const id of [x, y, z]) await A('cancelSession', { id });
});

test('kỳ thi trực tuyến: nhắc mốc, vừa mở, đổi giờ, đã nộp không nhắc', async () => {
  const now0 = Date.now();
  const c1 = (await A('createContest', { title: 'KT sắp mở', class_id: cls, sets: [{ exam_id: ex.id }], open_at: now0 + 59 * 60000, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await restart(); await sweep();
  assert.equal(remindFor(await notices(s1), 'contest', c1).length, 1);
  const c2 = (await A('createContest', { title: 'KT vừa mở', class_id: cls, sets: [{ exam_id: ex.id }], open_at: now0 - 30000, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await restart(); await sweep();
  const l2 = await notices(s1);
  assert.equal(ofKind(l2, 'sched_open').filter(n => n.ref.includes(c2)).length, 1);
  assert.equal(remindFor(l2, 'contest', c2).length, 0); // đã mở thì không nhắc mốc nữa
  // Đổi giờ mở của kỳ thi chưa mở: báo đổi lịch + nhắc lại theo giờ mới.
  const c3 = (await A('createContest', { title: 'KT đổi giờ', class_id: cls, sets: [{ exam_id: ex.id }], open_at: now0 + 2 * 36e5, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await restart(); await sweep(); // bộ quét ghi nhận phiên bản cũ trước khi đổi
  await A('updateContest', { id: c3, title: 'KT đổi giờ', open_at: Date.now() + 59 * 60000, close_at: null, max_attempts: 1, monitor: 'none', reveal: 'after' });
  await restart(); await sweep();
  const l3 = await notices(s1);
  assert.ok(ofKind(l3, 'sched_change').some(n => n.ref.includes(c3) && /Đổi giờ mở/.test(n.body)));
  assert.equal(remindFor(l3, 'contest', c3).length, 1);
  // Giới hạn đã biết: tạo rồi đổi giờ trong cùng một phút (trước lần quét đầu
  // tiên) thì không có thông báo đổi lịch — nhưng nhắc vẫn đúng giờ mới.
  const c5 = (await A('createContest', { title: 'KT đổi ngay', class_id: cls, sets: [{ exam_id: ex.id }], open_at: now0 + 2 * 36e5, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  await A('updateContest', { id: c5, title: 'KT đổi ngay', open_at: Date.now() + 59 * 60000, close_at: null, max_attempts: 1, monitor: 'none', reveal: 'after' });
  await restart(); await sweep();
  const l5 = await notices(s1);
  assert.equal(ofKind(l5, 'sched_change').filter(n => n.ref.includes(c5)).length, 0);
  assert.equal(remindFor(l5, 'contest', c5).length, 1);
  // Học sinh đã nộp thì không nhắc nữa; bạn chưa nộp vẫn được nhắc.
  const c4 = (await A('createContest', { title: 'KT đã nộp', class_id: cls, sets: [{ exam_id: ex.id }], open_at: now0 - 30000, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  const m4 = await A('monitor', { id: c4 }), info = await s1('contestInfo', { code: m4.code });
  const a = await s1('startAttempt', { set_id: info.sets[0].id, agree: true });
  await s1('submitAttempt', { id: a.id });
  db.prepare('UPDATE contests SET open_at=? WHERE id=?').run(Date.now() + 59 * 60000, c4);
  await restart(); await sweep();
  const l4a = await notices(s1), l4b = await notices(s2);
  assert.equal(remindFor(l4a, 'contest', c4).length, 0);
  assert.equal(remindFor(l4b, 'contest', c4).length, 1);
});

test('rời lớp không còn nhận nhắc', async () => {
  const { id } = await Bt('saveSession', { title: 'Thi lớp 12B1', subject_id: sid, class_id: clsB, start_at: Date.now() + 59 * 60000, duration_min: 60, remind: ['1h'] });
  db.prepare("UPDATE members SET status='left' WHERE class_id=? AND user_id=(SELECT id FROM users WHERE username='hs.ba')").run(clsB);
  await restart(); await sweep();
  assert.equal(remindFor(await notices(s3), 'school', id).length, 0);
  await Bt('cancelSession', { id });
});

test('nhập từ bảng dán: xem trước, báo lỗi từng dòng, xác nhận chỉ nhập dòng hợp lệ', async () => {
  const text = ['Tên buổi thi\tMôn\tLớp\tNgày\tGiờ bắt đầu\tThời lượng (phút)\tPhòng\tGhi chú\tVật dụng cần mang',
    'Kiểm tra giữa kỳ\tToán\t12A1\t15/01/2027\t07:00\t90\t201\t\tĐem máy tính',
    'Thi sai ngày\tToán\t12A1\t32/13/2027\t07:00\t90\t201\t\t',
    'Thi lớp lạ\tToán\t12B1\t16/01/2027\t07:00\t90\t201\t\t'].join('\n');
  const { rows } = await A('importSchedule', { text });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].ok, true); assert.equal(rows[0].title, 'Kiểm tra giữa kỳ');
  assert.equal(rows[1].ok, false); assert.match(rows[1].errors.join(' '), /ngày/);
  assert.equal(rows[2].ok, false); assert.match(rows[2].errors.join(' '), /không phụ trách/);
  const r = await A('importScheduleConfirm', { rows: rows.filter(x => x.ok) });
  assert.equal(r.created, 1);
  assert.ok((await s1('schedule', { from: vn('2027-01-01T00:00:00'), to: vn('2027-02-01T00:00:00') })).some(s => s.title === 'Kiểm tra giữa kỳ'));
});

test('nhập từ file .xlsx thật qua upload', async () => {
  const ss = `<si><t>Tên buổi thi</t></si><si><t>Môn</t></si><si><t>Lớp</t></si><si><t>Ngày</t></si><si><t>Giờ bắt đầu</t></si><si><t>Thời lượng (phút)</t></si><si><t>Phòng</t></si>`;
  const sheet = `<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c><c r="G1" t="s"><v>6</v></c></row><row><c r="A2" t="inlineStr"><is><t>Thi thử xlsx</t></is></c><c r="B2" t="inlineStr"><is><t>Toán</t></is></c><c r="C2" t="inlineStr"><is><t>12A1</t></is></c><c r="D2" t="inlineStr"><is><t>20/01/2027</t></is></c><c r="E2" t="inlineStr"><is><t>07:30</t></is></c><c r="F2"><v>60</v></c><c r="G2" t="inlineStr"><is><t>202</t></is></c></row></sheetData></worksheet>`;
  const buf = zip({ 'xl/sharedStrings.xml': `<sst count="7" uniqueCount="7">${ss}</sst>`, 'xl/worksheets/sheet1.xml': sheet });
  const up = await fetch(`${B}/api/upload?kind=mat&name=lich.xlsx`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: A.jar() }, body: buf });
  assert.equal(up.status, 200);
  const { rows } = await A('importSchedule', { file_id: (await up.json()).id });
  assert.equal(rows.length, 1); assert.equal(rows[0].ok, true); assert.equal(rows[0].title, 'Thi thử xlsx');
  assert.equal((await A('importScheduleConfirm', { rows })).created, 1);
});

test('cảnh báo trùng giờ và 3 buổi/ngày, vẫn lưu được, không lộ lịch lớp khác', async () => {
  const d = atDay(4); // ngày thi: 4 ngày nữa, 07:00
  const a1 = (await A('saveSession', { title: 'Sáng 1', subject_id: sid, class_id: cls, start_at: d, duration_min: 90, remind: ['1d'] })).id;
  const w2 = await A('saveSession', { title: 'Sáng 2 trùng', subject_id: sid, class_id: cls, start_at: d + 60 * 60000, duration_min: 60, remind: ['1d'] });
  assert.match(w2.warns.join(' '), /Trùng giờ/); assert.match(w2.warns.join(' '), /Sáng 1/);
  const w3 = await A('saveSession', { title: 'Sáng 3', subject_id: sid, class_id: cls, start_at: d + 3 * 36e5, duration_min: 60, remind: ['1d'] });
  assert.match(w3.warns.join(' '), /3 buổi/);
  // Lớp khác có buổi trùng giờ nhưng giáo viên này không được biết.
  const d2 = atDay(5);
  await Bt('saveSession', { title: 'BÍ MẬT LỚP B', subject_id: sid, class_id: clsB, start_at: d2, duration_min: 90, remind: ['1d'] });
  const w4 = await A('saveSession', { title: 'Sáng 4', subject_id: sid, class_id: cls, start_at: d2 + 30 * 60000, duration_min: 60, remind: ['1d'] });
  assert.ok(!w4.warns.join(' ').includes('BÍ MẬT LỚP B')); assert.ok(!/Trùng giờ/.test(w4.warns.join(' ')));
  for (const id of [a1, w2.id, w3.id, w4.id]) await A('cancelSession', { id });
});

test('.ics: 07:00 sáng, qua nửa đêm, qua năm mới', async () => {
  const mk = async (title, start, dur) => (await A('saveSession', { title, subject_id: sid, class_id: cls, start_at: start, duration_min: dur, room: '201' })).id;
  const s7 = await mk('Thi 7 giờ', vn('2027-01-15T07:00:00'), 90);
  const sMid = await mk('Thi qua nửa đêm', vn('2027-01-15T23:30:00'), 90);
  const sNew = await mk('Thi qua năm mới', vn('2027-12-31T23:00:00'), 120);
  const i7 = (await A('scheduleIcs', { key: 'school:' + s7 })).ics;
  assert.match(i7, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20270115T070000/); assert.match(i7, /DTEND;TZID=Asia\/Ho_Chi_Minh:20270115T083000/);
  assert.match(i7, /BEGIN:VTIMEZONE/); assert.match(i7, /TZID:Asia\/Ho_Chi_Minh/); assert.match(i7, /SUMMARY:Thi 7 giờ/); assert.match(i7, /LOCATION:Phòng 201/);
  const iM = (await A('scheduleIcs', { key: 'school:' + sMid })).ics;
  assert.match(iM, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20270115T233000/); assert.match(iM, /DTEND;TZID=Asia\/Ho_Chi_Minh:20270116T010000/);
  const iN = (await A('scheduleIcs', { key: 'school:' + sNew })).ics;
  assert.match(iN, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20271231T230000/); assert.match(iN, /DTEND;TZID=Asia\/Ho_Chi_Minh:20280101T010000/);
  await s3.no('scheduleIcs', { key: 'school:' + s7 }); // học sinh lớp khác
  for (const id of [s7, sMid, sNew]) await A('cancelSession', { id });
});

test('số người đã đọc: giáo viên xem được, học sinh khác lớp/giáo viên khác bị chặn', async () => {
  const { id } = await A('saveSession', { title: 'Thi đếm đọc', subject_id: sid, class_id: cls, start_at: Date.now() + 2 * 36e5, duration_min: 60 });
  const n = (await notices(s1)).find(x => x.kind === 'sched_new' && x.ref.includes(id));
  await s1('markNotices', { ids: [n.id] });
  const r = await A('scheduleReads', { key: 'school:' + id });
  assert.equal(r.total, 2); assert.equal(r.read, 1);
  assert.equal(r.students.find(x => x.username === 'hs.mot').read, true);
  assert.equal(r.students.find(x => x.username === 'hs.hai').read, false);
  await Bt.no('scheduleReads', { key: 'school:' + id });
  await s1.no('scheduleReads', { key: 'school:' + id });
  await A('cancelSession', { id });
});

test('đặt mốc nhắc cho kỳ thi trực tuyến; trang tổng quan tối đa 3 buổi', async () => {
  const c = (await A('createContest', { title: 'KT mốc nhắc', class_id: cls, sets: [{ exam_id: ex.id }], open_at: Date.now() + 2 * 864e5, max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  assert.deepEqual((await A('setContestRemind', { contest_id: c, remind: ['3d'] })).remind, ['3d']);
  assert.deepEqual((await A('scheduleSession', { key: 'contest:' + c })).remind, ['3d']);
  await Bt.no('setContestRemind', { contest_id: c, remind: ['1d'] });
  await s1.no('setContestRemind', { contest_id: c, remind: ['1d'] });
  for (let i = 0; i < 4; i++) await A('saveSession', { title: 'Thi sắp tới ' + (i + 1), subject_id: sid, class_id: cls, start_at: Date.now() + (i + 1) * 36e5, duration_min: 60 });
  const up = await s1('scheduleUpcoming');
  assert.equal(up.length, 3); assert.ok(up[0].start_at < up[1].start_at && up[1].start_at < up[2].start_at);
  const tw = await A('scheduleUpcoming');
  assert.ok(tw.length >= 4); assert.ok(tw.every(s => s.start_at < Date.now() + 7 * 864e5));
});
