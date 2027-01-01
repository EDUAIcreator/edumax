// Điều chỉnh khối lớp — tính năng 1 (28/12/2026).
//   - Đổi khối / năm học cho một hoặc nhiều lớp (bulkUpdateClasses).
//   - "Lên lớp cuối năm": tạo lớp mới (khối +1, tên gợi ý 10A1 → 11A1,
//     năm học +1), chuyển học sinh sang, lớp cũ vào lưu trữ (trừ khi còn
//     em ở lại), lớp 12 chỉ lưu trữ. Bài làm + điểm giữ nguyên: bài làm
//     gắn với tài khoản (attempts.user_id), không gắn với lớp, nên chỉ
//     chuyển hàng members; liên kết giao bài (contest_classes) được sao
//     sang lớp mới để lớp mới vẫn thấy đúng bài đã giao.
//   - Hoàn tác trong 7 ngày (undoPromotion): đưa học sinh về lớp cũ, mở
//     lại lớp cũ, xóa lớp mới (chỉ khi lớp mới đã trống).
//   - Tên lớp ghi khối khác khối đã chọn thì chỉ CẢNH BÁO, không tự sửa
//     tên (nameGradeWarn / nameGradeOf).
// Chỉ dùng dữ liệu thật qua API đã kiểm tra quyền (giáo viên chủ nhiệm
// hoặc quản trị viên); học sinh đang làm bài thi của lớp thì chặn lên lớp.
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, code, log } from './auth.mjs';
import { openAttemptInClass } from './trash-users.mjs';
import { linkClassSchoolByText } from './schools.mjs';

export const UNDO_DAYS = 7;
const DAY = 864e5;
const DASH = '–'; // en dash, khớp schoolYearOf() ở public/js/lop-hoc.js

/** Năm học suy ra từ ngày tạo lớp: năm học bắt đầu 01/09. */
export function derivedSchoolYear(created) {
  const d = new Date((created || Date.now()) + 7 * 36e5), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const start = m >= 9 ? y : y - 1;
  return `${start}${DASH}${start + 1}`;
}
/** Năm học của lớp: cột đã lưu thắng, chưa có thì suy ra từ ngày tạo. */
export const schoolYearOfRow = c => (c.school_year || '').trim() || derivedSchoolYear(c.created);
/** "2026–2027" → "2027–2028". */
export function nextSchoolYear(y) {
  const m = String(y || '').match(/(\d{4})\D+(\d{4})/);
  if (!m) return derivedSchoolYear(Date.now());
  const s = +m[1] + 1;
  return `${s}${DASH}${s + 1}`;
}
/** Chuẩn hóa + kiểm tra năm học "YYYY–YYYY", năm sau = năm trước + 1. */
export function validSchoolYear(v) {
  const s = String(v ?? '').trim().replace(/[\-‒―]/g, DASH);
  const m = s.match(/^(\d{4})–(\d{4})$/);
  if (!m || +m[2] !== +m[1] + 1 || +m[1] < 2000 || +m[1] > 2100)
    throw new E('Năm học phải dạng 2026–2027 (năm sau hơn năm trước đúng 1).', 400, 'khoilop_year');
  return s;
}
const gradeOf = v => (v === null || v === undefined || v === '' ? null : (() => { const n = Number(v); if (!Number.isInteger(n) || n < 6 || n > 12) throw new E('Khối lớp phải từ 6 đến 12 (hoặc để trống cho Khác).', 400, 'khoilop_grade'); return n; })());
/** Khối ghi trong tên lớp ("10A1" → 10, "Lớp 11A2" → 11, "A1" → null). */
export function nameGradeOf(name) {
  const m = String(name || '').match(/(?:^|\D)(6|7|8|9|10|11|12)(?!\d)/);
  return m ? +m[1] : null;
}
/** Tên lớp ghi khối khác khối đã chọn → cảnh báo (không tự sửa tên). */
export const nameGradeWarn = (name, grade) => { const g = nameGradeOf(name); return grade !== null && grade !== undefined && g !== null && g !== grade; };
/** Tên lớp mới gợi ý: thay số khối đầu tiên tìm được ("10A1" → "11A1",
 *  "Lớp 10A1" → "Lớp 11A1"). Không thấy số khối thì giữ nguyên tên để
 *  giáo viên tự sửa ở bước xem trước. */
export function nextClassName(name, oldGrade, newGrade) {
  const s = String(name || '');
  const m = s.match(/(?:^|\D)(6|7|8|9|10|11|12)(?!\d)/);
  if (!m) return s;
  const i = m.index + (m[0].length - m[1].length);
  return s.slice(0, i) + newGrade + s.slice(i + m[1].length);
}

