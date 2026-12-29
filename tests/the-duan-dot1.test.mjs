// Thẻ dự án trên trang Hôm nay của học sinh (mục 2, 28/12).
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
// Hành vi đã chọn (ghi rõ):
// - Chỉ dự án em ĐÃ VÀO NHÓM mới có thẻ. Học sinh có dự án trong lớp
//   nhưng chưa vào nhóm nào (dự án chưa chia nhóm, hoặc em chưa được xếp
//   nhóm) thì KHÔNG có thẻ cho dự án đó — vẫn mở được qua thẻ
//   "Dự án & Hỏi đáp" / "Tất cả dự án" (#/du-an).
// - "Hạn gần nhất" = sớm nhất trong: hạn dự án (collab_projects.due) và hạn
//   các mốc CHƯA XONG (collab_milestones.due, done=0). Mốc đã xong không
//   tính. Việc KHÔNG có hạn (bảng collab_tasks không có cột due) nên không
//   đóng góp hạn. Dự án không có hạn nào → due=null, xếp cuối.
// - "Việc của em" = việc giao cho em (assignee) trong nhóm của em, chưa xong
//   (status != 'done'), xếp theo ngày tạo cũ nhất trước; trả số lượng + tên
//   tối đa 2 việc. count=0 + total>0 → đã xong hết; count=0 + total=0 →
//   chưa được giao việc nào.
// - Tối đa 3 thẻ, xếp theo hạn gần nhất trước.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';
const PORT = 4400 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-theduan-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client(), s3 = client(), s4 = client(), s5 = client();
const D = 864e5, now = Date.now();
let cls, clsOther, u1, u2, u3, u4, p1, p2, p3, p4, p5, p6, gA, gB, gC, gD, gOther;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); await c('login', { username: n, pass: P }); }
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  clsOther = (await Bt('saveClass', { name: '11A1', grade: 11 })).id;
  const code = (await A('classDetail', { id: cls })).code;
  const codeOther = (await Bt('classDetail', { id: clsOther })).code;
  for (const [c, n, nm] of [[s1, 'hs.mot', 'Học Sinh Một'], [s2, 'hs.hai', 'Học Sinh Hai'], [s3, 'hs.ba', 'Học Sinh Ba']]) {
    await c('register', { username: n, name: nm, pass: P, code }); await c('login', { username: n, pass: P });
  }
  u1 = (await s1('me')).id; u2 = (await s2('me')).id; u3 = (await s3('me')).id;
  await A('approveMember', { class_id: cls, user_id: u1, ok: true }); await A('approveMember', { class_id: cls, user_id: u2, ok: true }); await A('approveMember', { class_id: cls, user_id: u3, ok: true });
  await s4('register', { username: 'hs.ngoai', name: 'Học Sinh Ngoài', pass: P, code: codeOther }); await s4('login', { username: 'hs.ngoai', pass: P });
  u4 = (await s4('me')).id; await Bt('approveMember', { class_id: clsOther, user_id: u4, ok: true });
  await s5('register', { username: 'hs.khonglop', name: 'Học Sinh Không Lớp', pass: P }); const id5 = (await admin('users')).find(x => x.username === 'hs.khonglop').id; await admin('setUserStatus', { id: id5, status: 'active' }); await s5('login', { username: 'hs.khonglop', pass: P });
  // 4 dự án lớp 10A1 mà hs.mot đã vào nhóm + 1 dự án chưa chia nhóm + 1 dự án lớp khác.
  p1 = (await A('saveProject', { class_id: cls, title: 'Dự án A — Hạn xa', goal: 'g1', product: 'sp1', criteria: [], due: now + 10 * D })).id;
  p2 = (await A('saveProject', { class_id: cls, title: 'Dự án B — Hạn gần', goal: 'g2', product: 'sp2', criteria: [], due: now + 2 * D })).id;
  p3 = (await A('saveProject', { class_id: cls, title: 'Dự án C — Mốc sớm', goal: 'g3', product: 'sp3', criteria: [], due: now + 8 * D })).id;
  p4 = (await A('saveProject', { class_id: cls, title: 'Dự án D — Không hạn dự án', goal: 'g4', product: 'sp4', criteria: [] })).id;
  p5 = (await A('saveProject', { class_id: cls, title: 'Dự án E — Chưa chia nhóm', goal: 'g5', product: 'sp5', criteria: [], due: now + 1 * D })).id;
  p6 = (await Bt('saveProject', { class_id: clsOther, title: 'Dự án lớp khác', goal: 'g6', product: 'sp6', criteria: [], due: now + 1 * D })).id;
  // Mốc: P1 có mốc đã xong hạn +0,5 ngày (phải bị bỏ qua); P2 có mốc chưa xong
  // hạn +5 ngày (muộn hơn hạn dự án +2 ngày nên không thắng); P3 có mốc chưa
  // xong hạn +1 ngày (thắng hạn dự án +8 ngày); P4 không có hạn dự án nhưng
  // có mốc chưa xong hạn +6 ngày.
  const msDone = await A('saveMilestone', { project_id: p1, title: 'Mốc đã xong' , due: now + 0.5 * D });
  await A('toggleMilestone', { id: msDone.id });
  await A('saveMilestone', { project_id: p2, title: 'Mốc muộn hơn hạn dự án', due: now + 5 * D });
  await A('saveMilestone', { project_id: p3, title: 'Mốc sớm nhất', due: now + 1 * D });
  await A('saveMilestone', { project_id: p4, title: 'Mốc duy nhất', due: now + 6 * D });
  await A('groupize', { project_id: p1, mode: 'manual', groups: [{ name: 'Nhóm A', members: [u1, u2] }] });
  await A('groupize', { project_id: p2, mode: 'manual', groups: [{ name: 'Nhóm B', members: [u1] }] });
  await A('groupize', { project_id: p3, mode: 'manual', groups: [{ name: 'Nhóm C', members: [u1] }] });
  await A('groupize', { project_id: p4, mode: 'manual', groups: [{ name: 'Nhóm D', members: [u1, u2] }] });
  await Bt('groupize', { project_id: p6, mode: 'manual', groups: [{ name: 'Nhóm Ngoài', members: [u4] }] });
  gA = (await A('collabProject', { id: p1 })).groups[0].id;
  gB = (await A('collabProject', { id: p2 })).groups[0].id;
  gC = (await A('collabProject', { id: p3 })).groups[0].id;
  gD = (await A('collabProject', { id: p4 })).groups[0].id;
  // Việc của hs.mot: P2 có 1 việc chưa xong; P3 có 1 việc đã xong hết.
  await s1('saveTask', { group_id: gB, title: 'Việc B1', assignee: u1 });
  const tC = await s1('saveTask', { group_id: gC, title: 'Việc C1', assignee: u1 });
  await s1('moveTask', { id: tC.id, status: 'done' });
  // Việc của hs.hai trong P1: 3 chưa xong + 1 đã xong.
  await s2('saveTask', { group_id: gA, title: 'Chuẩn bị slide', assignee: u2 });
  await s2('saveTask', { group_id: gA, title: 'Tìm tài liệu', assignee: u2 });
  await s2('saveTask', { group_id: gA, title: 'Viết báo cáo', assignee: u2 });
  const tDone = await s2('saveTask', { group_id: gA, title: 'Việc đã xong', assignee: u2 });
  await s2('moveTask', { id: tDone.id, status: 'done' });
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const myProjects = async c => (await c('todayData')).myProjects;

