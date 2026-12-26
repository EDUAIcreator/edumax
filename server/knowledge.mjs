// Bản đồ kiến thức và lộ trình học.
// Cây: môn → khối → chủ đề → yêu cầu cần đạt. Cây dùng chung theo từng
// (môn, khối). Giáo viên nào cũng tạo mới được; chỉ người tạo hoặc quản trị
// viên mới sửa/xóa/gắn (quyết định của Chloe 26/12).
// Mức nắm vững tính lại từ bài làm thật (xem mastery.mjs), không lưu sẵn và
// không dùng để tính điểm chính thức.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { all, one, run, uid, now, tx, FILES } from './db.mjs';
import { E } from './auth.mjs';
import { grade } from './grading.mjs';
import { unzip } from './docx.mjs';
import { masteryOf, STATE_LABEL, explainMastery } from './mastery.mjs';
import { vnDay } from './streak.mjs';

const J = s => JSON.parse(s || 'null');
const DAY = 864e5;
// Chỉ người tạo hoặc quản trị viên mới sửa được một phần của cây.
const canEdit = (u, owner) => u.role === 'admin' || (owner && owner === u.id);
const needEdit = (u, owner) => { if (!canEdit(u, owner)) throw new E('Chỉ người tạo hoặc quản trị viên mới sửa được phần này.'); };
export const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const escXml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ---------- Cây kiến thức ---------- */
export function treeFor(subjectId, grade) {
  return all('SELECT * FROM k_topics WHERE subject_id=? AND grade=? ORDER BY pos, created', subjectId, grade).map(t => ({
    ...t,
    reqs: all('SELECT * FROM k_reqs WHERE topic_id=? ORDER BY pos, created', t.id).map(r => ({
      ...r,
      prereqs: all('SELECT pre_id FROM k_prereq WHERE req_id=?', r.id).map(x => x.pre_id),
    })),
  }));
}
export function listTrees() {
  return all(`SELECT t.subject_id,t.grade,s.name subject,count(DISTINCT t.id) topics,count(r.id) reqs FROM k_topics t JOIN subjects s ON s.id=t.subject_id LEFT JOIN k_reqs r ON r.topic_id=t.id GROUP BY t.subject_id,t.grade ORDER BY s.name,t.grade`, ).map(x => ({ subject_id: x.subject_id, subject: x.subject, grade: x.grade, topics: x.topics, reqs: x.reqs }));
}
export function saveTopic(u, d) {
  const name = String(d.name || '').normalize('NFC').trim();
  if (!name) throw new E('Vui lòng nhập tên chủ đề.');
  if (name.length > 150) throw new E('Tên chủ đề quá dài (tối đa 150 ký tự).');
  const subj = one('SELECT * FROM subjects WHERE id=?', d.subject_id); if (!subj) throw new E('Vui lòng chọn môn học.');
  const grade = Number(d.grade); if (!Number.isInteger(grade) || grade < 6 || grade > 12) throw new E('Khối lớp phải từ 6 đến 12.');
  if (d.id) {
    const t = one('SELECT * FROM k_topics WHERE id=?', d.id); if (!t) throw new E('Không tìm thấy chủ đề.');
    needEdit(u, t.owner);
    run('UPDATE k_topics SET name=? WHERE id=?', name, d.id); return { id: d.id };
  }
  if (all('SELECT id FROM k_topics WHERE subject_id=? AND grade=?', subj.id, grade).some(t => fold(one('SELECT name FROM k_topics WHERE id=?', t.id).name) === fold(name))) throw new E('Chủ đề này đã có trong cây.');
  const pos = (one('SELECT max(pos) m FROM k_topics WHERE subject_id=? AND grade=?', subj.id, grade)?.m ?? -1) + 1;
  const id = uid(); run('INSERT INTO k_topics(id,subject_id,grade,name,pos,owner,created) VALUES(?,?,?,?,?,?,?)', id, subj.id, grade, name, pos, u.id, now());
  return { id };
}
export function deleteTopic(u, id) {
  const t = one('SELECT * FROM k_topics WHERE id=?', id); if (!t) throw new E('Không tìm thấy chủ đề.');
  needEdit(u, t.owner);
  tx(() => { run('DELETE FROM k_topics WHERE id=?', id); }); // k_reqs, k_prereq, k_links xóa theo (ON DELETE CASCADE)
}
export function saveReq(u, d) {
  const name = String(d.name || '').normalize('NFC').trim();
  if (!name) throw new E('Vui lòng nhập yêu cầu cần đạt.');
  if (name.length > 500) throw new E('Yêu cầu cần đạt quá dài (tối đa 500 ký tự).');
  const t = one('SELECT * FROM k_topics WHERE id=?', d.topic_id); if (!t) throw new E('Không tìm thấy chủ đề.');
  if (d.id) {
    const r = one('SELECT * FROM k_reqs WHERE id=?', d.id); if (!r) throw new E('Không tìm thấy yêu cầu cần đạt.');
    needEdit(u, r.owner);
    run('UPDATE k_reqs SET name=? WHERE id=?', name, d.id); return { id: d.id };
  }
  needEdit(u, t.owner); // Thêm yêu cầu vào chủ đề của người khác cũng là sửa cây của họ.
  if (all('SELECT name FROM k_reqs WHERE topic_id=?', t.id).some(r => fold(r.name) === fold(name))) throw new E('Yêu cầu này đã có trong chủ đề.');
  const pos = (one('SELECT max(pos) m FROM k_reqs WHERE topic_id=?', t.id)?.m ?? -1) + 1;
  const id = uid(); run('INSERT INTO k_reqs(id,topic_id,name,pos,owner,created) VALUES(?,?,?,?,?,?)', id, t.id, name, pos, u.id, now());
  return { id };
}
export function deleteReq(u, id) {
  const r = one('SELECT * FROM k_reqs WHERE id=?', id); if (!r) throw new E('Không tìm thấy yêu cầu cần đạt.');
  needEdit(u, r.owner);
  run('DELETE FROM k_reqs WHERE id=?', id); // k_prereq, k_links, k_skips xóa theo
}
/** "Cần học trước": req_id chỉ nên học sau khi pre_id đã vững. */
export function setPrereq(u, reqId, preId) {
  const r = one('SELECT r.*,t.subject_id,t.grade FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id WHERE r.id=?', reqId);
  const p = one('SELECT r.*,t.subject_id,t.grade FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id WHERE r.id=?', preId);
  if (!r || !p) throw new E('Không tìm thấy yêu cầu cần đạt.');
  needEdit(u, r.owner);
  if (reqId === preId) throw new E('Một yêu cầu không thể là điều kiện trước của chính nó.');
  if (r.subject_id !== p.subject_id || r.grade !== p.grade) throw new E('Điều kiện trước phải cùng môn và cùng khối.');
  // Chống vòng lặp: pre_id không được phụ thuộc (gián tiếp) vào req_id.
  const seen = new Set(); let cur = [preId];
  while (cur.length) {
    const x = cur.pop(); if (x === reqId) throw new E('Quan hệ này tạo thành vòng lặp với các điều kiện trước đã có.');
    if (seen.has(x)) continue; seen.add(x);
    cur.push(...all('SELECT pre_id FROM k_prereq WHERE req_id=?', x).map(y => y.pre_id));
  }
  run('INSERT OR IGNORE INTO k_prereq(req_id,pre_id) VALUES(?,?)', reqId, preId);
}
export function delPrereq(u, reqId, preId) { const r = one('SELECT * FROM k_reqs WHERE id=?', reqId); if (!r) throw new E('Không tìm thấy yêu cầu cần đạt.'); needEdit(u, r.owner); run('DELETE FROM k_prereq WHERE req_id=? AND pre_id=?', reqId, preId); }

