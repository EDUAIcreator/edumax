// Chấm hàng loạt P1 — gợi ý chấm tự luận theo từng ý.
// - Unit: parseGuide / extractKeywords / matchText / suggestPoints /
//   looksLikeCode / suggestEssay (giữ chữ ký cũ).
// - Đo độ lệch: 24 bài giả có điểm giáo viên chấm tay (fixture tự tạo) — so
//   gợi ý CŨ (suggestEssay cũ: % từ khóa chung, ép bước 0,25 — cài lại y
//   hệt trong file này để đo) với gợi ý MỚI; in độ lệch trung bình + 10 bài
//   lệch nhiều nhất TRƯỚC/SAU. Bài chỉ khung mã / chỉ ảnh (total=null) không
//   tính vào độ lệch.
// - Tích hợp: phòng chấm qua API — gradeRoom trả sugg mới, getGuidePoints /
//   saveGuidePoints / resuggestQuestion, quyền giáo viên khác bị chặn, tổng
//   lệch thì không lưu.
// Chạy một file một mình: node --test tests/suggest.test.mjs
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { parseGuide, extractKeywords, matchText, suggestPoints, looksLikeCode } from '../server/suggest.mjs';
import { suggestEssay } from '../server/grade-room.mjs';

const GUIDE = 'Nêu được khái niệm cơ sở dữ liệu (0,5 đ). Chỉ ra được khóa chính của bảng (0,5 đ). Nêu được số trường và kiểu dữ liệu của mỗi trường (0,5 đ). Cho ví dụ về một bản ghi (0,5 đ).';
const QTEXT = 'Câu 17: Cho bảng HOCSINH. Nêu khái niệm CSDL, khóa chính, số trường và kiểu dữ liệu.';
const Q = { guide: GUIDE, text: QTEXT };
const MAX = 2;

// ---------- parseGuide ----------
test('parseGuide: tách 4 ý, tổng bằng max, không warning', () => {
  const r = parseGuide(GUIDE, MAX);
  assert.equal(r.points.length, 4);
  assert.deepEqual(r.points.map(p => p.pts), [0.5, 0.5, 0.5, 0.5]);
  assert.equal(r.total, 2); assert.equal(r.valid, true); assert.deepEqual(r.warnings, []);
  assert.ok(r.points[0].keywords.some(k => k.terms.includes('liệu')), 'ý 1 có từ khóa liệu');
});

test('parseGuide: tổng lệch max → valid=false + warning nêu chênh lệch', () => {
  const r = parseGuide('Ý một (0,5 đ). Ý hai (0,5 đ).', MAX);
  assert.equal(r.valid, false);
  assert.ok(r.warnings.some(w => w.startsWith('total-mismatch:-1')), JSON.stringify(r.warnings));
});

test('parseGuide: không có mốc → 1 ý duy nhất + warning no-markers; rỗng → no-guide', () => {
  const r = parseGuide('Nêu khái niệm cơ sở dữ liệu và khóa chính', MAX);
  assert.equal(r.points.length, 1); assert.equal(r.points[0].pts, 2);
  assert.ok(r.warnings.includes('no-markers'));
  assert.deepEqual(parseGuide('', MAX).warnings, ['no-guide']);
  assert.deepEqual(parseGuide('   ', MAX).points, []);
});

test('parseGuide: chấp nhận "(0,2 điểm)" và số thập phân dấu chấm', () => {
  const r = parseGuide('Nêu khái niệm (0.2 điểm). Cho ví dụ (0.3 đ).', 0.5);
  assert.deepEqual(r.points.map(p => p.pts), [0.2, 0.3]); assert.equal(r.valid, true);
});

// ---------- extractKeywords ----------
test('extractKeywords: bỏ từ chung, từ dừng, từ đã có trong đề; giữ số', () => {
  const kws = extractKeywords('Nêu được khái niệm cơ sở dữ liệu', QTEXT).map(k => k.terms[0]);
  assert.ok(!kws.includes('Nêu'), 'nêu là từ chung, phải bỏ');
  assert.ok(!kws.includes('được'), 'được là từ dừng, phải bỏ');
  assert.ok(!kws.includes('liệu'), 'liệu đã có trong đề bài nên bỏ (học sinh chép đề không được tính)');
  assert.ok(kws.includes('cơ') && kws.includes('sở'), 'cơ/sở là từ khóa — không bị chặn nhầm thành từ dừng có/số');
  assert.ok(extractKeywords('Nêu được khái niệm cơ sở dữ liệu', '').map(k => k.terms[0]).includes('liệu'), 'không có đề thì liệu là từ khóa');
  assert.deepEqual(extractKeywords('Bảng có 5 trường', '').map(k => k.terms[0]).includes('5'), true);
});

