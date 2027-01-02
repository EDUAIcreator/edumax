// Phòng thực hành Code (Đợt 1 + Đợt 2 — server/code-lab.mjs):
// - Dùng chung hệ thống lớp (classes, members), sổ điểm (class_grade_cols, class_grades), thông báo (notify).
// - TUYỆT ĐỐI không chạy code của học sinh trên máy chủ.
// - Đáp án điền chỗ trống & lời giải CHỈ ở máy chủ, KHÔNG gửi xuống trình duyệt học sinh.
// - Xuất ZIP theo luồng (streaming), tính CRC32 chuẩn, không giữ toàn bộ tệp trong RAM, không tạo tệp tạm.
import { randomBytes } from 'node:crypto';
import { all, one, run, tx, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';
import { notify, notifyMembers } from './notify.mjs';
import { compareViName } from './exam-ops.mjs';

run(`CREATE TABLE IF NOT EXISTS code_labs(
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  questions_json TEXT NOT NULL DEFAULT '[]',
  is_bank INTEGER DEFAULT 0,
  allow_late INTEGER DEFAULT 1,
  max_submits INTEGER DEFAULT 3,
  allow_run INTEGER DEFAULT 1,
  allow_paste INTEGER DEFAULT 1,
  auto_submit INTEGER DEFAULT 0,
  reveal_mode TEXT DEFAULT 'after_publish',
  open_at INTEGER,
  close_at INTEGER,
  published INTEGER DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);
run(`CREATE TABLE IF NOT EXISTS code_lab_classes(
  lab_id TEXT NOT NULL REFERENCES code_labs(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY(lab_id, class_id)
)`);
run(`CREATE TABLE IF NOT EXISTS code_lab_drafts(
  lab_id TEXT NOT NULL REFERENCES code_labs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL DEFAULT '{}',
  paste_count INTEGER DEFAULT 0,
  version INTEGER DEFAULT 1,
  updated INTEGER NOT NULL,
  PRIMARY KEY(lab_id, user_id)
)`);
run(`CREATE TABLE IF NOT EXISTS code_lab_submissions(
  id TEXT PRIMARY KEY,
  lab_id TEXT NOT NULL REFERENCES code_labs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submit_no INTEGER NOT NULL DEFAULT 1,
  receipt_code TEXT NOT NULL,
  answers_json TEXT NOT NULL DEFAULT '{}',
  auto_fill_json TEXT DEFAULT '{}',
  score REAL,
  status TEXT NOT NULL DEFAULT 'submitted',
  is_late INTEGER DEFAULT 0,
  paste_count INTEGER DEFAULT 0,
  comments_json TEXT DEFAULT '{}',
  submitted_at INTEGER NOT NULL,
  graded_at INTEGER,
  graded_by TEXT,
  returned_at INTEGER
)`);
run(`CREATE INDEX IF NOT EXISTS i_clsub_lab ON code_lab_submissions(lab_id, user_id, submit_no DESC)`);

const MAX_FILE_BYTES = 200 * 1024;
const VALID_LANGS = ['python', 'sql', 'html'];
const VALID_MODES = ['blank', 'fill', 'debug'];

const J = (s, fb) => { try { return JSON.parse(s || ''); } catch { return fb; } };
const dtVn = ts => ts ? new Date(ts).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

export function safeAsciiName(s, maxLen = 40) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/\.\./g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen) || 'item';
}

function safeExcelCell(v) {
  const s = String(v ?? '');
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

function normalizeQuestion(q, idx) {
  const lang = VALID_LANGS.includes(q.lang) ? q.lang : 'python';
  const mode = VALID_MODES.includes(q.mode) ? q.mode : 'blank';
  const blanks = Array.isArray(q.blanks) ? q.blanks.slice(0, 30).map((b, bi) => ({
    id: String(b.id || `b${bi + 1}`),
    idx: bi + 1,
    answer_list: (Array.isArray(b.answer_list) ? b.answer_list : String(b.answers || '').split('|')).map(x => String(x || '')).filter(Boolean),
    points: Math.max(0, Number(b.points) || 0),
  })) : [];
  return {
    id: String(q.id || `q${idx + 1}`),
    no: idx + 1,
    title: String(q.title || `Câu ${idx + 1}`).trim().slice(0, 140),
    lang,
    mode,
    prompt: String(q.prompt || '').slice(0, 20000),
    starter_code: String(q.starter_code || '').slice(0, MAX_FILE_BYTES),
    template_code: String(q.template_code || '').slice(0, MAX_FILE_BYTES),
    blanks,
    sample_in: String(q.sample_in || '').slice(0, 20000),
    sample_out: String(q.sample_out || '').slice(0, 20000),
    points: Math.max(0, Math.min(100, Number(q.points) || 10)),
    hints: (Array.isArray(q.hints) ? q.hints : []).map(h => String(h || '').slice(0, 500)).filter(Boolean).slice(0, 5),
    sql_db: String(q.sql_db || 'library'),
    sql_custom_schema: String(q.sql_custom_schema || '').slice(0, 50000),
    solution: String(q.solution || '').slice(0, MAX_FILE_BYTES),
  };
}

/** Lọc sạch đáp án chỗ trống và lời giải trước khi gửi xuống trình duyệt học sinh (B3, F, G). */
export function sanitizeLabForStudent(lab, canRevealSolution = false) {
  const qs = J(lab.questions_json, []).map(q => ({
    id: q.id,
    no: q.no,
    title: q.title,
    lang: q.lang,
    mode: q.mode,
    prompt: q.prompt,
    starter_code: q.starter_code,
    template_code: q.template_code,
    // TUYỆT ĐỐI không gửi answer_list xuống máy học sinh!
    blanks: (q.blanks || []).map(b => ({ id: b.id, idx: b.idx, points: b.points })),
    sample_in: q.sample_in,
    sample_out: q.sample_out,
    points: q.points,
    hints: q.hints || [],
    sql_db: q.sql_db || 'library',
    sql_custom_schema: q.sql_custom_schema || '',
    ...(canRevealSolution ? { solution: q.solution || '' } : {}),
  }));
  return {
    id: lab.id,
    title: lab.title,
    description: lab.description || '',
    questions: qs,
    allow_late: !!lab.allow_late,
    max_submits: Number(lab.max_submits) || 3,
    allow_run: !!lab.allow_run,
    allow_paste: !!lab.allow_paste,
    auto_submit: !!lab.auto_submit,
    reveal_mode: lab.reveal_mode || 'after_publish',
    open_at: lab.open_at,
    close_at: lab.close_at,
    published: !!lab.published,
  };
}

function assertLabOwner(u, lab) {
  if (!lab) throw new E('Không tìm thấy bài thực hành.', 404);
  if (u.role !== 'admin' && lab.owner_id !== u.id) throw new E('Bạn không có quyền truy cập bài thực hành này.', 403);
}

function validateAnswersSize(answers) {
  if (!answers || typeof answers !== 'object') return {};
  const enc = new TextEncoder();
  for (const [k, v] of Object.entries(answers)) {
    const bytes = enc.encode(typeof v === 'string' ? v : JSON.stringify(v || {})).length;
    if (bytes > MAX_FILE_BYTES) throw new E(`Câu ${k} vượt quá giới hạn 200 KB.`, 400);
  }
  return answers;
}

/** So đáp án điền chỗ trống ở máy chủ (B3, D4): chấp nhận nhiều đáp án, bỏ khoảng trắng thừa, giữ thụt lề Python. */
function gradeFillBlanks(questions, answers) {
  const result = {};
  for (const q of questions) {
    if (q.mode !== 'fill' || !q.blanks?.length) continue;
    const stuBlanks = answers?.[q.id]?.blanks || {};
    const items = [];
    let earned = 0, total = 0;
    for (const b of q.blanks) {
      total += Number(b.points) || 0;
      const raw = String(stuBlanks[b.id] ?? '');
      const norm = q.lang === 'python' ? raw.replace(/[ \t]+$/gm, '').trim() : raw.trim().replace(/\s+/g, ' ');
      const ok = (b.answer_list || []).some(ans => {
        const aNorm = q.lang === 'python' ? String(ans).replace(/[ \t]+$/gm, '').trim() : String(ans).trim().replace(/\s+/g, ' ');
        return aNorm === norm && norm.length > 0;
      });
      if (ok) earned += Number(b.points) || 0;
      items.push({ id: b.id, idx: b.idx, ok, earned: ok ? (Number(b.points) || 0) : 0, points: Number(b.points) || 0 });
    }
    result[q.id] = { earned: Math.round(earned * 100) / 100, total: Math.round(total * 100) / 100, items };
  }
  return result;
}

/* ---------- API Giáo viên: Danh sách, Soạn & Giao, Xem bài nộp, Chấm, Trả lại, Công bố điểm ---------- */
export function codeLabList(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới truy cập mục này.', 403);
  const bankOnly = d.bank ? 1 : 0;
  const rows = u.role === 'admin'
    ? all('SELECT * FROM code_labs WHERE is_bank=? ORDER BY updated DESC', bankOnly)
    : all('SELECT * FROM code_labs WHERE owner_id=? AND is_bank=? ORDER BY updated DESC', u.id, bankOnly);

  return rows.map(l => {
    const classes = all('SELECT c.id, c.name FROM code_lab_classes lc JOIN classes c ON c.id=lc.class_id WHERE lc.lab_id=? ORDER BY c.name', l.id);
    const subCount = one('SELECT count(DISTINCT user_id) n FROM code_lab_submissions WHERE lab_id=?', l.id)?.n || 0;
    const qs = J(l.questions_json, []);
    return {
      id: l.id,
      title: l.title,
      description: l.description,
      question_count: qs.length,
      langs: [...new Set(qs.map(q => q.lang))],
      classes,
      submitted_students: subCount,
      open_at: l.open_at,
      close_at: l.close_at,
      published: !!l.published,
      is_bank: !!l.is_bank,
      updated: l.updated,
    };
  });
}

export function codeLabGetTeacher(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Không có quyền.', 403);
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.id || ''));
  assertLabOwner(u, lab);
  const class_ids = all('SELECT class_id FROM code_lab_classes WHERE lab_id=?', lab.id).map(r => r.class_id);
  return {
    ...lab,
    questions: J(lab.questions_json, []),
    class_ids,
    allow_late: !!lab.allow_late,
    allow_run: !!lab.allow_run,
    allow_paste: !!lab.allow_paste,
    auto_submit: !!lab.auto_submit,
    published: !!lab.published,
    is_bank: !!lab.is_bank,
  };
}

export function codeLabSave(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên mới tạo bài thực hành.', 403);
  const title = String(d.title || '').trim().slice(0, 180);
  if (title.length < 2) throw new E('Tên bài thực hành cần ít nhất 2 ký tự.', 400);
  const rawQs = Array.isArray(d.questions) ? d.questions.slice(0, 10) : [];
  if (!rawQs.length) throw new E('Bài thực hành cần ít nhất 1 câu (tối đa 10 câu).', 400);
  const questions = rawQs.map((q, i) => normalizeQuestion(q, i));

  const classIds = Array.isArray(d.class_ids) ? [...new Set(d.class_ids.map(String).filter(Boolean))] : [];
  const allowedClasses = u.role === 'admin'
    ? new Set(all('SELECT id FROM classes WHERE archived=0').map(c => c.id))
    : new Set(all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(c => c.id));
  for (const cid of classIds) {
    if (!allowedClasses.has(cid)) throw new E('Bạn chỉ có thể giao bài cho lớp mình phụ trách.', 403);
  }

  const t = now();
  const isNew = !d.id;
  let id = String(d.id || '');
  if (!isNew) {
    const ex = one('SELECT * FROM code_labs WHERE id=?', id);
    assertLabOwner(u, ex);
  } else {
    id = uid();
  }

  tx(() => {
    if (isNew) {
      run(`INSERT INTO code_labs(id,owner_id,title,description,questions_json,is_bank,allow_late,max_submits,allow_run,allow_paste,auto_submit,reveal_mode,open_at,close_at,published,created,updated)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
        id, u.id, title, String(d.description || '').slice(0, 2000), JSON.stringify(questions), d.is_bank ? 1 : 0,
        d.allow_late === false ? 0 : 1, Math.max(1, Math.min(20, Number(d.max_submits) || 3)),
        d.allow_run === false ? 0 : 1, d.allow_paste === false ? 0 : 1, d.auto_submit ? 1 : 0,
        String(d.reveal_mode || 'after_publish'), d.open_at ? Number(d.open_at) : null, d.close_at ? Number(d.close_at) : null, t, t);
    } else {
      run(`UPDATE code_labs SET title=?,description=?,questions_json=?,is_bank=?,allow_late=?,max_submits=?,allow_run=?,allow_paste=?,auto_submit=?,reveal_mode=?,open_at=?,close_at=?,updated=? WHERE id=?`,
        title, String(d.description || '').slice(0, 2000), JSON.stringify(questions), d.is_bank ? 1 : 0,
        d.allow_late === false ? 0 : 1, Math.max(1, Math.min(20, Number(d.max_submits) || 3)),
        d.allow_run === false ? 0 : 1, d.allow_paste === false ? 0 : 1, d.auto_submit ? 1 : 0,
        String(d.reveal_mode || 'after_publish'), d.open_at ? Number(d.open_at) : null, d.close_at ? Number(d.close_at) : null, t, id);
    }
    run('DELETE FROM code_lab_classes WHERE lab_id=?', id);
    for (const cid of classIds) run('INSERT OR IGNORE INTO code_lab_classes(lab_id,class_id) VALUES(?,?)', id, cid);
  });

  if (isNew && !d.is_bank && classIds.length) {
    for (const cid of classIds) {
      notifyMembers(cid, 'contest', `Bài thực hành mới: ${title}`, `${u.name} vừa giao bài thực hành trong Phòng code.`, `codelab:${id}`);
    }
  }
  log(u, isNew ? 'tạo bài thực hành code' : 'cập nhật bài thực hành code', `${title} (${classIds.length} lớp)`);
  return { ok: true, id };
}

