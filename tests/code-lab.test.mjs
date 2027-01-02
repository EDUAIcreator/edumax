// Kiểm thử Phòng thực hành Code (Đợt 1 + Đợt 2 — Mục A–G) trên DATA_DIR tạm (48 HS giả, 3 ngôn ngữ, ZIP chuẩn CRC32).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { crc32Buf } from '../server/code-lab.mjs';

const PORT = 49900 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
async function call(action, body = {}, cookie = '') {
  const res = await fetch(`${BASE}/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie };
}

/** Đọc và kiểm tra toàn bộ entry + CRC32 của một Buffer ZIP (stored). */
function parseAndVerifyZip(buf) {
  const entries = new Map();
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const crc = buf.readUInt32LE(off + 14);
    const compSize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.subarray(off + 30, off + 30 + nameLen).toString('utf8');
    const dataStart = off + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);
    assert.equal(crc32Buf(data), crc, `CRC32 sai tại tệp ${name}`);
    entries.set(name, data);
    off = dataStart + compSize;
  }
  assert.ok(entries.size > 0, 'ZIP không được rỗng');
  return entries;
}

test('Phòng thực hành Code: 48 HS giả đồng thời, 3 ngôn ngữ, ẩn đáp án, chặn 200KB & quyền 403, ZIP chuẩn CRC32, đồng bộ sổ điểm', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-codelab-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-codelab' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-codelab' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-codelab', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  const cls = await call('saveClass', { name: '11D2', grade: 11, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  assert.equal(cls.status, 200);

  // Seed 48 HS giả (gồm 2 em trùng họ tên "Nguyễn Văn Trùng") + phiên đăng nhập sẵn vào SQLite tạm
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowMs = Date.now();
  const students = [];
  db.exec('BEGIN');
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2010-05-01',0,?)");
  const insM = db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  const insS = db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)');
  for (let i = 1; i <= 48; i++) {
    const id = `stu-cl-${i}`;
    const uname = `hs11d2_${String(i).padStart(2, '0')}`;
    const name = (i === 1 || i === 2) ? 'Nguyễn Văn Trùng' : `Lê Minh Thử ${String(i).padStart(2, '0')}`;
    const rawTok = `tok-cl-${i}-secret`;
    const hashTok = createHash('sha256').update(rawTok).digest('hex');
    insU.run(id, uname, name, nowMs);
    insM.run(cls.data.id, id, nowMs);
    insS.run(hashTok, id, nowMs + 86400_000);
    students.push({ id, uname, name, cookie: `edumax=${rawTok}` });
  }
  db.exec('COMMIT');

  // 1. Tạo bài thực hành 3 câu (Python điền chỗ trống, SQL, HTML/CSS/JS)
  const secretFillAns = 'BI_MAT_DIEN_CHO_TRONG_777';
  const secretSolution = 'LOI_GIAI_BI_MAT_888';
  const save = await call('codeLabSave', {
    title: 'Bài thực hành 1 - Tổng hợp',
    class_ids: [cls.data.id],
    max_submits: 3,
    allow_late: true,
    questions: [
      { id: 'q1', title: 'Vòng lặp Python', lang: 'python', mode: 'fill', prompt: 'Điền vào chỗ trống', template_code: 'for i in range(___BLANK_1___):\n    print(i)', blanks: [{ id: 'b1', idx: 1, answer_list: [secretFillAns, '1, 11'], points: 4 }], points: 4, solution: secretSolution },
      { id: 'q2', title: 'Truy vấn SQL', lang: 'sql', mode: 'blank', prompt: 'Viết SELECT', points: 3 },
      { id: 'q3', title: 'Trang web HTML', lang: 'html', mode: 'blank', prompt: 'Tạo trang giới thiệu', points: 3 },
    ],
  }, admCk);
  assert.equal(save.status, 200, JSON.stringify(save.data));
  const labId = save.data.id;

  // 2. Bảo mật: Học sinh mở bài KHÔNG thấy answer_list hay solution
  const openStu = await call('codeLabOpen', { id: labId }, students[0].cookie);
  assert.equal(openStu.status, 200);
  const openJson = JSON.stringify(openStu.data);
  assert.ok(!openJson.includes(secretFillAns), 'KHÔNG được gửi đáp án điền chỗ trống xuống máy học sinh');
  assert.ok(!openJson.includes(secretSolution), 'KHÔNG được gửi lời giải xuống máy học sinh');

  // 3. Chặn mã > 200 KB & phát hiện xung đột 2 tab (409)
  const bigRes = await call('codeLabSaveDraft', { lab_id: labId, answers: { q2: { code: 'A'.repeat(210 * 1024) } } }, students[0].cookie);
  assert.equal(bigRes.status, 400, 'Phải chặn tệp mã > 200 KB');
  const d1 = await call('codeLabSaveDraft', { lab_id: labId, answers: { q2: { code: 'SELECT 1;' } } }, students[0].cookie);
  assert.equal(d1.status, 200);
  await call('codeLabSaveDraft', { lab_id: labId, answers: { q2: { code: 'SELECT 2;' } }, base_version: d1.data.version }, students[0].cookie);
  const conflict = await call('codeLabSaveDraft', { lab_id: labId, answers: { q2: { code: 'SELECT 3;' } }, base_version: d1.data.version }, students[0].cookie);
  assert.equal(conflict.status, 409, 'Mở 2 tab lưu lệch phiên bản phải báo xung đột 409');

  // 4. 45/48 HS nộp bài đồng thời (3 em cố tình chưa nộp để kiểm tra ZIP có cả em chưa nộp), HS 1 nộp 3 lần
  const pyCodeUtf8 = '# Tiếng Việt có dấu\nfor i in range(1, 11):\n    print("Xin chào", i)\n';
  const htmlBody = '<h1>Xin chào EduMax</h1>';
  const cssCode = 'h1 { color: #1D4E89; }';
  const jsCode = 'console.log("ok");';

  const submitAll = await Promise.all(students.slice(0, 45).map((s, idx) => call('codeLabSubmit', {
    lab_id: labId,
    answers: {
      q1: { code: pyCodeUtf8, blanks: { b1: idx === 0 ? '1, 11' : 'sai' } },
      q2: { code: 'SELECT * FROM books;' },
      q3: { html: htmlBody, css: cssCode, js: jsCode },
    },
  }, s.cookie)));
  assert.ok(submitAll.every(r => r.status === 200 && /^CL-[A-F0-9]{6}$/.test(r.data.receipt_code)), '45 HS nộp đồng thời phải thành công 100% kèm mã biên nhận');

  // HS 1 nộp thêm 2 lần nữa (tổng 3 lần) -> mỗi lần là 1 bản riêng
  const sub2 = await call('codeLabSubmit', { lab_id: labId, answers: { q1: { code: pyCodeUtf8, blanks: { b1: '1, 11' } } } }, students[0].cookie);
  const sub3 = await call('codeLabSubmit', { lab_id: labId, answers: { q1: { code: pyCodeUtf8, blanks: { b1: '1, 11' } }, q2: { code: 'SELECT 1;' }, q3: { html: htmlBody, css: cssCode, js: jsCode } } }, students[0].cookie);
  assert.equal(sub2.data.submit_no, 2);
  assert.equal(sub3.data.submit_no, 3);

  // 5. Bảo mật quyền: HS không được xem danh sách nộp hay tải ZIP (403)
  assert.equal((await call('codeLabSubmissions', { lab_id: labId }, students[0].cookie)).status, 403);
  const stuZip = await fetch(`${BASE}/zip/code-lab/${labId}`, { headers: { Cookie: students[0].cookie } });
  assert.equal(stuZip.status, 403, 'Học sinh KHÔNG được tải ZIP');

  // 6. Giáo viên chấm + công bố điểm -> đồng bộ vào sổ điểm chung (class_grades)
  const subsView = await call('codeLabSubmissions', { lab_id: labId, class_id: cls.data.id }, admCk);
  assert.equal(subsView.status, 200);
  assert.equal(subsView.data.rows.length, 48);
  const row0 = subsView.data.rows.find(r => r.user_id === students[0].id);
  assert.equal(row0.auto_fill.q1.earned, 4, 'Điền chỗ trống đúng phải gợi ý đủ 4 điểm ở máy chủ');
  assert.equal((await call('codeLabGrade', { submission_id: row0.latest_sub_id, score: 9.5, comments: { general: 'Tốt!' } }, admCk)).status, 200);
  const pub = await call('codeLabPublishScores', { lab_id: labId }, admCk);
  assert.equal(pub.status, 200);
  assert.ok(pub.data.synced >= 1);
  const gradeInBook = db.prepare('SELECT score FROM class_grade_cells WHERE user_id=?').get(students[0].id);
  assert.equal(gradeInBook?.score, 9.5, 'Điểm công bố phải vào sổ điểm chung class_grade_cells');
  db.close();

  // 7. Tải ZIP theo luồng & tự kiểm CRC32 + cấu trúc thư mục + nội dung khớp 100%
  const pvZip = await call('codeLabZipPreview', { lab_id: labId, class_ids: [cls.data.id] }, admCk);
  assert.equal(pvZip.status, 200);
  assert.equal(pvZip.data.submitted_students, 45);
  assert.equal(pvZip.data.not_submitted, 3);

  const zipRes = await fetch(`${BASE}/zip/code-lab/${labId}?classes=${cls.data.id}&mode=latest`, { headers: { Cookie: admCk } });
  assert.equal(zipRes.status, 200);
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  const entries = parseAndVerifyZip(zipBuf);
  assert.ok(entries.has('Danh-sach-nop-bai.xlsx'), 'Phải có Danh-sach-nop-bai.xlsx');
  assert.ok(entries.has('De-bai.html'), 'Phải có De-bai.html');

  // Kiểm tra 2 HS trùng tên "Nguyễn Văn Trùng" tách riêng nhờ username (hs11d2_01 vs hs11d2_02)
  const pyFiles = [...entries.keys()].filter(k => k.startsWith('Python/') && k.endsWith('/Cau1.py'));
  assert.equal(pyFiles.length, 45, 'Phải có đúng 45 tệp Python');
  const dup1 = pyFiles.find(k => k.includes('hs11d2_01'));
  const dup2 = pyFiles.find(k => k.includes('hs11d2_02'));
  assert.ok(dup1 && dup2 && dup1 !== dup2, 'Hai em trùng họ tên phải tách riêng thư mục theo tên đăng nhập');
  assert.equal(entries.get(dup1).toString('utf8'), pyCodeUtf8, 'Nội dung tệp Python UTF-8 phải khớp 100%');

  const htmlEntry = [...entries.keys()].find(k => k.includes('hs11d2_01') && k.endsWith('/Cau3/index.html'));
  assert.ok(htmlEntry, 'Phải có HTML-CSS-JS/.../Cau3/index.html');
  const htmlOut = entries.get(htmlEntry).toString('utf8');
  assert.match(htmlOut, /href="style\.css"/);
  assert.match(htmlOut, /src="script\.js"/);

  // 8. Đợt 3 (D5): Gợi ý bài giống nhau trong lớp (chỉ giáo viên thấy, ghi "Cần xem lại", HS bị chặn 403)
  assert.equal((await call('codeLabSimilarity', { lab_id: labId, class_id: cls.data.id }, students[0].cookie)).status, 403);
  const sim = await call('codeLabSimilarity', { lab_id: labId, class_id: cls.data.id }, admCk);
  assert.equal(sim.status, 200);
  assert.ok(sim.data.pairs.length >= 1, 'Phải phát hiện gợi ý cặp bài giống nhau trong lớp');
  assert.equal(sim.data.pairs[0].label, 'Cần xem lại');

  // Kiểm tra an toàn iframe trong public/code/lab.js (KHÔNG có allow-same-origin trong thuộc tính sandbox)
  const labJs = readFileSync('public/code/lab.js', 'utf8');
  assert.ok(!/sandbox="[^"]*allow-same-origin/i.test(labJs), 'iframe xem trước KHÔNG được chứa allow-same-origin');
});
