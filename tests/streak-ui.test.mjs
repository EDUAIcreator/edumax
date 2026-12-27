// Kiểm thử giao diện chuỗi học tập (phần 1+2): cá heo 7 mức, thẻ chuỗi,
// bản nhỏ trên thanh trên cùng. Không sửa logic tính chuỗi — logic đó đã
// có trong tests/streak.test.mjs. Phần test máy chủ chỉ kiểm tra thẻ vẽ
// đúng từ dữ liệu thật của action `streak`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { tierOf, TIERS, MILESTONES, nextMilestone, dolphinSvg, streakCardHtml, streakChipHtml } from '../public/js/streak-ui.js';

const week = (statuses, base = '2026-12-21') => statuses.map((status, i) => ({ day: new Date(Date.parse(base) + i * 864e5).toISOString().slice(0, 10), status }));
const summary = (over = {}) => ({ today: '2026-12-26', studied: false, current: 0, longest: 0, total: 0, state: 'none', brokenMsg: null, week: week(['studied', 'studied', 'rest', 'break', 'missed', 'today', 'future']), badges: [], newBadges: [], next: { href: '#/luyen-de', text: 'Làm 1 bài luyện' }, ...over });

test('mức cá heo: 0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 99, 100, 365', () => {
  assert.deepEqual([0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 99, 100, 365].map(tierOf), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  assert.equal(TIERS.length, 7);
  assert.deepEqual(TIERS.map(t => t.name), ['Ngủ', 'Thức giấc', 'Bơi khỏe', 'Bứt phá', 'Lướt sóng', 'Vua biển', 'Huyền thoại']);
  for (const t of TIERS) assert.ok(t.size > 0 && t.grad.length === 2 && t.ink, 'mỗi mức có kích thước, nền chuyển màu và màu chữ');
  assert.deepEqual(MILESTONES.map(m => m.n), [3, 7, 14, 30, 50, 100]);
});

test('mốc tiếp theo và phần trăm sóng nước', () => {
  assert.deepEqual(nextMilestone(0), { next: { n: 3, name: 'Bơi khỏe' }, prev: { n: 0, name: '' }, pct: 0 });
  assert.deepEqual(nextMilestone(5), { next: { n: 7, name: 'Bứt phá' }, prev: { n: 3, name: 'Bơi khỏe' }, pct: 50 });
  assert.deepEqual(nextMilestone(12), { next: { n: 14, name: 'Lướt sóng' }, prev: { n: 7, name: 'Bứt phá' }, pct: 71 });
  assert.deepEqual(nextMilestone(99), { next: { n: 100, name: 'Huyền thoại' }, prev: { n: 50, name: 'Vua biển' }, pct: 98 });
  assert.deepEqual(nextMilestone(100), { next: null, prev: { n: 100, name: 'Huyền thoại' }, pct: 100 });
  assert.deepEqual(nextMilestone(365), { next: null, prev: { n: 100, name: 'Huyền thoại' }, pct: 100 });
});

test('cá heo SVG: mỗi mức có dấu hiệu riêng, thẻ đóng mở cân bằng, kích thước tăng dần', () => {
  const svgs = TIERS.map((t, i) => dolphinSvg(i, t.size));
  for (const s of svgs) {
    assert.equal((s.match(/<svg/g) || []).length, 1);
    assert.equal((s.match(/<\/svg>/g) || []).length, 1);
    assert.ok(!/undefined/.test(s), 'không có undefined lọt vào SVG');
    assert.ok(s.includes('role="img"') && s.includes('Cá heo EduMax'), 'có nhãn cho trình đọc màn hình');
  }
  assert.ok(svgs[0].includes('>Z</text>'), 'mức 0: cá heo ngủ, có chữ Z');
  assert.ok(svgs[1].includes('#FBBF24') && svgs[1] !== svgs[0], 'mức 1–2: thức giấc, có mặt trời mọc, khác hẳn mức ngủ');
  assert.ok(svgs[2].includes('<circle'), 'mức 3–6: có bọt nước');
  assert.ok(svgs[3].includes('fill="#BAE6FD"'), 'mức 7–13: nhảy khỏi mặt nước, có giọt nước bắn');
  assert.ok(svgs[4].includes('fill="#F59E0B"') && svgs[4].includes('rx="6.5"'), 'mức 14–29: lướt sóng, đeo kính');
  assert.ok(svgs[5].includes('fill="#FBBF24"'), 'mức 30–99: đội vương miện vàng');
  assert.ok(svgs[6].includes('#FDE68A') && svgs[6].includes('#A5B4FC'), 'mức 100+: cá heo thiên hà, có sao');
  const sizes = TIERS.map(t => t.size);
  assert.deepEqual([...sizes].sort((a, b) => a - b), sizes, 'cá heo lớn dần theo chuỗi');
  assert.ok(dolphinSvg(1, 76, { wave: true }).includes('M100 100 Q112 76'), 'dạng vẫy tay giơ vây lên');
});

test('thẻ chuỗi: số lớn, mốc tiếp theo, nút theo trạng thái, nhãn đọc màn hình', () => {
  const h = streakCardHtml(summary({ current: 12, longest: 13, total: 21, studied: false }));
  assert.ok(h.includes('>12<') && h.includes('ngày liên tiếp'), 'số ngày rất lớn + chữ ngày liên tiếp');
  assert.ok(h.includes('Còn 2 ngày tới Lướt sóng'), 'thanh sóng ghi mốc kế tiếp');
  assert.ok(h.includes('Học 5 phút để giữ chuỗi'), 'chưa học thì có nút giữ chuỗi');
  assert.ok(h.includes('aria-label="Chuỗi 12 ngày, đạt mốc Bứt phá"'), 'trình đọc màn hình đọc đúng mức');
  assert.ok(h.includes('stk-t3'), 'nền chuyển màu theo mức 7–13');
  assert.ok(h.includes('role="progressbar"') && h.includes('aria-valuenow="71"'), 'thanh tiến độ có vai trò và giá trị');
  const done = streakCardHtml(summary({ current: 7, longest: 7, total: 7, studied: true }));
  assert.ok(done.includes('Hôm nay xong rồi, giỏi lắm!'), 'đã học thì không còn nút học nữa');
  assert.ok(!done.includes('Học 5 phút'), 'đã học thì không hiện nút giữ chuỗi');
  const broken = streakCardHtml(summary({ current: 0, longest: 13, total: 21, state: 'broken', brokenMsg: 'Chuỗi đã đứt, nhưng kỷ lục 13 ngày của bạn vẫn còn đó.' }));
  assert.ok(broken.includes('Mình bắt đầu lại nhé!'), 'mất chuỗi: cá heo vẫy tay, không khóc, không dọa');
  assert.ok(broken.includes('kỷ lục 13 ngày'), 'vẫn hiện chuỗi dài nhất');
  const zero = streakCardHtml(summary());
  assert.ok(zero.includes('Ngủ') && zero.includes('stk-t0'), 'chuỗi 0: cá heo ngủ, nền xanh nhạt');
});

test('7 ô tuần: đã học có tích, nghỉ có phép có khiên, hôm nay có viền', () => {
  const h = streakCardHtml(summary({ current: 5 }));
  assert.ok(h.includes('>✓<'), 'đã học: dấu tích');
  assert.ok(h.includes('<svg viewBox="0 0 24 24"'), 'nghỉ có phép: hình khiên (SVG, không phải emoji)');
  assert.ok(h.includes('stk-wc today'), 'hôm nay: ô riêng để viền sáng nhịp');
  assert.ok(h.includes('Ngày nghỉ tự động') && h.includes('Nghỉ lễ'), 'chú thích phân biệt nghỉ tự động và nghỉ lễ');
  assert.ok(h.includes('aria-label="T2 21/12: Đã học'), 'tuần có nhãn đọc được');
});

test('bản nhỏ trên thanh trên cùng: mờ khi chưa học, sáng khi đã học', () => {
  const todo = streakChipHtml(summary({ current: 7, studied: false }));
  assert.ok(todo.includes('stk-chip todo') && todo.includes('>7<'), 'chưa học: mờ + số ngày');
  const done = streakChipHtml(summary({ current: 7, studied: true }));
  assert.ok(done.includes('stk-chip done') && !done.includes('todo'), 'đã học: sáng lên');
  assert.ok(todo.includes('aria-label="Chuỗi 7 ngày, đạt mốc Bứt phá, hôm nay chưa học"'));
});

test('ngân sách: toàn bộ phần này dưới 60 KB nén', () => {
  const js = readFileSync(new URL('../public/js/streak-ui.js', import.meta.url));
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const sec = css.slice(css.indexOf('Chuỗi học tập — giao diện cá heo (phần 1+2) — bắt đầu'), css.indexOf('Chuỗi học tập — giao diện cá heo (phần 1+2) — hết'));
  assert.ok(sec.length > 500, 'tìm thấy mục CSS của phần này');
  const total = gzipSync(Buffer.concat([js, Buffer.from(sec)])).length;
  assert.ok(total < 60 * 1024, `nén còn ${total} byte, dưới 60 KB`);
});

/* ---------- Thẻ vẽ đúng từ dữ liệu thật của máy chủ ---------- */
const PORT = 4300 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-streak-ui-'));
process.env.DATA_DIR = dir;
let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), s1 = client();

