// Đợt 1 lỗi 3 (28/12) — "[object Object]" do kết quả t()/tr() (object Raw
// {__edumax_raw, s} trong public/js/i18n.js) bị ghép vào chuỗi thường thay vì
// dùng tStr(). Chạy một file, không song song:
//   node --test tests/dot1-3.test.mjs
// Phần headless cần playwright-core + chromium đã tải trên máy này; nếu không
// có, phần đó tự bỏ qua (skip) và phần tĩnh + API vẫn chạy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const JS = join(ROOT, 'public/js');
const read = f => readFileSync(join(JS, f), 'utf8');
const jsFiles = () => readdirSync(JS).filter(f => f.endsWith('.js') || f.endsWith('.mjs'));

// ---------- 1. Hợp đồng i18n ----------
test('i18n: t() trả object Raw, tStr() trả chuỗi thường (VI + EN)', async () => {
  const { t, tStr, setLang } = await import('../public/js/i18n.js');
  for (const [lang, minutes] of [['vi', 'phút'], ['en', 'minute']]) {
    await setLang(lang);
    const v = t('core.minutes', { count: 45 });
    assert.equal(typeof v, 'object', `t() ở ${lang} phải trả object Raw`);
    assert.equal(v.__edumax_raw, true);
    assert.equal(typeof v.s, 'string');
    assert.equal(String(v), '[object Object]', 'ép object Raw thành chuỗi ra "[object Object]" — đây chính là lỗi');
    const s = tStr('core.minutes', { count: 45 });
    assert.equal(typeof s, 'string', `tStr() ở ${lang} phải trả chuỗi`);
    assert.ok(s.includes('45') && s.includes(minutes), `tStr() ở ${lang} phải ra "45 ${minutes}…", nhận được ${JSON.stringify(s)}`);
  }
});

