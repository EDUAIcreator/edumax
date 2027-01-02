// Giao diện Danh mục "Hôm nay" — Đợt 1: Chữ cách điệu "Hôm nay", 3 tab (Việc hôm nay | Tin tức | Sự kiện),
// Tin tức đầy đủ (soạn, hẹn giờ, xem trước, Em đã đọc, cảm xúc, bình luận duyệt, thùng rác) & Sự kiện (tham gia, Excel).
import { $, api, html, put, raw, st, modal, toast, esc, rich, dt, confirm } from './core.js';
import { getLang } from './i18n.js';
import { openPeachTreeModal, openCreatePeachModal, renderPeachShowcaseCard } from './peach-tree.js';
import { renderMinigamesShowcase, openPlayMinigameModal, openCreateMinigameModal } from './minigames.js';

const CAT_LBL = { notice: 'Thông báo', article: 'Bài viết', honor: 'Gương học tốt', activity: 'Hoạt động' };
const REACT_META = [['like', '👍'], ['heart', '❤️'], ['clap', '👏'], ['star', '⭐']];
const EV_STATE = { soon: ['Sắp mở', 'warn'], open: ['Đang mở', 'ok'], done: ['Đã xong', ''] };

const isTc = () => st.me && (st.me.role === 'teacher' || st.me.role === 'admin');
const isAdm = () => st.me && st.me.role === 'admin';

/* =========================================================================
 * 1. CHỮ CÁCH ĐIỆU "HÔM NAY" (SVG nét bút + mặt trời / cành đào dịp Tết)
 * ========================================================================= */
export function todayStyledTitle(sub = '') {
  const lbl = getLang() === 'en' ? 'Today' : 'Hôm nay';
  return html`
  <header class="homnay-head">
    <div class="homnay-title-wrap">
      <h1 class="homnay-script" lang="${getLang()}">${lbl}</h1>
      <svg class="homnay-sun" viewBox="0 0 36 36" width="32" height="32" aria-hidden="true" focusable="false">
        <circle cx="18" cy="18" r="7" fill="#F59E0B"/>
        <g stroke="#F59E0B" stroke-width="2.4" stroke-linecap="round">
          <line x1="18" y1="3" x2="18" y2="7"/><line x1="18" y1="29" x2="18" y2="33"/>
          <line x1="3" y1="18" x2="7" y2="18"/><line x1="29" y1="18" x2="33" y2="18"/>
          <line x1="7.4" y1="7.4" x2="10.2" y2="10.2"/><line x1="25.8" y1="25.8" x2="28.6" y2="28.6"/>
          <line x1="28.6" y1="7.4" x2="25.8" y2="10.2"/><line x1="10.2" y1="25.8" x2="7.4" y2="28.6"/>
        </g>
      </svg>
      <svg class="homnay-brush" viewBox="0 0 180 14" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M4,9 Q48,2 96,7 T176,5" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"/>
      </svg>
      <svg class="homnay-peach" viewBox="0 0 200 22" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M4,15 Q60,8 125,13 T196,7" fill="none" stroke="#6B3E26" stroke-width="3.2" stroke-linecap="round"/>
        <g fill="#F472B6"><circle cx="48" cy="9" r="4"/><circle cx="108" cy="12" r="4.5"/><circle cx="164" cy="8" r="4"/></g>
        <g fill="#FDE047"><circle cx="48" cy="9" r="1.4"/><circle cx="108" cy="12" r="1.5"/><circle cx="164" cy="8" r="1.4"/></g>
        <ellipse cx="78" cy="14" rx="5" ry="2.2" fill="#22C55E" transform="rotate(-18 78 14)"/>
        <ellipse cx="142" cy="12" rx="5" ry="2.2" fill="#22C55E" transform="rotate(15 142 12)"/>
      </svg>
    </div>
    ${sub ? html`<p class="mut sm" style="margin:2px 0 0">${sub}</p>` : ''}
  </header>`;
}

export function todayTabsBar(activeTab, sum) {
  const uNews = sum?.unreadNews || 0;
  const oEv = sum?.openEvents || 0;
  return html`
  <div class="tabs homnay-tabs" role="tablist" aria-label="Danh mục Hôm nay">
    <button role="tab" data-a="hnTab" data-k="viec" aria-selected="${activeTab === 'viec'}">Việc hôm nay</button>
    <button role="tab" data-a="hnTab" data-k="tin-tuc" aria-selected="${activeTab === 'tin-tuc'}">
      Tin tức${uNews > 0 ? html`<span class="tab-dot" title="${uNews} tin mới"></span>` : ''}
    </button>
    <button role="tab" data-a="hnTab" data-k="su-kien" aria-selected="${activeTab === 'su-kien'}">
      Sự kiện${oEv > 0 ? html`<span class="tab-dot" title="${oEv} sự kiện đang mở"></span>` : ''}
    </button>
  </div>`;
}

