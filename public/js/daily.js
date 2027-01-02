// Trang "Hôm nay" + bảng Chăm học (phần 3: trang Hôm nay của học sinh;
// phần 4: bảng Chăm học — chỉ còn bảng Chăm học (Bỏ "Đề hôm nay" 28/12);
// từ 28/12 bảng này là tab "Chăm học" trong #/bang-vang, không còn trang
// riêng; phần 5: trang Hôm nay của giáo viên, gồm sửa ngày thi THPT ngay
// trên trang).
// Wiring (xem .preview/hom-nay/WIRING.md): app.js import * as D from
// './daily.js'; route /hom-nay -> D.today (học sinh) / D.teacherToday
// (giáo viên, quản trị); bảng Chăm học -> D.rankSection(el), golden.js
// gọi khi tab=cham-hoc. Địa chỉ cũ /xep-hang chuyển về
// #/bang-vang?tab=cham-hoc trong app.js (go()). Số chuỗi lấy
// từ action `streak` riêng (một nguồn tính duy nhất: server/streak.mjs)
// để giống hệt số ở mọi trang khác.
import { $, api, html, put, raw, st, ic, modal, toast, head, empty, num, reload, seg, opts, dt, day, esc } from './core.js';
import { t, tStr, fmtDate, getLang } from './i18n.js';
import { avatarSvg } from './golden.js'; // --- Bảng Chăm học (phần 4): ảnh đại diện mẫu ---
/* --- Chuỗi học tập (mục 2): thẻ cá heo dùng chung với trang Tổng quan — số
   lấy từ action `streak` riêng, một nguồn tính duy nhất (server/streak.mjs). --- */
import { streakCardHtml } from './streak-ui.js';
/* --- Chuỗi học tập (mục 3): thẻ "Nhiệm vụ hôm nay" — 3 việc nhỏ do máy chủ
   chọn theo tình hình của em, hoàn thành chỉ tính khi việc học thật xảy ra. --- */
import { tasksCardHtml } from './tasks-ui.js';
import { todayStyledTitle, todayTabsBar, renderUpcomingExamsCard, renderTodayHighlights, renderNewsTab, renderEventsTab, createHubController } from './today-hub.js';
import { renderStudentUpcomingHero, bindStudentUpcomingHero } from './student-exam-ui.js';
import { renderStudentHero, renderTeacherHero, renderRealMarquee, renderAssignedVibrant, renderExploreGrid, renderNewsEventsShowcase, renderClassPodium, renderHonorStrip, toggleCalmMode, activateTodayEffects } from './today-vibrant.js';
import { renderPeachShowcaseCard } from './peach-tree.js';
import { renderMinigamesShowcase } from './minigames.js';
const GO = h => location.hash = h;

