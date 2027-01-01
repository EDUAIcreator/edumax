// Cây đào hái lì xì Tết — Đợt 2 (server/peach-tree.mjs).
// Nguyên tắc:
// - Quà quyết định 100% trên máy chủ trong 1 transaction nguyên tử (atomic).
// - Hai em cùng chạm 1 phong bao -> đúng 1 em nhận, em kia chọn lại, không mất lượt.
// - Không bao giờ gửi quà trong phong bao chưa mở xuống máy học sinh.
// - Em nào cũng có quà (không phong bao trống), điểm bằng nhau (2đ Bảng vàng).
// - Kiểm quyền lớp trên máy chủ; ẩn hoàn toàn khi học sinh đang làm bài thi (doingNow).
import { randomInt } from 'node:crypto';
import { all, one, run, uid, now, tx } from './db.mjs';
import { E } from './auth.mjs';
import { doingNow } from './activity.mjs';
import { xlsxBuffer } from './xlsx.mjs';
import { vnDay } from './golden.mjs';

const J = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };

/* ---------- Khởi tạo bảng (idempotent) ---------- */
run(`CREATE TABLE IF NOT EXISTS peach_trees(
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  class_ids_json TEXT NOT NULL DEFAULT '[]',
  open_at INTEGER NOT NULL,
  close_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','paused','closed')),
  mode TEXT NOT NULL DEFAULT 'free' CHECK(mode IN('free','class')),
  condition TEXT NOT NULL DEFAULT 'none' CHECK(condition IN('none','assigned','riddle')),
  riddle_q TEXT NOT NULL DEFAULT '',
  riddle_a TEXT NOT NULL DEFAULT '',
  max_picks INTEGER NOT NULL DEFAULT 1,
  per_tree INTEGER NOT NULL DEFAULT 24 CHECK(per_tree IN(24,48)),
  total_envelopes INTEGER NOT NULL DEFAULT 24,
  wishes_json TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
)`);

run(`CREATE TABLE IF NOT EXISTS peach_envelopes(
  tree_id TEXT NOT NULL REFERENCES peach_trees(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,
  tree_no INTEGER NOT NULL DEFAULT 1,
  gift_type TEXT NOT NULL CHECK(gift_type IN('points','riddle','praise','frame','voucher')),
  gift_label TEXT NOT NULL,
  wish TEXT NOT NULL,
  claimed_by TEXT REFERENCES users(id),
  claimed_by_name TEXT,
  claimed_at INTEGER,
  picked_by_teacher INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  PRIMARY KEY(tree_id, slot)
)`);
run(`CREATE INDEX IF NOT EXISTS i_pe_claim ON peach_envelopes(tree_id, claimed_by)`);

export const DEFAULT_WISHES = [
  'Chúc em năm mới Đinh Mùi 2027 học giỏi, bình an và luôn tràn đầy niềm vui!',
  'Chúc em chăm chỉ mỗi ngày, vững vàng kiến thức và đạt kết quả rực rỡ!',
  'Chúc em và gia đình năm mới an khang, thịnh vượng, vạn sự như ý!',
  'Chúc em luôn tự tin, sáng tạo và chinh phục mọi mục tiêu học tập!',
  'Chúc em sức khỏe dồi dào, thi cử hanh thông, gặp nhiều may mắn!',
];

const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

function studentClassIds(userId) {
  return new Set(all("SELECT class_id FROM members WHERE user_id=? AND status='active'", userId).map(r => r.class_id));
}

function teacherClassIds(userId) {
  return new Set(all('SELECT id FROM classes WHERE teacher_id=?', userId).map(r => r.id));
}

function canStudentAccessTree(userId, tree) {
  const cids = J(tree.class_ids_json) || [];
  if (!cids.length) return false;
  const mine = studentClassIds(userId);
  return cids.some(id => mine.has(id));
}

