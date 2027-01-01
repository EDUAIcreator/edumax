/* --- Tên đăng nhập hàng loạt (quy tắc mới 26/12, thay quy tắc cũ):
 * họ tên bỏ dấu + ngày/tháng sinh (ddmm); trùng thì thêm 2 số cuối năm
 * sinh, rồi -2, -3...; TẤT CẢ tên đăng nhập đều phải kèm ngày tháng sinh
 * (Chloe, 21:14) — KHÔNG còn nhánh chỉ-họ-tên: thiếu ngày sinh thì lỗi,
 * không tạo tài khoản. Module thuần (không chạm DB): máy chủ truyền isTaken()
 * vào để kiểm tra trùng với toàn bộ tài khoản + trong đợt. Không dùng fold()
 * ở đây: hàm bỏ dấu riêng, xử lý rõ đ/Đ → d. */
import { run, one, now } from './db.mjs';

/** Bỏ dấu tiếng Việt để tạo tên đăng nhập: thường, liền, chỉ a-z0-9.
 * 'Đỗ Duy Bình' → 'doduybinh'. Gõ dấu tổ hợp hay nhiều dấu cách đều được. */
export function slugName(name) {
  return slugWords(name).join('');
}

/** Họ tên tách thành từng từ đã bỏ dấu (để rút gọn khi tên quá dài). */
export function slugWords(name) {
  return String(name ?? '').normalize('NFC').trim().toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

/** Khóa chuẩn hóa họ tên để so trùng: bỏ dấu, thường hết, gộp khoảng
 *  trắng ('  Nguyễn   Văn An ' và 'nguyen van an' → cùng khóa
 *  'nguyen van an'). Dùng hàm bỏ dấu sẵn có slugWords, không tự chế. */
export const nameKey = name => slugWords(name).join(' ');

/** Hiểu ngày sinh: '11/04/2011', '11/4/2011', '1/2/2011' (luôn ngày
 * trước, tháng sau) và ô ngày của Excel (số serial, vd 44914).
 * Ngày sai như 31/02 thì trả { error } — không tự đoán. */
export function parseDob(raw) {
  if (raw == null || String(raw).trim() === '') return { dob: null };
  if (typeof raw === 'number' || /^\d{5}$/.test(String(raw).trim())) {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 20000 && n <= 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + n * 864e5);
      return { dob: { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() } };
    }
    return { error: 'Ngày sinh không hợp lệ' };
  }
  const s = String(raw).trim();
  let d, mo, y;
  const iso = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  const dmy = !iso && s.match(/^(\d{1,2})[\/\-. ]+(\d{1,2})[\/\-. ]+(\d{4})$/);
  const d8 = !iso && !dmy && s.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (iso) { y = +iso[1]; mo = +iso[2]; d = +iso[3]; }
  else if (dmy) { d = +dmy[1]; mo = +dmy[2]; y = +dmy[3]; }
  else if (d8) { d = +d8[1]; mo = +d8[2]; y = +d8[3]; }
  else return { error: 'Ngày sinh phải dạng ngày/tháng/năm' };
  if (y < 1900 || y > 2100) return { error: 'Năm sinh không hợp lệ' };
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return { error: 'Ngày sinh không tồn tại (ví dụ 31/02)' };
  return { dob: { d, m: mo, y } };
}

/** '11/04/2011' để hiện ở màn hình xem trước. */
export const dobText = dob => dob ? `${String(dob.d).padStart(2, '0')}/${String(dob.m).padStart(2, '0')}/${dob.y}` : '';

/** Tên gốc chưa thêm hậu tố: họ tên bỏ dấu + ddmm (nếu có ngày sinh).
 * Tối đa 40 ký tự: tên quá dài thì rút chữ đệm còn chữ cái đầu, giữ họ,
 * tên và ngày sinh; cực đoan thì cắt bớt họ nhưng luôn giữ đủ ddmm. */