const adm = u => u.role === 'admin';
const ownClass = (u, id) => { const c = one('SELECT * FROM classes WHERE id=?', id); if (!c || (!adm(u) && c.teacher_id !== u.id)) throw new E('Không tìm thấy lớp hoặc bạn không có quyền sửa lớp này.', 404, 'khoilop_not_found'); return c; };
const uniqCode = () => { let c; do c = code(5); while (one('SELECT 1 FROM classes WHERE code=?', c)); return c; };
const activeMembers = cid => all('SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status=? ORDER BY u.name', cid, 'active');

/* ---------- Đổi khối / năm học nhiều lớp cùng lúc ---------- */
export function bulkUpdateClasses(u, d) {
  const ids = [...new Set((d.ids || []).map(String).filter(Boolean))];
  if (!ids.length) throw new E('Chưa chọn lớp nào.', 400, 'khoilop_empty');
  if (ids.length > 200) throw new E('Mỗi lần đổi tối đa 200 lớp.', 400, 'khoilop_too_many');
  const hasGrade = d.grade !== undefined && d.grade !== null && d.grade !== '';
  const grade = hasGrade ? (d.grade === 'other' ? null : gradeOf(d.grade)) : undefined;
  const hasYear = d.school_year !== undefined && d.school_year !== null && String(d.school_year).trim() !== '';
  const year = hasYear ? validSchoolYear(d.school_year) : undefined;
  if (grade === undefined && year === undefined) throw new E('Chưa chọn khối hay năm học mới.', 400, 'khoilop_nothing');
  const classes = ids.map(id => ownClass(u, id));
  const updated = tx(() => classes.map(c => {
    if (grade !== undefined) run('UPDATE classes SET grade=? WHERE id=?', grade, c.id);
    if (year !== undefined) run('UPDATE classes SET school_year=? WHERE id=?', year, c.id);
    const after = one('SELECT id,name,grade,school_year FROM classes WHERE id=?', c.id);
    return { ...after, warn: nameGradeWarn(after.name, after.grade) };
  }));
  log(u, 'đổi khối/năm học nhiều lớp', ids.join(','));
  return { updated, count: updated.length };
}

/* ---------- Lên lớp cuối năm ---------- */
export function promotePreview(u, d) {
  const ids = [...new Set((d.class_ids || []).map(String).filter(Boolean))];
  if (!ids.length) throw new E('Chưa chọn lớp nào.', 400, 'khoilop_empty');
  if (ids.length > 50) throw new E('Mỗi lần lên lớp tối đa 50 lớp.', 400, 'khoilop_too_many');
  return {
    items: ids.map(id => {
      const c = ownClass(u, id);
      const students = activeMembers(id);
      const blocked = students.map(s => ({ s, open: openAttemptInClass(s.id, id) })).find(x => x.open);
      const year = schoolYearOfRow(c);
      if (c.grade === null || c.grade === undefined)
        return { old: { id: c.id, name: c.name, grade: c.grade, school_year: year }, students, archive_only: false, blocked: 'Lớp chưa ghi khối — hãy sửa khối của lớp trước rồi lên lớp.' };
      if (c.grade >= 12)
        return { old: { id: c.id, name: c.name, grade: c.grade, school_year: year }, students, archive_only: true, new_grade: null, new_name: null, new_year: null, blocked: blocked ? `${blocked.s.name} đang làm bài thi của lớp nên chưa lên lớp được. Chờ em nộp bài rồi làm lại.` : null };
      return {
        old: { id: c.id, name: c.name, grade: c.grade, school_year: year }, students, archive_only: false,
        new_grade: c.grade + 1, new_name: nextClassName(c.name, c.grade, c.grade + 1), new_year: nextSchoolYear(year),
        blocked: blocked ? `${blocked.s.name} đang làm bài thi của lớp nên chưa lên lớp được. Chờ em nộp bài rồi làm lại.` : null,
      };
    }),
  };
}

