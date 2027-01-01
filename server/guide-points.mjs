// Hướng dẫn chấm đã sửa theo từng ý — Chấm hàng loạt P1 (30/12).
// Giáo viên sửa một lần (text/điểm/từ khóa từng ý), dùng cho cả lớp: bản đã
// lưu trong bảng guide_points thắng hướng dẫn gốc của câu. Tổng các ý phải
// bằng điểm tối đa của câu — lệch thì NÉM LỖI nêu chênh lệch, KHÔNG lưu.
// Quyền: giáo viên sở hữu kỳ thi/bài tự luận hoặc admin (kiểm ở đây, bằng
// owner của contests/essays — không dựa vào ẩn giao diện).
import { one, run, now } from './db.mjs';
import { E } from './auth.mjs';
import { parseGuide, extractKeywords } from './suggest.mjs';

const fmtVn = n => String(Math.round(n * 100) / 100).replace('.', ',');

/** Quyền đọc/ghi hướng dẫn chấm của một kỳ thi (kind 'attempt', target là
 *  contest id) hoặc bài tự luận (kind 'essay', target là essay id). */
export function canGuide(u, kind, targetId) {
  if (!u || !targetId) return false;
  if (u.role === 'admin') return true;
  if (kind === 'attempt') {
    const r = one('SELECT owner FROM contests WHERE id=?', targetId);
    return !!r && r.owner === u.id;
  }
  if (kind === 'essay') {
    const r = one('SELECT owner FROM essays WHERE id=?', targetId);
    return !!r && r.owner === u.id;
  }
  return false;
}

/** Điểm tối đa của câu, tra từ dữ liệu gốc (chống client gửi max sai).
 *  Bài tự luận: q.max trong essays.questions. Kỳ thi: max theo thang đề
 *  phức tạp nên trả null — caller dùng max client gửi kèm kiểm khoảng. */
export function maxOfQuestion(kind, targetId, qid) {
  if (kind === 'essay') {
    const e = one('SELECT questions FROM essays WHERE id=?', targetId);
    if (!e) return null;
    try {
      const q = JSON.parse(e.questions || '[]').find(x => x.id === qid);
      return q ? Number(q.max) || null : null;
    } catch { return null; }
  }
  return null;
}

/** Chuẩn hoá điểm từng ý do client gửi: [{id, text, pts, keywords:[{terms}]}].
 *  keywords chấp nhận cả dạng phẳng ["khóa chính", ...] → {terms:[...]}. */
export function normalizeGuidePoints(points, max) {
  if (!Array.isArray(points) || !points.length) throw new E('Hướng dẫn chấm cần ít nhất một ý.');
  if (points.length > 20) throw new E('Hướng dẫn chấm tối đa 20 ý.');
  const out = points.map((p, i) => {
    const text = String(p?.text ?? '').trim().slice(0, 500);
    if (!text) throw new E(`Ý ${i + 1} chưa có nội dung.`);
    const pts = Number(p?.pts);
    if (!Number.isFinite(pts) || pts <= 0 || pts > max) throw new E(`Điểm ý ${i + 1} phải từ 0 đến ${fmtVn(max)}.`);
    let kws = Array.isArray(p?.keywords) ? p.keywords : [];
    kws = kws.map(k => {
      if (typeof k === 'string') return { terms: [k] };
      const terms = (Array.isArray(k?.terms) ? k.terms : [k?.display || '']).map(t => String(t).trim()).filter(Boolean).slice(0, 6);
      return { terms, display: k?.display || terms[0] || '' };
    }).filter(k => k.terms.length);
    if (!kws.length) kws = extractKeywords(text);
    return { id: 'p' + (i + 1), text, pts: Math.round(pts * 100) / 100, keywords: kws };
  });
  const total = Math.round(out.reduce((a, p) => a + p.pts, 0) * 100) / 100;
  if (Math.abs(total - max) > 0.005) {
    throw new E(`Tổng điểm các ý là ${fmtVn(total)}, lệch ${fmtVn(total - max)} so với điểm tối đa ${fmtVn(max)} — hãy sửa lại cho bằng rồi lưu.`);
  }
  return { points: out, total };
}

/**
 * Lấy hướng dẫn chấm dùng để gợi ý: ưu tiên bản đã lưu, nếu không tách từ
 * hướng dẫn gốc. Trả {points, total, max, valid, warnings, source}.
 */
export function getGuidePoints(kind, targetId, qid, fallbackGuide, max) {
  const row = one('SELECT points FROM guide_points WHERE kind=? AND target_id=? AND question_id=?', kind, targetId, qid);
  if (row) {
    try {
      const points = JSON.parse(row.points);
      const total = Math.round(points.reduce((a, p) => a + (Number(p.pts) || 0), 0) * 100) / 100;
      return { points, total, max, valid: Math.abs(total - max) <= 0.005, warnings: [], source: 'saved' };
    } catch { /* bản lưu hỏng → rơi xuống tách từ hướng dẫn gốc */ }
  }
  const parsed = parseGuide(fallbackGuide || '', max);
  return { points: parsed.points, total: parsed.total, max, valid: parsed.valid, warnings: parsed.warnings, source: 'guide' };
}

/** Lưu hướng dẫn chấm đã sửa. Ném lỗi khi sai quyền, sai max, hoặc tổng lệch. */
export function saveGuidePoints(u, kind, targetId, qid, points, clientMax) {
  if (!canGuide(u, kind, targetId)) throw new E('Không tìm thấy nội dung hoặc bạn không có quyền xem.', 404);
  if (!qid || typeof qid !== 'string') throw new E('Thiếu mã câu hỏi.');
  const dbMax = maxOfQuestion(kind, targetId, qid);
  const max = dbMax ?? Number(clientMax);
  if (!Number.isFinite(max) || max <= 0 || max > 10) throw new E('Điểm tối đa của câu không hợp lệ.');
  if (dbMax !== null && Math.abs(dbMax - Number(clientMax || dbMax)) > 0.005) {
    throw new E(`Điểm tối đa của câu là ${fmtVn(dbMax)}, không phải ${fmtVn(Number(clientMax))}.`);
  }
  const { points: normed, total } = normalizeGuidePoints(points, max);
  run(`INSERT INTO guide_points(kind,target_id,question_id,points,updated,by_id) VALUES(?,?,?,?,?,?)
       ON CONFLICT(kind,target_id,question_id) DO UPDATE SET points=excluded.points,updated=excluded.updated,by_id=excluded.by_id`,
    kind, targetId, qid, JSON.stringify(normed), now(), u.id);
  return { ok: true, total, max };
}