export function codeLabDelete(u, d = {}) {
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.id || ''));
  assertLabOwner(u, lab);
  run('DELETE FROM code_labs WHERE id=?', lab.id);
  log(u, 'xóa bài thực hành code', lab.title);
  return { ok: true };
}

/* ---------- API Học sinh: Bài được giao, Mở bài (đã lọc đáp án), Tự lưu, Nộp bài ---------- */
function assertStudentCanAccessLab(u, lab) {
  if (!lab || lab.is_bank) throw new E('Không tìm thấy bài thực hành.', 404);
  if (u.role === 'admin' || lab.owner_id === u.id) return true;
  const ok = one(`SELECT 1 FROM code_lab_classes lc JOIN members m ON m.class_id=lc.class_id WHERE lc.lab_id=? AND m.user_id=? AND m.status='active'`, lab.id, u.id);
  if (!ok) throw new E('Bạn không thuộc lớp được giao bài thực hành này.', 403);
  return true;
}

export function codeLabMyList(u) {
  const labs = all(`
    SELECT DISTINCT l.* FROM code_labs l
    JOIN code_lab_classes lc ON lc.lab_id=l.id
    JOIN members m ON m.class_id=lc.class_id
    WHERE m.user_id=? AND m.status='active' AND l.is_bank=0
    ORDER BY COALESCE(l.close_at, 9999999999999) ASC, l.created DESC
  `, u.id);

  return labs.map(l => {
    const subs = all('SELECT id, submit_no, receipt_code, score, status, is_late, submitted_at FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC', l.id, u.id);
    const draft = one('SELECT updated FROM code_lab_drafts WHERE lab_id=? AND user_id=?', l.id, u.id);
    const latest = subs[0] || null;
    const qs = J(l.questions_json, []);
    return {
      id: l.id,
      title: l.title,
      question_count: qs.length,
      langs: [...new Set(qs.map(q => q.lang))],
      open_at: l.open_at,
      close_at: l.close_at,
      max_submits: l.max_submits,
      submit_count: subs.length,
      latest_status: latest ? latest.status : (draft ? 'draft' : 'not_opened'),
      latest_score: l.published && latest ? latest.score : null,
      latest_receipt: latest?.receipt_code || '',
      published: !!l.published,
    };
  });
}

