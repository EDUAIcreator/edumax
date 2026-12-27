// Song ngữ VI/EN (phần a): parity hai từ điển + khung i18n + mã lỗi máy chủ.
// Chạy trên máy chủ thật với DATA_DIR tạm; không chạm dữ liệu thật.
// Lưu ý: không import public/js/core.js ở đây — file đó cần document/addEventListener
// (trình duyệt), còn public/js/i18n.js cố tình không phụ thuộc core.js.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import vi from '../public/i18n/vi.js'; import en from '../public/i18n/en.js';
import { t, tStr, tHtml, setLang, getLang, initLang, langQueryOverride, I18N_UI_ENABLED, errText, fmtDate, fmtTime, fmtScore, fmtNum, parseScore, rawHtml } from '../public/js/i18n.js';

const varsOf = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
/* Chữ có dấu tiếng Việt — liệt kê tường minh (không dùng dải À-ỹ vì dải đó
 * nuốt cả chữ Hy Lạp π, √… trong SVG trang đăng nhập). */
const VI = /[àáâãèéêìíòóôõùúăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸ]/;

/* ---------- Parity hai từ điển ---------- */
test('từ điển: vi và en đủ cùng khóa', () => {
  const vk = Object.keys(vi).sort(), ek = Object.keys(en).sort();
  assert.deepEqual(ek, vk, 'khóa thiếu/thừa: ' + JSON.stringify({ chi_co_vi: vk.filter(k => !en[k]), chi_co_en: ek.filter(k => !vi[k]) }));
  assert.ok(vk.length >= 80, 'phần (a) phải có ít nhất 80 khóa, hiện có ' + vk.length);
});
test('từ điển: cùng biến trong từng câu; số ít/số nhiều đủ cặp', () => {
  for (const k of Object.keys(vi)) {
    assert.deepEqual(varsOf(en[k]), varsOf(vi[k]), 'biến khác nhau ở khóa ' + k + ': vi=' + varsOf(vi[k]) + ' en=' + varsOf(en[k]));
    assert.ok(!/TODO|XXX|lorem/i.test(en[k]), 'bản Anh còn placeholder ở khóa ' + k);
  }
  for (const k of Object.keys(vi)) {
    if (k.endsWith('_one')) assert.ok(vi[k.replace('_one', '_other')] !== undefined, 'thiếu _other cho ' + k);
    if (k.endsWith('_other')) assert.ok(vi[k.replace('_other', '_one')] !== undefined, 'thiếu _one cho ' + k);
  }
});
test('từ điển: bản Anh không còn chữ tiếng Việt; thuật ngữ thống nhất', () => {
  /* Ngoại lệ: bản Anh giữ nguyên mã định dạng tiếng Việt mà bộ đọc Word/parser
   * yêu cầu đúng từng ký tự (ĐÁP ÁN, TỰ LUẬN, "Câu 1.", tên cột Đề/Ý/Mức độ,
   * PHẦN CHUNG, Câu | Nội dung | Điểm) — dịch các mã này sẽ làm sai hướng dẫn. */
  const FORMAT_CODE_KEYS = new Set(['examedit.paste_help', 'examedit.paste_none', 'examedit.tag_paste_help_b', 'examedit.word_essay_e', 'examedit.word_h8', 'examedit.word_none']);
  for (const [k, s] of Object.entries(en)) if (!FORMAT_CODE_KEYS.has(k)) assert.ok(!VI.test(s), 'bản Anh còn tiếng Việt ở khóa ' + k + ': ' + s);
  assert.match(en['auth.login.title'], /EduMax/);
  assert.equal(en['common.questions_one'], '{count} question');
  assert.equal(en['common.questions_other'], '{count} questions');
});

