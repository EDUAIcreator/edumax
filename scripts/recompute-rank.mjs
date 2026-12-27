// Tính lại bảng xếp hạng từ bài làm gốc / sổ điểm Bảng vàng (đối soát).
// Bảng xếp hạng không lưu bảng tổng riêng: mỗi lần đọc là tính lại từ
// attempts (kind 'daily', theo ngày của bộ đề) hoặc golden_ledger, rồi đệm
// 60 giây. Script này bỏ đệm, tính lại và in top 10 + số liệu gốc để đối
// soát — dùng khi nghi ngờ bảng hiển thị sai sau sự cố dữ liệu.
// Cách dùng: DATA_DIR=/đường/dẫn/data node scripts/recompute-rank.mjs
//   [--board daily|golden] [--period day|week|month|semester]
//   [--scope class|grade|school] [--class <id lớp>] [--user <id học sinh>]
// Có thể chạy khi máy chủ đang chạy (chỉ đọc). Mặc định: bảng Làm đề,
// tuần này, toàn trường, người xem là học sinh đầu tiên có trong dữ liệu.
import { all, one } from '../server/db.mjs';
import { rankData, bustRankCache, periodRange } from '../server/daily.mjs';

const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const board = opt('--board') || 'daily';
const period = opt('--period') || 'week';
const scope = opt('--scope') || 'school';
const classId = opt('--class') || null;
let viewer = null;
const userId = opt('--user');
if (userId) viewer = one('SELECT * FROM users WHERE id=?', userId);
if (!viewer) viewer = one("SELECT * FROM users WHERE role='student' ORDER BY created LIMIT 1");
if (!viewer) { console.error('Chưa có học sinh nào trong dữ liệu.'); process.exit(1); }

bustRankCache();
const d = rankData(viewer, { board, period, scope, class_id: classId });
console.log(`Bảng: ${d.board === 'daily' ? 'Làm đề' : 'Chăm học'} · ${d.periodLabel} · ${d.scope === 'class' ? 'Lớp ' + (d.className || '') : d.scope === 'grade' ? 'Khối ' + d.grade : 'Toàn trường'}`);
console.log(`Tổng số học sinh có điểm: ${d.total}`);
if (d.notice) console.log('Ghi chú: ' + d.notice);
for (const r of [...d.podium, ...d.list].slice(0, 10)) {
  console.log(`#${r.rank} ${r.name} — ${r.points} điểm · ${r.days} ngày · ${r.move === 'new' ? 'mới' : r.move > 0 ? '▲' + r.move : r.move < 0 ? '▼' + (-r.move) : '–'}`);
}
if (d.me) console.log(`Vị trí của em (${viewer.name}): ${d.me.rank ? 'hạng ' + d.me.rank : 'chưa có hạng'} · ${d.me.points} điểm · ${d.me.days} ngày`);
// Đối soát với số liệu gốc trong kỳ.
const rg = periodRange(d.period);
if (board === 'daily') {
  const n = one(`SELECT count(*) n, count(DISTINCT user_id) u, coalesce(sum(score),0) s FROM attempts a JOIN daily_sets ds ON ds.set_id=a.set_id WHERE a.kind='daily' AND a.submitted IS NOT NULL AND a.score IS NOT NULL AND ds.day>=? AND ds.day<=?`, rg.from, rg.to);
  console.log(`Đối soát gốc: ${n.n} lượt đề hôm nay đã nộp · ${n.u} học sinh · tổng ${n.s} điểm (${rg.from} → ${rg.to}).`);
} else {
  const n = one(`SELECT count(*) n, count(DISTINCT user_id) u, coalesce(sum(points),0) s FROM golden_ledger WHERE day>=? AND day<=?`, rg.from, rg.to);
  console.log(`Đối soát gốc: ${n.n} dòng sổ điểm · ${n.u} học sinh · tổng ${n.s} điểm (${rg.from} → ${rg.to}).`);
}
