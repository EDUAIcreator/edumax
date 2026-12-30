// Hàm kiểm tra thuần của công cụ rà soát EduMax (giai đoạn B).
// Không DOM, không mạng — để node:test kiểm được trực tiếp.
// Dùng chung cho cả quét trang (tools/audit.mjs) lẫn phân tích log sau chạy.
export const KEY_LEAK_RE = /(?<![\w-])(nav|app|mobile|auth|music|bell|golden|exam|student|teacher|admin|daily|essay|formula|code|streak|lib|common|quiz|bank|material|contest|class|user|noti|theme|lang)\.[a-z0-9_]+(\.[a-z0-9_]+)*\b/gi;
// Chữ "undefined / null / NaN" hiện ra giao diện (đứng riêng thành từ).
export const BAD_TEXT_RE = /\bundefined\b|\bnull\b|\bNaN\b/g;
// "Khung " viết cứng trong golden.js (không dấu, quét mã không bắt được
// vì label khung có dấu: Đồng/Bạc/Vàng/Kim cương). Chuỗi hợp lệ duy nhất
// chứa "Khung" là "Chưa có khung".
export const HARDCODED_KHUNG_RE = /Khung\s+(Đồng|Bạc|Vàng|Kim cương)/g;
// Dấu hiệu trang lỗi / không có quyền / không tìm thấy.
export const NOT_FOUND_RE = /Không tìm thấy trang/;
export const FORBIDDEN_RE = /không xem được trang này/;
// Tên khóa dịch hoặc nhãn tiếng Anh còn sót trong trang tiếng Việt.
// (Heuristic: chỉ bắt các mẫu đã biết là khóa/nhãn EN, tránh bắt nhầm
// tên riêng, tên môn, nội dung đề.)
export const EN_LEAK_RES = [
  /Today'?s exam/i,
  /\bDashboard\b/,
  /\bMy exams\b/i,
  /\bPending grading\b/i,
  /\bGolden board\b/i,
  /\bDaily exam\b/i,
];
/** Tìm tên khóa dịch lộ ra trong văn bản hiển thị. */
export function findKeyLeaks(text = '') {
  return [...new Set([...String(text).matchAll(KEY_LEAK_RE)].map(m => m[0]))];
}
/** Tìm chữ undefined/null/NaN trong văn bản hiển thị. */
export function findBadText(text = '') {
  return [...new Set([...String(text).matchAll(BAD_TEXT_RE)].map(m => m[0]))];
}
/** Tìm "Khung Đồng/Bạc/..." viết cứng (loại trừ "Chưa có khung"). */
export function findHardcodedKhung(text = '') {
  return [...new Set([...String(text).matchAll(HARDCODED_KHUNG_RE)].map(m => m[0]))];
}
/** Tìm nhãn tiếng Anh còn sót trên trang tiếng Việt. */
export function findEnLeaks(text = '') {
  return EN_LEAK_RES.filter(re => re.test(String(text))).map(re => String(re));
}
/** Chuông có hiện số 0 không: badge .bell-n đang hiển thị mà text là "0". */
export function bellShowsZero(bellText, bellHidden) {
  return !bellHidden && String(bellText || '').trim() === '0';
}
/** Tràn ngang: scrollWidth vượt innerWidth quá 1px (cho phép làm tròn). */
export function hasOverflow(scrollW, innerW) {
  return Number(scrollW) > Number(innerW) + 1;
}
/** Tải quá 5 giây (mốc trong đặc tả). */
export function tooSlow(ms) {
  return Number(ms) > 5000;
}
/** Nút/chạm nhỏ hơn 44px trên điện thoại (mốc trong đặc tả). */
export function tooSmall(px) {
  return Number(px) < 44;
}

