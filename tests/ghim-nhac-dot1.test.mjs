// Mục 6 (28/12) — ghim nút nhạc ở chân sidebar.
// Chạy riêng một file (không chạy song song với file test khác vì kẹt cổng).
// Quyết định của Chloe (08:48 ngày 28/12): ghim nút nhạc ở chân sidebar cùng
// chuông và đăng xuất, luôn thấy; chỉ phần menu ở giữa được cuộn. Toàn trang
// chỉ có một nút nhạc.
//
// Cách sửa (chỉ CSS, public/style.css):
//  - .side: overflow-y:auto (toàn bộ sidebar cuộn, chân .me bị đẩy xuống dưới
//    nếp gấp khi menu dài) -> overflow:hidden.
//  - .side>.nav: flex:1 1 auto; min-height:0; overflow-y:auto — chỉ phần menu
//    ở giữa được cuộn.
//  - .side>.brand/.find/.stk-chip-slot/.me: flex:none — đầu và chân cố định.
//  - Không đổi vị trí nút nhạc: vẫn do placeBtn() trong music.js đặt sau
//    #bellSlot (desktop) / sau .mbell trên thanh trên (điện thoại); không tạo
//    thêm nút nào. Chế độ im lặng mục 7 vẫn ẩn nút bằng [hidden] nên chân
//    sidebar cũng không hiện nút khi đang làm tự luận/trận đấu trường.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execSync } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const PORT = 4950 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-ghimnhac-')); let srv, db;
process.env.DATA_DIR = dir;
const mkClient = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = mkClient(), A = mkClient(), s1 = mkClient();
let cls, essayId;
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
  const { pass } = await admin('createUser', { username: 'gv.ghimnhac', name: 'GV Ghim Nhạc', role: 'teacher' });
  await A('login', { username: 'gv.ghimnhac', pass }); await A('changePassword', { old: pass, pass: P });
  cls = (await A('saveClass', { name: '10A1', grade: 10 })).id;
  const b = await A('bulkStudents', { class_id: cls, rows: [['hs.ghimnhac', 'HS Ghim Nhạc']], confirm: true });
  await s1('login', { username: 'hs.ghimnhac', pass: b.rows[0].pass }); await s1('changePassword', { old: b.rows[0].pass, pass: P });
  const f = await up(admin, 'music', 'sample-test.mp3', sample);
  await admin('musicSave', { file_id: f.id, title: 'Bài thử GhimNhac', artist: 'EduMax', grp: 'focus', source: 'Tự tạo bằng mã', license_url: 'https://edumax.id.vn/' });
  essayId = (await A('saveEssay', { class_id: cls, title: 'Bài tự luận 6', questions: [{ text: 'Viết một đoạn.', max: 10, guide: '' }] })).id;
  await A('essayAction', { id: essayId, do: 'open' });
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Mã nguồn ---------- */
test('style.css: chân sidebar cố định, chỉ menu giữa cuộn; nút nhạc không nhân bản', () => {
  const css = readPub('style.css');
  const side = /\.side\{[^}]*\}/.exec(css)?.[0] || '';
  assert.ok(!/overflow-y:\s*auto/.test(side), '.side không được cuộn toàn bộ nữa (overflow-y:auto cũ đẩy chân .me xuống dưới nếp gấp)');
  assert.ok(/overflow:\s*hidden/.test(side), '.side phải overflow:hidden để đầu + chân cố định');
  assert.ok(/\.side>\.nav\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/.test(css), '.side>.nav phải là phần duy nhất cuộn (flex:1, min-height:0, overflow-y:auto)');
  assert.ok(/\.side>\.me\{[^}]*flex:\s*none/.test(css) || /\.side>\.brand,\.side>\.find,\.side>\.stk-chip-slot,\.side>\.me\{flex:none\}/.test(css), '.me (chân sidebar: nhạc + chuông + đăng xuất) phải flex:none, không bị co/cuộn đi');
  const js = readPub('js/music.js');
  assert.equal((js.match(/btn\.id = 'musicBtn'/g) || []).length, 1, 'chỉ tạo đúng một nút #musicBtn (ghim là di chuyển bằng CSS, không nhân bản nút)');
  assert.ok(js.includes("document.querySelector('#bellSlot')"), 'desktop: nút nhạc vẫn đặt sau #bellSlot trong chân sidebar (placeBtn không đổi)');
  assert.ok(js.includes("document.querySelector('.top .mbell')"), 'điện thoại: nút nhạc vẫn đặt sau .mbell trên thanh trên, không sinh thêm nút trong sidebar');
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
const btnGeom = `(() => { const b = document.querySelector('#musicBtn'); if (!b) return null; const r = b.getBoundingClientRect(); const nav = document.querySelector('.side .nav'); return { n: document.querySelectorAll('#musicBtn').length, hidden: b.hidden, x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, inView: !b.hidden && r.width > 0 && r.bottom <= innerHeight && r.top >= 0, navScroll: nav ? nav.scrollHeight - nav.clientHeight : null, navTop: nav ? nav.scrollTop : null, inFoot: !!b.closest('.me') }; })()`;

/** Kiểm chung ở một cỡ desktop: nút luôn thấy, cuộn menu không dời chân, đúng 1 nút, bấm mở được bảng. */
async function checkPinnedDesktop(evl, click, label) {
  assert.ok(await waitFor(evl, `(() => { const b = document.querySelector('#musicBtn'); return b && !b.hidden && b.getBoundingClientRect().width > 0; })()`), label + ': nút nhạc phải thấy được ngay khi tải trang, không cần cuộn');
  let g = await evl(btnGeom);
  assert.equal(g.n, 1, label + ': chỉ có đúng một nút #musicBtn trên trang');
  assert.ok(g.inFoot, label + ': nút nhạc phải nằm trong chân sidebar (.me), cùng hàng/khu vực với chuông và đăng xuất');
  assert.ok(g.inView, label + ': nút nhạc phải nằm gọn trong viewport (bottom=' + g.bottom + ' <= innerHeight)');
  assert.ok(g.navScroll > 0, label + ': menu giữa phải cuộn được (nav tràn ' + g.navScroll + 'px)');
  const y0 = g.y;
  await evl(`document.querySelector('.side .nav').scrollTop = document.querySelector('.side .nav').scrollHeight; 'ok'`); await sleep(500);
  g = await evl(btnGeom);
  assert.ok(g.navTop > 0, label + ': cuộn menu giữa phải dời được menu (scrollTop=' + g.navTop + ')');
  assert.equal(g.y, y0, label + ': cuộn menu giữa không được dời chân sidebar (nút nhạc y=' + g.y + ' phải bằng y ban đầu ' + y0 + ')');
  assert.ok(g.inView, label + ': sau khi cuộn menu, nút nhạc vẫn thấy được');
  await evl(`document.querySelector('.side').scrollTop = 9999; 'ok'`); await sleep(300);
  assert.equal(await evl(`document.querySelector('.side').scrollTop`), 0, label + ': bản thân .side không được cuộn (scrollTop phải giữ 0 — chỉ .nav cuộn)');
  await click(g.x + g.w / 2, g.y + g.h / 2); await sleep(900);
  assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), false, label + ': bấm nút nhạc ở chân sidebar phải mở được bảng nhạc');
  assert.ok(await evl(`(() => { const b = document.querySelector('#musicBtn'); return b && b.classList.contains('playing') === false; })()`), label + ': trạng thái nút (chưa phát) vẫn đọc được sau khi mở bảng');
  await evl(`document.querySelector('#musicBtn')?.click(); 'ok'`); await sleep(600);
  assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), true, label + ': bấm lại nút nhạc phải đóng được bảng nhạc');
  assert.equal(await evl(`document.documentElement.scrollWidth > innerWidth`), false, label + ': trang không kéo ngang');
}