function countTargetStudents(classIds) {
  if (!classIds.length) return 0;
  const ph = classIds.map(() => '?').join(',');
  return one(
    `SELECT count(DISTINCT m.user_id) n FROM members m JOIN users u ON u.id=m.user_id
     WHERE m.class_id IN(${ph}) AND m.status='active' AND u.role='student'`,
    ...classIds
  ).n;
}

function shuffleCrypto(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* =========================================================================
 * 1. TẠO CÂY ĐÀO LÌ XÌ (GIÁO VIÊN / QUẢN TRỊ)
 * ========================================================================= */
export function peachCreate(u, d = {}) {
  const t = now();
  const title = String(d.title || '').trim().slice(0, 160) || 'Cây đào hái lì xì Xuân 2027';
  const classIds = (Array.isArray(d.class_ids) ? d.class_ids : []).map(String).filter(Boolean);
  if (!classIds.length) throw new E('Chọn ít nhất 1 lớp tham gia hái lì xì.');
  if (u.role === 'teacher') {
    const own = teacherClassIds(u.id);
    if (classIds.some(id => !own.has(id))) throw new E('Chỉ được mở cây đào cho lớp mình dạy.', 403);
  }
  const openAt = Number(d.open_at) || t;
  const closeAt = Number(d.close_at) || (t + 7 * 864e5);
  if (closeAt <= openAt) throw new E('Thời gian đóng phải sau thời gian mở.');
  const mode = d.mode === 'class' ? 'class' : 'free';
  const condition = ['none', 'assigned', 'riddle'].includes(d.condition) ? d.condition : 'none';
  const riddleQ = String(d.riddle_q || '').trim().slice(0, 300);
  const riddleA = String(d.riddle_a || '').trim().slice(0, 120);
  if (condition === 'riddle' && (!riddleQ || !riddleA)) {
    throw new E('Nhập câu đố và đáp án cho điều kiện hái.');
  }
  const maxPicks = Math.max(1, Math.min(3, Math.round(Number(d.max_picks) || 1)));
  const perTree = Number(d.per_tree) === 48 ? 48 : 24;
  const wishes = (Array.isArray(d.wishes) && d.wishes.length ? d.wishes : DEFAULT_WISHES)
    .map(x => String(x || '').trim()).filter(Boolean);

  // Xây danh sách quà từ cấu hình giáo viên (KHÔNG BAO GIỜ CÓ PHONG BAO TRỐNG!)
  const giftsInput = Array.isArray(d.gifts) ? d.gifts : [];
  const pool = [];
  for (const g of giftsInput) {
    const type = ['points', 'riddle', 'praise', 'frame', 'voucher'].includes(g?.type) ? g.type : 'praise';
    const qty = Math.max(0, Math.min(500, Math.round(Number(g?.qty) || 0)));
    const label = String(g?.label || '').trim().slice(0, 140) || defaultGiftLabel(type);
    for (let i = 0; i < qty; i++) pool.push({ type, label });
  }

  const studentCount = countTargetStudents(classIds);
  const needed = Math.max(1, studentCount * maxPicks);
  const giftShortage = pool.length > 0 && pool.length < needed ? (needed - pool.length) : 0;
  if (giftShortage > 0 && !d.allow_auto_fill) {
    throw new E(`Số quà (${pool.length}) đang ít hơn số lượt cần (${needed} cho ${studentCount} học sinh). Hãy tăng số quà hoặc cho phép tự bổ sung quà 2 điểm Bảng vàng.`);
  }

  // Tính tổng số phong bao (bội số của perTree: 24 hoặc 48; đủ chứa tất cả quà & học sinh)
  const minSlots = Math.max(perTree, pool.length, needed);
  const numTrees = Math.ceil(minSlots / perTree);
  const totalEnvelopes = numTrees * perTree;

  // Bù phần còn lại bằng quà "2 điểm Bảng vàng" hoặc "Lời khen" để 100% phong bao đều có quà!
  while (pool.length < totalEnvelopes) {
    pool.push({ type: 'points', label: '2 điểm Bảng vàng' });
  }
  const shuffled = shuffleCrypto(pool.slice(0, totalEnvelopes));

  const id = uid();
  tx(() => {
    run(`INSERT INTO peach_trees(id,author_id,title,class_ids_json,open_at,close_at,status,mode,condition,riddle_q,riddle_a,max_picks,per_tree,total_envelopes,wishes_json,created,updated)
         VALUES(?,?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?)`,
      id, u.id, title, JSON.stringify(classIds), openAt, closeAt, mode, condition, riddleQ, riddleA, maxPicks, perTree, totalEnvelopes, JSON.stringify(wishes), t, t);
    for (let i = 0; i < totalEnvelopes; i++) {
      const slot = i + 1;
      const treeNo = Math.floor(i / perTree) + 1;
      const g = shuffled[i];
      const wish = wishes[i % wishes.length];
      run(`INSERT INTO peach_envelopes(tree_id,slot,tree_no,gift_type,gift_label,wish) VALUES(?,?,?,?,?,?)`,
        id, slot, treeNo, g.type, g.label, wish);
    }
  });
  return { id, total_envelopes: totalEnvelopes, num_trees: numTrees, student_count: studentCount, gift_shortage: giftShortage };
}

function defaultGiftLabel(type) {
  return {
    points: '2 điểm Bảng vàng',
    riddle: 'Câu đố vui đầu xuân',
    praise: 'Lời khen đặc biệt từ thầy cô',
    frame: 'Khung ảnh đại diện Tết 2027',
    voucher: 'Phiếu quà tại lớp',
  }[type] || 'Lời chúc đầu xuân';
}

/* =========================================================================
 * 2. DANH SÁCH & TRẠNG THÁI CÂY ĐÀO (KHÔNG LỘ QUÀ PHONG BAO CHƯA MỞ!)
 * ========================================================================= */
export function peachList(u) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) return { items: [], examActive: true };
  const rows = all('SELECT * FROM peach_trees ORDER BY created DESC LIMIT 40');
  const tCls = u.role === 'teacher' ? teacherClassIds(u.id) : null;
  const out = [];
  for (const r of rows) {
    const cids = J(r.class_ids_json) || [];
    if (u.role === 'student') {
      if (!canStudentAccessTree(u.id, r)) continue;
      if (r.status === 'closed' && t > r.close_at + 7 * 864e5) continue;
    } else if (u.role === 'teacher') {
      if (r.author_id !== u.id && !cids.some(id => tCls.has(id))) continue;
    }
    const claimed = one('SELECT count(*) n FROM peach_envelopes WHERE tree_id=? AND claimed_by IS NOT NULL', r.id).n;
    const myCount = one('SELECT count(*) n FROM peach_envelopes WHERE tree_id=? AND claimed_by=?', r.id, u.id).n;
    out.push({
      id: r.id, title: r.title, status: r.status, mode: r.mode, condition: r.condition,
      open_at: r.open_at, close_at: r.close_at, per_tree: r.per_tree, total_envelopes: r.total_envelopes,
      claimed_count: claimed, remaining: r.total_envelopes - claimed,
      my_picks: myCount, max_picks: r.max_picks,
      is_open_now: r.status === 'open' && t >= r.open_at && t <= r.close_at,
    });
  }
  return { items: out, now: t };
}

