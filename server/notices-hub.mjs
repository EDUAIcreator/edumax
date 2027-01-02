// Trung tâm Thông báo — Đợt 1 (Mục A, B, nền tảng C1 & An toàn H):
// - Giữ nguyên toàn bộ bảng notices và thông báo cũ (chỉ thêm cột tùy chọn nếu thiếu).
// - Giải quyết triệt để lỗi A1 (bấm thông báo không ra gì), A4 (không biết đã duyệt chưa),
//   B1–B6 (khung chi tiết, nút hành động đúng chỗ, kiểm tra nội dung đã xóa, đánh dấu chưa đọc, #/thong-bao/[mã]).
// - Bảo mật máy chủ (H): chỉ đúng người nhận mới đọc được thông báo; kiểm tra lại quyền trước mọi thao tác.
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { checkPerm } from './rbac-hub.mjs';
import { notify, notifyAdmins, ensureDeadlineNotices } from './notify.mjs';
import { sendGeneralPush } from './push.mjs';

// Mở rộng cột tùy chọn cho bảng notices (không chạm dữ liệu cũ)
for (const sql of [
  'ALTER TABLE notices ADD COLUMN pinned INTEGER DEFAULT 0',
  'ALTER TABLE notices ADD COLUMN archived INTEGER DEFAULT 0',
  'ALTER TABLE notices ADD COLUMN deleted_at INTEGER',
  'ALTER TABLE notices ADD COLUMN meta TEXT',
]) {
  try { run(sql); } catch { /* cột đã tồn tại */ }
}

// Bảng Đợt 2: chiến dịch thông báo của giáo viên (D) & cài đặt thông báo cá nhân (E)
run(`CREATE TABLE IF NOT EXISTS notice_campaigns(
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_url TEXT,
  target_json TEXT NOT NULL,
  recipient_ids TEXT NOT NULL,
  recipient_count INTEGER DEFAULT 0,
  scheduled_at INTEGER,
  sent_at INTEGER,
  edited_at INTEGER,
  recalled_at INTEGER,
  created INTEGER NOT NULL
)`);
run(`CREATE INDEX IF NOT EXISTS i_ncamp_sender ON notice_campaigns(sender_id, created DESC)`);
run(`CREATE TABLE IF NOT EXISTS notice_prefs(
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prefs_json TEXT NOT NULL,
  updated INTEGER NOT NULL
)`);

const vnDay = (ts = now()) => new Date((+ts || 0) + 7 * 36e5).toISOString().slice(0, 10);
const dtVn = ts => ts ? new Date(ts).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

function fmtRemain(ms) {
  if (ms <= 0) return 'Đã hết hạn';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `Còn ${mins} phút`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM ? `Còn ${hrs} giờ ${remM} phút` : `Còn ${hrs} giờ`;
  const days = Math.floor(hrs / 24);
  return `Còn ${days} ngày ${hrs % 24} giờ`;
}

function noticeCategory(n) {
  const k = String(n.kind || '');
  const ref = String(n.ref || '');
  if (k === 'sched_change' || k === 'sched_cancel' || (k === 'exam' && ref.startsWith('examchg:'))) return { cat: 'exam', level: 'urgent', level_label: 'Khẩn' };
  if (k === 'exam' || k.startsWith('sched_')) return { cat: 'exam', level: 'info', level_label: 'Để biết' };
  if (k === 'score') return { cat: 'score', level: 'info', level_label: 'Để biết' };
  if (k === 'deadline' || k === 'contest') return { cat: 'assignment', level: 'action', level_label: 'Cần làm' };
  if (k === 'pending') {
    if (/^(approved|rejected|role|avap|avrej|avrm):/.test(ref)) return { cat: 'system', level: 'info', level_label: 'Để biết' };
    return { cat: 'action', level: 'action', level_label: 'Cần xử lý' };
  }
  if (k === 'info' && (ref.startsWith('phmsg:') || ref.startsWith('profile_name:'))) return { cat: 'class', level: 'action', level_label: 'Cần xử lý' };
  if (k === 'info' && ref.startsWith('exam:')) return { cat: 'assignment', level: 'action', level_label: 'Cần xử lý' };
  if (k === 'account' || k === 'daily_shortage') return { cat: 'system', level: 'info', level_label: 'Để biết' };
  return { cat: 'class', level: 'info', level_label: 'Để biết' };
}

function canApproveUser(u) {
  return u.role === 'admin' || checkPerm(u, 'stu_approve').ok;
}

function canManageClass(u, classId) {
  if (!classId) return false;
  if (u.role === 'admin') return true;
  const c = one('SELECT teacher_id FROM classes WHERE id=?', classId);
  return !!c && c.teacher_id === u.id;
}

function lookupAuditResolution(targetId, actions) {
  if (!targetId) return null;
  const ph = actions.map(() => '?').join(',');
  const row = one(
    `SELECT a.action, a.at, u.name by_name FROM audit a LEFT JOIN users u ON u.id=a.user_id
     WHERE a.target=? AND a.action IN (${ph}) ORDER BY a.at DESC LIMIT 1`,
    targetId, ...actions
  );
  return row ? { action: row.action, by_name: row.by_name || 'Quản trị viên', at: row.at, at_text: dtVn(row.at) } : null;
}

