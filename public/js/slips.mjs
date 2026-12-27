/* Phiếu in + ngày hôm nay — tách ra từ public/js/xlsx.mjs cũ khi thay bộ tạo
 * Excel bằng xlsx.js (27/12/2026). Đây KHÔNG phải mã tạo xlsx: slipsHtml /
 * renameSlipsHtml tạo tài liệu HTML in phiếu (A4), vnToday chỉ để đặt tên file.
 * Giữ nguyên nội dung, chỉ đổi chỗ ở. */
const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD (để đặt tên file). */
export const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
/* Phiếu phát tài khoản cho học sinh: tài liệu HTML độc lập, khổ A4, mỗi em
 * một phiếu có đường cắt đứt nét, không cắt đôi phiếu giữa hai trang. Mở
 * trong cửa sổ mới rồi gọi window.print() khi tải xong. */
export function slipsHtml(rows, clsName) {
  const slips = rows.map(r => `<section class="slip"><div class="cut">✂ Cắt dọc đường đứt nét</div><h2>${escHtml(r.name)}</h2>${clsName ? `<p class="cls">Lớp ${escHtml(clsName)}</p>` : ''}<p class="site">edumax.id.vn</p><dl><div><dt>Tên đăng nhập</dt><dd class="mono">${escHtml(r.username)}</dd></div><div><dt>Mật khẩu tạm</dt><dd class="mono pass">${escHtml(r.pass)}</dd></div></dl><p class="note">Đổi mật khẩu khi đăng nhập lần đầu.</p></section>`).join('');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu phát tài khoản — EduMax</title><style>@page { size: A4; margin: 12mm; } * { box-sizing: border-box; } body { font-family: "Be Vietnam Pro", system-ui, sans-serif; color: #111; margin: 0; } .slip { border: 1.5px dashed #666; border-radius: 10px; padding: 14px 20px 12px; margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; } .cut { font-size: 11px; color: #666; text-align: right; } h2 { font-size: 20px; margin: 2px 0; } .cls { margin: 0 0 2px; color: #444; } .site { margin: 0 0 10px; color: #0154AB; font-weight: 700; } dl { margin: 0; } dl div { display: flex; gap: 12px; align-items: baseline; margin: 4px 0; } dt { width: 130px; flex: none; color: #444; } dd { margin: 0; } .mono { font-family: Consolas, "Courier New", monospace; } .pass { font-size: 26px; font-weight: 700; letter-spacing: 2px; } .note { margin: 10px 0 0; font-size: 13px; color: #444; }</style></head><body>${slips}<script>window.addEventListener('load', () => window.print());</script></body></html>`;
}
/* --- Đổi tên đăng nhập (delta 22:11): phiếu in tên mới, KHÔNG kèm mật khẩu
 * (mật khẩu không đổi khi đổi tên). Cùng khổ giấy/kiểu phiếu với slipsHtml. --- */
export function renameSlipsHtml(rows) {
  const slips = rows.map(r => `<section class="slip"><div class="cut">✂ Cắt dọc đường đứt nét</div><h2>${escHtml(r.name)}</h2><p class="site">edumax.id.vn</p><dl><div><dt>Tên đăng nhập mới</dt><dd class="mono pass">${escHtml(r.newUsername)}</dd></div></dl><p class="note">Mật khẩu không đổi. Tên cũ còn dùng được 30 ngày.</p></section>`).join('');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu tên đăng nhập mới — EduMax</title><style>@page { size: A4; margin: 12mm; } * { box-sizing: border-box; } body { font-family: "Be Vietnam Pro", system-ui, sans-serif; color: #111; margin: 0; } .slip { border: 1.5px dashed #666; border-radius: 10px; padding: 14px 20px 12px; margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; } .cut { font-size: 11px; color: #666; text-align: right; } h2 { font-size: 20px; margin: 2px 0; } .cls { margin: 0 0 2px; color: #444; } .site { margin: 0 0 10px; color: #0154AB; font-weight: 700; } dl { margin: 0; } dl div { display: flex; gap: 12px; align-items: baseline; margin: 4px 0; } dt { width: 130px; flex: none; color: #444; } dd { margin: 0; } .mono { font-family: Consolas, "Courier New", monospace; } .pass { font-size: 26px; font-weight: 700; letter-spacing: 2px; } .note { margin: 10px 0 0; font-size: 13px; color: #444; }</style></head><body>${slips}<script>window.addEventListener('load', () => window.print());</script></body></html>`;
}
