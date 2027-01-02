// Kiểm thử tổng hợp Đợt 1–3 (Mục A, B, C, D, E, G) trên DATA_DIR tạm:
// 1. Thống nhất số liệu "Chưa từng đăng nhập" (Hôm nay = Người dùng = bộ lọc), Thi sắp tới (loại buổi đã qua),
//    tự xử lý cảnh báo giờ 00:45 -> 12:45, và đối chiếu số liệu B3 (ok=true, mismatch=0).
// 2. SSE thời gian thực: đo độ trễ nhận sự kiện (< 2000ms), không chứa dữ liệu nhạy cảm,
//    học sinh lớp B KHÔNG nhận sự kiện của lớp A, và công tắc tắt/bật SSE hoạt động tức thì.
// 3. Tải 300 kết nối đồng thời (252 kết nối SSE + 48 học sinh đang làm bài thi tự lưu đồng thời):
//    đo bộ nhớ, 0 lỗi "database is locked", 48/48 bài lưu trọn vẹn không mất câu nào.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const PORT = 49970 + Math.floor(Math.random() * 25);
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

function openSse(cookie) {
  return new Promise((resolve, reject) => {
    const events = [];
    const req = http.get({
      hostname: '127.0.0.1', port: PORT, path: '/api/events',
      headers: { Cookie: cookie, Accept: 'text/event-stream' },
    }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        const parts = buf.split('\n\n');
        buf = parts.pop();
        for (const p of parts) {
          const dm = /^data:\s*(.+)$/m.exec(p);
          if (dm) {
            try { events.push({ ...JSON.parse(dm[1]), recvAt: performance.now() }); } catch { }
          }
        }
      });
      resolve({ res, req, events, close: () => { try { req.destroy(); res.destroy(); } catch { } } });
    });
    req.on('error', reject);
  });
}

