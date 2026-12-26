// Tạo một bản sao lưu ngay: node scripts/backup.mjs [--force]
// Dùng biến DATA_DIR để chỉ thư mục dữ liệu (mặc định data/ trong thư mục app).
// Không --force thì bỏ qua nếu hôm nay đã có bản sao lưu.
import { runBackup, listBackups } from '../server/backup.mjs';
const force = process.argv.includes('--force');
try {
  const r = runBackup(force);
  console.log(r.exists ? `Đã có bản sao lưu hôm nay (${r.name}), không tạo thêm.` : `Đã sao lưu: ${r.name}`);
  console.log(JSON.stringify(r, null, 2));
  console.log('Các bản đang giữ:', listBackups().map(b => b.name).join(', '));
} catch (e) { console.error('Sao lưu thất bại:', e.message); process.exit(1); }
