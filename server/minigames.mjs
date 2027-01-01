// 4 Minigame (2–3 phút) — Đợt 3 (server/minigames.mjs):
// 1. memory   — Lật thẻ tìm cặp
// 2. crossword — Ô chữ hàng ngang & từ khóa
// 3. picword  — Đuổi hình bắt chữ (ảnh giáo viên tải lên)
// 4. tetquiz  — Đố vui Tết (4 lựa chọn + giải thích)
// Kiểm quyền lớp trên máy chủ; ẩn khi học sinh đang làm bài thi (doingNow);
// không gửi đáp án xuống client trước khi kiểm tra; có 4 bộ mẫu chọn sẵn.
import { all, one, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { doingNow } from './activity.mjs';
import { saveBuffer } from './files.mjs';

const J = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/\s+/g, ' ').toLowerCase().trim();

/* ---------- Khởi tạo bảng (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS today_minigames(
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN('memory','crossword','picword','tetquiz')),
  title TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'class' CHECK(scope IN('school','class')),
  class_ids_json TEXT NOT NULL DEFAULT '[]',
  content_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','closed')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS today_minigame_plays(
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES today_minigames(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
)`);
run(`CREATE INDEX IF NOT EXISTS i_mgp_game ON today_minigame_plays(game_id, score DESC, duration_sec ASC)`);

/* ---------- 4 Bộ nội dung mẫu có sẵn (sạch, chuẩn, chơi 2–3 phút) ---------- */
export const PRESETS = {
  memory: {
    title: 'Lật thẻ tìm cặp: Từ khóa mùa xuân & học tập',
    pairs: [
      ['Hoa đào', 'Sắc xuân miền Bắc'],
      ['Hoa mai', 'Sắc xuân miền Nam'],
      ['Bánh chưng', 'Hình vuông tượng trưng Đất'],
      ['Bánh dày', 'Hình tròn tượng trưng Trời'],
      ['H₂O', 'Công thức của nước'],
      ['π ≈ 3,14', 'Tỉ số chu vi và đường kính'],
    ],
  },
  crossword: {
    title: 'Ô chữ: Chào Xuân Đinh Mùi 2027',
    keyword: 'XUAN',
    rows: [
      { clue: 'Mùa đầu tiên trong năm, cây cối đâm chồi nảy lộc (4 chữ)', answer: 'XUAN' },
      { clue: 'Loại bánh hình vuông truyền thống ngày Tết (9 chữ)', answer: 'BANHCHUNG' },
      { clue: 'Bao đỏ mừng tuổi đầu năm (4 chữ)', answer: 'LIXI' },
      { clue: 'Ngày mùng 1 tháng Giêng Âm lịch gọi là gì? (3 chữ)', answer: 'TET' },
    ],
  },
  picword: {
    title: 'Đuổi hình bắt chữ (Bộ mẫu chữ & biểu tượng)',
    items: [
      { image_url: '', emoji: '🌸🧧', hint: '2 từ (7 chữ cái): Hoạt động hái lộc đầu năm', answer: 'hai loc' },
      { image_url: '', emoji: '🐬🎓', hint: '1 từ (6 chữ cái): Tên nền tảng học tập của chúng ta', answer: 'edumax' },
      { image_url: '', emoji: '🏮🎆', hint: '2 từ (8 chữ cái): Thời khắc chuyển giao năm cũ sang năm mới', answer: 'giao thua' },
    ],
  },
  tetquiz: {
    title: 'Đố vui Tết Đinh Mùi 2027 (5 câu nhanh)',
    questions: [
      { q: 'Năm 2027 theo lịch Âm là năm con gì?', options: ['Bính Ngọ', 'Đinh Mùi', 'Mậu Thân', 'Ất Tỵ'], answer: 1, explain: 'Năm 2027 là năm Đinh Mùi (con Dê).' },
      { q: 'Theo truyền thuyết Lang Liêu, bánh chưng hình vuông tượng trưng cho điều gì?', options: ['Trời', 'Đất', 'Biển cả', 'Mặt trời'], answer: 1, explain: 'Bánh chưng hình vuông tượng trưng cho Đất, bánh dày hình tròn tượng trưng cho Trời.' },
      { q: 'Mâm ngũ quả miền Bắc truyền thống thường có bao nhiêu loại quả?', options: ['3 loại', '5 loại', '7 loại', '9 loại'], answer: 1, explain: '"Ngũ" nghĩa là 5, tượng trưng cho Ngũ hành.' },
      { q: 'Tục "xông đất" diễn ra vào thời điểm nào?', options: ['Chiều 30 Tết', 'Sau giao thừa mùng 1', 'Ngày mùng 3', 'Rằm tháng Giêng'], answer: 1, explain: 'Người đầu tiên bước vào nhà sau giao thừa mùng 1 gọi là người xông đất.' },
      { q: 'Câu đối đỏ ngày Tết thường viết bằng mực gì trên giấy đỏ?', options: ['Mực đen hoặc nhũ vàng', 'Mực xanh', 'Bút chì', 'Phấn trắng'], answer: 0, explain: 'Câu đối viết bằng mực tàu đen hoặc mực nhũ vàng trên nền giấy đỏ.' },
    ],
  },
};