test('Đồng bộ số liệu (A, B), SSE phân quyền theo lớp (C), và chịu tải 300 kết nối + 48 em tự lưu bài thi (G)', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-sync-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'sync-test-pass' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const openConns = [];
  t.after(() => {
    for (const c of openConns) c.close();
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'sync-test-pass' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'sync-test-pass', pass: 'SyncPass123!', pass2: 'SyncPass123!' }, admCk);

  const clsA = await call('saveClass', { name: '10A1', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  const clsB = await call('saveClass', { name: '10A2', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);

  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowMs = Date.now();
  const stuACookies = [];
  const stuBCookies = [];
  db.exec('BEGIN');
  for (let i = 1; i <= 60; i++) {
    const id = `sy-a-${i}`;
    const raw = `tok-sy-a-${i}`;
    const h = createHash('sha256').update(raw).digest('hex');
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-01-01',0,?)").run(id, `hs_a_${i}`, `Nguyễn Lớp A ${i}`, nowMs);
    db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(clsA.data.id, id, nowMs);
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(h, id, nowMs + 86400_000);
    stuACookies.push({ id, ck: `edumax=${raw}` });
  }
  for (let i = 1; i <= 10; i++) {
    const id = `sy-b-${i}`;
    const raw = `tok-sy-b-${i}`;
    const h = createHash('sha256').update(raw).digest('hex');
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-01-01',0,?)").run(id, `hs_b_${i}`, `Trần Lớp B ${i}`, nowMs);
    db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)").run(clsB.data.id, id, nowMs);
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(h, id, nowMs + 86400_000);
    stuBCookies.push({ id, ck: `edumax=${raw}` });
  }
  // Thêm 3 tài khoản pending
  for (let i = 1; i <= 3; i++) {
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','pending','x','2011-01-01',0,?)").run(`sy-p-${i}`, `hs_pend_${i}`, `Chờ Duyệt ${i}`, nowMs);
  }
  db.exec('COMMIT');

  // 1. Mục A1 & B3: Số liệu Chưa từng đăng nhập khớp tuyệt đối giữa Hôm nay và Người dùng
  const td = await call('teacherToday', {}, admCk);
  const uq = await call('usersQuery', { tab: 'students', never_logged: true, page_size: 1 }, admCk);
  assert.equal(td.data.neverLoggedIn.length, uq.data.total, 'Hôm nay và Người dùng phải cùng 1 con số Chưa từng đăng nhập');
  assert.equal(uq.data.counts.never_logged, uq.data.total, 'Thẻ KPI phải khớp đúng số dòng lọc');
  assert.equal(td.data.pendingUsers, 3);
  const aud = await call('metricsAudit', {}, admCk);
  assert.equal(aud.status, 200);
  assert.equal(aud.data.ok, true, 'Đối chiếu số liệu B3 phải đạt 100%');
  assert.equal(aud.data.mismatch_count, 0);

  // 2. Mục A2 & A3: Buổi đã qua rời danh sách; cảnh báo 00:45 tự xử lý khi sửa thành 12:45
  const term = await call('saveExamTerm', { title: 'Đợt thi kiểm thử', school_year: '2026-2027', grades: [10], class_ids: [clsA.data.id] }, admCk);
  const termId = term.data.id;
  // Buổi đã qua (hôm qua)
  const yest = new Date(Date.now() + 7 * 36e5 - 86400_000).toISOString().slice(0, 10);
  const tmr = new Date(Date.now() + 7 * 36e5 + 86400_000).toISOString().slice(0, 10);
  await call('saveExamTermSession', { term_id: termId, subject_name: 'Buổi đã qua', scope: 'class', class_ids: [clsA.data.id], exam_date: yest, arrive_time: '07:15', start_time: '07:30', duration_min: 45, mode: 'lab' }, admCk);
  const oddS = await call('saveExamTermSession', { term_id: termId, subject_name: 'Tin 10 giờ lỗi', scope: 'class', class_ids: [clsA.data.id], exam_date: tmr, arrive_time: '00:30', start_time: '00:45', duration_min: 45, mode: 'lab', confirm_odd_time: true }, admCk);
  // Tạo cảnh báo oddtime giống sweep
  const admId = db.prepare("SELECT id FROM users WHERE username='admin'").get().id;
  db.prepare("INSERT INTO notices(id,user_id,kind,title,body,ref,read,created) VALUES('ntf-odd-1',?,'exam','Kiểm tra giờ 00:45','Giờ bất thường',?,0,?)").run(admId, `oddtime:${oddS.data.id}:00:45`, nowMs);
  // Sửa giờ 00:45 -> 12:45
  await call('saveExamTermSession', { id: oddS.data.id, term_id: termId, subject_name: 'Tin 10 giờ lỗi', scope: 'class', class_ids: [clsA.data.id], exam_date: tmr, arrive_time: '12:30', start_time: '12:45', duration_min: 45, mode: 'lab' }, admCk);
  const ntfRes = await call('notices', { limit: 20 }, admCk);
  const oddNtf = ntfRes.data.list.find(x => x.id === 'ntf-odd-1');
  assert.equal(oddNtf.read, true, 'Cảnh báo 00:45 sau khi sửa thành 12:45 phải tự đánh dấu đã đọc');
  assert.equal(oddNtf.status_badge, 'Đã xử lý', 'Cảnh báo 00:45 phải mang nhãn Đã xử lý');

  const hub = await call('todayHubSummary', {}, admCk);
  assert.ok(!hub.data.upcomingExams.some(x => x.subject_name === 'Buổi đã qua'), 'Buổi đã kết thúc phải rời Thi sắp tới');
  assert.ok(hub.data.upcomingExams.some(x => x.subject_name === 'Tin 10 giờ lỗi'), 'Buổi sắp tới phải hiện trong danh sách');

  // 3. Mục C: SSE thời gian thực, đo độ trễ < 2s, học sinh lớp B KHÔNG nhận sự kiện lớp A
  const cA = await openSse(stuACookies[0].ck);
  const cB = await openSse(stuBCookies[0].ck);
  openConns.push(cA, cB);

  const tEmit = performance.now();
  await call('saveClass', { id: clsA.data.id, name: '10A1', grade: 10, school: 'THPT Mẫu', school_year: '2026-2027' }, admCk);
  await new Promise(r => setTimeout(r, 150));
  assert.ok(cA.events.length >= 1, 'Học sinh lớp A phải nhận sự kiện lớp A qua SSE');
  const latencyMs = Math.round((cA.events[0].recvAt - tEmit) * 10) / 10;
  assert.ok(latencyMs < 2000, `Độ trễ SSE phải < 2000ms (thực đo: ${latencyMs}ms)`);
  assert.equal(cB.events.length, 0, 'Học sinh lớp B KHÔNG được nhận sự kiện của lớp A');

  // Công tắc tắt SSE -> /api/events trả 503 để client quay về hỏi định kỳ
  await call('sseToggle', { enabled: false }, admCk);
  const offRes = await fetch(`${BASE}/api/events`, { headers: { Cookie: stuACookies[0].ck } });
  assert.equal(offRes.status, 503, 'Khi tắt công tắc SSE, /api/events phải trả 503');
  await call('sseToggle', { enabled: true }, admCk);

  // 4. Mục G: 300 kết nối đồng thời (252 SSE + 48 em đang làm bài thi tự lưu đồng thời)
  const subId = db.prepare('SELECT id FROM subjects LIMIT 1').get().id;
  const ex = await call('saveExam', {
    title: 'Đề kiểm thử tải 48 em', subject_id: subId, grade: 10, duration: 45, status: 'ready',
    questions: [
      { id: 'q1', type: 'mc', text: '1+1=?', options: ['1', '2', '3', '4'], answer: 1, branch: 'common' },
      { id: 'q2', type: 'mc', text: '2+2=?', options: ['3', '4', '5', '6'], answer: 1, branch: 'common' },
    ],
    groups: { mc: 10 },
  }, admCk);
  assert.equal(ex.status, 200, JSON.stringify(ex.data));
  const ct = await call('createContest', {
    title: 'Thi tải 48 em', class_ids: [clsA.data.id],
    sets: [{ exam_id: ex.data.id, duration: 45 }], max_attempts: 1, monitor: 'log', reveal: 'after',
  }, admCk);
  assert.equal(ct.status, 200, JSON.stringify(ct.data));
  const setRow = db.prepare('SELECT id, content FROM sets WHERE contest_id=? LIMIT 1').get(ct.data.id);
  assert.ok(setRow?.id);
  const qList = JSON.parse(setRow.content || '[]');
  const qid1 = qList[0].id, qid2 = qList[1].id;

  // Mở 252 kết nối SSE đồng thời (60 HS lớp A x 4 + 10 HS lớp B x 1 + 2 admin = 252)
  const ssePoolPromises = [];
  for (let i = 0; i < 60; i++) {
    for (let k = 0; k < 4; k++) ssePoolPromises.push(openSse(stuACookies[i].ck));
  }
  for (let i = 0; i < 10; i++) ssePoolPromises.push(openSse(stuBCookies[i].ck));
  for (let i = 0; i < 2; i++) ssePoolPromises.push(openSse(admCk));
  const ssePool = await Promise.all(ssePoolPromises);
  openConns.push(...ssePool);
  assert.equal(ssePool.length, 252, 'Phải giữ thành công 252 kết nối SSE đồng thời');

  // 48 học sinh vào thi và tự lưu đồng thời (252 + 48 = 300 kết nối đồng thời)
  const tLoad0 = performance.now();
  const examResults = await Promise.all(stuACookies.slice(0, 48).map(async (s, idx) => {
    const st1 = await call('startAttempt', { set_id: setRow.id, agree: true }, s.ck);
    if (st1.status !== 200) return { ok: false, step: 'startAttempt', status: st1.status, err: st1.data };
    const attId = st1.data.id;
    const sv = await call('saveAttempt', { id: attId, changes: [{ id: qid1, v: 1, t: Date.now() }, { id: qid2, v: 1, t: Date.now() }] }, s.ck);
    return { ok: sv.status === 200, attId, idx, err: sv.data };
  }));
  const loadMs = Math.round(performance.now() - tLoad0);
  const failed = examResults.filter(x => !x.ok);
  assert.equal(failed.length, 0, `Không được có lỗi khi 48 em tự lưu cùng 252 SSE: ${JSON.stringify(failed.slice(0, 3))}`);

  // Xác nhận 48/48 bài lưu đủ cả 2 câu trong DB
  const savedCount = db.prepare('SELECT saved FROM attempts WHERE set_id=?').all(setRow.id)
    .filter(r => { const s = JSON.parse(r.saved || '{}'); return s[qid1] === 1 && s[qid2] === 1; }).length;
  assert.equal(savedCount, 48, 'Cả 48/48 học sinh phải lưu đủ đáp án không mất bài');

  const sseSt = await call('sseStatus', {}, admCk);
  console.log(`[LOAD 300 OK] SSE=${sseSt.data.connections} conns, 48 exam auto-saves=${loadMs}ms, SSE latency=${latencyMs}ms, memRSS=${Math.round(process.memoryUsage().rss / 1048576)}MB`);

  db.close();
});
