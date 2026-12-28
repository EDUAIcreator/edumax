// Cơ chế "[object Object]" đợt 1 lỗi 3 (28/12) — chạy trong TIẾN TRÌNH RIÊNG
// vì core.js ở top-level cần addEventListener/document và đặt setInterval 60s
// (xem tests/collab-esc-check.mjs). Được gọi từ tests/dot1-3.test.mjs bằng
// spawnSync; thoát 0 = đạt. Thoát ngay bằng process.exit() nên interval không giữ.
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.window = globalThis; globalThis.document = { hidden: true, documentElement: { lang: '' } };
import assert from 'node:assert/strict';
const { html, raw } = await import(new URL('../public/js/core.js', import.meta.url));
const { t, tStr, setLang } = await import(new URL('../public/js/i18n.js', import.meta.url));
await setLang('vi');

// t() KHÔNG trả chuỗi: nó trả object Raw {__edumax_raw, s} để html`` chèn
// nguyên không escape lại. Nối/ghép object đó vào chuỗi thường ra "[object Object]".
const v = t('common.save');
assert.equal(typeof v, 'object', 't() phải trả object Raw, không phải chuỗi');
assert.equal(v.__edumax_raw, true);
assert.equal(typeof v.s, 'string');
assert.equal(String(v), '[object Object]', 'ép object Raw thành chuỗi phải ra "[object Object]" (đây là lỗi đã gặp)');
assert.equal(typeof tStr('common.save'), 'string', 'tStr() phải trả chuỗi thường');

// Trong html`` thì t() an toàn (val() bóc Raw); bọc thêm raw() thì hỏng vì
// Raw.s lúc đó là object, không còn là chuỗi.
assert.ok(!String(html`<p>${t('common.save')}</p>`).includes('[object Object]'), 't() trong html`` phải an toàn');
assert.ok(String(html`<p>${raw(t('common.save'))}</p>`).includes('[object Object]'), 'raw(t()) bọc đôi PHẢI ra "[object Object]" (mẫu lỗi modal đổi tên app.js:102)');
assert.ok(!String(html`<p>${tStr('common.save')}</p>`).includes('[object Object]'), 'tStr() trong chuỗi thường phải an toàn');
assert.ok(!String(html`<p>${raw(tStr('common.save'))}</p>`).includes('[object Object]'), 'raw(tStr()) an toàn vì tStr() đã là chuỗi');
console.log('DOT1-3-RAW-OK');
process.exit(0);