test('trình duyệt 1440x900: nút nhạc ghim ở chân sidebar, luôn thấy, cuộn menu không dời chân', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-ghimnhac-prof1-'));
  const cport = 9950 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    await checkPinnedDesktop(evl, click, '1440x900');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt 1366x768: nút nhạc ghim ở chân sidebar, luôn thấy (cao 768px — đúng chỗ trước đây bị che)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-ghimnhac-prof2-'));
  const cport = 10000 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    await checkPinnedDesktop(evl, click, '1366x768');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt 390px điện thoại: vẫn đúng một nút nhạc, nằm trên thanh trên cạnh chuông (không sinh nút thứ hai)', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-ghimnhac-prof3-'));
  const cport = 10050 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    const g = await evl(`(() => { const b = document.querySelector('#musicBtn'); if (!b) return null; const r = b.getBoundingClientRect(); return { n: document.querySelectorAll('#musicBtn').length, inTop: !!b.closest('.top'), nextToBell: b.previousElementSibling?.classList?.contains('mbell') ?? false, vis: !b.hidden && r.width > 0 && r.bottom <= window.innerHeight, bottom: r.bottom }; })()`);
    assert.equal(g.n, 1, '390px: chỉ có đúng một nút #musicBtn trên trang');
    assert.ok(g.inTop, '390px: nút nhạc phải nằm trên thanh trên (.top), không phải trong sidebar');
    assert.ok(g.nextToBell, '390px: nút nhạc phải nằm ngay sau nút chuông .mbell trên thanh trên');
    assert.ok(g.vis, '390px: nút nhạc trên thanh trên phải thấy được (bottom=' + g.bottom + ')');
    const b = await evl(`(() => { const r = document.querySelector('#musicBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await click(b.x, b.y); await sleep(900);
    assert.equal(await evl(`document.querySelector('#musicPanel')?.hidden`), false, '390px: bấm nút nhạc phải mở được bảng nhạc');
    assert.equal(await evl(`document.documentElement.scrollWidth > innerWidth`), false, '390px: trang không kéo ngang');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});

test('trình duyệt: chế độ im lặng mục 7 không bị phá — vào làm tự luận nút nhạc ẩn, ra khỏi hiện lại', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const profDir = mkdtempSync(join(tmpdir(), 'edumax-ghimnhac-prof4-'));
  const cport = 10100 + Math.floor(Math.random() * 40);
  const { chrome, ws, send, evl, click, errs } = await openTab(cport, profDir);
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.setCookie', { name: 'edumax', value: s1.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(3200);
    assert.ok(await waitFor(evl, `(() => { const b = document.querySelector('#musicBtn'); return b && !b.hidden && b.getBoundingClientRect().width > 0; })()`), 'Hôm nay: nút nhạc ở chân sidebar phải thấy được');
    await send('Page.navigate', { url: B + '/#/tu-luan/' + essayId }); await sleep(1500);
    assert.ok(await waitFor(evl, `(() => document.querySelector('.essaybox'))()`, 8000), 'trang tự luận phải vẽ ô làm bài');
    assert.ok(await waitFor(evl, `(() => { const b = document.querySelector('#musicBtn'); return b && (b.hidden || b.getBoundingClientRect().width === 0); })()`, 8000), 'đang làm tự luận: nút nhạc phải ẩn hẳn (chân sidebar cũng không hiện nút)');
    await send('Page.navigate', { url: B + '/#/hom-nay' }); await sleep(1500);
    assert.ok(await waitFor(evl, `(() => { const b = document.querySelector('#musicBtn'); return b && !b.hidden && b.getBoundingClientRect().width > 0; })()`, 8000), 'ra khỏi bài tự luận: nút nhạc ở chân sidebar phải hiện lại');
    assert.equal(errs.length, 0, 'không có lỗi JS trong lúc kiểm: ' + errs.slice(0, 2).join(' | '));
    ws.close();
  } finally { chrome.kill(); rmSync(profDir, { recursive: true, force: true }); }
});
