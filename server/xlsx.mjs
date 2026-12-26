/* Xuất .xlsx phía máy chủ: dùng chung bộ tạo file của trình duyệt
 * (public/js/xlsx.mjs — thuần, không dùng DOM), chỉ đổi sang Buffer. */
import { xlsxBytes } from '../public/js/xlsx.mjs';
export const xlsxBuffer = sheet => Buffer.from(xlsxBytes(sheet));