export function codeLabOpen(u, d = {}) {
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.id || ''));
  assertStudentCanAccessLab(u, lab);
  const t = now();
  if (u.role === 'student' && lab.open_at && lab.open_at > t) {
    throw new E(`Bài thực hành này sẽ mở lúc ${dtVn(lab.open_at)}.`, 403);
  }
  const draft = one('SELECT answers_json, paste_count, version, updated FROM code_lab_drafts WHERE lab_id=? AND user_id=?', lab.id, u.id);
  const subs = all('SELECT id, submit_no, receipt_code, answers_json, score, status, is_late, comments_json, submitted_at, returned_at FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC', lab.id, u.id);
  const canReveal = !!lab.published && lab.reveal_mode !== 'never';
  return {
    lab: sanitizeLabForStudent(lab, canReveal),
    draft: draft ? { answers: J(draft.answers_json, {}), paste_count: draft.paste_count, version: draft.version, updated: draft.updated } : null,
    submissions: subs.map(s => ({
      id: s.id,
      submit_no: s.submit_no,
      receipt_code: s.receipt_code,
      answers: J(s.answers_json, {}),
      score: lab.published ? s.score : null,
      status: s.status,
      is_late: !!s.is_late,
      comments: lab.published ? J(s.comments_json, {}) : {},
      submitted_at: s.submitted_at,
      returned_at: s.returned_at,
    })),
  };
}