test('thẻ dự án: tối đa 3, xếp theo hạn gần nhất; mốc chưa xong thắng hạn dự án, mốc đã xong không tính', async () => {
  const ps = await myProjects(s1);
  assert.equal(ps.length, 3, 'hs.mot có 4 dự án đã vào nhóm nhưng chỉ hiện 3');
  assert.deepEqual(ps.map(p => p.id), [p3, p2, p4], 'thứ tự hạn: mốc P3 +1d < hạn P2 +2d < mốc P4 +6d');
  assert.ok(Math.abs(ps[0].due - (now + 1 * D)) < 60e3, 'hạn P3 lấy từ mốc chưa xong, không phải hạn dự án +8d');
  assert.ok(Math.abs(ps[1].due - (now + 2 * D)) < 60e3, 'hạn P2 lấy từ hạn dự án (mốc +5d muộn hơn nên không thắng)');
  assert.ok(Math.abs(ps[2].due - (now + 6 * D)) < 60e3, 'hạn P4 lấy từ mốc (dự án không có hạn)');
  assert.ok(!ps.some(p => p.id === p1), 'P1 hạn +10d bị cắt khỏi top 3');
  assert.ok(!ps.some(p => p.id === p5), 'P5 chưa chia nhóm nên không có thẻ dù hạn +1d là gần nhất');
  // Đủ trường hiển thị, không lộ trường nội bộ.
  for (const p of ps) {
    assert.deepEqual(Object.keys(p).sort(), ['class_name', 'due', 'group_id', 'group_name', 'id', 'tasks', 'title']);
    assert.equal(p.class_name, '10A1');
    assert.ok(typeof p.title === 'string' && p.title.length > 0);
    assert.ok(typeof p.group_name === 'string' && p.group_name.length > 0);
  }
  assert.equal(ps[0].group_name, 'Nhóm C'); assert.equal(ps[1].group_name, 'Nhóm B'); assert.equal(ps[2].group_name, 'Nhóm D');
  // P1 vẫn đúng hạn +10d (mốc đã xong +0,5d không làm hạn sớm lên) — kiểm qua hs.hai.
  const ps2 = await myProjects(s2);
  assert.deepEqual(ps2.map(p => p.id), [p4, p1], 'hs.hai chỉ có P4 (+6d) và P1 (+10d), chưa có hạn xếp sau');
  assert.ok(Math.abs(ps2[1].due - (now + 10 * D)) < 60e3, 'mốc đã xong của P1 không được tính vào hạn');
});

