// Bảng tiêu chí (rubric) và các tính năng quanh việc chấm tự luận / thực hành /
// sản phẩm: chấm theo tiêu chí, nhận xét, nộp lại, tự đánh giá, đánh giá chéo,
// hồ sơ học tập. Mọi điểm tiêu chí lưu theo XU (số nguyên, 1 điểm = 100 xu)
// nên tổng điểm là phép cộng số nguyên, không lệch do số thực.
import { unzip } from './docx.mjs';

export const toCents = v => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : null; };
export const fromCents = c => c / 100;
/** Chuỗi hiển thị điểm: 2,5 thay vì 2.5, bỏ .00 ở cuối. */
export const fmtCents = c => { const s = (c / 100).toFixed(2).replace(/\.?0+$/, ''); return s.replace('.', ','); };
export const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const nid = () => 'r' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/** Chuẩn hóa và kiểm tra một mẫu bảng tiêu chí. Điểm mức nhập theo điểm
 * (ví dụ 1,5) được đổi sang xu nguyên. Ném lỗi với thông điệp tiếng Việt. */
export function cleanRubric(d) {
  const title = String(d?.title || '').normalize('NFC').trim();
  if (!title) throw new Error('Vui lòng nhập tên bảng tiêu chí.');
  if (title.length > 200) throw new Error('Tên bảng tiêu chí quá dài (tối đa 200 ký tự).');
  const list = d?.criteria;
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new Error('Bảng tiêu chí cần từ 1 đến 20 tiêu chí.');
  const criteria = list.map(c => {
    const t = String(c?.title || '').normalize('NFC').trim();
    if (!t) throw new Error('Mỗi tiêu chí cần có tên.');
    if (t.length > 200) throw new Error('Tên tiêu chí quá dài (tối đa 200 ký tự).');
    const lv = c?.levels;
    if (!Array.isArray(lv) || lv.length < 2 || lv.length > 6) throw new Error(`Tiêu chí “${t}” cần từ 2 đến 6 mức.`);
    const levels = lv.map(l => {
      const label = String(l?.label || '').normalize('NFC').trim();
      if (!label) throw new Error(`Tiêu chí “${t}” có mức chưa đặt tên.`);
      const pts = toCents(l?.pts);
      if (pts === null || pts < 0 || pts > 1000) throw new Error(`Điểm của mức “${label}” phải từ 0 đến 10.`);
      return { id: /^[\w-]{6,40}$/.test(l?.id || '') ? l.id : nid(), label: label.slice(0, 60), desc: String(l?.desc || '').normalize('NFC').trim().slice(0, 1000), pts };
    });
    const mx = Math.max(...levels.map(l => l.pts));
    if (mx === 0) throw new Error(`Tiêu chí “${t}” cần ít nhất một mức có điểm lớn hơn 0.`);
    return { id: /^[\w-]{6,40}$/.test(c?.id || '') ? c.id : nid(), title: t, levels };
  });
  const max = criteria.reduce((a, c) => a + Math.max(...c.levels.map(l => l.pts)), 0);
  if (max > 1000) throw new Error(`Tổng điểm tối đa của bảng là ${fmtCents(max)}, vượt quá 10 điểm.`);
  return { title, criteria, max };
}
/** Tổng điểm tối đa của một mẫu (xu). */
export const rubricMax = r => r.criteria.reduce((a, c) => a + Math.max(...c.levels.map(l => l.pts)), 0);
/** Tính điểm từ các mức đã chọn: picked = {criterionId: levelId}.
 * Trả về {total (xu), per: [{criterionId, levelId, pts}]}. Ném lỗi nếu
 * thiếu tiêu chí hoặc mức không thuộc bảng. */
export function scoreRubric(rubric, picked) {
  const per = [];
  for (const c of rubric.criteria) {
    const lv = c.levels.find(l => l.id === picked?.[c.id]);
    if (!lv) throw new Error(`Chưa chọn mức cho tiêu chí “${c.title}”.`);
    per.push({ criterionId: c.id, levelId: lv.id, pts: lv.pts });
  }
  return { total: per.reduce((a, p) => a + p.pts, 0), per };
}

/* ---------- Đọc bảng tiêu chí từ Excel / CSV ----------
 * Định dạng bảng: 4 cột Tiêu chí | Mức | Mô tả mức | Điểm mức.
 * Một tiêu chí lặp lại ở nhiều dòng, mỗi dòng là một mức. */
