// Một nguồn số liệu dùng chung (Mục A1, B1, B2, B3):
// - Định nghĩa thống nhất mọi con số & huy hiệu giữa Hôm nay, Người dùng, Thi, Chờ chấm, Thông báo.
// - Hàm auditMetricsConsistency(u) cho quản trị viên đối chiếu số liệu giữa các màn hình (chỉ báo, KHÔNG tự sửa).
import { all, one, now } from './db.mjs';
import { lastSeenBatch } from './activity.mjs';
import { upcomingExamSessionsForUser } from './exam-ops.mjs';

export const METRICS_CATALOG = [
  {
    key: 'never_logged',
    label: 'Chưa từng đăng nhập',
    definition: 'Học sinh đang hoạt động (role=student, status=active) trong phạm vi quản lý chưa từng có lịch sử đăng nhập hoặc hoạt động học tập (dùng chung lastSeenBatch).',
    server_fn: 'server/metrics.mjs :: neverLoggedStudents()',
    surfaces: ['Hôm nay (thẻ Chưa từng đăng nhập)', 'Người dùng (thẻ KPI Chưa từng vào & bộ lọc never_logged=1)'],
    href: '#/nguoi-dung?tab=students&never_logged=1',
  },
  {
    key: 'pending_accounts',
    label: 'Tài khoản chờ duyệt',
    definition: 'Tài khoản người dùng có status=pending (chưa duyệt).',
    server_fn: 'server/metrics.mjs :: pendingAccountsCount()',
    surfaces: ['Hôm nay (thẻ Chờ duyệt & mục Chờ duyệt)', 'Người dùng (tab Chờ duyệt)', 'Thông báo (dải chờ duyệt)'],
    href: '#/nguoi-dung?tab=pending',
  },
  {
    key: 'pending_class_joins',
    label: 'Học sinh chờ duyệt vào lớp',
    definition: 'Bản ghi members có status=pending thuộc các lớp đang hoạt động của giáo viên/quản trị.',
    server_fn: 'server/daily.mjs :: teacherToday()',
    surfaces: ['Hôm nay (thẻ Chờ duyệt & mục Học sinh chờ duyệt)', 'Lớp học (tab Học sinh)'],
    href: '#/lop-hoc',
  },
  {
    key: 'absent_recent',
    label: 'Vắng học gần đây (>= 5 ngày)',
    definition: 'Học sinh đang hoạt động trong lớp đã từng đăng nhập/làm bài nhưng >= 5 ngày gần nhất chưa có hoạt động.',
    server_fn: 'server/daily.mjs :: teacherToday()',
    surfaces: ['Hôm nay (thẻ Vắng học gần đây & danh sách bên phải)'],
    href: '#/hom-nay#absentCard',
  },
  {
    key: 'pending_grading',
    label: 'Bài chờ chấm',
    definition: 'Tổng số bài tự luận / câu tự luận ở trạng thái pending hoặc review (dùng chung gradeStateOf/gradeStateOfEssay).',
    server_fn: 'server/api.mjs :: pendingGradingCount()',
    surfaces: ['Menu trái (Chờ chấm)', 'Hôm nay (thẻ Bài chờ chấm)', 'Trang Chờ chấm'],
    href: '#/cho-cham',
  },
  {
    key: 'upcoming_exams',
    label: 'Thi sắp tới (14 ngày)',
    definition: 'Các buổi thi chưa kết thúc (end_ms > now) trong 14 ngày tới từ danh mục Thi.',
    server_fn: 'server/exam-ops.mjs :: upcomingExamSessionsForUser()',
    surfaces: ['Hôm nay (khối Thi sắp tới)', 'Thi > Lịch thi'],
    href: '#/thi?tab=lich-thi',
  },
  {
    key: 'unread_notices',
    label: 'Thông báo chưa đọc',
    definition: 'Thông báo chưa xóa, chưa lưu trữ và read=0 (các cảnh báo giờ thi đã sửa tự chuyển Đã xử lý & read=1).',
    server_fn: 'server/notices-hub.mjs :: listNoticesV2()',
    surfaces: ['Chuông thông báo', 'Trang Thông báo (#/thong-bao)'],
    href: '#/thong-bao',
  },
];

/** Nguồn chuẩn duy nhất cho danh sách & số lượng học sinh "Chưa từng đăng nhập".
 *  Định nghĩa: role='student' AND status='active' AND !lastSeenBatch().has_activity.
 *  - Admin: toàn trường (gắn kèm lớp hoạt động gần nhất nếu có).
 *  - Giáo viên: học sinh đang hoạt động trong các lớp (classIds) mình phụ trách. */
