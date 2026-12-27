// Trang "Hôm nay" + "Xếp hạng" (phần 3: trang Hôm nay của học sinh;
// phần 4: trang Xếp hạng — hai bảng Làm đề / Chăm học;
// phần 5: trang Hôm nay của giáo viên + quản trị đề hôm nay).
// Wiring (xem .preview/hom-nay/WIRING.md): app.js import * as D from
// './daily.js'; route /hom-nay -> D.today (học sinh) / D.teacherToday
// (giáo viên, quản trị); /de-hom-nay -> D.dailyAdmin ('ta'). Số chuỗi lấy
// từ action `streak` riêng (một nguồn tính duy nhất: server/streak.mjs)
// để giống hệt số ở mọi trang khác.
import { $, api, html, put, raw, st, ic, modal, toast, head, empty, num, tag, reload, seg, opts, dt, esc, TYPE } from './core.js';
import { t, tStr, fmtDate, getLang } from './i18n.js';
import { avatarSvg } from './golden.js'; // --- Trang Xếp hạng (phần 4): ảnh đại diện mẫu ---
const GO = h => location.hash = h;
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WK = { studied: ['✓', 'st-studied', 'Đã học'], rest: ['N', 'st-rest', 'Ngày nghỉ tự động'], break: ['L', 'st-break', 'Nghỉ lễ'], missed: ['✕', 'st-missed', 'Bỏ lỡ'], today: ['•', 'st-today', 'Hôm nay'], future: ['·', 'st-future', 'Chưa tới'] };
const MILESTONES = [3, 7, 14, 30, 60, 100];
const BRANCH_NAME = { ICT: 'Tin học ứng dụng', CS: 'Khoa học máy tính' };
const CAL_SYM = { done: '✓', doing: '◐', missed: '✕', none: '–', future: '·', today: '•' };
const CAL_LBL = { done: 'Đã làm', doing: 'Đang làm', missed: 'Bỏ lỡ', none: 'Chưa có đề', future: 'Chưa tới', today: 'Hôm nay' };
/* Helper dịch lazy: dữ liệu gốc VI ở trên là fallback khi từ điển chưa nạp. */
const CAL_KEYS = { done: 'daily.cal_done', doing: 'daily.cal_doing', missed: 'daily.cal_missed', none: 'daily.cal_none', future: 'daily.cal_future', today: 'daily.today' };
const calLbl = s => tStr(CAL_KEYS[s]) || CAL_LBL[s];
const branchName = b => (b === 'ICT' ? tStr('daily.tin_hoc_ung_dung') : b === 'CS' ? tStr('daily.khoa_hoc_may_tinh') : '') || BRANCH_NAME[b] || b;
const wdLbl = i => tStr('streak.wd.' + i) || WD[i];
/* Thứ trong tuần: giữ chuỗi máy chủ ở chế độ VI (khớp đúng), chỉ tính lại ở chế độ EN. */
const wdStr = d => getLang() === 'en' ? new Date(d.day + 'T00:00:00+07:00').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }) : d.weekday;
const TYPE_KEYS = { mc: 'lamde.type.mc', tf: 'lamde.type.tf', short: 'lamde.type.short', essay: 'lamde.type.essay' };
const typeLbl = ty => (TYPE_KEYS[ty] ? tStr(TYPE_KEYS[ty]) : '') || TYPE[ty] || ty;

const startDaily = async (setId, branch) => {
  const r = await api('startDaily', { set_id: setId, branch });
  GO(r.submitted ? '#/ket-qua/' + r.id : '#/lam-bai/' + r.id);
};
const branchConfirm = (setId, branch) => modal({
  title: tStr('daily.branch_confirm_title'),
  body: html`<p>${t('daily.branch_confirm_body', { branch: branchName(branch) })}</p>`,
  okText: tStr('daily.start_doing'), ok: () => startDaily(setId, branch),
});
const branchChoice = (setId, branches) => modal({
  title: tStr('daily.branch_choice_title'), foot: false,
  body: html`<p>${t('daily.branch_choice_body')}</p><div class="row" style="flex-wrap:wrap">${branches.map(b => html`<button type="button" class="btn pri" data-a="pick" data-b="${b}">${branchName(b)}</button>`)}</div>`,
  acts: { pick: (a, e, d) => { d.close(); branchConfirm(setId, a.dataset.b); } },
});

