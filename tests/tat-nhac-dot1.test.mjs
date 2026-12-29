// Mục 7 (28/12) — tắt nhạc nền khi làm bài tự luận và khi trong trận đấu trường.
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Quyết định của Chloe (08:48 ngày 28/12): đang làm bài tự luận và đang trong
// trận đấu trường thì nhạc nền dừng + nút nhạc ẩn (giống phòng thi); phòng chờ
// và trang kết quả vẫn dùng được nhạc; hết trận/làm xong không tự phát lại.
// Âm thanh riêng của đấu trường giữ nguyên, có nút tắt riêng, độc lập với nhạc nền.
//
// Cách sửa:
//  - public/js/music.js: chế độ im lặng (quietMode) — nhận biết bằng route +
//    dấu hiệu DOM của chính trang đó, không gọi thêm API: tự luận đang làm =
//    #/tu-luan/<id> + có ô làm bài (.essaybox); trận đang đấu = #/dau-truong +
//    có màn hình trận (.arena-score, chỉ drawMatch vẽ). Phòng chờ/kết quả
//    không có .arena-score nên nhạc vẫn dùng được; trang xem điểm/bài đã nộp
//    và trang giáo viên không có .essaybox nên nhạc vẫn dùng được.
//  - public/js/arena.js: LƯU Ý — trước mục này đấu trường KHÔNG có âm thanh
//    riêng nào (grep toàn bộ public/js: không có Audio/beep nào trong
//    arena.js; tiếng duy nhất gần đó là tiếng ăn mừng chuỗi trong
//    streak-ui.js, chỉ dùng ở phòng thi). Để nút tắt có thứ để tắt, mục này
//    thêm kênh âm thanh tối thiểu bằng WebAudio (tiếng hiện đáp án
//    đúng/sai/một phần + tiếng kết quả thắng/hòa/thua), mặc định bật, nút
//    tắt riêng ở phòng chờ/trận/kết quả, lưu localStorage 'edumax-arena-sound'.
//    Kênh này độc lập với nhạc nền (<audio> trong music.js).
//  - public/i18n/frag.arena.js: khóa arena.sound_on / arena.sound_off (VI+EN).
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const PORT = 4850 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-tatnhac-')); let srv, db;
process.env.DATA_DIR = dir;
const mkClient = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = mkClient(), A = mkClient(), s1 = mkClient();
const Q = [...Array.from({ length: 25 }, (_, i) => ({ type: 'mc', id: 'q-mc-' + i, text: 'Câu MC ' + (i + 1) + ': 2+' + i + ' bằng bao nhiêu?', options: ['A' + i, 'B' + i, 'C' + i, 'D' + i], answer: i % 4, explain: 'GIAI-THICH-' + i })),
  ...Array.from({ length: 4 }, (_, i) => ({ type: 'tf', id: 'q-tf-' + i, text: 'Câu Đúng/Sai ' + (i + 1), options: ['Ý a' + i, 'Ý b' + i, 'Ý c' + i, 'Ý d' + i], answer: [true, false, true, false], explain: 'GIAI-THICH-tf' + i }))];