export function baseFromName(name, dob) {
  const words = slugWords(name);
  if (!words.length) return '';
  const ddmm = dob ? String(dob.d).padStart(2, '0') + String(dob.m).padStart(2, '0') : '';
  const join = ws => ws.join('') + ddmm;
  let base = join(words);
  if (base.length <= 40) return base;
  if (words.length > 2) {
    const short = [words[0], ...words.slice(1, -1).map(w => w[0]), words[words.length - 1]];
    base = join(short);
    if (base.length <= 40) return base;
  }
  const tail = words[words.length - 1] + ddmm;
  const head = words[0].slice(0, Math.max(1, 40 - tail.length));
  return (head + tail).slice(0, 40 - ddmm.length) + ddmm;
}

/** Chọn tên đăng nhập đầu tiên chưa dùng.
 * isTaken(u): true nếu u đã có người dùng (máy chủ) hoặc đã cấp trong đợt.
 * Trả { username, notes[] }: notes ghi lý do để tô vàng ở màn hình xem trước.
 * Thiếu ngày sinh → trả { error } (mọi tên đăng nhập đều phải kèm ngày
 * tháng sinh; không còn nhánh chỉ-họ-tên). */
export function allocateUsername({ base, dob, isTaken }) {
  const notes = [];
  if (!dob) return { username: '', notes, error: 'Thiếu ngày sinh — tên đăng nhập phải kèm ngày tháng sinh' };
  const yy = String(dob.y).slice(-2);
  const fit = (core, suffix) => core.slice(0, 40 - suffix.length) + suffix;
  let u = fit(base, '');
  if (!isTaken(u)) return { username: u, notes };
  notes.push('Đã có người dùng tên này — thêm 2 số cuối năm sinh');
  u = fit(base, yy);
  if (!isTaken(u)) return { username: u, notes };
  for (let n = 2; n <= 999; n++) {
    const suffix = yy + '-' + n;
    u = fit(base, suffix);
    if (!isTaken(u)) {
      notes.push(`Đã có người dùng tên này — thêm số -${n}`);
      return { username: u, notes };
    }
  }
  throw new Error('Không tạo được tên đăng nhập duy nhất cho học sinh này.');
}

/** Các dạng viết của ngày sinh — để chặn dùng ngày sinh làm mật khẩu (phần 3). */
export function dobForms(dob) {
  if (!dob) return [];
  const dd = String(dob.d).padStart(2, '0'), mm = String(dob.m).padStart(2, '0'), yyyy = String(dob.y), yy = yyyy.slice(-2);
  return [dd + mm + yyyy, dd + '/' + mm + '/' + yyyy, dd + mm, mm + dd + yyyy, yyyy + mm + dd, yyyy, dd + mm + yy];
}

/** Ngày sinh đã lưu của một tài khoản, ở bất cứ dạng nào hệ thống đang giữ:
 * object {d,m,y}, chuỗi 'dd/mm/yyyy', chuỗi ISO 'yyyy-mm-dd', hoặc số serial
 * ngày của Excel. Trả {d,m,y} hoặc null khi không có / không hiểu được.
 * KHÔNG tự bịa ngày sinh. */
export function dobFromStored(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'object' && Number.isInteger(v.d) && Number.isInteger(v.m) && Number.isInteger(v.y)) return { d: v.d, m: v.m, y: v.y };
  if (typeof v === 'number') { const p = parseDob(v); return p.dob || null; }
  const s = String(v).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) { const p = parseDob(`${iso[3]}/${iso[2]}/${iso[1]}`); return p.dob || null; }
  const p = parseDob(s);
  return p.dob || null;
}

/* --- Bí danh tên cũ (delta 22:11): sau khi đổi tên, tên cũ còn dùng được
 * 30 ngày để đăng nhập (nhập tên cũ + đúng mật khẩu thì vào được, sau đó
 * hiện tên mới). Tên cũ không cấp cho người khác trong thời gian này.
 * Bảng tạo lúc import (giống notices) để mọi đường vào đều có bảng. --- */
