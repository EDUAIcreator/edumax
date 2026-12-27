// Kiểm tra render dòng thông báo (bell.js): chấm chưa đọc là thẻ thật,
// tên đề / tên học sinh độc hại phải được thoát, không lọt mã, không
// "[object Object]". Chạy trong TIẾN TRÌNH RIÊNG vì bell.js kéo core.js
// (top-level cần addEventListener / document, đặt setInterval 60s) —
// import trực tiếp trong file test sẽ làm runner treo chờ thoát.
// Được gọi từ tests/notif-panel.test.mjs bằng spawnSync; thoát 0 = đạt.
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.window = globalThis;
globalThis.document = { hidden: true, documentElement: { lang: '' } };
import assert from 'node:assert/strict';
const bell = await import(new URL('../public/js/bell.js', import.meta.url));
const { setLang } = await import(new URL('../public/js/i18n.js', import.meta.url));
await setLang('vi');

const now = Date.now();
const evilTitle = 'ĐỀ ÔN TẬP CUỐI HỌC KỲ I - ĐỀ SỐ 01 <script>alert(1)</script> & "trích dẫn"';
const score = { id: 'n1', kind: 'score', title: `Bài ${evilTitle} đã có điểm`, body: 'Điểm đã được cập nhật. Mở trang kết quả để xem.', ref: 'att-xyz', created: now, read: false };
const row = String(bell.notifRow(score));
assert.ok(row.includes('<span class="unread-dot" role="img" aria-label="Chưa đọc"></span>'), 'chấm chưa đọc phải là thẻ thật, không bị thoát');
assert.ok(!row.includes('&lt;span'), 'không được có thẻ đã thoát &lt;span trong dòng');
assert.ok(row.includes('&lt;script&gt;') && row.includes('&amp;'), 'tên đề độc hại phải được thoát thành &lt;script&gt; / &amp;');
assert.ok(!row.includes('<script>'), 'không được lọt thẻ <script> thật');
assert.ok(row.includes('>Đã có điểm<'), 'tiêu đề thông báo điểm phải là "Đã có điểm"');
assert.ok(row.includes('ĐỀ ÔN TẬP CUỐI HỌC KỲ I - ĐỀ SỐ 01'), 'nội dung phải là tên đề');
assert.ok(row.includes('data-href="#/ket-qua/att-xyz"'), 'bấm dòng điểm phải mở đúng trang kết quả');
assert.ok(!row.includes('[object Object]'), 'không được có [object Object]');

const readRow = String(bell.notifRow({ ...score, read: true }));
assert.ok(!readRow.includes('unread-dot'), 'dòng đã đọc không có chấm');

const essay = { id: 'n2', kind: 'score', title: `Bài tự luận ${evilTitle} đã có điểm`, body: 'Điểm đã được công bố.', ref: 'essay:abc-1:user-2', created: now, read: false };
assert.ok(String(bell.notifRow(essay)).includes('data-href="#/tu-luan/abc-1"'), 'điểm tự luận mở đúng trang tự luận');

const contest = { id: 'n3', kind: 'contest', title: 'Bài mới: <b>X</b>', body: '<img src=x onerror=alert(1)>', ref: 'c1', created: now, read: false };
const contestRow = String(bell.notifRow(contest));
assert.ok(contestRow.includes('&lt;b&gt;') && contestRow.includes('&lt;img'), 'tiêu đề/nội dung loại khác cũng phải được thoát');
assert.ok(contestRow.includes('data-href="#/ky-thi/c1"'), 'bài mới mở đúng kỳ thi');

const longWord = 'A'.repeat(200);
const longRow = String(bell.notifRow({ id: 'n4', kind: 'deadline', title: 'Sắp hết hạn', body: longWord, ref: '', created: now, read: false }));
assert.ok(longRow.includes(longWord), 'từ dài không dấu cách vẫn hiện đủ (CSS lo việc ngắt dòng)');

assert.ok(String(bell.notifIcon('score')).includes('M4 12l5 5L20 6'), 'có điểm = dấu tích');
assert.ok(String(bell.notifIcon('deadline')).includes('M12 21a9 9'), 'sắp hết hạn = đồng hồ');
assert.ok(String(bell.notifIcon('pending')).includes('M9 11a3.5'), 'vào lớp = nhóm người');
assert.ok(String(bell.notifIcon('la-loai')).includes('M4 5h16v11H9l-5 4z'), 'loại lạ = bong bóng mặc định');

assert.ok(bell.notifTime(now).includes('hôm nay'), 'hôm nay: "14:15 hôm nay"');
assert.ok(bell.notifTime(now - 864e5).startsWith('Hôm qua,'), 'hôm qua: "Hôm qua, 14:15"');
assert.ok(/\d{2}:\d{2}, \d{2}\/\d{2}\/\d{4}/.test(bell.notifTime(now - 5 * 864e5)), 'cũ hơn: "14:15, 25/12/2026" (dd/MM/yyyy)');
assert.equal(bell.bellHref({ kind: 'sched_new', ref: 'sched:school:sch-1:xyz', id: 'n9' }), '#/lich-thi/school:sch-1?n=n9', 'lịch thi mở đúng buổi qua link()');

const mk = (created, i) => ({ id: 'p' + i, kind: 'contest', title: 'Bài ' + i, body: 'b', ref: 'c' + i, created, read: i % 2 === 0 });
const list = [...Array(3)].map((_, i) => mk(now - i * 60000, i))
  .concat([...Array(9)].map((_, i) => mk(now - 864e5 - i * 60000, i + 3)));
const page1 = String(bell.notifPageHtml(list, 0, 10));
assert.ok(page1.includes('Hôm nay') && page1.includes('Trước đó'), 'trang 1 có cả hai nhóm Hôm nay / Trước đó');
const page2 = String(bell.notifPageHtml(list, 10, 10));
assert.ok(!page2.includes('notif-grp'), 'trang 2 cùng ngày với dòng trước nên không lặp tiêu đề nhóm');
const pager = bell.createPager([...Array(50)].map((_, i) => mk(now - i * 60000, i)));
let pages = 0; while (pager.next()) pages++;
assert.equal(pages, 5, '50 thông báo chia 5 trang x 10');
assert.ok(pager.done && pager.next() === null, 'hết trang thì done');

console.log('NOTIF-RENDER-OK');
process.exit(0);