/* ---------- Nhập từ Excel / CSV ----------
 * Bảng có 5 cột: Môn | Khối | Chủ đề | Yêu cầu cần đạt | Cần học trước.
 * .xlsx đọc trực tiếp bằng bộ giải nén zip sẵn có (server/docx.mjs); .csv
 * nhận văn bản dán từ Excel. Không thêm thư viện. */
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
export function parseCsv(text) {
  const lines = String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new E('Chưa có dữ liệu.');
  const delim = lines[0].split(';').length >= lines[0].split(',').length ? ';' : ',';
  return lines.map(l => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim()); return out;
  });
}
const HKEY = { 'mon': 'subject', 'mon hoc': 'subject', 'khoi': 'grade', 'khoi lop': 'grade', 'lop': 'grade', 'chu de': 'topic', 'yeu cau can dat': 'req', 'yeu cau': 'req', 'can hoc truoc': 'prereq', 'hoc truoc': 'prereq' };
/** Đổi các dòng thô (dòng đầu là tiêu đề) thành bản ghi chuẩn. */
export function rowsToRecords(rows) {
  const hi = rows.findIndex(r => r.some(c => ['mon', 'chu de', 'yeu cau'].includes(fold(c))));
  if (hi < 0) throw new E('Không tìm thấy dòng tiêu đề. Bảng cần có các cột: Môn, Khối, Chủ đề, Yêu cầu cần đạt, Cần học trước.');
  const idx = {};
  rows[hi].forEach((c, i) => { const k = HKEY[fold(c)]; if (k && idx[k] === undefined) idx[k] = i; });
  if (idx.topic === undefined || idx.req === undefined) throw new E('Bảng thiếu cột “Chủ đề” hoặc “Yêu cầu cần đạt”.');
  const records = [], errors = [];
  rows.slice(hi + 1).forEach((r, n) => {
    const g = k => (idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim());
    const req = g('req'); if (!req) return;
    records.push({ subject: g('subject'), grade: g('grade'), topic: g('topic'), req, prereq: g('prereq'), line: hi + n + 2 });
  });
  return { records, errors };
}
export function importRecords(u, records, defaultSubjectId, defaultGrade) {
  let newTopics = 0, newReqs = 0, newPres = 0; const errors = [];
  const subjByName = new Map(all('SELECT id,name FROM subjects').map(s => [fold(s.name), s.id]));
  const topicOf = (subjectId, grade, topicName) => {
    const found = all('SELECT * FROM k_topics WHERE subject_id=? AND grade=?', subjectId, grade).find(t => fold(t.name) === fold(topicName));
    if (found) return found.id;
    const pos = (one('SELECT max(pos) m FROM k_topics WHERE subject_id=? AND grade=?', subjectId, grade)?.m ?? -1) + 1;
    const id = uid(); run('INSERT INTO k_topics(id,subject_id,grade,name,pos,owner,created) VALUES(?,?,?,?,?,?,?)', id, subjectId, grade, topicName, pos, u.id, now());
    newTopics++; return id;
  };
  const reqOf = (topicId, reqName) => {
    const found = all('SELECT * FROM k_reqs WHERE topic_id=?', topicId).find(r => fold(r.name) === fold(reqName));
    if (found) return found.id;
    const pos = (one('SELECT max(pos) m FROM k_reqs WHERE topic_id=?', topicId)?.m ?? -1) + 1;
    const id = uid(); run('INSERT INTO k_reqs(id,topic_id,name,pos,owner,created) VALUES(?,?,?,?,?,?)', id, topicId, reqName, pos, u.id, now());
    newReqs++; return id;
  };
  const made = []; // {reqId, subjectId, grade, topicId, prereq}
  tx(() => {
    for (const rec of records) {
      const subjectId = rec.subject ? subjByName.get(fold(rec.subject)) : defaultSubjectId;
      if (!subjectId) { errors.push(`Dòng ${rec.line}: môn “${rec.subject || ''}” chưa có trong danh mục.`); continue; }
      const grade = rec.grade ? Number(String(rec.grade).replace(',', '.')) : defaultGrade;
      if (!Number.isInteger(grade) || grade < 6 || grade > 12) { errors.push(`Dòng ${rec.line}: khối “${rec.grade || ''}” không hợp lệ (6–12).`); continue; }
      if (!rec.topic) { errors.push(`Dòng ${rec.line}: thiếu chủ đề.`); continue; }
      const exT = all('SELECT * FROM k_topics WHERE subject_id=? AND grade=?', subjectId, grade).find(t => fold(t.name) === fold(rec.topic));
      if (exT && !canEdit(u, exT.owner)) { errors.push(`Dòng ${rec.line}: chủ đề “${rec.topic}” do giáo viên khác tạo, bạn không thêm yêu cầu vào được.`); continue; }
      const topicId = topicOf(subjectId, grade, rec.topic);
      const exR = all('SELECT * FROM k_reqs WHERE topic_id=?', topicId).find(r => fold(r.name) === fold(rec.req || ''));
      if (exR && !canEdit(u, exR.owner)) { errors.push(`Dòng ${rec.line}: yêu cầu “${rec.req}” do giáo viên khác tạo.`); continue; }
      const reqId = reqOf(topicId, rec.req);
      made.push({ reqId, subjectId, grade, topicId, prereq: rec.prereq });
    }
    for (const m of made) {
      if (!m.prereq) continue;
      const cands = all(`SELECT r.id,r.topic_id FROM k_reqs r JOIN k_topics t ON t.id=r.topic_id WHERE t.subject_id=? AND t.grade=?`, m.subjectId, m.grade).filter(r => fold(one('SELECT name FROM k_reqs WHERE id=?', r.id).name) === fold(m.prereq));
      const sameTopic = cands.find(c => c.topic_id === m.topicId);
      const pick = sameTopic || (cands.length === 1 ? cands[0] : null);
      if (!pick) { errors.push(`Yêu cầu “${one('SELECT name FROM k_reqs WHERE id=?', m.reqId).name}”: không tìm thấy “${m.prereq}” để làm điều kiện trước${cands.length > 1 ? ' (trùng tên ở nhiều chủ đề, hãy ghi rõ)' : ''}.`); continue; }
      try { setPrereq(u, m.reqId, pick.id); newPres++; } catch (e) { errors.push(`Yêu cầu “${one('SELECT name FROM k_reqs WHERE id=?', m.reqId).name}”: ${e.message}`); }
    }
  });
  return { topics: newTopics, reqs: newReqs, prereqs: newPres, errors: errors.slice(0, 20), totalErrors: errors.length };
}