/* Banner tin tức / sự kiện trên trang Hôm nay (mặc định ảnh Chúc mừng năm mới 2027, GV/Admin sửa trực tiếp). */
const BANNER_HIDE_KEY = 'edumax-home-banner-hide';
const isBannerDismissed = () => { try { return localStorage.getItem(BANNER_HIDE_KEY) === '1'; } catch { return false; } };
const greetDisplayName = full => {
  const s = String(full || '').trim();
  if (!s) return '';
  if (/^(quản trị viên|giáo viên|admin)$/i.test(s)) return s;
  const last = s.split(/\s+/).at(-1) || s;
  return /^(viên|admin)$/i.test(last) ? s : last;
};
const canEditBanner = () => st.me && (st.me.role === 'admin' || st.me.role === 'teacher');
function homeBannerHtml(bn) {
  if (!bn) return '';
  const editable = canEditBanner();
  if (isBannerDismissed()) return '';
  if (!bn.visible) {
    if (!editable) return '';
    return html`<div class="home-banner-hidden"><span>${t('daily.banner_hidden')}</span><button type="button" class="btn min" data-a="editBanner">${t('daily.banner_edit')}</button></div>`;
  }
  const safeLink = bn.link && /^(#\/|https?:\/\/)/i.test(bn.link) ? bn.link : '';
  const isExt = /^https?:\/\//i.test(safeLink);
  const imgTag = html`<img class="home-banner-img" src="${bn.image_url}" alt="${bn.title || 'EduMax'}">`;
  return html`<section class="home-banner" aria-label="${t('daily.banner_aria')}">
    <div class="home-banner-media">
      ${safeLink ? html`<a href="${safeLink}" ${isExt ? 'target="_blank" rel="noopener noreferrer"' : ''}>${imgTag}</a>` : imgTag}
      <div class="home-banner-edit row" style="gap:6px">
        ${editable ? html`<button type="button" class="btn min" data-a="editBanner">${ic('edit')}${t('daily.banner_edit')}</button>` : ''}
        <button type="button" class="btn min" data-a="dismissBanner" title="Đóng banner này" aria-label="Đóng banner">✕</button>
      </div>
    </div>
    ${(bn.title || bn.body || safeLink) ? html`<div class="home-banner-cap">
      <div class="grow">
        ${bn.title ? html`<h2 class="home-banner-t" lang="vi" data-user-content>${bn.title}</h2>` : ''}
        ${bn.body ? html`<p class="home-banner-p" lang="vi" data-user-content>${bn.body}</p>` : ''}
      </div>
      ${safeLink ? html`<a class="btn min pri" href="${safeLink}" ${isExt ? 'target="_blank" rel="noopener noreferrer"' : ''}>${t('daily.banner_open')}</a>` : ''}
    </div>` : ''}
  </section>`;
}
function openBannerEditor(bn, onSaved) {
  let pendingB64 = null, pendingName = '', resetImg = false;
  const dlg = modal({
    title: tStr('daily.banner_edit_title'),
    wide: true,
    body: html`
      <div class="home-banner-pv"><img id="bnPvImg" src="${bn?.image_url || '/banner-default.webp'}" alt="Banner"></div>
      <div class="row mb" style="align-items:center">
        <label class="btn min" style="cursor:pointer">${t('daily.banner_pick_img')}<input type="file" id="bnFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
        <button type="button" class="btn min" id="bnResetBtn">${t('daily.banner_reset_img')}</button>
        <small class="mut" id="bnFileLbl">${t('daily.banner_img_hint')}</small>
      </div>
      <label class="f"><span>${t('daily.banner_title_lbl')}</span><input name="title" value="${bn?.title || ''}" maxlength="140" placeholder="vd Chúc mừng năm mới 2027 · EduMax"></label>
      <label class="f"><span>${t('daily.banner_body_lbl')}</span><textarea name="body" rows="3" maxlength="500" placeholder="${t('daily.banner_body_ph')}">${bn?.body || ''}</textarea></label>
      <label class="f"><span>${t('daily.banner_link_lbl')}</span><input name="link" value="${bn?.link || ''}" maxlength="300" placeholder="#/thi hoặc https://..."></label>
      <label class="chk"><input type="checkbox" name="visible" ${bn?.visible !== false ? 'checked' : ''}><span>${t('daily.banner_visible_lbl')}</span></label>`,
    okText: tStr('common.save'),
    ok: async f => {
      const saved = await api('saveHomeBanner', {
        title: f.title,
        body: f.body,
        link: f.link,
        visible: !!f.visible,
        image_b64: pendingB64 || undefined,
        image_name: pendingName || undefined,
        reset_image: resetImg,
      });
      toast(tStr('daily.banner_saved'));
      onSaved(saved);
    },
  });
  const fi = $('#bnFile', dlg), pv = $('#bnPvImg', dlg), lbl = $('#bnFileLbl', dlg), rb = $('#bnResetBtn', dlg);
  if (fi) fi.addEventListener('change', () => {
    const file = fi.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1048576) { toast('Ảnh tối đa 8 MB.', true); return; }
    const rd = new FileReader();
    rd.onload = () => {
      pendingB64 = String(rd.result || '');
      pendingName = file.name;
      resetImg = false;
      if (pv) pv.src = pendingB64;
      if (lbl) lbl.textContent = file.name;
    };
    rd.readAsDataURL(file);
  });
  if (rb) rb.addEventListener('click', () => {
    pendingB64 = null; pendingName = ''; resetImg = true;
    if (pv) pv.src = '/banner-default.webp';
    if (lbl) lbl.textContent = tStr('daily.banner_reset_img');
  });
}
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
/* Thứ trong tuần: giữ chuỗi máy chủ ở chế độ VI (khớp đúng), chỉ tính lại ở chế độ EN. */
const wdStr = d => getLang() === 'en' ? new Date(d.day + 'T00:00:00+07:00').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }) : d.weekday;

/* (b) Việc nên làm bây giờ — đúng một việc, một nút. */
const nextCard = n => {
  if (!n) return '';
  const btn = html`<a class="btn pri big" href="${n.href}">${n.kind === 'done' ? (n.noClass ? tStr('daily.enter_class_code') : tStr('daily.practice_papers')) : html`<span lang="vi" data-user-content>${n.label}</span>`}</a>`;
  return html`<section class="card today-next span-l"><p class="today-kicker">${t('daily.next_action')}</p><h2 lang="vi" data-user-content>${n.title}</h2><p class="mut" lang="vi" data-user-content>${n.sub || ''}</p><div class="row">${btn}</div></section>`;
};

/* (d) Việc hôm nay — tự đánh dấu xong. Mục "Bài được giao" là link tới
 * #/ky-thi (Mở đề 28/12). */
const checkCard = c => html`<section class="card span-l"><h2>${t('daily.today_tasks')}</h2><ul class="check-list">${c.map(x => html`<li class="${x.done ? 'done' : ''}"><span class="check-ic" aria-hidden="true">${x.done ? '✓' : '○'}</span><span class="grow" lang="vi" data-user-content>${x.href ? html`<a href="${x.href}">${x.label}</a>` : x.label}<small class="mut">${x.hint}</small></span></li>`)}</ul></section>`;

/* --- Mở đề (28/12): danh sách bài được giao trên trang Hôm nay — đủ mọi
 * bài đang mở (đã sắp xếp ở máy chủ), tối đa 5 rồi "Xem tất cả" sang
 * #/ky-thi. Mỗi bài: tên, môn, lớp, thời gian làm, hạn đóng, số lượt còn
 * lại, trạng thái, nút phù hợp. --- */