/* =========================================================================
 * 2A. KHỐI "THI SẮP TỚI" (LẤY TỰ ĐỘNG TỪ DANH MỤC THI CHO GV & HS)
 * ========================================================================= */
const fmtExamDateVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };

export function renderUpcomingExamsCard(sum, isTeacher = false) {
  if (!sum || sum.examActive) return '';
  const list = sum.upcomingExams || [];
  if (!list.length) return '';
  const moreHref = isTeacher ? '#/thi?tab=lich-thi' : '#/thi';
  const renderRow = ev => {
    const href = isTeacher ? `#/thi?tab=lich-thi&dot=${ev.term_id}` : '#/thi';
    const clsStr = ev.class_names?.length ? ev.class_names.join(', ') : (ev.grade ? `Khối ${ev.grade}` : '');
    const stuMeta = !isTeacher ? [ev.room_name && `Phòng ${ev.room_name}`, ev.sbd && `SBD ${ev.sbd}`, ev.seat_no && `Ghế #${ev.seat_no}`].filter(Boolean).join(' · ') : '';
    return html`
    <li>
      <div class="grow">
        <a href="${href}" lang="vi"><b>${ev.subject_name}</b>${clsStr ? ` — ${clsStr}` : ''}</a>
        <span class="sub">${ev.term_title}${stuMeta ? ` · ${stuMeta}` : ''}${ev.term_status === 'draft' ? ' · (Nháp)' : ''}</span>
      </div>
      <div style="text-align:right;white-space:nowrap">
        <b>${fmtExamDateVn(ev.exam_date)} · ${ev.start_time}</b>
        <div class="mut sm">Có mặt ${ev.arrive_time} · ${ev.duration_min}'${ev.odd_time ? html` <span class="tag warn">⚠ Kiểm tra giờ</span>` : ''}</div>
      </div>
    </li>`;
  };
  const extraCount = Math.max(0, list.length - 8);
  return html`
  <section class="card homnay-upcoming-exams" data-testid="upcoming-exams">
    <div class="row sp" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
      <h2 style="margin:0">🗓 Thi sắp tới <span class="tag p">${list.length}</span></h2>
      <a class="btn min" href="${moreHref}">${isTeacher ? 'Mở danh mục Thi →' : 'Xem Lịch thi của tôi →'}</a>
    </div>
    <ul class="list">
      ${list.slice(0, 8).map(renderRow)}
      ${extraCount ? html`<div class="up-ex-extra" hidden>${list.slice(8).map(renderRow)}</div>` : ''}
    </ul>
    ${extraCount ? html`<div class="mt"><button type="button" class="btn min" data-a="expandUpcoming">Xem thêm ${extraCount} buổi</button></div>` : ''}
  </section>`;
}

/* =========================================================================
 * 2. KHỐI TÓM TẮT TRÊN TAB "VIỆC HÔM NAY" (2 tin mới nhất + 1 sự kiện đang mở)
 * ========================================================================= */
export function renderTodayHighlights(sum) {
  if (!sum || sum.examActive) return '';
  const news = sum.latestNews || [];
  const ev = sum.activeEvent;
  if (!news.length && !ev) return '';
  return html`
  <section class="card span-l homnay-hl">
    <div class="row sp" style="flex-wrap:wrap;gap:6px">
      <h2 style="margin:0">Tin tức & Sự kiện nổi bật</h2>
      <div class="row" style="gap:10px">
        <button type="button" class="btn min" data-a="hnTab" data-k="tin-tuc">Xem Tin tức</button>
        <button type="button" class="btn min" data-a="hnTab" data-k="su-kien">Xem Sự kiện</button>
      </div>
    </div>
    <div class="hn-hl-grid mt">
      ${news.map(n => html`
        <article class="hn-mini-card" data-a="hnTab" data-k="tin-tuc" style="cursor:pointer">
          <div class="row" style="gap:6px;align-items:center">
            <span class="tag">${CAT_LBL[n.category] || 'Tin tức'}</span>
            ${n.important ? html`<span class="tag bad">Quan trọng</span>` : ''}
            <span class="mut sm">${dt(n.publish_at || n.created)}</span>
          </div>
          <b style="display:block;margin-top:4px" lang="vi">${n.title}</b>
          <p class="mut sm" style="margin:4px 0 0">${String(n.body || '').slice(0, 95)}${String(n.body || '').length > 95 ? '…' : ''}</p>
        </article>
      `)}
      ${ev ? html`
        <article class="hn-mini-card hn-mini-ev" data-a="hnTab" data-k="su-kien" style="cursor:pointer">
          <div class="row" style="gap:6px;align-items:center">
            <span class="tag ${EV_STATE[ev.state]?.[1] || ''}">Sự kiện · ${EV_STATE[ev.state]?.[0] || ''}</span>
            <span class="mut sm">${fmtCountdown(ev)}</span>
          </div>
          <b style="display:block;margin-top:4px" lang="vi">${ev.title}</b>
          <p class="mut sm" style="margin:4px 0 0">${ev.is_online ? 'Trực tuyến' : (ev.location || 'Tại trường')} · ${ev.participants_count} tham gia</p>
        </article>
      ` : ''}
    </div>
  </section>`;
}

