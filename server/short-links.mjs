// Tính năng "Gửi nhóm Zalo" & Link ngắn /b/[mã] có thẻ Open Graph (Mục A–E):
// - Bảng short_links: mã ngẫu nhiên khó đoán (không dùng mã vào thi), giữ nguyên khi sửa tên/hạn, bật/tắt được.
// - Bảng zalo_templates: 6 mẫu sẵn + giáo viên tự sửa/lưu/về mẫu gốc, kiểm tra biến {} hợp lệ.
// - Trang /b/[mã] do máy chủ dựng HTML đầy đủ og:title/og:description/og:image/og:url (1200x630),
//   noindex/nofollow, giới hạn tốc độ theo IP, KHÔNG lộ câu hỏi/đáp án/điểm/danh sách lớp.
import { randomBytes } from 'node:crypto';
import { all, one, run, uid, now } from './db.mjs';
import { E, log } from './auth.mjs';

run(`CREATE TABLE IF NOT EXISTS short_links(
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  class_id TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  disabled INTEGER DEFAULT 0,
  created INTEGER NOT NULL
)`);
run(`CREATE INDEX IF NOT EXISTS i_slink_target ON short_links(kind, target_id, class_id)`);

run(`CREATE TABLE IF NOT EXISTS zalo_templates(
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  updated INTEGER NOT NULL,
  UNIQUE(owner_id, key)
)`);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genShortCode(len = 6) {
  const b = randomBytes(len + 2);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[b[i] % ALPHABET.length];
  return s;
}