const GROUP_KEY = { doing: 'teacher.nhom_dang_lam', todo: 'teacher.nhom_chua_lam', soon: 'teacher.nhom_sap_mo', submitted: 'teacher.nhom_da_nop', closed: 'teacher.nhom_da_dong' };
const assignedRow = c => {
  const close = c.my_close ?? c.close_at;
  const left = c.attemptsLeft ?? 0;
  const btn = c.mine?.doing ? html`<a class="btn min pri" href="#/lam-bai/${c.mine.doing}">${t('teacher.lam_tiep')}</a>`
    : c.group === 'submitted' ? (left > 0 ? html`<a class="btn min" href="#/vao-thi/${c.code}">${t('teacher.lam_lai_con', { count: left })}</a>` : html`<a class="btn min" href="#/ket-qua">${t('teacher.xem_ket_qua')}</a>`)
    : c.state === 'soon' ? html`<span class="tag">${t('teacher.nhom_sap_mo')}</span>`
    : html`<a class="btn min pri" href="#/vao-thi/${c.code}">${t('teacher.lam_bai')}</a>`;
  const meta = [c.subject, c.class_name, c.duration ? tStr('core.minutes', { count: c.duration }) : '', close ? tStr('daily.han_nop', { date: dt(close) }) : tStr('daily.khong_han_dong')].filter(Boolean).join(' · ');
  return html`<li><div class="grow"><a href="#/vao-thi/${c.code}"><b lang="vi" data-user-content>${c.title}</b></a><span class="sub">${meta}</span><span class="sub">${t(GROUP_KEY[c.group] || 'teacher.nhom_chua_lam')}${left > 0 ? html` · ${t('teacher.con_luot', { count: left })}` : ''}</span></div>${btn}</li>`;
};
const assignedCard = list => !list?.length ? '' : html`<section class="card span-l" data-testid="assigned"><div class="row sp"><h2>${t('daily.bai_duoc_giao', { count: list.length })}</h2>${list.length > 8 ? html`<a href="#/ky-thi">${t('daily.see_all')}</a>` : ''}</div><ul class="list">${list.slice(0, 8).map(assignedRow)}</ul></section>`;

/* (e) Chuỗi học tập — thẻ cá heo dùng chung (mục 2): số ngày, cá heo 7 mức,
   vòng tiến độ theo nhịp, 7 ô tuần, một nút chính tới việc nên làm. Số lấy
   từ action `streak`, giống hệt mọi trang khác. */
const streakBlock = s => {
  if (!s) return html`<section class="card span-r"><h2>${t('streak.streak_title')}</h2><p class="mut">${t('daily.streak_load_fail')}</p></section>`;
  if (s.hidden) return html`<section class="card span-r"><div class="row sp"><span class="mut">${t('daily.streak_hidden')}</span><button class="btn min" data-a="showStreak">${t('daily.show_again')}</button></div></section>`;
  return raw(streakCardHtml(s, 'span-r'));
};

/* (e2) Nhiệm vụ mỗi ngày (mục 3): thẻ riêng dưới thẻ chuỗi, cùng cột phải.
 * Chỉ hiện ở trang Hôm nay — đang làm bài thi (#/lam-bai) là trang khác nên
 * không bao giờ hiện trong phòng thi. Số liệu từ action `dailyTasks`. */
const tasksBlock = tk => raw(tasksCardHtml(tk));

/* (g) Chủ đề nên luyện — ẩn khi chưa đủ dữ liệu. */
const weakCard = topics => !topics?.length ? '' : html`<section class="card span-l"><h2>${t('daily.weak_topics')}</h2><ul class="list today-daily">${topics.map(tp => html`<li><div class="grow"><b lang="vi" data-user-content>${tp.name}</b><span class="sub">${t('daily.weak_meta', { subject: esc(tp.subject), grade: tp.grade, correct: tp.correct, total: tp.total, pct: Math.round(tp.correct / tp.total * 100) })}</span><div class="prog"><i style="width:${Math.round(tp.correct / tp.total * 100)}%"></i></div></div><button class="btn min pri" data-a="practice" data-req="${tp.req_id}">${t('daily.practice_10')}</button></li>`)}</ul></section>`;

/* (h) Tiếp tục học. */
const contCard = c => !c ? html`<section class="card span-l"><h2>${t('daily.continue_learning')}</h2><p class="mut">${t('daily.nothing_in_progress')}</p><a class="btn" href="#/luyen-de">${t('daily.practice_papers')}</a></section>`
  : html`<section class="card span-l"><h2>${t('daily.continue_learning')}</h2><div class="row sp"><div class="grow"><b lang="vi" data-user-content>${c.title}</b><span class="sub" lang="vi" data-user-content>${c.sub}</span>${c.progress !== null && c.progress !== undefined ? html`<div class="prog"><i style="width:${Math.round(c.progress * 100)}%"></i></div>` : ''}</div><a class="btn pri" href="${c.href}">${t('daily.continue_btn')}</a></div></section>`;

/* (i) Top 5 của lớp hôm nay + hạng của em + thẻ dẫn tới bảng Chăm học. */
const top5Card = d => {
  if (!d) return html`<section class="card span-r"><h2>${t('daily.top5_title')}</h2><p class="mut">${t('daily.no_class_yet')} <a href="#/lop-hoc">${t('daily.enter_class_code')}</a> ${t('daily.class_board_hint')}</p></section>`;
  const any = d.top.some(r => r.points > 0);
  return html`<section class="card span-r"><div class="row sp"><h2>${t('daily.top5_title')}</h2><a href="#/bang-vang?tab=cham-hoc">${t('daily.leaderboard')}</a></div><p class="mut sm">${t('daily.class_total', { name: esc(d.class_name), total: d.total, count: d.total })}</p>${any ? html`<ol class="rank-mini">${d.top.map(r => html`<li><span class="rank-n">${r.rank}</span><span class="grow"><span lang="vi" data-user-content>${r.name}</span></span><b>${t('golden.school_total_points', { points: num(r.points) })}</b></li>`)}</ol>${d.selfRank !== null ? html`<p class="mut mt">${t('daily.my_rank_label')} <b>${d.selfRank}</b> · ${t('golden.school_total_points', { points: num(d.selfPoints) })}</p>` : ''}` : html`<p class="mut">${t('daily.no_top_yet')}</p>`}<a class="btn" href="#/bang-vang?tab=cham-hoc">${t('daily.view_leaderboard')}</a></section>`;
};

