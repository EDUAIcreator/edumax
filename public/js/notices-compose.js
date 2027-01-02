// Đợt 2 & Đợt 3 Thông báo (public/js/notices-compose.js):
// - Mục D: Soạn & gửi thông báo (4 mẫu sẵn, chọn lớp, xem trước điện thoại, hẹn giờ, xác nhận số người nhận,
//          chống trùng 10 phút, danh sách đã gửi: số người đã xem, nhắc người chưa xem, sửa, thu hồi).
// - Mục E: Cài đặt thông báo cá nhân (bật/tắt theo loại, khóa "Lịch thi thay đổi", giờ yên lặng 21:30-06:00, tóm tắt sáng).
// - Mục G: Web Push ra màn hình điện thoại (chỉ xin quyền khi bấm nút, hướng dẫn thêm MH chính trên iPhone, không hiện điểm).
import { $, api, html, put, modal, toast, tag, empty, confirm } from './core.js';

const TEMPLATES = [
  { key: 'remind', label: 'Nhắc nộp bài', title: 'Nhắc nhẹ hạn nộp bài', body: 'Thầy/cô nhắc các em kiểm tra và hoàn thành bài được giao trước giờ đóng nhé. Nếu gặp khó khăn, các em có thể hỏi trong mục Hỏi đáp của lớp.' },
  { key: 'sched', label: 'Đổi lịch', title: 'Thông báo thay đổi lịch học / lịch thi', body: 'Lịch học/thi của lớp có thay đổi mới. Các em xem chi tiết thời gian cập nhật trong mục Lịch thi và chuẩn bị đầy đủ nhé.' },
  { key: 'bring', label: 'Nhắc mang đồ', title: 'Nhắc chuẩn bị đồ dùng trước giờ thi', body: 'Buổi thi sắp tới các em nhớ mang theo thẻ học sinh/giấy tờ, bút viết và có mặt trước giờ làm bài 15 phút nhé.' },
  { key: 'praise', label: 'Khen cả lớp', title: 'Khen ngợi tinh thần học tập của cả lớp', body: 'Thầy/cô rất vui vì tuần này cả lớp đã tích cực làm bài và hỗ trợ nhau tiến bộ. Tiếp tục phát huy nhé!' },
];

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

