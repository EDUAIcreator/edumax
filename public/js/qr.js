import { t } from './i18n.js';
/* Chuỗi thường từ t(): t() ở HEAD trả chuỗi; bản refactor song ngữ trong
 * cây làm việc trả đối tượng Raw — lấy .s khi cần chuỗi (thông báo lỗi,
 * aria-label), còn trong template html`` thì dùng t() trực tiếp. */
const ts = (k, v) => { const r = t(k, v); return typeof r === 'string' ? r : r.s; };
// Mã QR tự viết trong repo — KHÔNG thêm thư viện.
// Chế độ byte (UTF-8), mức sửa lỗi M, phiên bản 1–10 (đủ cho URL tham gia
// lớp ~45 ký tự: cần phiên bản 3 ở mức M). Viết theo đặc tả QR (ISO/IEC
// 18004): Reed-Solomon trên GF(256), thông tin định dạng BCH(15,5), thông
// tin phiên bản BCH(18,6), 8 mặt nạ + chấm phạt để chọn mặt nạ tốt nhất.
// Đã xác thực: ma trận trùng khớp với thư viện Python `qrcode` trên nhiều
// chuỗi mẫu, và giải mã được bằng pyzbar (xem tests/lop-hoc-a.test.mjs).
const EC_M = 0; // mức sửa lỗi M: chỉ số định dạng L=01, M=00, Q=11, H=10
const TOTAL_CW = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346]; // tổng số codeword theo phiên bản 1–10
const EC_CW_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // số codeword sửa lỗi mỗi khối (mức M)
const EC_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]; // số khối sửa lỗi (mức M)
const ALIGN_POS = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASK_FN = [
  (r, c) => (r + c) % 2 === 0, (r, c) => r % 2 === 0, (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
  (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
];
/* --- Trường Galois GF(256), đa thức nguyên thủy x^8+x^4+x^3+x^2+1 (0x11D) --- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
/* Đa thức sinh Reed-Solomon: (x − α^0)(x − α^1)…(x − α^(deg−1)).
 * Trả về deg hệ số, bỏ hạng tử x^deg, thứ tự giảm dần (hệ số của
 * x^(deg−1) trước, hệ số tự do sau) — đúng dạng phép chia tổng hợp cần. */
function rsGenerator(deg) {
  let p = [1]; // thứ tự tăng dần: p[0] là hệ số tự do
  for (let i = 0; i < deg; i++) { const q = new Array(p.length + 1).fill(0); for (let j = 0; j < p.length; j++) { q[j] ^= gfMul(p[j], EXP[i]); q[j + 1] ^= p[j]; } p = q; }
  return p.slice(0, deg).reverse();
}
/* Phần dư của data(x)·x^deg chia cho đa thức sinh — chính là các byte sửa lỗi. */
function rsRemainder(data, gen) {
  const res = new Array(gen.length).fill(0);
  for (const b of data) { const f = b ^ res[0]; res.copyWithin(0, 1); res[res.length - 1] = 0; for (let i = 0; i < gen.length; i++) res[i] ^= gfMul(gen[i], f); }
  return res;
}
/* Thông tin định dạng 15 bit: BCH(15,5), đa thức sinh 0x537, mặt nạ 0x5412. */
function formatBits(mask) { let d = (EC_M << 3) | mask, rem = d; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537); return ((d << 10) | rem) ^ 0x5412; }
/* Thông tin phiên bản 18 bit (chỉ phiên bản ≥ 7): BCH(18,6), sinh 0x1F25. */
function versionBits(ver) { let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1F25); return (ver << 12) | rem; }
/* Mã hoá chuỗi thành các codeword dữ liệu (đã thêm terminator + đệm 0xEC/0x11). */
function dataCodewords(text, ver) {
  const bytes = new TextEncoder().encode(text);
  const dataLen = TOTAL_CW[ver] - EC_CW_PER_BLOCK[ver] * EC_BLOCKS[ver];
  const ccBits = ver <= 9 ? 8 : 16;
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(0b0100, 4); put(bytes.length, ccBits);
  for (const b of bytes) put(b, 8);
  const cap = dataLen * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const pad = [0xEC, 0x11]; let pi = 0;
  while (bits.length < cap) put(pad[pi++ % 2], 8);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; cw.push(v); }
  return cw;
}
/** Trả về { version, size, modules } — modules là mảng size×size giá trị
 *  0/1 (1 = ô đen). Ném lỗi nếu chuỗi quá dài cho phiên bản 10 mức M. */
