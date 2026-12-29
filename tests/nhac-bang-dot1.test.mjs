// Mục 5 (28/12) — bảng nhạc đang mở che nút lưu/giao/nộp.
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Gốc lỗi (tái hiện trên base render 36a91f95 + khóa tạm + mục 1, đo bằng
// probe /tmp/nhac5/probe.mjs):
//   - Soạn đề (#/de/moi) 1440×900, cuộn xuống cuối: bảng neo cố định
//     bottom:84px nên đè nút "Lưu để giao bài" 5.960 px² (nháp 5.480,
//     Hủy 440); 390 px đè nút Lưu 5.054 px² (thanh .bar 2 hàng + .mnav).
//   - Giao bài (#/ky-thi/moi) 1440×900: bảng che KÍN nút "Tạo kỳ thi và
//     lấy mã" trong aside #sum (sticky) 11.676 px², cả đầu lẫn cuối trang;
//     390 px cuối trang che 13.932 px².
//   - Nộp tự luận (#/tu-luan/<id>): thanh .bar dính đáy, cùng mẫu lỗi.
// Cách sửa (public/js/music.js): anchorPanel() đo vị trí thật của các
// thanh đáy đang hiện trong viewport (.bar, .mnav, .lh-fab) và nút chính
// dính (#sum .btn.pri) rồi đặt đáy bảng ngay trên mép trên của chúng
// (+12px); chỉ xét phần tử giao với bề ngang của bảng; bảng quá cao thì
// cuộn bên trong (max-height theo đáy mới, giữ trần 560px). Chạy khi mở
// bảng, khi cuộn / đổi cỡ màn hình, và mỗi lần sync() (trang vẽ lại).
// Không đổi hành vi khác: một nút nhạc duy nhất, mặc định tắt, vào phòng
// thi bảng đóng + nhạc dừng, không tự phát lại.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const PORT = 4650 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-nhac-bang-')); let srv, db;
process.env.DATA_DIR = dir;
const mkClient = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = mkClient(), A = mkClient(), s1 = mkClient();
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i, explain: 'X' })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false], explain: 'X' }, { type: 'short', text: 'n', answer: '3,14', explain: 'X' }];
let cls, ex, essayId, attExam;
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
  const { pass } = await admin('createUser', { username: 'gv.nhac5', name: 'GV Nhạc 5', role: 'teacher' });
  await A('login', { username: 'gv.nhac5', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const b = await A('bulkStudents', { class_id: cls, rows: [['hs.nhac5', 'HS Nhạc Năm']], confirm: true });
  await s1('login', { username: 'hs.nhac5', pass: b.rows[0].pass }); await s1('changePassword', { old: b.rows[0].pass, pass: P });
  const sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  ex = await A('saveExam', { title: 'Đề nhạc 5', subject_id: sid, grade: 10, duration: 30, questions: Q, groups: { mc: 6, tf: 3, short: 1 }, status: 'ready' });
  const f = await up(admin, 'music', 'sample-test.mp3', sample);
  await admin('musicSave', { file_id: f.id, title: 'Bài thử Nhac5', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' });
  essayId = (await A('saveEssay', { class_id: cls, title: 'Bài tự luận 5', questions: [{ text: 'Viết một đoạn.', max: 10, guide: '' }] })).id;
  await A('essayAction', { id: essayId, do: 'open' });
  const conExam = (await A('createContest', { title: 'KT nhạc 5', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 5, monitor: 'none', reveal: 'after' })).id;
  const m = await A('monitor', { id: conExam }), i = await s1('contestInfo', { code: m.code });
  attExam = (await s1('startAttempt', { set_id: i.sets[0].id, agree: true })).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Mã nguồn: neo động, không còn neo cố định đè nút ---------- */
test('music.js: có anchorPanel đo .bar/.mnav/.lh-fab/#sum, gọi khi mở/cuộn/đổi cỡ/sync', () => {
  const js = readPub('js/music.js');
  assert.ok(js.includes('function anchorPanel'), 'phải có hàm anchorPanel');
  assert.ok(js.includes("'.bar, .mnav, .lh-fab'"), 'anchorPanel phải đo .bar/.mnav/.lh-fab');
  assert.ok(js.includes("'#sum .btn.pri'"), 'anchorPanel phải đo nút chính trong aside #sum (trang giao bài)');
  assert.ok(js.includes('anchorPanel();') && /togglePanel[\s\S]{0,400}anchorPanel\(\)/.test(js), 'mở bảng phải gọi anchorPanel');
  assert.ok(js.includes("addEventListener('scroll'") && js.includes("addEventListener('resize'"), 'cuộn / đổi cỡ phải neo lại bảng');
  assert.ok(/sync\(\)[\s\S]{0,300}anchorPanel/.test(js) || js.includes('if (panelOpen) anchorPanel()'), 'sync() phải neo lại bảng khi trang vẽ lại');
  assert.ok(js.includes("panel.style.bottom = ''") && js.includes("panel.style.maxHeight = ''"), 'đóng bảng phải trả lại đáy mặc định trong CSS');
  assert.ok(js.includes("min(560px, calc(100dvh -"), 'bảng quá cao thì cuộn trong bảng, giữ trần 560px');
  assert.ok(!js.includes('musicFab') && !js.includes('musicMini'), 'không còn nút nổi/thanh mini cũ');
  assert.ok(js.includes("btn.id = 'musicBtn'"), 'vẫn chỉ một nút #musicBtn');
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
  const pressEscape = async () => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); };
  return { chrome, ws, send, evl, click, pressEscape, errs };
}
/* Đo chồng lấp bảng nhạc lên mọi nút trong thanh đáy + nút chính trang giao bài. */
const MEASURE = `(() => {
  const R = s => { const e = typeof s === 'string' ? document.querySelector(s) : s; if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const ov = (a, b) => { if (!a || !b) return 0; const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return x * y; };
  const panel = R('#musicPanel');
  const at = (r, dx, dy) => { const e = document.elementFromPoint(r.x + dx, r.y + dy); return e ? (e.closest('button,a')?.outerHTML?.slice(0, 80) || e.tagName) : null; };
  const barBtns = [...document.querySelectorAll('.bar button, .bar a')].map(e => ({ label: (e.textContent || '').trim().slice(0, 24), r: R(e), ov: ov(panel, R(e)) }));
  const sumBtn = document.querySelector('#sum .btn.pri');
  const save = document.querySelector('.bar .btn.pri');
  return { vw: innerWidth, vh: innerHeight, panel, panelHidden: document.querySelector('#musicPanel')?.hidden ?? null,
    bar: R('.bar'), barBtns, maxBarOv: Math.max(0, ...barBtns.map(x => x.ov)),
    sumBtn: sumBtn ? { r: R(sumBtn), ov: ov(panel, R(sumBtn)) } : null,
    saveCenter: save ? at(R(save), R(save).w / 2, R(save).h / 2) : null,
    panelBottomGap: panel && R('.bar') ? Math.round(R('.bar').y - (panel.y + panel.h)) : null,
    hScroll: document.documentElement.scrollWidth > innerWidth, errs: window.__errs || 0 };
})()`;
async function openPanel(evl, click) {
  await evl(`document.querySelector('#musicBtn')?.scrollIntoView({ block: 'nearest' }); 'ok'`);
  await sleep(400);
  const b = await evl(`(() => { const r = document.querySelector('#musicBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, vis: !document.querySelector('#musicBtn').hidden && r.width > 0 }; })()`);
  assert.ok(b.vis, 'nút nhạc phải thấy được để bấm mở bảng');
  await click(b.x, b.y); await sleep(1100);
  const hidden = await evl(`document.querySelector('#musicPanel')?.hidden`);
  assert.equal(hidden, false, 'bấm nút nhạc phải mở được bảng nhạc');
}
async function closePanelX(evl) {
  await evl(`document.querySelector('#musicPanel [data-m=close]')?.click(); 'ok'`); await sleep(600);
  assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), true, 'bấm ✕ phải đóng bảng nhạc');
}

test('trình duyệt: soạn đề — bảng mở không che nút nào trong .bar, ở cả 3 cỡ (1440/1366/390)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac5-prof-'));
  const cport = 9650 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, pressEscape, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await evl(`window.addEventListener('error', () => { window.__errs = (window.__errs || 0) + 1; }); 'hook-ok'`);
    for (const [W, H] of [[1440, 900], [1366, 768], [390, 844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 900 });
      await send('Page.navigate', { url: B + '/#/de/moi' }); await sleep(3200);
      // Cuộn xuống cuối rồi mở bảng: thanh .bar dính đáy đang hiện.
      await evl(`window.scrollTo(0, document.documentElement.scrollHeight); 'ok'`); await sleep(800);
      await openPanel(evl, click);
      let m = await evl(MEASURE);
      assert.equal(m.maxBarOv, 0, `${W}px: bảng không được đè nút nào trong .bar (đo được ${JSON.stringify(m.barBtns)})`);
      assert.ok(m.panelBottomGap >= 11, `${W}px: đáy bảng phải nằm trên mép trên thanh .bar ≥11px (đo được ${m.panelBottomGap})`);
      assert.ok(m.saveCenter && m.saveCenter.includes('Lưu'), `${W}px: giữa nút Lưu phải bấm được nút Lưu, đo được: ${m.saveCenter}`);
      assert.equal(m.hScroll, false, `${W}px: không kéo ngang`);
      // Đóng bằng ✕, mở lại, đóng bằng Escape.
      await closePanelX(evl);
      await openPanel(evl, click);
      await pressEscape(); await sleep(600);
      assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), true, `${W}px: Escape phải đóng bảng nhạc`);
      // Mở bảng ở đầu trang rồi cuộn xuống cuối: cuộn phải neo lại bảng.
      await evl(`window.scrollTo(0, 0); 'ok'`); await sleep(600);
      await openPanel(evl, click);
      await evl(`window.scrollTo(0, document.documentElement.scrollHeight); 'ok'`); await sleep(900);
      m = await evl(MEASURE);
      assert.equal(m.maxBarOv, 0, `${W}px: mở bảng rồi cuộn xuống cuối vẫn không được đè nút trong .bar`);
      assert.ok(m.panelBottomGap >= 11, `${W}px: sau khi cuộn, đáy bảng vẫn phải trên thanh .bar (đo được ${m.panelBottomGap})`);
      await closePanelX(evl);
    }
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: giao bài — bảng mở không che nút "Tạo kỳ thi và lấy mã" (1440 + 390)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac5-prof2-'));
  const cport = 9700 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    for (const [W, H] of [[1440, 900], [390, 844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 900 });
      await send('Page.navigate', { url: B + '/#/ky-thi/moi?exam=' + ex.id }); await sleep(3500);
      await openPanel(evl, click);
      let m = await evl(MEASURE);
      assert.ok(m.sumBtn, `${W}px: trang giao bài phải có nút chính trong #sum`);
      assert.equal(m.sumBtn.ov, 0, `${W}px: bảng không được đè nút tạo kỳ thi (đo được ${m.sumBtn.ov} px²)`);
      assert.ok(m.panel.y + m.panel.h <= m.sumBtn.r.y - 11, `${W}px: đáy bảng phải nằm trên nút tạo kỳ thi (bảng ${m.panel.y + m.panel.h} vs nút ${m.sumBtn.r.y})`);
      assert.equal(m.hScroll, false, `${W}px: không kéo ngang`);
      await evl(`window.scrollTo(0, document.documentElement.scrollHeight); 'ok'`); await sleep(900);
      m = await evl(MEASURE);
      assert.equal(m.sumBtn.ov, 0, `${W}px: cuộn xuống cuối trang giao bài vẫn không được đè nút tạo kỳ thi`);
      await closePanelX(evl);
    }
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