function studentClassIds(userId) {
  return new Set(all("SELECT class_id FROM members WHERE user_id=? AND status='active'", userId).map(r => r.class_id));
}
function teacherClassIds(userId) {
  return new Set(all('SELECT id FROM classes WHERE teacher_id=?', userId).map(r => r.id));
}
function canStudentAccess(userId, g) {
  if (g.scope === 'school') return true;
  const cids = J(g.class_ids_json) || [];
  const mine = studentClassIds(userId);
  return cids.some(id => mine.has(id));
}

function savePicB64(u, b64, name) {
  if (!b64) return '';
  const m = String(b64).match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/i);
  if (!m) throw new E('Ảnh phải là PNG, JPG, WEBP hoặc GIF.');
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[m[1].toLowerCase()] || '.png';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1048576) throw new E('Ảnh tối đa 5 MB.');
  const fname = (name && /\.(png|jpe?g|webp|gif)$/i.test(name)) ? name : ('picword' + ext);
  const id = saveBuffer(u, 'img', fname, buf);
  if (!id) throw new E('Ảnh không hợp lệ hoặc bị hỏng.');
  return '/file/' + id;
}

/* ---------- Ẩn đáp án trước khi gửi xuống máy học sinh ---------- */
function sanitizeForPlayer(kind, content) {
  if (kind === 'memory') {
    const pairs = (content.pairs || []).map((p, i) => [String(p[0] || ''), String(p[1] || ''), i]);
    return { pair_count: pairs.length, pairs };
  }
  if (kind === 'crossword') {
    return {
      keyword_len: String(content.keyword || '').length,
      rows: (content.rows || []).map((r, i) => ({
        idx: i,
        clue: r.clue,
        len: String(r.answer || '').replace(/\s+/g, '').length,
      })),
    };
  }
  if (kind === 'picword') {
    return {
      items: (content.items || []).map((it, i) => ({
        idx: i,
        image_url: it.image_url || '',
        emoji: it.emoji || '',
        hint: it.hint || '',
        len: String(it.answer || '').replace(/\s+/g, '').length,
      })),
    };
  }
  if (kind === 'tetquiz') {
    return {
      questions: (content.questions || []).map((q, i) => ({
        idx: i,
        q: q.q,
        options: q.options || [],
      })),
    };
  }
  return {};
}

/* =========================================================================
 * 1. API QUẢN LÝ & CHƠI 4 MINIGAME
 * ========================================================================= */
export function minigamePresets() {
  return PRESETS;
}

