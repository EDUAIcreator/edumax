// Chia lại nhóm Collab — lưu bản cũ + khôi phục trong 30 ngày (mục 1, 28/12).
// Thay thế khóa tạm (tests/khoa-chia-dot1.test.mjs đã viết lại theo hành vi
// mới): chia lại không còn bị chặn 403 nữa; thay vào đó máy chủ CẤT nhóm cũ
// vào bản lưu trước khi xóa, khôi phục được trong 30 ngày. Khi dự án đã có
// điểm hoặc bài nộp thì phải tick xác nhận (d.ack) — máy chủ kiểm tra lại,
// kể cả gọi thẳng API.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 4490 + Math.floor(Math.random() * 30), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-chialuu-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.cookie = () => c; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return { body: j, status: f.status }; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), T = client(), s1 = client(), s2 = client(), s3 = client();
let cls, u1, u2, u3;
const pdf = Buffer.from('%PDF-1.4 noi dung tep nhom goc').toString('base64');
// Dự án đủ hình: 2 nhóm / 5 việc (todo+doing+done) / 2 tệp / 1 ghi chú / 1 điểm.
let pAck, pRestore, pPrior, pExpire, pClean, pCounts;
const snapOf = async pid => (await T('collabSnapshots', { project_id: pid }))[0];
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.chia', name: 'GV Chia Lưu', role: 'teacher' });
  await T('login', { username: 'gv.chia', pass }); await T('changePassword', { old: pass, pass: P });
  cls = (await T('saveClass', { name: 'Lớp Chia Lưu', grade: 10 })).id;
  const code = (await T('classDetail', { id: cls })).code;
  for (const [c, n, nm] of [[s1, 'hs.mot', 'Học Sinh Một'], [s2, 'hs.hai', 'Học Sinh Hai'], [s3, 'hs.ba', 'Học Sinh Ba']]) { await c('register', { username: n, name: nm, pass: P, code }); await c('login', { username: n, pass: P }); }
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id;
  await T('approveMember', { class_id: cls, user_id: u1, ok: true }); await T('approveMember', { class_id: cls, user_id: u2, ok: true }); await T('approveMember', { class_id: cls, user_id: u3, ok: true });
  const mk = async title => (await T('saveProject', { class_id: cls, title, goal: 'Mục tiêu', product: 'Video', criteria: ['Tiêu chí 1'], due: Date.now() + 7 * 864e5 })).id;
  // Gieo hình chuẩn cho một dự án: 2 nhóm, 5 việc, 2 tệp, 1 ghi chú, 1 điểm.
  const seedFull = async pid => {
    await T('groupize', { project_id: pid, mode: 'manual', groups: [{ name: 'Nhóm 1', members: [u1, u2] }, { name: 'Nhóm 2', members: [u3] }] });
    const gs = (await T('collabProject', { id: pid })).groups;
    const g1 = gs.find(g => g.name === 'Nhóm 1').id, g2 = gs.find(g => g.name === 'Nhóm 2').id;
    const t1 = await s1('saveTask', { group_id: g1, title: 'Việc cần làm' });
    const t2 = await s1('saveTask', { group_id: g1, title: 'Việc đang làm' });
    const t3 = await s1('saveTask', { group_id: g1, title: 'Việc đã xong' });
    await s1('moveTask', { id: t2.id, status: 'doing' }); await s1('moveTask', { id: t3.id, status: 'done' });
    const t4 = await s3('saveTask', { group_id: g2, title: 'Việc nhóm 2 cần làm' });
    const t5 = await s3('saveTask', { group_id: g2, title: 'Việc nhóm 2 đã xong' });
    await s3('moveTask', { id: t5.id, status: 'done' });
    await s1('collabUpload', { group_id: g1, name: 'bai-nhom-1.pdf', data: pdf });
    await s3('collabUpload', { group_id: g2, name: 'bai-nhom-2.pdf', data: pdf });
    await s1('saveGroupNote', { group_id: g1, base_ver: 0, body: 'Ghi chú nhóm 1 — giữ nguyên sau khôi phục.' });
    await T('gradeGroup', { project_id: pid, group_id: g1, group_score: 8, adjustments: [{ user_id: u1, adj: 0.5, reason: 'Tốt' }] });
    return { g1, g2, tasks: [t1.id, t2.id, t3.id, t4.id, t5.id] };
  };
  pAck = await mk('Dự án kiểm tra tick'); await seedFull(pAck);
  pRestore = await mk('Dự án kiểm tra khôi phục'); await seedFull(pRestore);
  pPrior = await mk('Dự án kiểm tra bản lưu trước khi khôi phục'); await seedFull(pPrior);
  pExpire = await mk('Dự án kiểm tra hết hạn'); await seedFull(pExpire);
  pClean = await mk('Dự án sạch');
  await T('groupize', { project_id: pClean, mode: 'manual', groups: [{ name: 'Nhóm 1', members: [u1, u2] }] });
  const gClean = (await T('collabProject', { id: pClean })).groups[0].id;
  await s1('saveTask', { group_id: gClean, title: 'Việc chưa xong' });
  pCounts = await mk('Dự án kiểm tra số lượng'); await seedFull(pCounts);
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('không tick thì không chia lại được khi có điểm: 400 mã collab_regroup_ack_required, nhóm cũ còn nguyên', async () => {
  const beforeGroups = (await T('collabProject', { id: pAck })).groups.map(g => g.id);
  const { body, status } = await T.no('groupize', { project_id: pAck, mode: 'random', count: 2, replace: true });
  assert.equal(status, 400);
  assert.equal(body.code, 'collab_regroup_ack_required');
  assert.deepEqual((await T('collabProject', { id: pAck })).groups.map(g => g.id), beforeGroups);
  assert.deepEqual(await T('collabSnapshots', { project_id: pAck }), [], 'chia lại thất bại thì không được tạo bản lưu');
});