export function qrMatrix(text) {
  if (typeof text !== 'string' || !text.length) throw new Error(ts('qr.chuoi_qr_trong'));
  const bytes = new TextEncoder().encode(text);
  let ver = 0;
  for (let v = 1; v <= 10; v++) {
    const dataLen = TOTAL_CW[v] - EC_CW_PER_BLOCK[v] * EC_BLOCKS[v];
    const need = 4 + (v <= 9 ? 8 : 16) + bytes.length * 8;
    if (need <= dataLen * 8) { ver = v; break; }
  }
  if (!ver) throw new Error(ts('qr.chuoi_qua_dai_cho_ma_qr'));
  const size = ver * 4 + 17;
  const data = dataCodewords(text, ver);
  /* Chia codeword dữ liệu thành các khối (khối dài hơn khối ngắn tối đa 1),
   * tính byte sửa lỗi từng khối, rồi xen kẽ dữ liệu + sửa lỗi. */
  const nb = EC_BLOCKS[ver], ecLen = EC_CW_PER_BLOCK[ver], gen = rsGenerator(ecLen);
  const dataLen = data.length, shortLen = Math.floor(dataLen / nb), nLong = dataLen % nb;
  const blocks = []; let off = 0;
  for (let i = 0; i < nb; i++) { const len = i < nb - nLong ? shortLen : shortLen + 1; const d = data.slice(off, off + len); off += len; blocks.push({ d, ec: rsRemainder(d, gen) }); }
  const all = [];
  for (let i = 0; i < shortLen + 1; i++) for (const b of blocks) if (i < b.d.length) all.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) all.push(b.ec[i]);
  /* Vẽ ma trận: mẫu chức năng, đặt dữ liệu theo đường zigzag, áp mặt nạ. */
  const mods = Array.from({ length: size }, () => new Array(size).fill(null));
  const func = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, v, isFunc = true) => { if (r < 0 || c < 0 || r >= size || c >= size) return; mods[r][c] = v; if (isFunc) func[r][c] = true; };
  const finder = (r, c) => { for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue; const edge = dr === -1 || dr === 7 || dc === -1 || dc === 7; const inner = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6; set(rr, cc, edge ? 0 : inner ? ((dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)) ? 1 : 0) : 0); } };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  // Dải định thời chỉ chạy giữa các ô tìm — không ghi đè lên ô tìm.
  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0 ? 1 : 0); set(i, 6, i % 2 === 0 ? 1 : 0); }
  // Mẫu căn chỉnh: chỉ bỏ qua mẫu chồng lên ô tìm ở 3 góc; mẫu có tâm nằm
  // trên dải định thời (vd (6,28), (28,6) ở phiên bản ≥ 7) VẪN vẽ — dải
  // định thời bị ngắt tại mẫu căn chỉnh chứ không thay thế nó.
  const inFinder = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
  for (const r of ALIGN_POS[ver]) for (const c of ALIGN_POS[ver]) { if (inFinder(r, c)) continue; for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) === 1 ? 0 : 1); }
  set(size - 8, 8, 1); // ô đen cố định
  if (ver >= 7) { const vb = versionBits(ver); for (let i = 0; i < 18; i++) { const b = (vb >> i) & 1; set(Math.floor(i / 3), size - 11 + (i % 3), b); set(size - 11 + (i % 3), Math.floor(i / 3), b); } }
  // Giữ chỗ cho thông tin định dạng (chỉ vẽ sau khi áp mặt nạ): đánh dấu
  // là ô chức năng để dữ liệu không đặt vào rồi bị ghi đè. Bản sao 1:
  // hàng 8 (bit 14→7) + cột 8 (bit 6→0). Bản sao 2 (chuyển vị của bản 1):
  // cột 8, 7 ô (bit 14→8) + hàng 8, 8 ô (bit 7→0). Ô (size-8,8) là ô đen
  // cố định, không thuộc thông tin định dạng.
  for (let i = 0; i <= 5; i++) { set(8, i, 0); set(i, 8, 0); }
  set(8, 7, 0); set(8, 8, 0); set(7, 8, 0);
  for (let i = 9; i < 15; i++) set(14 - i, 8, 0);
  for (let i = 0; i < 7; i++) set(size - 1 - i, 8, 0);
  for (let i = 0; i < 8; i++) set(8, size - 8 + i, 0);
  const bits = [];
  for (const b of all) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j, r = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (mods[r][c] === null) set(r, c, bits[bi++] ?? 0, false);
      }
    }
  }
  /* Chọn mặt nạ tốt nhất theo 4 quy tắc phạt của đặc tả. */
  const penalty = m => {
    let p = 0;
    for (let r = 0; r < size; r++) { let run = 1, prev = m[r][0]; for (let c = 1; c < size; c++) { if (m[r][c] === prev) { if (++run === 5) p += 3; else if (run > 5) p += 1; } else { prev = m[r][c]; run = 1; } } }
    for (let c = 0; c < size; c++) { let run = 1, prev = m[0][c]; for (let r = 1; r < size; r++) { if (m[r][c] === prev) { if (++run === 5) p += 3; else if (run > 5) p += 1; } else { prev = m[r][c]; run = 1; } } }
    for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
    const pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const has = (arr, i, pat) => pat.every((v, k) => arr[i + k] === v);
    for (let r = 0; r < size; r++) for (let i = 0; i <= size - 11; i++) if (has(m[r], i, pat) || has(m[r], i, pat2)) p += 40;
    for (let c = 0; c < size; c++) { const col = m.map(row => row[c]); for (let i = 0; i <= size - 11; i++) if (has(col, i, pat) || has(col, i, pat2)) p += 40; }
    const dark = m.flat().reduce((a, b) => a + b, 0), pct = dark * 100 / (size * size);
    p += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return p;
  };
  let best = null, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = mods.map(row => row.slice());
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!func[r][c] && MASK_FN[mask](r, c)) m[r][c] ^= 1;
    const fb = formatBits(mask);
    // Chuỗi định dạng đặt theo thứ tự bit cao → thấp: bit 14 ở (8,0),
    // bit 0 ở (0,8). Bản sao 2 là chuyển vị: cột 8, 7 ô (bit 14→8) rồi
    // hàng 8, 8 ô (bit 7→0).
    for (let i = 0; i <= 5; i++) m[8][i] = (fb >> (14 - i)) & 1;
    m[8][7] = (fb >> 8) & 1; m[8][8] = (fb >> 7) & 1; m[7][8] = (fb >> 6) & 1;
    for (let i = 9; i < 15; i++) m[14 - i][8] = (fb >> (14 - i)) & 1;
    for (let i = 0; i < 7; i++) m[size - 1 - i][8] = (fb >> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) m[8][size - 8 + i] = (fb >> (7 - i)) & 1;
    m[size - 8][8] = 1;
    const score = penalty(m);
    if (score < bestScore) { bestScore = score; best = m; }
  }
  return { version: ver, size, modules: best };
}
/** SVG mã QR cho một chuỗi — dùng trong đầu trang lớp (mã tham gia).
 *  `px` là kích thước hiển thị; quiet zone 4 ô theo đặc tả. */
export function qrSvg(text, px = 120) {
  const { size, modules } = qrMatrix(text);
  const q = 4, n = size + q * 2, cell = px / n;
  let rects = '';
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (modules[r][c]) rects += `<rect x="${((c + q) * cell).toFixed(2)}" y="${((r + q) * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}"/>`;
  return `<svg class="qr" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" role="img" aria-label="${ts('qr.ma_qr_tham_gia_lop')}" xmlns="http://www.w3.org/2000/svg"><rect width="${px}" height="${px}" fill="#fff"/>${rects}</svg>`;
}