function rowsFromXlsx(buf) {
  const z = unzip(buf), wb = z.get('xl/workbook.xml'); if (!wb) throw new Error('xlsx');
  const rels = {}, r = z.get('xl/_rels/workbook.xml.rels');
  const relXml = r ? r().toString('utf8') : '';
  for (const m of relXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) rels[m[1]] = m[2];
  const wbXml = wb().toString('utf8');
  const sheetId = /<sheet[^>]*r:id="([^"]+)"/.exec(wbXml)?.[1];
  const target = rels[sheetId] || 'worksheets/sheet1.xml';
  const sheet = z.get(target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''));
  if (!sheet) throw new Error('xlsx');
  const shared = z.get('xl/sharedStrings.xml');
  const strs = shared ? [...shared().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => m[1].replace(/<[^>]+>/g, '')) : [];
  const xml = sheet().toString('utf8');
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    // Thuộc tính t="s" có thể đứng sau r="A1" nên tách thẻ <c> trước rồi mới đọc t;
    // ô trống bị bỏ qua trong file thật nên đặt giá trị theo đúng chữ cột.
    const cells = [...rm[1].matchAll(/<c\b([^>]*)>(?:<v>([^<]*)<\/v>|<is>([\s\S]*?)<\/is>)?<\/c>/g)];
    const row = []; let pos = 0;
    for (const [, attrs, v, is] of cells) {
      const t = /t="(\w+)"/.exec(attrs)?.[1];
      const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const ci = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : pos;
      pos = ci + 1;
      row[ci] = t === 's' ? (strs[+v] ?? '') : t === 'inlineStr' ? (is || '').replace(/<[^>]+>/g, '') : (v ?? '');
    }
    rows.push(row);
  }
  return rows;
}
const decodeEnt = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export function parseRubricRows(rows) {
  const head = (rows[0] || []).map(c => String(c || '').normalize('NFC').trim().toLowerCase());
  const hasHead = head.some(h => /tiêu chí|tieu chi/.test(h)) && head.some(h => /mức|muc/.test(h));
  const body = (hasHead ? rows.slice(1) : rows).map(r => r.map(c => decodeEnt(String(c ?? '').normalize('NFC').trim())));
  const byTitle = new Map();
  for (const [t, label, desc, pts] of body) {
    if (!t && !label) continue;
    if (!t || !label) throw new Error('Mỗi dòng cần có đủ tên tiêu chí và tên mức.');
    const p = toCents(String(pts || '').replace(',', '.'));
    if (p === null || p < 0 || p > 1000) throw new Error(`Điểm của mức “${label}” chưa hợp lệ (cần từ 0 đến 10).`);
    if (!byTitle.has(t)) byTitle.set(t, []);
    // p đã là xu; cleanRubric() nhận điểm nên chia lại cho 100 (tránh đổi 2 lần).
    byTitle.get(t).push({ label: label.slice(0, 60), desc: (desc || '').slice(0, 1000), pts: p / 100 });
  }
  if (!byTitle.size) throw new Error('Chưa nhận ra tiêu chí nào. Mỗi dòng cần có: Tiêu chí, Mức, Mô tả mức, Điểm mức.');
  const criteria = [...byTitle.entries()].map(([title, levels]) => ({ title: title.slice(0, 200), levels }));
  return cleanRubric({ title: 'Bảng tiêu chí nhập từ file', criteria });
}
export function parseRubricXlsx(buf) { return parseRubricRows(rowsFromXlsx(buf)); }
export function parseRubricCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  const splitLine = l => { const s = l.includes('\t') ? '\t' : l.includes(';') ? ';' : ','; return l.split(s).map(x => x.trim().replace(/^"|"$/g, '')); };
  return parseRubricRows(lines.map(splitLine));
}

/** Điểm tối đa (xu) của một câu tự luận trong đề thi trắc nghiệm: câu ghi điểm
 * riêng thì giữ nguyên; câu chưa ghi điểm chia đều phần còn lại của nhóm —
 * cùng quy tắc với essayMaxes() trong grading.mjs, nhưng trả về số xu nguyên
 * để so khớp với tổng điểm tối đa của bảng tiêu chí. */
export function essayQuestionMaxCents(qs, groups, qid) {
  const gkey = q => q.type + (q.branch && q.branch !== 'common' ? '_' + q.branch : '');
  const cents = v => BigInt(Math.round(Number(v || 0) * 100));
  const q = qs.find(x => x.id === qid); if (!q) return 0;
  const list = qs.filter(x => x.type === 'essay' && gkey(x) === gkey(q));
  const tot = cents(groups[gkey(q)] || 0);
  if (q.pts != null) return Number(cents(q.pts));
  const assigned = list.filter(x => x.pts != null);
  const sumA = assigned.reduce((a, x) => a + cents(x.pts), 0n);
  const rest = list.filter(x => x.pts == null);
  const rem = tot - sumA > 0n ? tot - sumA : 0n;
  if (!rest.length) return 0;
  return Math.round(Number(rem) / rest.length);
}

/** Xáo trộn mảng (Fisher–Yates) để chia bài chéo ngẫu nhiên. */
export function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** Mã ẩn danh cho bài được giao chấm chéo: Bài 1, Bài 2… theo thứ tự nộp. */
export const peerCode = i => 'Bài ' + (i + 1);

/** Xuất hồ sơ học tập ra file HTML in được. Mọi nội dung do học sinh nhập
 * đều được thoát ký tự nên mã HTML chèn vào không chạy được. */
export function portfolioHtml(p, ownerName) {
  const items = Array.isArray(p.items) ? p.items : [];
  const rows = items.map((it, i) => `<section class="item"><h2>${i + 1}. ${escHtml(it.title || 'Sản phẩm')}</h2>${it.meta ? `<p class="meta">${escHtml(it.meta)}</p>` : ''}${it.note ? `<p class="note"><b>Suy ngẫm:</b> ${escHtml(it.note)}</p>` : ''}${it.text ? `<blockquote>${escHtml(it.text)}</blockquote>` : ''}</section>`).join('\n');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Hồ sơ học tập — ${escHtml(ownerName)}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#10233d;line-height:1.6}h1{font-size:26px;border-bottom:3px solid #0b4fa8;padding-bottom:8px}.item{margin:28px 0}.meta{color:#555;font-size:14px}.note{background:#f3faff;border-left:4px solid #38bdf8;padding:10px 14px}blockquote{white-space:pre-wrap;background:#fafafa;border:1px solid #ddd;padding:12px 14px;margin:12px 0}@media print{body{margin:0}}</style></head><body><h1>Hồ sơ học tập — ${escHtml(ownerName)}</h1>${p.title ? `<p><b>${escHtml(p.title)}</b></p>` : ''}${p.reflection ? `<p>${escHtml(p.reflection)}</p>` : ''}${rows || '<p>Chưa chọn sản phẩm nào.</p>'}<p class="meta">Xuất từ EduMax · edumax.id.vn</p></body></html>`;
}