function fmtCountdown(ev) {
  if (ev.state === 'done') return 'Đã kết thúc';
  const ms = Math.max(0, ev.countdown_ms || 0);
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  const prefix = ev.state === 'soon' ? 'Mở sau ' : 'Còn ';
  if (d > 0) return `${prefix}${d} ngày ${h} giờ`;
  if (h > 0) return `${prefix}${h} giờ ${m} phút`;
  return `${prefix}${Math.max(1, m)} phút`;
}

/* =========================================================================
 * 3. TAB TIN TỨC
 * ========================================================================= */
export function renderNewsTab(H) {
  const tc = isTc();
  const items = H.news || [];
  return html`
  <div class="card">
    <div class="row sp" style="flex-wrap:wrap;gap:8px">
      <div class="row" style="gap:6px;flex-wrap:wrap">
        ${[['', 'Tất cả'], ['notice', 'Thông báo'], ['article', 'Bài viết'], ['honor', 'Gương học tốt'], ['activity', 'Hoạt động']].map(([k, l]) => html`
          <button type="button" class="btn min ${H.newsCat === k && !H.newsTrash ? 'pri' : ''}" data-a="newsCat" data-k="${k}">${l}</button>
        `)}
      </div>
      ${tc ? html`
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <button type="button" class="btn pri" data-a="newsCreate">+ Đăng tin</button>
          <button type="button" class="btn ${H.newsTrash ? 'pri' : ''}" data-a="newsToggleTrash">${H.newsTrash ? '← Quay lại Tin tức' : 'Thùng rác'}</button>
        </div>
      ` : ''}
    </div>
  </div>

  ${items.length === 0 ? html`
    <div class="card mt"><p class="mut">${H.newsTrash ? 'Thùng rác trống.' : 'Chưa có bài viết nào trong mục này.'}</p></div>
  ` : items.map(n => html`
    <article class="card mt hn-news-card">
      ${n.cover_url ? html`<img class="hn-cover" src="${n.cover_url}" alt="${n.title}">` : ''}
      <div class="row sp" style="flex-wrap:wrap;gap:6px">
        <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
          <span class="tag">${CAT_LBL[n.category] || n.category}</span>
          ${n.pinned ? html`<span class="tag ok">Đã ghim</span>` : ''}
          ${n.important ? html`<span class="tag bad">Quan trọng</span>` : ''}
          ${n.status !== 'published' ? html`<span class="tag warn">${statusLabel(n.status)}</span>` : ''}
          <span class="mut sm">${n.author_name} · ${dt(n.publish_at || n.created)}</span>
        </div>
        ${tc && (n.author_id === st.me.id || isAdm()) ? html`
          <div class="row" style="gap:4px">
            ${H.newsTrash
              ? html`<button type="button" class="btn min pri" data-a="newsRestore" data-id="${n.id}">Khôi phục</button>`
              : html`
                ${n.important ? html`<button type="button" class="btn min" data-a="newsReads" data-id="${n.id}">Đã đọc (${n.read_count})</button>` : ''}
                <button type="button" class="btn min" data-a="newsEdit" data-id="${n.id}">Sửa</button>
                <button type="button" class="btn min bad" data-a="newsDel" data-id="${n.id}">Xóa</button>
              `}
          </div>
        ` : ''}
      </div>
      <h2 style="margin:8px 0 6px" lang="vi">${n.title}</h2>
      <div class="hn-body" lang="vi">${rich(n.body)}</div>
      ${n.link ? html`<p class="mt"><a class="btn min" href="${n.link}" ${/^https?:\/\//i.test(n.link) ? 'target="_blank" rel="noopener noreferrer"' : ''}>Mở liên kết đính kèm →</a></p>` : ''}

      <div class="row sp mt" style="flex-wrap:wrap;gap:8px;border-top:1px solid var(--bd);padding-top:10px">
        <div class="row" style="gap:6px;flex-wrap:wrap">
          ${REACT_META.map(([k, emo]) => {
            const on = (n.my_reacts || []).includes(k);
            const cnt = n.reacts?.[k] || 0;
            return html`<button type="button" class="btn min ${on ? 'pri' : ''}" data-a="newsReact" data-id="${n.id}" data-k="${k}">${emo}${cnt ? ' ' + cnt : ''}</button>`;
          })}
        </div>
        ${n.important ? html`
          <button type="button" class="btn min ${n.read_by_me ? 'ok' : 'pri'}" data-a="newsMarkRead" data-id="${n.id}" ${n.read_by_me ? 'disabled' : ''}>
            ${n.read_by_me ? '✓ Em đã đọc' : 'Xác nhận: Em đã đọc'}
          </button>
        ` : ''}
      </div>

      ${n.comments_on ? html`
        <div class="mt" style="border-top:1px dashed var(--bd);padding-top:8px">
          <div class="sm mut"><b>Bình luận</b> (giáo viên duyệt trước khi hiển thị)</div>
          ${(n.comments || []).map(c => html`
            <div class="hn-cmt ${c.approved ? '' : 'pending'}">
              <b>${c.author_name}</b> <span class="mut sm">${dt(c.created)}</span>
              ${!c.approved ? html` <span class="tag warn">Chờ duyệt</span>` : ''}
              <div>${esc(c.body)}</div>
              ${tc && !c.approved ? html`
                <div class="row mt" style="gap:6px">
                  <button type="button" class="btn min pri" data-a="newsCmtMod" data-cid="${c.id}" data-act="approve">Duyệt</button>
                  <button type="button" class="btn min bad" data-a="newsCmtMod" data-cid="${c.id}" data-act="delete">Xóa</button>
                </div>
              ` : ''}
            </div>
          `)}
          <div class="row mt" style="gap:6px">
            <input type="text" id="cmt-${n.id}" placeholder="Viết bình luận..." maxlength="500" style="flex:1">
            <button type="button" class="btn min" data-a="newsCmtSend" data-id="${n.id}">Gửi</button>
          </div>
        </div>
      ` : ''}
    </article>
  `)}`;
}

