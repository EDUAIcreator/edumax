// Đợt 1 lỗi 7 — nút nhạc đè nút "Lưu để giao bài".
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Gốc lỗi (tái hiện trên render 444d1519): nút nhạc là nút tròn fixed góc
// dưới phải (#musicFab, right:20 bottom:20) nên khi thanh nút dính đáy
// .bar của màn hình soạn đề dính sát đáy viewport, nó đè 7×34 = 238 px²
// lên mép phải nút "Lưu để giao bài" (1440×900, chưa cuộn); bảng nhạc mở
// ra che kín nút (11.676 px²). Trên điện thoại (390 px) thanh .bar còn bị
// thanh dưới cố định đè mất khi chưa cuộn. Ngoài ra module nhạc bị nạp
// 2 lần (index.html nạp /js/music.js?v=… còn teacher.js import ./music.js
// không ?v=…) nên DOM có 2 nút nhạc, 2 thanh mini, 2 bảng, 2 thẻ <audio>.
// Cách sửa: MỘT nút nhạc duy nhất (#musicBtn) nằm trong thanh chrome
// (desktop: cạnh chuông trong sidebar; điện thoại: cạnh chuông trên thanh
// trên), bỏ thanh mini, chặn nạp trùng bằng cờ window, và .bar trên điện
// thoại dính cao lên trên thanh dưới.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const PORT = 4500 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-nhac-dot1-')); let srv, db;
process.env.DATA_DIR = dir;
const mkClient = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = mkClient(), A = mkClient(), s1 = mkClient();
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'X' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'X' }, { type: 'short', text: 'n', answer: '3,14', explain: 'X' }];
let cls, ex, conExam, conPractice, attExam, attPractice;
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
  const { pass } = await admin('createUser', { username: 'gv.nhac7', name: 'GV Nhạc 7', role: 'teacher' });
  await A('login', { username: 'gv.nhac7', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const b = await A('bulkStudents', { class_id: cls, rows: [['hs.nhac7', 'HS Nhạc Bảy']], confirm: true });
  await s1('login', { username: 'hs.nhac7', pass: b.rows[0].pass }); await s1('changePassword', { old: b.rows[0].pass, pass: P });
  const sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề nhạc 7', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: { mc: 6, tf: 3, short: 1 }, status: 'ready' });
  const f = await up(admin, 'music', 'sample-test.mp3', sample);
  await admin('musicSave', { file_id: f.id, title: 'Bài thử Dot1-7', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' });
  conExam = (await A('createContest', { title: 'KT nhạc 7', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after' })).id;
  conPractice = (await A('createContest', { title: 'Luyện nhạc 7', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after', config: { mode: 'practice' } })).id;
  const start = async (c, contestId) => { const m = await A('monitor', { id: contestId }), i = await c('contestInfo', { code: m.code }); return (await c('startAttempt', { set_id: i.sets[0].id, agree: true })).id; };
  attExam = await start(s1, conExam); attPractice = await start(s1, conPractice);
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Mã nguồn: không còn nút nổi, không còn thanh mini, có chặn nạp trùng ---------- */
test('music.js: không còn #musicFab/#musicMini, chỉ một #musicBtn + cờ chặn nạp trùng', () => {
  const js = readPub('js/music.js');
  assert.ok(!js.includes('musicFab') && !js.includes('musicMini'), 'không còn tham chiếu nút nổi/thanh mini cũ');
  assert.ok(js.includes("btn.id = 'musicBtn'"), 'phải có đúng một nút #musicBtn');
  assert.ok(js.includes('__edumaxMusicClaimed'), 'phải có cờ window chặn module nạp 2 lần');
  assert.ok(js.includes('placeBtn'), 'phải có placeBtn dời nút vào thanh chrome');
});
test('style.css: không còn luật .music-fab/.music-mini; mobile.css: .bar dính trên thanh dưới', () => {
  const css = readPub('style.css'), mob = readPub('mobile.css');
  assert.ok(!css.includes('.music-fab') && !css.includes('.music-mini'), 'CSS không còn nút nổi/thanh mini');
  assert.ok(css.includes('.music-btn'), 'phải có luật .music-btn');
  assert.match(mob, /\.bar\s*\{\s*bottom:\s*calc\(64px/, '.bar trên điện thoại phải dính cao lên trên thanh dưới');
});

/* ---------- Máy chủ: trạng thái thi (giữ nguyên hành vi cũ) ---------- */
test('musicExamState: lượt thi chế độ exam, lượt luyện chế độ practice, lượt lạ không phải thi', async () => {
  const e = await s1('musicExamState', { attempt_id: attExam });
  assert.equal(e.inExam, true); assert.equal(e.mode, 'exam');
  const p = await s1('musicExamState', { attempt_id: attPractice });
  assert.equal(p.inExam, true); assert.equal(p.mode, 'practice');
  assert.equal((await s1('musicExamState', { attempt_id: 'khong-co' })).inExam, false);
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
const measureEditor = async (evl, label) => evl(`(() => {
  const R = s => { const e = typeof s === 'string' ? document.querySelector(s) : s; if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), display: cs.display, hidden: e.hidden }; };
  const ov = (a, b) => { if (!a || !b || a.display === 'none' || b.display === 'none') return 0; const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return x * y; };
  const btn = R('#musicBtn'), save = R('.bar .btn.pri');
  const at = (r, dx, dy) => { const e = document.elementFromPoint(r.x + dx, r.y + dy); return e ? (e.closest('button,a') === document.querySelector('.bar .btn.pri') ? 'save' : (e.id || e.className || e.tagName)) : null; };
  return { label: '${label}', hScroll: document.documentElement.scrollWidth > innerWidth,
    btnCount: document.querySelectorAll('#musicBtn').length, fabCount: document.querySelectorAll('#musicFab').length,
    miniCount: document.querySelectorAll('#musicMini').length, audioCount: document.querySelectorAll('audio').length,
    audio: [...document.querySelectorAll('audio')].map(a => ({ paused: a.paused, hasSrc: !!a.getAttribute('src') })),
    btn, btnInTop: !!document.querySelector('#musicBtn')?.closest('.top'), btnInSide: !!document.querySelector('#musicBtn')?.closest('.side'),
    save, ovBtnSave: ov(btn, save), saveCenter: save ? at(save, save.w / 2, save.h / 2) : null,
    saveRight: save ? at(save, save.w - 4, save.h / 2) : null, panelHidden: document.querySelector('#musicPanel')?.hidden ?? null,
    errs: window.__errs || 0 };
})()`);

test('trình duyệt: màn hình soạn đề — một nút nhạc, mặc định tắt, không đè nút Lưu (1440 + 390)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac7-prof-'));
  const cport = 9400 + Math.floor(Math.random() * 50);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await evl(`window.addEventListener('error', () => { window.__errs = (window.__errs || 0) + 1; }); 'hook-ok'`);
    for (const [W, H, where] of [[1440, 900, 'side'], [390, 844, 'top']]) {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 900 });
      await send('Page.navigate', { url: B + '/#/de/moi' }); await sleep(3200);
      let m = await measureEditor(evl, 'top');
      assert.equal(m.btnCount, 1, `${W}px: chỉ một nút nhạc trong DOM`);
      assert.equal(m.fabCount, 0, `${W}px: không còn nút nổi cũ`);
      assert.equal(m.miniCount, 0, `${W}px: không còn thanh mini`);
      assert.equal(m.audioCount, 1, `${W}px: chỉ một thẻ audio`);
      assert.deepEqual(m.audio, [{ paused: true, hasSrc: false }], `${W}px: mặc định tắt — chưa phát, chưa đặt src`);
      assert.equal(m.ovBtnSave, 0, `${W}px: nút nhạc không đè nút Lưu để giao bài (đầu trang)`);
      assert.equal(m.saveCenter, 'save', `${W}px: giữa nút Lưu bấm được nút Lưu`);
      assert.equal(m.saveRight, 'save', `${W}px: mép phải nút Lưu bấm được nút Lưu`);
      assert.equal(m.hScroll, false, `${W}px: không kéo ngang`);
      assert.equal(where === 'side' ? m.btnInSide : m.btnInTop, true, `${W}px: nút nhạc nằm trong thanh chrome (${where})`);
      // Bấm thật vào nút nhạc: bảng mở; bấm lại: bảng đóng.
      await evl(`document.querySelector('#musicBtn')?.scrollIntoView({ block: 'nearest' }); 'ok'`);
      await sleep(400);
      const b = await evl(`(() => { const r = document.querySelector('#musicBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await click(b.x, b.y); await sleep(1000);
      m = await measureEditor(evl, 'panel-open');
      assert.equal(m.panelHidden, false, `${W}px: bấm nút nhạc mở được bảng nhạc`);
      await click(b.x, b.y); await sleep(700);
      await evl(`window.scrollTo(0, document.documentElement.scrollHeight); 'ok'`); await sleep(700);
      m = await measureEditor(evl, 'bottom');
      assert.equal(m.ovBtnSave, 0, `${W}px: nút nhạc không đè nút Lưu để giao bài (cuối trang)`);
      assert.equal(m.saveCenter, 'save', `${W}px: cuối trang, giữa nút Lưu bấm được nút Lưu`);
      assert.equal(m.saveRight, 'save', `${W}px: cuối trang, mép phải nút Lưu bấm được nút Lưu`);
    }
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: vào phòng thi thì nút nhạc biến mất + nhạc dừng; ra khỏi thì nút gắn lại, không tự phát', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac7-prof2-'));
  const cport = 9450 + Math.floor(Math.random() * 50);
  const { chrome, ws, send, evl, click } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    await evl(`document.querySelector('#musicBtn')?.scrollIntoView({ block: 'nearest' }); 'ok'`);
    await sleep(400);
    const b = await evl(`(() => { const r = document.querySelector('#musicBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await click(b.x, b.y); await sleep(1000);
    const pb = await evl(`(() => { const p = document.querySelector('#musicPanel'); if (!p || p.hidden) return null; const r = p.querySelector('[data-m=play]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(pb, 'bảng nhạc phải mở được để bấm phát');
    await click(pb.x, pb.y); await sleep(2500);
    let st8 = await evl(`(() => { const a = document.querySelector('audio'); return { paused: a.paused, hasSrc: !!a.getAttribute('src'), btnCount: document.querySelectorAll('#musicBtn').length }; })()`);
    assert.equal(st8.paused, false, 'nhạc phải đang phát trước khi vào thi');
    await send('Page.navigate', { url: B + '/#/lam-bai/' + attExam }); await sleep(4000);
    st8 = await evl(`(() => { const a = document.querySelector('audio'); const btn = document.querySelector('#musicBtn'); return { paused: a.paused, btnVisible: btn ? !btn.hidden && btn.getBoundingClientRect().width > 0 : false, btnCount: document.querySelectorAll('#musicBtn').length, panelHidden: document.querySelector('#musicPanel')?.hidden }; })()`);
    assert.equal(st8.btnVisible, false, 'trong phòng thi nút nhạc không được hiện');
    assert.equal(st8.paused, true, 'vào thi nhạc phải dừng');
    assert.equal(st8.panelHidden, true, 'vào thi bảng nhạc phải đóng');
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3500);
    st8 = await evl(`(() => { const a = document.querySelector('audio'); const btn = document.querySelector('#musicBtn'); return { paused: a.paused, btnCount: document.querySelectorAll('#musicBtn').length, btnVisible: btn ? !btn.hidden : false }; })()`);
    assert.equal(st8.btnCount, 1, 'ra khỏi phòng thi nút nhạc gắn lại đúng một cái');
    assert.equal(st8.btnVisible, true, 'ra khỏi phòng thi nút nhạc hiện lại');
    assert.equal(st8.paused, true, 'ra khỏi phòng thi nhạc không tự phát lại');
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: EN (?lang=en) — nhãn nút nhạc là tiếng Anh; tối — nút vẫn thấy', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac7-prof3-'));
  const cport = 9500 + Math.floor(Math.random() * 50);
  const { chrome, ws, send, evl } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: B + '/?lang=en#/de/moi' }); await sleep(3200);
    let label = await evl(`document.querySelector('#musicBtn')?.getAttribute('aria-label')`);
    assert.equal(label, 'Background music', 'EN: nhãn nút nhạc phải là tiếng Anh');
    await evl(`(async () => { await fetch('/api/setPrefs', { method: 'POST', headers: { 'X-EduMax': '1' }, body: JSON.stringify({ theme: 0, dark: true, gentle: false }) }); return 'ok'; })()`);
    await send('Page.navigate', { url: B + '/#/de/moi' }); await sleep(3200);
    const dark = await evl(`({ dark: document.documentElement.dataset.dark, btnCount: document.querySelectorAll('#musicBtn').length, btnVisible: !document.querySelector('#musicBtn').hidden })`);
    assert.equal(dark.dark, '1', 'chế độ tối phải bật');
    assert.equal(dark.btnCount, 1, 'chế độ tối: vẫn chỉ một nút nhạc');
    assert.equal(dark.btnVisible, true, 'chế độ tối: nút nhạc vẫn thấy');
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});