/* ---------- Những thứ ĐÃ BIẾT — công cụ chạm tới thì gắn cờ, không ghi lỗi mới ---------- */
// Bấm "Chờ chấm" hiện "Không tìm thấy trang": handler thuộc commit 31d5e6c,
// chưa gộp vào cây 0798902 — đã biết, tạm thời.
export const KNOWN_TEMPORARY = [
  { match: '#/cho-cham', why: 'handler Chờ chấm thuộc commit 31d5e6c, chưa gộp vào cây 0798902 — đã biết, tạm thời, KHÔNG ghi lỗi mới' },
];
// Link chết thuộc collab / LÀM ĐỀ 4+5 đang triển khai đợt 10.
export const KNOWN_DEAD_LINKS = [
  { match: '#/du-an', why: 'collab — đã biết, chờ đợt 10' },
  { match: '#/hoi-dap', why: 'collab — đã biết, chờ đợt 10' },
  { match: '#/bo-de', why: 'LÀM ĐỀ 4+5 — đã biết, chờ đợt 10' },
  { match: '#/lich-thi', why: 'LÀM ĐỀ 4+5 — đã biết, chờ đợt 10' },
  { match: '#/tieu-chi', why: 'LÀM ĐỀ 4+5 — đã biết, chờ đợt 10' },
  { match: '#/nop-lai-xem', why: 'LÀM ĐỀ 4+5 — đã biết, chờ đợt 10' },
];
// Quyết định đang chờ Chloe xác nhận — KHÔNG ghi thành lỗi.
export const KNOWN_DECISIONS = [
  { match: 'hom-nay-alias', why: '/hom-nay là alias về Tổng quan, không mục menu — đang chờ Chloe xác nhận' },
  { match: 'h1-tong-quan', why: 'H1 "Tổng quan" thay lời chào — đang chờ Chloe xác nhận' },
];
export function knownWhy(href = '') {
  const h = String(href);
  for (const k of [...KNOWN_TEMPORARY, ...KNOWN_DEAD_LINKS]) if (h.includes(k.match)) return k.why;
  return null;
}

/** Gộp các phát hiện của một trang thành một bản ghi, xếp mức theo đặc tả:
 *  mức 1: không dùng được; mức 2: dùng được nhưng sai; mức 3: chưa đẹp. */
export function buildFindings(page) {
  const out = [];
  const add = (sev, code, detail) => out.push({ sev, code, detail });
  if (page.blank) add(1, 'trang-trang', 'trang trắng (main rỗng, không h1, không form đăng nhập)');
  if (page.notFound) {
    const known = knownWhy(page.route || '') || knownWhy(page.hash || '');
    if (known) add(0, 'da-biet', known);
    else add(1, 'khong-tim-thay-trang', 'hiện "Không tìm thấy trang"');
  }
  if (page.forbidden && !page.expectForbidden) add(2, 'khong-du-quyen', 'hiện trang "không xem được trang này" dù vai trò được phép xem');
  if (page.jsErrors?.length) add(1, 'loi-js', page.jsErrors.slice(0, 3).join(' | '));
  if (page.failedReqs?.length) add(1, 'api-4xx-5xx', page.failedReqs.slice(0, 3).join(' | '));
  if (page.loadMs != null && tooSlow(page.loadMs)) add(2, 'tai-cham', `tải ${Math.round(page.loadMs)} ms (> 5000 ms)`);
  if (page.overflow) add(1, 'tran-ngang', `scrollWidth=${page.scrollW} > innerWidth=${page.innerW}` + (page.wide?.length ? `; phần tử tràn: ${page.wide.slice(0, 3).join(', ')}` : ''));
  if (page.wideImgs?.length) add(2, 'anh-vuot-khung', page.wideImgs.slice(0, 3).join(', '));
  if (page.smallBtns?.length) add(2, 'nut-nho-44px', page.smallBtns.slice(0, 5).join(', '));
  if (page.coveredBtns?.length) add(1, 'nut-bi-che', page.coveredBtns.slice(0, 3).join(', '));
  if (page.keyLeaks?.length) add(2, 'ten-khoa-dich', page.keyLeaks.slice(0, 5).join(', '));
  if (page.badText?.length) add(2, 'chu-undefined-null-nan', page.badText.join(', '));
  if (page.khung?.length) add(2, 'khung-viet-cung', page.khung.join(', '));
  if (page.enLeaks?.length) add(2, 'lan-ngon-ngu', page.enLeaks.join(', '));
  if (page.bellZero) add(2, 'chuong-hien-so-0', 'chuông hiện số 0');
  if (page.missingKeys?.length) add(3, 'thieu-khoa-dich', page.missingKeys.slice(0, 5).join(', '));
  if (page.noReaction?.length) add(2, 'bam-khong-phan-ung', page.noReaction.slice(0, 5).join(', '));
  return out;
}
/** Đếm phát hiện theo mức (bỏ qua mức 0 = đã biết). */
export function countBySeverity(findings) {
  const c = { 1: 0, 2: 0, 3: 0, known: 0 };
  for (const f of findings) {
    if (f.sev === 0) c.known++;
    else if (c[f.sev] !== undefined) c[f.sev]++;
  }
  return c;
}
