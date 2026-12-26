// Khôi phục dữ liệu từ một bản sao lưu:
//   node scripts/restore.mjs <ngày YYYY-MM-DD | đường dẫn tới thư mục bản sao> --i-stopped-the-server
// BẮT BUỘC dừng máy chủ EduMax trước khi khôi phục (trên Railway: dừng service
// rồi chạy lệnh này trong cùng volume; trên máy riêng: tắt node rồi chạy).
// Lệnh làm các bước: đọc manifest của bản sao lưu, chụp nhanh dữ liệu hiện tại
// sang data/.pre-restore-<thời gian>/ (để quay lại nếu cần), thay edumax.db và
// thư mục files/ bằng bản sao lưu, rồi mở lại DB đã khôi phục và đối chiếu số
// lượng tài khoản/lớp/đề/kỳ thi/bài làm với manifest. Thất bại ở bước nào thì
// dừng ngay và giữ nguyên dữ liệu hiện tại.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA, FILES } from '../server/db.mjs';

const [arg, ...rest] = process.argv.slice(2);
if (!arg || !rest.includes('--i-stopped-the-server')) {
  console.error('Cách dùng: node scripts/restore.mjs <ngày YYYY-MM-DD | đường dẫn> --i-stopped-the-server');
  console.error('Hãy DỪNG máy chủ EduMax trước khi khôi phục, vì lệnh sẽ thay trực tiếp file dữ liệu.');
  process.exit(2);
}
const src = existsSync(arg) ? resolve(arg) : join(DATA, 'backups', arg);
if (!existsSync(join(src, 'edumax.db')) || !existsSync(join(src, 'manifest.json'))) { console.error('Không tìm thấy bản sao lưu hợp lệ tại', src); process.exit(1); }
const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const snap = join(DATA, `.pre-restore-${stamp}`);
mkdirSync(snap, { recursive: true });
try {
  if (existsSync(join(DATA, 'edumax.db'))) cpSync(join(DATA, 'edumax.db'), join(snap, 'edumax.db'));
  if (existsSync(FILES)) cpSync(FILES, join(snap, 'files'), { recursive: true });
  console.log('Đã chụp nhanh dữ liệu hiện tại vào', snap);
  for (const suf of ['', '-wal', '-shm']) rmSync(join(DATA, 'edumax.db' + suf), { force: true });
  cpSync(join(src, 'edumax.db'), join(DATA, 'edumax.db'));
  rmSync(FILES, { recursive: true, force: true });
  cpSync(join(src, 'files'), FILES, { recursive: true });
  const db = new DatabaseSync(join(DATA, 'edumax.db'), { readOnly: true });
  const n = t => db.prepare(`SELECT count(*) n FROM ${t}`).get().n;
  const got = { users: n('users'), classes: n('classes'), exams: n('exams'), contests: n('contests'), attempts: n('attempts'), submitted: db.prepare('SELECT count(*) n FROM attempts WHERE submitted IS NOT NULL').get().n, files: n('files') };
  db.close();
  const bad = Object.entries(manifest.counts || {}).filter(([k, v]) => got[k] !== v);
  if (bad.length) { console.error('Số liệu sau khôi phục KHÔNG khớp manifest:', bad.map(([k, v]) => `${k}: manifest ${v}, thực tế ${got[k]}`).join('; ')); console.error('Dữ liệu cũ vẫn còn trong', snap); process.exit(1); }
  console.log(`Đã khôi phục bản sao lưu ${manifest.name} (tạo lúc ${new Date(manifest.created).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}).`);
  console.log('Số liệu khớp manifest:', JSON.stringify(got), `· ${readdirSync(FILES).length} tệp trong files/ (manifest ghi ${manifest.diskFiles}).`);
  console.log('Khởi động lại máy chủ để dùng dữ liệu đã khôi phục.');
} catch (e) { console.error('Khôi phục thất bại:', e.message, '\nDữ liệu hiện tại vẫn còn trong', snap); process.exit(1); }
