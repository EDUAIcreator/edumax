// Trung tâm Thông báo — Đợt 1 (public/js/notices-hub.js):
// - Trang #/thong-bao và #/thong-bao/[mã]: lọc, tìm kiếm, nhóm Hôm nay / Hôm qua / 7 ngày qua / Cũ hơn (không lặp).
// - Khung chi tiết bên phải (máy tính) / toàn màn hình (điện thoại 360px):
//   tiêu đề, nội dung đầy đủ, người gửi, thời gian, trạng thái xử lý, nút Duyệt / Duyệt và xếp lớp / Từ chối,
//   nút mở đúng bài/kết quả/lịch thi, cảnh báo "Nội dung này không còn" khi mục gốc đã xóa, Đánh dấu chưa đọc.
import { $, api, html, put, modal, toast, head, tag, empty, ic, st, opts } from './core.js';
import { notifIcon, notifTitle, notifBody, notifTime, notifBucket, notifBucketLabel, broadcastUnread } from './bell.js';
import { openComposeNoticeModal, renderSentCampaignsTab, renderNoticeSettingsTab } from './notices-compose.js';

const LEVEL_TAG = (level, label) => {
  if (level === 'urgent') return tag(`! ${label || 'Khẩn'}`, 'bad');
  if (level === 'action') return tag(`• ${label || 'Cần xử lý'}`, 'warn');
  return tag(label || 'Để biết');
};

const STATUS_TAG = s => {
  if (!s) return '';
  if (s === 'Chờ duyệt') return tag(s, 'warn');
  if (s === 'Đã duyệt') return tag(s, 'ok');
  if (s === 'Đã khóa' || s === 'Đã xóa') return tag(s, 'bad');
  return tag(s);
};

let activeDrawerClose = null;