/* ---------- Hàm t() / tStr() ---------- */
// tStr() trả chuỗi thường (toast, textContent, setAttribute); t() bọc kết quả
// trong rawHtml để chèn vào template html`` mà không bị escape lần hai.
test('t(): số ít/số nhiều, escape biến, rawHtml, không bao giờ hiện tên khóa', async () => {
  await setLang('en');
  assert.equal(tStr('common.questions', { count: 1 }), '1 question');
  assert.equal(tStr('common.questions', { count: 5 }), '5 questions');
  assert.equal(tStr('auth.wait.pending_sub', { name: '<script>alert(1)</script>' }), 'Hi <script>alert(1)</script>. Your account has been sent to your teacher or an admin. Please come back after it is approved.', 'tStr() để biến thô (toast/textContent không giải entity)');
  assert.equal(tHtml('auth.wait.pending_sub', { name: '<script>alert(1)</script>' }), 'Hi &lt;script&gt;alert(1)&lt;/script&gt;. Your account has been sent to your teacher or an admin. Please come back after it is approved.', 'tHtml() escape biến (xây HTML bằng template thường)');
  // t() KHÔNG escape biến (trả Raw, html`` không escape lại): nội dung người
  // dùng phải esc() trước khi đưa vào t() — assertion này khóa hành vi đó lại.
  assert.deepEqual(t('auth.wait.pending_sub', { name: '<b>x</b>' }), { __edumax_raw: true, s: 'Hi <b>x</b>. Your account has been sent to your teacher or an admin. Please come back after it is approved.' }, 't() để biến thô — caller phải esc() nội dung người dùng');
  assert.equal(tStr('auth.register.un_preview', { username: rawHtml('<b class="mono">doduybinh1104</b>') }), 'Your username will be <b class="mono">doduybinh1104</b> — please save it.');
  assert.equal(tStr('khong.co.khoa.nay'), '', 'thiếu khóa phải trả chuỗi rỗng, không hiện tên khóa');
  assert.deepEqual(t('common.questions', { count: 1 }), { __edumax_raw: true, s: '1 question' });
  await setLang('vi');
  assert.equal(tStr('common.questions', { count: 1 }), '1 câu hỏi');
  assert.equal(tStr('common.questions', { count: 5 }), '5 câu hỏi');
  assert.deepEqual(t('common.questions', { count: 1 }), { __edumax_raw: true, s: '1 câu hỏi' });
  assert.equal(getLang(), 'vi');
});
test('t(): thiếu bản Anh thì hiện tiếng Việt', async () => {
  const k = 'auth.login.title', saved = en[k];
  delete en[k]; // xóa khỏi từ điển Anh đã tải (cùng object mà i18n.js đang dùng)
  try { await setLang('en'); assert.equal(tStr(k), vi[k]); } finally { en[k] = saved; await setLang('vi'); }
});
test('errText(): dịch theo mã lỗi; thiếu mã thì dùng câu máy chủ', async () => {
  await setLang('en');
  assert.equal(errText({ errCode: 'auth_invalid', message: 'Sai tên đăng nhập hoặc mật khẩu.' }), 'Wrong username or password.');
  assert.equal(errText({ errCode: 'auth_username_taken', vars: { username: 'hs.mot' }, message: 'Tên đăng nhập "hs.mot" đã có người dùng.' }), 'Username "hs.mot" is already taken.');
  assert.equal(errText({ message: 'Câu máy chủ lạ.' }), 'Câu máy chủ lạ.');
  assert.equal(errText({ errCode: 'khong_co_ma', message: 'Câu máy chủ.' }), 'Câu máy chủ.');
  await setLang('vi');
  assert.equal(errText({ errCode: 'auth_invalid', message: 'Sai tên đăng nhập hoặc mật khẩu.' }), 'Sai tên đăng nhập hoặc mật khẩu.');
});

/* ---------- Ngày, giờ, số ---------- */
test('ngày/giờ/số: VI và EN, luôn giờ Việt Nam, không dùng kiểu 12/26/2026', async () => {
  const ts = Date.parse('2026-12-26T20:15:00+07:00');
  await setLang('vi');
  assert.equal(fmtDate(ts), '26/12/2026'); assert.equal(fmtTime(ts), '20:15');
  assert.equal(fmtScore(8.5), '8,5 điểm'); assert.equal(fmtScore(1), '1 điểm'); assert.equal(fmtNum(8.5), '8,5');
  await setLang('en');
  assert.equal(fmtDate(ts), '26 Dec 2026'); assert.equal(fmtTime(ts), '20:15');
  assert.equal(fmtScore(8.5), '8.5 points'); assert.equal(fmtScore(1), '1 point'); assert.equal(fmtNum(8.5), '8.5');
  assert.ok(!fmtDate(ts).startsWith('12/26'), 'không dùng kiểu tháng/ngày Mỹ');
  await setLang('vi');
});
test('parseScore(): ô nhập điểm nhận cả 8,5 và 8.5', () => {
  assert.equal(parseScore('8,5'), 8.5); assert.equal(parseScore('8.5'), 8.5); assert.equal(parseScore(' 10 '), 10);
  assert.equal(parseScore(''), null); assert.equal(parseScore('x'), null); assert.equal(parseScore(null), null);
});

