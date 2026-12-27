// Trang "Hôm nay" + "Xếp hạng" (phần 3: trang Hôm nay của học sinh;
// phần 4: trang Xếp hạng — chỉ còn bảng Chăm học (Bỏ "Đề hôm nay" 28/12);
// phần 5: trang Hôm nay của giáo viên, gồm sửa ngày thi THPT ngay trên trang).
// Wiring (xem .preview/hom-nay/WIRING.md): app.js import * as D from
// './daily.js'; route /hom-nay -> D.today (học sinh) / D.teacherToday
// (giáo viên, quản trị); /xep-hang -> D.rank. Địa chỉ cũ /de-hom-nay
// chuyển về /hom-nay trong app.js (go()). Số chuỗi lấy
// từ action `streak` riêng (một nguồn tính duy nhất: server/streak.mjs)
// để giống hệt số ở mọi trang khác.
import { $, api, html, put, raw, st, ic, toast, head, empty, num, reload, seg, opts, dt, esc } from './core.js';
import { t, tStr, fmtDate, getLang } from './i18n.js';
import { avatarSvg } from './golden.js'; // --- Trang Xếp hạng (phần 4): ảnh đại diện mẫu ---
const GO = h => location.hash = h;
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WK = { studied: ['✓', 'st-studied', 'Đã học'], rest: ['N', 'st-rest', 'Ngày nghỉ tự động'], break: ['L', 'st-break', 'Nghỉ lễ'], missed: ['✕', 'st-missed', 'Bỏ lỡ'], today: ['•', 'st-today', 'Hôm nay'], future: ['·', 'st-future', 'Chưa tới'] };
const MILESTONES = [3, 7, 14, 30, 60, 100];
/* Thứ trong tuần: giữ chuỗi máy chủ ở chế độ VI (khớp đúng), chỉ tính lại ở chế độ EN. */
const wdStr = d => getLang() === 'en' ? new Date(d.day + 'T00:00:00+07:00').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }) : d.weekday;

/* (b) Việc nên làm bây giờ — đúng một việc, một nút. */
const nextCard = n => {
  if (!n) return '';
  const btn = html`<a class="btn pri big" href="${n.href}">${n.kind === 'done' ? (n.noClass ? tStr('daily.enter_class_code') : tStr('daily.practice_papers')) : html`<span lang="vi" data-user-content>${n.label}</span>`}</a>`;
  return html`<section class="card today-next span-l"><p class="today-kicker">${t('daily.next_action')}</p><h2 lang="vi" data-user-content>${n.title}</h2><p class="mut" lang="vi" data-user-content>${n.sub || ''}</p><div class="row">${btn}</div></section>`;
};

/* (d) Việc hôm nay — tự đánh dấu xong. */
const checkCard = c => html`<section class="card span-l"><h2>${t('daily.today_tasks')}</h2><ul class="check-list">${c.map(x => html`<li class="${x.done ? 'done' : ''}"><span class="check-ic" aria-hidden="true">${x.done ? '✓' : '○'}</span><span class="grow" lang="vi" data-user-content>${x.label}<small class="mut">${x.hint}</small></span></li>`)}</ul></section>`;