/* ---------- Gắn câu hỏi / học liệu / bài lập trình ---------- */
function allQuestionIds() {
  const s = new Set();
  for (const r of all('SELECT questions FROM exams WHERE deleted IS NULL')) for (const q of J(r.questions) || []) s.add(q.id);
  for (const r of all('SELECT content FROM sets')) for (const q of J(r.content) || []) s.add(q.id);
  return s;
}
export function linkItems(u, kind, itemIds, reqId, level) {
  const req = one('SELECT * FROM k_reqs WHERE id=?', reqId); if (!req) throw new E('Không tìm thấy yêu cầu cần đạt.');
  needEdit(u, req.owner);
  if (!['question', 'material', 'code'].includes(kind)) throw new E('Loại nội dung không hợp lệ.');
  const lv = [1, 2, 3].includes(+level) ? +level : 1;
  const qids = kind === 'question' ? allQuestionIds() : null;
  let linked = 0; const skipped = [];
  for (const id of [...new Set((itemIds || []).map(x => String(x)).filter(Boolean))].slice(0, 500)) {
    let ok = true;
    if (kind === 'question' && !qids.has(id)) ok = false;
    if (kind === 'material' && !one('SELECT 1 FROM materials WHERE id=? AND deleted IS NULL', id)) ok = false;
    if (kind === 'code' && !id.trim()) ok = false;
    if (!ok) { skipped.push(id); continue; }
    run(`INSERT INTO k_links(id,kind,item_id,req_id,level,owner,created) VALUES(?,?,?,?,?,?,?) ON CONFLICT(kind,item_id,req_id) DO UPDATE SET level=excluded.level`, uid(), kind, id, reqId, lv, u.id, now());
    linked++;
  }
  return { linked, skipped };
}
export function unlinkItems(u, kind, itemIds, reqId) {
  const req = one('SELECT * FROM k_reqs WHERE id=?', reqId); if (!req) throw new E('Không tìm thấy yêu cầu cần đạt.');
  needEdit(u, req.owner);
  for (const id of [...new Set((itemIds || []).map(x => String(x)).filter(Boolean))].slice(0, 500))
    run('DELETE FROM k_links WHERE kind=? AND item_id=? AND req_id=?', kind, id, reqId);
}
/** Gắn của một yêu cầu, kèm tên hiển thị để giáo viên rà lại. */
export function linksFor(u, reqId) {
  const req = one('SELECT * FROM k_reqs WHERE id=?', reqId); if (!req) throw new E('Không tìm thấy yêu cầu cần đạt.');
  const rows = all('SELECT * FROM k_links WHERE req_id=? ORDER BY kind, created', reqId);
  const mats = new Map(all('SELECT id,title FROM materials WHERE deleted IS NULL').map(m => [m.id, m.title]));
  const qs = new Map();
  for (const r of all('SELECT e.title, e.questions FROM exams e WHERE e.deleted IS NULL')) for (const q of J(r.questions) || []) if (!qs.has(q.id)) qs.set(q.id, { text: q.text, exam: r.title });
  for (const r of all('SELECT s.title, s.content FROM sets s')) for (const q of J(r.content) || []) if (!qs.has(q.id)) qs.set(q.id, { text: q.text, exam: r.title });
  return rows.map(l => ({
    ...l,
    title: l.kind === 'material' ? (mats.get(l.item_id) || '(học liệu đã xóa)') : l.kind === 'question' ? (qs.get(l.item_id)?.text || '(câu hỏi đã xóa)') : l.item_id,
    exam: l.kind === 'question' ? qs.get(l.item_id)?.exam : undefined,
  }));
}
/** Đề sẵn sàng (của giáo viên hoặc ngân hàng chung) có chứa câu đã gắn. */
export function examsForReq(u, reqId) {
  const ids = new Set(all(`SELECT item_id FROM k_links WHERE kind='question' AND req_id=?`, reqId).map(r => r.item_id));
  if (!ids.size) return [];
  const out = [];
  for (const e of all(`SELECT e.id,e.title,e.owner,e.share,e.share_meta,json_array_length(e.questions) count FROM exams e WHERE e.deleted IS NULL AND e.status='ready'`)) {
    const mine = e.owner === u.id, bank = e.share === 'approved';
    if (!mine && !bank && u.role !== 'admin') continue;
    const qs = J(one('SELECT questions FROM exams WHERE id=?', e.id).questions) || [];
    const hit = qs.filter(q => ids.has(q.id)).length;
    if (hit) out.push({ id: e.id, title: e.title, count: hit, total: qs.length, mine });
  }
  return out;
}