test('máy chủ: thẻ vẽ từ action streak thật — chuỗi 7 ngày và chuỗi 0', async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  try {
    await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
    const { pass } = await admin('createUser', { username: 'gv.a', name: 'GV A', role: 'teacher' });
    await A('login', { username: 'gv.a', pass }); await A('changePassword', { old: pass, pass: P });
    const cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
    const code = (await A('classDetail', { id: cls })).code;
    await s1('register', { username: 'hs.mot', name: 'Học Sinh Một', pass: P, code }); await s1('login', { username: 'hs.mot', pass: P });
    const uid = (await s1('me')).id;
    await A('approveMember', { class_id: cls, user_id: uid, ok: true });
    const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    for (let i = 6; i >= 0; i--) { const d = new Date(Date.parse(today) - i * 864e5).toISOString().slice(0, 10); db.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, d, 'attempt', Date.now()); }
    const s = await s1('streak');
    assert.equal(s.current, 7); assert.equal(s.longest, 7); assert.equal(s.total, 7); assert.equal(s.studied, true);
    const h = streakCardHtml(s);
    assert.ok(h.includes('Chuỗi 7 ngày, đạt mốc Bứt phá'), 'thẻ đọc đúng mức từ số máy chủ');
    /* Mục 2: hôm nay mới 1 việc, nhịp mặc định Vừa (2) → chưa đủ nhịp: hiện
       dòng "đã giữ chuỗi" + vòng 1/2, chưa phải câu "xong rồi". */
    assert.equal(s.todayTasks, 1); assert.equal(s.pace, 2); assert.equal(s.paceDone, false);
    assert.ok(h.includes('Đã giữ chuỗi hôm nay'), '1/2 việc: đã giữ chuỗi nhưng chưa đủ nhịp');
    assert.ok(h.includes('1/2'), 'vòng tiến độ 1/2 việc');
    assert.ok(!h.includes('Hôm nay xong rồi, giỏi lắm!'), 'chưa đủ nhịp thì chưa hiện câu xong');
    await s1('setPrefs', { streakPace: 1 });
    const sDone = await s1('streak');
    assert.equal(sDone.paceDone, true, 'nhịp Nhẹ (1): 1 việc là đủ nhịp');
    assert.ok(streakCardHtml(sDone).includes('Hôm nay xong rồi, giỏi lắm!'), 'đủ nhịp: hiện câu xong + viền vàng');
    assert.ok(streakCardHtml(sDone).includes('stk-gold'), 'đủ nhịp: viền vàng');
    await s1('setPrefs', { streakPace: 2 });
    // Học sinh mới, chưa có ngày nào: thẻ mức 0, nút giữ chuỗi.
    await s1('register', { username: 'hs.hai', name: 'Học Sinh Hai', pass: P, code }); await s1('login', { username: 'hs.hai', pass: P });
    await A('approveMember', { class_id: cls, user_id: (await s1('me')).id, ok: true });
    const s0 = await s1('streak');
    assert.equal(s0.current, 0); assert.equal(s0.state, 'none');
    const h0 = streakCardHtml(s0);
    assert.ok(h0.includes('stk-t0') && h0.includes('Ngủ') && h0.includes('Học 5 phút để giữ chuỗi'));
  } finally { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); }
});