/* (e) Chuỗi học tập — số lấy từ action `streak`, giống hệt mọi trang khác. */
const streakBlock = s => {
  if (!s) return html`<section class="card span-r"><h2>${t('streak.streak_title')}</h2><p class="mut">${t('daily.streak_load_fail')}</p></section>`;
  if (s.hidden) return html`<section class="card span-r"><div class="row sp"><span class="mut">${t('daily.streak_hidden')}</span><button class="btn min" data-a="showStreak">${t('daily.show_again')}</button></div></section>`;
  const next = MILESTONES.find(x => x > s.longest);
  return html`<section class="card span-r"><div class="row sp"><h2>Chuỗi học tập</h2><button class="ic" data-a="hideStreak" aria-label="Ẩn thẻ chuỗi học tập">${ic('x')}</button></div>${s.newBadges.length ? html`<div class="note ok streak-new" role="status"><b>Chúc mừng!</b> Bạn vừa đạt huy hiệu: ${s.newBadges.map(b => b.label).join(', ')}.</div>` : ''}<div class="streak-num"><img src="/logo.png" alt="" width="42" height="42"><div><b>${s.current}</b><span>ngày liên tiếp</span></div></div><p class="mut sm">Kỷ lục: ${s.longest} ngày · Tổng ${s.total} ngày học</p><div class="wk" role="img" aria-label="${s.week.map((c, i) => `${WD[i]} ${c.day.slice(8)}/${c.day.slice(5, 7)}: ${WK[c.status][2]}`).join(', ')}">${s.week.map((c, i) => html`<div class="wkc ${WK[c.status][1]}" title="${c.day.split('-').reverse().join('/')}: ${WK[c.status][2]}"><b>${WD[i]}</b><span>${WK[c.status][0]}</span></div>`)}</div><p class="mut mt">${next ? `Mốc tiếp theo: ${next} ngày (còn ${next - s.longest} ngày nữa).` : 'Bạn đã đạt mốc cao nhất: 100 ngày.'}</p>${s.studied ? html`<p class="mut">Hôm nay bạn đã giữ chuỗi.</p>` : s.state === 'broken' ? html`<p class="mut">${s.brokenMsg}</p>${s.next ? html`<a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : ''}` : s.state === 'none' ? html`<p class="mut">Học một việc nhỏ hôm nay để bắt đầu chuỗi nhé.</p>${s.next ? html`<a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : ''}` : s.next ? html`<p class="mut">Để giữ chuỗi hôm nay:</p><a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : html`<p class="mut">Hôm nay chưa học. Chuỗi vẫn còn đến hết ngày.</p>`}${s.badges.length ? html`<div class="badge-row" aria-label="Huy hiệu đã đạt">${s.badges.map(b => html`<span class="badge" style="--ring:${b.ring}" title="${b.desc}"><img src="/logo.png" alt=""><b>${b.label}</b></span>`)}</div>` : ''}</section>`;
};

/* (g) Chủ đề nên luyện — ẩn khi chưa đủ dữ liệu. */
const weakCard = topics => !topics?.length ? '' : html`<section class="card span-l"><h2>${t('daily.weak_topics')}</h2><ul class="list today-daily">${topics.map(tp => html`<li><div class="grow"><b lang="vi" data-user-content>${tp.name}</b><span class="sub">${t('daily.weak_meta', { subject: esc(tp.subject), grade: tp.grade, correct: tp.correct, total: tp.total, pct: Math.round(tp.correct / tp.total * 100) })}</span><div class="prog"><i style="width:${Math.round(tp.correct / tp.total * 100)}%"></i></div></div><button class="btn min pri" data-a="practice" data-req="${tp.req_id}">${t('daily.practice_10')}</button></li>`)}</ul></section>`;

/* (h) Tiếp tục học. */
const contCard = c => !c ? html`<section class="card span-l"><h2>${t('daily.continue_learning')}</h2><p class="mut">${t('daily.nothing_in_progress')}</p><a class="btn" href="#/luyen-de">${t('daily.practice_papers')}</a></section>`
  : html`<section class="card span-l"><h2>${t('daily.continue_learning')}</h2><div class="row sp"><div class="grow"><b lang="vi" data-user-content>${c.title}</b><span class="sub" lang="vi" data-user-content>${c.sub}</span>${c.progress !== null && c.progress !== undefined ? html`<div class="prog"><i style="width:${Math.round(c.progress * 100)}%"></i></div>` : ''}</div><a class="btn pri" href="${c.href}">${t('daily.continue_btn')}</a></div></section>`;

/* (i) Top 5 của lớp hôm nay + hạng của em + thẻ Xếp hạng. */
const top5Card = d => {
  if (!d) return html`<section class="card span-r"><h2>${t('daily.top5_title')}</h2><p class="mut">${t('daily.no_class_yet')} <a href="#/lop-hoc">${t('daily.enter_class_code')}</a> ${t('daily.class_board_hint')}</p></section>`;
  const any = d.top.some(r => r.points > 0);
  return html`<section class="card span-r"><div class="row sp"><h2>${t('daily.top5_title')}</h2><a href="#/xep-hang">${t('daily.leaderboard')}</a></div><p class="mut sm">${t('daily.class_total', { name: esc(d.class_name), total: d.total, count: d.total })}</p>${any ? html`<ol class="rank-mini">${d.top.map(r => html`<li><span class="rank-n">${r.rank}</span><span class="grow"><span lang="vi" data-user-content>${r.name}</span></span><b>${t('golden.school_total_points', { points: num(r.points) })}</b></li>`)}</ol>${d.selfRank !== null ? html`<p class="mut mt">${t('daily.my_rank_label')} <b>${d.selfRank}</b> · ${t('golden.school_total_points', { points: num(d.selfPoints) })}</p>` : ''}` : html`<p class="mut">${t('daily.no_top_yet')}</p>`}<a class="btn" href="#/xep-hang">${t('daily.view_leaderboard')}</a></section>`;
};

export async function today(m) {
  const [d, s] = await Promise.all([api('todayData').catch(() => null), api('streak').catch(() => null)]);
  if (!d) {
    put(m, html`${head(tStr('daily.today'), tStr('daily.load_fail'))}${empty(tStr('daily.load_fail_short'), tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`);
    return { retry: () => reload() };
  }
  const first = st.me?.name?.split(' ').at(-1) || '';
  const hour = new Date(Date.now() + 7 * 36e5).getUTCHours();
  const greet = hour < 11 ? tStr('daily.greet_morning') : hour < 13 ? tStr('daily.greet_noon') : hour < 18 ? tStr('daily.greet_afternoon') : tStr('daily.greet_evening');
  const examLine = d.exam ? (d.exam.daysLeft === 0 ? tStr('daily.today_is_exam') : tStr('daily.days_to_exam', { days: d.exam.daysLeft, suffix: d.exam.official ? '' : tStr('daily.tentative_paren') })) : '';
  put(m, html`${head(`${greet}${first ? ', ' + first : ''}`, `${wdStr(d)}, ${fmtDate(d.day)}${examLine ? ' · ' + examLine : ''}`)}
  <div class="today-grid">
    ${nextCard(d.nextAction)}
    ${checkCard(d.checklist)}
    ${streakBlock(s)}
    ${weakCard(d.weakTopics)}
    ${contCard(d.continueLearning)}
    ${top5Card(d.classTop5)}
  </div>`);
  return {
    retry: () => reload(),
    hideStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: true }); st.me.prefs.hideStreak = true; reload(); },
    showStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: false }); st.me.prefs.hideStreak = false; reload(); },
    practice: async b => { const r = await api('practiceReq', { req_id: b.dataset.req }); GO('#/lam-bai/' + r.id); },
  };
}

/* Trang Xếp hạng (phần 4): chỉ còn bảng Chăm học (Bỏ "Đề hôm nay" 28/12 —
 * tab "Làm đề" đã gỡ; máy chủ vẫn tính bảng cũ cho dữ liệu cũ nhưng giao
 * diện không gọi nữa), kỳ Hôm nay | Tuần
 * này | Tháng này | Học kỳ, phạm vi Lớp | Khối | Toàn trường. Bục cho 3
 * hạng đầu (dưới 3 em thì danh sách), từ hạng 4 là danh sách có ảnh đại
 * diện, tên, số ngày đã làm, điểm, tăng/giảm hạng. Cột phải "Vị trí của
 * em": hạng, điểm, còn bao nhiêu điểm (hoặc ngày) để lên một hạng.
 * Không hiện người đứng cuối duy nhất; danh sách chỉ 20 hạng đầu + hạng
 * của em kèm 2 bạn liền trên. Trong lớp hiện họ tên, ngoài lớp hiện biệt
 * danh hoặc "Học sinh lớp N". Học sinh tắt được hiển thị tên mình. */
export async function rank(m) {
  const teacher = st.me.role === 'teacher';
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
    if (err) return put(m, html`${head(tStr('daily.leaderboard'), tStr('daily.rank_load_fail'))}${empty(tStr('daily.load_fail_short'), err, html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`);
    if (!d) return put(m, html`${head(tStr('daily.leaderboard'), '')}<div class="card"><p class="mut">${t('daily.loading_board')}</p></div>`);
    const scopeSeg = teacher
      ? (d.classes?.length > 1 ? html`<label class="f" style="min-width:180px"><span>${t('app.lop')}</span><select data-change="classSel" aria-label="${tStr('daily.choose_class_aria')}">${opts(d.classes.map(c => [c.id, c.name]), classId)}</select></label>` : '')
      : seg([['class', tStr('daily.my_class')], ['grade', tStr('daily.grade_label')], ['school', tStr('daily.whole_school')]], scope, 'scope');
    const podium = d.podium.length === 3 ? html`<div class="rank-podium" role="list" aria-label="${tStr('daily.top3_aria')}">${[d.podium[1], d.podium[0], d.podium[2]].map((r, i) => html`<div class="rank-pod ${i === 1 ? 'first' : ''}" role="listitem"><span class="rank-pod-n">${r.rank}</span><span class="rank-av big">${avatarSvg(r.avatar)}</span><b lang="vi" data-user-content>${r.name}</b><span class="sub">${t('daily.podium_meta', { points: r.points, days: r.days, count: r.days })}</span>${moveHtml(r.move)}</div>`)}</div>` : '';
    const list = d.list.length ? html`<ul class="list rank-list">${d.list.map(rowHtml)}</ul>` : '';
    const above = d.above.length ? html`<div class="card"><h2>${t('daily.two_above')}</h2><ul class="list rank-list">${d.above.map(rowHtml)}</ul></div>` : '';
    const periodLbl = p => tStr({ day: 'daily.today', week: 'daily.this_week', month: 'daily.this_month', semester: 'daily.semester' }[p]) || d.periodLabel || '';
    const meCard = teacher ? html`<div class="card"><h2>${d.className ? t('daily.scope_class', { name: esc(d.className) }) : t('daily.rank_board')}</h2><p class="mut">${t('daily.students_with_points', { total: d.total })}</p><p class="mut sm">${t('daily.teachers_not_ranked')}</p></div>`
      : d.me?.rank ? html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="streak-num"><b>${d.me.rank}</b><span>${t('daily.me_meta', { points: d.me.points, days: d.me.days })}</span></p><p class="mut">${d.me.move === 'new' ? tStr('daily.new_on_board_period') : d.me.move > 0 ? tStr('daily.move_up', { n: d.me.move }) : d.me.move < 0 ? tStr('daily.move_down', { n: -d.me.move }) : tStr('daily.same_rank')}</p><p class="mut">${d.me.toNext !== null ? tStr('daily.points_to_next', { n: d.me.toNext }) : d.me.toNextDays !== null ? tStr('daily.tied_above', { n: d.me.toNextDays }) : tStr('daily.leading_board')}</p>${d.me.visible ? '' : html`<p class="note">${t('daily.hidden_name_note')}</p>`}<div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn pri" data-a="practice">${t('nav.practice')}</button><button class="btn" data-a="optOut" data-hidden="${d.optOut ? '0' : '1'}">${d.optOut ? tStr('daily.show_name_on') : tStr('daily.show_name_off')}</button></div></div>`
      : html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="mut">${t('daily.no_result_yet')}</p><div class="row"><button class="btn pri" data-a="practice">${t('nav.practice')}</button></div></div>`;
    const explain = tStr('daily.explain_golden');
    put(m, html`${head(tStr('daily.leaderboard'), periodLbl(period))}
      <div class="today-grid">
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

export async function teacherToday(m) {
  let d, err = null, edDate = '', edOfficial = false;
  const load = async () => { try { d = await api('teacherToday'); edDate = d.exam?.date || ''; edOfficial = !!d.exam?.official; err = null; } catch (e) { err = e; } };
  const render = () => {
    if (!d) { put(m, html`${head(tStr('daily.today'), tStr('daily.load_fail'))}${empty(tStr('daily.load_fail_short'), err?.message || tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`); return; }
    const expiring = [...d.expiringToday.contests.map(c => ({ ...c, kind: tStr('daily.kind_exam'), href: '#/ky-thi/' + c.id, at: c.close_at })), ...d.expiringToday.essays.map(e => ({ ...e, kind: tStr('daily.kind_essay'), href: '#/tu-luan/' + e.id, at: e.due }))];
    put(m, html`${head(tStr('daily.today'), `${wdStr(d)} · ${fmtDate(d.day)}${d.isAdmin ? tStr('daily.admin_suffix') : ''}`)}
    <div class="today-grid"><div class="span-l">
      <div class="card"><div class="row sp"><h2>${t('daily.open_contests')}</h2><a href="#/ky-thi">${t('daily.see_all')}</a></div>
        ${d.openContests.length ? html`<ul class="list">${d.openContests.slice(0, 6).map(c => html`<li><div class="grow"><a href="#/ky-thi/${c.id}" lang="vi" data-user-content>${c.title}</a><span class="sub">${c.class_name ? html`<span lang="vi" data-user-content>${c.class_name}</span>` : ''}${c.code ? t('daily.code_suffix', { code: c.code }) : ''}</span></div><span class="mut sm">${t('daily.submitted_count', { done: c.done, total: c.members })}${c.doing ? t('daily.doing_count', { doing: c.doing }) : ''}</span></li>`)}</ul>` : empty(tStr('daily.no_exams_open'), tStr('daily.no_exams_hint'), html`<a class="btn pri" href="#/ky-thi/moi">${t('daily.assign_btn')}</a>`)}
      </div>
      <div class="card"><h2>${t('daily.expiring_title')}</h2>
        ${expiring.length ? html`<ul class="list">${expiring.map(x => html`<li><div class="grow"><a href="${x.href}" lang="vi" data-user-content>${x.title}</a><span class="sub">${x.kind}${x.class_name ? html` · <span lang="vi" data-user-content>${x.class_name}</span>` : ''}</span></div><span class="mut sm">${dt(x.at)}</span></li>`)}</ul>` : html`<p class="mut">${t('daily.no_expiring')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('daily.essays_pending_title')}</h2><a href="#/tu-luan">${t('daily.see_all')}</a></div>
        ${d.essaysPending.length ? html`<ul class="list">${d.essaysPending.map(e => html`<li><div class="grow"><a href="#/tu-luan/${e.id}" lang="vi" data-user-content>${e.title}</a><span class="sub">${t('daily.essay_subs', { class: esc(e.class_name), subs: e.subs })}</span></div><b>${t('daily.pending_essays', { pending: e.pending })}</b></li>`)}</ul>` : html`<p class="mut">${t('daily.no_pending_essays')}</p>`}
      </div>
      <div class="card"><h2>${t('daily.pending_students_title')}</h2>
        ${d.pending.length || d.pendingUsers ? html`${d.pending.length ? html`<ul class="list">${d.pending.map(p => html`<li><div class="grow"><b lang="vi" data-user-content>${p.name}</b><span class="sub">${t('daily.join_class', { class: esc(p.class_name) })}</span></div><a class="btn min" href="#/lop-hoc/${p.class_id}?tab=hs">${t('daily.approve_btn')}</a></li>`)}</ul>` : ''}${d.pendingUsers ? html`<p class="note warn"><a href="#/nguoi-dung">${t('daily.pending_accounts', { n: d.pendingUsers, count: d.pendingUsers })}</a></p>` : ''}` : html`<p class="mut">${t('daily.no_pending_students')}</p>`}
      </div>
    </div><div class="span-r">
      <div class="card"><h2>${t('daily.absent_title')}</h2>
        ${d.absent.length ? html`<ul class="list">${d.absent.slice(0, 10).map(a => html`<li><div class="grow"><b lang="vi" data-user-content>${a.name}</b><span class="sub"><span lang="vi" data-user-content>${a.class_name}</span>${a.last ? t('daily.last_studied', { date: fmtD(a.last) }) : t('daily.never_studied')}</span></div><b>${t('daily.absent_days', { days: a.days })}</b></li>`)}</ul>${d.absent.length > 10 ? html`<p class="mut sm">${t('daily.more_absent', { n: d.absent.length - 10 })}</p>` : ''}` : html`<p class="mut">${t('daily.no_absent')}</p>`}
      </div>
      ${d.isAdmin ? html`<div class="card"><h2>${t('daily.exam_date_title')}</h2><p class="mut">${t('daily.exam_date_label')} ${d.exam.date ? fmtD(d.exam.date) + (d.exam.official ? tStr('daily.official_paren') : tStr('daily.tentative_paren')) : tStr('daily.not_entered')}.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>${t('daily.exam_date_field')}</span><input type="date" data-change="examDateCh" value="${edDate}"></label>
        <label class="f"><span>&nbsp;</span><span class="row"><input type="checkbox" data-change="examOfficialCh" ${edOfficial ? 'checked' : ''}> ${t('daily.exam_date_official_cb')}</span></label>
        <button class="btn pri" data-a="saveExamDate">${t('daily.save_exam_date')}</button>
      </div>
      <p class="mut sm">${t('daily.exam_date_hint')}</p></div>` : ''}
    </div></div>`);
  };
  await load(); render();
  return {
    retry: async () => { await load(); render(); },
    examDateCh: el => { edDate = el.value; },
    examOfficialCh: el => { edOfficial = el.checked; },
    saveExamDate: async () => { if (!edDate) { toast(tStr('daily.pick_exam_date'), true); return; } await api('setExamDate', { date: edDate, official: edOfficial }); toast(tStr('daily.saved_exam_date')); d.exam = { date: edDate, official: edOfficial }; render(); },
  };
}
