import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.DATA_DIR || join(ROOT, 'data');
export const FILES = join(DATA, 'files');
mkdirSync(FILES, { recursive: true });

const db = new DatabaseSync(join(DATA, 'edumax.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('student','teacher','admin')),
  status TEXT NOT NULL DEFAULT 'active', pass TEXT NOT NULL, must_change INTEGER DEFAULT 0, prefs TEXT DEFAULT '{}', dob TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS classes(id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, school TEXT, grade INTEGER, descr TEXT,
  code TEXT NOT NULL UNIQUE, archived INTEGER DEFAULT 0, show_rank INTEGER DEFAULT 1, created INTEGER);
CREATE TABLE IF NOT EXISTS members(class_id TEXT REFERENCES classes(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, status TEXT DEFAULT 'active', joined INTEGER, PRIMARY KEY(class_id,user_id));
CREATE TABLE IF NOT EXISTS subjects(id TEXT PRIMARY KEY, name TEXT NOT NULL, system INTEGER DEFAULT 0, active INTEGER DEFAULT 1, creator TEXT);
CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), kind TEXT, name TEXT, mime TEXT, size INTEGER, folder_id TEXT, deleted INTEGER, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS exams(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, subject_id TEXT REFERENCES subjects(id), grade INTEGER, duration INTEGER,
  folder_id TEXT, status TEXT DEFAULT 'draft', questions TEXT NOT NULL, groups TEXT NOT NULL, source_file TEXT, share TEXT DEFAULT 'none', share_meta TEXT DEFAULT '{}', deleted INTEGER, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS contests(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT, class_id TEXT REFERENCES classes(id), code TEXT UNIQUE, open_at INTEGER, close_at INTEGER,
  max_attempts INTEGER DEFAULT 1, shuffle INTEGER DEFAULT 0, monitor TEXT DEFAULT 'log', reveal TEXT DEFAULT 'after', closed INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS sets(id TEXT PRIMARY KEY, contest_id TEXT REFERENCES contests(id) ON DELETE CASCADE, exam_id TEXT, ver INTEGER, title TEXT, subject_id TEXT, duration INTEGER, content TEXT, answers TEXT, groups TEXT, pos INTEGER);
CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, set_id TEXT NOT NULL REFERENCES sets(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT,
  started INTEGER, deadline INTEGER, submitted INTEGER, reason TEXT, saved TEXT DEFAULT '{}', times TEXT DEFAULT '{}', flags TEXT DEFAULT '[]', ord TEXT, branch TEXT, score REAL, auto REAL, correct INTEGER, total INTEGER, manual TEXT DEFAULT '{}', synced INTEGER DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS one_open ON attempts(set_id,user_id,kind) WHERE submitted IS NULL;
CREATE INDEX IF NOT EXISTS i_att_user ON attempts(user_id); CREATE INDEX IF NOT EXISTS i_sets ON sets(contest_id); CREATE INDEX IF NOT EXISTS i_exams ON exams(owner);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE, type TEXT, at INTEGER, dur INTEGER);
CREATE INDEX IF NOT EXISTS i_ev ON events(attempt_id);
CREATE TABLE IF NOT EXISTS topics(id TEXT PRIMARY KEY, subject_id TEXT REFERENCES subjects(id), name TEXT, grade INTEGER, owner TEXT);
CREATE TABLE IF NOT EXISTS materials(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT, descr TEXT, body TEXT, subject_id TEXT, topic_id TEXT, grade INTEGER, public INTEGER, attachments TEXT, links TEXT, deleted INTEGER, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS saved(user_id TEXT, kind TEXT, item_id TEXT, PRIMARY KEY(user_id,kind,item_id));
CREATE TABLE IF NOT EXISTS mistakes(id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, qid TEXT, question TEXT, answer TEXT, subject_id TEXT, source TEXT, stage INTEGER DEFAULT 0, due TEXT, mastered INTEGER DEFAULT 0, UNIQUE(user_id,qid));
CREATE TABLE IF NOT EXISTS streak_days(user_id TEXT REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, source TEXT, at INTEGER, PRIMARY KEY(user_id, day));
CREATE INDEX IF NOT EXISTS i_streak_user ON streak_days(user_id);
CREATE TABLE IF NOT EXISTS mistake_reviews(id TEXT PRIMARY KEY, mistake_id TEXT REFERENCES mistakes(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, due TEXT, at INTEGER, ok INTEGER);
CREATE INDEX IF NOT EXISTS i_mrev_user ON mistake_reviews(user_id, at);
CREATE TABLE IF NOT EXISTS class_breaks(id TEXT PRIMARY KEY, class_id TEXT REFERENCES classes(id) ON DELETE CASCADE, start_day TEXT, end_day TEXT, label TEXT, created_by TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS badges(user_id TEXT REFERENCES users(id) ON DELETE CASCADE, key TEXT, at INTEGER, PRIMARY KEY(user_id, key));
/* --- Chuỗi học tập (phần 3): mốc đã ăn mừng, một dòng mỗi học sinh mỗi ngày ---
   Ghi lúc ăn mừng để tải lại trang hay đổi máy cũng không chạy lại. */
CREATE TABLE IF NOT EXISTS streak_celebrations(user_id TEXT REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, milestone INTEGER, at INTEGER, PRIMARY KEY(user_id, day));
CREATE TABLE IF NOT EXISTS code_projects(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, lang TEXT NOT NULL CHECK(lang IN('python','sql','html','cpp')), name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '{}', stdin TEXT DEFAULT '', updated INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS i_codeproj_user ON code_projects(user_id, updated);
CREATE TABLE IF NOT EXISTS code_prefs(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, tab TEXT, split_l INTEGER, split_r INTEGER, font INTEGER, updated INTEGER);
/* ---------- Bản đồ kiến thức ---------- */
CREATE TABLE IF NOT EXISTS k_topics(id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id), grade INTEGER NOT NULL, name TEXT NOT NULL, pos INTEGER DEFAULT 0, owner TEXT REFERENCES users(id), created INTEGER);
CREATE TABLE IF NOT EXISTS k_reqs(id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES k_topics(id) ON DELETE CASCADE, name TEXT NOT NULL, pos INTEGER DEFAULT 0, owner TEXT REFERENCES users(id), created INTEGER);
CREATE TABLE IF NOT EXISTS k_prereq(req_id TEXT NOT NULL REFERENCES k_reqs(id) ON DELETE CASCADE, pre_id TEXT NOT NULL REFERENCES k_reqs(id) ON DELETE CASCADE, PRIMARY KEY(req_id, pre_id));
CREATE TABLE IF NOT EXISTS k_links(id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN('question','material','code')), item_id TEXT NOT NULL, req_id TEXT NOT NULL REFERENCES k_reqs(id) ON DELETE CASCADE, level INTEGER NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 3), owner TEXT REFERENCES users(id), created INTEGER, UNIQUE(kind,item_id,req_id));
CREATE INDEX IF NOT EXISTS i_klink_req ON k_links(req_id);
CREATE INDEX IF NOT EXISTS i_klink_item ON k_links(kind,item_id);
CREATE TABLE IF NOT EXISTS k_skips(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, req_id TEXT NOT NULL REFERENCES k_reqs(id) ON DELETE CASCADE, kind TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(user_id,req_id,kind,day));
CREATE TABLE IF NOT EXISTS essays(id TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), class_id TEXT REFERENCES classes(id), title TEXT, due INTEGER, questions TEXT, status TEXT DEFAULT 'draft', published INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS essay_subs(id TEXT PRIMARY KEY, essay_id TEXT REFERENCES essays(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, answers TEXT DEFAULT '{}', submitted INTEGER, scores TEXT DEFAULT '{}', comments TEXT DEFAULT '{}', graded INTEGER DEFAULT 0, updated INTEGER, UNIQUE(essay_id,user_id));
CREATE TABLE IF NOT EXISTS feedback(id TEXT PRIMARY KEY, user_id TEXT, title TEXT, body TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, exam_id TEXT, user_id TEXT, body TEXT, done INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, action TEXT, target TEXT, at INTEGER);
/* ---------- Học tập hợp tác ----------
 * Dự án nhóm + hỏi đáp của lớp. Không có tin nhắn riêng giữa học sinh.
 * Quyền luôn kiểm tra theo yêu cầu (thành viên nhóm / giáo viên của lớp /
 * quản trị viên) nên học sinh rời lớp hoặc chuyển nhóm thì mất quyền ngay. */
CREATE TABLE IF NOT EXISTS collab_projects(id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, goal TEXT DEFAULT '', product TEXT DEFAULT '', criteria TEXT DEFAULT '[]', due INTEGER, status TEXT DEFAULT 'open', created INTEGER);
CREATE TABLE IF NOT EXISTS collab_milestones(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES collab_projects(id) ON DELETE CASCADE, title TEXT NOT NULL, due INTEGER, done INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS collab_groups(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES collab_projects(id) ON DELETE CASCADE, name TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS collab_members(group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(group_id,user_id));
CREATE TABLE IF NOT EXISTS collab_tasks(id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, title TEXT NOT NULL, status TEXT DEFAULT 'todo', assignee TEXT REFERENCES users(id), created_by TEXT, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS collab_notes(group_id TEXT PRIMARY KEY REFERENCES collab_groups(id) ON DELETE CASCADE, body TEXT DEFAULT '', ver INTEGER DEFAULT 0, updated_by TEXT, updated INTEGER);
CREATE TABLE IF NOT EXISTS collab_note_revs(id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, ver INTEGER, body TEXT, user_id TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS collab_files(id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, user_id TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS collab_log(id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, user_id TEXT, action TEXT, detail TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS collab_scores(project_id TEXT NOT NULL REFERENCES collab_projects(id) ON DELETE CASCADE, group_id TEXT NOT NULL REFERENCES collab_groups(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, group_score REAL, adj REAL DEFAULT 0, reason TEXT DEFAULT '', by_id TEXT, updated INTEGER, PRIMARY KEY(project_id,user_id));
CREATE TABLE IF NOT EXISTS collab_reviews(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES collab_projects(id) ON DELETE CASCADE, from_id TEXT NOT NULL, to_id TEXT NOT NULL, body TEXT, created INTEGER, UNIQUE(project_id,from_id,to_id));
CREATE TABLE IF NOT EXISTS collab_qa(id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE, author_id TEXT NOT NULL REFERENCES users(id), lesson TEXT DEFAULT '', title TEXT NOT NULL, body TEXT DEFAULT '', anon INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS collab_answers(id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES collab_qa(id) ON DELETE CASCADE, author_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, correct INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS collab_votes(user_id TEXT NOT NULL, target TEXT NOT NULL, target_id TEXT NOT NULL, PRIMARY KEY(user_id,target,target_id));
CREATE TABLE IF NOT EXISTS collab_reports(id TEXT PRIMARY KEY, target TEXT NOT NULL, target_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT DEFAULT 'open', created INTEGER);
CREATE TABLE IF NOT EXISTS collab_mutes(id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, reason TEXT NOT NULL, by_id TEXT, created INTEGER, UNIQUE(class_id,user_id));
/* --- Chia lại nhóm (mục 1, 28/12): bản lưu trạng thái nhóm cũ trước khi
 * chia lại, khôi phục được trong 30 ngày. data = JSON {groups:[{id,name,
 * created,members:[user_id],tasks:[...],note:{body,ver,updated_by,updated},
 * note_revs:[...],files:[{id,file_id,user_id,created}],scores:[...],
 * log:[...]}]}; tệp trên đĩa KHÔNG sao chép — bản lưu chỉ giữ file_id,
 * vì xóa nhóm không xóa dòng files cũng không xóa tệp trên đĩa (chỉ xóa
 * dòng nối collab_files), nên khôi phục chỉ cần nối lại file_id. Nếu tệp
 * gốc đã mất (bị xóa vĩnh viễn ở nơi khác) thì khôi phục bỏ qua tệp đó
 * và báo số tệp bỏ qua. Hết hạn: sweepCollabSnapshots() trong sweep(). */
CREATE TABLE IF NOT EXISTS collab_snapshots(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES collab_projects(id) ON DELETE CASCADE, by_id TEXT REFERENCES users(id), created INTEGER, expires INTEGER, summary TEXT DEFAULT '{}', data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_csnap_proj ON collab_snapshots(project_id, expires);

/* --- Xóa người dùng (tính năng 5, 28/12): Thùng rác 30 ngày. Tài khoản bị
 *  xóa mềm giữ nguyên dòng users (trạng thái 'deleted') nên tên đăng nhập
 *  không cấp cho người khác; snapshot giữ lớp/ghim/nhóm để khôi phục đủ.
 *  Sao lưu trước khi thêm bảng: node scripts/backup.mjs --force. --- */
CREATE TABLE IF NOT EXISTS deleted_users(user_id TEXT PRIMARY KEY REFERENCES users(id), prev_status TEXT NOT NULL DEFAULT 'active', deleted_by TEXT, deleted_at INTEGER NOT NULL, purge_at INTEGER NOT NULL, warned_at INTEGER, snapshot TEXT NOT NULL DEFAULT '{}');
/* ---------- Bảng tiêu chí, chấm theo tiêu chí, nhận xét, nộp lại, đánh giá chéo, hồ sơ ---------- */
CREATE TABLE IF NOT EXISTS rubrics(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, subject_id TEXT REFERENCES subjects(id), grade INTEGER, show INTEGER DEFAULT 0, criteria TEXT NOT NULL, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS rubric_links(id TEXT PRIMARY KEY, rubric_id TEXT REFERENCES rubrics(id) ON DELETE CASCADE, kind TEXT NOT NULL, target_id TEXT NOT NULL, question_id TEXT NOT NULL, show INTEGER, UNIQUE(kind,target_id,question_id));
CREATE TABLE IF NOT EXISTS rubric_scores(id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT NOT NULL, qid TEXT NOT NULL, rubric_id TEXT REFERENCES rubrics(id), levels TEXT NOT NULL, total_cents INTEGER NOT NULL, published INTEGER DEFAULT 0, by_id TEXT, updated INTEGER, UNIQUE(kind,ref_id,qid));
CREATE TABLE IF NOT EXISTS rubric_marks(id TEXT PRIMARY KEY, score_id TEXT REFERENCES rubric_scores(id) ON DELETE CASCADE, type TEXT NOT NULL, anchor TEXT, text TEXT, x REAL, y REAL, w REAL, h REAL, created INTEGER);
CREATE TABLE IF NOT EXISTS comment_bank(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created INTEGER);
/* --- Phòng chấm (phần B, 28/12): điểm NHÁP — học sinh chưa thấy cho tới khi
 *  giáo viên duyệt (approveGrade ghi vào điểm thật) rồi công bố (publishGrades).
 *  grade_drafts: một dòng cho mỗi (bài, câu) — bản nháp mới nhất; ver để hai
 *  người cùng chấm một câu thì người lưu sau với ver cũ bị từ chối, không ghi
 *  đè. grade_locks: khóa tư vấn (hết hạn sau 2 phút không có nhịp) để cảnh báo
 *  khi hai người cùng mở một bài. --- */
CREATE TABLE IF NOT EXISTS grade_drafts(kind TEXT NOT NULL, ref_id TEXT NOT NULL, qid TEXT NOT NULL, grader_id TEXT NOT NULL, points_cents INTEGER, levels TEXT, comment TEXT, ver INTEGER NOT NULL DEFAULT 1, updated INTEGER, PRIMARY KEY(kind, ref_id, qid));
CREATE TABLE IF NOT EXISTS grade_locks(kind TEXT NOT NULL, ref_id TEXT NOT NULL, grader_id TEXT NOT NULL, name TEXT, updated INTEGER, PRIMARY KEY(kind, ref_id));
CREATE TABLE IF NOT EXISTS resub_allowed(essay_id TEXT PRIMARY KEY REFERENCES essays(id) ON DELETE CASCADE, allowed INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS essay_resubs(id TEXT PRIMARY KEY, sub_id TEXT REFERENCES essay_subs(id) ON DELETE CASCADE, round INTEGER NOT NULL, answers TEXT, submitted INTEGER, scores TEXT, comments TEXT, graded INTEGER DEFAULT 0, chosen INTEGER DEFAULT 0, created INTEGER, UNIQUE(sub_id, round));
CREATE TABLE IF NOT EXISTS peer_reviews(id TEXT PRIMARY KEY, essay_id TEXT REFERENCES essays(id) ON DELETE CASCADE, sub_id TEXT REFERENCES essay_subs(id) ON DELETE CASCADE, qid TEXT, reviewer_id TEXT REFERENCES users(id), author_id TEXT REFERENCES users(id), kind TEXT NOT NULL, code TEXT, body TEXT, status TEXT DEFAULT 'open', note TEXT, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS portfolios(id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, title TEXT, reflection TEXT, items TEXT, shared INTEGER DEFAULT 0, created INTEGER, updated INTEGER);
`);

const cache = new Map();
const st = sql => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
const fix = p => p.map(v => v === undefined ? null : v === true ? 1 : v === false ? 0 : v);
export const all = (sql, ...p) => st(sql).all(...fix(p));
export const one = (sql, ...p) => st(sql).get(...fix(p));
export const run = (sql, ...p) => st(sql).run(...fix(p));
export const uid = () => randomUUID();
export const now = () => Date.now();
/* --- Tối ưu truy vấn theo EXPLAIN QUERY PLAN (Mục E1): loại bỏ full table SCAN --- */
try {
  db.exec(`
    CREATE INDEX IF NOT EXISTS i_members_user ON members(user_id, status);
    CREATE INDEX IF NOT EXISTS i_audit_at ON audit(at DESC);
    CREATE INDEX IF NOT EXISTS i_users_role_status ON users(role, status);
    CREATE INDEX IF NOT EXISTS i_sessions_user ON sessions(user_id);
  `);
} catch { }
let txDepth = 0;
export function tx(fn) {
  if (txDepth > 0) {
    const sp = `sp_${txDepth++}`;
    db.exec(`SAVEPOINT ${sp}`);
    try { const r = fn(); db.exec(`RELEASE SAVEPOINT ${sp}`); txDepth--; return r; }
    catch (e) { db.exec(`ROLLBACK TO SAVEPOINT ${sp}`); db.exec(`RELEASE SAVEPOINT ${sp}`); txDepth--; throw e; }
  }
  txDepth = 1;
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); txDepth = 0; return r; }
  catch (e) { db.exec('ROLLBACK'); txDepth = 0; throw e; }
}
// --- Màu trạng thái câu (Phần B): cột seen lưu id các câu học sinh đã xem (giữ sau tải lại/đổi máy) ---
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='seen'").get()) db.exec("ALTER TABLE attempts ADD COLUMN seen TEXT DEFAULT '[]'");
/* --- Đề hôm nay (phần 2): cờ đảo câu của bộ đề (bộ đề hôm nay đảo, đề luyện tập không đảo; mặc định 0 nên dữ liệu cũ giữ nguyên hành vi) --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('sets') WHERE name='shuffle'").get()) db.exec("ALTER TABLE sets ADD COLUMN shuffle INTEGER DEFAULT 0");
/* --- Công thức (phần 3): đã xin 2 phút tải ảnh sau khi hết giờ (1 lần/bài). --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='photo_grace'").get()) db.exec("ALTER TABLE attempts ADD COLUMN photo_grace INTEGER DEFAULT 0");
/* --- Lỗi khẩn 30/12 (khan-lamde): mốc lần đầu tải được đề (loaded_at, để
 * cộng lại giờ đã mất vì đề tải lỗi, tối đa 5 phút) + bảng ghi lỗi làm bài
 * do học sinh báo / máy chủ tự ghi (không ghi mật khẩu hay nội dung bài). --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='loaded_at'").get()) db.exec("ALTER TABLE attempts ADD COLUMN loaded_at INTEGER");
db.exec(`CREATE TABLE IF NOT EXISTS take_errors(id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, contest_id TEXT, set_id TEXT, code TEXT, qpos INTEGER, kind TEXT, message TEXT, ua TEXT, app TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS i_te_att ON take_errors(attempt_id);
CREATE INDEX IF NOT EXISTS i_te_con ON take_errors(contest_id, at);`);
// --- Chấm hàng loạt P1 (30/12): hướng dẫn chấm đã sửa theo từng ý —
// giáo viên sửa một lần, dùng cho cả lớp (server/guide-points.mjs).
db.exec(`CREATE TABLE IF NOT EXISTS guide_points(kind TEXT, target_id TEXT, question_id TEXT, points TEXT, updated INTEGER, by_id TEXT, PRIMARY KEY(kind,target_id,question_id));`);
// --- Lịch thi (server/schedule.mjs): bảng mới + migration, giữ dữ liệu cũ ---
db.exec(`CREATE TABLE IF NOT EXISTS sched_sessions(id TEXT PRIMARY KEY, class_id TEXT REFERENCES classes(id) ON DELETE CASCADE, title TEXT NOT NULL, subject_id TEXT REFERENCES subjects(id), start_at INTEGER NOT NULL, duration_min INTEGER NOT NULL DEFAULT 60, room TEXT DEFAULT '', notes TEXT DEFAULT '', items TEXT DEFAULT '', remind TEXT NOT NULL DEFAULT '["1d","1h"]', created_by TEXT REFERENCES users(id), version INTEGER NOT NULL DEFAULT 1, cancelled INTEGER DEFAULT 0, created INTEGER, updated INTEGER);
CREATE INDEX IF NOT EXISTS i_sched_class ON sched_sessions(class_id, start_at);
CREATE TABLE IF NOT EXISTS sched_state(key TEXT PRIMARY KEY, ver TEXT, notified_open INTEGER DEFAULT 0);
/* --- Chấm hàng loạt P2 (30/12): lưu kết quả chấm thử 5 bài của giáo viên
 *  để so độ lệch với máy (bulkTrialSubmit). --- */
CREATE TABLE IF NOT EXISTS bulk_trials(id TEXT PRIMARY KEY, kind TEXT, target_id TEXT, qid TEXT, grader_id TEXT, ref_id TEXT, machine_cents INTEGER, teacher_cents INTEGER, at INTEGER);
CREATE INDEX IF NOT EXISTS i_bt_grader ON bulk_trials(grader_id, qid, at);
-- Web Push (server/push.mjs): đăng ký thiết bị nhận nhắc lịch thi --
CREATE TABLE IF NOT EXISTS push_subs(id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, device TEXT DEFAULT '', created INTEGER, UNIQUE(user_id, endpoint));
CREATE INDEX IF NOT EXISTS i_push_user ON push_subs(user_id);`);
// Migration: cột remind cho contests (mốc nhắc JSON, mặc định ["1d","1h"]).
if (!db.prepare("SELECT 1 FROM pragma_table_info('contests') WHERE name='remind'").get()) db.exec("ALTER TABLE contests ADD COLUMN remind TEXT");

if (!one('SELECT 1 FROM subjects'))
  for (const n of ['Toán', 'Ngữ văn', 'Tiếng Anh', 'Vật lí', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lí', 'Tin học', 'Công nghệ', 'Giáo dục kinh tế và pháp luật'])
    run('INSERT INTO subjects(id,name,system) VALUES(?,?,1)', uid(), n);
// --- Ngày sinh trong danh sách lớp (phần 1): lưu ngày sinh (YYYY-MM-DD) của
// học sinh để đổi tên đăng nhập sau này. Tài khoản cũ chưa có ngày sinh thì
// để NULL — giáo viên bổ sung sau ở danh sách lớp. Sao lưu trước khi thêm
// cột: node scripts/backup.mjs --force. ---
if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='dob'").get()) db.exec("ALTER TABLE users ADD COLUMN dob TEXT");
/* --- Lớp học (phần a): màu (0–7, NULL = tự chọn theo khối/tên) + biểu
   tượng của lớp + bảng ghim lớp hay dùng. Sao lưu trước khi thêm cột:
   node scripts/backup.mjs --force. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('classes') WHERE name='color'").get()) db.exec("ALTER TABLE classes ADD COLUMN color INTEGER");
if (!db.prepare("SELECT 1 FROM pragma_table_info('classes') WHERE name='icon'").get()) db.exec("ALTER TABLE classes ADD COLUMN icon TEXT");
db.exec(`CREATE TABLE IF NOT EXISTS class_pins(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE, created INTEGER, PRIMARY KEY(user_id, class_id))`);
/* --- Điều chỉnh khối lớp (tính năng 1, 28/12): năm học của lớp (dạng
   "2026–2027", NULL = suy ra từ ngày tạo như trước) + sổ ghi các lần lên
   lớp cuối năm để hoàn tác trong 7 ngày (data JSON: lớp cũ/mới, học sinh
   đã chuyển/ở lại, bài đã sao liên kết). Sao lưu trước khi thêm cột:
   node scripts/backup.mjs --force. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('classes') WHERE name='school_year'").get()) db.exec("ALTER TABLE classes ADD COLUMN school_year TEXT");
db.exec(`CREATE TABLE IF NOT EXISTS class_promotions(id TEXT PRIMARY KEY, by_id TEXT REFERENCES users(id), created INTEGER, data TEXT NOT NULL, undone INTEGER DEFAULT 0, undone_at INTEGER)`);
/* --- Chấm hàng loạt (phần 3, 30/12): đợt chấm + nhật ký. Sao lưu trước khi
 *  thêm bảng: node scripts/backup.mjs --force. grade_batches: một đợt duyệt
 *  (status draft → approved → published, hoặc undone khi hoàn tác).
 *  grade_batch_items: từng (bài, câu) trong đợt — điểm máy, điểm cuối, điểm
 *  trước đợt (để hoàn tác trả đúng) + nhận xét trước đợt. grade_audit: nhật
 *  ký ai/lúc nào/điểm máy/điểm cuối/lý do cho mọi bước của đợt. --- */
db.exec(`CREATE TABLE IF NOT EXISTS grade_batches(id TEXT PRIMARY KEY, kind TEXT, assignment_id TEXT, class_id TEXT, grader_id TEXT, status TEXT, created INTEGER, updated INTEGER, item_count INTEGER, note TEXT)`);
db.exec(`CREATE TABLE IF NOT EXISTS grade_batch_items(batch_id TEXT, kind TEXT, ref_id TEXT, qid TEXT, machine_cents INTEGER, final_cents INTEGER, prev_cents INTEGER, prev_comment TEXT, status TEXT, PRIMARY KEY(batch_id,kind,ref_id,qid))`);
db.exec(`CREATE TABLE IF NOT EXISTS grade_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id TEXT, kind TEXT, ref_id TEXT, qid TEXT, grader_id TEXT, action TEXT, machine_cents INTEGER, final_cents INTEGER, reason TEXT, at INTEGER)`);
/* --- Song ngữ (phần a): ngôn ngữ giao diện theo tài khoản ('vi' mặc định),
 *  để máy khác cũng đúng. Tài khoản cũ chưa có thì mặc định 'vi'.
 *  Sao lưu trước khi thêm cột: node scripts/backup.mjs --force. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='lang'").get()) db.exec("ALTER TABLE users ADD COLUMN lang TEXT DEFAULT 'vi'");
/* --- Phòng chấm (phần B, 28/12): công bố điểm theo từng bài nộp (thay vì chỉ
 *  cả bài tự luận). Bài chưa công bố theo từng em thì học sinh vẫn chưa thấy
 *  điểm dù giáo viên đã duyệt. Mặc định 0 = hành vi cũ. Sao lưu trước khi
 *  thêm cột: node scripts/backup.mjs --force. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('essay_subs') WHERE name='published'").get()) db.exec("ALTER TABLE essay_subs ADD COLUMN published INTEGER DEFAULT 0");
/* --- Phòng chấm (phần B, 28/12): bài thi — nhận xét từng câu tự luận của giáo
 *  viên (JSON theo qid) + cờ đã công bố qua phòng chấm. Nhận xét chỉ hiện với
 *  học sinh khi bài đã công bố (attempts.published=1) và kỳ thi đã mở xem điểm
 *  (revealed). Mặc định '{}'/0 = hành vi cũ. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='comments'").get()) db.exec("ALTER TABLE attempts ADD COLUMN comments TEXT DEFAULT '{}'");
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='published'").get()) db.exec("ALTER TABLE attempts ADD COLUMN published INTEGER DEFAULT 0");
/* --- Phòng chấm (phần B, 28/12): bài thi do phòng chấm duyệt (room_graded=1)
 *  thì điểm tổng cũng chưa hiện với học sinh cho tới khi công bố (published=1).
 *  Bài chấm bằng đường cũ (gradeEssay) không đặt cờ này nên giữ nguyên hành vi
 *  cũ. Mặc định 0. --- */
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='room_graded'").get()) db.exec("ALTER TABLE attempts ADD COLUMN room_graded INTEGER DEFAULT 0");
/* --- Chờ chấm C (28/12): trạng thái chấm duy nhất + thời gian làm theo phiên.
 *  attempts.grade_state: 'pending' | 'review' | 'graded' | 'published' —
 *  bản sao đệm của quy tắc gradeStateOf() (server/api.mjs), backfill từ dữ
 *  liệu hiện có, cập nhật ở mọi đường ghi điểm (gradeEssay, saveRubricScore,
 *  approveGrade, ...). Mọi chỗ đọc trạng thái vẫn gọi gradeStateOf() (tính
 *  trực tiếp từ manual + grade_drafts) để không lệch; cột này chỉ để tra
 *  nhanh + "Đã chấm hôm nay". attempts.graded_at/graded_by: mốc duyệt xong
 *  (khi đủ điểm, chưa công bố). essay_subs.grade_state: cùng 4 trạng thái.
 *  attempt_sessions: một dòng mỗi phiên làm bài (xem server/attempt-time.mjs).
 *  events.session_id: phiên của lần rời trang (nullable — sự kiện cũ để NULL).
 *  Backfill (chỉ chạy cho bài chưa có phiên nào; chạy lại vẫn an toàn):
 *   - chưa từng mở lại → 1 phiên [started, submitted] (lý do = reason của
 *     bài; chưa nộp mà đã quá hạn → đóng tại deadline, lý do 'timeout';
 *     còn mở → phiên đang mở).
 *   - đã mở lại → phiên cuối [reopens.at mới nhất, submitted/deadline/mở]
 *     dựng được; các phiên trước ghi 1 phiên started=NULL ("Không đủ dữ
 *     liệu", đóng góp 0 vào tổng — không đoán giờ nộp lần trước đã mất).
 *   - away_ms/leaves: cộng events.dur theo attempt_id cho phiên duy nhất;
 *     bài nhiều phiên thì gán hết vào phiên cuối (ghi chú trong báo cáo).
 *  Không sửa giờ gốc, không động vào manual/score. --- */
db.exec(`CREATE TABLE IF NOT EXISTS attempt_sessions(id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, started INTEGER, ended INTEGER, end_reason TEXT, away_ms INTEGER DEFAULT 0, leaves INTEGER DEFAULT 0, created INTEGER);
CREATE INDEX IF NOT EXISTS i_asess_att ON attempt_sessions(attempt_id, started);`);
if (!db.prepare("SELECT 1 FROM pragma_table_info('events') WHERE name='session_id'").get()) db.exec("ALTER TABLE events ADD COLUMN session_id TEXT");
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='grade_state'").get()) db.exec("ALTER TABLE attempts ADD COLUMN grade_state TEXT");
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='graded_at'").get()) db.exec("ALTER TABLE attempts ADD COLUMN graded_at INTEGER");
if (!db.prepare("SELECT 1 FROM pragma_table_info('attempts') WHERE name='graded_by'").get()) db.exec("ALTER TABLE attempts ADD COLUMN graded_by TEXT");
if (!db.prepare("SELECT 1 FROM pragma_table_info('essay_subs') WHERE name='grade_state'").get()) db.exec("ALTER TABLE essay_subs ADD COLUMN grade_state TEXT");
{
  const noSess = all(`SELECT a.* FROM attempts a WHERE NOT EXISTS (SELECT 1 FROM attempt_sessions s WHERE s.attempt_id=a.id)`);
  // Bảng reopens do server/notify.mjs tạo khi import — lúc db.mjs chạy lần
  // đầu (DB mới) bảng chưa có: kiểm tra tồn tại trước khi đọc.
  const hasReopens = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reopens'");
  for (const a of noSess) {
    const reopens = hasReopens ? all('SELECT * FROM reopens WHERE attempt_id=? ORDER BY at', a.id) : [];
    const away = one("SELECT count(*) n, coalesce(sum(dur),0) ms FROM events WHERE attempt_id=? AND type='leave'", a.id) || { n: 0, ms: 0 };
    const closeOf = (start, submitted, deadline) => {
      if (submitted) return [submitted, a.reason || 'submit'];
      if (deadline && now() > deadline) return [deadline, 'timeout'];
      return [null, null];
    };
    let lastId = null;
    if (reopens.length) {
      // Phiên trước khi mở lại: giờ nộp lần trước đã mất → "Không đủ dữ liệu".
      run('INSERT INTO attempt_sessions(id,attempt_id,started,ended,end_reason,away_ms,leaves,created) VALUES(?,?,NULL,NULL,?,0,0,?)', uid(), a.id, 'unknown', now());
      const [end, reason] = closeOf(reopens[reopens.length - 1].at, a.submitted, a.deadline);
      lastId = uid();
      run('INSERT INTO attempt_sessions(id,attempt_id,started,ended,end_reason,away_ms,leaves,created) VALUES(?,?,?,?,?,?,?,?)', lastId, a.id, reopens[reopens.length - 1].at, end, reason, away.ms, away.n, now());
    } else {
      const [end, reason] = closeOf(a.started, a.submitted, a.deadline);
      lastId = uid();
      run('INSERT INTO attempt_sessions(id,attempt_id,started,ended,end_reason,away_ms,leaves,created) VALUES(?,?,?,?,?,?,?,?)', lastId, a.id, a.started, end, reason, away.ms, away.n, now());
    }
    void lastId;
  }
  // Backfill grade_state từ dữ liệu hiện có (KHÔNG động vào manual/score):
  // pending nếu chưa có điểm tay nào; review nếu đã có ≥1 điểm tay nhưng còn
  // câu chưa có điểm và có nháp; graded nếu đủ điểm; published nếu đã công bố.
  // (Tính thô từ manual + grade_drafts; gradeStateOf() ở api.mjs là nguồn
  //  đúng khi đọc — cột này chỉ là bản sao đệm.)
  for (const a of all('SELECT a.*, s.content FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.submitted IS NOT NULL AND a.grade_state IS NULL')) {
    try {
      const content = JSON.parse(a.content || '[]'), saved = JSON.parse(a.saved || '{}'), manual = JSON.parse(a.manual || '{}');
      const drafts = new Set(all('SELECT qid FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'attempt', a.id).map(r => r.qid));
      let total = 0, done = 0, hasDraft = false, missing = 0;
      for (const q of content) {
        if (q.type !== 'essay') continue;
        const v = saved[q.id];
        if (!(typeof v === 'string' ? v.trim() : v !== null && v !== undefined && v !== '')) continue; // bỏ trống: 0 điểm, không chờ
        total++;
        if (typeof manual[q.id] === 'number') done++;
        else if (drafts.has(q.id)) { done++; hasDraft = true; }
        else missing++;
      }
      const st = a.published ? 'published' : missing ? 'pending' : hasDraft ? 'review' : 'graded';
      run('UPDATE attempts SET grade_state=? WHERE id=?', st, a.id);
    } catch { /* bài cũ lỗi dữ liệu thì để NULL, lần ghi điểm sau sẽ cập nhật */ }
  }
  for (const s of all("SELECT * FROM essay_subs WHERE submitted IS NOT NULL AND grade_state IS NULL")) {
    try {
      const e = one('SELECT questions FROM essays WHERE id=?', s.essay_id);
      const qs = JSON.parse(e?.questions || '[]');
      const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id);
      const cur = rounds.length ? rounds[rounds.length - 1] : s;
      const scores = JSON.parse(cur.scores || '{}');
      const drafts = new Set(all('SELECT qid FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'essay', s.id).map(r => r.qid));
      let missing = 0, hasDraft = false;
      for (const q of qs) {
        const v = scores[q.id];
        if (v !== undefined && v !== null && v !== '') continue;
        if (drafts.has(q.id)) hasDraft = true; else missing++;
      }
      const st = s.published ? 'published' : missing ? 'pending' : hasDraft ? 'review' : 'graded';
      run('UPDATE essay_subs SET grade_state=? WHERE id=?', st, s.id);
    } catch { /* để NULL, lần ghi điểm sau cập nhật */ }
  }
}