export function codeLabSaveDraft(u, d = {}) {
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.lab_id || ''));
  assertStudentCanAccessLab(u, lab);
  const answers = validateAnswersSize(d.answers || {});
  const cur = one('SELECT version, updated, answers_json FROM code_lab_drafts WHERE lab_id=? AND user_id=?', lab.id, u.id);
  // C3: Mở hai máy / hai tab cùng lúc -> báo xung đột 409 nếu không chọn ghi đè (force: true)
  if (cur && d.base_version && Number(d.base_version) < cur.version && !d.force) {
    throw new E('Bài làm đã được cập nhật từ thiết bị hoặc thẻ khác. Hãy chọn giữ bản hiện tại hay tải bản mới nhất.', 409, 'draft_conflict');
  }
  const nextVer = (cur?.version || 0) + 1;
  const pasteCount = Math.max(0, Number(d.paste_count) || 0);
  const t = now();
  run(`INSERT INTO code_lab_drafts(lab_id,user_id,answers_json,paste_count,version,updated) VALUES(?,?,?,?,?,?)
       ON CONFLICT(lab_id,user_id) DO UPDATE SET answers_json=excluded.answers_json, paste_count=excluded.paste_count, version=excluded.version, updated=excluded.updated`,
    lab.id, u.id, JSON.stringify(answers), pasteCount, nextVer, t);
  return { ok: true, version: nextVer, updated: t };
}

export function codeLabSubmit(u, d = {}) {
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.lab_id || ''));
  assertStudentCanAccessLab(u, lab);
  const t = now();
  if (lab.open_at && lab.open_at > t) throw new E('Chưa đến giờ mở bài.', 403);
  const isLate = !!(lab.close_at && t > lab.close_at);
  if (isLate && !lab.allow_late) throw new E('Bài thực hành đã hết hạn nộp.', 403);

  const prevCount = one('SELECT count(*) n FROM code_lab_submissions WHERE lab_id=? AND user_id=?', lab.id, u.id)?.n || 0;
  const latestSub = one('SELECT status FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC LIMIT 1', lab.id, u.id);
  const maxSub = Number(lab.max_submits) || 3;
  // Nếu giáo viên trả lại bài (status='returned') vẫn cho nộp lại dù đã chạm maxSub
  if (prevCount >= maxSub && latestSub?.status !== 'returned') {
    throw new E(`Bạn đã dùng hết ${maxSub} lần nộp cho bài này.`, 400);
  }

  const answers = validateAnswersSize(d.answers || {});
  const qs = J(lab.questions_json, []);
  const autoFill = gradeFillBlanks(qs, answers);
  const submitNo = prevCount + 1;
  const receiptCode = `CL-${randomBytes(3).toString('hex').toUpperCase()}`;
  const subId = uid();
  const pasteCount = Math.max(0, Number(d.paste_count) || 0);

  tx(() => {
    run(`INSERT INTO code_lab_submissions(id,lab_id,user_id,submit_no,receipt_code,answers_json,auto_fill_json,status,is_late,paste_count,submitted_at)
         VALUES(?,?,?,?,?,?,?,'submitted',?,?,?)`,
      subId, lab.id, u.id, submitNo, receiptCode, JSON.stringify(answers), JSON.stringify(autoFill), isLate ? 1 : 0, pasteCount, t);
    run(`INSERT INTO code_lab_drafts(lab_id,user_id,answers_json,paste_count,version,updated) VALUES(?,?,?,?,1,?)
         ON CONFLICT(lab_id,user_id) DO UPDATE SET answers_json=excluded.answers_json, paste_count=excluded.paste_count, version=code_lab_drafts.version+1, updated=excluded.updated`,
      lab.id, u.id, JSON.stringify(answers), pasteCount, t);
  });

  return { ok: true, id: subId, submit_no: submitNo, receipt_code: receiptCode, submitted_at: t, is_late: isLate };
}

