// Đợt 1 (b)+(c) — Học tập hợp tác: tiêu chí chấm dính liền + số đếm việc cập nhật chậm.
// Xem MANIFEST.md trong .deploy-dot1-8/ để biết nguyên nhân gốc và cách kiểm tra.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, spawnSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const PORT = 4450 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-collab-dot1-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), T = client(), s1 = client(), s2 = client();
let cls, pid, gid, u1, u2, taskId;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.dot1', name: 'GV Dot1', role: 'teacher' });
  await T('login', { username: 'gv.dot1', pass }); await T('changePassword', { old: pass, pass: P });
  cls = (await T('saveClass', { name: 'Lớp Dot1', grade: 10 })).id;
  const code = (await T('classDetail', { id: cls })).code;
  for (const [c, n, nm] of [[s1, 'hs.mot', 'Học Sinh Một'], [s2, 'hs.hai', 'Học Sinh Hai']]) { await c('register', { username: n, name: nm, pass: P, code }); await c('login', { username: n, pass: P }); }
  u1 = (await s1('me')).id; u2 = (await s2('me')).id;
  await T('approveMember', { class_id: cls, user_id: u1, ok: true }); await T('approveMember', { class_id: cls, user_id: u2, ok: true });
  pid = (await T('saveProject', { class_id: cls, title: 'Dự án dot1', goal: 'Mục tiêu', product: 'Video', criteria: ['Hoàn thành đủ các việc trong nhóm', 'Phối hợp nhóm tốt'], due: Date.now() + 7 * 864e5 })).id;
  await T('groupize', { project_id: pid, mode: 'manual', groups: [{ name: 'Nhóm 1', members: [u1, u2] }] });
  gid = (await T('collabProject', { id: pid })).groups[0].id;
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('(c) máy chủ trả số đếm việc mới ngay sau thêm việc / chuyển sang Xong', async () => {
  const before = (await T('collabProject', { id: pid })).groups[0];
  assert.equal(before.tasks, 0); assert.equal(before.done, 0);
  taskId = (await s1('saveTask', { group_id: gid, title: 'Việc kiểm tra dot1' })).id;
  const mid = (await T('collabProject', { id: pid })).groups[0];
  assert.equal(mid.tasks, 1); assert.equal(mid.done, 0); // thêm việc: 0/1 việc xong
  await s2('moveTask', { id: taskId, status: 'done' });
  const afterDone = (await T('collabProject', { id: pid })).groups[0];
  assert.equal(afterDone.tasks, 1); assert.equal(afterDone.done, 1); // chuyển Xong: 1/1 việc xong
});

test('(b)+(c) hiển thị thật: tiêu chí tách dòng; thêm việc + chuyển Xong thì số đếm đổi ngay, không tải lại', async () => {
  // Kiểm tra hiển thị chạy trong tiến trình riêng (xem tests/collab-dot1-check.mjs):
  // nó mở trang dự án thật bằng public/js/collab.js, không qua trình duyệt.
  const chk = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('./collab-dot1-check.mjs', import.meta.url).pathname], { encoding: 'utf8', env: { ...process.env, DOT1_BASE: B, DOT1_PID: pid, DOT1_GID: gid, DOT1_TASK: taskId, DOT1_USER: 'gv.dot1', DOT1_PASS: P } });
  assert.equal(chk.status, 0, (chk.stderr || '') + (chk.stdout || ''));
  assert.match(chk.stdout, /DOT1-OK/);
});

test('(c) loadGroup làm mới cả dự án — chống tái phát ở mức mã nguồn', async () => {
  // Số đếm việc trong danh sách nhóm lấy từ collabProject; loadGroup trước đây
  // chỉ tải lại groupDetail nên vẽ lại bằng dữ liệu dự án cũ (0/0 tới khi tải
  // lại trang). Khóa lại: loadGroup phải gọi collabProject.
  const src = readFileSync(new URL('../public/js/collab.js', import.meta.url), 'utf8');
  const m = /const loadGroup = async[\s\S]*?;\n/.exec(src);
  assert.ok(m, 'không tìm thấy loadGroup trong public/js/collab.js');
  assert.match(m[0], /collabProject/, 'loadGroup phải tải lại collabProject để số đếm việc mới ngay');
});