/* Học tập hợp tác: lối vào dự án nhóm + hỏi đáp từng lớp. */
const collabCard = classes => html`<section class="card span-l"><div class="row sp"><h2>${t('teacher.du_an_hoi_dap')}</h2><a href="#/du-an">${t('collab.tat_ca_du_an')}</a></div><p class="mut sm">${t('collab.du_an_sub')}</p><div class="row" style="flex-wrap:wrap"><a class="btn" href="#/du-an">${t('collab.mo_du_an_nhom')}</a>${(classes || []).filter(c => c.id).map(c => html`<a class="btn min" href="#/hoi-dap/${c.id}">${tStr('collab.hoi_dap_title', { name: c.name })}</a>`)}</div></section>`;

/* Thẻ dự án của em (mục 2, 28/12): tối đa 3 dự án, xếp theo hạn gần nhất
 * (máy chủ đã xếp + cắt). Không có dự án nào thì ẩn hẳn khu vực này.
 * Mỗi thẻ: tên dự án, tên nhóm của em + lớp, việc của em (số việc chưa
 * xong + tên tối đa 2 việc), hạn gần nhất, nút "Mở dự án" tới #/du-an/<id>.
 * Thẻ "Dự án & Hỏi đáp" chung giữ nguyên bên dưới (nút "Hỏi đáp · Lớp"). */
const taskLine = p => {
  if (!p.tasks) return t('collab.chua_duoc_giao_viec');
  if (p.tasks.count > 0) return t('collab.viec_chua_xong', { count: p.tasks.count, tasks: esc(p.tasks.titles.join(', ') + (p.tasks.count > 2 ? ' …' : '')) });
  if (p.tasks.total > 0) return t('collab.viec_da_xong_het');
  return t('collab.chua_duoc_giao_viec');
};
const projectCards = ps => !ps?.length ? '' : html`<section class="card span-l" data-testid="my-projects"><div class="row sp"><h2>${t('collab.du_an_cua_em')}</h2><a href="#/du-an">${t('daily.see_all')}</a></div><ul class="list">${ps.map(p => html`<li><div class="grow"><a href="#/du-an/${p.id}"><b lang="vi" data-user-content>${p.title}</b></a><span class="sub"><span lang="vi" data-user-content>${p.group_name}</span> · <span lang="vi" data-user-content>${p.class_name}</span></span><span class="sub">${taskLine(p)}</span><span class="sub">${p.due ? t('collab.han_gan_nhat', { date: day(p.due) }) : t('collab.chua_co_han')}</span></div><a class="btn min pri" href="#/du-an/${p.id}">${t('collab.mo_du_an')}</a></li>`)}</ul></section>`;