export function minigameCreate(u, d = {}) {
  const t = now();
  const kind = String(d.kind || '');
  if (!['memory', 'crossword', 'picword', 'tetquiz'].includes(kind)) throw new E('Loại minigame không hợp lệ.');
  const title = String(d.title || '').trim().slice(0, 160) || PRESETS[kind].title;
  const scope = d.scope === 'school' ? 'school' : 'class';
  if (scope === 'school' && u.role !== 'admin') throw new E('Chỉ quản trị viên mới được mở minigame toàn trường.', 403);
  let classIds = [];
  if (scope === 'class') {
    classIds = (Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(Boolean);
    if (!classIds.length) throw new E('Chọn ít nhất 1 lớp tham gia minigame.');
    if (u.role === 'teacher') {
      const own = teacherClassIds(u.id);
      if (classIds.some(id => !own.has(id))) throw new E('Chỉ được tạo minigame cho lớp mình dạy.', 403);
    }
  }

  // Nếu giáo viên chọn bộ mẫu có sẵn thì nạp PRESETS[kind]
  let content = d.use_preset ? structuredClone(PRESETS[kind]) : (d.content || {});
  if (kind === 'memory') {
    const pairs = (Array.isArray(content.pairs) ? content.pairs : [])
      .map(p => [String(p?.[0] || '').trim(), String(p?.[1] || '').trim()]).filter(p => p[0] && p[1]);
    if (pairs.length < 3) throw new E('Lật thẻ cần ít nhất 3 cặp.');
    content = { pairs: pairs.slice(0, 12) };
  } else if (kind === 'crossword') {
    const rows = (Array.isArray(content.rows) ? content.rows : [])
      .map(r => ({ clue: String(r?.clue || '').trim(), answer: String(r?.answer || '').trim().toUpperCase() }))
      .filter(r => r.clue && r.answer);
    if (rows.length < 2) throw new E('Ô chữ cần ít nhất 2 hàng ngang.');
    content = { keyword: String(content.keyword || '').trim().toUpperCase(), rows: rows.slice(0, 12) };
  } else if (kind === 'picword') {
    const items = [];
    for (const it of (Array.isArray(content.items) ? content.items : [])) {
      const ans = String(it?.answer || '').trim();
      if (!ans) continue;
      const imgUrl = it.image_b64 ? savePicB64(u, it.image_b64, it.image_name) : String(it.image_url || '');
      items.push({ image_url: imgUrl, emoji: String(it.emoji || ''), hint: String(it.hint || '').trim(), answer: ans });
    }
    if (!items.length) throw new E('Đuổi hình bắt chữ cần ít nhất 1 câu có đáp án.');
    content = { items: items.slice(0, 12) };
  } else if (kind === 'tetquiz') {
    const qs = (Array.isArray(content.questions) ? content.questions : [])
      .map(q => ({
        q: String(q?.q || '').trim(),
        options: (Array.isArray(q?.options) ? q.options : []).map(x => String(x || '').trim()).filter(Boolean),
        answer: Number(q?.answer) || 0,
        explain: String(q?.explain || '').trim(),
      })).filter(q => q.q && q.options.length >= 2);
    if (!qs.length) throw new E('Đố vui cần ít nhất 1 câu hỏi.');
    content = { questions: qs.slice(0, 15) };
  }

  const id = uid();
  run(`INSERT INTO today_minigames(id,author_id,kind,title,scope,class_ids_json,content_json,status,created,updated)
       VALUES(?,?,?,?,?,?,?,'open',?,?)`,
    id, u.id, kind, title, scope, JSON.stringify(classIds), JSON.stringify(content), t, t);
  return { id, kind, title };
}

export function minigameList(u) {
  if (u.role === 'student' && doingNow(u.id)) return { items: [], examActive: true };
  const rows = all('SELECT * FROM today_minigames ORDER BY created DESC LIMIT 40');
  const tCls = u.role === 'teacher' ? teacherClassIds(u.id) : null;
  const out = [];
  for (const r of rows) {
    const cids = J(r.class_ids_json) || [];
    if (u.role === 'student') {
      if (r.status !== 'open' || !canStudentAccess(u.id, r)) continue;
    } else if (u.role === 'teacher') {
      if (r.author_id !== u.id && r.scope === 'class' && !cids.some(id => tCls.has(id))) continue;
    }
    const plays = one('SELECT count(DISTINCT user_id) n FROM today_minigame_plays WHERE game_id=?', r.id).n;
    out.push({ id: r.id, kind: r.kind, title: r.title, status: r.status, scope: r.scope, plays, created: r.created });
  }
  return { items: out };
}

export function minigameGet(u, d = {}) {
  if (u.role === 'student' && doingNow(u.id)) throw new E('Đang làm bài thi, tạm ẩn Minigame.', 403);
  const g = one('SELECT * FROM today_minigames WHERE id=?', String(d.id || ''));
  if (!g) throw new E('Không tìm thấy minigame.', 404);
  if (u.role === 'student' && (g.status !== 'open' || !canStudentAccess(u.id, g))) {
    throw new E('Bạn không thuộc lớp của minigame này.', 403);
  }
  const content = J(g.content_json) || {};
  const isHost = g.author_id === u.id || u.role === 'admin';
  const top = all('SELECT user_name, score, max_score, duration_sec, at FROM today_minigame_plays WHERE game_id=? ORDER BY score DESC, duration_sec ASC LIMIT 10', g.id);
  return {
    id: g.id, kind: g.kind, title: g.title, status: g.status, is_host: isHost,
    data: sanitizeForPlayer(g.kind, content),
    top,
  };
}

export function minigameSubmit(u, d = {}) {
  if (u.role === 'student' && doingNow(u.id)) throw new E('Đang làm bài thi, không thể nộp Minigame.', 403);
  const g = one('SELECT * FROM today_minigames WHERE id=?', String(d.id || ''));
  if (!g || g.status !== 'open') throw new E('Minigame không còn mở.', 404);
  if (u.role === 'student' && !canStudentAccess(u.id, g)) throw new E('Bạn không thuộc lớp của minigame này.', 403);

  const content = J(g.content_json) || {};
  const answers = d.answers;
  let score = 0, maxScore = 0;
  const details = [];

  if (g.kind === 'memory') {
    maxScore = (content.pairs || []).length;
    score = Math.min(maxScore, Math.max(0, Math.round(Number(d.matched) || 0)));
  } else if (g.kind === 'crossword') {
    const rows = content.rows || [];
    maxScore = rows.length;
    rows.forEach((r, i) => {
      const got = fold(String(answers?.[i] || '')).replace(/\s+/g, '');
      const exp = fold(r.answer).replace(/\s+/g, '');
      const ok = got === exp;
      if (ok) score++;
      details.push({ idx: i, ok, answer: r.answer });
    });
  } else if (g.kind === 'picword') {
    const items = content.items || [];
    maxScore = items.length;
    items.forEach((it, i) => {
      const got = fold(String(answers?.[i] || ''));
      const exp = fold(it.answer);
      const ok = got === exp || got.replace(/\s+/g, '') === exp.replace(/\s+/g, '');
      if (ok) score++;
      details.push({ idx: i, ok, answer: it.answer });
    });
  } else if (g.kind === 'tetquiz') {
    const qs = content.questions || [];
    maxScore = qs.length;
    qs.forEach((q, i) => {
      const ok = Number(answers?.[i]) === Number(q.answer);
      if (ok) score++;
      details.push({ idx: i, ok, answer: q.answer, explain: q.explain });
    });
  }

  const durSec = Math.max(1, Math.min(3600, Math.round(Number(d.duration_sec) || 1)));
  run(`INSERT INTO today_minigame_plays(id,game_id,user_id,user_name,score,max_score,duration_sec,at) VALUES(?,?,?,?,?,?,?,?)`,
    uid(), g.id, u.id, u.name || u.username, score, maxScore, durSec, now());
  return { ok: true, score, max_score: maxScore, keyword: g.kind === 'crossword' ? content.keyword : undefined, details };
}

export function minigameToggle(u, d = {}) {
  const g = one('SELECT * FROM today_minigames WHERE id=?', String(d.id || ''));
  if (!g) throw new E('Không tìm thấy minigame.', 404);
  if (g.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền thay đổi minigame này.', 403);
  const next = d.status === 'closed' ? 'closed' : 'open';
  run('UPDATE today_minigames SET status=?, updated=? WHERE id=?', next, now(), g.id);
  return { ok: true, status: next };
}