/** Phân giải ngữ cảnh, trạng thái xử lý và nút hành động cho MỌI loại thông báo. */
export function resolveNoticeContext(u, n) {
  const k = String(n.kind || '');
  const ref = String(n.ref || '').trim();
  const base = noticeCategory(n);
  const out = {
    ...base,
    sender: 'Hệ thống EduMax',
    related_label: '',
    missing: false,
    missing_reason: '',
    action_url: null,
    action_label: '',
    resolution: null, // { status, badge, text }
    quick_approve: null, // { type: 'user'|'join', user_id, class_id?, user_name, username, dob, class_name? }
    extra_lines: [],
  };

  // 0. Thông báo giáo viên soạn gửi (D): ref = camp:<campaignId> hoặc camprem:<campaignId>:<ts>
  let mc = /^camp(?:rem)?:([\w-]+)/.exec(ref);
  if (mc) {
    const camp = one('SELECT c.*, u.name sender_name FROM notice_campaigns c LEFT JOIN users u ON u.id=c.sender_id WHERE c.id=?', mc[1]);
    if (camp) {
      out.sender = camp.sender_name || 'Giáo viên';
      if (camp.edited_at) out.extra_lines.push(`Đã sửa lúc ${dtVn(camp.edited_at)}`);
      if (camp.link_url) {
        const safe = sanitizeNoticeLink(camp.link_url);
        if (safe.url) {
          out.action_url = safe.url;
          out.action_label = safe.external ? `Mở liên kết ngoài (${safe.host})` : 'Mở liên kết đính kèm';
        }
      }
      return out;
    }
  }

  // 1. Tài khoản mới chờ duyệt: kind='pending', ref là UUID user hoặc 'reg:<uid>'
  if (k === 'pending' && (/^[0-9a-f-]{8,}$/i.test(ref) || /^reg:([\w-]+)$/.test(ref) || /chờ duyệt/i.test(n.title || ''))) {
    const uid2 = ref.startsWith('reg:') ? ref.slice(4) : ref;
    const target = uid2 ? one('SELECT id, name, username, dob, role, status, created FROM users WHERE id=?', uid2) : null;
    if (!target) {
      out.missing = true;
      out.missing_reason = 'Tài khoản này không còn trên hệ thống.';
      out.resolution = { status: 'deleted', badge: 'Đã xóa', text: 'Tài khoản không còn tồn tại.' };
      return out;
    }
    const reqCls = one(`SELECT c.id, c.name, m.status mstatus FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? ORDER BY m.joined DESC LIMIT 1`, target.id);
    out.related_label = `Tài khoản: ${target.name} (@${target.username})${reqCls ? ` · Xin vào lớp ${reqCls.name}` : ''}`;
    out.extra_lines.push(`Họ và tên: ${target.name}`);
    out.extra_lines.push(`Tên đăng nhập: ${target.username}`);
    if (target.dob) out.extra_lines.push(`Ngày sinh: ${target.dob}`);
    if (reqCls) out.extra_lines.push(`Lớp xin vào: ${reqCls.name}`);

    if (target.status === 'pending') {
      out.resolution = { status: 'pending', badge: 'Chờ duyệt', text: 'Tài khoản này đang chờ duyệt.' };
      if (canApproveUser(u)) {
        out.quick_approve = { type: 'user', user_id: target.id, user_name: target.name, username: target.username, dob: target.dob || '', class_id: reqCls?.id || '', class_name: reqCls?.name || '' };
      }
      out.action_url = '#/nguoi-dung?tab=pending';
      out.action_label = 'Mở danh sách chờ duyệt';
    } else if (target.status === 'active') {
      const aud = lookupAuditResolution(target.id, ['duyệt/mở tài khoản', 'duyệt học sinh', 'duyệt tài khoản', 'approve']);
      out.resolution = {
        status: 'approved',
        badge: 'Đã duyệt',
        text: aud ? `Đã duyệt bởi ${aud.by_name} lúc ${aud.at_text}.` : 'Tài khoản này đã được duyệt và đang hoạt động.',
      };
      out.action_url = `#/nguoi-dung?q=${encodeURIComponent(target.username)}`;
      out.action_label = 'Xem tài khoản';
    } else if (target.status === 'deleted') {
      out.resolution = { status: 'rejected', badge: 'Đã xóa / Từ chối', text: 'Tài khoản đã bị từ chối hoặc chuyển vào Thùng rác.' };
    } else {
      out.resolution = { status: 'locked', badge: 'Đã khóa', text: 'Tài khoản này đang bị khóa.' };
      out.action_url = `#/nguoi-dung?q=${encodeURIComponent(target.username)}`;
      out.action_label = 'Xem tài khoản';
    }
    return out;
  }

  // 2. Xin vào lớp / Đã vào lớp: ref = join:<classId>:<userId>
  let m = /^join:([\w-]+):([\w-]+)$/.exec(ref);
  if (m) {
    const [, cid, uid2] = m;
    const c = one('SELECT id, name, archived FROM classes WHERE id=?', cid);
    if (!c) { out.missing = true; out.missing_reason = 'Lớp học này không còn tồn tại.'; return out; }
    out.related_label = `Lớp ${c.name}`;
    if (u.role === 'student') {
      out.action_url = `#/lop-hoc/${c.id}`;
      out.action_label = `Mở lớp ${c.name}`;
      return out;
    }
    const stu = one('SELECT id, name, username, dob FROM users WHERE id=?', uid2);
    const mem = one('SELECT status, joined FROM members WHERE class_id=? AND user_id=?', cid, uid2);
    if (stu) out.extra_lines.push(`Học sinh: ${stu.name} (@${stu.username})`);
    if (mem?.status === 'pending') {
      out.resolution = { status: 'pending', badge: 'Chờ duyệt', text: `Đang chờ duyệt vào lớp ${c.name}.` };
      if (canManageClass(u, cid)) {
        out.quick_approve = { type: 'join', user_id: uid2, class_id: cid, user_name: stu?.name || 'Học sinh', username: stu?.username || '', class_name: c.name };
      }
    } else if (mem?.status === 'active') {
      const aud = lookupAuditResolution(uid2, ['duyệt học sinh']);
      out.resolution = { status: 'approved', badge: 'Đã duyệt', text: aud ? `Đã duyệt bởi ${aud.by_name} lúc ${aud.at_text}.` : `Học sinh đã ở trong lớp ${c.name}.` };
    } else {
      out.resolution = { status: 'rejected', badge: 'Đã từ chối / Rời lớp', text: 'Yêu cầu vào lớp đã được xử lý hoặc học sinh không còn trong lớp.' };
    }
    out.action_url = `#/lop-hoc/${c.id}?tab=hs`;
    out.action_label = `Mở danh sách lớp ${c.name}`;
    return out;
  }

  // 3. Bài tự luận nộp / nộp lại chờ chấm: esub:<eid>:<uid> hoặc resub:<eid>:<uid>
  m = /^(?:esub|resub):([\w-]+):/.exec(ref);
  if (m) {
    const e = one('SELECT id, title FROM essays WHERE id=?', m[1]);
    if (!e) { out.missing = true; out.missing_reason = 'Bài tự luận này đã bị xóa.'; return out; }
    out.related_label = `Bài tự luận: ${e.title}`;
    out.action_url = `#/tu-luan/${e.id}`;
    out.action_label = 'Mở bài cần chấm';
    return out;
  }

  // 4. Kỳ thi mới giao / Bài tự luận mới mở: kind='contest'
  if (k === 'contest') {
    const c = ref ? one('SELECT id, title, close_at, closed FROM contests WHERE id=?', ref) : null;
    if (c) {
      out.related_label = `Bài thi: ${c.title}`;
      if (c.close_at) out.extra_lines.push(`Hạn đóng: ${dtVn(c.close_at)} (${fmtRemain(c.close_at - now())})`);
      out.action_url = u.role === 'student' ? '#/ky-thi' : `#/ky-thi/${c.id}`;
      out.action_label = u.role === 'student' ? 'Mở bài làm ngay' : 'Xem kỳ thi';
      return out;
    }
    const e = ref ? one('SELECT id, title, due FROM essays WHERE id=?', ref) : null;
    if (e) {
      out.related_label = `Bài tự luận: ${e.title}`;
      if (e.due) out.extra_lines.push(`Hạn nộp: ${dtVn(e.due)} (${fmtRemain(e.due - now())})`);
      out.action_url = `#/tu-luan/${e.id}`;
      out.action_label = 'Mở bài tự luận';
      return out;
    }
    if (ref) { out.missing = true; out.missing_reason = 'Bài tập hoặc kỳ thi này không còn tồn tại.'; }
    return out;
  }

  // 5. Sắp hết hạn: kind='deadline'
  if (k === 'deadline') {
    const c = ref ? one('SELECT id, title, close_at, closed FROM contests WHERE id=?', ref) : null;
    if (!c) {
      if (ref) { out.missing = true; out.missing_reason = 'Bài tập này đã bị xóa.'; }
      return out;
    }
    out.related_label = `Bài sắp hết hạn: ${c.title}`;
    if (c.close_at) out.extra_lines.push(`Thời gian còn lại: ${fmtRemain(c.close_at - now())} (hạn ${dtVn(c.close_at)})`);
    out.action_url = '#/ky-thi';
    out.action_label = 'Mở bài để nộp';
    return out;
  }

  // 6. Có điểm / nhận xét: kind='score'
  if (k === 'score') {
    const me = /^(?:essay|pub:essay):([\w-]+):/.exec(ref);
    if (me) {
      const e = one('SELECT id, title FROM essays WHERE id=?', me[1]) || one('SELECT e.id, e.title FROM essay_subs s JOIN essays e ON e.id=s.essay_id WHERE s.id=?', me[1]);
      if (!e) { out.missing = true; out.missing_reason = 'Bài tự luận này không còn tồn tại.'; return out; }
      out.related_label = `Kết quả bài tự luận: ${e.title}`;
      out.action_url = `#/tu-luan/${e.id}`;
      out.action_label = 'Xem điểm & nhận xét';
      return out;
    }
    const ma = /^pub:attempt:([\w-]+):/.exec(ref);
    const attId = ma ? ma[1] : ref;
    const a = attId ? one('SELECT id, score, submitted FROM attempts WHERE id=? AND user_id=?', attId, u.id) : null;
    if (a) {
      if (a.score !== null && a.score !== undefined) out.extra_lines.push(`Điểm đạt được: ${a.score}`);
      out.action_url = `#/ket-qua/${a.id}`;
      out.action_label = 'Xem kết quả chi tiết';
      return out;
    }
    if (attId) { out.missing = true; out.missing_reason = 'Kết quả bài làm này không còn tồn tại.'; }
    return out;
  }

  // 7. Lịch thi từ danh mục Thi (exam_terms): kind='exam'
  if (k === 'exam') {
    const mt = /^(?:exampub|examchg):([\w-]+)/.exec(ref);
    const term = mt ? one('SELECT id, title FROM exam_terms WHERE id=?', mt[1]) : null;
    if (term) out.related_label = `Đợt thi: ${term.title}`;
    if (u.role === 'student' && term) {
      const cand = one('SELECT sbd FROM exam_term_students WHERE term_id=? AND user_id=? AND removed=0', term.id, u.id);
      if (cand?.sbd) out.extra_lines.push(`Số báo danh của em: ${cand.sbd}`);
    }
    out.action_url = u.role === 'student' ? '#/thi' : '#/thi?tab=lich-thi';
    out.action_label = u.role === 'student' ? 'Xem lịch thi & phòng thi của tôi' : 'Mở danh mục Thi';
    return out;
  }

  // 8. Lịch thi (schedule): sched_new / sched_change / sched_cancel / sched_remind / sched_open
  m = /^sched(?:rem)?:(school|contest):([\w-]+):/.exec(ref);
  if (m || k.startsWith('sched_')) {
    out.action_url = u.role === 'student' ? '#/thi' : '#/thi?tab=lich-thi';
    out.action_label = 'Mở Lịch thi';
    return out;
  }

  // 9. Rời trang nhiều lần / Cần giúp đỡ khi làm bài: leave:<attemptId>:... / help:<attemptId>:...
  m = /^(?:leave|help):([\w-]+):/.exec(ref);
  if (m) {
    const a = one('SELECT a.id, s.contest_id, c.title FROM attempts a LEFT JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.id=?', m[1]);
    if (!a) { out.missing = true; out.missing_reason = 'Lượt làm bài này không còn tồn tại.'; return out; }
    out.related_label = a.title ? `Kỳ thi: ${a.title}` : 'Lượt làm bài';
    out.action_url = a.contest_id ? `#/ky-thi/${a.contest_id}` : `#/ket-qua/${a.id}`;
    out.action_label = 'Mở màn hình giám sát kỳ thi';
    return out;
  }

  // 10. Hỏi đáp trong lớp: qa:<threadId> / qarep:<threadId>
  m = /^(?:qa|qarep):([\w-]+)$/.exec(ref);
  if (m) {
    const th = one('SELECT id, class_id FROM qa_threads WHERE id=?', m[1]);
    if (!th) { out.missing = true; out.missing_reason = 'Câu hỏi này đã bị xóa.'; return out; }
    out.action_url = `#/lop-hoc/${th.class_id}`;
    out.action_label = 'Mở lớp học';
    return out;
  }

  // 11. Báo lỗi câu hỏi trong đề: info + exam:<examId>
  m = /^exam:([\w-]+)$/.exec(ref);
  if (m) {
    const e = one('SELECT id, title FROM exams WHERE id=? AND deleted IS NULL', m[1]);
    if (!e) { out.missing = true; out.missing_reason = 'Đề này đã bị xóa.'; return out; }
    out.related_label = `Đề: ${e.title}`;
    out.action_url = `#/de/${e.id}`;
    out.action_label = 'Mở đề để sửa câu';
    return out;
  }

  // 12. Link phụ huynh khóa / Tin nhắn phụ huynh
  if (ref.startsWith('phlock:') || ref.startsWith('phmsg:')) {
    out.action_url = '#/lop-hoc';
    out.action_label = 'Mở Lớp học';
    return out;
  }

  // 13. Học sinh đổi tên / ngày sinh
  if (ref.startsWith('profile_name:') || /đổi họ tên/i.test(n.title || '')) {
    out.action_url = u.role === 'admin' ? '#/nguoi-dung' : '#/lop-hoc';
    out.action_label = u.role === 'admin' ? 'Mở Người dùng' : 'Mở Lớp học';
    return out;
  }

  // 14. Đổi tên đăng nhập / ảnh đại diện / vai trò / được duyệt
  if (k === 'account' || /^(approved|rejected|role|avap|avrej|avrm):/.test(ref)) {
    out.action_url = '#/ho-so-cua-toi';
    out.action_label = 'Mở Hồ sơ của tôi';
    return out;
  }

  // 15. Nhắc học từ thầy cô: nudge:<classId>:...
  m = /^nudge:([\w-]+):/.exec(ref);
  if (m) {
    out.action_url = `#/lop-hoc/${m[1]}`;
    out.action_label = 'Mở lớp học';
    return out;
  }

  // 16. Chuỗi học tập / Thiếu đề hằng ngày
  if (k === 'streak' || k === 'daily_shortage') {
    out.action_url = '#/hom-nay';
    out.action_label = 'Về trang Hôm nay';
    return out;
  }

  // B4: Thông báo cũ không có đường dẫn hoặc không chắc đích -> KHÔNG đoán, chỉ hiện nội dung đầy đủ.
  return out;
}

