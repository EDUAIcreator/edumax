// Lưu / công bố / hoàn tác đợt chấm hàng loạt — PHẦN 3 (30/12).
// Luồng: giáo viên duyệt hàng loạt ở P2 (bulkApprove) → nháp thành điểm
// thật qua approveWork, đồng thời ghi đợt ở đây (createBulkBatch +
// addBulkItems, trạng thái 'draft') → finalizeBulkBatch ('approved': "Đã
// chấm, chưa công bố", học sinh chưa thấy) → publishBulkBatch gọi
// publishGrades hiện có ('published') → sau công bố, đổi điểm từng bài
// chỉ qua changePublishedPoints và BẮT BUỘC có lý do.
// Hoàn tác (undoBulkBatch) dùng được tới khi công bố: trả điểm tay về đúng
// giá trị trước đợt (null → gỡ khóa khỏi manual); nếu điểm tay đã đổi sau
// đợt (duyệt lẻ) thì GIỮ NGUYÊN, không ghi đè. Nháp của đợt chưa duyệt thì
// chỉ xóa nháp. Mọi bước ghi grade_audit (ai, lúc nào, điểm máy, điểm
// cuối, lý do) — học sinh chỉ thấy điểm từng ý + nhận xét qua đúng đường
// manual như approveGrade, không thấy nhãn 'máy gợi ý'.
// Quyền: giáo viên chỉ đợt của lớp/bài mình sở hữu (chủ kỳ thi hoặc chủ bài
// tự luận) hoặc quản trị; kiểm ở máy chủ.
// Phụ thuộc: P2 (bulkApprove) gọi createBulkBatch/addBulkItems/
// finalizeBulkBatch/publishBulkBatch; scoringAttemptOf ở bulk-grade.mjs
// (P2) dùng cho pendingGrading/roomQueue bên api.mjs, không dùng ở đây.
import { one, all, run, uid, now, tx } from './db.mjs';
import { E } from './auth.mjs';
import { grade } from './grading.mjs';
import { refreshGradeStateAttempt, refreshGradeStateEssay } from './grade-state.mjs';

const J = s => JSON.parse(s || 'null');
const DENY = () => { throw new E('Không tìm thấy nội dung hoặc bạn không có quyền xem.', 404); };
const adm = u => u.role === 'admin';
/** Điểm (số, chấp nhận '2,5') → cents (số nguyên) hoặc null khi không phải số. */
const cents = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
/** Giá trị đã là cents (machineCents/finalCents/prevCents theo hợp đồng) →
 *  số nguyên cents hoặc null khi không phải số. KHÔNG nhân 100 lần nữa. */
const asCents = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};
/** Chủ sở hữu của một bài giao (kỳ thi / bài tự luận): chủ bài hoặc quản trị. */
const assignmentOwner = (u, kind, assignmentId) => {
  if (kind === 'attempt') {
    const c = one('SELECT * FROM contests WHERE id=?', assignmentId);
    if (!c || (c.owner !== u.id && !adm(u))) DENY();
    return c;
  }
  const e = one('SELECT * FROM essays WHERE id=?', assignmentId);
  if (!e || (e.owner !== u.id && !adm(u))) DENY();
  return e;
};
const batchOf = (u, batchId) => {
  const b = one('SELECT * FROM grade_batches WHERE id=?', batchId);
  if (!b || (b.grader_id !== u.id && !adm(u))) DENY();
  return b;
};
const audit = (batchId, kind, refId, qid, graderId, action, machineCents, finalCents, reason) =>
  run('INSERT INTO grade_audit(batch_id,kind,ref_id,qid,grader_id,action,machine_cents,final_cents,reason,at) VALUES(?,?,?,?,?,?,?,?,?,?)', batchId, kind, refId, qid, graderId, action, machineCents, finalCents, reason || null, now());

