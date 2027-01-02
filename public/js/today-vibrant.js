// Giao diện "Hôm nay" nhộn nhịp cho EduMax — nội dung thật 100%, không dùng dữ liệu mẫu.
// - Khối mở đầu (~420px desktop): chữ "Hôm nay" cách điệu, lời chào 2 màu, 3 số chạy 1 lần,
//   3 thẻ xếp chồng (cửa sổ 3 chấm, đếm ngược, Top 3 sáng luân phiên).
// - Dải chữ chạy ngang từ tin thật / sự kiện thật / đề mở thật (rê chuột/chạm là dừng).
// - Thứ tự khối: (a) Bài được giao nhiều màu theo môn -> (b) 4 ô Khám phá -> (c) Tin tức 1+3 & Sự kiện
//   -> (d) Cây đào/minigame đang mở -> (e) Bục 1-2-3 Bảng vàng lớp -> (f) Góc vinh danh trượt ngang.
// - Nút "Giao diện yên tĩnh" (tự bật khi prefers-reduced-motion hoặc máy yếu); bao lì xì bay dịp Tết chỉ tặng lời chúc.
import { $, $$, html, raw, st, dt, esc, toast, modal, num } from './core.js';
import { getLang } from './i18n.js';
import { tetDaysLeft } from './pro-tools.js';
import { todayStyledTitle } from './today-hub.js';

const CALM_KEY = 'edumax-calm';
const WISHES = [
  'Chúc em năm mới 2027 học thật vui, hiểu sâu nhớ lâu và tự tin trong mọi kỳ thi!',
  'Chúc em một năm Đinh Mùi bình an, chăm chỉ mỗi ngày và chinh phục mọi mục tiêu!',
  'Chúc em luôn giữ ngọn lửa tò mò, mỗi bài học hôm nay là một bước tiến vững chắc!',
  'Chúc em sức khỏe dồi dào, thi cử hanh thông và luôn tìm thấy niềm vui cùng EduMax!',
  'Chúc em năm mới bản lĩnh, sáng tạo và gặt hái thật nhiều điểm số rực rỡ!',
];