function statusLabel(s) {
  return { draft: 'Bản nháp', scheduled: 'Hẹn giờ đăng', expired: 'Đã hết hạn', trash: 'Thùng rác' }[s] || s;
}

/* =========================================================================
 * 4. TAB SỰ KIỆN
 * ========================================================================= */
export function renderEventsTab(H) {
  const tc = isTc();
  const items = H.events || [];
  return html`
  ${renderPeachShowcaseCard(H.peaches)}
  ${renderMinigamesShowcase(H.minigames)}
  <div class="card">
    <div class="row sp" style="flex-wrap:wrap;gap:8px">
      <div>
        <h2 style="margin:0">Sự kiện lớp & trường</h2>
        <p class="mut sm" style="margin:2px 0 0">Theo dõi lịch hoạt động, bấm Tham gia hoặc vào thẳng Đấu trường / Minigame gắn kèm.</p>
      </div>
      ${tc ? html`<button type="button" class="btn pri" data-a="evCreate">+ Tạo sự kiện</button>` : ''}
    </div>
  </div>

  ${items.length === 0 ? html`<div class="card mt"><p class="mut">Chưa có sự kiện nào.</p></div>` : html`
    <div class="hn-ev-grid mt">
      ${items.map(ev => html`
        <article class="card hn-ev-card">
          ${ev.cover_url ? html`<img class="hn-cover" src="${ev.cover_url}" alt="${ev.title}">` : ''}
          <div class="row sp" style="gap:6px;flex-wrap:wrap">
            <span class="tag ${EV_STATE[ev.state]?.[1] || ''}">${EV_STATE[ev.state]?.[0] || ev.state}</span>
            <span class="mut sm">${fmtCountdown(ev)}</span>
          </div>
          <h3 style="margin:8px 0 4px" lang="vi">${ev.title}</h3>
          <div class="mut sm">🕒 ${dt(ev.start_at)} – ${dt(ev.end_at)}</div>
          <div class="mut sm">📍 ${ev.is_online ? 'Trực tuyến' : (ev.location || 'Tại trường')} · <b>${ev.participants_count}</b> người tham gia</div>
          ${ev.description ? html`<p class="sm mt" lang="vi">${rich(ev.description)}</p>` : ''}
          <div class="row mt" style="gap:6px;flex-wrap:wrap">
            ${ev.state !== 'done' ? html`
              <button type="button" class="btn ${ev.joined ? '' : 'pri'} min" data-a="evJoin" data-id="${ev.id}" data-leave="${ev.joined ? '1' : '0'}">
                ${ev.joined ? '✓ Đã tham gia' : 'Tham gia'}
              </button>
            ` : ''}
            ${ev.linked_type === 'arena' && ev.linked_ref ? html`<a class="btn pri min" href="#/dau-truong?ma=${encodeURIComponent(ev.linked_ref)}">Vào Đấu trường</a>` : ''}
            ${tc && (ev.author_id === st.me.id || isAdm()) ? html`
              <button type="button" class="btn min" data-a="evParts" data-id="${ev.id}">Danh sách (${ev.participants_count})</button>
              <button type="button" class="btn min" data-a="evXlsx" data-id="${ev.id}">Tải Excel</button>
              <button type="button" class="btn min" data-a="evEdit" data-id="${ev.id}">Sửa</button>
              <button type="button" class="btn min bad" data-a="evDel" data-id="${ev.id}">Xóa</button>
            ` : ''}
          </div>
        </article>
      `)}
    </div>
  `}
  <div class="mt">
    ${renderPeachShowcaseCard(H.peaches)}
    ${renderMinigamesShowcase(H.minigames)}
  </div>`;
}

