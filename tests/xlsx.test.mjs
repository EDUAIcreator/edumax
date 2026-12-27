import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { xlsx } from '../public/js/xlsx.js';
import { slipsHtml, vnToday } from '../public/js/slips.mjs';
import { unzip } from '../server/docx.mjs';

/* ---------- Bộ tạo mới (không cần máy chủ) ---------- */
const xml = (b, n) => unzip(Buffer.from(b)).get(n)().toString();
const orderOf = s => [...s.matchAll(/<(sheetPr|dimension|sheetViews|sheetFormatPr|cols|sheetData|autoFilter|pageMargins|pageSetup|printOptions)\b/g)].map(m => m[1]);
const EDGE = [
  [1, 'Nguyễn Văn A, "An"', '10A1', '00123', 'xYz,123'],
  [2, '=Nguyễn Thị B', '10A1', 'hs.b', 'a&b<c>'],
  [3, 'Trần "C" D', '10A1', 'hs.c', '=+@-test'],
];
const SHEET5 = { sheet: 'Mật khẩu tạm', columns: [
  { title: 'STT', width: 6, type: 'int', center: true },
  { title: 'Họ tên', width: 30 },
  { title: 'Lớp', width: 16 },
  { title: 'Tên đăng nhập', width: 20, type: 'mono' },
  { title: 'Mật khẩu tạm', width: 18, type: 'mono' },
], rows: EDGE };
const PASS_COLS = [
  { title: 'Họ tên', width: 30 },
  { title: 'Ngày sinh', width: 14, type: 'date', center: true },
  { title: 'Giới tính', width: 10, center: true },
  { title: 'Lớp', width: 14 },
  { title: 'Trường học', width: 28 },
  { title: 'Email / tên đăng nhập', width: 20, type: 'mono' },
  { title: 'SĐT hoặc Email phụ huynh', width: 22 },
  { title: 'Mật khẩu tạm', width: 18, type: 'mono' },
];
test('xlsx mới: zip đủ 6 thành phần', () => {
  const z = unzip(Buffer.from(xlsx(SHEET5)));
  assert.deepEqual([...z.keys()].sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort());
});
test('xlsx mới: thứ tự thẻ trong worksheet đúng chuẩn (hồi quy lỗi Excel)', () => {
  const s = xml(xlsx(SHEET5), 'xl/worksheets/sheet1.xml');
  assert.deepEqual(orderOf(s), ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'pageMargins', 'pageSetup']);
});
test('xlsx mới: tiêu đề đậm nền xanh, đóng băng, A4 dọc vừa ngang, lặp tiêu đề khi in', () => {
  const b = xlsx(SHEET5), s = xml(b, 'xl/worksheets/sheet1.xml'), st = xml(b, 'xl/styles.xml'), w = xml(b, 'xl/workbook.xml');
  assert.match(st, /<b\/>/); assert.match(st, /D6E8FA/); assert.match(st, /Consolas/);
  assert.match(s, /ySplit="1"[^>]*state="frozen"/); assert.match(s, /paperSize="9" orientation="portrait"/);
  assert.match(s, /fitToWidth="1" fitToHeight="0"/); assert.match(w, /Print_Titles/);
  assert.match(s, /<col min="1" max="1" width="6"/);
});
test('xlsx mới: họ tên dấu/phẩy/ngoặc kép/&/< và ký tự điều khiển, tên bắt đầu bằng = không thành công thức', () => {
  const rows = [...EDGE, [4, 'Phạm Thị Duyên\x07\x01', '10A1', 'hs.d', 'p4']];
  const s = xml(xlsx({ ...SHEET5, rows }), 'xl/worksheets/sheet1.xml');
  assert.ok(!/<f>/.test(s), 'không có ô công thức nào');
  assert.match(s, /Nguyễn Văn A, &quot;An&quot;/); assert.match(s, /=Nguyễn Thị B/);
  assert.match(s, /a&amp;b&lt;c&gt;/); assert.match(s, /Trần &quot;C&quot; D/);
  assert.ok(!s.includes('\x07') && !s.includes('\x01'), 'ký tự điều khiển phải bị lược bỏ');
  assert.match(s, /Phạm Thị Duyên/);
});
test('xlsx mới: tên đăng nhập 00123 giữ số 0 (kiểu Văn bản, Consolas)', () => {
  const s = xml(xlsx(SHEET5), 'xl/worksheets/sheet1.xml'), st = xml(xlsx(SHEET5), 'xl/styles.xml');
  assert.match(s, /<c r="D2" s="3" t="inlineStr"><is><t[^>]*>00123<\/t><\/is><\/c>/);
  assert.match(st, /Consolas/); assert.match(st, /numFmtId="49"/);
});
test('xlsx mới: 0, 1 và 50 em đều đủ hàng', () => {
  const zero = xlsx({ ...SHEET5, rows: [] });
  assert.equal((xml(zero, 'xl/worksheets/sheet1.xml').match(/<row r="/g) || []).length, 1);
  const one = xlsx({ ...SHEET5, rows: [EDGE[0]] });
  assert.equal((xml(one, 'xl/worksheets/sheet1.xml').match(/<row r="/g) || []).length, 2);
  const fifty = xlsx({ ...SHEET5, rows: Array.from({ length: 50 }, (_, i) => [i + 1, 'Học sinh ' + (i + 1), '10A1', 'hs.' + (i + 1), 'pass' + (i + 1)]) });
  assert.equal((xml(fifty, 'xl/worksheets/sheet1.xml').match(/<row r="/g) || []).length, 51);
  assert.equal((xml(fifty, 'xl/worksheets/sheet1.xml').match(/<c r="[A-E]51"/g) || []).length, 5);
});
test('xlsx mới: điểm là số thật, ngày là số serial, ô trống vẫn có kẻ ô', () => {
  const s = xml(xlsx({ sheet: 'Bảng điểm', columns: [{ title: 'Họ tên', width: 30 }, { title: 'Tên đăng nhập', width: 18, type: 'mono' }, { title: 'KT 15p', width: 22, type: 'number' }, { title: 'Điểm trung bình', width: 22, type: 'number' }], rows: [['Nguyễn Văn A', 'hs.a', 8.5, 8.5], ['Trần Thị B', 'hs.b', null, null]] }), 'xl/worksheets/sheet1.xml');
  assert.match(s, /<c r="C2" s="4"><v>8\.5<\/v><\/c>/);
  assert.match(s, /<c r="C3" s="7"\/>/);
  const d = xml(xlsx({ sheet: 'Mật khẩu tạm', columns: PASS_COLS, rows: [['Nguyễn Văn A', '11/10/2011', 'Nam', '10A1', 'Trường THPT Xuân Giang', 'hs.a', '', 'p1'], ['Trần Thị B', '31/02/2011', 'Nữ', '10A1', '', 'hs.b', '', 'p2']] }), 'xl/worksheets/sheet1.xml');
  const serial = Date.UTC(2011, 9, 11) / 864e5 + 25569;
  assert.match(d, new RegExp(`<c r="B2" s="6"><v>${serial}<\\/v><\\/c>`), 'ngày hợp lệ phải thành số serial Excel');
  assert.match(d, /<c r="B3" s="7" t="inlineStr"><is><t[^>]*>31\/02\/2011<\/t><\/is><\/c>/, 'ngày sai giữ nguyên dạng chữ');
});
test('xlsx mới: tên sheet có / và dài hơn 31 ký tự được làm sạch', () => {
  const b = xlsx({ sheet: 'Bảng điểm lớp 10A1/Tin học ứng dụng chuyên', columns: [{ title: 'Họ tên', width: 30 }], rows: [['Nguyễn Văn A']] });
  const w = xml(b, 'xl/workbook.xml');
  const name = /<sheet name="([^"]+)" sheetId="1"/.exec(w)[1];
  assert.ok(!name.includes('/'), 'tên sheet không được chứa /');
  assert.ok(name.length <= 31, 'tên sheet tối đa 31 ký tự, thực tế ' + name.length);
  assert.match(w, /Bảng điểm lớp 10A1 Tin học ứng/);
});
test('xlsx mới: tên sheet có & < > thì workbook.xml vẫn well-formed', () => {
  const w = xml(xlsx({ sheet: 'Toán & Tin <Học>', columns: [{ title: 'Họ tên', width: 30 }], rows: [['Nguyễn Văn A']] }), 'xl/workbook.xml');
  assert.match(w, /Toán &amp; Tin &lt;Học&gt;/);
  assert.ok(!/&(?!amp;|lt;|gt;|quot;)/.test(w), 'không còn & trần trong workbook.xml');
});
test('xlsx mới: byte ổn định giữa hai lần tạo (ngày DOS cố định)', () => {
  assert.deepEqual(Buffer.from(xlsx(SHEET5)), Buffer.from(xlsx(SHEET5)));
});
test('xlsx mới: file mật khẩu tạm đủ 8 cột theo đặc tả, thiếu ngày sinh để trống', () => {
  const b = xlsx({ sheet: 'Mật khẩu tạm', columns: PASS_COLS, rows: [
    ['Nguyễn Văn An & Bình', '11/10/2011', 'Nam', '10A1', 'Trường THPT Xuân Giang', 'nguyenvananbinh1110', '0901234567', 'matkhau1'],
    ['Phạm Quốc Khiêm', '', '', '10A1', '', 'hs.khiem', '', 'matkhau2'],
  ] });
  const s = xml(b, 'xl/worksheets/sheet1.xml');
  assert.match(s, /<t[^>]*>Họ tên<\/t>.*<t[^>]*>Ngày sinh<\/t>.*<t[^>]*>Giới tính<\/t>.*<t[^>]*>Lớp<\/t>.*<t[^>]*>Trường học<\/t>.*<t[^>]*>Email \/ tên đăng nhập<\/t>.*<t[^>]*>SĐT hoặc Email phụ huynh<\/t>.*<t[^>]*>Mật khẩu tạm<\/t>/s);
  assert.match(s, /<c r="B2" s="6"><v>\d+<\/v><\/c>/, 'ngày sinh là số serial');
  assert.match(s, /<c r="F2" s="3" t="inlineStr"><is><t[^>]*>nguyenvananbinh1110<\/t><\/is><\/c>/, 'tên đăng nhập dạng mono');
  assert.match(s, /<c r="B3" s="7"\/>/, 'thiếu ngày sinh thì ô trống');
  assert.match(s, /Nguyễn Văn An &amp; Bình/);
});
test('slipsHtml: đủ nội dung, thoát ký tự, không cắt đôi phiếu', () => {
  const h = slipsHtml(EDGE.map(r => ({ name: r[1], username: r[3], pass: r[4] })), '10A1');
  assert.match(h, /edumax\.id\.vn/); assert.match(h, /Đổi mật khẩu khi đăng nhập lần đầu/);
  assert.match(h, /00123/); assert.match(h, /xYz,123/);
  assert.ok(!h.includes('a&b<c>'), 'ký tự & < phải được thoát');
  assert.match(h, /a&amp;b&lt;c&gt;/); assert.match(h, /break-inside: avoid/);
  assert.equal((h.match(/class="slip"/g) || []).length, 3);
  assert.match(h, /font-size: 26px/);
});
test('vnToday: dạng YYYY-MM-DD', () => { assert.match(vnToday(), /^\d{4}-\d{2}-\d{2}$/); });

/* ---------- Máy chủ: xuất file thật + phân quyền ---------- */
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-xlsx-'));
let srv, cls, con;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); f.cookie = () => c; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client();
const Q = [...[1, 2, 3].map(i => ({ type: 'mc', text: 'Câu ' + i, options: ['a', 'b', 'c', 'd'], answer: i })), { type: 'tf', text: 'ds', options: ['1', '2', '3', '4'], answer: [true, true, false, false] }, { type: 'short', text: 'n', answer: '3,14' }];
const G = { mc: 6, tf: 3, short: 1 };
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id;
  const b = await A('bulkStudents', { class_id: cls, rows: [['00123', 'Nguyễn Văn A, "An"'], ['hs.b', '=Nguyễn Thị B']], confirm: true });
  assert.equal(b.rows.length, 2); assert.ok(b.rows.every(r => !r.err));
  const sid = (await A('subjects')).find(s => s.name === 'Tin học').id;
  const ex = await A('saveExam', { title: 'Đề 1', subject_id: sid, grade: 12, duration: 30, questions: Q, groups: G, status: 'ready' });
  con = (await A('createContest', { title: 'KT', class_id: cls, sets: [{ exam_id: ex.id }], max_attempts: 1, monitor: 'log', reveal: 'closed', shuffle: false })).id;
  await s1('login', { username: '00123', pass: b.rows[0].pass }); await s1('changePassword', { old: b.rows[0].pass, pass: P });
  const m = await A('monitor', { id: con }), i = await s1('contestInfo', { code: m.code }), set = i.sets[0].id;
  const a = await s1('startAttempt', { set_id: set, agree: true }), w = await s1('attempt', { id: a.id });
  const ch = w.questions.map(q => ({ id: q.id, t: 100, v: q.type === 'mc' ? Number(q.text.at(-1)) : q.type === 'tf' ? [true, true, false, true] : '3.14' }));
  await s1('saveAttempt', { id: a.id, changes: ch }); await s1('submitAttempt', { id: a.id });
  assert.equal((await s1('result', { id: a.id })).score, 8.5);
  await A('closeContest', { id: con });
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
test('máy chủ: /xlsx/class và /xlsx/contest trả file thật, điểm là số, có Content-Length', async () => {
  for (const p of [`/xlsx/class/${cls}`, `/xlsx/contest/${con}`]) {
    const r = await A.get(p);
    assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
    assert.ok(!/charset/i.test(r.headers.get('content-type') || ''), 'không gắn charset cho file nhị phân');
    const buf = Buffer.from(await r.arrayBuffer());
    assert.equal(r.headers.get('content-length'), String(buf.length), p + ' phải có Content-Length đúng');
    assert.match(r.headers.get('content-disposition'), /\.xlsx"/);
    const s = xml(buf, 'xl/worksheets/sheet1.xml');
    assert.deepEqual(orderOf(s), ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'pageMargins', 'pageSetup'], p + ' phải đúng thứ tự thẻ worksheet');
    assert.match(s, /Nguyễn Văn A, &quot;An&quot;/); assert.match(s, /00123/);
    assert.match(s, /<v>8\.5<\/v>/, p + ' phải có điểm 8.5 dạng số');
  }
});
test('máy chủ: CSV chọn dấu , hoặc ; — số thập phân đổi theo dấu', async () => {
  const comma = await (await A.get(`/csv/class/${cls}?sep=,`)).text();
  assert.match(comma, /8\.5/); assert.ok(!comma.includes('8,5'));
  const semi = await (await A.get(`/csv/class/${cls}?sep=;`)).text();
  assert.match(semi, /8,5/);
  const def = await (await A.get(`/csv/class/${cls}`)).text();
  assert.equal(def, semi, 'mặc định vẫn là dấu ; như trước');
});
test('máy chủ: học sinh và giáo viên khác lớp không xuất được', async () => {
  assert.equal((await s1.get(`/xlsx/class/${cls}`)).status, 404);
  assert.equal((await s1.get(`/xlsx/contest/${con}`)).status, 404);
  assert.equal((await Bt.get(`/xlsx/class/${cls}`)).status, 404);
  assert.equal((await Bt.get(`/xlsx/contest/${con}`)).status, 404);
});
test('máy chủ: LibreOffice mở được file xlsx (không báo sửa tệp)', async t => {
  if (!existsSync('/usr/bin/soffice')) { t.skip('không có LibreOffice trong máy'); return; }
  const r = await A.get(`/xlsx/class/${cls}`);
  const f = join(dir, 'bang-diem.xlsx'); writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  const out = join(dir, 'lo'); execFileSync('/usr/bin/soffice', ['--headless', '--norestore', '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1,1', '--outdir', out, f], { timeout: 120000 });
  const csv = readFileSync(join(out, 'bang-diem.csv'), 'utf8');
  const lines = csv.trim().split('\n');
  assert.equal(lines[0].split(',').length, 4, 'tiêu đề phải có 4 cột');
  assert.match(csv, /00123/); assert.match(csv, /8\.5/);
  assert.match(csv, /Nguyễn Văn A, ""An""/, 'tên có dấu phẩy/ngoặc kép phải còn nguyên sau khi LibreOffice đọc');
});

/* ---------- Trình duyệt: file tải về trùng byte với hàm tạo ra ---------- */
const CHROME = existsSync(process.env.HOME + '/workspace/.tools/chrome-headless-shell-linux64/chrome-headless-shell')
  ? process.env.HOME + '/workspace/.tools/chrome-headless-shell-linux64/chrome-headless-shell'
  : process.env.HOME + '/workspace/.chrome-dl/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = ms => new Promise(r => setTimeout(r, ms));
test('trình duyệt: file mật khẩu tạm tải về trùng byte với hàm xlsx', async t => {
  if (!existsSync(CHROME)) { t.skip('không có Chrome headless trong máy'); return; }
  const dlDir = mkdtempSync(join(tmpdir(), 'edumax-xlsx-dl-')), profDir = mkdtempSync(join(tmpdir(), 'edumax-xlsx-prof-'));
  const cport = 9400 + Math.floor(Math.random() * 50);
  const chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=' + profDir, '--remote-debugging-port=' + cport, 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(1500);
    const targets = await (await fetch(`http://localhost:${cport}/json/list`)).json();
    const page = targets.find(x => x.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    let id = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const evl = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
    // Cho phép tải file về thư mục tạm: gọi cả hai mức (Browser + Page) — chỉ
    // gọi Browser có thể không đủ trên chrome-headless-shell. Lỗi CDP nằm ở
    // trường `error` cấp cao, không phải `result.error`.
    const ver = await (await fetch(`http://localhost:${cport}/json/version`)).json();
    const bws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => bws.onopen = r);
    let bid = 0; const bpend = new Map();
    bws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && bpend.has(m.id)) { bpend.get(m.id)(m); bpend.delete(m.id); } };
    const bsend = (method, params = {}) => new Promise(res => { const i = ++bid; bpend.set(i, res); bws.send(JSON.stringify({ id: i, method, params })); });
    const br = await bsend('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
    const pr = await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
    bws.close();
    assert.ok(!br.error && !pr.error, 'phải đặt được download behavior, Browser: ' + JSON.stringify(br.error) + ' Page: ' + JSON.stringify(pr.error));
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    await send('Network.setCookie', { name: 'edumax', value: A.cookie().split('=')[1], domain: 'localhost', path: '/' });
    await evl(`window.addEventListener('error', () => { window.__errs = (window.__errs || 0) + 1; }); 'hook-ok'`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/#/lop-hoc/' + cls + '?tab=hs' }); await sleep(2800);
    const click = async sel => evl(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'thieu:' + ${JSON.stringify(sel)}; el.click(); return 'ok'; })()`);
    assert.equal(await click('[data-a=bulk]'), 'ok', 'phải mở được hộp tạo tài khoản hàng loạt');
    await sleep(900);
    const paste = [
      'Nguyễn Văn An & Bình,11/10/2011,Nam,12A1,Trường THPT Xuân Giang,,0901234567,',
      'Trần Thị "Bích" <Hạnh>,18/11/2011,Nữ,12A1,Trường THPT Xuân Giang,,,',
      'hs.khiem,Phạm Quốc Khiêm',
    ].join('\n');
    const setTa = await evl(`(() => { const ta = document.querySelector('dialog textarea[name="t"]'); if (!ta) return 'thieu-textarea'; const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; set.call(ta, ${JSON.stringify(paste)}); ta.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
    assert.equal(setTa, 'ok', 'phải điền được bảng dán');
    assert.equal(await click('dialog footer .pri'), 'ok', 'phải bấm được nút Xem trước');
    let pv = '';
    for (let i = 0; i < 20 && !/tài khoản sẵn sàng để tạo/.test(pv); i++) { await sleep(500); pv = await evl(`document.querySelector('dialog #pv')?.textContent || ''`); }
    assert.match(pv, /3 tài khoản sẵn sàng để tạo/, 'xem trước phải nhận 3 tài khoản');
    assert.equal(await click('dialog footer .pri'), 'ok', 'phải bấm được nút Tạo tài khoản');
    // Không có hộp xác nhận: bấm lần 2 là tạo luôn, hộp mật khẩu mở sau ~300ms.
    let modalRows = null;
    for (let i = 0; i < 24 && !modalRows; i++) {
      await sleep(500);
      modalRows = await evl(`(() => { const d = [...document.querySelectorAll('dialog')].find(x => x.textContent.includes('Tải file Excel')); if (!d) return null; return [...d.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim())); })()`);
    }
    assert.ok(modalRows && modalRows.length === 3, 'hộp mật khẩu tạm phải hiện 3 em, thực tế ' + JSON.stringify(modalRows));
    assert.equal(await click('dialog [data-a=dl]'), 'ok', 'phải bấm được nút tải file Excel');
    let file = null;
    for (let i = 0; i < 30 && !file; i++) { await sleep(500); file = readdirSync(dlDir).find(f => f.endsWith('.xlsx')); }
    assert.ok(file, 'trình duyệt phải tải được file .xlsx về ' + dlDir);
    const downloaded = readFileSync(join(dlDir, file));
    const expected = xlsx({ sheet: 'Mật khẩu tạm', columns: PASS_COLS, rows: modalRows.map((r, i) => [
      r[1],
      ['11/10/2011', '18/11/2011', ''][i],
      ['Nam', 'Nữ', ''][i],
      '12A1',
      ['Trường THPT Xuân Giang', 'Trường THPT Xuân Giang', ''][i],
      r[3], ['0901234567', '', ''][i], r[4],
    ]) });
    assert.deepEqual(downloaded, Buffer.from(expected), 'byte file tải từ trình duyệt phải trùng hoàn toàn với byte hàm xlsx tạo ra');
    assert.equal(await evl(`window.__errs || 0`), 0, 'không có lỗi trang trong lúc tải');
    ws.close();
  } finally {
    chrome.kill(); rmSync(profDir, { recursive: true, force: true }); rmSync(dlDir, { recursive: true, force: true });
  }
});
