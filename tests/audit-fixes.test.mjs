// Kiểm thử hồi quy cho các lỗi phát hiện khi rà soát toàn trang web.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vi from '../public/i18n/vi.js';
import en from '../public/i18n/en.js';
import { parseDob } from '../server/username.mjs';

const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('parseDob: nhận cả 8 chữ số ddmmyyyy, dấu cách và ISO yyyy-mm-dd', () => {
  assert.deepEqual(parseDob('11102011').dob, { d: 11, m: 10, y: 2011 });
  assert.deepEqual(parseDob('11 10 2011').dob, { d: 11, m: 10, y: 2011 });
  assert.deepEqual(parseDob('2011-10-11').dob, { d: 11, m: 10, y: 2011 });
  assert.deepEqual(parseDob('11/10/2011').dob, { d: 11, m: 10, y: 2011 });
  assert.ok(parseDob('31022011').error);
  assert.ok(parseDob('11/04/11').error);
});

test('tĩnh: các lỗi ReferenceError, thoát HTML, i18n và listener leak đã được vá', () => {
  // 1. bulk-grade.js: khai báo totalN + không dùng fmtNum trong <input type="number">
  const bg = src('public/js/bulk-grade.js');
  assert.match(bg, /let batchId = null,.*totalN = 0/, 'bulk-grade.js phải khai báo totalN');
  assert.ok(!bg.includes('value="${v === null || v === undefined ? \'\' : fmtNum(v)}"'), 'không dùng fmtNum trong input number');

  // 2. bulk-batches.js: raw decimal + chống rò rỉ activeBulkHandler
  const bb = src('public/js/bulk-batches.js');
  assert.ok(!bb.includes('fmtNum(it.current_cents / 100)}"'), 'bulk-batches.js không dùng fmtNum trong input number');
  assert.match(bb, /let activeBulkHandler = null;/, 'bulk-batches.js phải giữ activeBulkHandler ở mức module');

  // 3. rubrics.js: import tag, gọi FRAME(), bỏ .join('') trong html``, không nối chuỗi với tag()
  const rb = src('public/js/rubrics.js');
  assert.match(rb, /import \{[^}]*\btag\b[^}]*\} from '\.\/core\.js'/, 'rubrics.js phải import tag');
  assert.ok(rb.includes('${FRAME()}'), 'rubrics.js phải gọi FRAME()');
  assert.ok(!rb.includes("row('essay', d.id, q, links.find(l => l.question_id === q.id))).join('')"), 'rubrics.js không được .join("") kết quả html``');
  assert.ok(!rb.includes("' · ' + tag("), 'rubrics.js không được nối chuỗi thường với tag()');

  // 4. teacher.js + frag.teacher.js: import upload, variant.tao_ma_de, <br> không bị escape, esc(c.name)
  const tc = src('public/js/teacher.js');
  assert.match(tc, /import \{[^}]*\bupload\b[^}]*\} from '\.\/core\.js'/, 'teacher.js phải import upload');
  assert.equal(vi['variant.tao_ma_de'], 'Tạo mã đề');
  assert.equal(en['variant.tao_ma_de'], 'Create codes');
  assert.ok(tc.includes("raw(pv.key.map(esc).join('<br>'))"), 'teacher.js phải render <br> qua raw(pv.key.map(esc).join("<br>"))');
  assert.ok(tc.includes("t('khoilop.select_class', { name: esc(c.name) })"), 'teacher.js phải esc(c.name)');

  // 5. grade-room.js & exam.js: không double-escape data-t, esc lock holder, gỡ listener trong stop()
  const gr = src('public/js/grade-room.js');
  assert.ok(!gr.includes('data-t="${esc(b.text)}"'), 'grade-room.js không được escape hai lần data-t');
  assert.ok(gr.includes('esc(S.d.lock.holder.name)'), 'grade-room.js phải esc tên người giữ khóa');
  assert.ok(gr.includes("removeEventListener('online', onOnline)"), 'grade-room.js phải gỡ listener online trong stop()');
  const ex = src('public/js/exam.js');
  assert.ok(ex.includes("m.removeEventListener('focusin', seen)") && ex.includes("m.removeEventListener('pointerdown', seen)"), 'exam.js phải gỡ focusin/pointerdown trong stop()');

  // 6. app.js, lop-hoc.js, golden.js
  const ap = src('public/js/app.js');
  assert.ok(ap.includes("t('auth.wait.pending_sub', { name: esc(st.me.name) })"), 'app.js phải esc(st.me.name)');
  assert.ok(ap.includes("tStr('app.load_failed_sub') + ' ('"), 'app.js phải dùng tStr khi nối chuỗi với +');
  const lh = src('public/js/lop-hoc.js');
  assert.ok(lh.includes('esc(c.nextDue.title)') && lh.includes('esc(c.name)'), 'lop-hoc.js phải esc dữ liệu người dùng trong t()');
  assert.ok(lh.includes('raw(qrSvg(joinUrl(c.code), 220))'), 'lop-hoc.js phải bọc qrSvg trong raw() để vẽ SVG thay vì hiện chữ <svg>');
  const gd = src('public/js/golden.js');
  assert.ok(!gd.includes("okText: tStr('common.close'), ok: () => { }"), 'golden.js không hiện thừa cả Hủy và Đóng');
});

