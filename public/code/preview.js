/* Khung xem trước HTML/CSS/JS của Phòng code.
 * Tài liệu này được tải bằng điều hướng thường (không phải srcdoc/blob) nên
 * nó nhận CSP riêng của máy chủ cho /code/preview.html — CSP đó cho phép
 * script nội tuyến (mã người dùng), còn iframe vẫn có sandbox="allow-scripts"
 * (không allow-same-origin) nên mã trong khung không chạm được cookie, DOM
 * hay API của EduMax. Mọi gọi mạng bị chặn bởi connect-src 'none'. */
(function () {
  'use strict';
  // Chặn console của mã người dùng, chuyển về trang cha qua postMessage.
  function post(level, text) {
    try { parent.postMessage({ edumaxConsole: true, level: level, text: text }, '*'); } catch (e) { /* khung cha đã đóng */ }
  }
  window.addEventListener('error', function (e) {
    post('error', (e.message || 'Lỗi') + (e.lineno ? ' (dòng ' + e.lineno + ')' : ''));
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