// ---------- matchText ----------
test('matchText: đồng âm sau fold — "dữ" khác "dụ", "số" khác "sở"', () => {
  assert.equal(matchText('Ví dụ một bản ghi', ['dữ']).met, false, 'dụ không được tính là dữ');
  assert.equal(matchText('Cơ sở dữ liệu', ['dữ']).met, true);
  assert.equal(matchText('Cơ sở dữ liệu', ['số']).met, false, 'sở không được tính là số');
  assert.equal(matchText('Bảng có 5 trường', ['số']).met, false, 'câu này không có từ số (chỉ có số 5) — không khớp nhầm qua sở');
  assert.equal(matchText('Du lieu khong dau', ['dữ']).met, true, 'không dấu thì cho qua theo hướng có lợi');
});

test('matchText: phủ định — "chuyển tiền" khác "không chuyển tiền"', () => {
  assert.equal(matchText('Em chuyển tiền qua ngân hàng', ['chuyen tien']).met, true);
  const neg = matchText('Em không chuyển tiền qua ngân hàng', ['chuyen tien']);
  assert.equal(neg.met, false);
  assert.ok(neg.evidence.some(e => e.startsWith('negated:')), JSON.stringify(neg.evidence));
  assert.equal(matchText('Cơ sở dữ liệu không có khóa chính', ['khoa']).met, false);
});

test('matchText: không dấu, viết tắt, lỗi gõ nhẹ', () => {
  assert.equal(matchText('Co so du lieu la tap hop du lieu', ['co so du lieu']).met, true);
  assert.equal(matchText('CSDL là tập hợp dữ liệu', ['csdl']).met, true);
  assert.equal(matchText('Bảng có 5 truon', ['truong']).met, true, 'truon ~ truong: sửa 1 ký tự, dài ≥5');
  assert.equal(matchText('Bảng có 5 truong', ['truong']).met, true);
});

test('matchText: số khớp đúng giá trị, không khớp nhầm trong số khác', () => {
  assert.equal(matchText('Bảng có 3 trường', ['3']).met, true);
  assert.equal(matchText('Bảng có 13 trường', ['3']).met, false);
});

// ---------- suggestPoints / suggestEssay ----------
test('suggestPoints: bài đúng đủ ý → 2,0; từng ý có đoạn chứng minh + mức chắc chắn', () => {
  const a = 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS. Bảng có 5 trường, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.';
  const r = suggestPoints(Q, a, MAX);
  assert.equal(r.total, 2); assert.equal(r.confidence, 'medium', 'mỗi ý chỉ có 1 đoạn chứng minh → Vừa theo hợp đồng (Cao cần ≥2 đoạn hoặc khớp số)');
  assert.equal(r.basis, 'guide');
  assert.ok(r.perPoint.every(p => p.met && p.evidence.length), 'mỗi ý đạt đều có đoạn chứng minh');
});

test('suggestPoints: bài phủ định ý khóa chính → ý đó 0, có evidence negated', () => {
  const a = 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Bảng này không có khóa chính. Bảng có 5 trường, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.';
  const r = suggestPoints(Q, a, MAX);
  assert.equal(r.total, 1.5);
  assert.equal(r.perPoint[1].score, 0);
  assert.ok(r.perPoint[1].evidence.some(e => e.startsWith('negated:')));
});

test('suggestPoints: chép lại đề → 0 + cờ copied-question; bỏ trống → 0', () => {
  const copy = suggestPoints(Q, 'Cho bảng HOCSINH. Nêu khái niệm CSDL, khóa chính, số trường và kiểu dữ liệu.', MAX);
  assert.equal(copy.total, 0); assert.equal(copy.nearEmpty.reason, 'copied-question'); assert.equal(copy.needsReview, true);
  assert.equal(suggestPoints(Q, '   ', MAX).total, 0);
  assert.equal(suggestPoints(Q, '', MAX).basis, 'blank');
});

test('suggestPoints: chỉ khung mã → total=null, Cần xem, evidence cấu trúc', () => {
  const r = suggestPoints(Q, 'def tinh_tong(a, b):\n    return a + b', MAX);
  assert.equal(r.total, null); assert.equal(r.needsReview, true); assert.equal(r.basis, 'code-structure');
  assert.ok(r.perPoint[0].evidence.includes('có hàm def'));
  assert.equal(r.nearEmpty.reason, 'code-skeleton');
});