/** Mở hộp thoại Soạn thông báo cho Giáo viên / Quản trị (Mục D). */
export async function openComposeNoticeModal(onSent) {
  const classes = (await api('classes').catch(() => [])).filter(c => !c.archived);
  if (!classes.length) { toast('Bạn chưa có lớp học nào đang hoạt động.', true); return; }

  const dlg = modal({
    title: 'Soạn thông báo gửi học sinh',
    okText: 'Xem xác nhận & Gửi',
    body: html`
      <div class="mb">
        <span class="lab">Mẫu có sẵn (bấm để điền nhanh)</span>
        <div class="row wrap" style="gap:6px">
          ${TEMPLATES.map(tp => html`<button type="button" class="btn min" data-tpl="${tp.key}">${tp.label}</button>`)}
        </div>
      </div>
      <div class="f">
        <span>Chọn lớp nhận thông báo</span>
        <div class="row wrap" style="gap:8px;max-height:110px;overflow:auto;padding:8px;border:1px solid var(--line);border-radius:10px">
          ${classes.map(c => html`<label class="row" style="gap:6px;font-size:14px"><input type="checkbox" name="cls" value="${c.id}"><span>${c.name}</span></label>`)}
        </div>
      </div>
      <label class="f"><span>Tiêu đề</span><input name="title" id="ncTitle" required maxlength="140" placeholder="VD: Nhắc nộp bài ôn tập tuần này"></label>
      <label class="f"><span>Nội dung</span><textarea name="body" id="ncBody" rows="4" required maxlength="2000" placeholder="Viết lời nhắn nhẹ nhàng, rõ ràng cho học sinh..."></textarea></label>
      <div class="fg">
        <label class="f"><span>Đường dẫn tới bài / trang (tùy chọn)</span><input name="link_url" id="ncLink" placeholder="VD: #/ky-thi hoặc #/thi"></label>
        <label class="f"><span>Hẹn giờ gửi (để trống = gửi ngay)</span><input type="datetime-local" name="sched" id="ncSched"></label>
      </div>
      <div class="card" style="padding:12px;background:var(--soft);margin:8px 0 0">
        <div class="mut sm" style="margin-bottom:6px">Xem trước trên điện thoại (360 px)</div>
        <div style="max-width:320px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px">
          <b id="ncPrevTitle" style="display:block;font-size:14px">Tiêu đề thông báo</b>
          <div id="ncPrevBody" style="font-size:13px;color:var(--mut);margin-top:4px;white-space:pre-wrap">Nội dung sẽ hiển thị tại đây...</div>
        </div>
      </div>
    `,
    ok: async () => {
      const class_ids = [...dlg.querySelectorAll('input[name="cls"]:checked')].map(x => x.value);
      if (!class_ids.length) { toast('Hãy chọn ít nhất một lớp.', true); return false; }
      const title = $('#ncTitle', dlg).value.trim();
      const body = $('#ncBody', dlg).value.trim();
      const link_url = $('#ncLink', dlg).value.trim();
      const schedVal = $('#ncSched', dlg).value;
      const scheduled_at = schedVal ? Date.parse(schedVal) : null;

      const pv = await api('noticeCampaignPreview', { class_ids, title, body, link_url });
      if (!pv.recipient_count) { toast('Các lớp đã chọn hiện chưa có học sinh nào đang hoạt động.', true); return false; }

      const warnHtml = pv.duplicate_warning ? html`<div class="note warn mb"><b>Cảnh báo trùng:</b> ${pv.duplicate_warning}</div>` : '';
      const schedText = scheduled_at && scheduled_at > Date.now() + 30_000 ? html`<p class="sm">Hẹn gửi lúc: <b>${new Date(scheduled_at).toLocaleString('vi-VN')}</b></p>` : '';
      modal({
        title: 'Xác nhận gửi thông báo',
        okText: scheduled_at && scheduled_at > Date.now() + 30_000 ? 'Xác nhận hẹn giờ' : 'Gửi ngay',
        body: html`
          ${warnHtml}
          <div class="note ok mb"><b>${pv.summary}</b></div>
          ${schedText}
          <p class="sm mut">Bạn có thể sửa nội dung, xem số em đã đọc hoặc thu hồi sau khi gửi.</p>
        `,
        ok: async () => {
          const r = await api('noticeCampaignSend', { class_ids, title, body, link_url, scheduled_at, force_duplicate: !!pv.duplicate_warning });
          toast(r.scheduled ? `Đã hẹn giờ gửi tới ${r.recipient_count} học sinh.` : `Đã gửi thông báo tới ${r.recipient_count} học sinh.`);
          onSent?.();
        },
      });
    },
  });

  const syncPrev = () => {
    const pt = $('#ncPrevTitle', dlg), pb = $('#ncPrevBody', dlg);
    if (pt) pt.textContent = $('#ncTitle', dlg)?.value.trim() || 'Tiêu đề thông báo';
    if (pb) pb.textContent = $('#ncBody', dlg)?.value.trim() || 'Nội dung sẽ hiển thị tại đây...';
  };
  $('#ncTitle', dlg)?.addEventListener('input', syncPrev);
  $('#ncBody', dlg)?.addEventListener('input', syncPrev);
  dlg.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => {
    const tp = TEMPLATES.find(x => x.key === b.dataset.tpl);
    if (!tp) return;
    $('#ncTitle', dlg).value = tp.title;
    $('#ncBody', dlg).value = tp.body;
    syncPrev();
  }));
}

