// Cập nhật thời gian thực bằng Server-Sent Events (node:http thuần, Mục C1–C9):
// - Sự kiện CHỈ chứa { id, type, target_id, class_id, ts } — KHÔNG chứa điểm, tên, đáp án hay dữ liệu nhạy cảm.
// - Kiểm quyền chặt theo lớp/vai trò/user_id: học sinh KHÔNG bao giờ nhận sự kiện của lớp khác.
// - Giới hạn tối đa 6 kết nối / người dùng; nhịp giữ kết nối 25 giây; header X-Accel-Buffering: no.
// - Có công tắc bật/tắt SSE toàn hệ thống (sseEnabled / setSseEnabled) để quay ngay về hỏi định kỳ 15–30 giây nếu cần.
import { all, one, run } from './db.mjs';

const MAX_CONN_PER_USER = 6;
const RING_MAX = 500;
const HEARTBEAT_MS = 25_000;

let seq = 0;
const clients = new Map(); // user_id -> Set<{ res, user_id, role, classIds: Set<string>, connectedAt }>
const ring = []; // [{ id, type, target_id, class_id, user_ids, roles, ts }]

// Công tắc quay về chế độ cũ (mặc định bật trừ khi SSE_DISABLED=1 hoặc admin tắt trong DB)
export function sseEnabled() {
  if (process.env.SSE_DISABLED === '1') return false;
  try {
    const r = one("SELECT value FROM music_settings WHERE key='sse_enabled'");
    if (r) return r.value !== '0';
  } catch { }
  return true;
}

export function setSseEnabled(enabled) {
  run("INSERT INTO music_settings(key,value) VALUES('sse_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", enabled ? '1' : '0');
  if (!enabled) {
    // Ngắt nhẹ các kết nối SSE hiện tại để client tự chuyển sang chế độ hỏi định kỳ
    for (const set of clients.values()) {
      for (const c of set) { try { c.res.end(); } catch { } }
    }
    clients.clear();
  }
  return { enabled: sseEnabled() };
}

function loadUserClassIds(u) {
  if (u.role === 'admin') return null; // admin thấy toàn bộ
  if (u.role === 'teacher') {
    return new Set(all('SELECT id FROM classes WHERE teacher_id=? AND archived=0', u.id).map(x => String(x.id)));
  }
  return new Set(all("SELECT class_id FROM members WHERE user_id=? AND status='active'", u.id).map(x => String(x.class_id)));
}

function canReceive(client, ev) {
  if (ev.user_ids && ev.user_ids.size > 0) {
    return ev.user_ids.has(client.user_id);
  }
  if (ev.roles && ev.roles.size > 0 && !ev.roles.has(client.role)) {
    return false;
  }
  if (ev.class_id) {
    if (client.role === 'admin') return true;
    return client.classIds ? client.classIds.has(String(ev.class_id)) : false;
  }
  return true;
}