export function isCalmMode() {
  try {
    const saved = localStorage.getItem(CALM_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch { }
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
  return false;
}

export function applyCalmMode(on) {
  document.documentElement.dataset.calm = on ? '1' : '0';
  try { localStorage.setItem(CALM_KEY, on ? '1' : '0'); } catch { }
}

export function toggleCalmMode() {
  const next = document.documentElement.dataset.calm !== '1';
  applyCalmMode(next);
  toast(next ? 'Đã bật Giao diện yên tĩnh (tắt chuyển động)' : 'Đã bật lại chuyển động nhẹ');
  return next;
}

/* Màu thẻ theo tên môn (tương phản AA, đa dạng nhưng hài hòa) */
const SUBJ_PALETTE = [
  ['#1D4E89', '#EFF6FF'], // Xanh EduMax
  ['#C2410C', '#FFF7ED'], // Cam đậm
  ['#0F766E', '#F0FDFA'], // Ngọc lam
  ['#6D28D9', '#F5F3FF'], // Tím học thuật
  ['#B45309', '#FFFBEB'], // Vàng hổ phách
  ['#BE123C', '#FFF1F2'], // Đỏ hoa đào
];
function subjColor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return SUBJ_PALETTE[h % SUBJ_PALETTE.length];
}

/* =========================================================================
 * 1. KHỐI MỞ ĐẦU HỌC SINH (HERO ~420px DESKTOP, GỌN TRÊN ĐIỆN THOẠI 360px)
 * ========================================================================= */
export function renderStudentHero(d, s, sum) {
  const calm = isCalmMode();
  document.documentElement.dataset.calm = calm ? '1' : '0';
  const rawNm = String(st.me?.name || '').trim();
  const lastW = rawNm.split(/\s+/).at(-1) || '';
  const first = /^(viên|admin)$/i.test(lastW) ? rawNm : lastW;
  const hour = new Date(Date.now() + 7 * 36e5).getUTCHours();
  const greetWord = hour < 11 ? 'Chào buổi sáng' : hour < 13 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';

  const assigned = d.assigned || [];
  const openCount = assigned.filter(c => c.group === 'doing' || c.group === 'todo').length;
  const doneCount = assigned.filter(c => c.group === 'submitted').length + (d.checklist?.filter(x => x.done).length || 0);
  const streakDays = s?.current || 0;
  const weekPts = d.classTop5?.selfPoints ?? 0;

  const primaryHref = d.nextAction?.href || (assigned[0] ? (assigned[0].mine?.doing ? '#/lam-bai/' + assigned[0].mine.doing : '#/vao-thi/' + assigned[0].code) : '#/luyen-de');
  const firstTask = assigned[0] || null;

  // Đếm ngược: ưu tiên ngày thi nhà trường -> Tết 2027 -> sự kiện gần nhất
  let cdTitle = '', cdDays = null, cdSub = '';
  if (d.exam && d.exam.daysLeft >= 0) {
    cdTitle = d.exam.daysLeft === 0 ? 'Hôm nay thi!' : `Còn ${d.exam.daysLeft} ngày`;
    cdDays = d.exam.daysLeft;
    cdSub = 'Đến kỳ thi nhà trường';
  } else {
    const td = tetDaysLeft();
    if (td !== null && td > 0) {
      cdTitle = `Còn ${td} ngày`;
      cdDays = td;
      cdSub = 'Đến Tết Đinh Mùi 2027';
    } else if (sum?.activeEvent) {
      cdTitle = sum.activeEvent.state === 'open' ? 'Đang mở' : 'Sắp mở';
      cdSub = sum.activeEvent.title;
    }
  }

  const top3 = (d.classTop5?.top || []).filter(r => r.points > 0).slice(0, 3);

  return html`
  <section class="hn-hero" aria-label="Tổng quan hôm nay">
    <div class="hn-hero-bg" aria-hidden="true">
      <span class="hn-blob b1"></span><span class="hn-blob b2"></span><span class="hn-blob b3"></span>
      <svg class="hn-corner-wave" viewBox="0 0 360 90" preserveAspectRatio="none"><path d="M0,45 Q60,15 120,45 T240,45 T360,35 L360,90 L0,90 Z"/></svg>
      <img class="hn-corner-dolphin" src="/logo.png" alt="" width="64" height="64">
    </div>

    <div class="hn-hero-l">
      <div class="row sp" style="align-items:flex-start;gap:8px;flex-wrap:wrap">
        ${todayStyledTitle('')}
        <button type="button" class="btn min hn-calm-btn" data-a="toggleCalm" aria-pressed="${calm}" title="Tắt/bật chuyển động trang">
          ${calm ? '✨ Đang yên tĩnh · Bật hiệu ứng' : '🌿 Tắt hiệu ứng (Yên tĩnh)'}
        </button>
      </div>

      <h2 class="hn-greet" lang="vi">
        ${greetWord}${first ? ' ' + first : ''},
        ${openCount > 0
          ? html`chinh phục <span class="hn-accent">${openCount}</span> đề hôm nay nhé!`
          : html`sẵn sàng <span class="hn-accent">bứt phá</span> hôm nay nhé!`}
      </h2>

      ${cdTitle ? html`<div class="hn-mob-cd"><span>⏳ <b>${cdTitle}</b> · ${cdSub}</span></div>` : ''}

      <div class="row mt" style="gap:10px;flex-wrap:wrap">
        <a class="btn pri hn-cta-pri" href="${primaryHref}">${openCount > 0 ? 'Làm bài ngay →' : 'Luyện đề ngay →'}</a>
        <a class="btn hn-cta-sec" href="#/ky-thi">Xem tất cả bài</a>
      </div>

      <div class="hn-counters mt">
        <div class="hn-cnt"><b class="hn-num" data-countup="${doneCount}">${doneCount}</b><span>Bài đã làm</span></div>
        <div class="hn-cnt"><b class="hn-num" data-countup="${streakDays}">${streakDays}</b><span>Ngày liên tiếp</span></div>
        <div class="hn-cnt"><b class="hn-num" data-countup="${weekPts}">${weekPts}</b><span>Điểm tuần này</span></div>
      </div>
    </div>

    <div class="hn-hero-r" aria-label="Thẻ nổi bật">
      ${cdTitle ? html`
        <div class="hn-float-card hn-cd-card">
          <small>Đếm ngược</small>
          <b>${cdTitle}</b>
          <span>${cdSub}</span>
        </div>
      ` : ''}

      <div class="hn-float-card hn-win-card">
        <div class="hn-win-bar" aria-hidden="true">
          <i class="dot-r"></i><i class="dot-y"></i><i class="dot-g"></i>
          <span>Việc nên làm trước</span>
        </div>
        ${firstTask ? html`
          <b class="hn-win-title" lang="vi">${firstTask.title}</b>
          <div class="mut sm">${[firstTask.subject, firstTask.duration ? firstTask.duration + ' phút' : '', firstTask.close_at ? 'Hạn ' + dt(firstTask.close_at) : ''].filter(Boolean).join(' · ')}</div>
          <div class="prog mt"><i style="width:${firstTask.group === 'submitted' ? 100 : firstTask.mine?.doing ? 50 : 15}%"></i></div>
          <div class="row mt"><a class="btn pri min" href="${firstTask.mine?.doing ? '#/lam-bai/' + firstTask.mine.doing : '#/vao-thi/' + firstTask.code}">${firstTask.mine?.doing ? 'Làm tiếp' : 'Bắt đầu ngay'}</a></div>
        ` : html`
          <b class="hn-win-title" lang="vi">${d.nextAction?.title || 'Không còn bài gấp hôm nay'}</b>
          <p class="mut sm" style="margin:4px 0 8px">${d.nextAction?.sub || 'Chọn một đề luyện tập hoặc vào Đấu trường Lý thuyết.'}</p>
          <a class="btn pri min" href="${primaryHref}">Mở ngay</a>
        `}
      </div>

      ${top3.length ? html`
        <div class="hn-float-card hn-top3-card">
          <div class="row sp"><small><b>Top 3 Bảng vàng</b></small><a href="#/bang-vang" class="sm">Xem hết</a></div>
          <ol class="hn-top3-list">
            ${top3.map((r, i) => html`<li class="hn-t3-row" style="--idx:${i}"><span>${i + 1}.</span><b class="grow" lang="vi">${r.name}</b><em>${num(r.points)}đ</em></li>`)}
          </ol>
        </div>
      ` : ''}
    </div>
  </section>`;
}

/* =========================================================================
 * 2. DẢI CHỮ CHẠY NGANG (CHỈ DỮ LIỆU THẬT, RÊ CHUỘT / CHẠM LÀ DỪNG)
 * ========================================================================= */
export function renderRealMarquee(d, sum) {
  if (sum?.examActive) return '';
  const items = [];
  for (const n of (sum?.latestNews || [])) {
    items.push({ tag: n.category === 'honor' ? '🌟 Vinh danh' : '📰 Tin mới', text: n.title, href: '#/hom-nay?tab=tin-tuc' });
  }
  if (sum?.activeEvent) {
    items.push({ tag: '🎉 Sự kiện', text: sum.activeEvent.title, href: '#/hom-nay?tab=su-kien' });
  }
  for (const c of (d?.assigned || []).slice(0, 4)) {
    items.push({ tag: '📝 Đề mở', text: c.title, href: '#/vao-thi/' + c.code });
  }
  if (!items.length) return '';
  const strip = items.map(it => html`<a class="hn-mq-it" href="${it.href}"><b>${it.tag}</b> <span>${it.text}</span></a>`);
  return html`
  <div class="hn-marquee" role="region" aria-label="Tin nhanh hôm nay">
    <div class="hn-mq-track">${strip}${strip}</div>
  </div>`;
}

/* =========================================================================
 * 3. (a) BÀI ĐƯỢC GIAO — THẺ NHIỀU MÀU THEO MÔN (THẤY NGAY KHI MỞ TRANG)
 * ========================================================================= */
export function renderAssignedVibrant(list) {
  if (!list?.length) return '';
  return html`
  <section class="hn-sec" id="hnAssigned" data-testid="assigned">
    <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
      <h2 class="hn-sec-t">Bài được giao <span class="hn-pill-cnt">${list.length}</span></h2>
      <a class="btn min" href="#/ky-thi">Xem tất cả →</a>
    </div>
    <div class="hn-asg-grid">
      ${list.map(c => {
        const [fg, bg] = subjColor(c.subject || c.title);
        const close = c.my_close ?? c.close_at;
        const left = c.attemptsLeft ?? 0;
        const doing = !!c.mine?.doing;
        const submitted = c.group === 'submitted';
        const href = doing ? '#/lam-bai/' + c.mine.doing : (submitted && left <= 0) ? '#/ket-qua' : '#/vao-thi/' + c.code;
        const btnLbl = doing ? 'Làm tiếp' : submitted ? (left > 0 ? `Làm lại (${left})` : 'Xem kết quả') : c.state === 'soon' ? 'Sắp mở' : 'Làm bài';
        return html`
        <article class="hn-asg-card" style="--sc:${fg};--sbg:${bg}">
          <div class="row sp" style="gap:6px">
            <span class="hn-subj-tag">${c.subject || 'Bài tập'}</span>
            ${c.duration ? html`<span class="mut sm">⏱ ${c.duration}'</span>` : ''}
          </div>
          <a class="hn-asg-title" href="${href}" lang="vi">${c.title}</a>
          <div class="mut sm">${[c.class_name, close ? 'Hạn ' + dt(close) : 'Không giới hạn'].filter(Boolean).join(' · ')}</div>
          <div class="row sp mt" style="align-items:center">
            <span class="sm">${submitted ? '✓ Đã nộp' : doing ? '⏳ Đang làm' : 'Chưa làm'}</span>
            ${c.state === 'soon'
              ? html`<span class="tag">Sắp mở</span>`
              : html`<a class="btn min ${submitted ? '' : 'pri'}" href="${href}">${btnLbl}</a>`}
          </div>
        </article>`;
      })}
    </div>
  </section>`;
}

/* =========================================================================
 * 4. (b) KHÁM PHÁ — 4 Ô LỚN (2 CỘT TRÊN ĐIỆN THOẠI, 4 CỘT MÁY TÍNH)
 * ========================================================================= */
export function renderExploreGrid() {
  const cards = [
    { href: '#/luyen-de', title: 'Luyện đề', sub: 'Ngân hàng đề theo môn & khối', cls: 'ex-blue', svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><rect x="6" y="5" width="24" height="30" rx="4" fill="#1D4E89" opacity=".16"/><path d="M12 14h12M12 20h12M12 26h8" stroke="#1D4E89" stroke-width="2.6" stroke-linecap="round"/><circle cx="30" cy="28" r="6" fill="#F97316"/><path d="M27.5 28l1.8 1.8 3.2-3.4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></svg>' },
    { href: '#/dau-truong', title: 'Đấu trường', sub: 'Lý thuyết, Trận lớp 15\' & Cá heo', cls: 'ex-org', svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="#F97316" opacity=".16"/><path d="M12 28L27 13M22 13h5v5M28 28L13 13" stroke="#EA580C" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
    { href: '#/tai-lieu', title: 'Học liệu', sub: 'Bài giảng, ghi chú & đề cương', cls: 'ex-teal', svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><path d="M7 10c4-2 9-2 13 1 4-3 9-3 13-1v21c-4-2-9-2-13 1-4-3-9-3-13-1V10z" fill="#0F766E" opacity=".18" stroke="#0F766E" stroke-width="2.2" stroke-linejoin="round"/><line x1="20" y1="11" x2="20" y2="32" stroke="#0F766E" stroke-width="2"/></svg>' },
    { href: '#/thi', title: 'Lịch thi', sub: 'Phòng thi, SBD & sơ đồ chỗ ngồi', cls: 'ex-gold', svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><rect x="6" y="9" width="28" height="24" rx="5" fill="#F5B301" opacity=".2" stroke="#B45309" stroke-width="2.2"/><path d="M6 16h28M14 6v6M26 6v6" stroke="#B45309" stroke-width="2.4" stroke-linecap="round"/><circle cx="20" cy="24" r="3" fill="#B45309"/></svg>' },
  ];
  return html`
  <section class="hn-sec hn-reveal">
    <h2 class="hn-sec-t">Khám phá</h2>
    <div class="hn-exp-grid">
      ${cards.map(c => html`
        <a class="hn-exp-card ${c.cls}" href="${c.href}">
          <span class="hn-exp-ic">${raw(c.svg)}</span>
          <b lang="vi">${c.title}</b>
          <span class="mut sm">${c.sub}</span>
        </a>
      `)}
    </div>
  </section>`;
}

/* =========================================================================
 * 5. (c) TIN TỨC (1 LỚN + 3 NHỎ) & SỰ KIỆN CÓ ĐẾM NGƯỢC
 * ========================================================================= */
export function renderNewsEventsShowcase(newsItems, eventsItems) {
  const news = (newsItems || []).slice(0, 4);
  const ev = (eventsItems || []).find(e => e.state === 'open') || (eventsItems || []).find(e => e.state === 'soon') || null;
  if (!news.length && !ev) return '';
  const lead = news[0], rest = news.slice(1, 4);
  return html`
  <section class="hn-sec hn-reveal">
    <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
      <h2 class="hn-sec-t">Tin tức & Sự kiện</h2>
      <div class="row" style="gap:8px">
        <button type="button" class="btn min" data-a="hnTab" data-k="tin-tuc">Tất cả Tin tức</button>
        <button type="button" class="btn min" data-a="hnTab" data-k="su-kien">Tất cả Sự kiện</button>
      </div>
    </div>
    <div class="hn-ne-layout">
      ${lead ? html`
        <article class="card hn-lead-news" data-a="hnTab" data-k="tin-tuc" style="cursor:pointer">
          ${lead.cover_url ? html`<img class="hn-lead-img" src="${lead.cover_url}" alt="${lead.title}" loading="lazy">` : ''}
          <div class="row" style="gap:6px"><span class="tag">${lead.important ? 'Quan trọng' : 'Tin nổi bật'}</span><span class="mut sm">${dt(lead.publish_at || lead.created)}</span></div>
          <h3 style="margin:6px 0" lang="vi">${lead.title}</h3>
          <p class="mut sm" style="margin:0">${String(lead.body || '').slice(0, 150)}${String(lead.body || '').length > 150 ? '…' : ''}</p>
        </article>
      ` : ''}
      <div class="hn-sub-col">
        ${rest.length ? html`
          <div class="hn-sub-news">
            ${rest.map(n => html`
              <article class="hn-sm-news" data-a="hnTab" data-k="tin-tuc" style="cursor:pointer">
                <b lang="vi">${n.title}</b>
                <span class="mut sm">${dt(n.publish_at || n.created)}</span>
              </article>
            `)}
          </div>
        ` : ''}
        ${ev ? html`
          <article class="card hn-ev-spot" data-a="hnTab" data-k="su-kien" style="cursor:pointer">
            <div class="row sp"><span class="tag ${ev.state === 'open' ? 'ok' : 'warn'}">🎉 ${ev.state === 'open' ? 'Sự kiện đang mở' : 'Sự kiện sắp mở'}</span><span class="mut sm">${ev.participants_count} tham gia</span></div>
            <h3 style="margin:6px 0 4px" lang="vi">${ev.title}</h3>
            <div class="mut sm">📍 ${ev.is_online ? 'Trực tuyến' : (ev.location || 'Tại trường')} · ${dt(ev.start_at)}</div>
          </article>
        ` : ''}
      </div>
    </div>
  </section>`;
}

/* =========================================================================
 * 6. (e) BẢNG VÀNG LỚP — BỤC 1, 2, 3 (ẨN NẾU CHƯA CÓ ĐIỂM)
 * ========================================================================= */
export function renderClassPodium(d) {
  const top = (d?.classTop5?.top || []).filter(r => r.points > 0).slice(0, 3);
  if (!top.length) return '';
  const order = top.length === 3 ? [top[1], top[0], top[2]] : top;
  return html`
  <section class="hn-sec hn-reveal">
    <div class="row sp" style="margin-bottom:10px">
      <h2 class="hn-sec-t">Bảng vàng lớp ${d.classTop5.class_name || ''}</h2>
      <a class="btn min" href="#/bang-vang?tab=cham-hoc">Xem bảng đầy đủ →</a>
    </div>
    <div class="hn-podium">
      ${order.map(r => html`
        <div class="hn-pod pod-${r.rank}">
          <span class="hn-medal">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : '🥉'}</span>
          <b lang="vi">${r.name}</b>
          <span class="hn-pod-pts">${num(r.points)} điểm</span>
          <div class="hn-pod-bar">Hạng ${r.rank}</div>
        </div>
      `)}
    </div>
  </section>`;
}

/* =========================================================================
 * 7. (f) GÓC VINH DANH (ẢNH HOẠT ĐỘNG & LỜI KHEN GIÁO VIÊN DUYỆT, TRƯỢT NGANG)
 * ========================================================================= */
export function renderHonorStrip(newsItems) {
  const honors = (newsItems || []).filter(n => n.category === 'honor' || n.category === 'activity').slice(0, 8);
  if (!honors.length) return '';
  return html`
  <section class="hn-sec hn-reveal">
    <div class="row sp" style="margin-bottom:10px">
      <h2 class="hn-sec-t">Góc vinh danh & Hoạt động</h2>
      <button type="button" class="btn min" data-a="hnTab" data-k="tin-tuc">Xem thêm →</button>
    </div>
    <div class="hn-honor-rail">
      ${honors.map(h => html`
        <article class="card hn-honor-card" data-a="hnTab" data-k="tin-tuc" style="cursor:pointer">
          ${h.cover_url ? html`<img class="hn-honor-img" src="${h.cover_url}" alt="${h.title}" loading="lazy">` : ''}
          <span class="tag ok">${h.category === 'honor' ? '🌟 Gương học tốt' : '📸 Hoạt động'}</span>
          <b style="display:block;margin:6px 0 4px" lang="vi">${h.title}</b>
          <p class="mut sm" style="margin:0">${String(h.body || '').slice(0, 90)}${String(h.body || '').length > 90 ? '…' : ''}</p>
        </article>
      `)}
    </div>
  </section>`;
}

/* =========================================================================
 * 8. KHỐI MỞ ĐẦU GỌN CHO GIÁO VIÊN & QUẢN TRỊ
 * ========================================================================= */
export function renderTeacherHero(d, subLine) {
  const calm = isCalmMode();
  document.documentElement.dataset.calm = calm ? '1' : '0';
  const pendingEssays = d.pendingGradeTotal ?? (d.essaysPending || []).reduce((a, e) => a + (e.pending || 0), 0);
  const openCnt = (d.openContests || []).length;
  const absentCnt = (d.absent || []).length;
  const pendingTotal = (d.pendingUsers || 0) + (d.pending || []).length;
  const pendingHref = (d.pendingUsers || 0) > 0 ? '#/nguoi-dung?tab=pending' : '#pendingCard';
  return html`
  <section class="hn-hero hn-hero-tc" aria-label="Tổng quan giáo viên hôm nay">
    <div class="hn-hero-bg" aria-hidden="true">
      <span class="hn-blob b1"></span><span class="hn-blob b2"></span>
      <svg class="hn-corner-wave" viewBox="0 0 360 90" preserveAspectRatio="none"><path d="M0,45 Q60,15 120,45 T240,45 T360,35 L360,90 L0,90 Z"/></svg>
    </div>
    <div class="hn-hero-l" style="flex:1">
      <div class="row sp" style="align-items:flex-start;gap:8px;flex-wrap:wrap">
        ${todayStyledTitle(subLine)}
        <button type="button" class="btn min hn-calm-btn" data-a="toggleCalm" aria-pressed="${calm}">${calm ? '✨ Đang yên tĩnh · Bật hiệu ứng' : '🌿 Tắt hiệu ứng (Yên tĩnh)'}</button>
      </div>
      <div class="hn-counters mt">
        <a class="hn-cnt" href="#/cho-cham" style="text-decoration:none;color:inherit"><b class="hn-num" data-countup="${pendingEssays}">${pendingEssays}</b><span>Bài chờ chấm</span></a>
        <a class="hn-cnt" href="#/ky-thi" style="text-decoration:none;color:inherit"><b class="hn-num" data-countup="${openCnt}">${openCnt}</b><span>Kỳ thi đang mở</span></a>
        <a class="hn-cnt" href="#absentCard" data-a="scrollTo" data-target="absentCard" style="text-decoration:none;color:inherit"><b class="hn-num" data-countup="${absentCnt}">${absentCnt}</b><span>Vắng học gần đây</span></a>
        <a class="hn-cnt" href="${pendingHref}" style="text-decoration:none;color:inherit"><b class="hn-num" data-countup="${pendingTotal}">${pendingTotal}</b><span>Chờ duyệt</span></a>
      </div>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        <a class="btn pri" href="#/ky-thi/moi">+ Giao bài</a>
        <button type="button" class="btn" data-a="newsCreate">+ Đăng tin</button>
        <button type="button" class="btn" data-a="evCreate">+ Mở sự kiện</button>
      </div>
    </div>
  </section>`;
}

/* =========================================================================
 * 9. KÍCH HOẠT HIỆU ỨNG NHẸ (COUNT-UP 1 LẦN + SCROLL REVEAL + HOA/LÌ XÌ TẾT)
 * ========================================================================= */
export function activateTodayEffects(root) {
  if (!root || isCalmMode()) return () => {};
  const cleanups = [];

  // 1) Số chạy 1 lần trong 1 giây
  for (const el of $$('[data-countup]', root)) {
    const target = Number(el.dataset.countup) || 0;
    if (target <= 0 || el.dataset.counted) continue;
    el.dataset.counted = '1';
    const t0 = performance.now();
    const step = nowTs => {
      const p = Math.min(1, (nowTs - t0) / 900);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // 2) Scroll reveal (progressive enhancement: mặc định nội dung đã hiển thị sẵn!)
  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(entries => {
      for (const en of entries) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      }
    }, { threshold: 0.08 });
    for (const el of $$('.hn-reveal', root)) io.observe(el);
    cleanups.push(() => io.disconnect());
  }

  // 3) Dịp Tết (data-theme="6"): cánh hoa rơi nhẹ (tối đa 5 cánh trên mobile, dừng sau 6 giây) + 1 bao lì xì bay ngang tặng lời chúc
  if (document.documentElement.dataset.theme === '6') {
    const isMob = window.innerWidth <= 639;
    const layer = document.createElement('div');
    layer.className = 'hn-tet-fx';
    layer.setAttribute('aria-hidden', 'true');
    const count = isMob ? 5 : 8;
    for (let i = 0; i < count; i++) {
      const sp = document.createElement('span');
      sp.className = 'hn-petal';
      sp.style.left = `${(i * 13 + 7) % 94}%`;
      sp.style.animationDelay = `${(i * 0.65).toFixed(2)}s`;
      sp.style.animationDuration = `${(4.5 + (i % 3)).toFixed(1)}s`;
      layer.appendChild(sp);
    }
    root.appendChild(layer);
    const stopPetals = setTimeout(() => { layer.remove(); }, isMob ? 6200 : 12000);
    cleanups.push(() => { clearTimeout(stopPetals); layer.remove(); });

    // Bao lì xì bay ngang nhẹ 1 lần (chạm nhận lời chúc, không cộng điểm)
    const envTimer = setTimeout(() => {
      if (isCalmMode() || !document.body.contains(root)) return;
      const env = document.createElement('button');
      env.type = 'button';
      env.className = 'hn-fly-lixi';
      env.title = 'Bắt bao lì xì nhận lời chúc năm mới!';
      env.innerHTML = '🧧';
      env.onclick = () => {
        env.remove();
        const wish = WISHES[Math.floor(Math.random() * WISHES.length)];
        modal({
          title: '🧧 Lời chúc đầu xuân từ EduMax',
          cancel: 'Đóng',
          body: html`<p style="font-size:1.1em;line-height:1.6">${wish}</p><p class="mut sm">Lời chúc vui đầu năm — không cộng điểm học tập.</p>`,
        });
      };
      root.appendChild(env);
      const rmEnv = setTimeout(() => env.remove(), 11000);
      cleanups.push(() => { clearTimeout(rmEnv); env.remove(); });
    }, 3500);
    cleanups.push(() => clearTimeout(envTimer));
  }

  return () => { for (const fn of cleanups) try { fn(); } catch { } };
}