export async function today(m, _a, qs) {
  const [d, s, tk, bn, codeLabs] = await Promise.all([
    api('todayData').catch(() => null),
    api('streak').catch(() => null),
    api('dailyTasks').catch(() => null),
    api('homeBanner').catch(() => null),
    api('codeLabMyList').catch(() => []),
  ]);
  if (!d) {
    put(m, html`${todayStyledTitle(tStr('daily.load_fail'))}${empty(tStr('daily.load_fail_short'), tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`);
    return { retry: () => reload() };
  }
  const first = greetDisplayName(st.me?.name);
  const hour = new Date(Date.now() + 7 * 36e5).getUTCHours();
  const greet = hour < 11 ? tStr('daily.greet_morning') : hour < 13 ? tStr('daily.greet_noon') : hour < 18 ? tStr('daily.greet_afternoon') : tStr('daily.greet_evening');
  const examLine = d.exam ? (d.exam.daysLeft === 0 ? tStr('daily.today_is_exam') : tStr('daily.days_to_exam', { days: d.exam.daysLeft, suffix: d.exam.official ? '' : tStr('daily.tentative_paren') })) : '';
  const subLine = `${greet}${first ? ', ' + first : ''} · ${wdStr(d)}, ${fmtDate(d.day)}${examLine ? ' · ' + examLine : ''}`;

  let stopFx = null;
  const render = () => {
    stopFx?.();
    const tab = hub.H.tab;
    const body = tab === 'tin-tuc' ? html`${todayStyledTitle(subLine)}${todayTabsBar(tab, hub.H.sum)}${renderNewsTab(hub.H)}`
      : tab === 'su-kien' ? html`${todayStyledTitle(subLine)}${todayTabsBar(tab, hub.H.sum)}${renderEventsTab(hub.H)}`
      : html`
      ${renderStudentUpcomingHero(hub.H.sum?.upcomingExams)}
      ${renderStudentHero(d, s, hub.H.sum)}
      ${todayTabsBar(tab, hub.H.sum)}
      ${renderRealMarquee(d, hub.H.sum)}
      ${renderAssignedVibrant(d.assigned)}
      ${codeLabs?.length ? html`<section class="card mt mb"><div class="row sp mb"><h2 style="margin:0">Bài thực hành Phòng code (${codeLabs.length})</h2><a class="btn min" href="/code/">Mở Phòng code →</a></div><ul class="list">${codeLabs.slice(0, 6).map(cl => html`<li><div class="grow"><a href="/code/?lab=${encodeURIComponent(cl.id)}"><b>${cl.title}</b></a><span class="sub">${cl.question_count} câu · ${(cl.langs || []).map(x => x.toUpperCase()).join(', ')}${cl.close_at ? ' · Hạn ' + dt(cl.close_at) : ''}</span></div><a class="btn min pri" href="/code/?lab=${encodeURIComponent(cl.id)}">${cl.latest_status === 'submitted' ? 'Xem lại' : 'Làm bài'}</a></li>`)}</ul></section>` : ''}
      ${renderExploreGrid()}
      ${renderNewsEventsShowcase(hub.H.news, hub.H.events)}
      ${(hub.H.peaches || []).some(p => p.state === 'open') ? renderPeachShowcaseCard(hub.H.peaches) : ''}
      ${(hub.H.minigames || []).length ? renderMinigamesShowcase(hub.H.minigames) : ''}
      ${renderClassPodium(d)}
      ${renderHonorStrip(hub.H.news)}
      ${homeBannerHtml(bn)}
      <div class="today-grid mt">
        ${checkCard(d.checklist)}
        ${streakBlock(s)}
        ${tasksBlock(tk)}
        ${weakCard(d.weakTopics)}
        ${contCard(d.continueLearning)}
        ${projectCards(d.myProjects)}
        ${collabCard(d.classes)}
      </div>`;
    put(m, html`<div class="hn-canvas">${body}</div>`);
    if (tab === 'viec') {
      bindStudentUpcomingHero(m, hub.H.sum?.upcomingExams);
      stopFx = activateTodayEffects(m);
    }
  };

  const hub = createHubController(render);
  const initTab = qs?.get('tab');
  if (initTab === 'tin-tuc' || initTab === 'su-kien') hub.H.tab = initTab;
  await Promise.all([hub.loadSummary(), hub.loadNews(), hub.loadEvents()]);
  render();

  return {
    ...hub.handlers,
    expandUpcoming: b => {
      const ex = b.closest('.homnay-upcoming-exams')?.querySelector('.up-ex-extra');
      if (ex) { ex.hidden = false; b.remove(); }
    },
    scrollTo: (b, e) => {
      e?.preventDefault();
      document.getElementById(b.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    stop: () => { stopFx?.(); },
    toggleCalm: () => { toggleCalmMode(); render(); },
    dismissBanner: () => { try { localStorage.setItem(BANNER_HIDE_KEY, '1'); } catch { } render(); },
    retry: () => reload(),
    hideStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: true }); st.me.prefs.hideStreak = true; reload(); },
    showStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: false }); st.me.prefs.hideStreak = false; reload(); },
    /* --- Chuỗi học tập (mục 2): đổi nhịp Nhẹ 1 / Vừa 2 / Bứt phá 3. --- */
    stkPace: async b => { await api('setPrefs', { streakPace: +b.dataset.pace }); st.me.prefs.streakPace = +b.dataset.pace; reload(); },
    practice: async b => { const r = await api('practiceReq', { req_id: b.dataset.req }); GO('#/lam-bai/' + r.id); },
    /* --- Chuỗi học tập (mục 3): đổi 1 nhiệm vụ (1 lần/ngày) + mở bộ luyện
       của chủ đề yếu (bộ đề tạo khi bấm, không tạo sẵn). --- */
    taskSwap: async b => { await api('taskSwap', { slot: +b.dataset.slot }); reload(); },
    taskPractice: async b => { const r = await api('practiceReq', { req_id: b.dataset.req }); GO('#/lam-bai/' + r.id); },
  };
}

/* Bảng Chăm học (phần 4, nay là tab trong #/bang-vang — golden.js gọi
 * rankSection(el) khi tab=cham-hoc; không còn trang riêng, không vẽ head():
 * chỉ còn bảng Chăm học (Bỏ "Đề hôm nay" 28/12 —
 * tab "Làm đề" đã gỡ; máy chủ vẫn tính bảng cũ cho dữ liệu cũ nhưng giao
 * diện không gọi nữa), kỳ Hôm nay | Tuần
 * này | Tháng này | Học kỳ, phạm vi Lớp | Khối | Toàn trường. Bục cho 3
 * hạng đầu (dưới 3 em thì danh sách), từ hạng 4 là danh sách có ảnh đại
 * diện, tên, số ngày đã làm, điểm, tăng/giảm hạng. Cột phải "Vị trí của
 * em": hạng, điểm, còn bao nhiêu điểm (hoặc ngày) để lên một hạng.
 * Không hiện người đứng cuối duy nhất; danh sách chỉ 20 hạng đầu + hạng
 * của em kèm 2 bạn liền trên. Trong lớp hiện họ tên, ngoài lớp hiện biệt
 * danh hoặc "Học sinh lớp N". Học sinh tắt được hiển thị tên mình.
 * Quản trị xem như giáo viên (chọn lớp, chỉ xem, không vào bảng). */