export function peachState(u, d = {}) {
  const t = now();
  if (u.role === 'student' && doingNow(u.id)) throw new E('Đang làm bài thi, tạm ẩn Cây đào lì xì.', 403);
  const tree = one('SELECT * FROM peach_trees WHERE id=?', String(d.id || ''));
  if (!tree) throw new E('Không tìm thấy cây đào lì xì.', 404);
  const isHost = tree.author_id === u.id || u.role === 'admin';
  if (u.role === 'student' && !canStudentAccessTree(u.id, tree)) {
    throw new E('Bạn không thuộc lớp của cây đào này.', 403);
  }

  // CHỈ TRẢ VỀ TRẠNG THÁI ĐÃ HÁI / CHƯA HÁI — TUYỆT ĐỐI KHÔNG TRẢ gift_label / gift_type CỦA PHONG BAO CHƯA MỞ!
  const envRows = all('SELECT slot, tree_no, claimed_by, claimed_by_name, claimed_at FROM peach_envelopes WHERE tree_id=? ORDER BY slot ASC', tree.id);
  const envelopes = envRows.map(e => ({
    slot: e.slot,
    tree_no: e.tree_no,
    claimed: !!e.claimed_by,
    mine: e.claimed_by === u.id,
    // Chỉ hiện tên người hái khi là giáo viên hoặc chính học sinh đó
    claimed_by_name: (isHost || e.claimed_by === u.id) ? (e.claimed_by_name || '') : undefined,
  }));

  // Quà của riêng học sinh hiện tại (phiếu quà chỉ em đó và giáo viên thấy)
  const myGifts = all(
    'SELECT slot, gift_type, gift_label, wish, claimed_at, delivered FROM peach_envelopes WHERE tree_id=? AND claimed_by=? ORDER BY claimed_at ASC',
    tree.id, u.id
  );

  // Kiểm tra điều kiện hái cho học sinh
  let condMet = true;
  if (u.role === 'student' && tree.condition === 'assigned') {
    const done = one('SELECT 1 FROM attempts WHERE user_id=? AND submitted IS NOT NULL LIMIT 1', u.id);
    condMet = !!done;
  }

  // Nếu là giáo viên: trả thêm danh sách học sinh trong lớp để hái hộ em vắng + bảng trao quà
  let claims = undefined, students = undefined;
  if (isHost) {
    claims = all(
      `SELECT slot, gift_type, gift_label, wish, claimed_by, claimed_by_name, claimed_at, picked_by_teacher, delivered, delivered_at
       FROM peach_envelopes WHERE tree_id=? AND claimed_by IS NOT NULL ORDER BY claimed_at ASC`,
      tree.id
    );
    const cids = J(tree.class_ids_json) || [];
    if (cids.length) {
      const ph = cids.map(() => '?').join(',');
      students = all(
        `SELECT DISTINCT u.id, u.name, u.username, c.name AS class_name
         FROM members m JOIN users u ON u.id=m.user_id JOIN classes c ON c.id=m.class_id
         WHERE m.class_id IN(${ph}) AND m.status='active' AND u.role='student' ORDER BY c.name, u.name`,
        ...cids
      );
    }
  }

  return {
    id: tree.id, title: tree.title, status: tree.status, mode: tree.mode,
    condition: tree.condition, riddle_q: tree.condition === 'riddle' ? tree.riddle_q : '',
    open_at: tree.open_at, close_at: tree.close_at, now: t,
    is_open_now: tree.status === 'open' && t >= tree.open_at && t <= tree.close_at,
    max_picks: tree.max_picks, per_tree: tree.per_tree, total_envelopes: tree.total_envelopes,
    num_trees: Math.ceil(tree.total_envelopes / tree.per_tree),
    is_host: isHost, cond_met: condMet,
    envelopes, my_gifts: myGifts, claims, students,
  };
}