/** Tab "Đã gửi" của giáo viên/quản trị trong #/thong-bao (Mục D4). */
export async function renderSentCampaignsTab(host) {
  put(host, html`<div class="card"><p class="mut">Đang tải danh sách thông báo đã gửi...</p></div>`);
  const list = await api('noticeCampaignList').catch(() => []);
  if (!list.length) {
    put(host, empty('Chưa có thông báo nào được soạn', 'Bấm "Soạn thông báo" ở góc trên để gửi tin tới lớp của bạn.'));
    return;
  }
  put(host, html`
    <div class="card flat">
      ${list.map(c => html`
        <div style="padding:14px 16px;border-bottom:1px solid var(--line)">
          <div class="row sp wrap" style="gap:8px">
            <div>
              <b>${c.title}</b>
              ${c.status === 'recalled' ? tag('Đã thu hồi', 'bad') : c.status === 'scheduled' ? tag(`Hẹn gửi ${c.scheduled_text}`, 'warn') : tag(`Đã xem ${c.seen_count}/${c.recipient_count}`, 'ok')}
              ${c.edited_at ? tag('Đã sửa') : ''}
            </div>
            <div class="row wrap" style="gap:6px">
              ${c.status === 'sent' && c.seen_count < c.recipient_count ? html`<button type="button" class="btn min" data-crem="${c.id}">Nhắc ${c.recipient_count - c.seen_count} em chưa xem</button>` : ''}
              ${c.status !== 'recalled' ? html`<button type="button" class="btn min" data-cedit="${c.id}">Sửa</button><button type="button" class="btn min dan" data-crecall="${c.id}">Thu hồi</button>` : ''}
            </div>
          </div>
          <div class="mut sm" style="margin-top:4px">${c.class_names.join(', ')} · ${c.sent_text || c.scheduled_text}</div>
          <div style="margin-top:6px;font-size:14px;white-space:pre-wrap">${c.body}</div>
        </div>
      `)}
    </div>
  `);

  host.querySelectorAll('[data-crem]').forEach(b => b.addEventListener('click', async () => {
    const r = await api('noticeCampaignRemindUnread', { id: b.dataset.crem });
    toast(r.reminded ? `Đã gửi nhắc nhẹ tới ${r.reminded} học sinh chưa xem.` : 'Tất cả học sinh đều đã xem thông báo này.');
  }));
  host.querySelectorAll('[data-cedit]').forEach(b => b.addEventListener('click', () => {
    const c = list.find(x => x.id === b.dataset.cedit);
    if (!c) return;
    modal({
      title: 'Sửa thông báo đã gửi',
      okText: 'Lưu thay đổi',
      body: html`
        <label class="f"><span>Tiêu đề</span><input name="title" required value="${c.title}"></label>
        <label class="f"><span>Nội dung</span><textarea name="body" rows="4" required>${c.body}</textarea></label>
        <p class="mut sm">Thông báo sẽ tự động gắn nhãn "(Đã sửa)" ở phía học sinh.</p>
      `,
      ok: async f => {
        await api('noticeCampaignEdit', { id: c.id, title: f.title, body: f.body });
        toast('Đã cập nhật thông báo.');
        renderSentCampaignsTab(host);
      },
    });
  }));
  host.querySelectorAll('[data-crecall]').forEach(b => b.addEventListener('click', async () => {
    if (!await confirm('Thu hồi thông báo này? Thông báo sẽ biến mất khỏi hộp thư của học sinh.')) return;
    await api('noticeCampaignRecall', { id: b.dataset.crecall });
    toast('Đã thu hồi thông báo.');
    renderSentCampaignsTab(host);
  }));
}