/** Điểm tay + nhận xét hiện tại của một (kind, refId, qid). null khi không còn bài. */
const currentManual = (kind, refId, qid) => {
  if (kind === 'attempt') {
    const a = one('SELECT * FROM attempts WHERE id=?', refId);
    if (!a) return null;
    const m = J(a.manual), cm = J(a.comments) || {};
    return { cents: typeof m[qid] === 'number' ? Math.round(m[qid] * 100) : null, comment: cm[qid] ?? null };
  }
  const s = one('SELECT * FROM essay_subs WHERE id=?', refId);
  if (!s) return null;
  const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', refId);
  const cur = rounds.length ? rounds[rounds.length - 1] : s;
  const sc = J(cur.scores) || {}, cm = J(cur.comments) || {};
  const v = sc[qid];
  return { cents: (v === undefined || v === null || v === '') ? null : Math.round(Number(v) * 100), comment: cm[qid] ?? null };
};
/** Điểm tối đa của một câu (null khi không xác định được — khi đó không chặn). */
const questionMax = (kind, refId, qid) => {
  if (kind === 'attempt') {
    const a = one('SELECT * FROM attempts WHERE id=?', refId);
    if (!a) return null;
    const s = one('SELECT * FROM sets WHERE id=?', a.set_id);
    if (!s) return null;
    const r = grade(J(s.content), J(s.answers), J(s.groups), J(a.saved), a.branch, {});
    return r.detail[qid]?.max ?? null;
  }
  const s = one('SELECT * FROM essay_subs WHERE id=?', refId);
  if (!s) return null;
  const e = one('SELECT * FROM essays WHERE id=?', s.essay_id);
  if (!e) return null;
  const q = (J(e.questions) || []).find(x => x.id === qid);
  return q ? (Number(q.max) || 0) : null;
};
/** Ghi điểm tay cho một câu (cents null → gỡ khóa khỏi manual), tính lại
 *  điểm tổng + trạng thái chấm. Nhận xét null → giữ nguyên nhận xét cũ;
 *  chuỗi rỗng → xóa nhận xét. */