/* =========================================================================
 * 3. HÁI LÌ XÌ NGUYÊN TỬ (ATOMIC — CHỐNG HÁI TRÙNG, BẤM ĐÚP, HẾT GIỜ)
 * ========================================================================= */
export function peachPick(u, d = {}) {
  const t = now();
  const tree = one('SELECT * FROM peach_trees WHERE id=?', String(d.id || ''));
  if (!tree) throw new E('Không tìm thấy cây đào lì xì.', 404);
  const isHost = tree.author_id === u.id || u.role === 'admin';
  const slot = Math.round(Number(d.slot) || 0);
  if (slot < 1 || slot > tree.total_envelopes) throw new E('Số phong bao không hợp lệ.');

  // Chế độ CHƠI THỬ cho giáo viên: không tính lượt, không làm mất phong bao thật!
  if (d.trial && isHost) {
    const wishes = J(tree.wishes_json) || DEFAULT_WISHES;
    return {
      ok: true, trial: true, slot,
      gift: { gift_type: 'points', gift_label: '2 điểm Bảng vàng (Chơi thử)', wish: wishes[slot % wishes.length] },
    };
  }

  // Xác định người nhận (học sinh tự hái hoặc giáo viên hái hộ cho học sinh)
  let targetUser = u;
  let pickedByTeacher = 0;
  if (d.for_user_id && isHost) {
    const stu = one('SELECT id, name, username, role FROM users WHERE id=?', String(d.for_user_id));
    if (!stu) throw new E('Không tìm thấy học sinh được chọn.');
    targetUser = stu;
    pickedByTeacher = 1;
  } else {
    if (u.role === 'student') {
      if (doingNow(u.id)) throw new E('Đang làm bài thi, không thể hái lì xì lúc này.', 403);
      if (!canStudentAccessTree(u.id, tree)) throw new E('Bạn không thuộc lớp của cây đào này.', 403);
    }
    if (tree.mode === 'class' && !isHost) {
      throw new E('Cây đào này đang ở chế độ Hái tại lớp — thầy/cô sẽ gọi em chọn số trên bảng!');
    }
  }

  // Kiểm tra trạng thái & giờ mở/đóng (giáo viên hái hộ vẫn cho phép khi mở hoặc gia hạn)
  if (!pickedByTeacher) {
    if (tree.status !== 'open') throw new E(tree.status === 'paused' ? 'Cây đào đang tạm dừng.' : 'Cây đào đã đóng.');
    if (t < tree.open_at) throw new E('Chưa đến giờ mở hái lì xì.');
    if (t > tree.close_at) throw new E('Đã hết giờ hái lì xì.');
  }

  // Kiểm tra điều kiện hái (chỉ với học sinh tự hái)
  if (!pickedByTeacher && u.role === 'student') {
    if (tree.condition === 'assigned') {
      const done = one('SELECT 1 FROM attempts WHERE user_id=? AND submitted IS NOT NULL LIMIT 1', u.id);
      if (!done) throw new E('Em cần hoàn thành ít nhất 1 bài được giao trước khi hái lì xì nhé!');
    } else if (tree.condition === 'riddle') {
      const ans = fold(d.riddle_answer || '');
      const expected = fold(tree.riddle_a || '');
      if (!ans || !expected.split('|').map(fold).includes(ans)) {
        return { ok: false, wrong_riddle: true, message: 'Câu trả lời chưa đúng — em thử lại nhé, không mất lượt!' };
      }
    }
  }

  // TRANSACTION NGUYÊN TỬ: kiểm lượt + chiếm đúng 1 phong bao chưa có ai hái
  let result = null;
  tx(() => {
    const pickedCnt = one('SELECT count(*) n FROM peach_envelopes WHERE tree_id=? AND claimed_by=?', tree.id, targetUser.id).n;
    if (pickedCnt >= tree.max_picks) {
      // Trả về quà đã hái trước đó (idempotent khi mất mạng/bấm đúp)
      const prev = one('SELECT slot, gift_type, gift_label, wish, claimed_at FROM peach_envelopes WHERE tree_id=? AND claimed_by=? ORDER BY claimed_at DESC LIMIT 1', tree.id, targetUser.id);
      result = { ok: false, already_picked: true, message: 'Em đã dùng hết lượt hái trên cây đào này rồi!', gift: prev };
      return;
    }

    const upd = run(
      `UPDATE peach_envelopes SET claimed_by=?, claimed_by_name=?, claimed_at=?, picked_by_teacher=?
       WHERE tree_id=? AND slot=? AND claimed_by IS NULL`,
      targetUser.id, targetUser.name || targetUser.username, t, pickedByTeacher, tree.id, slot
    );
    if (!upd.changes) {
      result = { ok: false, taken: true, message: 'Phong bao này vừa có bạn hái mất! Em chọn phong bao khác nhé (không mất lượt).' };
      return;
    }

    const env = one('SELECT slot, gift_type, gift_label, wish, claimed_at FROM peach_envelopes WHERE tree_id=? AND slot=?', tree.id, slot);
    // Nếu quà là 2 điểm Bảng vàng -> cộng đúng 2 điểm (không vào sổ điểm học tập!)
    if (env.gift_type === 'points') {
      const day = vnDay(t);
      run(`INSERT OR IGNORE INTO arena_ledger(id,user_id,kind,points,ref,day,at,ukey) VALUES(?,?,?,?,?,?,?,?)`,
        uid(), targetUser.id, 'peach_lixi', 2, tree.id, day, t, `peach:${tree.id}:${slot}`);
      run(`INSERT INTO arena_points(user_id,total,updated) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET total=total+excluded.total, updated=excluded.updated`,
        targetUser.id, 2, t);
    }
    result = { ok: true, slot, gift: env };
  });

  return result;
}

