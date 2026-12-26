// Tính lại bảng tổng hợp điểm Bảng vàng từ sổ điểm (đối soát).
// Cách dùng: DATA_DIR=/đường/dẫn/data node scripts/recompute-golden.mjs [--user <id>]
// Có thể chạy khi máy chủ đang chạy (mỗi dòng tổng cập nhật trong một giao
// dịch, SQLite khóa ghi tối đa 5 giây rồi thử lại); để đối soát toàn bộ sau
// sự cố dữ liệu thì nên dừng máy chủ trước.
import { recomputeTotals } from '../server/golden.mjs';
const arg = process.argv.indexOf('--user');
const userId = arg >= 0 ? process.argv[arg + 1] : null;
const r = recomputeTotals(userId || null);
console.log(userId ? `Đã tính lại tổng điểm cho ${userId}.` : `Đã tính lại tổng điểm cho ${r.users} học sinh từ sổ điểm.`);
