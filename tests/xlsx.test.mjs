import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { xlsxBytes, slipsHtml, vnToday } from '../public/js/xlsx.mjs';
import { unzip } from '../server/docx.mjs';

/* ---------- Bộ tạo file (không cần máy chủ) ---------- */
const EDGE = [
  [1, 'Nguyễn Văn A, "An"', '10A1', '00123', 'xYz,123'],
  [2, '=Nguyễn Thị B', '10A1', 'hs.b', 'a&b<c>'],
  [3, 'Trần "C" D', '10A1', 'hs.c', '=+@-test'],
];
const SHEET = { name: 'Mật khẩu tạm', widths: [6, 30, 16, 20, 18], header: ['STT', 'Họ tên', 'Lớp', 'Tên đăng nhập', 'Mật khẩu tạm'], rows: EDGE, monoCols: [3, 4], centerCols: [0] };
const xml = (b, n) => unzip(Buffer.from(b)).get(n)().toString();
test('xlsx: cấu trúc zip đủ 8 thành phần', () => {
  const z = unzip(Buffer.from(xlsxBytes(SHEET)));
  assert.deepEqual([...z.keys()].sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/app.xml', 'docProps/core.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort());
});
test('xlsx: tiêu đề đậm nền xanh, đóng băng, A4 dọc vừa ngang, lặp tiêu đề khi in', () => {
  const b = xlsxBytes(SHEET), s = xml(b, 'xl/worksheets/sheet1.xml'), st = xml(b, 'xl/styles.xml'), w = xml(b, 'xl/workbook.xml');
  assert.match(st, /<b\/>/); assert.match(st, /D9E8F5/); assert.match(st, /Calibri.*12/);
  assert.match(s, /ySplit="1"[^>]*state="frozen"/); assert.match(s, /paperSize="9" orientation="portrait"/);
  assert.match(s, /fitToWidth="1" fitToHeight="0"/); assert.match(w, /Print_Titles/);
  assert.match(s, /<col min="1" max="1" width="6"/);
});
test('xlsx: họ tên dấu/phẩy/ngoặc kép/&/< và tên bắt đầu bằng = không thành công thức', () => {
  const s = xml(xlsxBytes(SHEET), 'xl/worksheets/sheet1.xml');
  assert.ok(!/<f>/.test(s), 'không có ô công thức nào');
  assert.match(s, /Nguyễn Văn A, "An"/); assert.match(s, /=Nguyễn Thị B/);
  assert.match(s, /a&amp;b&lt;c&gt;/); assert.match(s, /Trần "C" D/);
});
test('xlsx: tên đăng nhập 00123 giữ số 0 (kiểu Văn bản, Consolas)', () => {
  const s = xml(xlsxBytes(SHEET), 'xl/worksheets/sheet1.xml'), st = xml(xlsxBytes(SHEET), 'xl/styles.xml');
  assert.match(s, /<c r="D2" s="3" t="inlineStr"><is><t[^>]*>00123<\/t><\/is><\/c>/);
  assert.match(st, /Consolas/); assert.match(st, /numFmtId="49"/);
});
test('xlsx: 1 em và 50 em đều đủ hàng', () => {
  const one = xlsxBytes({ ...SHEET, rows: [EDGE[0]] });
  assert.equal((xml(one, 'xl/worksheets/sheet1.xml').match(/<row r="/g) || []).length, 2);
  const fifty = xlsxBytes({ ...SHEET, rows: Array.from({ length: 50 }, (_, i) => [i + 1, 'Học sinh ' + (i + 1), '10A1', 'hs.' + (i + 1), 'pass' + (i + 1)]) });
  assert.equal((xml(fifty, 'xl/worksheets/sheet1.xml').match(/<row r="/g) || []).length, 51);
  assert.equal((xml(fifty, 'xl/worksheets/sheet1.xml').match(/<c r="[A-E]51"/g) || []).length, 5);
});
test('xlsx: điểm là số thật, ô trống vẫn có kẻ ô', () => {
  const s = xml(xlsxBytes({ name: 'Bảng điểm', widths: [30, 18, 22, 22], header: ['Họ tên', 'Tên đăng nhập', 'KT 15p', 'Điểm trung bình'], rows: [['Nguyễn Văn A', 'hs.a', 8.5, 8.5], ['Trần Thị B', 'hs.b', null, null]] }), 'xl/worksheets/sheet1.xml');
  assert.match(s, /<c r="C2" s="4"><v>8\.5<\/v><\/c>/);
  assert.match(s, /<c r="C3" s="2"\/>/);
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
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json().catch(() => ({})); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; f.get = p => fetch(B + p, { headers: { cookie: c } }); return f; };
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
test('máy chủ: /xlsx/class và /xlsx/contest trả file thật, điểm là số', async () => {
  for (const p of [`/xlsx/class/${cls}`, `/xlsx/contest/${con}`]) {
    const r = await A.get(p);
    assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
    assert.match(r.headers.get('content-disposition'), /\.xlsx"/);
    const s = xml(Buffer.from(await r.arrayBuffer()), 'xl/worksheets/sheet1.xml');
    assert.match(s, /Nguyễn Văn A, "An"/); assert.match(s, /00123/);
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