/* ---------- Không còn chữ Việt viết cứng trong mã giao diện phần (a) ---------- */
test('phần (a): trang xác thực trong app.js không còn chữ Việt viết cứng', () => {
  const src = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const region = src.slice(src.indexOf('const PW = '), src.indexOf('async function palette()'));
  assert.ok(region.length > 1000, 'không tìm thấy đoạn trang xác thực trong app.js');
  const noComments = region.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const m = noComments.match(VI);
  assert.ok(!m, 'còn chữ tiếng Việt viết cứng trong đoạn trang xác thực: ' + JSON.stringify(noComments.slice(Math.max(0, noComments.search(VI) - 60), noComments.search(VI) + 60)));
  // Các chuỗi xác thực phải nằm trong từ điển, không nằm trong app.js:
  for (const s of ['Chào mừng đến EduMax', 'Đăng ký tài khoản học sinh', 'Quên mật khẩu?', 'Hai mật khẩu chưa khớp.']) assert.ok(!noComments.includes(s), 'chuỗi "' + s + '" còn viết cứng trong app.js');
  for (const s of ['Chào mừng đến EduMax', 'Hai mật khẩu chưa khớp.']) assert.ok(Object.values(vi).includes(s), 'chuỗi "' + s + '" phải có trong từ điển vi.js');
});

/* ---------- Fragment từ điển: parity vi/en từng fragment ---------- */
/* Phạm vi theo scripts/i18n-scope.json: mỗi commit (b)/(c)/(d) chỉ mang
 * fragment trong phạm vi của nó; test bỏ qua fragment chưa tới lượt (file
 * chưa có trong cây) để commit từng phần vẫn tự nhất quán. */
test('fragment từ điển: mỗi fragment đủ khóa vi/en, cùng biến', async () => {
  const { default: v } = await import('../public/i18n/vi.js'), { default: e } = await import('../public/i18n/en.js');
  const scope = JSON.parse(readFileSync(new URL('../scripts/i18n-scope.json', import.meta.url), 'utf8'));
  const frags = scope.fragments;
  for (const f of frags) {
    const { default: frag } = await import(`../public/i18n/frag.${f}.js`);
    const vk = Object.keys(frag.vi).sort(), ek = Object.keys(frag.en).sort();
    assert.deepEqual(ek, vk, `frag.${f}: khóa EN phải khớp khóa VI (thiếu/thừa: ` + JSON.stringify(vk.filter(k => !ek.includes(k))) + ' / ' + JSON.stringify(ek.filter(k => !vk.includes(k))) + ')');
    for (const k of vk) assert.deepEqual(varsOf(frag.en[k]), varsOf(frag.vi[k]), `frag.${f}.${k}: biến EN phải khớp VI`);
  }
  assert.ok(Object.keys(v).length >= 200, 'từ điển gộp phải có ít nhất 200 khóa sau (b)(c)(d)');
});

/* ---------- Không còn chữ Việt viết cứng trong public/js (theo phạm vi) ---------- */
/* Chỉ quét file trong scripts/i18n-scope.json: mỗi commit (b)/(c)/(d) mở
 * rộng phạm vi theo đúng file nó mang; file ngoài phạm vi chưa được khẳng
 * định. Khi (d) xong, phạm vi là toàn bộ public/js. */
test('quét public/js trong phạm vi: không còn chữ Việt viết cứng ngoài allowlist', async () => {
  const { scanLiterals, sentencesOf } = await import('../scripts/i18n-extract.mjs');
  const allow = JSON.parse(readFileSync(new URL('../scripts/i18n-allowlist.json', import.meta.url), 'utf8'));
  const scope = JSON.parse(readFileSync(new URL('../scripts/i18n-scope.json', import.meta.url), 'utf8'));
  const allowed = (file, text) => allow.some(a => file.endsWith(a.file) && a.text === text);
  const left = [];
  for (const f of scope.files) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const lit of scanLiterals(src)) for (const s of sentencesOf(lit)) if (!allowed(f, s.text)) left.push(f + ':' + lit.line + ' ' + JSON.stringify(s.text));
  }
  assert.equal(left.length, 0, 'còn chữ Việt viết cứng ngoài allowlist:\n' + left.slice(0, 30).join('\n'));
});

