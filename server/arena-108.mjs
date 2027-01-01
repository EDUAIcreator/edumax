// Đấu trường 108 trò chơi học tập (Đợt 1: 10 bộ máy 1, 2, 3, 4, 5, 6, 7, 8, 14, 15).
// Quy tắc nghiêm ngặt:
// - Đáp án & điểm do máy chủ giữ; không gửi đáp án xuống client trước khi hết câu.
// - Điểm Đấu trường không vào sổ điểm học tập; Bảng vàng +5 (+3 nếu >=80%), trần 30đ/ngày.
// - Trả lời < 1,5s ba lần liền: nhắc chậm lại & không cộng điểm nhanh.
// - Chiếu Top 3 + Tiến bộ nhất + Đồng đội tốt (không chiếu em xếp cuối).
// - Kiểm quyền lớp trên máy chủ; chặn HS đang làm bài thi (doingNow).
import { randomInt } from 'node:crypto';
import { all, one, run, uid, now, tx } from './db.mjs';
import { E, code } from './auth.mjs';
import { doingNow } from './activity.mjs';
import { vnDay } from './golden.mjs';
import { xlsxBuffer } from './xlsx.mjs';
import { GAMES_108, ENGINES_24, ACTIVE_ENGINES, SAMPLE_PACKS_BY_ENGINE } from './arena-catalog.mjs';

const J = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/\s+/g, ' ').toLowerCase().trim();

const TEAM_NAMES = [
  'Cá Heo Xanh', 'Sóng Thần', 'Hải Âu', 'San Hô',
  'Sao Biển', 'Hải Đăng', 'Cánh Buồm', 'Đại Dương',
  'Bình Minh', 'Tia Chớp', 'Sao Mai', 'Rồng Biển',
  'Mỏ Neo', 'Ngọc Trai', 'Gió Biển', 'Bạch Tuộc',
];

/* ---------- Khởi tạo bảng (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS arena_game_flags(
  game_id INTEGER PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS arena_yccd(
  id TEXT PRIMARY KEY,
  cap TEXT NOT NULL,
  lop INTEGER NOT NULL,
  mon TEXT NOT NULL,
  mach TEXT NOT NULL DEFAULT '',
  chu_de TEXT NOT NULL DEFAULT '',
  yccd TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS arena_108_sets(
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  ten TEXT NOT NULL,
  cap TEXT NOT NULL DEFAULT 'THPT',
  lop INTEGER NOT NULL DEFAULT 10,
  mon TEXT NOT NULL DEFAULT 'Tin học',
  mach TEXT NOT NULL DEFAULT '',
  chu_de TEXT NOT NULL DEFAULT '',
  yccd_id TEXT,
  engine_id INTEGER NOT NULL DEFAULT 1,
  trang_thai TEXT NOT NULL DEFAULT 'da-duyet' CHECK(trang_thai IN('nhap','cho-duyet','da-duyet','can-sua')),
  ai_suggested INTEGER NOT NULL DEFAULT 0,
  cau_json TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS arena_108_reports(
  id TEXT PRIMARY KEY,
  set_id TEXT NOT NULL,
  q_idx INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE(set_id, q_idx, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS arena_108_sessions(
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL REFERENCES users(id),
  game_id INTEGER NOT NULL,
  engine_id INTEGER NOT NULL,
  class_id TEXT REFERENCES classes(id),
  title TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'class' CHECK(mode IN('solo','trial','class','projector_only')),
  team_mode TEXT NOT NULL DEFAULT 'random' CHECK(team_mode IN('random','group','balanced','pick')),
  speed_bonus INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'lobby' CHECK(status IN('lobby','live','paused','review','finished')),
  q_idx INTEGER NOT NULL DEFAULT 0,
  q_started_at INTEGER,
  q_deadline INTEGER,
  questions_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL DEFAULT '[]',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  finished_at INTEGER
)`);

run(`CREATE TABLE IF NOT EXISTS arena_108_players(
  session_id TEXT NOT NULL REFERENCES arena_108_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  team_idx INTEGER NOT NULL DEFAULT 0,
  team_name TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  fast_streak INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY(session_id, user_id)
)`);

run(`CREATE TABLE IF NOT EXISTS arena_108_answers(
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES arena_108_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  q_idx INTEGER NOT NULL,
  value_json TEXT,
  used_hint INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  pct INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  slow_warn INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  UNIQUE(session_id, user_id, q_idx)
)`);

/* ---------- Hàm phụ trợ ---------- */
const GAME_MAP = new Map(GAMES_108.map(g => [g.id, g]));

function studentGrades(userId) {
  return all("SELECT DISTINCT c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.grade IS NOT NULL", userId).map(r => Number(r.grade));
}
function studentClassIds(userId) {
  return new Set(all("SELECT class_id FROM members WHERE user_id=? AND status='active'", userId).map(r => r.class_id));
}
function teacherClassIds(userId) {
  return new Set(all('SELECT id FROM classes WHERE teacher_id=?', userId).map(r => r.id));
}

export function buildTeamSizes108(n) {
  if (n <= 0) return [];
  if (n === 2) return [1, 1];
  if (n <= 5) return [n];
  const k = Math.max(2, Math.round(n / 4));
  const base = Math.floor(n / k), rem = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < rem ? 1 : 0));
}

function assignTeams108(sessionId, mode) {
  const players = all('SELECT * FROM arena_108_players WHERE session_id=? ORDER BY joined_at', sessionId);
  if (!players.length) return;
  const sizes = buildTeamSizes108(players.length);
  let ordered = [...players];
  if (mode === 'random') {
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  } else if (mode === 'balanced') {
    const ptsMap = new Map(all('SELECT user_id, total FROM arena_points').map(r => [r.user_id, r.total || 0]));
    ordered.sort((a, b) => (ptsMap.get(b.user_id) || 0) - (ptsMap.get(a.user_id) || 0));
    const k = sizes.length;
    const buckets = Array.from({ length: k }, () => []);
    ordered.forEach((p, idx) => {
      const row = Math.floor(idx / k), col = idx % k;
      buckets[row % 2 === 0 ? col : (k - 1 - col)].push(p);
    });
    tx(() => {
      buckets.forEach((b, ti) => {
        const tn = TEAM_NAMES[ti % TEAM_NAMES.length];
        for (const p of b) run('UPDATE arena_108_players SET team_idx=?, team_name=? WHERE session_id=? AND user_id=?', ti, tn, sessionId, p.user_id);
      });
    });
    return;
  }
  tx(() => {
    let cur = 0;
    sizes.forEach((sz, ti) => {
      const tn = TEAM_NAMES[ti % TEAM_NAMES.length];
      for (let c = 0; c < sz && cur < ordered.length; c++, cur++) {
        run('UPDATE arena_108_players SET team_idx=?, team_name=? WHERE session_id=? AND user_id=?', ti, tn, sessionId, ordered[cur].user_id);
      }
    });
  });
}