// ---------- 2. Scanner tĩnh (bản sao rút gọn của công cụ rà đợt 1) ----------
// Theo dõi template literal + tag của nó; báo t()/tr() (a) bị nối bằng +,
// (b) nằm trong template thường (không phải html``), (c) đưa vào
// toast/textContent/esc/fold/String. Mọi điểm báo đều phải nằm trong ALLOW
// (đã rà tay từng điểm, ghi rõ lý do an toàn trong MANIFEST).
function scanT(src, file) {
  const hits = [];
  const n = src.length;
  let i = 0, line = 1;
  const stack = [];
  const curTplTag = () => { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].kind === 'tpl') return stack[k].tag; return null; };
  const inInterp = () => stack.length && stack[stack.length - 1].kind === 'interp';
  const pushHit = (l, msg) => hits.push({ file, line: l, msg });
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') { line++; i++; continue; }
    const top = stack[stack.length - 1];
    if (top?.kind === 'str') { if (ch === '\\') { i += 2; continue; } if (ch === top.quote) stack.pop(); i++; continue; }
    if (top?.kind === 'tpl') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { stack.pop(); i++; continue; }
      if (ch === '$' && src[i + 1] === '{') { stack.push({ kind: 'interp', brace: 0, line }); i += 2; continue; }
      i++; continue;
    }
    if (ch === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (ch === "'" || ch === '"') { stack.push({ kind: 'str', quote: ch }); i++; continue; }
    if (ch === '`') {
      let j = i - 1; while (j >= 0 && /[\s]/.test(src[j])) j--;
      let tag = null;
      if (j >= 0 && /[A-Za-z0-9_$\]]/.test(src[j])) { let k = j; while (k >= 0 && /[A-Za-z0-9_$\].]/.test(src[k])) k--; tag = src.slice(k + 1, j + 1); }
      stack.push({ kind: 'tpl', tag, line }); i++; continue;
    }
    if (ch === '{' && inInterp()) { stack[stack.length - 1].brace++; i++; continue; }
    if (ch === '}' && inInterp()) {
      if (stack[stack.length - 1].brace === 0) { stack.pop(); i++; continue; }
      stack[stack.length - 1].brace--; i++; continue;
    }
    if (/[A-Za-z_$]/.test(ch) && !/[A-Za-z0-9_$]/.test(src[i - 1] || '')) {
      const m = /^(tr|t)\(/.exec(src.slice(i));
      if (m) {
        const name = m[1];
        let j = i - 1; while (j >= 0 && /[\s]/.test(src[j])) j--;
        if (src[j] === '+') pushHit(line, `'${name}()' bị nối bằng + (vế phải)`);
        let d = 1, k = i + m[0].length, q = null, tpl = false;
        while (k < n && d > 0) {
          const c = src[k];
          if (q) { if (c === '\\') { k += 2; continue; } if (c === q) q = null; k++; continue; }
          if (tpl) { if (c === '\\') { k += 2; continue; } if (c === '`') tpl = false; k++; continue; }
          if (c === "'" || c === '"') q = c; else if (c === '`') tpl = true; else if (c === '(') d++; else if (c === ')') d--;
          k++;
        }
        let k2 = k; while (k2 < n && /[\s]/.test(src[k2])) k2++;
        if (src[k2] === '+') pushHit(line, `'${name}()' bị nối bằng + (vế trái)`);
        const tag = curTplTag();
        if (tag !== 'html') pushHit(line, `'${name}()' trong template ${tag ? '`' + tag + '`' : 'thường'} (không phải html\`\`)`);
        const before = src.slice(Math.max(0, i - 40), i);
        if (/(toast|textContent|innerText)\s*\(?\s*$/.test(before) || /toast\s*\(\s*$/.test(before)) pushHit(line, `'${name}()' đưa vào toast/textContent`);
        if (/(\besc|fold|String)\s*\(\s*$/.test(before)) pushHit(line, `'${name}()' đưa vào ${/(\besc|fold|String)\s*\(/.exec(before)?.[1]}()`);
        i += m[0].length; continue;
      }
    }
    i++;
  }
  return hits;
}

// Mọi điểm scanner báo mà KHÔNG phải lỗi — đã rà tay từng điểm (28/12):
//  - CHỜ CHẤM C (28/12): các dòng allowlist đổi số do thêm mã trước đó —
//    cho-cham.js:149→155 (nhóm chờ duyệt + duyệt hàng loạt), grade-room.js:
//    107→121, 153→167, 154→168 (cờ rời phòng + nút duyệt); nội dung các dòng
//    không đổi, đã rà tay lại: t() làm đối số opts()/put() hoặc trong html``.
//  - t() làm đối số của empty()/auth()/modal()/tabs()/opts()/confirm()/put():
//    các hàm này dựng html`` nên val() bóc Raw an toàn.
//  - helper ts() (teacher.js:14, lop-hoc.js:13, qr.js:5) tự bóc .s.
//  - subOf (cho-cham.js:49) chỉ dùng trong html``.
//  - essay.js: t trong file này là opts.t, và cả hai nơi gọi mountEssayBox
//    (exam.js, student.js) đều truyền t: tStr nên mọi t() đều trả chuỗi.
//  - app.js:102: t() làm đối số modal là an toàn; lỗi raw() bọc đôi đã sửa.
//  - app.js:103: raw(t('auth.register.done_body'...)) là phạm vi agent mục 6.
//  - GỘP ĐỢT 1 (28/12): app.js dãn dòng do mục 2+4 (go() tách 3 trường hợp,
//    ALIASES) nên các điểm allowlist cũ đổi số dòng — đã rà tay lại từng
//    điểm trên cây gộp: 51 = empty(t('common.no_network')) (cũ :43);
//    69 = trang không tìm thấy cho khách, empty(t('app.not_found')) (mới,
//    mục 4); 84 = empty(t('app.not_found')) (cũ :59/:61 gộp lại); 87 = trang
//    cấm, empty(t('app.forbidden'), t('app.forbidden_sub')) (mới, mục 4);
//    89 = empty(t('app.load_failed')) (cũ :61); 127 = loginPage auth(t(), t())
//    (cũ :99); 133 = modal đổi tên, t() làm đối số modal + trong html``
//    (cũ :102, đã bỏ raw() bọc đôi); 134 = regPage auth/modal (cũ :103/:104,
//    đã bỏ raw() ở done_body theo mục 6); 135 = waitPage auth(t() ? :)
//    (cũ :104); 149 = modal tài khoản, t() làm đối số modal (cũ :118).
//    Mọi điểm đều là t() làm đối số của empty()/auth()/modal() (dựng html``
//    nên val() bóc Raw) — không điểm nào ghép chuỗi thường.
const SCAN_ALLOW = new Set([
  'app.js:51', 'app.js:69', 'app.js:84', 'app.js:87', 'app.js:89', 'app.js:127', 'app.js:133', 'app.js:134', 'app.js:135', 'app.js:149',
  'teacher.js:14', 'teacher.js:110', 'teacher.js:193',
  'student.js:124', 'qr.js:5', 'material.js:15', 'lop-hoc.js:13', 'lop-hoc.js:106',
  'lamde.js:82', 'grade-room.js:121', 'grade-room.js:167', 'grade-room.js:168',
  'cho-cham.js:49', 'cho-cham.js:149', 'cho-cham.js:155',
  'arena.js:38', 'arena.js:40', 'arena.js:190',
  'essay.js:319', 'essay.js:320', 'essay.js:435', 'essay.js:436', 'essay.js:492', 'essay.js:532',
]);

test('quét tĩnh: mọi t()/tr() nguy hiểm đều nằm trong allowlist đã rà', () => {
  const hits = [];
  for (const f of jsFiles()) {
    for (const h of scanT(read(f), f)) {
      const k = `${h.file}:${h.line}`;
      if (!SCAN_ALLOW.has(k)) hits.push(`${k} ${h.msg}`);
    }
  }
  assert.deepEqual(hits, [], `điểm nguy hiểm mới ngoài allowlist:\n${hits.join('\n')}\n(Nếu là điểm an toàn thật thì rà tay rồi thêm vào SCAN_ALLOW; nếu là lỗi thì sửa bằng tStr().)`);
  const seen = new Set();
  for (const f of jsFiles()) for (const h of scanT(read(f), f)) seen.add(`${h.file}:${h.line}`);
  const stale = [...SCAN_ALLOW].filter(k => !seen.has(k));
  assert.deepEqual(stale, [], `allowlist có dòng không còn bị báo (dòng đã dịch chuyển hoặc lỗi đã sửa): ${stale.join(', ')} — cập nhật lại SCAN_ALLOW theo số dòng mới.`);
});

// ---------- 3. Mẫu nối/ghép chính xác (không dương tính giả) ----------
// essay.js được miễn: t trong đó là opts.t = tStr (xem test mục 5).
test('quét tĩnh: không còn mẫu nối/ghép chuỗi thường với t()/tr()', () => {
  const PATTERNS = [
    // Lưu ý: (t|tr)\( không có guard sẽ khớp "tr(" bên trong "tStr(" — mọi
    // mẫu dưới đây đều dùng (?<![A-Za-z0-9_$]) như scanner ở mục 2.
    [/\+ *(?<![A-Za-z0-9_$])(t|tr)\(/, 'nối + t()/tr()'],
    [/(?<![A-Za-z0-9_$])(t|tr)\([^()\n]*\) *\+/, 't()/tr() + ...'],
    [/textContent\s*=\s*(?<![A-Za-z0-9_$])(t|tr)\(/, 'textContent = t()'],
    [/innerText\s*=\s*(?<![A-Za-z0-9_$])(t|tr)\(/, 'innerText = t()'],
    [/document\.title\s*=\s*(?<![A-Za-z0-9_$])(t|tr)\(/, 'document.title = t()'],
    [/setAttribute\([^)]*(?<![A-Za-z0-9_$])(t|tr)\(/, 'setAttribute(..., t()'],
    [/(^|[^A-Za-z])toast\((?<![A-Za-z0-9_$])(t|tr)\(/, 'toast(t()'],
    [/escA\((?<![A-Za-z0-9_$])(t|tr)\(/, 'escA(t()'],
    [/[^A-Za-z]esc\((?<![A-Za-z0-9_$])(t|tr)\(/, 'esc(t()'],
    [/new Error\((?<![A-Za-z0-9_$])(t|tr)\(/, 'Error(t()'],
    [/raw\((?<![A-Za-z0-9_$])(t|tr)\(/, 'raw(t() — bọc đôi Raw'],
    [/rawHtml\((?<![A-Za-z0-9_$])(t|tr)\(/, 'rawHtml(t()'],
  ];
  const bad = [];
  for (const f of jsFiles()) {
    if (f === 'essay.js') continue; // t = opts.t = tStr ở cả hai nơi gọi
    for (const [i, line] of read(f).split('\n').entries()) {
      // app.js:103 raw(t('auth.register.done_body'...)) là phạm vi agent mục 6.
      const l = line.includes("raw(t('auth.register.done_body'") ? line.replace("raw(t('auth.register.done_body'", "raw(tStr('auth.register.done_body'") : line;
      for (const [re, what] of PATTERNS) if (re.test(l)) bad.push(`${f}:${i + 1} ${what}: ${l.trim().slice(0, 140)}`);
    }
  }
  assert.deepEqual(bad, [], `mẫu nguy hiểm còn sót:\n${bad.join('\n')}`);
});

// ---------- 4. Các điểm đã sửa dùng tStr ----------
// Mỗi mục: [file, dòng neo duy nhất, dạng đã sửa phải có trên dòng đó,
// regex dạng lỗi cũ không được khớp trên dòng đó]. Kiểm theo dòng (không
// kiểm toàn file) vì cùng một khóa có thể xuất hiện an toàn ở chỗ khác —
// vd t('auth.login.show_pass') còn dùng đúng trong template html`` của PW().
const FIXED_SITES = [
  ['teacher.js', 'c.sets[0]?.duration', "tStr('core.minutes', { count: c.sets[0]?.duration })", /(?<![\w$])t\('core\.minutes', \{ count: c\.sets\[0\]\?\.\duration \}\)/],
  ['teacher.js', "count: r.extra", "tStr('core.minutes', { count: r.extra })", /(?<![\w$])t\('core\.minutes', \{ count: r\.extra \}\)/],
  ['teacher.js', 'cho_cham.filter_pending', "tStr('cho_cham.filter_pending') + ' ('", /(?<![\w$])t\('cho_cham\.filter_pending'\) \+ ' \('/],
  ['teacher.js', 'material.questions_count', "tStr('material.questions_count', { count: s.count })", /(?<![\w$])t\('material\.questions_count', \{ count: s\.count \}\)/],
  ['teacher.js', 'count: s.duration', "tStr('core.minutes', { count: s.duration })", /(?<![\w$])t\('core\.minutes', \{ count: s\.duration \}\)/],
  ['collab.js', 'collab.bam_chia_nhom', "tStr('collab.bam_chia_nhom')", /(?<![\w$])tr\('collab\.bam_chia_nhom'\)/],
  ['golden.js', 'daily.grade_n', "tStr('daily.grade_n', { grade: c.grade })", /(?<![\w$])t\('daily\.grade_n', \{ grade: c\.grade \}\)/],
  ['app.js', 'auth.renamed.body', "t('auth.renamed.body', { username: rawHtml(", /raw\(t\('auth\.renamed\.body'/],
  ['app.js', "setAttribute('aria-label', s ?", "tStr('auth.login.hide_pass')", /(?<![\w$])t\('auth\.login\.hide_pass'\)/],
  ['app.js', "setAttribute('aria-label', s ?", "tStr('auth.login.show_pass')", /(?<![\w$])t\('auth\.login\.show_pass'\)/],
  ['rubrics.js', 'cho_cham.save_next', "tStr('cho_cham.save_next')", /(?<![\w$])t\('cho_cham\.save_next'\)/],
  ['exam.js', 'exam.auto_part', "tStr('exam.auto_part', { score: num(r.auto) })", /(?<![\w$])t\('exam\.auto_part', \{ score: num\(r\.auto\) \}\)/],
];
test('các điểm đã sửa dùng tStr (không còn dạng t() cũ trên dòng đó)', () => {
  for (const [f, anchor, good, badRe] of FIXED_SITES) {
    const lines = read(f).split('\n').filter(l => l.includes(anchor));
    assert.ok(lines.length >= 1, `${f} không còn dòng neo: ${anchor}`);
    assert.ok(lines.some(l => l.includes(good)), `${f} dòng neo ${JSON.stringify(anchor)} thiếu dạng đã sửa: ${good}`);
    const bad = lines.filter(l => badRe.test(l));
    assert.deepEqual(bad, [], `${f} dòng neo ${JSON.stringify(anchor)} còn dạng lỗi cũ: ${bad.map(l => l.trim().slice(0, 160)).join(' | ')}`);
  }
});

// ---------- 5. essay.js an toàn vì cả hai nơi gọi đều truyền t: tStr ----------
test('essay.js: mountEssayBox nhận t: tStr ở cả hai nơi gọi', () => {
  for (const f of ['exam.js', 'student.js']) {
    assert.match(read(f), /mountEssayBox\([\s\S]{0,220}t: tStr/, `${f} phải truyền t: tStr cho mountEssayBox (nếu truyền t thì mọi escA(t())/toast(t()) trong essay.js đều in "[object Object]")`);
  }
});

// ---------- 6. Cơ chế raw(t()) bọc đôi (tiến trình riêng) ----------
test('cơ chế: raw(t()) bọc đôi ra "[object Object]", t() trong html`` thì an toàn', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tests/dot1-3-raw-check.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, `dot1-3-raw-check.mjs thất bại:\n${r.stdout}\n${r.stderr}`);
  assert.ok(r.stdout.includes('DOT1-3-RAW-OK'));
});

// ---------- 7. Máy chủ thử + API ----------
// Spawn máy chủ thật với DATA_DIR tạm (theo mẫu tests/lam-de.test.mjs).
const PORT = 4480 + Math.floor(Math.random() * 9);
const DATA = mkdtempSync(join(tmpdir(), 'dot1-3-test-'));
const BASE = `http://127.0.0.1:${PORT}`;
const PASS = 'matkhau-kiem-thu';
let server, seed = {};

const client = () => {
  let c = '';
  const f = async (n, d = {}) => {
    const r = await fetch(`${BASE}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    const s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${n}: ${r.status} ${j.error || ''}`);
    return j;
  };
  f.cookie = () => c;
  return f;
};

async function seedAll() {
  const admin = client(), gv = client(), s1 = client(), s2 = client();
  const mc = i => ({ id: 'm' + i, type: 'mc', text: 'Câu trắc nghiệm ' + i, options: ['a', 'b', 'c', 'd'], answer: i % 4 });
  const tf = i => ({ id: 't' + i, type: 'tf', text: 'Câu đúng sai ' + i, options: ['ý 1', 'ý 2', 'ý 3', 'ý 4'], answer: [true, false, true, false] });
  const QA = [...Array(24).keys()].map(i => mc(i + 1)).concat([1, 2, 3, 4].map(i => tf(i)));
  const QB = [...Array(24).keys()].map(i => mc(i + 1));
  await admin('login', { username: 'admin', pass: PASS });
  await admin('changePassword', { old: PASS, pass: PASS + '1' });
  const { pass } = await admin('createUser', { username: 'gv.test', name: 'GV Test', role: 'teacher' });
  await gv('login', { username: 'gv.test', pass });
  await gv('changePassword', { old: pass, pass: PASS });
  const cls = (await gv('saveClass', { name: '12A1', grade: 12 })).id;
  const code = (await gv('classDetail', { id: cls })).code;
  for (const [c, u] of [[s1, 'hs.mot'], [s2, 'hs.hai']]) {
    await c('register', { username: u, name: 'HS ' + u, pass: PASS, code });
    await c('login', { username: u, pass: PASS });
    await gv('approveMember', { class_id: cls, user_id: (await c('me')).id, ok: true });
  }
  const sid = (await gv('subjects')).find(s => s.name === 'Tin học').id;
  const exA = (await gv('saveExam', { title: 'Đề kiểm tra Tin 12', subject_id: sid, grade: 12, duration: 45, questions: QA, groups: { mc: 6, tf: 4 }, status: 'ready' })).id;
  const exB = (await gv('saveExam', { title: 'Đề kiểm tra phụ', subject_id: sid, grade: 12, duration: 30, questions: QB, groups: { mc: 10 }, status: 'ready' })).id;
  const ct1 = (await gv('createContest', { title: 'Kiểm tra giữa kỳ', class_ids: [cls], sets: [{ exam_id: exA }], max_attempts: 2, monitor: 'log', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: {} })).id;
  const ct2 = (await gv('createContest', { title: 'Kiểm tra 2 bộ đề', class_ids: [cls], sets: [{ exam_id: exA }, { exam_id: exB }], max_attempts: 2, monitor: 'full', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: {} })).id;
  const code1 = (await gv('monitor', { id: ct1 })).code;
  const a1 = await s1('startAttempt', { set_id: (await s1('contestInfo', { code: code1 })).sets[0].id, agree: true });
  const att1 = await s1('attempt', { id: a1.id });
  const t = Date.now();
  await s1('saveAttempt', { id: a1.id, changes: att1.questions.map(q => q.type === 'mc' ? { id: q.id, v: +String(q.text).replace(/\D+/g, '') % 4, t } : { id: q.id, v: [true, false, true, false], t }) });
  await s1('submitAttempt', { id: a1.id });
  const a2 = await s2('startAttempt', { set_id: (await s2('contestInfo', { code: code1 })).sets[0].id, agree: true });
  // Thêm giờ cho HS đã nộp (nhánh teacher.js:371) + dự án Collab chưa chia nhóm.
  const u1 = (await s1('me')).id;
  await gv('setExtraTime', { contest_id: ct1, user_id: u1, minutes: 15 });
  const proj = await gv('saveProject', { class_id: cls, title: 'Dự án thử chưa chia nhóm', goal: 'Mục tiêu thử', product: 'Sản phẩm thử', criteria: ['Tiêu chí 1', 'Tiêu chí 2'], due: null });
  // Đề tự luận: lượt đã nộp nhưng chưa chấm (score null — nhánh exam.js:300).
  const exE = (await gv('saveExam', { title: 'Đề tự luận thử', subject_id: sid, grade: 12, duration: 60, questions: [{ id: 'e1', type: 'essay', text: 'Trình bày vai trò của mạng máy tính.', guide: 'Nêu khái niệm, vai trò.', pts: 10 }], groups: { essay: 10 }, status: 'ready' })).id;
  const ctE = (await gv('createContest', { title: 'Kiểm tra tự luận', class_ids: [cls], sets: [{ exam_id: exE }], max_attempts: 2, monitor: 'none', reveal: 'after', open_at: Date.now() - 36e5, close_at: Date.now() + 4 * 36e5, config: {} })).id;
  const codeE = (await gv('monitor', { id: ctE })).code;
  const aE = await s1('startAttempt', { set_id: (await s1('contestInfo', { code: codeE })).sets[0].id, agree: true });
  // Phải có đáp án tự luận thì bài mới "chờ chấm" (score null); nộp trắng thì
  // máy chấm auto = 0 và score = 0, không vào nhánh exam.js:300. Lưu ý:
  // saveExam cấp lại id câu hỏi nên phải lấy id thật từ attempt, không dùng 'e1'.
  const attE = await s1('attempt', { id: aE.id });
  const qE = attE.questions.find(q => q.type === 'essay');
  await s1('saveAttempt', { id: aE.id, changes: [{ id: qE.id, v: 'Mạng máy tính giúp các máy trao đổi dữ liệu với nhau.', t: Date.now() }] });
  await s1('submitAttempt', { id: aE.id });
  // Học sinh thứ ba để đổi tên (modal app.js:102) — đổi tên chặn khi đang làm bài nên dùng em chưa thi.
  const { pass: p3 } = await admin('createUser', { username: 'hs.ba', name: 'HS Ba', role: 'student', dob: '01/01/2010' });
  const s3 = client();
  await s3('login', { username: 'hs.ba', pass: p3 });
  const u3 = (await s3('me')).id;
  await admin('renameApply', { rows: [{ id: u3, newUsername: 'hs.ba.moi' }] });
  seed = { gv, s1, admin, cls, exA, exB, ct1, ct2, attSubmitted: a1.id, attDoing: a2.id, attEssay: aE.id, proj: proj.id, u3, pass3: p3 };
}

test.before(async () => {
  server = spawn(process.execPath, [join(ROOT, 'server/index.mjs')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: PASS }, stdio: 'ignore',
  });
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch {}
    if (Date.now() - t0 > 15000) throw new Error('máy chủ thử không khởi động được');
    await new Promise(r => setTimeout(r, 200));
  }
  await seedAll();
});
test.after(() => { try { server?.kill('SIGTERM'); } catch {} try { rmSync(DATA, { recursive: true, force: true }); } catch {} });

test('API: dữ liệu nuôi các render đã sửa có đúng hình dạng', async () => {
  const { gv, s1, ct1, ct2, proj, attEssay } = seed;
  const contests = await gv('contests');
  const c1 = contests.find(c => c.id === ct1), c2 = contests.find(c => c.id === ct2);
  assert.ok(c1 && c2, 'phải có cả hai kỳ thi');
  assert.equal(c1.sets[0].duration, 45, 'kỳ thi 1 bộ đề: sets[0].duration nuôi teacher.js:329');
  assert.equal(c2.sets.length, 2, 'kỳ thi 2 bộ đề: sets.length > 1');
  const mon = await gv('monitor', { id: ct1 });
  assert.ok(mon.sets[0].count > 0 && mon.sets[0].duration === 45, 'monitor.sets nuôi teacher.js:376');
  const done = mon.rows.find(r => r.submitted && r.score !== null);
  const doing = mon.rows.find(r => !r.submitted);
  assert.ok(done, 'monitor phải có một hàng đã nộp');
  assert.ok(doing, 'monitor phải có một hàng đang làm');
  assert.equal(done.extra, 15, 'hàng đã nộp có extra=15 (nhánh teacher.js:371)');
  assert.equal(mon.rows.filter(r => r.submitted && r.score === null).length, 0, 'bộ lọc chờ chấm đếm 0 ở kỳ thi này (nhánh teacher.js:375)');
  const p = await gv('collabProject', { id: proj });
  assert.deepEqual(p.groups, [], 'dự án Collab chưa chia nhóm: groups=[] (nhánh collab.js:54)');
  const r = await gv('result', { id: attEssay });
  assert.equal(r.score, null, 'bài tự luận chưa chấm: score null');
  assert.ok(r.submitted, 'bài tự luận đã nộp (nhánh exam.js:300)');
});

test('API: xuất CSV/XLSX kỳ thi và thông báo không chứa "[object Object]"', async () => {
  const { gv, s1, ct1 } = seed;
  for (const [path, label] of [[`/csv/contest/${ct1}?sep=,`, 'CSV'], [`/xlsx/contest/${ct1}`, 'XLSX']]) {
    const r = await fetch(`${BASE}${path}`, { headers: { cookie: gv.cookie() } });
    assert.equal(r.status, 200, `${label} phải trả 200`);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.ok(!buf.toString('latin1').includes('[object Object]'), `${label} kỳ thi chứa "[object Object]"`);
  }
  for (const [c, who] of [[gv, 'GV'], [s1, 'HS']]) {
    const n = await c('notices');
    assert.ok(!JSON.stringify(n).includes('[object Object]'), `thông báo của ${who} chứa "[object Object]"`);
  }
});

// ---------- 8. Headless (bỏ qua nếu máy không có playwright/chromium) ----------
function resolvePlaywright() {
  const req = createRequire(import.meta.url);
  const candidates = [];
  if (process.env.PLAYWRIGHT_CORE_PATH) candidates.push(process.env.PLAYWRIGHT_CORE_PATH);
  candidates.push(join(process.env.HOME || '', 'pwtest/node_modules/playwright-core'));
  for (const base of candidates) {
    try { return { pw: req(join(base, 'package.json')) && req(base), base }; } catch {}
  }
  try { return { pw: req('playwright-core') }; } catch { return null; }
}
function findChromium() {
  const dir = join(process.env.HOME || '', '.cache/ms-playwright');
  try {
    for (const d of readdirSync(dir)) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
        const p = join(dir, d, sub);
        if (existsSync(p)) return p;
      }
    }
  } catch {}
  return null;
}

test('headless: danh sách Kỳ thi + theo dõi thi + Collab + kết quả tự luận không còn "[object Object]" (VI/EN, 390/1440)', async (t) => {
  const resolved = resolvePlaywright();
  const exe = findChromium();
  if (!resolved?.pw || !exe) { t.skip('không có playwright-core/chromium trên máy này — chạy kiểm headless tay bằng /tmp/dot1-3/check.mjs'); return; }
  const { chromium } = resolved.pw;
  const { gv, s1, ct1, proj, attEssay } = seed;
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ name: 'edumax', value: gv.cookie().split('=')[1], url: BASE }]);
    const check = async (hash, width, lang) => {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}/${lang === 'en' ? '?lang=en' : ''}${hash}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#main', { timeout: 10000 });
      await page.waitForTimeout(800);
      const text = await page.evaluate(() => document.querySelector('#main')?.innerText || '');
      const hScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      await page.close();
      return { text, errors, hScroll };
    };
    const noObj = (text, where) => assert.ok(!text.includes('[object Object]'), `${where} còn "[object Object]": ${text.slice(0, 300)}`);
    // Danh sách Kỳ thi — VI 1440 + 390, EN 1440
    for (const [w, lang] of [[1440, 'vi'], [390, 'vi'], [1440, 'en']]) {
      const { text, errors, hScroll } = await check('#/ky-thi', w, lang);
      noObj(text, `#/ky-thi ${w}px ${lang}`);
      assert.deepEqual(errors, [], `#/ky-thi ${w}px ${lang} có lỗi JS: ${errors.join('; ')}`);
      assert.equal(hScroll, false, `#/ky-thi ${w}px ${lang} bị kéo ngang`);
      assert.ok(lang === 'en' ? text.includes('minutes') : text.includes('phút'), `#/ky-thi ${lang} phải hiện thời lượng (${lang === 'en' ? 'minutes' : 'phút'})`);
    }
    // Theo dõi thi — VI 1440 + 390, EN 1440
    for (const [w, lang] of [[1440, 'vi'], [390, 'vi'], [1440, 'en']]) {
      const { text, errors, hScroll } = await check(`#/ky-thi/${ct1}`, w, lang);
      noObj(text, `monitor ${w}px ${lang}`);
      assert.deepEqual(errors, [], `monitor ${w}px ${lang} có lỗi JS: ${errors.join('; ')}`);
      assert.equal(hScroll, false, `monitor ${w}px ${lang} bị kéo ngang`);
      assert.ok(text.includes(lang === 'en' ? '(0)' : 'Chờ chấm (0)'), `monitor ${lang} phải hiện nút lọc chờ chấm`);
      assert.ok(lang === 'en' ? text.includes('questions') : text.includes('câu'), `monitor ${lang} phải hiện số câu`);
      assert.ok(text.includes('+15'), 'monitor phải hiện thêm giờ +15 phút (nhánh teacher.js:371)');
    }
    // Collab chưa chia nhóm — VI 1440 + 390, EN 1440
    for (const [w, lang] of [[1440, 'vi'], [390, 'vi'], [1440, 'en']]) {
      const { text, errors, hScroll } = await check(`#/du-an/${proj}`, w, lang);
      noObj(text, `collab ${w}px ${lang}`);
      assert.deepEqual(errors, [], `collab ${w}px ${lang} có lỗi JS: ${errors.join('; ')}`);
      assert.equal(hScroll, false, `collab ${w}px ${lang} bị kéo ngang`);
      if (lang === 'vi') assert.ok(text.includes('Chưa chia nhóm.') && text.includes('Bấm “Chia nhóm”'), 'collab VI phải hiện câu chưa chia nhóm + gợi ý bấm Chia nhóm');
    }
    // Kết quả bài tự luận chưa chấm (nhánh exam.js:300) — VI + EN
    for (const lang of ['vi', 'en']) {
      const { text, errors } = await check(`#/ket-qua/${attEssay}`, 1440, lang);
      noObj(text, `kết quả tự luận ${lang}`);
      assert.deepEqual(errors, [], `kết quả tự luận ${lang} có lỗi JS`);
      assert.ok(text.includes(lang === 'en' ? 'Auto-graded part' : 'Phần tự động'), `kết quả tự luận ${lang} phải hiện phần tự động`);
    }
    // Nút mắt đăng nhập (app.js:112): aria-label phải là chữ, không phải "[object Object]"
    // (dùng context mới CHƯA đăng nhập — đã đăng nhập thì trang đăng nhập tự chuyển về Tổng quan)
    const ctxLogin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const lp = await ctxLogin.newPage();
    await lp.goto(`${BASE}/#/dang-nhap`, { waitUntil: 'domcontentloaded' });
    await lp.waitForSelector('[data-g="eye"]', { timeout: 10000 });
    await lp.click('[data-g="eye"]');
    const aria = await lp.evaluate(() => document.querySelector('[data-g="eye"]')?.getAttribute('aria-label'));
    assert.ok(aria && !aria.includes('[object Object]'), `aria-label nút mắt là ${JSON.stringify(aria)}`);
    assert.equal(aria, 'Ẩn mật khẩu', 'sau khi bấm mắt, aria-label phải là "Ẩn mật khẩu"');
    await lp.close();
    await ctxLogin.close();
    // Modal đổi tên (app.js:102): đăng nhập bằng tên cũ sau khi đổi tên
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const rp = await ctx2.newPage();
    await rp.goto(`${BASE}/#/dang-nhap`, { waitUntil: 'domcontentloaded' });
    await rp.fill('input[name="username"]', 'hs.ba');
    await rp.fill('input[name="pass"]', seed.pass3);
    await rp.click('button.btn.pri');
    await rp.waitForSelector('.modal', { timeout: 10000 }).catch(() => {});
    await rp.waitForTimeout(600);
    const modalText = await rp.evaluate(() => document.querySelector('.modal')?.innerText || document.body.innerText);
    assert.ok(modalText.includes('hs.ba.moi'), `modal đổi tên phải hiện tên mới hs.ba.moi, nhận được: ${modalText.slice(0, 300)}`);
    assert.ok(!modalText.includes('[object Object]'), `modal đổi tên còn "[object Object]": ${modalText.slice(0, 300)}`);
    await ctx2.close();
    void s1;
  } finally {
    await browser.close();
  }
});