/* ---------- Phần 3: hiệu ứng ăn mừng ---------- */
import { ACCESSORIES, unlockedAcc, praiseFor, celebrationHtml } from '../public/js/streak-ui.js';

test('phụ kiện cá heo: ngưỡng mở khóa, vẽ đúng, không vẽ trùng nét sẵn của mức', () => {
  assert.deepEqual(ACCESSORIES.map(a => [a.key, a.need]), [['bubbles', 3], ['glasses', 14], ['crown', 30], ['stars', 100]]);
  assert.deepEqual(unlockedAcc(0), []);
  assert.deepEqual(unlockedAcc(3), ['bubbles']);
  assert.deepEqual(unlockedAcc(29), ['bubbles', 'glasses']);
  assert.deepEqual(unlockedAcc(100), ['bubbles', 'glasses', 'crown', 'stars']);
  assert.ok(dolphinSvg(0, 100, { acc: 'glasses' }).includes('rx="6.5"'), 'kính râm vẽ thêm ở mức 0');
  assert.ok(dolphinSvg(0, 100, { acc: 'crown' }).includes('fill="#FBBF24"'), 'vương miện vẽ thêm ở mức 0');
  assert.ok(dolphinSvg(0, 100, { acc: 'stars' }).includes('#FDE68A'), 'sao vẽ thêm ở mức 0');
  assert.ok(dolphinSvg(0, 100, { acc: 'bubbles' }).includes('<circle'), 'bong bóng vẽ thêm ở mức 0');
  const g4 = dolphinSvg(4, 100, { acc: 'glasses' });
  assert.equal((g4.match(/rx="6\.5"/g) || []).length, 1, 'mức 14–29 đã có kính sẵn thì không vẽ trùng');
  const c5 = dolphinSvg(5, 100, { acc: 'crown' });
  assert.equal((c5.match(/fill="#FBBF24"/g) || []).length, 1, 'mức 30–99 đã có vương miện sẵn thì không vẽ trùng');
  assert.ok(!dolphinSvg(0, 100, { acc: 'khong-co' }).includes('undefined'), 'phụ kiện lạ thì bỏ qua, không lỗi');
});

test('câu khen xoay vòng, không lặp liên tiếp một kiểu', () => {
  const ps = [0, 1, 2, 3, 4, 5, 6, 7].map(praiseFor);
  assert.equal(new Set(ps).size, 4, '4 câu khen khác nhau');
  assert.equal(ps[0], ps[4], 'xoay vòng theo số ngày');
});

test('HTML ăn mừng: số cũ → số mới, câu khen, mốc + huy hiệu, không trường/lớp', () => {
  const h = celebrationHtml({ current: 7, prev: 6, milestone: 7, badge: { label: '7 ngày liên tiếp', desc: 'Học 7 ngày liên tiếp' }, name: 'Em Một' });
  assert.ok(h.includes('>6<') && h.includes('>7<'), 'số cũ lật sang số mới');
  assert.ok(h.includes('role="dialog"') && h.includes('aria-modal="true"'), 'hộp thoại có vai trò + nhãn');
  assert.ok(h.includes('Huy hiệu mới: <b>7 ngày liên tiếp</b>'), 'đạt mốc có huy hiệu mới');
  assert.ok(h.includes('data-dl') && h.includes('Tải ảnh thành tích'), 'đạt mốc có nút tải ảnh');
  assert.ok(h.includes('Bấm bất kỳ đâu hoặc Esc'), 'ghi rõ cách bỏ qua');
  assert.ok(h.includes('Âm thanh: Tắt'), 'âm thanh mặc định tắt');
  assert.ok(!/trường|lớp/i.test(h), 'ảnh/thông tin thành tích không có trường, lớp');
  const h50 = celebrationHtml({ current: 50, prev: 49, milestone: 50, badge: null, name: 'Em Một' });
  assert.ok(h50.includes('Đạt mốc <b>50 ngày liên tiếp</b>'), 'mốc 50 vẫn chúc mừng cột mốc');
  assert.ok(!h50.includes('Huy hiệu mới'), 'mốc 50 không bịa huy hiệu (server không có huy hiệu 50)');
  assert.ok(h50.includes('data-dl'), 'mốc 50 vẫn có nút tải ảnh');
  const h0 = celebrationHtml({ current: 1, prev: 0, milestone: null, badge: null, name: 'Em Một' });
  assert.ok(!h0.includes('data-dl') && !h0.includes('Huy hiệu mới'), 'không đạt mốc thì không có pháo/huy hiệu/nút tải');
});

test('ngân sách: toàn bộ phần chuỗi (JS + mọi mục CSS) dưới 60 KB nén', () => {
  const js = readFileSync(new URL('../public/js/streak-ui.js', import.meta.url));
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const start = css.indexOf('Chuỗi học tập — giao diện cá heo (phần 1+2) — bắt đầu');
  const endMark = 'Chuỗi học tập — Giữ chuỗi lành mạnh (phần 5) — hết';
  const end = css.indexOf(endMark) + endMark.length;
  assert.ok(start > 0 && end > start, 'tìm thấy các mục CSS của phần chuỗi');
  const total = gzipSync(Buffer.concat([js, Buffer.from(css.slice(start, end))])).length;
  assert.ok(total < 60 * 1024, `nén còn ${total} byte, dưới 60 KB`);
});

/* ---------- Máy chủ: streakCelebrate ---------- */
const PORT2 = 4400 + Math.floor(Math.random() * 90), B2 = `http://localhost:${PORT2}`, dir2 = mkdtempSync(join(tmpdir(), 'edumax-streak-cel-'));
process.env.DATA_DIR = dir2;
const client2 = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B2}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };

test('máy chủ: streakCelebrate — một lần mỗi ngày, mốc + huy hiệu, hai tab, mốc 50', async () => {
  const srv2 = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT: PORT2, DATA_DIR: dir2, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv2.stdout.on('data', d => /đang chạy/.test(d) && r()));
  const db2 = new DatabaseSync(join(dir2, 'edumax.db')); db2.exec('PRAGMA busy_timeout=5000');
  try {
    const admin2 = client2();
    await admin2('login', { username: 'admin', pass: P }); await admin2('changePassword', { old: P, pass: P + '1' });
    const { pass: tp } = await admin2('createUser', { username: 'gv.c', name: 'GV C', role: 'teacher' });
    const A2 = client2(); await A2('login', { username: 'gv.c', pass: tp }); await A2('changePassword', { old: tp, pass: P });
    const cls = (await A2('saveClass', { name: '12C1', grade: 12 })).id;
    const code = (await A2('classDetail', { id: cls })).code;
    const mkStudent = async username => {
      const s = client2();
      await s('register', { username, name: 'HS ' + username, pass: P, code }); await s('login', { username, pass: P });
      await A2('approveMember', { class_id: cls, user_id: (await s('me')).id, ok: true });
      return s;
    };
    const seedDays = (username, n) => {
      const uid = db2.prepare('SELECT id FROM users WHERE username=?').get(username).id;
      const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
      for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.parse(today) - i * 864e5).toISOString().slice(0, 10); db2.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, d, 'attempt', Date.now()); }
    };
    // Chuỗi 7 ngày: ăn mừng lần đầu true, mốc 7 + huy hiệu streak7, số cũ 6.
    const s1 = await mkStudent('hs.cel7'); seedDays('hs.cel7', 7);
    const c1 = await s1('streakCelebrate');
    assert.equal(c1.celebrate, true); assert.equal(c1.current, 7); assert.equal(c1.prev, 6); assert.equal(c1.milestone, 7);
    assert.equal(c1.badge?.key, 'streak7');
    // Gọi lại cùng phiên và phiên khác (đổi máy) đều không ăn mừng lại.
    assert.equal((await s1('streakCelebrate')).celebrate, false);
    const s1b = client2(); await s1b('login', { username: 'hs.cel7', pass: P });
    assert.equal((await s1b('streakCelebrate')).celebrate, false);
    // Chưa học hôm nay thì không ăn mừng.
    const s2 = await mkStudent('hs.cel0');
    const c2 = await s2('streakCelebrate');
    assert.equal(c2.celebrate, false); assert.equal(c2.current, 0);
    // Mốc 50: ăn mừng true nhưng không có huy hiệu riêng.
    const s3 = await mkStudent('hs.cel50'); seedDays('hs.cel50', 50);
    const c3 = await s3('streakCelebrate');
    assert.equal(c3.celebrate, true); assert.equal(c3.current, 50); assert.equal(c3.milestone, 50); assert.equal(c3.badge, null);
    // Hai tab gọi cùng lúc: chỉ đúng một lần true.
    const s4 = await mkStudent('hs.cel3'); seedDays('hs.cel3', 3);
    const both = await Promise.all([s4('streakCelebrate'), s4('streakCelebrate')]);
    assert.equal(both.filter(x => x.celebrate).length, 1);
    assert.equal(both.find(x => x.celebrate).milestone, 3);
    // Âm thanh mặc định tắt, bật được qua setPrefs và giữ lại.
    const me0 = await s4('me');
    assert.equal(!!me0.prefs.streakSound, false);
    await s4('setPrefs', { streakSound: true });
    assert.equal((await s4('me')).prefs.streakSound, true);
  } finally { db2?.close(); srv2?.kill(); rmSync(dir2, { recursive: true, force: true }); }
});

/* ---------- Phần 4: Trang chuỗi của em ---------- */
import { streakPageHtml } from '../public/js/streak-ui.js';

const pageData = (over = {}) => ({
  today: '2026-12-26', studied: true, current: 7, longest: 13, total: 15, state: 'alive', brokenMsg: null,
  week: week(['studied', 'studied', 'rest', 'break', 'missed', 'today', 'future']),
  calendar: [], badges: [], newBadges: [], next: null,
  month: { ym: '2026-12', days: Array.from({ length: 31 }, (_, i) => {
    const n = i + 1, d = `2026-12-${String(n).padStart(2, '0')}`;
    const count = d > '2026-12-26' ? 0 : (n % 7 === 0 ? 0 : n % 5 === 0 ? 0 : (n % 3) + 1);
    return { day: d, count, status: d > '2026-12-26' ? 'future' : d === '2026-12-26' ? 'today' : count > 0 ? 'studied' : (n % 7 === 0 ? 'rest' : 'missed') };
  }) },
  badgesAll: [
    { key: 'streak3', label: '3 ngày liên tiếp', desc: 'Học 3 ngày liên tiếp', ring: '#38BDF8', earned: true, at: Date.parse('2026-12-20T00:00:00+07:00') },
    { key: 'streak7', label: '7 ngày liên tiếp', desc: 'Học 7 ngày liên tiếp', ring: '#0A84E0', earned: true, at: null },
    { key: 'streak14', label: '14 ngày liên tiếp', desc: 'Học 14 ngày liên tiếp', ring: '#0B4FA8', earned: false, at: null },
    { key: 'streak30', label: '30 ngày liên tiếp', desc: 'Học 30 ngày liên tiếp', ring: '#FFB52E', earned: false, at: null },
    { key: 'streak60', label: '60 ngày liên tiếp', desc: 'Học 60 ngày liên tiếp', ring: '#E4572E', earned: false, at: null },
    { key: 'streak100', label: '100 ngày liên tiếp', desc: 'Học 100 ngày liên tiếp', ring: '#8F4A0C', earned: false, at: null },
    { key: 'master50', label: 'Thuộc 50 câu sai', desc: 'Ôn thuộc 50 câu trong Sổ câu sai', ring: '#17734A', earned: false, at: null },
    { key: 'weekup', label: 'Tiến bộ theo tuần', desc: 'Điểm trung bình tuần này cao hơn tuần trước', ring: '#5A45A0', earned: false, at: null },
  ],
  prefs: { card: 3, acc: 'bubbles', sound: false, remind: true },
  ...over,
});

