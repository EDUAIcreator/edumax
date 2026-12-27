/* Dịch lỗi JavaScript thành tiếng Việt (giữ nguyên ý của thông báo gốc).
 * Hàm thuần (không dùng DOM hay biến ngoài) để test Node có thể trích ra
 * và chạy trực tiếp, giống sqlExplain trong public/code/code.js. */
function jsExplain(msg) {
  var m = String(msg || '').replace(/^Uncaught\s+/, '');
  var t;
  if ((t = /(\w+) is not defined/.exec(m))) return { main: 'Chưa định nghĩa "' + t[1] + '".', hint: 'Kiểm tra chính tả, hoặc biến/hàm chưa được tạo.' };
  if ((t = /(\w+) is not a function/.exec(m))) return { main: '"' + t[1] + '" không phải là hàm.', hint: 'Kiểm tra tên hàm và dấu ngoặc — có thể bạn gọi nhầm một biến thành hàm.' };
  if ((t = /Cannot read properties of (null|undefined) \(reading '([^']+)'\)/.exec(m))) return { main: 'Đang đọc thuộc tính "' + t[2] + '" của một giá trị trống.', hint: 'Có thể getElementById không tìm thấy phần tử — kiểm tra id trong phần HTML.' };
  if ((t = /Cannot set properties of (null|undefined) \(setting '([^']+)'\)/.exec(m))) return { main: 'Đang gán thuộc tính "' + t[2] + '" cho một giá trị trống.', hint: 'Có thể getElementById không tìm thấy phần tử — kiểm tra id trong phần HTML.' };
  if ((t = /Cannot access '([^']+)' before initialization/.exec(m))) return { main: '"' + t[1] + '" được dùng trước khi khai báo.', hint: 'Chuyển dòng khai báo bằng let/const lên trước chỗ dùng.' };
  if ((t = /Identifier '([^']+)' has already been declared/.exec(m))) return { main: '"' + t[1] + '" đã được khai báo rồi.', hint: 'Đổi tên biến hoặc xóa dòng khai báo trùng.' };
  if (/Unexpected token/.test(m)) return { main: 'Lỗi cú pháp.', hint: 'Kiểm tra dấu ngoặc, dấu phẩy và dấu ngoặc nhọn — có thể thừa hoặc thiếu một dấu.' };
  if (/Unexpected end of input/.test(m)) return { main: 'Lỗi cú pháp: câu lệnh chưa kết thúc.', hint: 'Kiểm tra dấu ngoặc hoặc dấu ngoặc nhọn chưa đóng.' };
  if (/^SyntaxError/.test(m)) return { main: 'Lỗi cú pháp.', hint: 'Kiểm tra dấu ngoặc, dấu phẩy và dấu ngoặc nhọn.' };
  if (/^TypeError/.test(m)) return { main: 'Lỗi kiểu dữ liệu.', hint: 'Kiểm tra giá trị bạn đang dùng — có thể nó đang trống (null) hoặc sai kiểu.' };
  if (/^ReferenceError/.test(m)) return { main: 'Lỗi tên chưa định nghĩa.', hint: 'Kiểm tra chính tả, hoặc biến/hàm chưa được tạo.' };
  return { main: '', hint: '' };
}

/* Khung xem trước HTML/CSS/JS của Phòng code.
 * Tài liệu này được tải bằng điều hướng thường (không phải srcdoc/blob) nên
 * nó nhận CSP riêng của máy chủ cho /code/preview.html — CSP đó cho phép
 * script nội tuyến (mã người dùng), còn iframe vẫn có sandbox="allow-scripts"
 * (không allow-same-origin) nên mã trong khung không chạm được cookie, DOM
 * hay API của EduMax. Mọi gọi mạng bị chặn bởi connect-src 'none'.
 * Trang cha tải lại khung mỗi lần bấm Xem trước nên mã luôn chạy trong tài
 * liệu mới (biến toàn cục, bộ hẹn giờ và sự kiện cũ không sót lại). */
(function () {
  'use strict';
  // Chặn console của mã người dùng, chuyển về trang cha qua postMessage.
  function post(level, text) {
    try { parent.postMessage({ edumaxConsole: true, level: level, text: text }, '*'); } catch (e) { /* khung cha đã đóng */ }
  }
  window.addEventListener('error', function (e) {
    var ex = jsExplain(e.message || 'Lỗi');
    var text = (ex.main || (e.message || 'Lỗi')) + (e.lineno ? ' (dòng ' + e.lineno + ')' : '');
    if (ex.hint) text += ' Gợi ý: ' + ex.hint;
    post('error', text);
  });
  ['log', 'info', 'warn', 'error'].forEach(function (m) {
    var orig = console[m].bind(console);
    console[m] = function () {
      var a = Array.prototype.slice.call(arguments).map(function (x) {
        try { return typeof x === 'object' ? JSON.stringify(x) : String(x); } catch (e) { return '[không hiển thị được]'; }
      });
      post(m === 'error' ? 'error' : m === 'warn' ? 'warn' : 'log', a.join(' '));
      try { orig.apply(console, arguments); } catch (e) {}
    };
  });
  // Nhận mã từ trang cha, dựng lại nội dung khung xem trước.
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.type !== 'preview') return;
    var d = e.data;
    document.querySelectorAll('style[data-user], script[data-user]').forEach(function (el) { el.remove(); });
    document.body.innerHTML = d.html || '';
    // Thẻ <script> chèn bằng innerHTML không chạy — tạo lại từng thẻ để mã
    // viết thẳng trong phần HTML được thực thi, đúng thứ tự trong tài liệu
    // (trước mã ở ô JavaScript bên dưới).
    document.querySelectorAll('body script').forEach(function (old) {
      var sc = document.createElement('script');
      if (old.src) sc.src = old.src;
      else sc.textContent = old.textContent;
      sc.setAttribute('data-user', '1');
      old.replaceWith(sc);
    });
    if (d.css) {
      var st = document.createElement('style');
      st.setAttribute('data-user', '1');
      st.textContent = d.css;
      document.head.appendChild(st);
    }
    if (d.js) {
      var sc = document.createElement('script');
      sc.setAttribute('data-user', '1');
      sc.textContent = d.js;
      document.body.appendChild(sc);
    }
  });
})();