/* =========================================================================
 * 5. HỘP THOẠI SOẠN TIN TỨC & TẠO SỰ KIỆN
 * ========================================================================= */
const toLocalInput = ts => ts ? new Date(ts + 7 * 36e5).toISOString().slice(0, 16) : '';
const fromLocalInput = s => s ? Date.parse(s + ':00+07:00') : null;

function openNewsModal(item, classes, onSaved) {
  let coverB64 = null, coverName = '';
  const adm = isAdm();
  const selCls = new Set(item?.class_ids || []);
  const dlg = modal({
    title: item ? 'Sửa bài viết Tin tức' : 'Đăng bài Tin tức mới',
    wide: true,
    okText: item ? 'Lưu thay đổi' : 'Đăng / Lưu bài',
    body: html`
      <label class="f"><span>Tiêu đề</span><input name="title" value="${item?.title || ''}" maxlength="180" required></label>
      <div class="fg">
        <label class="f"><span>Loại tin</span>
          <select name="category">
            ${Object.entries(CAT_LBL).map(([k, v]) => html`<option value="${k}" ${(item?.category || 'notice') === k ? 'selected' : ''}>${v}</option>`)}
          </select>
        </label>
        <label class="f"><span>Phạm vi gửi</span>
          <select name="scope" id="nmScope">
            ${adm ? html`<option value="school" ${item?.scope === 'school' ? 'selected' : ''}>Toàn trường (Quản trị)</option>` : ''}
            <option value="class" ${(!item || item.scope === 'class') ? 'selected' : ''}>Lớp mình dạy</option>
            <option value="grade" ${item?.scope === 'grade' ? 'selected' : ''}>Theo khối</option>
          </select>
        </label>
        <label class="f"><span>Khối (nếu chọn Theo khối)</span>
          <select name="grade">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<option value="${g}" ${Number(item?.grade || 10) === g ? 'selected' : ''}>Khối ${g}</option>`)}</select>
        </label>
      </div>
      <div id="nmClassBox" class="mt">
        <span class="lab">Chọn lớp nhận tin:</span>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:4px">
          ${classes.map(c => html`<label class="chk"><input type="checkbox" name="cid_${c.id}" ${selCls.has(c.id) ? 'checked' : ''}><span>${c.name}</span></label>`)}
        </div>
      </div>
      <label class="f mt"><span>Nội dung bài viết (hỗ trợ **đậm**, *nghiêng*, công thức $LaTeX$; tự lọc mã lạ)</span><textarea name="body" rows="5">${item?.body || ''}</textarea></label>
      <div class="row mt" style="gap:8px;align-items:center;flex-wrap:wrap">
        <label class="btn min" style="cursor:pointer">Chọn ảnh bìa<input type="file" id="nmFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
        <span class="mut sm" id="nmFileLbl">${item?.cover_url ? 'Đã có ảnh bìa' : 'Chưa chọn ảnh (tối đa 5 MB)'}</span>
        <button type="button" class="btn min" id="nmPreviewBtn">Xem trước</button>
      </div>
      <div id="nmPhotoWarn" class="note warn mt" hidden>
        <label class="chk"><input type="checkbox" name="student_photo_ok" ${item?.student_photo_ok ? 'checked' : ''}><span>Nhắc nhỏ: nếu ảnh có mặt học sinh, thầy/cô đã có sự đồng ý của gia đình.</span></label>
      </div>
      <label class="f mt"><span>Liên kết đính kèm (tùy chọn)</span><input name="link" value="${item?.link || ''}" placeholder="#/thi hoặc https://..."></label>
      <div class="fg mt">
        <label class="f"><span>Trạng thái đăng</span>
          <select name="status">
            <option value="published" ${(item?.raw_status || 'published') === 'published' ? 'selected' : ''}>Đăng ngay</option>
            <option value="draft" ${item?.raw_status === 'draft' ? 'selected' : ''}>Lưu nháp</option>
            <option value="scheduled" ${item?.raw_status === 'scheduled' ? 'selected' : ''}>Hẹn giờ đăng</option>
          </select>
        </label>
        <label class="f"><span>Giờ hẹn đăng (nếu hẹn giờ)</span><input type="datetime-local" name="publish_at" value="${toLocalInput(item?.publish_at)}"></label>
        <label class="f"><span>Ngày hết hạn (tùy chọn)</span><input type="datetime-local" name="expire_at" value="${toLocalInput(item?.expire_at)}"></label>
      </div>
      <div class="row mt" style="gap:14px;flex-wrap:wrap">
        <label class="chk"><input type="checkbox" name="pinned" ${item?.pinned ? 'checked' : ''}><span>Ghim lên đầu</span></label>
        <label class="chk"><input type="checkbox" name="important" ${item?.important ? 'checked' : ''}><span>Thông báo quan trọng (hiện nút "Em đã đọc")</span></label>
        <label class="chk"><input type="checkbox" name="comments_on" ${item?.comments_on ? 'checked' : ''}><span>Bật bình luận (duyệt trước)</span></label>
      </div>
      <div id="nmPreviewBox" class="card mt" hidden></div>
    `,
    ok: async f => {
      const classIds = classes.filter(c => f['cid_' + c.id]).map(c => c.id);
      await api('newsSave', {
        id: item?.id, title: f.title, category: f.category, body: f.body, link: f.link,
        scope: f.scope, grade: +f.grade || 10, class_ids: classIds, status: f.status,
        publish_at: fromLocalInput(f.publish_at), expire_at: fromLocalInput(f.expire_at),
        pinned: !!f.pinned, important: !!f.important, comments_on: !!f.comments_on,
        student_photo_ok: !!f.student_photo_ok,
        cover_b64: coverB64 || undefined, cover_name: coverName || undefined,
      });
      toast('Đã lưu bài viết Tin tức');
      await onSaved();
    },
  });
  const fi = $('#nmFile', dlg), pw = $('#nmPhotoWarn', dlg), pvBtn = $('#nmPreviewBtn', dlg), pvBox = $('#nmPreviewBox', dlg);
  if (fi) fi.onchange = () => {
    const file = fi.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1048576) { toast('Ảnh tối đa 5 MB.', true); return; }
    const rd = new FileReader();
    rd.onload = () => {
      coverB64 = String(rd.result || ''); coverName = file.name;
      $('#nmFileLbl', dlg).textContent = file.name;
      if (pw) pw.hidden = false;
    };
    rd.readAsDataURL(file);
  };
  if (pvBtn && pvBox) pvBtn.onclick = () => {
    const tVal = $('input[name=title]', dlg)?.value || '(Chưa có tiêu đề)';
    const bVal = $('textarea[name=body]', dlg)?.value || '';
    pvBox.hidden = false;
    put(pvBox, html`<div class="mut sm">Xem trước bài viết:</div><h3 style="margin:6px 0">${tVal}</h3><div>${rich(bVal)}</div>`);
  };
}

function openEventModal(ev, classes, onSaved) {
  let coverB64 = null, coverName = '';
  const adm = isAdm();
  const selCls = new Set(ev?.class_ids || []);
  const defStart = ev?.start_at || (Date.now() + 3600000);
  const defEnd = ev?.end_at || (Date.now() + 7200000);
  const dlg = modal({
    title: ev ? 'Sửa Sự kiện' : 'Tạo Sự kiện mới',
    wide: true,
    okText: 'Lưu sự kiện',
    body: html`
      <label class="f"><span>Tên sự kiện</span><input name="title" value="${ev?.title || ''}" maxlength="180" required></label>
      <div class="fg">
        <label class="f"><span>Bắt đầu</span><input type="datetime-local" name="start_at" value="${toLocalInput(defStart)}" required></label>
        <label class="f"><span>Kết thúc</span><input type="datetime-local" name="end_at" value="${toLocalInput(defEnd)}" required></label>
      </div>
      <div class="fg">
        <label class="f"><span>Địa điểm</span><input name="location" value="${ev?.location || ''}" placeholder="VD: Hội trường A hoặc Zoom"></label>
        <label class="f"><span>Phạm vi</span>
          <select name="scope">
            ${adm ? html`<option value="school" ${ev?.scope === 'school' ? 'selected' : ''}>Toàn trường (Quản trị)</option>` : ''}
            <option value="class" ${(!ev || ev.scope === 'class') ? 'selected' : ''}>Lớp mình dạy</option>
            <option value="grade" ${ev?.scope === 'grade' ? 'selected' : ''}>Theo khối</option>
          </select>
        </label>
        <label class="f"><span>Khối</span>
          <select name="grade">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<option value="${g}" ${Number(ev?.grade || 10) === g ? 'selected' : ''}>Khối ${g}</option>`)}</select>
        </label>
      </div>
      <div class="row mt" style="gap:10px;flex-wrap:wrap">
        <label class="chk"><input type="checkbox" name="is_online" ${ev?.is_online ? 'checked' : ''}><span>Tổ chức trực tuyến</span></label>
      </div>
      <div class="mt">
        <span class="lab">Chọn lớp tham gia:</span>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:4px">
          ${classes.map(c => html`<label class="chk"><input type="checkbox" name="cid_${c.id}" ${selCls.has(c.id) ? 'checked' : ''}><span>${c.name}</span></label>`)}
        </div>
      </div>
      <label class="f mt"><span>Mô tả sự kiện</span><textarea name="description" rows="3">${ev?.description || ''}</textarea></label>
      <div class="fg mt">
        <label class="f"><span>Gắn hoạt động (tùy chọn)</span>
          <select name="linked_type">
            <option value="" ${!ev?.linked_type ? 'selected' : ''}>Không gắn</option>
            <option value="arena" ${ev?.linked_type === 'arena' ? 'selected' : ''}>Trận Đấu trường (nhập mã phòng)</option>
          </select>
        </label>
        <label class="f"><span>Mã phòng / ID gắn kèm</span><input name="linked_ref" value="${ev?.linked_ref || ''}" placeholder="VD: AB12CD"></label>
      </div>
      <div class="row mt" style="gap:8px;align-items:center">
        <label class="btn min" style="cursor:pointer">Ảnh bìa sự kiện<input type="file" id="evFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
        <span class="mut sm" id="evFileLbl">${ev?.cover_url ? 'Đã có ảnh bìa' : 'Tùy chọn (tối đa 5 MB)'}</span>
      </div>
    `,
    ok: async f => {
      const classIds = classes.filter(c => f['cid_' + c.id]).map(c => c.id);
      await api('eventSave', {
        id: ev?.id, title: f.title, description: f.description,
        start_at: fromLocalInput(f.start_at), end_at: fromLocalInput(f.end_at),
        location: f.location, is_online: !!f.is_online,
        scope: f.scope, grade: +f.grade || 10, class_ids: classIds,
        linked_type: f.linked_type, linked_ref: f.linked_ref,
        cover_b64: coverB64 || undefined, cover_name: coverName || undefined,
      });
      toast('Đã lưu Sự kiện');
      await onSaved();
    },
  });
  const fi = $('#evFile', dlg);
  if (fi) fi.onchange = () => {
    const file = fi.files?.[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => { coverB64 = String(rd.result || ''); coverName = file.name; $('#evFileLbl', dlg).textContent = file.name; };
    rd.readAsDataURL(file);
  };
}