test('looksLikeCode: fence / def / vòng lặp; văn xuôi thì không', () => {
  assert.equal(looksLikeCode('```python\ndef f():\n    pass\n```'), true);
  assert.equal(looksLikeCode('for i in range(10):\n    print(i)'), true);
  assert.equal(looksLikeCode('Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức.'), false);
});

test('suggestEssay: giữ chữ ký + đủ trường cũ, cộng thêm trường mới', () => {
  const a = 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS.';
  const r = suggestEssay(Q, a, MAX);
  assert.equal(r.points, 1); assert.equal(r.basis, 'guide');
  assert.ok(Array.isArray(r.matched) && Array.isArray(r.missing));
  assert.equal(r.perPoint.length, 4); assert.ok(['high', 'medium', 'low'].includes(r.confidence));
  assert.equal(suggestEssay({ guide: '' }, a, MAX), null, 'không có hướng dẫn → null như cũ');
  assert.equal(suggestEssay(Q, 'def f():\n    return 1', MAX), null, 'chỉ khung mã → null');
});

test('suggestPoints: hướng dẫn đã lưu (guidePoints) thắng hướng dẫn gốc', () => {
  const saved = [
    { id: 'p1', text: 'Nêu khái niệm CSDL', pts: 1, keywords: [{ terms: ['csdl'] }, { terms: ['co so du lieu'] }] },
    { id: 'p2', text: 'Khóa chính', pts: 1, keywords: [{ terms: ['khoa'] }, { terms: ['chinh'] }] },
  ];
  const r = suggestPoints(Q, 'CSDL là tập hợp dữ liệu. Khóa chính là MaHS.', MAX, saved);
  assert.equal(r.total, 2); assert.equal(r.basis, 'guide-points');
});