/* ---------- Mức nắm vững từ bài làm thật ---------- */
// Đáp án chỉ tính khi đã được công bố (giống Sổ câu sai): bài trắc nghiệm/luyện
// luôn công bố; bài được giao thì theo chế độ công bố của kỳ thi.
const revealed = (a) => a.kind !== 'contest' || a.reveal === 'after' || (a.reveal === 'closed' && (a.closed || (a.close_at && now() >= a.close_at)));
export function answersFor(userId) {
  const links = new Map();
  for (const l of all(`SELECT item_id,req_id,level FROM k_links WHERE kind='question'`))
    (links.get(l.item_id) || links.set(l.item_id, []).get(l.item_id)).push(l);
  if (!links.size) return new Map();
  const out = new Map();
  const atts = all(`SELECT a.submitted,a.saved,a.branch,a.kind,a.manual,a.ord,s.content,s.answers,s.groups,c.reveal,c.closed,c.close_at FROM attempts a JOIN sets s ON s.id=a.set_id LEFT JOIN contests c ON c.id=s.contest_id WHERE a.user_id=? AND a.submitted IS NOT NULL AND a.kind IN('contest','practice') ORDER BY a.submitted`, userId);
  for (const a of atts) {
    if (!revealed(a)) continue;
    const content = J(a.content) || [];
    const saved = J(a.saved) || {};
    const r = grade(content, J(a.answers), J(a.groups), saved, a.branch, J(a.manual));
    const ids = J(a.ord)?.q?.length ? J(a.ord).q : content.map(q => q.id);
    for (const qid of ids) {
      if (!(qid in saved)) continue; // câu bỏ trống không phải bằng chứng nắm vững hay không
      const d = r.detail[qid];
      if (!d || d.pct === null || d.pct === undefined) continue; // tự luận chưa chấm thì chưa tính
      const ls = links.get(qid); if (!ls) continue;
      for (const l of ls) (out.get(l.req_id) || out.set(l.req_id, []).get(l.req_id)).push({ score: d.pct / 100, at: a.submitted, level: l.level });
    }
  }
  return out;
}
/** Mức nắm vững của mọi yêu cầu mà học sinh đã làm câu gắn với nó. */
export function masteryMap(userId) {
  const out = {};
  for (const [reqId, list] of answersFor(userId)) out[reqId] = masteryOf(list);
  return out;
}
export function studentTrees(userId) {
  const grades = [...new Set(all(`SELECT c.grade FROM members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.status='active' AND c.grade IS NOT NULL`, userId).map(r => r.grade))];
  const out = [];
  for (const g of grades)
    for (const s of all(`SELECT DISTINCT subject_id FROM k_topics WHERE grade=?`, g)) {
      const subj = one('SELECT id,name FROM subjects WHERE id=?', s.subject_id);
      if (subj) out.push({ subject: subj, grade: g, topics: treeFor(s.subject_id, g) });
    }
  return out;
}
const withState = (req, map) => { const m = map[req.id]; return { ...req, state: m?.state || 'none', n: m?.n || 0, weighted: m?.weighted ?? null, explain: m ? explainMastery(m) : 'Chưa làm câu nào gắn với yêu cầu này.' }; };

