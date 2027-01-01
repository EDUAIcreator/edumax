// Bảng Thông báo (đặc tả 27/12): chấm chưa đọc là thẻ html`` thật (không
// phải chuỗi thường bị thoát thành chữ), nội dung người dùng luôn được
// thoát, bố cục .notif đúng đặc tả, khóa i18n đủ VI+EN, số phiên bản mới.
// Kiểm tra render thật (thoát ký tự, nhóm ngày, chia trang) nằm ở
// tests/notif-render-check.mjs — chạy trong tiến trình riêng vì bell.js
// kéo core.js (setInterval 60s giữ runner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const bellJs = read('../public/js/bell.js');
const mobileJs = read('../public/js/mobile.js');
const coreJs = read('../public/js/core.js');
const styleCss = read('../public/style.css');
const mobileCss = read('../public/mobile.css');
const indexHtml = read('../public/index.html');
const fragMod = await import(new URL('../public/i18n/frag.shell.js', import.meta.url));
const frag = fragMod.default;

test('chấm chưa đọc là phần tử html`` thật, không phải chuỗi thường', () => {
  assert.ok(bellJs.includes('html`<span class="unread-dot"'), 'bell.js: unread-dot phải tạo bằng html``');
  assert.ok(!bellJs.includes("'<span class=\"unread-dot\"") && !bellJs.includes('"<span class="unread-dot"'), 'bell.js: không còn chuỗi thường chứa thẻ unread-dot');
  assert.ok(!mobileJs.includes("'<span class=\"unread-dot\"") && !mobileJs.includes('"<span class="unread-dot"'), 'mobile.js: không còn chuỗi thường chứa thẻ unread-dot (lỗi gốc)');
});

test('không dùng raw() cho nội dung người dùng', () => {
  for (const [name, src] of [['bell.js', bellJs], ['mobile.js', mobileJs]]) {
    const raws = [...src.matchAll(/raw\(([^)]*)\)/g)].map(m => m[1].trim());
    assert.ok(raws.length > 0, `${name}: vẫn còn raw() hợp lệ cho icon`);
    assert.ok(raws.every(a => a === 'BELL'), `${name}: raw() chỉ được dùng cho hằng icon BELL, không cho tên đề/tên học sinh (XSS): ${raws.join(', ')}`);
  }
  assert.ok(!/raw\(\s*x\.(title|body|name)/.test(bellJs + mobileJs), 'không raw() tiêu đề/nội dung thông báo');
});

test('mọi đường dẫn thông báo đi qua link() chung', () => {
  assert.ok(!/'#\//.test(bellJs) && !/"#\//.test(bellJs), 'bell.js: không còn hash viết tay, mọi đích qua link()');
  assert.ok(bellJs.includes("link(`/lich-thi/") && bellJs.includes("link(`/ky-thi") && bellJs.includes("link(`/tu-luan/") && bellJs.includes("link(`/ket-qua/") && bellJs.includes("link(`/lop-hoc/"), 'bellHref nối đủ các đích qua link()');
});

test('CSS .notif đúng đặc tả ở cả style.css và mobile.css', () => {
  for (const [name, css] of [['style.css', styleCss], ['mobile.css', mobileCss]]) {
    for (const cls of ['.notif', '.notif-ic', '.notif-body', '.notif-title', '.notif-text', '.notif-time', '.unread-dot', '.notif-grp']) {
      assert.ok(css.includes(cls), `${name}: thiếu ${cls}`);
    }
    assert.ok(/grid-template-columns:\s*40px minmax\(0,\s*1fr\) 10px/.test(css), `${name}: .notif phải là grid 40px 1fr 10px`);
    assert.ok(/\.unread-dot\s*\{[^}]*width:\s*10px/.test(css), `${name}: .unread-dot rộng 10px`);
    assert.ok(css.includes('background:#D9480F') || css.includes('background: #D9480F'), `${name}: .unread-dot màu #D9480F`);
    assert.ok(css.includes('-webkit-line-clamp:2') || css.includes('-webkit-line-clamp: 2'), `${name}: tiêu đề kẹp tối đa 2 dòng`);
  }
  assert.ok(styleCss.includes('.bell-n[hidden]{display:none}'), 'style.css: .bell-n[hidden] phải thắng display:grid để số 0 ẩn được');
  assert.ok(/\.bell-pop\{[^}]*max-height:\s*min\(85vh,640px\)/.test(styleCss), 'style.css: bảng desktop cao tối đa 85vh');
  assert.ok(mobileCss.includes('max-height: 85dvh'), 'mobile.css: bảng trượt cao tối đa 85dvh');
  assert.ok(mobileCss.includes('.msheet .sh-hd') && /position:\s*sticky/.test(mobileCss), 'mobile.css: tiêu đề bảng trượt sticky khi cuộn');
});

test('khóa i18n notif.* đủ cả VI và EN', () => {
  const keys = ['notif.unread', 'notif.score_title', 'notif.read_all', 'notif.empty', 'notif.today', 'notif.earlier', 'notif.time_today', 'notif.time_yesterday', 'notif.time_older'];
  for (const lang of ['vi', 'en']) {
    for (const k of keys) {
      assert.ok(typeof frag[lang][k] === 'string' && frag[lang][k].length > 0, `${lang}: thiếu khóa ${k}`);
    }
  }
  assert.ok(frag.vi['notif.time_older'].includes('{time}') && frag.vi['notif.time_older'].includes('{date}'), 'time_older phải có {time} và {date}');
});

test('icon đồng hồ và số phiên bản mới', () => {
  assert.ok(coreJs.includes("clock: 'M12 21a9 9"), 'core.js: thiếu icon clock cho loại sắp hết hạn');
  assert.ok(mobileJs.includes("APP_VERSION = '2026.12.30-chamhangloat.1'"), 'mobile.js: số phiên bản phải là 2026.12.30-chamhangloat.1');
  assert.ok(!indexHtml.includes('20261227-iphone1') && !indexHtml.includes('20261227-notif1') && !indexHtml.includes('20261228-motde1') && (indexHtml.match(/\?v=20261230-chamhangloat1/g) || []).length >= 5, 'index.html: mọi asset phải lên ?v=20261230-chamhangloat1');
});

test('render check: thoát ký tự + nhóm ngày + chia trang', () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./notif-render-check.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(r.status, 0, `notif-render-check.mjs phải thoát 0 (stdout: ${r.stdout}\nstderr: ${r.stderr})`);
  assert.ok(r.stdout.includes('NOTIF-RENDER-OK'), 'render check phải in NOTIF-RENDER-OK');
});