/* (b) Việc nên làm bây giờ — đúng một việc, một nút. */
const nextCard = n => {
  if (!n) return '';
  const btn = n.kind === 'daily'
    ? html`<button class="btn pri big" data-a="startDaily" data-set="${n.set_id}" data-branches="${(n.branches || []).join(',')}" lang="vi" data-user-content>${n.label}</button>`
    : html`<a class="btn pri big" href="${n.href}">${n.kind === 'done' ? (n.noClass ? tStr('daily.enter_class_code') : tStr('daily.practice_papers')) : html`<span lang="vi" data-user-content>${n.label}</span>`}</a>`;
  return html`<section class="card today-next span-l"><p class="today-kicker">${t('daily.next_action')}</p><h2 lang="vi" data-user-content>${n.title}</h2><p class="mut" lang="vi" data-user-content>${n.sub || ''}</p><div class="row">${btn}</div></section>`;
};

/* (c) Đề hôm nay. */
const dailyCard = d => {
  const sets = d.daily.sets || [];
  return html`<section class="card span-l"><div class="row sp"><h2>${t('daily.today_paper')}</h2><span class="mut sm">${fmtDate(d.day)}</span></div>
  ${!d.daily.grades?.length ? html`<p class="mut">${t('daily.no_class_yet')} <a href="#/lop-hoc">${t('daily.enter_class_code')}</a> ${t('daily.class_code_hint')}</p>`
    : !sets.length ? html`<p class="mut">${t('daily.no_paper_grade')}</p>`
    : html`<ul class="list today-daily">${sets.map(s => html`<li><div class="grow"><b lang="vi" data-user-content>${s.title}</b><span class="sub">${t('daily.paper_meta', { count: s.count, mins: s.duration })}</span></div>${s.status === 'done' ? html`${tag(tStr('daily.done_score', { score: num(s.score) }), 'ok')}<a class="btn min" href="#/ket-qua/${s.attempt_id}">${t('daily.view_result')}</a>` : s.status === 'doing' ? html`${tag(tStr('daily.cal_doing'), 'warn')}<a class="btn min pri" href="#/lam-bai/${s.attempt_id}">${t('daily.continue_btn')}</a>` : s.branches.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min pri" data-a="startDaily" data-set="${s.set_id}" data-branch="${b}">${branchName(b)}</button>`)}</span>` : html`<button class="btn min pri" data-a="startDaily" data-set="${s.set_id}">${t('daily.start_btn')}</button>`}</li>`)}</ul>`}
  </section>`;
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

/* (f) Lịch tháng theo đề hôm nay — ký hiệu, không chỉ dùng màu. */
const calCard = cal => {
  const [y, m] = cal.month.split('-').map(Number);
  const off = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < off; i++) cells.push(html`<span class="cal-d blank" aria-hidden="true"></span>`);
  for (const d of cal.days) cells.push(html`<button type="button" class="cal-d st-${d.state}" data-a="day" data-day="${d.day}" aria-label="${fmtDate(d.day)}: ${calLbl(d.state)}"><b>${+d.day.slice(8)}</b><span aria-hidden="true">${CAL_SYM[d.state]}</span></button>`);
  return html`<section class="card span-l"><div class="row sp"><h2>${t('daily.month_title', { m: m, y: y })}</h2><span class="mut sm">${t('daily.cal_hint')}</span></div>
  <div class="cal-month" role="grid" aria-label="${tStr('daily.cal_month_aria', { m, y })}">${WD.map((w, i) => html`<div class="cal-h">${wdLbl(i)}</div>`)}${cells}</div>
  <p class="mut sm cal-legend">${t('daily.cal_legend')}</p></section>`;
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