/* ---------- Máy chủ: {code, vars, vi} + lưu ngôn ngữ theo tài khoản ---------- */
const PORT = 4700 + Math.floor(Math.random() * 40), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-i18n-')); let srv;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
before(async () => { srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-kiem-thu' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r())); });
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
test('máy chủ: lỗi đăng nhập/đăng ký trả {code, vars, vi}', async () => {
  const c = client();
  const bad = await c.no('login', { username: 'khongco', pass: 'x' });
  assert.equal(bad.code, 'auth_invalid'); assert.match(bad.error, /Sai tên đăng nhập/);
  const short = await c.no('register', { name: 'Học Sinh', dob: '11/10/2011', pass: 'ngan' });
  assert.equal(short.code, 'auth_pass_short');
  const noDob = await c.no('registerPreview', { name: 'Học Sinh', dob: '' });
  assert.equal(noDob.code, 'auth_dob_required');
  const first = await c('register', { name: 'Học Sinh Một', dob: '11/10/2011', pass: 'matkhau-kiem-thu' });
  assert.equal(first.username, 'hocsinhmot1110'); // đăng ký lần đầu phải thành công
  // Đăng ký trùng tên TỰ ĐỘNG thì được cấp tên khác (thêm hậu tố) — không lỗi.
  // Lỗi trùng tên chỉ xảy ra khi nhập tên tay:
  await c('register', { username: 'hs.dup', name: 'Học Sinh Dup', pass: 'matkhau-kiem-thu' });
  const dup = await c.no('register', { username: 'hs.dup', name: 'Học Sinh Dup', pass: 'matkhau-kiem-thu' });
  assert.equal(dup.code, 'auth_username_taken'); assert.equal(dup.vars.username, 'hs.dup');
});
test('máy chủ: setLang lưu theo tài khoản, me trả lang', async () => {
  const c = client();
  await c('login', { username: 'admin', pass: 'matkhau-kiem-thu' });
  await c('changePassword', { old: 'matkhau-kiem-thu', pass: 'matkhau-kiem-thu1' });
  assert.equal((await c('me')).lang, 'vi');
  assert.deepEqual(await c('setLang', { lang: 'en' }), { lang: 'en' });
  assert.equal((await c('me')).lang, 'en');
  const bad = await c.no('setLang', { lang: 'fr' });
  assert.match(bad.error, /Ngôn ngữ/);
  assert.equal((await c('me')).lang, 'en');
});

/* ---------- Giai đoạn A: tạm ẩn nút VI|EN, ép tiếng Việt ---------- */
/* initLang() chỉ chạy một lần mỗi module (cờ inited) nên mỗi kịch bản
 * import một bản sao mới qua query khác nhau. */
test('giai đoạn A: cờ I18N_UI_ENABLED=false; initLang ép tiếng Việt, không ghi đè lựa chọn đã lưu', async () => {
  assert.equal(I18N_UI_ENABLED, false, 'giai đoạn A: cờ phải tắt — bật lại chỉ bằng cách lật cờ');
  // localStorage giả đã lưu 'en'; tài khoản cũng lưu lang='en'.
  const store = { 'edumax-lang': 'en' }, writes = [];
  globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { writes.push([k, v]); store[k] = v; } };
  try {
    const m = await import('../public/js/i18n.js?hide-a=1');
    assert.equal(await m.initLang('en'), 'vi', 'tài khoản đã lưu lang=en vẫn thấy tiếng Việt');
    assert.equal(m.getLang(), 'vi');
    assert.deepEqual(writes, [], 'ép tiếng Việt không được ghi đè localStorage');
    assert.equal(store['edumax-lang'], 'en', 'lựa chọn EN đã lưu phải còn nguyên để bật lại cờ là áp dụng');
  } finally { delete globalThis.localStorage; }
});
test('giai đoạn A: ?lang=en bỏ qua ép tiếng Việt (chỉ cho test tự động)', async () => {
  globalThis.location = { search: '?lang=en', hash: '' };
  try {
    const m = await import('../public/js/i18n.js?hide-a=2');
    assert.equal(m.langQueryOverride(), 'en');
    assert.equal(await m.initLang('vi'), 'en', '?lang=en hiện tiếng Anh dù tài khoản là vi');
    assert.equal(m.getLang(), 'en');
    assert.equal(m.tStr('common.questions', { count: 1 }), '1 question');
  } finally { delete globalThis.location; }
  // Không có ?lang=en: override null (cả query lẫn sau '#').
  const m2 = await import('../public/js/i18n.js?hide-a=3');
  assert.equal(m2.langQueryOverride(), null);
});
test('giai đoạn A: nút VI|EN chỉ render khi cờ bật; sau đăng nhập không áp ngôn ngữ tài khoản khi cờ tắt', () => {
  const src = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  for (const pat of ['data-g="lang"', 'id="langBtn"']) {
    const i = src.indexOf(pat);
    assert.ok(i > 0, 'không tìm thấy nút ' + pat);
    assert.ok(src.slice(Math.max(0, i - 400), i).includes('I18N_UI_ENABLED ?'), pat + ' phải nằm trong nhánh ${I18N_UI_ENABLED ? ...}');
  }
  assert.ok(src.includes('I18N_UI_ENABLED && st.me.lang'), 'sau đăng nhập vẫn áp ngôn ngữ tài khoản khi cờ tắt');
});