const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const stripMd = s => String(s ?? '').replace(/[*#`~_]/g, '').trim();

const VN_DAYS = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];
export function fmtVnDeadline(ts) {
  if (!ts || !Number.isFinite(Number(ts))) return 'Không giới hạn';
  const d = new Date(Number(ts) + 7 * 36e5);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const wd = VN_DAYS[d.getUTCDay()];
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = d.getUTCFullYear();
  return `${hh}:${mm} ${wd}, ${dd}/${mo}/${yy}`;
}

export function fmtClassBracket(className, subjectName = '') {
  const raw = String(className || '').trim();
  if (!raw) return '(CÁC LỚP)';
  const up = raw.toLocaleUpperCase('vi-VN');
  const subUp = String(subjectName || '').trim().toLocaleUpperCase('vi-VN');
  // A1: tên lớp viết hoa trong ngoặc; đã có môn thì không lặp lại môn
  if (!subUp || up.includes(subUp) || /[-–—]/.test(up)) return `(${up})`;
  return `(${up} - ${subUp})`;
}

export const ALLOWED_VARS = ['{lớp}', '{loại}', '{tên bài}', '{hạn nộp}', '{link}', '{mở bài}', '{thời gian làm}', '{chưa nộp}', '{lịch thi}'];

export const DEFAULT_ZALO_TEMPLATES = [
  {
    key: 'assign',
    name: 'Giao bài mới',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, thầy/cô vừa giao {loại} trên edumax.id.vn:\n\n• Tên: {tên bài}\n• Thời hạn: {hạn nộp}\n• Link: {link}\n\nCác bạn sắp xếp thời gian hoàn thành bài tập đúng hạn nhé!`,
  },
  {
    key: 'remind',
    name: 'Nhắc sắp hết hạn',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, bài tập trên edumax.id.vn sắp hết hạn:\n\n• Tên: {tên bài}\n• Thời hạn: {hạn nộp}\n• Hiện còn: {chưa nộp}\n• Link: {link}\n\nCác bạn chưa làm nhớ sắp xếp hoàn thành đúng hạn nhé!`,
  },
  {
    key: 'extend',
    name: 'Gia hạn',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, thầy/cô vừa gia hạn thời gian nộp bài trên edumax.id.vn:\n\n• Tên: {tên bài}\n• Thời hạn mới: {hạn nộp}\n• Link: {link}\n\nCác bạn tranh thủ hoàn thành bài đầy đủ nhé!`,
  },
  {
    key: 'graded',
    name: 'Đã có điểm',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, thầy/cô đã chấm xong và công bố kết quả trên edumax.id.vn:\n\n• Tên: {tên bài}\n• Link: {link}\n\nCác bạn đăng nhập edumax.id.vn để xem điểm và nhận xét của thầy/cô nhé!`,
  },
  {
    key: 'exam_sched',
    name: 'Lịch kiểm tra',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý lịch kiểm tra trên edumax.id.vn:\n\n• Đợt thi: {tên bài}\n• Thời gian & phòng: {lịch thi}\n• Link xem lịch: {link}\n\nCác bạn chuẩn bị đầy đủ và có mặt đúng giờ nhé!`,
  },
  {
    key: 'general',
    name: 'Thông báo chung',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý thông báo mới trên edumax.id.vn:\n\n• Nội dung: {tên bài}\n• Link: {link}\n\nCảm ơn quý phụ huynh và các bạn đã theo dõi!`,
  },
];

export function validateTemplateBody(body) {
  const s = String(body || '');
  const found = [...s.matchAll(/\{[^{}]*\}/g)].map(m => m[0]);
  const invalid = found.filter(v => !ALLOWED_VARS.includes(v));
  if (invalid.length) {
    throw new E(`Tên ô không hợp lệ: ${invalid.join(', ')}. Chỉ dùng: ${ALLOWED_VARS.join(', ')}`, 400);
  }
  // Kiểm tra dấu { hoặc } bị mở/đóng lẻ
  const stripped = s.replace(/\{[^{}]*\}/g, '');
  if (/[{}]/.test(stripped)) throw new E('Mẫu tin có dấu ngoặc nhọn { hoặc } chưa đóng mở đúng cặp.', 400);
  return s;
}

export function zaloTemplatesList(u) {
  const custom = new Map(all('SELECT key, name, body FROM zalo_templates WHERE owner_id=?', u.id).map(r => [r.key, r]));
  return DEFAULT_ZALO_TEMPLATES.map(d => {
    const c = custom.get(d.key);
    return { key: d.key, name: d.name, body: c ? c.body : d.body, default_body: d.body, customized: !!c };
  });
}

export function zaloTemplateSave(u, d = {}) {
  const key = String(d.key || '').trim();
  const def = DEFAULT_ZALO_TEMPLATES.find(x => x.key === key);
  if (!def) throw new E('Loại mẫu không hợp lệ.', 400);
  if (d.reset) {
    run('DELETE FROM zalo_templates WHERE owner_id=? AND key=?', u.id, key);
    return { ok: true, templates: zaloTemplatesList(u) };
  }
  const body = validateTemplateBody(String(d.body || '').trim().slice(0, 2000));
  if (body.length < 5) throw new E('Nội dung mẫu tin quá ngắn.', 400);
  run(`INSERT INTO zalo_templates(id,owner_id,key,name,body,updated) VALUES(?,?,?,?,?,?)
       ON CONFLICT(owner_id,key) DO UPDATE SET body=excluded.body, updated=excluded.updated`,
    uid(), u.id, key, def.name, body, now());
  return { ok: true, templates: zaloTemplatesList(u) };
}

function getOrCreateShortLink(kind, targetId, classId, ownerId, forbidCode = '') {
  const cid = String(classId || '');
  const ex = one('SELECT * FROM short_links WHERE kind=? AND target_id=? AND class_id=?', kind, targetId, cid);
  if (ex) return ex;
  let code = '';
  for (let i = 0; i < 20; i++) {
    const cand = genShortCode(6);
    if (cand === String(forbidCode || '').toUpperCase()) continue;
    if (!one('SELECT 1 FROM short_links WHERE code=?', cand)) { code = cand; break; }
  }
  if (!code) code = genShortCode(8);
  const t = now();
  run('INSERT INTO short_links(code,kind,target_id,class_id,owner_id,disabled,created) VALUES(?,?,?,?,?,0,?)', code, kind, targetId, cid, ownerId, t);
  return { code, kind, target_id: targetId, class_id: cid, owner_id: ownerId, disabled: 0, created: t };
}

function contestKindLabel(c) {
  let cfg = {};
  try { cfg = JSON.parse(c.config || '{}'); } catch { }
  if (cfg.mode === 'practice') return '(đề luyện tập mới)';
  if (cfg.mode === 'exam' || cfg.lock_exit) return '(bài kiểm tra mới)';
  return '(bài tập mới)';
}

function resolveBaseOrigin(reqHost) {
  const h = String(reqHost || '').trim();
  if (!h || /localhost|127\.0\.0\.1/.test(h)) return 'https://edumax.id.vn';
  return `https://${h}`;
}

/** Lấy gói dữ liệu Gửi nhóm Zalo cho contest / essay / class / exam_term (tạo hoặc tái sử dụng link /b/[mã]). */
export function zaloShareInfo(u, d = {}, reqHost = '') {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới tạo tin gửi nhóm Zalo.', 403);
  const kind = String(d.kind || 'contest');
  const targetId = String(d.target_id || '').trim();
  const origin = resolveBaseOrigin(reqHost);
  const templates = zaloTemplatesList(u);

  if (kind === 'contest') {
    const c = one('SELECT * FROM contests WHERE id=?', targetId);
    if (!c) throw new E('Không tìm thấy bài giao.', 404);
    if (u.role !== 'admin' && c.owner !== u.id) throw new E('Bạn không có quyền chia sẻ bài này.', 403);

    const sets = all('SELECT s.duration, e.subject_id, sub.name subject_name FROM sets s LEFT JOIN exams e ON e.id=s.exam_id LEFT JOIN subjects sub ON sub.id=e.subject_id WHERE s.contest_id=?', c.id);
    const subjectName = sets.find(x => x.subject_name)?.subject_name || '';
    const durMin = sets.reduce((mx, x) => Math.max(mx, Number(x.duration) || 0), 0);
    const ccRows = all('SELECT cc.class_id, cc.open_at, cc.close_at, cl.name class_name FROM contest_classes cc JOIN classes cl ON cl.id=cc.class_id WHERE cc.contest_id=? ORDER BY cl.name', c.id);
    let clsList = ccRows.length ? ccRows : (c.class_id ? all('SELECT id class_id, name class_name, NULL open_at, NULL close_at FROM classes WHERE id=?', c.class_id) : []);

    const sharedLink = getOrCreateShortLink('contest', c.id, '', u.id, c.code);
    const loai = contestKindLabel(c);
    const nowMs = now();

    const perClass = clsList.map(cl => {
      const lnk = getOrCreateShortLink('contest', c.id, cl.class_id, u.id, c.code);
      const effOpen = cl.open_at ?? c.open_at;
      const effClose = cl.close_at ?? c.close_at;
      const totalStu = one("SELECT count(*) n FROM members WHERE class_id=? AND status='active'", cl.class_id)?.n || 0;
      const subStu = one(`SELECT count(DISTINCT a.user_id) n FROM attempts a JOIN sets s ON s.id=a.set_id JOIN members m ON m.user_id=a.user_id AND m.class_id=? AND m.status='active' WHERE s.contest_id=? AND a.submitted IS NOT NULL`, cl.class_id, c.id)?.n || 0;
      const remain = Math.max(0, totalStu - subStu);
      return {
        class_id: cl.class_id,
        class_name: cl.class_name,
        class_bracket: fmtClassBracket(cl.class_name, subjectName),
        code: lnk.code,
        disabled: !!lnk.disabled,
        url: `${origin}/b/${lnk.code}`,
        open_at: effOpen,
        open_text: effOpen && effOpen > nowMs ? fmtVnDeadline(effOpen) : '',
        close_at: effClose,
        deadline_text: fmtVnDeadline(effClose),
        unsubmitted_text: `${remain} bạn chưa nộp`,
      };
    });

    const allClsNames = clsList.map(x => x.class_name).join(', ');
    return {
      kind: 'contest',
      target_id: c.id,
      title: stripMd(c.title),
      loai,
      duration_min: durMin,
      shared: {
        code: sharedLink.code,
        disabled: !!sharedLink.disabled,
        url: `${origin}/b/${sharedLink.code}`,
        class_bracket: clsList.length === 1 ? fmtClassBracket(clsList[0].class_name, subjectName) : (allClsNames ? `(${allClsNames.toLocaleUpperCase('vi-VN')})` : '(TẤT CẢ LỚP)'),
        open_text: c.open_at && c.open_at > nowMs ? fmtVnDeadline(c.open_at) : '',
        deadline_text: fmtVnDeadline(c.close_at),
        unsubmitted_text: 'các bạn chưa nộp',
      },
      per_class: perClass,
      templates,
    };
  }

  if (kind === 'essay') {
    const e = one('SELECT e.*, cl.name class_name FROM essays e LEFT JOIN classes cl ON cl.id=e.class_id WHERE e.id=?', targetId);
    if (!e) throw new E('Không tìm thấy bài tự luận.', 404);
    if (u.role !== 'admin' && e.owner !== u.id) throw new E('Bạn không có quyền chia sẻ bài này.', 403);
    const lnk = getOrCreateShortLink('essay', e.id, e.class_id || '', u.id);
    const totalStu = e.class_id ? (one("SELECT count(*) n FROM members WHERE class_id=? AND status='active'", e.class_id)?.n || 0) : 0;
    const subStu = one('SELECT count(DISTINCT user_id) n FROM essay_subs WHERE essay_id=? AND submitted IS NOT NULL', e.id)?.n || 0;
    const item = {
      class_id: e.class_id || '',
      class_name: e.class_name || '',
      class_bracket: fmtClassBracket(e.class_name || 'CÁC LỚP'),
      code: lnk.code,
      disabled: !!lnk.disabled,
      url: `${origin}/b/${lnk.code}`,
      open_text: '',
      deadline_text: fmtVnDeadline(e.due),
      unsubmitted_text: `${Math.max(0, totalStu - subStu)} bạn chưa nộp`,
    };
    return { kind: 'essay', target_id: e.id, title: stripMd(e.title), loai: '(bài tự luận mới)', duration_min: 0, shared: item, per_class: [item], templates };
  }

  if (kind === 'class') {
    const cl = one('SELECT * FROM classes WHERE id=?', targetId);
    if (!cl) throw new E('Không tìm thấy lớp học.', 404);
    if (u.role !== 'admin' && cl.teacher_id !== u.id) throw new E('Bạn không có quyền chia sẻ lớp này.', 403);
    const lnk = getOrCreateShortLink('class', cl.id, cl.id, u.id, cl.code);
    const item = {
      class_id: cl.id,
      class_name: cl.name,
      class_bracket: fmtClassBracket(cl.name),
      code: lnk.code,
      disabled: !!lnk.disabled,
      url: `${origin}/b/${lnk.code}`,
      open_text: '',
      deadline_text: 'Không giới hạn',
      unsubmitted_text: 'các bạn học sinh',
    };
    return { kind: 'class', target_id: cl.id, title: `Lớp ${stripMd(cl.name)}`, loai: '(lớp học)', duration_min: 0, shared: item, per_class: [item], templates };
  }

  if (kind === 'exam_term') {
    const term = one('SELECT * FROM exam_terms WHERE id=?', targetId);
    if (!term) throw new E('Không tìm thấy đợt thi.', 404);
    if (u.role !== 'admin' && term.owner !== u.id) throw new E('Bạn không có quyền chia sẻ đợt thi này.', 403);
    const lnk = getOrCreateShortLink('exam_term', term.id, '', u.id);
    const sessions = all('SELECT subject_name, exam_date, start_time FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date, start_time LIMIT 3', term.id);
    const schedStr = sessions.map(s => `${s.subject_name} (${s.start_time} ${s.exam_date.split('-').reverse().join('/')})`).join('; ') || 'Xem chi tiết trong Lịch thi của tôi';
    const item = {
      class_id: '',
      class_name: term.title,
      class_bracket: fmtClassBracket(term.title),
      code: lnk.code,
      disabled: !!lnk.disabled,
      url: `${origin}/b/${lnk.code}`,
      open_text: '',
      deadline_text: 'Theo lịch thi',
      sched_text: schedStr,
      unsubmitted_text: 'các thí sinh',
    };
    return { kind: 'exam_term', target_id: term.id, title: stripMd(term.title), loai: '(lịch kiểm tra)', duration_min: 0, shared: item, per_class: [item], templates };
  }

  if (kind === 'code_lab') {
    const lab = one('SELECT * FROM code_labs WHERE id=?', targetId);
    if (!lab) throw new E('Không tìm thấy bài thực hành.', 404);
    if (u.role !== 'admin' && lab.owner_id !== u.id) throw new E('Bạn không có quyền chia sẻ bài này.', 403);
    const clsList = all('SELECT c.id class_id, c.name class_name FROM code_lab_classes lc JOIN classes c ON c.id=lc.class_id WHERE lc.lab_id=? ORDER BY c.name', lab.id);
    const sharedLink = getOrCreateShortLink('code_lab', lab.id, '', u.id);
    const perClass = clsList.map(cl => {
      const lnk = getOrCreateShortLink('code_lab', lab.id, cl.class_id, u.id);
      return { class_id: cl.class_id, class_name: cl.class_name, class_bracket: fmtClassBracket(cl.class_name), code: lnk.code, disabled: !!lnk.disabled, url: `${origin}/b/${lnk.code}`, open_text: lab.open_at && lab.open_at > now() ? fmtVnDeadline(lab.open_at) : '', deadline_text: fmtVnDeadline(lab.close_at), unsubmitted_text: 'các bạn chưa nộp' };
    });
    const allClsNames = clsList.map(x => x.class_name).join(', ');
    return {
      kind: 'code_lab', target_id: lab.id, title: stripMd(lab.title), loai: '(bài thực hành code mới)', duration_min: 0,
      shared: { code: sharedLink.code, disabled: !!sharedLink.disabled, url: `${origin}/b/${sharedLink.code}`, class_bracket: clsList.length === 1 ? fmtClassBracket(clsList[0].class_name) : `(${(allClsNames || 'CÁC LỚP').toLocaleUpperCase('vi-VN')})`, open_text: lab.open_at && lab.open_at > now() ? fmtVnDeadline(lab.open_at) : '', deadline_text: fmtVnDeadline(lab.close_at), unsubmitted_text: 'các bạn chưa nộp' },
      per_class: perClass, templates,
    };
  }

  throw new E('Loại liên kết không hỗ trợ.', 400);
}

export function shortLinkToggle(u, d = {}) {
  const code = String(d.code || '').trim().toUpperCase();
  const lnk = one('SELECT * FROM short_links WHERE code=?', code);
  if (!lnk) throw new E('Không tìm thấy đường dẫn ngắn.', 404);
  if (u.role !== 'admin' && lnk.owner_id !== u.id) throw new E('Bạn không có quyền tắt/bật đường dẫn này.', 403);
  const dis = d.disabled ? 1 : 0;
  run('UPDATE short_links SET disabled=? WHERE code=?', dis, code);
  log(u, dis ? 'tắt link ngắn Zalo' : 'bật lại link ngắn Zalo', code);
  return { ok: true, code, disabled: !!dis };
}

/* ---------- Trang máy chủ /b/[mã] (Mục D & E: OG tags cho Zalo + Điều hướng thông minh sau đăng nhập) ---------- */
const rateMap = new Map();
function checkRate(ip) {
  const k = String(ip || 'unknown');
  const t = now();
  const arr = (rateMap.get(k) || []).filter(x => t - x < 60_000);
  if (arr.length >= 40) return false;
  arr.push(t);
  rateMap.set(k, arr);
  return true;
}

function renderLandingHtml({ ogTitle, ogDesc, ogUrl, badge, title, classLabel, deadlineLabel, bodyText, ctaHref, ctaLabel, statusNote }) {
  const t = escHtml(ogTitle);
  const d = escHtml(ogDesc);
  const u = escHtml(ogUrl);
  return `<!doctype html>
<html lang="vi"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${t} — EduMax</title>
<meta name="description" content="${d}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="EduMax">
<meta property="og:locale" content="vi_VN">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${u}">
<meta property="og:image" content="https://edumax.id.vn/og-edumax-v1.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<link rel="icon" href="/favicon.png" type="image/png">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f4f7fb;color:#142133;min-height:100vh;display:grid;place-items:center;padding:20px}
.box{width:min(480px,100%);background:#fff;border:1px solid #d9e2ec;border-radius:18px;padding:26px 24px;box-shadow:0 12px 32px rgba(29,78,137,.08)}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:16px}.brand img{width:40px;height:40px;border-radius:10px}.brand b{color:#1D4E89;font-size:18px}
.bdg{display:inline-block;padding:4px 10px;border-radius:999px;background:#e6f0fa;color:#1D4E89;font-size:13px;font-weight:700;margin-bottom:10px}
h1{font-size:20px;line-height:1.35;margin:0 0 12px;color:#0f172a;word-break:break-word}
.meta{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;margin-bottom:16px;font-size:14.5px;line-height:1.6}
.meta div{margin:2px 0}.note{background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;border-radius:12px;padding:12px 14px;margin-bottom:16px;font-size:14px;line-height:1.5}
.btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:46px;padding:10px 18px;border-radius:12px;background:#1D4E89;color:#fff;font-weight:700;font-size:15.5px;text-decoration:none;border:0;cursor:pointer}
.btn:hover{background:#163d6b}.ph{margin-top:16px;padding-top:14px;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b;line-height:1.5}
</style>
</head><body>
<main class="box">
  <div class="brand"><img src="/logo.png" alt="EduMax"><b>EduMax</b></div>
  ${badge ? `<span class="bdg">${escHtml(badge)}</span>` : ''}
  <h1>${escHtml(title)}</h1>
  ${(classLabel || deadlineLabel) ? `<div class="meta">${classLabel ? `<div><b>Lớp:</b> ${escHtml(classLabel)}</div>` : ''}${deadlineLabel ? `<div><b>Thời hạn:</b> ${escHtml(deadlineLabel)}</div>` : ''}</div>` : ''}
  ${statusNote ? `<div class="note">${escHtml(statusNote)}</div>` : ''}
  ${bodyText ? `<p style="font-size:14.5px;line-height:1.55;color:#334155;margin:0 0 16px">${escHtml(bodyText)}</p>` : ''}
  ${ctaHref ? `<a class="btn" id="goBtn" href="${escHtml(ctaHref)}">${escHtml(ctaLabel || 'Tiếp tục')}</a>` : ''}
  <p class="ph">Phụ huynh xem kết quả của con bằng link riêng do thầy/cô cấp.</p>
</main>
</body></html>`;
}

/** Xử lý GET /b/[code]: trả về { status, redirect?, html?, headers }. */
export function handleShortLinkRequest(rawCode, user, ip, reqHost = '') {
  const hdrs = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
  if (!checkRate(ip)) {
    return { status: 429, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Quá nhiều yêu cầu', ogDesc: 'Vui lòng thử lại sau ít phút.', ogUrl: 'https://edumax.id.vn/', title: 'Bạn mở đường dẫn quá nhanh', statusNote: 'Vui lòng đợi 1 phút rồi thử lại.' }) };
  }
  const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const lnk = code ? one('SELECT * FROM short_links WHERE code=?', code) : null;
  const origin = resolveBaseOrigin(reqHost);
  const ogUrl = `${origin}/b/${code}`;

  if (!lnk || lnk.disabled) {
    return {
      status: 404,
      headers: hdrs,
      html: renderLandingHtml({
        ogTitle: 'Đường dẫn không còn hiệu lực',
        ogDesc: 'Đường dẫn bài tập này đã bị tắt hoặc không tồn tại trên EduMax.',
        ogUrl,
        badge: 'EduMax',
        title: lnk?.disabled ? 'Đường dẫn này đã được giáo viên tạm tắt' : 'Không tìm thấy bài tập theo đường dẫn này',
        statusNote: 'Hãy liên hệ thầy/cô hoặc đăng nhập EduMax để xem danh sách bài tập của lớp.',
        ctaHref: '/#/dang-nhap',
        ctaLabel: 'Mở EduMax',
      }),
    };
  }

  const nowMs = now();
  const fullUser = user && user.status === 'active' && !user.must_change;

  if (lnk.kind === 'contest') {
    const c = one('SELECT * FROM contests WHERE id=?', lnk.target_id);
    if (!c) {
      return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Bài tập đã bị xóa', ogDesc: 'Bài tập này không còn trên EduMax.', ogUrl, title: 'Bài tập này đã bị xóa', statusNote: 'Nội dung này không còn tồn tại.', ctaHref: '/#/hom-nay', ctaLabel: 'Về EduMax' }) };
    }
    const ccRows = all('SELECT cc.class_id, cc.open_at, cc.close_at, cl.name class_name FROM contest_classes cc JOIN classes cl ON cl.id=cc.class_id WHERE cc.contest_id=? ORDER BY cl.name', c.id);
    const clsList = ccRows.length ? ccRows : (c.class_id ? all('SELECT id class_id, name class_name, NULL open_at, NULL close_at FROM classes WHERE id=?', c.class_id) : []);
    const targetCls = lnk.class_id ? clsList.find(x => x.class_id === lnk.class_id) : null;
    const classLabel = targetCls ? targetCls.class_name : (clsList.map(x => x.class_name).join(', ') || 'Mọi học sinh có mã');
    const effOpen = targetCls?.open_at ?? c.open_at;
    const effClose = targetCls?.close_at ?? c.close_at;
    const deadlineLabel = fmtVnDeadline(effClose);
    const ogTitle = `${c.title} — ${classLabel}`;
    const ogDesc = `Thời hạn: ${deadlineLabel}. Mở link để vào làm bài trên EduMax.`;

    // Đã đăng nhập đầy đủ
    if (fullUser) {
      if (user.role === 'admin' || c.owner === user.id) {
        return { status: 302, headers: { ...hdrs, Location: `/#/ky-thi/${c.id}` } };
      }
      if (user.role === 'student') {
        const allowedIds = clsList.map(x => x.class_id);
        if (allowedIds.length) {
          const inCls = one(`SELECT 1 FROM members WHERE user_id=? AND status='active' AND class_id IN (${allowedIds.map(() => '?').join(',')})`, user.id, ...allowedIds);
          if (!inCls) {
            return { status: 403, headers: hdrs, html: renderLandingHtml({ ogTitle, ogDesc, ogUrl, badge: 'Không thuộc lớp được giao', title: c.title, classLabel, deadlineLabel, statusNote: `Bài này giao cho lớp ${classLabel}. Tài khoản hiện tại không thuộc lớp này.`, ctaHref: '/#/ky-thi', ctaLabel: 'Xem bài của lớp mình' }) };
          }
        }
        // Đã nộp -> mở kết quả
        const subAtt = one(`SELECT a.id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE s.contest_id=? AND a.user_id=? AND a.submitted IS NOT NULL ORDER BY a.submitted DESC LIMIT 1`, c.id, user.id);
        if (subAtt && (c.closed || (effClose && effClose < nowMs))) {
          return { status: 302, headers: { ...hdrs, Location: `/#/ket-qua/${subAtt.id}` } };
        }
        if (effOpen && effOpen > nowMs) {
          return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle, ogDesc, ogUrl, badge: 'Chưa đến giờ mở bài', title: c.title, classLabel, deadlineLabel, statusNote: `Bài sẽ mở lúc ${fmtVnDeadline(effOpen)}. Em hãy quay lại đúng giờ nhé!`, ctaHref: '/#/ky-thi', ctaLabel: 'Xem danh sách bài' }) };
        }
        if (c.closed || (effClose && effClose < nowMs)) {
          return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle, ogDesc, ogUrl, badge: 'Đã hết hạn', title: c.title, classLabel, deadlineLabel, statusNote: 'Bài tập này đã đóng hoặc hết thời hạn làm bài.', ctaHref: '/#/ky-thi', ctaLabel: 'Xem bài khác' }) };
        }
        return { status: 302, headers: { ...hdrs, Location: `/#/vao-thi/${c.code}` } };
      }
    }

    // Chưa đăng nhập (hoặc cần đổi mật khẩu lần đầu): trang giới thiệu + nút đăng nhập quay thẳng về bài
    const nextPath = `/vao-thi/${c.code}`;
    let statusNote = '';
    if (effOpen && effOpen > nowMs) statusNote = `Bài chưa mở. Giờ mở bài: ${fmtVnDeadline(effOpen)}.`;
    else if (c.closed || (effClose && effClose < nowMs)) statusNote = 'Bài này đã hết hạn làm bài. Nếu đã nộp, em đăng nhập để xem kết quả.';

    return {
      status: 200,
      headers: hdrs,
      html: renderLandingHtml({
        ogTitle,
        ogDesc,
        ogUrl,
        badge: 'Bài tập trên EduMax',
        title: c.title,
        classLabel,
        deadlineLabel,
        statusNote,
        ctaHref: `/#/dang-nhap?next=${encodeURIComponent(nextPath)}`,
        ctaLabel: 'Đăng nhập để làm bài',
      }),
    };
  }

  if (lnk.kind === 'essay') {
    const e = one('SELECT e.*, cl.name class_name FROM essays e LEFT JOIN classes cl ON cl.id=e.class_id WHERE e.id=?', lnk.target_id);
    if (!e) return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Bài tự luận đã bị xóa', ogDesc: 'Không còn trên EduMax.', ogUrl, title: 'Bài tự luận này đã bị xóa', statusNote: 'Nội dung này không còn tồn tại.', ctaHref: '/#/hom-nay', ctaLabel: 'Về EduMax' }) };
    const classLabel = e.class_name || 'Lớp học';
    const deadlineLabel = fmtVnDeadline(e.due);
    const nextPath = `/tu-luan/${e.id}`;
    if (fullUser) {
      if (user.role === 'admin' || e.owner === user.id) return { status: 302, headers: { ...hdrs, Location: `/#${nextPath}` } };
      if (e.class_id && !one("SELECT 1 FROM members WHERE class_id=? AND user_id=? AND status='active'", e.class_id, user.id)) {
        return { status: 403, headers: hdrs, html: renderLandingHtml({ ogTitle: e.title, ogDesc: `Bài tự luận lớp ${classLabel}`, ogUrl, badge: 'Không thuộc lớp được giao', title: e.title, classLabel, deadlineLabel, statusNote: `Bài này giao cho lớp ${classLabel}.`, ctaHref: '/#/tu-luan', ctaLabel: 'Xem bài của lớp mình' }) };
      }
      return { status: 302, headers: { ...hdrs, Location: `/#${nextPath}` } };
    }
    return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle: `${e.title} — ${classLabel}`, ogDesc: `Hạn nộp: ${deadlineLabel}`, ogUrl, badge: 'Bài tự luận trên EduMax', title: e.title, classLabel, deadlineLabel, ctaHref: `/#/dang-nhap?next=${encodeURIComponent(nextPath)}`, ctaLabel: 'Đăng nhập để làm bài' }) };
  }

  if (lnk.kind === 'class') {
    const cl = one('SELECT * FROM classes WHERE id=?', lnk.target_id);
    if (!cl) return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Lớp học không tồn tại', ogDesc: 'EduMax', ogUrl, title: 'Lớp học này không còn tồn tại', ctaHref: '/#/hom-nay', ctaLabel: 'Về EduMax' }) };
    const nextPath = `/lop-hoc/${cl.id}`;
    if (fullUser) return { status: 302, headers: { ...hdrs, Location: `/#${nextPath}` } };
    return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle: `Lớp ${cl.name} — EduMax`, ogDesc: `Mở để vào lớp ${cl.name} trên EduMax.`, ogUrl, badge: 'Lớp học EduMax', title: `Lớp ${cl.name}`, classLabel: cl.name, ctaHref: `/#/dang-nhap?next=${encodeURIComponent(nextPath)}`, ctaLabel: 'Đăng nhập để vào lớp' }) };
  }

  if (lnk.kind === 'exam_session') {
    const s = one('SELECT s.*, t.title term_title FROM exam_term_sessions s JOIN exam_terms t ON t.id=s.term_id WHERE s.id=?', lnk.target_id);
    if (!s) return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Buổi thi không tồn tại', ogDesc: 'EduMax', ogUrl, title: 'Buổi thi này đã bị xóa', ctaHref: '/#/thi', ctaLabel: 'Mở Lịch thi' }) };
    const cls = lnk.class_id ? one('SELECT id, name FROM classes WHERE id=?', lnk.class_id) : null;
    const clsLabel = cls?.name || (s.grade ? `Khối ${s.grade}` : 'Lịch thi chung');
    const shortCls = cls ? String(cls.name || '').split(/[-–—]/)[0].trim().toLowerCase() : '';
    const room = shortCls ? all('SELECT name FROM exam_term_rooms WHERE term_id=?', s.term_id).find(r => String(r.name || '').toLowerCase().includes(shortCls)) : null;
    const dateWd = fmtDateWithWeekday(s.exam_date);
    if (fullUser) {
      return { status: 302, headers: { ...hdrs, Location: user.role === 'student' ? '/#/thi' : '/#/thi?tab=lich-thi' } };
    }
    const ogTitle = `Lịch thi ${s.subject_name} — ${clsLabel}`;
    const ogDesc = `${s.start_time} ${dateWd} · Có mặt ${s.arrive_time} · ${s.duration_min} phút${room ? ` · Phòng ${room.name}` : ''}. Đăng nhập xem SBD và chỗ ngồi.`;
    return {
      status: 200,
      headers: hdrs,
      html: renderLandingHtml({
        ogTitle,
        ogDesc,
        ogUrl,
        badge: s.term_title || 'Lịch thi EduMax',
        title: `Lịch thi môn ${s.subject_name}`,
        classLabel: clsLabel,
        deadlineLabel: `${s.start_time} ${dateWd} (Có mặt ${s.arrive_time} · ${s.duration_min} phút${room ? ` · Phòng ${room.name}` : ''})`,
        bodyText: 'Đăng nhập bằng tài khoản học sinh để xem Số báo danh, phòng thi và sơ đồ chỗ ngồi của riêng em.',
        ctaHref: `/#/dang-nhap?next=${encodeURIComponent('/thi')}`,
        ctaLabel: 'Đăng nhập xem SBD & chỗ ngồi của em',
      }),
    };
  }

  if (lnk.kind === 'exam_term') {
    const term = one('SELECT * FROM exam_terms WHERE id=?', lnk.target_id);
    if (!term) return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Lịch thi không tồn tại', ogDesc: 'EduMax', ogUrl, title: 'Đợt thi này không còn tồn tại', ctaHref: '/#/hom-nay', ctaLabel: 'Về EduMax' }) };
    const nextPath = '/thi';
    if (fullUser) return { status: 302, headers: { ...hdrs, Location: `/#${nextPath}` } };
    return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle: `${term.title} — Lịch thi EduMax`, ogDesc: 'Đăng nhập để xem lịch thi, phòng thi và chỗ ngồi của em.', ogUrl, badge: 'Lịch thi EduMax', title: term.title, bodyText: 'Đăng nhập để xem ngày giờ thi, phòng thi và vị trí chỗ ngồi của riêng em.', ctaHref: `/#/dang-nhap?next=${encodeURIComponent(nextPath)}`, ctaLabel: 'Đăng nhập xem lịch thi của tôi' }) };
  }

  if (lnk.kind === 'code_lab') {
    const lab = one('SELECT * FROM code_labs WHERE id=?', lnk.target_id);
    if (!lab) return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'Bài thực hành đã bị xóa', ogDesc: 'EduMax', ogUrl, title: 'Bài thực hành này đã bị xóa', ctaHref: '/code/', ctaLabel: 'Mở Phòng code' }) };
    const nextPath = `/code/?lab=${encodeURIComponent(lab.id)}`;
    if (fullUser) return { status: 302, headers: { ...hdrs, Location: nextPath } };
    return { status: 200, headers: hdrs, html: renderLandingHtml({ ogTitle: `${lab.title} — Phòng code EduMax`, ogDesc: `Thời hạn: ${fmtVnDeadline(lab.close_at)}`, ogUrl, badge: 'Bài thực hành Phòng code', title: lab.title, deadlineLabel: fmtVnDeadline(lab.close_at), ctaHref: `/#/dang-nhap?next=${encodeURIComponent('/phong-code')}`, ctaLabel: 'Đăng nhập để làm bài thực hành' }) };
  }

  return { status: 404, headers: hdrs, html: renderLandingHtml({ ogTitle: 'EduMax', ogDesc: 'Không tìm thấy nội dung', ogUrl, title: 'Không tìm thấy đường dẫn', ctaHref: '/#/hom-nay', ctaLabel: 'Về EduMax' }) };
}


