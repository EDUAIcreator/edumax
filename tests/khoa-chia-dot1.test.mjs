// Khóa tạm nút chia lại nhóm Collab — ĐÃ ĐƯỢC THAY BẰNG MỤC 1 (28/12):
// nút chia lại MỞ LẠI cho dự án có điểm/bài nộp vì đã có bản lưu/khôi phục.
// File này viết lại theo hành vi mới (ghi rõ test nào đổi và vì sao):
// - 3 test "chặn 403 collab_regroup_locked" cũ → nay assert: không tick thì
//   400 mã collab_regroup_ack_required; có tick thì chia lại được VÀ tạo
//   bản lưu đúng số lượng (chi tiết bản lưu/khôi phục ở chia-luu-dot1).
// - Test "vẫn cho phép khi chưa có điểm/bài nộp" giữ nguyên ý (không bắt
//   tick), thêm assert bản lưu vẫn được tạo.
// - Test giao diện: nút KHÔNG còn disabled, không còn dòng "Tạm khóa…",
//   thay bằng mục "Bản lưu" liệt kê bản lưu + nút Khôi phục (xem
//   tests/khoa-chia-dot1-check.mjs); học sinh không thấy mục Bản lưu.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, spawnSync } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const PORT = 4480 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-khoachia-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return { body: j, status: f.status }; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), T = client(), s1 = client(), s2 = client(), s3 = client();
let cls, u1, u2, u3, pDiem, pViec, pTep, pSach, pTrong, gDiem, gViec, gTep, gSach, gTrong;
const pdf = Buffer.from('%PDF-1.4 file nhom').toString('base64');
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.khoa', name: 'GV Khoa', role: 'teacher' });
  await T('login', { username: 'gv.khoa', pass }); await T('changePassword', { old: pass, pass: P });
  cls = (await T('saveClass', { name: 'Lớp Khóa Chia', grade: 10 })).id;
  const code = (await T('classDetail', { id: cls })).code;
  for (const [c, n, nm] of [[s1, 'hs.mot', 'Học Sinh Một'], [s2, 'hs.hai', 'Học Sinh Hai'], [s3, 'hs.ba', 'Học Sinh Ba']]) { await c('register', { username: n, name: nm, pass: P, code }); await c('login', { username: n, pass: P }); }
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id;
  await T('approveMember', { class_id: cls, user_id: u1, ok: true }); await T('approveMember', { class_id: cls, user_id: u2, ok: true }); await T('approveMember', { class_id: cls, user_id: u3, ok: true });
  const mk = async title => (await T('saveProject', { class_id: cls, title, goal: 'Mục tiêu', product: 'Video', criteria: ['Tiêu chí 1'], due: Date.now() + 7 * 864e5 })).id;
  pDiem = await mk('Dự án có điểm'); pViec = await mk('Dự án có việc xong'); pTep = await mk('Dự án có tệp'); pSach = await mk('Dự án sạch'); pTrong = await mk('Dự án trống');
  for (const pid of [pDiem, pViec, pTep, pSach, pTrong]) await T('groupize', { project_id: pid, mode: 'manual', groups: [{ name: 'Nhóm 1', members: [u1, u2] }] });
  gDiem = (await T('collabProject', { id: pDiem })).groups[0].id;
  gViec = (await T('collabProject', { id: pViec })).groups[0].id;
  gTep = (await T('collabProject', { id: pTep })).groups[0].id;
  gSach = (await T('collabProject', { id: pSach })).groups[0].id;
  gTrong = (await T('collabProject', { id: pTrong })).groups[0].id;
  // pDiem: chấm điểm nhóm 8 — giống dự án thử "KIỂM TRA COLLAB" trên web thật.
  await T('gradeGroup', { project_id: pDiem, group_id: gDiem, group_score: 8, adjustments: [{ user_id: u1, adj: 0, reason: '' }] });
  // pViec: một việc đã chuyển sang Xong (= bài nộp).
  const t = await s1('saveTask', { group_id: gViec, title: 'Việc đã nộp' });
  await s2('moveTask', { id: t.id, status: 'done' });
  // pTep: một tệp đã nộp.
  await s1('collabUpload', { group_id: gTep, name: 'bai-nop.pdf', data: pdf });
  // pSach: chỉ một việc Cần làm (chưa nộp) → không khóa.
  await s1('saveTask', { group_id: gSach, title: 'Việc chưa xong' });
  // pTrong: không việc, không tệp, không điểm → không khóa.
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('dự án có điểm nhóm: không còn chặn 403; không tick thì 400 mã collab_regroup_ack_required; có tick thì chia lại được + tạo bản lưu', async () => {
  const p = await T('collabProject', { id: pDiem });
  assert.equal('regroup_locked' in p, false, 'trường regroup_locked của khóa tạm đã gỡ');
  assert.equal(p.regroup.lock, 'graded', 'hàm kiểm tra đã có điểm/bài nộp vẫn giữ lại để dùng cho cảnh báo + tick');
  const { body, status } = await T.no('groupize', { project_id: pDiem, mode: 'random', count: 2, replace: true });
  assert.equal(status, 400);
  assert.equal(body.code, 'collab_regroup_ack_required');
  // Nhóm cũ còn nguyên sau lần chặn.
  assert.equal((await T('collabProject', { id: pDiem })).groups[0].id, gDiem);
  const r = await T('groupize', { project_id: pDiem, mode: 'random', count: 2, replace: true, ack: true });
  assert.equal(r.groups, 2);
  assert.ok(r.snapshot);
  assert.deepEqual(r.snapshot.summary, { groups: 1, tasks: 0, files: 0, scores: 1, notes: 0 });
});