test('chia lại có tick: bản lưu chứa đủ 2 nhóm/5 việc/2 tệp/1 điểm; nhóm mới thay nhóm cũ', async () => {
  const beforeGroups = (await T('collabProject', { id: pAck })).groups.map(g => g.id);
  const r = await T('groupize', { project_id: pAck, mode: 'random', count: 2, replace: true, ack: true });
  assert.equal(r.groups, 2);
  assert.ok(r.snapshot, 'groupize replace phải trả về bản lưu');
  assert.deepEqual(r.snapshot.summary, { groups: 2, tasks: 5, files: 2, scores: 1, notes: 1 });
  assert.ok(r.snapshot.expires - Date.now() > 29 * 864e5 && r.snapshot.expires - Date.now() <= 30 * 864e5, 'bản lưu hết hạn sau 30 ngày');
  const afterGroups = (await T('collabProject', { id: pAck })).groups;
  assert.equal(afterGroups.length, 2);
  assert.ok(afterGroups.every(g => !beforeGroups.includes(g.id)), 'nhóm mới phải khác id nhóm cũ');
  const list = await T('collabSnapshots', { project_id: pAck });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, r.snapshot.id);
  assert.equal(list[0].by_name, 'GV Chia Lưu');
  assert.deepEqual(list[0].summary, { groups: 2, tasks: 5, files: 2, scores: 1, notes: 1 });
});

test('khôi phục đưa đúng nhóm/việc/ghi chú/tệp/điểm về, nhóm mới biến mất', async () => {
  const r = await T('groupize', { project_id: pRestore, mode: 'random', count: 3, replace: true, ack: true });
  assert.ok(r.snapshot);
  const snap = await snapOf(pRestore);
  const back = await T('restoreSnapshot', { snapshot_id: snap.id });
  assert.deepEqual(back.restored, { groups: 2, tasks: 5, files: 2, scores: 1, notes: 1 });
  assert.equal(back.skipped_files, 0);
  const proj = await T('collabProject', { id: pRestore });
  assert.deepEqual(proj.groups.map(g => g.name).sort(), ['Nhóm 1', 'Nhóm 2']);
  const g1 = proj.groups.find(g => g.name === 'Nhóm 1'), g2 = proj.groups.find(g => g.name === 'Nhóm 2');
  assert.deepEqual(g1.members.map(m => m.name).sort(), ['Học Sinh Hai', 'Học Sinh Một']);
  assert.deepEqual(g2.members.map(m => m.name), ['Học Sinh Ba']);
  const d1 = await T('groupDetail', { group_id: g1.id }), d2 = await T('groupDetail', { group_id: g2.id });
  assert.deepEqual(d1.tasks.map(t => t.status).sort(), ['doing', 'done', 'todo'], 'trạng thái từng việc phải giữ nguyên');
  assert.deepEqual(d2.tasks.map(t => t.status).sort(), ['done', 'todo']);
  assert.equal(d1.note.body, 'Ghi chú nhóm 1 — giữ nguyên sau khôi phục.');
  assert.equal(d1.note.ver, 1, 'số phiên bản ghi chú phải giữ nguyên');
  assert.deepEqual(d1.files.map(f => f.name), ['bai-nhom-1.pdf']);
  assert.deepEqual(d2.files.map(f => f.name), ['bai-nhom-2.pdf']);
  assert.equal(d1.scores.length, 1);
  assert.equal(d1.scores[0].group_score, 8); assert.equal(d1.scores[0].adj, 0.5); assert.equal(d1.scores[0].reason, 'Tốt');
  // Nội dung tệp trên đĩa vẫn tải được sau khôi phục.
  const fileRes = await fetch(`${B}/file/${d1.files[0].file_id}`, { headers: { cookie: T.cookie() } });
  assert.equal(fileRes.status, 200);
  assert.equal(Buffer.from(await fileRes.arrayBuffer()).toString(), '%PDF-1.4 noi dung tep nhom goc');
});