/* ---------- Bổ sung: Gửi lịch thi vào Zalo (theo từng buổi hoặc cả đợt, khóa giờ < 06:00 hoặc >= 21:00) ---------- */
function fmtDateWithWeekday(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return String(isoDate || '');
  const d = new Date(`${isoDate}T12:00:00+07:00`);
  const wd = VN_DAYS[d.getUTCDay()];
  const [y, m, day] = isoDate.split('-');
  return `${wd}, ${day}/${m}/${y}`;
}

function isOddSchedTime(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return false;
  const h = Number(m[1]);
  return h < 6 || h >= 21;
}

export const EXAM_ZALO_TEMPLATES = [
  {
    key: 'exam_new',
    name: 'Lịch thi mới',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, lịch kiểm tra môn {môn} trên edumax.id.vn:\n\n• Thời gian thi: {giờ thi}\n• Giờ có mặt: {giờ có mặt}\n• Thời gian làm bài: {thời lượng}\n• Phòng thi: {phòng}\n• Xem lịch & SBD của em: {link}\n\nCác bạn chuẩn bị đầy đủ và có mặt đúng giờ nhé!`,
  },
  {
    key: 'exam_remind_1d',
    name: 'Nhắc trước 1 ngày',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý, ngày mai có buổi kiểm tra môn {môn}:\n\n• Thời gian thi: {giờ thi}\n• Giờ có mặt: {giờ có mặt}\n• Thời gian làm bài: {thời lượng}\n• Phòng thi: {phòng}\n• Xem phòng & chỗ ngồi của em: {link}\n\nCác bạn ôn tập tốt, ngủ sớm và đến đúng giờ nhé!`,
  },
  {
    key: 'exam_fix',
    name: 'Đính chính lịch',
    body: `Quý phụ huynh và các bạn học sinh lớp {lớp} chú ý ĐÍNH CHÍNH lịch kiểm tra môn {môn}:\n\n• Giờ cũ: {giờ cũ}\n• Giờ mới: {giờ mới}\n• Giờ có mặt mới: {giờ có mặt}\n• Thời gian làm bài: {thời lượng}\n• Phòng thi: {phòng}\n• Xem lịch cập nhật: {link}\n\nCác bạn cập nhật theo giờ mới để không bị nhầm nhé!`,
  },
];