/* =========================================================================
 * 4. ĐIỀU KHIỂN, TICK ĐÃ TRAO & XUẤT EXCEL (GIÁO VIÊN / QUẢN TRỊ)
 * ========================================================================= */
export function peachControl(u, d = {}) {
  const tree = one('SELECT * FROM peach_trees WHERE id=?', String(d.id || ''));
  if (!tree) throw new E('Không tìm thấy cây đào.', 404);
  if (tree.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền điều khiển cây đào này.', 403);
  const t = now();
  const act = String(d.act || '');
  if (['open', 'paused', 'closed'].includes(act)) {
    run('UPDATE peach_trees SET status=?, updated=? WHERE id=?', act, t, tree.id);
    return { ok: true, status: act };
  }
  if (act === 'extend') {
    const newClose = Number(d.close_at);
    if (!Number.isFinite(newClose) || newClose <= tree.open_at) throw new E('Thời gian đóng mới không hợp lệ.');
    run('UPDATE peach_trees SET close_at=?, updated=? WHERE id=?', newClose, t, tree.id);
    return { ok: true, close_at: newClose };
  }
  if (act === 'deliver') {
    const slot = Math.round(Number(d.slot) || 0);
    const val = d.delivered ? 1 : 0;
    run('UPDATE peach_envelopes SET delivered=?, delivered_at=? WHERE tree_id=? AND slot=?', val, val ? t : null, tree.id, slot);
    return { ok: true, delivered: !!val };
  }
  throw new E('Thao tác không hợp lệ.');
}

export function peachExportXlsx(u, d = {}) {
  const tree = one('SELECT * FROM peach_trees WHERE id=?', String(d.id || ''));
  if (!tree) throw new E('Không tìm thấy cây đào.', 404);
  if (tree.author_id !== u.id && u.role !== 'admin') throw new E('Không có quyền xuất danh sách.', 403);
  const rows = all(
    `SELECT slot, claimed_by_name, gift_type, gift_label, wish, claimed_at, delivered
     FROM peach_envelopes WHERE tree_id=? AND claimed_by IS NOT NULL ORDER BY slot ASC`,
    tree.id
  );
  const fmt = ts => ts ? new Date(ts + 7 * 36e5).toISOString().replace('T', ' ').slice(0, 16) : '';
  const buf = xlsxBuffer({
    name: 'Cay dao li xi',
    widths: [10, 26, 28, 36, 18, 12],
    header: ['Số phong bao', 'Học sinh', 'Quà nhận được', 'Lời chúc', 'Thời gian hái', 'Đã trao'],
    rows: rows.map(r => [r.slot, r.claimed_by_name || '', r.gift_label, r.wish, fmt(r.claimed_at), r.delivered ? 'Đã trao' : 'Chưa']),
  });
  return { filename: `cay-dao-li-xi-${tree.id.slice(0, 8)}.xlsx`, b64: buf.toString('base64') };
}