test('trang chuỗi: thống kê, lịch tháng tô màu theo số việc, huy hiệu, lựa chọn', () => {
  const h = streakPageHtml(pageData());
  assert.ok(h.includes('>7<') && h.includes('ngày liên tiếp'), 'số chuỗi hiện tại');
  assert.ok(h.includes('Kỷ lục: 13 ngày') && h.includes('Tổng 15 ngày học'), 'chuỗi dài nhất + tổng ngày học');
  assert.ok(h.includes('Tháng 12/2026'), 'tiêu đề tháng');
  assert.ok(h.includes('thang=2026-11'), 'nút tháng trước');
  assert.ok(h.includes('aria-disabled="true"'), 'tháng hiện tại thì không sang tháng sau');
  assert.ok(h.includes('stk-mc lv3') && h.includes('3 việc'), 'ngày làm 3 việc tô đậm nhất');
  assert.ok(h.includes('st-today'), 'ô hôm nay có viền riêng');
  assert.ok(h.includes('st-rest') && h.includes('st-missed'), 'ngày nghỉ và ngày bỏ lỡ có trạng thái riêng');
  assert.ok((h.match(/stk-badge earned/g) || []).length === 2, '2 huy hiệu đã đạt');
  assert.ok((h.match(/stk-badge locked/g) || []).length === 6, '6 huy hiệu chưa đạt, màu xám + ghi điều kiện');
  assert.ok(h.includes('Học 14 ngày liên tiếp'), 'huy hiệu chưa đạt ghi điều kiện');
  assert.ok(h.includes('Màu thẻ') && h.includes('Phụ kiện cá heo'), 'có mục đổi màu + phụ kiện');
  assert.ok(h.includes('data-tier="3"') && h.includes('stk-swatch sel'), 'màu thẻ đã chọn là mức 3');
  assert.ok(h.includes('Bong bóng') && h.includes('data-acc="bubbles"'), 'phụ kiện đã chọn là bong bóng');
  assert.ok(h.includes('Sao thiên hà · cần 100 ngày'), 'phụ kiện chưa mở ghi rõ điều kiện');
  assert.ok(h.includes('Âm thanh ăn mừng: Tắt') && h.includes('Nhắc giữ chuỗi: Bật'), 'nút bật/tắt âm thanh + nhắc');
  assert.ok(!/trường|lớp/i.test(h), 'trang chuỗi không có trường, lớp');
  // Thẻ chuỗi: tiêu đề nối sang trang chuỗi; màu + phụ kiện đã chọn được áp dụng.
  const c = streakCardHtml(summary({ current: 7, prefs: { card: 5, acc: 'crown' } }));
  assert.ok(c.includes('href="#/chuoi"'), 'tiêu đề thẻ nối sang trang chuỗi');
  assert.ok(c.includes('stk-t5'), 'màu thẻ đã chọn (mức 5) áp lên thẻ');
  assert.ok(c.includes('fill="#FBBF24"'), 'phụ kiện vương miện vẽ trên cá heo của thẻ');
  assert.ok(c.includes('Bứt phá'), 'tên mức vẫn là mức thật (7 ngày), không đổi theo màu thẻ');
});

/* ---------- Máy chủ: streakPage + setPrefs (màu thẻ, phụ kiện, nhắc) ---------- */
const PORT3 = 4500 + Math.floor(Math.random() * 90), B3 = `http://localhost:${PORT3}`, dir3 = mkdtempSync(join(tmpdir(), 'edumax-streak-page-'));
process.env.DATA_DIR = dir3;
const client3 = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B3}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
const vnD = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const addD = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10); };

