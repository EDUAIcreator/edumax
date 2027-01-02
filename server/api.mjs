import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { all, one, run, uid, now, tx, FILES, ROOT } from './db.mjs';
import { E, hash, check, code, tempPass, makeUser, nameOk, limit, log, validFullName, foldName } from './auth.mjs';
import { avatarDescriptor } from './avatar.mjs'; /* --- Lớp học (a): chỉ avatarDescriptor, chưa triển khai toàn bộ Ảnh đại diện --- */
import { grade, examProblems, problems, split, branches, activeQs, answered, percent, normQuestions, normGroups } from './grading.mjs';
import { suggestEssay, validPoints, scoreRubricPartial } from './grade-room.mjs'; /* --- Phòng chấm (phần B, 28/12): gợi ý máy + kiểm tra điểm nháp --- */
import { getGuidePoints as loadGuidePoints, saveGuidePoints as storeGuidePoints, canGuide } from './guide-points.mjs'; /* --- Chấm hàng loạt P1 (30/12): hướng dẫn chấm sửa theo từng ý --- */
import { workMs, workMsMap, workIncomplete, formatWork, ensureSession, closeSession, openSessionOf, sessionsOf, deadlineBase } from './attempt-time.mjs'; /* --- Chờ chấm C (phần B, 28/12): thời gian làm theo phiên --- */
/* --- Chấm hàng loạt (phần 3, 30/12): lưu/công bố/hoàn tác đợt chấm. --- */
import { undoBulkBatch, publishBulkBatch, listBulkBatches, batchDetail, changePublishedPoints, createBulkBatch, addBulkItems, finalizeBulkBatch } from './grade-batches.mjs';
/* --- Chấm hàng loạt (phần 3, 30/12): chỉ giữ lượt tính điểm trong Chờ chấm
 *  (scoringAttemptOf do P2 sở hữu trong server/bulk-grade.mjs — import chung ở dưới). --- */
import { gradeStateOfAttempt, gradeStateOfEssay, refreshGradeStateAttempt, refreshGradeStateEssay } from './grade-state.mjs'; /* --- Chờ chấm C (28/12): một quy tắc trạng thái chấm duy nhất (xem server/grade-state.mjs) --- */
/* --- Chấm hàng loạt P2 (30/12): gợi ý + phân nhóm + lượt tính điểm; hàm
 *  đợt chấm của P3 (file thật server/grade-batches.mjs). --- */
import { scoringAttemptOf, classifyItem, groupBulkItems, summarizeBulk, pickTrial } from './bulk-grade.mjs';
import { readDocx, parseQuestions, textLines, unzip } from './docx.mjs';
import { examToDocx, simpleDocx } from './word.mjs'; // công thức (phần 2): xuất đề ra Word; simpleDocx: bảng đáp án + phiếu trả lời (Trộn đề)
import { scanText } from './formula.mjs';
import { streakSummary, recordMistakeReview, isDay, celebrationInfo, streakPageData, sanitizeStreakPrefs, sanitizePace, sweepStreakReminders, recordActivity, vnDay } from './streak.mjs';
/* --- Chuỗi học tập (mục 3): Nhiệm vụ mỗi ngày (server/tasks.mjs). --- */
import { tasksFor, swapTask } from './tasks.mjs';
import { treeFor, listTrees, saveTopic, deleteTopic, saveReq, deleteReq, setPrereq, delPrereq, rowsToRecords, importRecords, parseCsv as parseKCsv, linkItems, unlinkItems, linksFor, examsForReq, studentMap, skipTask, classMastery } from './knowledge.mjs';
import { migrateActivity, recordPing, pruneActivity, presenceMap, classAttendance, studentDetail, nudgeStudents, teacherAttention, myActivity, everLoggedIn } from './activity.mjs';
migrateActivity(); // tạo bảng activity_* + mốc "bắt đầu ghi nhận từ ..." (sao lưu trước: scripts/backup.mjs --force)
import { runBackup, listBackups, maybeDailyBackup } from './backup.mjs';
import { notify, notifyAdmins, notifyMembers, ensureDeadlineNotices } from './notify.mjs';
import { noticesQuery, noticeDetail, noticeState, noticeQuickApprove, noticeCampaignPreview, noticeCampaignSend, noticeCampaignList, noticeCampaignEdit, noticeCampaignRecall, noticeCampaignRemindUnread, noticePrefsGet, noticePrefsSave, sweepExamTermReminders } from './notices-hub.mjs';
// --- Giao cho nhiều lớp (Phần A) ---
import { migrateMultiClass, classRowsOf, classState, studentState, studentCloseCap, studentEffTimes, validateClassIds, distinctStudents, parseClassTimes, allClosed, classContestStats, globalState, effOpen, effClose, bestFor, classVersion, bumpClassVersion, bumpClassVersions } from './multiclass.mjs';
import { listTerms, saveTerm, cloneTerm, deleteTerm, termStudents, toggleTermStudent, listTermSessions, saveTermSession, saveClassSessionsBatch, deleteTermSession, importTermSessions, exportTermSessionsXlsx, previewSbd, generateSbd, importSbd, previewSbdV2, applySbdV2, listSbdVersions, restoreSbdVersion, toggleSbdPin, exportSbdXlsx, studentExamOverview, examReadinessSummary, studentExamPreviewForTeacher, listCatalogRooms, saveCatalogRoom, deleteCatalogRoom, applyRoomTemplate, auditRooms4x5x2, upgradeDraftRooms4x6x2, listTermRooms, saveTermRoom, deleteTermRoom, autoAssignRooms, moveStudentRoom, setSupportStudent, setSeatingMode, getSeating, autoArrangeSeats, assignVariantsOnly, restoreSeatingSnapshot, swapSeats, toggleSeatLock, exportTermRoomsXlsx, prePublishCheck, publishExamTerm, notifyTermChange, myProctorRooms, proctorRoomSeating, markExamAttendance } from './exam-ops.mjs';
import { listSessions, sessionDetail, upcomingFor, saveSession, cancelSession, setContestRemind, rowsToSessions, importSessions, icsFor, readCounts, lazySweep, parsePaste, parseCsv, DEFAULT_REMIND } from './schedule.mjs';
import { vapidConfigured, vapidPublicKeyRaw, savePushSub, pushStatusFor } from './push.mjs';
/* --- Đấu trường (phần 1): Luyện với cá heo — bảng arena_* riêng, điểm đấu
 * tách riêng điểm học tập; nguồn câu tái dùng mẫu lọc của Đề hôm nay
 * (candidates) nhưng không dùng lại mục Đề hôm nay. --- */
import { arenaHome, arenaTopics, arenaRooms, arenaBotStart, arenaBotAnswer, arenaBotState, arenaBotLeave, arenaResult, arenaBoard } from './arena.mjs';
import { arenaTheoryList, arenaTheorySave, arenaTheoryDelete, arenaTheoryImportExam, arenaClassCreate, arenaClassJoin, arenaClassControl, arenaClassAnswer, arenaClassState, arenaClassList } from './arena-theory.mjs';
import { newsList, newsGet, newsSave, newsDelete, newsRestore, newsMarkRead, newsReadStatus, newsReact, newsCommentAdd, newsCommentModerate, eventList, eventSave, eventDelete, eventJoin, eventParticipants, eventExportXlsx, todayHubSummary } from './today-hub.mjs';
import { peachCreate, peachList, peachState, peachPick, peachControl, peachExportXlsx } from './peach-tree.mjs';
import { minigamePresets, minigameCreate, minigameList, minigameGet, minigameSubmit, minigameToggle } from './minigames.mjs';
import { a108Catalog, a108AdminToggle, a108YccdList, a108YccdImport, a108SetList, a108SetSave, a108ReportQuestion, a108Create, a108Join, a108Control, a108Answer, a108State, a108ExportXlsx } from './arena-108.mjs';
import { unifiedContestProgress, classClone, classRotateCode, classStudentMetaList, classStudentMetaSave, classStudentBulkAction, classStudentProfile, classAssignmentsMatrix, studentMyClassHub } from './class-hub.mjs';
import {
  classGradebookGet, classGradeColSave, classGradeColDelete, classGradeCellsSave, classGradePublish, classGradebookXlsx,
  classAttDayGet, classAttMark, classAttMonthly, classAttMonthlyXlsx, classLeaveSubmit, classLeaveReview, studentMyAttAndLeaves,
  classResourcesList, classResourceSave, classResourceReorder, classResourceDelete, classResourceCommentAdd, classResourceCommentHide,
  classNoticesList, classNoticeSave, classNoticeDelete, classNoticeMarkRead,
  classScheduleList, classScheduleSave, classScheduleDelete
} from './class-hub-dot2.mjs';
import {
  classTeamsAutoAssign, classSeatingGet, classSeatingSave,
  classPollList, classPollCreate, classPollVote, classPollClose,
  classKudosList, classKudosAdd, classChallengeList, classChallengeSave, classChallengeDelete,
  classAnalyticsGet, classCoTeachersList, classCoTeacherSave, classCoTeacherRemove
} from './class-hub-dot3.mjs';
import {
  examActiveContestsCheck, myExamReports, resolveExamReport,
  usersQuery, userProfileDrawer, suggestUsername, usersBulkAction, auditLogList,
  usersImportPreview, usersImportCommit, userQuickUpdate
} from './users-hub.mjs';
import {
  permCatalog, teacherPermsList, saveTeacherPerms, previewTeacherPerms,
  usersCleanupScan, usersFixNameCase, usersMergeAccounts, usersUndoMerge
} from './rbac-hub.mjs';
import { examSbdExportPrecheck, examSbdExportGenerate } from './exam-sbd-export.mjs';
import { saveBuffer } from './files.mjs';
/* --- Xóa người dùng (tính năng 5, 28/12): Thùng rác 30 ngày, khôi phục,
 *  xóa vĩnh viễn, bàn giao, chặn xóa khi đang thi. --- */
import { deleteUsersCore, restoreUserCore, purgeUserCore, sweepTrashUsers, listTrash, userSummary, openAttemptInClass } from './trash-users.mjs';
/* --- Điều chỉnh khối lớp (tính năng 1, 28/12): đổi khối/năm học nhiều
 *  lớp, lên lớp cuối năm + hoàn tác 7 ngày. --- */
import { bulkUpdateClasses, promotePreview, promoteClasses, listPromotions, undoPromotion, validSchoolYear, nameGradeWarn } from './khoilop.mjs';
/* --- Xuất file (.xlsx): tạo file Excel thật từ cùng dữ liệu xuất CSV.
 * Dùng chung bộ tạo với trình duyệt (public/js/xlsx.js, Chloe gửi 27/12). --- */
import { xlsx, xlsxSheets, sheetNames } from '../public/js/xlsx.js';
import { isClassTeacher, projectOf, groupOf, projectTeacher, canGroup, requireGroup, myGroup, groupMembers, logContrib, saveNote, isMuted, canPost, qaAuthor, qaThreadOf, canQa, qaAnswerView, regroupLock, regroupInfo, createSnapshot, listSnapshots, restoreSnapshot, sweepCollabSnapshots } from './collab.mjs';
/* --- Tên đăng nhập hàng loạt (quy tắc mới): họ tên + ngày sinh --- */
import { parseDob, dobText, baseFromName, allocateUsername, dobForms, slugName, nameKey, migrateRenames, computeRenameAll, isUsernameTaken, isAliasActive, ALIAS_MS, dobFromStored } from './username.mjs';

migrateMultiClass(); // chuyển class_id cũ sang contest_classes (sao lưu trước nếu có dữ liệu cũ)
// --- Làm đề (Phần 1): cấu hình kỳ thi (mẫu, lượt, định hướng, công bố riêng) ---
import { migrateExamConfig, normalizeConfig, configOf, saveConfig, computeMinSubmitMs, branchFor, finalScore, configProblems, scaleWordsSrv, branchCounts, partOf, PART_LABELS, revealAllowed as cfgReveal, DEFAULT_CONFIG, typePartOf, typePartGroups, TYPE_PART_LABELS, shuffleAttemptOrder, mentionedLetters } from './exam-config.mjs';
import { migrateExamSets, saveExamSet, listExamSets, deleteExamSet, setDetail } from './exam-sets.mjs'; // --- Làm đề (Phần 6): bộ đề ---
/* --- Trộn đề (Tính năng 2, 28/12): nhiều mã đề từ một đề gốc --- */
import { migrateExamVariants, generateVariants, listVariants, deleteVariants, variantRow, variantSetsOf, assignedVariantCode, assignedSetId, assignmentsForContest, applyOrd, keyLines } from './exam-variants.mjs';
migrateExamConfig(); // tạo contest_config/exam_templates + cột attempts.config (sao lưu trước nếu có thay đổi)
/* --- Quy định "Nộp bài mới được thoát" & "Thời gian tối thiểu mới được nộp" --- */
for (const [col, def] of [
  ['min_submit_at', 'INTEGER'],
  ['allow_early', 'INTEGER DEFAULT 0'],
  ['allow_exit', 'INTEGER DEFAULT 0'],
  ['help_reason', "TEXT DEFAULT ''"],
  ['help_at', 'INTEGER'],
]) {
  if (!one("SELECT 1 FROM pragma_table_info('attempts') WHERE name=?", col)) run(`ALTER TABLE attempts ADD COLUMN ${col} ${def}`);
}
run(`CREATE TABLE IF NOT EXISTS attempt_actions(
  id TEXT PRIMARY KEY,
  attempt_id TEXT,
  contest_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  teacher_name TEXT DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  at INTEGER NOT NULL
)`);
import { dailyToday, dailySetRowById, studentGrades, poolAdd, poolRemove, previewSet, swapDaily, dailyStatus, getExamDate, setExamDate, getSetting, setSetting, dailyRevealAfter21, revealAllowed, revealAt, DAILY_MIN, todayData, practiceSetForReq, DAILY_PRACTICE_MIN, rankData, rankOptOut, bustRankCache, teacherToday, poolList, dailyCandidates } from './daily.mjs'; // --- Trang Hôm nay (phần 3): todayData, practiceSetForReq --- // --- Bảng Chăm học (phần 4): rankData, rankOptOut, bustRankCache --- // --- Trang Hôm nay (phần 5): teacherToday, poolList, dailyCandidates ---
migrateExamSets(); // tạo exam_sets (bảng mới rỗng, không di chuyển dữ liệu cũ)
migrateExamVariants(); // tạo exam_variants + cột sets.variant_code/variant_ord (Trộn đề)

export const API = {};
const def = (name, roles, fn, open = false) => API[name] = { roles, fn, open };
const T = 'ta', S = 's', ANY = 'sta';
const DAY = 864e5, GRACE = 5000;
const str = (v, max = 200, label) => { const s = String(v ?? '').normalize('NFC').trim(); if (!s && label) throw new E(`Vui lòng nhập ${label}.`); if (s.length > max) throw new E(`${label || 'Nội dung'} quá dài (tối đa ${max} ký tự).`); return s; };
const int = (v, a, b, label) => { const n = Number(v); if (!Number.isInteger(n) || n < a || n > b) throw new E(`${label} phải từ ${a} đến ${b}.`); return n; };
const J = s => JSON.parse(s || 'null');
const deny = () => { throw new E('Không tìm thấy nội dung hoặc bạn không có quyền xem.', 404); };
const adm = u => u.role === 'admin';
const own = (u, table, id, col = 'owner') => { const r = one(`SELECT * FROM ${table} WHERE id=?`, id); if (!r || (r[col] !== u.id && !adm(u))) deny(); return r; };
export const vnDate = (t = now()) => new Date(t + 7 * 36e5).toISOString().slice(0, 10);
const vnStart = () => Date.parse(vnDate() + 'T00:00:00+07:00');
const uniq = (n, table) => { let c; do c = code(n); while (one(`SELECT 1 FROM ${table} WHERE code=?`, c)); return c; };
const subj = id => { if (!id || !one('SELECT 1 FROM subjects WHERE id=?', id)) throw new E('Vui lòng chọn môn học.'); return id; };
const grd = v => int(v, 1, 12, 'Khối lớp');

/* ---------- Tài khoản ---------- */
export const pub = u => u && { id: u.id, username: u.username, name: u.name, role: u.role, status: u.status, must: !!u.must_change, lang: u.lang || 'vi', prefs: J(u.prefs) || {}, created: u.created, login_at: u.login_at };
/* --- Song ngữ (phần a): đổi ngôn ngữ giao diện, lưu theo tài khoản (cột
 *  users.lang) để máy khác cũng đúng. Chỉ nhận 'vi' hoặc 'en'. --- */
def('setLang', ANY, (u, d) => { const l = String(d.lang || '').toLowerCase(); if (l !== 'vi' && l !== 'en') throw new E('Ngôn ngữ không hợp lệ.'); run('UPDATE users SET lang=? WHERE id=?', l, u.id); return { lang: l }; }, true);
def('me', ANY, u => ({ ...pub(u), dob: u.dob || null, devices: one('SELECT count(*) n FROM sessions WHERE user_id=? AND expires>?', u.id, now()).n, avatar: avatarDescriptor(u, u) }), true);
def('setPrefs', ANY, (u, d) => { const p = J(u.prefs) || {};
  /* --- Chuỗi học tập (phần 4): màu thẻ + phụ kiện chỉ được chọn cái đã mở
     khóa (máy chủ kiểm tra theo chuỗi dài nhất); chưa mở thì giữ lựa chọn cũ. --- */
  let card = p.streakCard ?? null, acc = p.streakAcc ?? null;
  if (d.streakCard !== undefined || d.streakAcc !== undefined) {
    const clean = sanitizeStreakPrefs({ card: d.streakCard, acc: d.streakAcc }, streakSummary(u.id).longest);
    if ('card' in clean) card = clean.card;
    if ('acc' in clean) acc = clean.acc;
  }
  /* --- Chuỗi học tập (mục 2): nhịp tự chọn Nhẹ 1 / Vừa 2 / Bứt phá 3,
     giá trị lạ thì về mặc định Vừa (2). --- */
  const pace = d.streakPace === undefined ? sanitizePace(p.streakPace) : sanitizePace(d.streakPace);
  run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify({ ...p, dark: d.dark === undefined ? !!p.dark : !!d.dark, theme: d.theme === undefined ? (Number.isInteger(p.theme) ? p.theme : 0) : int(d.theme, 0, 6, 'Bảng màu'), gentle: d.gentle === undefined ? !!p.gentle : !!d.gentle /* --- Chờ chấm (phần A): chế độ "Dịu mắt" nền ấm --- */, hideStreak: d.hideStreak === undefined ? !!p.hideStreak : !!d.hideStreak, streakSound: d.streakSound === undefined ? !!p.streakSound : !!d.streakSound /* --- Chuỗi học tập (phần 3): âm thanh ăn mừng, mặc định tắt --- */, streakRemind: d.streakRemind === undefined ? (p.streakRemind !== false) : !!d.streakRemind, streakCard: card, streakAcc: acc, streakPace: pace }), u.id); }, true);
def('changePassword', ANY, (u, d) => {
  limit('cp' + u.id, 10, 6e5);
  if (!check(d.old || '', u.pass)) throw new E('Mật khẩu hiện tại không đúng.', 400, 'auth_wrong_current');
  if (String(d.pass || '').length < 10) throw new E('Mật khẩu mới cần từ 10 ký tự.', 400, 'auth_pass_short'); if (d.pass === d.old) throw new E('Mật khẩu mới phải khác mật khẩu cũ.', 400, 'auth_pass_same');
  run('UPDATE users SET pass=?,must_change=0 WHERE id=?', hash(d.pass), u.id); run('DELETE FROM sessions WHERE user_id=? AND token<>?', u.id, u.token);
}, true);
def('updateProfile', ANY, (u, d) => {
  limit('up' + u.id, 20, 6e5);
  const cleanName = str(d.name, 80, 'Họ và tên');
  if (cleanName.split(/\s+/).filter(Boolean).length < 2 || /\d/.test(cleanName)) throw new E('Họ tên cần ít nhất 2 từ và không chứa chữ số.', 400, 'auth_name_invalid');
  let nextDob = u.dob || null;
  if (d.dob !== undefined && String(d.dob).trim() !== '') {
    const p = parseDob(d.dob);
    if (p.error) throw new E(p.error, 400, 'auth_bad_dob');
    nextDob = p.dob ? dobIso(p.dob) : nextDob;
  }
  run('UPDATE users SET name=?,dob=? WHERE id=?', cleanName, nextDob, u.id);
  log(u, 'cập nhật thông tin cá nhân', u.id);
  return { name: cleanName, dob: nextDob };
});
export function register(d, ip) {
  limit('reg' + ip, 500, 36e5);
  if (String(d.pass || '').length < 10) throw new E('Mật khẩu cần từ 10 ký tự.', 400, 'auth_pass_short');
  /* --- Đăng ký trùng (đợt 1, lỗi 6, 28/12): họ tên ít nhất 2 từ, không
     chữ số — chặn ở máy chủ (client báo ngay ở trang đăng ký). --- */
  const nameErr = validFullName(d.name);
  if (nameErr) throw new E(nameErr, 400, 'auth_name_invalid');
  const cleanName = foldName(d.name);
  let c = null; if (String(d.code || '').trim()) { limit('code' + ip, 300, 6e5); c = one('SELECT * FROM classes WHERE code=? AND archived=0', String(d.code).trim().toUpperCase()); if (!c) throw new E('Mã lớp không đúng.', 400, 'auth_bad_code'); }
  /* --- Tự đăng ký (delta 22:11): học sinh nhập họ tên + ngày sinh, tên
     đăng nhập tạo tự động theo quy tắc (họ tên + ngày/tháng sinh) và lưu
     ngày sinh vào tài khoản. Nhập tên tay vẫn được (giữ tương thích). --- */
  const autoName = !String(d.username || '').trim();
  let dob = null, finalUsername = String(d.username || '').trim().toLowerCase();
  if (autoName) {
    const p = parseDob(d.dob);
    if (p.error) throw new E(p.error, 400, 'auth_bad_dob');
    if (!p.dob) throw new E('Thiếu ngày sinh — hãy nhập ngày sinh để tạo tên đăng nhập.', 400, 'auth_dob_required');
    dob = p.dob;
    if (!baseFromName(cleanName, dob)) throw new E('Thiếu họ tên', 400, 'auth_name_required');
  }
  let nid = null;
  tx(() => {
    /* --- Đăng ký trùng (đợt 1, lỗi 6): cùng họ tên + ngày sinh + lớp thì
       KHÔNG tạo tài khoản mới — chỉ báo chung, không tiết lộ tài khoản nào
       đã có (không trả tên đăng nhập hay chi tiết của tài khoản trùng).
       Kiểm tra TRONG transaction BEGIN IMMEDIATE nên hai yêu cầu giống hệt
       đến cùng lúc cũng chỉ tạo tối đa 1 tài khoản: yêu cầu sau chờ yêu cầu
       trước commit rồi mới đọc, thấy tài khoản vừa tạo và bị chặn. --- */
    if (autoName) {
      if (dupOf(cleanName, dobIso(dob), c?.id || null)) throw new E('Có thể em đã có tài khoản, hãy hỏi thầy cô.', 400, 'auth_already_registered');
      const a = allocateUsername({ base: baseFromName(cleanName, dob), dob, isTaken: isUsernameTaken });
      if (a.error) throw new E(a.error);
      finalUsername = a.username;
    }
    nid = makeUser({ username: finalUsername, name: cleanName, role: 'student', status: 'pending', pass: d.pass, dob: dob ? dobIso(dob) : null });
    if (c) run("INSERT INTO members VALUES(?,?,'pending',?)", c.id, nid, now());
  });
  notifyAdmins('pending', 'Tài khoản mới chờ duyệt', `${cleanName} (${finalUsername}) vừa đăng ký và đang chờ duyệt.`, nid);
  if (c) notify(c.teacher_id, 'pending', `Học sinh xin vào lớp ${c.name}`, `${cleanName} vừa gửi yêu cầu vào lớp. Mở tab Học sinh của lớp để duyệt.`, `join:${c.id}:${nid}`);
  return { username: finalUsername };
}
/* --- Đăng ký trùng (đợt 1, lỗi 6): tài khoản học sinh đã có (chưa xóa)
 *  trùng họ tên + ngày sinh + lớp với người đang đăng ký thì trả tài khoản
 *  đó, ngược lại null. So trùng bằng khóa chuẩn hóa (bỏ dấu, thường hết,
 *  gộp khoảng trắng) nên '  Nguyễn   Văn An ' trùng 'nguyen van an'.
 *  Lớp: chặn khi cùng lớp, hoặc khi một trong hai bên chưa rõ lớp (đăng ký
 *  không kèm mã lớp / tài khoản cũ chưa vào lớp nào) — người đó đã có tài
 *  khoản, hỏi thầy cô để được thêm vào lớp thay vì tạo tài khoản mới.
 *  Chỉ khi cả hai bên đều rõ lớp mà khác lớp thì mới cho tạo (hai em khác
 *  nhau trùng tên + trùng ngày sinh ở hai lớp). --- */
const dupOf = (name, dobIsoStr, classId) => {
  const key = nameKey(name);
  for (const x of all("SELECT id, name FROM users WHERE role='student' AND status<>'deleted' AND dob=?", dobIsoStr)) {
    if (nameKey(x.name) !== key) continue;
    const cl = all("SELECT class_id FROM members WHERE user_id=?", x.id).map(r => r.class_id);
    if (!classId || !cl.length || cl.includes(classId)) return x;
  }
  return null;
};
/* --- Đăng ký trùng (đợt 1, lỗi 6): danh sách tài khoản NGHI TRÙNG cho quản
 *  trị viên quyết — CHỈ LIỆT KÊ, không có nút xóa/sửa/gộp, không tự động
 *  làm gì với các tài khoản này. Tiêu chí:
 *  (A) 'same': cùng họ tên chuẩn hóa + cùng ngày sinh (ngày sinh phải có).
 *  (B) 'similar': cùng ngày sinh + chung ít nhất một lớp + cùng họ và cùng
 *      tên gọi (từ đầu và từ cuối sau khi bỏ dấu), chỉ khác chữ đệm —
 *      vd 'Nguyễn Văn An' với 'Nguyễn Minh An' cùng ngày sinh, cùng lớp.
 *  Nhóm (A) không liệt kê lại ở (B). Tài khoản thiếu ngày sinh không vào
 *  danh sách (không đủ căn cứ so trùng). --- */
def('listSuspectedDuplicates', 'a', () => {
  const students = all("SELECT id, username, name, status, dob, created FROM users WHERE role='student' AND status<>'deleted' AND dob IS NOT NULL AND dob<>'' ORDER BY dob, name");
  const withClasses = students.map(s => ({ ...s, key: nameKey(s.name), classes: all('SELECT c.id, c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=?', s.id) }));
  const pub = s => ({ id: s.id, username: s.username, name: s.name, status: s.status, dob: s.dob, classes: s.classes.map(c => c.name), created: s.created });
  const groups = [], sameIds = new Set();
  const byKeyDob = new Map();
  for (const s of withClasses) {
    const k = s.key + '|' + s.dob;
    if (!byKeyDob.has(k)) byKeyDob.set(k, []);
    byKeyDob.get(k).push(s);
  }
  for (const [k, ms] of byKeyDob) {
    if (ms.length < 2) continue;
    ms.forEach(s => sameIds.add(s.id));
    groups.push({ reason: 'same', dob: ms[0].dob, members: ms.map(pub) });
  }
  /* (B): gom theo ngày sinh + họ + tên gọi, rồi nối các cặp chung lớp. */
  const buckets = new Map();
  for (const s of withClasses) {
    const w = s.key.split(' ').filter(Boolean);
    if (w.length < 2) continue;
    const k = s.dob + '|' + w[0] + '|' + w[w.length - 1];
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(s);
  }
  for (const ms of buckets.values()) {
    const cands = ms.filter(s => !sameIds.has(s.id));
    if (cands.length < 2) continue;
    const parent = new Map(cands.map(s => [s.id, s.id]));
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
      const a = cands[i], b = cands[j];
      if (a.key === b.key) continue; // cùng khóa đầy đủ đã ở nhóm (A)
      const shared = a.classes.some(c => b.classes.some(d => d.id === c.id));
      if (shared) { const ra = find(a.id), rb = find(b.id); if (ra !== rb) parent.set(ra, rb); }
    }
    const parts = new Map();
    for (const s of cands) { const r = find(s.id); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(s); }
    for (const part of parts.values()) if (part.length >= 2) groups.push({ reason: 'similar', dob: part[0].dob, members: part.map(pub) });
  }
  groups.sort((a, b) => (a.dob < b.dob ? -1 : a.dob > b.dob ? 1 : a.members[0].name.localeCompare(b.members[0].name, 'vi')));
  return { groups };
});
/* --- Tự đăng ký (delta 22:11): xem trước tên đăng nhập tự tạo từ họ tên +
 * ngày sinh, để học sinh lưu lại trước khi đăng ký. Công khai, giới hạn
 * theo IP để không bị dò. --- */
export function registerPreview(d, ip) {
  limit('regprev' + ip, 100, 6e5);
  const nameErr = validFullName(d.name);
  if (nameErr) throw new E(nameErr, 400, 'auth_name_invalid');
  const p = parseDob(d.dob);
  if (p.error) throw new E(p.error, 400, 'auth_bad_dob');
  if (!p.dob) throw new E('Thiếu ngày sinh.', 400, 'auth_dob_required');
  const base = baseFromName(d.name, p.dob);
  if (!base) throw new E('Thiếu họ tên', 400, 'auth_name_required');
  const a = allocateUsername({ base, dob: p.dob, isTaken: isUsernameTaken });
  if (a.error) throw new E(a.error);
  return { username: a.username, notes: a.notes };
}
def('users', 'a', (u, d) => all("SELECT id,username,name,role,status,created FROM users WHERE status<>'deleted' ORDER BY status='pending' DESC, created DESC").map(x => ({ ...x, avatar: avatarDescriptor(u, x.id) })));
def('createUser', 'a', (u, d) => { if (!['student', 'teacher', 'admin'].includes(d.role)) throw new E('Vai trò không hợp lệ.'); let dob = null; /* --- Ngày sinh trong danh sách lớp (phần 1): tạo một tài khoản cũng lưu ngày sinh nếu có. --- */ if (d.dob !== undefined && d.dob !== null && String(d.dob).trim() !== '') { const p = parseDob(d.dob); if (p.error) throw new E(p.error); dob = dobIso(p.dob); } const p = tempPass(); makeUser({ username: d.username, name: d.name, role: d.role, pass: p, must: 1, dob }); log(u, 'tạo tài khoản', d.username); return { pass: p }; });
def('setUserStatus', 'a', (u, d) => { if (d.id === u.id) throw new E('Bạn không thể khóa chính mình.'); if (one("SELECT 1 FROM users WHERE id=? AND status='deleted'", d.id)) throw new E('Tài khoản đã ở trong Thùng rác — khôi phục trước rồi mới đổi trạng thái.', 400, 'trash_already'); if (!['active', 'locked'].includes(d.status)) throw new E('Trạng thái không hợp lệ.'); run('UPDATE users SET status=? WHERE id=?', d.status, d.id); if (d.status === 'locked') run('DELETE FROM sessions WHERE user_id=?', d.id); if (d.status === 'active') notify(d.id, 'pending', 'Tài khoản của bạn đã được duyệt', 'Bạn đã có thể đăng nhập và vào lớp để nhận bài.', 'approved:' + d.id); log(u, d.status === 'active' ? 'duyệt/mở tài khoản' : 'khóa tài khoản', d.id); });
/* ---------- Xóa người dùng — Thùng rác 30 ngày (tính năng 5, 28/12) ----------
 * Chỉ quản trị viên xóa tài khoản. Giáo viên chỉ "Xóa khỏi lớp"
 * (removeMember bên dưới) — không xóa tài khoản. Tài khoản bị xóa được
 * đăng xuất ngay, không đăng nhập được, khôi phục đủ lớp/bài/điểm trong
 * 30 ngày; hết hạn tự xóa vĩnh viễn (sweepTrashUsers trong sweep()). */
def('deleteUsersPreview', 'a', (u, d) => {
  const ids = [...new Set((d.ids || []).map(String).filter(Boolean))].slice(0, 200);
  if (!ids.length) throw new E('Chưa chọn tài khoản nào.', 400, 'trash_empty');
  return ids.map(id => userSummary(id)).filter(Boolean);
});
def('deleteUsers', 'a', (u, d) => {
  const ids = [...new Set((d.ids || []).map(String).filter(Boolean))].slice(0, 200);
  /* --- Xóa từ 5 người trở lên: quản trị viên phải gõ đúng số lượng. --- */
  if (ids.length >= 5 && Number(d.confirmCount) !== ids.length) throw new E(`Xóa ${ids.length} tài khoản: hãy gõ đúng số ${ids.length} để xác nhận.`, 400, 'trash_need_count');
  return deleteUsersCore(u, ids, d.handoverTo || null);
});
def('deletedUsers', 'a', () => listTrash());
def('restoreUser', 'a', (u, d) => restoreUserCore(u, d.id));
def('purgeUser', 'a', (u, d) => {
  if (d.confirm !== true) throw new E('Xóa vĩnh viễn cần xác nhận lần nữa.', 400, 'trash_need_confirm');
  return purgeUserCore(d.id, u.id);
});
def('resetPassword', T, (u, d) => {
  const x = one('SELECT * FROM users WHERE id=?', d.id); if (!x) deny();
  if (x.status === 'deleted') throw new E('Tài khoản đã ở trong Thùng rác.', 400, 'trash_already');
  if (!adm(u) && (x.role !== 'student' || !one("SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.teacher_id=?", x.id, u.id))) deny();
  const p = tempPass(); run('UPDATE users SET pass=?,must_change=1 WHERE id=?', hash(p), x.id); run('DELETE FROM sessions WHERE user_id=?', x.id); log(u, 'cấp lại mật khẩu', x.id); return { pass: p, username: x.username };
});

/* ---------- Môn học ---------- */
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
def('subjects', ANY, () => all(`SELECT s.*,(SELECT name FROM users WHERE id=s.creator) creator_name,(SELECT count(*) FROM exams WHERE subject_id=s.id AND deleted IS NULL) exams,(SELECT count(*) FROM materials WHERE subject_id=s.id AND deleted IS NULL) mats FROM subjects s`).sort((a, b) => a.name.localeCompare(b.name, 'vi')));
def('saveSubject', T, (u, d) => {
  const name = str(d.name, 60, 'tên môn'); if (all('SELECT id,name FROM subjects').some(s => s.id !== d.id && fold(s.name) === fold(name))) throw new E('Môn này đã có.');
  if (!d.id) return void run('INSERT INTO subjects(id,name,creator) VALUES(?,?,?)', uid(), name, u.id);
  const s = one('SELECT * FROM subjects WHERE id=?', d.id); if (!s || (!adm(u) && (s.system || s.creator !== u.id))) deny(); run('UPDATE subjects SET name=? WHERE id=?', name, s.id);
});
def('toggleSubject', T, (u, d) => { const s = one('SELECT * FROM subjects WHERE id=?', d.id); if (!s || (!adm(u) && (s.system || s.creator !== u.id))) deny(); run('UPDATE subjects SET active=1-active WHERE id=?', s.id); });

/* ---------- Lớp học ---------- */
const member = (u, cid) => !!one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", cid, u.id);
const cls = (u, id) => own(u, 'classes', id, 'teacher_id');
/* --- Lớp học (phần a): biểu tượng hợp lệ cho lớp (dùng chung với bộ icon
 * ic() ở client — danh sách này phải khớp CLASS_ICONS trong public/js/lop-hoc.js). --- */
const CLASS_ICONS = ['book', 'pen', 'cal', 'bank', 'chat', 'star', 'flag', 'users', 'img', 'tag'];
const classColor = v => v === null || v === undefined || v === '' ? null : int(v, 0, 7, 'Màu lớp');
const classIcon = v => { const s = String(v ?? '').trim(); if (!s) return null; if (!CLASS_ICONS.includes(s)) throw new E('Biểu tượng lớp không hợp lệ.'); return s; };
/* --- Bài chờ chấm (27/12, sửa lỗi đếm sai 10:12): MỘT hàm duy nhất cho
 * mọi nơi hiện con số này — thẻ lớp, tab Tổng quan, menu, trang Chờ chấm.
 * Chỉ đếm bài: đã nộp + còn ít nhất một câu tự luận chưa có điểm + học
 * sinh đang trong lớp + giáo viên có quyền chấm. KHÔNG đếm: bài làm thử
 * của giáo viên (kind='trial'), đề đã xóa (exams.deleted), đề không có
 * tự luận (không còn câu chờ — grade() cho điểm tự động), học sinh đã
 * rời lớp (trả riêng ở `left`, vẫn chấm được, không mất bài), học sinh
 * lớp khác trong bài giao nhiều lớp. Kỳ thi đã đóng vẫn đếm; lớp lưu
 * trữ vẫn đếm (thẻ và danh sách dùng chung một hàm nên luôn khớp).
 * Bài nộp lại (essay_resubs): chỉ tính bản mới nhất; bản chính chỉ tính
 * khi chưa có bản nộp lại. Học sinh học hai lớp chỉ đếm một lần trong
 * tổng (dedupe theo id bài), nhưng mỗi thẻ lớp vẫn hiện 1. Kỳ thi mở
 * bằng mã (không giao lớp nào) không thuộc lớp nào nên không đếm ở đây
 * — chấm qua trang Kỳ thi. --- */
/* --- Chờ chấm (phần A, 28/12): cờ gợi ý cho từng bài chờ — CHỈ đọc dữ liệu
 * đã có, không tự cho điểm, không đổi cách đếm. "Gợi ý" ở đây = hướng dẫn
 * chấm (guide) hoặc bảng tiêu chí đã gắn cho câu chờ chấm; máy không bao
 * giờ tự sinh điểm. Ảnh trong bài làm kỳ thi nằm trong chữ đáp án dạng
 * `![...](/file/<id>)`; bài tự luận riêng lưu mảng images. --- */
const ccAnsText = v => typeof v === 'string' ? v : String(v?.text || '');
const ccAnsImages = v => Array.isArray(v?.images) ? v.images : [...ccAnsText(v).matchAll(/!\[[^\]\n]*\]\(\/file\/([\w-]+)\)/g)].map(m => m[1]);
const ccHasFormula = t => /\$[^$\n]{1,200}\$|\\ce\s*\{|\\(frac|sqrt|sum|prod|int|lim|log|sin|cos|tan|pi|Delta|alpha|beta|theta)\b/.test(t);
const ccHasCode = t => /```/.test(t) || /(^|\n)[ \t]{2,}\S/.test(t) || /(^|\n)\s*(def |class |import |from \w+ import |print\(|input\(|for \s+\w+\s+in\s|while\s|if\s+.+:\s*$|return\s+\S|elif\s|else:)/m.test(t);
/** Cờ cho một bài chờ: ảnh / công thức / mã / nộp muộn / có gợi ý / cần xem.
 * pendQs: câu tự luận còn chờ; ansOf: qid → đáp án thô; guideOf: qid →
 * có hướng dẫn chấm hoặc bảng tiêu chí; due: hạn nộp (null = không hạn). */
const ccFlags = (pendQs, ansOf, guideOf, due, submitted, round) => {
  let img = false, formula = false, code = false, sugg = false, anyText = false;
  for (const q of pendQs) {
    const v = ansOf(q.id), t = ccAnsText(v);
    if (ccAnsImages(v).length) img = true;
    if (t.trim()) anyText = true;
    if (ccHasFormula(t)) formula = true;
    if (ccHasCode(t)) code = true;
    if (guideOf(q.id)) sugg = true;
  }
  const late = !!due && submitted > due;
  return { img, formula, code, late, sugg, review: late || round != null || (img && !anyText) };
};
/* --- Chờ chấm (phần A): thống kê đợt chấm của chính giáo viên này, đọc từ
 * nhật ký kiểm toán (audit) — các lần chấm đã ghi: 'chấm tự luận', 'chấm
 * bài tự luận', 'chấm theo tiêu chí', 'chấm bài tự luận theo tiêu chí'.
 * gradedToday: số bài khác nhau đã chấm xong hôm nay (trừ bài còn chờ).
 * paceMin: phút/bài đo thật — ngày gần nhất (14 ngày) có ≥2 bài, lấy
 * khoảng thời gian từ lần chấm đầu tới lần cuối chia cho (số bài − 1);
 * không đo được thì null và giao diện ẩn phần ước tính thời gian. --- */
const ccGradeActions = ['chấm tự luận', 'chấm bài tự luận', 'chấm theo tiêu chí', 'chấm bài tự luận theo tiêu chí', 'duyệt điểm phòng chấm']; // --- Chờ chấm C: duyệt qua phòng chấm cũng tăng "Đã chấm hôm nay" ---
function ccGradingStats(u, pendingIds) {
  const rows = all(`SELECT target,at FROM audit WHERE user_id=? AND action IN (${ccGradeActions.map(() => '?').join(',')}) AND at>? ORDER BY at`, u.id, ...ccGradeActions, now() - 14 * DAY);
  const byDay = new Map();
  for (const r of rows) {
    const d = byDay.get(vnDate(r.at)) || { targets: new Map() };
    const t = d.targets.get(r.target) || { first: r.at, last: r.at };
    t.last = r.at; d.targets.set(r.target, t); byDay.set(vnDate(r.at), d);
  }
  const today = byDay.get(vnDate())?.targets || new Map();
  let gradedToday = 0; for (const id of today.keys()) if (!pendingIds.has(id)) gradedToday++;
  let paceMin = null;
  for (const day of [...byDay.keys()].sort().reverse()) {
    const ts = [...byDay.get(day).targets.values()];
    if (ts.length < 2) continue;
    const span = (Math.max(...ts.map(t => t.last)) - Math.min(...ts.map(t => t.first))) / 6e4;
    if (span < 1) continue;
    paceMin = Math.round(span / (ts.length - 1) * 10) / 10; break;
  }
  return { gradedToday, paceMin };
}
function pendingGrading(u, opts = {}) {
  const isAdmin = adm(u);
  const onlyClass = opts.class_id || null;
  const scopeClasses = all(isAdmin ? 'SELECT id,name FROM classes ORDER BY name' : 'SELECT id,name FROM classes WHERE teacher_id=? ORDER BY name', ...(isAdmin ? [] : [u.id]));
  const classById = new Map(scopeClasses.map(c => [c.id, c]));
  /* --- Sửa lỗi 5 đợt 1 (28/12): phân loại "đã rời lớp" luôn xét trên TOÀN
   * BỘ lớp trong phạm vi — không thu hẹp theo class_id. Trước đây gọi kèm
   * class_id thì hàm chỉ thấy lớp đó nên em còn ở lớp khác vẫn bị tính là
   * đã rời lớp đó (Tổng quan lớp B báo pendingLeft=1 trong khi danh sách
   * chung leftTotal=0). Lọc theo lớp chỉ diễn ra ở cuối (nhánh onlyClass),
   * trên danh sách đã phân loại xong. --- */
  const classIds = [...classById.keys()];
  const empty = { total: 0, byClass: {}, leftTotal: 0, leftByClass: {}, items: [], left: [], review: [], reviewTotal: 0, pendingTotal: 0, groups: [], stats: null };
  if ((onlyClass && !classById.has(onlyClass)) || !classIds.length) return empty;
  const inScope = new Set(classIds);
  const memberSet = new Set(all(`SELECT class_id,user_id FROM members WHERE status='active'`).map(r => r.class_id + ':' + r.user_id));
  /* --- Chờ chấm (phần A): bảng tiêu chí đã gắn (kind:set/essay) để tính cờ
   * "đã có gợi ý" cho từng câu chờ chấm. --- */
  const linkSet = new Set(all(isAdmin ? 'SELECT kind,target_id,question_id FROM rubric_links' : `SELECT l.kind,l.target_id,l.question_id FROM rubric_links l JOIN rubrics r ON r.id=l.rubric_id WHERE r.owner=?`, ...(isAdmin ? [] : [u.id])).map(r => r.kind + ':' + r.target_id + ':' + r.question_id));
  /* --- Chờ chấm (phần A): tổng theo (bài, lớp) — đếm cả bài đã chấm xong
   * để thẻ bài hiện "x/y đã chấm"; chỉ tính học sinh đang trong lớp. --- */
  const grp = new Map();
  const grpGet = (kind, id, cid) => { const k = kind + ':' + id + ':' + cid; let g = grp.get(k); if (!g) grp.set(k, g = { kind, id, classId: cid, total: 0, graded: 0, pending: 0 }); return g; };
  const userClasses = new Map();
  for (const r of all(`SELECT m.user_id,c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.status='active' ORDER BY c.name`)) { const l = userClasses.get(r.user_id) || []; l.push(r.name); userClasses.set(r.user_id, l); }
  const contestClasses = new Map();
  for (const r of all(`SELECT contest_id,class_id FROM contest_classes`)) { const l = contestClasses.get(r.contest_id) || []; l.push(r.class_id); contestClasses.set(r.contest_id, l); }
  const items = new Map(), leftItems = new Map();
  const byClass = {}, leftByClass = {};
  const place = (it, attributed) => {
    const active = [], left = [];
    for (const cid of attributed) { if (!inScope.has(cid)) continue; (memberSet.has(cid + ':' + it.student.id) ? active : left).push(cid); }
    if (active.length) { if (!items.has(it.kind + ':' + it.id)) items.set(it.kind + ':' + it.id, { ...it, classes: active.map(id => ({ id, name: classById.get(id).name })) }); for (const cid of active) byClass[cid] = (byClass[cid] || 0) + 1; }
    /* --- Sửa lỗi 5 đợt 1 (28/12): chỉ tính "đã rời lớp" khi học sinh
     * KHÔNG CÒN ở bất kỳ lớp nào được giao bài (active rỗng). Trước đây
     * bài giao 2 lớp mà em rời 1 lớp còn 1 lớp vẫn rơi vào cả hai nơi
     * (items + left) nên số đếm lệch và em bị xếp nhầm vào nhóm rời lớp. --- */
    if (!active.length && left.length) { if (!leftItems.has(it.kind + ':' + it.id)) leftItems.set(it.kind + ':' + it.id, { ...it, left: true, classes: left.map(id => ({ id, name: classById.get(id).name })), current_classes: userClasses.get(it.student.id) || [] }); for (const cid of left) leftByClass[cid] = (leftByClass[cid] || 0) + 1; }
  };
  // Bài làm kỳ thi: gradeStateOfAttempt() là nguồn đúng duy nhất (xem hàm
  // chung ở trên) — câu tự luận đã trả lời mà chưa có điểm tay hay nháp →
  // pending; bỏ trống → 0 điểm, không chờ; đủ điểm tay + còn nháp → review.
  const attempts = all(`SELECT a.*, s.contest_id, s.title set_title, s.content, s.answers skeys, s.groups, c.title contest_title, c.owner contest_owner, c.class_id contest_class_id, c.close_at contest_close, e.deleted exam_deleted, e.title exam_title FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id LEFT JOIN exams e ON e.id=s.exam_id WHERE a.kind='contest' AND a.submitted IS NOT NULL${isAdmin ? '' : ' AND c.owner=?'} ORDER BY a.submitted`, ...(isAdmin ? [] : [u.id]));
  /* --- Chấm hàng loạt (phần 3, 30/12): chỉ lượt tính điểm vào Chờ chấm
   *  (best/last theo cài đặt kỳ thi, qua scoringAttemptOf của P2); các lượt
   *  còn lại ẩn khỏi Chờ chấm, KHÔNG xóa (vẫn xem ở giám sát/kết quả).
   *  Tính một lần cho mọi (kỳ thi, học sinh) có bài trong danh sách. --- */
  const scoringIds = new Set();
  {
    const seenPair = new Set();
    for (const a of attempts) {
      const pk = a.contest_id + ':' + a.user_id;
      if (seenPair.has(pk)) continue; seenPair.add(pk);
      const sc = scoringAttemptOf(a.contest_id, a.user_id);
      if (sc) scoringIds.add(sc.id);
    }
  }
  const roundOf = new Map(); // (học sinh, bộ đề) → số lượt đã nộp (theo giờ nộp)
  for (const a of attempts) {
    if (a.exam_deleted) continue;
    const attributed = [...new Set([...(contestClasses.get(a.contest_id) || []), ...(a.contest_class_id ? [a.contest_class_id] : [])])];
    if (!attributed.some(cid => inScope.has(cid))) continue;
    const rk = a.user_id + '/' + a.set_id, round = (roundOf.get(rk) || 0) + 1; roundOf.set(rk, round);
    if (!scoringIds.has(a.id)) continue; // lượt không tính điểm: ẩn khỏi Chờ chấm
    const stt = gradeStateOfAttempt(a, { content: a.content });
    /* --- Chờ chấm (phần A): tổng theo (bài, lớp) — đếm cả bài đã chấm. --- */
    for (const cid of attributed.filter(cid => inScope.has(cid) && memberSet.has(cid + ':' + a.user_id))) { const g = grpGet('attempt', a.contest_id, cid); g.total++; if (stt.state === 'graded' || stt.state === 'published') g.graded++; }
    if (stt.state === 'graded' || stt.state === 'published') continue;
    const content = J(a.content);
    const pendQs = content.filter(q => q.type === 'essay' && stt.missing.includes(q.id));
    if (stt.state === 'pending' && !pendQs.length) continue;
    const st = one('SELECT id,name,username FROM users WHERE id=?', a.user_id); if (!st) continue;
    const keys = J(a.skeys), saved = J(a.saved);
    const flagQs = pendQs.length ? pendQs : content.filter(q => q.type === 'essay');
    const flags = ccFlags(flagQs, qid => saved[qid], qid => !!keys[qid]?.guide || linkSet.has('set:' + a.set_id + ':' + qid), a.contest_close, a.submitted, round > 1 ? round : null);
    place({ kind: 'attempt', id: a.id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, title: a.contest_title, set_title: a.set_title, exam_title: a.exam_title, pending: stt.missing.length, state: stt.state, done: stt.done, total_q: stt.total, submitted: a.submitted, round, first_qid: (pendQs[0] || content.find(q => q.type === 'essay'))?.id || null, contest_id: a.contest_id, set_id: a.set_id, flags }, attributed);
  }
  // Bài tự luận riêng: bản nộp lại mới nhất quyết định trạng thái chờ.
  const subs = all(`SELECT es.*, e.title essay_title, e.class_id essay_class_id, e.owner essay_owner, e.due essay_due, e.questions FROM essay_subs es JOIN essays e ON e.id=es.essay_id WHERE es.submitted IS NOT NULL${isAdmin ? '' : ' AND e.owner=?'} ORDER BY es.submitted`, ...(isAdmin ? [] : [u.id]));
  const roundsBySub = new Map();
  if (subs.length) {
    const ph = subs.map(() => '?').join(',');
    for (const r of all(`SELECT * FROM essay_resubs WHERE sub_id IN (${ph}) ORDER BY sub_id,round`, ...subs.map(s => s.id))) { const l = roundsBySub.get(r.sub_id) || []; l.push(r); roundsBySub.set(r.sub_id, l); }
  }
  for (const es of subs) {
    if (!inScope.has(es.essay_class_id)) continue;
    const rounds = roundsBySub.get(es.id) || [];
    const latest = rounds.length ? rounds[rounds.length - 1] : null;
    const stt = gradeStateOfEssay(es, { questions: es.questions });
    /* --- Chờ chấm (phần A): tổng theo (bài, lớp) — đếm cả bài đã chấm. --- */
    if (memberSet.has(es.essay_class_id + ':' + es.user_id)) { const g = grpGet('essay', es.essay_id, es.essay_class_id); g.total++; if (stt.state === 'graded' || stt.state === 'published') g.graded++; }
    if (stt.state === 'graded' || stt.state === 'published') continue;
    const qs = J(es.questions) || [];
    const pendQs = qs.filter(q => stt.missing.includes(q.id));
    if (stt.state === 'pending' && !pendQs.length) continue;
    const st = one('SELECT id,name,username FROM users WHERE id=?', es.user_id); if (!st) continue;
    const qById = new Map(qs.map(q => [q.id, q]));
    const answers = J((latest || es).answers) || {};
    const flagQs = pendQs.length ? pendQs : qs;
    const flags = ccFlags(flagQs, qid => answers[qid], qid => !!qById.get(qid)?.guide || linkSet.has('essay:' + es.essay_id + ':' + qid), es.essay_due, es.submitted, latest ? latest.round : null);
    place({ kind: 'essay', id: es.id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, title: es.essay_title, pending: stt.missing.length, state: stt.state, done: stt.done, total_q: stt.total, submitted: es.submitted, round: latest ? latest.round : null, first_qid: (pendQs[0] || qs[0])?.id || null, essay_id: es.essay_id, flags }, [es.essay_class_id]);
  }
  const sortOld = (x, y) => x.submitted - y.submitted;
  const outItems = [...items.values()].sort(sortOld), outLeft = [...leftItems.values()].sort(sortOld);
  if (onlyClass) {
    const f = l => l.filter(it => it.classes.some(c => c.id === onlyClass));
    const fi = f(outItems), fl = f(outLeft);
    const fr = fi.filter(it => it.state === 'review');
    return { total: fi.length, byClass: { [onlyClass]: fi.length }, leftTotal: fl.length, leftByClass: { [onlyClass]: fl.length }, items: fi, left: fl, review: fr, reviewTotal: fr.length, pendingTotal: fi.length - fr.length, groups: [], stats: null };
  }
  /* --- Chờ chấm (phần A): chỉ giữ nhóm còn bài chờ; thống kê đợt chấm
   * tính một lần ở đây (không chạy ở nhánh onlyClass để thẻ lớp không
   * phải truy vấn nhật ký thêm lần nào). --- */
  for (const it of outItems) for (const c of it.classes) { const g = grp.get(it.kind + ':' + (it.kind === 'attempt' ? it.contest_id : it.essay_id) + ':' + c.id); if (g) g.pending++; }
  const groups = [...grp.values()].filter(g => g.pending > 0).map(g => ({ ...g, className: classById.get(g.classId)?.name || '' }));
  const pendingIds = new Set([...outItems, ...outLeft].map(it => it.id));
  const reviewItems = outItems.filter(it => it.state === 'review');
  return { total: outItems.length, byClass, leftTotal: outLeft.length, leftByClass, items: outItems, left: outLeft, review: reviewItems, reviewTotal: reviewItems.length, pendingTotal: outItems.length - reviewItems.length, groups, stats: { ...ccGradingStats(u, pendingIds), oldest: outItems[0]?.submitted || null } };
}
def('pendingGrading', T, (u, d) => pendingGrading(u, { class_id: d.class_id || null }));
/* --- Lớp học (phần a): số liệu thêm cho thẻ lớp — điểm TB lớp, bài đang mở,
 * bài chờ chấm (giáo viên), 4 ảnh đại diện, bài sắp hết hạn (học sinh), ghim. --- */
const classCardExtra = (u, c, pins, pg) => {
  const sc = classScores(c.id), act = all(`SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name`, c.id);
  const avgs = act.map(m => sc.of(m.id).avg).filter(x => x !== null);
  const out = { avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null, pinned: pins.has(c.id), avatars: act.slice(0, 4).map(m => avatarDescriptor(u, m.id)) };
  if (u.role === 'student') {
    const JC = '(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)';
    out.nextDue = one(`SELECT c.title, c.close_at FROM contests c WHERE ${JC} AND c.closed IS NULL AND c.close_at IS NOT NULL AND c.close_at>? AND (SELECT count(*) FROM sets WHERE contest_id=c.id) > (SELECT count(DISTINCT a.set_id) FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=c.id AND a.user_id=? AND a.kind='contest' AND a.submitted IS NOT NULL) ORDER BY c.close_at LIMIT 1`, c.id, c.id, now(), u.id) || null;
  } else {
    /* --- Bài chờ chấm (27/12): số thẻ lớp lấy từ pendingGrading() — cùng
     * hàm với Tổng quan, menu và trang Chờ chấm nên luôn khớp. --- */
    out.pendingGrade = (pg || pendingGrading(u, { class_id: c.id })).byClass[c.id] || 0;
  }
  return out;
};
def('classes', ANY, (u, d) => {
  const base = `SELECT c.*,t.name teacher,(SELECT count(*) FROM members WHERE class_id=c.id AND status='active') students,(SELECT count(*) FROM members WHERE class_id=c.id AND status='pending') pending,(SELECT count(*) FROM contests WHERE class_id=c.id OR id IN (SELECT contest_id FROM contest_classes WHERE class_id=c.id)) contests,(SELECT count(*) FROM contests WHERE (class_id=c.id OR id IN (SELECT contest_id FROM contest_classes WHERE class_id=c.id)) AND closed IS NULL AND (close_at IS NULL OR close_at>?)) open`; // --- Giao cho nhiều lớp (Phần A): đếm cả kỳ thi giao qua bảng contest_classes ---
  /* --- Ảnh đại diện (phần 3): kèm mô tả avatar của giáo viên chủ nhiệm; học sinh chỉ thấy ảnh giáo viên lớp mình (luật trong avatarDescriptor). --- */
  const withTeacherAv = c => ({ ...c, teacher_avatar: avatarDescriptor(u, c.teacher_id) });
  const pins = new Set(all('SELECT class_id FROM class_pins WHERE user_id=?', u.id).map(r => r.class_id));
  if (u.role === 'student') return all(base + `,m.status mine FROM classes c JOIN users t ON t.id=c.teacher_id JOIN members m ON m.class_id=c.id AND m.user_id=? WHERE c.archived=0 ORDER BY c.created DESC`, now(), u.id).map(c => ({ ...withTeacherAv(c), ...classCardExtra(u, c, pins), code: undefined }));
  const pg = pendingGrading(u); // tính một lần cho mọi thẻ lớp (xem hàm trên)
  return all(base + ` FROM classes c JOIN users t ON t.id=c.teacher_id WHERE ${adm(u) ? '1=1 OR c.teacher_id=?' : 'c.teacher_id=?'} ORDER BY c.archived,c.created DESC`, now(), u.id).map(c => ({ ...withTeacherAv(c), ...classCardExtra(u, c, pins, pg) }));
});
/* --- Lớp học (phần a): ghim/bỏ ghim lớp hay dùng (mỗi tài khoản tự ghim). --- */
def('pinClass', ANY, (u, d) => {
  const c = one('SELECT * FROM classes WHERE id=?', d.class_id); if (!c) deny();
  if (u.role === 'student' ? !member(u, c.id) : !adm(u) && c.teacher_id !== u.id) deny();
  const has = one('SELECT 1 FROM class_pins WHERE user_id=? AND class_id=?', u.id, c.id);
  if (has) run('DELETE FROM class_pins WHERE user_id=? AND class_id=?', u.id, c.id); else run('INSERT INTO class_pins VALUES(?,?,?)', u.id, c.id, now());
  return { pinned: !has };
});
def('saveClass', T, (u, d) => {
  const v = [str(d.name, 80, 'tên lớp'), str(d.school, 120), d.grade ? grd(d.grade) : null, str(d.descr, 1000)], color = classColor(d.color), icon = classIcon(d.icon);
  /* --- Điều chỉnh khối lớp (tính năng 1): năm học của lớp (để trống =
   *  suy ra từ ngày tạo như trước). Tên lớp ghi khối khác khối đã chọn
   *  thì chỉ trả cờ cảnh báo — KHÔNG tự sửa tên. --- */
  const year = d.school_year === undefined || d.school_year === null || String(d.school_year).trim() === '' ? null : validSchoolYear(d.school_year);
  const warn = nameGradeWarn(v[0], v[2]);
  if (d.id) { cls(u, d.id); run('UPDATE classes SET name=?,school=?,grade=?,descr=?,show_rank=?,color=?,icon=?,school_year=? WHERE id=?', ...v, !!d.show_rank, color, icon, year, d.id); /* --- Bảng vàng (phần 4): gắn lớp với trường chuẩn khi tên trường khớp chính xác (không dấu). --- */ try { linkClassSchoolByText(d.id, v[1]); } catch (e) { console.error('school link', e); } return { id: d.id, nameGradeWarn: warn }; }
  const id = uid(); run('INSERT INTO classes(id,teacher_id,name,school,grade,descr,code,created,color,icon,school_year) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, u.id, ...v, uniq(5, 'classes'), now(), color, icon, year); /* --- Bảng vàng (phần 4): gắn lớp với trường chuẩn khi tên trường khớp chính xác (không dấu). --- */ try { linkClassSchoolByText(id, v[1]); } catch (e) { console.error('school link', e); } return { id, nameGradeWarn: warn };
});
def('newClassCode', T, (u, d) => { cls(u, d.id); run('UPDATE classes SET code=? WHERE id=?', uniq(5, 'classes'), d.id); });
def('archiveClass', T, (u, d) => { cls(u, d.id); run('UPDATE classes SET archived=1-archived WHERE id=?', d.id); });
/* --- Điều chỉnh khối lớp (tính năng 1, 28/12): đổi khối/năm học nhiều
 *  lớp cùng lúc; lên lớp cuối năm (xem trước → xác nhận) + hoàn tác
 *  trong 7 ngày. Quyền: giáo viên chủ nhiệm lớp của mình, quản trị viên
 *  mọi lớp (kiểm tra trong khoilop.mjs). --- */
def('bulkUpdateClasses', T, (u, d) => bulkUpdateClasses(u, d));
def('promotePreview', T, (u, d) => promotePreview(u, d));
def('promoteClasses', T, (u, d) => promoteClasses(u, d));
def('promoteHistory', T, (u, d) => listPromotions(u, d));
def('undoPromotion', T, (u, d) => undoPromotion(u, d));
/** Điểm cao nhất của từng em ở từng bộ đề đã giao cho lớp. */
function classScores(cid) {
  const JC = '(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)';
  const sets = all(`SELECT s.id FROM sets s JOIN contests c ON c.id=s.contest_id WHERE ${JC}`, cid, cid).length;
  const m = {}; for (const r of all(`SELECT a.user_id,a.set_id,max(a.score) s FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id WHERE ${JC} AND a.kind='contest' AND a.submitted IS NOT NULL GROUP BY a.user_id,a.set_id`, cid, cid)) (m[r.user_id] ||= []).push(r.s);
  return { sets, of: id => { const a = m[id] || [], g = a.filter(x => x !== null); return { done: a.length, avg: g.length ? g.reduce((x, y) => x + y, 0) / g.length : null }; } };
}
def('classDetail', ANY, (u, d) => {
  sweep();
  const c = one('SELECT c.*,t.name teacher FROM classes c JOIN users t ON t.id=c.teacher_id WHERE c.id=?', d.id), st = u.role === 'student'; if (!c || (st ? !member(u, c.id) : !adm(u) && c.teacher_id !== u.id)) deny();
  const sc = classScores(c.id), mem = all('SELECT u.id,u.name,u.username,u.dob,u.must_change,u.status ustatus,m.status,m.joined FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', c.id).map(m => ({ ...m, ...sc.of(m.id), avatar: avatarDescriptor(u, m.id), locked: isLocked(m.id), must: !!m.must_change })).sort((a, b) => a.name.localeCompare(b.name, 'vi')), act = mem.filter(m => m.status === 'active');
  const rk = act.filter(m => m.avg !== null).sort((a, b) => b.avg - a.avg); rk.forEach((m, i) => m.rank = i && Math.abs(rk[i - 1].avg - m.avg) < 1e-9 ? rk[i - 1].rank : i + 1);
  const show = !st || c.show_rank;
  /* --- Trạng thái hoạt động (phần 1): học sinh không thấy trạng thái của bạn
     khác — chỉ giáo viên lớp + quản trị viên nhận được bản đồ này. --- */
  // --- Giao cho nhiều lớp (Phần A): tab Bài đã giao của lớp chỉ tính học sinh lớp này ---
  const contests = contestRows(u, '(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)', c.id, c.id).map(x => { const s = classContestStats(c.id, x.id); const up = unifiedContestProgress(x.id, c.id); return { ...x, members: up.members, done: up.done, avg: s.avg }; });
  return { ...c, teacher_avatar: avatarDescriptor(u, c.teacher_id), code: st ? undefined : c.code, sets: sc.sets, count: act.length, students: st ? undefined : act, presence: st ? undefined : presenceMap(act.map(m => m.id)), pending: st ? [] : mem.filter(m => m.status === 'pending'), rank: show ? rk.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, avg: m.avg, done: m.done, rank: m.rank, me: m.id === u.id })) : null, contests };
});
/* --- Lớp học (phần a): dữ liệu riêng cho tab Tổng quan — chỉ tải khi mở
 * tab này, không tải kèm classDetail. Giáo viên: việc cần xử lý, bài đang
 * mở kèm tiến độ, 4 số, lịch 7 ngày, học sinh cần quan tâm, tin lớp.
 * Học sinh: việc cần làm ngay, bài sắp hết hạn, tin mới, tiến độ của em,
 * chuỗi học tập — chỉ số của chính em, không lộ bạn khác. --- */
def('classOverview', ANY, (u, d) => {
  sweep();
  const c = one('SELECT c.*,t.name teacher FROM classes c JOIN users t ON t.id=c.teacher_id WHERE c.id=?', d.id), st = u.role === 'student'; if (!c || (st ? !member(u, c.id) : !adm(u) && c.teacher_id !== u.id)) deny();
  const sc = classScores(c.id);
  const news = all(`SELECT * FROM notices WHERE user_id=? AND ref LIKE ? ORDER BY created DESC LIMIT 5`, u.id, '%' + c.id + '%').map(n => ({ ...n, read: !!n.read }));
  if (st) {
    /* --- Mở đề (28/12): danh sách mở chung studentOpenContests(), lọc
     * theo lớp này; bỏ slice(0,3) — trả đủ bài đang mở kèm số đếm đúng. --- */
    const open = studentOpenContests(u).filter(x => (x.classes || []).some(k => k.id === c.id));
    const mine = sc.of(u.id), s = streakSummary(u.id);
    return { role: 'student', class: { id: c.id, name: c.name, school: c.school, grade: c.grade, teacher: c.teacher }, next: open[0] || null, due: open, notices: news, mine: { done: mine.done, sets: sc.sets, avg: mine.avg }, streak: { current: s.current, longest: s.longest, total: s.total, studied: s.studied, state: s.state, week: s.week, next: s.next } };
  }
  const contests = contestRows(u, '(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)', c.id, c.id).map(x => { const s = classContestStats(c.id, x.id); const up = unifiedContestProgress(x.id, c.id); return { ...x, members: up.members, done: up.done, avg: s.avg }; });
  const act = all(`SELECT u.id FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active'`, c.id);
  const att = classAttendance(c.id);
  const submitted = one(`SELECT count(DISTINCT a.user_id || '/' || a.set_id) n FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests cc ON cc.id=s.contest_id WHERE (cc.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR cc.class_id=?) AND a.kind='contest' AND a.submitted IS NOT NULL`, c.id, c.id).n;
  const avgs = act.map(m => sc.of(m.id).avg).filter(x => x !== null);
  const expiringToday = contests.filter(x => x.state !== 'closed' && x.close_at && vnDate(x.close_at) === vnDate()).length;
  /* --- Bài chờ chấm (27/12): cùng hàm pendingGrading() với thẻ lớp,
   * menu và trang Chờ chấm; pendingLeft = bài của học sinh đã rời lớp
   * (không đếm vào thẻ, vẫn tìm được ở trang Chờ chấm). --- */
  const pg = pendingGrading(u, { class_id: c.id });
  const pendingGrade = pg.total, pendingLeft = pg.leftTotal;
  return {
    role: 'teacher', class: { id: c.id, name: c.name, school: c.school, grade: c.grade, teacher: c.teacher, code: c.code },
    todo: { pending: one(`SELECT count(*) n FROM members WHERE class_id=? AND status='pending'`, c.id).n, pendingGrade, pendingLeft, expiringToday },
    open: contests.filter(x => x.state !== 'closed').sort((a, b) => (a.close_at || Infinity) - (b.close_at || Infinity)).slice(0, 5),
    stats: { today: att.counts.today, submitRate: sc.sets && act.length ? Math.min(1, submitted / (act.length * sc.sets)) : null, avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null, attention: teacherAttention(u).list.filter(x => x.class_id === c.id).length },
    week: upcomingFor(u).filter(s => s.class_id === c.id).slice(0, 7),
    attention: teacherAttention(u).list.filter(x => x.class_id === c.id).slice(0, 5),
    notices: news,
  };
});
def('joinClass', S, (u, d) => {
  limit('join' + u.id, 15, 6e5); const c = one('SELECT * FROM classes WHERE code=? AND archived=0', String(d.code || '').trim().toUpperCase()); if (!c) throw new E('Mã lớp không đúng hoặc đã hết hiệu lực.');
  const icfg = one('SELECT require_approval, expires_at FROM class_invite_cfg WHERE class_id=?', c.id);
  if (icfg?.expires_at && now() > icfg.expires_at) throw new E('Mã mời vào lớp đã hết hạn.');
  if (one('SELECT 1 FROM members WHERE class_id=? AND user_id=?', c.id, u.id)) throw new E('Bạn đã vào hoặc đang chờ duyệt ở lớp này.');
  const stt = icfg && icfg.require_approval === 0 ? 'active' : 'pending';
  run("INSERT INTO members VALUES(?,?,?,?)", c.id, u.id, stt, now());
  if (stt === 'pending') notify(c.teacher_id, 'pending', `Học sinh xin vào lớp ${c.name}`, `${u.name} vừa gửi yêu cầu vào lớp. Mở tab Học sinh của lớp để duyệt.`, `join:${c.id}:${u.id}`);
  return { name: c.name, status: stt };
});
def('approveMember', T, (u, d) => { cls(u, d.class_id); const m = one("SELECT * FROM members WHERE class_id=? AND user_id=? AND status='pending'", d.class_id, d.user_id); if (!m) deny(); tx(() => { if (d.ok) { run("UPDATE members SET status='active',joined=? WHERE class_id=? AND user_id=?", now(), d.class_id, d.user_id); run("UPDATE users SET status='active' WHERE id=? AND status='pending'", d.user_id); } else run('DELETE FROM members WHERE class_id=? AND user_id=?', d.class_id, d.user_id); }); if (d.ok) { const c = one('SELECT name FROM classes WHERE id=?', d.class_id); notify(d.user_id, 'pending', `Bạn đã vào lớp ${c?.name || ''}`, 'Giáo viên đã duyệt yêu cầu vào lớp của bạn.', `join:${d.class_id}:${d.user_id}`); } log(u, d.ok ? 'duyệt học sinh' : 'từ chối học sinh', d.user_id); });
/* --- Xóa người dùng (tính năng 5): "Xóa khỏi lớp" chỉ gỡ thành viên,
 *  không xóa tài khoản; em đang làm bài thi của lớp thì chưa gỡ được. --- */
def('removeMember', T, (u, d) => { cls(u, d.class_id); const x = one('SELECT name FROM users WHERE id=?', d.user_id); if (openAttemptInClass(d.user_id, d.class_id)) throw new E(`${x?.name || 'Học sinh'} đang làm bài thi của lớp nên chưa xóa khỏi lớp được. Chờ em nộp bài rồi xóa sau.`, 400, 'trash_in_exam'); run('DELETE FROM members WHERE class_id=? AND user_id=?', d.class_id, d.user_id); log(u, 'xóa học sinh khỏi lớp', d.user_id); });
def('addMembers', T, (u, d) => {
  cls(u, d.class_id); const bad = []; let ok = 0;
  for (const n of [...new Set((d.names || []).map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 200)) { const x = one("SELECT * FROM users WHERE username=? AND role='student' AND status='active'", n); if (!x) { bad.push(n); continue; } run("INSERT INTO members VALUES(?,?,'active',?) ON CONFLICT DO UPDATE SET status='active'", d.class_id, x.id, now()); ok++; }
  return { ok, bad };
});
/* --- Ngày sinh trong danh sách lớp (phần 2): giáo viên bổ sung/sửa ngày
 * sinh cho học sinh trong lớp mình; quản trị viên sửa được mọi lớp. Học
 * sinh không sửa ngày sinh (chỉ xem ngày sinh của mình qua `me`). Ngày
 * sai như 31/02 thì báo lỗi, không tự đoán; luôn hiểu ngày trước, tháng sau. --- */
def('setUserDob', T, (u, d) => {
  const x = one('SELECT id, username, name, role FROM users WHERE id=?', d.user_id);
  if (!x || x.role !== 'student') deny();
  if (!adm(u) && !one("SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.teacher_id=?", x.id, u.id)) deny();
  const p = parseDob(d.dob);
  if (p.error) throw new E(p.error);
  if (!p.dob) throw new E('Nhập ngày sinh (ngày/tháng/năm).');
  const iso = dobIso(p.dob);
  run('UPDATE users SET dob=? WHERE id=?', iso, x.id);
  log(u, 'sửa ngày sinh', x.username);
  return { dob: iso };
});
/* --- Tạo tài khoản hàng loạt: tên đăng nhập theo quy tắc mới (họ tên +
 * ngày/tháng sinh) — xem server/username.mjs. Máy chủ quyết định tên cuối
 * cùng: xem trước chỉ là gợi ý, lúc xác nhận sẽ tính lại trong transaction
 * nên hai giáo viên tạo cùng lúc cũng không trùng. TẤT CẢ tên đăng nhập đều
 * phải kèm ngày tháng sinh (Chloe, 21:14): mẫu 8 cột thiếu ngày sinh thì
 * dòng đó lỗi, không tạo; chỉ định dạng 2 cột cũ (tên đăng nhập, họ tên —
 * không có cột ngày sinh) mới dùng tên do giáo viên gõ.
 * --- Ngày sinh trong danh sách lớp (phần 1): ngày sinh trong file được LƯU
 * vào hồ sơ (YYYY-MM-DD) để đổi tên đăng nhập sau này. --- */
const dobIso = d => d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null;
def('bulkStudents', T, (u, d) => {
  cls(u, d.class_id); const rows = d.rows || []; if (!rows.length) throw new E('Chưa có học sinh nào.'); if (rows.length > 50) throw new E('Mỗi đợt tối đa 50 học sinh.');
  const cname = one('SELECT name FROM classes WHERE id=?', d.class_id)?.name || '';
  const mode = d.mode === 'file' ? 'file' : 'dob'; // kiểu 'name' (chỉ họ tên) đã bỏ 21:14 — mọi tên đều kèm ngày sinh
  const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  const isHead = r => /ho ten|ten dang nhap/.test(fold(r[0] || ''));
  const list = rows.filter(r => Array.isArray(r) && r.some(x => String(x ?? '').trim()) && !isHead(r));
  if (!list.length) throw new E('Chưa có học sinh nào.');
  const myClasses = u.role === 'admin' ? null : new Set(all('SELECT id FROM classes WHERE teacher_id=?', u.id).map(c => c.id));
  const classesOf = id => all('SELECT c.id, c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=?', id);
  const sameInfo = ex => {
    const cl = classesOf(ex.id), detail = u.role === 'admin' || (myClasses && cl.some(c => myClasses.has(c.id)));
    return { id: ex.id, username: ex.username, name: detail ? ex.name : null, classes: detail ? cl.map(c => c.name) : [], detail };
  };
  const linkMap = new Map((d.link || []).map(x => [Number(x.i), String(x.id)]).filter(([i]) => Number.isInteger(i)));
  const newIdx = new Set((d.createNew || []).map(Number).filter(n => Number.isInteger(n)));
  const parsed = list.map((r, i) => {
    let username = '', name = '', pass = '', dobRaw = '', err = '', errKey = '';
    if (r.length >= 6) { // Mẫu 8 cột: Họ tên, Ngày sinh, Giới tính, Lớp, Trường học, Email/tên đăng nhập, SĐT phụ huynh, Mật khẩu tạm
      name = String(r[0] || '').normalize('NFC').trim(); dobRaw = r[1]; username = String(r[5] || '').trim().toLowerCase(); pass = String(r[7] || '').trim();
      const fc = String(r[3] || '').trim();
      if (fc && fold(fc).replace(/\s+/g, '') !== fold(cname).replace(/\s+/g, '')) err = `Lớp trong file (${fc}) khác lớp đang nhập (${cname})`;
    } else { username = String(r[0] || '').trim().toLowerCase(); name = r.slice(1).join(',').normalize('NFC').trim(); } // 2 cột cũ
    if (!err && !name) err = 'Thiếu họ tên';
    /* --- Mục 4 (28/12): tên có chữ số thì lỗi dòng — không nhập cho tới
       khi sửa. Nêu rõ tên nào + vì sao; errKey để giao diện dịch theo ngôn
       ngữ hiện tại (xem teacher.ten_co_chu_so). --- */
    if (!err && /\d/.test(name)) { err = `Họ tên "${name}" có chữ số — sửa lại họ tên rồi nhập lại.`; errKey = 'teacher.ten_co_chu_so'; }
    let dob = null;
    if (!err && dobRaw !== '' && dobRaw != null) { const p = parseDob(dobRaw); if (p.error) err = p.error; else dob = p.dob; }
    if (!err && r.length >= 6 && !dob && !linkMap.has(i)) err = 'Thiếu ngày sinh — tên đăng nhập phải kèm ngày tháng sinh'; // mẫu 8 cột: bắt buộc có ngày sinh (trừ dòng thêm tài khoản cũ vào lớp)
    if (!err && pass && (pass.length < 6 || pass.length > 64)) err = 'Mật khẩu tạm phải từ 6 đến 64 ký tự';
    return { name, dob, username, fromFile: !!username, pass, err, errKey, notes: [], noteKeys: [], same: null };
  });
  const takenBatch = new Set();
  const isTaken = un => takenBatch.has(un) || isUsernameTaken(un); // kể cả tên cũ còn hạn bí danh 30 ngày
  parsed.forEach((p, i) => {
    if (p.err) return;
    if (linkMap.has(i)) { // Thêm tài khoản cũ vào lớp: không cấp tên mới, chỉ kiểm tra lại tài khoản cũ
      const ex = one("SELECT id, username, name FROM users WHERE id=? AND role='student'", linkMap.get(i));
      if (!ex) { p.err = 'Tài khoản cũ không còn tồn tại.'; return; }
      if (fold(ex.name) !== fold(p.name)) { p.err = 'Tài khoản cũ không khớp họ tên.'; return; }
      p.same = sameInfo(ex); p.username = ex.username; return;
    }
    if (p.username) { // Tên trong file (hoặc đã sửa tay ở màn hình xem trước)
      if (!nameOk(p.username)) { p.err = 'Tên đăng nhập không hợp lệ'; return; }
      const ex = one('SELECT id, username, name FROM users WHERE username=?', p.username);
      if (ex && fold(ex.name) === fold(p.name)) {
        if (newIdx.has(i)) { p.username = ''; p.fromFile = false; } // Chọn "tạo mới" dù trùng tên: cấp tên khác bên dưới
        else { p.same = sameInfo(ex); return; }
      } else if (ex) { p.err = 'Tên đăng nhập đã tồn tại'; return; }
      if (p.username) {
        if (takenBatch.has(p.username)) { p.err = 'Trùng trong danh sách'; return; }
        takenBatch.add(p.username); return;
      }
    }
    const base = baseFromName(p.name, p.dob);
    if (!base) { p.err = 'Thiếu họ tên'; return; }
    const a = allocateUsername({ base, dob: p.dob, isTaken });
    if (a.error) { p.err = a.error; return; }
    p.username = a.username; p.notes = a.notes; p.noteKeys = a.notes.map(() => null); takenBatch.add(a.username); // noteKeys song song với notes (null = ghi chú chỉ có tiếng Việt)
    if (p.dob && !newIdx.has(i)) { // Tên gốc đã bị người cùng họ tên + ngày sinh dùng → hỏi "cùng một em?"
      const ex = one('SELECT id, username, name FROM users WHERE username=?', base);
      if (ex && fold(ex.name) === fold(p.name) && ex.username !== p.username) p.same = sameInfo(ex);
    }
  });
  /* --- Mục 4 (28/12): tên 1 từ vẫn nhập được nhưng cảnh báo vàng ở xem
     trước (notes → hl-warn) để giáo viên kiểm tra trước khi bấm nhập.
     Không áp cho dòng thêm tài khoản cũ vào lớp (không tạo tài khoản mới).
     Dòng có chữ số đã lỗi ở trên nên không rơi vào đây. --- */
  parsed.forEach((p, i) => {
    if (p.err || linkMap.has(i)) return;
    if (foldName(p.name).split(/\s+/).filter(Boolean).length < 2) {
      p.notes.push('Tên chỉ có 1 từ — kiểm tra lại');
      p.noteKeys.push('teacher.ten_mot_tu');
    }
  });
  /* --- Mật khẩu tạm (phần 3): vì tên đăng nhập dễ đoán, mật khẩu trong file
     không được là ngày sinh, tên đăng nhập hay họ tên của chính em đó.
     Chloe chốt 22:55: CHO PHÉP mật khẩu dùng chung cho nhiều em lấy từ
     file (bỏ lệnh cấm dùng chung) — mật khẩu chung trong file được giữ
     nguyên. Trống thì hệ thống tạo ngẫu nhiên riêng từng em (lúc xác
     nhận). Giữ hành vi cũ: mật khẩu trong file khác các trường hợp trên vẫn
     được dùng (test bulk-import cũ yêu cầu vậy). --- */
  for (const p of parsed) {
    if (p.err || !p.pass) continue;
    const low = p.pass.toLowerCase();
    if (dobForms(p.dob).some(f => f && low === f.toLowerCase())) { p.err = 'Mật khẩu tạm không được là ngày sinh'; continue; }
    if (low === p.username.toLowerCase()) { p.err = 'Mật khẩu tạm không được trùng tên đăng nhập'; continue; }
    if (low === slugName(p.name)) { p.err = 'Mật khẩu tạm không được là họ tên'; continue; }
  }
  const pubRow = p => ({ username: p.username, name: p.name, dob: p.dob ? dobText(p.dob) : '', err: p.err, errKey: p.errKey || '', notes: p.notes, noteKeys: p.noteKeys || [], same: p.same });
  if (!d.confirm) return { rows: parsed.map(pubRow), mode };
  /* --- Đổi tên (delta 22:11): "Chỉ tạo các dòng hợp lệ" — bỏ qua dòng lỗi
     và dòng trùng chưa chọn, tạo các dòng còn lại. --- */
  const onlyValid = !!d.onlyValid;
  if (!onlyValid) {
    if (parsed.some(p => p.err)) throw new E('Danh sách còn dòng lỗi, chưa tạo tài khoản nào.');
    if (parsed.some((p, i) => p.same && !linkMap.has(i) && !newIdx.has(i))) throw new E('Còn dòng chưa chọn "thêm vào lớp" hay "tạo mới".');
  }
  const keepRow = onlyValid ? parsed.map((p, i) => !p.err && !(p.same && !linkMap.has(i) && !newIdx.has(i))) : parsed.map(() => true);
  if (onlyValid && !keepRow.some(Boolean)) throw new E('Không còn dòng hợp lệ nào để tạo.');
  const out = tx(() => parsed.map((p, i) => {
    if (!keepRow[i]) return { ...pubRow(p), skipped: true };
    if (linkMap.has(i)) {
      const ex = one("SELECT id, username, name FROM users WHERE id=? AND role='student' AND status<>'locked'", linkMap.get(i));
      if (!ex) throw new E('Tài khoản cũ không còn tồn tại.');
      const cl = classesOf(ex.id);
      if (u.role !== 'admin' && !cl.some(c => myClasses.has(c.id))) throw new E('Không thể thêm tài khoản ngoài lớp của bạn.');
      run("INSERT INTO members VALUES(?,?,'active',?) ON CONFLICT DO UPDATE SET status='active'", d.class_id, ex.id, now());
      log(u, 'thêm học sinh cũ vào lớp', ex.username);
      return { ...pubRow(p), username: ex.username, linked: true, pass: null };
    }
    let finalUser = p.username;
    if (!p.fromFile) { // Tính lại tên trong transaction (hai giáo viên tạo cùng lúc cũng không trùng)
      const base = baseFromName(p.name, p.dob);
      const a = allocateUsername({ base, dob: p.dob, isTaken: un => isUsernameTaken(un) });
      if (a.error) throw new E(a.error);
      finalUser = a.username;
    } else if (one('SELECT 1 FROM users WHERE username=?', finalUser)) throw new E(`Tên đăng nhập "${finalUser}" đã có người dùng trong lúc chờ xác nhận.`);
    const pass = p.pass || tempPass();
    const id = makeUser({ username: finalUser, name: p.name, role: 'student', pass, must: 1, dob: dobIso(p.dob) });
    run("INSERT INTO members VALUES(?,?,'active',?)", d.class_id, id, now());
    return { ...pubRow(p), username: finalUser, pass };
  }));
  log(u, 'tạo hàng loạt', String(out.filter(r => !r.linked && !r.skipped).length));
  return { rows: out, skipped: out.filter(r => r.skipped).length };
});

/* --- Đổi tên đăng nhập hàng loạt (phần 4, quản trị viên) ---
 * Chloe chốt 20:30: đổi luôn TOÀN BỘ tài khoản học sinh đang có sang quy tắc
 * mới khi công cụ xong. Chloe chốt 21:14: TẤT CẢ tên đăng nhập phải kèm ngày
 * tháng sinh — tài khoản nào chưa có ngày sinh lưu thì KHÔNG đổi tên, liệt
 * kê riêng "cần bổ sung ngày sinh trước khi đổi tên" (giáo viên bổ sung ngày
 * sinh trong danh sách lớp rồi mới đổi — Chloe, 21:16). Ngày sinh hiện chỉ
 * dùng tạm lúc tạo, chưa lưu vào hệ thống nên phần lớn tài khoản đang có sẽ
 * rơi vào nhóm này; renamePreview đọc ngày sinh ĐÃ LƯU (cột `dob` của bảng
 * users) khi cột đó tồn tại — phần lưu ngày sinh do agent khác làm, ở đây chỉ
 * ĐỌC (không tạo cột, không ghi ngày sinh). Chỉ đổi cột username (lớp/bài
 * làm/điểm/mật khẩu giữ nguyên); học sinh nhận thông báo tên mới (bảng
 * notices). Việc đổi tên CHỈ xảy ra khi quản trị bấm xác nhận trong công cụ
 * (chạy một lần sau khi lên web), KHÔNG chạy tự động khi khởi động/triển khai. --- */
migrateRenames();
def('renamePreview', 'a', u => {
  const students = all("SELECT id, name, username, created FROM users WHERE role='student' AND status<>'deleted' ORDER BY created, name"); /* --- Xóa người dùng (tính năng 5): không đổi tên tài khoản đã xóa. --- */
  const hasDobCol = all("PRAGMA table_info(users)").some(c => c.name === 'dob'); // cột do phần lưu ngày sinh thêm; chưa có thì mọi tài khoản đều thiếu ngày sinh
  const savedDob = hasDobCol ? new Map(all("SELECT id, dob FROM users WHERE role='student'").map(r => [r.id, r.dob])) : new Map();
  const rows = computeRenameAll(students.map(s => ({ ...s, dob: savedDob.get(s.id) ?? null, classes: all('SELECT c.name FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=?', s.id).map(c => c.name) })), un => !!one("SELECT 1 FROM users WHERE username=? AND role<>'student'", un) || isAliasActive(un));
  return { rows, total: rows.length, changed: rows.filter(r => r.changed).length, missingDob: rows.filter(r => r.missingDob).length, needsDob: rows.filter(r => r.needsDob).length };
});
/* --- Đổi tên đăng nhập (delta 22:11): dán 2 cột từ Excel (tên cũ, tên mới).
 * Mỗi dòng "tên cũ<TAB>tên mới" (dán từ Excel ra dấu tab; chấp nhận dấu
 * phẩy hoặc chấm phẩy nếu không có tab). Chỉ xem trước + kiểm tra — không
 * đổi gì; đổi tên chạy qua renameApply (đã kiểm tra lại toàn bộ).
 * --- Bổ sung 22:48 (Chloe chốt): tên mới dán tay BẮT BUỘC theo quy tắc
 * ngày sinh — tên đúng tính từ họ tên + ngày sinh ĐÃ LƯU của chính em đó
 * bằng hàm dùng chung (baseFromName/allocateUsername), không viết lại quy
 * tắc. Em chưa có ngày sinh lưu thì báo lỗi, không tự đoán. "Giữ nguyên"
 * (tên cũ = tên mới) vẫn cho qua. Tên đúng tính theo trạng thái hiện tại
 * (hậu tố năm sinh/-2/-3 và các tên sẽ đổi trong cùng đợt): lặp tới khi ổn
 * định vì tên của em dán sai cũng ở lại, làm tên đúng của em khác đổi theo. --- */
def('renamePreviewPaste', 'a', (u, d) => {
  const lines = String(d.text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) throw new E('Chưa dán dòng nào.');
  if (lines.length > 200) throw new E('Mỗi lần tối đa 200 dòng.');
  const hasDobCol = all("PRAGMA table_info(users)").some(c => c.name === 'dob'); // cột do phần lưu ngày sinh thêm; chưa có thì mọi tài khoản đều thiếu ngày sinh
  // Lượt 1: tách cột, tìm học sinh, đánh dấu "giữ nguyên".
  const rows = lines.map(line => {
    const parts = line.split(/\t/).map(s => s.trim());
    const cells = parts.length >= 2 ? parts : line.split(/[,;]/).map(s => s.trim());
    const oldUsername = (cells[0] || '').toLowerCase(), newUsername = (cells[1] || '').toLowerCase();
    const row = { oldUsername, newUsername, id: null, name: '', error: '', unchanged: false };
    if (!oldUsername || !newUsername) { row.error = 'Dòng cần đủ 2 cột: tên cũ, tên mới.'; return row; }
    const ex = one(`SELECT id, username, name${hasDobCol ? ', dob' : ''} FROM users WHERE username=? AND role='student'`, oldUsername);
    if (!ex) { row.error = `Tên cũ "${oldUsername}" không tồn tại.`; return row; }
    row.id = ex.id; row.name = ex.name;
    if (newUsername === oldUsername) { row.unchanged = true; return row; }
    row._ex = ex;
    return row;
  });
  const batchIds = new Set(rows.filter(r => r.id).map(r => r.id));
  // Tên vẫn bị chiếm: tên của em "giữ nguyên" + tên của em sẽ không đổi vì lỗi
  // độc lập với tên (thiếu ngày sinh / thiếu họ tên) — khớp hành vi của computeRenameAll.
  const stayTaken = new Set(rows.filter(r => r.unchanged).map(r => r.oldUsername));
  // Lượt 2: ngày sinh + tên gốc (lỗi ở đây không phụ thuộc vào các dòng khác).
  const cands = [];
  for (const row of rows) {
    if (row.error || row.unchanged || !row._ex) continue;
    const dob = dobFromStored(row._ex.dob);
    if (!dob) { row.error = 'Em chưa có ngày sinh — bổ sung ngày sinh trước khi đổi tên.'; stayTaken.add(row.oldUsername); continue; }
    const base = baseFromName(row._ex.name, dob);
    if (!base) { row.error = 'Thiếu họ tên.'; stayTaken.add(row.oldUsername); continue; }
    row._dob = dob; row._base = base; cands.push(row);
  }
  // Lượt 3: tính tên đúng cho từng em, lặp tới khi ổn định (tên của em dán
  // sai cũng ở lại nên tên đúng của em khác có thể phải thêm hậu tố).
  let again = true;
  while (again) {
    again = false;
    const assigned = new Set(); // tên đúng đã cấp trong đợt này
    const isTaken = un => {
      if (assigned.has(un) || stayTaken.has(un)) return true;
      const holder = one('SELECT id FROM users WHERE username=?', un);
      if (holder && !batchIds.has(holder.id)) return true; // tên của em trong đợt thì được giải phóng
      const ah = one('SELECT user_id FROM username_aliases WHERE old_username=? AND expires_at>?', un, now());
      if (ah && !batchIds.has(ah.user_id)) return true;
      return false;
    };
    for (const row of cands) {
      if (row._nameFail) continue; // đã lỗi tên thì tên cũ ở lại (tên đúng chỉ có thể thêm hậu tố, không bao giờ khớp lại được)
      const a = allocateUsername({ base: row._base, dob: row._dob, isTaken });
      if (a.username === row.newUsername) { assigned.add(a.username); row._expected = a.username; }
      else {
        row.error = `Tên mới "${row.newUsername}" không theo quy tắc ngày sinh — tên đúng phải là "${a.username}".`;
        row._nameFail = true; stayTaken.add(row.oldUsername); again = true;
      }
    }
  }
  for (const row of rows) delete row._ex, row._dob, row._base, row._nameFail, row._expected;
  return { rows, errors: rows.filter(r => r.error).length };
});
def('renameApply', 'a', (u, d) => {
  const rows = d.rows || [];
  if (!rows.length) throw new E('Chưa có tài khoản nào để đổi tên.');
  const batch = uid(), applied = [], skipped = [];
  let unchanged = 0;
  const ids = rows.map(r => String(r.id));
  /* --- Đổi tên (delta 22:11): sao lưu cơ sở dữ liệu trước; sao lưu lỗi thì
     chưa đổi tên nào. --- */
  try { runBackup(true); } catch (e) { throw new E('Sao lưu thất bại, chưa đổi tên tài khoản nào: ' + e.message); }
  /* --- Đổi tên (delta 22:11): không chạy khi có học sinh trong danh sách
     đang làm bài thi (attempt chưa nộp) — chặn cả đợt, báo rõ em nào, bài nào. --- */
  const doing = all(`SELECT DISTINCT u.name, u.username, c.title FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id JOIN users u ON u.id=a.user_id WHERE a.user_id IN (${ids.map(() => '?').join(',')}) AND a.submitted IS NULL`, ...ids);
  if (doing.length) throw new E(`Chưa đổi tên được: ${doing.map(x => `${x.name} (${x.username}) đang làm "${x.title}"`).join('; ')}. Hãy đợi các em nộp bài rồi đổi tên.`);
  tx(() => {
    const byId = new Map(all(`SELECT id, username, name, role FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map(x => [x.id, x]));
    const seenNew = new Set(), todo = [];
    for (const r of rows) {
      const ex = byId.get(String(r.id)), nu = String(r.newUsername || '').trim().toLowerCase();
      if (!ex || ex.role !== 'student') { skipped.push({ id: r.id, reason: 'Tài khoản không còn tồn tại.' }); continue; }
      if (!nameOk(nu)) { skipped.push({ id: r.id, reason: `Tên mới "${nu}" không hợp lệ.` }); continue; }
      if (nu === ex.username) { unchanged++; continue; }
      if (seenNew.has(nu)) { skipped.push({ id: r.id, reason: `Tên mới "${nu}" trùng trong danh sách.` }); continue; }
      const holder = one('SELECT id FROM users WHERE username=?', nu);
      if (holder && holder.id !== ex.id && !byId.has(holder.id)) { skipped.push({ id: r.id, reason: `Tên mới "${nu}" đã có người dùng.` }); continue; }
      const aliasHolder = one('SELECT user_id FROM username_aliases WHERE old_username=? AND expires_at>?', nu, now());
      if (aliasHolder && aliasHolder.user_id !== ex.id) { skipped.push({ id: r.id, reason: `Tên mới "${nu}" đang được giữ cho học sinh vừa đổi tên (30 ngày).` }); continue; }
      seenNew.add(nu); todo.push({ ex, nu });
    }
    if (todo.length) {
      const ph = i => '__rn__' + batch.slice(0, 8) + '_' + i; // tên tạm duy nhất theo đợt
      todo.forEach((t, i) => run('UPDATE users SET username=? WHERE id=?', ph(i), t.ex.id));
      todo.forEach(t => {
        run('UPDATE users SET username=? WHERE id=?', t.nu, t.ex.id);
        /* --- Bí danh tên cũ (delta 22:11): tên cũ còn dùng để đăng nhập 30
           ngày; tên mới vừa nhận thì xóa bí danh cũ của nó (nếu có) vì tên
           đó nay là tên hiện tại, không còn là bí danh. --- */
        run('DELETE FROM username_aliases WHERE old_username=?', t.nu);
        run('INSERT INTO username_aliases(old_username,user_id,new_username,expires_at) VALUES(?,?,?,?)', t.ex.username, t.ex.id, t.nu, now() + ALIAS_MS);
        run('INSERT INTO username_renames(id,batch_id,user_id,old_username,new_username,by_id,at) VALUES(?,?,?,?,?,?,?)', uid(), batch, t.ex.id, t.ex.username, t.nu, u.id, now());
        notify(t.ex.id, 'account', 'Tên đăng nhập của bạn đã đổi', `Tên đăng nhập mới của bạn là ${t.nu}. Mật khẩu không đổi, lớp và bài làm được giữ nguyên.`, 'rename:' + batch + ':' + t.ex.id);
        applied.push({ id: t.ex.id, oldUsername: t.ex.username, newUsername: t.nu });
      });
      log(u, 'đổi tên hàng loạt', batch);
    }
  });
  return { batch_id: batch, applied, skipped, unchanged };
});
def('renameHistory', 'a', u => all(`SELECT r.batch_id, MAX(r.at) at, u2.name by_name, COUNT(*) n, SUM(r.undone) undone FROM username_renames r LEFT JOIN users u2 ON u2.id=r.by_id GROUP BY r.batch_id ORDER BY at DESC LIMIT 20`).map(h => ({ batch_id: h.batch_id, at: h.at, by: h.by_name || '', count: h.n, undone: h.undone })));
def('renameUndo', 'a', (u, d) => {
  const rows = all('SELECT * FROM username_renames WHERE batch_id=? AND undone=0 ORDER BY at', d.batch_id);
  /* --- Đổi tên (delta 22:11): chỉ hoàn tác trong 7 ngày sau đợt đổi tên. --- */
  if (rows.length && now() - rows[0].at > 7 * 864e5) throw new E('Đợt đổi tên này đã quá 7 ngày, không hoàn tác được nữa.');
  const restored = [], skipped = [];
  if (rows.length) {
    const restorable = [];
    for (const r of rows) {
      const holder = one('SELECT id FROM users WHERE username=?', r.old_username);
      if (holder && holder.id !== r.user_id) skipped.push({ id: r.user_id, reason: `Tên cũ ${r.old_username} đã có người dùng khác.` });
      else restorable.push(r);
    }
    if (restorable.length) tx(() => {
      restorable.forEach(r => run('UPDATE users SET username=? WHERE id=?', '__rn__' + String(d.batch_id).slice(0, 8) + '_' + r.user_id.slice(0, 8), r.user_id));
      restorable.forEach(r => {
        run('UPDATE users SET username=? WHERE id=?', r.old_username, r.user_id);
        run('UPDATE username_renames SET undone=1 WHERE id=?', r.id);
        run('DELETE FROM username_aliases WHERE old_username=?', r.old_username); // tên cũ nay lại là tên hiện tại, không còn là bí danh
        notify(r.user_id, 'account', 'Tên đăng nhập của bạn đã được khôi phục', `Tên đăng nhập của bạn trở lại thành ${r.old_username}. Mật khẩu không đổi.`, 'rename-undo:' + d.batch_id + ':' + r.user_id);
        restored.push({ id: r.user_id, username: r.old_username });
      });
    });
    if (restored.length) log(u, 'hoàn tác đổi tên', String(d.batch_id));
  }
  return { restored, skipped };
});

/* ---------- Thư viện và đề ---------- */
const exam = (u, id) => { const e = own(u, 'exams', id); if (e.deleted) deny(); return e; };
const bankOk = (u, e) => e.share === 'approved' && !e.deleted && (u.role !== 'student' || J(e.share_meta).scope === 'student');
def('library', T, u => ({
  folders: all('SELECT * FROM folders WHERE owner=? ORDER BY name', u.id),
  exams: all('SELECT e.id,e.title,e.grade,e.duration,e.folder_id,e.status,e.share,e.updated,json_array_length(e.questions) count,s.name subject FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.owner=? AND e.deleted IS NULL ORDER BY e.updated DESC', u.id),
  files: all("SELECT id,name,size,folder_id,updated FROM files WHERE owner=? AND kind='word' AND deleted IS NULL ORDER BY updated DESC", u.id)
}));
def('saveFolder', T, (u, d) => { const n = str(d.name, 80, 'tên thư mục'); if (d.id) { own(u, 'folders', d.id); run('UPDATE folders SET name=? WHERE id=?', n, d.id); } else run('INSERT INTO folders VALUES(?,?,?)', uid(), u.id, n); });
def('deleteFolder', T, (u, d) => { own(u, 'folders', d.id); tx(() => { run('UPDATE exams SET folder_id=NULL WHERE folder_id=?', d.id); run('UPDATE files SET folder_id=NULL WHERE folder_id=?', d.id); run('DELETE FROM folders WHERE id=?', d.id); }); });
def('moveItem', T, (u, d) => { if (d.folder_id) own(u, 'folders', d.folder_id); const t = d.kind === 'file' ? 'files' : 'exams'; own(u, t, d.id); run(`UPDATE ${t} SET folder_id=? WHERE id=?`, d.folder_id || null, d.id); });
def('renameItem', T, (u, d) => { const n = str(d.name, 200, 'tên'); if (d.kind === 'file') { own(u, 'files', d.id); run('UPDATE files SET name=?,updated=? WHERE id=?', /\.docx?$/i.test(n) ? n : n + '.docx', now(), d.id); } else { exam(u, d.id); run('UPDATE exams SET title=?,updated=? WHERE id=?', n, now(), d.id); } });
function cleanQs(u, list) {
  if (!Array.isArray(list) || list.length > 300) throw new E('Đề tối đa 300 câu.'); const ids = new Set();
  return list.map(q => {
    if (!['mc', 'tf', 'short', 'essay'].includes(q.type)) throw new E('Dạng câu không hợp lệ.'); const big = v => str(v, 20000); let id = String(q.id || ''); if (!/^[\w-]{6,40}$/.test(id) || ids.has(id)) id = uid(); ids.add(id);
    if (q.image && !one("SELECT 1 FROM files WHERE id=? AND kind='img'", q.image)) q.image = null;
    const r = { id, type: q.type, text: String(q.text ?? '').normalize('NFC').slice(0, 20000), explain: big(q.explain), branch: ['ICT', 'CS'].includes(q.branch) ? q.branch : 'common', image: q.image || null };
    // Giữ lại đúng cảnh báo "công thức chưa đọc được" để problems() chặn giao bài
    // (xem grading.mjs); các warn khác chỉ hiện lúc rà soát, không lưu. Sửa chữ
    // trong trình soạn sẽ xóa warn ở client (exam.js) rồi lưu lại không còn warn.
    if (Array.isArray(q.warn) && q.warn.includes('Có công thức hoặc hình cần làm lại')) r.warn = ['Có công thức hoặc hình cần làm lại'];
    // --- Trộn đề (Tính năng 2, 28/12) + Đảo câu nâng cao (Tính năng 3):
    // khóa vị trí + nhóm đoạn chung phải lưu được qua saveExam.
    if (q.locked === true) r.locked = true;
    const stem = String(q.stem ?? '').trim().slice(0, 40); if (stem) r.stem = stem;
    if (q.type === 'mc' || q.type === 'tf') r.options = (Array.isArray(q.options) ? q.options : []).slice(0, 8).map(big);
    if (q.type === 'mc') r.answer = Number.isInteger(q.answer) ? q.answer : null; if (q.type === 'tf') r.answer = (Array.isArray(q.answer) ? q.answer : []).slice(0, 8).map(x => typeof x === 'boolean' ? x : null); if (q.type === 'short') r.answer = str(q.answer, 1000); if (q.type === 'essay') { r.guide = big(q.guide); /* R-022: ô điểm để trống (null/không có/chuỗi rỗng) là "chia đều phần còn lại", KHÔNG phải 0 — Number(null) = 0 trước đây biến câu chưa ghi điểm thành 0 điểm rồi essayPointProblems báo lệch. Chỉ chuỗi số thật mới thành điểm. */ const raw = q.pts, blank = raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === ''), p = blank ? null : Number(raw); r.pts = (p === null || !Number.isFinite(p)) ? null : Math.max(0, Math.min(10, Math.round(p * 100) / 100)); } return r;
  });
}
const cleanG = g => Object.fromEntries(Object.entries(g || {}).filter(([k]) => /^(mc|tf|short|essay)(_ICT|_CS)?$/.test(k)).map(([k, v]) => [k, Math.max(0, Math.min(10, Math.round(Number(v || 0) * 100) / 100)) || 0]));
/* --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): thứ tự phần I → IV. --- */
const TORD = { mc: 0, tf: 1, short: 2, essay: 3 };
def('exam', T, (u, d) => { const e = exam(u, d.id); const qs = normQuestions(J(e.questions)), gs = normGroups(J(e.groups)); return { ...e, questions: qs, groups: gs, share_meta: J(e.share_meta) || {}, subject: one('SELECT name FROM subjects WHERE id=?', e.subject_id)?.name, used: one('SELECT count(DISTINCT contest_id) n FROM sets WHERE exam_id=? AND contest_id IS NOT NULL', e.id).n, source: e.source_file && one('SELECT id,name FROM files WHERE id=? AND deleted IS NULL', e.source_file), problems: examProblems(qs, gs) }; });
def('saveExam', T, (u, d) => {
  const qs = cleanQs(u, d.questions), g = cleanG(d.groups), ready = d.status === 'ready'; const title = str(d.title, 200, 'tên đề');
  // --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): lưu câu theo thứ tự
  // phần I → II → III → IV (sắp xếp ổn định, giữ nguyên thứ tự trong phần).
  // Đề cũ tự xếp lại khi mở soạn / mở làm bài, không bắt làm lại đề. ---
  qs.sort((a, b) => (TORD[a.type] ?? 9) - (TORD[b.type] ?? 9));
  if (ready) { const p = examProblems(qs, g); if (p.length) throw new E(p.slice(0, 6).join('\n')); subj(d.subject_id); }
  if (d.folder_id) own(u, 'folders', d.folder_id); if (d.source_file) own(u, 'files', d.source_file);
  const v = [title, d.subject_id ? subj(d.subject_id) : null, grd(d.grade), int(d.duration, 1, 600, 'Thời gian (phút)'), d.folder_id || null, ready ? 'ready' : 'draft', JSON.stringify(qs), JSON.stringify(g)];
  if (d.id) { const e = exam(u, d.id); if (d.updated && e.updated !== d.updated) throw new E('Đề đã được sửa ở nơi khác. Hãy tải lại trang trước khi lưu.', 409); const t = Math.max(now(), e.updated + 1); run('UPDATE exams SET title=?,subject_id=?,grade=?,duration=?,folder_id=?,status=?,questions=?,groups=?,updated=?,share=? WHERE id=?', ...v, t, ready && e.share === 'approved' ? 'pending' : ready ? e.share : 'none', e.id); return { id: e.id, updated: t, questions: qs }; }
  const id = uid(), t = now(); run('INSERT INTO exams(id,owner,title,subject_id,grade,duration,folder_id,status,questions,groups,source_file,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, ...v, d.source_file || null, t, t); return { id, updated: t, questions: qs };
});
def('draftExam', T, (u, d) => { exam(u, d.id); run("UPDATE exams SET status='draft',share='none',updated=? WHERE id=?", now(), d.id); });
def('copyExam', T, (u, d) => { const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.id); if (!e || (e.owner !== u.id && !adm(u) && !bankOk(u, e))) deny(); const id = uid(), t = now(); run('INSERT INTO exams(id,owner,title,subject_id,grade,duration,status,questions,groups,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, u.id, e.title.slice(0, 180) + ' (bản sao)', e.subject_id, e.grade, e.duration, e.status, JSON.stringify(normQuestions(J(e.questions)).map(q => ({ ...q, id: uid() }))), e.groups, t, t); return { id }; });
def('trashItem', T, (u, d) => { const t = { exam: 'exams', file: 'files', material: 'materials' }[d.kind]; if (!t) deny(); own(u, t, d.id); run(`UPDATE ${t} SET deleted=? WHERE id=?`, now(), d.id); if (t === 'exams') run("UPDATE exams SET share='none' WHERE id=?", d.id); });
def('trash', T, u => [...all("SELECT id,title name,deleted,'exam' kind FROM exams WHERE owner=? AND deleted IS NOT NULL", u.id), ...all("SELECT id,name,deleted,'file' kind FROM files WHERE owner=? AND kind='word' AND deleted IS NOT NULL", u.id), ...all("SELECT id,title name,deleted,'material' kind FROM materials WHERE owner=? AND deleted IS NOT NULL", u.id)].sort((a, b) => b.deleted - a.deleted));
def('restoreItem', T, (u, d) => { const t = { exam: 'exams', file: 'files', material: 'materials' }[d.kind]; if (!t) deny(); own(u, t, d.id); run(`UPDATE ${t} SET deleted=NULL WHERE id=?`, d.id); if (t === 'exams') run("UPDATE exams SET status='draft' WHERE id=?", d.id); });
def('purgeItem', T, (u, d) => { const t = { exam: 'exams', file: 'files', material: 'materials' }[d.kind]; if (!t) deny(); if (!own(u, t, d.id).deleted) deny(); run(`DELETE FROM ${t} WHERE id=?`, d.id); if (t === 'files') run('UPDATE exams SET source_file=NULL WHERE source_file=?', d.id); });
const withProblems = r => r.map(q => ({ ...q, id: uid() }));
def('parseText', T, (u, d) => { const qs = parseQuestions(textLines(String(d.text || '').slice(0, 1e6))); return { questions: withProblems(qs), essayTotal: qs.essayTotal ?? null, partTotals: qs.partTotals || null, totalWarn: qs.totalWarn || null }; });
def('parseWord', T, (u, d) => {
  const f = own(u, 'files', d.id); if (f.kind !== 'word' || f.deleted) deny(); if (/\.doc$/i.test(f.name)) return { name: f.name, questions: [], old: true };
  let r; try { r = readDocx(readFileSync(join(FILES, f.id))); } catch { throw new E('Không đọc được file Word. File có thể bị hỏng hoặc có mật khẩu; hãy mở bằng Word và lưu lại dạng .docx.'); }
  const parsed = parseQuestions(r.lines), essayTotal = parsed.essayTotal ?? null, partTotals = parsed.partTotals || null, totalWarn = parsed.totalWarn || null;
  const ids = {}, qs = parsed.map(q => {
    const imgs = []; const strip = s => String(s).replace(/[\uE000\uE002](\d+)[\uE001\uE003]/g, (_, i) => { imgs.push(+i); return ''; }).trim();
    q.text = strip(q.text); q.options = q.options.map(strip); q.explain = strip(q.explain); if (q.guide) q.guide = strip(q.guide);
    if (imgs.length) { const i = imgs[0]; ids[i] ??= saveBuffer(u, 'img', r.images[i].name, r.images[i].data); if (ids[i]) q.image = ids[i]; else q.warn.push('Ảnh trong câu có định dạng chưa hỗ trợ, hãy chèn lại'); if (imgs.length > 1) q.warn.push('Câu có nhiều ảnh, chỉ giữ ảnh đầu tiên'); } return q;
  });
  const rawText = r.lines.map(l => l.t.replace(/[\uE000\uE002]\d+[\uE001\uE003]/g, '[ảnh]')).join('\n').slice(0, 60000);
  return { name: f.name, questions: withProblems(qs), essayTotal, partTotals, totalWarn, rawText };
});

/* ---------- Kiểm tra đề cũ: tìm chỗ nghi mất chỉ số (H2SO4, m/s2, x2, 10-3).
 * Chỉ GỢI Ý — giáo viên duyệt từng chỗ qua applyFormulaFix, không tự sửa.
 * Đề đã có bài làm: cảnh báo, chỉ đổi chữ trong câu hỏi, điểm giữ nguyên. */
const examAttempts = id => one("SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.exam_id=? AND a.submitted IS NOT NULL", id).n > 0;
def('scanFormulas', T, (u, d) => {
  const list = d.exam_id ? [exam(u, d.exam_id)] : all('SELECT * FROM exams WHERE owner=? AND deleted IS NULL ORDER BY updated DESC LIMIT 50', u.id);
  return list.map(e => {
    const qs = J(e.questions), items = [];
    qs.forEach((q, i) => {
      for (const field of ['text', 'guide', 'explain']) for (const s of scanText(String(q[field] || ''))) items.push({ q: i, field, ...s });
      (q.options || []).forEach((o, j) => { for (const s of scanText(String(o || ''))) items.push({ q: i, field: 'options', opt: j, ...s }); });
    });
    return { id: e.id, title: e.title, status: e.status, hasAttempts: examAttempts(e.id), items: items.slice(0, 200) };
  }).filter(x => x.items.length);
});
def('applyFormulaFix', T, (u, d) => {
  const e = exam(u, d.exam_id), qs = J(e.questions), q = qs[d.q];
  if (!q) deny();
  const cur = d.field === 'options' ? q.options?.[d.opt] : q[d.field];
  if (typeof cur !== 'string') deny();
  // Chỉ cho sửa đúng gợi ý mà scanText tính lại được — chống ghi chữ tùy ý.
  const ok = scanText(cur).some(s => s.at === d.at && s.from === d.from && s.to === d.to);
  if (!ok) throw new E('Gợi ý này không còn khớp với nội dung hiện tại. Hãy quét lại.');
  if (examAttempts(e.id) && !d.confirm) return { needsConfirm: true };
  const next = cur.slice(0, d.at) + d.to + cur.slice(d.at + d.from.length);
  if (d.field === 'options') q.options[d.opt] = next; else q[d.field] = next;
  run('UPDATE exams SET questions=?,updated=? WHERE id=?', JSON.stringify(qs), now(), e.id);
  return { ok: true };
});

/* ---------- Ngân hàng đề ---------- */
def('shareExam', T, (u, d) => {
  const e = adm(u) ? one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.id) : exam(u, d.id);
  if (!e) deny();
  if (d.check) return { activeContests: examActiveContestsCheck(e.id) };
  if (d.cancel) {
    run("UPDATE exams SET share='none' WHERE id=?", e.id);
    log(u, 'gỡ đề khỏi ngân hàng chung', e.id);
    return { share: 'none' };
  }
  if (e.status !== 'ready') throw new E('Đề cần ở trạng thái Sẵn sàng giao bài.');
  if (!['Luyện bài', 'Kiểm tra chương', 'Giữa kỳ', 'Cuối kỳ', 'Khác'].includes(d.kind) || !['teacher', 'student'].includes(d.scope)) throw new E('Thông tin chia sẻ chưa đủ.');
  // Phần 1.2: Đăng trực tiếp lên Ngân hàng đề chung, không chờ duyệt, ghi tên người đăng
  const meta = { topic: str(d.topic, 120), kind: d.kind, book: str(d.book, 60), scope: d.scope, publisher_name: u.name || u.username, publisher_id: u.id, published_at: now() };
  run("UPDATE exams SET share='approved',share_meta=?,updated=? WHERE id=?", JSON.stringify(meta), now(), e.id);
  log(u, 'đăng đề lên ngân hàng chung', e.id);
  return { share: 'approved', publisher_name: meta.publisher_name };
});
def('bank', ANY, u => { const sv = new Set(all("SELECT item_id FROM saved WHERE user_id=? AND kind='exam'", u.id).map(x => x.item_id)); return all("SELECT e.id,e.title,e.grade,e.duration,e.share,e.deleted,e.share_meta,e.updated,json_array_length(e.questions) count,s.name subject,o.name author FROM exams e JOIN users o ON o.id=e.owner LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.share='approved' AND e.deleted IS NULL ORDER BY e.updated DESC").filter(e => bankOk(u, e)).map(e => ({ ...e, meta: J(e.share_meta), share_meta: undefined, saved: sv.has(e.id) })); });
def('bankExam', T, (u, d) => { const e = one('SELECT e.*,o.name author,s.name subject FROM exams e JOIN users o ON o.id=e.owner LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.id=? AND e.deleted IS NULL', d.id); if (!e || !(bankOk(u, e) || (adm(u) && e.share === 'pending'))) deny(); return { ...e, questions: normQuestions(J(e.questions)), groups: normGroups(J(e.groups)), meta: J(e.share_meta) || {} }; });
def('review', 'a', () => ({ exams: all("SELECT e.id,e.title,e.grade,e.share_meta,o.name author,s.name subject,json_array_length(e.questions) count FROM exams e JOIN users o ON o.id=e.owner LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.share='pending' AND e.deleted IS NULL").map(e => ({ ...e, meta: J(e.share_meta) })), reports: all('SELECT r.*,e.title,u.name FROM reports r JOIN exams e ON e.id=r.exam_id JOIN users u ON u.id=r.user_id WHERE r.done=0 ORDER BY r.created DESC') }));
def('reviewExam', 'a', (u, d) => { const e = one("SELECT * FROM exams WHERE id=? AND share IN('pending','approved')", d.id); if (!e) deny(); run('UPDATE exams SET share=?,share_meta=? WHERE id=?', d.ok ? 'approved' : 'rejected', JSON.stringify({ ...J(e.share_meta), note: d.ok ? '' : str(d.note, 500, 'lý do trả lại') }), e.id); log(u, d.ok ? 'duyệt đề' : 'trả lại đề', e.id); });
def('reportExam', ANY, (u, d) => {
  const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.id);
  if (!e) deny();
  limit('rep' + u.id, 20, 36e5);
  const qNo = d.q_no != null && Number.isInteger(Number(d.q_no)) && Number(d.q_no) > 0 ? Number(d.q_no) : null;
  const body = str(d.body, 1000, 'nội dung lỗi');
  run("INSERT INTO reports(id,exam_id,user_id,q_no,body,status,done,created) VALUES(?,?,?,?,?,'open',0,?)", uid(), e.id, u.id, qNo, body, now());
  // Phần 1.3: Gửi thẳng cho giáo viên soạn đề, không gửi lên mục Duyệt đề cũ
  if (e.owner && e.owner !== u.id) {
    notify(e.owner, 'info', `Báo lỗi câu hỏi trong đề “${e.title}”`, `${u.name || 'Học sinh'}${qNo ? ` (Câu ${qNo})` : ''}: ${body.slice(0, 160)}`, 'exam:' + e.id);
  }
  return { ok: true };
});
def('myExamReports', T, (u, d) => myExamReports(u, d || {}));
def('resolveExamReport', T, (u, d) => resolveExamReport(u, d || {}));
def('doneReport', 'a', (u, d) => { run('UPDATE reports SET done=1 WHERE id=?', d.id); });
def('toggleSave', ANY, (u, d) => { if (!['exam', 'material'].includes(d.kind)) deny(); if (d.kind === 'exam') { const e = one('SELECT * FROM exams WHERE id=?', d.id); if (!e || !bankOk(u, e)) deny(); } else material(u, d.id); if (!run('DELETE FROM saved WHERE user_id=? AND kind=? AND item_id=?', u.id, d.kind, d.id).changes) run('INSERT INTO saved VALUES(?,?,?)', u.id, d.kind, d.id); });

/* ---------- Kỳ thi ---------- */
const state = c => { const t = now(); return c.closed || (c.close_at && t >= c.close_at) ? 'closed' : c.open_at && t < c.open_at ? 'soon' : 'open'; };
const contest = (u, id) => own(u, 'contests', id);
/** Các lớp một kỳ thi được giao: dùng bảng contest_classes nếu có; kỳ thi cũ
 * không có dòng nào ở đó thì vẫn dùng cột contests.class_id như trước. */
const classIdsOf = c => { const rows = all('SELECT class_id FROM contest_classes WHERE contest_id=?', c.id); return rows.length ? rows.map(r => r.class_id) : (c.class_id ? [c.class_id] : []); };
const contestClasses = c => { const rows = all('SELECT k.name FROM contest_classes cc JOIN classes k ON k.id=cc.class_id WHERE cc.contest_id=? ORDER BY k.name', c.id).map(r => r.name); return rows.length ? rows : (c.class_name ? [c.class_name] : []); };
function contestRows(u, where, ...p) {
  const st = u.role === 'student';
  // Học sinh không thấy đợt thi bù mà mình không được chỉ định.
  // Kỳ thi có danh sách chỉ định (thi bù, bài ôn thêm cho một nhóm) thì học
  // sinh ngoài danh sách không thấy và không vào được. Kỳ thi thường không có
  // dòng nào trong contest_allow nên không bị ảnh hưởng.
  const hide = st ? ` AND (c.id NOT IN (SELECT contest_id FROM contest_allow) OR c.id IN (SELECT contest_id FROM contest_allow WHERE user_id=?))` : '';
  return all(`SELECT c.*,k.name class_name,(SELECT count(DISTINCT m.user_id) FROM members m WHERE m.status='active' AND (m.class_id=c.class_id OR m.class_id IN (SELECT class_id FROM contest_classes WHERE contest_id=c.id))) members FROM contests c LEFT JOIN classes k ON k.id=c.class_id WHERE ${where}${hide} ORDER BY c.created DESC`, ...p, ...(st ? [u.id] : [])).map(c => {
    const sets = all('SELECT id,title,duration,json_array_length(content) count FROM sets WHERE contest_id=? ORDER BY pos', c.id); const r = { ...c, state: state(c), sets };
    const names = contestClasses(c); if (names.length > 1) r.class_name = names.join(', ');
    if (st) { const a = all("SELECT a.id,a.submitted,a.score,a.set_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest'", c.id, u.id); r.mine = { done: new Set(a.filter(x => x.submitted).map(x => x.set_id)).size, doing: a.find(x => !x.submitted)?.id, best: a.some(x => x.score !== null) ? Math.max(...a.map(x => x.score ?? -1)) : null };
      /* --- Mở đề (28/12): số lượt còn lại theo max_attempts (bài đã nộp
       * đủ bộ đề nhưng còn lượt vẫn hiện để làm lại), nhóm hiển thị, môn
       * và tổng thời gian để Hôm nay / #/ky-thi vẽ đủ danh sách. --- */
      r.mine.submitted = a.filter(x => x.submitted).length;
      r.attemptsLeft = Math.max(0, (Number(c.max_attempts) || 1) - r.mine.submitted);
      r.subject = one('SELECT sub.name FROM sets s LEFT JOIN subjects sub ON sub.id=s.subject_id WHERE s.contest_id=? ORDER BY s.pos LIMIT 1', c.id)?.name || '';
      r.duration = sets.reduce((t, s) => t + (s.duration || 0), 0);
      // --- Giao cho nhiều lớp (Phần A): trạng thái + giờ theo lớp của chính em ---
      const eff = studentEffTimes(u, c); r.my_open = eff.open_at; r.my_close = eff.close_at; r.state = studentState(u, c);
      r.group = r.state === 'closed' ? 'closed' : r.state === 'soon' ? 'soon' : r.mine.doing ? 'doing' : r.mine.done >= (sets.length || 1) ? 'submitted' : 'todo';
      r.classes = classRowsOf(c.id).filter(x => member(u, x.class_id)).map(x => ({ id: x.class_id, name: x.name, open_at: effOpen(c, x), close_at: effClose(c, x), state: classState(c, x) })); }
    else { const b = best(c.id); r.doing = one("SELECT count(DISTINCT a.user_id) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NULL", c.id).n; r.done = b.users; r.avg = b.avg; r.classes = classRowsOf(c.id).map(x => ({ id: x.class_id, name: x.name, open_at: effOpen(c, x), close_at: effClose(c, x), state: classState(c, x) })); }
    return r;
  });
}
function best(cid) { const rows = all("SELECT a.user_id,a.set_id,max(a.score) s FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL GROUP BY a.user_id,a.set_id", cid), v = rows.map(r => r.s).filter(x => x !== null).sort((a, b) => a - b), n = v.length; return { users: new Set(rows.map(r => r.user_id)).size, avg: n ? v.reduce((a, b) => a + b, 0) / n : null, median: n ? (v[(n - 1) >> 1] + v[n >> 1]) / 2 : null, max: n ? v[n - 1] : null, min: n ? v[0] : null, scores: v }; }
def('contests', ANY, u => { sweep(); return u.role === 'student' ? contestRows(u, "(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (SELECT class_id FROM members WHERE user_id=? AND status='active')) OR c.class_id IN (SELECT class_id FROM members WHERE user_id=? AND status='active') OR c.id IN (SELECT s.contest_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.user_id=? AND a.kind='contest'))", u.id, u.id, u.id) : contestRows(u, adm(u) ? '1=1 OR c.owner=?' : 'c.owner=?', u.id); });
def('contest', T, (u, d) => { const c = own(u, 'contests', d.id); return { id: c.id, title: c.title, sets: all('SELECT id,title,content FROM sets WHERE contest_id=? ORDER BY pos', c.id) }; });
/** Một hàm máy chủ chung — danh sách bài đang mở của học sinh (Mở đề,
 * 28/12). Dùng chung cho `home`, `todayData` (qua `home`), `classOverview`,
 * `#/ky-thi` (qua `contests` + trường `group`/`attemptsLeft` ở contestRows).
 * Một kỳ thi chỉ hiện một lần (contestRows trả một dòng/kỳ thi); học sinh
 * nhiều lớp thấy bài của mọi lớp mình đang là thành viên (quyền đã lọc
 * trong `contests`). Bài đã nộp đủ bộ đề nhưng còn lượt (`attemptsLeft>0`)
 * vẫn hiện để làm lại; chỉ ẩn khi đã hết lượt và đã nộp đủ bộ đề.
 * Thứ tự: đang làm dở → sắp hết hạn → chưa làm (không hạn, mới giao
 * trước) → sắp mở → đã nộp còn lượt. */
/** Lọc + xếp hạng bài đang mở (dùng chung cho học sinh thật và bản xem
 * trước của giáo viên — Mở đề bước 4). Thứ tự: đang làm dở → sắp hết hạn
 * → chưa làm (không hạn, mới giao trước) → sắp mở → đã nộp còn lượt. */
function rankOpen(list) {
  const open = list.filter(c => c.state !== 'closed' && (c.mine.doing || c.attemptsLeft > 0 || c.mine.done < c.sets.length));
  const closeOf = c => c.my_close ?? c.close_at ?? null;
  const rank = c => c.mine.doing ? 0 : c.state === 'soon' ? 3 : c.mine.done >= (c.sets.length || 1) ? 4 : closeOf(c) ? 1 : 2;
  return open.sort((a, b) => rank(a) - rank(b) || ((closeOf(a) ?? Infinity) - (closeOf(b) ?? Infinity)) || (b.created - a.created));
}
export function studentOpenContests(u) { return rankOpen(API.contests.fn(u)); }
/** Danh sách bài đang mở của MỘT lớp, nhìn từ phía học sinh của lớp đó
 * (Mở đề bước 4 — "Xem như học sinh"). Dùng đúng hàm của học sinh: lấy
 * hàng qua contestRows ở vai trò học sinh rồi vá giờ/trạng thái theo lớp
 * đang xem, vì học sinh của lớp này thấy giờ riêng của lớp mình (không
 * phải giờ chung). Chỉ đọc: không tạo lượt làm, không trả đáp án (contestRows
 * chỉ lấy id/tiêu đề/thời lượng/số bộ đề của bộ đề).
 * Giới hạn đã biết: bài thi bù / bài ôn thêm chỉ dành cho học sinh trong
 * danh sách cho phép (contest_allow) không hiện trong bản xem trước — giáo
 * viên không nằm trong danh sách đó nên xem trước hiện như một học sinh
 * ngoài danh sách. */
export function studentOpenContestsFor(u, classIds) {
  if (!classIds?.length) return [];
  const ph = classIds.map(() => '?').join(',');
  const rows = contestRows({ ...u, role: 'student' }, `(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id IN (${ph})) OR c.class_id IN (${ph}))`, ...classIds, ...classIds);
  const className = one('SELECT name FROM classes WHERE id=?', classIds[0])?.name || '';
  for (const c of rows) {
    const row = classRowsOf(c.id).find(r => r.class_id === classIds[0]);
    c.my_open = effOpen(c, row); c.my_close = effClose(c, row);
    c.state = classState(c, row);
    c.class_name = className;
    c.classes = [{ id: classIds[0], name: className, open_at: c.my_open, close_at: c.my_close, state: c.state }];
    c.group = c.state === 'closed' ? 'closed' : c.state === 'soon' ? 'soon' : 'todo';
  }
  return rankOpen(rows);
}
/* --- Cập nhật nhanh (Mở đề bước 3, 28/12): phiên bản web đang chạy trên
 * đĩa — đọc lại khi file mobile.js đổi (đổi số phiên bản khi đẩy bản mới). */
let appVerCache = { mtime: 0, v: '' };
function appVersion() {
  try {
    const p = join(ROOT, 'public/js/mobile.js');
    const m = statSync(p).mtimeMs;
    if (m !== appVerCache.mtime) {
      const s = readFileSync(p, 'utf8');
      appVerCache = { mtime: m, v: /APP_VERSION = '([^']+)'/.exec(s)?.[1] || '' };
    }
    return appVerCache.v;
  } catch { return ''; }
}
/** Cập nhật nhanh (Mở đề bước 3, 28/12): số phiên bản dữ liệu của từng lớp
 * của người gọi + phiên bản web hiện tại. Học sinh chỉ nhận lớp mình là
 * thành viên; giáo viên chỉ lớp mình phụ trách (kể cả lớp đã lưu trữ — số
 * đó đổi thì màn hình lớp cũng tải lại cho đúng); quản trị không có lớp. */
def('sync', ANY, u => {
  const ids = u.role === 'student'
    ? all("SELECT class_id FROM members WHERE user_id=? AND status='active'", u.id).map(r => r.class_id)
    : u.role === 'teacher'
      ? all('SELECT id FROM classes WHERE teacher_id=?', u.id).map(r => r.id)
      : [];
  const v = {};
  for (const id of ids) v[id] = classVersion(id);
  return { v, app: appVersion() };
});
/** Xem như học sinh (Mở đề bước 4): giáo viên xem đúng danh sách bài đang
 * mở mà học sinh của lớp này thấy. Chỉ đọc, không tạo lượt làm, không lộ
 * đáp án. Giáo viên chỉ xem được lớp mình phụ trách; quản trị xem mọi lớp. */
def('previewAsStudent', T, (u, d) => {
  const k = one('SELECT * FROM classes WHERE id=?', d.class_id);
  if (!k) deny();
  if (u.role !== 'admin' && k.teacher_id !== u.id) deny();
  const contests = studentOpenContestsFor(u, [k.id]);
  const students = one("SELECT count(*) n FROM members WHERE class_id=? AND status='active'", k.id).n;
  return { class_id: k.id, class_name: k.name, students, contests };
});
const when = v => { if (!v) return null; const n = Number(v); if (!Number.isFinite(n)) throw new E('Thời gian không hợp lệ.'); return n; };
function rules(d) { const o = when(d.open_at), c = when(d.close_at); if (o && c && c <= o) throw new E('Giờ đóng phải sau giờ mở.'); if (!['log', 'full', 'none'].includes(d.monitor)) throw new E('Chế độ giám sát không hợp lệ.'); if (!['after', 'closed', 'never'].includes(d.reveal)) throw new E('Cách công bố đáp án không hợp lệ.'); return [str(d.title, 200, 'tên kỳ thi'), o, c, int(d.max_attempts, 1, 20, 'Số lượt làm'), d.monitor, d.reveal]; }
// --- Đề hôm nay (phần 2): liệt kê cột rõ ràng để thêm cột sets.shuffle không làm vỡ INSERT ---
// --- Trộn đề (Tính năng 2, 28/12): variant = { code, ord } — một mã đề
// thành một bộ đề riêng, tiêu đề ghi rõ mã, thứ tự trộn lưu sẵn trong set. ---
const snap = (e, cid, pos, dur, variant = null) => { const { content, keys } = split(normQuestions(J(e.questions))), id = uid(); run('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos,variant_code,variant_ord) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, cid, e.id, e.updated, variant ? `${e.title} — Mã ${variant.code}` : e.title, e.subject_id, dur || e.duration, JSON.stringify(content), JSON.stringify(keys), e.groups, pos, variant?.code || null, variant ? JSON.stringify(variant.ord) : null); return id; };
def('createContest', T, (u, d) => {
  const [title, o, c, max, mon, rev] = rules(d); if (c && c <= now()) throw new E('Giờ đóng phải ở tương lai.'); if (!d.sets?.length || d.sets.length > 10) throw new E('Vui lòng chọn từ 1 đến 10 bộ đề.');
  // --- Giao cho nhiều lớp (Phần A): chỉ lớp mình phụ trách, chưa lưu trữ; giờ riêng từng lớp ---
  const classes = validateClassIds(u, [...(Array.isArray(d.class_ids) ? d.class_ids : []), ...(d.class_id ? [d.class_id] : [])]);
  const classIds = classes.map(k => k.id);
  const times = parseClassTimes(d);
  for (const [cid] of times) if (!classIds.includes(cid)) throw new E('Giờ riêng chỉ đặt được cho lớp đã chọn.');
  const ex = d.sets.map(s => { const e = exam(u, s.exam_id); if (e.status !== 'ready') throw new E(`Đề "${e.title}" chưa sẵn sàng giao bài.`); let vs = null; if (s.use_variants) { vs = listVariants(u, e.id).variants; if (!vs.length) throw new E(`Đề "${e.title}" chưa có mã đề đã trộn. Hãy mở Đề của tôi → Trộn đề trước.`); } return [e, int(s.duration || e.duration, 1, 600, 'Thời gian làm'), vs]; });
  // --- Lỗi khẩn 30/12: kiểm lúc giao — câu nào không hiển thị được thì báo
  // ngay TRƯỚC khi giao (chưa tạo kỳ thi): id trùng/thiếu, loại câu lạ,
  // trắc nghiệm thiếu phương án, câu thiếu nội dung. Đề 'ready' vốn đã qua
  // examProblems ở saveExam, đây là lớp kiểm tra cuối chống lệch dữ liệu. ---
  const badAssign = [];
  for (const [e] of ex) { const qs = J(e.questions), seenIds = new Set();
    qs.forEach((q, i) => {
      if (!q.id || seenIds.has(q.id)) badAssign.push(`Đề "${e.title}" câu ${i + 1}: trùng hoặc thiếu mã câu`);
      seenIds.add(q.id);
      if (!VALID_QTYPES.has(q.type)) badAssign.push(`Đề "${e.title}" câu ${i + 1}: loại câu không hợp lệ (${q.type || 'trống'})`);
      else if ((q.type === 'mc' || q.type === 'tf') && (!Array.isArray(q.options) || q.options.length < (q.type === 'mc' ? 2 : 4) || q.options.some(o => !String(o).trim()))) badAssign.push(`Đề "${e.title}" câu ${i + 1}: thiếu phương án trả lời`);
      else if (!String(q.text || '').trim()) badAssign.push(`Đề "${e.title}" câu ${i + 1}: thiếu nội dung câu hỏi`);
    });
  }
  if (badAssign.length) throw new E('Đề có câu không hiển thị được, chưa giao bài:\n' + badAssign.slice(0, 10).join('\n'));
  const id = uid(); tx(() => { run('INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,music_off,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, title, classIds[0] || null, uniq(6, 'contests'), o, c, max, !!d.shuffle, mon, rev, d.music_off ? 1 : 0 /* Nhạc nền: giáo viên chọn tắt nhạc khi làm bài này */, now()); for (const cid of classIds) { const t = times.get(cid); run('INSERT INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)', id, cid, t?.open_at ?? null, t?.close_at ?? null); } let pos = 0; for (const [e, t, vs] of ex) { if (vs) for (const v of vs) snap(e, id, pos++, t, v); else snap(e, id, pos++, t); } });
  // --- Làm đề (Phần 1): lưu cấu hình kỳ thi (mẫu, lượt làm, định hướng, công bố riêng từng mục) ---
  if (d.config) saveConfig(id, normalizeConfig(d.config, { reveal: rev, max_attempts: max })); // R-001: config {} lấy theo cột max_attempts
  for (const cid of classIds) notifyMembers(cid, 'contest', `Bài mới: ${title}`, `${u.name} vừa giao bài “${title}”.`, id);
  // --- Cập nhật nhanh (Mở đề bước 3): báo cho học sinh các lớp này biết bài đổi. ---
  bumpClassVersions(classIds);
  // --- Giao bài xong (Mở đề bước 4): trả số lớp + số học sinh thật nhìn thấy. ---
  return { id, classes: classIds.length, students: distinctStudents(classIds).total };
});
def('updateContest', T, (u, d) => {
  const x = contest(u, d.id), [title, o, c, max, mon, rev] = rules(d);
  // --- Giao cho nhiều lớp (Phần A): giờ riêng từng lớp + hạn nộp theo lớp của từng em ---
  const times = Array.isArray(d.class_times) ? parseClassTimes(d) : null;
  if (times) for (const [cid] of times) if (!classRowsOf(x.id).some(r => r.class_id === cid)) throw new E('Giờ riêng chỉ đặt được cho lớp đã được giao.');
  tx(() => {
    run('UPDATE contests SET title=?,open_at=?,close_at=?,max_attempts=?,monitor=?,reveal=? WHERE id=?', title, o, c, max, mon, rev, x.id);
    /* --- Nhạc nền: chỉ đổi cờ tắt nhạc khi client gửi kèm (modal Cài đặt
     * kỳ thi không gửi music_off nên không được reset cờ về 0). --- */
    if (d.music_off !== undefined) run('UPDATE contests SET music_off=? WHERE id=?', d.music_off ? 1 : 0, x.id);
    // --- Làm đề (Phần 1): đổi cấu hình chỉ áp dụng cho lượt làm mới; lượt đang làm giữ bản chụp cũ ---
    // R-001: config gửi lên không ghi lượt làm thì lấy theo cột max_attempts;
    // modal "Cài đặt kỳ thi" chỉ đổi cột (không gửi config) nên đồng bộ luôn
    // lượt làm trong cấu hình đã lưu theo cột mới, kẻo sửa cột mà không có hiệu lực.
    if (d.config) saveConfig(x.id, normalizeConfig(d.config, { reveal: rev, max_attempts: max }));
    else { const row = one('SELECT config FROM contest_config WHERE contest_id=?', x.id); if (row) saveConfig(x.id, { ...normalizeConfig(JSON.parse(row.config || '{}'), { reveal: rev }), max_attempts: max }); }
    if (times) for (const [cid, t] of times) run('UPDATE contest_classes SET open_at=?,close_at=? WHERE contest_id=? AND class_id=?', t.open_at, t.close_at, x.id, cid);
    const xc = one('SELECT * FROM contests WHERE id=?', x.id);
    for (const a of all("SELECT a.id,a.started,s.duration FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NULL", x.id)) {
      /* --- Chờ chấm C (B): hạn của bài đang làm tính từ phiên đang mở
       *  (xem setExtraTime) — đổi giờ kỳ thi không kéo deadline về quá khứ
       *  với bài đã mở lại. Bài bắt đầu sau đó vẫn dùng hạn mới. --- */
      const base = deadlineBase(a); // --- Chờ chấm C: hạn tính từ phiên đang mở / giờ mở lại, không dùng started gốc ---
      run('UPDATE attempts SET deadline=? WHERE id=?', Math.min(base + a.duration * 6e4, studentCloseCap({ id: a.user_id, role: 'student' }, xc) ?? Infinity), a.id);
    }
  });
  // --- Cập nhật nhanh (Mở đề bước 3): giờ/hạn/lượt đổi thì màn hình học sinh tải lại. ---
  bumpClassVersions(classRowsOf(x.id).map(r => r.class_id));
});
// --- Giao cho nhiều lớp (Phần A): đóng cho một lớp (d.class_id) hoặc tất cả ---
def('closeContest', T, (u, d) => {
  const c = contest(u, d.id);
  if (d.class_id) {
    const row = one('SELECT * FROM contest_classes WHERE contest_id=? AND class_id=?', c.id, d.class_id);
    if (!row) throw new E('Lớp này không được giao kỳ thi.');
    const k = one('SELECT * FROM classes WHERE id=?', d.class_id);
    if (!adm(u) && k.teacher_id !== u.id) deny();
    run('UPDATE contest_classes SET closed=? WHERE contest_id=? AND class_id=?', now(), c.id, d.class_id);
    bumpClassVersion(d.class_id); // --- Cập nhật nhanh (Mở đề bước 3) ---
    // Bài đang làm của em chỉ thuộc lớp vừa đóng thì được nộp; em còn lớp
    // khác đang mở trong kỳ thi này thì vẫn làm tiếp.
    const openIds = classRowsOf(c.id).filter(r => classState(c, r) === 'open').map(r => r.class_id);
    for (const a of all("SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NULL", c.id)) {
      if (!one("SELECT 1 FROM members WHERE user_id=? AND status='active' AND class_id=?", a.user_id, d.class_id)) continue;
      if (openIds.some(id => one("SELECT 1 FROM members WHERE user_id=? AND status='active' AND class_id=?", a.user_id, id))) continue;
      finish(a, 'closed', now());
    }
    log(u, 'đóng kỳ thi cho một lớp', c.id); return { class_id: d.class_id };
  }
  run('UPDATE contests SET closed=? WHERE id=?', now(), c.id);
  bumpClassVersions(classRowsOf(c.id).map(r => r.class_id)); // --- Cập nhật nhanh (Mở đề bước 3) ---
  for (const a of all('SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.submitted IS NULL', c.id)) finish(a, 'closed', now());
  log(u, 'đóng kỳ thi', c.id);
});
def('deleteContest', T, (u, d) => { const c = contest(u, d.id); const ids = classRowsOf(c.id).map(r => r.class_id); run('DELETE FROM contests WHERE id=?', c.id); bumpClassVersions(ids); log(u, 'xóa kỳ thi', c.id); });

/* ---------- Giao cho nhiều lớp (Phần A) ----------
 * Xem trước khi giao (tóm tắt "Giao cho N lớp, M học sinh" — em học nhiều
 * lớp chỉ đếm một lần), nhóm lớp hay dùng, và thêm/bớt lớp sau khi giao. */
def('contestPreview', T, (u, d) => {
  const classes = validateClassIds(u, d.class_ids);
  const ids = classes.map(k => k.id);
  const { per, total } = distinctStudents(ids);
  return { classes: classes.map(k => ({ id: k.id, name: k.name, grade: k.grade, students: per.find(p => p.class_id === k.id)?.n || 0 })), total, text: `Giao cho ${ids.length} lớp, ${total} học sinh` };
});
def('classGroups', T, u => all('SELECT * FROM class_groups WHERE owner=? ORDER BY created DESC', u.id).map(g => ({ ...g, classes: J(g.classes) })));
def('saveClassGroup', T, (u, d) => {
  const name = str(d.name, 80, 'tên nhóm');
  const classes = validateClassIds(u, d.class_ids);
  if (!classes.length) throw new E('Hãy chọn ít nhất một lớp.');
  const ids = classes.map(k => k.id);
  if (d.id) { const g = one('SELECT * FROM class_groups WHERE id=?', d.id); if (!g || g.owner !== u.id) deny(); run('UPDATE class_groups SET name=?,classes=? WHERE id=?', name, JSON.stringify(ids), d.id); return { id: d.id }; }
  const id = uid(); run('INSERT INTO class_groups VALUES(?,?,?,?,?)', id, u.id, name, JSON.stringify(ids), now()); return { id };
});
def('deleteClassGroup', T, (u, d) => { const g = one('SELECT * FROM class_groups WHERE id=?', d.id); if (!g || g.owner !== u.id) deny(); run('DELETE FROM class_groups WHERE id=?', d.id); });
def('contestClasses', T, (u, d) => {
  const c = contest(u, d.id);
  return { contest_id: c.id, title: c.title, classes: classRowsOf(c.id).map(r => {
    const s = classContestStats(r.class_id, c.id);
    const attempts = one("SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL AND a.user_id IN (SELECT user_id FROM members WHERE class_id=? AND status='active')", c.id, r.class_id).n;
    return { class_id: r.class_id, name: r.name, grade: r.grade, open_at: r.open_at, close_at: r.close_at, closed: !!r.closed, state: classState(c, r), members: s.members, done: s.done, avg: s.avg, attempts };
  }) };
});
def('setContestClasses', T, (u, d) => {
  const c = contest(u, d.id);
  const classes = validateClassIds(u, (d.classes || []).map(x => x.class_id));
  const times = parseClassTimes({ class_times: d.classes });
  const ids = classes.map(k => k.id);
  const cur = classRowsOf(c.id);
  const removed = cur.filter(r => !ids.includes(r.class_id));
  if (removed.length && !d.confirm) {
    // Bớt lớp đã có bài nộp thì báo trước số bài; bài đã nộp vẫn giữ nguyên.
    const warn = removed.map(r => ({ class_id: r.class_id, name: r.name, attempts: one("SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL AND a.user_id IN (SELECT user_id FROM members WHERE class_id=? AND status='active')", c.id, r.class_id).n })).filter(w => w.attempts > 0);
    if (warn.length) return { warn };
  }
  tx(() => {
    run('DELETE FROM contest_classes WHERE contest_id=?', c.id);
    for (const k of classes) { const t = times.get(k.id); run('INSERT INTO contest_classes(contest_id,class_id,open_at,close_at) VALUES(?,?,?,?)', c.id, k.id, t?.open_at ?? null, t?.close_at ?? null); }
    run('UPDATE contests SET class_id=? WHERE id=?', ids[0] || null, c.id);
  });
  for (const k of classes) notifyMembers(k.id, 'contest', `Bài mới: ${c.title}`, `${u.name} vừa giao bài “${c.title}”.`, c.id);
  // --- Cập nhật nhanh (Mở đề bước 3): cả lớp cũ (bị bớt) và lớp mới đều cần tải lại. ---
  bumpClassVersions([...cur.map(r => r.class_id), ...ids]);
  log(u, 'đổi lớp của kỳ thi', c.id); return { classes: ids, students: distinctStudents(ids).total };
});

/* ---------- Làm bài ---------- */
const setOf = id => one('SELECT s.*,c.owner c_owner,c.class_id,c.reveal,c.closed,c.close_at,c.open_at,c.monitor,COALESCE(c.shuffle, s.shuffle, 0) AS shuffle,c.max_attempts,c.title c_title,c.code FROM sets s LEFT JOIN contests c ON c.id=s.contest_id WHERE s.id=?', id);
export function finish(a, reason, at) {
  const s = setOf(a.set_id), r = grade(J(s.content), J(s.answers), J(s.groups), J(a.saved), a.branch, J(a.manual));
  const done = run('UPDATE attempts SET submitted=?,reason=?,score=?,auto=?,correct=?,total=? WHERE id=? AND submitted IS NULL', at, reason, r.score, r.auto, r.correct, r.total, a.id);
  /* --- Chờ chấm C (B): đóng phiên đang mở tại đúng mốc nộp/hết giờ (at),
   *  không phải lúc sweep chạy — thời gian làm không tính lúc bài đã đóng. --- */
  if (done.changes) { try { closeSession(a.id, at, reason); } catch (e) { console.error('close session', e); } }
  /* ---- Bảng vàng (phần 2): cộng điểm làm đề nghiêm túc, không chặn nộp bài ---- */
  try { maybeAwardExam({ ...a, submitted: at }, s, r); } catch (e) { console.error('golden exam award', e); }
  /* ---- Bảng Chăm học (phần 4): nộp đề hôm nay thì bỏ đệm bảng Chăm học ---- */
  if (a.kind === 'daily') { try { bustRankCache(); } catch (e) { console.error('rank cache bust', e); } }
}
export function sweep() { maybeDailyBackup(); /* --- Xóa người dùng (tính năng 5): báo trước 3 ngày + tự xóa sau 30 ngày (lỗi không chặn sweep) --- */ try { sweepTrashUsers(); } catch (e) { console.error('trash sweep', e); } /* --- Bản lưu chia lại nhóm Collab (mục 1, 28/12): tự xóa bản lưu quá 30 ngày (lỗi không chặn sweep) --- */ try { sweepCollabSnapshots(); } catch (e) { console.error('collab snapshot sweep', e); } /* --- Trạng thái hoạt động: xóa chi tiết theo ngày quá 12 tháng (lỗi không chặn sweep) --- */ try { pruneActivity(); } catch (e) { console.error('activity prune', e); } /* --- Chuỗi học tập (phần 5): nhắc giữ chuỗi 19:00–20:30, tối đa 1 lần/ngày (lỗi không chặn sweep) --- */ try { sweepStreakReminders(); } catch (e) { console.error('streak remind sweep', e); } /* --- Bỏ "Đề hôm nay" (28/12): không còn tự tạo bộ đề lúc nửa đêm — ensureDailySets() đã gỡ khỏi sweep; bộ đề cũ vẫn giữ trong DB, chỉ không tạo thêm. --- */ for (const a of all('SELECT * FROM attempts WHERE submitted IS NULL AND deadline+?<?', GRACE, now())) finish(a, 'timeout', a.deadline); }
const fresh = id => { let a = one('SELECT * FROM attempts WHERE id=?', id); if (a && !a.submitted && now() > a.deadline + GRACE) { finish(a, 'timeout', a.deadline); a = one('SELECT * FROM attempts WHERE id=?', id); } return a; };
/** Xếp lại danh sách phần theo thứ tự phần đã đảo của lượt làm (ord.po);
 * lượt cũ không có po thì giữ thứ tự I→IV. */
const orderParts = (parts, po) => {
  if (!Array.isArray(po) || !po.length) return parts;
  const at = k => { const i = po.indexOf(k); return i < 0 ? 99 : i; };
  return [...parts].sort((a, b) => at(a.part) - at(b.part));
};
function begin(u, s, kind, branch, deadline, cfg = null) {
  const cur = one('SELECT * FROM attempts WHERE set_id=? AND user_id=? AND kind=? AND submitted IS NULL', s.id, u.id, kind);
  if (cur && !fresh(cur.id).submitted) { ensureSession(cur.id); return { id: cur.id }; } // --- Chờ chấm C (B): bài đang mở thì KHÔNG tạo phiên mới (tải lại/đổi máy vẫn là một phiên); chỉ tạo khi chưa có phiên mở (vừa mở lại) ---
  const qs = J(s.content), br = branches(qs); if (br.length === 2 && !br.includes(branch)) throw new E('Vui lòng chọn nhánh ICT hoặc CS.');
  // --- Trộn đề (Tính năng 2, 28/12): bộ đề đã có thứ tự trộn sẵn
  // (variant_ord) thì dùng đúng thứ tự đó, bỏ qua đảo theo lượt — mỗi mã
  // đề cố định một thứ tự, mọi học sinh cùng mã thấy cùng thứ tự. ---
  const vo = s.variant_ord ? J(s.variant_ord) : null;
  if (vo) {
    const act = new Set(activeQs(qs, branch).map(q => q.id));
    const list = vo.q.filter(id => act.has(id)), o = {};
    for (const [qid, p] of Object.entries(vo.o || {})) if (act.has(qid)) o[qid] = p;
    const id = uid(); run('INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,ord,branch,config) VALUES(?,?,?,?,?,?,?,?,?)', id, s.id, u.id, kind, now(), deadline, JSON.stringify({ q: list, o }), br.length === 2 ? branch : null, cfg ? JSON.stringify(cfg) : null); return { id };
  }
  // --- Đảo câu nâng cao (Tính năng 3, 28/12): đảo trong từng phần, khóa vị
  // trí, khối đoạn chung, phương án khóa, không đảo câu nhắc tới chữ; thứ tự
  // lưu vào attempts.ord (q, o, po) nên mỗi học sinh cố định một thứ tự.
  // Chấm vẫn theo mã câu/mã phương án gốc (client lưu chỉ số gốc o.i). ---
  const ord = shuffleAttemptOrder(qs, branch, cfg, s.shuffle);
  const id = uid(); run('INSERT INTO attempts(id,set_id,user_id,kind,started,deadline,ord,branch,config) VALUES(?,?,?,?,?,?,?,?,?)', id, s.id, u.id, kind, now(), deadline, JSON.stringify(ord), br.length === 2 ? branch : null, cfg ? JSON.stringify(cfg) : null);
  ensureSession(id); // --- Chờ chấm C (B): phiên làm đầu tiên, started = giờ máy chủ ---
  return { id };
}
function gate(u, c) {
  if (!c) throw new E('Mã không đúng, hoặc bài này dành riêng cho lớp khác.', 404);
  if (u.role !== 'student') { if (c.owner !== u.id && !adm(u)) throw new E('Mã không đúng, hoặc bài này dành riêng cho lớp khác.', 404); return c; }
  const ids = classIdsOf(c);
  if (ids.length && !ids.some(id => member(u, id))) throw new E('Mã không đúng, hoặc bài này dành riêng cho lớp khác.', 404);
  if (one('SELECT 1 FROM contest_allow WHERE contest_id=?', c.id) && !one('SELECT 1 FROM contest_allow WHERE contest_id=? AND user_id=?', c.id, u.id)) throw new E('Mã không đúng, hoặc bài này dành riêng cho lớp khác.', 404);
  return c;
}
/* --- Trộn đề (Tính năng 2, 28/12): học sinh chỉ thấy đúng bộ đề mang mã
 * của mình trong mỗi đề đã trộn; giáo viên thấy mọi mã. --- */
function variantSetsFor(u, c, sets) {
  if (u.role !== 'student') return sets;
  const out = [], doneExam = new Set();
  for (const s of sets) {
    if (!s.variant_code) { out.push(s); continue; }
    if (doneExam.has(s.exam_id)) continue;
    doneExam.add(s.exam_id);
    const mine = sets.find(x => x.id === assignedSetId(c.id, s.exam_id, u.id));
    if (mine) out.push(mine);
  }
  return out;
}
def('contestInfo', ANY, (u, d) => {
  limit('ci' + u.id, 60, 3e5); const c = gate(u, one('SELECT c.*,t.name teacher,k.name class_name FROM contests c JOIN users t ON t.id=c.owner LEFT JOIN classes k ON k.id=c.class_id WHERE c.code=?', String(d.code || '').trim().toUpperCase()));
  // --- Giao cho nhiều lớp (Phần A): giờ + trạng thái theo lớp của người xem ---
  const rows = classRowsOf(c.id), mine = u.role === 'student' ? rows.filter(x => member(u, x.class_id)) : rows;
  const classes = mine.map(x => ({ id: x.class_id, name: x.name, open_at: effOpen(c, x), close_at: effClose(c, x), state: classState(c, x) }));
  const eff = studentEffTimes(u, c);
  // --- Làm đề (Phần 1): cấu hình hiệu lực của kỳ thi ---
  const cfg = configOf(c);
  // --- Làm đề (Phần 2): định hướng ấn định cho người xem (nếu có) ---
  const myClasses = u.role === 'student' ? classIdsOf(c).filter(id => member(u, id)) : [];
  const fixedBranch = u.role === 'student' ? branchFor(cfg, myClasses) : null;
  return { id: c.id, title: c.title, code: c.code, teacher: c.teacher, class_name: c.class_name, open_at: eff.open_at, close_at: eff.close_at, monitor: c.monitor, reveal: c.reveal, max: cfg.max_attempts, config: cfg, mode: cfg.mode, fixedBranch, state: u.role === 'student' ? studentState(u, c) : state(c), student: u.role === 'student', classes, my_open: eff.open_at, my_close: eff.close_at, takeErrors: u.role === 'student' ? undefined : all('SELECT e.at,e.qpos,e.kind,e.message,x.name student FROM take_errors e LEFT JOIN users x ON x.id=e.user_id WHERE e.contest_id=? ORDER BY e.at DESC LIMIT 10', c.id), sets: variantSetsFor(u, c, all('SELECT id,exam_id,title,duration,content,groups,variant_code FROM sets WHERE contest_id=? ORDER BY pos', c.id)).map(s => { const q = J(s.content), g = J(s.groups), b = branches(q), a = all("SELECT id,submitted,score,deadline FROM attempts WHERE set_id=? AND user_id=? AND kind='contest' ORDER BY started", s.id, u.id).map(x => fresh(x.id)); const doing = a.find(x => !x.submitted); return { id: s.id, title: s.title, variant_code: s.variant_code || null, duration: s.duration, count: activeQs(q, b[0]).length, counts: branchCounts(q), scale: scaleWordsSrv(q, g), branchScales: b.length === 2 ? { ICT: scaleWordsSrv(q, g, 'ICT'), CS: scaleWordsSrv(q, g, 'CS') } : null, branches: b.length === 2 ? b : [], parts: typePartGroups(q, g, b.length === 2 ? 'max' : null), branchParts: b.length === 2 ? { ICT: typePartGroups(q, g, 'ICT'), CS: typePartGroups(q, g, 'CS') } : null, used: a.filter(x => x.submitted).length, doing: doing?.id, doingLeft: doing ? Math.max(0, Math.ceil((doing.deadline - now()) / 6e4)) : null, final: finalScore(a.filter(x => x.submitted), cfg.score_mode), attempts: a.filter(x => x.submitted).map(x => ({ id: x.id, score: x.score, submitted: x.submitted })) }; }) };
});
def('startAttempt', S, (u, d) => {
  let s = setOf(d.set_id); if (!s?.contest_id) deny(); const c = gate(u, one('SELECT * FROM contests WHERE id=?', s.contest_id)), st = studentState(u, c); if (!d.agree) throw new E('Vui lòng xác nhận đã đọc thông tin trước khi bắt đầu.');
  // --- Trộn đề (Tính năng 2, 28/12): bộ đề đã trộn thì học sinh chỉ làm
  // đúng mã của mình — kể cả khi client gửi set_id của mã khác (link cũ). ---
  if (s.variant_code) { const mine = assignedSetId(s.contest_id, s.exam_id, u.id); if (mine && mine !== s.id) s = setOf(mine); }
  if (st === 'soon') throw new E('Kỳ thi chưa mở.'); if (st === 'closed') throw new E('Kỳ thi đã đóng.');
  // --- Làm đề (Phần 1): định hướng ấn định, vào trễ, chờ giữa hai lượt, giới hạn lượt ---
  const cfg = configOf(c), eff = studentEffTimes(u, c), myClasses = classIdsOf(c).filter(id => member(u, id));
  if (cfg.late_min != null && eff.open_at != null && now() > eff.open_at + cfg.late_min * 6e4 && !one("SELECT 1 FROM attempts WHERE set_id=? AND user_id=? AND kind='contest'", s.id, u.id)) throw new E(`Đã quá thời gian cho vào trễ (${cfg.late_min} phút sau giờ mở).`);
  const branch = branchFor(cfg, myClasses) || d.branch;
  return tx(() => { const cur = one("SELECT id FROM attempts WHERE set_id=? AND user_id=? AND kind='contest' AND submitted IS NULL", s.id, u.id); if (cur && !fresh(cur.id).submitted) { ensureSession(cur.id); /* --- Chờ chấm C (B): vào lại bài đang mở (vừa mở lại) cũng tạo phiên mới — đường này trước đây trả về thẳng mà không gọi begin(), nên phiên làm tiếp không được tạo và thời gian làm bị tính thiếu. --- */ return { id: cur.id }; } const done = all("SELECT submitted,score FROM attempts WHERE set_id=? AND user_id=? AND kind='contest' AND submitted IS NOT NULL ORDER BY submitted DESC", s.id, u.id); const cap = cfg.max_attempts; if (cap != null && done.length >= cap) throw new E('Bạn đã dùng hết lượt làm.'); if (cfg.wait_min > 0 && done.length && done[0].submitted + cfg.wait_min * 6e4 > now()) throw new E(`Hãy nghỉ ${cfg.wait_min} phút trước lượt làm tiếp theo.`); const extra = one('SELECT minutes FROM contest_extras WHERE contest_id=? AND user_id=?', s.contest_id, u.id)?.minutes || 0; return begin(u, s, 'contest', branch, Math.min(now() + (s.duration + extra) * 6e4, studentCloseCap(u, c) ?? Infinity), cfg); });
});
const linked = id => all('SELECT m.* FROM materials m WHERE m.public=1 AND m.deleted IS NULL').some(m => J(m.links).some(l => l.kind === 'exam' && l.id === id));
def('practiceInfo', ANY, (u, d) => { const e = practiceExam(u, d.id), q = J(e.questions), g = J(e.groups), b = branches(q), open = one("SELECT a.id,a.deadline FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.exam_id=? AND a.user_id=? AND a.kind IN('practice','trial') AND a.submitted IS NULL ORDER BY a.started DESC", e.id, u.id); return { id: e.id, title: e.title, duration: e.duration, count: activeQs(q, b[0]).length, counts: branchCounts(q), scale: scaleWordsSrv(q, g), branchScales: b.length === 2 ? { ICT: scaleWordsSrv(q, g, 'ICT'), CS: scaleWordsSrv(q, g, 'CS') } : null, branches: b.length === 2 ? b : [], parts: typePartGroups(q, g, b.length === 2 ? 'max' : null), branchParts: b.length === 2 ? { ICT: typePartGroups(q, g, 'ICT'), CS: typePartGroups(q, g, 'CS') } : null, doing: open?.id, doingLeft: open ? Math.max(0, Math.ceil((open.deadline - now()) / 6e4)) : null, history: all("SELECT a.id,a.score,a.submitted FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.exam_id=? AND a.user_id=? AND a.kind IN('practice','trial') AND a.submitted IS NOT NULL ORDER BY a.submitted DESC LIMIT 10", e.id, u.id) }; });
// --- Làm đề (Phần 3): kiểm tra từng câu — chỉ ở chế độ Luyện tập, chỉ đúng 1 câu của chính lượt làm ---
def('checkAnswer', S, (u, d) => {
  const a = mine(u, d.id); if (a.submitted) throw new E('Bài đã nộp.');
  const cfg = a.config ? J(a.config) : null, mode = a.kind === 'contest' ? cfg?.mode : 'practice';
  if (mode !== 'practice') throw new E('Chế độ Thi không cho kiểm tra từng câu. Hãy nộp bài rồi xem kết quả theo lịch công bố.');
  const s = setOf(a.set_id), qs = J(s.content), keys = J(s.answers), q = qs.find(x => x.id === d.qid);
  if (!q || !J(a.ord).q.includes(q.id)) deny();
  if (q.type === 'essay') return { pending: true, note: 'Câu tự luận chờ giáo viên chấm.' };
  const saved = J(a.saved)[q.id], pct = percent(q, keys[q.id], saved);
  const g = q.type + (q.branch && q.branch !== 'common' ? '_' + q.branch : ''), groups = J(s.groups), n = qs.filter(x => x.type === q.type && (x.branch || 'common') === (q.branch || 'common')).length;
  return { pct, correct: pct === 100, partial: pct > 0 && pct < 100, max: Math.round(Number(groups[g] || 0) / Math.max(1, n) * 100) / 100, pts: Math.round(Number(groups[g] || 0) / Math.max(1, n) * pct) / 100, explain: keys[q.id]?.explain || q.explain || '' };
});
/* --- "Đề của tôi" (27/12): đề trong bộ đề thì học sinh được luyện — bộ đề
 * chia sẻ bằng link (setDetail không kiểm tra chủ sở hữu), nên thành viên
 * của bộ đề cũng là một cách "được xem đề" như ngân hàng/liên kết học liệu.
 * Không có điều này, học sinh bấm "Bắt đầu luyện" trong bộ đề sẽ 404. --- */
const inExamSet = id => all('SELECT items FROM exam_sets').some(r => { try { return (JSON.parse(r.items) || []).some(it => it.exam_id === id); } catch { return false; } });
function practiceExam(u, id) { const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', id); if (!e || e.status !== 'ready' || !(e.owner === u.id || adm(u) || bankOk(u, e) || linked(e.id) || inExamSet(e.id))) deny(); return e; }
def('startPractice', ANY, (u, d) => { const e = practiceExam(u, d.id); return tx(() => { const s = one('SELECT id FROM sets WHERE exam_id=? AND contest_id IS NULL AND ver=?', e.id, e.updated)?.id || snap(e, null, 0); return begin(u, setOf(s), u.role === 'student' ? 'practice' : 'trial', d.branch, now() + e.duration * 6e4); }); });
const mine = (u, id) => { const a = fresh(id); if (!a || a.user_id !== u.id) deny(); return a; };
/* --- Lỗi khẩn 30/12 (khan-lamde): một id lạ trong attempts.ord từng làm sập
 * 500 cả trang làm bài lẫn trang kết quả (q = undefined → q.options ném
 * TypeError). renderableQs() KHÔNG BAO GIỜ ném vì một id lỗi: id lạ, loại
 * câu lạ, hoặc câu trắc nghiệm thiếu phương án thì thành mục broken giữ đúng
 * vị trí (pos) để giao diện chỉ báo lỗi ở đúng câu đó; các câu khác vẫn hiện.
 * Không trả đáp án (keys) — chỉ nội dung câu như split() đã tách. --- */
const VALID_QTYPES = new Set(['mc', 'tf', 'short', 'essay']);
const renderableQs = (content, o) => {
  const by = new Map((Array.isArray(content) ? content : []).map(q => [q.id, q])), questions = [], broken = [];
  const ids = Array.isArray(o?.q) ? o.q : [];
  ids.forEach((id, i) => {
    const q = by.get(id);
    const why = !q ? 'missing' : !VALID_QTYPES.has(q.type) ? 'type' : ((q.type === 'mc' || q.type === 'tf') && !Array.isArray(q.options)) ? 'options' : null;
    if (why) { const b = { id, broken: true, pos: i + 1, why }; questions.push(b); broken.push(b); return; }
    const optsArr = Array.isArray(q.options) ? q.options : [];
    const p = Array.isArray(o.o?.[id]) ? o.o[id].filter(j => Number.isInteger(j) && j >= 0 && j < optsArr.length) : null;
    const ord = p?.length ? p : optsArr.map((_, j) => j);
    if ((q.type === 'mc' || q.type === 'tf') && !ord.length) { const b = { id, broken: true, pos: i + 1, why: 'options' }; questions.push(b); broken.push(b); return; }
    questions.push({ ...q, options: ord.map(j => ({ i: j, t: optsArr[j] })) });
  });
  return { questions, broken };
};
const goodCount = qs => qs.filter(q => !q.broken).length;
def('attempt', ANY, (u, d) => {
  const a = mine(u, d.id), s = setOf(a.set_id); if (a.submitted) return { submitted: true };
  const o = J(a.ord), content = J(s.content), { questions, broken } = renderableQs(content, o);
  // --- Làm đề (Phần 1): bản chụp cấu hình của lượt làm (đã khóa), hoặc cấu hình hiện tại của kỳ thi ---
  const cfg = a.config ? J(a.config) : (s.contest_id ? configOf({ id: s.contest_id, reveal: s.reveal, max_attempts: s.max_attempts }) : { ...DEFAULT_CONFIG, mode: 'practice' });
  // --- Lỗi khẩn 30/12: chỉ bắt đầu tính giờ khi câu hỏi đã hiện. Lần đầu
  // tải được đề thì ghi loaded_at và cộng lại khoảng từ lúc bắt đầu tới lúc
  // câu hiện (tối đa 5 phút) — học sinh không mất giờ vì đề tải lỗi. ---
  let deadline = a.deadline;
  let minSubmitAt = a.min_submit_at ?? null;
  if (!a.loaded_at && goodCount(questions) > 0) {
    const tLoad = now();
    const gap = Math.max(0, Math.min(tLoad - a.started, 300000));
    deadline = a.deadline + gap;
    if (a.kind === 'contest') {
      const effDur = Math.max(0, deadline - tLoad);
      const minMs = computeMinSubmitMs(cfg, effDur);
      minSubmitAt = minMs > 0 ? Math.min(deadline, tLoad + minMs) : null;
    }
    run('UPDATE attempts SET loaded_at=?,deadline=?,min_submit_at=? WHERE id=? AND loaded_at IS NULL', tLoad, deadline, minSubmitAt, a.id);
  }
  const validLeaves = one("SELECT count(*) n FROM events WHERE attempt_id=? AND type='leave' AND (dur=0 OR dur>=3000)", a.id).n;
  return {
    id: a.id, title: s.c_title || s.title, sub: s.contest_id ? s.title : a.kind === 'trial' ? 'Làm thử' : a.kind === 'daily' ? 'Đề hôm nay' : 'Luyện tập',
    now: now(), subject: one('SELECT name FROM subjects WHERE id=?', s.subject_id)?.name || null,
    deadline, min_submit_at: minSubmitAt, allow_early: !!a.allow_early, allow_exit: !!a.allow_exit,
    lock_exit: a.kind === 'contest' && !!cfg.lock_exit, max_leaves: Number(cfg.max_leaves) || 3, auto_submit_leaves: !!cfg.auto_submit_leaves,
    leaves_count: validLeaves, help_reason: a.help_reason || '',
    monitor: a.kind === 'contest' ? s.monitor : 'none', mode: a.kind === 'contest' ? cfg.mode : 'practice',
    cfg, saved: J(a.saved), flags: J(a.flags), seen: J(a.seen) || [], parts: orderParts(typePartGroups(content, J(s.groups), a.branch), o.po), questions, broken,
  };
});
def('saveAttempt', ANY, (u, d) => {
  const a = mine(u, d.id); if (a.submitted) return { submitted: true }; const qs = new Map(J(setOf(a.set_id).content).map(q => [q.id, q])), ok = new Set(J(a.ord).q), sv = J(a.saved), ts = J(a.times);
  for (const c of (d.changes || []).slice(0, 400)) {
    const q = qs.get(c.id); if (!q || !ok.has(c.id) || !(c.t > (ts[c.id] || 0))) continue; let v = c.v;
    if (q.type === 'mc') v = Number.isInteger(v) && v >= 0 && v < q.options.length ? v : null; else if (q.type === 'tf') v = Array.isArray(v) ? [0, 1, 2, 3].map(i => typeof v[i] === 'boolean' ? v[i] : null) : null; else v = String(v ?? '').slice(0, q.type === 'essay' ? 30000 : 300);
    if (v === null || v === '') delete sv[c.id]; else sv[c.id] = v; ts[c.id] = Math.min(Number(c.t), now() + 6e4);
  }
  // --- Màu trạng thái câu (Phần B): hợp nhất danh sách câu đã xem (chỉ id trong đề, chỉ thêm không bớt) ---
  const seen = new Set(J(a.seen) || []); for (const id of (Array.isArray(d.seen) ? d.seen : [])) if (ok.has(id)) seen.add(id);
  run('UPDATE attempts SET saved=?,times=?,flags=?,seen=? WHERE id=? AND submitted IS NULL', JSON.stringify(sv), JSON.stringify(ts), JSON.stringify(Array.isArray(d.flags) ? d.flags.filter(f => ok.has(f)) : J(a.flags)), JSON.stringify([...seen]), a.id);
  return { now: now(), deadline: a.deadline, min_submit_at: a.min_submit_at ?? null, allow_early: !!a.allow_early, allow_exit: !!a.allow_exit };
});
def('reloadAttemptQuestion', ANY, (u, d) => {
  const a = mine(u, d.id), s = setOf(a.set_id);
  if (a.submitted) return { submitted: true };
  const o = J(a.ord), content = J(s.content), { questions } = renderableQs(content, o);
  const pos = Number.isInteger(Number(d.pos)) ? Number(d.pos) : -1;
  const q = (d.qid ? questions.find(x => x.id === String(d.qid)) : null) || (pos >= 0 ? questions[pos] : null);
  if (!q) return { ok: false, broken: true, why: 'missing' };
  return { ok: !q.broken, broken: !!q.broken, question: q };
});
/* --- Chặn nộp khi đề chưa hiện câu nào & chặn nộp sớm trước min_submit_at trên máy chủ --- */
def('submitAttempt', ANY, (u, d) => {
  const a = mine(u, d.id);
  if (a.submitted) return { ok: true, already: true };
  const s = setOf(a.set_id);
  if (!d.auto) {
    const { questions } = renderableQs(J(s.content), J(a.ord));
    if (!goodCount(questions)) throw new E('Đề chưa hiện câu nào nên chưa nộp được. Hãy tải lại trang rồi thử lại.');
    if (a.kind === 'contest' && a.min_submit_at && !a.allow_early && now() < a.min_submit_at && now() < a.deadline) {
      const c = s.contest_id ? one('SELECT * FROM contests WHERE id=?', s.contest_id) : null;
      const isClosed = c ? studentState(u, c) === 'closed' : false;
      if (!isClosed) {
        const leftSec = Math.max(1, Math.ceil((a.min_submit_at - now()) / 1000));
        const mm = String(Math.floor(leftSec / 60)).padStart(2, '0'), ss = String(leftSec % 60).padStart(2, '0');
        throw new E(`Chưa đến thời gian nộp bài tối thiểu (nộp được sau ${mm}:${ss}).`, 400, 'submit_too_early', { left_sec: leftSec, min_submit_at: a.min_submit_at });
      }
    }
  }
  finish(a, d.auto ? 'timeout' : 'user', Math.min(now(), a.deadline));
  return { ok: true };
});
/* --- Lỗi khẩn 30/12: ghi lỗi làm bài về máy chủ (học sinh bấm "Báo lỗi"
 *  hoặc trang tự ghi khi tải đề lỗi). Chỉ ghi mã đề, vị trí câu, loại lỗi,
 *  thiết bị/trình duyệt, phiên bản web — KHÔNG ghi mật khẩu hay nội dung
 *  bài làm. Giáo viên xem ở trang giám sát kỳ thi (monitor) + trang vào thi. --- */
def('reportTakeError', ANY, (u, d) => {
  limit('te' + u.id, 30, 6e5);
  const a = d.id ? one('SELECT * FROM attempts WHERE id=?', String(d.id)) : null;
  if (a && a.user_id !== u.id) deny();
  if (a && one('SELECT count(*) n FROM take_errors WHERE attempt_id=?', a.id).n > 100) return {};
  const s = a ? setOf(a.set_id) : null, kind = ['load', 'question', 'submit', 'other'].includes(d.kind) ? d.kind : 'other';
  run('INSERT INTO take_errors(attempt_id,user_id,contest_id,set_id,code,qpos,kind,message,ua,app,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', a?.id || null, u.id, s?.contest_id || null, s?.id || null, s?.code || (typeof d.code === 'string' ? d.code.slice(0, 20) : null), Number.isInteger(d.qpos) ? d.qpos : null, kind, String(d.message || '').slice(0, 500), String(d.ua || '').slice(0, 200), String(d.app || '').slice(0, 40), now());
  return {};
});
/* --- Lỗi khẩn 30/12: "Xem như học sinh" — giáo viên/quản trị mở đúng giao
 *  diện làm bài của một bộ đề mà KHÔNG tạo bài làm, không tính điểm, không
 *  trả đáp án. Chỉ đọc: dùng đúng nội dung bộ đề đã snapshot (không đảo
 *  câu/đáp án), giáo viên chỉ xem được kỳ thi mình phụ trách. Mở rộng nút
 *  xem-trước dạng danh sách của motde34 (previewAsStudent) sang giao diện
 *  làm bài thật — nút đó vẫn giữ nguyên khi motde34 lên. --- */
def('previewAttempt', T, (u, d) => {
  const s = setOf(d.set_id); if (!s?.contest_id) deny();
  const c = one('SELECT * FROM contests WHERE id=?', s.contest_id);
  if (!c || (c.owner !== u.id && !adm(u))) deny();
  const content = J(s.content), { questions, broken } = renderableQs(content, { q: content.map(q => q.id), o: {} });
  return { set_id: s.id, title: s.c_title || s.title, sub: s.title, code: s.code, duration: s.duration, subject: one('SELECT name FROM subjects WHERE id=?', s.subject_id)?.name || null, questions, broken, total: goodCount(questions), parts: typePartGroups(content, J(s.groups), null) };
});
/* --- Công thức (phần 3): hết giờ mà ảnh bài viết tay đang tải thì cho thêm
 * 2 phút CHỈ để tải nốt ảnh đã chọn trước khi hết giờ. Chỉ gọi được trong
 * 10 giây sau giờ hết, một lần duy nhất (cột attempts.photo_grace), bài phải
 * có câu tự luận. Máy chủ gia hạn deadline thêm 120 giây để saveAttempt vẫn
 * nhận dấu ảnh; quá 2 phút sweep/fresh chốt bài như hết giờ. Học sinh lạm
 * dụng được tối đa +2 phút/lần thi — chấp nhận được theo đặc tả. */
def('photoGrace', ANY, (u, d) => {
  const a = one('SELECT * FROM attempts WHERE id=?', d.id);
  if (!a || a.user_id !== u.id || a.submitted) deny();
  if (a.photo_grace) throw new E('Đã dùng 2 phút tải ảnh rồi.');
  if (!(now() >= a.deadline && now() <= a.deadline + 10000)) throw new E('Chỉ xin thêm 2 phút tải ảnh trong 10 giây sau khi hết giờ.');
  const st = setOf(a.set_id); if (!st) deny();
  if (!J(st.content).some(q => q.type === 'essay')) throw new E('Bài này không có câu tự luận.');
  const dl = a.deadline + 120000;
  run('UPDATE attempts SET deadline=?,photo_grace=1 WHERE id=? AND submitted IS NULL', dl, a.id);
  return { deadline: dl };
});
def('logEvent', S, (u, d) => {
  const a = mine(u, d.id);
  if (a.submitted || !['leave', 'fullscreen'].includes(d.type) || one('SELECT count(*) n FROM events WHERE attempt_id=?', a.id).n > 500) return {};
  const rawDur = Math.max(0, Number(d.dur) || 0);
  // Bỏ qua lần rời trang quá ngắn dưới 3 giây (tránh bàn phím điện thoại / xoay màn hình)
  if (d.type === 'leave' && rawDur > 0 && rawDur < 3000) return { ignored: true };
  const durMs = Math.min(rawDur, Math.max(0, now() - a.started));
  const sess = openSessionOf(a.id);
  run('INSERT INTO events(attempt_id,session_id,type,at,dur) VALUES(?,?,?,?,?)', a.id, sess?.id || null, d.type, now(), durMs);
  if (d.type === 'leave' && a.kind === 'contest') {
    const s = setOf(a.set_id);
    const cfg = a.config ? J(a.config) : (s?.contest_id ? configOf({ id: s.contest_id }) : DEFAULT_CONFIG);
    const maxL = Number(cfg.max_leaves) || 3;
    const cnt = one("SELECT count(*) n FROM events WHERE attempt_id=? AND type='leave'", a.id).n;
    if (cnt >= maxL && s?.contest_id) {
      const c = one('SELECT owner, title FROM contests WHERE id=?', s.contest_id);
      if (c) notify(c.owner, 'pending', `Có rời trang nhiều lần: ${u.name}`, `${u.name} đã rời trang ${cnt} lần trong kỳ thi “${c.title}” (dấu hiệu cần xem).`, `leave:${a.id}:${cnt}`);
      if (cfg.auto_submit_leaves === true && !a.submitted) {
        finish(a, 'leaves', now());
        return { leaves_count: cnt, auto_submitted: true, submitted: true };
      }
    }
    return { leaves_count: cnt, auto_submitted: false, submitted: false };
  }
  return {};
});

/* --- Học sinh bấm "Cần giúp đỡ" trong phòng thi --- */
def('requestAttemptHelp', S, (u, d) => {
  const a = mine(u, d.id);
  if (a.submitted) throw new E('Bài đã nộp.');
  const reason = String(d.reason || 'Khác').trim().slice(0, 60);
  const note = String(d.note || '').trim().slice(0, 200);
  const fullMsg = note ? `${reason}: ${note}` : reason;
  run('UPDATE attempts SET help_reason=?,help_at=? WHERE id=?', fullMsg, now(), a.id);
  const s = setOf(a.set_id);
  if (s?.contest_id) {
    const c = one('SELECT owner, title FROM contests WHERE id=?', s.contest_id);
    if (c) notify(c.owner, 'pending', `Học sinh cần giúp đỡ: ${u.name}`, `${u.name} đang làm “${c.title}” cần hỗ trợ — ${fullMsg}`, `help:${a.id}:${now()}`);
  }
  return { ok: true, help_reason: fullMsg };
});

/* --- Trả về bài thi đang làm dở (chưa nộp & chưa được cho thoát) để tự vào lại khi mất điện/đóng thẻ --- */
def('myOpenAttempt', S, u => {
  sweep();
  const a = one(`SELECT a.id, a.deadline, a.allow_exit, a.config, s.contest_id, c.title
    FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id
    WHERE a.user_id=? AND a.kind='contest' AND a.submitted IS NULL AND a.deadline>?
    ORDER BY a.started DESC LIMIT 1`, u.id, now());
  if (!a || a.allow_exit) return { id: null };
  const cfg = a.config ? J(a.config) : configOf({ id: a.contest_id });
  return { id: a.id, title: a.title, lock_exit: !!cfg.lock_exit };
});

/* --- Giáo viên thao tác nhanh (1 em hoặc cả lớp): Cho nộp sớm, Cho thoát, Thêm giờ, Thu bài, Xóa báo trợ giúp --- */
def('teacherAttemptAction', T, (u, d) => {
  const c = contest(u, d.contest_id);
  const action = String(d.action || '');
  if (!['allow_early', 'allow_exit', 'force_submit', 'extra_time', 'clear_help'].includes(action)) throw new E('Thao tác không hợp lệ.');
  let targets = [];
  if (d.attempt_id) {
    const a = one("SELECT a.*, x.name stu_name FROM attempts a JOIN sets s ON s.id=a.set_id JOIN users x ON x.id=a.user_id WHERE a.id=? AND s.contest_id=? AND a.kind='contest'", String(d.attempt_id), c.id);
    if (!a) deny();
    targets = [a];
  } else if (d.all === true) {
    const clsFilter = d.class_id ? new Set(all("SELECT user_id FROM members WHERE class_id=? AND status='active'", String(d.class_id)).map(r => r.user_id)) : null;
    targets = all("SELECT a.*, x.name stu_name FROM attempts a JOIN sets s ON s.id=a.set_id JOIN users x ON x.id=a.user_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NULL", c.id)
      .filter(a => !clsFilter || clsFilter.has(a.user_id));
  }
  const t = now();
  const mins = Math.max(1, Math.min(600, Math.floor(Number(d.minutes) || 10)));
  const LBL = { allow_early: 'Cho nộp sớm', allow_exit: 'Cho thoát', force_submit: 'Thu bài', extra_time: `Thêm ${mins} phút`, clear_help: 'Đã xử lý trợ giúp' };
  let affected = 0;
  tx(() => {
    for (const a of targets) {
      if (a.submitted && action !== 'clear_help') continue;
      if (action === 'allow_early') run('UPDATE attempts SET allow_early=1 WHERE id=?', a.id);
      else if (action === 'allow_exit') run('UPDATE attempts SET allow_exit=1,allow_early=1 WHERE id=?', a.id);
      else if (action === 'extra_time') {
        // Thêm giờ: cộng deadline, GIỮ NGUYÊN min_submit_at cũ!
        run('UPDATE attempts SET deadline=deadline+? WHERE id=? AND submitted IS NULL', mins * 60000, a.id);
        run('INSERT INTO contest_extras(contest_id,user_id,minutes) VALUES(?,?,?) ON CONFLICT(contest_id,user_id) DO UPDATE SET minutes=minutes+excluded.minutes', c.id, a.user_id, mins);
      } else if (action === 'force_submit') {
        finish(a, 'teacher', t);
      } else if (action === 'clear_help') {
        run("UPDATE attempts SET help_reason='',help_at=NULL WHERE id=?", a.id);
      }
      affected++;
    }
    const detail = d.all ? `Cả lớp (${affected} em)` : (targets[0]?.stu_name || '');
    run('INSERT INTO attempt_actions(id,attempt_id,contest_id,teacher_id,teacher_name,action,detail,at) VALUES(?,?,?,?,?,?,?,?)',
      uid(), d.all ? null : (targets[0]?.id || null), c.id, u.id, u.name || u.username || '', LBL[action], detail, t);
  });
  log(u, `giám sát: ${LBL[action]}`, `${c.id} (${affected} em)`);
  return { ok: true, affected };
});
// --- Giao cho nhiều lớp (Phần A): reveal='closed' chỉ công bố khi TẤT CẢ các lớp đã đóng ---
const revealed = (a, s) => a.kind !== 'contest' || s.reveal === 'after' || (s.reveal === 'closed' && allClosed({ id: s.contest_id, closed: s.closed, open_at: s.open_at, close_at: s.close_at }));
def('result', ANY, (u, d) => {
  const a = fresh(d.id); if (!a) deny(); const s = setOf(a.set_id), boss = a.user_id !== u.id; if (boss && !(s.contest_id && a.kind === 'contest' && (adm(u) || s.c_owner === u.id))) deny(); if (!a.submitted && !boss) return { open: true };
  const show21 = a.kind === 'daily' && a.submitted ? revealAllowed(a.submitted, dailyRevealAfter21()) : true, show = boss || (revealed(a, s) && show21), keys = J(s.answers), r = grade(J(s.content), keys, J(s.groups), J(a.saved), a.branch, J(a.manual)), sv = J(a.saved), o = J(a.ord), st = one('SELECT name,username FROM users WHERE id=?', a.user_id), cm = J(a.comments) || {};
  // --- Lỗi khẩn 30/12: dùng chung renderableQs — id lạ trong ord thành mục
  // broken, không sập 500 như trước (typePartOf(undefined) cũng từng ném). ---
  const { questions: rq, broken } = renderableQs(J(s.content), o);
  // --- Chia đề thành 4 phần theo loại câu (Chloe 21:51): kết quả tính theo
  // phần I/II/III/IV thay vì theo định hướng môn Tin (I/II/IIb) như trước. ---
  const parts = show ? (() => { const m = new Map(); for (const q of rq.filter(x => !x.broken)) { const p = typePartOf(q), d = r.detail[q.id], e = m.get(p) || { key: p, label: TYPE_PART_LABELS[p], pts: 0, max: 0, correct: 0, total: 0 }; e.pts = Math.round((e.pts + (d?.pts || 0)) * 100) / 100; e.max = Math.round((e.max + (d?.max || 0)) * 100) / 100; if (d?.pct === 100) e.correct++; e.total++; m.set(p, e); } return [...m.values()]; })() : null;
  const work = a.submitted ? workMs(a.id) : null;
  return { id: a.id, title: s.c_title || s.title, sub: s.title, kind: a.kind, code: s.code, contest_id: s.contest_id, exam_id: s.contest_id ? null : s.exam_id, student: st, boss, show, published: !!a.published, reveal: s.reveal, reveal_at: a.kind === 'daily' && a.submitted && !show21 ? revealAt(a.submitted) : undefined, started: a.started, submitted: a.submitted, reason: a.reason, score: a.submitted ? (boss || !a.room_graded || a.published ? a.score : null) : null, auto: r.auto, correct: show ? r.correct : null, total: r.total, pending: r.pending, branch: a.branch, parts, work_ms: work, work_label: work === null ? null : formatWork(work), work_incomplete: workIncomplete(a.id), sessions: a.submitted ? sessionsOf(a.id).map(x => ({ started: x.started, ended: x.ended, end_reason: x.end_reason, leaves: x.leaves, away_ms: x.away_ms })) : undefined, events: boss ? all('SELECT type,at,dur FROM events WHERE attempt_id=? ORDER BY at', a.id) : undefined, questions: show ? rq.map(q => q.broken ? q : { ...q, given: sv[q.id] ?? null, key: keys[q.id], explainWarn: !!(keys[q.id]?.explain && mentionedLetters(keys[q.id].explain).length && o.o?.[q.id] && o.o[q.id].some((v, i) => v !== i)), ...r.detail[q.id], comment: (boss || a.published) ? (cm[q.id] || null) : null }) : null, broken };
});
/* --- Chờ chấm C: gradeEssay chạy trong transaction, đọc lại manual trong
 *  transaction trước khi UPDATE — hai giáo viên chấm 2 câu khác nhau của
 *  cùng một bài thì cả hai điểm đều còn (không ghi đè lặng lẽ). --- */
def('gradeEssay', T, (u, d) => tx(() => {
  const a0 = fresh(d.id), s = a0 && setOf(a0.set_id); if (!a0?.submitted || !s.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
  const a = one('SELECT * FROM attempts WHERE id=?', d.id); // đọc lại trong transaction: manual mới nhất
  const m = J(a.manual), sv = J(a.saved), r0 = grade(J(s.content), J(s.answers), J(s.groups), sv, a.branch, m);
  for (const [k, v] of Object.entries(d.points || {})) { const q = J(s.content).find(x => x.id === k && x.type === 'essay'); if (!q || !answered(q, sv[k])) continue; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > r0.detail[k].max + 1e-9) throw new E('Điểm phải từ 0 đến điểm tối đa của câu.'); m[k] = Math.round(n * 100) / 100; }
  const r = grade(J(s.content), J(s.answers), J(s.groups), sv, a.branch, m); run('UPDATE attempts SET manual=?,score=?,correct=? WHERE id=?', JSON.stringify(m), r.score, r.correct, a.id); log(u, 'chấm tự luận', a.id);
  refreshGradeStateAttempt(u, { ...a, manual: JSON.stringify(m) }, s);
  // Chỉ báo "đã có điểm", không ghi con số vào thông báo.
  if (r0.pending && !r.pending && r.score !== null) notify(a.user_id, 'score', `Bài ${s.c_title || s.title} đã có điểm`, 'Điểm đã được cập nhật. Mở trang kết quả để xem.', a.id);
  return { score: r.score };
}));
// --- Giao cho nhiều lớp (Phần A): lọc theo lớp, bảng so sánh theo lớp, số câu để trống ---
def('monitor', T, (u, d) => {
  const c = contest(u, d.id); sweep();
  const classId = d.class_id || null;
  if (classId && !classRowsOf(c.id).some(r => r.class_id === classId) && c.class_id !== classId) throw new E('Lớp này không được giao kỳ thi.');
  const inClass = classId ? new Set(all("SELECT user_id FROM members WHERE class_id=? AND status='active'", classId).map(r => r.user_id)) : null;
  const rawRows = all("SELECT a.*,s.title set_title,s.content,s.pos,s.variant_code,x.name,x.username,(SELECT count(*) FROM events WHERE attempt_id=a.id) leaves,(SELECT coalesce(sum(dur),0) FROM events WHERE attempt_id=a.id) away FROM attempts a JOIN sets s ON s.id=a.set_id JOIN users x ON x.id=a.user_id WHERE s.contest_id=? AND a.kind='contest' ORDER BY a.submitted IS NOT NULL,a.started DESC", c.id);
  /* --- Chờ chấm C: trạng thái chấm chung + thời gian làm theo phiên cho
   *  từng dòng giám sát (nháp tải một lần, không truy vấn từng bài). --- */
  const wm = workMsMap(rawRows.map(a => a.id));
  const draftByRef = new Map();
  if (rawRows.length) { const ph = rawRows.map(() => '?').join(','); for (const d of all(`SELECT ref_id,qid,points_cents FROM grade_drafts WHERE kind='attempt' AND points_cents IS NOT NULL AND ref_id IN (${ph})`, ...rawRows.map(a => a.id))) { const m = draftByRef.get(d.ref_id) || new Map(); m.set(d.qid, d.points_cents / 100); draftByRef.set(d.ref_id, m); } }
  const rows = rawRows.map(a => {
    const q = new Map(J(a.content).map(x => [x.id, x])), sv = J(a.saved), l = J(a.ord).q, seen = new Set(J(a.seen) || []);
    // --- Lỗi khẩn 30/12: id lạ trong ord (q undefined) từng làm answered()
    // ném TypeError → trang giám sát sập theo. Câu lạ tính là chưa làm. ---
    const qq = i => q.get(i);
    const done = l.filter(i => qq(i) && answered(qq(i), sv[i])).length;
    const gst = a.submitted ? gradeStateOfAttempt(a, { content: a.content }, draftByRef.get(a.id) || new Map()) : null;
    // blank = câu để trống: đã nộp thì số câu − đã làm; đang làm thì câu đã xem mà chưa trả lời.
    /* --- Ảnh đại diện (phần 3): kèm mô tả avatar từng em; ảnh chờ duyệt chỉ giáo viên lớp + quản trị viên thấy (luật trong avatarDescriptor). --- */
    return { id: a.id, user_id: a.user_id, name: a.name, username: a.username, variant_code: a.variant_code || null, avatar: avatarDescriptor(u, a.user_id), set: a.set_title, submitted: a.submitted, reason: a.reason, done, count: l.length, blank: a.submitted ? l.length - done : l.filter(i => qq(i) && !answered(qq(i), sv[i]) && seen.has(i)).length, score: a.score, auto: a.auto, correct: a.correct, leaves: a.leaves, away: a.away, started: a.started, deadline: a.deadline, min_submit_at: a.min_submit_at ?? null, can_submit_now: !a.min_submit_at || !!a.allow_early || now() >= a.min_submit_at || now() >= a.deadline, allow_early: !!a.allow_early, allow_exit: !!a.allow_exit, help_reason: a.help_reason || '', help_at: a.help_at || null, grade_state: gst?.state || null, work_ms: a.submitted ? wm[a.id] : null, extra: one('SELECT minutes FROM contest_extras WHERE contest_id=? AND user_id=?', c.id, a.user_id)?.minutes || 0, reopened: one('SELECT r.reason,r.at,x.name by FROM reopens r JOIN users x ON x.id=r.teacher_id WHERE r.attempt_id=? ORDER BY r.at DESC', a.id) || null };
  }).filter(r => !inClass || inClass.has(r.user_id));
  const mems = all(`SELECT DISTINCT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.status='active' AND (m.class_id IN (SELECT class_id FROM contest_classes WHERE contest_id=?) OR m.class_id=?) ORDER BY u.name`, c.id, c.class_id).filter(m => !inClass || inClass.has(m.id)).map(m => ({ ...m, avatar: avatarDescriptor(u, m.id), submitted: rows.some(r => r.user_id === m.id && r.submitted) }));
  /* --- Trạng thái hoạt động (phần 1): chấm + chữ cạnh tên học sinh trong
     bảng giám sát; giáo viên chỉ thấy học sinh của lớp mình (luật ở đây). --- */
  const presence = presenceMap([...new Set([...rows.map(r => r.user_id), ...mems.map(m => m.id)])]);
  const classStats = classRowsOf(c.id).map(r => {
    const s = classContestStats(r.class_id, c.id);
    const doing = one("SELECT count(DISTINCT a.user_id) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NULL AND a.user_id IN (SELECT user_id FROM members WHERE class_id=? AND status='active')", c.id, r.class_id).n;
    return { class_id: r.class_id, name: r.name, state: classState(c, r), members: s.members, submitted: s.done, doing, avg: s.avg, open_at: effOpen(c, r), close_at: effClose(c, r), closed: !!r.closed };
  });
  const b = classId ? bestFor(c.id, [...inClass]) : best(c.id);
  // --- Lỗi khẩn 30/12: cảnh báo lỗi làm bài cho giáo viên ở trang kỳ thi. ---
  const takeErrors = all('SELECT e.at,e.qpos,e.kind,e.message,x.name student FROM take_errors e LEFT JOIN users x ON x.id=e.user_id WHERE e.contest_id=? ORDER BY e.at DESC LIMIT 20', c.id);
  const actionLogs = all('SELECT * FROM attempt_actions WHERE contest_id=? ORDER BY at DESC LIMIT 20', c.id);
  return { ...c, config: configOf(c), state: state(c), class_name: contestClasses(c).join(', ') || undefined, sets: all('SELECT id,title,duration,json_array_length(content) count,variant_code FROM sets WHERE contest_id=? ORDER BY pos', c.id), rows, students: mems, presence, classStats, class_id: classId, variantAssign: assignmentsForContest(c.id), take_errors: takeErrors, action_logs: actionLogs, stats: { ...b, joined: new Set(rows.map(r => r.username)).size, doing: rows.filter(r => !r.submitted).length, submitted: rows.filter(r => r.submitted).length } };
});
// --- Làm đề (Phần 6): bộ đề ---
def('saveExamSet', 'ta', (u, d) => { const r = saveExamSet(u, d); log(u, 'lưu bộ đề', r.id); return r; });
def('examSets', 'ta', u => listExamSets(u));
def('deleteExamSet', 'ta', (u, d) => { deleteExamSet(u, d.id); log(u, 'xóa bộ đề', d.id); });
def('examSet', ANY, (u, d) => setDetail(u, d.id, d.exam_id || null));
/* ---------- Trộn đề (Tính năng 2, 28/12) ---------- */
def('listVariants', T, (u, d) => listVariants(u, d.exam_id));
def('generateVariants', T, (u, d) => { const r = generateVariants(u, d.exam_id, d); log(u, 'trộn đề', `${r.exam_id} (${r.count} mã)`); return r; });
def('deleteVariants', T, (u, d) => { const r = deleteVariants(u, d.exam_id); log(u, 'xóa mã đề đã trộn', d.exam_id); return r; });
def('variantPreview', T, (u, d) => {
  const v = variantRow(d.exam_id, d.code); if (!v) throw new E('Không tìm thấy mã đề này.');
  listVariants(u, d.exam_id); // kiểm tra quyền sở hữu đề
  const exam = one('SELECT * FROM exams WHERE id=?', d.exam_id), qs = J(exam.questions), ord = J(v.ord);
  const ordered = applyOrd(qs, ord);
  return { exam_id: exam.id, title: exam.title, code: v.code, shuffle_q: !!v.shuffle_q, shuffle_o: !!v.shuffle_o, count: qs.length, key: keyLines(qs, ord), questions: ordered.map((q, i) => ({ no: i + 1, id: q.id, type: q.type, text: q.text, options: q.options || [], answer: q.answer ?? null, explain: q.explain || '', guide: q.guide || '', image: q.image || null, branch: q.branch || 'common' })) };
});
def('itemStats', T, (u, d) => {
  const c = contest(u, d.id);
  // --- Giao cho nhiều lớp (Phần A): thống kê câu theo lớp đang chọn ---
  const filterIds = d.class_id ? all("SELECT user_id FROM members WHERE class_id=? AND status='active'", d.class_id).map(r => r.user_id) : null;
  if (d.class_id && !classRowsOf(c.id).some(r => r.class_id === d.class_id) && c.class_id !== d.class_id) throw new E('Lớp này không được giao kỳ thi.');
  const qrows = (content, k, at) => content.map((q, n) => { const A = at.filter(a => a.q.has(q.id)), r = { id: q.id, no: n + 1, type: q.type, text: q.text, branch: q.branch, n: A.length, blank: A.filter(a => !answered(q, a.v[q.id])).length, right: q.type === 'essay' ? null : A.filter(a => percent(q, k[q.id], a.v[q.id]) === 100).length }; if (q.type === 'mc') r.opts = q.options.map((t, i) => ({ t, n: A.filter(a => a.v[q.id] === i).length, ok: k[q.id].answer === i })); if (q.type === 'tf') r.opts = q.options.map((t, i) => ({ t, n: A.filter(a => a.v[q.id]?.[i] === k[q.id].answer[i]).length, ok: k[q.id].answer[i] })); return r; });
  const atOf = setId => all("SELECT user_id,saved,branch,ord FROM attempts WHERE set_id=? AND kind='contest' AND submitted IS NOT NULL", setId).map(a => ({ uid: a.user_id, v: J(a.saved), q: new Set(J(a.ord).q) })).filter(a => !filterIds || filterIds.includes(a.uid));
  const sets = all('SELECT * FROM sets WHERE contest_id=? ORDER BY pos', c.id), out = [], mergedExam = new Set();
  for (const s of sets) {
    if (!s.variant_code) { out.push({ title: s.title, variant_code: null, exam_id: s.exam_id, questions: qrows(J(s.content), J(s.answers), atOf(s.id)) }); continue; }
    if (mergedExam.has(s.exam_id)) continue;
    mergedExam.add(s.exam_id);
    // --- Trộn đề (Tính năng 2, 28/12): thống kê câu tính theo câu GỐC,
    // gộp mọi mã đề của cùng một đề (mọi lượt nộp trên mọi bộ đề mã). ---
    const group = sets.filter(x => x.exam_id === s.exam_id && x.variant_code);
    const at = group.flatMap(g => atOf(g.id));
    out.push({ title: group[0].title.replace(/ — Mã .*$/, ''), variants: group.map(g => g.variant_code), merged: true, exam_id: s.exam_id, questions: qrows(J(group[0].content), J(group[0].answers), at) });
  }
  return out;
});
def('myResults', S, u => { sweep(); return all('SELECT a.id,a.kind,a.submitted,a.score,a.auto,a.correct,a.total,a.room_graded,a.published,s.title,c.id cid,c.title c_title,c.reveal,c.closed,c.close_at FROM attempts a JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.user_id=? AND a.submitted IS NOT NULL ORDER BY a.submitted DESC LIMIT 200', u.id).map(a => ({ id: a.id, kind: a.kind, submitted: a.submitted, score: (a.room_graded && !a.published) ? null : a.score, title: a.c_title || a.title, total: a.total, correct: revealed(a, { ...a, contest_id: a.cid }) ? a.correct : null })); });

/* ---------- Sổ câu sai ---------- */
const STEPS = [1, 3, 7, 14, 30];
function syncMistakes(u) {
  sweep(); for (const a of all("SELECT * FROM attempts WHERE user_id=? AND submitted IS NOT NULL AND synced=0 AND kind IN('contest','practice','daily')", u.id)) {
    const s = setOf(a.set_id); if (!revealed(a, s)) continue; const sv = J(a.saved), k = J(s.answers), l = new Set((J(a.ord)?.q) || []); // --- Mở đề (28/12): guard phòng thủ — attempt có ord NULL (không gặp ở bài làm thật) thì coi như chưa có câu nào, không ném TypeError làm sập home/mistakes. ---
    tx(() => { for (const q of J(s.content)) if (l.has(q.id) && q.type !== 'essay' && percent(q, k[q.id], sv[q.id]) < 100) run('INSERT INTO mistakes(id,user_id,qid,question,answer,subject_id,source,due) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,qid) DO UPDATE SET stage=0,mastered=0,due=excluded.due,question=excluded.question,answer=excluded.answer', uid(), u.id, q.id, JSON.stringify(q), JSON.stringify(k[q.id]), s.subject_id, s.c_title || s.title, vnDate(a.submitted + DAY)); run('UPDATE attempts SET synced=1 WHERE id=?', a.id); });
  }
}
def('mistakes', S, u => { syncMistakes(u); const t = vnDate(), r = all('SELECT m.*,s.name subject FROM mistakes m LEFT JOIN subjects s ON s.id=m.subject_id WHERE m.user_id=? ORDER BY m.mastered,m.due', u.id); return { today: t, list: r.map(m => ({ id: m.id, question: J(m.question), subject: m.subject, source: m.source, stage: m.stage, due: m.due, mastered: !!m.mastered, ready: !m.mastered && m.due <= t })) }; });
def('answerMistake', S, (u, d) => {
  const m = one('SELECT * FROM mistakes WHERE id=? AND user_id=?', d.id, u.id); if (!m) deny(); const q = J(m.question), k = J(m.answer), ok = percent(q, k, d.v) === 100;
  if (!m.mastered && m.due <= vnDate()) { recordMistakeReview(u.id, m, ok); const st = ok ? m.stage + 1 : 0, done = st >= STEPS.length; run('UPDATE mistakes SET stage=?,mastered=?,due=? WHERE id=?', st, done, vnDate(now() + STEPS[Math.min(st, 4)] * DAY), m.id); /* ---- Bảng vàng (phần 2): cộng điểm ôn đủ câu sai ---- */ try { maybeAwardMistake(u.id); } catch (e) { console.error('golden mistake award', e); } return { ok, key: k, mastered: done, next: done ? null : STEPS[st] }; } return { ok, key: k, early: true };
});

/* ---------- Học liệu ---------- */
function material(u, id) { const m = one('SELECT * FROM materials WHERE id=? AND deleted IS NULL', id); if (!m || (!m.public && m.owner !== u.id && !adm(u))) deny(); return m; }
const vis = u => [adm(u) ? '1=1 OR m.owner=?' : '(m.public=1 OR m.owner=?)', u.id];
def('materials', ANY, u => { const [w, p] = vis(u), sv = new Set(all("SELECT item_id FROM saved WHERE user_id=? AND kind='material'", u.id).map(x => x.item_id)); return { topics: all('SELECT * FROM topics ORDER BY name'), list: all(`SELECT m.id,m.title,m.descr,m.grade,m.subject_id,m.topic_id,m.public,m.updated,m.attachments,length(m.body) len,m.owner,o.name author FROM materials m JOIN users o ON o.id=m.owner WHERE m.deleted IS NULL AND (${w}) ORDER BY m.updated DESC`, p).map(m => { const a = J(m.attachments); return { ...m, attachments: undefined, files: a.filter(x => x.kind === 'file').length, videos: a.filter(x => x.kind === 'youtube').length, webs: a.filter(x => x.kind === 'link').length, saved: sv.has(m.id), mine: m.owner === u.id }; }) }; });
def('material', ANY, (u, d) => {
  const m = material(u, d.id), links = J(m.links).map(l => { if (l.kind === 'contest') { const c = one('SELECT * FROM contests WHERE id=?', l.id); if (!c) return null; const ids = classIdsOf(c); return u.role !== 'student' || !ids.length || ids.some(id => member(u, id)) ? { ...l, title: c.title, code: c.code } : null; } const e = one("SELECT title,duration,json_array_length(questions) count FROM exams WHERE id=? AND deleted IS NULL AND status='ready'", l.id); return e && { ...l, ...e }; }).filter(Boolean);
  const [w, p] = vis(u), sib = m.topic_id ? all(`SELECT m.id,m.title FROM materials m WHERE m.topic_id=? AND m.deleted IS NULL AND (${w}) ORDER BY m.created`, m.topic_id, p) : [];
  const meta = m.topic_id && one('SELECT name FROM topics WHERE id=?', m.topic_id)?.name; const sug = meta ? all("SELECT e.id,e.title,e.duration,e.share,e.deleted,e.share_meta,json_array_length(e.questions) count FROM exams e WHERE e.share='approved' AND e.deleted IS NULL AND e.subject_id=?", m.subject_id).filter(e => bankOk(u, e) && fold(J(e.share_meta).topic || '') === fold(meta) && !links.some(l => l.id === e.id)).slice(0, 5).map(e => ({ kind: 'exam', id: e.id, title: e.title, duration: e.duration, count: e.count, suggested: true })) : [];
  return { ...m, attachments: J(m.attachments), links: [...links, ...sug], rawLinks: m.owner === u.id || adm(u) ? J(m.links) : undefined, author: one('SELECT name FROM users WHERE id=?', m.owner).name, subject: one('SELECT name FROM subjects WHERE id=?', m.subject_id)?.name, topic: meta, siblings: sib, saved: !!one("SELECT 1 FROM saved WHERE user_id=? AND kind='material' AND item_id=?", u.id, m.id), mine: m.owner === u.id || adm(u) };
});
def('saveTopic', T, (u, d) => { subj(d.subject_id); const n = str(d.name, 150, 'tên chủ đề'); if (d.id) { own(u, 'topics', d.id); run('UPDATE topics SET name=?,grade=? WHERE id=?', n, grd(d.grade), d.id); return { id: d.id }; } const id = uid(); run('INSERT INTO topics VALUES(?,?,?,?,?)', id, d.subject_id, n, grd(d.grade), u.id); return { id }; });
export const ytId = s => /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(s)?.[1];
def('saveMaterial', T, (u, d) => {
  const at = (d.attachments || []).slice(0, 30).map(a => { if (a.kind === 'file') { const f = own(u, 'files', a.id); if (f.kind !== 'mat') deny(); return { kind: 'file', id: f.id, name: f.name, size: f.size, mime: f.mime }; } const y = ytId(a.url || ''); if (y) return { kind: 'youtube', yt: y, name: str(a.name, 200) || 'Video YouTube' }; let U; try { U = new URL(a.url); } catch { throw new E('Đường dẫn không hợp lệ.'); } if (!/^https?:$/.test(U.protocol)) throw new E('Đường dẫn không hợp lệ.'); return { kind: 'link', url: U.href, name: str(a.name, 200) || U.hostname }; });
  const lk = (d.links || []).slice(0, 20).map(l => { if (l.kind === 'exam') { const e = one('SELECT * FROM exams WHERE id=?', l.id); if (!e || (e.owner !== u.id && !adm(u) && !(e.share === 'approved' && J(e.share_meta).scope === 'student'))) deny(); } else contest(u, l.id); return { kind: l.kind === 'exam' ? 'exam' : 'contest', id: l.id }; });
  if (d.topic_id && !one('SELECT 1 FROM topics WHERE id=? AND subject_id=?', d.topic_id, d.subject_id)) throw new E('Chủ đề không thuộc môn đã chọn.'); if (!String(d.body || '').trim() && !at.length) throw new E('Học liệu cần có bài đọc, tệp hoặc đường dẫn.');
  const v = [str(d.title, 200, 'tên học liệu'), str(d.descr, 500), String(d.body || '').normalize('NFC').slice(0, 200000), subj(d.subject_id), d.topic_id || null, grd(d.grade), !!d.public, JSON.stringify(at), JSON.stringify(lk), now()];
  if (d.id) { own(u, 'materials', d.id); run('UPDATE materials SET title=?,descr=?,body=?,subject_id=?,topic_id=?,grade=?,public=?,attachments=?,links=?,updated=? WHERE id=?', ...v, d.id); return { id: d.id }; }
  const id = uid(); run('INSERT INTO materials(id,owner,title,descr,body,subject_id,topic_id,grade,public,attachments,links,updated,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, ...v, now()); return { id };
});
export function canFile(u, f) {
  if (!f) return false;
  if (f.owner === u.id || adm(u)) return true;
  /* --- Ảnh đại diện: loại riêng 'avatar', quy tắc xem riêng trong
   * server/avatar.mjs canAvatar. KHÔNG sửa nhánh 'img' bên dưới. --- */
  if (f.kind === 'avatar') return canAvatar(u, f);
  if (f.kind === 'img') {
    // Ảnh bài làm viết tay gắn trong bài nộp tự luận: chỉ chủ bài và giáo viên
    // của lớp (người tạo bài tự luận) được xem. Ảnh câu hỏi trong đề không nằm
    // trong bài nộp nên vẫn xem được như trước.
    const hit = one("SELECT essay_id FROM essay_subs WHERE answers LIKE ?", '%' + f.id + '%');
    if (hit) { const e = one('SELECT owner FROM essays WHERE id=?', hit.essay_id); return !!e && e.owner === u.id; }
    /* --- Công thức (phần 3): ảnh bài làm trong phòng thi gắn vào bài làm
     * (dấu ![...](/file/<id>) trong attempts.saved): chỉ chủ bài, giáo viên
     * của lớp (người tạo đợt thi) và quản trị được xem. --- */
    const at = one("SELECT user_id,set_id FROM attempts WHERE saved LIKE ?", '%' + f.id + '%');
    if (at) { if (at.user_id === u.id) return true; const st2 = setOf(at.set_id); return !!st2 && st2.c_owner === u.id; }
    return true;
  }
  /* --- Nhạc nền: loại riêng 'music', quy tắc xem riêng trong
   * server/music.mjs canMusic. KHÔNG sửa nhánh 'img'/'avatar' bên trên. --- */
  if (f.kind === 'music') return canMusic(u, f);
  if (f.kind === 'mat') {
    // Tệp của nhóm dự án: chỉ thành viên nhóm, giáo viên của lớp, quản trị viên.
    const g = one('SELECT group_id FROM collab_files WHERE file_id=?', f.id);
    if (g) return canGroup(u, groupOf(g.group_id));
    return all("SELECT attachments FROM materials WHERE public=1 AND deleted IS NULL AND attachments LIKE ?", `%${f.id}%`).length > 0;
  }
  return false;
}

/* ---------- Tự luận ---------- */
const essay = (u, id) => own(u, 'essays', id);
const totalE = q => Math.round(q.reduce((a, x) => a + Math.round(x.max * 100), 0)) / 100;
def('essays', ANY, (u, d) => u.role === 'student' ? all("SELECT e.id,e.title,e.due,e.status,e.published,k.name class_name,s.submitted,s.graded,s.scores,s.published sub_published FROM essays e JOIN classes k ON k.id=e.class_id JOIN members m ON m.class_id=e.class_id AND m.user_id=? AND m.status='active' LEFT JOIN essay_subs s ON s.essay_id=e.id AND s.user_id=? WHERE e.status<>'draft' ORDER BY e.created DESC", u.id, u.id).map(e => ({ ...e, score: (e.published || e.sub_published) && e.graded ? sumE(J(e.scores)) : null, scores: undefined, graded: undefined, sub_published: undefined })) : all(`SELECT e.*,k.name class_name,(SELECT count(*) FROM essay_subs WHERE essay_id=e.id AND submitted IS NOT NULL) subs,(SELECT count(*) FROM essay_subs WHERE essay_id=e.id AND graded=1) graded FROM essays e JOIN classes k ON k.id=e.class_id WHERE ${adm(u) ? '1=1 OR e.owner=?' : 'e.owner=?'} ORDER BY e.created DESC`, u.id).map(e => ({ ...e, questions: undefined })));
const sumE = s => Math.round(Object.values(s).reduce((a, x) => a + Math.round(x * 100), 0)) / 100;
def('saveEssay', T, (u, d) => {
  cls(u, d.class_id); const qs = (d.questions || []).slice(0, 30).map(q => ({ id: /^[\w-]{6,40}$/.test(q.id || '') ? q.id : uid(), text: str(q.text, 20000, 'nội dung câu hỏi'), max: Math.round(Number(q.max) * 100) / 100, guide: str(q.guide, 20000) })); if (!qs.length || qs.some(q => !(q.max > 0))) throw new E('Mỗi câu cần có điểm lớn hơn 0.'); if (totalE(qs) !== 10) throw new E(`Tổng điểm là ${String(totalE(qs)).replace('.', ',')}, cần đúng 10.`);
  const v = [d.class_id, str(d.title, 200, 'tên bài'), when(d.due), JSON.stringify(qs)]; if (d.id) { if (essay(u, d.id).status !== 'draft') throw new E('Đề đã mở nhận bài nên không sửa được nội dung.'); run('UPDATE essays SET class_id=?,title=?,due=?,questions=? WHERE id=?', ...v, d.id); return { id: d.id }; } const id = uid(); run('INSERT INTO essays(id,owner,class_id,title,due,questions,created) VALUES(?,?,?,?,?,?,?)', id, u.id, ...v, now()); return { id };
});
def('essayAction', T, (u, d) => { const e = essay(u, d.id); if (d.do === 'open') { if (e.due && e.due < now()) throw new E('Hạn nộp đã qua, hãy sửa hạn trước khi mở.'); run("UPDATE essays SET status='open' WHERE id=?", e.id); notifyMembers(e.class_id, 'contest', `Bài tự luận mới: ${e.title}`, `${u.name} vừa mở bài tự luận “${e.title}” cho lớp.`, e.id); } else if (d.do === 'close') run("UPDATE essays SET status='closed' WHERE id=?", e.id); else if (d.do === 'publish') { if (one('SELECT 1 FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL AND graded=0', e.id)) throw new E('Còn bài đã nộp chưa chấm xong.'); run("UPDATE essays SET published=1,status='closed' WHERE id=?", e.id); for (const s of all('SELECT user_id FROM essay_subs WHERE essay_id=? AND graded=1', e.id)) notify(s.user_id, 'score', `Bài tự luận ${e.title} đã có điểm`, 'Điểm đã được công bố. Mở bài để xem điểm và nhận xét.', 'essay:' + e.id + ':' + s.user_id); } else if (d.do === 'delete') { if (e.status !== 'draft') throw new E('Chỉ xóa được bản nháp.'); run('DELETE FROM essays WHERE id=?', e.id); } else deny(); bumpClassVersion(e.class_id); /* --- Cập nhật nhanh (Mở đề bước 3): mở/đóng/công bố/xóa tự luận đều đổi màn hình học sinh. --- */ });
const canWrite = e => e.status === 'open' && (!e.due || now() <= e.due + GRACE);
def('essay', ANY, (u, d) => {
  const e = one('SELECT e.*,k.name class_name FROM essays e JOIN classes k ON k.id=e.class_id WHERE e.id=?', d.id); if (!e) deny(); const qs = J(e.questions);
  if (u.role === 'student') { if (e.status === 'draft' || !member(u, e.class_id)) deny(); const s = one('SELECT * FROM essay_subs WHERE essay_id=? AND user_id=?', e.id, u.id), p = !!e.published || !!s?.published; return { id: e.id, title: e.title, due: e.due, class_name: e.class_name, status: e.status, published: p, can: canWrite(e) && !s?.submitted, submitted: s?.submitted, answers: J(s?.answers) || {}, scores: p && s?.graded ? J(s.scores) : null, comments: p && s ? J(s.comments) : null, total: p && s?.graded ? sumE(J(s.scores)) : null, questions: qs.map(q => p ? q : { ...q, guide: undefined }), teacher_avatar: avatarDescriptor(u, e.owner) }; }
  if (e.owner !== u.id && !adm(u)) deny(); return { ...e, questions: qs, subs: all("SELECT m.user_id,x.name,x.username,s.id,s.submitted,s.answers,s.scores,s.comments,s.graded FROM members m JOIN users x ON x.id=m.user_id LEFT JOIN essay_subs s ON s.essay_id=? AND s.user_id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY x.name", e.id, e.class_id)  .map(s => ({ ...s, avatar: avatarDescriptor(u, s.user_id), answers: s.submitted ? J(s.answers) : null, scores: J(s.scores) || {}, comments: J(s.comments) || {}, total: s.graded ? sumE(J(s.scores)) : null })) };
});
def('saveEssaySub', S, (u, d) => { const e = one('SELECT * FROM essays WHERE id=?', d.id); if (!e || !member(u, e.class_id) || e.status === 'draft') deny(); if (!canWrite(e)) throw new E('Bài đã hết hạn nhận.'); const cur = one('SELECT * FROM essay_subs WHERE essay_id=? AND user_id=?', e.id, u.id); if (cur?.submitted) throw new E('Bạn đã nộp bài.'); const a = {}; for (const q of J(e.questions)) { const x = d.answers?.[q.id] || {}; a[q.id] = { text: String(x.text || '').slice(0, 30000), images: (x.images || []).slice(0, 6).filter(i => one("SELECT 1 FROM files WHERE id=? AND owner=? AND kind='img'", i, u.id)) }; } if (d.submit && !Object.values(a).some(x => x.text.trim() || x.images.length)) throw new E('Bài làm đang trống.'); run('INSERT INTO essay_subs(id,essay_id,user_id,answers,submitted,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(essay_id,user_id) DO UPDATE SET answers=excluded.answers,submitted=excluded.submitted,updated=excluded.updated', uid(), e.id, u.id, JSON.stringify(a), d.submit ? now() : null, now()); if (d.submit) notify(e.owner, 'pending', `${u.name} đã nộp bài ${e.title}`, `Bài tự luận “${e.title}” có bài nộp mới chờ chấm.`, 'esub:' + e.id + ':' + u.id); });
def('gradeEssaySub', T, (u, d) => tx(() => { const s = one('SELECT * FROM essay_subs WHERE id=?', d.id); if (!s?.submitted) deny(); const e = essay(u, s.essay_id), sc = {}, cm = {}; let full = true; for (const q of J(e.questions)) { const v = d.scores?.[q.id]; cm[q.id] = str(d.comments?.[q.id], 5000); if (v === '' || v === null || v === undefined) { full = false; continue; } const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > q.max) throw new E(`Điểm mỗi câu phải từ 0 đến điểm tối đa.`); sc[q.id] = Math.round(n * 100) / 100; } if (!full && e.published) throw new E('Bài đã công bố, cần có điểm cho mọi câu.'); run('UPDATE essay_subs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full, s.id); log(u, 'chấm bài tự luận', s.id); refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', s.id), e); return { graded: full }; }));

/* ---------- Góp ý, tổng quan, tìm nhanh ---------- */
def('feedback', ANY, (u, d) => { const p = Math.max(1, Number(d.page) || 1); return { page: p, total: one('SELECT count(*) n FROM feedback').n, list: all('SELECT f.*,u.name FROM feedback f LEFT JOIN users u ON u.id=f.user_id ORDER BY f.created DESC LIMIT 20 OFFSET ?', (p - 1) * 20).map(f => ({ ...f, can: f.user_id === u.id || adm(u) })) }; });
def('postFeedback', T, (u, d) => { limit('fb' + u.id, 10, 36e5); run('INSERT INTO feedback VALUES(?,?,?,?,?)', uid(), u.id, str(d.title, 200, 'tiêu đề'), str(d.body, 5000, 'nội dung'), now()); });
def('deleteFeedback', T, (u, d) => { own(u, 'feedback', d.id, 'user_id'); run('DELETE FROM feedback WHERE id=?', d.id); });
def('home', ANY, u => {
  if (u.role === 'student') { syncMistakes(u); const cs = studentOpenContests(u); const nt = API.notices.fn(u); return { contests: cs, due: one('SELECT count(*) n FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?', u.id, vnDate()).n, results: API.myResults.fn(u).slice(0, 5), materials: API.materials.fn(u).list.slice(0, 5), classes: API.classes.fn(u), essays: API.essays.fn(u).filter(e => e.status === 'open' && !e.submitted), notices: { unread: nt.unread, list: nt.list.slice(0, 8) } }; }
  const cs = API.contests.fn(u), w = adm(u) ? '1=1 OR c.owner=?' : 'c.owner=?', sub = all(`SELECT a.id,a.submitted,a.score,a.correct,a.total,x.name,c.title,c.id cid FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id JOIN users x ON x.id=a.user_id WHERE a.kind='contest' AND a.submitted IS NOT NULL AND (${w}) AND a.submitted>? ORDER BY a.submitted DESC`, u.id, vnStart() - 13 * DAY), days = {}; for (const s of sub) { const k = vnDate(s.submitted); days[k] = (days[k] || 0) + 1; }
  const L = API.library.fn(u), C = API.classes.fn(u).filter(c => !c.archived), nt = API.notices.fn(u); return { contests: cs.filter(c => c.state !== 'closed'), today: days[vnDate()] || 0, days: [...Array(14).keys()].map(i => { const k = vnDate(now() - (13 - i) * DAY); return [k, days[k] || 0]; }), recent: sub.slice(0, 6), classes: C, students: one(`SELECT count(DISTINCT m.user_id) n FROM members m JOIN classes c ON c.id=m.class_id WHERE m.status='active' AND c.archived=0 AND ${adm(u) ? '(1=1 OR c.teacher_id=?)' : 'c.teacher_id=?'}`, u.id).n, exams: L.exams, files: L.files.length, pendingUsers: adm(u) ? one("SELECT count(*) n FROM users WHERE status='pending'").n : 0, pendingExams: adm(u) ? one("SELECT count(*) n FROM exams WHERE share='pending' AND deleted IS NULL").n : 0, notices: { unread: nt.unread, list: nt.list.slice(0, 8) } };
});
def('search', ANY, u => ({ classes: API.classes.fn(u).filter(c => c.mine !== 'pending').map(c => [c.id, c.name]), exams: u.role === 'student' ? [] : API.library.fn(u).exams.map(e => [e.id, e.title]), materials: API.materials.fn(u).list.map(m => [m.id, m.title]) }));

/* ---------- Xuất CSV / XLSX ---------- */
const cell = (v, sep) => { let s = v === null || v === undefined ? '' : typeof v === 'number' ? (sep === ';' ? String(v).replace('.', ',') : String(v)) : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const sheet = (rows, sep = ';') => '\ufeff' + rows.map(r => r.map(v => cell(v, sep)).join(sep)).join('\r\n');
const dt = t => t ? new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
/* Dữ liệu xuất chung cho CSV và XLSX: hàng đầu là tiêu đề, số giữ nguyên kiểu
 * số để file .xlsx tính được; phân quyền giữ nguyên qua monitor/classDetail. */
function exportData(u, kind, id, classId) {
  if (u.role === 'student') deny();
  // --- Giao cho nhiều lớp (Phần A): CSV theo lớp đang chọn + cột Lớp ---
  if (kind === 'contest') { const m = API.monitor.fn(u, { id, class_id: classId || undefined }); const clsOf = uid => all('SELECT k.name FROM contest_classes cc JOIN classes k ON k.id=cc.class_id WHERE cc.contest_id=? AND cc.class_id IN (SELECT class_id FROM members WHERE user_id=? AND status=\'active\')', id, uid).map(r => r.name).join(', '); return { name: 'Kết quả kỳ thi', rows: [['Họ tên', 'Tên đăng nhập', 'Lớp', 'Bộ đề', 'Trạng thái', 'Đã làm', 'Số câu', 'Số câu đúng', 'Điểm', 'Số lần rời trang', 'Rời trang (giây)', 'Bắt đầu', 'Nộp lúc', 'Thời gian làm (phút)'], ...m.rows.map(r => [r.name, r.username, clsOf(r.user_id), r.set, r.submitted ? (r.grade_state === 'review' ? 'Chờ duyệt' : r.grade_state === 'pending' ? 'Chờ chấm' : 'Đã nộp') : 'Đang làm', r.done, r.count, r.correct, r.score, r.leaves, Math.round(r.away / 1000), dt(r.started), dt(r.submitted), r.work_ms === null || r.work_ms === undefined ? null : Math.round(r.work_ms / 6000) / 10])] }; }
  if (kind === 'class') { const c = API.classDetail.fn(u, { id }), JC = '(c.id IN (SELECT contest_id FROM contest_classes WHERE class_id=?) OR c.class_id=?)', sets = all(`SELECT s.id,s.title,c.title ct,(SELECT count(*) FROM sets WHERE contest_id=c.id) n FROM sets s JOIN contests c ON c.id=s.contest_id WHERE ${JC} ORDER BY c.created,s.pos`, id, id), sc = {}; for (const r of all(`SELECT a.user_id,a.set_id,max(a.score) s FROM attempts a JOIN sets s ON s.id=a.set_id JOIN contests c ON c.id=s.contest_id WHERE ${JC} AND a.kind='contest' AND a.submitted IS NOT NULL GROUP BY 1,2`, id, id)) sc[r.user_id + r.set_id] = r.s; return { name: 'Bảng điểm', rows: [['Họ tên', 'Tên đăng nhập', ...sets.map(s => s.n > 1 ? `${s.ct} – ${s.title}` : s.ct), 'Điểm trung bình'], ...c.students.map(m => [m.name, m.username, ...sets.map(s => sc[m.id + s.id]), m.avg === null ? null : Math.round(m.avg * 100) / 100])] }; }
  deny();
}
export function csv(u, kind, id, classId, sep = ';') { return sheet(exportData(u, kind, id, classId).rows, sep); }
/** File .xlsx thật cho bảng điểm / kết quả kỳ thi: cột điểm là số thật.
 * Cùng bộ tạo với trình duyệt (xlsx.js): cột số dùng type number/int, tên
 * đăng nhập dùng mono; các cột khác giữ nguyên như cũ. */
export function xlsxExport(u, kind, id, classId) {
  if (kind === 'gradebook') return classGradebookXlsx(u, id);
  if (kind === 'attendance') return classAttMonthlyXlsx(u, id, classId);
  const d = exportData(u, kind, id, classId);
  const head = d.rows[0], body = d.rows.slice(1);
  // Bảng điểm: Họ tên, Tên đăng nhập, rồi mọi cột điểm + Điểm TB là số.
  // Kết quả kỳ thi: Đã làm, Số câu, Số câu đúng, Số lần rời trang, Rời trang
  // (giây) là số nguyên; Điểm là số thập phân.
  const numType = kind === 'class' ? i => i >= 2 ? 'number' : undefined
    : i => [5, 6, 7, 9, 10].includes(i) ? 'int' : i === 8 || i === 13 ? 'number' : undefined;
  const columns = head.map((t, i) => ({ title: t, width: i === 0 ? 30 : i === 1 ? 18 : 22, type: numType(i) || (i === 1 ? 'mono' : undefined), center: numType(i) ? true : undefined }));
  return Buffer.from(xlsx({ sheet: d.name, columns, rows: body }));
}

/* ---------- Xuất danh sách tài khoản theo lớp (tính năng 4) ----------
 * Mẫu 8 cột nhập hàng loạt (Họ tên | Ngày sinh | Giới tính | Lớp | Trường
 * học | Email/tên đăng nhập | SĐT hoặc Email phụ huynh | Mật khẩu tạm).
 * Giới tính và SĐT phụ huynh KHÔNG lưu trong hệ thống (quy tắc nhập 8 cột:
 * chỉ lưu họ tên, ngày sinh, lớp, trường, tên đăng nhập) nên hai cột đó
 * luôn để trống khi xuất. Cột Mật khẩu tạm cũng để TRỐNG khi xuất thường —
 * hệ thống chỉ lưu mật khẩu đã băm; muốn có mật khẩu thì dùng nút riêng
 * "Cấp lại mật khẩu và xuất" (exportAccountsReissue).
 * Quyền: quản trị viên xuất mọi lớp; giáo viên chỉ xuất lớp mình (kiểm tra
 * ở đây, không chỉ ẩn nút). "Chưa từng đăng nhập" dùng everLoggedIn() —
 * bảng activity_logins ghi từ lần đăng nhập đầu tiên. Mọi lần xuất đều ghi
 * nhật ký audit (ai, lớp nào, lúc nào, bao nhiêu tài khoản). */
const ACCOUNT_COLS = [
  { title: 'Họ tên', width: 30 },
  { title: 'Ngày sinh', width: 14, type: 'date', center: true },
  { title: 'Giới tính', width: 10, center: true },
  { title: 'Lớp', width: 14 },
  { title: 'Trường học', width: 28 },
  { title: 'Email / tên đăng nhập', width: 20, type: 'mono' },
  { title: 'SĐT hoặc Email phụ huynh', width: 22 },
  { title: 'Mật khẩu tạm', width: 18, type: 'mono' },
];
const accountRow = (x, clsName, school, pass = '') => [x.name, x.dob || '', '', clsName, school || '', x.username, '', pass || ''];
function accountExportData(u, d, opts = {}) {
  const grade = d.grade === undefined || d.grade === null || d.grade === '' ? null : grd(d.grade);
  const ids = Array.isArray(d.class_ids) ? [...new Set(d.class_ids.map(String).filter(Boolean))].slice(0, 50) : [];
  if (d.role !== undefined && d.role !== '' && !['student', 'teacher', 'admin'].includes(d.role)) throw new E('Vai trò không hợp lệ.');
  if (d.status !== undefined && d.status !== '' && !['active', 'pending', 'locked'].includes(d.status)) throw new E('Trạng thái không hợp lệ.');
  const role = d.role || '', status = d.status || '', never = !!d.never;
  // Lớp xin xuất nhưng không thấy (không tồn tại, đã lưu trữ, hoặc của giáo
  // viên khác): lớp của giáo viên khác → 403; lớp không tồn tại → 404.
  const allVisible = adm(u)
    ? all(`SELECT id,name,school,grade,teacher_id FROM classes WHERE archived=0 ORDER BY grade,name`)
    : all(`SELECT id,name,school,grade,teacher_id FROM classes WHERE archived=0 AND teacher_id=? ORDER BY grade,name`, u.id);
  for (const id of ids) {
    if (!allVisible.some(c => c.id === id)) {
      if (one('SELECT 1 FROM classes WHERE id=? AND archived=0', id)) throw new E('Bạn không có quyền xuất lớp này.', 403);
      deny();
    }
  }
  let classes = allVisible.filter(c => (!ids.length || ids.includes(c.id)) && (grade === null || c.grade === grade));
  // Giáo viên luôn giới hạn trong lớp mình; quản trị không chọn lớp/khối
  // thì xuất mọi tài khoản khớp bộ lọc (kể cả em chưa vào lớp nào).
  const classMode = adm(u) ? (ids.length > 0 || grade !== null) : true;
  const match = x => (!role || x.role === role) && (!status || x.status === status) && (!never || !everLoggedIn(x.id)) && (!opts.studentsOnly || x.role === 'student');
  if (!classMode) {
    const rows = all('SELECT * FROM users ORDER BY name').filter(match).map(x => {
      const cls = all('SELECT c.name,c.school FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.archived=0 ORDER BY c.name', x.id);
      return accountRow(x, cls.map(c => c.name).join(', '), cls[0]?.school || '');
    });
    return { classes: [], rowsByClass: new Map(), mergedRows: rows, perClass: [], total: rows.length };
  }
  const rowsByClass = new Map(), perUser = new Map();
  for (const c of classes) {
    const mem = all('SELECT u.* FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', c.id).filter(match);
    const rows = mem.map(x => ({ id: x.id, user: x, row: accountRow(x, c.name, c.school) }));
    const t = one('SELECT * FROM users WHERE id=?', c.teacher_id);
    if (t && (!role || role === 'teacher') && match(t)) rows.push({ id: t.id, user: t, row: accountRow(t, c.name, c.school) });
    rows.sort((a, b) => a.row[0].localeCompare(b.row[0], 'vi'));
    rowsByClass.set(c.id, rows.map(r => r.row));
    for (const r of rows) {
      const p = perUser.get(r.id) || { user: r.user, names: [], school: c.school };
      if (!p.names.includes(c.name)) p.names.push(c.name);
      perUser.set(r.id, p);
    }
  }
  const mergedRows = [...perUser.values()].sort((a, b) => a.user.name.localeCompare(b.user.name, 'vi'))
    .map(p => accountRow(p.user, p.names.join(', '), p.school));
  return { classes, rowsByClass, mergedRows, perClass: classes.map(c => ({ id: c.id, name: c.name, count: rowsByClass.get(c.id).length })), total: perUser.size };
}
const accountFile = (data, split) => {
  const sheets = split && data.classes.length
    ? data.classes.map(c => ({ sheet: c.name, columns: ACCOUNT_COLS, rows: data.rowsByClass.get(c.id) }))
    : [{ sheet: data.classes.length === 1 ? data.classes[0].name : 'Danh sách tài khoản', columns: ACCOUNT_COLS, rows: data.mergedRows }];
  return { sheets, bytes: Buffer.from(xlsxSheets({ sheets })) };
};
def('exportAccounts', 'ta', (u, d) => {
  limit('xuatk' + u.id, 20, 6e5);
  const data = accountExportData(u, d), split = !!d.split && data.classes.length > 1;
  const { sheets, bytes } = accountFile(data, split);
  log(u, 'xuất danh sách tài khoản', `${data.classes.map(c => c.name).join(', ') || 'mọi lớp'} (${data.total} tài khoản)`);
  return { filename: `danh-sach-tai-khoan-${vnDate()}.xlsx`, xlsx: bytes.toString('base64'), sheets: sheetNames(sheets.map(s => s.sheet)), total: data.total, per_class: data.perClass };
});
/* --- Cấp lại mật khẩu và xuất: mật khẩu cũ mất tác dụng ngay (đăng xuất
 * mọi phiên của em đó, bắt đổi mật khẩu ở lần đăng nhập sau). Mặc định chỉ
 * cấp lại cho em chưa từng đăng nhập (only_never=true); bỏ chọn thì cấp
 * lại cho mọi học sinh trong bộ lọc. Chỉ áp dụng cho học sinh — giáo viên
 * và quản trị dùng "Cấp lại mật khẩu" từng người. Bắt buộc confirm:true. --- */
function reissueTargets(u, d, onlyNever) {
  const data = accountExportData(u, d, { studentsOnly: true });
  // Đối tượng cấp lại: học sinh trong bộ lọc (kèm lớp để xếp sheet). Lọc
  // trạng thái/chưa-từng-đăng-nhập áp lại ở đây như accountExportData.
  const targets = new Map();
  const addTarget = (x, c) => {
    if (d.role && d.role !== 'student') return;
    if (d.status && x.status !== d.status) return;
    if (d.never && everLoggedIn(x.id)) return;
    const t = targets.get(x.id) || { user: x, classes: [] };
    if (c && !t.classes.some(k => k.id === c.id)) t.classes.push(c);
    targets.set(x.id, t);
  };
  if (data.classes.length) {
    for (const c of data.classes) for (const x of all(`SELECT u.* FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.role='student'`, c.id)) addTarget(x, c);
  } else {
    for (const x of all(`SELECT * FROM users WHERE role='student' ORDER BY name`)) addTarget(x, null);
  }
  const list = [...targets.values()];
  return { data, list, reissue: list.filter(t => !onlyNever || !everLoggedIn(t.user.id)) };
}
def('exportAccountsReissuePreview', 'ta', (u, d) => {
  limit('xuatk-re' + u.id, 20, 6e5);
  const { list, reissue } = reissueTargets(u, d, d.only_never !== false);
  return { total: list.length, reissue: reissue.length, kept: list.length - reissue.length };
});
def('exportAccountsReissue', 'ta', (u, d) => {
  limit('xuatk-re' + u.id, 5, 6e5);
  if (d.confirm !== true) throw new E('Hãy xác nhận cấp lại mật khẩu trước khi xuất.');
  const onlyNever = d.only_never !== false;
  const { data, list, reissue } = reissueTargets(u, d, onlyNever);
  const passes = new Map();
  tx(() => {
    for (const t of reissue) {
      const p = tempPass();
      run('UPDATE users SET pass=?,must_change=1 WHERE id=?', hash(p), t.user.id);
      run('DELETE FROM sessions WHERE user_id=?', t.user.id);
      passes.set(t.user.id, p);
    }
  });
  // File: mọi học sinh trong bộ lọc đều có mặt; cột mật khẩu chỉ điền cho
  // em vừa được cấp lại (em đã từng đăng nhập thì mật khẩu cũ vẫn dùng được).
  const split = !!d.split && data.classes.length > 1;
  const rowOf = (t, clsName, school) => accountRow(t.user, clsName, school, passes.get(t.user.id) || '');
  const sheets = split
    ? data.classes.map(c => ({ sheet: c.name, columns: ACCOUNT_COLS, rows: list.filter(t => t.classes.some(k => k.id === c.id)).sort((a, b) => a.user.name.localeCompare(b.user.name, 'vi')).map(t => rowOf(t, c.name, c.school)) }))
    : [{ sheet: data.classes.length === 1 ? data.classes[0].name : 'Danh sách tài khoản', columns: ACCOUNT_COLS, rows: list.sort((a, b) => a.user.name.localeCompare(b.user.name, 'vi')).map(t => rowOf(t, t.classes.map(k => k.name).join(', '), t.classes[0]?.school || '')) }];
  const bytes = Buffer.from(xlsxSheets({ sheets }));
  log(u, 'cấp lại mật khẩu và xuất danh sách tài khoản', `${data.classes.map(c => c.name).join(', ') || 'mọi lớp'} (${reissue.length} em cấp lại, ${list.length - reissue.length} em giữ mật khẩu cũ)`);
  return { filename: `danh-sach-tai-khoan-cap-lai-mk-${vnDate()}.xlsx`, xlsx: bytes.toString('base64'), sheets: sheetNames(sheets.map(s => s.sheet)), total: list.length, reissued: reissue.length, kept: list.length - reissue.length, per_class: data.perClass };
});


/* --- Công thức (phần 2): xuất đề thi ra file Word, công thức LaTeX đổi sang
 * OMML để mở bằng Word vẫn hiện đúng. Chỉ giáo viên sở hữu đề hoặc quản trị
 * (exam() đã chặn học sinh và giáo viên khác). --- */
export function wordExport(u, id) {
  const e = exam(u, id);
  const subjName = e.subject_id ? one('SELECT name FROM subjects WHERE id=?', e.subject_id)?.name : null;
  return examToDocx({ title: e.title, subject: subjName, grade: e.grade, duration: e.duration, questions: J(e.questions) });
}
/* --- Trộn đề (Tính năng 2, 28/12): xuất Word từng mã đề, bảng đáp án mọi
 * mã, phiếu trả lời. kind: 'variant' | 'answerkey' | 'sheet'. --- */
export function variantWordExport(u, kind, id, code) {
  const e = exam(u, id); // chỉ chủ đề / quản trị
  const subjName = e.subject_id ? one('SELECT name FROM subjects WHERE id=?', e.subject_id)?.name : null;
  const qs = J(e.questions);
  if (kind === 'variant') {
    const v = variantRow(id, code); if (!v) throw new E('Không tìm thấy mã đề này.', 404);
    const ordered = applyOrd(qs, J(v.ord));
    return examToDocx({ title: `${e.title} — Mã ${v.code}`, subject: subjName, grade: e.grade, duration: e.duration, questions: ordered });
  }
  if (kind === 'answerkey') {
    const vs = listVariants(u, id).variants; if (!vs.length) throw new E('Đề chưa có mã đề đã trộn.', 404);
    return simpleDocx(`Bảng đáp án — ${e.title}`, vs.map(v => ({ h: `Mã ${v.code}`, lines: keyLines(qs, v.ord) })));
  }
  if (kind === 'sheet') {
    const v = code ? variantRow(id, code) : null;
    const ordered = v ? applyOrd(qs, J(v.ord)) : qs;
    const lines = ordered.map((q, i) => {
      const n = i + 1;
      if (q.type === 'mc') return `Câu ${n}:  ☐ A     ☐ B     ☐ C     ☐ D${(q.options || []).length > 4 ? '     ☐ E' : ''}${(q.options || []).length > 5 ? '     ☐ F' : ''}`;
      if (q.type === 'tf') return `Câu ${n}:  a) ☐ Đ  ☐ S      b) ☐ Đ  ☐ S      c) ☐ Đ  ☐ S      d) ☐ Đ  ☐ S`;
      if (q.type === 'short') return `Câu ${n}:  ________________________________________`;
      return `Câu ${n}:  (tự luận — làm vào giấy riêng)`;
    });
    return simpleDocx(`Phiếu trả lời${v ? ` — Mã ${v.code}` : ''} — ${e.title}`, [
      { lines: ['Họ tên: ___________________________________    Lớp: ______________', 'Mã đề: ' + (v ? v.code : '______') + '          Ngày: ____/____/________'] },
      { h: 'Tô vào ô đã chọn', lines },
    ]);
  }
  throw new E('Không tìm thấy tệp.', 404);
}

/* ---------- Chuỗi học tập ----------
 * Mọi con số do server/streak.mjs tính từ hoạt động thật. Chuỗi chỉ học sinh
 * đó và giáo viên của lớp thấy; không có bảng xếp hạng chuỗi. */
def('streak', 's', u => { const p = J(u.prefs) || {}; return { ...streakSummary(u.id), hidden: !!p.hideStreak, prefs: { card: p.streakCard ?? null, acc: p.streakAcc ?? null } }; });
/* --- Chuỗi học tập (phần 3): ăn mừng khi vừa hoàn thành, mỗi ngày một lần,
   gọi sau khi học sinh xem điểm. Máy chủ ghi mốc đã ăn mừng nên tải lại
   trang hay đổi máy cũng không chạy lại. Mốc 50 không có huy hiệu riêng:
   badge trả về null ở mốc đó, giao diện chỉ chúc mừng cột mốc. --- */
def('streakCelebrate', 's', u => {
  const s = streakSummary(u.id);
  const c = celebrationInfo(u.id);
  const badge = c.milestone ? (s.badges.find(b => b.key === 'streak' + c.milestone) || null) : null;
  return { ...c, name: u.name, badge, newBadges: s.newBadges };
});
/* --- Chuỗi học tập (phần 4): dữ liệu "Trang chuỗi của em" — lịch tháng,
   bộ sưu tập huy hiệu, lựa chọn màu thẻ/phụ kiện. `month` là YYYY-MM. --- */
def('streakPage', 's', (u, d) => streakPageData(u.id, d?.month));
/* --- Chuỗi học tập (mục 3): Nhiệm vụ mỗi ngày — 3 việc nhỏ theo tình hình
 * của em; hoàn thành chỉ tính khi việc học thật xảy ra (server/tasks.mjs).
 * Đổi 1 nhiệm vụ được 1 lần/ngày. --- */
def('dailyTasks', 's', u => tasksFor(u.id));
def('taskSwap', 's', (u, d) => swapTask(u.id, d.slot));
def('studentStreak', 'ta', (u, d) => {
  const t = one(`SELECT * FROM users WHERE id=? AND role='student'`, d.user_id); if (!t) deny();
  if (!adm(u) && !one(`SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.teacher_id=?`, t.id, u.id)) deny();
  return { student: { id: t.id, name: t.name, username: t.username }, ...streakSummary(t.id, { teacher: true }) };
});
def('classStreaks', 'ta', (u, d) => {
  cls(u, d.class_id);
  return all(`SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name`, d.class_id).map(s => { const x = streakSummary(s.id, { teacher: true }); return { ...s, current: x.current, longest: x.longest, total: x.total, studied: x.studied }; });
});
def('classBreaks', 'ta', (u, d) => { cls(u, d.class_id); return all(`SELECT * FROM class_breaks WHERE class_id=? ORDER BY start_day`, d.class_id); });
def('saveBreak', 'ta', (u, d) => {
  cls(u, d.class_id);
  const s = String(d.start || ''), e = String(d.end || '');
  if (!isDay(s) || !isDay(e) || e < s) throw new E('Ngày nghỉ chưa hợp lệ.');
  if (Date.parse(e) - Date.parse(s) > 180 * 864e5) throw new E('Một kỳ nghỉ tối đa 180 ngày.');
  const id = uid(); run(`INSERT INTO class_breaks(id,class_id,start_day,end_day,label,created_by,created) VALUES(?,?,?,?,?,?,?)`, id, d.class_id, s, e, str(d.label, 80) || 'Nghỉ lễ', u.id, now());
  log(u, 'đặt kỳ nghỉ cho lớp', d.class_id); return { id };
});
def('deleteBreak', 'ta', (u, d) => { const b = one(`SELECT * FROM class_breaks WHERE id=?`, d.id); if (!b) deny(); cls(u, b.class_id); run(`DELETE FROM class_breaks WHERE id=?`, d.id); });

/* ================= Bảng vàng người học — phần 2: điểm tích lũy =================

   Điểm tích lũy tách hoàn toàn khỏi điểm học tập và chuỗi học tập. Máy chủ tự
   cộng từ hoạt động thật; trình duyệt không bao giờ gửi số điểm lên. */
import { awardAttendance, recordRead, goldenMine, historyFor, getRates, setRates, revokePoints, recomputeTotals, markGoodQuestion, maybeAwardExam, maybeAwardMistake, RATE_DEFS, GOLDEN_BADGES } from './golden.mjs';
/* --- Chăm học chỉ đọc với quản trị (mục 3, 28/12 — thu hẹp theo quyết định
 * của Chloe 17:29: chỉ khóa riêng tab Chăm học). Quản trị KHÔNG được sửa
 * trạng thái của tab Chăm học: tắt/mở bảng một lớp (goldenClassOff) và
 * đánh dấu câu hỏi hay +1 điểm (qaGood) đều 403 ở máy chủ — không chỉ ẩn
 * nút ở giao diện. Các công cụ quản lý Bảng vàng khác của quản trị ở tab
 * Quản trị (mức điểm, thu hồi điểm, tính lại tổng, tắt/mở toàn cục, đổi
 * biệt danh, xử lý báo cáo) GIỮ NGUYÊN như trước mục 3. Nhánh đọc của các
 * API dưới đây vẫn mở cho quản trị. --- */
const noAdminWrite = u => { if (u.role === 'admin') throw new E('Quản trị viên chỉ xem bảng Chăm học, không được sửa.', 403, 'golden_admin_readonly'); };
def('goldenMine', S, u => goldenMine(u.id));
def('goldenAttend', S, u => { const r = awardAttendance(u.id); return { ...r, rates: getRates() }; });
def('goldenRead', S, (u, d) => { const m = material(u, d.material_id); return recordRead(u.id, m.id); });
def('goldenHistory', ANY, (u, d) => {
  const target = d.user_id && d.user_id !== u.id ? d.user_id : u.id;
  if (target !== u.id) {
    const t = one('SELECT * FROM users WHERE id=?', target); if (!t) deny();
    if (!adm(u) && !(u.role === 'teacher' && one('SELECT 1 FROM members mb JOIN classes c ON c.id=mb.class_id WHERE mb.user_id=? AND c.teacher_id=?', target, u.id))) throw new E('Chỉ xem được lịch sử điểm của học sinh lớp mình.', 403);
  }
  return { list: historyFor(target), total: one('SELECT coalesce(total,0) n FROM golden_totals WHERE user_id=?', target)?.n || 0 };
});
def('goldenRates', 'a', (u, d) => d.rates ? setRates(d.rates) : { rates: getRates(), defs: RATE_DEFS });
/* --- Bảng vàng (phần 6): mức điểm chỉ-đọc cho modal "Cách tích điểm" ---
   Chỉ trả các mức cộng điểm (không có min/max, không ghi được); học sinh và
   giáo viên đều đọc được, khách xem bản không có số trong modal. */
def('goldenRatesPublic', ANY, () => { const r = getRates(); return { rates: { attendance: r.attendance, material: r.material, material_daily_max: r.material_daily_max, exam: r.exam, mistake: r.mistake, goodq: r.goodq, goodq_daily_max: r.goodq_daily_max, daily_cap: r.daily_cap } }; });

def('goldenRevoke', 'a', (u, d) => revokePoints(u, d.user_id, d.points, d.reason));
def('goldenRecompute', 'a', (u, d) => recomputeTotals(d.user_id || null));
def('goldenBadges', ANY, () => GOLDEN_BADGES);
def('qaGood', T, (u, d) => { noAdminWrite(u); return markGoodQuestion(u, d.thread_id, d.good !== false); });

/* ================= Bảng vàng người học — phần 5: riêng tư =================
   Học sinh KHÔNG công khai theo mặc định. Bảng công khai chỉ hiện biệt danh,
   ảnh đại diện mẫu và điểm — không tên thật, tên đăng nhập, lớp, trường. */
import { getProfile, setProfile, previewFor, isVisibleOnBoard, reportNickname, listReports, resolveReport, setNicknameAdmin, setClassOff, classesOffFor, setGlobalOff, globalPublicOff, AVATAR_KEYS } from './golden.mjs';
def('goldenProfile', S, u => { const p = getProfile(u.id); return { nickname: p.nickname, avatar: p.avatar, public: !!p.public, visible: isVisibleOnBoard(u.id), total: one('SELECT coalesce(total,0) n FROM golden_totals WHERE user_id=?', u.id)?.n || 0, avatars: AVATAR_KEYS }; });
def('goldenSetProfile', S, (u, d) => { const r = setProfile(u, d); return { ...r, visible: isVisibleOnBoard(u.id) }; });
def('goldenPreview', S, u => previewFor(u.id));
def('goldenReport', ANY, (u, d) => reportNickname(u, d.nickname, d.reason));
def('goldenReports', 'a', () => ({ list: listReports() }));
def('goldenReportDone', 'a', (u, d) => resolveReport(d.id));
def('goldenSetNickname', 'a', (u, d) => setNicknameAdmin(u, d.user_id, d.nickname));
def('goldenClassOff', T, (u, d) => { noAdminWrite(u); return setClassOff(u, d.class_id, d.off !== false); });
def('goldenClassesOff', T, u => ({ list: classesOffFor(u), globalOff: globalPublicOff() }));
def('goldenGlobalOff', 'a', (u, d) => setGlobalOff(d.off !== false));

/* ================= Bảng vàng người học — phần 3: bảng cá nhân =================
   Bảng cho người đã đăng nhập (có thêm hạng của mình). API công khai chỉ-đọc
   nằm ở server/index.mjs (GET /api/golden-board), không qua def này. */
import { boardData } from './golden.mjs';
def('goldenBoard', ANY, (u, d) => {
  const period = ['week', 'month', 'all'].includes(d?.period) ? d.period : 'week';
  const data = boardData(period, u.id);
  return { ...data, globalOff: globalPublicOff() };
});
/* ================= Bảng vàng người học — phần 4: bảng trường và lớp =================
   Nguồn số duy nhất là sổ điểm golden_ledger (xem server/schools.mjs).
   API công khai chỉ-đọc cho bảng trường nằm ở server/index.mjs
   (GET /api/golden-schools); các def dưới đây là cho người đã đăng nhập. */
import { searchSchools, proposeSchool, listSchoolRequests, decideSchoolRequest, classSchoolSuggestions, applySuggestion, setClassSchool, setUserSchool, userSchoolOf, schoolBoardData, schoolDetailData, mergePreview, mergeSchools, undoMerge, listSchoolMerges, listSchoolsAdmin, linkClassSchoolByText } from './schools.mjs';
def('schoolSearch', T, (u, d) => searchSchools(d?.q || ''));
def('schoolPropose', T, (u, d) => proposeSchool(u, d?.name, d?.province));
def('schoolRequests', 'a', () => ({ list: listSchoolRequests() }));
def('schoolDecide', 'a', (u, d) => decideSchoolRequest(u, d?.id, d?.ok !== false));
def('schoolSuggestions', 'a', () => ({ list: classSchoolSuggestions() }));
def('schoolApplySuggestion', 'a', (u, d) => applySuggestion(u, d?.text, d?.school_id));
def('schoolSetClass', T, (u, d) => setClassSchool(u, d?.class_id, d?.school_id || null, d?.school || ''));
def('schoolSetUser', 'a', (u, d) => setUserSchool(u, d?.user_id, d?.school_id || null));
def('schoolMine', S, u => { const s = userSchoolOf(u.id); return { school: s ? { slug: s.slug, name: s.name, province: s.province || '' } : null }; });
def('schoolList', 'a', () => ({ list: listSchoolsAdmin() }));
def('schoolMerges', 'a', () => ({ list: listSchoolMerges() }));
def('schoolMergePreview', 'a', (u, d) => mergePreview(u, d?.from_id, d?.to_id));
def('schoolMerge', 'a', (u, d) => mergeSchools(u, d?.from_id, d?.to_id));
def('schoolMergeUndo', 'a', (u, d) => undoMerge(u, d?.id));
def('schoolBoard', ANY, (u, d) => { const b = schoolBoardData(d?.period, d?.mode); const mine = u.role === 'student' ? userSchoolOf(u.id) : null; return { ...b, mine: mine ? mine.slug : null }; });
def('schoolDetail', ANY, (u, d) => schoolDetailData(d?.slug, d?.period, u));



/* ---------- Trạng thái hoạt động & chuyên cần ----------
 * Nhịp tim do trình duyệt gửi tối đa mỗi phút một lần; máy chủ chỉ cộng 1
 * phút mỗi nhịp và dùng giờ của máy chủ (xem server/activity.mjs). Học sinh
 * không thấy trạng thái của bạn khác; giáo viên chỉ xem lớp mình. */
def('activityPing', ANY, (u, d) => { if (u.role !== 'student') return { ok: true }; return recordPing(u.id); });
def('myActivity', S, u => myActivity(u.id));
def('classAttendance', 'ta', (u, d) => { cls(u, d.class_id); return classAttendance(d.class_id); });
def('studentActivity', 'ta', (u, d) => {
  const t = one(`SELECT * FROM users WHERE id=? AND role='student'`, d.user_id); if (!t) deny();
  if (!adm(u) && !one(`SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.teacher_id=?`, t.id, u.id)) deny();
  return { student: { id: t.id, name: t.name, username: t.username }, ...studentDetail(t.id) };
});
def('activityNudge', 'ta', (u, d) => { cls(u, d.class_id); if (!Array.isArray(d.user_ids) || !d.user_ids.length) throw new E('Hãy chọn ít nhất một học sinh.'); return nudgeStudents(u, d.class_id, d.user_ids, d.text); });
def('teacherAttention', 'ta', u => teacherAttention(u));
/* ---------- Mục 1–3: sao lưu, thêm giờ / mở lại / thi bù / nhiều lớp, thông báo ---------- */
def('backups', 'a', () => listBackups());
def('backupNow', 'a', (u, d) => { const r = runBackup(true); log(u, 'sao lưu dữ liệu', r.name); return r; });
def('notices', ANY, (u, d) => noticesQuery(u, d || {}));
def('markNotices', ANY, (u, d) => {
  if (d.all) return noticeState(u, { op: 'read_all' });
  if (Array.isArray(d.ids)) for (const id of d.ids.slice(0, 100)) run('UPDATE notices SET read=1 WHERE user_id=? AND id=?', u.id, id);
  return { unread: one('SELECT count(*) n FROM notices WHERE user_id=? AND deleted_at IS NULL AND coalesce(archived,0)=0 AND read=0', u.id).n };
});
def('noticeDetail', ANY, (u, d) => noticeDetail(u, d));
def('noticeState', ANY, (u, d) => noticeState(u, d));
def('noticeQuickApprove', T, (u, d) => noticeQuickApprove(u, d));
def('noticeCampaignPreview', T, (u, d) => noticeCampaignPreview(u, d));
def('noticeCampaignSend', T, (u, d) => noticeCampaignSend(u, d));
def('noticeCampaignList', T, u => noticeCampaignList(u));
def('noticeCampaignEdit', T, (u, d) => noticeCampaignEdit(u, d));
def('noticeCampaignRecall', T, (u, d) => noticeCampaignRecall(u, d));
def('noticeCampaignRemindUnread', T, (u, d) => noticeCampaignRemindUnread(u, d));
def('noticePrefsGet', ANY, u => noticePrefsGet(u));
def('noticePrefsSave', ANY, (u, d) => noticePrefsSave(u, d));
def('sweepExamTermReminders', 'a', () => sweepExamTermReminders());
/** Thêm giờ cho từng học sinh trong một kỳ thi (phút). 0 là gỡ bỏ. Bài đang làm
 * dở được kéo dài hạn ngay; bài bắt đầu sau đó dùng hạn mới. */
def('setExtraTime', T, (u, d) => {
  const c = contest(u, d.contest_id);
  const x = one("SELECT * FROM users WHERE id=? AND role='student'", d.user_id); if (!x) deny();
  const ids = classIdsOf(c); if (ids.length && !ids.some(id => member(x, id))) throw new E('Học sinh này không thuộc lớp của kỳ thi.');
  const m = int(d.minutes, 0, 600, 'Số phút thêm');
  tx(() => {
    if (m === 0) run('DELETE FROM contest_extras WHERE contest_id=? AND user_id=?', c.id, x.id);
    else run('INSERT INTO contest_extras(contest_id,user_id,minutes,by_id,created) VALUES(?,?,?,?,?) ON CONFLICT(contest_id,user_id) DO UPDATE SET minutes=excluded.minutes,by_id=excluded.by_id,created=excluded.created', c.id, x.id, m, u.id, now());
    // --- Giao cho nhiều lớp (Phần A): hạn nộp theo lớp của học sinh này ---
    const cap = studentCloseCap({ id: x.id, role: 'student' }, c);
    for (const a of all("SELECT a.id,a.started,a.photo_grace,s.duration FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NULL", c.id, x.id)) {
      /* --- Chờ chấm C (B): hạn tính từ PHIÊN ĐANG MỞ (session.started +
       *  duration + extra), không dùng attempts.started gốc — sau khi mở lại,
       *  thêm giờ không làm deadline rơi về quá khứ. Tổng thời gian làm
       *  không vượt duration + extra (+ 2 phút tải ảnh nếu đã dùng). --- */
      const base = deadlineBase(a); // --- Chờ chấm C: hạn tính từ phiên đang mở, hoặc giờ mở lại nếu bài đã mở lại mà chưa bắt đầu lại ---
      const totalMin = a.duration + m + (a.photo_grace ? 2 : 0);
      run('UPDATE attempts SET deadline=? WHERE id=?', Math.min(base + totalMin * 6e4, cap ?? Infinity), a.id);
    }
  });
  log(u, 'thêm giờ', x.id); return { minutes: m };
});
/** Mở lại bài đã nộp nhầm: bắt buộc ghi lý do, lý do lưu vào bảng reopens và
 * hiện cho giáo viên ở trang giám sát. Bài làm và đáp án đã lưu được giữ
 * nguyên; điểm cũ bị xóa để chấm lại sau khi nộp lại. */
def('reopenAttempt', T, (u, d) => {
  const a = one('SELECT * FROM attempts WHERE id=?', d.attempt_id); if (!a?.submitted) deny();
  const s = setOf(a.set_id); if (!s.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
  if (one("SELECT 1 FROM attempts WHERE set_id=? AND user_id=? AND kind='contest' AND submitted IS NULL AND id<>?", a.set_id, a.user_id, a.id)) throw new E('Học sinh đang làm một lượt khác của bộ đề này.');
  const reason = str(d.reason, 500, 'lý do mở lại');
  const extra = one('SELECT minutes FROM contest_extras WHERE contest_id=? AND user_id=?', s.contest_id, a.user_id)?.minutes || 0;
  // --- Giao cho nhiều lớp (Phần A): hạn nộp theo lớp của học sinh này ---
  const deadline = Math.min(now() + (s.duration + extra) * 6e4, studentCloseCap({ id: a.user_id, role: 'student' }, { id: s.contest_id, closed: s.closed, open_at: s.open_at, close_at: s.close_at }) ?? Infinity);
  tx(() => {
    run('INSERT INTO reopens VALUES(?,?,?,?,?)', uid(), a.id, u.id, reason, now());
    /* --- Chờ chấm C (B): đóng phiên cũ tại giờ mở lại (lý do 'reopen').
     *  Phiên mới chỉ tạo khi học sinh bắt đầu lại (begin/ensureSession) —
     *  attempts.started gốc giữ nguyên làm mốc lịch sử. --- */
    try { closeSession(a.id, now(), 'reopen'); } catch (e) { console.error('close session on reopen', e); }
    run('UPDATE attempts SET submitted=NULL,reason=NULL,score=NULL,auto=NULL,correct=NULL,total=NULL,deadline=? WHERE id=?', deadline, a.id);
  });
  log(u, 'mở lại bài', a.id); return { deadline };
});
/** Tạo đợt thi bù gắn với kỳ thi gốc: sao chép bộ đề, chỉ học sinh được chỉ
 * định mới thấy và vào được (gate + contestRows đều kiểm tra contest_allow). */
def('createMakeup', T, (u, d) => {
  const p = contest(u, d.parent_id);
  const title = str(d.title, 200, 'tên đợt thi bù'), o = when(d.open_at), c = when(d.close_at);
  if (o && c && c <= o) throw new E('Giờ đóng phải sau giờ mở.');
  const ids = [...new Set((d.student_ids || []).filter(Boolean))].slice(0, 200); if (!ids.length) throw new E('Hãy chọn ít nhất một học sinh.');
  const pids = classIdsOf(p);
  for (const sid of ids) { const x = one("SELECT * FROM users WHERE id=? AND role='student'", sid); if (!x || (pids.length && !pids.some(id => member(x, id)))) throw new E('Danh sách có học sinh không thuộc lớp của kỳ thi gốc.'); }
  const id = uid();
  tx(() => {
    run('INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, title, p.class_id, uniq(6, 'contests'), o, c, int(d.max_attempts ?? 1, 1, 20, 'Số lượt làm'), p.shuffle, p.monitor, p.reveal, now());
    for (const cid of pids) run('INSERT INTO contest_classes(contest_id,class_id) VALUES(?,?)', id, cid);
    run('INSERT INTO contest_makeup VALUES(?,?)', id, p.id);
    for (const sid of ids) run('INSERT INTO contest_allow VALUES(?,?)', id, sid);
    for (const s of all('SELECT * FROM sets WHERE contest_id=? ORDER BY pos', p.id)) run('INSERT INTO sets(id,contest_id,exam_id,ver,title,subject_id,duration,content,answers,groups,pos) VALUES(?,?,?,?,?,?,?,?,?,?,?)', uid(), id, s.exam_id, s.ver, s.title, s.subject_id, s.duration, s.content, s.answers, s.groups, s.pos); // --- Đề hôm nay (phần 2): liệt kê cột rõ ràng (sets.shuffle mặc định 0; đảo của thi bù lấy từ kỳ thi) ---
  });
  for (const sid of ids) notify(sid, 'contest', `Bài thi bù: ${title}`, `${u.name} đã xếp cho bạn một đợt thi bù “${title}”.`, id);
  bumpClassVersions(pids); // --- Cập nhật nhanh (Mở đề bước 3) ---
  log(u, 'tạo thi bù', id); return { id };
});

/* ---------- Lịch thi: đọc file .xlsx/.csv đã tải lên (bản sao y hệt hàm cùng
 * tên trong server/knowledge.mjs, phần 5 chưa lên web; chỉ tách bảng, không
 * dùng logic bản đồ kiến thức) ---------- */
const decodeEnt = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (a, x) => x[0] === '#' ? String.fromCodePoint(/^#x/i.test(x) ? parseInt(x.slice(2), 16) : +x.slice(1)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[x] ?? a);
const colOf = r => { const m = /^[A-Z]+/.exec(r); let n = 0; for (const ch of m[0]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
export function parseXlsx(buf) {
  const z = unzip(buf);
  const ss = [];
  const ssXml = z.get('xl/sharedStrings.xml');
  if (ssXml) for (const si of ssXml().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g))
    ss.push([...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => decodeEnt(m[1])).join(''));
  let name = 'xl/worksheets/sheet1.xml';
  if (!z.get(name)) { const cands = [...z.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort(); name = cands[0]; }
  if (!name) throw new E('Không tìm thấy bảng tính trong file.');
  const xml = z.get(name)().toString('utf8');
  const rows = [];
  for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cm of row[1].matchAll(/<c\s+([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[3] || '';
      const r = /r="([A-Z]+\d+)"/.exec(attrs)?.[1]; if (!r) continue;
      const t = /t="(\w+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      const is = /<is>([\s\S]*?)<\/is>/.exec(body);
      let val = '';
      if (t === 's' && v !== undefined) val = ss[+v] ?? '';
      else if (t === 'inlineStr' && is) val = [...is[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => decodeEnt(m[1])).join('');
      else if (v !== undefined) val = decodeEnt(v);
      cells[colOf(r)] = val;
    }
    if (cells.some(c => String(c ?? '').trim())) rows.push(cells.map(c => c ?? ''));
  }
  if (!rows.length) throw new E('File không có dòng dữ liệu nào.');
  return rows;
}
function readImportFile(u, fileId) {
  const f = one('SELECT * FROM files WHERE id=? AND deleted IS NULL', fileId);
  if (!f || (f.owner !== u.id && u.role !== 'admin')) throw new E('Không tìm thấy tệp.');
  const buf = readFileSync(join(FILES, f.id));
  if (/\.xlsx$/i.test(f.name)) return parseXlsx(buf);
  if (/\.csv$/i.test(f.name)) return parseCsv(buf.toString('utf8'));
  throw new E('Chỉ nhận file .xlsx hoặc .csv.');
}

/* ---------- Lịch thi (server/schedule.mjs) ---------- */
// Hai loại buổi thi: lịch thi tại trường (giáo viên nhập, bảng sched_sessions)
// và kỳ thi trực tuyến (lấy từ contests, không nhập lại). Thông báo dùng chung
// bảng notices và hàm notify() của notify.mjs; mốc nhắc 3d/1d/1h, mặc định 1d+1h.
// Bộ quét nhắc chạy mỗi phút qua startScheduleSweep() (xem WIRING.md); mỗi
// action lịch thi cũng gọi lazySweep() để nhắc vẫn chạy khi chưa nối dòng đó.
def('schedule', ANY, (u, d) => {
  lazySweep();
  const from = Number(d.from), to = Number(d.to);
  if ((Number.isFinite(from) && Number.isFinite(to)) && (to - from > 366 * DAY || to <= from)) throw new E('Khoảng thời gian không hợp lệ.');
  return listSessions(u, { from: Number.isFinite(from) ? from : undefined, to: Number.isFinite(to) ? to : undefined, class_id: d.class_id || undefined, subject_id: d.subject_id || undefined, kind: d.kind || undefined });
});
def('scheduleSession', ANY, (u, d) => { lazySweep(); const s = sessionDetail(u, d.key); if (!s) deny(); return s; });
def('scheduleUpcoming', ANY, u => { lazySweep(); return upcomingFor(u); });
def('saveSession', T, (u, d) => saveSession(u, d));
def('cancelSession', T, (u, d) => cancelSession(u, d.id));
def('setContestRemind', T, (u, d) => setContestRemind(u, d.contest_id, d.remind));
def('scheduleIcs', ANY, (u, d) => { const r = icsFor(u, d.key); if (!r) deny(); return r; });
def('scheduleReads', T, (u, d) => { const r = readCounts(u, d.key); if (!r) deny(); return r; });
def('importSchedule', T, (u, d) => {
  const rows = d.file_id ? readImportFile(u, d.file_id) : parsePaste(String(d.text || ''));
  return { rows: rowsToSessions(u, rows) };
});
def('importScheduleConfirm', T, (u, d) => {
  if (!Array.isArray(d.rows) || !d.rows.length) throw new E('Không có dòng nào để nhập.');
  return importSessions(u, d.rows);
});

/* ---------- Bản đồ kiến thức ----------
 * Cây dùng chung theo (môn, khối); mức nắm vững chỉ để gợi ý việc học và
 * nhóm ôn tập, không dùng để tính điểm chính thức. */
def('kTrees', 'ta', () => listTrees());
def('kTree', 'ta', (u, d) => {
  const s = one('SELECT * FROM subjects WHERE id=?', d.subject_id); if (!s) throw new E('Vui lòng chọn môn học.');
  const g = grd(d.grade);
  return { subject: { id: s.id, name: s.name }, grade: g, topics: treeFor(s.id, g) };
});
def('kSaveTopic', 'ta', (u, d) => { const r = saveTopic(u, d); log(u, 'sửa cây kiến thức', r.id); return r; });
def('kDeleteTopic', 'ta', (u, d) => { deleteTopic(u, d.id); log(u, 'xóa chủ đề trong cây kiến thức', d.id); });
def('kSaveReq', 'ta', (u, d) => { const r = saveReq(u, d); log(u, 'sửa yêu cầu cần đạt', r.id); return r; });
def('kDeleteReq', 'ta', (u, d) => { deleteReq(u, d.id); log(u, 'xóa yêu cầu cần đạt', d.id); });
def('kSetPrereq', 'ta', (u, d) => { setPrereq(u, d.req_id, d.pre_id); log(u, 'đặt điều kiện học trước', d.req_id); });
def('kDelPrereq', 'ta', (u, d) => { delPrereq(u, d.req_id, d.pre_id); });
/** Nhập cây từ file .xlsx/.csv đã tải lên (kind 'mat') hoặc từ văn bản dán. */
def('kImport', 'ta', (u, d) => {
  let rows;
  if (d.file_id) rows = readImportFile(u, d.file_id);
  else rows = parseKCsv(String(d.text || ''));
  const { records } = rowsToRecords(rows);
  const r = importRecords(u, records, d.subject_id || null, d.grade ? grd(d.grade) : null);
  log(u, 'nhập cây kiến thức', `${r.reqs} yêu cầu`);
  return r;
});
def('kLink', 'ta', (u, d) => { const r = linkItems(u, d.kind, d.item_ids, d.req_id, d.level); log(u, 'gắn nội dung vào yêu cầu', d.req_id); return r; });
def('kUnlink', 'ta', (u, d) => { unlinkItems(u, d.kind, d.item_ids, d.req_id); });
def('kLinks', 'ta', (u, d) => linksFor(u, d.req_id));
def('kExamsForReq', 'ta', (u, d) => examsForReq(u, d.req_id));
def('kMyMap', 's', u => studentMap(u.id));
def('kSkipTask', 's', (u, d) => { skipTask(u.id, d.req_id, d.kind); return { ok: true }; });
def('kClassMap', 'ta', (u, d) => { cls(u, d.class_id); const s = one('SELECT * FROM subjects WHERE id=?', d.subject_id); if (!s) throw new E('Vui lòng chọn môn học.'); return classMastery(d.class_id, s.id); });

def('kAssignRemedial', 'ta', (u, d) => {
  const c = cls(u, d.class_id);
  const req = one('SELECT r.*,t.subject_id,t.grade FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id WHERE r.id=?', d.req_id); if (!req) deny();
  if (req.grade !== c.grade) throw new E('Yêu cầu này không thuộc khối của lớp.');
  const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.exam_id);
  if (!e || e.status !== 'ready' || !(e.owner === u.id || adm(u) || bankOk(u, e))) deny();
  const ids = [...new Set((d.student_ids || []).filter(Boolean))].slice(0, 200);
  if (!ids.length) throw new E('Hãy chọn ít nhất một học sinh.');
  for (const sid of ids) if (!one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", c.id, sid)) throw new E('Danh sách có học sinh không thuộc lớp.');
  const title = str(d.title || 'Bài ôn thêm', 200, 'tên bài');
  const id = uid();
  tx(() => {
    run('INSERT INTO contests(id,owner,title,class_id,code,open_at,close_at,max_attempts,shuffle,monitor,reveal,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, title, c.id, uniq(6, 'contests'), null, null, int(d.max_attempts ?? 1, 1, 20, 'Số lượt làm'), 0, 'none', 'after', now());
    run('INSERT INTO contest_classes(contest_id,class_id) VALUES(?,?)', id, c.id);
    snap(e, id, 0, null);
    for (const sid of ids) run('INSERT INTO contest_allow VALUES(?,?)', id, sid);
  });
  for (const sid of ids) notify(sid, 'contest', 'Bài ôn thêm', `${u.name} vừa giao cho bạn một bài ôn thêm.`, id);
  bumpClassVersion(c.id); // --- Cập nhật nhanh (Mở đề bước 3) ---
  log(u, 'giao bài ôn thêm', id); return { id };
});


/* ---------- Bảng tiêu chí: chấm tự luận / thực hành / sản phẩm ----------
 * Điểm tiêu chí lưu theo XU (số nguyên) nên tổng điểm không lệch do số thực.
 * Điểm chi tiết theo tiêu chí chỉ học sinh thấy khi đã công bố (kỳ thi: theo
 * luật công bố đáp án; bài tự luận: khi giáo viên công bố điểm) VÀ giáo viên
 * đã bật công bố cho điểm đó. Đánh giá chéo không bao giờ thành điểm. */
import { cleanRubric, scoreRubric, rubricMax, parseRubricXlsx, parseRubricCsv, peerCode, portfolioHtml, fmtCents, essayQuestionMaxCents } from './rubrics.mjs';
const rubOf = (u, id) => { const r = one('SELECT * FROM rubrics WHERE id=?', id); if (!r || (r.owner !== u.id && !adm(u))) deny(); return r; };
const linkOf = (kind, target_id, qid) => one('SELECT * FROM rubric_links WHERE kind=? AND target_id=? AND question_id=?', kind, target_id, qid);
const setQ = (u, setId) => { const s = setOf(setId); if (!s?.contest_id || (s.c_owner !== u.id && !adm(u))) deny(); return s; };
const subOf = (u, subId) => { const s = one('SELECT * FROM essay_subs WHERE id=?', subId); if (!s?.submitted) deny(); return { s, e: essay(u, s.essay_id) }; };
const rubricOf = r => ({ ...r, criteria: J(r.criteria) });
const saveMarks = (scoreId, marks, allowImage) => {
  run('DELETE FROM rubric_marks WHERE score_id=?', scoreId);
  for (const mk of (marks || []).slice(0, 50)) {
    if (mk.type === 'text') { const a = String(mk.anchor || '').slice(0, 500), t = String(mk.text || '').slice(0, 2000); if (!a.trim() || !t.trim()) continue; run('INSERT INTO rubric_marks(id,score_id,type,anchor,text,created) VALUES(?,?,?,?,?,?)', uid(), scoreId, 'text', a, t, now()); }
    else if (mk.type === 'image' && allowImage) { const x = Number(mk.x), y = Number(mk.y); if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1) || !String(mk.text || '').trim()) continue; run('INSERT INTO rubric_marks(id,score_id,type,anchor,text,x,y,created) VALUES(?,?,?,?,?,?,?,?)', uid(), scoreId, 'image', String(mk.img || mk.anchor || ''), String(mk.text).slice(0, 2000), x, y, now()); }
  }
};
const scoreRow = (kind, ref_id, qid) => one('SELECT * FROM rubric_scores WHERE kind=? AND ref_id=? AND qid=?', kind, ref_id, qid);
const upsertScore = (kind, ref_id, qid, rubric_id, per, total, by_id) => {
  const ex = scoreRow(kind, ref_id, qid);
  if (ex) { run('UPDATE rubric_scores SET rubric_id=?,levels=?,total_cents=?,by_id=?,updated=? WHERE id=?', rubric_id, JSON.stringify(per), total, by_id, now(), ex.id); return ex; }
  const id = uid(); run('INSERT INTO rubric_scores(id,kind,ref_id,qid,rubric_id,levels,total_cents,published,by_id,updated) VALUES(?,?,?,?,?,?,?,0,?,?)', id, kind, ref_id, qid, rubric_id, JSON.stringify(per), total, by_id, now()); return { id };
};

def('rubrics', T, u => all('SELECT * FROM rubrics WHERE owner=? OR ? ORDER BY updated DESC', u.id, adm(u) ? 1 : 0).map(rubricOf));
def('saveRubric', T, (u, d) => {
  let c; try { c = cleanRubric(d); } catch (e) { throw new E(e.message); }
  const v = [c.title, d.subject_id ? subj(d.subject_id) : null, d.grade ? grd(d.grade) : null, !!d.show, JSON.stringify(c.criteria), now()];
  if (d.id) { rubOf(u, d.id); run('UPDATE rubrics SET title=?,subject_id=?,grade=?,show=?,criteria=?,updated=? WHERE id=?', ...v, d.id); return { id: d.id }; }
  const id = uid(); run('INSERT INTO rubrics(id,owner,title,subject_id,grade,show,criteria,created,updated) VALUES(?,?,?,?,?,?,?,?,?)', id, u.id, ...v, now()); return { id };
});
def('deleteRubric', T, (u, d) => { rubOf(u, d.id); if (one('SELECT 1 FROM rubric_links WHERE rubric_id=?', d.id)) throw new E('Bảng tiêu chí đang được gắn vào bài làm. Hãy gỡ liên kết trước khi xóa.'); run('DELETE FROM rubrics WHERE id=?', d.id); });
def('importRubric', T, (u, d) => {
  let c;
  try {
    if (d.xlsx) { const buf = Buffer.from(String(d.xlsx), 'base64'); if (buf.length > 2e6) throw new Error('File quá lớn (tối đa 2 MB).'); c = parseRubricXlsx(buf); }
    else c = parseRubricCsv(String(d.csv || ''));
  } catch (e) { throw new E(e.message); }
  const id = uid(), t = now(), title = str(d.title, 200) || 'Bảng tiêu chí nhập từ file';
  run('INSERT INTO rubrics(id,owner,title,subject_id,grade,show,criteria,created,updated) VALUES(?,?,?,?,?,?,?,?,?)', id, u.id, title, null, null, 0, JSON.stringify(c.criteria), t, t);
  return { id, criteria: c.criteria };
});
/** Gắn bảng tiêu chí vào một câu tự luận. Tổng điểm tối đa của bảng phải
 * bằng đúng điểm tối đa của câu (so theo xu); lệch thì báo rõ số lệch. */
def('linkRubric', T, (u, d) => {
  const rb = rubOf(u, d.rubric_id); let qmax;
  if (d.kind === 'set') { const s = setQ(u, d.target_id), q = J(s.content).find(x => x.id === d.question_id && x.type === 'essay'); if (!q) deny(); qmax = essayQuestionMaxCents(J(s.content), J(s.groups), q.id); }
  else if (d.kind === 'essay') { const e = essay(u, d.target_id), q = J(e.questions).find(x => x.id === d.question_id); if (!q) deny(); qmax = Math.round(Number(q.max) * 100); }
  else deny();
  const mx = rubricMax({ criteria: J(rb.criteria) });
  if (mx !== qmax) throw new E(`Tổng điểm tối đa của bảng tiêu chí là ${fmtCents(mx)}, điểm tối đa của câu là ${fmtCents(qmax)} — lệch ${fmtCents(Math.abs(mx - qmax))} điểm. Hãy sửa mức điểm trong bảng tiêu chí rồi gắn lại.`);
  run(`INSERT INTO rubric_links(id,rubric_id,kind,target_id,question_id,show) VALUES(?,?,?,?,?,?) ON CONFLICT(kind,target_id,question_id) DO UPDATE SET rubric_id=excluded.rubric_id,show=excluded.show`, uid(), rb.id, d.kind, d.target_id, d.question_id, d.show === undefined ? (rb.show ? 1 : 0) : (d.show ? 1 : 0));
  return { ok: true };
});
def('unlinkRubric', T, (u, d) => { const l = one('SELECT * FROM rubric_links WHERE id=?', d.id); if (!l) deny(); if (l.kind === 'set') setQ(u, l.target_id); else essay(u, l.target_id); run('DELETE FROM rubric_links WHERE id=?', d.id); });
def('rubricLinks', T, (u, d) => {
  if (d.kind === 'set') { const s = setQ(u, d.target_id); return all('SELECT * FROM rubric_links WHERE kind=? AND target_id=?', 'set', s.id).map(l => ({ ...l, rubric: rubricOf(rubOf(u, l.rubric_id)) })); }
  const e = essay(u, d.target_id); return all('SELECT * FROM rubric_links WHERE kind=? AND target_id=?', 'essay', e.id).map(l => ({ ...l, rubric: rubricOf(rubOf(u, l.rubric_id)) }));
});
/** Học sinh xem bảng tiêu chí trước khi làm — chỉ khi giáo viên cho phép
 * (cờ show ở liên kết). */
def('rubricForWork', ANY, (u, d) => {
  const l = linkOf(d.kind, d.target_id, d.question_id); if (!l || !l.show) deny();
  if (d.kind === 'essay') { const e = one('SELECT * FROM essays WHERE id=?', d.target_id); if (!e || e.status === 'draft' || !member(u, e.class_id)) deny(); }
  else { const s = setOf(d.target_id); if (!s?.contest_id) deny(); gate(u, one('SELECT * FROM contests WHERE id=?', s.contest_id)); }
  // Học sinh xem bảng tiêu chí vì giáo viên đã cho phép: không kiểm tra quyền
  // sở hữu bảng (rubOf chỉ dùng cho giáo viên).
  const rb = one('SELECT * FROM rubrics WHERE id=?', l.rubric_id); if (!rb) deny();
  return rubricOf(rb);
});

/* ---------- Ngân hàng nhận xét cá nhân ---------- */
def('commentBank', T, u => all('SELECT * FROM comment_bank WHERE owner=? ORDER BY created DESC', u.id));
def('saveComment', T, (u, d) => {
  const t = str(d.text, 1000, 'câu nhận xét');
  if (d.id) { const c = one('SELECT * FROM comment_bank WHERE id=?', d.id); if (!c || c.owner !== u.id) deny(); run('UPDATE comment_bank SET text=? WHERE id=?', t, d.id); return { id: d.id }; }
  const id = uid(); run('INSERT INTO comment_bank VALUES(?,?,?,?)', id, u.id, t, now()); return { id };
});
def('deleteComment', T, (u, d) => { const c = one('SELECT * FROM comment_bank WHERE id=?', d.id); if (!c || (c.owner !== u.id && !adm(u))) deny(); run('DELETE FROM comment_bank WHERE id=?', d.id); });

/* ---------- Chấm theo tiêu chí: bài thi (attempt) ---------- */
def('rubricAttempt', T, (u, d) => {
  const a = fresh(d.attempt_id), s = a && setOf(a.set_id);
  if (!a?.submitted || !s?.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
  const q = J(s.content).find(x => x.id === d.qid && x.type === 'essay'); if (!q) deny();
  const anon = !!d.anon;
  const rows = all("SELECT a.id,a.user_id,a.submitted,x.name,(SELECT 1 FROM rubric_scores WHERE kind='attempt' AND ref_id=a.id AND qid=?) scored FROM attempts a JOIN users x ON x.id=a.user_id WHERE a.set_id=? AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted", q.id, s.id);
  const idx = rows.findIndex(r => r.id === a.id);
  const link = linkOf('set', s.id, q.id);
  const score = scoreRow('attempt', a.id, q.id);
  return {
    attempt_id: a.id, set_id: s.id, contest_id: s.contest_id, title: s.c_title || s.title, anon,
    question: { id: q.id, text: q.text, max: fmtCents(essayQuestionMaxCents(J(s.content), J(s.groups), q.id)), image: q.image || null },
    answer: J(a.saved)[q.id] ?? null,
    who: anon ? null : { name: rows[idx]?.name },
    code: peerCode(Math.max(0, idx)),
    queue: rows.map((r, i) => ({ attempt_id: r.id, code: peerCode(i), scored: !!r.scored, ...(anon ? {} : { name: r.name }) })),
    rubric: link ? rubricOf(rubOf(u, link.rubric_id)) : null,
    score: score ? { levels: J(score.levels), total: score.total_cents / 100, published: !!score.published } : null,
    marks: score ? all('SELECT * FROM rubric_marks WHERE score_id=? ORDER BY created', score.id) : [],
    bank: all('SELECT * FROM comment_bank WHERE owner=? ORDER BY created DESC', u.id),
  };
});
/** Chấm một câu tự luận trong bài thi theo bảng tiêu chí đã gắn. Điểm từng
 * tiêu chí cộng theo xu rồi ghi vào điểm tay của câu (cùng đường tính như
 * gradeEssay, nhưng không sửa hàm đó). */
def('saveRubricScore', T, (u, d) => tx(() => {
  const a0 = fresh(d.attempt_id), s = a0 && setOf(a0.set_id);
  if (!a0?.submitted || !s?.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
  const a = one('SELECT * FROM attempts WHERE id=?', d.attempt_id); // --- Chờ chấm C: đọc lại manual trong transaction (chống ghi đè khi hai giáo viên chấm cùng lúc) ---
  const q = J(s.content).find(x => x.id === d.qid && x.type === 'essay'); if (!q) deny();
  const sv = J(a.saved), m = J(a.manual);
  if (d.clear) {
    const sc = scoreRow('attempt', a.id, q.id); if (sc) { run('DELETE FROM rubric_marks WHERE score_id=?', sc.id); run('DELETE FROM rubric_scores WHERE id=?', sc.id); }
    delete m[q.id];
    const r = grade(J(s.content), J(s.answers), J(s.groups), sv, a.branch, m);
    run('UPDATE attempts SET manual=?,score=?,correct=? WHERE id=?', JSON.stringify(m), r.score, r.correct, a.id);
    refreshGradeStateAttempt(u, { ...a, manual: JSON.stringify(m) }, s);
    return { cleared: true, score: r.score };
  }
  if (!answered(q, sv[q.id])) throw new E('Câu này chưa có bài làm.');
  const link = linkOf('set', s.id, q.id); if (!link) throw new E('Câu này chưa gắn bảng tiêu chí.');
  const rb = rubricOf(rubOf(u, link.rubric_id));
  let res; try { res = scoreRubric(rb, d.levels || {}); } catch (e) { throw new E(e.message); }
  const r0 = grade(J(s.content), J(s.answers), J(s.groups), sv, a.branch, m);
  m[q.id] = res.total / 100;
  const r = grade(J(s.content), J(s.answers), J(s.groups), sv, a.branch, m);
  const sc = upsertScore('attempt', a.id, q.id, rb.id, res.per, res.total, u.id);
  saveMarks(sc.id, d.marks, false);
  if (str(d.comment, 5000)) run('INSERT INTO rubric_marks(id,score_id,type,text,created) VALUES(?,?,?,?,?)', uid(), sc.id, 'note', str(d.comment, 5000), now());
  run('UPDATE attempts SET manual=?,score=?,correct=? WHERE id=?', JSON.stringify(m), r.score, r.correct, a.id);
  log(u, 'chấm theo tiêu chí', a.id);
  refreshGradeStateAttempt(u, { ...a, manual: JSON.stringify(m) }, s);
  if (r0.pending && !r.pending && r.score !== null) notify(a.user_id, 'score', `Bài ${s.c_title || s.title} đã có điểm`, 'Điểm đã được cập nhật. Mở trang kết quả để xem.', a.id);
  return { total: res.total / 100, score: r.score };
}));
/** Bật/tắt công bố điểm theo tiêu chí cho học sinh (theo câu, hoặc tất cả
 * các câu trong một bộ đề khi all=1). */
def('publishRubricScore', T, (u, d) => {
  const on = !!d.publish;
  if (d.kind === 'attempt') {
    const a = fresh(d.attempt_id), s = a && setOf(a.set_id);
    if (!a?.submitted || !s?.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
    if (d.all) run("UPDATE rubric_scores SET published=? WHERE kind='attempt' AND ref_id IN (SELECT id FROM attempts WHERE set_id=?)", on ? 1 : 0, s.id);
    else { const sc = scoreRow('attempt', a.id, d.qid); if (!sc) throw new E('Câu này chưa có điểm theo tiêu chí.'); run('UPDATE rubric_scores SET published=? WHERE id=?', on ? 1 : 0, sc.id); }
  } else {
    const { s } = subOf(u, d.sub_id);
    if (d.all) run("UPDATE rubric_scores SET published=? WHERE kind='essaysub' AND ref_id=?", on ? 1 : 0, s.id);
    else { const sc = scoreRow('essaysub', s.id, d.qid); if (!sc) throw new E('Câu này chưa có điểm theo tiêu chí.'); run('UPDATE rubric_scores SET published=? WHERE id=?', on ? 1 : 0, sc.id); }
  }
  return { published: on };
});

/* ---------- Chấm theo tiêu chí: bài tự luận (essay_sub) ---------- */
def('rubricEssaySub', T, (u, d) => {
  const { s, e } = subOf(u, d.sub_id);
  const q = J(e.questions).find(x => x.id === d.qid); if (!q) deny();
  const link = linkOf('essay', e.id, q.id);
  const round = d.round === undefined || d.round === null ? null : one('SELECT * FROM essay_resubs WHERE sub_id=? AND round=?', s.id, d.round);
  if (d.round !== undefined && d.round !== null && !round) deny();
  const score = scoreRow(round ? 'resub' : 'essaysub', round ? round.id : s.id, q.id);
  const st = one('SELECT name,username FROM users WHERE id=?', s.user_id);
  const subs = all("SELECT s2.id,s2.user_id,x.name,(SELECT 1 FROM rubric_scores WHERE kind='essaysub' AND ref_id=s2.id AND qid=?) scored FROM essay_subs s2 JOIN users x ON x.id=s2.user_id WHERE s2.essay_id=? AND s2.submitted IS NOT NULL ORDER BY s2.submitted", q.id, e.id);
  const sidx = subs.findIndex(r => r.id === s.id);
  return {
    sub_id: s.id, essay_id: e.id, title: e.title, published: !!e.published, round: round ? round.round : null,
    student: st, question: q, answer: J((round || s).answers)[q.id] || {},
    rubric: link ? rubricOf(rubOf(u, link.rubric_id)) : null,
    score: score ? { levels: J(score.levels), total: score.total_cents / 100, published: !!score.published } : null,
    comment: J((round || s).comments)[q.id] || '',
    marks: score ? all('SELECT * FROM rubric_marks WHERE score_id=? ORDER BY created', score.id) : [],
    bank: all('SELECT * FROM comment_bank WHERE owner=? ORDER BY created DESC', u.id),
    queue: subs.map((r, i) => ({ sub_id: r.id, code: peerCode(i), name: r.name, scored: !!r.scored })),
    queueIndex: sidx,
  };
});
def('saveRubricEssayScore', T, (u, d) => tx(() => {
  const { s: s0, e } = subOf(u, d.sub_id);
  const q = J(e.questions).find(x => x.id === d.qid); if (!q) deny();
  const round = d.round === undefined || d.round === null ? null : one('SELECT * FROM essay_resubs WHERE sub_id=? AND round=?', s0.id, d.round);
  if (d.round !== undefined && d.round !== null && !round) deny();
  if (e.published) throw new E('Bài đã công bố, không chấm lại được.');
  // --- Chờ chấm C: đọc lại điểm trong transaction (chống ghi đè khi hai giáo viên chấm cùng lúc) ---
  const cur = round || one('SELECT * FROM essay_subs WHERE id=?', s0.id);
  const s = s0;
  const sc = J(cur.scores), cm = J(cur.comments);
  if (d.clear) {
    const row = scoreRow(round ? 'resub' : 'essaysub', round ? round.id : s.id, q.id); if (row) { run('DELETE FROM rubric_marks WHERE score_id=?', row.id); run('DELETE FROM rubric_scores WHERE id=?', row.id); }
    delete sc[q.id];
    const full = J(e.questions).every(x => sc[x.id] !== undefined && sc[x.id] !== null && sc[x.id] !== '');
    if (round) run('UPDATE essay_resubs SET scores=?,graded=? WHERE id=?', JSON.stringify(sc), full ? 1 : 0, round.id);
    else run('UPDATE essay_subs SET scores=?,graded=? WHERE id=?', JSON.stringify(sc), full ? 1 : 0, s.id);
    refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', s.id), e);
    return { cleared: true };
  }
  const link = linkOf('essay', e.id, q.id); if (!link) throw new E('Câu này chưa gắn bảng tiêu chí.');
  const rb = rubricOf(rubOf(u, link.rubric_id));
  let res; try { res = scoreRubric(rb, d.levels || {}); } catch (e2) { throw new E(e2.message); }
  sc[q.id] = res.total / 100; if (d.comment !== undefined) cm[q.id] = str(d.comment, 5000);
  const full = J(e.questions).every(x => sc[x.id] !== undefined && sc[x.id] !== null && sc[x.id] !== '');
  const row = upsertScore(round ? 'resub' : 'essaysub', round ? round.id : s.id, q.id, rb.id, res.per, res.total, u.id);
  saveMarks(row.id, d.marks, true);
  if (round) run('UPDATE essay_resubs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, round.id);
  else run('UPDATE essay_subs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, s.id);
  log(u, 'chấm bài tự luận theo tiêu chí', s.id);
  refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', s.id), e);
  return { total: res.total / 100, graded: full };
}));

/* ---------- Học sinh xem điểm theo tiêu chí của mình ---------- */
def('myRubricScore', S, (u, d) => {
  const out = sc => { const rb = one('SELECT * FROM rubrics WHERE id=?', sc.rubric_id); return { visible: true, rubric: rb ? rubricOf(rb) : null, levels: J(sc.levels), total: sc.total_cents / 100, marks: all('SELECT * FROM rubric_marks WHERE score_id=? ORDER BY created', sc.id) }; };
  if (d.kind === 'attempt') {
    const a = mine(u, d.attempt_id); if (!a.submitted) deny();
    const s = setOf(a.set_id); if (!revealed(a, s)) return { visible: false };
    const sc = scoreRow('attempt', a.id, d.qid); if (!sc?.published) return { visible: false };
    return out(sc);
  }
  const s = one('SELECT * FROM essay_subs WHERE id=? AND user_id=?', d.sub_id, u.id); if (!s?.submitted) deny();
  const e = one('SELECT * FROM essays WHERE id=?', s.essay_id); if (!e?.published && !s?.published) return { visible: false };
  const sc = scoreRow('essaysub', s.id, d.qid); if (!sc?.published) return { visible: false };
  return out(sc);
});

/* ================= Phòng chấm (phần B, 28/12) =================
 * Máy chỉ GỢI Ý điểm; giáo viên duyệt mới thành điểm thật; công bố rồi học
 * sinh mới thấy. Luồng: gradeRoom (tải phòng) → saveGradeDraft (tự lưu nháp
 * sau 1 giây, lạc quan theo ver) → approveGrade (duyệt: ghi nháp vào điểm
 * thật, chưa thông báo) → publishGrades (công bố + thông báo, đếm số em
 * nhận được). Điểm nháp không chạm attempts.score / essay_subs.scores nên
 * điểm tổng và số chờ chấm không đổi cho tới khi duyệt. */
const LOCK_MS = 120000; // khóa tư vấn: hết hạn sau 2 phút không có nhịp
const draftRow = (kind, ref_id, qid) => one('SELECT * FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', kind, ref_id, qid);
const draftOfWork = (kind, ref_id) => all('SELECT * FROM grade_drafts WHERE kind=? AND ref_id=?', kind, ref_id);
const lockRow = (kind, ref_id) => one('SELECT * FROM grade_locks WHERE kind=? AND ref_id=?', kind, ref_id);
/* Giữ khóa tư vấn: chỉ nhận khóa khi không có người khác đang giữ khóa tươi
 * (dưới 2 phút); có người khác giữ thì không cướp khóa, chỉ báo cho giao diện.
 * Trả true khi mình đang giữ khóa. Ver của nháp mới là cơ chế chống ghi đè
 * thật sự; khóa chỉ để cảnh báo sớm. */
const touchLock = (kind, ref_id, u) => { const l = lockRow(kind, ref_id); if (l && l.grader_id !== u.id && now() - l.updated <= LOCK_MS) return false; run(`INSERT INTO grade_locks(kind,ref_id,grader_id,name,updated) VALUES(?,?,?,?,?) ON CONFLICT(kind,ref_id) DO UPDATE SET grader_id=excluded.grader_id,name=excluded.name,updated=excluded.updated`, kind, ref_id, u.id, u.name, now()); return true; };
const lockInfo = (kind, ref_id, u) => { const l = lockRow(kind, ref_id); if (!l) return { holder: null, mine: false }; if (l.grader_id === u.id) return { holder: null, mine: true }; if (now() - l.updated > LOCK_MS) return { holder: null, mine: false }; return { holder: { name: l.name, at: l.updated }, mine: false }; };
/* Bài làm trong phòng chấm: attempt (kỳ thi) hoặc essay_sub (tự luận — bản
 * nộp lại mới nhất quyết định đáp án/điểm, như pendingGrading). Chỉ chủ bài
 * hoặc quản trị. */
const roomWork = (u, kind, refId) => {
  if (kind === 'attempt') {
    const a = fresh(refId), s = a && setOf(a.set_id);
    if (!a?.submitted || !s?.contest_id || (s.c_owner !== u.id && !adm(u))) deny();
    const st = one('SELECT id,name,username FROM users WHERE id=?', a.user_id);
    return { kind, refId: a.id, assignmentId: s.contest_id, title: s.c_title || s.title, classId: s.class_id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, submitted: a.submitted, set: s, attempt: a };
  }
  if (kind === 'essay') {
    const { s, e } = subOf(u, refId);
    const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id);
    const latest = rounds.length ? rounds[rounds.length - 1] : null;
    const st = one('SELECT id,name,username FROM users WHERE id=?', s.user_id);
    return { kind, refId: s.id, assignmentId: e.id, title: e.title, classId: e.class_id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, submitted: s.submitted, essay: e, sub: s, round: latest ? latest.round : null, latest };
  }
  deny();
};
/* Hàng chờ của cùng một bài (+lọc lớp): mỗi em một dòng kèm trạng thái tính
 * từ điểm thật + bản nháp. Trạng thái: pending (chờ chấm, hổ phách) / draft
 * (đang chấm, xanh dương) / graded (đã chấm, xanh lá) / published (đã công
 * bố, xanh lá + cờ). */
const roomQueue = (u, w, classId) => {
  const inClass = uid2 => !classId || one('SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status=?', classId, uid2, 'active');
  const out = [];
  /* --- Chờ chấm C: trạng thái hàng chờ dùng cùng gradeStateOf() — 'review'
   *  = đã nhập đủ điểm, chỉ còn duyệt; 'draft' = nháp dở, còn câu thiếu điểm. --- */
  const qStatus = stt => stt.state === 'pending' ? (stt.hasDraft ? 'draft' : 'pending') : stt.state;
  if (w.kind === 'attempt') {
    const bySet = new Map();
    /* --- Chấm hàng loạt (phần 3, 30/12): hàng chờ chỉ giữ lượt tính điểm
     *  (best/last theo cài đặt kỳ thi); lượt còn lại ẩn, không xóa. --- */
    const scoringByUser = new Map();
    const scoringOf = uid2 => {
      if (!scoringByUser.has(uid2)) scoringByUser.set(uid2, scoringAttemptOf(w.assignmentId, uid2)?.id || null);
      return scoringByUser.get(uid2);
    };
    for (const a of all(`SELECT a.*,x.name,x.username FROM attempts a JOIN users x ON x.id=a.user_id WHERE a.set_id IN (SELECT id FROM sets WHERE contest_id=?) AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted`, w.assignmentId)) {
      if (!inClass(a.user_id)) continue;
      if (a.id !== scoringOf(a.user_id)) continue; // lượt không tính điểm: ẩn khỏi hàng chờ
      let s = bySet.get(a.set_id); if (!s) { s = setOf(a.set_id); bySet.set(a.set_id, s); }
      const stt = gradeStateOfAttempt(a, s);
      out.push({ ref_id: a.id, name: a.name, username: a.username, avatar: avatarDescriptor(u, a.user_id), status: qStatus(stt), published: !!a.published, review: !!(s.close_at && a.submitted > s.close_at), done: stt.done, total: stt.total, submitted: a.submitted });
    }
  } else {
    const qs = J(w.essay.questions);
    for (const s of all(`SELECT s.*,x.name,x.username FROM essay_subs s JOIN users x ON x.id=s.user_id WHERE s.essay_id=? AND s.submitted IS NOT NULL ORDER BY s.submitted`, w.assignmentId)) {
      if (!inClass(s.user_id)) continue;
      const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id);
      const stt = gradeStateOfEssay(s, w.essay);
      out.push({ ref_id: s.id, name: s.name, username: s.username, avatar: avatarDescriptor(u, s.user_id), status: qStatus(stt), published: !!s.published, review: rounds.length > 0, done: stt.done, total: stt.total, submitted: s.submitted });
    }
  }
  return out;
};
const roomQuestionMax = (w, q, r) => w.kind === 'attempt' ? r.detail[q.id].max : Number(q.max) || 0;
const roomRubric = (u, w, q) => { const l = w.kind === 'attempt' ? linkOf('set', w.set.id, q.id) : linkOf('essay', w.essay.id, q.id); return l ? rubricOf(rubOf(u, l.rubric_id)) : null; };
const roomDraftOut = d => d ? { points: d.points_cents === null ? null : d.points_cents / 100, levels: J(d.levels) || null, comment: d.comment || '', ver: d.ver, by: d.grader_id, updated: d.updated } : null;
/** Hướng dẫn chấm đã lưu của một câu (nếu giáo viên đã sửa theo từng ý) —
 *  chỉ lấy bản đã lưu, còn không thì suggestEssay tự tách từ hướng dẫn gốc.
 *  Trả undefined khi chưa có bản lưu. */
const savedGuide = (kind, targetId, qid, fallbackGuide, max) => {
  const g = loadGuidePoints(kind, targetId, qid, fallbackGuide, max);
  return g.source === 'saved' ? g.points : undefined;
};
/** Tải toàn bộ phòng chấm cho một bài làm: đề + bài làm + đáp án/thang điểm +
 *  gợi ý máy + nháp + điểm đã duyệt + hàng chờ + khóa. Điểm nháp chỉ hiện
 *  với giáo viên; học sinh không có đường nào đọc được bảng này. */
def('gradeRoom', T, (u, d) => {
  const w = roomWork(u, d.kind, d.ref_id);
  const queue = roomQueue(u, w, d.class_id || null);
  const idx = queue.findIndex(q => q.ref_id === w.refId);
  const lockMine = touchLock(w.kind, w.refId, u);
  const className = w.classId ? one('SELECT name FROM classes WHERE id=?', w.classId)?.name || '' : '';
  const questions = [];
  let auto = 0, essayPart = 0, essayMax = 0, totalMax = 0;
  if (w.kind === 'attempt') {
    const s = w.set, a = w.attempt, content = J(s.content), keys = J(s.answers), groups = J(s.groups), sv = J(a.saved), m = J(a.manual), cm = J(a.comments) || {};
    const r = grade(content, keys, groups, sv, a.branch, m); auto = r.auto;
    for (const q of activeQs(content, a.branch)) {
      const det = r.detail[q.id], max = det.max, ans = sv[q.id] ?? null;
      const draft = roomDraftOut(draftRow('attempt', a.id, q.id));
      const pts = draft?.points ?? (q.type === 'essay' ? (typeof m[q.id] === 'number' ? m[q.id] : null) : det.pts);
      if (q.type === 'essay') { essayMax = Math.round((essayMax + max) * 100) / 100; if (pts !== null) essayPart = Math.round((essayPart + pts) * 100) / 100; }
      const ansText = q.type === 'essay' ? String(ans ?? '') : '';
      const imgs = q.type === 'essay' ? [...ansText.matchAll(/!\[.*?\]\(\/file\/([\w-]+)\)/g)].map(x => x[1]) : [];
      const sc = scoreRow('attempt', a.id, q.id);
      questions.push({ id: q.id, type: q.type, text: q.text, image: q.image || null, options: q.options || [], max, answer: ans, images: imgs, key: { answer: keys[q.id]?.answer ?? null, explain: keys[q.id]?.explain || '', guide: keys[q.id]?.guide || '' }, rubric: roomRubric(u, w, q), draft, approved: q.type === 'essay' && typeof m[q.id] === 'number' ? { points: m[q.id], comment: cm[q.id] || '', levels: sc ? J(sc.levels) : null, rubricPublished: !!sc?.published } : null, sugg: q.type === 'essay' ? suggestEssay({ guide: keys[q.id]?.guide, explain: keys[q.id]?.explain, text: q.text }, ansText.replace(/!\[.*?\]\(.*?\)/g, ''), max, savedGuide('attempt', w.assignmentId, q.id, keys[q.id]?.guide || '', max)) : { points: det.pts, basis: 'auto' } });
    }
    totalMax = 10; // tổng thang bài thi luôn 10 (xem totalPoints)
  } else {
    const e = w.essay, cur = w.latest || w.sub, ans = J(cur.answers) || {}, sc = J(cur.scores) || {}, cm = J(cur.comments) || {};
    for (const q of J(e.questions)) {
      const max = Number(q.max) || 0, a = ans[q.id] || {}, draft = roomDraftOut(draftRow('essay', w.sub.id, q.id));
      const pts = draft?.points ?? (sc[q.id] !== undefined && sc[q.id] !== null && sc[q.id] !== '' ? Number(sc[q.id]) : null);
      essayMax = Math.round((essayMax + max) * 100) / 100; if (pts !== null) essayPart = Math.round((essayPart + pts) * 100) / 100;
      const rs = scoreRow(w.latest ? 'resub' : 'essaysub', cur.id, q.id);
      questions.push({ id: q.id, type: 'essay', text: q.text, image: null, options: [], max, answer: a.text ?? '', images: (a.images || []).slice(0, 6), key: { answer: null, explain: '', guide: q.guide || '' }, rubric: roomRubric(u, w, q), draft, approved: sc[q.id] !== undefined && sc[q.id] !== null && sc[q.id] !== '' ? { points: Number(sc[q.id]), comment: cm[q.id] || '', levels: rs ? J(rs.levels) : null, rubricPublished: !!rs?.published } : null, sugg: suggestEssay(q, a.text || '', max, savedGuide('essay', w.assignmentId, q.id, q.guide || '', max)) });
    }
    totalMax = essayMax;
  }
  return { kind: w.kind, ref_id: w.refId, assignment_id: w.assignmentId, class_id: w.classId, class_name: className, title: w.title, student: w.student, submitted: w.submitted, round: w.round ?? null, published: w.kind === 'attempt' ? !!w.attempt.published : !!w.sub.published, state: w.kind === 'attempt' ? gradeStateOfAttempt(w.attempt, w.set).state : gradeStateOfEssay(w.sub, w.essay).state, auto: Math.round(auto * 100) / 100, essayPart, essayMax, total: Math.round((auto + essayPart) * 100) / 100, totalMax, questions, queue, index: idx, bank: all('SELECT * FROM comment_bank WHERE owner=? ORDER BY created DESC', u.id), lock: lockMine ? { holder: null, mine: true } : lockInfo(w.kind, w.refId, u) };
});
/* --- Chấm hàng loạt P1 (30/12): hướng dẫn chấm sửa theo từng ý + gợi ý lại.
 *  getGuidePoints: lấy bản đã lưu (hoặc tách từ hướng dẫn gốc) để mở trình
 *  sửa. saveGuidePoints: lưu bản sửa — tổng lệch max thì lỗi, không lưu.
 *  resuggestQuestion: gợi ý lại một câu sau khi sửa hướng dẫn (không lưu
 *  điểm, chỉ trả sugg mới). Quyền sở hữu kỳ thi/bài kiểm ở canGuide. --- */
def('getGuidePoints', T, (u, d) => {
  if (!canGuide(u, d.kind, d.target_id)) deny();
  const max = Number(d.max);
  if (!Number.isFinite(max) || max <= 0 || max > 10) throw new E('Điểm tối đa của câu không hợp lệ.');
  return loadGuidePoints(d.kind, d.target_id, d.question_id, d.guide || '', max);
});
def('saveGuidePoints', T, (u, d) => storeGuidePoints(u, d.kind, d.target_id, d.question_id, d.points, d.max));
def('resuggestQuestion', T, (u, d) => {
  const w = roomWork(u, d.kind, d.ref_id);
  if (w.kind === 'attempt') {
    const s = w.set, a = w.attempt, content = J(s.content), keys = J(s.answers), groups = J(s.groups), sv = J(a.saved), m = J(a.manual);
    const r = grade(content, keys, groups, sv, a.branch, m);
    const q = activeQs(content, a.branch).find(x => x.id === d.qid);
    if (!q || q.type !== 'essay') throw new E('Không tìm thấy câu hỏi.');
    const max = r.detail[q.id].max, ansText = String(sv[q.id] ?? '');
    return { sugg: suggestEssay({ guide: keys[q.id]?.guide, explain: keys[q.id]?.explain, text: q.text }, ansText.replace(/!\[.*?\]\(.*?\)/g, ''), max, savedGuide('attempt', w.assignmentId, q.id, keys[q.id]?.guide || '', max)), max };
  }
  const e = w.essay, cur = w.latest || w.sub, ans = J(cur.answers) || {};
  const q = J(e.questions).find(x => x.id === d.qid);
  if (!q) throw new E('Không tìm thấy câu hỏi.');
  const max = Number(q.max) || 0, a = ans[q.id] || {};
  return { sugg: suggestEssay(q, a.text || '', max, savedGuide('essay', w.assignmentId, q.id, q.guide || '', max)), max };
});
/** Nhịp giữ khóa tư vấn (gọi mỗi phút khi đang mở phòng; không tải lại dữ liệu). */
def('gradeLockPing', T, (u, d) => { const w = roomWork(u, d.kind, d.ref_id); return touchLock(w.kind, w.refId, u) ? { holder: null, mine: true } : lockInfo(w.kind, w.refId, u); });
def('releaseGradeLock', T, (u, d) => { const w = roomWork(u, d.kind, d.ref_id); run('DELETE FROM grade_locks WHERE kind=? AND ref_id=? AND grader_id=?', w.kind, w.refId, u.id); return { ok: true }; });
/** Tự lưu nháp một câu: điểm gõ tay, hoặc mức tiêu chí đã chọn (tổng tự cộng),
 *  kèm nhận xét. Lạc quan theo ver: nháp của người khác đã đổi ver thì từ
 *  chối (409, mã grade_conflict), không ghi đè. Không chạm điểm thật. */
/* --- Chấm hàng loạt P2 (30/12): helper chung ghi nháp một câu, tách từ def
 *  saveGradeDraft (giữ nguyên hành vi + lỗi 409) để bulkApprove dùng chung. --- */
const writeGradeDraft = (u, w, d) => {
  const qs = w.kind === 'attempt' ? J(w.set.content) : J(w.essay.questions);
  const q = qs.find(x => x.id === d.qid); if (!q) deny();
  const r = w.kind === 'attempt' ? grade(J(w.set.content), J(w.set.answers), J(w.set.groups), J(w.attempt.saved), w.attempt.branch, J(w.attempt.manual)) : null;
  const max = roomQuestionMax(w, q, r);
  let points = null, levels = null;
  if (d.levels && Object.keys(d.levels).length) {
    const rb = roomRubric(u, w, q); if (!rb) throw new E('Câu này chưa gắn bảng tiêu chí.');
    let res; try { res = scoreRubricPartial(rb, d.levels); } catch (e) { throw new E(e.message); }
    if (res.total / 100 > max + 1e-9) throw new E('Tổng điểm các ý vượt điểm tối đa của câu.');
    points = res.total / 100; levels = res.per;
  } else if (d.points !== undefined && d.points !== null && d.points !== '') {
    points = validPoints(d.points, max); if (points === null) throw new E(`Điểm phải từ 0 đến ${String(max).replace('.', ',')}.`);
  }
  const comment = d.comment === undefined ? undefined : str(d.comment, 5000);
  if (points === null && !levels && comment === undefined) throw new E('Chưa có gì để lưu.');
  const ex = draftRow(w.kind, w.refId, q.id);
  if (ex && ex.grader_id !== u.id && Number(d.ver) !== ex.ver) throw new E('Người khác vừa lưu điểm câu này — bản nháp của bạn chưa ghi. Hãy tải lại để xem bản mới nhất.', 409, 'grade_conflict');
  const ver = (ex?.ver || 0) + 1, t = now();
  run(`INSERT INTO grade_drafts(kind,ref_id,qid,grader_id,points_cents,levels,comment,ver,updated) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(kind,ref_id,qid) DO UPDATE SET grader_id=excluded.grader_id,points_cents=excluded.points_cents,levels=excluded.levels,comment=excluded.comment,ver=excluded.ver,updated=excluded.updated`, w.kind, w.refId, q.id, u.id, points === null ? null : Math.round(points * 100), levels ? JSON.stringify(levels) : null, comment === undefined ? (ex?.comment ?? null) : comment, ver, t);
  /* --- Chờ chấm C: lưu nháp cũng đổi trạng thái (pending -> review khi đủ
   *  điểm nháp) — refresh cột đệm để số liệu đọc từ cột không lệch. --- */
  if (w.kind === 'attempt') refreshGradeStateAttempt(u, one('SELECT * FROM attempts WHERE id=?', w.refId), w.set);
  else refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', w.refId), w.essay);
  touchLock(w.kind, w.refId, u);
  return { ver, updated: t, points };
};
def('saveGradeDraft', T, (u, d) => {
  const w = roomWork(u, d.kind, d.ref_id);
  return writeGradeDraft(u, w, d);
});
/** Duyệt: ghi toàn bộ nháp của một bài vào điểm thật (cùng đường tính như
 *  gradeEssay / gradeEssaySub, nhưng không thông báo, không công bố — học
 *  sinh vẫn chưa thấy). Xóa nháp đã duyệt. */
/* --- Chờ chấm C: duyệt một bài (dùng chung cho duyệt lẻ + duyệt hàng loạt).
 *  Đọc lại điểm trong transaction trước khi ghi (chống ghi đè), xóa nháp đã
 *  duyệt, cập nhật grade_state + graded_at/graded_by khi chấm đủ. --- */
const approveWork = (u, w, drafts) => tx(() => {
  if (w.kind === 'attempt') {
    const s = w.set, a0 = one('SELECT * FROM attempts WHERE id=?', w.refId);
    const m = J(a0.manual), cm = J(a0.comments) || {};
    for (const dr of drafts) {
      const q = J(s.content).find(x => x.id === dr.qid && x.type === 'essay'); if (!q) continue;
      if (dr.points_cents !== null) m[dr.qid] = dr.points_cents / 100;
      if (dr.levels) { const rb = roomRubric(u, w, q); if (rb) upsertScore('attempt', a0.id, dr.qid, rb.id, J(dr.levels), dr.points_cents ?? 0, u.id); }
      if (dr.comment !== null && dr.comment !== undefined) { if (String(dr.comment).trim()) cm[dr.qid] = String(dr.comment).slice(0, 5000); else delete cm[dr.qid]; }
    }
    const r = grade(J(s.content), J(s.answers), J(s.groups), J(a0.saved), a0.branch, m);
    run('UPDATE attempts SET manual=?,score=?,correct=?,comments=?,room_graded=1 WHERE id=?', JSON.stringify(m), r.score, r.correct, JSON.stringify(cm), a0.id);
    /* --- Chấm hàng loạt P2: chỉ xóa nháp của các câu vừa duyệt (drafts có
     *  thể là tập con của đợt) — caller cũ luôn truyền toàn bộ nháp nên hành
     *  vi cũ giữ nguyên. --- */
    for (const dr of drafts) run('DELETE FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', 'attempt', a0.id, dr.qid);
    log(u, 'duyệt điểm phòng chấm', a0.id);
    const stt = refreshGradeStateAttempt(u, { ...a0, manual: JSON.stringify(m) }, s);
    return { score: r.score, graded: !r.pending, pending: J(s.content).filter(q => q.type === 'essay' && r.detail[q.id]?.pts === null).length, state: stt.state };
  }
  const e = w.essay, latest = w.latest ? one('SELECT * FROM essay_resubs WHERE id=?', w.latest.id) : null;
  const cur = latest || one('SELECT * FROM essay_subs WHERE id=?', w.sub.id), sc = J(cur.scores) || {}, cm = J(cur.comments) || {};
  for (const dr of drafts) {
    const q = J(e.questions).find(x => x.id === dr.qid); if (!q) continue;
    if (dr.points_cents !== null) sc[dr.qid] = dr.points_cents / 100;
    if (dr.levels) { const rb = roomRubric(u, w, q); if (rb) upsertScore(latest ? 'resub' : 'essaysub', cur.id, dr.qid, rb.id, J(dr.levels), dr.points_cents ?? 0, u.id); }
    if (dr.comment !== null && dr.comment !== undefined) { if (String(dr.comment).trim()) cm[dr.qid] = String(dr.comment).slice(0, 5000); else delete cm[dr.qid]; }
  }
  const full = J(e.questions).every(x => sc[x.id] !== undefined && sc[x.id] !== null && sc[x.id] !== '');
  if (latest) run('UPDATE essay_resubs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, cur.id);
  else run('UPDATE essay_subs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, w.sub.id);
  for (const dr of drafts) run('DELETE FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', 'essay', w.sub.id, dr.qid);
  log(u, 'duyệt điểm phòng chấm', w.sub.id);
  const stt = refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', w.sub.id), e);
  return { total: full ? sumE(sc) : null, graded: full, pending: J(e.questions).filter(x => sc[x.id] === undefined || sc[x.id] === null || sc[x.id] === '').length, state: stt.state };
});
/** Duyệt: ghi toàn bộ nháp của một bài vào điểm thật (cùng đường tính như
 *  gradeEssay / gradeEssaySub, nhưng không thông báo, không công bố — học
 *  sinh vẫn chưa thấy). Xóa nháp đã duyệt. */
def('approveGrade', T, (u, d) => {
  const w = roomWork(u, d.kind, d.ref_id);
  const drafts = draftOfWork(w.kind, w.refId);
  if (!drafts.length) throw new E('Chưa có bản nháp nào cho bài này.');
  return approveWork(u, w, drafts);
});
/** Xem trước khi duyệt hàng loạt: từng bài + điểm từng câu (nháp hay tay) +
 *  câu nào còn thiếu (chặn duyệt bài đó). Không đổi trạng thái. */
def('approvePreview', T, (u, d) => {
  const items = Array.isArray(d.items) ? d.items.slice(0, 100) : [];
  const out = [];
  for (const it of items) {
    const w = roomWork(u, it.kind, it.ref_id);
    const drafts = draftOfWork(w.kind, w.refId);
    const dmap = new Map(drafts.map(x => [x.qid, x.points_cents === null ? null : x.points_cents / 100]));
    if (w.kind === 'attempt') {
      const s = w.set, a = w.attempt, m = J(a.manual), sv = J(a.saved), content = J(s.content);
      const r = grade(content, J(s.answers), J(s.groups), sv, a.branch, m);
      const qs = content.filter(q => q.type === 'essay' && answered(q, sv[q.id]));
      const questions = qs.map(q => ({ qid: q.id, no: content.indexOf(q) + 1, points: typeof m[q.id] === 'number' ? m[q.id] : (dmap.get(q.id) ?? null), max: r.detail[q.id]?.max ?? null, fromDraft: typeof m[q.id] !== 'number' && typeof dmap.get(q.id) === 'number' }));
      out.push({ kind: 'attempt', ref_id: a.id, student: w.student, title: w.title, state: gradeStateOfAttempt(a, s).state, done: questions.filter(q => q.points !== null).length, total: questions.length, questions });
    } else {
      const e = w.essay, cur = w.latest || w.sub, sc = J(cur.scores) || {}, qs = J(e.questions);
      const questions = qs.map((q, i) => ({ qid: q.id, no: i + 1, points: (sc[q.id] !== undefined && sc[q.id] !== null && sc[q.id] !== '') ? Number(sc[q.id]) : (dmap.get(q.id) ?? null), max: Number(q.max) || 0, fromDraft: (sc[q.id] === undefined || sc[q.id] === null || sc[q.id] === '') && typeof dmap.get(q.id) === 'number' }));
      out.push({ kind: 'essay', ref_id: w.sub.id, student: w.student, title: e.title, state: gradeStateOfEssay(w.sub, e).state, round: w.round ?? null, done: questions.filter(q => q.points !== null).length, total: questions.length, questions });
    }
  }
  return { items: out };
});
/** Duyệt hàng loạt các bài đã chọn (chỉ bài đủ điểm mới duyệt; bài còn thiếu
 *  câu thì bỏ qua kèm lý do, không đổi trạng thái bài đó). Ghi log từng bài. */
def('approveBatch', T, (u, d) => {
  const items = Array.isArray(d.items) ? d.items.slice(0, 100) : [];
  const approved = [], skipped = [];
  for (const it of items) {
    try {
      const w = roomWork(u, it.kind, it.ref_id);
      const drafts = draftOfWork(w.kind, w.refId);
      if (!drafts.length) { skipped.push({ kind: it.kind, ref_id: it.ref_id, reason: 'no-draft' }); continue; }
      const stt = w.kind === 'attempt' ? gradeStateOfAttempt(w.attempt, w.set) : gradeStateOfEssay(w.sub, w.essay);
      if (stt.state === 'pending') { skipped.push({ kind: it.kind, ref_id: it.ref_id, reason: 'missing', missing: stt.missing.length }); continue; }
      const r = approveWork(u, w, drafts);
      approved.push({ kind: it.kind, ref_id: it.ref_id, ...r });
    } catch (e) { skipped.push({ kind: it.kind, ref_id: it.ref_id, reason: 'error', message: e.message || 'Có lỗi xảy ra.' }); }
  }
  return { approved, skipped };
});
/* ================= Chấm hàng loạt theo máy gợi ý — PHẦN 2 (30/12) ================
 *  Xem trước (không lưu gì) → chấm thử 5 bài → duyệt từng lô ≤20 bài cùng
 *  batchId → lô cuối finalize (nháp thành điểm thật) → publishNow thì công bố.
 *  Chỉ bài ở trạng thái pending/review, CHỈ lượt tính điểm (scoringAttemptOf).
 *  Điểm duyệt đi qua đúng đường nháp → duyệt như approveGrade nên học sinh
 *  xem như cũ, không thấy nhãn 'máy gợi ý'. */
/** Thu thập các câu chờ chấm trong phạm vi (kind?/assignment?/lớp?/câu?).
 *  assignment_id trống = mọi bài của giáo viên (lọc theo lớp nếu có class_id).
 *  Trả các dòng đã phân loại + gộp nhóm giống hệt (chưa cắt limit). */
const collectBulkRows = (u, { kind, assignment_id, class_id, qid }) => {
  const assignments = [];
  const addContest = c => assignments.push({ kind: 'attempt', id: c.id, classIds: [...new Set([...(all('SELECT class_id FROM contest_classes WHERE contest_id=?', c.id).map(r => r.class_id)), ...(c.class_id ? [c.class_id] : [])])] });
  const addEssay = e => assignments.push({ kind: 'essay', id: e.id, classIds: e.class_id ? [e.class_id] : [] });
  if (assignment_id) {
    const c = one('SELECT * FROM contests WHERE id=?', assignment_id), e = c ? null : one('SELECT * FROM essays WHERE id=?', assignment_id);
    if (kind === 'essay' || (!kind && !c && e)) { if (!e || (e.owner !== u.id && !adm(u))) deny(); addEssay(e); }
    else { if (!c || (c.owner !== u.id && !adm(u))) deny(); addContest(c); }
  } else {
    for (const c of all(adm(u) ? 'SELECT * FROM contests ORDER BY created' : 'SELECT * FROM contests WHERE owner=? ORDER BY created', ...(adm(u) ? [] : [u.id]))) if (!kind || kind === 'attempt') addContest(c);
    for (const e of all(adm(u) ? 'SELECT * FROM essays ORDER BY created' : 'SELECT * FROM essays WHERE owner=? ORDER BY created', ...(adm(u) ? [] : [u.id]))) if (!kind || kind === 'essay') addEssay(e);
  }
  const inClass = uid2 => !class_id || one('SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status=?', class_id, uid2, 'active');
  const rows = [];
  for (const a of assignments) {
    if (class_id && !a.classIds.includes(class_id)) continue;
    if (a.kind === 'attempt') {
      const byUser = new Map();
      for (const att of all(`SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted`, a.id)) {
        const cur = byUser.get(att.user_id);
        if (!cur || att.submitted > cur.submitted) byUser.set(att.user_id, att);
      }
      for (const uid2 of byUser.keys()) {
        if (!inClass(uid2)) continue;
        const att = scoringAttemptOf(a.id, uid2); if (!att) continue;
        const s = setOf(att.set_id); if (!s) continue;
        const stt = gradeStateOfAttempt(att, s);
        if (stt.state === 'graded' || stt.state === 'published') continue;
        const content = J(s.content), keys = J(s.answers), sv = J(att.saved), m = J(att.manual);
        const r = grade(content, keys, J(s.groups), sv, att.branch, m);
        const drafts = new Map(all('SELECT qid,points_cents FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'attempt', att.id).map(x => [x.qid, x.points_cents / 100]));
        const qids = [...new Set([...stt.missing, ...[...drafts.keys()].filter(q => typeof m[q] !== 'number')])];
        const st = one('SELECT id,name,username FROM users WHERE id=?', uid2); if (!st) continue;
        for (const qid2 of qids) {
          if (qid && qid2 !== qid) continue;
          const q = content.find(x => x.id === qid2 && x.type === 'essay'); if (!q) continue;
          const ans = sv[qid2] ?? '';
          const cl = classifyItem({ q: { id: q.id, text: q.text, guide: keys[qid2]?.guide, explain: keys[qid2]?.explain }, answerText: typeof ans === 'string' ? ans : String(ans?.text || ''), max: r.detail[qid2]?.max ?? 0 });
          rows.push({ kind: 'attempt', refId: att.id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, assignmentId: a.id, title: s.c_title || s.title, qid: qid2, qNo: content.indexOf(q) + 1, qText: q.text, max: r.detail[qid2]?.max ?? 0, answerText: typeof ans === 'string' ? ans : String(ans?.text || ''), draftPoints: drafts.get(qid2) ?? null, state: stt.state, lockedBy: lockInfo('attempt', att.id, u).holder?.name || null, ...cl });
        }
      }
    } else {
      const e = one('SELECT * FROM essays WHERE id=?', a.id); if (!e) continue;
      const qs = J(e.questions);
      for (const sub of all('SELECT * FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL ORDER BY submitted', e.id)) {
        if (!inClass(sub.user_id)) continue;
        const stt = gradeStateOfEssay(sub, e);
        if (stt.state === 'graded' || stt.state === 'published') continue;
        const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', sub.id);
        const cur = rounds.length ? rounds[rounds.length - 1] : sub, sc = J(cur.scores) || {}, ans = J(cur.answers) || {};
        const drafts = new Map(all('SELECT qid,points_cents FROM grade_drafts WHERE kind=? AND ref_id=? AND points_cents IS NOT NULL', 'essay', sub.id).map(x => [x.qid, x.points_cents / 100]));
        const qids = [...new Set([...stt.missing, ...[...drafts.keys()].filter(q => sc[q] === undefined || sc[q] === null || sc[q] === '')])];
        const st = one('SELECT id,name,username FROM users WHERE id=?', sub.user_id); if (!st) continue;
        for (const qid2 of qids) {
          if (qid && qid2 !== qid) continue;
          const q = qs.find(x => x.id === qid2); if (!q) continue;
          const av = ans[qid2] || {}, text = typeof av === 'string' ? av : String(av.text || '');
          const raw = (av.images || []).length ? text + ' ' + av.images.map(id => `![ảnh](/file/${id})`).join(' ') : text;
          const cl = classifyItem({ q, answerText: raw, max: Number(q.max) || 0 });
          rows.push({ kind: 'essay', refId: sub.id, student: { ...st, avatar: avatarDescriptor(u, st.id) }, assignmentId: e.id, title: e.title, qid: qid2, qNo: qs.indexOf(q) + 1, qText: q.text, max: Number(q.max) || 0, answerText: raw, draftPoints: drafts.get(qid2) ?? null, state: stt.state, lockedBy: lockInfo('essay', sub.id, u).holder?.name || null, ...cl });
        }
      }
    }
  }
  return groupBulkItems(rows);
};
/** Bảng xem trước: chưa lưu gì. items: em, câu, trích bài làm, điểm gợi ý,
 *  mức chắc chắn, nhóm, nhóm giống hệt, trạng thái, khóa bởi ai. Kèm phổ
 *  điểm + điểm trung bình (trước khi duyệt). */
def('bulkSuggestPreview', T, (u, d) => {
  const limit = Math.min(1000, Math.max(1, Number(d.limit) || 500));
  const rows = collectBulkRows(u, { kind: d.kind || null, assignment_id: d.assignment_id || null, class_id: d.class_id || null, qid: d.qid || null }).slice(0, limit);
  const { groups, distribution, avg, total } = summarizeBulk(rows);
  const items = rows.map(({ answerText, ...r }) => ({ ...r, answerText: undefined, preselected: r.group === 'high' || r.group === 'nearEmpty' }));
  return { items, groups, distribution, avg, total, limit };
});
/** Chấm thử: 5 bài ngẫu nhiên của một câu (có gợi ý điểm) để giáo viên tự
 *  chấm rồi so độ lệch với máy. */
def('bulkTrial', T, (u, d) => {
  if (!d.qid) throw new E('Chưa chọn câu để chấm thử.');
  const rows = collectBulkRows(u, { kind: d.kind || null, assignment_id: d.assignment_id || null, class_id: d.class_id || null, qid: d.qid }).filter(r => typeof r.points === 'number');
  const papers = pickTrial(rows, 5, Date.now() % 2147483647).map(r => ({ kind: r.kind, refId: r.refId, student: r.student, qid: r.qid, qNo: r.qNo, max: r.max, answerExcerpt: r.answerExcerpt, machinePoints: r.points }));
  return { papers };
});
/** Nộp chấm thử: lưu vào bulk_trials, trả độ lệch từng bài + trung bình.
 *  warn khi lệch trung bình > 20% điểm tối đa → khuyên sửa từ khóa trước. */
def('bulkTrialSubmit', T, (u, d) => {
  if (!d.qid) throw new E('Chưa chọn câu để chấm thử.');
  const entries = Array.isArray(d.entries) ? d.entries.slice(0, 5) : [];
  if (!entries.length) throw new E('Chưa có bài chấm thử nào.');
  const deviations = []; let max = 0, sumAbs = 0, n = 0;
  for (const en of entries) {
    const kind = en.kind || (one('SELECT 1 FROM attempts WHERE id=?', en.refId) ? 'attempt' : 'essay');
    const w = roomWork(u, kind, en.refId);
    let machine = null;
    if (w.kind === 'attempt') {
      const content = J(w.set.content), keys = J(w.set.answers), sv = J(w.attempt.saved), q = content.find(x => x.id === d.qid);
      if (!q) continue;
      const r = grade(content, keys, J(w.set.groups), sv, w.attempt.branch, J(w.attempt.manual));
      max = r.detail[d.qid]?.max ?? 0;
      machine = classifyItem({ q: { id: q.id, text: q.text, guide: keys[d.qid]?.guide, explain: keys[d.qid]?.explain }, answerText: String(sv[d.qid] ?? ''), max }).points;
    } else {
      const q = J(w.essay.questions).find(x => x.id === d.qid); if (!q) continue;
      max = Number(q.max) || 0;
      const cur = w.latest || w.sub, ans = J(cur.answers) || {}, av = ans[d.qid] || {};
      machine = classifyItem({ q, answerText: typeof av === 'string' ? av : String(av.text || ''), max }).points;
    }
    if (machine === null) continue;
    const teacher = validPoints(en.teacherPoints, max); if (teacher === null) continue;
    const diff = Math.round((teacher - machine) * 100) / 100;
    deviations.push({ refId: en.refId, machine, teacher, diff, diffPct: max ? Math.round(Math.abs(diff) / max * 1000) / 10 : 0 });
    sumAbs += Math.abs(diff); n++;
    run('INSERT INTO bulk_trials(id,kind,target_id,qid,grader_id,ref_id,machine_cents,teacher_cents,at) VALUES(?,?,?,?,?,?,?,?,?)', uid(), w.kind, w.assignmentId, d.qid, u.id, en.refId, Math.round(machine * 100), Math.round(teacher * 100), now());
  }
  if (!n) throw new E('Không có bài nào so được với máy (thiếu gợi ý hoặc điểm chưa hợp lệ).');
  const meanAbsDiff = Math.round((sumAbs / n) * 100) / 100;
  return { deviations, meanAbsDiff, max, warn: max ? meanAbsDiff > 0.2 * max : false };
});
/** Duyệt các bài đã chọn, từng lô ≤20 cùng batchId. Viết nháp qua
 *  writeGradeDraft; lô cuối (isLast) finalize → nháp thành điểm thật (chỉ
 *  các câu trong đợt, qua approveWork); publishNow → công bố luôn.
 *  Bỏ qua: đã có điểm tay ('already-graded'), đã công bố ('published'),
 *  khóa bởi người khác ('locked'), nháp của người khác ('draft-by-other').
 *  Gửi lại item giống hệt cùng batchId = no-op, tính là done. */
def('bulkApprove', T, (u, d) => {
  const batchId = String(d.batchId || uid());
  const kind = d.kind || 'attempt';
  const items = Array.isArray(d.items) ? d.items.slice(0, 20) : [];
  // Quyền trên bài giao (kể cả khi items rỗng — không cho tạo đợt trên bài người khác).
  if (d.assignment_id) {
    if (kind === 'essay') essay(u, d.assignment_id);
    else { const c = one('SELECT * FROM contests WHERE id=?', d.assignment_id); if (!c || (c.owner !== u.id && !adm(u))) deny(); }
  }
  createBulkBatch(u, { id: batchId, kind, assignmentId: d.assignment_id || null, classId: d.class_id || null });
  const done = [], skipped = [];
  const batchRows = [];
  for (const it of items) {
    const refId = it.refId || it.ref_id; // hợp đồng dùng refId (camelCase); chấp nhận cả ref_id cũ
    try {
      const w = roomWork(u, it.kind || kind, refId);
      const qs = w.kind === 'attempt' ? J(w.set.content) : J(w.essay.questions);
      const q = qs.find(x => x.id === it.qid); if (!q) { skipped.push({ refId, qid: it.qid, reason: 'no-question' }); continue; }
      const r = w.kind === 'attempt' ? grade(J(w.set.content), J(w.set.answers), J(w.set.groups), J(w.attempt.saved), w.attempt.branch, J(w.attempt.manual)) : null;
      const max = roomQuestionMax(w, q, r);
      const points = validPoints(it.points, max);
      if (points === null) { skipped.push({ refId, qid: it.qid, reason: 'invalid-points' }); continue; }
      /* Gửi lại item giống hệt cùng batchId = no-op, tính là done (chống
       * bấm hai lần / gửi lại sau mất mạng) — kiểm tra TRƯỚC các lý do bỏ
       * qua khác, vì sau finalize bài đã có điểm tay. */
      const prev = one('SELECT * FROM grade_batch_items WHERE batch_id=? AND kind=? AND ref_id=? AND qid=?', batchId, w.kind, w.refId, it.qid);
      if (prev && prev.final_cents === Math.round(points * 100)) { done.push({ refId, qid: it.qid, duplicate: true }); continue; }
      if (w.kind === 'attempt' ? !!w.attempt.published : !!w.sub.published) { skipped.push({ refId, qid: it.qid, reason: 'published' }); continue; }
      const manual = w.kind === 'attempt' ? J(w.attempt.manual)[it.qid] : (() => { const cur = w.latest || w.sub, sc = J(cur.scores) || {}; return sc[it.qid]; })();
      if (typeof manual === 'number') { skipped.push({ refId, qid: it.qid, reason: 'already-graded' }); continue; }
      const lock = lockInfo(w.kind, w.refId, u);
      if (lock.holder) { skipped.push({ refId, qid: it.qid, reason: 'locked', by: lock.holder.name }); continue; }
      const ex = draftRow(w.kind, w.refId, it.qid);
      if (ex && ex.grader_id !== u.id) { skipped.push({ refId, qid: it.qid, reason: 'draft-by-other' }); continue; }
      const machineCents = typeof it.machine === 'number' ? Math.round(it.machine * 100) : null;
      const prevCents = typeof manual === 'number' ? Math.round(manual * 100) : null;
      const prevComment = w.kind === 'attempt' ? (J(w.attempt.comments) || {})[it.qid] || null : (J((w.latest || w.sub).comments) || {})[it.qid] || null;
      writeGradeDraft(u, w, { qid: it.qid, points, comment: it.comment, ver: ex?.ver || 0 });
      batchRows.push({ kind: w.kind, refId: w.refId, qid: it.qid, machineCents, finalCents: Math.round(points * 100), prevCents, prevComment });
      done.push({ refId, qid: it.qid });
    } catch (e) {
      if (e?.code === 409 || e?.errCode === 'grade_conflict') skipped.push({ refId, qid: it.qid, reason: 'locked' });
      else skipped.push({ refId, qid: it.qid, reason: 'error', message: e.message || 'Có lỗi xảy ra.' });
    }
  }
  if (batchRows.length) addBulkItems(u, batchId, batchRows);
  let status = 'draft';
  if (d.isLast || d.publishNow) {
    // Chỉ finalize khi đợt thật sự có bài: đợt mới mà mọi bài đều bị bỏ qua
    // (đã có điểm tay / bị khóa / đã công bố) thì không có gì để chốt —
    // finalizeBulkBatch (P3) ném lỗi "Đợt chấm chưa có bài nào.". Giữ
    // status 'draft', trả done=0 + danh sách skipped để client báo đúng;
    // không tạo đợt trống đã duyệt. (Đợt đã có bài từ lô trước vẫn finalize
    // bình thường vì grade_batch_items đã có dòng.)
    const nItems = one('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?', batchId).n;
    if (nItems) {
      finalizeBulkBatch(u, batchId);
      status = 'approved';
      // Nháp của đợt thành điểm thật — chỉ các câu trong đợt (approveWork
      // chỉ xóa nháp của các câu truyền vào, xem ghi chú ở đó).
      const allRows = all('SELECT DISTINCT kind,ref_id FROM grade_batch_items WHERE batch_id=?', batchId);
      for (const row of allRows) {
        try {
          const w = roomWork(u, row.kind, row.ref_id);
          const qids = all('SELECT qid FROM grade_batch_items WHERE batch_id=? AND kind=? AND ref_id=?', batchId, row.kind, row.ref_id).map(x => x.qid);
          const drafts = qids.map(q => draftRow(row.kind, row.ref_id, q)).filter(Boolean);
          if (drafts.length) approveWork(u, w, drafts);
        } catch { /* bài đã duyệt/xóa giữa chừng: bỏ qua, đợt vẫn finalize */ }
      }
      if (d.publishNow) { publishBulkBatch(u, batchId, publishGradesWork); status = 'published'; }
    }
  }
  return { batchId, done: done.length, total: items.length, skipped, status };
});
/** Công bố điểm: chỉ bài đã chấm đủ câu mới công bố. Bài thi: bật cờ published
 *  cho điểm theo tiêu chí + attempts.published (nhận xét); thông báo chỉ gửi
 *  khi kỳ thi đã mở xem điểm (revealed) — chưa mở thì điểm vẫn chưa hiện.
 *  Tự luận: bật essay_subs.published từng em + điểm tiêu chí, rồi thông báo.
 *  Trả số em thật sự nhận được thông báo (đếm INSERT mới, không đếm trùng). */
/* --- Chấm hàng loạt (phần 3, 30/12): tách thân publishGrades thành hàm dùng
 *  chung để publishBulkBatch gọi lại đúng logic công bố + thông báo. --- */
const publishGradesWork = (u, d) => {
  const kind = d.kind, batch = String(now());
  let works = [];
  if (kind === 'attempt') {
    const c = one('SELECT * FROM contests WHERE id=?', d.assignment_id); if (!c || (c.owner !== u.id && !adm(u))) deny();
    const classFilter = d.class_id ? all('SELECT user_id FROM members WHERE class_id=? AND status=?', d.class_id, 'active').map(r => r.user_id) : null;
    const ids = Array.isArray(d.ref_ids) && d.ref_ids.length ? d.ref_ids : null;
    works = all(`SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted`, c.id).filter(a => (!classFilter || classFilter.includes(a.user_id)) && (!ids || ids.includes(a.id))).map(a => ({ refId: a.id, userId: a.user_id, attempt: a, set: setOf(a.set_id) }));
  } else {
    const e = essay(u, d.assignment_id);
    if (d.class_id && d.class_id !== e.class_id) return { published: 0, notified: 0, skipped: 0, hidden: 0 };
    const ids = Array.isArray(d.ref_ids) && d.ref_ids.length ? d.ref_ids : null;
    works = all(`SELECT s.* FROM essay_subs s WHERE s.essay_id=? AND s.submitted IS NOT NULL ORDER BY s.submitted`, e.id).filter(s => !ids || ids.includes(s.id)).map(s => ({ refId: s.id, userId: s.user_id, sub: s, essay: e }));
  }
  let published = 0, notified = 0, skipped = 0, hidden = 0;
  for (const wk of works) {
    if (kind === 'attempt') {
      const r = grade(J(wk.set.content), J(wk.set.answers), J(wk.set.groups), J(wk.attempt.saved), wk.attempt.branch, J(wk.attempt.manual));
      if (r.pending) { skipped++; continue; }
      run("UPDATE rubric_scores SET published=1 WHERE kind='attempt' AND ref_id=?", wk.refId);
      const was = !!wk.attempt.published;
      run('UPDATE attempts SET published=1 WHERE id=?', wk.refId);
      refreshGradeStateAttempt(u, one('SELECT * FROM attempts WHERE id=?', wk.refId), wk.set); // --- Chờ chấm C: trạng thái → published ---
      published++;
      if (!was && revealed(wk.attempt, wk.set)) { if (notify(wk.userId, 'score', `Bài ${wk.set.c_title || wk.set.title} đã có điểm`, 'Điểm đã được công bố. Mở bài để xem điểm và nhận xét.', `pub:attempt:${wk.refId}:${batch}`)?.changes) notified++; }
      else if (!was) hidden++;
    } else {
      const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', wk.sub.id);
      const cur = rounds.length ? rounds[rounds.length - 1] : wk.sub;
      if (!cur.graded) { skipped++; continue; }
      const was = !!wk.sub.published;
      run('UPDATE essay_subs SET published=1 WHERE id=?', wk.sub.id);
      run("UPDATE rubric_scores SET published=1 WHERE kind IN ('essaysub','resub') AND ref_id IN (?,?)", wk.sub.id, cur.id);
      refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', wk.sub.id), wk.essay); // --- Chờ chấm C: trạng thái → published ---
      published++;
      if (!was && notify(wk.userId, 'score', `Bài tự luận ${wk.essay.title} đã có điểm`, 'Điểm đã được công bố. Mở bài để xem điểm và nhận xét.', `pub:essay:${wk.refId}:${batch}`)?.changes) notified++;
    }
  }
  log(u, 'công bố điểm phòng chấm', d.assignment_id);
  return { published, notified, skipped, hidden };
};
def('publishGrades', T, publishGradesWork);
/** Chấm hàng loạt (phần 3, 30/12): lưu/công bố/hoàn tác đợt chấm.
 *  - listBulkBatches: đợt gần đây (lọc theo bài giao/lớp khi có).
 *  - bulkBatchDetail: bài trong đợt + nhật ký đợt.
 *  - undoBulkBatch: hoàn tác cả đợt, chỉ khi chưa công bố.
 *  - publishBulkBatch: công bố đợt qua đúng publishGradesWork.
 *  - changePublishedPoints: đổi điểm sau công bố, bắt buộc có lý do. */
def('listBulkBatches', T, (u, d) => listBulkBatches(u, { assignmentId: d.assignment_id || null, classId: d.class_id || null }));
def('bulkBatchDetail', T, (u, d) => batchDetail(u, d.batch_id));
def('undoBulkBatch', T, (u, d) => undoBulkBatch(u, d.batch_id));
def('publishBulkBatch', T, (u, d) => publishBulkBatch(u, d.batch_id, publishGradesWork));
def('changePublishedPoints', T, (u, d) => changePublishedPoints(u, { kind: d.kind, refId: d.ref_id, qid: d.qid, points: d.points, reason: d.reason }));
/** Tổng kết cuối đợt: số bài, điểm trung bình (chỉ bài đã duyệt), câu mất điểm
 *  nhiều nhất, số đã công bố / còn nháp. */
def('gradeSummary', T, (u, d) => {
  const kind = d.kind;
  let perQ = new Map(), total = 0, graded = 0, draftN = 0, published = 0, sum = 0, nAvg = 0;
  const qAdd = (qid, text, max, pts) => { const e = perQ.get(qid) || { qid, text, max, n: 0, lost: 0 }; e.n++; if (pts !== null) e.lost += max - pts; perQ.set(qid, e); };
  if (kind === 'attempt') {
    const c = one('SELECT * FROM contests WHERE id=?', d.assignment_id); if (!c || (c.owner !== u.id && !adm(u))) deny();
    const classFilter = d.class_id ? new Set(all('SELECT user_id FROM members WHERE class_id=? AND status=?', d.class_id, 'active').map(r => r.user_id)) : null;
    const drafts = new Set(all("SELECT ref_id FROM grade_drafts WHERE kind='attempt'").map(r => r.ref_id));
    for (const a of all(`SELECT a.* FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest' AND a.submitted IS NOT NULL ORDER BY a.submitted`, c.id)) {
      if (classFilter && !classFilter.has(a.user_id)) continue;
      total++;
      const s = setOf(a.set_id), r = grade(J(s.content), J(s.answers), J(s.groups), J(a.saved), a.branch, J(a.manual));
      if (a.published) published++;
      if (drafts.has(a.id)) draftN++;
      if (!r.pending) { graded++; if (r.score !== null) { sum += r.score; nAvg++; } }
      for (const q of J(s.content).filter(x => x.type === 'essay')) qAdd(q.id, q.text, r.detail[q.id].max, r.detail[q.id].pts);
    }
  } else {
    const e = essay(u, d.assignment_id);
    if (d.class_id && d.class_id !== e.class_id) return { total: 0, graded: 0, draft: 0, published: 0, avg: null, perQ: [] };
    const drafts = new Set(all("SELECT ref_id FROM grade_drafts WHERE kind='essay'").map(r => r.ref_id));
    const qs = J(e.questions);
    for (const s of all(`SELECT * FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL ORDER BY submitted`, e.id)) {
      total++;
      const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id);
      const cur = rounds.length ? rounds[rounds.length - 1] : s, sc = J(cur.scores) || {};
      if (s.published) published++;
      if (drafts.has(s.id)) draftN++;
      if (cur.graded) { graded++; sum += sumE(sc); nAvg++; }
      for (const q of qs) { const v = sc[q.id]; qAdd(q.id, q.text, Number(q.max) || 0, (v === undefined || v === null || v === '') ? null : Number(v)); }
    }


  }
  const list = [...perQ.values()].map(e => ({ ...e, avgLost: e.n ? Math.round((e.lost / e.n) * 100) / 100 : 0 })).sort((a, b) => b.avgLost - a.avgLost);
  return { total, graded, pending: total - graded, draft: draftN, published, avg: nAvg ? Math.round((sum / nAvg) * 100) / 100 : null, perQ: list };
});

/* ================= Ảnh đại diện khung tròn — phần 6 + 1: an toàn + chọn ảnh ==
   Loại tệp riêng 'avatar' (xem server/avatar.mjs): máy chủ quyết định vai trò
   và trạng thái duyệt; ảnh tải lên của học sinh chờ duyệt theo mặc định. */
import { avatarMe, setStock, setUpload, deleteAvatar, getSettings, setSettings, canAvatar, isLocked, pendingFor, approveAvatar, rejectAvatar, removeAvatarBy, reportAvatar, listAvatarReports, resolveAvatarReport, lockAvatar, unlockAvatar, onRoleChange } from './avatar.mjs'; /* avatarDescriptor đã import ở đầu file (Lớp học a) */
def('avatarMe', ANY, u => avatarMe(u));
def('avatarSetStock', ANY, (u, d) => setStock(u, String(d.stock || '')));
def('avatarSetUpload', ANY, (u, d) => setUpload(u, String(d.f512 || ''), String(d.f128 || '')));
def('avatarDelete', ANY, u => deleteAvatar(u));
def('avatarSettings', 'a', (u, d) => d.patch ? setSettings(d.patch) : getSettings());
/* --- Ảnh đại diện (phần 4+5): duyệt ảnh, báo cáo, gỡ ảnh, khóa đổi ảnh, đổi vai trò --- */
def('avatarPending', 'ta', u => pendingFor(u));
def('avatarApprove', 'ta', (u, d) => approveAvatar(u, String(d.user_id || '')));
def('avatarReject', 'ta', (u, d) => rejectAvatar(u, String(d.user_id || ''), d.reason));
def('avatarRemove', 'ta', (u, d) => removeAvatarBy(u, String(d.user_id || ''), d.reason, d.lock_days));
def('avatarReport', ANY, (u, d) => reportAvatar(u, String(d.user_id || ''), d.reason));
def('avatarReports', 'a', u => listAvatarReports(u));
def('avatarReportDone', 'a', (u, d) => resolveAvatarReport(u, String(d.id || '')));
def('avatarLock', 'ta', (u, d) => lockAvatar(u, String(d.class_id || ''), String(d.user_id || '')));
def('avatarUnlock', 'ta', (u, d) => unlockAvatar(u, String(d.class_id || ''), String(d.user_id || '')));
def('setUserRole', 'a', (u, d) => {
  if (d.id === u.id) throw new E('Bạn không thể đổi vai trò của chính mình.');
  if (!['student', 'teacher', 'admin'].includes(d.role)) throw new E('Vai trò không hợp lệ.');
  const t = one('SELECT * FROM users WHERE id=?', d.id); if (!t) throw new E('Không tìm thấy tài khoản.');
  if (t.role === d.role) return { ok: true };
  run('UPDATE users SET role=? WHERE id=?', d.role, d.id);
  onRoleChange(d.id, d.role); // học sinh→giáo viên: ảnh chờ vẫn chờ; giáo viên→học sinh: ảnh đã duyệt về chờ duyệt
  notify(d.id, 'pending', 'Vai trò của bạn đã thay đổi', `Tài khoản của bạn giờ là ${d.role === 'teacher' ? 'Giáo viên' : d.role === 'student' ? 'Học sinh' : 'Quản trị viên'}.`, 'role:' + d.id);
  log(u, 'đổi vai trò', d.id + ' → ' + d.role);
  return { ok: true };
});

/* ---------- Nộp lại bài tự luận ---------- */
def('setResub', T, (u, d) => { const e = essay(u, d.essay_id); run('INSERT INTO resub_allowed VALUES(?,?) ON CONFLICT(essay_id) DO UPDATE SET allowed=excluded.allowed', e.id, d.allowed ? 1 : 0); return { allowed: !!d.allowed }; });
def('resubState', ANY, (u, d) => {
  const e = one('SELECT * FROM essays WHERE id=?', d.essay_id); if (!e) deny();
  const allowed = !!one('SELECT allowed FROM resub_allowed WHERE essay_id=?', e.id)?.allowed;
  if (u.role === 'student') {
    const s = one('SELECT * FROM essay_subs WHERE essay_id=? AND user_id=?', e.id, u.id); if (!s?.submitted) return { allowed, rounds: [] };
    return { allowed, sub_id: s.id, published: !!e.published, rounds: all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id).map(r => ({ ...r, answers: J(r.answers), scores: e.published ? J(r.scores) : null, comments: e.published ? J(r.comments) : null })) };
  }
  if (e.owner !== u.id && !adm(u)) deny();
  return { allowed };
});
def('saveResub', S, (u, d) => {
  const e = one('SELECT * FROM essays WHERE id=?', d.essay_id); if (!e || !member(u, e.class_id) || e.status === 'draft') deny();
  if (e.published) throw new E('Bài đã công bố điểm, không nộp lại được nữa.');
  if (!one('SELECT allowed FROM resub_allowed WHERE essay_id=? AND allowed=1', e.id)) throw new E('Giáo viên chưa cho nộp lại bài này.');
  const s = one('SELECT * FROM essay_subs WHERE essay_id=? AND user_id=?', e.id, u.id); if (!s?.submitted) throw new E('Bạn chưa nộp bài lần đầu.');
  const a = {}; for (const q of J(e.questions)) { const x = d.answers?.[q.id] || {}; a[q.id] = { text: String(x.text || '').slice(0, 30000), images: (x.images || []).slice(0, 6).filter(i => one("SELECT 1 FROM files WHERE id=? AND owner=? AND kind='img'", i, u.id)) }; }
  if (!Object.values(a).some(x => x.text.trim() || x.images.length)) throw new E('Bản nộp lại đang trống.');
  const maxR = one('SELECT max(round) m FROM essay_resubs WHERE sub_id=?', s.id)?.m;
  tx(() => {
    if (maxR === null || maxR === undefined) run('INSERT INTO essay_resubs(id,sub_id,round,answers,submitted,scores,comments,graded,chosen,created) VALUES(?,?,?,?,?,?,?,?,?,?)', uid(), s.id, 0, s.answers, s.submitted, s.scores, s.comments, s.graded, 1, now());
    run('INSERT INTO essay_resubs(id,sub_id,round,answers,submitted,scores,comments,graded,chosen,created) VALUES(?,?,?,?,?,?,?,?,?,?)', uid(), s.id, (maxR ?? 0) + 1, JSON.stringify(a), now(), '{}', '{}', 0, 0, now());
  });
  notify(e.owner, 'pending', `${u.name} đã nộp lại bài ${e.title}`, `Bài tự luận “${e.title}” có bản nộp lại chờ chấm.`, 'resub:' + e.id + ':' + u.id);
  return { round: (maxR ?? 0) + 1 };
});
def('essayResubs', T, (u, d) => {
  const { s, e } = subOf(u, d.sub_id);
  return { essay_id: e.id, title: e.title, student: one('SELECT name,username FROM users WHERE id=?', s.user_id), rounds: all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', s.id).map(r => ({ ...r, answers: J(r.answers), scores: J(r.scores), comments: J(r.comments) })) };
});
/** Giáo viên chọn lấy điểm của bản nào: điểm của bản đó được chép thành điểm
 * chính thức của bài; các bản khác vẫn lưu đầy đủ để đối chiếu. */
def('chooseResub', T, (u, d) => {
  const r = one('SELECT * FROM essay_resubs WHERE id=?', d.resub_id); if (!r) deny();
  const { s, e } = subOf(u, r.sub_id);
  const sc = J(r.scores), full = J(e.questions).every(q => sc[q.id] !== undefined && sc[q.id] !== null && sc[q.id] !== '');
  tx(() => {
    run('UPDATE essay_resubs SET chosen=0 WHERE sub_id=?', s.id);
    run('UPDATE essay_resubs SET chosen=1 WHERE id=?', r.id);
    run('UPDATE essay_subs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(J(r.comments)), full ? 1 : 0, s.id);
    // Điểm theo tiêu chí của bản được chọn trở thành điểm chính thức của bài.
    for (const old of all('SELECT id FROM rubric_scores WHERE kind=? AND ref_id=?', 'essaysub', s.id)) run('DELETE FROM rubric_marks WHERE score_id=?', old.id);
    run('DELETE FROM rubric_scores WHERE kind=? AND ref_id=?', 'essaysub', s.id);
    for (const row of all('SELECT * FROM rubric_scores WHERE kind=? AND ref_id=?', 'resub', r.id)) {
      run('INSERT INTO rubric_scores(id,kind,ref_id,qid,rubric_id,levels,total_cents,published,by_id,updated) VALUES(?,?,?,?,?,?,?,0,?,?)', uid(), 'essaysub', s.id, row.qid, row.rubric_id, row.levels, row.total_cents, row.by_id, now());
      const nid = one("SELECT id FROM rubric_scores WHERE kind='essaysub' AND ref_id=? AND qid=?", s.id, row.qid)?.id;
      for (const mk of all('SELECT * FROM rubric_marks WHERE score_id=?', row.id)) run('INSERT INTO rubric_marks(id,score_id,type,anchor,text,x,y,created) VALUES(?,?,?,?,?,?,?,?)', uid(), nid, mk.type, mk.anchor, mk.text, mk.x, mk.y, now());
    }
  });
  log(u, 'chọn bản nộp lại làm điểm', s.id); return { graded: full };
});

/* ---------- Tự đánh giá và đánh giá chéo ----------
 * Đánh giá chéo chỉ xem bài dưới mã ẩn danh ("Bài 1", "Bài 2"...), chỉ phần
 * chữ — ảnh bài viết tay không gửi cho người chấm chéo. Kết quả chỉ để tham
 * khảo, không tự thành điểm: điểm chính thức vẫn do giáo viên chấm. */
def('assignPeerReviews', T, (u, d) => {
  const e = essay(u, d.essay_id);
  const subs = all("SELECT * FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL ORDER BY submitted", e.id);
  if (subs.length < 2) throw new E('Cần ít nhất 2 bài đã nộp mới chia được bài chéo.');
  const authors = subs.map(s => s.user_id);
  // Xoay danh sách tác giả theo một bước ngẫu nhiên khác 0: không ai chấm bài
  // của mình (xoay danh sách đã xáo trộn thì vẫn có thể trúng chính mình).
  const off = 1 + Math.floor(Math.random() * (authors.length - 1));
  const qs = J(e.questions);
  tx(() => {
    run("DELETE FROM peer_reviews WHERE essay_id=? AND kind='peer'", e.id);
    subs.forEach((s, i) => { const code = peerCode(i); for (const q of qs) run('INSERT INTO peer_reviews(id,essay_id,sub_id,qid,reviewer_id,author_id,kind,code,created) VALUES(?,?,?,?,?,?,?,?,?)', uid(), e.id, s.id, q.id, authors[(i + off) % authors.length], s.user_id, 'peer', code, now()); });
  });
  return { assigned: subs.length };
});
def('myReviews', S, u => {
  const rows = all("SELECT p.*,e.title FROM peer_reviews p JOIN essays e ON e.id=p.essay_id WHERE p.reviewer_id=? AND p.kind='peer' ORDER BY p.created DESC", u.id);
  const toWrite = [];
  for (const p of rows) {
    const s = one('SELECT answers FROM essay_subs WHERE id=?', p.sub_id);
    const a = J(s?.answers)?.[p.qid] || {};
    const q = J(one('SELECT questions FROM essays WHERE id=?', p.essay_id)?.questions || '[]').find(x => x.id === p.qid);
    toWrite.push({ id: p.id, essay_id: p.essay_id, title: p.title, code: p.code, qid: p.qid, question: q?.text || '', answer: a.text || '', hasImage: !!(a.images?.length), status: p.status, body: p.body });
  }
  return {
    toWrite,
    received: all("SELECT p.*,e.title FROM peer_reviews p JOIN essays e ON e.id=p.essay_id WHERE p.author_id=? AND p.kind='peer' AND p.status='approved' ORDER BY p.created DESC", u.id).map(p => ({ id: p.id, title: p.title, qid: p.qid, body: p.body })),
    self: all("SELECT p.*,e.title FROM peer_reviews p JOIN essays e ON e.id=p.essay_id WHERE p.author_id=? AND p.kind='self' ORDER BY p.created DESC", u.id).map(p => ({ id: p.id, title: p.title, qid: p.qid, body: p.body, status: p.status })),
  };
});
def('savePeerReview', S, (u, d) => {
  const p = one("SELECT * FROM peer_reviews WHERE id=? AND reviewer_id=? AND kind='peer'", d.id, u.id); if (!p) deny();
  if (p.status !== 'open' && p.status !== 'submitted') throw new E('Bài đánh giá này đã được duyệt, không sửa được nữa.');
  const body = str(d.body, 5000, 'nhận xét');
  run("UPDATE peer_reviews SET body=?,status='submitted',updated=? WHERE id=?", body, now(), p.id);
  return { status: 'submitted' };
});
def('saveSelfReview', S, (u, d) => {
  const s = one('SELECT * FROM essay_subs WHERE essay_id=? AND user_id=?', d.essay_id, u.id); if (!s?.submitted) throw new E('Bạn chưa nộp bài này.');
  const e = one('SELECT * FROM essays WHERE id=?', d.essay_id); const q = J(e.questions).find(x => x.id === d.qid); if (!q) deny();
  const body = str(d.body, 5000, 'tự đánh giá');
  const ex = one("SELECT id FROM peer_reviews WHERE sub_id=? AND qid=? AND kind='self' AND reviewer_id=?", s.id, q.id, u.id);
  if (ex) run("UPDATE peer_reviews SET body=?,status='submitted',updated=? WHERE id=?", body, now(), ex.id);
  else run("INSERT INTO peer_reviews(id,essay_id,sub_id,qid,reviewer_id,author_id,kind,code,body,status,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", uid(), e.id, s.id, q.id, u.id, u.id, 'self', null, body, 'submitted', now(), now());
  return { ok: true };
});
def('peerReviewsFor', T, (u, d) => {
  const e = essay(u, d.essay_id);
  return all("SELECT p.*,r.name reviewer,a.name author FROM peer_reviews p JOIN users r ON r.id=p.reviewer_id JOIN users a ON a.id=p.author_id WHERE p.essay_id=? ORDER BY p.created DESC", e.id);
});
def('approveReview', T, (u, d) => {
  const p = one("SELECT * FROM peer_reviews WHERE id=? AND kind='peer'", d.id); if (!p) deny();
  essay(u, p.essay_id);
  if (d.ok) run("UPDATE peer_reviews SET status='approved',updated=? WHERE id=?", now(), p.id);
  else run("UPDATE peer_reviews SET status='rejected',note=?,updated=? WHERE id=?", str(d.note, 500, 'lý do'), p.id);
  return { status: d.ok ? 'approved' : 'rejected' };
});

/* ---------- Hồ sơ học tập ----------
 * Mặc định riêng tư: chỉ học sinh đó và giáo viên của lớp xem được. Học sinh
 * bật "chia sẻ" thì hồ sơ hiện trong danh sách hồ sơ của lớp để giáo viên
 * giới thiệu; tắt thì giáo viên vẫn xem được qua trang của học sinh. */
const portfolioItem = (u, it) => {
  const note = String(it.note || '').slice(0, 500);
  if (it.kind === 'essay') {
    const s = one('SELECT s.*,e.title FROM essay_subs s JOIN essays e ON e.id=s.essay_id WHERE s.essay_id=? AND s.user_id=? AND s.submitted IS NOT NULL', it.ref, u.id); if (!s) throw new E('Có sản phẩm không thuộc về bạn.');
    const text = Object.values(J(s.answers) || {}).map(a => a.text || '').filter(Boolean).join('\n\n').slice(0, 5000);
    return { kind: 'essay', ref: s.essay_id, title: s.title, meta: 'Bài tự luận', note, text };
  }
  if (it.kind === 'attempt') {
    const a = one("SELECT a.*,s.title FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.id=? AND a.user_id=? AND a.submitted IS NOT NULL", it.ref, u.id); if (!a) throw new E('Có sản phẩm không thuộc về bạn.');
    return { kind: 'attempt', ref: a.id, title: a.title, meta: 'Bài đã nộp · ' + (a.score === null ? 'chờ chấm' : a.score + ' điểm'), note, text: '' };
  }
  if (it.kind === 'file') {
    const f = one('SELECT * FROM files WHERE id=? AND owner=? AND deleted IS NULL', it.ref, u.id); if (!f) throw new E('Có sản phẩm không thuộc về bạn.');
    return { kind: 'file', ref: f.id, title: f.name, meta: 'Tệp của bạn', note, text: '' };
  }
  throw new E('Loại sản phẩm chưa hỗ trợ.');
};
def('portfolio', S, u => { const p = one('SELECT * FROM portfolios WHERE user_id=?', u.id); return p ? { ...p, items: J(p.items) } : null; });
def('savePortfolio', S, (u, d) => {
  if (!Array.isArray(d.items) || d.items.length > 30) throw new E('Hồ sơ tối đa 30 sản phẩm.');
  const items = d.items.map(it => portfolioItem(u, it));
  const v = [str(d.title, 200) || 'Hồ sơ học tập', str(d.reflection, 5000), JSON.stringify(items), d.shared ? 1 : 0, now()];
  const ex = one('SELECT id FROM portfolios WHERE user_id=?', u.id);
  if (ex) run('UPDATE portfolios SET title=?,reflection=?,items=?,shared=?,updated=? WHERE id=?', ...v, ex.id);
  else run('INSERT INTO portfolios(id,user_id,title,reflection,items,shared,created,updated) VALUES(?,?,?,?,?,?,?,?)', uid(), u.id, ...v, now());
  return { ok: true };
});
def('studentPortfolio', T, (u, d) => {
  const t = one("SELECT * FROM users WHERE id=? AND role='student'", d.user_id); if (!t) deny();
  if (!adm(u) && !one('SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status=\'active\' AND c.teacher_id=?', t.id, u.id)) deny();
  const p = one('SELECT * FROM portfolios WHERE user_id=?', t.id);
  return { student: { id: t.id, name: t.name }, portfolio: p ? { ...p, items: J(p.items) } : null };
});
def('exportPortfolio', S, u => {
  const p = one('SELECT * FROM portfolios WHERE user_id=?', u.id); if (!p) throw new E('Bạn chưa tạo hồ sơ học tập.');
  return { html: portfolioHtml({ ...p, items: J(p.items) }, u.name), name: 'ho-so-hoc-tap.html' };
});

/* ---------- Lịch thi (server/schedule.mjs) ---------- */
// Hai loại buổi thi: lịch thi tại trường (giáo viên nhập, bảng sched_sessions)
// và kỳ thi trực tuyến (lấy từ contests, không nhập lại). Thông báo dùng chung
// bảng notices và hàm notify() của notify.mjs; mốc nhắc 3d/1d/1h, mặc định 1d+1h.
// Bộ quét nhắc chạy mỗi phút qua startScheduleSweep() (xem WIRING.md); mỗi
// action lịch thi cũng gọi lazySweep() để nhắc vẫn chạy khi chưa nối dòng đó.

/* ================= Làm đề — Phần 1: cấu hình kỳ thi =================
 * Đổi cấu hình chỉ áp dụng cho lượt làm mới; lượt đang làm giữ bản chụp
 * cấu hình lúc bắt đầu (attempts.config), kể cả thời gian, điểm, định hướng. */
def('getContestConfig', T, (u, d) => {
  const c = contest(u, d.id);
  return { config: configOf(c), started: one("SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest'", c.id).n };
});
def('saveContestConfig', T, (u, d) => {
  const c = contest(u, d.id), cfg = normalizeConfig(d.config || {}, { reveal: c.reveal, max_attempts: c.max_attempts }); // R-001: lưu cấu hình không ghi lượt làm thì giữ theo cột
  saveConfig(c.id, cfg);
  return { config: cfg, started: one("SELECT count(*) n FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.kind='contest'", c.id).n };
});
def('configCheck', T, (u, d) => {
  const e = exam(u, d.exam_id);
  return configProblems(e, normalizeConfig(d.config || {}));
});
def('examTemplates', T, u => all('SELECT id,name,config,created FROM exam_templates WHERE owner=? ORDER BY created', u.id).map(t => ({ ...t, config: JSON.parse(t.config) })));
def('saveTemplate', T, (u, d) => {
  const name = str(d.name, 80, 'tên mẫu'), cfg = normalizeConfig(d.config || {});
  const old = one('SELECT id FROM exam_templates WHERE owner=? AND name=?', u.id, name);
  if (old) { run('UPDATE exam_templates SET config=? WHERE id=?', JSON.stringify(cfg), old.id); return { id: old.id }; }
  const id = uid(); run('INSERT INTO exam_templates VALUES(?,?,?,?,?)', id, u.id, name, JSON.stringify(cfg), now()); return { id };
});
def('deleteTemplate', T, (u, d) => {
  const t = one('SELECT * FROM exam_templates WHERE id=?', d.id);
  if (!t || t.owner !== u.id) deny();
  run('DELETE FROM exam_templates WHERE id=?', d.id);
});
/* ================= Đề hôm nay (phần 2) =================
 * Một đề mỗi ngày cho mỗi khối và môn; logic ở server/daily.mjs.
 * Lượt tính điểm: kind 'daily' (một lượt/ngày). Làm lại đề ngày cũ:
 * kind 'practice' trên cùng bộ đề — không tính hạng, không tính chuỗi. */
def('dailyToday', S, u => dailyToday(u));
def('startDaily', S, (u, d) => {
  const row = dailySetRowById(d.set_id);
  if (!row) throw new E('Không tìm thấy đề hôm nay.');
  if (row.day !== vnDate()) throw new E('Đề này không phải của hôm nay.');
  if (!studentGrades(u.id).includes(row.grade)) throw new E('Đề này không dành cho khối của em.');
  return tx(() => {
    const done = one("SELECT id FROM attempts WHERE set_id=? AND user_id=? AND kind='daily' AND submitted IS NOT NULL", d.set_id, u.id);
    if (done) return { id: done.id, submitted: true };
    return begin(u, setOf(d.set_id), 'daily', d.branch, now() + DAILY_MIN * 6e4);
  });
});
def('redoDaily', S, (u, d) => {
  const row = dailySetRowById(d.set_id);
  if (!row) throw new E('Không tìm thấy đề hôm nay.');
  if (row.day >= vnDate()) throw new E('Chỉ làm lại đề của ngày đã qua.');
  if (!studentGrades(u.id).includes(row.grade)) throw new E('Đề này không dành cho khối của em.');
  return tx(() => begin(u, setOf(d.set_id), 'practice', d.branch, now() + DAILY_MIN * 6e4));
});
def('dailyPoolAdd', T, (u, d) => {
  const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.exam_id);
  if (!e) deny();
  if (!(e.owner === u.id || adm(u) || bankOk(u, e))) deny();
  return poolAdd(e, d.qid, u.id);
});
def('dailyPoolRemove', T, (u, d) => {
  const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.exam_id);
  if (!e) deny();
  if (!(e.owner === u.id || adm(u) || bankOk(u, e))) deny();
  return poolRemove(e.id, d.qid);
});
def('dailyPreview', T, (u, d) => previewSet(String(d.day || ''), subj(d.subject_id), grd(d.grade)));
def('dailySwap', T, (u, d) => swapDaily(String(d.day || ''), subj(d.subject_id), grd(d.grade), String(d.old_qid || ''), String(d.new_qid || '')));
def('dailyStatus', T, () => dailyStatus());
def('examDate', ANY, () => getExamDate());
def('setExamDate', 'a', (u, d) => setExamDate(d));
def('dailyReveal', 'a', () => ({ after21: dailyRevealAfter21() }));
def('setDailyReveal', 'a', (u, d) => { setSetting('daily_reveal_after_21', d.after21 ? '1' : '0'); return { after21: !!d.after21 }; });

/* --- Trang Hôm nay (phần 3): dữ liệu trang hôm nay (trừ số chuỗi — client gọi action `streak` riêng) + luyện 10 câu theo chủ đề yếu --- */
def('todayData', S, u => todayData(u, API.home.fn(u)));
def('practiceReq', S, (u, d) => { const s = practiceSetForReq(u.id, String(d.req_id || '')); const a = begin(u, setOf(s.set_id), 'practice', null, now() + DAILY_PRACTICE_MIN * 6e4); return { id: a.id, set_id: s.set_id, count: s.count, title: s.title }; });
/* --- Bảng Chăm học (phần 4, nay là tab trong #/bang-vang): bảng Làm đề /
 * Chăm học, tính trên máy chủ, đệm 60 giây; quản trị xem như giáo viên
 * (chỉ xem lớp, không vào bảng) — xem rankData trong server/daily.mjs. --- */
def('rankData', 'sta', (u, d) => rankData(u, d || {}));
def('rankOptOut', S, (u, d) => rankOptOut(u, !!d.hidden));
/* --- Đấu trường (phần 1): Luyện với cá heo (chơi với máy). Phòng
 * người–người, mã phòng, ghép ngẫu nhiên, phòng nhóm/đấu lớp thuộc phần
 * 2–4 — phần 1 chỉ có bot + phòng chờ trống + tab Đấu trường trong Bảng
 * vàng (xem arenaBoard). --- */
def('arenaHome', S, u => arenaHome(u));
def('arenaTopics', S, u => arenaTopics(u.id));
def('arenaRooms', S, () => arenaRooms());
def('arenaBotStart', S, (u, d) => arenaBotStart(u, d || {}));
def('arenaBotAnswer', S, (u, d) => arenaBotAnswer(u, d || {}));
def('arenaBotState', S, (u, d) => arenaBotState(u, d || {}));
def('arenaBotLeave', S, (u, d) => arenaBotLeave(u, d || {}));
def('arenaResult', S, (u, d) => arenaResult(u, d || {}));
def('arenaBoard', 'sta', (u, d) => arenaBoard(u, d || {}));
/* --- Đấu trường Lý thuyết & Trận trên lớp 15 phút (Đợt 1: trò a, b, c, d) --- */
def('arenaTheoryList', ANY, (u, d) => arenaTheoryList(u, d || {}));
def('arenaTheorySave', T, (u, d) => arenaTheorySave(u, d || {}));
def('arenaTheoryDelete', T, (u, d) => arenaTheoryDelete(u, d || {}));
def('arenaTheoryImportExam', T, (u, d) => arenaTheoryImportExam(u, d || {}));
def('arenaClassCreate', T, (u, d) => arenaClassCreate(u, d || {}));
def('arenaClassJoin', ANY, (u, d) => arenaClassJoin(u, d || {}));
def('arenaClassControl', T, (u, d) => arenaClassControl(u, d || {}));
def('arenaClassAnswer', ANY, (u, d) => arenaClassAnswer(u, d || {}));
def('arenaClassState', ANY, (u, d) => arenaClassState(u, d || {}));
def('arenaClassList', ANY, u => arenaClassList(u));
/* --- Danh mục Hôm nay (Đợt 1): Tin tức & Sự kiện --- */
def('todayHubSummary', ANY, u => todayHubSummary(u));
def('newsList', ANY, (u, d) => newsList(u, d || {}));
def('newsGet', ANY, (u, d) => newsGet(u, d || {}));
def('newsSave', T, (u, d) => newsSave(u, d || {}));
def('newsDelete', T, (u, d) => newsDelete(u, d || {}));
def('newsRestore', T, (u, d) => newsRestore(u, d || {}));
def('newsMarkRead', ANY, (u, d) => newsMarkRead(u, d || {}));
def('newsReadStatus', T, (u, d) => newsReadStatus(u, d || {}));
def('newsReact', ANY, (u, d) => newsReact(u, d || {}));
def('newsCommentAdd', ANY, (u, d) => newsCommentAdd(u, d || {}));
def('newsCommentModerate', T, (u, d) => newsCommentModerate(u, d || {}));
def('eventList', ANY, u => eventList(u));
def('eventSave', T, (u, d) => eventSave(u, d || {}));
def('eventDelete', T, (u, d) => eventDelete(u, d || {}));
def('eventJoin', ANY, (u, d) => eventJoin(u, d || {}));
def('eventParticipants', T, (u, d) => eventParticipants(u, d || {}));
def('eventExportXlsx', T, (u, d) => eventExportXlsx(u, d || {}));
/* --- Cây đào hái lì xì (Đợt 2) --- */
def('peachCreate', T, (u, d) => peachCreate(u, d || {}));
def('peachList', ANY, u => peachList(u));
def('peachState', ANY, (u, d) => peachState(u, d || {}));
def('peachPick', ANY, (u, d) => peachPick(u, d || {}));
def('peachControl', T, (u, d) => peachControl(u, d || {}));
def('peachExportXlsx', T, (u, d) => peachExportXlsx(u, d || {}));
/* --- 4 Minigame (Đợt 3) --- */
def('minigamePresets', T, () => minigamePresets());
def('minigameCreate', T, (u, d) => minigameCreate(u, d || {}));
def('minigameList', ANY, u => minigameList(u));
def('minigameGet', ANY, (u, d) => minigameGet(u, d || {}));
def('minigameSubmit', ANY, (u, d) => minigameSubmit(u, d || {}));
def('minigameToggle', T, (u, d) => minigameToggle(u, d || {}));
/* --- Đấu trường 108 trò chơi học tập (Đợt 1: 10 bộ máy 1,2,3,4,5,6,7,8,14,15) --- */
def('a108Catalog', ANY, (u, d) => a108Catalog(u, d || {}));
def('a108AdminToggle', 'a', (u, d) => a108AdminToggle(u, d || {}));
def('a108YccdList', ANY, (u, d) => a108YccdList(u, d || {}));
def('a108YccdImport', 'a', (u, d) => a108YccdImport(u, d || {}));
def('a108SetList', ANY, (u, d) => a108SetList(u, d || {}));
def('a108SetSave', T, (u, d) => a108SetSave(u, d || {}));
def('a108ReportQuestion', ANY, (u, d) => a108ReportQuestion(u, d || {}));
def('a108Create', ANY, (u, d) => a108Create(u, d || {}));
def('a108Join', ANY, (u, d) => a108Join(u, d || {}));
def('a108Control', T, (u, d) => a108Control(u, d || {}));
def('a108Answer', ANY, (u, d) => a108Answer(u, d || {}));
def('a108State', ANY, (u, d) => a108State(u, d || {}));
def('a108ExportXlsx', T, (u, d) => a108ExportXlsx(u, d || {}));
/* --- Nâng cấp Lớp của tôi (Đợt 1) --- */
def('classClone', T, (u, d) => classClone(u, d || {}));
def('classRotateCode', T, (u, d) => classRotateCode(u, d || {}));
def('classStudentMetaList', T, (u, d) => classStudentMetaList(u, d || {}));
def('classStudentMetaSave', T, (u, d) => classStudentMetaSave(u, d || {}));
def('classStudentBulkAction', T, (u, d) => classStudentBulkAction(u, d || {}));
def('classStudentProfile', T, (u, d) => classStudentProfile(u, d || {}));
def('classAssignmentsMatrix', T, (u, d) => classAssignmentsMatrix(u, d || {}));
def('studentMyClassHub', S, (u, d) => studentMyClassHub(u, d || {}));
/* --- Nâng cấp Lớp của tôi Đợt 2: Điểm Excel, Chuyên cần/Đơn xin nghỉ, Tài liệu/Thông báo, Lịch lớp --- */
def('classGradebookGet', T, (u, d) => classGradebookGet(u, d || {}));
def('classGradeColSave', T, (u, d) => classGradeColSave(u, d || {}));
def('classGradeColDelete', T, (u, d) => classGradeColDelete(u, d || {}));
def('classGradeCellsSave', T, (u, d) => classGradeCellsSave(u, d || {}));
def('classGradePublish', T, (u, d) => classGradePublish(u, d || {}));
def('classAttDayGet', T, (u, d) => classAttDayGet(u, d || {}));
def('classAttMark', T, (u, d) => classAttMark(u, d || {}));
def('classAttMonthly', T, (u, d) => classAttMonthly(u, d || {}));
def('classLeaveSubmit', S, (u, d) => classLeaveSubmit(u, d || {}));
def('classLeaveReview', T, (u, d) => classLeaveReview(u, d || {}));
def('studentMyAttAndLeaves', S, (u, d) => studentMyAttAndLeaves(u, d || {}));
def('classResourcesList', ANY, (u, d) => classResourcesList(u, d || {}));
def('classResourceSave', T, (u, d) => classResourceSave(u, d || {}));
def('classResourceReorder', T, (u, d) => classResourceReorder(u, d || {}));
def('classResourceDelete', T, (u, d) => classResourceDelete(u, d || {}));
def('classResourceCommentAdd', ANY, (u, d) => classResourceCommentAdd(u, d || {}));
def('classResourceCommentHide', T, (u, d) => classResourceCommentHide(u, d || {}));
def('classNoticesList', ANY, (u, d) => classNoticesList(u, d || {}));
def('classNoticeSave', T, (u, d) => classNoticeSave(u, d || {}));
def('classNoticeDelete', T, (u, d) => classNoticeDelete(u, d || {}));
def('classNoticeMarkRead', S, (u, d) => classNoticeMarkRead(u, d || {}));
def('classScheduleList', ANY, (u, d) => classScheduleList(u, d || {}));
def('classScheduleSave', T, (u, d) => classScheduleSave(u, d || {}));
def('classScheduleDelete', T, (u, d) => classScheduleDelete(u, d || {}));
/* --- Nâng cấp Lớp của tôi Đợt 3: Tổ & hoạt động, Sơ đồ lớp, Bình chọn, Việc tốt, Thử thách, Phân tích & GV cùng dạy --- */
def('classTeamsAutoAssign', T, (u, d) => classTeamsAutoAssign(u, d || {}));
def('classSeatingGet', T, (u, d) => classSeatingGet(u, d || {}));
def('classSeatingSave', T, (u, d) => classSeatingSave(u, d || {}));
def('classPollList', ANY, (u, d) => classPollList(u, d || {}));
def('classPollCreate', T, (u, d) => classPollCreate(u, d || {}));
def('classPollVote', ANY, (u, d) => classPollVote(u, d || {}));
def('classPollClose', T, (u, d) => classPollClose(u, d || {}));
def('classKudosList', ANY, (u, d) => classKudosList(u, d || {}));
def('classKudosAdd', ANY, (u, d) => classKudosAdd(u, d || {}));
def('classChallengeList', ANY, (u, d) => classChallengeList(u, d || {}));
def('classChallengeSave', T, (u, d) => classChallengeSave(u, d || {}));
def('classChallengeDelete', T, (u, d) => classChallengeDelete(u, d || {}));
def('classAnalyticsGet', T, (u, d) => classAnalyticsGet(u, d || {}));
def('classCoTeachersList', T, (u, d) => classCoTeachersList(u, d || {}));
def('classCoTeacherSave', T, (u, d) => classCoTeacherSave(u, d || {}));
def('classCoTeacherRemove', T, (u, d) => classCoTeacherRemove(u, d || {}));
/* --- Nâng cấp Người dùng Đợt 1-3: bảng Người dùng máy chủ, Phân quyền RBAC, Dọn dữ liệu & Gộp trùng 30 ngày --- */
def('usersQuery', T, (u, d) => usersQuery(u, d || {}));
def('userProfileDrawer', T, (u, d) => userProfileDrawer(u, d || {}));
def('suggestUsername', T, (u, d) => suggestUsername(u, d || {}));
def('usersBulkAction', T, (u, d) => usersBulkAction(u, d || {}));
def('auditLogList', T, (u, d) => auditLogList(u, d || {}));
def('permCatalog', T, u => permCatalog(u));
def('teacherPermsList', T, u => teacherPermsList(u));
def('saveTeacherPerms', T, (u, d) => saveTeacherPerms(u, d || {}));
def('previewTeacherPerms', T, (u, d) => previewTeacherPerms(u, d || {}));
def('usersCleanupScan', T, u => usersCleanupScan(u));
def('usersFixNameCase', T, (u, d) => usersFixNameCase(u, d || {}));
def('usersMergeAccounts', 'a', (u, d) => usersMergeAccounts(u, d || {}));
def('usersUndoMerge', 'a', (u, d) => usersUndoMerge(u, d || {}));
/* --- Trang Hôm nay (phần 5): trang hôm nay giáo viên + quản trị đề hôm nay --- */
def('teacherToday', T, u => teacherToday(u, API.home.fn(u), pendingGrading(u).total));
def('dailyPool', T, (u, d) => { const e = one('SELECT * FROM exams WHERE id=? AND deleted IS NULL', d.exam_id); if (!e) deny(); if (!(e.owner === u.id || adm(u) || bankOk(u, e))) deny(); return poolList(e); });
def('dailyCandidates', T, (u, d) => dailyCandidates(String(d.day || ''), subj(d.subject_id), grd(d.grade)));

/* ================= Trình phát nhạc nền (phần 5+4) =================
 * Logic ở server/music.mjs. Chỉ quản trị viên quản lý nhạc; học sinh và
 * giáo viên chỉ nghe qua musicPlayer. Tệp nhạc phục vụ qua /file/<id>
 * (đã có Range + kiểm chữ ký trong server/files.mjs); canFile rẽ sang
 * canMusic ở trên. Không thêm thư viện, không đổi CSP (media-src rơi
 * về default-src 'self' nên nhạc cùng nguồn đã được phép). */
import { canMusic, playerData, adminList, setEnabled, saveTrack, renameTrack, deleteTrack, restoreTrack, toggleTrack, reorderTracks, saveSeason, deleteSeason, examState, SEASONS } from './music.mjs';
def('musicPlayer', ANY, () => playerData());
def('musicList', 'a', () => ({ ...adminList(), seasonsAllowed: SEASONS }));
def('musicSave', 'a', (u, d) => saveTrack(u, d));
def('musicRename', 'a', (u, d) => renameTrack(u, d));
def('musicDelete', 'a', (u, d) => deleteTrack(u, d.id));
def('musicRestore', 'a', (u, d) => restoreTrack(u, d.id));
def('musicToggle', 'a', (u, d) => toggleTrack(u, d.id, d.hidden));
def('musicReorder', 'a', (u, d) => reorderTracks(u, d.ids));
def('musicEnabled', 'a', (u, d) => setEnabled(u, d.enabled));
def('musicSeasonSave', 'a', (u, d) => saveSeason(u, d));
def('musicSeasonDelete', 'a', (u, d) => deleteSeason(u, d.id));
def('setContestMusic', T, (u, d) => { const c = contest(u, d.id); run('UPDATE contests SET music_off=? WHERE id=?', d.music_off ? 1 : 0, c.id); return { music_off: !!d.music_off }; });
def('musicExamState', ANY, (u, d) => examState(u, d.attempt_id));

/* ================= Phòng code v2 (phần 1+2) =================
 * Bài lưu THEO TÀI KHOẢN trên máy chủ (mở máy khác vẫn có); mất mạng thì
 * client lưu tạm vào IndexedDB rồi đồng bộ lại khi có mạng. Giới hạn
 * 200 KB/bài, 100 bài/người (giữ như bản cũ). codeSolved ghi ngày học
 * chuỗi khi chạy xong một bài — recordActivity chỉ ghi tối đa 1 dòng mỗi
 * học sinh mỗi ngày (PRIMARY KEY của streak_days). */
const CODE_LANGS = ['python', 'sql', 'html', 'cpp'];
const CODE_MAX_BYTES = 200 * 1024, CODE_MAX_PROJECTS = 100;
const codeSize = c => new TextEncoder().encode(JSON.stringify(c || {})).length;
const codeRow = r => r ? { id: r.id, lang: r.lang, name: r.name, code: J(r.code) || {}, stdin: r.stdin || '', updated: r.updated } : null;
def('codeList', ANY, u => all('SELECT id,lang,name,updated,code FROM code_projects WHERE user_id=? ORDER BY updated DESC', u.id).map(r => ({ id: r.id, lang: r.lang, name: r.name, updated: r.updated, bytes: codeSize(J(r.code)) })));
def('codeGet', ANY, (u, d) => { const r = one('SELECT * FROM code_projects WHERE id=? AND user_id=?', String(d.id || ''), u.id); if (!r) throw new E('Không tìm thấy bài này.'); return codeRow(r); });
def('codeSave', ANY, (u, d) => {
  const lang = String(d.lang || '');
  if (!CODE_LANGS.includes(lang)) throw new E('Ngôn ngữ không hợp lệ.');
  const name = String(d.name || '').trim().slice(0, 80) || 'Bài ' + lang;
  const code = d.code && typeof d.code === 'object' ? d.code : {};
  if (codeSize(code) > CODE_MAX_BYTES) throw new E('Bài đã vượt 200 KB — hãy xóa bớt mã rồi lưu lại.');
  const stdin = String(d.stdin || '').slice(0, 20000);
  const id = String(d.id || '');
  if (id) {
    const r = one('SELECT user_id FROM code_projects WHERE id=?', id);
    if (r && r.user_id !== u.id) throw new E('Không tìm thấy bài này.');
    run(`INSERT INTO code_projects(id,user_id,lang,name,code,stdin,updated,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET lang=excluded.lang,name=excluded.name,code=excluded.code,stdin=excluded.stdin,updated=excluded.updated`, id, u.id, lang, name, JSON.stringify(code), stdin, now(), now());
    return { id };
  }
  if (one('SELECT count(*) n FROM code_projects WHERE user_id=?', u.id).n >= CODE_MAX_PROJECTS) throw new E('Đã đủ 100 bài. Hãy xóa bớt bài cũ trước.');
  const nid = uid();
  run('INSERT INTO code_projects(id,user_id,lang,name,code,stdin,updated,created) VALUES(?,?,?,?,?,?,?,?)', nid, u.id, lang, name, JSON.stringify(code), stdin, now(), now());
  return { id: nid };
});
def('codeDelete', ANY, (u, d) => { const r = one('SELECT id FROM code_projects WHERE id=? AND user_id=?', String(d.id || ''), u.id); if (!r) throw new E('Không tìm thấy bài này.'); run('DELETE FROM code_projects WHERE id=?', r.id); return {}; });
def('codePrefs', ANY, u => { const r = one('SELECT * FROM code_prefs WHERE user_id=?', u.id); return r ? { tab: r.tab, splitL: r.split_l, splitR: r.split_r, font: r.font } : {}; });
def('codeSavePrefs', ANY, (u, d) => {
  const tab = ['python', 'sql', 'html'].includes(d.tab) ? d.tab : null;
  const splitL = d.splitL == null ? null : int(d.splitL, 180, 560, 'Độ rộng cột trái');
  const splitR = d.splitR == null ? null : int(d.splitR, 260, 720, 'Độ rộng cột phải');
  const font = d.font == null ? null : int(d.font, 12, 20, 'Cỡ chữ');
  run(`INSERT INTO code_prefs(user_id,tab,split_l,split_r,font,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET tab=excluded.tab,split_l=excluded.split_l,split_r=excluded.split_r,font=excluded.font,updated=excluded.updated`, u.id, tab, splitL, splitR, font, now());
  return {};
});
def('codeSolved', ANY, (u, d) => { limit('codesolved' + u.id, 30, 6e4); recordActivity(u.id, 'code', String(d.ref || 'python')); return { day: vnDay() }; });

/* ---------- Web Push cho nhắc lịch thi (server/push.mjs) ---------- */
// Khóa VAPID lấy từ biến môi trường (xem scripts/gen-vapid.mjs). Học sinh chỉ
// đăng ký khi tự bấm "Bật nhắc lịch thi" (không tự xin quyền). Đăng xuất thì
// service worker tự hủy đăng ký của thiết bị đó (xem public/sw.js).
def('pushStatus', ANY, (u, d) => pushStatusFor(u, d));
def('pushSubscribe', ANY, (u, d) => savePushSub(u, d));
def('pushUnsubscribe', ANY, (u, d) => { run('DELETE FROM push_subs WHERE user_id=? AND endpoint=?', u.id, String(d.endpoint || '')); return { ok: true }; });

/* ---------- Học tập hợp tác ----------
 * Dự án nhóm + hỏi đáp của lớp. Không có tin nhắn riêng giữa học sinh.
 * Mọi kiểm tra quyền đều theo yêu cầu nên học sinh rời lớp hoặc chuyển nhóm
 * thì mất quyền ngay. Logic nằm ở server/collab.mjs. */
const projVisible = u => u.role === 'student'
  ? all(`SELECT p.*,c.name class_name FROM collab_projects p JOIN classes c ON c.id=p.class_id JOIN members m ON m.class_id=c.id AND m.user_id=? AND m.status='active' ORDER BY p.created DESC`, u.id)
  : adm(u)
    ? all(`SELECT p.*,c.name class_name FROM collab_projects p JOIN classes c ON c.id=p.class_id ORDER BY p.created DESC`)
    : all(`SELECT p.*,c.name class_name FROM collab_projects p JOIN classes c ON c.id=p.class_id WHERE p.owner=? OR c.teacher_id=? ORDER BY p.created DESC`, u.id, u.id);
def('collabProjects', ANY, u => projVisible(u).map(p => ({ ...p, criteria: J(p.criteria), groups: one('SELECT count(*) n FROM collab_groups WHERE project_id=?', p.id).n, myGroup: u.role === 'student' ? myGroup(u, p.id)?.id || null : null })));
def('saveProject', T, (u, d) => {
  cls(u, d.class_id);
  const crit = (Array.isArray(d.criteria) ? d.criteria : []).slice(0, 20).map(x => String(x || '').normalize('NFC').trim().slice(0, 200)).filter(Boolean);
  const v = [d.class_id, str(d.title, 200, 'tên dự án'), str(d.goal, 2000), str(d.product, 2000), JSON.stringify(crit), when(d.due)];
  if (d.id) { const p = projectTeacher(u, projectOf(d.id)); run('UPDATE collab_projects SET class_id=?,title=?,goal=?,product=?,criteria=?,due=? WHERE id=?', ...v, p.id); return { id: p.id }; }
  const id = uid(); run('INSERT INTO collab_projects(id,class_id,owner,title,goal,product,criteria,due,created) VALUES(?,?,?,?,?,?,?,?,?)', id, v[0], u.id, v[1], v[2], v[3], v[4], v[5], now()); log(u, 'tạo dự án nhóm', id); return { id };
});
def('deleteProject', T, (u, d) => { const p = projectTeacher(u, projectOf(d.id)); run('DELETE FROM collab_projects WHERE id=?', p.id); log(u, 'xóa dự án nhóm', p.id); });
def('collabProject', ANY, (u, d) => {
  const p = projectOf(d.id);
  if (u.role === 'student' && !member(u, p.class_id)) deny();
  if (u.role !== 'student') projectTeacher(u, p);
  const groups = all('SELECT * FROM collab_groups WHERE project_id=? ORDER BY created', p.id).map(g => ({ ...g, members: groupMembers(g.id), tasks: one('SELECT count(*) n FROM collab_tasks WHERE group_id=?', g.id).n, done: one("SELECT count(*) n FROM collab_tasks WHERE group_id=? AND status='done'", g.id).n }));
  return { ...p, criteria: J(p.criteria), class_name: one('SELECT name FROM classes WHERE id=?', p.class_id)?.name, milestones: all('SELECT * FROM collab_milestones WHERE project_id=? ORDER BY created', p.id), groups, regroup: regroupInfo(p.id), myGroup: u.role === 'student' ? myGroup(u, p.id)?.id || null : null };
});
/** Bản lưu nhóm cũ của dự án (chỉ giáo viên dạy lớp + quản trị): liệt kê
 * các bản lưu còn trong 30 ngày, mới nhất trước. Học sinh không thấy. */
def('collabSnapshots', T, (u, d) => { const p = projectTeacher(u, projectOf(d.project_id)); return listSnapshots(p.id); });
/** Khôi phục một bản lưu — xem restoreSnapshot() trong server/collab.mjs
 * (thay nhóm hiện tại, nhưng cất nhóm hiện tại vào bản lưu mới trước). */
def('restoreSnapshot', T, (u, d) => restoreSnapshot(u, d.snapshot_id));
def('saveMilestone', T, (u, d) => {
  const p = projectTeacher(u, projectOf(d.project_id));
  const title = str(d.title, 200, 'tên mốc');
  if (d.id) { const m = one('SELECT * FROM collab_milestones WHERE id=? AND project_id=?', d.id, p.id); if (!m) deny(); run('UPDATE collab_milestones SET title=?,due=? WHERE id=?', title, when(d.due), m.id); return { id: m.id }; }
  const id = uid(); run('INSERT INTO collab_milestones(id,project_id,title,due,created) VALUES(?,?,?,?,?)', id, p.id, title, when(d.due), now()); return { id };
});
def('toggleMilestone', T, (u, d) => { const m = one('SELECT * FROM collab_milestones WHERE id=?', d.id); if (!m) deny(); projectTeacher(u, projectOf(m.project_id)); run('UPDATE collab_milestones SET done=1-done WHERE id=?', m.id); });
def('deleteMilestone', T, (u, d) => { const m = one('SELECT * FROM collab_milestones WHERE id=?', d.id); if (!m) deny(); projectTeacher(u, projectOf(m.project_id)); run('DELETE FROM collab_milestones WHERE id=?', m.id); });
/** Chia nhóm: tay (danh sách nhóm + thành viên) hoặc ngẫu nhiên (số nhóm).
 * Chia lại (replace) CẤT nhóm cũ vào bản lưu trước khi xóa (mục 1, 28/12)
 * nên nhóm/việc/ghi chú/tệp/điểm cũ khôi phục được trong 30 ngày. Khi dự
 * án đã có điểm hoặc bài nộp (regroupLock) thì giao diện bắt tick xác
 * nhận — máy chủ kiểm tra lại d.ack, kể cả khi gọi thẳng API. */
def('groupize', T, (u, d) => {
  const p = projectTeacher(u, projectOf(d.project_id));
  const students = all("SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.role='student' ORDER BY u.name", p.class_id);
  const has = one('SELECT count(*) n FROM collab_groups WHERE project_id=?', p.id).n;
  if (has && !d.replace) throw new E('Dự án đã chia nhóm. Chọn chia lại để tạo nhóm mới (nhóm cũ sẽ được cất vào bản lưu, khôi phục được trong 30 ngày).');
  if (has && d.replace && regroupLock(p.id) && !d.ack) throw new E('Dự án đã có điểm hoặc bài nộp. Hãy tick xác nhận trước khi chia lại nhóm.', 400, 'collab_regroup_ack_required');
  let groups, snap = null;
  if (d.mode === 'random') {
    const n = int(d.count, 2, 20, 'Số nhóm'); const pool = [...students];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    groups = Array.from({ length: n }, (_, i) => ({ name: `Nhóm ${i + 1}`, members: pool.filter((_, j) => j % n === i).map(x => x.id) }));
  } else {
    groups = (Array.isArray(d.groups) ? d.groups : []).slice(0, 20).map((g, i) => ({ name: str(g.name, 80) || `Nhóm ${i + 1}`, members: [...new Set((g.members || []).filter(Boolean))] }));
    if (!groups.length) throw new E('Hãy nhập ít nhất một nhóm.');
    const ok = new Set(students.map(s => s.id));
    for (const g of groups) for (const m of g.members) if (!ok.has(m)) throw new E('Danh sách có học sinh không thuộc lớp này.');
    if (new Set(groups.flatMap(g => g.members)).size !== groups.flatMap(g => g.members).length) throw new E('Một học sinh chỉ được ở một nhóm.');
  }
  tx(() => {
    /* Cất nhóm cũ vào bản lưu TRƯỚC khi xóa, trong cùng transaction với
     * lần chia lại — chia lại thất bại thì bản lưu cũng không tạo, không
     * bao giờ có bản lưu của trạng thái chưa từng bị thay. */
    if (has) snap = createSnapshot(u, p);
    if (has) run('DELETE FROM collab_groups WHERE project_id=?', p.id);
    for (const g of groups) { const gid = uid(); run('INSERT INTO collab_groups(id,project_id,name,created) VALUES(?,?,?,?)', gid, p.id, g.name, now()); for (const m of g.members) run('INSERT INTO collab_members VALUES(?,?)', gid, m); }
  });
  log(u, 'chia nhóm dự án', p.id); return { groups: groups.length, snapshot: snap };
});
/** Chuyển một em sang nhóm khác (hoặc gỡ khỏi nhóm với to_group_id rỗng).
 * Quyền xem tệp/ghi chú của nhóm cũ mất ngay vì mọi kiểm tra đều theo
 * thành viên hiện tại của nhóm. */
def('moveMember', T, (u, d) => {
  const g = groupOf(d.group_id), p = projectTeacher(u, projectOf(g.project_id));
  const x = one("SELECT * FROM users WHERE id=? AND role='student'", d.user_id); if (!x || !member(x, p.class_id)) deny();
  if (!one('SELECT 1 FROM collab_members WHERE group_id=? AND user_id=?', g.id, x.id)) deny();
  tx(() => {
    run('DELETE FROM collab_members WHERE group_id=? AND user_id=?', g.id, x.id);
    logContrib(g.id, u.id, 'chuyển nhóm', `${x.name} rời nhóm ${g.name}`);
    if (d.to_group_id) { const t = groupOf(d.to_group_id); if (t.project_id !== p.id) deny(); run('INSERT INTO collab_members VALUES(?,?)', t.id, x.id); logContrib(t.id, u.id, 'chuyển nhóm', `${x.name} vào nhóm ${t.name}`); }
  });
  log(u, 'chuyển nhóm học sinh', x.id); return {};
});
def('groupDetail', ANY, (u, d) => {
  const g = requireGroup(u, d.group_id), p = projectOf(g.project_id), teacher = isClassTeacher(u, p.class_id);
  const scores = all('SELECT s.*,x.name FROM collab_scores s JOIN users x ON x.id=s.user_id WHERE s.group_id=? ORDER BY x.name', g.id);
  return {
    group: { ...g, members: groupMembers(g.id) }, project: { id: p.id, title: p.title, goal: p.goal, product: p.product, criteria: J(p.criteria), due: p.due },
    tasks: all('SELECT t.*,x.name assignee_name,y.name by_name FROM collab_tasks t LEFT JOIN users x ON x.id=t.assignee LEFT JOIN users y ON y.id=t.created_by WHERE t.group_id=? ORDER BY t.created', g.id),
    note: one('SELECT n.*,x.name by_name FROM collab_notes n LEFT JOIN users x ON x.id=n.updated_by WHERE n.group_id=?', g.id) || { body: '', ver: 0 },
    files: all('SELECT f.id,f.group_id,f.file_id,f.user_id,f.created,fl.name,fl.size,fl.mime,x.name by_name FROM collab_files f JOIN files fl ON fl.id=f.file_id JOIN users x ON x.id=f.user_id WHERE f.group_id=? ORDER BY f.created DESC', g.id),
    log: all('SELECT l.*,x.name FROM collab_log l LEFT JOIN users x ON x.id=l.user_id WHERE l.group_id=? ORDER BY l.at DESC LIMIT 50', g.id),
    scores: teacher ? scores : scores.filter(s => s.user_id === u.id),
    teacher,
  };
});
def('saveTask', ANY, (u, d) => {
  const g = requireGroup(u, d.group_id);
  const title = str(d.title, 200, 'tên việc');
  const assignee = d.assignee || null;
  if (assignee && !one('SELECT 1 FROM collab_members WHERE group_id=? AND user_id=?', g.id, assignee)) throw new E('Người được giao phải là thành viên nhóm.');
  if (d.id) { const t = one('SELECT * FROM collab_tasks WHERE id=? AND group_id=?', d.id, g.id); if (!t) deny(); run('UPDATE collab_tasks SET title=?,assignee=?,updated=? WHERE id=?', title, assignee, now(), t.id); return { id: t.id }; }
  const id = uid(); run('INSERT INTO collab_tasks(id,group_id,title,status,assignee,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?)', id, g.id, title, 'todo', assignee, u.id, now(), now()); logContrib(g.id, u.id, 'tạo việc', title); return { id };
});
def('moveTask', ANY, (u, d) => {
  const t = one('SELECT * FROM collab_tasks WHERE id=?', d.id); if (!t) deny(); const g = requireGroup(u, t.group_id);
  if (!['todo', 'doing', 'done'].includes(d.status)) throw new E('Trạng thái không hợp lệ.');
  run('UPDATE collab_tasks SET status=?,updated=? WHERE id=?', d.status, now(), t.id); logContrib(g.id, u.id, 'chuyển việc', `${t.title} → ${{ todo: 'Cần làm', doing: 'Đang làm', done: 'Xong' }[d.status]}`);
});
def('deleteTask', ANY, (u, d) => {
  const t = one('SELECT * FROM collab_tasks WHERE id=?', d.id); if (!t) deny(); const g = requireGroup(u, t.group_id);
  if (t.created_by !== u.id && !isClassTeacher(u, projectOf(g.project_id).class_id)) deny();
  run('DELETE FROM collab_tasks WHERE id=?', t.id); logContrib(g.id, u.id, 'xóa việc', t.title);
});
def('groupNote', ANY, (u, d) => { const g = requireGroup(u, d.group_id); const n = one('SELECT n.*,x.name by_name FROM collab_notes n LEFT JOIN users x ON x.id=n.updated_by WHERE n.group_id=?', g.id); return n || { body: '', ver: 0 }; });
/** Lưu ghi chú chung. Trả về {conflict:true, current} khi bản nền đã cũ —
 * giao diện hiện cả hai bản để người lưu chọn, không ghi đè lặng lẽ. */
def('saveGroupNote', ANY, (u, d) => {
  const body = String(d.body ?? '').normalize('NFC').slice(0, 20000);
  return saveNote(u, d.group_id, Number(d.base_ver), body);
});
/** Tải tệp lên nhóm: nội dung base64 trong JSON (không sửa được đường
 * /api/upload vì học sinh chỉ được tải ảnh ở đó). Tối đa 8 MB; chỉ nhận
 * định dạng mà files.mjs hỗ trợ (pdf/docx/pptx/xlsx/zip/ảnh...). */
def('collabUpload', ANY, (u, d) => {
  const g = requireGroup(u, d.group_id);
  const name = String(d.name || '').normalize('NFC').replace(/[\\/\u0000-\u001f]/g, '_').slice(-180);
  const raw = String(d.data || '').replace(/^data:[^;]+;base64,/, '');
  let buf; try { buf = Buffer.from(raw, 'base64'); } catch { throw new E('Tệp không hợp lệ.'); }
  if (!buf.length || buf.length > 8 * 1048576) throw new E('Tệp tối đa 8 MB.');
  const id = saveBuffer(u, 'mat', name, buf);
  if (!id) throw new E('Định dạng tệp chưa được hỗ trợ (nhận pdf, docx, pptx, xlsx, zip, ảnh).');
  const link = uid(); run('INSERT INTO collab_files(id,group_id,file_id,user_id,created) VALUES(?,?,?,?,?)', link, g.id, id, u.id, now());
  logContrib(g.id, u.id, 'tải tệp', name); return { id: link, file_id: id, name };
});
def('deleteGroupFile', ANY, (u, d) => {
  const f = one('SELECT * FROM collab_files WHERE id=?', d.id); if (!f) deny(); const g = requireGroup(u, f.group_id);
  if (f.user_id !== u.id && !isClassTeacher(u, projectOf(g.project_id).class_id)) deny();
  run('DELETE FROM collab_files WHERE id=?', f.id); logContrib(g.id, u.id, 'xóa tệp', f.id);
});
/** Chấm dự án: điểm nhóm + điều chỉnh từng em kèm lý do. Điểm cuối của một
 * em = điểm nhóm + điều chỉnh, kẹp trong 0–10. */
def('gradeGroup', T, (u, d) => {
  const g = groupOf(d.group_id), p = projectTeacher(u, projectOf(g.project_id));
  const gs = Number(d.group_score); if (!Number.isFinite(gs) || gs < 0 || gs > 10) throw new E('Điểm nhóm phải từ 0 đến 10.');
  const members = new Set(groupMembers(g.id).map(m => m.id));
  tx(() => {
    for (const a of (d.adjustments || [])) {
      if (!members.has(a.user_id)) throw new E('Danh sách có học sinh không thuộc nhóm.');
      const adj = Math.round(Number(a.adj || 0) * 100) / 100; if (!Number.isFinite(adj) || adj < -10 || adj > 10) throw new E('Điểm điều chỉnh phải từ -10 đến 10.');
      run(`INSERT INTO collab_scores(project_id,group_id,user_id,group_score,adj,reason,by_id,updated) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET group_score=excluded.group_score,adj=excluded.adj,reason=excluded.reason,by_id=excluded.by_id,updated=excluded.updated`, p.id, g.id, a.user_id, Math.round(gs * 100) / 100, adj, str(a.reason, 500), u.id, now());
    }
  });
  log(u, 'chấm dự án nhóm', p.id); return {};
});
def('myGroupScore', S, (u, d) => {
  const p = projectOf(d.project_id), g = myGroup(u, p.id); if (!g) return null;
  const s = one('SELECT * FROM collab_scores WHERE project_id=? AND user_id=?', p.id, u.id);
  return s ? { group_score: s.group_score, adj: s.adj, reason: s.reason, final: Math.max(0, Math.min(10, Math.round((s.group_score + s.adj) * 100) / 100)) } : { group_score: null, adj: null, reason: null, final: null }; // chưa chấm: final null (dispatch biến null trần thành {})
});
/** Tự đánh giá / đánh giá chéo trong nhóm: chỉ giáo viên xem được. */
def('peerReview', S, (u, d) => {
  const p = projectOf(d.project_id), g = myGroup(u, p.id); if (!g) deny();
  const to = one('SELECT * FROM users WHERE id=?', d.to_id); if (!to || !one('SELECT 1 FROM collab_members WHERE group_id=? AND user_id=?', g.id, to.id)) throw new E('Chỉ đánh giá thành viên trong nhóm của mình.');
  const body = str(d.body, 2000, 'nhận xét');
  run(`INSERT INTO collab_reviews(id,project_id,from_id,to_id,body,created) VALUES(?,?,?,?,?,?) ON CONFLICT(project_id,from_id,to_id) DO UPDATE SET body=excluded.body,created=excluded.created`, uid(), p.id, u.id, to.id, body, now());
});
def('peerReviews', T, (u, d) => {
  const p = projectTeacher(u, projectOf(d.project_id));
  return all('SELECT r.*,f.name from_name,t.name to_name FROM collab_reviews r JOIN users f ON f.id=r.from_id JOIN users t ON t.id=r.to_id WHERE r.project_id=? ORDER BY t.name,f.name', p.id);
});

/* ---------- Hỏi đáp của lớp ---------- */
const qaVisible = (u, cid) => { if (u.role === 'student' && !member(u, cid)) deny(); if (u.role !== 'student' && !isClassTeacher(u, cid)) deny(); };
const qaCounts = id => ({ answers: one('SELECT count(*) n FROM collab_answers WHERE thread_id=?', id).n, votes: one("SELECT count(*) n FROM collab_votes WHERE target='thread' AND target_id=?", id).n, correct: !!one('SELECT 1 FROM collab_answers WHERE thread_id=? AND correct=1', id) });
def('qaList', ANY, (u, d) => {
  qaVisible(u, d.class_id);
  const teacher = u.role !== 'student';
  const rows = all('SELECT q.*,x.name author_name FROM collab_qa q JOIN users x ON x.id=q.author_id WHERE q.class_id=? ORDER BY q.created DESC LIMIT 100', d.class_id);
  return {
    muted: u.role === 'student' && isMuted(u, d.class_id),
    /* --- Ảnh đại diện (phần 3): bài ẩn tên thì học sinh không thấy avatar người viết (tránh lộ danh tính); giáo viên vẫn thấy. --- */
    list: rows.filter(t => teacher || !t.hidden || t.author_id === u.id).map(t => ({ ...t, author: qaAuthor(u, t.author_id, t.anon), avatar: (t.anon && u.role === 'student') ? null : avatarDescriptor(u, t.author_id), author_name: undefined, ...qaCounts(t.id), voted: !!one("SELECT 1 FROM collab_votes WHERE user_id=? AND target='thread' AND target_id=?", u.id, t.id) })),
  };
});
def('qaThread', ANY, (u, d) => {
  const t = qaThreadOf(d.id); canQa(u, t);
  const answers = all('SELECT a.*,x.name author_name FROM collab_answers a JOIN users x ON x.id=a.author_id WHERE a.thread_id=? ORDER BY a.correct DESC,a.created', t.id)
    .map(a => qaAnswerView(u, a)).filter(Boolean)
    /* --- Ảnh đại diện (phần 3): câu trả lời không có chế độ ẩn tên nên luôn kèm avatar người viết. --- */
    .map(a => ({ ...a, author: a.author_name, avatar: avatarDescriptor(u, a.author_id), author_name: undefined, votes: one("SELECT count(*) n FROM collab_votes WHERE target='answer' AND target_id=?", a.id).n, voted: !!one("SELECT 1 FROM collab_votes WHERE user_id=? AND target='answer' AND target_id=?", u.id, a.id) }));
  return { ...t, author: qaAuthor(u, t.author_id, t.anon), avatar: (t.anon && u.role === 'student') ? null : avatarDescriptor(u, t.author_id), author_name: undefined, ...qaCounts(t.id), voted: !!one("SELECT 1 FROM collab_votes WHERE user_id=? AND target='thread' AND target_id=?", u.id, t.id), answers, muted: u.role === 'student' && isMuted(u, t.class_id) };
});
def('qaAsk', ANY, (u, d) => {
  qaVisible(u, d.class_id); canPost(u, d.class_id);
  const id = uid();
  run('INSERT INTO collab_qa(id,class_id,author_id,lesson,title,body,anon,created) VALUES(?,?,?,?,?,?,?,?)', id, d.class_id, u.id, str(d.lesson, 200), str(d.title, 200, 'tiêu đề câu hỏi'), str(d.body, 5000), u.role === 'student' && !!d.anon ? 1 : 0, now());
  if (u.role === 'student') { const c = one('SELECT teacher_id FROM classes WHERE id=?', d.class_id); if (c) notify(c.teacher_id, 'pending', 'Câu hỏi mới trong lớp', `${u.name} vừa đặt câu hỏi trong mục Hỏi đáp.`, 'qa:' + id); }
  return { id };
});
def('qaAnswer', ANY, (u, d) => {
  const t = qaThreadOf(d.thread_id); canQa(u, t); canPost(u, t.class_id);
  if (t.locked) throw new E('Chủ đề này đã bị khóa bình luận.');
  const id = uid(); run('INSERT INTO collab_answers(id,thread_id,author_id,body,created) VALUES(?,?,?,?,?)', id, t.id, u.id, str(d.body, 5000, 'câu trả lời'), now()); return { id };
});
def('qaVote', ANY, (u, d) => {
  if (!['thread', 'answer'].includes(d.target)) deny();
  const row = d.target === 'thread' ? qaThreadOf(d.id) : one('SELECT * FROM collab_answers WHERE id=?', d.id);
  if (!row) deny();
  if (d.target === 'thread') canQa(u, row); else canQa(u, qaThreadOf(row.thread_id));
  if (!run('DELETE FROM collab_votes WHERE user_id=? AND target=? AND target_id=?', u.id, d.target, d.id).changes)
    run('INSERT INTO collab_votes VALUES(?,?,?)', u.id, d.target, d.id);
  return { votes: one('SELECT count(*) n FROM collab_votes WHERE target=? AND target_id=?', d.target, d.id).n };
});
def('qaCorrect', T, (u, d) => {
  const a = one('SELECT * FROM collab_answers WHERE id=?', d.id); if (!a) deny(); const t = qaThreadOf(a.thread_id);
  if (!isClassTeacher(u, t.class_id)) deny();
  tx(() => { run('UPDATE collab_answers SET correct=0 WHERE thread_id=?', t.id); run('UPDATE collab_answers SET correct=1 WHERE id=?', a.id); });
});
def('qaReport', ANY, (u, d) => {
  if (!['thread', 'answer'].includes(d.target)) deny();
  const row = d.target === 'thread' ? qaThreadOf(d.id) : one('SELECT * FROM collab_answers WHERE id=?', d.id);
  if (!row) deny();
  if (d.target === 'thread') canQa(u, row); else canQa(u, qaThreadOf(row.thread_id));
  const reason = str(d.reason, 500, 'lý do báo cáo');
  run('INSERT INTO collab_reports(id,target,target_id,user_id,reason,created) VALUES(?,?,?,?,?,?)', uid(), d.target, d.id, u.id, reason, now());
  const t = d.target === 'thread' ? row : qaThreadOf(row.thread_id);
  const c = one('SELECT teacher_id FROM classes WHERE id=?', t.class_id); if (c) notify(c.teacher_id, 'pending', 'Nội dung bị báo cáo trong lớp', `Có nội dung trong mục Hỏi đáp bị báo cáo: ${reason}`, 'qarep:' + t.id);
});
def('qaReports', T, (u, d) => {
  qaVisible(u, d.class_id);
  return all(`SELECT r.*,x.name reporter FROM collab_reports r JOIN users x ON x.id=r.user_id WHERE r.status='open' AND r.target_id IN (SELECT id FROM collab_qa WHERE class_id=? UNION ALL SELECT id FROM collab_answers WHERE thread_id IN (SELECT id FROM collab_qa WHERE class_id=?)) ORDER BY r.created DESC`, d.class_id, d.class_id)
    .map(r => ({ ...r, title: r.target === 'thread' ? one('SELECT title FROM collab_qa WHERE id=?', r.target_id)?.title : one('SELECT body FROM collab_answers WHERE id=?', r.target_id)?.body?.slice(0, 120) }));
});
def('qaHide', T, (u, d) => {
  const table = d.target === 'thread' ? 'collab_qa' : d.target === 'answer' ? 'collab_answers' : null; if (!table) deny();
  const row = one(`SELECT * FROM ${table} WHERE id=?`, d.id); if (!row) deny();
  const t = d.target === 'thread' ? row : qaThreadOf(row.thread_id);
  if (!isClassTeacher(u, t.class_id)) deny();
  run(`UPDATE ${table} SET hidden=? WHERE id=?`, d.hidden ? 1 : 0, d.id);
});
def('qaLock', T, (u, d) => { const t = qaThreadOf(d.thread_id); if (!isClassTeacher(u, t.class_id)) deny(); run('UPDATE collab_qa SET locked=? WHERE id=?', d.locked ? 1 : 0, t.id); });
def('qaMute', T, (u, d) => {
  qaVisible(u, d.class_id);
  const x = one("SELECT * FROM users WHERE id=? AND role='student'", d.user_id); if (!x || !member(x, d.class_id)) deny();
  run(`INSERT INTO collab_mutes(id,class_id,user_id,reason,by_id,created) VALUES(?,?,?,?,?,?) ON CONFLICT(class_id,user_id) DO UPDATE SET reason=excluded.reason,by_id=excluded.by_id,created=excluded.created`, uid(), d.class_id, x.id, str(d.reason, 500, 'lý do tạm dừng'), u.id, now());
  log(u, 'tạm dừng quyền đăng', x.id);
});
def('qaUnmute', T, (u, d) => { qaVisible(u, d.class_id); run('DELETE FROM collab_mutes WHERE class_id=? AND user_id=?', d.class_id, d.user_id); });
def('qaMutes', T, (u, d) => { qaVisible(u, d.class_id); return all('SELECT m.*,x.name FROM collab_mutes m JOIN users x ON x.id=m.user_id WHERE m.class_id=? ORDER BY m.created DESC', d.class_id); });

/* ---------- Danh mục "Thi" — Đợt 1: Đợt thi, Lịch thi, Số báo danh (server/exam-ops.mjs) ---------- */
def('examTerms', T, u => listTerms(u));
def('saveExamTerm', T, (u, d) => saveTerm(u, d));
def('cloneExamTerm', T, (u, d) => cloneTerm(u, d));
def('deleteExamTerm', T, (u, d) => deleteTerm(u, d));
def('examTermStudents', T, (u, d) => termStudents(u, d));
def('toggleExamTermStudent', T, (u, d) => toggleTermStudent(u, d));
def('examTermSessions', T, (u, d) => listTermSessions(u, d));
def('saveExamTermSession', T, (u, d) => saveTermSession(u, d));
def('saveExamClassSessions', T, (u, d) => saveClassSessionsBatch(u, d));
def('deleteExamTermSession', T, (u, d) => deleteTermSession(u, d));
def('importExamTermSessions', T, (u, d) => importTermSessions(u, d));
def('exportExamTermSessions', T, (u, d) => exportTermSessionsXlsx(u, d.term_id));
def('previewExamSbd', T, (u, d) => previewSbd(u, d));
def('generateExamSbd', T, (u, d) => generateSbd(u, d));
def('importExamSbd', T, (u, d) => importSbd(u, d));
def('previewExamSbdV2', T, (u, d) => previewSbdV2(u, d));
def('applyExamSbdV2', T, (u, d) => applySbdV2(u, d));
def('examSbdVersions', T, (u, d) => listSbdVersions(u, d));
def('restoreExamSbdVersion', T, (u, d) => restoreSbdVersion(u, d));
def('toggleExamSbdPin', T, (u, d) => toggleSbdPin(u, d));
def('exportExamSbdXlsx', T, (u, d) => exportSbdXlsx(u, d));
def('examCatalogRooms', T, u => listCatalogRooms(u));
def('saveExamCatalogRoom', T, (u, d) => saveCatalogRoom(u, d));
def('deleteExamCatalogRoom', T, (u, d) => deleteCatalogRoom(u, d));
def('applyExamRoomTemplate', T, (u, d) => applyRoomTemplate(u, d));
def('examAuditRooms4x5x2', T, u => auditRooms4x5x2(u));
def('upgradeDraftRooms4x6x2', T, (u, d) => upgradeDraftRooms4x6x2(u, d));
def('examTermRooms', T, (u, d) => listTermRooms(u, d));
def('saveExamTermRoom', T, (u, d) => saveTermRoom(u, d));
def('deleteExamTermRoom', T, (u, d) => deleteTermRoom(u, d));
def('autoAssignExamRooms', T, (u, d) => autoAssignRooms(u, d));
def('moveExamStudentRoom', T, (u, d) => moveStudentRoom(u, d));
def('setExamSupportStudent', T, (u, d) => setSupportStudent(u, d));
def('setExamSeatingMode', T, (u, d) => setSeatingMode(u, d));
def('examSeating', T, (u, d) => getSeating(u, d));
def('autoArrangeExamSeats', T, (u, d) => autoArrangeSeats(u, d));
def('assignExamVariantsOnly', T, (u, d) => assignVariantsOnly(u, d));
def('restoreExamSeatingSnapshot', T, (u, d) => restoreSeatingSnapshot(u, d));
def('swapExamSeats', T, (u, d) => swapSeats(u, d));
def('toggleExamSeatLock', T, (u, d) => toggleSeatLock(u, d));
def('exportExamTermRooms', T, (u, d) => exportTermRoomsXlsx(u, d.term_id, { room_id: d.room_id, room_ids: d.room_ids, session_id: d.session_id }));
def('examSbdExportPrecheck', T, (u, d) => examSbdExportPrecheck(u, d || {}));
def('examSbdExportGenerate', T, (u, d) => examSbdExportGenerate(u, d || {}));
def('examPrePublishCheck', T, (u, d) => prePublishCheck(u, d));
def('publishExamTerm', T, (u, d) => publishExamTerm(u, d));
def('notifyExamTermChange', T, (u, d) => notifyTermChange(u, d));
def('myProctorRooms', T, u => myProctorRooms(u));
def('proctorRoomSeating', T, (u, d) => proctorRoomSeating(u, d));
def('markExamAttendance', T, (u, d) => markExamAttendance(u, d));
def('myExamSchedule', S, u => studentExamOverview(u));
def('examReadinessSummary', T, (u, d) => examReadinessSummary(u, d));
def('studentExamPreviewForTeacher', T, (u, d) => studentExamPreviewForTeacher(u, d));

/* ---------- Banner tin tức / sự kiện trên trang "Hôm nay" (sửa được thường xuyên) ---------- */
const DEFAULT_BANNER = {
  visible: true,
  file_id: null,
  image_url: '/banner-default.webp',
  title: 'Chúc mừng năm mới 2027 · EduMax',
  body: 'Chúc thầy cô và các em học sinh năm mới mạnh khỏe, học tập hiệu quả và đạt điểm cao trong mọi kỳ thi!',
  link: '',
  updated_at: 0,
  updated_by: '',
};
function readHomeBanner() {
  const raw = getSetting('home_banner');
  if (!raw) return { ...DEFAULT_BANNER };
  try {
    const o = JSON.parse(raw);
    return {
      visible: o.visible !== false,
      file_id: o.file_id || null,
      image_url: o.file_id ? `/file/${o.file_id}` : (o.image_url || DEFAULT_BANNER.image_url),
      title: String(o.title ?? '').slice(0, 140),
      body: String(o.body ?? '').slice(0, 500),
      link: String(o.link ?? '').slice(0, 300),
      updated_at: Number(o.updated_at) || 0,
      updated_by: String(o.updated_by || ''),
    };
  } catch { return { ...DEFAULT_BANNER }; }
}
def('homeBanner', ANY, () => readHomeBanner());
def('saveHomeBanner', T, (u, d) => {
  const cur = readHomeBanner();
  let fileId = cur.file_id;
  let imageUrl = cur.image_url;
  if (d.reset_image === true) {
    fileId = null;
    imageUrl = DEFAULT_BANNER.image_url;
  } else if (d.image_b64 && d.image_name) {
    const b64 = String(d.image_b64).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(b64, 'base64');
    const savedId = saveBuffer(u, 'img', String(d.image_name), buf);
    if (!savedId) throw new E('Ảnh không hợp lệ (chỉ nhận PNG, JPG, WebP, GIF tối đa 8 MB).');
    fileId = savedId;
    imageUrl = `/file/${savedId}`;
  }
  const link = String(d.link ?? '').trim().slice(0, 300);
  if (link && !/^(#\/|https?:\/\/)/i.test(link)) throw new E('Liên kết phải bắt đầu bằng #/ hoặc https://.');
  const next = {
    visible: d.visible !== false,
    file_id: fileId,
    image_url: imageUrl,
    title: String(d.title ?? '').trim().slice(0, 140),
    body: String(d.body ?? '').trim().slice(0, 500),
    link,
    updated_at: now(),
    updated_by: u.name || u.username || '',
  };
  setSetting('home_banner', JSON.stringify(next));
  log(u, 'cập nhật banner tin tức', next.title || (fileId ? 'ảnh mới' : 'mặc định'));
  return next;
});
def('usersImportPreview', T, (u, d) => usersImportPreview(u, d));
def('usersImportCommit', T, (u, d) => usersImportCommit(u, d));
def('userQuickUpdate', T, (u, d) => userQuickUpdate(u, d));

/* --- Phần 2: Hồ sơ của tôi & Phần 3: Cổng Phụ huynh theo dõi con bằng link --- */
import { getMyProfile, updateMyProfile, restoreStudentPrevName, syncStudentNameToExamTerms, getPublicUserProfile } from './profile-hub.mjs';
import { parentLinksList, parentLinkCreate, parentLinkAction, parentPreviewAsTeacher, parentTeacherMessages, parentTeacherReply, parentTeacherPrefs } from './parent-portal.mjs';
import { zaloShareInfo, zaloTemplatesList, zaloTemplateSave, shortLinkToggle, zaloExamScheduleInfo } from './short-links.mjs';
import { codeLabList, codeLabGetTeacher, codeLabSave, codeLabDelete, codeLabSubmissions, codeLabGrade, codeLabReturn, codeLabPublishScores, codeLabZipPreview, codeLabMyList, codeLabOpen, codeLabSaveDraft, codeLabSubmit, codeLabSimilarity } from './code-lab.mjs';
import { auditMetricsConsistency } from './metrics.mjs';
import { sseStats, setSseEnabled } from './sse.mjs';
def('sseStatus', 'a', () => sseStats());
def('sseToggle', 'a', (u, d) => setSseEnabled(!!d?.enabled));
def('metricsAudit', 'a', u => auditMetricsConsistency(u, {
  teacherTodayFn: x => API.teacherToday.fn(x, {}),
  usersQueryFn: (x, p) => API.usersQuery.fn(x, p),
  pendingGradingFn: x => pendingGrading(x).total,
  noticesFn: (x, p) => API.notices.fn(x, p),
}));
def('myProfile', ANY, u => getMyProfile(u));
def('updateMyProfile', ANY, (u, d) => updateMyProfile(u, d));
def('restoreStudentPrevName', T, (u, d) => restoreStudentPrevName(u, d));
def('syncStudentNameToExamTerms', T, (u, d) => syncStudentNameToExamTerms(u, d));
def('publicUserProfile', ANY, (u, d) => getPublicUserProfile(u, d));
def('parentLinksList', T, (u, d) => parentLinksList(u, d));
def('parentLinkCreate', T, (u, d) => parentLinkCreate(u, d));
def('parentLinkAction', T, (u, d) => parentLinkAction(u, d));
def('parentPreviewAsTeacher', T, (u, d) => parentPreviewAsTeacher(u, d));
def('parentTeacherMessages', T, u => parentTeacherMessages(u));
def('parentTeacherReply', T, (u, d) => parentTeacherReply(u, d));
def('parentTeacherPrefs', T, (u, d) => parentTeacherPrefs(u, d));
def('zaloShareInfo', T, (u, d, req) => zaloShareInfo(u, d, req?.headers?.host || ''));
def('zaloTemplatesList', T, u => zaloTemplatesList(u));
def('zaloTemplateSave', T, (u, d) => zaloTemplateSave(u, d));
def('shortLinkToggle', T, (u, d) => shortLinkToggle(u, d));
def('zaloExamScheduleInfo', T, (u, d, req) => zaloExamScheduleInfo(u, d, req?.headers?.host || ''));
def('codeLabList', T, (u, d) => codeLabList(u, d));
def('codeLabGetTeacher', T, (u, d) => codeLabGetTeacher(u, d));
def('codeLabSave', T, (u, d) => codeLabSave(u, d));
def('codeLabDelete', T, (u, d) => codeLabDelete(u, d));
def('codeLabSubmissions', T, (u, d) => codeLabSubmissions(u, d));
def('codeLabGrade', T, (u, d) => codeLabGrade(u, d));
def('codeLabReturn', T, (u, d) => codeLabReturn(u, d));
def('codeLabPublishScores', T, (u, d) => codeLabPublishScores(u, d));
def('codeLabZipPreview', T, (u, d) => codeLabZipPreview(u, d));
def('codeLabMyList', ANY, u => codeLabMyList(u));
def('codeLabOpen', ANY, (u, d) => codeLabOpen(u, d));
def('codeLabSaveDraft', ANY, (u, d) => codeLabSaveDraft(u, d));
def('codeLabSubmit', ANY, (u, d) => codeLabSubmit(u, d));
def('codeLabSimilarity', T, (u, d) => codeLabSimilarity(u, d));
