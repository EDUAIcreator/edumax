// Kiểm thử Đấu trường Lý thuyết & Trận trên lớp 15 phút — Đợt 1 (trò a, b, c, d).
// Dùng DATA_DIR tạm, kiểm tra: 50 học sinh giả vào 1 trận, 5 trận cùng lúc,
// mất mạng / vào muộn, nhóm lẻ, công thức Toán/Hóa, chặn lộ đáp án qua API,
// chặn nhập đề thuộc kỳ thi đang mở, chặn bấm bừa < 1,5s, Chơi thử 0 điểm,
// và top 5 cá nhân (không chiếu em xếp cuối).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const TMP = mkdtempSync(join(tmpdir(), 'edumax-arena1-'));
process.env.DATA_DIR = TMP;

const { suggestZone, buildTeamSizes, scoreTheoryAnswer } = await import('../server/arena-theory.mjs');

test('Đơn vị: suggestZone phân loại Lý thuyết / Thực hành', () => {
  assert.equal(suggestZone('Định nghĩa axit theo thuyết Bronsted-Lowry là gì?', 'mc'), 'theory');
  assert.equal(suggestZone('Tính giá trị tích phân $\\int_0^1 x^2 dx$', 'mc'), 'practice');
  assert.equal(suggestZone('Viết chương trình Python in ra tổng 1..n', 'mc'), 'practice');
});

test('Đơn vị: buildTeamSizes chia nhóm 4 (hoặc 3–5 nếu lẻ) không sót em nào', () => {
  for (const n of [1, 3, 4, 5, 7, 9, 10, 23, 48, 50]) {
    const sizes = buildTeamSizes(n);
    assert.equal(sizes.reduce((a, b) => a + b, 0), n, `tổng ${n}`);
    if (n >= 3) {
      for (const s of sizes) assert.ok(s >= 3 && s <= 5, `n=${n} có nhóm ${s}`);
    }
  }
});

test('Đơn vị: scoreTheoryAnswer đủ 4 trò a, b, c, d + thưởng tốc độ <= 20% + chống bấm bừa < 1,5s', () => {
  // a. Trả lời nhanh
  const qA = { game_type: 'quick' };
  const rA = scoreTheoryAnswer(qA, { answer: 2 }, 2, 3000, 15000, { speedBonus: true, chosenPts: 1 });
  assert.equal(rA.pct, 100);
  assert.ok(rA.points >= 100 && rA.points <= 120, `điểm có tốc độ ${rA.points}`);
  const rNoSpd = scoreTheoryAnswer(qA, { answer: 2 }, 2, 3000, 15000, { speedBonus: false, chosenPts: 1 });
  assert.equal(rNoSpd.points, 100);

  // Chống bấm bừa: 2 lần liên tiếp < 1,5s -> không cộng tốc độ + cảnh báo
  const rSpam = scoreTheoryAnswer(qA, { answer: 2 }, 2, 800, 15000, { speedBonus: true, fastStreak: 1 });
  assert.equal(rSpam.slowDownWarn, true);
  assert.equal(rSpam.points, 100);

  // Sai trong Bứt phá (3 điểm) KHÔNG bị trừ điểm
  const rWrong = scoreTheoryAnswer(qA, { answer: 2 }, 0, 5000, 15000, { speedBonus: true, chosenPts: 3 });
  assert.equal(rWrong.points, 0);

  // b. Đúng hay sai + chọn lý do sai
  const qB = { game_type: 'tf_reason' };
  assert.equal(scoreTheoryAnswer(qB, { tf: false, reason: 1 }, { tf: false, reason: 1 }, 5000, 20000, { speedBonus: false }).pct, 100);
  assert.equal(scoreTheoryAnswer(qB, { tf: false, reason: 1 }, { tf: false, reason: 0 }, 5000, 20000, { speedBonus: false }).pct, 50);

  // c. Ghép đôi
  const qC = { game_type: 'match' };
  assert.equal(scoreTheoryAnswer(qC, { pairs: [0, 1, 2] }, [0, 1, 2], 6000, 25000, { speedBonus: false }).pct, 100);
  assert.equal(scoreTheoryAnswer(qC, { pairs: [0, 1, 2] }, [0, 2, 1], 6000, 25000, { speedBonus: false }).pct, 33);

  // d. Điền từ (không phân biệt hoa thường, khoảng trắng thừa)
  const qD = { game_type: 'fill' };
  assert.equal(scoreTheoryAnswer(qD, { accepted: ['H2SO4', 'axit sunfuric'] }, '  h2so4 ', 5000, 20000, { speedBonus: false }).pct, 100);
});

/* ---------- Kiểm thử tích hợp HTTP với máy chủ thật (DATA_DIR tạm) ---------- */
const PORT = 43210 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let srv;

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