test('khôi phục khi đã có nhóm mới: nhóm hiện tại được cất vào bản lưu mới trước khi ghi đè', async () => {
  const r1 = await T('groupize', { project_id: pPrior, mode: 'random', count: 2, replace: true, ack: true });
  const snap1 = r1.snapshot.id;
  const r2 = await T('groupize', { project_id: pPrior, mode: 'random', count: 3, replace: true, ack: true });
  assert.ok(r2.snapshot, 'lần chia lại thứ hai cũng phải tạo bản lưu');
  const before = await T('collabSnapshots', { project_id: pPrior });
  assert.equal(before.length, 2);
  const back = await T('restoreSnapshot', { snapshot_id: snap1 });
  assert.ok(back.prior_snapshot, 'khôi phục phải cất nhóm hiện tại vào bản lưu mới');
  assert.deepEqual(back.prior_snapshot.summary, { groups: 3, tasks: 0, files: 0, scores: 0, notes: 0 }, 'bản lưu trước khi khôi phục phải ghi đúng nhóm hiện tại (3 nhóm mới, chưa có việc/điểm)');
  const after = await T('collabSnapshots', { project_id: pPrior });
  assert.equal(after.length, 3, 'sau khôi phục phải có thêm 1 bản lưu (của nhóm hiện tại)');
  assert.equal(after[0].id, back.prior_snapshot.id, 'bản lưu mới nhất là bản lưu của nhóm hiện tại');
  assert.deepEqual((await T('collabProject', { id: pPrior })).groups.map(g => g.name).sort(), ['Nhóm 1', 'Nhóm 2'], 'nhóm cũ đã về');
});

test('bản lưu quá 30 ngày hết hạn: không liệt kê, khôi phục bị từ chối, sweep xóa', async () => {
  const r = await T('groupize', { project_id: pExpire, mode: 'random', count: 2, replace: true, ack: true });
  const snapId = r.snapshot.id;
  assert.equal((await T('collabSnapshots', { project_id: pExpire })).length, 1);
  const db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  db.prepare('UPDATE collab_snapshots SET expires=? WHERE id=?').run(Date.now() - 1000, snapId);
  assert.deepEqual(await T('collabSnapshots', { project_id: pExpire }), [], 'bản lưu hết hạn không được liệt kê');
  const { body, status } = await T.no('restoreSnapshot', { snapshot_id: snapId });
  assert.equal(status, 410);
  assert.equal(body.code, 'collab_snapshot_expired');
  await T('contests'); // contests() chạy sweep() → sweepCollabSnapshots()
  assert.equal(db.prepare('SELECT count(*) n FROM collab_snapshots WHERE id=?').get(snapId).n, 0, 'sweep phải xóa bản lưu hết hạn');
  db.close();
});

test('học sinh gọi API chia lại/khôi phục/xem bản lưu bị từ chối', async () => {
  const snap = await snapOf(pAck);
  const g1 = await s1.no('groupize', { project_id: pAck, mode: 'random', count: 2, replace: true, ack: true });
  assert.equal(g1.status, 403); assert.equal(g1.body.code, 'auth_forbidden');
  const g2 = await s1.no('restoreSnapshot', { snapshot_id: snap.id });
  assert.equal(g2.status, 403); assert.equal(g2.body.code, 'auth_forbidden');
  const g3 = await s1.no('collabSnapshots', { project_id: pAck });
  assert.equal(g3.status, 403); assert.equal(g3.body.code, 'auth_forbidden');
  assert.equal((await T('collabSnapshots', { project_id: pAck })).length, 1, 'học sinh gọi API lỗi không được làm thay đổi bản lưu');
});

test('chia lại dự án chưa có điểm/bài nộp vẫn chạy không cần tick; vẫn tạo bản lưu', async () => {
  const r = await T('groupize', { project_id: pClean, mode: 'random', count: 2, replace: true });
  assert.equal(r.groups, 2);
  assert.ok(r.snapshot, 'dự án sạch chia lại cũng phải có bản lưu');
  assert.deepEqual(r.snapshot.summary, { groups: 1, tasks: 1, files: 0, scores: 0, notes: 0 });
});

test('hộp xác nhận: collabProject trả đúng số lượng thật (2 nhóm/5 việc/2 tệp/1 điểm, khóa graded)', async () => {
  const p = await T('collabProject', { id: pCounts });
  assert.deepEqual(p.regroup, { lock: 'graded', groups: 2, tasks: 5, files: 2, scores: 1, notes: 1 });
  const clean = await T('collabProject', { id: pClean });
  assert.equal(clean.regroup.lock, null, 'dự án sạch không khóa, không bắt tick');
});