/** Mở khung chi tiết 1 thông báo (B1–B6). Chỉ đánh dấu đã đọc khi mở thành công. */
export async function openNoticeDrawer(id, { onChanged, syncHash = true } = {}) {
  if (!id) return;
  if (activeDrawerClose) activeDrawerClose(false);

  const prevHash = location.hash || '#/hom-nay';
  if (syncHash && !prevHash.startsWith(`#/thong-bao/${id}`)) {
    try { history.replaceState(null, '', `#/thong-bao/${id}`); } catch { }
  }

  const wrap = document.createElement('div');
  wrap.className = 'ntf-drawer-wrap';
  wrap.id = 'ntfDrawerWrap';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', 'Chi tiết thông báo');
  document.body.append(wrap);

  const close = (restoreHash = true) => {
    document.removeEventListener('keydown', onEsc, true);
    wrap.remove();
    activeDrawerClose = null;
    if (restoreHash && syncHash && location.hash === `#/thong-bao/${id}` && prevHash && !prevHash.startsWith(`#/thong-bao/${id}`)) {
      try { history.replaceState(null, '', prevHash); } catch { }
    }
  };
  const onEsc = e => { if (e.key === 'Escape') { e.preventDefault(); close(true); } };
  document.addEventListener('keydown', onEsc, true);
  activeDrawerClose = close;

  const drawLoading = () => put(wrap, html`
    <div class="ntf-drawer-bg" id="ntfDrBg"></div>
    <aside class="ntf-drawer">
      <div class="ntf-dr-hd">
        <button type="button" class="btn min" id="ntfDrClose">← Quay lại</button>
        <b>Chi tiết thông báo</b>
      </div>
      <div class="ntf-dr-body"><p class="mut">Đang tải thông báo...</p></div>
    </aside>
  `);
  drawLoading();
  $('#ntfDrBg', wrap)?.addEventListener('click', () => close(true));
  $('#ntfDrClose', wrap)?.addEventListener('click', () => close(true));

  const renderDetail = data => {
    const { notice: n, ctx, classes } = data;
    broadcastUnread(data.unread);
    const qa = ctx.quick_approve;
    put(wrap, html`
      <div class="ntf-drawer-bg" id="ntfDrBg"></div>
      <aside class="ntf-drawer">
        <div class="ntf-dr-hd">
          <button type="button" class="btn min" id="ntfDrClose">← Quay lại</button>
          <div class="row" style="gap:6px">
            <button type="button" class="btn min" id="ntfToggleRead">${n.read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}</button>
            <button type="button" class="btn min" id="ntfPin">${n.pinned ? 'Bỏ ghim' : 'Ghim'}</button>
          </div>
        </div>
        <div class="ntf-dr-body">
          <div class="row wrap" style="gap:6px;margin-bottom:8px">
            ${LEVEL_TAG(ctx.level, ctx.level_label)}
            ${ctx.resolution ? STATUS_TAG(ctx.resolution.badge) : ''}
            ${n.pinned ? tag('Đã ghim', 'p') : ''}
          </div>
          <h2 style="margin:4px 0 8px;font-size:1.15rem">${notifTitle(n)}</h2>
          <p class="mut sm" style="margin:0 0 12px">${ctx.sender || 'Hệ thống EduMax'} · ${n.created_text || notifTime(n.created)}</p>

          ${ctx.missing ? html`<div class="note warn mb"><b>Nội dung này không còn.</b> ${ctx.missing_reason || 'Mục gốc đã bị xóa hoặc bạn không còn quyền truy cập.'}</div>` : ''}

          <div class="card mb" style="padding:14px;white-space:pre-wrap;line-height:1.55">${n.body || notifBody(n) || 'Không có nội dung bổ sung.'}</div>

          ${ctx.related_label || ctx.extra_lines?.length ? html`
            <div class="card mb" style="padding:12px 14px">
              ${ctx.related_label ? html`<div style="font-weight:600;margin-bottom:6px">${ctx.related_label}</div>` : ''}
              ${ctx.extra_lines?.length ? html`<ul class="list" style="margin:0">${ctx.extra_lines.map(line => html`<li style="padding:4px 0;font-size:14px">${line}</li>`)}</ul>` : ''}
            </div>
          ` : ''}

          ${ctx.resolution ? html`
            <div class="note ${ctx.resolution.status === 'approved' ? 'ok' : ctx.resolution.status === 'pending' ? 'warn' : ''} mb">
              <b>Trạng thái:</b> ${ctx.resolution.text}
            </div>
          ` : ''}

          ${qa ? html`
            <div class="card mb" style="padding:14px">
              <b style="display:block;margin-bottom:8px">Xử lý nhanh</b>
              ${qa.type === 'user' && classes?.length ? html`
                <label class="f" style="margin-bottom:10px">
                  <span>Xếp vào lớp (tùy chọn)</span>
                  <select id="ntfQaCls">
                    <option value="">— Không xếp lớp ngay —</option>
                    ${opts(classes.map(c => [c.id, c.name]), qa.class_id || '')}
                  </select>
                </label>
              ` : ''}
              <div class="row wrap" style="gap:8px">
                <button type="button" class="btn pri" id="ntfQaApprove">Duyệt${qa.type === 'user' ? ' tài khoản' : ' vào lớp'}</button>
                ${qa.type === 'user' && classes?.length ? html`<button type="button" class="btn" id="ntfQaApproveCls">Duyệt và xếp lớp</button>` : ''}
                <button type="button" class="btn dan" id="ntfQaReject">Từ chối</button>
              </div>
            </div>
          ` : ''}

          <div class="row wrap mt" style="gap:8px">
            ${ctx.action_url && !ctx.missing ? html`<a class="btn pri" id="ntfGoTarget" href="${ctx.action_url}">${ctx.action_label || 'Mở nội dung liên quan'}</a>` : ''}
            <button type="button" class="btn" id="ntfArchive">${n.archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}</button>
            <button type="button" class="btn dan" id="ntfDelete">Xóa</button>
          </div>
        </div>
      </aside>
    `);

    $('#ntfDrBg', wrap)?.addEventListener('click', () => close(true));
    $('#ntfDrClose', wrap)?.addEventListener('click', () => close(true));
    $('#ntfGoTarget', wrap)?.addEventListener('click', () => close(false));

    $('#ntfToggleRead', wrap)?.addEventListener('click', async () => {
      try {
        const r = await api('noticeState', { id: n.id, op: n.read ? 'unread' : 'read' });
        n.read = !n.read;
        broadcastUnread(r.unread);
        toast(n.read ? 'Đã đánh dấu đã đọc.' : 'Đã đánh dấu chưa đọc.');
        onChanged?.();
        renderDetail({ ...data, notice: n, unread: r.unread });
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfPin', wrap)?.addEventListener('click', async () => {
      try {
        const r = await api('noticeState', { id: n.id, op: n.pinned ? 'unpin' : 'pin' });
        n.pinned = !n.pinned;
        toast(n.pinned ? 'Đã ghim thông báo.' : 'Đã bỏ ghim.');
        onChanged?.();
        renderDetail({ ...data, notice: n, unread: r.unread });
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfArchive', wrap)?.addEventListener('click', async () => {
      try {
        const r = await api('noticeState', { id: n.id, op: n.archived ? 'unarchive' : 'archive' });
        broadcastUnread(r.unread);
        toast(n.archived ? 'Đã bỏ lưu trữ.' : 'Đã lưu trữ thông báo.');
        onChanged?.();
        close(true);
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfDelete', wrap)?.addEventListener('click', async () => {
      try {
        const r = await api('noticeState', { id: n.id, op: 'delete' });
        broadcastUnread(r.unread);
        onChanged?.();
        close(true);
        modal({
          title: 'Đã xóa thông báo',
          okText: 'Hoàn tác',
          cancel: 'Đóng',
          body: html`<p>Thông báo đã được gỡ khỏi danh sách của bạn. Bạn có thể bấm Hoàn tác ngay bây giờ.</p>`,
          ok: async () => {
            const r2 = await api('noticeState', { id: n.id, op: 'restore' });
            broadcastUnread(r2.unread);
            toast('Đã khôi phục thông báo.');
            onChanged?.();
          },
        });
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfQaApprove', wrap)?.addEventListener('click', async () => {
      try {
        const updated = await api('noticeQuickApprove', { notice_id: n.id, action: 'approve' });
        toast('Đã duyệt thành công.');
        onChanged?.();
        renderDetail(updated);
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfQaApproveCls', wrap)?.addEventListener('click', async () => {
      const clsId = $('#ntfQaCls', wrap)?.value || '';
      if (!clsId) { toast('Hãy chọn lớp muốn xếp trước khi bấm.', true); return; }
      try {
        const updated = await api('noticeQuickApprove', { notice_id: n.id, action: 'approve_class', class_id: clsId });
        toast('Đã duyệt và xếp lớp thành công.');
        onChanged?.();
        renderDetail(updated);
      } catch (e) { toast(e.message, true); }
    });

    $('#ntfQaReject', wrap)?.addEventListener('click', () => modal({
      title: `Từ chối: ${qa.user_name}`,
      okText: 'Xác nhận từ chối',
      body: html`<label class="f"><span>Lý do từ chối</span><input name="reason" required value="Chưa khớp danh sách lớp"></label>`,
      ok: async f => {
        const updated = await api('noticeQuickApprove', { notice_id: n.id, action: 'reject', reason: f.reason });
        toast('Đã từ chối yêu cầu.');
        onChanged?.();
        renderDetail(updated);
      },
    }));
  };

  try {
    const data = await api('noticeDetail', { id });
    renderDetail(data);
    onChanged?.();
  } catch (e) {
    put(wrap, html`
      <div class="ntf-drawer-bg" id="ntfDrBg"></div>
      <aside class="ntf-drawer">
        <div class="ntf-dr-hd">
          <button type="button" class="btn min" id="ntfDrClose">← Quay lại</button>
          <b>Chi tiết thông báo</b>
        </div>
        <div class="ntf-dr-body">
          <div class="note bad mb">${e.message || 'Không thể tải thông báo này.'}</div>
          <a class="btn" href="#/thong-bao">Về danh sách thông báo</a>
        </div>
      </aside>
    `);
    $('#ntfDrBg', wrap)?.addEventListener('click', () => close(true));
    $('#ntfDrClose', wrap)?.addEventListener('click', () => close(true));
  }
}

/** Trang #/thong-bao và #/thong-bao/[mã] */
export async function noticesPage(m, args) {
  const initialId = args?.[0] || '';
  const state = {
    view: 'inbox', // inbox | sent | settings
    filter: 'all',
    q: '',
    list: [],
    total: 0,
    unread: 0,
    pendingAcc: 0,
    hasMore: false,
    loading: true,
    loaded: false,
  };

  const FILTERS = [
    ['all', 'Tất cả'],
    ['unread', 'Chưa đọc'],
    ['action', 'Cần xử lý'],
    ['assignment', 'Bài tập'],
    ['score', 'Điểm'],
    ['exam', 'Lịch thi'],
    ['class', 'Lớp học'],
    ['system', 'Hệ thống'],
    ['archived', 'Lưu trữ'],
  ];

  const load = async (append = false) => {
    state.loading = true;
    if (!append) draw();
    try {
      const r = await api('notices', {
        filter: state.filter,
        q: state.q,
        limit: 30,
        offset: append ? state.list.length : 0,
      });
      state.list = append ? [...state.list, ...(r.list || [])] : (r.list || []);
      state.total = r.total || 0;
      state.unread = r.unread || 0;
      state.pendingAcc = r.pending_account_count || 0;
      state.hasMore = !!r.has_more;
      state.loaded = true;
      broadcastUnread(state.unread);
    } catch (e) {
      toast(e.message || 'Không tải được thông báo.', true);
    } finally {
      state.loading = false;
      draw();
    }
  };

  const renderGrouped = () => {
    if (!state.list.length) return empty('Chưa có thông báo nào', 'Các thông báo mới về bài học, lịch thi và lớp học sẽ hiện tại đây.');
    const parts = [];
    let lastBucket = '';
    for (const x of state.list) {
      const b = x.pinned ? 'pinned' : notifBucket(x.created);
      if (b !== lastBucket) {
        parts.push(html`<div class="notif-grp">${b === 'pinned' ? 'Đã ghim' : notifBucketLabel(b)}</div>`);
        lastBucket = b;
      }
      parts.push(html`
        <button type="button" class="notif${x.read ? '' : ' unread'}" data-nid="${x.id}">
          <span class="notif-ic">${notifIcon(x.kind)}</span>
          <span class="notif-body">
            <span class="notif-title">${notifTitle(x)} ${x.status_badge ? STATUS_TAG(x.status_badge) : ''} ${x.level === 'urgent' ? tag('! Khẩn', 'bad') : ''}</span>
            <span class="notif-text">${notifBody(x)}</span>
            <span class="notif-time">${notifTime(x.created)}</span>
          </span>
          ${x.read ? '' : html`<span class="unread-dot" role="img" aria-label="Chưa đọc"></span>`}
        </button>
      `);
    }
    return html`<div class="card flat">${parts}</div>`;
  };

  const isTeacher = st.me?.role === 'teacher' || st.me?.role === 'admin';
  let qTimer = null;
  const draw = () => {
    const subLine = (!state.loaded && state.loading)
      ? 'Đang tải thông báo…'
      : `${state.unread} chưa đọc · Tổng ${state.total} thông báo`;
    put(m, html`
      ${head('Thông báo', subLine, html`
        ${isTeacher ? html`<button type="button" class="btn pri" id="ntfCompose">Soạn thông báo</button>` : ''}
        ${state.view === 'inbox' ? html`<button type="button" class="btn" id="ntfReadAll" ${state.loaded && state.unread ? '' : 'disabled'}>Đánh dấu tất cả đã đọc</button>` : ''}
      `)}
      <div class="tabs mb" role="tablist">
        <button type="button" role="tab" aria-selected="${state.view === 'inbox'}" data-nview="inbox">${!state.loaded && state.loading ? 'Hộp thư' : `Hộp thư (${state.unread})`}</button>
        ${isTeacher ? html`<button type="button" role="tab" aria-selected="${state.view === 'sent'}" data-nview="sent">Đã gửi</button>` : ''}
        <button type="button" role="tab" aria-selected="${state.view === 'settings'}" data-nview="settings">Cài đặt & Điện thoại</button>
      </div>
      ${state.view === 'inbox' ? html`
        ${state.loaded && state.pendingAcc > 1 && state.filter !== 'archived' ? html`
          <div class="note warn mb row sp wrap" style="gap:8px">
            <span><b>${state.pendingAcc} tài khoản đang chờ duyệt.</b> Bạn có thể bấm từng thông báo để duyệt ngay hoặc mở danh sách chờ duyệt.</span>
            <a class="btn min pri" href="#/nguoi-dung?tab=pending">Mở danh sách chờ duyệt</a>
          </div>
        ` : ''}
        <div class="card mb" style="padding:12px 14px">
          <div class="row wrap" style="gap:8px;margin-bottom:10px">
            <input type="search" id="ntfSearch" value="${state.q}" placeholder="Tìm theo tiêu đề, nội dung..." style="flex:1 1 240px">
          </div>
          <div class="row wrap" style="gap:6px">
            ${FILTERS.map(([k, lbl]) => html`<button type="button" class="btn min ${state.filter === k ? 'pri' : ''}" data-nflt="${k}">${lbl}</button>`)}
          </div>
        </div>
        ${state.loading && !state.list.length ? html`<div class="card" aria-busy="true" aria-label="Đang tải thông báo">
          <div class="skel-row"></div><div class="skel-row"></div><div class="skel-row"></div>
        </div>` : renderGrouped()}
        ${state.hasMore ? html`<div class="row mt" style="justify-content:center"><button type="button" class="btn" id="ntfMore">Tải thêm thông báo</button></div>` : ''}
      ` : html`<div id="ntfSubHost"></div>`}
    `);

    $('#ntfCompose', m)?.addEventListener('click', () => openComposeNoticeModal(() => {
      if (state.view === 'sent') { const sh = $('#ntfSubHost', m); if (sh) renderSentCampaignsTab(sh); }
      else load(false);
    }));
    m.querySelectorAll('[data-nview]').forEach(b => b.addEventListener('click', () => {
      state.view = b.dataset.nview;
      draw();
      const sh = $('#ntfSubHost', m);
      if (state.view === 'sent' && sh) renderSentCampaignsTab(sh);
      else if (state.view === 'settings' && sh) renderNoticeSettingsTab(sh);
    }));
    if (state.view === 'sent') { const sh = $('#ntfSubHost', m); if (sh) renderSentCampaignsTab(sh); return; }
    if (state.view === 'settings') { const sh = $('#ntfSubHost', m); if (sh) renderNoticeSettingsTab(sh); return; }

    $('#ntfSearch', m)?.addEventListener('input', e => {
      state.q = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(() => load(false), 200);
    });
    m.querySelectorAll('[data-nflt]').forEach(b => b.addEventListener('click', () => {
      state.filter = b.dataset.nflt;
      load(false);
    }));
    $('#ntfReadAll', m)?.addEventListener('click', async () => {
      const r = await api('noticeState', { op: 'read_all' });
      broadcastUnread(r.unread);
      toast('Đã đánh dấu tất cả là đã đọc.');
      load(false);
    });
    $('#ntfMore', m)?.addEventListener('click', () => load(true));
    m.querySelectorAll('[data-nid]').forEach(b => b.addEventListener('click', () => {
      openNoticeDrawer(b.dataset.nid, { onChanged: () => load(false), syncHash: true });
    }));
  };

  await load(false);
  if (initialId) {
    openNoticeDrawer(initialId, { onChanged: () => load(false), syncHash: true });
  }
}
