// Giao cho nhiều lớp (Phần A).
// - Một kỳ thi gắn nhiều lớp qua bảng contest_classes. Mỗi dòng lớp có thể
//   có giờ mở/đóng riêng (NULL = theo giờ chung của kỳ thi) và cờ đóng riêng.
// - Migration: kỳ thi cũ có class_id nhưng chưa có dòng contest_classes thì
//   chuyển sang bảng mới (sao lưu DB trước bằng runBackup). Lặp lại được.
// - Trạng thái/giờ hiệu lực tính theo từng lớp. Học sinh thuộc nhiều lớp
//   dùng lớp đang mở có hạn muộn nhất; công bố sau khi kết thúc chỉ khi
//   TẤT CẢ các lớp đã đóng (tránh lớp thi trước lộ đáp án cho lớp thi sau).
import { all, one, run, uid, now } from './db.mjs';
import { runBackup } from './backup.mjs';
import { E } from './auth.mjs';

const hasCol = (table, col) => !!one(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`, col);

export function migrateMultiClass() {
  // --- Cập nhật nhanh (Mở đề bước 3, 28/12): số phiên bản dữ liệu của
  // từng lớp — tăng mỗi khi bài của lớp đổi (giao/sửa/đóng/bớt lớp, thi bù,
  // bài ôn thêm, tự luận mở/đóng). Trình duyệt hỏi định kỳ và chỉ tải lại
  // khi số đổi. Bảng mới rỗng; lớp chưa có dòng thì phiên bản là 0. ---
  run(`CREATE TABLE IF NOT EXISTS class_versions(class_id TEXT PRIMARY KEY, v INTEGER NOT NULL DEFAULT 0, updated INTEGER)`);
  // Nhóm lớp hay dùng (ví dụ "Khối 12") — bảng mới, tạo luôn.
  run(`CREATE TABLE IF NOT EXISTS class_groups(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, classes TEXT NOT NULL DEFAULT '[]', created INTEGER)`);
  const needCols = !hasCol('contest_classes', 'open_at') || !hasCol('contest_classes', 'close_at') || !hasCol('contest_classes', 'closed');
  const legacy = all(`SELECT id,class_id FROM contests WHERE class_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contest_classes WHERE contest_id=contests.id)`);
  if (!needCols && !legacy.length) return { migrated: false };
  // Sao lưu trước khi chuyển dữ liệu cũ sang bảng mới.
  if (legacy.length) runBackup(true);
  if (!hasCol('contest_classes', 'open_at')) run('ALTER TABLE contest_classes ADD COLUMN open_at INTEGER');
  if (!hasCol('contest_classes', 'close_at')) run('ALTER TABLE contest_classes ADD COLUMN close_at INTEGER');
  if (!hasCol('contest_classes', 'closed')) run('ALTER TABLE contest_classes ADD COLUMN closed INTEGER');
  for (const c of legacy) run('INSERT INTO contest_classes(contest_id,class_id) VALUES(?,?)', c.id, c.class_id);
  return { migrated: true, legacy: legacy.length };
}

// --- Cập nhật nhanh (Mở đề bước 3, 28/12): số phiên bản dữ liệu của từng
// lớp. Tăng 1 mỗi lần bài của lớp đổi; trình duyệt so sánh số này để biết
// có cần tải lại không. Lỗi tăng số không chặn thao tác chính (gọi sau khi
// ghi xong, ngoài tx) — số phiên bản chỉ dùng để báo "có đổi", chậm một
// nhịp vẫn đúng vì lần hỏi sau sẽ thấy số mới. ---
export function classVersion(classId) {
  return one('SELECT v FROM class_versions WHERE class_id=?', classId)?.v || 0;
}
export function bumpClassVersion(classId) {
  if (!classId) return;
  run("INSERT INTO class_versions(class_id,v,updated) VALUES(?,?,?) ON CONFLICT(class_id) DO UPDATE SET v=class_versions.v+1, updated=excluded.updated", classId, 1, now());
}
export function bumpClassVersions(ids) { for (const id of new Set(ids || [])) bumpClassVersion(id); }

// Các lớp được giao của một kỳ thi, kèm giờ riêng + trạng thái từng lớp.
export function classRowsOf(contestId) {
  return all('SELECT cc.*,k.name,k.grade FROM contest_classes cc JOIN classes k ON k.id=cc.class_id WHERE cc.contest_id=? ORDER BY k.name', contestId);
}
export const effOpen = (c, row) => row?.open_at ?? c.open_at ?? null;
export const effClose = (c, row) => row?.close_at ?? c.close_at ?? null;

// Trạng thái của MỘT lớp trong một kỳ thi (c = dòng contests).
export function classState(c, row) {
  const t = now();
  if (c.closed || row?.closed) return 'closed';
  const cl = effClose(c, row); if (cl && t >= cl) return 'closed';
  const op = effOpen(c, row); if (op && t < op) return 'soon';
  return 'open';
}
// Trạng thái toàn cục cũ (kỳ thi chỉ có mã vào, hoặc giáo viên/quản trị xem).
export function globalState(c) {
  const t = now();
  if (c.closed || (c.close_at && t >= c.close_at)) return 'closed';
  if (c.open_at && t < c.open_at) return 'soon';
  return 'open';
}
// Tất cả các lớp đã đóng chưa (dùng cho reveal='closed')?
export function allClosed(c) {
  if (c.closed) return true;
  const rows = classRowsOf(c.id);
  if (!rows.length) return globalState(c) === 'closed';
  return rows.every(r => classState(c, r) === 'closed');
}
// Các lớp được giao mà học sinh này thuộc.
export function studentClasses(u, c) {
  const rows = classRowsOf(c.id);
  if (!rows.length) return [];
  return rows.filter(r => one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", r.class_id, u.id));
}
// Trạng thái với một học sinh: mở khi bất kỳ lớp nào của em đang mở.
export function studentState(u, c) {
  if (u.role !== 'student') return globalState(c);
  const mine = studentClasses(u, c);
  if (!mine.length) return globalState(c); // kỳ thi chỉ có mã vào
  const sts = mine.map(r => classState(c, r));
  if (sts.includes('open')) return 'open';
  if (sts.includes('soon')) return 'soon';
  return 'closed';
}
// Hạn nộp của học sinh: giờ đóng của lớp ĐANG MỞ có hạn muộn nhất.
export function studentCloseCap(u, c) {
  if (u.role !== 'student') return c.close_at ?? null;
  const mine = studentClasses(u, c).filter(r => classState(c, r) === 'open');
  if (!mine.length) return c.close_at ?? null;
  const closes = mine.map(r => effClose(c, r)).filter(x => x != null);
  return closes.length ? Math.max(...closes) : null;
}
// Giờ mở sớm nhất / giờ đóng muộn nhất trong các lớp của học sinh (để hiển thị).
export function studentEffTimes(u, c) {
  if (u.role !== 'student') return { open_at: c.open_at ?? null, close_at: c.close_at ?? null };
  const mine = studentClasses(u, c);
  if (!mine.length) return { open_at: c.open_at ?? null, close_at: c.close_at ?? null };
  const opens = mine.map(r => effOpen(c, r)).filter(x => x != null);
  const closes = mine.map(r => effClose(c, r)).filter(x => x != null);
  return { open_at: opens.length ? Math.min(...opens) : null, close_at: closes.length ? Math.max(...closes) : null };
}
// Chỉ giao được cho lớp mình phụ trách (hoặc quản trị viên) và chưa lưu trữ.
export function validateClassIds(u, ids) {
  const out = [];
  for (const id of [...new Set((ids || []).filter(Boolean))]) {
    const k = one('SELECT * FROM classes WHERE id=?', id);
    if (!k) throw new E('Không tìm thấy lớp.');
    if (u.role !== 'admin' && k.teacher_id !== u.id) throw new E(`Lớp ${k.name} không phải lớp bạn phụ trách.`);
    if (k.archived) throw new E(`Lớp ${k.name} đã lưu trữ.`);
    out.push(k);
  }
  return out;
}
// Số học sinh từng lớp + tổng riêng biệt (em học nhiều lớp chỉ đếm một lần).
export function distinctStudents(classIds) {
  if (!classIds.length) return { per: [], total: 0 };
  const per = classIds.map(id => ({ class_id: id, n: one("SELECT count(*) n FROM members WHERE class_id=? AND status='active'", id).n }));
  const total = one(`SELECT count(DISTINCT user_id) n FROM members WHERE class_id IN (${classIds.map(() => '?').join(',')}) AND status='active'`, ...classIds).n;
  return { per, total };
}
// Giờ riêng từng lớp từ body: [{class_id, open_at, close_at}] (trống = giờ chung).
const when = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); if (!Number.isFinite(n)) throw new E('Thời gian không hợp lệ.'); return n; };
export function parseClassTimes(d) {
  const list = Array.isArray(d.class_times) ? d.class_times : (Array.isArray(d.classes) ? d.classes : []);
  const out = new Map();
  for (const t of list) {
    if (!t || !t.class_id) continue;
    const o = when(t.open_at), cl = when(t.close_at);
    if (o && cl && cl <= o) throw new E('Giờ đóng của một lớp phải sau giờ mở của lớp đó.');
    out.set(t.class_id, { open_at: o, close_at: cl });
  }
  return out;
}
// Điểm tốt nhất từng em trong một nhóm học sinh (giống best() của api.mjs
// nhưng giới hạn theo danh sách user_id — dùng cho thống kê theo lớp).
export function bestFor(cid, userIds) {
  if (!userIds.length) return { users: 0, avg: null, median: null, max: null, min: null, scores: [] };
  const ph = userIds.map(() => '?').join(',');
  const rows = all(`SELECT a.user_id,a.set_id,max(a.score) s FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL AND a.user_id IN (${ph}) GROUP BY a.user_id,a.set_id`, cid, ...userIds);
  const v = rows.map(r => r.s).filter(x => x !== null).sort((a, b) => a - b), n = v.length;
  return { users: new Set(rows.map(r => r.user_id)).size, avg: n ? v.reduce((a, b) => a + b, 0) / n : null, median: n ? (v[(n - 1) >> 1] + v[n >> 1]) / 2 : null, max: n ? v[n - 1] : null, min: n ? v[0] : null, scores: v };
}
// Thống kê một lớp trong một kỳ thi (dùng cho tab Bài đã giao + bảng so sánh).
export function classContestStats(cid, contestId) {
  const mem = all("SELECT user_id FROM members WHERE class_id=? AND status='active'", cid).map(r => r.user_id);
  if (!mem.length) return { members: 0, done: 0, avg: null };
  const b = bestFor(contestId, mem);
  return { members: mem.length, done: b.users, avg: b.avg };
}