/* =========================================================================
 * 1. CHẤM ĐIỂM CHUẨN CHO 10 BỘ MÁY ĐỢT 1 (1, 2, 3, 4, 5, 6, 7, 8, 14, 15)
 * ========================================================================= */
export function scoreEngineQ(engineId, q, key, value, elapsedMs, limitMs, { speedBonus = true, usedHint = false, fastStreak = 0 } = {}) {
  let pct = 0;
  if (engineId === 1 || engineId === 14) {
    pct = Number(value) === Number(key.dapAn) ? 100 : 0;
  } else if (engineId === 2) {
    const expTf = !!key.dapAn?.tf;
    const gotTf = value?.tf;
    if (expTf) {
      pct = gotTf === true ? 100 : 0;
    } else if (gotTf === false) {
      pct = Number(value?.reason) === Number(key.dapAn?.reason) ? 100 : 50;
    }
  } else if (engineId === 3) {
    const exp = Array.isArray(key.dapAn) ? key.dapAn : [];
    const got = Array.isArray(value) ? value : [];
    if (exp.length) {
      let ok = 0;
      for (let i = 0; i < exp.length; i++) if (Number(got[i]) === Number(exp[i])) ok++;
      pct = Math.round((ok / exp.length) * 100);
    }
  } else if (engineId === 4) {
    const total = Number(key.pairCount) || 1;
    const matched = Math.min(total, Math.max(0, Number(value?.matched ?? value) || 0));
    pct = Math.round((matched / total) * 100);
  } else if (engineId === 5) {
    const got = fold(String(value ?? ''));
    const acc = (Array.isArray(key.dapAn) ? key.dapAn : [key.dapAn]).map(fold).filter(Boolean);
    pct = got && acc.includes(got) ? 100 : 0;
  } else if (engineId === 6) {
    // Sắp thứ tự: tính theo tỉ lệ vị trí đúng (hoặc cặp liền kề đúng)
    const exp = Array.isArray(key.muc) ? key.muc : [];
    const got = Array.isArray(value) ? value : [];
    if (exp.length) {
      let ok = 0;
      for (let i = 0; i < exp.length; i++) if (String(got[i] ?? '').trim() === String(exp[i]).trim()) ok++;
      pct = Math.round((ok / exp.length) * 100);
    }
  } else if (engineId === 7) {
    // Phân loại: tính theo từng thẻ vào đúng nhóm
    const exp = Array.isArray(key.the) ? key.the : [];
    const got = Array.isArray(value) ? value : [];
    if (exp.length) {
      let ok = 0;
      for (let i = 0; i < exp.length; i++) if (Number(got[i]) === Number(exp[i].g)) ok++;
      pct = Math.round((ok / exp.length) * 100);
    }
  } else if (engineId === 8) {
    // Ô chữ: tính theo từng hàng ngang đúng
    const rows = Array.isArray(key.hang) ? key.hang : [];
    const got = Array.isArray(value) ? value : [];
    if (rows.length) {
      let ok = 0;
      for (let i = 0; i < rows.length; i++) {
        if (fold(got[i] || '').replace(/\s+/g, '') === fold(rows[i].dapAn).replace(/\s+/g, '')) ok++;
      }
      pct = Math.round((ok / rows.length) * 100);
    }
  } else if (engineId === 15) {
    // Bàn cờ ô bí mật: chấm số ô mở đúng (9, 16 hoặc 25 ô)
    const cells = Array.isArray(key.o) ? key.o : [];
    const got = Array.isArray(value) ? value : [];
    if (cells.length) {
      let ok = 0;
      for (let i = 0; i < cells.length; i++) if (Number(got[i]) === Number(cells[i].dapAn)) ok++;
      pct = Math.round((ok / cells.length) * 100);
    }
  } else if (engineId === 9) {
    // Tìm chỗ sai: 50% tìm đúng vị trí + 50% chọn đúng cách sửa
    const posOk = Number(value?.pos) === Number(key.viTriSai);
    const fixOk = Number(value?.fix) === Number(key.suaDung);
    pct = (posOk ? 50 : 0) + (posOk && fixOk ? 50 : 0);
  } else if (engineId === 10) {
    // Gắn nhãn lên hình: chấm theo từng điểm gắn đúng nhãn
    const pts = Array.isArray(key.diem) ? key.diem : [];
    const got = Array.isArray(value) ? value : [];
    if (pts.length) {
      let ok = 0;
      for (let i = 0; i < pts.length; i++) if (Number(got[i]) === Number(pts[i].labelIdx)) ok++;
      pct = Math.round((ok / pts.length) * 100);
    }
  } else if (engineId === 11) {
    // Trục số / Trục thời gian: trong sai số cho phép = 100%, gần gấp đôi sai số = 60%
    const got = Number(value), exp = Number(key.dung), tol = Math.max(1, Number(key.saiSo) || 1);
    if (Number.isFinite(got)) {
      const diff = Math.abs(got - exp);
      pct = diff <= tol ? 100 : diff <= tol * 2 ? 60 : 0;
    }
  } else if (engineId === 12) {
    // Bản đồ Việt Nam: chấm theo vùng/quần đảo đúng
    const exp = Array.isArray(key.vungDung) ? key.vungDung : [];
    const got = Array.isArray(value) ? value : [];
    if (exp.length) {
      let ok = 0;
      for (let i = 0; i < exp.length; i++) if (Number(got[i]) === Number(exp[i])) ok++;
      pct = Math.round((ok / exp.length) * 100);
    }
  } else if (engineId === 13) {
    // Dựng câu / Công thức / SQL: khớp 1 trong các đáp án tương đương
    const got = fold(Array.isArray(value) ? value.join(' ') : String(value ?? ''));
    const acc = (Array.isArray(key.dapAn) ? key.dapAn : [key.dapAn]).map(fold);
    pct = got && acc.includes(got) ? 100 : 0;
  } else if (engineId === 16) {
    // Mê cung: chấm tỉ lệ ngã rẽ đi đúng
    const steps = Array.isArray(key.buoc) ? key.buoc : [];
    const got = Array.isArray(value) ? value : [];
    if (steps.length) {
      let ok = 0;
      for (let i = 0; i < steps.length; i++) if (Number(got[i]) === Number(steps[i].dung)) ok++;
      pct = Math.round((ok / steps.length) * 100);
    }
  } else if (engineId === 17) {
    // Thoát phòng: chấm tỉ lệ khóa giải đúng
    const locks = Array.isArray(key.khoa) ? key.khoa : [];
    const got = Array.isArray(value) ? value : [];
    if (locks.length) {
      let ok = 0;
      for (let i = 0; i < locks.length; i++) {
        if (fold(got[i] || '').replace(/\s+/g, '') === fold(locks[i].dapAn).replace(/\s+/g, '')) ok++;
      }
      pct = Math.round((ok / locks.length) * 100);
    }
  } else if (engineId === 21) {
    // Đọc bảng, biểu đồ
    pct = Number(value) === Number(key.dapAn) ? 100 : 0;
  } else if (engineId === 23) {
    // Tình huống nhập vai: có thể có nhiều cách ứng xử đúng
    const opts = Array.isArray(key.luaChon) ? key.luaChon : [];
    const pick = opts[Number(value)];
    pct = pick?.ok ? 100 : 0;
  } else if (engineId === 18) {
    // Mô phỏng thanh trượt: trong sai số cho phép = 100%, gần gấp đôi = 50%
    const got = Number(value), exp = Number(key.dung), tol = Math.max(0, Number(key.saiSo) || 0);
    if (Number.isFinite(got)) {
      const diff = Math.abs(got - exp);
      pct = diff <= tol ? 100 : (tol > 0 && diff <= tol * 2) ? 50 : 0;
    }
  } else if (engineId === 19) {
    // Lắp ráp: chấm theo số kết nối đúng
    const exp = Array.isArray(key.dapAn) ? key.dapAn : [];
    const got = Array.isArray(value) ? value : [];
    if (exp.length) {
      let ok = 0;
      for (let i = 0; i < exp.length; i++) if (Number(got[i]) === Number(exp[i])) ok++;
      pct = Math.round((ok / exp.length) * 100);
    }
  } else if (engineId === 20) {
    // Lập trình Robot: mô phỏng thuần toán học (không chạy mã người dùng, tối đa 50 bước!)
    const cmds = Array.isArray(value) ? value.slice(0, 50) : [];
    const dirs = ['N', 'E', 'S', 'W'];
    const dx = { N: 0, E: 1, S: 0, W: -1 }, dy = { N: -1, E: 0, S: 1, W: 0 };
    const n = Number(key.luoi) || 4;
    let x = key.start?.[0] ?? 0, y = key.start?.[1] ?? 0, di = Math.max(0, dirs.indexOf(key.start?.[2] || 'E'));
    for (const c of cmds) {
      if (c === 'Tiến') { x = Math.max(0, Math.min(n - 1, x + dx[dirs[di]])); y = Math.max(0, Math.min(n - 1, y + dy[dirs[di]])); }
      else if (c === 'Rẽ phải') di = (di + 1) % 4;
      else if (c === 'Rẽ trái') di = (di + 3) % 4;
    }
    pct = (x === key.dich?.[0] && y === key.dich?.[1]) ? 100 : 0;
  } else if (engineId === 22) {
    // Nghe và nói: nghe tự chấm; nói học sinh tự đánh giá (không chấm giọng vùng miền)
    if (key.cheDo === 'noi') pct = value !== null && value !== undefined ? 100 : 0;
    else pct = Number(value) === Number(key.dapAn) ? 100 : 0;
  } else if (engineId === 24) {
    // Nhiệm vụ nhóm: nộp sản phẩm văn bản (>= 15 ký tự) ghi nhận hoàn thành để GV chấm theo tiêu chí
    const txt = String(value?.text ?? value ?? '').trim();
    pct = txt.length >= 15 ? 100 : 0;
  }

  // Mục 6: Đúng = 100đ, Nhanh <= 20đ = 20 * rem / total; Dùng gợi ý -> tối đa 75đ; Sai = 0đ;
  // Dưới 1,5 giây 3 lần liền -> nhắc chậm lại & không cộng điểm nhanh!
  const fast = elapsedMs < 1500;
  const nextStreak = fast ? fastStreak + 1 : 0;
  const slowDownWarn = nextStreak >= 3;
  const basePts = usedHint ? Math.min(75, Math.round(pct * 0.75)) : pct;
  const rem = Math.max(0, limitMs - elapsedMs);
  const speedPts = (pct === 100 && speedBonus && !usedHint && !slowDownWarn)
    ? Math.round(20 * (rem / Math.max(1000, limitMs)))
    : 0;
  return { pct, points: basePts + speedPts, speedPts, slowDownWarn, nextStreak };
}