/* Mục 7 (28/12) THAY THẾ hành vi cũ ở đây: trên trang tự luận ĐANG LÀM
   (#/tu-luan/<id> có ô .essaybox), nút nhạc bị ẩn hẳn và nhạc dừng nên
   không thể mở bảng nhạc ở đó nữa — tiền đề "mở bảng trên trang nộp tự
   luận" của mục 5 đã bị quyết định mục 7 thay thế. Test này giờ khẳng
   định hành vi mới: nút nhạc ẩn + bảng đóng + nhạc dừng + nút Nộp vẫn
   bấm được (không gì che), ở 1440 + 390. */
test('trình duyệt: nộp tự luận (học sinh) — mục 7: nút nhạc ẩn, nhạc dừng, nút Nộp không bị che (1440 + 390)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac5-prof3-'));
  const cport = 9750 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    for (const [W, H] of [[1440, 900], [390, 844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 900 });
      await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
      // Phát nhạc ở Hôm nay trước, rồi vào trang tự luận: nhạc phải dừng.
      await openPanel(evl, click);
      const pb = await evl(`(() => { const p = document.querySelector('#musicPanel'); if (!p || p.hidden) return null; const r = p.querySelector('[data-m=play]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      assert.ok(pb, 'bảng nhạc phải mở được để bấm phát');
      await click(pb.x, pb.y); await sleep(2500);
      assert.equal(await evl(`document.querySelector('audio')?.paused`), false, 'nhạc phải đang phát trước khi vào tự luận');
      await send('Page.navigate', { url: B + '/#/tu-luan/' + essayId }); await sleep(4000);
      await evl(`window.scrollTo(0, document.documentElement.scrollHeight); 'ok'`); await sleep(800);
      const m = await evl(MEASURE);
      assert.ok(m.bar, `${W}px: trang nộp tự luận phải có thanh .bar`);
      assert.equal(m.hScroll, false, `${W}px: không kéo ngang`);
      const st8 = await evl(`(() => { const btn = document.querySelector('#musicBtn'); const a = document.querySelector('audio'); const save = document.querySelector('.bar .btn.pri'); const r = save?.getBoundingClientRect(); const at = save ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null; return { btnHidden: btn ? (btn.hidden || btn.getBoundingClientRect().width === 0) : null, panelHidden: document.querySelector('#musicPanel')?.hidden, paused: a ? a.paused : null, saveCenter: at ? (at.closest('button,a')?.outerHTML?.slice(0, 80) || at.tagName) : null }; })()`);
      assert.equal(st8.btnHidden, true, `${W}px: trên trang tự luận đang làm, nút nhạc phải ẩn (mục 7)`);
      assert.equal(st8.panelHidden, true, `${W}px: bảng nhạc phải đóng trên trang tự luận đang làm`);
      assert.equal(st8.paused, true, `${W}px: vào tự luận nhạc phải dừng`);
      assert.ok(st8.saveCenter && st8.saveCenter.includes('Nộp'), `${W}px: giữa nút Nộp phải bấm được nút Nộp, đo được: ${st8.saveCenter}`);
      // Ra Hôm nay: nút hiện lại, nhạc không tự phát.
      await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3500);
      const back = await evl(`(() => { const btn = document.querySelector('#musicBtn'); const a = document.querySelector('audio'); return { btnVisible: btn ? !btn.hidden && btn.getBoundingClientRect().width > 0 : false, paused: a ? a.paused : null }; })()`);
      assert.equal(back.btnVisible, true, `${W}px: ra khỏi tự luận nút nhạc hiện lại`);
      assert.equal(back.paused, true, `${W}px: ra khỏi tự luận nhạc không tự phát lại`);
    }
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: bảng đang mở từ trước khi vào thi thì đóng, nhạc dừng; ra khỏi không tự phát', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-nhac5-prof4-'));
  const cport = 9800 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    await openPanel(evl, click);
    const pb = await evl(`(() => { const p = document.querySelector('#musicPanel'); if (!p || p.hidden) return null; const r = p.querySelector('[data-m=play]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(pb, 'bảng nhạc phải mở được để bấm phát');
    await click(pb.x, pb.y); await sleep(2500);
    let st8 = await evl(`(() => { const a = document.querySelector('audio'); return { paused: a.paused, hasSrc: !!a.getAttribute('src') }; })()`);
    assert.equal(st8.paused, false, 'nhạc phải đang phát trước khi vào thi');
    await send('Page.navigate', { url: B + '/#/lam-bai/' + attExam }); await sleep(4000);
    st8 = await evl(`(() => { const a = document.querySelector('audio'); const btn = document.querySelector('#musicBtn'); return { paused: a.paused, btnVisible: btn ? !btn.hidden && btn.getBoundingClientRect().width > 0 : false, panelHidden: document.querySelector('#musicPanel')?.hidden }; })()`);
    assert.equal(st8.panelHidden, true, 'vào thi bảng nhạc đang mở phải đóng (không được che nút nộp)');
    assert.equal(st8.btnVisible, false, 'trong phòng thi nút nhạc không được hiện');
    assert.equal(st8.paused, true, 'vào thi nhạc phải dừng');
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3500);
    st8 = await evl(`(() => { const a = document.querySelector('audio'); const btn = document.querySelector('#musicBtn'); return { paused: a.paused, btnVisible: btn ? !btn.hidden : false }; })()`);
    assert.equal(st8.btnVisible, true, 'ra khỏi phòng thi nút nhạc hiện lại');
    assert.equal(st8.paused, true, 'ra khỏi phòng thi nhạc không tự phát lại');
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});