test('máy chủ: streakPage — lịch tháng đếm đúng số việc, huy hiệu, setPrefs chỉ chấp nhận cái đã mở', async () => {
  const srv3 = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT: PORT3, DATA_DIR: dir3, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv3.stdout.on('data', d => /đang chạy/.test(d) && r()));
  const db3 = new DatabaseSync(join(dir3, 'edumax.db')); db3.exec('PRAGMA busy_timeout=5000');
  try {
    const admin3 = client3();
    await admin3('login', { username: 'admin', pass: P }); await admin3('changePassword', { old: P, pass: P + '1' });
    const { pass: tp } = await admin3('createUser', { username: 'gv.p', name: 'GV P', role: 'teacher' });
    const A3 = client3(); await A3('login', { username: 'gv.p', pass: tp }); await A3('changePassword', { old: tp, pass: P });
    const cls = (await A3('saveClass', { name: '12P1', grade: 12 })).id;
    const code = (await A3('classDetail', { id: cls })).code;
    const s = client3();
    await s('register', { username: 'hs.page', name: 'HS Page', pass: P, code }); await s('login', { username: 'hs.page', pass: P });
    const uid = (await s('me')).id;
    await A3('approveMember', { class_id: cls, user_id: uid, ok: true });
    const today = vnD(), dayA = addD(today, -2), dayB = addD(today, -1);
    // Ngày A: ôn 3 câu sai đến hạn (3 câu, hạn = ngày A) → đếm 3 việc.
    for (let i = 1; i <= 3; i++) {
      db3.prepare(`INSERT INTO mistakes(id,user_id,qid,question,answer,subject_id,source,stage,due,mastered) VALUES(?,?,?,?,?,?,?,?,?,0)`).run('m' + i, uid, 'q' + i, 'Câu ' + i, 'A', null, 'test', 0, dayA);
      db3.prepare(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,1)`).run('r' + i, 'm' + i, uid, dayA, Date.parse(dayA + 'T10:00:00+07:00'));
    }
    // Ngày B: một bài Phòng code đã giải (ghi thẳng sổ ngày học) → đếm 1 việc.
    db3.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, dayB, 'code', Date.now());
    // Ngày C (hôm nay): nộp thật 1 bài (1 câu trắc nghiệm, trả lời đủ) → đếm 1 việc.
    const sid = (await A3('subjects')).find(x => x.name === 'Tin học').id;
    const ex = await A3('saveExam', { title: 'Đề trang chuỗi', subject_id: sid, grade: 12, duration: 30, questions: [{ type: 'mc', text: '1 + 1 bằng mấy?', options: ['1', '2', '3', '4'], answer: 1 }], groups: { mc: 10 }, status: 'ready' });
    await A3('shareExam', { id: ex.id, kind: 'Luyện bài', scope: 'student', topic: 'Số học' });
    await admin3('reviewExam', { id: ex.id, ok: true });
    const con = (await A3('createContest', { title: 'KT trang', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
    const info = await s('contestInfo', { code: (await A3('monitor', { id: con })).code });
    const a = await s('startAttempt', { set_id: info.sets[0].id, agree: true });
    const w = await s('attempt', { id: a.id });
    await s('saveAttempt', { id: a.id, changes: w.questions.map(q => ({ id: q.id, t: 100, v: 1 })) });
    await s('submitAttempt', { id: a.id });
    // Trang chuỗi: chuỗi 3 ngày liên tiếp, lịch tháng đếm đúng.
    const p = await s('streakPage');
    assert.equal(p.current, 3); assert.equal(p.longest, 3); assert.equal(p.total, 3);
    const byDay = new Map(p.month.days.map(x => [x.day, x]));
    assert.equal(byDay.get(dayA).count, 3); assert.equal(byDay.get(dayA).status, 'studied');
    assert.equal(byDay.get(dayB).count, 1); assert.equal(byDay.get(dayB).status, 'studied');
    assert.equal(byDay.get(today).count, 1); assert.equal(byDay.get(today).status, 'studied');
    assert.equal(p.badgesAll.length, 8, 'đủ 8 huy hiệu');
    assert.equal(p.badgesAll.find(b => b.key === 'streak3').earned, true, 'đạt huy hiệu 3 ngày');
    assert.equal(p.badgesAll.find(b => b.key === 'streak7').earned, false, 'chưa đạt huy hiệu 7 ngày');
    assert.deepEqual(p.prefs, { card: null, acc: null, pace: 2, sound: false, remind: true }, 'lựa chọn mặc định');
    const hp = streakPageHtml(p);
    assert.ok(hp.includes(`Tháng ${+today.slice(5, 7)}/${today.slice(0, 4)}`), 'trang vẽ được từ dữ liệu thật của máy chủ');
    assert.ok(!/trường|lớp/i.test(hp), 'trang thật không có trường, lớp');
    // setPrefs: màu mức 5 khi chuỗi dài nhất mới 3 → bị bỏ qua (giữ null).
    await s('setPrefs', { streakCard: 5 });
    assert.equal((await s('streakPage')).prefs.card, null, 'màu chưa mở thì giữ lựa chọn cũ');
    await s('setPrefs', { streakCard: 2, streakAcc: 'crown' });
    const p2 = await s('streakPage');
    assert.equal(p2.prefs.card, 2, 'màu mức 2 đã mở thì lưu được');
    assert.equal(p2.prefs.acc, null, 'phụ kiện vương miện cần 30 ngày nên chưa lưu được');
    // Gieo thêm ngày để chuỗi dài nhất thành 30 → vương miện mở, sao chưa mở.
    for (let i = 3; i < 30; i++) db3.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, addD(today, -i), 'attempt', Date.now());
    await s('setPrefs', { streakCard: 5, streakAcc: 'crown' });
    const p3 = await s('streakPage');
    assert.equal(p3.prefs.card, 5, 'chuỗi dài nhất 30 thì màu mức 5 lưu được');
    assert.equal(p3.prefs.acc, 'crown', 'chuỗi dài nhất 30 thì vương miện lưu được');
    await s('setPrefs', { streakAcc: 'stars' });
    assert.equal((await s('streakPage')).prefs.acc, 'crown', 'sao cần 100 ngày nên giữ vương miện');
    await s('setPrefs', { streakCard: null, streakAcc: null, streakRemind: false });
    assert.deepEqual((await s('streakPage')).prefs, { card: null, acc: null, pace: 2, sound: false, remind: false }, 'xóa lựa chọn + tắt nhắc đều lưu được');
    // Tháng khác + tháng sai định dạng.
    const pm = await s('streakPage', { month: '2026-11' });
    assert.equal(pm.month.ym, '2026-11'); assert.equal(pm.month.days.length, 30, 'tháng 11 có 30 ngày');
    const pb = await s('streakPage', { month: 'khong-phai-thang' });
    assert.equal(pb.month.ym, today.slice(0, 7), 'tháng sai thì về tháng hiện tại');
  } finally { db3?.close(); srv3?.kill(); rmSync(dir3, { recursive: true, force: true }); }
});

/* ---------- Giữ chuỗi lành mạnh (phần 5): khiên, nhắc, đi ngủ ---------- */
test('thẻ chuỗi: dòng khiên + sau 22:00 chưa học thì nhắc đi ngủ thay nút giữ chuỗi', () => {
  const c = streakCardHtml(summary({ current: 7, studied: false, hour: 21, shields: 2, next: { href: '#/luyen-de', text: 'Làm 1 bài luyện' } }));
  assert.ok(c.includes('Khiên bảo vệ: <b>2</b>'), 'hiện số khiên đang giữ');
  assert.ok(c.includes('Học 5 phút để giữ chuỗi'), '21:00 vẫn có nút giữ chuỗi');
  const late = streakCardHtml(summary({ current: 7, studied: false, hour: 22, shields: 1, next: { href: '#/luyen-de', text: 'Làm 1 bài luyện' } }));
  assert.ok(late.includes('Đi ngủ thôi, mai học tiếp nhé'), 'sau 22:00 hiện câu đi ngủ');
  assert.ok(!late.includes('Học 5 phút để giữ chuỗi'), 'sau 22:00 không còn nút giữ chuỗi');
  assert.ok(late.includes('Khiên bảo vệ: <b>1</b>'), 'dòng khiên vẫn hiện khi đi ngủ');
  const done = streakCardHtml(summary({ current: 7, studied: true, hour: 23, shields: 0 }));
  assert.ok(done.includes('Hôm nay xong rồi, giỏi lắm!'), 'học xong thì không nhắc đi ngủ dù đã khuya');
  assert.ok(done.includes('Khiên bảo vệ: <b>0</b>'), 'hết khiên thì hiện 0');
  const old = streakCardHtml(summary({ current: 7, studied: false, hour: 21 }));
  assert.ok(!old.includes('Khiên bảo vệ'), 'dữ liệu cũ không có shields thì không hiện dòng khiên');
  const p = streakPageHtml(pageData({ current: 7, shields: 2 }));
  assert.ok(p.includes('Khiên bảo vệ: <b>2</b>'), 'trang chuỗi hiện số khiên');
});

/* ---------- Máy chủ: khiên + quét nhắc (phần 5, gọi trực tiếp module) ---------- */
// Import động SAU khi đặt DATA_DIR riêng: db.mjs mở CSDL lúc import.
const dir5 = mkdtempSync(join(tmpdir(), 'edumax-streak-p5-'));
process.env.DATA_DIR = dir5;
let streak5 = null;
const loadStreak5 = async () => streak5 || (streak5 = await import('../server/streak.mjs'));

test('khiên bảo vệ: tuần này + tuần trước, ngày nghỉ lớp không tốn khiên', async () => {
  const { shieldCount, vnDay: vn5, addDays: add5, weekMonday: mon5 } = await loadStreak5();
  /* Dùng thứ Sáu của tuần này làm "hôm nay" giả (shieldCount thuần túy,
     nhận today làm tham số) để test không phụ thuộc hôm nay là thứ mấy:
     bản cũ xóa thứ Tư tuần này — vào thứ Hai/Ba ngày đó còn ở tương lai
     nên khiên không bị tính là đã dùng, test đỏ oan vào đầu tuần. */
  const mon = mon5(vn5()), today = add5(mon, 4), prev = mon5(add5(today, -7));
  const range = (a, b) => { const s = new Set(); for (let d = a; d <= b; d = add5(d, 1)) s.add(d); return s; };
  const allPast = range(prev, add5(today, -1));
  assert.equal(shieldCount(allPast, new Set(), today), 2, 'không lỡ ngày nào trong 2 tuần → giữ 2 khiên');
  const missThis = new Set(allPast); missThis.delete(add5(mon, 2));
  assert.equal(shieldCount(missThis, new Set(), today), 1, 'lỡ 1 ngày tuần này → còn khiên tuần trước');
  const missPrev = new Set(allPast); missPrev.delete(add5(prev, 2));
  assert.equal(shieldCount(missPrev, new Set(), today), 1, 'lỡ 1 ngày tuần trước → còn khiên tuần này');
  const missBoth = new Set(allPast); missBoth.delete(add5(mon, 2)); missBoth.delete(add5(prev, 2));
  assert.equal(shieldCount(missBoth, new Set(), today), 0, 'lỡ cả hai tuần → hết khiên');
  const brk = new Set([add5(mon, 2)]);
  assert.equal(shieldCount(missThis, brk, today), 2, 'ngày lỡ là ngày nghỉ lớp thì không tốn khiên');
  const onlyThisWeek = range(mon, add5(today, -1));
  assert.equal(shieldCount(onlyThisWeek, new Set(), today), 1, 'chỉ học tuần này (tuần trước chưa học) → 1 khiên');
  assert.equal(shieldCount(new Set(), new Set(), today), 0, 'chưa học ngày nào → 0 khiên');
});

test('nhắc giữ chuỗi: đúng khung giờ, một lần mỗi ngày, tôn trọng tắt nhắc, đã học thì không nhắc, đứt chuỗi thì không nhắc', async () => {
  const { sweepStreakReminders, vnDay: vn5, addDays: add5 } = await loadStreak5();
  const db5 = new DatabaseSync(join(dir5, 'edumax.db')); db5.exec('PRAGMA busy_timeout=5000');
  const today = vn5();
  const at = hm => Date.parse(today + 'T' + hm + ':00+07:00');
  const mkUser = (id, name, prefs) => db5.prepare(`INSERT INTO users(id,username,name,role,pass,prefs,created) VALUES(?,?,?,?,?,?,?)`).run(id, 'u.' + id, name, 'student', 'x', JSON.stringify(prefs || {}), Date.now());
  const seedDays = (id, from, to) => { for (let d = from; d <= to; d = add5(d, 1)) db5.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(id, d, 'attempt', Date.now()); };
  try {
    // A: chuỗi 7 ngày tới hôm qua, chưa học hôm nay, nhắc đang bật → được nhắc 1 lần.
    mkUser('sA', 'HS A'); seedDays('sA', add5(today, -7), add5(today, -1));
    // B: như A nhưng đã tắt nhắc → không nhắc.
    mkUser('sB', 'HS B', { streakRemind: false }); seedDays('sB', add5(today, -7), add5(today, -1));
    // C: đã học hôm nay (có dòng streak_days hôm nay) → không nhắc.
    mkUser('sC', 'HS C'); seedDays('sC', add5(today, -7), today);
    // D: chuỗi đã đứt từ lâu (chỉ còn ngày cũ) → không nhắc.
    mkUser('sD', 'HS D'); seedDays('sD', add5(today, -20), add5(today, -14));
    // E: chưa có ngày học nào → không phải ứng viên, không nhắc.
    mkUser('sE', 'HS E');
    // F: chuỗi 3 ngày, hôm nay đã nộp bài (có attempts) nhưng chưa vào sổ ngày học → không nhắc.
    mkUser('sF', 'HS F'); seedDays('sF', add5(today, -3), add5(today, -1));
    mkUser('gv5', 'GV 5'); db5.prepare(`UPDATE users SET role='teacher' WHERE id='gv5'`).run();
    db5.prepare(`INSERT INTO classes(id,teacher_id,name,code,created) VALUES(?,?,?,?,?)`).run('cl5', 'gv5', '12P5', 'P5COD', Date.now());
    db5.prepare(`INSERT INTO contests(id,owner,title,class_id,code,created) VALUES(?,?,?,?,?,?)`).run('co5', 'gv5', 'KT 5', 'cl5', 'KT5', Date.now());
    db5.prepare(`INSERT INTO sets(id,contest_id,title,content,answers,groups) VALUES(?,?,?,?,?,?)`).run('se5', 'co5', 'Bộ 5', '[]', '{}', '{}');
    db5.prepare(`INSERT INTO attempts(id,set_id,user_id,kind,started,submitted,saved,ord) VALUES(?,?,?,?,?,?,?,?)`).run('at5', 'se5', 'sF', 'contest', at('14:00'), at('15:00'), '{}', '{"q":[]}');
    // G: chuỗi 3 ngày, hôm nay đã ôn câu sai (có mistake_reviews) → không nhắc.
    mkUser('sG', 'HS G'); seedDays('sG', add5(today, -3), add5(today, -1));
    db5.prepare(`INSERT INTO mistakes(id,user_id,qid,question,answer,subject_id,source,stage,due,mastered) VALUES(?,?,?,?,?,?,?,?,?,0)`).run('gm1', 'sG', 'q1', 'Câu 1', 'A', null, 'test', 0, add5(today, -1));
    db5.prepare(`INSERT INTO mistake_reviews(id,mistake_id,user_id,due,at,ok) VALUES(?,?,?,?,?,1)`).run('gr1', 'gm1', 'sG', add5(today, -1), at('10:00'));
    assert.deepEqual(sweepStreakReminders(at('18:59')), { sent: 0, checked: 0, window: false }, 'trước 19:00 không quét');
    const r1 = sweepStreakReminders(at('19:15'));
    assert.equal(r1.window, true); assert.equal(r1.checked, 6, 'ứng viên là 6 em có ngày học (E chưa có ngày nào nên loại)');
    assert.equal(r1.sent, 1, 'chỉ 1 em được nhắc');
    const notes = db5.prepare(`SELECT user_id, kind, title, body, ref FROM notices WHERE kind='streak'`).all();
    assert.equal(notes.length, 1, 'chỉ tạo đúng 1 thông báo');
    assert.equal(notes[0].user_id, 'sA', 'chỉ em A được nhắc');
    assert.equal(notes[0].ref, 'streak-remind:' + today, 'ref theo ngày để chống trùng');
    assert.equal(notes[0].title, 'Giữ chuỗi học tập');
    assert.ok(notes[0].body.includes('5 phút'), 'lời nhắc nhẹ nhàng, gợi ý học 5 phút');
    assert.ok(!/mất|đứt|hết hạn|nguy/i.test(notes[0].body), 'không dọa mất chuỗi, không đếm ngược');
    const r2 = sweepStreakReminders(at('19:20'));
    assert.equal(r2.sent, 0, 'quét lại trong ngày không gửi trùng');
    assert.equal(db5.prepare(`SELECT count(*) n FROM notices WHERE kind='streak'`).get().n, 1, 'vẫn chỉ 1 thông báo');
    assert.deepEqual(sweepStreakReminders(at('20:45')), { sent: 0, checked: 0, window: false }, 'sau 20:30 không quét');
    for (const id of ['sB', 'sC', 'sD', 'sE', 'sF', 'sG'])
      assert.equal(db5.prepare(`SELECT count(*) n FROM notices WHERE user_id=?`).get(id).n, 0, id + ' không bị nhắc');
  } finally { db5.close(); rmSync(dir5, { recursive: true, force: true }); }
});

/* ---------- Máy chủ: action streak trả hour + shields ---------- */
const PORT5 = 4800 + Math.floor(Math.random() * 90), B5 = `http://localhost:${PORT5}`, dir5b = mkdtempSync(join(tmpdir(), 'edumax-streak-p5b-'));
const client5 = () => { let c = ''; const f = async (n, d = {}) => { const r = await fetch(`${B5}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c }, body: JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); if (!r.ok) throw new Error(`${n}: ${j.error}`); return j; }; return f; };
test('máy chủ: action streak trả hour + shields', async () => {
  const srv5 = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT: PORT5, DATA_DIR: dir5b, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv5.stdout.on('data', d => /đang chạy/.test(d) && r()));
  const db5b = new DatabaseSync(join(dir5b, 'edumax.db')); db5b.exec('PRAGMA busy_timeout=5000');
  try {
    const admin5 = client5();
    await admin5('login', { username: 'admin', pass: P }); await admin5('changePassword', { old: P, pass: P + '1' });
    const { pass: tp } = await admin5('createUser', { username: 'gv.p5', name: 'GV P5', role: 'teacher' });
    const A5 = client5(); await A5('login', { username: 'gv.p5', pass: tp }); await A5('changePassword', { old: tp, pass: P });
    const cls = (await A5('saveClass', { name: '12P5', grade: 12 })).id;
    const code = (await A5('classDetail', { id: cls })).code;
    const s = client5();
    await s('register', { username: 'hs.p5', name: 'HS P5', pass: P, code }); await s('login', { username: 'hs.p5', pass: P });
    const uid = (await s('me')).id;
    await A5('approveMember', { class_id: cls, user_id: uid, ok: true });
    const today = vnD();
    // 7 ngày liên tiếp tới hôm qua. Tuần trước luôn có ngày lỡ (chỉ 7 ngày
    // gần nhất được học) nên khiên tuần trước đã dùng; tuần này chưa lỡ ngày
    // nào → còn 1 khiên — TRỪ thứ Hai: 7 ngày đó phủ đúng cả tuần trước nên
    // tuần trước còn nguyên khiên, tuần này chưa có ngày đã qua → giữ 2.
    for (let i = 1; i <= 7; i++) db5b.prepare(`INSERT OR IGNORE INTO streak_days(user_id,day,source,at) VALUES(?,?,?,?)`).run(uid, addD(today, -i), 'attempt', Date.now());
    const dow = (new Date(Date.parse(today + 'T00:00:00Z')).getUTCDay() + 6) % 7; // 0 = thứ Hai
    const expectedShields = dow === 0 ? 2 : 1;
    const st = await s('streak');
    assert.equal(st.current, 7, 'chuỗi 7 ngày');
    assert.equal(typeof st.hour, 'number', 'trả giờ VN hiện tại');
    assert.ok(st.hour >= 0 && st.hour <= 23, 'giờ trong 0–23');
    assert.equal(st.shields, expectedShields, `7 ngày liên tiếp → ${expectedShields} khiên (${dow === 0 ? 'thứ Hai' : 'không phải thứ Hai'})`);
    const pg = await s('streakPage');
    assert.equal(pg.shields, expectedShields, 'trang chuỗi cũng có shields');
    assert.equal(typeof pg.hour, 'number', 'trang chuỗi cũng có hour');
  } finally { db5b?.close(); srv5?.kill(); rmSync(dir5b, { recursive: true, force: true }); }
});
