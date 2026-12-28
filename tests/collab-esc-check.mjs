// Kiểm tra hiển thị đã thoát ký tự của public/js/core.js (esc/html/rich).
// Chạy trong TIẾN TRÌNH RIÊNG vì core.js ở top-level cần addEventListener /
// document của trình duyệt (nhịp tim activity, core.js:71) và đặt setInterval
// 60s — import trực tiếp trong file test sẽ làm runner treo chờ thoát.
// Tiến trình này thoát ngay bằng process.exit() nên interval không giữ nó.
// Được gọi từ tests/collab.test.mjs bằng spawnSync; thoát 0 = đạt.
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.window = globalThis; globalThis.document = { hidden: true };
const { esc, html, rich } = await import(new URL('../public/js/core.js', import.meta.url));
import assert from 'node:assert/strict';
const evil = `<script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">bấm</a>`;
const out = String(html`<p>${evil}</p>`);
assert.ok(!out.includes('<script>') && out.includes('&lt;script&gt;') && out.includes('&lt;img'), 'html`` phải thoát thẻ thành &lt;...&gt;');
/* rich(): văn bản thường được esc(); 'onerror=' chỉ còn là chữ thường nằm
 * trong &lt;img ...&gt; đã thoát, không phải thuộc tính thật — kiểm tra bằng
 * regex thẻ thật thay vì tìm chuỗi con 'onerror='. */
const richOut = String(rich(evil));
assert.ok(!/<(script|img|svg|iframe|a|input|button)[\s>]/.test(richOut) && richOut.includes('&lt;script&gt;') && richOut.includes('&lt;img'), 'rich() không được để lọt thẻ thật');
assert.equal(esc(`"'><&`), '&quot;&#39;&gt;&lt;&amp;');
console.log('ESC-OK');
process.exit(0);