test('dự án có việc đã xong (bài nộp): không tick thì bị từ chối; có tick thì chia lại tay được + tạo bản lưu', async () => {
  assert.equal((await T('collabProject', { id: pViec })).regroup.lock, 'submitted');
  const { body, status } = await T.no('groupize', { project_id: pViec, mode: 'manual', groups: [{ name: 'Nhóm mới', members: [u1, u2] }], replace: true });
  assert.equal(status, 400);
  assert.equal(body.code, 'collab_regroup_ack_required');
  assert.equal((await T('collabProject', { id: pViec })).groups[0].id, gViec);
  const r = await T('groupize', { project_id: pViec, mode: 'manual', groups: [{ name: 'Nhóm mới', members: [u1, u2] }], replace: true, ack: true });
  assert.equal(r.groups, 1);
  assert.deepEqual(r.snapshot.summary, { groups: 1, tasks: 1, files: 0, scores: 0, notes: 0 });
});

test('dự án có tệp đã nộp: không tick thì bị từ chối; có tick thì chia lại được + tạo bản lưu', async () => {
  assert.equal((await T('collabProject', { id: pTep })).regroup.lock, 'submitted');
  const { body, status } = await T.no('groupize', { project_id: pTep, mode: 'random', count: 2, replace: true });
  assert.equal(status, 400);
  assert.equal(body.code, 'collab_regroup_ack_required');
  assert.equal((await T('collabProject', { id: pTep })).groups[0].id, gTep);
  const r = await T('groupize', { project_id: pTep, mode: 'random', count: 2, replace: true, ack: true });
  assert.equal(r.groups, 2);
  assert.deepEqual(r.snapshot.summary, { groups: 1, tasks: 0, files: 1, scores: 0, notes: 0 });
});

test('vẫn cho phép khi chưa có điểm/bài nộp: việc Cần làm không khóa, không bắt tick; vẫn tạo bản lưu', async () => {
  assert.equal((await T('collabProject', { id: pSach })).regroup.lock, null);
  assert.equal((await T('collabProject', { id: pTrong })).regroup.lock, null);
  const r = await T('groupize', { project_id: pSach, mode: 'manual', groups: [{ name: 'Nhóm A', members: [u1] }, { name: 'Nhóm B', members: [u2] }], replace: true });
  assert.equal(r.groups, 2);
  assert.ok(r.snapshot, 'dự án sạch chia lại cũng phải có bản lưu');
  const r2 = await T('groupize', { project_id: pTrong, mode: 'random', count: 3, replace: true });
  assert.equal(r2.groups, 3);
  assert.equal((await T('collabProject', { id: pTrong })).groups.length, 3);
});

test('giao diện: nút chia lại mở lại cho dự án có điểm, không còn dòng "Tạm khóa…"; mục Bản lưu liệt kê bản lưu + nút Khôi phục (VI+EN); học sinh không thấy mục Bản lưu', async () => {
  // Kiểm tra hiển thị chạy trong tiến trình riêng (xem tests/khoa-chia-dot1-check.mjs):
  // nó mở trang dự án thật bằng public/js/collab.js, không qua trình duyệt.
  const chk = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('./khoa-chia-dot1-check.mjs', import.meta.url).pathname], { encoding: 'utf8', env: { ...process.env, KHOA_BASE: B, KHOA_LOCKED: pDiem, KHOA_OPEN: pTrong, KHOA_USER: 'gv.khoa', KHOA_PASS: P, KHOA_S1_USER: 'hs.mot', KHOA_S1_PASS: P } });
  assert.equal(chk.status, 0, (chk.stderr || '') + (chk.stdout || ''));
  assert.match(chk.stdout, /KHOACHIA-OK/);
});