/* ---------- D: Giáo viên xem bài nộp theo lớp, chấm điểm, nhận xét theo dòng, trả bài, công bố điểm ---------- */
export function codeLabSubmissions(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Không có quyền.', 403);
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.lab_id || ''));
  assertLabOwner(u, lab);
  const classes = all('SELECT c.id, c.name FROM code_lab_classes lc JOIN classes c ON c.id=lc.class_id WHERE lc.lab_id=? ORDER BY c.name', lab.id);
  const classId = String(d.class_id || classes[0]?.id || '');
  const students = classId
    ? all(`SELECT u.id, u.name, u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.status<>'deleted'`, classId)
    : [];
  students.sort((a, b) => compareViName(a.name, b.name));

  const qs = J(lab.questions_json, []);
  const rows = students.map((stu, idx) => {
    const subs = all('SELECT * FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC', lab.id, stu.id);
    const draft = one('SELECT answers_json, paste_count, updated FROM code_lab_drafts WHERE lab_id=? AND user_id=?', lab.id, stu.id);
    const latest = subs[0] || null;
    const status = latest
      ? (latest.status === 'returned' ? 'returned' : latest.is_late ? 'late' : 'submitted')
      : (draft ? 'draft' : 'not_opened');
    return {
      stt: idx + 1,
      user_id: stu.id,
      name: stu.name,
      username: stu.username,
      status,
      submit_count: subs.length,
      latest_sub_id: latest?.id || null,
      receipt_code: latest?.receipt_code || '',
      submitted_at: latest?.submitted_at || null,
      score: latest?.score ?? null,
      paste_count: latest?.paste_count ?? draft?.paste_count ?? 0,
      answers: latest ? J(latest.answers_json, {}) : (draft ? J(draft.answers_json, {}) : {}),
      auto_fill: latest ? J(latest.auto_fill_json, {}) : {},
      comments: latest ? J(latest.comments_json, {}) : {},
      history: subs.map(s => ({ id: s.id, submit_no: s.submit_no, receipt_code: s.receipt_code, submitted_at: s.submitted_at, is_late: !!s.is_late, score: s.score, status: s.status })),
    };
  });

  return {
    lab: { id: lab.id, title: lab.title, published: !!lab.published, close_at: lab.close_at, questions: qs },
    classes,
    class_id: classId,
    rows,
  };
}

export function codeLabGrade(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Không có quyền chấm bài.', 403);
  const sub = one('SELECT * FROM code_lab_submissions WHERE id=?', String(d.submission_id || ''));
  if (!sub) throw new E('Không tìm thấy bài nộp.', 404);
  const lab = one('SELECT * FROM code_labs WHERE id=?', sub.lab_id);
  assertLabOwner(u, lab);
  const score = d.score === '' || d.score === null || d.score === undefined ? null : Math.max(0, Math.min(100, Number(d.score)));
  const comments = d.comments && typeof d.comments === 'object' ? d.comments : J(sub.comments_json, {});
  run('UPDATE code_lab_submissions SET score=?, comments_json=?, graded_at=?, graded_by=? WHERE id=?',
    score, JSON.stringify(comments), now(), u.id, sub.id);
  return { ok: true, score };
}

export function codeLabReturn(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Không có quyền trả bài.', 403);
  const sub = one('SELECT * FROM code_lab_submissions WHERE id=?', String(d.submission_id || ''));
  if (!sub) throw new E('Không tìm thấy bài nộp.', 404);
  const lab = one('SELECT * FROM code_labs WHERE id=?', sub.lab_id);
  assertLabOwner(u, lab);
  run("UPDATE code_lab_submissions SET status='returned', returned_at=? WHERE id=?", now(), sub.id);
  notify(sub.user_id, 'contest', `Bài thực hành được trả lại để sửa: ${lab.title}`, String(d.note || 'Thầy/cô đã nhận xét và trả lại bài để em chỉnh sửa, nộp lại nhé.').slice(0, 300), `codelab-ret:${sub.id}`);
  return { ok: true };
}

/** D6: Công bố điểm và đồng bộ thẳng vào sổ điểm chung (class_grade_cols + class_grades), KHÔNG tạo sổ điểm thứ hai! */
export function codeLabPublishScores(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Không có quyền công bố điểm.', 403);
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.lab_id || ''));
  assertLabOwner(u, lab);
  const classes = all('SELECT class_id FROM code_lab_classes WHERE lab_id=?', lab.id).map(r => r.class_id);
  const t = now();
  const hasGradeCols = !!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='class_grade_cols'");
  let synced = 0;

  tx(() => {
    run('UPDATE code_labs SET published=1, updated=? WHERE id=?', t, lab.id);
    if (hasGradeCols) {
      for (const cid of classes) {
        const colId = `clab_${lab.id}_${cid}`.slice(0, 64);
        run(`INSERT OR IGNORE INTO class_grade_cols(id,class_id,title,weight,round_digits,pos,published,created) VALUES(?,?,?,1,1,99,1,?)`,
          colId, cid, `TH: ${lab.title}`.slice(0, 80), t);
        run('UPDATE class_grade_cols SET published=1 WHERE id=?', colId);
        const members = all("SELECT user_id FROM members WHERE class_id=? AND status='active'", cid);
        for (const m of members) {
          const latest = one('SELECT score FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC LIMIT 1', lab.id, m.user_id);
          if (latest && latest.score !== null && latest.score !== undefined) {
            run(`INSERT OR REPLACE INTO class_grade_cells(col_id,user_id,score,note,updated,updated_by) VALUES(?,?,?,?,?,?)`,
              colId, m.user_id, latest.score, 'Phòng code', t, u.id);
            synced++;
          }
        }
      }
    }
  });

  // Thông báo cho học sinh đã nộp
  const notifiedUsers = all('SELECT DISTINCT user_id FROM code_lab_submissions WHERE lab_id=?', lab.id);
  for (const r of notifiedUsers) {
    notify(r.user_id, 'score', `Bài thực hành ${lab.title} đã có điểm`, 'Thầy/cô đã công bố điểm và nhận xét bài thực hành của em.', `codelab-score:${lab.id}:${r.user_id}`);
  }
  log(u, 'công bố điểm bài thực hành code', `${lab.title} (${synced} điểm vào sổ điểm chung)`);
  return { ok: true, synced };
}