export function neverLoggedStudents(u, classIds = null) {
  const logins = lastSeenBatch();
  const isAdmin = u?.role === 'admin';
  const rows = [];
  if (isAdmin && !classIds) {
    const stus = all("SELECT id user_id, name, username, created joined FROM users WHERE role='student' AND status='active'");
    const clsRows = all(`SELECT m.user_id, m.class_id, m.joined, c.name class_name
      FROM members m JOIN classes c ON c.id=m.class_id
      WHERE m.status='active' AND c.archived=0 ORDER BY m.joined DESC`);
    const clsByUid = new Map();
    for (const r of clsRows) {
      if (!clsByUid.has(r.user_id)) clsByUid.set(r.user_id, r);
    }
    for (const s of stus) {
      const lg = logins.get(s.user_id);
      if (lg && lg.has_activity) continue;
      const c = clsByUid.get(s.user_id);
      rows.push({
        user_id: s.user_id,
        name: s.name,
        username: s.username,
        class_id: c?.class_id || '',
        class_name: c?.class_name || 'Chưa xếp lớp',
        joined: c?.joined || s.joined || 0,
      });
    }
  } else {
    const cids = [...new Set((classIds || []).map(String).filter(Boolean))];
    if (!cids.length) return [];
    const stus = all(`SELECT m.user_id, m.class_id, m.joined, u.name, u.username, c.name class_name
      FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id
      WHERE m.status='active' AND u.role='student' AND u.status='active' AND m.class_id IN (${cids.map(() => '?').join(',')})
      ORDER BY m.joined DESC`, ...cids);
    const seen = new Set();
    for (const s of stus) {
      if (seen.has(s.user_id)) continue;
      seen.add(s.user_id);
      const lg = logins.get(s.user_id);
      if (lg && lg.has_activity) continue;
      rows.push({
        user_id: s.user_id,
        name: s.name,
        username: s.username,
        class_id: s.class_id,
        class_name: s.class_name,
        joined: s.joined,
      });
    }
  }
  rows.sort((a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || a.name.localeCompare(b.name, 'vi'));
  return rows;
}

export function pendingAccountsCount() {
  return one("SELECT count(*) n FROM users WHERE status='pending'")?.n ?? 0;
}

/** Mục B3: Trang kiểm tra đối chiếu số liệu cho quản trị viên (chỉ đọc, KHÔNG tự sửa dữ liệu). */
export function auditMetricsConsistency(u, { teacherTodayFn, usersQueryFn, pendingGradingFn, noticesFn } = {}) {
  const today = teacherTodayFn ? teacherTodayFn(u) : null;
  const usersRes = usersQueryFn ? usersQueryFn(u, { tab: 'students', never_logged: true, page_size: 1 }) : null;
  const usersPend = usersQueryFn ? usersQueryFn(u, { tab: 'pending', page_size: 1 }) : null;
  const upcoming = upcomingExamSessionsForUser(u, 14);
  const unreadDb = one('SELECT count(*) n FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0 AND read=0', u.id)?.n ?? 0;
  const ntfRes = noticesFn ? noticesFn(u, { limit: 1 }) : null;
  const pendGrade = pendingGradingFn ? pendingGradingFn(u) : null;

  const items = [];
  const push = (key, label, source_a, val_a, source_b, val_b, href) => {
    items.push({ key, label, source_a, val_a, source_b, val_b, match: Number(val_a) === Number(val_b), href });
  };

  if (today && usersRes) {
    push('never_logged', 'Chưa từng đăng nhập (học sinh)', 'Hôm nay', (today.neverLoggedIn || []).length, 'Người dùng (bộ lọc never_logged)', usersRes.total, '#/nguoi-dung?tab=students&never_logged=1');
    push('never_logged_kpi', 'Thẻ KPI Chưa từng vào vs số dòng lọc', 'Thẻ KPI Người dùng', usersRes.counts?.never_logged ?? 0, 'Số dòng lọc thực tế', usersRes.total, '#/nguoi-dung?tab=students&never_logged=1');
  }
  if (today && usersPend) {
    push('pending_accounts', 'Tài khoản chờ duyệt', 'Hôm nay', today.pendingUsers ?? 0, 'Người dùng (tab Chờ duyệt)', usersPend.total, '#/nguoi-dung?tab=pending');
  }
  if (today && pendGrade !== null) {
    push('pending_grading', 'Bài chờ chấm', 'Hôm nay', today.pendingGradeTotal ?? 0, 'Menu Chờ chấm', pendGrade, '#/cho-cham');
  }
  push('upcoming_exams', 'Thi sắp tới (chưa kết thúc, 14 ngày)', 'Hàm upcomingExamSessionsForUser', upcoming.length, 'Số dòng không gồm buổi đã qua', upcoming.filter(x => !x.is_past).length, '#/thi?tab=lich-thi');
  if (ntfRes) {
    push('unread_notices', 'Thông báo chưa đọc', 'Chuông (DB)', unreadDb, 'Trang Thông báo', ntfRes.unread, '#/thong-bao');
  }

  return {
    checked_at: now(),
    ok: items.every(x => x.match),
    mismatch_count: items.filter(x => !x.match).length,
    items,
    catalog: METRICS_CATALOG,
  };
}