test('việc của em: số việc chưa xong + tên tối đa 2 việc; xong hết / chưa được giao phân biệt được', async () => {
  const ps = await myProjects(s1);
  assert.deepEqual(ps[1].tasks, { count: 1, total: 1, titles: ['Việc B1'] }, 'P2: 1 việc chưa xong');
  assert.deepEqual(ps[0].tasks, { count: 0, total: 1, titles: [] }, 'P3: đã xong hết việc được giao');
  assert.deepEqual(ps[2].tasks, { count: 0, total: 0, titles: [] }, 'P4: chưa được giao việc nào');
  const ps2 = await myProjects(s2);
  assert.deepEqual(ps2[1].tasks, { count: 3, total: 4, titles: ['Chuẩn bị slide', 'Tìm tài liệu'] }, 'P1 của hs.hai: 3 việc chưa xong, chỉ trả tên 2 việc đầu');
});

test('chưa vào nhóm nào thì không có thẻ (dự án vẫn mở được qua #/du-an)', async () => {
  assert.deepEqual(await myProjects(s3), [], 'hs.ba trong lớp nhưng chưa vào nhóm nào → không có thẻ');
  const all = await s3('collabProjects');
  assert.ok(all.some(p => p.id === p1) && all.some(p => p.id === p5), 'hs.ba vẫn thấy dự án ở trang #/du-an (chỉ thiếu thẻ trên Hôm nay)');
});

test('học sinh ngoài lớp / chưa có lớp không thấy thẻ của lớp khác (cả API lẫn payload)', async () => {
  const ps4 = await myProjects(s4);
  assert.equal(ps4.length, 1); assert.equal(ps4[0].id, p6, 'hs.ngoài chỉ thấy dự án lớp mình');
  assert.ok(!JSON.stringify(ps4).includes('Dự án A'), 'payload không lộ tên dự án lớp khác');
  assert.deepEqual(await myProjects(s5), [], 'học sinh chưa có lớp → không có thẻ');
  const ps1 = await myProjects(s1);
  assert.ok(!ps1.some(p => p.id === p6), 'hs.mot không thấy thẻ dự án lớp khác');
});

test('giao diện: daily.js có thẻ dự án + đủ khóa dịch VI/EN; thẻ chung giữ nguyên', async () => {
  const src = readFileSync(join(process.cwd(), 'public/js/daily.js'), 'utf8');
  assert.ok(src.includes('data-testid="my-projects"'), 'thiếu khu vực thẻ dự án');
  // 'collab.viec_chua_xong' chỉ có bản _one/_other (t() chọn theo count) nên
  // không đòi khóa gốc; khóa gốc được kiểm tra ở câu gọi trong daily.js.
  for (const k of ['collab.du_an_cua_em', 'collab.mo_du_an', 'collab.han_gan_nhat', 'collab.chua_co_han', 'collab.viec_da_xong_het', 'collab.chua_duoc_giao_viec']) {
    assert.ok(src.includes(`'${k}'`), 'daily.js thiếu khóa ' + k);
    assert.ok(vi[k] !== undefined && en[k] !== undefined, 'thiếu khóa dịch ' + k);
  }
  assert.ok(src.includes(`'collab.viec_chua_xong'`), 'daily.js thiếu khóa collab.viec_chua_xong');
  assert.ok(src.includes('#/du-an/${p.id}'), 'nút/thẻ phải dẫn tới #/du-an/<id> của chính dự án');
  // Thẻ "Dự án & Hỏi đáp" chung còn nguyên: nút hỏi đáp từng lớp không được mất.
  assert.ok(src.includes('collab.hoi_dap_title') && src.includes('collab.mo_du_an_nhom') && src.includes('collab.tat_ca_du_an'), 'thẻ chung Dự án & Hỏi đáp bị mất nút');
  // Khóa số ít/số nhiều đủ cặp, cùng biến {count}/{tasks} hai ngôn ngữ.
  for (const k of ['collab.viec_chua_xong_one', 'collab.viec_chua_xong_other']) {
    assert.ok(vi[k] && en[k], 'thiếu khóa ' + k);
    const vars = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    assert.deepEqual(vars(en[k]), vars(vi[k]), 'biến EN/VI khác nhau ở ' + k);
  }
  assert.ok(!/[àáâãèéêìíòóôõùúăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/.test(en['collab.du_an_cua_em']), 'bản Anh còn tiếng Việt');
});