/* =========================================================================
 * MỤC E: TẢI HÀNG LOẠT BẰNG ZIP THEO LUỒNG (STREAMING CRC32 ZIP + XLSX + HTML)
 * ========================================================================= */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
export function crc32Buf(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Ghi từng tệp vào HTTP response theo chuẩn ZIP Stored (stream, không nạp cả ZIP vào RAM, không tệp tạm). */
function createZipStreamer(writeChunk) {
  const central = [];
  let offset = 0;
  const d = new Date();
  const dosTime = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

  return {
    addFile(entryName, data) {
      const cleanName = String(entryName).replace(/\\/g, '/').replace(/\.\.\//g, '').replace(/^\/+/, '');
      const nameBuf = Buffer.from(cleanName, 'utf8');
      const bodyBuf = Buffer.isBuffer(data) ? data : Buffer.from(String(data ?? ''), 'utf8');
      const crc = crc32Buf(bodyBuf);

      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      lh.writeUInt16LE(0x0800, 6); // UTF-8
      lh.writeUInt16LE(0, 8);      // Stored
      lh.writeUInt16LE(dosTime, 10);
      lh.writeUInt16LE(dosDate, 12);
      lh.writeUInt32LE(crc, 14);
      lh.writeUInt32LE(bodyBuf.length, 18);
      lh.writeUInt32LE(bodyBuf.length, 22);
      lh.writeUInt16LE(nameBuf.length, 26);
      lh.writeUInt16LE(0, 28);

      writeChunk(lh);
      writeChunk(nameBuf);
      if (bodyBuf.length) writeChunk(bodyBuf);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0x0800, 8);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt16LE(dosTime, 12);
      cd.writeUInt16LE(dosDate, 14);
      cd.writeUInt32LE(crc, 16);
      cd.writeUInt32LE(bodyBuf.length, 20);
      cd.writeUInt32LE(bodyBuf.length, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);

      offset += 30 + nameBuf.length + bodyBuf.length;
    },
    finish() {
      let cdSize = 0;
      for (const b of central) { writeChunk(b); cdSize += b.length; }
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(central.length / 2, 8);
      eocd.writeUInt16LE(central.length / 2, 10);
      eocd.writeUInt32LE(cdSize, 12);
      eocd.writeUInt32LE(offset, 16);
      writeChunk(eocd);
    },
  };
}

function buildSimpleXlsxBuffer(sheetName, headers, rows) {
  const escXml = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const colL = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
  const sName = String(sheetName || 'DanhSach').slice(0, 31);
  const xmlRows = [
    `<row r="1">${headers.map((h, i) => `<c r="${colL(i)}1" t="inlineStr"><is><t xml:space="preserve">${escXml(h)}</t></is></c>`).join('')}</row>`,
    ...rows.map((r, ri) => `<row r="${ri + 2}">${headers.map((_, i) => {
      const v = r[i];
      if (v === null || v === undefined || v === '') return `<c r="${colL(i)}${ri + 2}"/>`;
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${colL(i)}${ri + 2}"><v>${v}</v></c>`;
      return `<c r="${colL(i)}${ri + 2}" t="inlineStr"><is><t xml:space="preserve">${escXml(safeExcelCell(v))}</t></is></c>`;
    }).join('')}</row>`),
  ].join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows}</sheetData><printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape"/></worksheet>`;
  const chunks = [];
  const z = createZipStreamer(b => chunks.push(b));
  z.addFile('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  z.addFile('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  z.addFile('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escXml(sName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  z.addFile('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
  z.addFile('xl/worksheets/sheet1.xml', sheetXml);
  z.finish();
  return Buffer.concat(chunks);
}

function wrapHtmlForZip(htmlCode, hasCss, hasJs) {
  const raw = String(htmlCode || '');
  // Nếu học sinh đã viết đủ <!doctype html> hoặc <html> thì giữ nguyên code; nếu chỉ viết mảnh body thì bọc gọn để mở được ngay
  if (/<html[\s>]/i.test(raw)) return raw;
  const cssLink = hasCss ? '<link rel="stylesheet" href="style.css">\n' : '';
  const jsTag = hasJs ? '\n<script src="script.js"></script>' : '';
  return `<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<title>Bai thuc hanh</title>\n${cssLink}</head>\n<body>\n${raw}${jsTag}\n</body>\n</html>`;
}

function resolveZipScope(u, labId, opts = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên mới tải bài nộp ZIP.', 403);
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(labId || ''));
  assertLabOwner(u, lab);
  const allCls = all('SELECT c.id, c.name, c.teacher_id FROM code_lab_classes lc JOIN classes c ON c.id=lc.class_id WHERE lc.lab_id=? ORDER BY c.name', lab.id);
  const reqCls = opts.class_ids?.length ? new Set(opts.class_ids.map(String)) : null;
  const classes = allCls.filter(c => {
    if (reqCls && !reqCls.has(c.id)) return false;
    if (u.role !== 'admin' && c.teacher_id !== u.id) throw new E('Bạn chỉ có thể tải bài của lớp mình phụ trách.', 403);
    return true;
  });
  const langFilter = VALID_LANGS.includes(opts.lang) ? opts.lang : '';
  const qs = J(lab.questions_json, []).filter(q => !langFilter || q.lang === langFilter);
  return { lab, classes, qs, mode: opts.mode === 'all' ? 'all' : 'latest', includeDrafts: !!opts.drafts };
}

/** E2: Xem trước thống kê trước khi tải ZIP ("42 bài của 40 em, Python 40, SQL 2; 5 em chưa nộp"). */
export function codeLabZipPreview(u, d = {}) {
  const { lab, classes, qs, mode, includeDrafts } = resolveZipScope(u, d.lab_id, d);
  let totalFiles = 0, submittedStudents = 0, notSubmitted = 0;
  const byLang = { python: 0, sql: 0, html: 0 };

  for (const cl of classes) {
    const stus = all(`SELECT u.id FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.status<>'deleted'`, cl.id);
    for (const s of stus) {
      const subs = mode === 'all'
        ? all('SELECT answers_json FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no ASC', lab.id, s.id)
        : all('SELECT answers_json FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC LIMIT 1', lab.id, s.id);
      if (subs.length) {
        submittedStudents++;
        for (const sub of subs) {
          const ans = J(sub.answers_json, {});
          for (const q of qs) { if (ans[q.id]) { byLang[q.lang]++; totalFiles++; } }
        }
      } else {
        notSubmitted++;
        if (includeDrafts) {
          const dr = one('SELECT answers_json FROM code_lab_drafts WHERE lab_id=? AND user_id=?', lab.id, s.id);
          if (dr) {
            const ans = J(dr.answers_json, {});
            for (const q of qs) { if (ans[q.id]) { byLang[q.lang]++; totalFiles++; } }
          }
        }
      }
    }
  }
  const langParts = [];
  if (byLang.python) langParts.push(`Python ${byLang.python}`);
  if (byLang.sql) langParts.push(`SQL ${byLang.sql}`);
  if (byLang.html) langParts.push(`HTML/CSS/JS ${byLang.html}`);
  return {
    total_files: totalFiles,
    submitted_students: submittedStudents,
    not_submitted: notSubmitted,
    by_lang: byLang,
    summary: `${totalFiles} bài của ${submittedStudents} em${langParts.length ? ` (${langParts.join(', ')})` : ''}; ${notSubmitted} em chưa nộp.`,
  };
}

/** E3–E7: Ghi ZIP theo luồng trực tiếp ra HTTP response `res`. */
export function streamCodeLabZip(u, labId, opts, res) {
  const { lab, classes, qs, mode, includeDrafts } = resolveZipScope(u, labId, opts);
  const dayStr = new Date(now() + 7 * 36e5).toISOString().slice(0, 10);
  const clsPrefix = classes.length === 1 ? `${safeAsciiName(classes[0].name, 20)}_` : `${classes.length}-lop_`;
  const zipName = `${clsPrefix}${safeAsciiName(lab.title, 36)}_${dayStr}.zip`;

  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${zipName}"`,
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
  });

  const z = createZipStreamer(chunk => res.write(chunk));
  const multiClass = classes.length > 1;
  const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const promptHtml = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escHtml(lab.title)}</title><style>body{font-family:system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;line-height:1.6}section{border:1px solid #ddd;border-radius:10px;padding:16px;margin-bottom:16px}pre{background:#f5f7fa;padding:10px;border-radius:8px;overflow:auto}</style></head><body><h1>${escHtml(lab.title)}</h1><p>${escHtml(lab.description || '')}</p>${qs.map(q => `<section><h2>Câu ${q.no}: ${escHtml(q.title)} (${q.lang.toUpperCase()} · ${q.points} điểm)</h2><div style="white-space:pre-wrap">${escHtml(q.prompt)}</div>${q.sample_in ? `<h4>Dữ liệu vào mẫu</h4><pre>${escHtml(q.sample_in)}</pre>` : ''}${q.sample_out ? `<h4>Kết quả mẫu</h4><pre>${escHtml(q.sample_out)}</pre>` : ''}</section>`).join('')}</body></html>`;

  const excelHeaders = ['STT', 'Họ tên', 'Tên đăng nhập', 'Lớp', ...qs.map(q => `Câu ${q.no}`), 'Giờ nộp', 'Trạng thái', 'Số lần nộp', 'Điểm'];
  const allExcelRows = [];

  for (const cl of classes) {
    const classDir = multiClass ? `${safeAsciiName(cl.name, 24)}/` : '';
    const stus = all(`SELECT u.id, u.name, u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.status<>'deleted'`, cl.id);
    stus.sort((a, b) => compareViName(a.name, b.name));

    stus.forEach((stu, idx) => {
      const sttStr = String(idx + 1).padStart(2, '0');
      const stuFolder = `${sttStr}_${safeAsciiName(stu.name, 26)}_${safeAsciiName(stu.username, 20)}`;
      const subs = mode === 'all'
        ? all('SELECT * FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no ASC', lab.id, stu.id)
        : all('SELECT * FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC LIMIT 1', lab.id, stu.id);
      const totalSubCount = one('SELECT count(*) n FROM code_lab_submissions WHERE lab_id=? AND user_id=?', lab.id, stu.id)?.n || 0;

      const writeAnsFiles = (ansObj, subSuffix = '') => {
        for (const q of qs) {
          const val = ansObj?.[q.id];
          if (!val) continue;
          if (q.lang === 'python') {
            const code = typeof val === 'string' ? val : String(val.code || val.py || '');
            z.addFile(`${classDir}Python/${stuFolder}/Cau${q.no}${subSuffix}.py`, code);
          } else if (q.lang === 'sql') {
            const code = typeof val === 'string' ? val : String(val.code || val.sql || '');
            z.addFile(`${classDir}SQL/${stuFolder}/Cau${q.no}${subSuffix}.sql`, code);
          } else if (q.lang === 'html') {
            const hCode = typeof val === 'string' ? val : String(val.html || val.code || '');
            const cCode = typeof val === 'object' ? String(val.css || '') : '';
            const jCode = typeof val === 'object' ? String(val.js || '') : '';
            const base = `${classDir}HTML-CSS-JS/${stuFolder}/Cau${q.no}${subSuffix}`;
            z.addFile(`${base}/index.html`, wrapHtmlForZip(hCode, !!cCode, !!jCode));
            if (cCode) z.addFile(`${base}/style.css`, cCode);
            if (jCode) z.addFile(`${base}/script.js`, jCode);
          }
        }
      };

      if (subs.length) {
        const latest = subs[subs.length - 1];
        const latestAns = J(latest.answers_json, {});
        for (const sub of subs) {
          const suf = mode === 'all' && subs.length > 1 ? `_lan${sub.submit_no}` : '';
          writeAnsFiles(J(sub.answers_json, {}), suf);
        }
        allExcelRows.push([
          idx + 1, stu.name, stu.username, cl.name,
          ...qs.map(q => latestAns[q.id] ? 'Đã làm' : ''),
          dtVn(latest.submitted_at),
          latest.is_late ? 'Nộp muộn' : 'Đúng hạn',
          totalSubCount,
          latest.score ?? '',
        ]);
      } else {
        const dr = includeDrafts ? one('SELECT answers_json FROM code_lab_drafts WHERE lab_id=? AND user_id=?', lab.id, stu.id) : null;
        if (dr) writeAnsFiles(J(dr.answers_json, {}), '_nhap');
        allExcelRows.push([
          idx + 1, stu.name, stu.username, cl.name,
          ...qs.map(() => ''),
          '',
          dr ? 'Chưa nộp (có bản nháp)' : 'Chưa nộp',
          0,
          '',
        ]);
      }
    });
  }

  z.addFile('Danh-sach-nop-bai.xlsx', buildSimpleXlsxBuffer('Danh-sach-nop-bai', excelHeaders, allExcelRows));
  z.addFile('De-bai.html', promptHtml);
  z.finish();
  res.end();

  log(u, 'tải bài nộp code (ZIP)', `${lab.title} (${classes.map(c => c.name).join(', ')})`);
}