/* Hộp thoại khi bấm một ngày trong lịch: trạng thái từng bộ đề + làm lại. */
function dayDialog(d, dayStr) {
  const info = d.calendar.days.find(x => x.day === dayStr);
  const isToday = dayStr === d.day, isPast = dayStr < d.day;
  const sets = info?.sets || [];
  const row = s => {
    const stTag = s.status === 'done' ? tag(tStr('daily.done_score', { score: num(s.score) }), 'ok') : s.status === 'doing' ? tag(tStr('daily.cal_doing'), 'warn') : tag(tStr('daily.not_done'), '');
    if (!isToday && !isPast) return html`<li><div class="grow"><b>${s.subject}</b><span class="sub">${s.title}</span></div><span class="mut sm">${t('daily.not_yet_day')}</span></li>`;
    if (isToday) return html`<li><div class="grow"><b lang="vi" data-user-content>${s.subject}</b><span class="sub" lang="vi" data-user-content>${s.title}</span></div>${stTag}${s.status === 'done' ? html`<a class="btn min" href="#/ket-qua/${s.attempt_id}" data-x>${t('daily.view_result')}</a>` : s.status === 'doing' ? html`<a class="btn min pri" href="#/lam-bai/${s.attempt_id}" data-x>${t('daily.continue_btn')}</a>` : s.branches?.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min pri" data-a="start" data-set="${s.set_id}" data-branch="${b}">${branchName(b)}</button>`)}</span>` : html`<button class="btn min pri" data-a="start" data-set="${s.set_id}">${t('daily.start_btn')}</button>`}</li>`;
    return html`<li><div class="grow"><b lang="vi" data-user-content>${s.subject}</b><span class="sub" lang="vi" data-user-content>${s.title}</span></div>${stTag}${s.status === 'done' ? html`<a class="btn min" href="#/ket-qua/${s.attempt_id}" data-x>${t('daily.view_result')}</a>` : ''}${s.branches?.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min" data-a="redo" data-set="${s.set_id}" data-branch="${b}">${t('daily.redo_branch', { branch: branchName(b) })}</button>`)}</span>` : html`<button class="btn min" data-a="redo" data-set="${s.set_id}">${t('daily.redo')}</button>`}</li>`;
  };
  modal({
    title: tStr('daily.day_title', { date: fmtDate(dayStr) }), foot: false,
    body: sets.length ? html`<ul class="list today-daily">${sets.map(row)}</ul><p class="mut sm">${t('daily.redo_note')}</p>` : html`<p class="mut">${t('daily.no_paper_this_day')}</p>`,
    acts: {
      start: async (a, e, dg) => { dg.close(); if (a.dataset.branch) return branchConfirm(a.dataset.set, a.dataset.branch); await startDaily(a.dataset.set); },
      redo: async (a, e, dg) => { dg.close(); const r = await api('redoDaily', { set_id: a.dataset.set, branch: a.dataset.branch || undefined }); GO('#/lam-bai/' + r.id); },
    },
  });
}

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
    ${dailyCard(d)}
    ${checkCard(d.checklist)}
    ${streakBlock(s)}
    ${calCard(d.calendar)}
    ${weakCard(d.weakTopics)}
    ${contCard(d.continueLearning)}
    ${top5Card(d.classTop5)}
  </div>`);
  return {
    retry: () => reload(),
    hideStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: true }); st.me.prefs.hideStreak = true; reload(); },
    showStreak: async () => { await api('setPrefs', { ...st.me.prefs, hideStreak: false }); st.me.prefs.hideStreak = false; reload(); },
    startDaily: async b => {
      if (b.dataset.branch) return branchConfirm(b.dataset.set, b.dataset.branch);
      const br = (b.dataset.branches || '').split(',').filter(Boolean);
      if (br.length === 2) return branchChoice(b.dataset.set, br);
      await startDaily(b.dataset.set);
    },
    practice: async b => { const r = await api('practiceReq', { req_id: b.dataset.req }); GO('#/lam-bai/' + r.id); },
    day: b => dayDialog(d, b.dataset.day),
  };
}

/* Trang Xếp hạng (phần 4): hai bảng Làm đề / Chăm học, kỳ Hôm nay | Tuần
 * này | Tháng này | Học kỳ, phạm vi Lớp | Khối | Toàn trường. Bục cho 3
 * hạng đầu (dưới 3 em thì danh sách), từ hạng 4 là danh sách có ảnh đại
 * diện, tên, số ngày đã làm, điểm, tăng/giảm hạng. Cột phải "Vị trí của
 * em": hạng, điểm, còn bao nhiêu điểm (hoặc ngày) để lên một hạng.
 * Không hiện người đứng cuối duy nhất; danh sách chỉ 20 hạng đầu + hạng
 * của em kèm 2 bạn liền trên. Trong lớp hiện họ tên, ngoài lớp hiện biệt
 * danh hoặc "Học sinh lớp N". Học sinh tắt được hiển thị tên mình. */
export async function rank(m) {
  const teacher = st.me.role === 'teacher';
  let board = 'daily', period = 'week', scope = 'class', classId = '';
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
    const boardSeg = html`<div class="row mb" style="flex-wrap:wrap;gap:8px">${seg([['daily', tStr('daily.board_daily')], ...(d.goldenAvailable ? [['golden', tStr('daily.board_golden')]] : [])], board, 'board')}<span class="mut sm">${board === 'daily' ? tStr('daily.board_daily_note') : tStr('daily.board_golden_note')}</span></div>`;
    const scopeSeg = teacher
      ? (d.classes?.length > 1 ? html`<label class="f" style="min-width:180px"><span>${t('app.lop')}</span><select data-change="classSel" aria-label="${tStr('daily.choose_class_aria')}">${opts(d.classes.map(c => [c.id, c.name]), classId)}</select></label>` : '')
      : seg([['class', tStr('daily.my_class')], ['grade', tStr('daily.grade_label')], ['school', tStr('daily.whole_school')]], scope, 'scope');
    const podium = d.podium.length === 3 ? html`<div class="rank-podium" role="list" aria-label="${tStr('daily.top3_aria')}">${[d.podium[1], d.podium[0], d.podium[2]].map((r, i) => html`<div class="rank-pod ${i === 1 ? 'first' : ''}" role="listitem"><span class="rank-pod-n">${r.rank}</span><span class="rank-av big">${avatarSvg(r.avatar)}</span><b lang="vi" data-user-content>${r.name}</b><span class="sub">${t('daily.podium_meta', { points: r.points, days: r.days, count: r.days })}</span>${moveHtml(r.move)}</div>`)}</div>` : '';
    const list = d.list.length ? html`<ul class="list rank-list">${d.list.map(rowHtml)}</ul>` : '';
    const above = d.above.length ? html`<div class="card"><h2>${t('daily.two_above')}</h2><ul class="list rank-list">${d.above.map(rowHtml)}</ul></div>` : '';
    const periodLbl = p => tStr({ day: 'daily.today', week: 'daily.this_week', month: 'daily.this_month', semester: 'daily.semester' }[p]) || d.periodLabel || '';
    const meCard = teacher ? html`<div class="card"><h2>${d.className ? t('daily.scope_class', { name: esc(d.className) }) : t('daily.rank_board')}</h2><p class="mut">${t('daily.students_with_points', { total: d.total })}</p><p class="mut sm">${t('daily.teachers_not_ranked')}</p></div>`
      : d.me?.rank ? html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="streak-num"><b>${d.me.rank}</b><span>${t('daily.me_meta', { points: d.me.points, days: d.me.days })}</span></p><p class="mut">${d.me.move === 'new' ? tStr('daily.new_on_board_period') : d.me.move > 0 ? tStr('daily.move_up', { n: d.me.move }) : d.me.move < 0 ? tStr('daily.move_down', { n: -d.me.move }) : tStr('daily.same_rank')}</p><p class="mut">${d.me.toNext !== null ? tStr('daily.points_to_next', { n: d.me.toNext }) : d.me.toNextDays !== null ? tStr('daily.tied_above', { n: d.me.toNextDays }) : tStr('daily.leading_board')}</p>${d.me.visible ? '' : html`<p class="note">${t('daily.hidden_name_note')}</p>`}<div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn pri" data-a="today">${t('daily.do_today_paper')}</button><button class="btn" data-a="optOut" data-hidden="${d.optOut ? '0' : '1'}">${d.optOut ? tStr('daily.show_name_on') : tStr('daily.show_name_off')}</button></div></div>`
      : html`<div class="card"><h2>${t('daily.my_position')}</h2><p class="mut">${t('daily.no_result_yet')}</p><div class="row"><button class="btn pri" data-a="today">${t('daily.do_today_paper')}</button></div></div>`;
    const explain = board === 'daily'
      ? tStr('daily.explain_daily')
      : tStr('daily.explain_golden');
    put(m, html`${head(tStr('daily.leaderboard'), periodLbl(period))}
      ${boardSeg}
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
    board: async b => { board = b.dataset.k; await load(); render(); },
    period: async b => { period = b.dataset.k; await load(); render(); },
    scope: async b => { scope = b.dataset.k; classId = ''; await load(); render(); },
    classSel: async el => { classId = el.value; await load(); render(); },
    optOut: async b => { const hidden = b.dataset.hidden === '1'; await api('rankOptOut', { hidden }); toast(hidden ? tStr('daily.name_hidden_toast') : tStr('daily.name_shown_toast')); await load(); render(); },
    today: () => GO('#/hom-nay'),
    retry: async () => { await load(); render(); },
  };
}

/* ================= Trang Hôm nay — giáo viên + quản trị đề hôm nay (phần 5) ================= */
const vnDayStr = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const vnAdd = (d, n) => { const [y, mo, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, dd) + n * 864e5).toISOString().slice(0, 10); };
const fmtD = d => d ? fmtDate(d) : '';

export async function teacherToday(m) {
  let d, err = null;
  const load = async () => { try { d = await api('teacherToday'); err = null; } catch (e) { err = e; } };
  const render = () => {
    if (!d) { put(m, html`${head(tStr('daily.today'), tStr('daily.load_fail'))}${empty(tStr('daily.load_fail_short'), err?.message || tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`); return; }
    const expiring = [...d.expiringToday.contests.map(c => ({ ...c, kind: tStr('daily.kind_exam'), href: '#/ky-thi/' + c.id, at: c.close_at })), ...d.expiringToday.essays.map(e => ({ ...e, kind: tStr('daily.kind_essay'), href: '#/tu-luan/' + e.id, at: e.due }))];
    const poolShort = d.pool.flatMap(p => p.days.filter(x => x.short).map(x => tStr('daily.subject_grade_date', { subject: p.subject, grade: p.grade, date: fmtD(x.day) })));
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
      <div class="card"><div class="row sp"><h2>${t('daily.daily_by_class_title')}</h2><a href="#/de-hom-nay">${t('daily.admin_panel_title')}</a></div>
        ${d.dailyByClass.length ? html`<ul class="list">${d.dailyByClass.map(c => html`<li><div class="grow"><b lang="vi" data-user-content>${c.class_name}</b><span class="sub">${t('daily.grade_n', { grade: c.grade })} · ${c.sets ? tStr('daily.subjects_with_papers', { n: c.sets }) : tStr('daily.no_paper_today_short')}</span></div><b>${t('daily.done_members', { done: c.done, members: c.members })}</b></li>`)}</ul>` : html`<p class="mut">${t('daily.no_daily_class')}</p>`}
      </div>
      <div class="card"><h2>${t('daily.absent_title')}</h2>
        ${d.absent.length ? html`<ul class="list">${d.absent.slice(0, 10).map(a => html`<li><div class="grow"><b lang="vi" data-user-content>${a.name}</b><span class="sub"><span lang="vi" data-user-content>${a.class_name}</span>${a.last ? t('daily.last_studied', { date: fmtD(a.last) }) : t('daily.never_studied')}</span></div><b>${t('daily.absent_days', { days: a.days })}</b></li>`)}</ul>${d.absent.length > 10 ? html`<p class="mut sm">${t('daily.more_absent', { n: d.absent.length - 10 })}</p>` : ''}` : html`<p class="mut">${t('daily.no_absent')}</p>`}
      </div>
      <div class="card"><h2>${t('daily.most_missed_title')}</h2>
        ${d.mostMissed ? html`<p><b lang="vi" data-user-content>${d.mostMissed.text}</b></p><p class="mut">${t('daily.wrong_rate', { wrong: d.mostMissed.wrong, total: d.mostMissed.total, pct: Math.round(d.mostMissed.rate * 100), grade: d.mostMissed.grade })}</p>` : html`<p class="mut">${t('daily.no_missed')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('daily.pool_title')}</h2><a href="#/de-hom-nay">${t('daily.admin_panel_title')}</a></div>
        ${d.pool.length ? html`<ul class="list">${d.pool.map(p => html`<li><div class="grow"><b>${t('daily.subject_grade', { subject: esc(p.subject), grade: p.grade })}</b><span class="sub">${t('daily.pool_line', { pool: p.pool, days: p.days.filter(x => x.has).length, count: p.pool })}</span></div>${p.days.some(x => x.short) ? tag(tStr('daily.missing_questions'), 'warn') : ''}</li>`)}</ul>${poolShort.length ? html`<p class="note warn">${t('daily.missing_note', { list: poolShort.join('; ') })}</p>` : ''}` : html`<p class="mut">${t('daily.no_pool')}</p>`}
      </div>
      ${d.isAdmin ? html`<div class="card"><h2>${t('daily.exam_date_title')}</h2><p class="mut">${t('daily.exam_date_label')} ${d.exam.date ? fmtD(d.exam.date) + (d.exam.official ? tStr('daily.official_paren') : tStr('daily.tentative_paren')) : tStr('daily.not_entered')}.</p><p class="mut">${t('daily.reveal_after21_label')} ${d.revealAfter21 ? tStr('daily.is_on') : tStr('daily.is_off')}.</p><a class="btn" href="#/de-hom-nay">${t('daily.change_in_admin')}</a></div>` : ''}
    </div></div>`);
  };
  await load(); render();
  return { retry: async () => { await load(); render(); } };
}

export async function dailyAdmin(m) {
  const isAdmin = st.me.role === 'admin';
  let status = null, examDate = { date: null, official: false }, reveal = { after21: false }, subjects = [], library = null, pool = null, examId = '', prev = null, err = null;
  let prevDay = vnAdd(vnDayStr(), 1), prevSubj = '', prevGrade = '';
  let edDate = '', edOfficial = false;
  const load = async () => {
    try {
      const [s, e, sj, lib] = await Promise.all([api('dailyStatus'), api('examDate'), api('subjects').catch(() => []), api('library').catch(() => null)]);
      status = s; examDate = e; subjects = sj; library = lib; err = null;
      edDate = e.date || ''; edOfficial = !!e.official;
      if (isAdmin) reveal = await api('dailyReveal').catch(() => ({ after21: false }));
      if (status?.length && !prevSubj) { prevSubj = status[0].subject_id; prevGrade = String(status[0].grade); }
    } catch (e) { err = e; }
  };
  const loadPrev = async () => { if (!prevSubj || !prevGrade) { prev = null; return; } try { prev = await api('dailyPreview', { day: prevDay, subject_id: prevSubj, grade: Number(prevGrade) }); } catch (e) { toast(e.message, true); } };
  const loadPool = async () => { if (!examId) { pool = null; return; } try { pool = await api('dailyPool', { exam_id: examId }); } catch (e) { toast(e.message, true); } };
  const subjName = id => subjects.find(s => s.id === id)?.name || id;
  const render = () => {
    if (!status) { put(m, html`${head(tStr('daily.today_paper'), tStr('daily.admin_sub'))}${empty(tStr('daily.load_fail_short'), err?.message || tStr('daily.check_network'), html`<button class="btn pri" data-a="retry">${t('daily.retry')}</button>`)}`); return; }
    const pairs = status.map(p => [p.subject_id + '|' + p.grade, tStr('daily.subject_grade', { subject: p.subject, grade: p.grade })]);
    const exams = (library?.exams || []).filter(e => e.count > 0);
    put(m, html`${head(tStr('daily.today_paper'), tStr('daily.admin_sub'))}
    ${isAdmin ? html`<div class="card"><h2>${t('daily.exam_date_title')}</h2>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>${t('daily.exam_date_field')}</span><input type="date" data-change="examDateCh" value="${edDate}"></label>
        <label class="f"><span>&nbsp;</span><span class="row"><input type="checkbox" data-change="examOfficialCh" ${edOfficial ? 'checked' : ''}> ${t('daily.exam_date_official_cb')}</span></label>
        <button class="btn pri" data-a="saveExamDate">${t('daily.save_exam_date')}</button>
      </div>
      <p class="mut sm">${t('daily.exam_date_hint')}</p>
      <label class="row"><input type="checkbox" data-change="revealCh" ${reveal.after21 ? 'checked' : ''}> ${t('daily.reveal_after21_cb')}</label>
    </div>` : ''}
    <div class="card"><h2>${t('daily.question_bank_short')}</h2>
      ${status.length ? html`<ul class="list">${status.map(p => html`<li><div class="grow"><b>${t('daily.subject_grade', { subject: esc(p.subject), grade: p.grade })}</b><span class="sub">${t('daily.pool_line', { pool: p.pool, days: p.days.filter(x => x.has).length, count: p.pool })}${p.days.some(x => x.short) ? t('daily.missing_days', { dates: p.days.filter(x => x.short).map(x => fmtD(x.day)).join(', ') }) : ''}</span></div>${p.days.some(x => x.short) ? tag(tStr('daily.missing_questions'), 'warn') : tag(tStr('daily.enough_questions'), 'ok')}</li>`)}</ul>` : html`<p class="mut">${t('daily.no_pool_admin')}</p>`}
    </div>
    <div class="card"><h2>${t('daily.mark_questions')}</h2>
      ${exams.length ? html`<label class="f" style="max-width:420px"><span>${t('daily.my_papers')}</span><select data-change="examSel" aria-label="${tStr('daily.choose_paper_aria')}">${opts([['', tStr('daily.choose_paper')], ...exams.map(e => [e.id, `${e.title} · ${e.subject || subjName(e.subject_id)} · ${t('daily.grade_n', { grade: e.grade })} · ${t('daily.questions_n', { count: e.count })}${e.status === 'ready' ? '' : tStr('daily.draft_suffix')}`])], examId)}</select></label>
      ${pool ? html`${pool.questions.length ? html`<ul class="list today-daily t5-pool">${pool.questions.map(q => html`<li><div class="grow"><b lang="vi" data-user-content>${q.text}</b><span class="sub">${typeLbl(q.type)}${q.branch !== 'common' ? ' · ' + branchName(q.branch) : ''}${q.usable ? '' : html` · <span lang="vi" data-user-content>${q.problems.join('; ')}</span>`}</span></div>${q.inPool ? html`<button class="btn min" data-a="togglePool" data-qid="${q.id}" data-in="1">${t('daily.unmark')}</button>` : html`<button class="btn min pri" data-a="togglePool" data-qid="${q.id}" data-in="0" ${q.usable ? '' : 'disabled'}>${t('daily.use_for_today')}</button>`}</li>`)}</ul>` : html`<p class="mut">${t('daily.no_questions_paper')}</p>`}` : ''}` : html`<p class="mut">${isAdmin ? tStr('daily.admin_no_papers') : tStr('daily.teacher_no_papers')}</p>`}
    </div>
    <div class="card"><h2>${t('daily.preview_title')}</h2>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>${t('daily.subject_label')}</span><select data-change="prevSubj" aria-label="${tStr('daily.choose_subject_aria')}">${opts(pairs.map(([k, t]) => [k, t]), prevSubj + '|' + prevGrade)}</select></label>
        <label class="f"><span>${t('daily.date_label')}</span><select data-change="prevDay" aria-label="${tStr('daily.choose_day_aria')}">${opts(Array.from({ length: 7 }, (_, i) => { const d = vnAdd(vnDayStr(), i + 1); return [d, fmtD(d)]; }), prevDay)}</select></label>
      </div>
      ${prev ? (prev.set ? html`<p class="mut">${t('daily.preview_meta', { title: esc(prev.set.title), count: prev.set.questions.length, mins: prev.set.duration })}</p><ul class="list today-daily t5-pool">${prev.set.questions.map((q, i) => html`<li><div class="grow"><b>${i + 1}. <span lang="vi" data-user-content>${q.text}</span></b><span class="sub">${typeLbl(q.type)}${q.branch !== 'common' ? ' · ' + branchName(q.branch) : ''} · ${t('student.answer_is')} ${q.type === 'mc' ? (q.options?.[q.answer] ?? '') : q.type === 'tf' ? tStr('daily.true_false') : q.answer ?? ''}${q.explain ? html` · <span lang="vi" data-user-content>${q.explain}</span>` : ''}</span></div><button class="btn min" data-a="swap" data-qid="${q.id}">${t('daily.swap_question')}</button></li>`)}</ul>` : html`<p class="note warn">${t('daily.no_paper_day', { date: fmtD(prev.day), subject: esc(subjName(prev.subject_id)), grade: prev.grade })}</p>`) : html`<p class="mut">${t('daily.loading_preview')}</p>`}
    </div>`);
  };
  const refreshPrev = async () => { await loadPrev(); render(); };
  await load(); await loadPrev(); render();
  return {
    retry: async () => { await load(); await loadPrev(); render(); },
    examSel: async el => { examId = el.value; await loadPool(); render(); },
    togglePool: async b => {
      const qid = b.dataset.qid, wasIn = b.dataset.in === '1';
      await api(wasIn ? 'dailyPoolRemove' : 'dailyPoolAdd', { exam_id: examId, qid });
      toast(wasIn ? tStr('daily.unmarked_toast') : tStr('daily.marked_toast'));
      await loadPool(); render();
    },
    prevSubj: async el => { const [s, g] = el.value.split('|'); prevSubj = s; prevGrade = g; await refreshPrev(); },
    prevDay: async el => { prevDay = el.value; await refreshPrev(); },
    examDateCh: el => { edDate = el.value; },
    examOfficialCh: el => { edOfficial = el.checked; },
    saveExamDate: async () => { if (!edDate) { toast(tStr('daily.pick_exam_date'), true); return; } await api('setExamDate', { date: edDate, official: edOfficial }); toast(tStr('daily.saved_exam_date')); examDate = { date: edDate, official: edOfficial }; },
    revealCh: async el => { await api('setDailyReveal', { after21: el.checked }); reveal.after21 = el.checked; toast(el.checked ? tStr('daily.saved_reveal_on') : tStr('daily.saved_reveal_off')); },
    swap: async b => {
      const oldQid = b.dataset.qid;
      const cands = (await api('dailyCandidates', { day: prevDay, subject_id: prevSubj, grade: Number(prevGrade) })).filter(q => (q.branch || 'common') === (prev.set.questions.find(x => x.id === oldQid)?.branch || 'common'));
      if (!cands.length) { toast(tStr('daily.no_candidates'), true); return; }
      modal({
        title: tStr('daily.swap_question'), okText: '', foot: false,
        body: html`<p class="mut">${t('daily.pick_replacement')}</p><ul class="list">${cands.map(q => html`<li><div class="grow"><b lang="vi" data-user-content>${q.text}</b><span class="sub">${typeLbl(q.type)}${q.explain ? html` · <span lang="vi" data-user-content>${q.explain}</span>` : ''}</span></div><button class="btn min pri" data-a="pick" data-qid="${q.id}">${t('daily.pick_btn')}</button></li>`)}</ul>`,
        acts: {
          pick: async (btn, e, dlg) => {
            await api('dailySwap', { day: prevDay, subject_id: prevSubj, grade: Number(prevGrade), old_qid: oldQid, new_qid: btn.dataset.qid });
            toast(tStr('daily.swapped_toast')); dlg.close(); await refreshPrev();
          },
        },
      });
    },
  };
}