/* ---------- Lộ trình: việc nên làm hôm nay ---------- */
export function todayTasks(userId) {
  const today = vnDay();
  const map = masteryMap(userId);
  const trees = studentTrees(userId);
  const skips = new Set(all('SELECT req_id,kind FROM k_skips WHERE user_id=? AND day=?', userId, today).map(r => r.req_id + '|' + r.kind));
  const dueQids = new Set(all('SELECT qid FROM mistakes WHERE user_id=? AND mastered=0 AND due<=?', userId, today).map(r => r.qid));
  const qToReq = new Map();
  for (const l of all(`SELECT item_id,req_id FROM k_links WHERE kind='question'`)) (qToReq.get(l.item_id) || qToReq.set(l.item_id, []).get(l.item_id)).push(l.req_id);
  const dueByReq = new Map();
  for (const qid of dueQids) for (const rid of qToReq.get(qid) || []) dueByReq.set(rid, (dueByReq.get(rid) || 0) + 1);
  const matsByReq = new Map();
  for (const l of all(`SELECT l.req_id,m.id,m.title FROM k_links l JOIN materials m ON m.id=l.item_id WHERE l.kind='material' AND m.public=1 AND m.deleted IS NULL`))
    (matsByReq.get(l.req_id) || matsByReq.set(l.req_id, []).get(l.req_id)).push({ id: l.id, title: l.title });
  const examsByReq = new Map();
  const bankExams = all(`SELECT id,title,questions,share_meta FROM exams WHERE share='approved' AND deleted IS NULL AND status='ready'`).filter(e => J(e.share_meta)?.scope === 'student').map(e => ({ id: e.id, title: e.title, qids: new Set((J(e.questions) || []).map(q => q.id)) }));
  for (const l of all(`SELECT item_id,req_id FROM k_links WHERE kind='question'`)) {
    const ex = bankExams.find(e => e.qids.has(l.item_id));
    if (ex) (examsByReq.get(l.req_id) || examsByReq.set(l.req_id, []).get(l.req_id)).push({ id: ex.id, title: ex.title });
  }
  // Ứng viên: yếu trước, rồi đang tiến bộ, rồi mới làm vài câu; yêu cầu nào có
  // điều kiện trước chưa vững thì chưa gợi ý — gợi ý điều kiện trước thay vào.
  const cands = [];
  for (const tr of trees) for (const t of tr.topics) for (const r of t.reqs) {
    const m = map[r.id];
    const state = m?.state || 'none';
    if (state === 'solid') continue;
    if (state === 'none' && !(m && m.n > 0)) continue; // chưa làm câu nào thì chưa ưu tiên
    const pres = all('SELECT pre_id FROM k_prereq WHERE req_id=?', r.id).map(x => x.pre_id);
    const blocked = pres.some(p => (map[p]?.state || 'none') !== 'solid');
    cands.push({ req: { ...r, topic: t.name, subject: tr.subject.name, grade: tr.grade }, state, n: m?.n || 0, weighted: m?.weighted ?? null, blocked });
  }
  cands.sort((a, b) => {
    const rank = s => s === 'weak' ? 0 : s === 'growing' ? 1 : 2;
    return rank(a.state) - rank(b.state) || (a.weighted ?? 2) - (b.weighted ?? 2) || a.req.name.localeCompare(b.req.name, 'vi');
  });
  const tasks = [], others = [];
  for (const c of cands) {
    if (c.blocked) continue;
    const label = STATE_LABEL[c.state];
    const reason = `“${c.req.name}” đang ở mức ${label}${c.n ? ` (${c.n} câu đã làm)` : ''}.`;
    let task = null;
    const due = dueByReq.get(c.req.id) || 0;
    if (due > 0 && !skips.has(c.req.id + '|mistakes')) task = { req_id: c.req.id, kind: 'mistakes', text: `Ôn ${due} câu sai đến hạn`, href: '#/so-cau-sai', reason };
    else if (matsByReq.get(c.req.id)?.length && !skips.has(c.req.id + '|material')) { const m = matsByReq.get(c.req.id)[0]; task = { req_id: c.req.id, kind: 'material', text: `Đọc học liệu: ${m.title}`, href: '#/tai-lieu/' + m.id, reason }; }
    else if (examsByReq.get(c.req.id)?.length && !skips.has(c.req.id + '|practice')) { const e = examsByReq.get(c.req.id)[0]; task = { req_id: c.req.id, kind: 'practice', text: `Luyện đề “${e.title}”`, href: '#/luyen/' + e.id, reason }; }
    if (!task) continue;
    (tasks.length < 3 ? tasks : others).push(task);
    if (tasks.length >= 3 && others.length >= 3) break;
  }
  return { tasks, others: others.slice(0, 3) };
}
export function skipTask(userId, reqId, kind) {
  if (!['mistakes', 'material', 'practice'].includes(kind)) throw new E('Loại việc không hợp lệ.');
  if (!one('SELECT 1 FROM k_reqs WHERE id=?', reqId)) throw new E('Không tìm thấy yêu cầu cần đạt.');
  run(`INSERT OR IGNORE INTO k_skips(user_id,req_id,kind,day) VALUES(?,?,?,?)`, userId, reqId, kind, vnDay());
}
export function studentMap(userId) {
  const map = masteryMap(userId);
  const trees = studentTrees(userId).map(tr => ({
    ...tr,
    topics: tr.topics.map(t => ({ ...t, reqs: t.reqs.map(r => withState(r, map)) })),
  }));
  const counts = { none: 0, weak: 0, growing: 0, solid: 0 };
  for (const tr of trees) for (const t of tr.topics) for (const r of t.reqs) counts[r.state]++;
  return { trees, counts, ...todayTasks(userId) };
}