export const ALIAS_DAYS = 30;
export const ALIAS_MS = ALIAS_DAYS * 864e5;
run(`CREATE TABLE IF NOT EXISTS username_aliases(old_username TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, new_username TEXT NOT NULL, expires_at INTEGER NOT NULL)`);
run(`CREATE INDEX IF NOT EXISTS i_alias_user ON username_aliases(user_id)`);
/** Tên cũ còn hạn bí danh không (đang trong 30 ngày sau đổi tên). */
export function isAliasActive(u) {
  u = String(u || '').trim().toLowerCase();
  if (!u) return false;
  return !!one('SELECT 1 FROM username_aliases WHERE old_username=? AND expires_at>?', u, now());
}
/** Tên đăng nhập đã có người dùng (tài khoản hiện tại) hoặc đang là bí danh
 * tên cũ còn hạn — không cấp cho người khác. */
export function isUsernameTaken(u) {
  u = String(u || '').trim().toLowerCase();
  if (!u) return false;
  return !!one('SELECT 1 FROM users WHERE username=?', u) || isAliasActive(u);
}

/* --- Đổi tên hàng loạt (phần 4): tài khoản nào chưa có ngày sinh lưu thì
 * KHÔNG đổi tên (Chloe, 21:14) — liệt kê riêng "cần bổ sung ngày sinh trước
 * khi đổi tên". Ngày sinh hiện chỉ dùng tạm lúc tạo, chưa lưu vào hệ thống
 * (agent khác đang làm phần lưu ngày sinh + giáo viên sửa ngày sinh trong
 * danh sách lớp) nên phần lớn tài khoản đang có sẽ rơi vào nhóm này; khi
 * phần đó xong, công cụ này đọc ngày sinh ĐÃ LƯU (renamePreview truyền
 * s.dob vào đây). Không tự chạy khi khởi động — chỉ chạy khi quản trị bấm
 * xác nhận. --- */
export function migrateRenames() {
  run(`CREATE TABLE IF NOT EXISTS username_renames(id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, old_username TEXT NOT NULL, new_username TEXT NOT NULL, by_id TEXT, at INTEGER, undone INTEGER DEFAULT 0)`);
  run(`CREATE INDEX IF NOT EXISTS i_renames_batch ON username_renames(batch_id)`);
}
/** Tính tên mới cho toàn bộ học sinh. students: [{id, name, username, dob, classes}]
 * theo thứ tự ổn định; dob là ngày sinh ĐÃ LƯU (object {d,m,y} hoặc chuỗi —
 * xem dobFromStored), null khi chưa có. takenOutside(u): true nếu u thuộc
 * tài khoản không phải học sinh (tên cũ của học sinh đang được giải phóng
 * nên không chặn). Trả rows [{id, name, oldUsername, newUsername, classes,
 * changed, missingDob, needsDob, notes, error}]. Em thiếu ngày sinh:
 * needsDob=true, giữ nguyên tên cũ, không đổi. */
export function computeRenameAll(students, takenOutside) {
  const taken = new Set();
  const dobs = new Map(students.map(s => [s.id, dobFromStored(s.dob)]));
  for (const s of students) if (!dobs.get(s.id)) taken.add(s.username); // tên của em chưa đổi vẫn bị chiếm
  return students.map(s => {
    const row = { id: s.id, name: s.name, oldUsername: s.username, newUsername: s.username, classes: s.classes || [], changed: false, missingDob: true, needsDob: false, notes: [], error: '' };
    const dob = dobs.get(s.id);
    if (!dob) { row.needsDob = true; row.notes = ['Cần bổ sung ngày sinh trước khi đổi tên']; return row; }
    row.missingDob = false;
    const base = baseFromName(s.name, dob);
    if (!base) { row.error = 'Thiếu họ tên'; return row; }
    const a = allocateUsername({ base, dob, isTaken: u => taken.has(u) || takenOutside(u) });
    if (a.error) { row.error = a.error; return row; }
    taken.add(a.username);
    row.newUsername = a.username;
    row.changed = a.username !== s.username;
    row.notes = row.changed ? a.notes : ['Giữ nguyên'];
    return row;
  });
}
