/* Bảng tiêu chí: điểm xu, công bố, ẩn danh chéo, quyền xem ảnh, nộp lại, hồ sơ. */
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
const PORT = 3900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-rubrics-')); let srv, db;
process.env.DATA_DIR = dir;
const client = () => { let c = ''; const f = async (n, d = {}, o = {}) => { const r = await fetch(`${B}/api/${n}`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: c, ...(o.h || {}) }, body: o.raw || JSON.stringify(d) }), s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; f.cookie = c; const j = await r.json(); f.status = r.status; if (!r.ok && !o.err) throw new Error(`${n}: ${j.error}`); return j; }; f.no = async (n, d) => { const j = await f(n, d, { err: 1 }); assert.ok(f.status >= 400, n + ' phải bị từ chối'); return j.error; }; return f; };
const P = 'matkhau-kiem-thu', admin = client(), A = client(), Bt = client(), s1 = client(), s2 = client();
let cls, clsB, sid, essayId, eq1, eq2, exId, conId, setId, eqEssay, att1, att2, sub1, sub2, imgId;
const R = await import('../server/rubrics.mjs');
const RUB45 = { title: 'Chấm bài thi', criteria: [{ title: 'Nội dung', levels: [{ label: 'Chưa đạt', desc: '', pts: 0 }, { label: 'Đạt', desc: '', pts: 0.5 }] }, { title: 'Lập luận', levels: [{ label: 'Yếu', desc: '', pts: 0 }, { label: 'Khá', desc: '', pts: 1.5 }] }, { title: 'Trình bày', levels: [{ label: 'Chưa tốt', desc: '', pts: 0 }, { label: 'Tốt', desc: '', pts: 2.5 }] }] };
const RUB6 = { title: 'Chấm câu 1', criteria: [{ title: 'Nội dung', levels: [{ label: 'Kém', desc: '', pts: 0 }, { label: 'Tốt', desc: '', pts: 3 }] }, { title: 'Trình bày', levels: [{ label: 'Kém', desc: '', pts: 0 }, { label: 'Tốt', desc: '', pts: 3 }] }] };
const RUB4 = { title: 'Chấm câu 2', criteria: [{ title: 'Nội dung', levels: [{ label: 'Kém', desc: '', pts: 0 }, { label: 'Tốt', desc: '', pts: 2 }] }, { title: 'Trình bày', levels: [{ label: 'Kém', desc: '', pts: 0 }, { label: 'Tốt', desc: '', pts: 2 }] }] };
/* Chọn mức cao nhất / thấp nhất của mỗi tiêu chí (theo id) để chấm thử. */
const pickMax = r => Object.fromEntries(r.criteria.map(c => [c.id, c.levels.reduce((a, l) => l.pts > a.pts ? l : a).id]));
const pickMin = r => Object.fromEntries(r.criteria.map(c => [c.id, c.levels.reduce((a, l) => l.pts < a.pts ? l : a).id]));
const rubByTitle = async t => (await A('rubrics')).find(r => r.title === t);
/* Zip tối thiểu (stored) cho file .xlsx: chỉ cần [Content_Types], sharedStrings, 1 sheet. */
const zipStored = files => {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const [name, data] of files) { const b = typeof data === 'string' ? enc.encode(data) : data, n = enc.encode(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(0, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8); lh.writeUInt16LE(0, 10); lh.writeUInt32LE(0, 14); lh.writeUInt32LE(b.length, 18); lh.writeUInt32LE(b.length, 22); lh.writeUInt16LE(n.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, n, b);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0, 4); ch.writeUInt16LE(0, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10); ch.writeUInt32LE(0, 16); ch.writeUInt32LE(b.length, 20); ch.writeUInt32LE(b.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42); central.push(ch, n); off += 30 + n.length + b.length; }
  const cd = Buffer.concat(central), eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, eocd]);
};
const xlsx = () => zipStored([
  ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'],
  ['xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
  ['xl/sharedStrings.xml', '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="11" uniqueCount="11"><si><t>Tiêu chí</t></si><si><t>Mức</t></si><si><t>Mô tả mức</t></si><si><t>Điểm mức</t></si><si><t>Nội dung</t></si><si><t>Chưa đạt</t></si><si><t>Đạt</t></si><si><t>Đủ ý</t></si><si><t>Trình bày</t></si><si><t>Kém</t></si><si><t>Tốt</t></si></sst>'],
  ['xl/worksheets/sheet1.xml', '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="D2"><v>0</v></c></row><row r="3"><c r="A3" t="s"><v>4</v></c><c r="B3" t="s"><v>6</v></c><c r="C3" t="s"><v>7</v></c><c r="D3"><v>1.5</v></c></row></sheetData></worksheet>'],
]);

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: P }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  db = new DatabaseSync(join(dir, 'edumax.db')); db.exec('PRAGMA busy_timeout=5000');
  await admin('login', { username: 'admin', pass: P }); await admin('changePassword', { old: P, pass: P + '1' });
  for (const [c, n] of [[A, 'gv.a'], [Bt, 'gv.b']]) { const { pass } = await admin('createUser', { username: n, name: 'GV ' + n, role: 'teacher' }); await c('login', { username: n, pass }); await c('changePassword', { old: pass, pass: P }); }
  cls = (await A('saveClass', { name: '12A1', grade: 12 })).id; clsB = (await Bt('saveClass', { name: '12B1', grade: 12 })).id;
  const mk = async (c, username, name, code) => { await c('register', { username, name, pass: P, code }); await c('login', { username, pass: P }); return (await c('me')).id; };
  const dA = await A('classDetail', { id: cls }), dB = await Bt('classDetail', { id: clsB });
  await mk(s1, 'hs.mot', 'Học Sinh Một', dA.code); await mk(s2, 'hs.hai', 'Học Sinh Hai', dA.code);
  await A('approveMember', { class_id: cls, user_id: (await s1('me')).id, ok: true }); await A('approveMember', { class_id: cls, user_id: (await s2('me')).id, ok: true });
  sid = (await A('subjects')).find(x => x.name === 'Tin học').id;
  // Bài tự luận: 2 câu, tổng 10 điểm.
  essayId = (await A('saveEssay', { title: 'Bài văn', class_id: cls, questions: [{ text: 'Câu 1: Phân tích', max: 6, guide: 'Chấm theo ý' }, { text: 'Câu 2: Bàn luận', max: 4, guide: '' }] })).id;
  await A('essayAction', { id: essayId, do: 'open' });
  const eq = (await A('essay', { id: essayId })).questions; eq1 = eq[0].id; eq2 = eq[1].id;
  // Ảnh JPEG có EXIF giả (chứa tên học sinh) — dùng để kiểm tra metadata.
  const exif = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20]), Buffer.from('Exif\0\0Học Sinh Một — hs.mot — GPS 21.0,105.8', 'utf8'), Buffer.from([0xff, 0xd9])]);
  const up = await fetch(`${B}/api/upload?kind=img&name=anh-bai-lam.jpg`, { method: 'POST', headers: { 'X-EduMax': '1', cookie: s1.cookie, 'Content-Type': 'image/jpeg' }, body: exif });
  imgId = (await up.json()).id;
  await s1('saveEssaySub', { id: essayId, answers: { [eq1]: { text: 'Bài làm câu 1 của em.', images: [imgId] }, [eq2]: { text: 'Bài làm câu 2.' } }, submit: true });
  await s2('saveEssaySub', { id: essayId, answers: { [eq1]: { text: 'Bài làm câu 1 bạn hai.' }, [eq2]: { text: 'Bài làm câu 2 bạn hai.' } }, submit: true });
  sub1 = db.prepare('SELECT id FROM essay_subs WHERE essay_id=? AND user_id=(SELECT id FROM users WHERE username=?)').get(essayId, 'hs.mot').id;
  sub2 = db.prepare('SELECT id FROM essay_subs WHERE essay_id=? AND user_id=(SELECT id FROM users WHERE username=?)').get(essayId, 'hs.hai').id;
  // Kỳ thi có 1 câu tự luận 4,5 điểm + 2 câu trắc nghiệm 5,5 điểm.
  exId = await A('saveExam', { title: 'Đề thi TL', subject_id: sid, grade: 12, duration: 30, questions: [{ type: 'mc', text: 'Câu A', options: ['a', 'b', 'c', 'd'], answer: 0, explain: 'X' }, { type: 'mc', text: 'Câu B', options: ['a', 'b', 'c', 'd'], answer: 1, explain: 'X' }, { type: 'essay', text: 'Trình bày quan điểm', pts: 4.5 }], groups: { mc: 5.5, essay: 4.5 }, status: 'ready' });
  await A('shareExam', { id: exId.id, kind: 'Luyện bài', scope: 'student', topic: 'T' }); await admin('reviewExam', { id: exId.id, ok: true });
  conId = (await A('createContest', { title: 'KT-TL', class_id: cls, sets: [{ exam_id: exId.id }], max_attempts: 1, monitor: 'none', reveal: 'after' })).id;
  setId = db.prepare('SELECT id FROM sets WHERE contest_id=?').get(conId).id;
  const mc = JSON.parse(db.prepare('SELECT content FROM sets WHERE id=?').get(setId).content);
  eqEssay = mc[2].id;
  for (const [c, ans] of [[s1, [0, 1]], [s2, [0, 1]]]) {
    const a = await c('startAttempt', { set_id: setId, agree: true });
    await c('saveAttempt', { id: a.id, changes: [{ id: mc[0].id, v: ans[0], t: Date.now() }, { id: mc[1].id, v: ans[1], t: Date.now() }, { id: eqEssay, v: 'Bài làm thi tự luận.', t: Date.now() }] });
    await c('submitAttempt', { id: a.id });
    if (c === s1) att1 = a.id; else att2 = a.id;
  }
});
after(() => { db?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

/* ---------- Logic thuần ---------- */
test('điểm tiêu chí cộng theo xu: 0.5 + 1.5 + 2.5 = 4.5 đúng', () => {
  const cl = R.cleanRubric(RUB45);
  const r = R.scoreRubric(cl, pickMax(cl));
  assert.equal(r.total, 450); assert.deepEqual(r.per.map(p => p.pts), [50, 150, 250]);
  assert.equal(R.rubricMax(cl), 450);
  assert.throws(() => R.scoreRubric(cl, {}), /Chưa chọn mức/);
  assert.throws(() => R.cleanRubric({ title: 'X', criteria: [{ title: 'A', levels: [{ label: 'M1', pts: 1 }] }] }), /cần từ 2 đến 6 mức/);
});
test('điểm tối đa câu tự luận chia đều phần còn lại của nhóm', () => {
  const qs = [{ id: 'a', type: 'essay', pts: 2 }, { id: 'b', type: 'essay', pts: null }, { id: 'c', type: 'essay', pts: null }];
  assert.equal(R.essayQuestionMaxCents(qs, { essay: 5 }, 'a'), 200);
  assert.equal(R.essayQuestionMaxCents(qs, { essay: 5 }, 'b'), 150);
  assert.equal(R.essayQuestionMaxCents(qs, { essay: 5 }, 'c'), 150);
});
test('nhập rubric từ CSV và XLSX (định dạng 4 cột: Tiêu chí | Mức | Mô tả mức | Điểm mức)', () => {
  const csv = R.parseRubricCsv('Tiêu chí,Mức,Mô tả mức,Điểm mức\nNội dung,Chưa đạt,,0\nNội dung,Đạt,Đủ ý,1.5');
  assert.equal(csv.criteria[0].levels[1].pts, 150);
  const x = R.parseRubricXlsx(xlsx());
  assert.equal(x.criteria[0].title, 'Nội dung'); assert.equal(x.criteria[0].levels[1].pts, 150);
  assert.throws(() => R.parseRubricCsv('Tiêu chí\nChỉ một cột'), /đủ tên tiêu chí và tên mức/);
});

/* ---------- CRUD + gắn ---------- */
test('tạo bảng tiêu chí, gắn sai tổng điểm thì báo đúng số lệch', async () => {
  const r45 = await A('saveRubric', RUB45), r6 = await A('saveRubric', RUB6);
  const err = await A('linkRubric', { kind: 'essay', target_id: essayId, question_id: eq1, rubric_id: r45.id }, { err: 1 }).catch(e => e);
  assert.match(err.error || err, /lệch 1,5 điểm/);
  await A('linkRubric', { kind: 'essay', target_id: essayId, question_id: eq1, rubric_id: r6.id, show: 0 });
  await A('linkRubric', { kind: 'set', target_id: setId, question_id: eqEssay, rubric_id: r45.id, show: 0 });
  const r4 = await A('saveRubric', RUB4);
  await A('linkRubric', { kind: 'essay', target_id: essayId, question_id: eq2, rubric_id: r4.id, show: 0 });
  const links = await A('rubricLinks', { kind: 'essay', target_id: essayId });
  assert.equal(links.length, 2); assert.equal(links.find(l => l.question_id === eq1).rubric.title, 'Chấm câu 1');
  await s1.no('saveRubric', RUB45); // học sinh không được tạo bảng tiêu chí
});
test('học sinh chỉ xem được bảng tiêu chí khi giáo viên cho phép', async () => {
  await s1.no('rubricForWork', { kind: 'essay', target_id: essayId, question_id: eq1 });
  await A('linkRubric', { kind: 'essay', target_id: essayId, question_id: eq1, rubric_id: (await A('rubrics')).find(r => r.title === 'Chấm câu 1').id, show: 1 });
  const r = await s1('rubricForWork', { kind: 'essay', target_id: essayId, question_id: eq1 });
  assert.equal(r.criteria.length, 2);
});

/* ---------- Chấm bài thi ---------- */
test('chấm câu tự luận trong bài thi: tổng xu đúng, điểm ghi vào bài', async () => {
  const d = await A('rubricAttempt', { attempt_id: att1, qid: eqEssay });
  assert.equal(d.queue.length, 2); assert.equal(d.code, 'Bài 1');
  const r = await A('saveRubricScore', { attempt_id: att1, qid: eqEssay, levels: pickMax(await rubByTitle('Chấm bài thi')), marks: [{ type: 'text', anchor: 'Bài làm thi', text: 'Mở bài tốt.' }] });
  assert.equal(r.total, 4.5); assert.equal(r.score, 10);
  const a = db.prepare('SELECT manual,score FROM attempts WHERE id=?').get(att1);
  assert.equal(JSON.parse(a.manual)[eqEssay], 4.5); assert.equal(a.score, 10);
  const sc = db.prepare("SELECT total_cents,published FROM rubric_scores WHERE kind='attempt' AND ref_id=?").get(att1);
  assert.equal(sc.total_cents, 450); assert.equal(sc.published, 0);
});
test('đánh dấu trên ảnh lưu tọa độ tương đối và nhớ đúng ảnh', async () => {
  const r = await A('saveRubricEssayScore', { sub_id: sub1, qid: eq1, levels: pickMax(await rubByTitle('Chấm câu 1')), marks: [{ type: 'image', img: imgId, x: 0.25, y: 0.75, text: 'Chỗ này chưa rõ.' }] });
  assert.equal(r.total, 6);
  const mk = db.prepare("SELECT anchor,x,y,text FROM rubric_marks WHERE type='image'").get();
  assert.equal(mk.anchor, imgId); assert.equal(mk.x, 0.25); assert.equal(mk.y, 0.75);
});
test('nộp lại: chấm từng bản, chọn bản tính điểm, bản cũ vẫn còn', async () => {
  await A('setResub', { essay_id: essayId, allowed: true });
  const st = await s1('resubState', { essay_id: essayId });
  assert.equal(st.allowed, true);
  await s1('saveResub', { essay_id: essayId, answers: { [eq1]: { text: 'Bản sửa câu 1, tốt hơn.' }, [eq2]: { text: 'Bản sửa câu 2.' } } });
  const d = await A('essayResubs', { sub_id: sub1 });
  assert.equal(d.rounds.length, 2); assert.equal(d.rounds[0].chosen, 1);
  await A('saveRubricEssayScore', { sub_id: sub1, qid: eq1, round: 1, levels: pickMin(await rubByTitle('Chấm câu 1')) });
  await A('saveRubricEssayScore', { sub_id: sub1, qid: eq2, round: 1, levels: pickMin(await rubByTitle('Chấm câu 2')) });
  const ch = await A('chooseResub', { resub_id: d.rounds[1].id });
  assert.equal(ch.graded, true);
  const s = db.prepare('SELECT scores FROM essay_subs WHERE id=?').get(sub1);
  assert.equal(JSON.parse(s.scores)[eq1], 0, 'điểm bản nộp lại đã thành điểm chính thức');
  assert.equal(db.prepare('SELECT count(*) n FROM essay_resubs WHERE sub_id=?').get(sub1).n, 2, 'bản cũ vẫn lưu');
});
test('chưa công bố thì học sinh không thấy gì (cả bài thi lẫn bài tự luận)', async () => {
  assert.deepEqual(await s1('myRubricScore', { kind: 'attempt', attempt_id: att1, qid: eqEssay }), { visible: false });
  await s1.no('rubricAttempt', { attempt_id: att1, qid: eqEssay });
  await A('saveRubricEssayScore', { sub_id: sub1, qid: eq1, levels: pickMax(await rubByTitle('Chấm câu 1')) });
  assert.deepEqual(await s1('myRubricScore', { kind: 'essaysub', sub_id: sub1, qid: eq1 }), { visible: false });
  await A('publishRubricScore', { kind: 'attempt', attempt_id: att1, qid: eqEssay, publish: true });
  const v = await s1('myRubricScore', { kind: 'attempt', attempt_id: att1, qid: eqEssay });
  assert.equal(v.visible, true); assert.equal(v.total, 4.5); assert.equal(v.marks.length, 1);
  await A('saveRubricEssayScore', { sub_id: sub1, qid: eq2, levels: pickMax(await rubByTitle('Chấm câu 2')) });
  await A('saveRubricEssayScore', { sub_id: sub2, qid: eq1, levels: pickMax(await rubByTitle('Chấm câu 1')) });
  await A('saveRubricEssayScore', { sub_id: sub2, qid: eq2, levels: pickMax(await rubByTitle('Chấm câu 2')) });
  await A('publishRubricScore', { kind: 'essaysub', sub_id: sub1, qid: eq1, publish: true });
  await A('essayAction', { id: essayId, do: 'publish' });
  const v2 = await s1('myRubricScore', { kind: 'essaysub', sub_id: sub1, qid: eq1 });
  assert.equal(v2.visible, true); assert.equal(v2.total, 6);
});
/* ---------- Ẩn danh chéo + quyền xem ảnh ---------- */
test('đánh giá chéo không lộ tên qua mạng, không lộ ảnh, không thành điểm', async () => {
  const before = db.prepare('SELECT score FROM attempts WHERE id=?').get(att1).score;
  await A('assignPeerReviews', { essay_id: essayId });
  assert.equal(db.prepare("SELECT count(*) n FROM peer_reviews WHERE reviewer_id=author_id AND kind='peer'").get().n, 0, 'không ai chấm bài của mình');
  const rv = await s1('myReviews');
  assert.ok(rv.toWrite.length >= 1);
  const blob = JSON.stringify(rv);
  assert.ok(!blob.includes('Học Sinh'), 'không lộ tên học sinh');
  assert.ok(!blob.includes('hs.'), 'không lộ username');
  assert.ok(!blob.includes(imgId), 'không lộ id ảnh bài làm');
  assert.ok(!('images' in (rv.toWrite[0] || {})), 'không có trường ảnh');
  const mine = rv.toWrite[0];
  await s1('savePeerReview', { id: mine.id, body: 'Làm tốt phần mở bài. Cần sửa phần kết. Bước tiếp theo: viết lại kết bài.' });
  const list = await A('peerReviewsFor', { essay_id: essayId });
  assert.ok(list.some(p => p.status === 'submitted'));
  await A('approveReview', { id: mine.id, ok: true });
  const got = await s2('myReviews');
  assert.ok(got.received.some(p => p.body.includes('mở bài')));
  assert.ok(!JSON.stringify(got.received).includes('Học Sinh Một'), 'người được chấm không biết ai chấm');
  assert.equal(db.prepare('SELECT score FROM attempts WHERE id=?').get(att1).score, before, 'đánh giá chéo không đổi điểm');
});
test('ảnh bài làm chỉ chủ bài và giáo viên lớp xem được', async () => {
  const get = async (c, ck) => { const r = await fetch(`${B}/file/${imgId}`, { headers: ck ? { cookie: ck } : {} }); return r.status; };
  assert.equal(await get(s1, s1.cookie), 200);
  assert.equal(await get(A, A.cookie), 200);
  assert.equal(await get(s2, s2.cookie), 404);
  assert.equal(await get(Bt, Bt.cookie), 404);
  assert.equal(await get(null), 401);
});
test('EXIF vẫn còn trong ảnh sau khi tải lên — nhưng người chấm chéo không bao giờ nhận được ảnh', async () => {
  const r = await fetch(`${B}/file/${imgId}`, { headers: { cookie: s1.cookie } });
  const buf = Buffer.from(await r.arrayBuffer());
  assert.ok(buf.toString('utf8').includes('Học Sinh Một'), 'EXIF chưa bị xóa — phải báo rõ cho người dùng, không hứa đã xóa');
  const rv = await s1('myReviews');
  assert.ok(!JSON.stringify(rv).includes(imgId));
});

/* ---------- Ngân hàng nhận xét + hồ sơ ---------- */
test('ngân hàng nhận xét cá nhân và hồ sơ học tập', async () => {
  const c = await A('saveComment', { text: 'Mở bài tốt, kết bài cần chặt hơn.' });
  assert.equal((await A('commentBank')).length, 1);
  await A('deleteComment', { id: c.id });
  assert.equal((await A('commentBank')).length, 0);
  const note = '<script>alert(1)</script> Bài này em tâm đắc.';
  await s1('savePortfolio', { title: 'Hồ sơ của em', reflection: 'Em tiến bộ ở phần lập luận.', items: [{ kind: 'essay', ref: essayId, note }, { kind: 'attempt', ref: att1, note: 'Bài thi đầu tiên được 10.' }], shared: false });
  const p = await s1('portfolio');
  assert.equal(p.items.length, 2); assert.equal(p.items[0].ref, essayId);
  const view = await A('studentPortfolio', { user_id: (await s1('me')).id });
  assert.equal(view.portfolio.title, 'Hồ sơ của em');
  await Bt.no('studentPortfolio', { user_id: (await s1('me')).id });
  const ex = await s1('exportPortfolio');
  assert.ok(ex.html.includes('Hồ sơ của em')); assert.ok(!ex.html.includes('<script>alert(1)</script>'), 'ghi chú phải được thoát khi xuất HTML');
});