/* =========================================================================
 * 6. BỘ HANDLERS DÙNG CHUNG CHO CẢ TRANG HÔM NAY HỌC SINH & GIÁO VIÊN
 * ========================================================================= */
export function createHubController(redraw) {
  const H = { tab: 'viec', sum: null, news: [], events: [], peaches: [], minigames: [], classes: [], newsCat: '', newsTrash: false };

  const loadSummary = async () => {
    H.sum = await api('todayHubSummary').catch(() => null);
  };
  const loadNews = async () => {
    const r = await api('newsList', { category: H.newsCat || undefined, trash: H.newsTrash }).catch(() => ({ items: [] }));
    H.news = r.items || [];
  };
  const loadEvents = async () => {
    const [r, pt, mg] = await Promise.all([
      api('eventList').catch(() => ({ items: [] })),
      api('peachList').catch(() => ({ items: [] })),
      api('minigameList').catch(() => ({ items: [] })),
    ]);
    H.events = r.items || [];
    H.peaches = pt.items || [];
    H.minigames = mg.items || [];
  };
  const loadPeaches = async () => {
    const [pt, mg] = await Promise.all([
      api('peachList').catch(() => ({ items: [] })),
      api('minigameList').catch(() => ({ items: [] })),
    ]);
    H.peaches = pt.items || [];
    H.minigames = mg.items || [];
  };
  const ensureClasses = async () => {
    if (!isTc() || H.classes.length) return;
    const cls = await api('classes').catch(() => []);
    H.classes = Array.isArray(cls) ? cls : (cls?.items || []);
  };

  const handlers = {
    hnTab: async el => {
      H.tab = el.dataset.k || 'viec';
      if (H.tab === 'tin-tuc') await loadNews();
      else if (H.tab === 'su-kien') await loadEvents();
      else await loadSummary();
      redraw();
    },
    newsCat: async el => { H.newsCat = el.dataset.k || ''; H.newsTrash = false; await loadNews(); redraw(); },
    newsToggleTrash: async () => { H.newsTrash = !H.newsTrash; await loadNews(); redraw(); },
    newsCreate: async () => { await ensureClasses(); openNewsModal(null, H.classes, async () => { await loadNews(); await loadSummary(); redraw(); }); },
    newsEdit: async el => {
      await ensureClasses();
      const it = H.news.find(x => x.id === el.dataset.id);
      if (it) openNewsModal(it, H.classes, async () => { await loadNews(); await loadSummary(); redraw(); });
    },
    newsDel: el => confirm('Xóa bài viết', 'Đưa bài viết này vào Thùng rác?', 'Xóa', async () => {
      await api('newsDelete', { id: el.dataset.id });
      await loadNews(); await loadSummary(); redraw();
    }, true),
    newsRestore: async el => { await api('newsRestore', { id: el.dataset.id }); toast('Đã khôi phục về Bản nháp'); await loadNews(); redraw(); },
    newsMarkRead: async el => { await api('newsMarkRead', { id: el.dataset.id }); toast('Đã xác nhận Em đã đọc'); await loadNews(); await loadSummary(); redraw(); },
    newsReads: async el => {
      const r = await api('newsReadStatus', { id: el.dataset.id });
      modal({
        title: `Tình trạng đọc (${r.read.length}/${r.total})`,
        cancel: 'Đóng',
        body: html`
          <h4>Chưa đọc (${r.unread.length})</h4>
          ${r.unread.length ? html`<ul class="list">${r.unread.map(u => html`<li><b>${u.name}</b><span class="mut sm">${u.class_name || u.username}</span></li>`)}</ul>` : html`<p class="mut">Tất cả học sinh đã đọc!</p>`}
          <h4 class="mt">Đã đọc (${r.read.length})</h4>
          ${r.read.length ? html`<ul class="list">${r.read.map(u => html`<li><b>${u.name}</b><span class="mut sm">${dt(u.at)}</span></li>`)}</ul>` : html`<p class="mut">Chưa có học sinh nào bấm đã đọc.</p>`}
        `,
      });
    },
    newsReact: async el => { await api('newsReact', { id: el.dataset.id, kind: el.dataset.k }); await loadNews(); redraw(); },
    newsCmtSend: async el => {
      const inp = document.getElementById('cmt-' + el.dataset.id);
      const body = String(inp?.value || '').trim();
      if (!body) { toast('Nhập nội dung bình luận.', true); return; }
      const r = await api('newsCommentAdd', { id: el.dataset.id, body });
      toast(r.approved ? 'Đã đăng bình luận' : 'Đã gửi bình luận, đang chờ giáo viên duyệt.');
      await loadNews(); redraw();
    },
    newsCmtMod: async el => { await api('newsCommentModerate', { comment_id: el.dataset.cid, action: el.dataset.act }); await loadNews(); redraw(); },
    evCreate: async () => { await ensureClasses(); openEventModal(null, H.classes, async () => { await loadEvents(); await loadSummary(); redraw(); }); },
    evEdit: async el => {
      await ensureClasses();
      const it = H.events.find(x => x.id === el.dataset.id);
      if (it) openEventModal(it, H.classes, async () => { await loadEvents(); await loadSummary(); redraw(); });
    },
    evDel: el => confirm('Xóa sự kiện', 'Xóa sự kiện này?', 'Xóa', async () => {
      await api('eventDelete', { id: el.dataset.id });
      await loadEvents(); await loadSummary(); redraw();
    }, true),
    evJoin: async el => {
      const r = await api('eventJoin', { id: el.dataset.id, leave: el.dataset.leave === '1' });
      toast(r.joined ? 'Đã đăng ký tham gia sự kiện!' : 'Đã hủy tham gia.');
      await loadEvents(); await loadSummary(); redraw();
    },
    evParts: async el => {
      const r = await api('eventParticipants', { id: el.dataset.id });
      modal({
        title: `Danh sách tham gia: ${r.title} (${r.total})`,
        cancel: 'Đóng',
        body: r.rows.length
          ? html`<ul class="list">${r.rows.map((x, i) => html`<li><span>${i + 1}. <b>${x.name}</b> <small class="mut">${x.classes || x.username}</small></span><span class="mut sm">${dt(x.at)}</span></li>`)}</ul>`
          : html`<p class="mut">Chưa có học sinh nào đăng ký tham gia.</p>`,
      });
    },
    evXlsx: async el => {
      const r = await api('eventExportXlsx', { id: el.dataset.id });
      const bin = atob(r.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = r.filename || 'su-kien.xlsx';
      a.click();
    },
    ptOpenTree: el => openPeachTreeModal(el.dataset.id, async () => { await loadPeaches(); redraw(); }),
    ptOpenCreate: async () => {
      await ensureClasses();
      openCreatePeachModal(H.classes, async newId => {
        await loadPeaches();
        redraw();
        if (newId) openPeachTreeModal(newId, async () => { await loadPeaches(); redraw(); });
      });
    },
    mgPlay: el => openPlayMinigameModal(el.dataset.id, async () => { await loadPeaches(); redraw(); }),
    mgOpenCreate: async () => {
      await ensureClasses();
      openCreateMinigameModal(H.classes, async () => { await loadPeaches(); redraw(); });
    },
    mgClose: async el => {
      await api('minigameToggle', { id: el.dataset.id, status: 'closed' });
      toast('Đã đóng minigame');
      await loadPeaches();
      redraw();
    },
  };

  return { H, loadSummary, loadNews, loadEvents, loadPeaches, handlers };
}