/* ---------- Giáo viên: bảng cả lớp và nhóm ôn ---------- */
export function classMastery(classId, subjectId) {
  const c = one('SELECT * FROM classes WHERE id=?', classId); if (!c) throw new E('Không tìm thấy lớp.');
  const reqs = treeFor(subjectId, c.grade).flatMap(t => t.reqs.map(r => ({ ...r, topic: t.name })));
  const students = all(`SELECT u.id,u.name,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND m.status='active' ORDER BY u.name`, classId);
  const rows = students.map(s => {
    const map = masteryMap(s.id);
    return { ...s, cells: Object.fromEntries(reqs.map(r => { const m = map[r.id]; return [r.id, { state: m?.state || 'none', n: m?.n || 0, weighted: m?.weighted ?? null }]; })) };
  });
  const groups = reqs.map(r => {
    const weak = rows.filter(x => x.cells[r.id].state === 'weak');
    return { req: r, students: weak.map(x => ({ id: x.id, name: x.name, username: x.username })), count: weak.length };
  }).filter(g => g.count > 0).sort((a, b) => b.count - a.count);
  return { class: { id: c.id, name: c.name, grade: c.grade }, reqs, students: rows, groups };
}

/* ---------- Đọc file Excel đã tải lên ---------- */
export function readImportFile(u, fileId) {
  const f = one('SELECT * FROM files WHERE id=? AND deleted IS NULL', fileId);
  if (!f || (f.owner !== u.id && u.role !== 'admin')) throw new E('Không tìm thấy tệp.');
  const buf = readFileSync(join(FILES, f.id));
  if (/\.xlsx$/i.test(f.name)) return parseXlsx(buf);
  if (/\.csv$/i.test(f.name)) return parseCsv(buf.toString('utf8'));
  throw new E('Chỉ nhận file .xlsx hoặc .csv.');
}
