// ============================================================================
// EduMax — js/embedded-browser-banner.js
// Nhận diện trình duyệt nhúng (Zalo, Messenger, Facebook, Instagram,
// TikTok, Line và WebView nói chung), hiện banner hướng dẫn mở bằng
// trình duyệt chính của máy, và vô hiệu hoá nút đăng nhập Google khi
// còn ở trình duyệt nhúng (Google chặn đăng nhập trong WebView nhúng).
//
// Cách gắn vào index.html, đặt trước script chính của EduMax:
//   <script src="./js/embedded-browser-banner.js"></script>
// Script tự chạy khi trang tải xong. Nút Google trong giao diện cần có
// thuộc tính data-google-login để script khoá nút:
//   <button data-google-login>Đăng nhập bằng Google</button>
// Component React cũng có thể tự kiểm tra:
//   const embedded = window.EduMaxEmbedded.detect().embedded;
// ============================================================================

(function () {
  'use strict';

  var DISMISS_KEY = 'em_embedded_banner_dismissed';
  var STYLE_ID = 'em-embedded-banner-style';
  var BANNER_ID = 'em-embedded-banner';
  var observer = null;

  // --------------------------------------------------------------------------
  // Nhận diện
  // --------------------------------------------------------------------------

  function detectPlatform(ua) {
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return 'ios';
    return 'other';
  }

  function detect(userAgent) {
    var ua = String(userAgent || navigator.userAgent || '');
    var platform = detectPlatform(ua);
    var app = null;
    var reason = '';

    if (/Zalo/i.test(ua)) {
      app = 'Zalo';
      reason = 'zalo';
    } else if (/Messenger/i.test(ua)) {
      app = 'Messenger';
      reason = 'messenger';
    } else if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) {
      app = 'Facebook/Messenger';
      reason = 'facebook';
    } else if (/Instagram/i.test(ua)) {
      app = 'Instagram';
      reason = 'instagram';
    } else if (/TikTok|musical_ly|Bytedance|ByteLocale/i.test(ua)) {
      app = 'TikTok';
      reason = 'tiktok';
    } else if (/\bLine\//i.test(ua)) {
      app = 'Line';
      reason = 'line';
    } else if (platform === 'android' && /;\s*wv\)/i.test(ua)) {
      app = 'ứng dụng khác';
      reason = 'android-webview';
    } else if (
      platform === 'ios'
      && /AppleWebKit/i.test(ua)
      && !/Safari\//i.test(ua)
      && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua)
    ) {
      app = 'ứng dụng khác';
      reason = 'ios-webview';
    }

    return {
      embedded: !!app,
      app: app,
      platform: platform,
      reason: reason,
      userAgent: ua,
    };
  }

  function isEmbedded() {
    return detect().embedded;
  }

  // --------------------------------------------------------------------------
  // Sao chép liên kết và mở bằng Chrome (Android)
  // --------------------------------------------------------------------------

  function currentUrl() {
    return window.location.href;
  }

  function copyLinkFallback(text) {
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    textarea.remove();
    return ok;
  }

  function copyLink(button) {
    var text = currentUrl();
    var done = function (ok) {
      if (button) {
        var original = button.getAttribute('data-label') || button.textContent;
        button.setAttribute('data-label', original);
        button.textContent = ok ? 'Đã sao chép liên kết' : 'Hãy sao chép địa chỉ trên thanh địa chỉ';
        window.setTimeout(function () { button.textContent = original; }, 2500);
      }
      return ok;
    };
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text)
        .then(function () { return done(true); })
        .catch(function () { return done(copyLinkFallback(text)); });
    }
    return Promise.resolve(done(copyLinkFallback(text)));
  }

  function androidIntentUrl(url) {
    var parsed = new URL(url);
    var path = parsed.host + parsed.pathname + parsed.search;
    return 'intent://' + path
      + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url='
      + encodeURIComponent(url) + ';end';
  }

  function openInChrome() {
    window.location.href = androidIntentUrl(currentUrl());
  }

  // --------------------------------------------------------------------------
  // Hướng dẫn theo nền tảng
  // --------------------------------------------------------------------------

  function instructions(info) {
    var appName = info.app || 'ứng dụng';
    if (info.platform === 'android') {
      return [
        'Bấm nút "Mở bằng Chrome" ở banner này. Nếu máy chưa có Chrome, hãy bấm "Sao chép liên kết".',
        'Dán liên kết vào Chrome hoặc trình duyệt chính của máy rồi mở lại EduMax.',
        'Đăng nhập Google tại trình duyệt chính. Đăng nhập bằng tên đăng nhập và mật khẩu vẫn dùng được ngay tại đây.',
      ];
    }
    if (info.platform === 'ios') {
      return [
        'Bấm nút "Sao chép liên kết" ở banner này.',
        'Mở Safari, dán liên kết vào thanh địa chỉ rồi mở lại EduMax. Một số ứng dụng có sẵn mục "Mở trong Safari" ở nút dấu ba chấm góc màn hình.',
        'Đăng nhập Google tại Safari. Đăng nhập bằng tên đăng nhập và mật khẩu vẫn dùng được ngay tại ' + appName + '.',
      ];
    }
    return [
      'Bấm nút "Sao chép liên kết" ở banner này.',
      'Dán liên kết vào trình duyệt chính của máy rồi mở lại EduMax.',
      'Đăng nhập Google tại trình duyệt chính.',
    ];
  }

  // --------------------------------------------------------------------------
  // Khoá nút đăng nhập Google
  // --------------------------------------------------------------------------

  function disableGoogleButtons(root) {
    var scope = root || document;
    var buttons = scope.querySelectorAll('[data-google-login], .em-google-login');
    buttons.forEach(function (button) {
      button.disabled = true;
      button.setAttribute('aria-disabled', 'true');
      button.setAttribute('title', 'Đăng nhập Google không hoạt động trong trình duyệt nhúng. Hãy mở EduMax bằng trình duyệt chính của máy.');
      button.classList.add('em-embedded-disabled');
    });
    return buttons.length;
  }

  function watchGoogleButtons() {
    if (observer || !document.body) return;
    observer = new MutationObserver(function () {
      disableGoogleButtons(document);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', function (event) {
      var target = event.target.closest
        ? event.target.closest('[data-google-login], .em-google-login')
        : null;
      if (target && isEmbedded()) {
        event.preventDefault();
        event.stopPropagation();
        showBanner(true);
      }
    }, true);
  }

  // --------------------------------------------------------------------------
  // Banner
  // --------------------------------------------------------------------------

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.em-embedded-banner{position:sticky;top:0;z-index:9999;background:#7f1d1d;color:#fff;',
      'font-family:inherit;font-size:14px;line-height:1.45;padding:10px 12px;',
      'padding-top:calc(10px + env(safe-area-inset-top));box-shadow:0 2px 10px rgba(0,0,0,.25)}',
      'html.dark .em-embedded-banner{background:#450a0a}',
      '.em-embedded-banner__row{display:flex;gap:10px;align-items:flex-start;max-width:1100px;margin:0 auto}',
      '.em-embedded-banner__text{flex:1;min-width:0}',
      '.em-embedded-banner__actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}',
      '.em-embedded-banner button{min-height:40px;border:0;border-radius:10px;padding:8px 12px;',
      'font:inherit;font-weight:600;cursor:pointer;background:#f59e0b;color:#111827}',
      '.em-embedded-banner button.em-embedded-banner__ghost{background:rgba(255,255,255,.16);color:#fff}',
      '.em-embedded-banner button:focus-visible{outline:3px solid #fff;outline-offset:2px}',
      '.em-embedded-banner__close{flex:0 0 auto;background:transparent!important;color:#fff!important;',
      'font-size:20px;line-height:1;padding:6px 8px!important}',
      '.em-embedded-banner__steps{max-width:1100px;margin:10px auto 0;padding-left:20px}',
      '.em-embedded-banner__steps li{margin:4px 0}',
      '.em-embedded-disabled{opacity:.55;cursor:not-allowed!important}',
      '@media (max-width:640px){.em-embedded-banner__actions button{flex:1 1 auto}}',
    ].join('');
    document.head.appendChild(style);
  }

  function isDismissed() {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  function dismissBanner() {
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch (error) {
      // Bỏ qua lỗi lưu tuỳ chọn giao diện.
    }
    var banner = document.getElementById(BANNER_ID);
    if (banner) banner.remove();
  }

  function showBanner(force) {
    var info = detect();
    if (!info.embedded) return null;
    if (!force && isDismissed()) return null;
    var existing = document.getElementById(BANNER_ID);
    if (existing) return existing;

    injectStyle();
    var browserName = info.platform === 'ios' ? 'Safari' : 'Chrome';
    var banner = document.createElement('div');
    banner.id = BANNER_ID;
    banner.className = 'em-embedded-banner';
    banner.setAttribute('role', 'alert');

    var row = document.createElement('div');
    row.className = 'em-embedded-banner__row';

    var textWrap = document.createElement('div');
    textWrap.className = 'em-embedded-banner__text';
    var text = document.createElement('div');
    text.textContent = 'Bạn đang mở EduMax trong trình duyệt của ' + info.app
      + '. Đăng nhập Google không hoạt động tại đây. Hãy mở bằng ' + browserName
      + ' để đăng nhập Google, hoặc đăng nhập bằng tên đăng nhập và mật khẩu.';
    textWrap.appendChild(text);

    var actions = document.createElement('div');
    actions.className = 'em-embedded-banner__actions';

    var copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.textContent = 'Sao chép liên kết';
    copyButton.addEventListener('click', function () { copyLink(copyButton); });
    actions.appendChild(copyButton);

    if (info.platform === 'android') {
      var chromeButton = document.createElement('button');
      chromeButton.type = 'button';
      chromeButton.textContent = 'Mở bằng Chrome';
      chromeButton.addEventListener('click', openInChrome);
      actions.appendChild(chromeButton);
    }

    var guideButton = document.createElement('button');
    guideButton.type = 'button';
    guideButton.className = 'em-embedded-banner__ghost';
    guideButton.textContent = 'Hướng dẫn';
    guideButton.setAttribute('aria-expanded', 'false');
    actions.appendChild(guideButton);

    textWrap.appendChild(actions);
    row.appendChild(textWrap);

    var closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'em-embedded-banner__close';
    closeButton.setAttribute('aria-label', 'Đóng thông báo');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', dismissBanner);
    row.appendChild(closeButton);

    banner.appendChild(row);

    var steps = document.createElement('ol');
    steps.className = 'em-embedded-banner__steps';
    steps.hidden = true;
    instructions(info).forEach(function (step) {
      var item = document.createElement('li');
      item.textContent = step;
      steps.appendChild(item);
    });
    banner.appendChild(steps);

    guideButton.addEventListener('click', function () {
      steps.hidden = !steps.hidden;
      guideButton.setAttribute('aria-expanded', steps.hidden ? 'false' : 'true');
    });

    document.body.insertBefore(banner, document.body.firstChild);
    return banner;
  }

  // --------------------------------------------------------------------------
  // Khởi tạo
  // --------------------------------------------------------------------------

  function init(options) {
    var info = detect();
    if (!info.embedded) return info;
    disableGoogleButtons(document);
    watchGoogleButtons();
    if (!options || options.banner !== false) showBanner(false);
    return info;
  }

  window.EduMaxEmbedded = {
    detect: detect,
    isEmbedded: isEmbedded,
    init: init,
    showBanner: showBanner,
    dismissBanner: dismissBanner,
    copyLink: copyLink,
    openInChrome: openInChrome,
    androidIntentUrl: androidIntentUrl,
    instructions: instructions,
    disableGoogleButtons: disableGoogleButtons,
  };

  var auto = !(document.currentScript && document.currentScript.getAttribute('data-auto') === 'off');
  if (auto) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { init(); });
    } else {
      init();
    }
  }
})();