let cls, sid, ex, essayId;
const up = async (c, kind, name, buf) => { const r = await fetch(`${B}/api/upload?kind=${kind}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c.cookie() }, body: buf }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('upload ' + r.status)); return j; };
const root = dirname(fileURLToPath(import.meta.url));
const readPub = p => readFileSync(join(root, '..', 'public', p), 'utf8');

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  const { DatabaseSync } = await import('node:sqlite');
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  const script = fileURLToPath(new URL('../scripts/make-sample-music.mjs', import.meta.url));
  execSync(`${process.execPath} ${script} ${join(dir, 'sample-test.mp3')}`);
  const sample = readFileSync(join(dir, 'sample-test.mp3'));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  const { pass } = await admin('createUser', { username: 'gv.tatnhac', name: 'GV Tắt Nhạc', role: 'teacher' });
  await A('login', { username: 'gv.tatnhac', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const b = await A('bulkStudents', { class_id: cls, rows: [['hs.tatnhac', 'HS Tắt Nhạc']], confirm: true });
  await s1('login', { username: 'hs.tatnhac', pass: b.rows[0].pass }); await s1('changePassword', { old: b.rows[0].pass, pass: P });
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề đấu trường tắt nhạc', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: { mc: 6, tf: 4 }, status: 'ready' });
  const f = await up(admin, 'music', 'sample-test.mp3', sample);
  await admin('musicSave', { file_id: f.id, title: 'Bài thử TatNhac', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' });
  essayId = (await A('saveEssay', { class_id: cls, title: 'Bài tự luận 7', questions: [{ text: 'Viết một đoạn.', max: 10, guide: '' }] })).id;
  await A('essayAction', { id: essayId, do: 'open' });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Mã nguồn ---------- */
test('music.js: chế độ im lặng cho tự luận đang làm + trận đấu trường', () => {
  const js = readPub('js/music.js');
  assert.ok(js.includes('inEssayDoing') && js.includes('tu-luan'), 'phải nhận biết route tự luận');
  assert.ok(js.includes("'.essaybox'"), 'chỉ tắt nhạc khi trang tự luận có ô làm bài (.essaybox) — trang xem điểm/giáo viên không tắt');
  assert.ok(js.includes('inArenaMatch') && js.includes("'.arena-score'"), 'chỉ tắt nhạc khi màn hình trận đang vẽ (.arena-score) — phòng chờ/kết quả không tắt');
  assert.ok(js.includes('function applyQuiet') || js.includes('applyQuiet('), 'phải có applyQuiet để vào/ra chế độ im lặng');
  assert.ok(/applyQuiet\(inEssayDoing\(\) \|\| inArenaMatch\(\)\)/.test(js), 'sync() phải áp dụng chế độ im lặng cho tự luận/trận');
  assert.ok(js.includes('fadeStop()'), 'vào chế độ im lặng phải dừng nhạc (fadeStop)');
  assert.ok(js.includes('if (panelOpen) togglePanel(false)'), 'vào chế độ im lặng phải đóng bảng nhạc đang mở');
  assert.ok(!/applyQuiet[\s\S]{0,300}playTrack/.test(js), 'ra khỏi chế độ im lặng không được tự phát lại (không gọi playTrack)');
  assert.ok(js.includes("btn.hidden = !logged || examHidden"), 'nút nhạc vẫn ẩn theo examHidden khi im lặng');
  assert.ok(js.includes("split('?')") || js.includes('split("?")'), 'nhận biết route phải bỏ phần query (?lang=en) giống app.js — không thì link ?lang=en không tắt nhạc');
});

test('arena.js: kênh âm thanh riêng + nút tắt riêng, độc lập với nhạc nền', async () => {
  const js = readPub('js/arena.js');
  assert.ok(js.includes('ARENA_SOUND_KEY') && js.includes('edumax-arena-sound'), 'phải lưu lựa chọn bật/tắt tiếng đấu trường riêng');
  assert.ok(js.includes('function playArenaCue') && js.includes('AudioContext'), 'tiếng đấu trường dùng WebAudio, không dùng thẻ <audio> của nhạc nền');
  assert.ok(js.includes("correct:") && js.includes("wrong:") && js.includes("win:") && js.includes("lose:"), 'phải có tiếng hiện đáp án (đúng/sai) và tiếng kết quả (thắng/thua)');
  assert.ok(js.includes("data-a=\"sound\"") || js.includes('data-a="sound"'), 'phải có nút tắt tiếng đấu trường (data-a=sound)');
  assert.ok((js.match(/arenaSoundBtn\(\)/g) || []).length >= 3, 'nút tắt tiếng phải có ở cả phòng chờ, màn hình trận và trang kết quả');
  assert.ok(js.includes('cuedReveal') && js.includes("st.phase === 'reveal'"), 'tiếng hiện đáp án chỉ phát khi chuyển sang pha hiện đáp án, mỗi câu một lần');
  assert.ok(js.includes('cuedResult'), 'tiếng kết quả chỉ phát một lần mỗi trận');
  assert.ok(!/\bfrom\s+['"]\.\/music\.js['"]/.test(js) && !js.includes('#musicBtn') && !js.includes('music-audio'), 'arena.js không được import/đụng tới nhạc nền (hai kênh độc lập)');
  assert.ok(js.includes('window.__edumaxArena'), 'phải có móc kiểm thử __edumaxArena để xác minh tiếng đã phát/tắt');
  const frag = await import('../public/i18n/frag.arena.js');
  assert.equal(frag.default.vi['arena.sound_on'], 'Tiếng đấu trường: Bật');
  assert.equal(frag.default.vi['arena.sound_off'], 'Tiếng đấu trường: Tắt');
  assert.equal(frag.default.en['arena.sound_on'], 'Arena sound: On');
  assert.equal(frag.default.en['arena.sound_off'], 'Arena sound: Off');
});

/* ---------- Trình duyệt ---------- */
const CHROME = existsSync(process.env.HOME + '/workspace/.tools/chrome-headless-shell-linux64/chrome-headless-shell')
  ? process.env.HOME + '/workspace/.tools/chrome-headless-shell-linux64/chrome-headless-shell'
  : process.env.HOME + '/workspace/.chrome-dl/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function openTab(cport, profile) {
  const chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--user-data-dir=' + profile, '--remote-debugging-port=' + cport, 'about:blank'], { stdio: 'ignore' });
  await sleep(1500);
  const targets = await (await fetch(`http://localhost:${cport}/json/list`)).json();
  const page = targets.find(x => x.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pending = new Map(); const errs = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || ''); };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evl = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
  const click = async (x, y) => { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); };
  return { chrome, ws, send, evl, click, errs };
}
const waitFor = async (evl, expr, ms = 10000, step = 400) => {
  const t0 = Date.now();
  for (;;) { if (await evl(expr)) return true; if (Date.now() - t0 > ms) return false; await sleep(step); }
};
const musicState = `(() => { const a = document.querySelector('audio'); const btn = document.querySelector('#musicBtn'); return { paused: a ? a.paused : null, hasSrc: !!a?.getAttribute('src'), btnVisible: btn ? !btn.hidden && btn.getBoundingClientRect().width > 0 : false, panelHidden: document.querySelector('#musicPanel')?.hidden ?? null }; })()`;
async function playMusic(evl, click) {
  await evl(`document.querySelector('#musicBtn')?.scrollIntoView({ block: 'nearest' }); 'ok'`);
  await sleep(400);
  const b = await evl(`(() => { const r = document.querySelector('#musicBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, vis: !document.querySelector('#musicBtn').hidden && r.width > 0 }; })()`);
  assert.ok(b.vis, 'nút nhạc phải thấy được để bấm mở bảng');
  await click(b.x, b.y); await sleep(1100);
  assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), false, 'bấm nút nhạc phải mở được bảng nhạc');
  const pb = await evl(`(() => { const p = document.querySelector('#musicPanel [data-m=play]'); if (!p) return null; const r = p.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  assert.ok(pb, 'bảng nhạc phải có nút phát');
  await click(pb.x, pb.y);
  assert.ok(await waitFor(evl, `(() => { const a = document.querySelector('audio'); return a && !a.paused; })()`, 8000), 'nhạc phải phát được sau khi bấm phát');
}
/** Đáp án đúng theo thứ tự hiển thị (đọc từ DB phía máy chủ — test được phép đọc). */
const correctDisplayed = (st, id) => {
  const keys = JSON.parse(db.prepare('SELECT answers_json FROM arena_matches WHERE id=?').get(id).answers_json);
  const ord = JSON.parse(db.prepare('SELECT ord FROM arena_players WHERE match_id=? AND user_id IS NOT NULL').get(id).ord);
  const q = st.question, perm = ord.o[q.id], key = keys[q.id];
  if (q.type === 'mc') return perm.indexOf(key.answer);
  return perm.map(orig => key.answer[orig]);
};
const forceQuestion = id => db.prepare('UPDATE arena_matches SET question_started_at=?, question_deadline=? WHERE id=?').run(Date.now() - 2000, Date.now() + 18000, id);

test('trình duyệt: vào làm bài tự luận thì nhạc dừng + nút nhạc ẩn; ra khỏi thì nút hiện lại, không tự phát', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-tatnhac-prof1-'));
  const cport = 9850 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    await playMusic(evl, click);
    await send('Page.navigate', { url: B + '/#/tu-luan/' + essayId }); await sleep(1500);
    assert.ok(await waitFor(evl, `(() => document.querySelector('.essaybox'))()`, 8000), 'trang tự luận phải vẽ ô làm bài');
    assert.ok(await waitFor(evl, `(() => { const s = (${musicState}); return s.paused === true && s.btnVisible === false; })()`, 8000), 'vào làm bài tự luận: nhạc phải dừng + nút nhạc phải ẩn');
    let st8 = await evl(musicState);
    assert.equal(st8.panelHidden, true, 'vào làm bài tự luận: bảng nhạc đang mở phải đóng');
    assert.equal(await evl(`document.documentElement.scrollWidth > innerWidth`), false, 'trang tự luận không kéo ngang 1440');
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(1500);
    assert.ok(await waitFor(evl, `(() => { const s = (${musicState}); return s.btnVisible === true && s.paused === true; })()`, 8000), 'ra khỏi bài tự luận: nút nhạc hiện lại, nhạc không tự phát lại');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: đấu trường — phòng chờ nghe được nhạc; vào trận nhạc dừng + nút ẩn; hết trận nhạc không tự phát; nút tắt tiếng đấu trường đúng kênh', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-tatnhac-prof2-'));
  const cport = 9900 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // Phòng chờ: nhạc dùng được; nút tắt tiếng đấu trường có và hoạt động, không chạm nhạc nền.
    await send('Page.navigate', { url: B + '/#/dau-truong' }); await sleep(3200);
    assert.ok(await waitFor(evl, `(() => document.querySelector('[data-a=sound]'))()`, 8000), 'phòng chờ phải có nút tắt tiếng đấu trường');
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'true', 'tiếng đấu trường mặc định bật');
    await playMusic(evl, click);
    await evl(`document.querySelector('[data-a=sound]')?.click(); 'ok'`); await sleep(600);
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'false', 'bấm nút tắt tiếng đấu trường phải tắt (aria-pressed=false)');
    assert.equal(await evl(`localStorage.getItem('edumax-arena-sound')`), '0', 'lựa chọn tắt tiếng đấu trường phải được lưu');
    let st8 = await evl(musicState);
    assert.equal(st8.paused, false, 'tắt tiếng đấu trường không được tắt nhạc nền');
    await evl(`document.querySelector('[data-a=sound]')?.click(); 'ok'`); await sleep(600);
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'true', 'bấm lại phải bật lại tiếng đấu trường');
    assert.equal(await evl(`localStorage.getItem('edumax-arena-sound')`), '1', 'lựa chọn bật lại phải được lưu');
    // Vào trận: nhạc nền dừng + nút nhạc ẩn.
    const { match_id: mid } = await s1('arenaBotStart', { level: 1, subject_id: sid, grade: 10, qcount: 5 });
    forceQuestion(mid);
    await evl(`sessionStorage.setItem('arena-match', '${mid}'); 'ok'`);
    // Đang ở #/dau-truong rồi nên điều hướng tới đúng URL cũ sẽ không tải
    // lại trang: đi sang trang khác rồi quay lại để arena() đọc sessionStorage.
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(1200);
    await send('Page.navigate', { url: B + '/#/dau-truong' }); await sleep(1500);
    assert.ok(await waitFor(evl, `(() => document.querySelector('.arena-score'))()`, 8000), 'phải vào được màn hình trận');
    assert.ok(await waitFor(evl, `(() => { const s = (${musicState}); return s.paused === true && s.btnVisible === false; })()`, 8000), 'đang trong trận: nhạc nền phải dừng + nút nhạc phải ẩn');
    assert.ok(await waitFor(evl, `(() => document.querySelector('#arenaTimer'))()`, 10000), 'trận phải tới pha hỏi câu');
    // Câu 1: trả lời đúng → hiện đáp án → tiếng đấu trường (đúng) phải phát.
    let st = await s1('arenaBotState', { match_id: mid });
    const a1 = await s1('arenaBotAnswer', { match_id: mid, value: correctDisplayed(st, mid) });
    assert.equal(a1.pct, 100, 'câu 1 trả lời đúng phải được 100%');
    db.prepare('UPDATE arena_matches SET question_deadline=? WHERE id=?').run(Date.now() - 1000, mid);
    assert.ok(await waitFor(evl, `(() => document.querySelector('.arena-result, .ex'))()`, 9000), 'hết giờ câu 1 phải hiện đáp án');
    assert.equal(await evl(`window.__edumaxArena?.lastCue`), 'correct', 'tiếng hiện đáp án đúng phải phát khi tiếng đấu trường đang bật');
    // Tắt tiếng đấu trường giữa trận rồi đấu tiếp: các tiếng sau không được phát.
    await evl(`document.querySelector('[data-a=sound]')?.click(); 'ok'`); await sleep(500);
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'false', 'nút tắt tiếng trong trận phải tắt được');
    for (let q = 2; q <= 5; q++) {
      db.prepare('UPDATE arena_matches SET reveal_until=? WHERE id=?').run(Date.now() - 1000, mid);
      assert.ok(await waitFor(evl, `(() => document.querySelector('#arenaTimer') && !document.querySelector('.ex'))()`, 9000), 'phải sang câu ' + q);
      st = await s1('arenaBotState', { match_id: mid });
      if (st.phase !== 'question') break;
      const a = await s1('arenaBotAnswer', { match_id: mid, value: correctDisplayed(st, mid) });
      assert.equal(a.pct, 100, 'câu ' + q + ' trả lời đúng phải được 100%');
      db.prepare('UPDATE arena_matches SET question_deadline=? WHERE id=?').run(Date.now() - 1000, mid);
      assert.ok(await waitFor(evl, `(() => document.querySelector('.arena-result, .ex'))()`, 9000), 'hết giờ câu ' + q + ' phải hiện đáp án');
      assert.equal(await evl(`window.__edumaxArena?.lastCue`), 'correct', 'đã tắt tiếng đấu trường thì hiện đáp án câu ' + q + ' không được phát tiếng mới');
    }
    // Hết trận: trang kết quả — nhạc nền dùng được trở lại (nút hiện), không tự phát.
    // (sync() chạy mỗi 2 giây nên chờ nút hiện lại thay vì assert ngay.)
    assert.ok(await waitFor(evl, `(() => document.querySelector('.arena-result'))()`, 12000), 'hết trận phải tới trang kết quả');
    assert.ok(await waitFor(evl, `(() => { const s = (${musicState}); return s.btnVisible === true && s.paused === true; })()`, 8000), 'trang kết quả: nút nhạc phải hiện lại (nhạc dùng được), nhạc không tự phát lại');
    assert.ok(await evl(`(() => !!document.querySelector('.arena-result [data-a=sound], [data-a=sound]'))()`), 'trang kết quả phải có nút tắt tiếng đấu trường');
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'false', 'lựa chọn tắt tiếng giữ nguyên sang trang kết quả');
    await evl(`document.querySelector('[data-a=sound]')?.click(); 'ok'`); await sleep(500);
    assert.equal(await evl(`document.querySelector('[data-a=sound]')?.getAttribute('aria-pressed')`), 'true', 'trang kết quả bật lại được tiếng đấu trường');
    st8 = await evl(musicState);
    assert.equal(st8.paused, true, 'bật lại tiếng đấu trường không được tự phát nhạc nền');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});