export async function rankSection(el) {
  const teacher = st.me.role !== 'student'; // Quản trị xem như giáo viên.
  let board = 'golden', period = 'week', scope = 'class', classId = '';
  let d = null, err = '';
  const load = async () => {
    try { d = await api('rankData', { board, period, scope, class_id: classId || undefined }); if (d?.classId) classId = d.classId; err = ''; }
    catch (e) { d = null; err = e.message || tStr('daily.rank_load_fail'); }
  };
  const moveHtml = mv => mv === 'new' ? html`<span class="rank-mv new" title="${tStr('daily.moved_new_title')}">${t('daily.new_on_board')}</span>`
    : mv > 0 ? html`<span class="rank-mv up" title="${tStr('daily.moved_up_title')}">▲ ${mv}</span>`
    : mv < 0 ? html`<span class="rank-mv down" title="${tStr('daily.moved_down_title')}">▼ ${-mv}</span>`
    : html`<span class="rank-mv" title="${tStr('daily.moved_same_title')}">–</span>`;
  const rowHtml = r => html`<li><span class="rank-n">${r.rank}</span><span class="rank-av">${avatarSvg(r.avatar)}</span><span class="grow"><b><span lang="vi" data-user-content>${r.name}</span>${r.self ? tStr('student.me_suffix') : ''}</b><span class="sub">${t('daily.days_studied', { days: r.days })} · ${r.inClass ? tStr('daily.same_class') : tStr('daily.other_class')}</span></span>${moveHtml(r.move)}<b>${t('golden.school_total_points', { points: r.points })}</b></li>`;
  const render = () => {
    if (err) return put(el, html`${empty(tStr('daily.load_fail_short'), err, html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`);
    if (!d) return put(el, html`<div class="card"><p class="mut">${t('daily.loading_board')}</p></div>`);
    const scopeSeg = teacher
      ? (d.classes?.length > 1 ? html`<label class="f" style="min-width:180px"><span>${t('app.lop')}</span><select data-change="classSel" aria-label="${tStr('daily.choose_class_aria')}">${opts(d.classes.map(c => [c.id, c.name]), classId)}</select></label>` : '')
      : seg([['class', tStr('daily.my_class')], ['grade', tStr('daily.grade_label')], ['school', tStr('daily.whole_school')]], scope, 'scope');
    const podium = d.podium.length === 3 ? html`<div class="rank-podium" role="list" aria-label="${tStr('daily.top3_aria')}">${[d.podium[1], d.podium[0], d.podium[2]].map((r, i) => html`<div class="rank-pod ${i === 1 ? 'first' : ''}" role="listitem"><span class="rank-pod-n">${r.rank}</span><span class="rank-av big">${avatarSvg(r.avatar)}</span><b lang="vi" data-user-content>${r.name}</b><span class="sub">${t('daily.podium_meta', { points: r.points, days: r.days, count: r.days })}</span>${moveHtml(r.move)}</div>`)}</div>` : '';
    const list = d.list.length ? html`<ul class="list rank-list">${d.list.map(rowHtml)}</ul>` : '';
    const above = d.above.length ? html`<div class="card"><h2>${t('daily.two_above')}</h2><ul class="list rank-list">${d.above.map(rowHtml)}</ul></div>` : '';
    const meCard = teacher ? html`<div class="card"><h2>${d.className ? t('daily.scope_class', { name: esc(d.className) }) : t('daily.rank_board')}</h2><p class="mut">${t('daily.students_with_points', { total: d.total })}</p><p class="mut sm">${t('daily.teachers_not_ranked')}</p></div>`
      : d.me?.rank ? html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="streak-num"><b>${d.me.rank}</b><span>${t('daily.me_meta', { points: d.me.points, days: d.me.days })}</span></p><p class="mut">${d.me.move === 'new' ? tStr('daily.new_on_board_period') : d.me.move > 0 ? tStr('daily.move_up', { n: d.me.move }) : d.me.move < 0 ? tStr('daily.move_down', { n: -d.me.move }) : tStr('daily.same_rank')}</p><p class="mut">${d.me.toNext !== null ? tStr('daily.points_to_next', { n: d.me.toNext }) : d.me.toNextDays !== null ? tStr('daily.tied_above', { n: d.me.toNextDays }) : tStr('daily.leading_board')}</p>${d.me.visible ? '' : html`<p class="note">${t('daily.hidden_name_note')}</p>`}<div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn pri" data-a="practice">${t('nav.practice')}</button><button class="btn" data-a="optOut" data-hidden="${d.optOut ? '0' : '1'}">${d.optOut ? tStr('daily.show_name_on') : tStr('daily.show_name_off')}</button></div></div>`
      : html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="mut">${t('daily.no_result_yet')}</p><div class="row"><button class="btn pri" data-a="practice">${t('nav.practice')}</button></div></div>`;
    const explain = tStr('daily.explain_golden');
    put(el, html`<div class="today-grid">
        <div class="span-l">
          <div class="card"><div class="row sp" style="flex-wrap:wrap;gap:8px"><h2>${d.scope === 'class' ? t('daily.scope_class', { name: esc(d.className || tStr('daily.mine')) }) : d.scope === 'grade' ? t('daily.grade_n', { grade: d.grade }) : t('daily.whole_school')}</h2><div class="row" style="flex-wrap:wrap;gap:8px">${scopeSeg}${seg([['day', tStr('daily.today')], ['week', tStr('daily.this_week')], ['month', tStr('daily.this_month')], ['semester', tStr('daily.semester')]], period, 'period')}</div></div>
          ${d.notice ? html`<p class="note" lang="vi" data-user-content>${d.notice}</p>` : ''}
          ${podium}${list}
          ${!d.podium.length && !d.list.length && !d.notice ? html`<p class="mut">${t('daily.no_board')}</p>` : ''}
          </div>
          ${above}
        </div>
        <div class="span-r">${meCard}
          <div class="card"><h2>${t('daily.scoring_title')}</h2><p class="mut sm">${explain}</p><p class="mut sm">${t('daily.scoring_note')}</p></div>
        </div>
      </div>`);
  };
  await load(); render();
  return {
    period: async b => { period = b.dataset.k; await load(); render(); },
    scope: async b => { scope = b.dataset.k; classId = ''; await load(); render(); },
    classSel: async el => { classId = el.value; await load(); render(); },
    optOut: async b => { const hidden = b.dataset.hidden === '1'; await api('rankOptOut', { hidden }); toast(hidden ? tStr('daily.name_hidden_toast') : tStr('daily.name_shown_toast')); await load(); render(); },
    practice: () => GO('#/luyen-de'),
    retry: async () => { await load(); render(); },
  };
}

/* ================= Trang Hôm nay — giáo viên (phần 5) ================= */
const fmtD = d => d ? fmtDate(d) : '';

export async function teacherToday(m, _a, qs) {
  let d, bn = null, err = null, edDate = '', edOfficial = false;
  const load = async () => {
    try {
      [d, bn] = await Promise.all([api('teacherToday'), api('homeBanner').catch(() => null)]);
      edDate = d.exam?.date || ''; edOfficial = !!d.exam?.official; err = null;
    } catch (e) { err = e; }
  };
  let stopFx = null;
  const render = () => {
    stopFx?.();
    if (!d) { put(m, html`${todayStyledTitle(tStr('daily.load_fail'))}${empty(tStr('daily.load_fail_short'), err?.message || tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`); return; }
    const tab = hub.H.tab;
    const subLine = `${wdStr(d)} · ${fmtDate(d.day)}${d.isAdmin ? tStr('daily.admin_suffix') : ''}`;
    const expiring = [...d.expiringToday.contests.map(c => ({ ...c, kind: tStr('daily.kind_exam'), href: '#/ky-thi/' + c.id, at: c.close_at })), ...d.expiringToday.essays.map(e => ({ ...e, kind: tStr('daily.kind_essay'), href: '#/tu-luan/' + e.id, at: e.due }))];
    const body = tab === 'tin-tuc' ? html`${todayStyledTitle(subLine)}${todayTabsBar(tab, hub.H.sum)}${renderNewsTab(hub.H)}`
      : tab === 'su-kien' ? html`${todayStyledTitle(subLine)}${todayTabsBar(tab, hub.H.sum)}${renderEventsTab(hub.H)}`
      : html`
    ${renderTeacherHero(d, subLine)}
    ${todayTabsBar(tab, hub.H.sum)}
    ${(hub.H.peaches || []).some(p => p.state === 'open') ? renderPeachShowcaseCard(hub.H.peaches) : ''}
    ${(hub.H.minigames || []).length ? renderMinigamesShowcase(hub.H.minigames) : ''}
    ${homeBannerHtml(bn)}
    <div class="today-grid"><div class="span-l">
      ${renderUpcomingExamsCard(hub.H.sum, true)}
      <div class="card"><div class="row sp"><h2>${t('daily.open_contests')}</h2><a href="#/ky-thi">${t('daily.see_all')}</a></div>
        ${d.openContests.length ? html`<ul class="list">${d.openContests.slice(0, 6).map(c => html`<li><div class="grow"><a href="#/ky-thi/${c.id}" lang="vi" data-user-content>${c.title}</a><span class="sub">${c.class_name ? html`<span lang="vi" data-user-content>${c.class_name}</span>` : ''}${c.code ? t('daily.code_suffix', { code: c.code }) : ''}</span></div><span class="mut sm">${t('daily.submitted_count', { done: c.done, total: c.members })}${c.doing ? t('daily.doing_count', { doing: c.doing }) : ''}</span></li>`)}</ul>` : empty(tStr('daily.no_exams_open'), tStr('daily.no_exams_hint'), html`<a class="btn pri" href="#/ky-thi/moi">${t('daily.assign_btn')}</a>`)}
      </div>
      ${renderTodayHighlights(hub.H.sum)}
      <div class="card"><h2>${t('daily.expiring_title')}</h2>
        ${expiring.length ? html`<ul class="list">${expiring.map(x => html`<li><div class="grow"><a href="${x.href}" lang="vi" data-user-content>${x.title}</a><span class="sub">${x.kind}${x.class_name ? html` · <span lang="vi" data-user-content>${x.class_name}</span>` : ''}</span></div><span class="mut sm">${dt(x.at)}</span></li>`)}</ul>` : html`<p class="mut">${t('daily.no_expiring')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('daily.essays_pending_title')}</h2><a href="#/tu-luan">${t('daily.see_all')}</a></div>
        ${d.essaysPending.length ? html`<ul class="list">${d.essaysPending.map(e => html`<li><div class="grow"><a href="#/tu-luan/${e.id}" lang="vi" data-user-content>${e.title}</a><span class="sub">${t('daily.essay_subs', { class: esc(e.class_name), subs: e.subs })}</span></div><b>${t('daily.pending_essays', { pending: e.pending })}${e.review ? t('daily.review_suffix', { count: e.review }) : ''}</b></li>`)}</ul>` : html`<p class="mut">${t('daily.no_pending_essays')}</p>`}
      </div>
      <div class="card" id="pendingCard"><h2>${t('daily.pending_students_title')}</h2>
        ${d.pending.length || d.pendingUsers ? html`${d.pending.length ? html`<ul class="list">${d.pending.map(p => html`<li><div class="grow"><b lang="vi" data-user-content>${p.name}</b><span class="sub">${t('daily.join_class', { class: esc(p.class_name) })}</span></div><a class="btn min" href="#/lop-hoc/${p.class_id}?tab=hs">${t('daily.approve_btn')}</a></li>`)}</ul>` : ''}${d.pendingUsers ? html`<p class="note warn"><a href="#/nguoi-dung?tab=pending">${t('daily.pending_accounts', { n: d.pendingUsers, count: d.pendingUsers })}</a></p>` : ''}` : html`<p class="mut">${t('daily.no_pending_students')}</p>`}
      </div>
    </div><div class="span-r">
      <div class="card" id="absentCard"><h2>Vắng học gần đây (${(d.absent || []).length})</h2>
        ${d.absent.length ? html`<ul class="list">${d.absent.slice(0, 10).map(a => html`<li><div class="grow"><a href="#/lop-hoc/${a.class_id}?tab=hocsinh" lang="vi" data-user-content><b>${a.name}</b></a><span class="sub"><span lang="vi" data-user-content>${a.class_name}</span>${a.last ? t('daily.last_studied', { date: fmtD(a.last) }) : ''}</span></div><b>${t('daily.absent_days', { days: a.days })}</b></li>`)}</ul>${d.absent.length > 10 ? html`<p class="mut sm">${t('daily.more_absent', { n: d.absent.length - 10 })}</p>` : ''}` : html`<p class="mut">${t('daily.no_absent')}</p>`}
      </div>
      ${(d.neverLoggedIn || []).length ? html`<div class="card"><h2>Chưa từng đăng nhập (${d.neverLoggedIn.length})</h2>
        <ul class="list">${d.neverLoggedIn.slice(0, 10).map(a => html`<li><div class="grow"><a href="${a.class_id ? `#/lop-hoc/${a.class_id}?tab=hocsinh` : '#/nguoi-dung?tab=students&never_logged=1'}" lang="vi" data-user-content><b>${a.name}</b></a><span class="sub" lang="vi" data-user-content>${a.class_name}</span></div><span class="tag">Chưa vào web</span></li>`)}</ul>
        ${d.neverLoggedIn.length > 10 ? html`<p class="mut sm">Còn ${d.neverLoggedIn.length - 10} em chưa từng đăng nhập — <a href="#/nguoi-dung?tab=students&never_logged=1">xem toàn bộ ở trang Người dùng →</a></p>` : ''}
      </div>` : ''}
      ${d.isAdmin ? html`<div class="card"><h2>${t('daily.exam_date_title')}</h2><p class="mut">${t('daily.exam_date_label')} ${d.exam.date ? fmtD(d.exam.date) + (d.exam.official ? tStr('daily.official_paren') : tStr('daily.tentative_paren')) : tStr('daily.not_entered')}.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>${t('daily.exam_date_field')}</span><input type="date" data-change="examDateCh" value="${edDate}"></label>
        <label class="f"><span>&nbsp;</span><span class="row"><input type="checkbox" data-change="examOfficialCh" ${edOfficial ? 'checked' : ''}> ${t('daily.exam_date_official_cb')}</span></label>
        <button class="btn pri" data-a="saveExamDate">${t('daily.save_exam_date')}</button>
      </div>
      <p class="mut sm">${t('daily.exam_date_hint')}</p></div>` : ''}
    </div></div>`;
    put(m, html`<div class="hn-canvas">${body}</div>`);
    if (tab === 'viec') {
      bindStudentUpcomingHero(m, hub.H.sum?.upcomingExams);
      stopFx = activateTodayEffects(m);
    }
  };
  const hub = createHubController(render);
  const initTab = qs?.get('tab');
  if (initTab === 'tin-tuc' || initTab === 'su-kien') hub.H.tab = initTab;
  await Promise.all([load(), hub.loadSummary(), hub.loadPeaches()]);
  if (hub.H.tab === 'tin-tuc') await hub.loadNews();
  if (hub.H.tab === 'su-kien') await hub.loadEvents();
  render();
  return {
    ...hub.handlers,
    expandUpcoming: b => {
      const ex = b.closest('.homnay-upcoming-exams')?.querySelector('.up-ex-extra');
      if (ex) { ex.hidden = false; b.remove(); }
    },
    scrollTo: (b, e) => {
      e?.preventDefault();
      document.getElementById(b.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    stop: () => { stopFx?.(); },
    toggleCalm: () => { toggleCalmMode(); render(); },
    dismissBanner: () => { try { localStorage.setItem(BANNER_HIDE_KEY, '1'); } catch { } render(); },
    retry: async () => { await load(); await hub.loadSummary(); render(); },
    editBanner: () => openBannerEditor(bn, saved => { bn = saved; render(); }),
    examDateCh: el => { edDate = el.value; },
    examOfficialCh: el => { edOfficial = el.checked; },
    saveExamDate: async () => { if (!edDate) { toast(tStr('daily.pick_exam_date'), true); return; } await api('setExamDate', { date: edDate, official: edOfficial }); toast(tStr('daily.saved_exam_date')); d.exam = { date: edDate, official: edOfficial }; render(); },
  };
}