/** Danh sách thông báo có lọc, tìm kiếm, phân trang & gắn trạng thái duyệt cho thông báo chờ duyệt (A4). */
export function noticesQuery(u, d = {}) {
  lazySweepNotices();
  if (u.role === 'student') ensureDeadlineNotices(u);
  const filter = String(d.filter || 'all');
  const q = String(d.q || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(100, Number(d.limit) || 20));
  const offset = Math.max(0, Number(d.offset) || 0);
  const showArchived = filter === 'archived';

  const rawRows = all(
    `SELECT * FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=? ORDER BY coalesce(pinned,0) DESC, created DESC LIMIT 600`,
    u.id, showArchived ? 1 : 0
  );

  // Batch lookup trạng thái user cho các thông báo chờ duyệt (A4)
  const pendingUids = new Set();
  for (const r of rawRows) {
    if (r.kind === 'pending' && r.ref) {
      if (/^[0-9a-f-]{8,}$/i.test(r.ref)) pendingUids.add(r.ref);
      else if (r.ref.startsWith('reg:')) pendingUids.add(r.ref.slice(4));
      else {
        const jm = /^join:[\w-]+:([\w-]+)$/.exec(r.ref);
        if (jm) pendingUids.add(jm[1]);
      }
    }
  }
  const userStatusMap = new Map();
  if (pendingUids.size) {
    const arr = [...pendingUids];
    for (const row of all(`SELECT id, status FROM users WHERE id IN (${arr.map(() => '?').join(',')})`, ...arr)) {
      userStatusMap.set(row.id, row.status);
    }
  }

  // A3: Kiểm tra trạng thái hiện tại của các cảnh báo giờ thi bất thường (oddtime:<sessionId>:<hhmm>)
  const oddSessIds = [...new Set(rawRows.filter(r => r.ref && r.ref.startsWith('oddtime:')).map(r => r.ref.split(':')[1]).filter(Boolean))];
  const oddSessMap = new Map();
  if (oddSessIds.length) {
    try {
      for (const s of all(`SELECT id, start_time FROM exam_term_sessions WHERE id IN (${oddSessIds.map(() => '?').join(',')})`, ...oddSessIds)) {
        oddSessMap.set(s.id, s.start_time);
      }
    } catch { }
  }
  const autoReadIds = [];

  const enriched = rawRows.map(r => {
    const meta = noticeCategory(r);
    let statusBadge = '';
    let isRead = !!r.read;
    if (r.kind === 'pending' && r.ref) {
      const uid2 = r.ref.startsWith('reg:') ? r.ref.slice(4) : (/^[0-9a-f-]{8,}$/i.test(r.ref) ? r.ref : null);
      if (uid2) {
        const st = userStatusMap.get(uid2);
        statusBadge = st === 'pending' ? 'Chờ duyệt' : st === 'active' ? 'Đã duyệt' : st === 'locked' ? 'Đã khóa' : 'Đã xóa';
      }
    } else if (r.ref && r.ref.startsWith('oddtime:')) {
      const sid = r.ref.split(':')[1];
      const curTime = oddSessMap.get(sid);
      const curHour = curTime ? Number(String(curTime).slice(0, 2)) : null;
      const resolved = !curTime || (Number.isFinite(curHour) && curHour >= 6 && curHour < 21);
      if (resolved) {
        statusBadge = 'Đã xử lý';
        if (!isRead) { isRead = true; autoReadIds.push(r.id); }
      }
    }
    return {
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      ref: r.ref,
      created: r.created,
      read: isRead,
      pinned: !!r.pinned,
      archived: !!r.archived,
      cat: meta.cat,
      level: statusBadge === 'Đã xử lý' ? 'info' : meta.level,
      level_label: statusBadge === 'Đã xử lý' ? 'Đã xử lý' : meta.level_label,
      status_badge: statusBadge,
    };
  });
  if (autoReadIds.length) {
    run(`UPDATE notices SET read=1 WHERE id IN (${autoReadIds.map(() => '?').join(',')})`, ...autoReadIds);
  }

  const filtered = enriched.filter(r => {
    if (filter === 'unread' && r.read) return false;
    if (filter === 'action' && (r.status_badge === 'Đã xử lý' || !(r.level === 'action' || r.level === 'urgent' || r.status_badge === 'Chờ duyệt'))) return false;
    if (['assignment', 'score', 'exam', 'class', 'system'].includes(filter) && r.cat !== filter) return false;
    if (q && !`${r.title} ${r.body} ${r.status_badge}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const unread = one('SELECT count(*) n FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0 AND read=0', u.id).n;
  const pendingAccCount = enriched.filter(r => r.status_badge === 'Chờ duyệt').length;
  return {
    unread,
    total: filtered.length,
    pending_account_count: pendingAccCount,
    has_more: offset + limit < filtered.length,
    list: filtered.slice(offset, offset + limit),
  };
}

/** Chi tiết 1 thông báo (B1–B6 + H): kiểm tra đúng người nhận, chỉ đánh dấu đã đọc khi mở thành công. */
export function noticeDetail(u, d = {}) {
  const id = String(d.id || '').trim();
  if (!id) throw new E('Thiếu mã thông báo.', 400);
  const n = one('SELECT * FROM notices WHERE id=? AND user_id=? AND deleted_at IS NULL', id, u.id);
  if (!n) throw new E('Không tìm thấy thông báo hoặc bạn không có quyền xem.', 404);

  const ctx = resolveNoticeContext(u, n);
  // B5: chỉ đánh dấu đã đọc khi chi tiết mở thành công (trừ khi client truyền mark_read: false)
  if (!n.read && d.mark_read !== false) {
    run('UPDATE notices SET read=1 WHERE id=? AND user_id=?', n.id, u.id);
    n.read = 1;
  }
  const unread = one('SELECT count(*) n FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0 AND read=0', u.id).n;
  const classes = ctx.quick_approve?.type === 'user'
    ? (u.role === 'admin' ? all('SELECT id, name FROM classes WHERE archived=0 ORDER BY name') : all('SELECT id, name FROM classes WHERE teacher_id=? AND archived=0 ORDER BY name', u.id))
    : [];

  return {
    notice: {
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      ref: n.ref,
      created: n.created,
      created_text: dtVn(n.created),
      read: !!n.read,
      pinned: !!n.pinned,
      archived: !!n.archived,
    },
    ctx,
    classes,
    unread,
  };
}

/** Đánh dấu đã đọc / chưa đọc / ghim / lưu trữ / xóa / hoàn tác (B5, C6). */
export function noticeState(u, d = {}) {
  const id = String(d.id || '').trim();
  const op = String(d.op || '');
  if (op === 'read_all') {
    run('UPDATE notices SET read=1 WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0', u.id);
  } else {
    const n = one('SELECT id FROM notices WHERE id=? AND user_id=?', id, u.id);
    if (!n) throw new E('Không tìm thấy thông báo.', 404);
    if (op === 'read') run('UPDATE notices SET read=1 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'unread') run('UPDATE notices SET read=0 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'pin') run('UPDATE notices SET pinned=1 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'unpin') run('UPDATE notices SET pinned=0 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'archive') run('UPDATE notices SET archived=1 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'unarchive') run('UPDATE notices SET archived=0 WHERE id=? AND user_id=?', id, u.id);
    else if (op === 'delete') run('UPDATE notices SET deleted_at=? WHERE id=? AND user_id=?', now(), id, u.id);
    else if (op === 'restore') run('UPDATE notices SET deleted_at=NULL WHERE id=? AND user_id=?', id, u.id);
    else throw new E('Thao tác không hợp lệ.', 400);
  }
  const unread = one('SELECT count(*) n FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0 AND read=0', u.id).n;
  return { ok: true, unread };
}

/** Xử lý duyệt / từ chối trực tiếp từ khung chi tiết thông báo (B2). */
export function noticeQuickApprove(u, d = {}) {
  const id = String(d.notice_id || '').trim();
  const n = one('SELECT * FROM notices WHERE id=? AND user_id=? AND deleted_at IS NULL', id, u.id);
  if (!n) throw new E('Không tìm thấy thông báo.', 404);
  const ctx = resolveNoticeContext(u, n);
  if (!ctx.quick_approve) throw new E('Thông báo này không có thao tác duyệt hoặc đã được xử lý.', 400);

  const act = String(d.action || '');
  const qa = ctx.quick_approve;
  const reason = String(d.reason || '').trim().slice(0, 200) || 'Chưa khớp danh sách lớp';

  if (qa.type === 'user') {
    if (!canApproveUser(u)) throw new E('Bạn không có quyền duyệt tài khoản.', 403);
    const target = one('SELECT * FROM users WHERE id=?', qa.user_id);
    if (!target || target.status !== 'pending') throw new E('Tài khoản này đã được xử lý trước đó.', 409);

    if (act === 'approve' || act === 'approve_class') {
      const clsId = String(d.class_id || qa.class_id || '').trim();
      tx(() => {
        run("UPDATE users SET status='active' WHERE id=?", target.id);
        if (clsId) {
          const c = one('SELECT id FROM classes WHERE id=? AND archived=0', clsId);
          if (c) run("INSERT OR REPLACE INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)", c.id, target.id, now());
        } else {
          run("UPDATE members SET status='active', joined=? WHERE user_id=? AND status='pending'", now(), target.id);
        }
      });
      notify(target.id, 'pending', 'Tài khoản đã được duyệt', 'Bạn đã có thể đăng nhập và học trên EduMax.', 'approved:' + target.id);
      log(u, 'duyệt tài khoản', target.id);
    } else if (act === 'reject') {
      run("UPDATE users SET status='deleted', deleted=? WHERE id=?", now(), target.id);
      log(u, 'từ chối tài khoản', target.id);
    } else {
      throw new E('Hành động không hợp lệ.', 400);
    }
  } else if (qa.type === 'join') {
    if (!canManageClass(u, qa.class_id)) throw new E('Bạn không có quyền duyệt học sinh vào lớp này.', 403);
    const m = one("SELECT * FROM members WHERE class_id=? AND user_id=? AND status='pending'", qa.class_id, qa.user_id);
    if (!m) throw new E('Yêu cầu vào lớp này đã được xử lý trước đó.', 409);
    if (act === 'approve') {
      tx(() => {
        run("UPDATE members SET status='active', joined=? WHERE class_id=? AND user_id=?", now(), qa.class_id, qa.user_id);
        run("UPDATE users SET status='active' WHERE id=? AND status='pending'", qa.user_id);
      });
      notify(qa.user_id, 'pending', `Bạn đã vào lớp ${qa.class_name}`, 'Giáo viên đã duyệt yêu cầu vào lớp của bạn.', `join:${qa.class_id}:${qa.user_id}`);
      log(u, 'duyệt học sinh', qa.user_id);
    } else if (act === 'reject') {
      run('DELETE FROM members WHERE class_id=? AND user_id=?', qa.class_id, qa.user_id);
      log(u, 'từ chối học sinh', qa.user_id);
    } else {
      throw new E('Hành động không hợp lệ.', 400);
    }
  }

  return noticeDetail(u, { id: n.id, mark_read: true });
}


/* =========================================================================
 * ĐỢT 2: MỤC D (GIÁO VIÊN SOẠN & GỬI), E (CÀI ĐẶT CÁ NHÂN), F (NHẮC LỊCH THI)
 * ========================================================================= */
function sanitizeNoticeLink(raw) {
  const s = String(raw || '').trim();
  if (!s) return { url: '', external: false, host: '' };
  if (s.startsWith('#/') || s.startsWith('/')) return { url: s.startsWith('/') ? '#' + s : s, external: false, host: '' };
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { url: '', external: false, host: '' };
    const isSelf = u.hostname === 'edumax.id.vn' || u.hostname.endsWith('.edumax.id.vn');
    return { url: u.href, external: !isSelf, host: u.hostname };
  } catch {
    return { url: '', external: false, host: '' };
  }
}

function resolveCampaignTargets(u, d = {}) {
  const classIds = Array.isArray(d.class_ids) ? [...new Set(d.class_ids.map(String).filter(Boolean))] : [];
  const userIds = Array.isArray(d.user_ids) ? [...new Set(d.user_ids.map(String).filter(Boolean))] : [];

  // D6: Giáo viên chỉ được gửi cho lớp mình dạy
  const allowedClasses = u.role === 'admin'
    ? all('SELECT id, name FROM classes WHERE archived=0')
    : all('SELECT id, name FROM classes WHERE teacher_id=? AND archived=0', u.id);
  const allowedMap = new Map(allowedClasses.map(c => [c.id, c]));

  const validClasses = [];
  for (const cid of classIds) {
    if (!allowedMap.has(cid)) throw new E('Bạn chỉ có thể gửi thông báo tới lớp mình phụ trách.', 403);
    validClasses.push(allowedMap.get(cid));
  }

  const recipientSet = new Set();
  if (validClasses.length) {
    const ph = validClasses.map(() => '?').join(',');
    for (const m of all(`SELECT DISTINCT m.user_id FROM members m JOIN users x ON x.id=m.user_id WHERE m.class_id IN (${ph}) AND m.status='active' AND x.status='active'`, ...validClasses.map(c => c.id))) {
      recipientSet.add(m.user_id);
    }
  }
  if (userIds.length) {
    // Kiểm tra học sinh nằm trong lớp cho phép nếu không phải admin
    const allowedClassIds = allowedClasses.map(c => c.id);
    for (const uid2 of userIds) {
      if (u.role === 'admin') {
        if (one("SELECT 1 FROM users WHERE id=? AND status='active'", uid2)) recipientSet.add(uid2);
      } else if (allowedClassIds.length) {
        const ok = one(`SELECT 1 FROM members WHERE user_id=? AND status='active' AND class_id IN (${allowedClassIds.map(() => '?').join(',')})`, uid2, ...allowedClassIds);
        if (ok) recipientSet.add(uid2);
      }
    }
  }
  return { validClasses, recipients: [...recipientSet] };
}

export function noticeCampaignPreview(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới soạn thông báo.', 403);
  const title = String(d.title || '').trim().slice(0, 140);
  const body = String(d.body || '').trim().slice(0, 2000);
  const { validClasses, recipients } = resolveCampaignTargets(u, d);
  const safeLink = sanitizeNoticeLink(d.link_url);

  // D5: Chống gửi trùng trong vòng 10 phút (cùng tiêu đề + nội dung + cùng người gửi)
  const dup = title && body
    ? one('SELECT id, created FROM notice_campaigns WHERE sender_id=? AND title=? AND body=? AND recalled_at IS NULL AND created > ? ORDER BY created DESC LIMIT 1', u.id, title, body, now() - 10 * 60_000)
    : null;

  return {
    recipient_count: recipients.length,
    class_count: validClasses.length,
    class_names: validClasses.map(c => c.name),
    summary: validClasses.length
      ? `Sẽ gửi tới ${recipients.length} học sinh của ${validClasses.length} lớp (${validClasses.map(c => c.name).join(', ')}).`
      : `Sẽ gửi tới ${recipients.length} học sinh đã chọn.`,
    duplicate_warning: dup ? `Bạn vừa gửi một thông báo giống hệt lúc ${dtVn(dup.created)}. Vẫn muốn gửi tiếp?` : '',
    link_preview: safeLink,
  };
}

function deliverCampaignRow(camp) {
  const recIds = (() => { try { return JSON.parse(camp.recipient_ids || '[]'); } catch { return []; } })();
  const t = now();
  tx(() => {
    for (const rid of recIds) {
      notify(rid, 'info', camp.title, camp.body, `camp:${camp.id}`);
    }
    run('UPDATE notice_campaigns SET sent_at=? WHERE id=? AND sent_at IS NULL', t, camp.id);
  });
  // Đẩy Web Push không đồng bộ (nếu đã cấu hình VAPID)
  for (const rid of recIds) {
    sendGeneralPush(rid, { title: camp.title, body: camp.body, url: '/#/thong-bao', tag: `camp:${camp.id}`, kind: 'info' }).catch(() => { });
  }
}

export function noticeCampaignSend(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới gửi thông báo.', 403);
  const title = String(d.title || '').trim().slice(0, 140);
  const body = String(d.body || '').trim().slice(0, 2000);
  if (title.length < 2) throw new E('Tiêu đề thông báo cần ít nhất 2 ký tự.', 400);
  if (body.length < 2) throw new E('Nội dung thông báo không được để trống.', 400);

  const pv = noticeCampaignPreview(u, d);
  if (!pv.recipient_count) throw new E('Chưa có học sinh nào trong phạm vi đã chọn.', 400);
  if (pv.duplicate_warning && !d.force_duplicate) {
    throw new E(pv.duplicate_warning, 409, 'duplicate_notice');
  }

  const { validClasses, recipients } = resolveCampaignTargets(u, d);
  const safeLink = sanitizeNoticeLink(d.link_url);
  const schedAt = d.scheduled_at ? Number(d.scheduled_at) : null;
  const isScheduled = schedAt && Number.isFinite(schedAt) && schedAt > now() + 30_000;
  const id = uid();
  const t = now();
  const camp = {
    id,
    sender_id: u.id,
    title,
    body,
    link_url: safeLink.url || null,
    target_json: JSON.stringify({ class_ids: validClasses.map(c => c.id), class_names: validClasses.map(c => c.name) }),
    recipient_ids: JSON.stringify(recipients),
    recipient_count: recipients.length,
    scheduled_at: isScheduled ? schedAt : null,
    sent_at: null,
    created: t,
  };
  run(`INSERT INTO notice_campaigns(id,sender_id,title,body,link_url,target_json,recipient_ids,recipient_count,scheduled_at,sent_at,created)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    camp.id, camp.sender_id, camp.title, camp.body, camp.link_url, camp.target_json, camp.recipient_ids, camp.recipient_count, camp.scheduled_at, camp.sent_at, camp.created);

  if (!isScheduled) deliverCampaignRow(camp);
  log(u, isScheduled ? 'hẹn giờ gửi thông báo' : 'gửi thông báo lớp', `${title} (${recipients.length} HS)`);
  return { ok: true, id, scheduled: !!isScheduled, recipient_count: recipients.length };
}

export function noticeCampaignList(u) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới xem mục này.', 403);
  lazySweepNotices();
  const rows = u.role === 'admin'
    ? all('SELECT c.*, u.name sender_name FROM notice_campaigns c LEFT JOIN users u ON u.id=c.sender_id ORDER BY c.created DESC LIMIT 60')
    : all('SELECT c.*, u.name sender_name FROM notice_campaigns c LEFT JOIN users u ON u.id=c.sender_id WHERE c.sender_id=? ORDER BY c.created DESC LIMIT 60', u.id);

  return rows.map(r => {
    const tgt = (() => { try { return JSON.parse(r.target_json || '{}'); } catch { return {}; } })();
    const stats = r.sent_at && !r.recalled_at
      ? one('SELECT count(*) total, sum(CASE WHEN read=1 THEN 1 ELSE 0 END) seen FROM notices WHERE ref=? AND deleted_at IS NULL', `camp:${r.id}`)
      : { total: r.recipient_count, seen: 0 };
    return {
      id: r.id,
      title: r.title,
      body: r.body,
      link_url: r.link_url || '',
      sender_name: r.sender_name || '',
      class_names: tgt.class_names || [],
      recipient_count: r.recipient_count,
      seen_count: Number(stats?.seen || 0),
      scheduled_at: r.scheduled_at,
      scheduled_text: r.scheduled_at ? dtVn(r.scheduled_at) : '',
      sent_at: r.sent_at,
      sent_text: r.sent_at ? dtVn(r.sent_at) : '',
      edited_at: r.edited_at,
      recalled_at: r.recalled_at,
      status: r.recalled_at ? 'recalled' : r.sent_at ? 'sent' : 'scheduled',
    };
  });
}

export function noticeCampaignEdit(u, d = {}) {
  const c = one('SELECT * FROM notice_campaigns WHERE id=?', String(d.id || ''));
  if (!c) throw new E('Không tìm thấy thông báo đã gửi.', 404);
  if (u.role !== 'admin' && c.sender_id !== u.id) throw new E('Bạn không có quyền sửa thông báo này.', 403);
  if (c.recalled_at) throw new E('Thông báo đã bị thu hồi, không thể sửa.', 400);
  const title = String(d.title || c.title).trim().slice(0, 140);
  const body = String(d.body || c.body).trim().slice(0, 2000);
  const t = now();
  tx(() => {
    run('UPDATE notice_campaigns SET title=?, body=?, edited_at=? WHERE id=?', title, body, t, c.id);
    if (c.sent_at) {
      run('UPDATE notices SET title=?, body=? WHERE ref=?', `${title} (Đã sửa)`, body, `camp:${c.id}`);
    }
  });
  log(u, 'sửa thông báo đã gửi', title);
  return { ok: true };
}

export function noticeCampaignRecall(u, d = {}) {
  const c = one('SELECT * FROM notice_campaigns WHERE id=?', String(d.id || ''));
  if (!c) throw new E('Không tìm thấy thông báo.', 404);
  if (u.role !== 'admin' && c.sender_id !== u.id) throw new E('Bạn không có quyền thu hồi thông báo này.', 403);
  const t = now();
  tx(() => {
    run('UPDATE notice_campaigns SET recalled_at=? WHERE id=?', t, c.id);
    run('UPDATE notices SET deleted_at=? WHERE ref=?', t, `camp:${c.id}`);
  });
  log(u, 'thu hồi thông báo', c.title);
  return { ok: true };
}

export function noticeCampaignRemindUnread(u, d = {}) {
  const c = one('SELECT * FROM notice_campaigns WHERE id=?', String(d.id || ''));
  if (!c || !c.sent_at || c.recalled_at) throw new E('Chỉ nhắc được các thông báo đã gửi và chưa thu hồi.', 400);
  if (u.role !== 'admin' && c.sender_id !== u.id) throw new E('Bạn không có quyền thao tác thông báo này.', 403);
  const unreadRows = all('SELECT user_id FROM notices WHERE ref=? AND read=0 AND deleted_at IS NULL', `camp:${c.id}`);
  if (!unreadRows.length) return { ok: true, reminded: 0 };
  const stamp = Math.floor(now() / 60000);
  tx(() => {
    for (const r of unreadRows) {
      notify(r.user_id, 'info', `Nhắc nhẹ: ${c.title}`, `${c.body}\n\n(Thầy/cô nhắc bạn xem thông báo này nhé.)`, `camprem:${c.id}:${stamp}`);
    }
  });
  log(u, 'nhắc học sinh chưa xem thông báo', `${c.title} (${unreadRows.length} HS)`);
  return { ok: true, reminded: unreadRows.length };
}

/* ---------- E: Cài đặt thông báo của mỗi người ---------- */
const DEF_PREFS = {
  assignment: true,
  score: true,
  exam: true,
  exam_change: true, // KHÔNG thể tắt theo yêu cầu mục E
  class: true,
  system: true,
  quiet_enabled: true,
  quiet_start: '21:30',
  quiet_end: '06:00',
  morning_digest: false,
};

export function noticePrefsGet(u) {
  const row = one('SELECT prefs_json FROM notice_prefs WHERE user_id=?', u.id);
  const saved = (() => { try { return JSON.parse(row?.prefs_json || '{}'); } catch { return {}; } })();
  return { ...DEF_PREFS, ...saved, exam_change: true };
}

export function noticePrefsSave(u, d = {}) {
  const cur = noticePrefsGet(u);
  const next = {
    assignment: d.assignment === undefined ? cur.assignment : !!d.assignment,
    score: d.score === undefined ? cur.score : !!d.score,
    exam: d.exam === undefined ? cur.exam : !!d.exam,
    exam_change: true, // Luôn khóa BẬT: không tắt được tin lịch thi thay đổi
    class: d.class === undefined ? cur.class : !!d.class,
    system: d.system === undefined ? cur.system : !!d.system,
    quiet_enabled: d.quiet_enabled === undefined ? cur.quiet_enabled : !!d.quiet_enabled,
    quiet_start: /^\d{2}:\d{2}$/.test(String(d.quiet_start || '')) ? String(d.quiet_start) : cur.quiet_start,
    quiet_end: /^\d{2}:\d{2}$/.test(String(d.quiet_end || '')) ? String(d.quiet_end) : cur.quiet_end,
    morning_digest: d.morning_digest === undefined ? cur.morning_digest : !!d.morning_digest,
  };
  run('INSERT OR REPLACE INTO notice_prefs(user_id, prefs_json, updated) VALUES(?,?,?)', u.id, JSON.stringify(next), now());
  return next;
}

/* ---------- F: Nhắc lịch thi tự động (trước 1 ngày & 60 phút, chặn giờ bất thường < 06:00 hoặc > 21:00) ---------- */
function parseSessionStartMs(examDate, startTime) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(examDate || '')) || !/^\d{2}:\d{2}$/.test(String(startTime || ''))) return null;
  const ms = Date.parse(`${examDate}T${startTime}:00+07:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function sweepExamTermReminders(at = now()) {
  let warnedOdd = 0, remindedStudents = 0;
  const hasTerms = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exam_terms'");
  if (!hasTerms) return { warnedOdd, remindedStudents };

  const sessions = all(`
    SELECT s.*, t.title term_title, t.owner term_owner
    FROM exam_term_sessions s
    JOIN exam_terms t ON t.id=s.term_id
    WHERE t.status='published'
  `);

  for (const s of sessions) {
    const startMs = parseSessionStartMs(s.exam_date, s.start_time);
    if (!startMs) continue;
    const hour = Number(String(s.start_time || '').slice(0, 2));
    // F + A3: Giờ bất thường -> báo GV/QT; nếu giờ đã sửa về khung 06:00–20:59 thì tự đánh dấu đã xử lý
    if (hour < 6 || hour >= 21) {
      const ref = `oddtime:${s.id}:${s.start_time}`;
      const msg = `Buổi thi "${s.subject_name || 'Môn thi'}" (${s.term_title}) ngày ${s.exam_date} đang ghi giờ ${s.start_time} (ngoài khung 06:00–21:00). Hệ thống tạm không gửi nhắc tới học sinh — vui lòng kiểm tra và chỉnh lại giờ thi.`;
      const r1 = s.term_owner ? notify(s.term_owner, 'exam', `Kiểm tra lại giờ thi bất thường (${s.start_time})`, msg, ref) : null;
      notifyAdmins('exam', `Kiểm tra lại giờ thi bất thường (${s.start_time})`, msg, ref);
      if (r1?.changes) warnedOdd++;
      continue;
    } else {
      run("UPDATE notices SET read=1 WHERE ref LIKE ? AND read=0", `oddtime:${s.id}:%`);
    }

    const diffMs = startMs - at;
    if (diffMs <= 0 || diffMs > 25 * 3600_000) continue;
    const tag = diffMs <= 70 * 60_000 ? '60m' : (diffMs >= 23 * 3600_000 && diffMs <= 25 * 3600_000 ? '1d' : '');
    if (!tag) continue;

    // Lấy danh sách thí sinh thuộc buổi thi này (nếu buổi gắn lớp riêng thì lọc theo lớp đó)
    const cands = s.class_id
      ? all(`SELECT c.user_id, c.sbd, r.name room_name, st.seat_no
             FROM exam_term_students c
             LEFT JOIN exam_term_room_students st ON st.term_id=c.term_id AND st.session_id=? AND st.user_id=c.user_id
             LEFT JOIN exam_term_rooms r ON r.id=st.room_id
             WHERE c.term_id=? AND c.removed=0 AND c.class_id=?`, s.id, s.term_id, s.class_id)
      : all(`SELECT c.user_id, c.sbd, r.name room_name, st.seat_no
             FROM exam_term_students c
             LEFT JOIN exam_term_room_students st ON st.term_id=c.term_id AND st.session_id=? AND st.user_id=c.user_id
             LEFT JOIN exam_term_rooms r ON r.id=st.room_id
             WHERE c.term_id=? AND c.removed=0`, s.id, s.term_id);

    const lead = tag === '60m' ? 'Còn khoảng 60 phút nữa đến giờ thi' : 'Nhắc lịch thi ngày mai';
    for (const c of cands) {
      const ref = `examrem:${s.id}:${tag}:${c.user_id}`;
      const body = `${s.subject_name || 'Môn thi'} · ${s.start_time} ngày ${s.exam_date}${c.room_name ? ` · Phòng ${c.room_name}` : ''}${c.sbd ? ` · SBD ${c.sbd}` : ''}${c.seat_no ? ` · Chỗ ${c.seat_no}` : ''}. Chúc em chuẩn bị tốt và đến đúng giờ nhé!`;
      const res = notify(c.user_id, 'exam', `${lead}: ${s.subject_name || s.term_title}`, body, ref);
      if (res?.changes) remindedStudents++;
    }
  }
  return { warnedOdd, remindedStudents };
}

let lastSweepAt = 0;
export function lazySweepNotices() {
  const t = now();
  if (t - lastSweepAt < 60_000) return;
  lastSweepAt = t;
  try {
    // 1. Gửi các chiến dịch hẹn giờ đã đến lúc
    const due = all('SELECT * FROM notice_campaigns WHERE sent_at IS NULL AND recalled_at IS NULL AND scheduled_at IS NOT NULL AND scheduled_at <= ?', t);
    for (const camp of due) deliverCampaignRow(camp);
  } catch { /* không làm gián đoạn tải thông báo */ }
  try {
    // 2. Nhắc lịch thi tự động (mục F)
    sweepExamTermReminders(t);
  } catch { }
}