/** Tách câu hỏi cho client (KHÔNG gửi đáp án) & bản đáp án cho máy chủ */
function splitQuestions(engineId, rawCau) {
  const qs = [], ans = [];
  for (const c of (rawCau || [])) {
    const sec = Math.max(10, Math.min(300, Number(c.giay) || 20));
    if (engineId === 1 || engineId === 14) {
      qs.push({ loai: 'chon', de: c.de, luaChon: c.luaChon || [], giay: sec });
      ans.push({ dapAn: c.dapAn, loiGiai: c.loiGiai || '' });
    } else if (engineId === 2) {
      qs.push({ loai: 'dung-sai', de: c.de, lyDo: c.lyDo || [], giay: sec });
      ans.push({ dapAn: c.dapAn, loiGiai: c.loiGiai || '' });
    } else if (engineId === 3) {
      qs.push({ loai: 'ghep-doi', de: c.de, trai: c.trai || [], phai: c.phai || [], giay: sec });
      ans.push({ dapAn: c.dapAn || (c.trai || []).map((_, i) => i), loiGiai: c.loiGiai || '' });
    } else if (engineId === 4) {
      const cap = c.cap || [];
      qs.push({ loai: 'lat-the', de: c.de, cap: cap.map((p, i) => [p[0], p[1], i]), giay: sec });
      ans.push({ pairCount: cap.length, loiGiai: c.loiGiai || '' });
    } else if (engineId === 5) {
      qs.push({ loai: 'dien-tu', de: c.de, goiY: c.goiY || '', giay: sec });
      ans.push({ dapAn: c.dapAn, loiGiai: c.loiGiai || '' });
    } else if (engineId === 6) {
      const orig = [...(c.muc || [])];
      const shuffled = [...orig];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      qs.push({ loai: 'sap-xep', de: c.de, mucXao: shuffled, giay: sec });
      ans.push({ muc: orig, loiGiai: c.loiGiai || '' });
    } else if (engineId === 7) {
      const the = (c.the || []).map(x => ({ text: x.text }));
      qs.push({ loai: 'phan-loai', de: c.de, nhom: c.nhom || [], the, giay: sec });
      ans.push({ the: c.the || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 8) {
      qs.push({ loai: 'o-chu', de: c.de, hang: (c.hang || []).map(h => ({ goiY: h.goiY, len: String(h.dapAn || '').replace(/\s+/g, '').length })), giay: sec });
      ans.push({ tuKhoa: c.tuKhoa || '', hang: c.hang || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 15) {
      qs.push({ loai: 'o-bi-mat', de: c.de, kichThuoc: c.kichThuoc || 3, o: (c.o || []).map(x => ({ de: x.de, luaChon: x.luaChon || [] })), giay: sec });
      ans.push({ biMat: c.biMat || '', o: c.o || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 9) {
      qs.push({ loai: 'tim-loi', de: c.de, doan: c.doan || [], suaChon: c.suaChon || [], giay: sec });
      ans.push({ viTriSai: c.viTriSai, suaDung: c.suaDung, loiGiai: c.loiGiai || '' });
    } else if (engineId === 10) {
      qs.push({ loai: 'gan-nhan', de: c.de, hinh: c.hinh || 'force_book', nhan: c.nhan || [], diem: (c.diem || []).map(p => ({ x: p.x, y: p.y })), giay: sec });
      ans.push({ diem: c.diem || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 11) {
      qs.push({ loai: 'truc', de: c.de, min: c.min ?? 0, max: c.max ?? 100, step: c.step ?? 1, donVi: c.donVi || '', giay: sec });
      ans.push({ dung: c.dung, saiSo: c.saiSo ?? 1, loiGiai: c.loiGiai || '' });
    } else if (engineId === 12) {
      qs.push({ loai: 'ban-do', de: c.de, ngayCapNhat: c.ngayCapNhat || '2027-01-01', nhan: c.nhan || [], giay: sec });
      ans.push({ vungDung: c.vungDung || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 13) {
      const m = [...(c.manh || [])];
      for (let i = m.length - 1; i > 0; i--) { const j = randomInt(i + 1); [m[i], m[j]] = [m[j], m[i]]; }
      qs.push({ loai: 'dung-cau', de: c.de, manhXao: m, giay: sec });
      ans.push({ dapAn: c.dapAn || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 16) {
      qs.push({ loai: 'me-cung', de: c.de, buoc: (c.buoc || []).map(b => ({ hoi: b.hoi, nhanh: b.nhanh || [] })), giay: sec });
      ans.push({ buoc: c.buoc || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 17) {
      qs.push({ loai: 'thoat-phong', de: c.de, khoa: (c.khoa || []).map(k => ({ goiY: k.goiY })), giay: sec });
      ans.push({ khoa: c.khoa || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 21) {
      qs.push({ loai: 'bieu-do', de: c.de, nhan: c.nhan || [], giaTri: c.giaTri || [], donVi: c.donVi || '', luaChon: c.luaChon || [], giay: sec });
      ans.push({ dapAn: c.dapAn, loiGiai: c.loiGiai || '' });
    } else if (engineId === 23) {
      qs.push({ loai: 'nhap-vai', de: c.de, luaChon: (c.luaChon || []).map(o => ({ text: o.text })), giay: sec });
      ans.push({ luaChon: c.luaChon || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 18) {
      qs.push({ loai: 'mo-phong', de: c.de, congThuc: c.congThuc || '', boQua: c.boQua || '', min: c.min ?? 0, max: c.max ?? 100, step: c.step ?? 1, donVi: c.donVi || '', giay: sec });
      ans.push({ dung: c.dung, saiSo: c.saiSo ?? 0, loiGiai: c.loiGiai || '' });
    } else if (engineId === 19) {
      qs.push({ loai: 'lap-rap', de: c.de, boPhan: c.boPhan || [], viTri: c.viTri || [], giay: sec });
      ans.push({ dapAn: c.dapAn || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 20) {
      qs.push({ loai: 'lap-trinh', de: c.de, luoi: c.luoi || 4, start: c.start || [0, 0, 'E'], dich: c.dich || [2, 1], khoi: c.khoi || ['Tiến', 'Rẽ phải', 'Rẽ trái'], giay: sec });
      ans.push({ luoi: c.luoi || 4, start: c.start || [0, 0, 'E'], dich: c.dich || [2, 1], dapAnMau: c.dapAnMau || [], loiGiai: c.loiGiai || '' });
    } else if (engineId === 22) {
      qs.push({ loai: 'nghe-noi', cheDo: c.cheDo || 'nghe', de: c.de, vanBanDoc: c.vanBanDoc || '', lang: c.lang || 'en-US', luaChon: c.luaChon || [], giay: sec });
      ans.push({ cheDo: c.cheDo || 'nghe', dapAn: c.dapAn, loiGiai: c.loiGiai || '' });
    } else if (engineId === 24) {
      qs.push({ loai: 'nhiem-vu-nhom', de: c.de, tieuChi: c.tieuChi || [], giay: sec });
      ans.push({ tieuChi: c.tieuChi || [], loiGiai: c.loiGiai || '' });
    }
  }
  return { qs, ans };
}

/* =========================================================================
 * 2. API DANH MỤC 108 TRÒ, QUẢN TRỊ & GDPT 2018
 * ========================================================================= */
export function a108Catalog(u, d = {}) {
  const flagMap = new Map(all('SELECT game_id, enabled FROM arena_game_flags').map(r => [r.game_id, !!r.enabled]));
  const grades = u.role === 'student' ? studentGrades(u.id) : [];
  const games = [];
  for (const g of GAMES_108) {
    const enabled = flagMap.has(g.id) ? flagMap.get(g.id) : true;
    // Quy tắc 0.4: học sinh CHỈ thấy trò đã 'ready' và đang bật (ẩn trò chưa làm!)
    if (u.role === 'student') {
      if (g.status !== 'ready' || !enabled) continue;
      if (grades.length && !d.all_grades && !grades.some(gr => gr >= g.min_grade && gr <= g.max_grade)) {
        // Luôn hiển thị nhóm Ôn tập mọi môn và Tin học trong phạm vi lớp
        if (g.subject !== 'Ôn tập mọi môn') continue;
      }
    }
    if (d.subject && g.subject !== d.subject) continue;
    if (d.stage && g.stage !== d.stage) continue;
    if (d.engine_id && g.engine_id !== Number(d.engine_id)) continue;
    if (d.q && !fold(g.name + ' ' + g.subject + ' ' + g.desc).includes(fold(d.q))) continue;
    games.push({ ...g, enabled });
  }
  const readyCount = GAMES_108.filter(g => g.status === 'ready').length;
  return { games, engines: ENGINES_24, ready_count: readyCount, total_count: GAMES_108.length };
}

export function a108AdminToggle(u, d = {}) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới được bật/tắt trò chơi.', 403);
  const gid = Number(d.game_id);
  if (!GAME_MAP.has(gid)) throw new E('Không tìm thấy mã trò chơi.');
  const en = d.enabled ? 1 : 0;
  run('INSERT INTO arena_game_flags(game_id,enabled,updated) VALUES(?,?,?) ON CONFLICT(game_id) DO UPDATE SET enabled=excluded.enabled, updated=excluded.updated', gid, en, now());
  return { game_id: gid, enabled: !!en };
}

export function a108YccdList(u, d = {}) {
  const w = [], p = [];
  if (d.cap) { w.push('cap=?'); p.push(String(d.cap)); }
  if (d.lop) { w.push('lop=?'); p.push(Number(d.lop)); }
  if (d.mon) { w.push('mon=?'); p.push(String(d.mon)); }
  const sql = `SELECT * FROM arena_yccd ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY lop, mon, chu_de LIMIT 300`;
  return { items: all(sql, ...p) };
}

export function a108YccdImport(u, d = {}) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới nhập Yêu cầu cần đạt GDPT 2018.', 403);
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const source = String(d.source || '').trim() || 'Chương trình GDPT 2018 — Bộ GD-ĐT';
  const t = now();
  let added = 0;
  tx(() => {
    for (const r of rows) {
      const yccd = String(r?.yccd || '').trim();
      if (!yccd) continue;
      run('INSERT INTO arena_yccd(id,cap,lop,mon,mach,chu_de,yccd,source,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
        uid(), String(r.cap || 'THPT'), Number(r.lop) || 10, String(r.mon || 'Tin học'),
        String(r.mach || ''), String(r.chu_de || ''), yccd, source, t);
      added++;
    }
  });
  return { added, source };
}

/* =========================================================================
 * 3. BỘ CÂU HỎI CHUNG & KIỂM DUYỆT (MỤC 9–10)
 * ========================================================================= */
export function a108SetList(u, d = {}) {
  const w = [], p = [];
  if (d.engine_id) { w.push('engine_id=?'); p.push(Number(d.engine_id)); }
  if (u.role === 'student') w.push("trang_thai='da-duyet'");
  const rows = all(`SELECT id, owner_id, ten, cap, lop, mon, chu_de, engine_id, trang_thai, ai_suggested, cau_json, updated FROM arena_108_sets ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY updated DESC LIMIT 100`, ...p);
  return {
    items: rows.map(r => ({
      id: r.id, ten: r.ten, cap: r.cap, lop: r.lop, mon: r.mon, chu_de: r.chu_de,
      engine_id: r.engine_id, trang_thai: r.trang_thai, ai_suggested: !!r.ai_suggested,
      count: (J(r.cau_json) || []).length, updated: r.updated,
    })),
  };
}

export function a108SetSave(u, d = {}) {
  const t = now();
  const ten = String(d.ten || '').trim().slice(0, 160);
  if (!ten) throw new E('Nhập tên bộ câu hỏi.');
  const engineId = Number(d.engine_id) || 1;
  if (!ACTIVE_ENGINES.has(engineId)) throw new E('Bộ máy này thuộc Đợt 3.');
  const cau = Array.isArray(d.cau) ? d.cau : [];
  if (!cau.length) throw new E('Bộ câu hỏi cần ít nhất 1 câu.');
  const aiSug = d.ai_suggested ? 1 : 0;
  // Mục 10: câu do máy gợi ý luôn ở trạng thái 'cho-duyet'!
  const stt = aiSug ? 'cho-duyet' : (['nhap', 'cho-duyet', 'da-duyet', 'can-sua'].includes(d.trang_thai) ? d.trang_thai : 'da-duyet');
  const id = d.id || uid();
  if (d.id) {
    const old = one('SELECT owner_id FROM arena_108_sets WHERE id=?', d.id);
    if (!old || (old.owner_id !== u.id && u.role !== 'admin')) throw new E('Không có quyền sửa bộ câu này.', 403);
    run('UPDATE arena_108_sets SET ten=?,cap=?,lop=?,mon=?,mach=?,chu_de=?,yccd_id=?,engine_id=?,trang_thai=?,cau_json=?,updated=? WHERE id=?',
      ten, String(d.cap || 'THPT'), Number(d.lop) || 10, String(d.mon || 'Tin học'), String(d.mach || ''), String(d.chu_de || ''),
      d.yccd_id || null, engineId, stt, JSON.stringify(cau), t, id);
  } else {
    run('INSERT INTO arena_108_sets(id,owner_id,ten,cap,lop,mon,mach,chu_de,yccd_id,engine_id,trang_thai,ai_suggested,cau_json,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, u.id, ten, String(d.cap || 'THPT'), Number(d.lop) || 10, String(d.mon || 'Tin học'), String(d.mach || ''), String(d.chu_de || ''),
      d.yccd_id || null, engineId, stt, aiSug, JSON.stringify(cau), t, t);
  }
  return { id, trang_thai: stt };
}

export function a108ReportQuestion(u, d = {}) {
  const setId = String(d.set_id || ''), qIdx = Math.max(0, Number(d.q_idx) || 0);
  const reason = String(d.reason || '').trim().slice(0, 300) || 'Nghi sai đáp án/đề bài';
  run('INSERT OR IGNORE INTO arena_108_reports(id,set_id,q_idx,user_id,reason,at) VALUES(?,?,?,?,?,?)', uid(), setId, qIdx, u.id, reason, now());
  const cnt = one('SELECT count(*) n FROM arena_108_reports WHERE set_id=? AND q_idx=?', setId, qIdx).n;
  // Mục 10: 3 báo cáo trở lên -> tự chuyển trạng thái bộ câu sang 'can-sua' (tạm ẩn)
  if (cnt >= 3) {
    run("UPDATE arena_108_sets SET trang_thai='can-sua', updated=? WHERE id=?", now(), setId);
  }
  return { reported: true, count: cnt, auto_hidden: cnt >= 3 };
}

/* =========================================================================
 * 4. TẠO TRẬN, VÀO PHÒNG, CHƠI & CHẤM ĐIỂM (10 BỘ MÁY)
 * ========================================================================= */
export function a108Create(u, d = {}) {
  const gid = Number(d.game_id);
  const game = GAME_MAP.get(gid);
  if (!game || !ACTIVE_ENGINES.has(game.engine_id)) throw new E('Trò chơi này chưa mở (thuộc Đợt 3).');
  const mode = ['solo', 'trial', 'class', 'projector_only'].includes(d.mode) ? d.mode : (u.role === 'student' ? 'solo' : 'class');
  if (u.role === 'student' && !['solo', 'trial'].includes(mode)) throw new E('Chỉ giáo viên được tổ chức trận trên lớp.', 403);
  if (u.role === 'student' && doingNow(u.id)) throw new E('Em đang làm bài thi, không thể vào Đấu trường lúc này.', 403);

  let classId = d.class_id ? String(d.class_id) : null;
  if (classId && u.role === 'teacher' && !teacherClassIds(u.id).has(classId)) {
    throw new E('Chỉ được tổ chức trận cho lớp mình dạy.', 403);
  }

  let rawCau = [], isSample = 0;
  if (d.set_id) {
    const set = one('SELECT * FROM arena_108_sets WHERE id=?', String(d.set_id));
    if (!set) throw new E('Không tìm thấy bộ câu hỏi.');
    if (set.trang_thai !== 'da-duyet' && mode !== 'trial') throw new E('Bộ câu hỏi này chưa được duyệt (chỉ dùng được khi Chơi thử).');
    rawCau = J(set.cau_json) || [];
  } else {
    const pack = SAMPLE_PACKS_BY_ENGINE[game.engine_id];
    rawCau = pack?.cau || [];
    isSample = 1;
  }
  if (!rawCau.length) throw new E('Bộ câu hỏi chưa có câu nào.');

  const { qs, ans } = splitQuestions(game.engine_id, rawCau);
  const id = uid(), roomCode = code(6), t = now();
  const title = String(d.title || '').trim() || `${game.name}${isSample ? ' (Bộ mẫu)' : ''}`;
  const teamMode = ['random', 'group', 'balanced', 'pick'].includes(d.team_mode) ? d.team_mode : 'random';
  const speedBonus = d.speed_bonus === false ? 0 : 1;

  // Solo / Trial bắt đầu ngay; Class vào phòng chờ (lobby)
  const autoStart = mode === 'solo' || mode === 'trial';
  const firstLim = (qs[0]?.giay || 20) * 1000;

  tx(() => {
    run(`INSERT INTO arena_108_sessions(id,code,host_id,game_id,engine_id,class_id,title,mode,team_mode,speed_bonus,status,q_idx,q_started_at,q_deadline,questions_json,answers_json,is_sample,created)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, roomCode, u.id, game.id, game.engine_id, classId, title, mode, teamMode, speedBonus,
      autoStart ? 'live' : 'lobby', 0, autoStart ? t : null, autoStart ? t + firstLim : null,
      JSON.stringify(qs), JSON.stringify(ans), isSample, t);
    if (autoStart) {
      run('INSERT INTO arena_108_players(session_id,user_id,name,team_idx,team_name,joined_at,last_seen) VALUES(?,?,?,0,?,?,?)',
        id, u.id, u.name || u.username, TEAM_NAMES[0], t, t);
    }
  });
  return { id, code: roomCode, game_id: game.id, engine_id: game.engine_id, mode, total_q: qs.length, is_sample: !!isSample };
}

export function a108Join(u, d = {}) {
  if (u.role === 'student' && doingNow(u.id)) throw new E('Em đang làm bài thi, không thể vào Đấu trường.', 403);
  const c = String(d.code || '').trim().toUpperCase();
  const s = d.session_id ? one('SELECT * FROM arena_108_sessions WHERE id=?', String(d.session_id)) : one('SELECT * FROM arena_108_sessions WHERE code=?', c);
  if (!s) throw new E('Không tìm thấy phòng Đấu trường.', 404);
  if (s.status === 'finished') throw new E('Trận đấu đã kết thúc.');
  // Kiểm quyền lớp trên máy chủ!
  if (u.role === 'student' && s.class_id && !studentClassIds(u.id).has(s.class_id)) {
    throw new E('Trận này dành riêng cho lớp khác — bạn không có quyền tham gia.', 403);
  }
  const t = now();
  const ex = one('SELECT * FROM arena_108_players WHERE session_id=? AND user_id=?', s.id, u.id);
  if (!ex) {
    let ti = 0;
    if (s.status !== 'lobby') {
      const counts = all('SELECT team_idx, count(*) n FROM arena_108_players WHERE session_id=? GROUP BY team_idx ORDER BY n ASC, team_idx ASC', s.id);
      ti = counts.length ? counts[0].team_idx : 0;
    } else {
      ti = one('SELECT count(*) n FROM arena_108_players WHERE session_id=?', s.id).n % 4;
    }
    run('INSERT INTO arena_108_players(session_id,user_id,name,team_idx,team_name,joined_at,last_seen) VALUES(?,?,?,?,?,?,?)',
      s.id, u.id, u.name || u.username, ti, TEAM_NAMES[ti % TEAM_NAMES.length], t, t);
    if (s.status === 'lobby' && s.team_mode !== 'pick') assignTeams108(s.id, s.team_mode);
  } else {
    run('UPDATE arena_108_players SET last_seen=? WHERE session_id=? AND user_id=?', t, s.id, u.id);
  }
  const me = one('SELECT team_idx, team_name FROM arena_108_players WHERE session_id=? AND user_id=?', s.id, u.id);
  return { id: s.id, code: s.code, team_name: me?.team_name || TEAM_NAMES[0] };
}

export function a108Control(u, d = {}) {
  const s = one('SELECT * FROM arena_108_sessions WHERE id=?', String(d.session_id || ''));
  if (!s) throw new E('Không tìm thấy trận đấu.', 404);
  if (s.host_id !== u.id && u.role !== 'admin') throw new E('Chỉ chủ phòng mới điều khiển được trận.', 403);
  const qs = J(s.questions_json) || [], t = now();
  const act = String(d.act || '');

  if (act === 'start') {
    if (s.team_mode !== 'pick') assignTeams108(s.id, s.team_mode);
    const lim = (qs[0]?.giay || 20) * 1000;
    run("UPDATE arena_108_sessions SET status='live', q_idx=0, q_started_at=?, q_deadline=? WHERE id=?", t, t + lim, s.id);
    return { ok: true, status: 'live' };
  }
  if (act === 'reveal') {
    run('UPDATE arena_108_sessions SET q_deadline=? WHERE id=?', t - 1000, s.id);
    return { ok: true };
  }
  if (act === 'next') {
    const nextIdx = s.q_idx + 1;
    if (nextIdx >= qs.length) {
      run("UPDATE arena_108_sessions SET status='review' WHERE id=?", s.id);
      return { ok: true, status: 'review' };
    }
    const lim = (qs[nextIdx]?.giay || 20) * 1000;
    run("UPDATE arena_108_sessions SET status='live', q_idx=?, q_started_at=?, q_deadline=? WHERE id=?", nextIdx, t, t + lim, s.id);
    return { ok: true, q_idx: nextIdx };
  }
  if (act === 'pause') { run("UPDATE arena_108_sessions SET status='paused' WHERE id=?", s.id); return { ok: true, status: 'paused' }; }
  if (act === 'resume') {
    const lim = (qs[s.q_idx]?.giay || 20) * 1000;
    run("UPDATE arena_108_sessions SET status='live', q_started_at=?, q_deadline=? WHERE id=?", t, t + lim, s.id);
    return { ok: true, status: 'live' };
  }
  if (act === 'kick' && d.user_id) {
    run('DELETE FROM arena_108_players WHERE session_id=? AND user_id=?', s.id, String(d.user_id));
    return { ok: true };
  }
  if (act === 'finish') {
    run("UPDATE arena_108_sessions SET status='finished', finished_at=? WHERE id=?", t, s.id);
    // Mục 6: Xong trận +5đ Bảng vàng, đúng >=80% thêm +3đ (trần 30đ/ngày), KHÔNG cộng khi Chơi thử!
    if (s.mode !== 'trial') {
      const day = vnDay(t);
      const players = all('SELECT * FROM arena_108_players WHERE session_id=? AND answered>0', s.id);
      for (const p of players) {
        const acc = qs.length ? (p.correct / qs.length) : 0;
        const earn = 5 + (acc >= 0.8 ? 3 : 0);
        const used = one('SELECT coalesce(sum(points),0) n FROM arena_ledger WHERE user_id=? AND day=?', p.user_id, day).n;
        const add = Math.min(Math.max(0, 30 - used), earn);
        if (add > 0) {
          run('INSERT OR IGNORE INTO arena_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)',
            uid(), p.user_id, 'arena108', add, s.id, day, t, `a108:${s.id}:${p.user_id}`);
          run('INSERT INTO arena_points(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total, updated=excluded.updated',
            p.user_id, add, t);
        }
      }
    }
    return { ok: true, status: 'finished' };
  }
  throw new E('Thao tác không hợp lệ.');
}

export function a108Answer(u, d = {}) {
  const s = one('SELECT * FROM arena_108_sessions WHERE id=?', String(d.session_id || ''));
  if (!s || s.status !== 'live') throw new E('Trận đấu hiện không ở trạng thái trả lời.');
  const p = one('SELECT * FROM arena_108_players WHERE session_id=? AND user_id=?', s.id, u.id);
  if (!p) throw new E('Bạn chưa vào phòng này.', 403);
  const t = now();
  // Mục 9: Quá giờ 1 giây thì không nhận!
  if (s.q_deadline && t > s.q_deadline + 1000) throw new E('Đã hết giờ câu này.');
  const dup = one('SELECT 1 FROM arena_108_answers WHERE session_id=? AND user_id=? AND q_idx=?', s.id, u.id, s.q_idx);
  if (dup) return { ok: true, duplicate: true };

  const qs = J(s.questions_json) || [], ans = J(s.answers_json) || [];
  const q = qs[s.q_idx], key = ans[s.q_idx];
  const elapsedMs = Math.max(0, t - (s.q_started_at || t));
  const limitMs = Math.max(1000, (s.q_deadline || t + 20000) - (s.q_started_at || t));
  const res = scoreEngineQ(s.engine_id, q, key, d.value, elapsedMs, limitMs, {
    speedBonus: !!s.speed_bonus, usedHint: !!d.used_hint, fastStreak: p.fast_streak || 0,
  });

  tx(() => {
    run('INSERT INTO arena_108_answers(id,session_id,user_id,q_idx,value_json,used_hint,elapsed_ms,pct,points,slow_warn,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      uid(), s.id, u.id, s.q_idx, JSON.stringify(d.value ?? null), d.used_hint ? 1 : 0, elapsedMs, res.pct, res.points, res.slowDownWarn ? 1 : 0, t);
    run('UPDATE arena_108_players SET score=score+?, correct=correct+?, answered=answered+1, fast_streak=?, last_seen=? WHERE session_id=? AND user_id=?',
      res.points, res.pct === 100 ? 1 : 0, res.nextStreak, t, s.id, u.id);
  });
  return { ok: true, slowDownWarn: res.slowDownWarn };
}

export function a108State(u, d = {}) {
  const s = one('SELECT * FROM arena_108_sessions WHERE id=?', String(d.session_id || ''));
  if (!s) throw new E('Không tìm thấy trận đấu.', 404);
  const isHost = s.host_id === u.id || u.role === 'admin';
  if (u.role === 'student' && s.class_id && !studentClassIds(u.id).has(s.class_id)) {
    throw new E('Không có quyền xem trận của lớp khác.', 403);
  }
  const t = now();
  const qs = J(s.questions_json) || [], ans = J(s.answers_json) || [];
  const me = one('SELECT * FROM arena_108_players WHERE session_id=? AND user_id=?', s.id, u.id);
  const myAns = me ? one('SELECT * FROM arena_108_answers WHERE session_id=? AND user_id=? AND q_idx=?', s.id, u.id, s.q_idx) : null;
  const qOver = s.status === 'live' && ((s.q_deadline && t >= s.q_deadline) || ((s.mode === 'solo' || s.mode === 'trial') && !!myAns));
  const phase = s.status !== 'live' ? s.status : qOver ? 'reveal' : 'question';

  // ĐÁP ÁN CHỈ GỬI KHI CÂU ĐÃ KẾT THÚC (reveal / review / finished)!
  const revealAnswer = (phase === 'reveal' || s.status === 'review' || s.status === 'finished') ? ans[s.q_idx] : null;
  const players = all('SELECT user_id, name, team_idx, team_name, score, correct, answered FROM arena_108_players WHERE session_id=?', s.id);
  const byTeam = new Map();
  for (const p of players) {
    const g = byTeam.get(p.team_idx) || { team_idx: p.team_idx, team_name: p.team_name, members: 0, total: 0, correct: 0 };
    g.members++; g.total += p.score; g.correct += p.correct;
    byTeam.set(p.team_idx, g);
  }
  const teams = [...byTeam.values()].map(g => ({ ...g, avg: g.members ? Math.round(g.total / g.members) : 0 })).sort((a, b) => b.avg - a.avg);
  // Mục 6: Chỉ chiếu Top 3 + Tiến bộ nhất + Đồng đội tốt (không chiếu em xếp cuối!)
  const sortedP = [...players].sort((a, b) => b.score - a.score || b.correct - a.correct);
  const top3 = sortedP.slice(0, 3).map((p, i) => ({ rank: i + 1, name: p.name, team_name: p.team_name, score: p.score, correct: p.correct }));
  const mostImproved = sortedP.find(p => p.answered > 0 && p.correct > 0) || null;
  const bestTeam = teams[0] || null;

  let reviewTop3;
  if (s.status === 'review' || s.status === 'finished') {
    reviewTop3 = qs.map((q, idx) => {
      const rows = all('SELECT pct FROM arena_108_answers WHERE session_id=? AND q_idx=?', s.id, idx);
      const wrong = rows.filter(r => r.pct < 100).length;
      return { idx, question: q, answer: ans[idx], total: rows.length, wrong, correct_rate: rows.length ? Math.round(((rows.length - wrong) / rows.length) * 100) : 100 };
    }).sort((a, b) => b.wrong - a.wrong).slice(0, 3);
  }

  return {
    id: s.id, code: s.code, game_id: s.game_id, engine_id: s.engine_id, title: s.title,
    mode: s.mode, status: s.status, phase, is_host: isHost, is_sample: !!s.is_sample,
    now: t, q_idx: s.q_idx, total_q: qs.length, q_deadline: s.q_deadline,
    answered_count: one('SELECT count(*) n FROM arena_108_answers WHERE session_id=? AND q_idx=?', s.id, s.q_idx).n,
    total_players: players.length,
    question: qs[s.q_idx] || null,
    reveal_answer: revealAnswer,
    my_answer: myAns ? { pct: myAns.pct, points: myAns.points, slow_warn: !!myAns.slow_warn } : null,
    me: me ? { team_name: me.team_name, score: me.score, correct: me.correct, answered: me.answered } : null,
    teams, top3,
    awards: {
      most_improved: mostImproved ? mostImproved.name : null,
      best_team: bestTeam ? bestTeam.team_name : null,
    },
    players: isHost ? players : undefined,
    review_top3: reviewTop3,
  };
}

export function a108ExportXlsx(u, d = {}) {
  const s = one('SELECT * FROM arena_108_sessions WHERE id=?', String(d.session_id || ''));
  if (!s) throw new E('Không tìm thấy trận đấu.', 404);
  if (s.host_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xuất báo cáo.', 403);
  const players = all('SELECT name, team_name, score, correct, answered FROM arena_108_players WHERE session_id=? ORDER BY score DESC, correct DESC', s.id);
  const buf = xlsxBuffer({
    name: 'Bao cao Dau truong',
    widths: [6, 26, 18, 12, 12, 12],
    header: ['STT', 'Họ và tên', 'Đội', 'Điểm', 'Số câu đúng', 'Đã trả lời'],
    rows: players.map((p, i) => [i + 1, p.name, p.team_name, p.score, p.correct, p.answered]),
  });
  return { filename: `dau-truong-${s.code}.xlsx`, b64: buf.toString('base64') };
}