const PORT = 4910 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-audit-fix-'));
let srv;
const api = async (ck, name, d = {}) => {
  const r = await fetch(B + '/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(ck ? { Cookie: ck } : {}) }, body: JSON.stringify(d) });
  return { s: r.status, j: await r.json(), ck: r.headers.get('set-cookie')?.split(';')[0] };
};
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-audit-fix-1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
});
after(async () => {
  if (srv) {
    const done = new Promise(r => srv.once('exit', r));
    srv.kill();
    await done;
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('máy chủ: route /xem-truoc/:id 302, /lam-bai 404, /code/ CSP chuẩn', async () => {
  const r1 = await fetch(B + '/xem-truoc/abc', { redirect: 'manual' });
  assert.equal(r1.status, 302);
  assert.equal(r1.headers.get('location'), '/#/xem-truoc/abc');
  const r2 = await fetch(B + '/lam-bai', { redirect: 'manual' });
  assert.equal(r2.status, 404);
  const r3 = await fetch(B + '/code/');
  assert.equal(r3.status, 200);
  assert.match(r3.headers.get('content-security-policy') || '', /wasm-unsafe-eval/);
});

test('máy chủ: API contest cho bảng tiêu chí + publishBulkBatch khi assignment_id=NULL', async () => {
  const adm = await api(null, 'login', { username: 'admin', pass: 'matkhau-audit-fix-1' });
  assert.equal(adm.s, 200);
  await api(adm.ck, 'changePassword', { old: 'matkhau-audit-fix-1', pass: 'MatKhauMoiAudit1!', pass2: 'MatKhauMoiAudit1!' });
  const a2 = await api(null, 'login', { username: 'admin', pass: 'MatKhauMoiAudit1!' });
  const subs = await api(a2.ck, 'subjects');
  const subId = subs.j.find(s => s.name === 'Toán')?.id || subs.j[0].id;
  const cls = await api(a2.ck, 'saveClass', { name: 'Lớp 10A1', grade: 10 });
  assert.equal(cls.s, 200);
  const ex = await api(a2.ck, 'saveExam', {
    title: 'Đề tự luận kiểm thử',
    subject_id: subId,
    grade: 10,
    duration: 45,
    status: 'ready',
    groups: { essay: 10 },
    questions: [{ id: 'q1', type: 'essay', text: 'Trình bày thuật toán sắp xếp', guide: 'Nêu rõ ý tưởng, từng bước và độ phức tạp.' }],
  });
  assert.equal(ex.s, 200, JSON.stringify(ex.j));
  const ct = await api(a2.ck, 'createContest', {
    title: 'Kỳ thi kiểm thử',
    sets: [{ exam_id: ex.j.id, duration: 45 }],
    class_ids: [cls.j.id],
    max_attempts: 1,
    monitor: 'none',
    reveal: 'after',
  });
  assert.equal(ct.s, 200, JSON.stringify(ct.j));

  // Kiểm tra API 'contest' mới thêm (rubrics.js:78)
  const detail = await api(a2.ck, 'contest', { id: ct.j.id });
  assert.equal(detail.s, 200, 'API contest phải trả 200');
  assert.equal(detail.j.title, 'Kỳ thi kiểm thử');
  assert.equal(detail.j.sets.length, 1);
  assert.ok(detail.j.sets[0].content.includes('Trình bày thuật toán sắp xếp'));

  // Tạo học sinh trong lớp, làm bài và nộp để kiểm tra publishBulkBatch với assignment_id=NULL
  const bs = await api(a2.ck, 'bulkStudents', { class_id: cls.j.id, rows: [['hsaudit1', 'Nguyễn Minh Anh']], confirm: true });
  assert.equal(bs.s, 200, JSON.stringify(bs.j));
  const row0 = bs.j.rows[0];
  const stL = await api(null, 'login', { username: row0.username, pass: row0.pass });
  await api(stL.ck, 'changePassword', { old: row0.pass, pass: 'HocSinhAudit1!', pass2: 'HocSinhAudit1!' });
  const st2 = await api(null, 'login', { username: row0.username, pass: 'HocSinhAudit1!' });

  const qid = JSON.parse(detail.j.sets[0].content)[0].id;
  const att = await api(st2.ck, 'startAttempt', { set_id: detail.j.sets[0].id, agree: true });
  assert.equal(att.s, 200, JSON.stringify(att.j));
  await api(st2.ck, 'saveAttempt', { id: att.j.id, changes: [{ id: qid, v: 'Nêu rõ ý tưởng, từng bước và độ phức tạp.', t: Date.now() }] });
  await api(st2.ck, 'submitAttempt', { id: att.j.id });

  // Duyệt hàng loạt KHÔNG truyền assignment_id (giống mở từ trang #/cho-cham), sau đó publishNow: true
  const batchId = 'batch-null-assign-test';
  const ap = await api(a2.ck, 'bulkApprove', {
    batchId,
    kind: 'attempt',
    publishNow: true,
    isLast: true,
    items: [{ kind: 'attempt', refId: att.j.id, qid, points: 8, machine: 8 }],
  });
  assert.equal(ap.s, 200, 'bulkApprove + publishNow với assignment_id=NULL không được 404: ' + JSON.stringify(ap.j));
  assert.equal(ap.j.done, 1);
  assert.equal(ap.j.status, 'published');

  // Học sinh tự cập nhật thông tin cá nhân (họ tên + ngày sinh)
  const bad1 = await api(st2.ck, 'updateProfile', { name: 'An123', dob: '15/08/2010' });
  assert.equal(bad1.s, 400);
  const bad2 = await api(st2.ck, 'updateProfile', { name: 'Trần Gia Bảo', dob: '31/02/2010' });
  assert.equal(bad2.s, 400);
  const up = await api(st2.ck, 'updateProfile', { name: 'Trần Gia Bảo', dob: '15082010' });
  assert.equal(up.s, 200, JSON.stringify(up.j));
  assert.equal(up.j.name, 'Trần Gia Bảo');
  assert.equal(up.j.dob, '2010-08-15');
  const meAfter = await api(st2.ck, 'me');
  assert.equal(meAfter.j.name, 'Trần Gia Bảo');
  assert.equal(meAfter.j.dob, '2010-08-15');

  // Bảng xếp hạng công khai hiện Họ và tên học sinh (không hiện username), công khai ngay
  await api(st2.ck, 'goldenAttend');
  const gbRes = await fetch(B + '/api/golden-board?period=week');
  assert.equal(gbRes.status, 200);
  const gb = await gbRes.json();
  assert.ok(gb.top.some(r => r.name === 'Trần Gia Bảo' && r.className === 'Lớp 10A1'), 'bảng xếp hạng công khai phải hiện tên thật và tên lớp học sinh');
  assert.ok(!JSON.stringify(gb).includes(row0.username), 'bảng xếp hạng công khai không được lộ tên tài khoản (username)');
});