export function zaloExamScheduleInfo(u, d = {}, reqHost = '') {
  if (u.role !== 'admin' && u.role !== 'teacher') throw new E('Chỉ giáo viên và quản trị viên mới tạo tin lịch thi Zalo.', 403);
  const termId = String(d.term_id || '').trim();
  const sessId = String(d.session_id || '').trim();
  const term = one('SELECT * FROM exam_terms WHERE id=?', termId);
  if (!term) throw new E('Không tìm thấy đợt thi.', 404);
  if (u.role !== 'admin' && term.owner !== u.id) throw new E('Bạn không có quyền chia sẻ đợt thi này.', 403);

  const sessions = sessId
    ? all('SELECT * FROM exam_term_sessions WHERE id=? AND term_id=?', sessId, term.id)
    : all('SELECT * FROM exam_term_sessions WHERE term_id=? ORDER BY exam_date ASC, start_time ASC', term.id);
  if (!sessions.length) throw new E('Đợt thi này chưa có buổi thi nào.', 400);

  const termClassIds = (() => { try { return JSON.parse(term.class_ids || '[]'); } catch { return []; } })();
  const allClasses = all('SELECT id, name FROM classes').reduce((m, c) => (m.set(c.id, c), m), new Map());
  const rooms = all('SELECT id, name FROM exam_term_rooms WHERE term_id=? ORDER BY name', term.id);
  const origin = resolveBaseOrigin(reqHost);

  const items = [];
  for (const s of sessions) {
    const sessClassIds = (() => { try { return JSON.parse(s.class_ids || '[]'); } catch { return []; } })();
    const targetClsIds = (s.scope === 'class' && sessClassIds.length) ? sessClassIds : (termClassIds.length ? termClassIds : ['']);

    for (const cid of targetClsIds) {
      const cls = cid ? allClasses.get(cid) : null;
      const clsName = cls?.name || (s.grade ? `Khối ${s.grade}` : 'Toàn đợt thi');
      const shortCls = cls ? String(cls.name || '').split(/[-–—]/)[0].trim().toLowerCase() : '';
      const room = (shortCls && rooms.find(r => String(r.name || '').toLowerCase().includes(shortCls)))
        || (rooms.length === 1 ? rooms[0] : null);
      const lnk = getOrCreateShortLink('exam_session', s.id, cid || '', u.id);
      const dateWd = fmtDateWithWeekday(s.exam_date);
      const odd = isOddSchedTime(s.start_time) || isOddSchedTime(s.arrive_time);
      items.push({
        session_id: s.id,
        class_id: cid || '',
        class_name: clsName,
        class_bracket: fmtClassBracket(clsName, s.subject_name),
        subject_name: s.subject_name,
        exam_date: s.exam_date,
        date_weekday: dateWd,
        start_time: s.start_time,
        arrive_time: s.arrive_time,
        time_full: `${s.start_time} ${dateWd}`,
        duration_min: Number(s.duration_min) || 60,
        room_name: room?.name || 'Xem phòng khi đăng nhập edumax.id.vn',
        odd_time: odd,
        code: lnk.code,
        disabled: !!lnk.disabled,
        url: `${origin}/b/${lnk.code}`,
      });
    }
  }

  return {
    term_id: term.id,
    term_title: stripMd(term.title),
    items,
    templates: EXAM_ZALO_TEMPLATES,
  };
}
