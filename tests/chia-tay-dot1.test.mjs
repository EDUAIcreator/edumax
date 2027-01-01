// Mục 9 (28/12): "chia tay" → "chia thủ công hoặc ngẫu nhiên" ở mọi chỗ
// theo nghĩa chia nhóm. Chỉ đổi chữ, không đổi logic chia nhóm/snapshot/flow.
// Chạy trên cây mã (không cần máy chủ, không chạm dữ liệu thật).
import test from 'node:test'; import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs'; import { join, relative } from 'node:path';
import { setLang, tStr } from '../public/js/i18n.js';
import frag from '../public/i18n/frag.teacher.js';

/* "chia tay" viết cách nào cũng bắt: "chia tay", "chia_tay", "chia-tay"
 * (không phân biệt hoa/thường). Chuỗi "chiatay" dính liền (slug phiên bản
 * 2026.12.28-chiatay.1) KHÔNG khớp mẫu này — đó là mã phiên bản, không
 * phải cụm từ hiển thị, và được khóa riêng ở test phiên bản dưới. */
const OLD = /chia[\s_-]tay/i;
/* Không có chỗ nào trong cây dùng "chia tay" theo nghĩa tạm biệt (farewell)
 * — đã grep toàn cây trước khi sửa: chỉ 3 chỗ, cả 3 đều nghĩa chia nhóm.
 * Vì vậy test này không cần whitelist nghĩa tạm biệt; nếu sau này có chỗ
 * dùng theo nghĩa tạm biệt thì thêm vào ALLOWLIST kèm lý do, không xóa test. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'data']);
const SELF = join('tests', 'chia-tay-dot1.test.mjs');
const walk = (d, out = []) => {
  for (const e of readdirSync(d)) {
    const p = join(d, e), rel = relative(process.cwd(), p);
    if (rel === SELF) continue;
    const s = statSync(p);
    if (s.isDirectory()) { if (!SKIP_DIRS.has(e)) walk(p, out); continue; }
    if (!s.isFile() || s.size > 2 * 1024 * 1024) continue;
    const buf = readFileSync(p);
    if (buf.includes(0)) continue; // tệp nhị phân
    const text = buf.toString('utf8'), m = OLD.exec(text);
    if (m) out.push(rel + ': ' + JSON.stringify(text.slice(Math.max(0, m.index - 60), m.index + 80)));
  }
  return out;
};

test('cây mã: không còn "chia tay"/"chia_tay" (mọi dạng viết) ở bất cứ đâu', () => {
  const left = walk(process.cwd());
  assert.equal(left.length, 0, 'còn "chia tay" trong cây:\n' + left.join('\n'));
  assert.equal(frag.vi['collab.chia_tay'], undefined, 'khóa cũ collab.chia_tay còn trong từ điển VI');
  assert.equal(frag.en['collab.chia_tay'], undefined, 'khóa cũ collab.chia_tay còn trong từ điển EN');
});

test('từ điển: khóa mới có đủ VI+EN với đúng chữ Chloe chốt', async () => {
  assert.equal(frag.vi['collab.bam_chia_nhom'], 'Bấm “Chia nhóm” để chia thủ công hoặc ngẫu nhiên.');
  assert.equal(frag.en['collab.bam_chia_nhom'], 'Click “Split into groups” to assign manually or randomly.');
  /* collab.chia_thu_cong là lựa chọn "thủ công" trong hộp chọn Cách chia,
   * đứng cạnh lựa chọn "Ngẫu nhiên" — nên chỉ nói "thủ công", không thêm
   * "hoặc ngẫu nhiên" (thêm vào sẽ trùng lựa chọn Ngẫu nhiên và sai nghĩa).
   * Bản Anh giữ nguyên "Manual (pick each student)" vì đó cũng là lựa
   * chọn thủ công duy nhất, không phải cụm gộp. */
  assert.equal(frag.vi['collab.chia_thu_cong'], 'Chia thủ công (chọn từng em)');
  assert.equal(frag.en['collab.chia_thu_cong'], 'Manual (pick each student)');
  assert.ok(!/chia[\s_-]tay/i.test(frag.vi['collab.bam_chia_nhom'] + frag.vi['collab.chia_thu_cong'] + frag.en['collab.bam_chia_nhom'] + frag.en['collab.chia_thu_cong']));
  try {
    await setLang('vi');
    assert.equal(tStr('collab.bam_chia_nhom'), 'Bấm “Chia nhóm” để chia thủ công hoặc ngẫu nhiên.');
    assert.equal(tStr('collab.chia_thu_cong'), 'Chia thủ công (chọn từng em)');
    await setLang('en');
    assert.equal(tStr('collab.bam_chia_nhom'), 'Click “Split into groups” to assign manually or randomly.');
    assert.equal(tStr('collab.chia_thu_cong'), 'Manual (pick each student)');
  } finally { await setLang('vi'); }
});

test('hộp xác nhận chia lại nhóm: hộp chọn Cách chia + gợi ý khi chưa chia dùng khóa mới', () => {
  const src = readFileSync(new URL('../public/js/collab.js', import.meta.url), 'utf8');
  assert.ok(!OLD.test(src), 'public/js/collab.js còn "chia tay"');
  // Hộp chọn Cách chia trong hộp thoại chia (lại) nhóm: 2 lựa chọn Ngẫu
  // nhiên / Thủ công — lựa chọn thủ công phải là khóa mới.
  assert.ok(src.includes("tStr('collab.chia_thu_cong')"), 'hộp chọn Cách chia chưa dùng khóa collab.chia_thu_cong');
  assert.ok(!src.includes('collab.chia_tay'), 'public/js/collab.js còn dùng khóa cũ collab.chia_tay');
  // Khi dự án chưa có nhóm nào, trang dự án gợi ý bằng khóa bam_chia_nhom
  // (câu đã sửa) — hộp xác nhận chia lại cũng dùng cùng khóa tiêu đề.
  assert.ok(src.includes("tStr('collab.bam_chia_nhom')"), 'trang dự án chưa dùng khóa collab.bam_chia_nhom cho gợi ý chia nhóm');
});

test('phiên bản mới 2026.12.28-tronde.1', () => {
  const mob = readFileSync(join(process.cwd(), 'public/js/mobile.js'), 'utf8');
  assert.ok(mob.includes("APP_VERSION = '2026.12.28-tronde.1'"));
  const idx = readFileSync(join(process.cwd(), 'public/index.html'), 'utf8');
  assert.equal((idx.match(/\?v=2026.12.28-tronde.1/g) || []).length, 5, 'đủ 5 asset ?v= mới');
});