/* ---------- Đợt 3 (Mục D5): Gợi ý bài giống nhau trong lớp (chỉ giáo viên thấy, ghi "Cần xem lại") ---------- */
function normCodeForSim(src) {
  return String(src || '')
    .replace(/#[^\n]*/g, '')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
function codeShingles(s, k = 5) {
  const set = new Set();
  for (let i = 0; i <= s.length - k; i++) set.add(s.slice(i, i + k));
  return set;
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function codeLabSimilarity(u, d = {}) {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên mới xem gợi ý so sánh bài.', 403);
  const lab = one('SELECT * FROM code_labs WHERE id=?', String(d.lab_id || ''));
  assertLabOwner(u, lab);
  const classId = String(d.class_id || '');
  const qs = J(lab.questions_json, []);
  const stus = classId
    ? all(`SELECT u.id, u.name, u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' AND u.status<>'deleted'`, classId)
    : all(`SELECT DISTINCT u.id, u.name, u.username FROM code_lab_submissions s JOIN users u ON u.id=s.user_id WHERE s.lab_id=?`, lab.id);

  const latestByUser = [];
  for (const s of stus) {
    const sub = one('SELECT answers_json FROM code_lab_submissions WHERE lab_id=? AND user_id=? ORDER BY submit_no DESC LIMIT 1', lab.id, s.id);
    if (sub) latestByUser.push({ ...s, ans: J(sub.answers_json, {}) });
  }

  const hints = [];
  for (const q of qs) {
    if (q.mode === 'fill') continue; // Không so sánh điền chỗ trống (đáp án vốn giống nhau)
    const docs = latestByUser.map(s => {
      const v = s.ans?.[q.id];
      const raw = typeof v === 'string' ? v : (q.lang === 'html' ? `${v?.html || ''}\n${v?.css || ''}\n${v?.js || ''}` : (v?.code || ''));
      const norm = normCodeForSim(raw);
      return { ...s, norm, sh: norm.length >= 40 ? codeShingles(norm) : null };
    }).filter(x => x.sh);

    for (let i = 0; i < docs.length; i++) {
      for (let j = i + 1; j < docs.length; j++) {
        const sim = jaccard(docs[i].sh, docs[j].sh);
        if (sim >= 0.85) {
          hints.push({
            question_no: q.no,
            question_title: q.title,
            student_a: { id: docs[i].id, name: docs[i].name, username: docs[i].username },
            student_b: { id: docs[j].id, name: docs[j].name, username: docs[j].username },
            similarity: Math.round(sim * 100),
            label: 'Cần xem lại',
          });
        }
      }
    }
  }
  hints.sort((a, b) => b.similarity - a.similarity);
  return { note: 'Đây chỉ là gợi ý để thầy/cô xem lại, hệ thống không kết luận chép bài hay tự trừ điểm.', pairs: hints.slice(0, 60) };
}