function writeSse(res, id, payload) {
  try {
    res.write(`id: ${id}\nevent: update\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export function handleSseRequest(req, res, u, url) {
  if (!sseEnabled()) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'SSE tạm tắt', fallback: true }));
    return;
  }
  if (!u || u.status !== 'active' || u.must_change) {
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'Vui lòng đăng nhập.' }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  let set = clients.get(u.id);
  if (!set) { set = new Set(); clients.set(u.id, set); }
  // Giới hạn kết nối mỗi người: nếu vượt mức, đóng kết nối cũ nhất
  while (set.size >= MAX_CONN_PER_USER) {
    const oldest = set.values().next().value;
    set.delete(oldest);
    try { oldest.res.end(); } catch { }
  }

  const client = {
    res,
    user_id: u.id,
    role: u.role,
    classIds: loadUserClassIds(u),
    connectedAt: Date.now(),
  };
  set.add(client);

  // Chào kết nối + gửi bù các sự kiện đã lỡ theo Last-Event-ID
  res.write(`retry: 3000\n: connected seq=${seq}\n\n`);
  const lastId = Number(req.headers['last-event-id'] || url?.searchParams?.get('since') || 0);
  if (Number.isFinite(lastId) && lastId > 0 && lastId < seq) {
    for (const ev of ring) {
      if (ev.id > lastId && canReceive(client, ev)) {
        writeSse(res, ev.id, { id: ev.id, type: ev.type, target_id: ev.target_id, class_id: ev.class_id, ts: ev.ts });
      }
    }
  }

  const cleanup = () => {
    set.delete(client);
    if (set.size === 0) clients.delete(u.id);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
}

/** Phát sự kiện chỉ chứa loại + mã đối tượng (KHÔNG chứa tên, điểm, đáp án). */
export function publishEvent(type, opts = {}) {
  const id = ++seq;
  const ts = Date.now();
  const ev = {
    id,
    type: String(type || 'sync'),
    target_id: opts.target_id ? String(opts.target_id) : '',
    class_id: opts.class_id ? String(opts.class_id) : '',
    user_ids: Array.isArray(opts.user_ids) && opts.user_ids.length ? new Set(opts.user_ids.map(String)) : null,
    roles: Array.isArray(opts.roles) && opts.roles.length ? new Set(opts.roles.map(String)) : null,
    ts,
  };
  ring.push(ev);
  if (ring.length > RING_MAX) ring.shift();

  const wire = { id: ev.id, type: ev.type, target_id: ev.target_id, class_id: ev.class_id, ts: ev.ts };
  for (const [uid, set] of clients) {
    for (const c of set) {
      if (!canReceive(c, ev)) continue;
      if (!writeSse(c.res, id, wire)) {
        set.delete(c);
        if (set.size === 0) clients.delete(uid);
      }
    }
  }
  return id;
}

/** Tự động ánh xạ các API ghi dữ liệu sang sự kiện SSE đúng phạm vi & quyền xem. */
export function emitForApiAction(actionName, u, reqBody = {}, result = {}) {
  if (!actionName || !u) return;
  try {
    switch (actionName) {
      case 'createContest':
      case 'updateContest':
      case 'closeContest':
      case 'saveEssay':
        for (const cid of (Array.isArray(reqBody.class_ids) ? reqBody.class_ids : [reqBody.class_id].filter(Boolean))) {
          publishEvent('assignment', { target_id: result?.id || reqBody.id || '', class_id: cid });
        }
        break;
      case 'submit':
      case 'submitEssay':
        publishEvent('submission', { target_id: reqBody.id || result?.id || '', roles: ['teacher', 'admin'] });
        break;
      case 'gradeEssay':
      case 'gradeEssaySub':
      case 'approveGrade':
      case 'publishGrades':
      case 'publishEssay':
        publishEvent('score', { target_id: reqBody.id || reqBody.essay_id || '', class_id: reqBody.class_id || '' });
        break;
      case 'saveExamTerm':
      case 'publishExamTerm':
      case 'saveExamTermSession':
      case 'saveExamClassSessions':
      case 'deleteExamTermSession':
        publishEvent('exam_schedule', { target_id: reqBody.term_id || result?.id || '' });
        break;
      case 'applyExamSbdV2':
      case 'restoreExamSbdVersion':
        publishEvent('sbd', { target_id: reqBody.term_id || '' });
        break;
      case 'autoArrangeExamSeats':
      case 'assignExamVariantsOnly':
      case 'swapExamSeats':
      case 'restoreExamSeatingSnapshot':
        publishEvent('seating', { target_id: reqBody.term_id || '' });
        break;
      case 'markExamAttendance':
        publishEvent('attendance', { target_id: reqBody.term_id || '', roles: ['teacher', 'admin'] });
        break;
      case 'setUserStatus':
      case 'createUser':
      case 'usersBulkAction':
      case 'setUserRole':
      case 'approveMember':
        publishEvent('user', { target_id: reqBody.id || '', roles: ['teacher', 'admin'] });
        break;
      case 'saveClass':
      case 'archiveClass':
        publishEvent('class', { target_id: result?.id || reqBody.id || '', class_id: result?.id || reqBody.id || '' });
        break;
      case 'sendNoticeCampaign':
      case 'markNotices':
        publishEvent('notice', { target_id: result?.id || '', class_id: reqBody.class_id || '' });
        break;
      case 'codeLabSave':
      case 'codeLabSubmit':
      case 'codeLabGrade':
      case 'codeLabPublishScores':
        publishEvent('code_lab', { target_id: reqBody.lab_id || result?.id || '', class_id: reqBody.class_id || '' });
        break;
      case 'grantExtraTime':
      case 'teacherExamAction':
        if (reqBody.user_id) {
          publishEvent('exam_extend', { target_id: reqBody.attempt_id || reqBody.contest_id || '', user_ids: [reqBody.user_id] });
        }
        break;
      default:
        break;
    }
  } catch { }
}

export function sseStats() {
  let totalConns = 0;
  for (const s of clients.values()) totalConns += s.size;
  return { enabled: sseEnabled(), users: clients.size, connections: totalConns, seq };
}

// Nhịp giữ kết nối mỗi 25 giây để tránh proxy ngắt kết nối nhàn rỗi
setInterval(() => {
  if (!clients.size) return;
  const ping = `: ping ${Date.now()}\n\n`;
  for (const [uid, set] of clients) {
    for (const c of set) {
      try { c.res.write(ping); } catch {
        set.delete(c);
        if (set.size === 0) clients.delete(uid);
      }
    }
  }
}, HEARTBEAT_MS).unref();