/** Tab "Cài đặt & Điện thoại" trong #/thong-bao (Mục E + Mục G Web Push). */
export async function renderNoticeSettingsTab(host) {
  put(host, html`<div class="card"><p class="mut">Đang tải cài đặt thông báo...</p></div>`);
  const prefs = await api('noticePrefsGet');
  let curEndpoint = '';
  const hasPushApi = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (hasPushApi) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      curEndpoint = sub?.endpoint || '';
    } catch { }
  }
  const pStatus = await api('pushStatus', { endpoint: curEndpoint }).catch(() => ({ vapid: false, subscribed: false, devices: [] }));
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const isStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true;

  put(host, html`
    <form class="card mb" id="ntfPrefsForm">
      <h2 style="margin-top:0">Cài đặt nhận thông báo</h2>
      <p class="mut sm mb">Tùy chỉnh loại thông báo bạn muốn nhận. Nhắc lịch nhẹ nhàng, không làm phiền ngoài giờ học.</p>
      <div style="display:grid;gap:10px;margin-bottom:16px">
        <label class="row" style="gap:10px"><input type="checkbox" checked disabled><span><b>Lịch thi thay đổi (Khẩn)</b> <span class="mut sm">— Luôn bật để không lỡ giờ thi</span></span></label>
        <label class="row" style="gap:10px"><input type="checkbox" name="exam" value="1" ${prefs.exam ? 'checked' : ''}><span>Nhắc lịch thi sắp tới (trước 1 ngày và 60 phút)</span></label>
        <label class="row" style="gap:10px"><input type="checkbox" name="assignment" value="1" ${prefs.assignment ? 'checked' : ''}><span>Bài tập mới giao và nhắc sắp hết hạn</span></label>
        <label class="row" style="gap:10px"><input type="checkbox" name="score" value="1" ${prefs.score ? 'checked' : ''}><span>Có điểm và nhận xét của giáo viên</span></label>
        <label class="row" style="gap:10px"><input type="checkbox" name="class" value="1" ${prefs.class ? 'checked' : ''}><span>Thông báo từ giáo viên và hoạt động lớp học</span></label>
        <label class="row" style="gap:10px"><input type="checkbox" name="system" value="1" ${prefs.system ? 'checked' : ''}><span>Thông báo tài khoản và hệ thống</span></label>
      </div>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
      <div style="display:grid;gap:10px;margin-bottom:14px">
        <label class="row" style="gap:10px"><input type="checkbox" name="quiet_enabled" value="1" ${prefs.quiet_enabled ? 'checked' : ''}><span><b>Giờ yên lặng</b> (tạm không làm phiền vào buổi tối)</span></label>
        <div class="row wrap" style="gap:10px;padding-left:26px">
          <label class="row" style="gap:6px"><span class="sm">Từ</span><input type="time" name="quiet_start" value="${prefs.quiet_start || '21:30'}" style="width:120px"></label>
          <label class="row" style="gap:6px"><span class="sm">Đến</span><input type="time" name="quiet_end" value="${prefs.quiet_end || '06:00'}" style="width:120px"></label>
        </div>
        <label class="row" style="gap:10px"><input type="checkbox" name="morning_digest" value="1" ${prefs.morning_digest ? 'checked' : ''}><span>Gộp các tin không gấp thành một bản tóm tắt buổi sáng</span></label>
      </div>
      <button type="submit" class="btn pri">Lưu cài đặt</button>
    </form>

    <div class="card">
      <h2 style="margin-top:0">Thông báo ra màn hình điện thoại (Web Push)</h2>
      <p class="mut sm">Tin hiện trên màn hình khóa <b>không bao giờ hiện điểm số</b>. Khi bạn đăng xuất, máy này tự động ngừng nhận thông báo.</p>

      ${isIOS && !isStandalone ? html`
        <div class="note warn mb">
          <b>Hướng dẫn dành cho iPhone / iPad:</b>
          <ol style="margin:6px 0 0;padding-left:18px;line-height:1.6">
            <li>Mở <b>edumax.id.vn</b> bằng trình duyệt <b>Safari</b>.</li>
            <li>Chạm nút <b>Chia sẻ</b> (biểu tượng ô vuông có mũi tên hướng lên ở đáy màn hình).</li>
            <li>Chọn <b>"Thêm vào MH chính"</b> (Add to Home Screen) → bấm <b>Thêm</b>.</li>
            <li>Mở lại ứng dụng <b>EduMax</b> từ màn hình chính rồi bấm nút <b>"Bật thông báo trên máy này"</b> bên dưới.</li>
          </ol>
        </div>
      ` : ''}

      ${!pStatus.vapid ? html`
        <div class="note mb">Máy chủ chưa cấu hình khóa Web Push (<code>VAPID_PUBLIC_KEY</code> / <code>VAPID_PRIVATE_KEY</code>). Thông báo trong chuông EduMax vẫn hoạt động đầy đủ; khi quản trị thêm cặp khóa VAPID trên Railway, nút bật thông báo màn hình khóa sẽ sẵn sàng ngay.</div>
      ` : !hasPushApi ? html`
        <div class="note mb">Trình duyệt này chưa hỗ trợ Web Push. Bạn hãy dùng Chrome, Edge hoặc Safari (sau khi thêm vào màn hình chính).</div>
      ` : html`
        <div class="row wrap mb" style="gap:10px;align-items:center">
          ${pStatus.subscribed
            ? html`${tag('Đang bật trên máy này', 'ok')}<button type="button" class="btn dan" id="ntfPushOff">Tắt trên máy này</button>`
            : html`<button type="button" class="btn pri" id="ntfPushOn">Bật thông báo trên máy này</button>`}
        </div>
      `}
      ${pStatus.devices?.length ? html`<p class="mut sm">Đã bật trên <b>${pStatus.devices.length}</b> thiết bị.</p>` : ''}
    </div>
  `);

  $('#ntfPrefsForm', host)?.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await api('noticePrefsSave', {
      exam: !!fd.get('exam'),
      assignment: !!fd.get('assignment'),
      score: !!fd.get('score'),
      class: !!fd.get('class'),
      system: !!fd.get('system'),
      quiet_enabled: !!fd.get('quiet_enabled'),
      quiet_start: String(fd.get('quiet_start') || '21:30'),
      quiet_end: String(fd.get('quiet_end') || '06:00'),
      morning_digest: !!fd.get('morning_digest'),
    });
    toast('Đã lưu cài đặt thông báo.');
  });

  $('#ntfPushOn', host)?.addEventListener('click', async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('Bạn chưa cấp quyền thông báo cho trình duyệt.', true); return; }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pStatus.publicKey),
      });
      const json = sub.toJSON();
      await api('pushSubscribe', { endpoint: json.endpoint, keys: json.keys, device: navigator.userAgent.slice(0, 80) });
      toast('Đã bật thông báo trên thiết bị này!');
      renderNoticeSettingsTab(host);
    } catch (err) {
      toast(err.message || 'Không thể bật thông báo trên thiết bị này.', true);
    }
  });

  $('#ntfPushOff', host)?.addEventListener('click', async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        await api('pushUnsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      toast('Đã tắt thông báo trên máy này.');
      renderNoticeSettingsTab(host);
    } catch (err) {
      toast(err.message || 'Lỗi khi tắt thông báo.', true);
    }
  });
}

/** Gọi khi đăng xuất (Mục G: đăng xuất thì ngừng gửi thông báo tới máy đó). */
export async function unsubscribePushOnLogout() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      await api('pushUnsubscribe', { endpoint: sub.endpoint }).catch(() => { });
      await sub.unsubscribe().catch(() => { });
    }
  } catch { }
}