// ---------- Đo độ lệch: CŨ vs MỚI ----------
// Cài lại y hệt suggestEssay cũ (grade-room.mjs trước P1): từ dừng CHƯA fold,
// từ ≥3 ký tự sau fold, đếm % từ khóa chung, ép bước 0,25.
const OLD_STOP = new Set(('và hoặc là của cho với trong khi các một những đã sẽ được không có thể này đó thì mà từ đến về như sau trước sau nếu nên hãy vì bởi tại theo giữa qua lại lên xuống ra vào thì là bị được hãy cứ mỗi từng nào đâu gì ai khi mà rồi nữa cũng chỉ còn lại đã đang sẽ vừa mới ngay cả chỉ vì do nên').split(' '));
const oldNorm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
function oldSuggest(q, answerText, max) {
  const text = String(answerText ?? '').trim();
  if (!text) return 0;
  const src = q.guide || q.explain || '';
  const seen = new Map();
  for (const w of String(src).split(/[^A-Za-zÀ-ỹ0-9_]+/)) {
    const n = oldNorm(w);
    if (n.length < 3 || OLD_STOP.has(n) || /^\d+$/.test(n)) continue;
    if (!seen.has(n)) seen.set(n, w);
  }
  const kws = [...seen.keys()];
  if (kws.length < 3) return null;
  const have = new Set(String(text).split(/[^A-Za-zÀ-ỹ0-9_]+/).map(oldNorm).filter(Boolean));
  const matched = kws.filter(k => have.has(k)).length;
  return Math.min(max, Math.round(max * (matched / kws.length) * 4) / 4);
}
// Fixture 24 bài giả + điểm giáo viên chấm tay (tự tạo, không phải dữ liệu thật).
// teacher=null: bài không tự cho điểm được (khung mã / ảnh) — loại khỏi độ lệch.
const PAPERS = [
  { id: 'P01', teacher: 2.0, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS. Bảng có 5 trường, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P02', teacher: 2.0, answer: 'Co so du lieu la tap hop du lieu co to chuc. Khoa chinh cua bang HOCSINH la MaHS. Bang co 5 truong, kieu du lieu gom text va number. Vi du mot ban ghi: MaHS 01, ten An.' },
  { id: 'P03', teacher: 1.0, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS.' },
  { id: 'P04', teacher: 1.0, answer: 'Bảng có 5 trường, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P05', teacher: 1.5, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Bảng này không có khóa chính. Bảng có 5 trường, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P06', teacher: 0, answer: 'Cho bảng HOCSINH. Nêu khái niệm CSDL, khóa chính, số trường và kiểu dữ liệu.' },
  { id: 'P07', teacher: 1.0, answer: 'CSDL là tập hợp dữ liệu có tổ chức, khóa chính là MaHS.' },
  { id: 'P08', teacher: 2.0, answer: 'Cơ sỡ dữ liệu là tập hợp dữ liệu có tổ chức. Khóa chính của bảng HOCSINH là MaHS. Bảng có 5 truờng, kiểu dữ liệu gồm text và number. Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P09', teacher: 0, answer: '' },
  { id: 'P10', teacher: null, answer: 'def tinh_tong(a, b):\n    return a + b' },
  { id: 'P11', teacher: null, answer: '![ảnh bài làm](/file/abc123)' },
  { id: 'P12', teacher: 0.5, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức.' },
  { id: 'P13', teacher: 0.25, answer: 'Bảng có 5 trường.' },
  { id: 'P14', teacher: 0, answer: 'Cơ sở dữ liệu là phần mềm Excel. Khóa chính là tên học sinh.' },
  { id: 'P15', teacher: 0.5, answer: 'Khóa chính của bảng HOCSINH là MaHS.' },
  { id: 'P16', teacher: 0.5, answer: 'Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P17', teacher: 1.0, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Bảng có 5 trường, kiểu dữ liệu gồm text và number.' },
  { id: 'P18', teacher: 1.0, answer: 'Khóa chính của bảng HOCSINH là MaHS. Ví dụ một bản ghi: MaHS 01, tên An.' },
  { id: 'P19', teacher: 2.0, answer: 'Co so du lieu la tap hop du lieu co to chuc. Khoa chinh cua bang HOCSINH la MaHS. Bang co 5 truon, kieu du lieu gom text va number. Vi du mot ban ghi: MaHS 01, ten An.' },
  { id: 'P20', teacher: 0.25, answer: 'Khóa chính không phải là MaHS mà là TenHS.' },
  { id: 'P21', teacher: 0, answer: 'CSDL' },
  { id: 'P22', teacher: 0, answer: 'Em xin trình bày bài làm như sau.' },
  { id: 'P23', teacher: 0.5, answer: 'Tập hợp các dữ liệu được tổ chức lại với nhau thành một hệ thống.' },
  { id: 'P24', teacher: 0.75, answer: 'Cơ sở dữ liệu là tập hợp dữ liệu có tổ chức. Bảng có 5 trường.' },
];
const meanAbs = rows => rows.reduce((a, r) => a + Math.abs(r.diff), 0) / rows.length;

test('độ lệch gợi ý mới vs điểm giáo viên — phải thấp hơn gợi ý cũ', () => {
  const graded = PAPERS.filter(p => p.teacher !== null);
  const oldRows = graded.map(p => { const s = oldSuggest(Q, p.answer, MAX); return { id: p.id, teacher: p.teacher, sugg: s, diff: (s ?? 0) - p.teacher }; });
  const newRows = graded.map(p => { const s = suggestPoints(Q, p.answer, MAX).total; return { id: p.id, teacher: p.teacher, sugg: s, diff: (s ?? 0) - p.teacher }; });
  const oldMean = meanAbs(oldRows), newMean = meanAbs(newRows);
  const top = rows => [...rows].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 10);
  console.log(`\n[độ lệch] CŨ: trung bình |lệch| = ${oldMean.toFixed(3)} (n=${oldRows.length}) — 10 bài lệch nhất: ${top(oldRows).map(r => `${r.id}:${r.sugg}vs${r.teacher}`).join(', ')}`);
  console.log(`[độ lệch] MỚI: trung bình |lệch| = ${newMean.toFixed(3)} (n=${newRows.length}) — 10 bài lệch nhất: ${top(newRows).map(r => `${r.id}:${r.sugg}vs${r.teacher}`).join(', ')}`);
  assert.ok(newMean < oldMean, `gợi ý mới phải lệch ít hơn cũ (mới ${newMean.toFixed(3)} vs cũ ${oldMean.toFixed(3)})`);
  assert.ok(newMean <= 0.3, `độ lệch trung bình mới ≤ 0,3 (thực tế ${newMean.toFixed(3)})`);
});

// ---------- Phiên bản chung ----------
test('phiên bản 2026.12.30-chamhangloat.1', () => {
  const mob = readFileSync(join(process.cwd(), 'public/js/mobile.js'), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"));
  const idx = readFileSync(join(process.cwd(), 'public/index.html'), 'utf8');
  assert.equal((idx.match(/\?v=20261230-chamhangloat1/g) || []).length, 5, 'đủ 5 asset ?v= mới');
});

// ---------- Tích hợp API ----------
const PORT = 4700 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-suggest-'));
let srv, db;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), GV = client(), GV2 = client(), HS = client();
const loginAs = async (c, u, p) => { await c('login', { username: u, pass: p }); await c('changePassword', { old: p, pass: P }); await c('login', { username: u, pass: P }); };
let essayId, subId, qid = 'q17-tin11';
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' }); await admin('login', { username: 'admin', pass: P + '1' });
  for (const [c, u] of [[GV, 'gv.a'], [GV2, 'gv.b']]) { const { pass } = await admin('createUser', { username: u, name: u === 'gv.a' ? 'GV A' : 'GV B', role: 'teacher' }); await loginAs(c, u, pass); }
  const cls = (await GV('saveClass', { name: '11D2', grade: 11 })).id;
  const { rows } = await GV('bulkStudents', { class_id: cls, rows: [['hs-mot', 'Học Sinh Một']], confirm: true });
  await loginAs(HS, rows[0].username, rows[0].pass);
  essayId = (await GV('saveEssay', { class_id: cls, title: 'Bài Tin 11', questions: [
    { id: qid, text: QTEXT, max: 2, guide: GUIDE },
    { id: 'q-phu-1', text: 'Câu phụ 1: Nêu một ứng dụng của cơ sở dữ liệu.', max: 2, guide: 'Nêu được một ứng dụng (2 đ).' },
    { id: 'q-phu-2', text: 'Câu phụ 2: Nêu một ứng dụng của cơ sở dữ liệu.', max: 2, guide: 'Nêu được một ứng dụng (2 đ).' },
    { id: 'q-phu-3', text: 'Câu phụ 3: Nêu một ứng dụng của cơ sở dữ liệu.', max: 2, guide: 'Nêu được một ứng dụng (2 đ).' },
    { id: 'q-phu-4', text: 'Câu phụ 4: Nêu một ứng dụng của cơ sở dữ liệu.', max: 2, guide: 'Nêu được một ứng dụng (2 đ).' },
  ] })).id;
  await GV('essayAction', { id: essayId, do: 'open' });
  await HS('saveEssaySub', { id: essayId, answers: { [qid]: { text: PAPERS[0].answer } }, submit: true });
  subId = db.prepare('SELECT id FROM essay_subs WHERE essay_id=?').get(essayId).id;
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('API: gradeRoom trả sugg mới theo từng ý (bài đúng đủ ý → 2,0)', async () => {
  const room = await GV('gradeRoom', { kind: 'essay', ref_id: subId });
  const q = room.questions.find(x => x.id === qid);
  assert.equal(q.sugg.points, 2);
  assert.equal(q.sugg.perPoint.length, 4);
  assert.ok(q.sugg.perPoint.every(p => p.met));
  assert.equal(q.sugg.confidence, 'medium', 'mỗi ý 1 đoạn chứng minh → Vừa');
});

test('API: getGuidePoints (bản gốc) → saveGuidePoints lệch tổng thì lỗi, đúng thì lưu → resuggest theo bản lưu', async () => {
  const g0 = await GV('getGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, guide: GUIDE, max: 2 });
  assert.equal(g0.source, 'guide'); assert.equal(g0.points.length, 4);
  const bad = await GV('saveGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, max: 2, points: [{ text: 'Nêu khái niệm CSDL', pts: 1, keywords: [{ terms: ['csdl'] }] }] }, { err: 1 });
  assert.ok(GV.status >= 400, 'tổng 1 ≠ max 2 phải bị từ chối');
  assert.match(bad.error, /lệch/);
  const ok = await GV('saveGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, max: 2, points: [
    { text: 'Nêu khái niệm CSDL', pts: 1, keywords: [{ terms: ['csdl'] }, { terms: ['co so du lieu'] }] },
    { text: 'Khóa chính', pts: 1, keywords: [{ terms: ['khoa'] }, { terms: ['chinh'] }] },
  ] });
  assert.equal(ok.ok, true); assert.equal(ok.total, 2);
  const g1 = await GV('getGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, guide: GUIDE, max: 2 });
  assert.equal(g1.source, 'saved'); assert.equal(g1.points.length, 2);
  const r = await GV('resuggestQuestion', { kind: 'essay', ref_id: subId, qid });
  assert.equal(r.sugg.basis, 'guide-points');
  assert.equal(r.sugg.points, 2);
});

test('API: giáo viên khác / học sinh không được đọc-lưu hướng dẫn chấm', async () => {
  await GV2.no('getGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, max: 2 });
  await GV2.no('saveGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, max: 2, points: [{ text: 'X', pts: 2, keywords: [] }] });
  await HS.no('getGuidePoints', { kind: 'essay', target_id: essayId, question_id: qid, max: 2 });
});