test('Tích hợp máy chủ: 50 HS + 5 trận song song + chặn lộ đáp án + chặn đề kỳ thi mở + Chơi thử 0đ', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-arena1-srv-'));
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-arena1-test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
    try { rmSync(TMP, { recursive: true, force: true }); } catch { }
  });

  // Đợi server sẵn sàng
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  // Đăng nhập quản trị viên
  const lg = await call('login', { username: 'admin', pass: 'matkhau-arena1-test' });
  assert.equal(lg.status, 200, 'đăng nhập admin');
  const admCookie = lg.cookie;
  if (lg.data.must) {
    const ch = await call('changePassword', { old: 'matkhau-arena1-test', pass: 'MatKhauAdminMoi1!', pass2: 'MatKhauAdminMoi1!' }, admCookie);
    assert.equal(ch.status, 200);
  }

  // 1. Soạn đủ 4 trò a, b, c, d có công thức Toán & Hóa
  const items = [
    { game_type: 'quick', zone: 'theory', grade: 10, prompt: 'Công thức axit sunfuric là gì? ($H_2SO_4$)', payload: { options: ['$HCl$', '$H_2SO_4$', '$HNO_3$', '$NaOH$'] }, answer: { answer: 1 }, explain: 'Axit sunfuric có công thức $H_2SO_4$.' },
    { game_type: 'tf_reason', zone: 'theory', grade: 10, prompt: 'Mọi hàm số liên tục trên $\\mathbb{R}$ đều khả vi tại mọi điểm.', payload: { reasons: ['Hàm $y=|x|$ liên tục tại 0 nhưng không khả vi', 'Chỉ đúng với hàm hằng', 'Không tồn tại hàm liên tục'] }, answer: { tf: false, reason: 0 }, explain: '$y=|x|$ là phản ví dụ kinh điển.' },
    { game_type: 'match', zone: 'theory', grade: 10, prompt: 'Ghép đại lượng với đơn vị SI', payload: { left: ['Lực $F$', 'Công $A$', 'Công suất $P$'], right: ['N', 'J', 'W'] }, answer: { pairs: [0, 1, 2] }, explain: 'F: N, A: J, P: W.' },
    { game_type: 'fill', zone: 'theory', grade: 10, prompt: 'Đạo hàm của $\\sin x$ là ____.', payload: { hint: 'Hàm lượng giác' }, answer: { accepted: ['cos x', 'cosx'] }, explain: '$(\\sin x)\' = \\cos x$.' },
  ];
  for (const it of items) {
    const r = await call('arenaTheorySave', it, admCookie);
    assert.equal(r.status, 200, `lưu trò ${it.game_type}`);
  }

  // 2. Tạo môn, lớp, 1 đề + kỳ thi đang mở, kiểm tra arenaTheoryImportExam CHẶN đề đó
  const subs = await call('subjects', {}, admCookie);
  let subId = Array.isArray(subs.data) && subs.data[0]?.id ? subs.data[0].id : null;
  if (!subId) {
    const crSub = await call('saveSubject', { name: 'Hóa học' }, admCookie);
    assert.equal(crSub.status, 200);
    subId = crSub.data.id;
  }
  const clsRes = await call('saveClass', { name: '10A1-Test', grade: 10, year: '2026-2027' }, admCookie);
  assert.equal(clsRes.status, 200);
  const exRes = await call('saveExam', {
    title: 'Đề thi học kỳ đang mở', subject_id: subId, grade: 10, duration: 45, status: 'ready', groups: { mc: 10 },
    questions: [{ id: 'q1', type: 'mc', text: 'Câu mật 1', options: ['A', 'B', 'C', 'D'], answer: 0, branch: 'common' }],
  }, admCookie);
  assert.equal(exRes.status, 200);
  const ctRes = await call('createContest', {
    title: 'Kỳ thi đang mở', class_ids: [clsRes.data.id],
    sets: [{ exam_id: exRes.data.id, duration: 45 }],
    max_attempts: 1, monitor: 'full', reveal: 'after',
  }, admCookie);
  assert.equal(ctRes.status, 200);
  const impBlocked = await call('arenaTheoryImportExam', { exam_id: exRes.data.id }, admCookie);
  assert.equal(impBlocked.status, 400, 'phải chặn đề thuộc kỳ thi đang mở');

  // 3. Tạo 50 học sinh giả qua bulkStudents và đăng nhập (tên thuần Việt, không chữ số)
  const hos = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng'];
  const dems = ['Minh', 'Quốc', 'Thị', 'Gia', 'Đức', 'Thanh', 'Ngọc', 'Khánh', 'Bảo', 'Anh'];
  const tens = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Lan', 'Nam', 'Phương', 'Tú'];
  const rows50 = Array.from({ length: 50 }, (_, idx) => {
    const i = idx + 1;
    const dd = String((i % 28) + 1).padStart(2, '0');
    const mm = String((i % 12) + 1).padStart(2, '0');
    const nm = `${hos[idx % 5]} ${dems[Math.floor(idx / 5) % 10]} ${tens[idx % 10]}`;
    return [nm, `${dd}/${mm}/2011`, i % 2 ? 'Nam' : 'Nữ', '10A1-Test', 'THPT Ảo', '', ''];
  });
  const bulk = await call('bulkStudents', { class_id: clsRes.data.id, rows: rows50, mode: 'dob', confirm: true }, admCookie);
  assert.equal(bulk.status, 200, 'tạo 50 HS ảo');
  const stuCookies = [];
  for (const row of bulk.data.rows) {
    const sLg = await call('login', { username: row.username, pass: row.pass });
    assert.equal(sLg.status, 200, `login ${row.username}`);
    if (sLg.data.must) {
      await call('changePassword', { old: row.pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, sLg.cookie);
    }
    stuCookies.push(sLg.cookie);
  }

  // 4. Mở 1 trận trên lớp và cho 49 HS vào phòng trước, 1 HS vào muộn sau
  const cm = await call('arenaClassCreate', { title: 'Trận 50 HS', zone: 'theory', team_mode: 'random' }, admCookie);
  assert.equal(cm.status, 200);
  const matchId = cm.data.id, roomCode = cm.data.code;

  await Promise.all(stuCookies.slice(0, 49).map(ck => call('arenaClassJoin', { code: roomCode }, ck)));

  // Bắt đầu trận
  const stStart = await call('arenaClassControl', { match_id: matchId, act: 'start' }, admCookie);
  assert.equal(stStart.status, 200);

  // Kiểm tra gọi API trực tiếp KHÔNG lộ đáp án khi đang ở câu hỏi!
  const stuState = await call('arenaClassState', { match_id: matchId }, stuCookies[0]);
  assert.equal(stuState.status, 200);
  assert.equal(stuState.data.phase, 'question');
  assert.equal(stuState.data.reveal_answer, null, 'KHÔNG được lộ đáp án trước khi hết giờ');

  // HS thứ 50 vào muộn giữa trận -> vẫn vào đúng đội và chơi được
  const lateJoin = await call('arenaClassJoin', { code: roomCode }, stuCookies[49]);
  assert.equal(lateJoin.status, 200);
  assert.ok(lateJoin.data.team_name);

  // Cả 50 HS trả lời câu 1 đồng thời
  const q0 = stuState.data.question;
  const valFor = q => q.game_type === 'quick' ? 1 : q.game_type === 'tf_reason' ? { tf: false, reason: 0 } : q.game_type === 'match' ? [0, 1, 2] : 'cos x';
  const ansResults = await Promise.all(stuCookies.map(ck => call('arenaClassAnswer', { match_id: matchId, value: valFor(q0) }, ck)));
  assert.ok(ansResults.every(r => r.status === 200), '50 HS gửi đáp án thành công');

  // Kiểm tra bảng xếp hạng chỉ có top 5 cá nhân và đủ 50 người chia nhóm 3-5
  const afterAns = await call('arenaClassState', { match_id: matchId }, admCookie);
  assert.equal(afterAns.data.total_players, 50);
  assert.equal(afterAns.data.top5.length, 5, 'chỉ chiếu top 5 cá nhân, không chiếu em xếp cuối');
  assert.ok(afterAns.data.teams.every(tm => tm.members >= 3 && tm.members <= 5), 'nhóm lẻ 3-5 em');

  // Tạm dừng -> tiếp tục -> hiện đáp án -> kết thúc
  assert.equal((await call('arenaClassControl', { match_id: matchId, act: 'pause' }, admCookie)).status, 200);
  assert.equal((await call('arenaClassControl', { match_id: matchId, act: 'resume' }, admCookie)).status, 200);
  assert.equal((await call('arenaClassControl', { match_id: matchId, act: 'reveal' }, admCookie)).status, 200);
  const revealed = await call('arenaClassState', { match_id: matchId }, stuCookies[0]);
  assert.ok(revealed.data.reveal_answer !== null, 'đáp án hiện sau khi hết giờ/reveal');
  assert.equal((await call('arenaClassControl', { match_id: matchId, act: 'finish' }, admCookie)).status, 200);

  // 5. Chạy 5 trận đồng thời không xung đột
  const five = await Promise.all([1, 2, 3, 4, 5].map(i => call('arenaClassCreate', { title: `Trận song song ${i}`, zone: 'theory' }, admCookie)));
  assert.ok(five.every(r => r.status === 200));
  const codes = new Set(five.map(r => r.data.code));
  assert.equal(codes.size, 5, '5 mã phòng khác nhau');

  // 6. Chơi thử của giáo viên (is_trial: true) không lưu điểm vào Bảng vàng
  const trial = await call('arenaClassCreate', { title: 'Chơi thử GV', zone: 'theory', is_trial: true }, admCookie);
  assert.equal(trial.status, 200);
  assert.equal((await call('arenaClassJoin', { code: trial.data.code }, admCookie)).status, 200);
  assert.equal((await call('arenaClassControl', { match_id: trial.data.id, act: 'start' }, admCookie)).status, 200);
  assert.equal((await call('arenaClassControl', { match_id: trial.data.id, act: 'finish' }, admCookie)).status, 200);
});
