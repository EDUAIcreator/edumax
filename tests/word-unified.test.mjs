// Kiểm thử Đợt 1 (Phần A + B): 1 file Word mẫu duy nhất, đọc đủ 4 phần (14 câu / 10 điểm), công thức OMML, bảng, mã nguồn, ý chấm, chuyển hướng link cũ.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDocx, parseQuestions, textLines } from '../server/docx.mjs';
import { parseGuide } from '../server/suggest.mjs';

test('File mẫu duy nhất: tách đúng 6 MC, 2 Đúng/Sai, 2 Trả lời ngắn, 4 Tự luận, tổng 10 điểm, đủ bảng/mã/công thức/ý chấm', () => {
  const buf = readFileSync(new URL('../public/mau-de-edumax.docx', import.meta.url));
  const { lines } = readDocx(buf);
  const qs = parseQuestions(lines);

  assert.equal(qs.length, 14);
  const byType = t => qs.filter(q => q.type === t);
  assert.equal(byType('mc').length, 6);
  assert.equal(byType('tf').length, 2);
  assert.equal(byType('short').length, 2);
  assert.equal(byType('essay').length, 4);

  assert.deepEqual(qs.partTotals, { mc: 3, tf: 2, short: 1, essay: 4 });
  assert.equal(qs.totalWarn, undefined);

  // Đáp án 6 câu MC: A(0), B(1), D(3), C(2), B(1), D(3)
  assert.deepEqual(byType('mc').map(q => q.answer), [0, 1, 3, 2, 1, 3]);
  // Câu 2: \pi sạch, không bọc \text{π}
  assert.ok(qs[1].options[0].includes('\\pi') && !qs[1].options[0].includes('\\text{π}'));
  // Câu 5: khối mã Python giữ thụt lề
  assert.ok(qs[4].text.includes('```') && qs[4].text.includes('    s = s + i'));
  // Câu 6: bảng nhiệt độ dạng Markdown pipe table
  assert.ok(qs[5].text.includes('| Tháng | 1 | 4 | 7 | 10 |') && qs[5].text.includes('| --- |'));

  // Đáp án 2 câu Đúng/Sai
  assert.deepEqual(byType('tf')[0].answer, [true, true, false, true]);
  assert.deepEqual(byType('tf')[1].answer, [true, true, false, false]);

  // Đáp án 2 câu Trả lời ngắn
  assert.equal(byType('short')[0].answer, '8');
  assert.equal(byType('short')[1].answer, '0,2');
  assert.ok(byType('short')[1].explain.includes('CH₄'));

  // 4 câu Tự luận: mỗi câu 1,0 điểm và tách ý chấm khớp tổng 1,0đ
  const essays = byType('essay');
  assert.deepEqual(essays.map(q => q.pts), [1, 1, 1, 1]);
  assert.deepEqual(parseGuide(essays[0].guide, 1).points.map(p => p.pts), [0.5, 0.5]);
  assert.deepEqual(parseGuide(essays[1].guide, 1).points.map(p => p.pts), [0.5, 0.25, 0.25]);
  assert.deepEqual(parseGuide(essays[2].guide, 1).points.map(p => p.pts), [0.5, 0.25, 0.25]);
  assert.deepEqual(parseGuide(essays[3].guide, 1).points.map(p => p.pts), [0.25, 0.5, 0.25]);

  // Không có câu nào bị cảnh báo lỗi
  assert.equal(qs.filter(q => q.warn.length > 0).length, 0);
});

test('Tổng điểm khác 10 thì báo cảnh báo, không tự sửa thang điểm', () => {
  const txt = `PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN (5 điểm)
Câu 1. 1+1=?
A. 1
B. 2
Đáp án: B
PHẦN IV. TỰ LUẬN (3 điểm)
Câu 1 (3,0 điểm). Trình bày.`;
  const qs = parseQuestions(textLines(txt));
  assert.deepEqual(qs.partTotals, { mc: 5, essay: 3 });
  assert.ok(qs.totalWarn && qs.totalWarn.includes('8'));
});

test('Tương thích ngược: 2 file mẫu cũ vẫn nhập được nếu tồn tại', () => {
  for (const f of ['public/mau-de.docx', 'public/mau-de-tu-luan.docx']) {
    const p = new URL('../' + f, import.meta.url);
    if (!existsSync(p)) continue;
    const { lines } = readDocx(readFileSync(p));
    const qs = parseQuestions(lines);
    assert.ok(qs.length > 0, `${f} phải đọc được câu hỏi`);
  }
});

const PORT = 4990 + Math.floor(Math.random() * 20), B = `http://localhost:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'edumax-word1-'));
let srv;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'matkhau-word-test-1' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
});
after(async () => {
  if (srv) { const done = new Promise(r => srv.once('exit', r)); srv.kill(); await done; }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('Chuyển hướng 302 từ link mẫu cũ (/mau-de.docx, /mau-de-tu-luan.docx) sang /mau-de-edumax.docx', async () => {
  for (const oldPath of ['/mau-de.docx', '/mau-de-tu-luan.docx']) {
    const r = await fetch(B + oldPath, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/mau-de-edumax.docx');
  }
  const rNew = await fetch(B + '/mau-de-edumax.docx');
  assert.equal(rNew.status, 200);
  const ab = await rNew.arrayBuffer();
  assert.ok(ab.byteLength > 30000);
});