const writeManual = (u, kind, refId, qid, centsVal, comment) => {
  if (kind === 'attempt') {
    const a = one('SELECT * FROM attempts WHERE id=?', refId);
    if (!a) return false;
    const s = one('SELECT * FROM sets WHERE id=?', a.set_id);
    if (!s) return false;
    const m = J(a.manual), cm = J(a.comments) || {};
    if (centsVal === null) delete m[qid]; else m[qid] = centsVal / 100;
    if (comment !== null && comment !== undefined) { if (String(comment).trim()) cm[qid] = String(comment).slice(0, 5000); else delete cm[qid]; }
    const r = grade(J(s.content), J(s.answers), J(s.groups), J(a.saved), a.branch, m);
    run('UPDATE attempts SET manual=?,score=?,correct=?,comments=?,room_graded=1 WHERE id=?', JSON.stringify(m), r.score, r.correct, JSON.stringify(cm), a.id);
    refreshGradeStateAttempt(u, one('SELECT * FROM attempts WHERE id=?', a.id), s);
    return true;
  }
  const s = one('SELECT * FROM essay_subs WHERE id=?', refId);
  if (!s) return false;
  const e = one('SELECT * FROM essays WHERE id=?', s.essay_id);
  if (!e) return false;
  const rounds = all('SELECT * FROM essay_resubs WHERE sub_id=? ORDER BY round', refId);
  const cur = rounds.length ? rounds[rounds.length - 1] : s;
  const sc = J(cur.scores) || {}, cm = J(cur.comments) || {};
  if (centsVal === null) delete sc[qid]; else sc[qid] = centsVal / 100;
  if (comment !== null && comment !== undefined) { if (String(comment).trim()) cm[qid] = String(comment).slice(0, 5000); else delete cm[qid]; }
  const full = J(e.questions).every(x => sc[x.id] !== undefined && sc[x.id] !== null && sc[x.id] !== '');
  if (rounds.length) run('UPDATE essay_resubs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, cur.id);
  else run('UPDATE essay_subs SET scores=?,comments=?,graded=? WHERE id=?', JSON.stringify(sc), JSON.stringify(cm), full ? 1 : 0, s.id);
  refreshGradeStateEssay(one('SELECT * FROM essay_subs WHERE id=?', s.id), e);
  return true;
};

/** Tạo đợt chấm. id do client đưa để chống trùng (gửi lại cùng id = no-op). */
export function createBulkBatch(u, { id, kind, assignmentId, classId }) {
  if (!['attempt', 'essay'].includes(kind)) throw new E('Loại đợt chấm chưa đúng.');
  if (assignmentId) assignmentOwner(u, kind, assignmentId);
  const bid = (typeof id === 'string' && id.trim()) ? id.trim().slice(0, 80) : uid();
  const ex = one('SELECT * FROM grade_batches WHERE id=?', bid);
  if (ex) {
    if (ex.grader_id !== u.id && !adm(u)) DENY();
    return { id: bid, existed: true };
  }
  const t = now();
  run('INSERT INTO grade_batches(id,kind,assignment_id,class_id,grader_id,status,created,updated,item_count,note) VALUES(?,?,?,?,?,?,?,?,?,?)', bid, kind, assignmentId, classId || null, u.id, 'draft', t, t, 0, null);
  return { id: bid };
}

/** Thêm bài vào đợt (upsert theo PK + ghi audit 'approve-draft'). Gửi lại
 *  item giống hệt = no-op (chống bấm hai lần). Bài lỗi (không còn, điểm
 *  vượt tối đa) bị bỏ qua kèm lý do, không làm hỏng cả lô. */
export function addBulkItems(u, batchId, items) {
  const b = batchOf(u, batchId);
  if (b.status !== 'draft') throw new E('Đợt chấm này đã chốt, không thêm bài được nữa.');
  const list = Array.isArray(items) ? items.slice(0, 500) : [];
  const skipped = [];
  let added = 0;
  tx(() => {
    for (const it of list) {
      if (!['attempt', 'essay'].includes(it.kind) || !it.refId || !it.qid) { skipped.push({ kind: it.kind || null, ref_id: it.refId || null, qid: it.qid || null, reason: 'bad-item' }); continue; }
      // finalCents/final_cents đã là cents theo hợp đồng; chỉ khi gọi bằng
      // 'points' (điểm, vd 2,5) mới đổi sang cents.
      const finalCents = (it.finalCents ?? it.final_cents) !== undefined && (it.finalCents ?? it.final_cents) !== null ? asCents(it.finalCents ?? it.final_cents) : cents(it.points);
      if (finalCents === null || finalCents < 0) { skipped.push({ kind: it.kind, ref_id: it.refId, qid: it.qid, reason: 'bad-points' }); continue; }
      const max = questionMax(it.kind, it.refId, it.qid);
      if (max !== null && finalCents > Math.round(max * 100)) { skipped.push({ kind: it.kind, ref_id: it.refId, qid: it.qid, reason: 'over-max' }); continue; }
      const machineCents = (it.machineCents === undefined || it.machineCents === null) ? null : asCents(it.machineCents);
      const cur = currentManual(it.kind, it.refId, it.qid);
      if (!cur) { skipped.push({ kind: it.kind, ref_id: it.refId, qid: it.qid, reason: 'no-ref' }); continue; }
      const prevCents = (it.prevCents === undefined || it.prevCents === null) ? cur.cents : asCents(it.prevCents);
      const prevComment = (it.prevComment === undefined) ? cur.comment : (it.prevComment ?? null);
      const ex = one('SELECT * FROM grade_batch_items WHERE batch_id=? AND kind=? AND ref_id=? AND qid=?', batchId, it.kind, it.refId, it.qid);
      if (ex && ex.machine_cents === machineCents && ex.final_cents === finalCents && ex.prev_cents === prevCents) continue; // no-op
      run(`INSERT INTO grade_batch_items(batch_id,kind,ref_id,qid,machine_cents,final_cents,prev_cents,prev_comment,status) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,kind,ref_id,qid) DO UPDATE SET machine_cents=excluded.machine_cents,final_cents=excluded.final_cents,prev_cents=excluded.prev_cents,prev_comment=excluded.prev_comment,status=excluded.status`, batchId, it.kind, it.refId, it.qid, machineCents, finalCents, prevCents, prevComment, it.status || 'approved');
      audit(batchId, it.kind, it.refId, it.qid, u.id, 'approve-draft', machineCents, finalCents, null);
      added++;
    }
    const n = one('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?', batchId).n;
    run('UPDATE grade_batches SET item_count=?,updated=? WHERE id=?', n, now(), batchId);
  });
  return { id: batchId, added, skipped, item_count: one('SELECT item_count FROM grade_batches WHERE id=?', batchId).item_count };
}

/** Chốt đợt: 'draft' → 'approved' ("Đã chấm, chưa công bố"). Gọi lại = no-op. */
export function finalizeBulkBatch(u, batchId) {
  const b = batchOf(u, batchId);
  if (b.status === 'published') throw new E('Đợt chấm đã công bố rồi.');
  if (b.status === 'undone') throw new E('Đợt chấm đã hoàn tác rồi.');
  if (b.status === 'approved') return { id: batchId, status: 'approved' };
  const n = one('SELECT count(*) n FROM grade_batch_items WHERE batch_id=?', batchId).n;
  if (!n) throw new E('Đợt chấm chưa có bài nào.');
  run("UPDATE grade_batches SET status='approved',updated=? WHERE id=?", now(), batchId);
  return { id: batchId, status: 'approved', item_count: n };
}

/** Hoàn tác cả đợt — chỉ khi chưa công bố. Với mỗi bài:
 *  - điểm tay hiện tại đúng bằng điểm đợt đã duyệt → trả về điểm trước đợt
 *    (prev null → gỡ khóa khỏi manual) + xóa nháp của đợt nếu còn;
 *  - nháp của đợt chưa duyệt (điểm tay vẫn là điểm trước đợt) → chỉ xóa nháp;
 *  - điểm tay đã đổi sau đợt (duyệt lẻ) → GIỮ NGUYÊN, không ghi đè.
 *  Ghi audit 'undo' cho từng bài (lý do ghi rõ khi giữ điểm mới). */
export function undoBulkBatch(u, batchId) {
  const b = batchOf(u, batchId);
  if (b.status === 'published') throw new E('Đợt chấm đã công bố, không hoàn tác được. Muốn đổi điểm thì nhập lý do cho từng bài.');
  if (b.status === 'undone') return { id: batchId, status: 'undone', restored: 0, skipped: 0, already: true };
  if (b.status !== 'draft' && b.status !== 'approved') throw new E('Đợt chấm không hoàn tác được.');
  const items = all('SELECT * FROM grade_batch_items WHERE batch_id=? ORDER BY kind,ref_id,qid', batchId);
  let restored = 0, skipped = 0;
  tx(() => {
    for (const it of items) {
      const cur = currentManual(it.kind, it.ref_id, it.qid);
      if (!cur) { skipped++; audit(batchId, it.kind, it.ref_id, it.qid, u.id, 'undo', it.machine_cents, it.final_cents, 'Bài không còn'); continue; }
      const draft = one('SELECT * FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', it.kind, it.ref_id, it.qid);
      const draftCents = draft?.points_cents ?? null;
      if (cur.cents === it.final_cents) {
        writeManual(u, it.kind, it.ref_id, it.qid, it.prev_cents, it.prev_comment);
        if (draft && draftCents === it.final_cents) run('DELETE FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', it.kind, it.ref_id, it.qid);
        audit(batchId, it.kind, it.ref_id, it.qid, u.id, 'undo', it.machine_cents, it.prev_cents, null);
        restored++;
      } else if (draft && draftCents === it.final_cents && cur.cents === it.prev_cents) {
        run('DELETE FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', it.kind, it.ref_id, it.qid);
        audit(batchId, it.kind, it.ref_id, it.qid, u.id, 'undo', it.machine_cents, it.prev_cents, 'Đã xóa nháp chưa duyệt');
        restored++;
      } else {
        audit(batchId, it.kind, it.ref_id, it.qid, u.id, 'undo', it.machine_cents, it.final_cents, 'Giữ điểm mới (đã đổi sau đợt)');
        skipped++;
      }
    }
    run("UPDATE grade_batches SET status='undone',updated=? WHERE id=?", now(), batchId);
  });
  return { id: batchId, status: 'undone', restored, skipped };
}

/** Công bố đợt: gọi publishGrades hiện có cho đúng các ref của đợt (cùng
 *  bài giao/lớp), rồi chuyển trạng thái 'published'. publishFn do api.mjs
 *  truyền vào (publishGradesWork) để không nhân đôi logic công bố +
 *  thông báo. Bài còn thiếu câu bị publishGrades bỏ qua sẽ hiện ở
 *  skipped — đợt vẫn chuyển 'published' (điểm đã duyệt đủ câu đều lên). */
export function publishBulkBatch(u, batchId, publishFn) {
  const b = batchOf(u, batchId);
  if (b.status === 'published') return { id: batchId, status: 'published', already: true, published: 0, notified: 0, skipped: 0, hidden: 0 };
  if (b.status === 'undone') throw new E('Đợt chấm đã hoàn tác, không công bố được.');
  if (b.status !== 'approved') throw new E('Đợt chấm chưa duyệt xong, chưa công bố được.');
  if (typeof publishFn !== 'function') throw new E('Chưa gắn hàm công bố điểm.');
  const items = all('SELECT * FROM grade_batch_items WHERE batch_id=?', batchId);
  const groups = new Map();
  for (const it of items) {
    let aid = b.assignment_id;
    if (!aid) {
      if (it.kind === 'attempt') aid = one('SELECT s.contest_id id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.id=?', it.ref_id)?.id || null;
      else if (it.kind === 'essay') aid = one('SELECT essay_id id FROM essay_subs WHERE id=?', it.ref_id)?.id || null;
    }
    if (!aid) continue;
    const k = it.kind + ':' + aid + ':' + (b.class_id || '');
    let g = groups.get(k);
    if (!g) { g = { kind: it.kind, assignment_id: aid, class_id: b.class_id, ref_ids: [] }; groups.set(k, g); }
    g.ref_ids.push(it.ref_id);
  }
  let published = 0, notified = 0, skipped = 0, hidden = 0;
  for (const g of groups.values()) {
    const r = publishFn(u, { kind: g.kind, assignment_id: g.assignment_id, class_id: g.class_id, ref_ids: [...new Set(g.ref_ids)] }) || {};
    published += r.published || 0; notified += r.notified || 0; skipped += r.skipped || 0; hidden += r.hidden || 0;
  }
  tx(() => {
    for (const it of items) audit(batchId, it.kind, it.ref_id, it.qid, u.id, 'publish', it.machine_cents, it.final_cents, null);
    run("UPDATE grade_batches SET status='published',updated=? WHERE id=?", now(), batchId);
  });
  return { id: batchId, status: 'published', published, notified, skipped, hidden };
}

/** Danh sách đợt gần đây (mới nhất trước). Lọc theo bài giao / lớp khi có.
 *  Giáo viên chỉ thấy đợt mình tạo (quản trị thấy tất cả). */
export function listBulkBatches(u, { assignmentId, classId } = {}) {
  let rows;
  if (assignmentId) {
    const c = one('SELECT id FROM contests WHERE id=?', assignmentId);
    const e = c ? null : one('SELECT id FROM essays WHERE id=?', assignmentId);
    if (!c && !e) DENY();
    assignmentOwner(u, c ? 'attempt' : 'essay', assignmentId);
    rows = all(`SELECT b.*, us.name grader_name FROM grade_batches b LEFT JOIN users us ON us.id=b.grader_id WHERE b.assignment_id=?${classId ? ' AND (b.class_id IS NULL OR b.class_id=?)' : ''} ORDER BY b.updated DESC LIMIT 50`, assignmentId, ...(classId ? [classId] : []));
  } else {
    rows = all(`SELECT b.*, us.name grader_name FROM grade_batches b LEFT JOIN users us ON us.id=b.grader_id WHERE ${adm(u) ? '1=1' : 'b.grader_id=?'}${classId ? ' AND (b.class_id IS NULL OR b.class_id=?)' : ''} ORDER BY b.updated DESC LIMIT 50`, ...(adm(u) ? [] : [u.id]), ...(classId ? [classId] : []));
  }
  return { batches: rows.map(b => ({ id: b.id, kind: b.kind, assignment_id: b.assignment_id, class_id: b.class_id, grader_id: b.grader_id, grader_name: b.grader_name || '', status: b.status, created: b.created, updated: b.updated, item_count: b.item_count, note: b.note || '' })) };
}

/** Chi tiết một đợt: bài trong đợt (kèm tên học sinh + điểm tay hiện tại)
 *  + nhật ký đợt (mới nhất trước). */
export function batchDetail(u, batchId) {
  const b = batchOf(u, batchId);
  const items = all('SELECT * FROM grade_batch_items WHERE batch_id=? ORDER BY kind,ref_id,qid', batchId);
  const out = [];
  for (const it of items) {
    let student = null;
    if (it.kind === 'attempt') {
      const a = one('SELECT user_id FROM attempts WHERE id=?', it.ref_id);
      if (a) student = one('SELECT id,name,username FROM users WHERE id=?', a.user_id);
    } else {
      const s = one('SELECT user_id FROM essay_subs WHERE id=?', it.ref_id);
      if (s) student = one('SELECT id,name,username FROM users WHERE id=?', s.user_id);
    }
    const cur = currentManual(it.kind, it.ref_id, it.qid);
    out.push({ kind: it.kind, ref_id: it.ref_id, qid: it.qid, machine_cents: it.machine_cents, final_cents: it.final_cents, prev_cents: it.prev_cents, prev_comment: it.prev_comment, status: it.status, student: student || null, current_cents: cur?.cents ?? null });
  }
  const auditRows = all('SELECT a.*, us.name grader_name FROM grade_audit a LEFT JOIN users us ON us.id=a.grader_id WHERE a.batch_id=? ORDER BY a.at DESC, a.id DESC LIMIT 100', batchId);
  return {
    batch: { id: b.id, kind: b.kind, assignment_id: b.assignment_id, class_id: b.class_id, grader_id: b.grader_id, status: b.status, created: b.created, updated: b.updated, item_count: b.item_count },
    items: out,
    audit: auditRows.map(a => ({ id: a.id, kind: a.kind, ref_id: a.ref_id, qid: a.qid, grader_id: a.grader_id, grader_name: a.grader_name || '', action: a.action, machine_cents: a.machine_cents, final_cents: a.final_cents, reason: a.reason || null, at: a.at })),
  };
}

/** Đổi điểm một câu SAU CÔNG BỐ — bắt buộc có lý do (rỗng → lỗi). Chỉ dùng
 *  cho bài đã công bố (bài chưa công bố đổi trong phòng chấm, không cần lý
 *  do). Ghi audit 'change-published' (điểm cũ → điểm mới + lý do + người
 *  đổi), xóa nháp cũ của câu đó để trạng thái không kẹt ở 'review'.
 *  Chỉ đổi điểm số; mức tiêu chí (rubric) của câu giữ nguyên. */
export function changePublishedPoints(u, { kind, refId, qid, points, reason }) {
  if (!['attempt', 'essay'].includes(kind)) throw new E('Loại bài chưa đúng.');
  const why = String(reason ?? '').trim();
  if (!why) throw new E('Đổi điểm sau công bố cần nhập lý do.');
  if (why.length > 500) throw new E('Lý do tối đa 500 ký tự.');
  if (kind === 'attempt') {
    const a = one('SELECT * FROM attempts WHERE id=?', refId);
    if (!a?.submitted) DENY();
    const s = one('SELECT * FROM sets WHERE id=?', a.set_id);
    if (!s?.contest_id) DENY();
    if (!a.published) throw new E('Bài chưa công bố — đổi điểm trong phòng chấm, không cần lý do.');
    assignmentOwner(u, 'attempt', s.contest_id);
  } else {
    const s = one('SELECT * FROM essay_subs WHERE id=?', refId);
    if (!s?.submitted) DENY();
    if (!s.published) throw new E('Bài chưa công bố — đổi điểm trong phòng chấm, không cần lý do.');
    assignmentOwner(u, 'essay', s.essay_id);
  }
  const newCents = cents(points);
  if (newCents === null || newCents < 0) throw new E('Điểm chưa đúng.');
  const max = questionMax(kind, refId, qid);
  if (max !== null && newCents > Math.round(max * 100)) throw new E(`Điểm phải từ 0 đến ${String(max).replace('.', ',')}.`);
  const cur = currentManual(kind, refId, qid);
  if (!cur) DENY();
  // Đợt đã công bố chứa bài này (gần nhất) — để nhật ký gắn đúng đợt.
  const bi = one(`SELECT bi.batch_id FROM grade_batch_items bi JOIN grade_batches b ON b.id=bi.batch_id WHERE bi.kind=? AND bi.ref_id=? AND bi.qid=? AND b.status='published' ORDER BY b.updated DESC LIMIT 1`, kind, refId, qid);
  const batchId = bi?.batch_id || null;
  tx(() => {
    writeManual(u, kind, refId, qid, newCents, cur.comment);
    run('DELETE FROM grade_drafts WHERE kind=? AND ref_id=? AND qid=?', kind, refId, qid);
    audit(batchId, kind, refId, qid, u.id, 'change-published', cur.cents, newCents, why);
  });
  return { ok: true, kind, ref_id: refId, qid, points: newCents / 100, prev_points: cur.cents === null ? null : cur.cents / 100, batch_id: batchId };
}
