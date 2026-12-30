// Sao lưu tự động hằng ngày — Mục 1.
// Dữ liệu EduMax là một file SQLite (data/edumax.db) và thư mục tệp
// (data/files). Một bản sao lưu gồm cả hai, đặt trong data/backups/<ngày>.
// Cách chạy hằng ngày: máy chủ đang chạy gọi maybeDailyBackup() trong sweep()
// (sweep chạy mỗi 30 giây và ở nhiều action); nếu hôm nay chưa có bản sao lưu
// thì tạo một bản. Ngoài ra quản trị viên bấm "Sao lưu ngay" hoặc chạy
// `node scripts/backup.mjs`. Giữ đúng 7 bản gần nhất.
// Giới hạn: sao lưu chạy đồng bộ trong tiến trình máy chủ nên có thể chặn
// vòng lặp sự kiện vài giây nếu thư mục files lớn; khôi phục bắt buộc dừng
// máy chủ trước (xem scripts/restore.mjs).
import { DatabaseSync } from 'node:sqlite';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, FILES, one } from './db.mjs';

export const BACKUPS = join(DATA, 'backups');
export const KEEP = 7;
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const esc = s => String(s).replace(/'/g, "''");

export function manifestCounts() {
  const n = t => one(`SELECT count(*) n FROM ${t}`)?.n ?? 0;
  return { users: n('users'), classes: n('classes'), exams: n('exams'), contests: n('contests'), attempts: n('attempts'), submitted: one("SELECT count(*) n FROM attempts WHERE submitted IS NOT NULL")?.n ?? 0, files: n('files') };
}
function diskFiles() { try { return readdirSync(FILES).length; } catch { return 0; } }

export function runBackup(force = false) {
  mkdirSync(BACKUPS, { recursive: true });
  const name = vnToday(), dest = join(BACKUPS, name);
  if (existsSync(dest) && !force) { prune(); return { name, exists: true }; }
  const tmp = join(BACKUPS, `.tmp-${name}-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(join(tmp, 'files'), { recursive: true });
  // VACUUM INTO qua kết nối riêng: đọc được dữ liệu đã commit trong lúc máy
  // chủ đang chạy mà không cần dừng máy chủ (đã thử thật với 2 kết nối).
  const src = new DatabaseSync(join(DATA, 'edumax.db'));
  try { src.exec('PRAGMA busy_timeout=10000'); src.exec(`VACUUM INTO '${esc(join(tmp, 'edumax.db'))}'`); } finally { src.close(); }
  // R-021: thư mục files có thể vắng mặt (db.mjs chỉ tạo lúc khởi động) —
  // cpSync ném ENOENT lstat khi nguồn không tồn tại, làm backupNow 500.
  // Tạo lại thư mục trống trước khi chép: bản sao lưu vẫn đầy đủ.
  mkdirSync(FILES, { recursive: true });
  cpSync(FILES, join(tmp, 'files'), { recursive: true });
  const manifest = { name, created: Date.now(), counts: manifestCounts(), diskFiles: diskFiles() };
  writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2));
  rmSync(dest, { recursive: true, force: true });
  renameSync(tmp, dest);
  prune();
  return manifest;
}
export function prune() {
  let ds = [];
  try { ds = readdirSync(BACKUPS).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(); } catch { return; }
  while (ds.length > KEEP) rmSync(join(BACKUPS, ds.shift()), { recursive: true, force: true });
}
export function listBackups() {
  let ds = [];
  try { ds = readdirSync(BACKUPS).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse(); } catch { return []; }
  return ds.map(d => { try { return JSON.parse(readFileSync(join(BACKUPS, d, 'manifest.json'), 'utf8')); } catch { return { name: d, created: null, counts: null, diskFiles: null }; } });
}
let lastTry = 0;
export function maybeDailyBackup() {
  const t = Date.now();
  if (t - lastTry < 3600e3) return;
  lastTry = t;
  try { if (!existsSync(join(BACKUPS, vnToday()))) runBackup(); } catch (e) { console.error('Sao lưu tự động thất bại:', e.message); }
}