export function promoteClasses(u, d) {
  const items = (d.items || []).filter(Boolean);
  if (!items.length) throw new E('Chưa chọn lớp nào.', 400, 'khoilop_empty');
  if (items.length > 50) throw new E('Mỗi lần lên lớp tối đa 50 lớp.', 400, 'khoilop_too_many');
  // Kiểm tra hết trước, rồi mới ghi trong một giao dịch — lỗi ở lớp nào
  // thì không lớp nào đổi dở.
  const seenNames = new Set();
  const plan = items.map(it => {
    const c = ownClass(u, String(it.old_id || ''));
    const students = activeMembers(c.id);
    const byId = new Map(students.map(s => [s.id, s]));
    const excluded = [...new Set((it.excluded || []).map(String))].filter(id => byId.has(id));
    const moved = students.filter(s => !excluded.includes(s.id));
    const stayed = students.filter(s => excluded.includes(s.id));
    const open = moved.map(s => ({ s, o: openAttemptInClass(s.id, c.id) })).find(x => x.o);
    if (open) throw new E(`${open.s.name} đang làm bài thi của lớp ${c.name} nên chưa lên lớp được. Chờ em nộp bài rồi làm lại.`, 400, 'khoilop_in_exam', { name: open.s.name });
    const archiveOnly = c.grade === null || c.grade === undefined || c.grade >= 12;
    let newName = null, newYear = null;
    if (!archiveOnly) {
      newName = String(it.new_name ?? '').normalize('NFC').trim();
      if (!newName) throw new E(`Lớp ${c.name}: chưa nhập tên lớp mới.`, 400, 'khoilop_name');
      if (newName.length > 80) throw new E(`Tên lớp mới của ${c.name} quá dài (tối đa 80 ký tự).`, 400, 'khoilop_name');
      newYear = it.school_year ? validSchoolYear(it.school_year) : nextSchoolYear(schoolYearOfRow(c));
      if (one('SELECT 1 FROM classes WHERE teacher_id=? AND name=? AND archived=0 AND id<>?', c.teacher_id, newName, c.id))
        throw new E(`Đã có lớp đang hoạt động tên "${newName}". Đổi tên lớp mới rồi làm lại.`, 400, 'khoilop_dup_name');
      // Hai lớp trong cùng một lần lên lớp không được trùng tên mới
      // (ví dụ 9A1 và 10A1 cùng khối 10 đều → "11A1").
      const nameKey = newName.toLowerCase();
      if (seenNames.has(nameKey)) throw new E(`Hai lớp cùng tên mới "${newName}". Đổi tên một lớp rồi làm lại.`, 400, 'khoilop_dup_name');
      seenNames.add(nameKey);
    }
    return { c, students, moved, stayed, excluded, archiveOnly, newName, newYear };
  });
  const pid = uid(), at = now();
  const done = tx(() => plan.map(p => {
    const { c, moved, stayed } = p;
    let newId = null, copiedContests = [];
    if (!p.archiveOnly) {
      newId = uid();
      run('INSERT INTO classes(id,teacher_id,name,school,grade,descr,code,archived,show_rank,created,color,icon,school_year) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        newId, c.teacher_id, p.newName, c.school, c.grade + 1, c.descr, uniqCode(), 0, c.show_rank, at, c.color, c.icon, p.newYear);
      for (const s of moved) run('UPDATE members SET class_id=? WHERE class_id=? AND user_id=?', newId, c.id, s.id);
      // Sao liên kết giao bài sang lớp mới (bài đã giao cho lớp cũ vẫn
      // hiện cho đúng học sinh; bài làm/điểm gắn với tài khoản nên giữ
      // nguyên, không động vào attempts).
      copiedContests = all('SELECT contest_id,open_at,close_at FROM contest_classes WHERE class_id=?', c.id);
      for (const r of copiedContests) run('INSERT INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)', r.contest_id, newId, r.open_at, r.close_at);
      try { if (c.school) linkClassSchoolByText(newId, c.school); } catch (e) { console.error('school link', e); }
    }
    // Lớp cũ vào lưu trữ khi không còn học sinh đang học; còn em ở lại
    // thì lớp cũ vẫn hoạt động cho các em đó (cùng tên, cùng khối).
    // Ngoại lệ: lớp chỉ-lưu-trữ (lớp 12 / chưa ghi khối) thì lưu trữ luôn
    // dù còn học sinh — các em đã tốt nghiệp, bài + điểm vẫn giữ nguyên.
    const remaining = one('SELECT count(*) n FROM members WHERE class_id=? AND status=?', c.id, 'active').n;
    const archivedOld = (p.archiveOnly || remaining === 0) ? 1 : 0;
    if (archivedOld) run('UPDATE classes SET archived=1 WHERE id=?', c.id);
    return {
      old_id: c.id, old_name: c.name, old_grade: c.grade, new_id: newId, new_name: p.newName, new_grade: p.archiveOnly ? null : c.grade + 1,
      new_year: p.newYear, moved: moved.map(s => s.id), stayed: stayed.map(s => s.id), archived_old: archivedOld, contests: copiedContests.map(r => r.contest_id),
    };
  }));
  run('INSERT INTO class_promotions(id,by_id,created,data,undone) VALUES(?,?,?,?,0)', pid, u.id, at, JSON.stringify({ items: done }));
  log(u, 'lên lớp cuối năm', done.map(x => `${x.old_name}→${x.new_name || 'lưu trữ'}`).join(', '));
  return { promotion_id: pid, items: done.map(x => ({ old_id: x.old_id, old_name: x.old_name, new_id: x.new_id, new_name: x.new_name, moved: x.moved.length, stayed: x.stayed.length, archived_old: !!x.archived_old })) };
}
export function listPromotions(u, d = {}) {
  const rows = all(adm(u) ? 'SELECT * FROM class_promotions ORDER BY created DESC LIMIT 20' : 'SELECT * FROM class_promotions WHERE by_id=? ORDER BY created DESC LIMIT 20', ...(adm(u) ? [] : [u.id]));
  return {
    items: rows.map(r => {
      const data = JSON.parse(r.data || '{"items":[]}');
      return {
        id: r.id, created: r.created, undone: !!r.undone,
        can_undo: !r.undone && (now() - r.created) < UNDO_DAYS * DAY,
        expires_at: r.created + UNDO_DAYS * DAY,
        summary: (data.items || []).map(x => ({ old_name: x.old_name, new_name: x.new_name, moved: (x.moved || []).length, stayed: (x.stayed || []).length, archived_old: !!x.archived_old })),
      };
    }),
  };
}

export function undoPromotion(u, d) {
  const r = one('SELECT * FROM class_promotions WHERE id=?', String(d.id || ''));
  if (!r) throw new E('Không tìm thấy lần lên lớp này.', 404, 'khoilop_not_found');
  if (!adm(u) && r.by_id !== u.id) throw new E('Bạn không có quyền hoàn tác lần lên lớp này.', 404, 'khoilop_not_found');
  if (r.undone) throw new E('Lần lên lớp này đã được hoàn tác rồi.', 400, 'khoilop_undone');
  if (now() - r.created >= UNDO_DAYS * DAY) throw new E('Đã quá 7 ngày, không hoàn tác được nữa.', 400, 'khoilop_expired');
  const data = JSON.parse(r.data || '{"items":[]}');
  const keptNew = [];
  tx(() => {
    for (const x of [...(data.items || [])].reverse()) {
      if (x.new_id) {
        // Đưa học sinh đã chuyển về lớp cũ (chỉ những em còn ở lớp mới;
        // em nào giáo viên đã chuyển đi chỗ khác thì để nguyên).
        for (const uid2 of x.moved || []) {
          if (one('SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status=?', x.new_id, uid2, 'active')) {
            run('DELETE FROM members WHERE class_id=? AND user_id=?', x.old_id, uid2);
            run('UPDATE members SET class_id=? WHERE class_id=? AND user_id=? AND status=?', x.old_id, x.new_id, uid2, 'active');
          }
        }
        // Gỡ liên kết giao bài đã sao sang lớp mới.
        for (const cid of x.contests || []) run('DELETE FROM contest_classes WHERE contest_id=? AND class_id=?', cid, x.new_id);
        // Xóa lớp mới nếu đã trống hẳn (hết thành viên, hết bài giao);
        // nếu giáo viên đã thêm học sinh/bài mới vào lớp mới thì giữ lại.
        const left = one('SELECT count(*) n FROM members WHERE class_id=?', x.new_id).n;
        const linked = one('SELECT count(*) n FROM contest_classes WHERE class_id=?', x.new_id).n
          + one('SELECT count(*) n FROM essays WHERE class_id=?', x.new_id).n;
        // (Bảng hợp tác collab_projects chưa lên web thật nên không kiểm tra ở đây.)
        if (left === 0 && linked === 0) {
          run('DELETE FROM class_pins WHERE class_id=?', x.new_id);
          run('DELETE FROM classes WHERE id=?', x.new_id);
        } else keptNew.push(x.new_name);
      }
      run('UPDATE classes SET archived=0 WHERE id=?', x.old_id);
    }
    run('UPDATE class_promotions SET undone=1,undone_at=? WHERE id=?', now(), r.id);
  });
  log(u, 'hoàn tác lên lớp', r.id);
  return { undone: true, kept_new: keptNew };
}
