// Trang "Hôm nay" + "Xếp hạng" (phần 3: trang Hôm nay của học sinh;
// phần 4: trang Xếp hạng — hai bảng Làm đề / Chăm học;
// phần 5: trang Hôm nay của giáo viên + quản trị đề hôm nay).
// Wiring (xem .preview/hom-nay/WIRING.md): app.js import * as D from
// './daily.js'; route /hom-nay -> D.today (học sinh) / D.teacherToday
// (giáo viên, quản trị); /de-hom-nay -> D.dailyAdmin ('ta'). Số chuỗi lấy
// từ action `streak` riêng (một nguồn tính duy nhất: server/streak.mjs)
// để giống hệt số ở mọi trang khác.
import { $, api, html, put, raw, st, ic, modal, toast, head, empty, num, tag, reload, seg, opts, dt, TYPE } from './core.js';
import { avatarSvg } from './golden.js'; // --- Trang Xếp hạng (phần 4): ảnh đại diện mẫu ---
const GO = h => location.hash = h;
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WK = { studied: ['✓', 'st-studied', 'Đã học'], rest: ['N', 'st-rest', 'Ngày nghỉ tự động'], break: ['L', 'st-break', 'Nghỉ lễ'], missed: ['✕', 'st-missed', 'Bỏ lỡ'], today: ['•', 'st-today', 'Hôm nay'], future: ['·', 'st-future', 'Chưa tới'] };
const MILESTONES = [3, 7, 14, 30, 60, 100];
const BRANCH_NAME = { ICT: 'Tin học ứng dụng', CS: 'Khoa học máy tính' };
const CAL_SYM = { done: '✓', doing: '◐', missed: '✕', none: '–', future: '·', today: '•' };
const CAL_LBL = { done: 'Đã làm', doing: 'Đang làm', missed: 'Bỏ lỡ', none: 'Chưa có đề', future: 'Chưa tới', today: 'Hôm nay' };

const startDaily = async (setId, branch) => {
  const r = await api('startDaily', { set_id: setId, branch });
  GO(r.submitted ? '#/ket-qua/' + r.id : '#/lam-bai/' + r.id);
};
const branchConfirm = (setId, branch) => modal({
  title: 'Bắt đầu đề hôm nay',
  body: html`<p>Nhánh: <b>${BRANCH_NAME[branch] || branch}</b><br>5 câu · 10 phút · thang 10.<br>Sau khi bắt đầu, em không đổi được nhánh.</p>`,
  okText: 'Bắt đầu làm', ok: () => startDaily(setId, branch),
});
const branchChoice = (setId, branches) => modal({
  title: 'Chọn phần định hướng', foot: false,
  body: html`<p>Đề hôm nay có phần chung và phần định hướng. Chọn nhánh của em:</p><div class="row" style="flex-wrap:wrap">${branches.map(b => html`<button type="button" class="btn pri" data-a="pick" data-b="${b}">${BRANCH_NAME[b] || b}</button>`)}</div>`,
  acts: { pick: (a, e, d) => { d.close(); branchConfirm(setId, a.dataset.b); } },
});

/* (b) Việc nên làm bây giờ — đúng một việc, một nút. */
const nextCard = n => {
  if (!n) return '';
  const btn = n.kind === 'daily'
    ? html`<button class="btn pri big" data-a="startDaily" data-set="${n.set_id}" data-branches="${(n.branches || []).join(',')}">${n.label}</button>`
    : html`<a class="btn pri big" href="${n.href}">${n.kind === 'done' ? (n.noClass ? 'Nhập mã lớp' : 'Luyện đề') : n.label}</a>`;
  return html`<section class="card today-next span-l"><p class="today-kicker">Việc nên làm bây giờ</p><h2>${n.title}</h2><p class="mut">${n.sub || ''}</p><div class="row">${btn}</div></section>`;
};

/* (c) Đề hôm nay. */
const dailyCard = d => {
  const sets = d.daily.sets || [];
  return html`<section class="card span-l"><div class="row sp"><h2>Đề hôm nay</h2><span class="mut sm">${d.date}</span></div>
  ${!d.daily.grades?.length ? html`<p class="mut">Em chưa vào lớp nào. <a href="#/lop-hoc">Nhập mã lớp</a> giáo viên gửi để nhận đề hôm nay.</p>`
    : !sets.length ? html`<p class="mut">Hôm nay chưa có đề cho khối của em.</p>`
    : html`<ul class="list today-daily">${sets.map(s => html`<li><div class="grow"><b>${s.title}</b><span class="sub">${s.count} câu · ${s.duration} phút · thang 10</span></div>${s.status === 'done' ? html`${tag('Đã làm · ' + num(s.score), 'ok')}<a class="btn min" href="#/ket-qua/${s.attempt_id}">Xem kết quả</a>` : s.status === 'doing' ? html`${tag('Đang làm', 'warn')}<a class="btn min pri" href="#/lam-bai/${s.attempt_id}">Tiếp tục</a>` : s.branches.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min pri" data-a="startDaily" data-set="${s.set_id}" data-branch="${b}">${BRANCH_NAME[b] || b}</button>`)}</span>` : html`<button class="btn min pri" data-a="startDaily" data-set="${s.set_id}">Bắt đầu</button>`}</li>`)}</ul>`}
  </section>`;
};

/* (d) Việc hôm nay — tự đánh dấu xong. */
const checkCard = c => html`<section class="card span-l"><h2>Việc hôm nay</h2><ul class="check-list">${c.map(x => html`<li class="${x.done ? 'done' : ''}"><span class="check-ic" aria-hidden="true">${x.done ? '✓' : '○'}</span><span class="grow">${x.label}<small class="mut">${x.hint}</small></span></li>`)}</ul></section>`;

/* (e) Chuỗi học tập — số lấy từ action `streak`, giống hệt mọi trang khác. */
const streakBlock = s => {
  if (!s) return html`<section class="card span-r"><h2>Chuỗi học tập</h2><p class="mut">Không tải được chuỗi lúc này.</p></section>`;
  if (s.hidden) return html`<section class="card span-r"><div class="row sp"><span class="mut">Bạn đã ẩn thẻ chuỗi học tập.</span><button class="btn min" data-a="showStreak">Hiện lại</button></div></section>`;
  const next = MILESTONES.find(x => x > s.longest);
  return html`<section class="card span-r"><div class="row sp"><h2>Chuỗi học tập</h2><button class="ic" data-a="hideStreak" aria-label="Ẩn thẻ chuỗi học tập">${ic('x')}</button></div>${s.newBadges.length ? html`<div class="note ok streak-new" role="status"><b>Chúc mừng!</b> Bạn vừa đạt huy hiệu: ${s.newBadges.map(b => b.label).join(', ')}.</div>` : ''}<div class="streak-num"><img src="/logo.png" alt="" width="42" height="42"><div><b>${s.current}</b><span>ngày liên tiếp</span></div></div><p class="mut sm">Kỷ lục: ${s.longest} ngày · Tổng ${s.total} ngày học</p><div class="wk" role="img" aria-label="${s.week.map((c, i) => `${WD[i]} ${c.day.slice(8)}/${c.day.slice(5, 7)}: ${WK[c.status][2]}`).join(', ')}">${s.week.map((c, i) => html`<div class="wkc ${WK[c.status][1]}" title="${c.day.split('-').reverse().join('/')}: ${WK[c.status][2]}"><b>${WD[i]}</b><span>${WK[c.status][0]}</span></div>`)}</div><p class="mut mt">${next ? `Mốc tiếp theo: ${next} ngày (còn ${next - s.longest} ngày nữa).` : 'Bạn đã đạt mốc cao nhất: 100 ngày.'}</p>${s.studied ? html`<p class="mut">Hôm nay bạn đã giữ chuỗi.</p>` : s.state === 'broken' ? html`<p class="mut">${s.brokenMsg}</p>${s.next ? html`<a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : ''}` : s.state === 'none' ? html`<p class="mut">Học một việc nhỏ hôm nay để bắt đầu chuỗi nhé.</p>${s.next ? html`<a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : ''}` : s.next ? html`<p class="mut">Để giữ chuỗi hôm nay:</p><a class="btn min pri" href="${s.next.href}">${s.next.text}</a>` : html`<p class="mut">Hôm nay chưa học. Chuỗi vẫn còn đến hết ngày.</p>`}${s.badges.length ? html`<div class="badge-row" aria-label="Huy hiệu đã đạt">${s.badges.map(b => html`<span class="badge" style="--ring:${b.ring}" title="${b.desc}"><img src="/logo.png" alt=""><b>${b.label}</b></span>`)}</div>` : ''}</section>`;
};

/* (f) Lịch tháng theo đề hôm nay — ký hiệu, không chỉ dùng màu. */
const calCard = cal => {
  const [y, m] = cal.month.split('-').map(Number);
  const off = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < off; i++) cells.push(html`<span class="cal-d blank" aria-hidden="true"></span>`);
  for (const d of cal.days) cells.push(html`<button type="button" class="cal-d st-${d.state}" data-a="day" data-day="${d.day}" aria-label="${d.day.split('-').reverse().join('/')}: ${CAL_LBL[d.state]}"><b>${+d.day.slice(8)}</b><span aria-hidden="true">${CAL_SYM[d.state]}</span></button>`);
  return html`<section class="card span-l"><div class="row sp"><h2>Lịch tháng ${m}/${y}</h2><span class="mut sm">Bấm vào ngày để làm lại</span></div>
  <div class="cal-month" role="grid" aria-label="Lịch đề hôm nay tháng ${m}/${y}">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(w => html`<div class="cal-h">${w}</div>`)}${cells}</div>
  <p class="mut sm cal-legend">✓ Đã làm · ◐ Đang làm · ✕ Bỏ lỡ · – Chưa có đề · • Hôm nay · · Chưa tới</p></section>`;
};

/* (g) Chủ đề nên luyện — ẩn khi chưa đủ dữ liệu. */
const weakCard = topics => !topics?.length ? '' : html`<section class="card span-l"><h2>Chủ đề nên luyện</h2><ul class="list today-daily">${topics.map(t => html`<li><div class="grow"><b>${t.name}</b><span class="sub">${t.subject} · Khối ${t.grade} · đúng ${t.correct}/${t.total} câu (${Math.round(t.correct / t.total * 100)}%)</span><div class="prog"><i style="width:${Math.round(t.correct / t.total * 100)}%"></i></div></div><button class="btn min pri" data-a="practice" data-req="${t.req_id}">Luyện 10 câu</button></li>`)}</ul></section>`;

/* (h) Tiếp tục học. */
const contCard = c => !c ? html`<section class="card span-l"><h2>Tiếp tục học</h2><p class="mut">Chưa có bài hay học liệu nào đang dở. Làm đề hôm nay để bắt đầu nhé.</p><a class="btn" href="#/luyen-de">Luyện đề</a></section>`
  : html`<section class="card span-l"><h2>Tiếp tục học</h2><div class="row sp"><div class="grow"><b>${c.title}</b><span class="sub">${c.sub}</span>${c.progress !== null && c.progress !== undefined ? html`<div class="prog"><i style="width:${Math.round(c.progress * 100)}%"></i></div>` : ''}</div><a class="btn pri" href="${c.href}">Tiếp tục</a></div></section>`;

/* (i) Top 5 của lớp hôm nay + hạng của em + thẻ Xếp hạng. */
const top5Card = t => {
  if (!t) return html`<section class="card span-r"><h2>Top 5 của lớp hôm nay</h2><p class="mut">Em chưa vào lớp nào. <a href="#/lop-hoc">Nhập mã lớp</a> để xem bảng của lớp em.</p></section>`;
  const any = t.top.some(r => r.points > 0);
  return html`<section class="card span-r"><div class="row sp"><h2>Top 5 của lớp hôm nay</h2><a href="#/xep-hang">Xếp hạng</a></div><p class="mut sm">${t.class_name} · ${t.total} em</p>${any ? html`<ol class="rank-mini">${t.top.map(r => html`<li><span class="rank-n">${r.rank}</span><span class="grow">${r.name}</span><b>${num(r.points)} điểm</b></li>`)}</ol>${t.selfRank !== null ? html`<p class="mut mt">Hạng của em: <b>${t.selfRank}</b> · ${num(t.selfPoints)} điểm</p>` : ''}` : html`<p class="mut">Chưa em nào làm đề hôm nay — làm đề để lên bảng nhé.</p>`}<a class="btn" href="#/xep-hang">Xem bảng xếp hạng</a></section>`;
};

/* Hộp thoại khi bấm một ngày trong lịch: trạng thái từng bộ đề + làm lại. */
function dayDialog(d, dayStr) {
  const info = d.calendar.days.find(x => x.day === dayStr);
  const isToday = dayStr === d.day, isPast = dayStr < d.day;
  const sets = info?.sets || [];
  const row = s => {
    const stTag = s.status === 'done' ? tag(`Đã làm · ${num(s.score)}`, 'ok') : s.status === 'doing' ? tag('Đang làm', 'warn') : tag('Chưa làm', '');
    if (!isToday && !isPast) return html`<li><div class="grow"><b>${s.subject}</b><span class="sub">${s.title}</span></div><span class="mut sm">Chưa tới ngày</span></li>`;
    if (isToday) return html`<li><div class="grow"><b>${s.subject}</b><span class="sub">${s.title}</span></div>${stTag}${s.status === 'done' ? html`<a class="btn min" href="#/ket-qua/${s.attempt_id}" data-x>Xem kết quả</a>` : s.status === 'doing' ? html`<a class="btn min pri" href="#/lam-bai/${s.attempt_id}" data-x>Tiếp tục</a>` : s.branches?.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min pri" data-a="start" data-set="${s.set_id}" data-branch="${b}">${BRANCH_NAME[b] || b}</button>`)}</span>` : html`<button class="btn min pri" data-a="start" data-set="${s.set_id}">Bắt đầu</button>`}</li>`;
    return html`<li><div class="grow"><b>${s.subject}</b><span class="sub">${s.title}</span></div>${stTag}${s.status === 'done' ? html`<a class="btn min" href="#/ket-qua/${s.attempt_id}" data-x>Xem kết quả</a>` : ''}${s.branches?.length === 2 ? html`<span class="row">${s.branches.map(b => html`<button class="btn min" data-a="redo" data-set="${s.set_id}" data-branch="${b}">Làm lại · ${BRANCH_NAME[b] || b}</button>`)}</span>` : html`<button class="btn min" data-a="redo" data-set="${s.set_id}">Làm lại</button>`}</li>`;
  };
  modal({
    title: 'Ngày ' + dayStr.split('-').reverse().join('/'), foot: false,
    body: sets.length ? html`<ul class="list today-daily">${sets.map(row)}</ul><p class="mut sm">Làm lại đề ngày cũ được ghi là Luyện tập, không tính hạng và chuỗi.</p>` : html`<p class="mut">Ngày này chưa có đề.</p>`,
    acts: {
      start: async (a, e, dg) => { dg.close(); if (a.dataset.branch) return branchConfirm(a.dataset.set, a.dataset.branch); await startDaily(a.dataset.set); },
      redo: async (a, e, dg) => { dg.close(); const r = await api('redoDaily', { set_id: a.dataset.set, branch: a.dataset.branch || undefined }); GO('#/lam-bai/' + r.id); },
    },
  });
}

export async function today(m) {
  const [d, s] = await Promise.all([api('todayData').catch(() => null), api('streak').catch(() => null)]);
  if (!d) {
    put(m, html`${head('Hôm nay', 'Không tải được dữ liệu hôm nay.')}${empty('Không tải được', 'Kiểm tra mạng rồi thử lại.', html`<button class="btn pri" data-a="retry">Thử lại</button>`)}`);
    return { retry: () => reload() };
  }
  const first = st.me?.name?.split(' ').at(-1) || '';
  const hour = new Date(Date.now() + 7 * 36e5).getUTCHours();
  const greet = hour < 11 ? 'Chào buổi sáng' : hour < 13 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const examLine = d.exam ? (d.exam.daysLeft === 0 ? 'Hôm nay là ngày thi!' : `Còn ${d.exam.daysLeft} ngày đến kỳ thi${d.exam.official ? '' : ' (dự kiến)'}`) : '';
  put(m, html`${head(`${greet}${first ? ', ' + first : ''}`, `${d.weekday}, ${d.date}${examLine ? ' · ' + examLine : ''}`)}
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
    catch (e) { d = null; err = e.message || 'Không tải được bảng xếp hạng.'; }
  };
  const moveHtml = mv => mv === 'new' ? html`<span class="rank-mv new" title="Mới lên bảng">Mới</span>`
    : mv > 0 ? html`<span class="rank-mv up" title="Tăng hạng so với kỳ trước">▲ ${mv}</span>`
    : mv < 0 ? html`<span class="rank-mv down" title="Giảm hạng so với kỳ trước">▼ ${-mv}</span>`
    : html`<span class="rank-mv" title="Giữ nguyên hạng">–</span>`;
  const rowHtml = r => html`<li><span class="rank-n">${r.rank}</span><span class="rank-av">${avatarSvg(r.avatar)}</span><span class="grow"><b>${r.name}${r.self ? ' (em)' : ''}</b><span class="sub">${r.days} ngày đã làm · ${r.inClass ? 'Cùng lớp' : 'Ngoài lớp'}</span></span>${moveHtml(r.move)}<b>${r.points} điểm</b></li>`;
  const render = () => {
    if (err) return put(m, html`${head('Xếp hạng', 'Không tải được bảng xếp hạng.')}${empty('Không tải được', err, html`<button class="btn pri" data-a="retry">Thử lại</button>`)}`);
    if (!d) return put(m, html`${head('Xếp hạng', '')}<div class="card"><p class="mut">Đang tải bảng xếp hạng…</p></div>`);
    const boardSeg = html`<div class="row mb" style="flex-wrap:wrap;gap:8px">${seg([['daily', 'Làm đề'], ...(d.goldenAvailable ? [['golden', 'Chăm học']] : [])], board, 'board')}<span class="mut sm">${board === 'daily' ? 'Điểm Đề hôm nay cộng dồn theo kỳ.' : 'Điểm tích lũy Bảng vàng trong kỳ.'}</span></div>`;
    const scopeSeg = teacher
      ? (d.classes?.length > 1 ? html`<label class="f" style="min-width:180px"><span>Lớp</span><select data-change="classSel" aria-label="Chọn lớp">${opts(d.classes.map(c => [c.id, c.name]), classId)}</select></label>` : '')
      : seg([['class', 'Lớp của em'], ['grade', 'Khối'], ['school', 'Toàn trường']], scope, 'scope');
    const podium = d.podium.length === 3 ? html`<div class="rank-podium" role="list" aria-label="Ba hạng đầu">${[d.podium[1], d.podium[0], d.podium[2]].map((r, i) => html`<div class="rank-pod ${i === 1 ? 'first' : ''}" role="listitem"><span class="rank-pod-n">${r.rank}</span><span class="rank-av big">${avatarSvg(r.avatar)}</span><b>${r.name}</b><span class="sub">${r.points} điểm · ${r.days} ngày</span>${moveHtml(r.move)}</div>`)}</div>` : '';
    const list = d.list.length ? html`<ul class="list rank-list">${d.list.map(rowHtml)}</ul>` : '';
    const above = d.above.length ? html`<div class="card"><h2>Hai bạn liền trên em</h2><ul class="list rank-list">${d.above.map(rowHtml)}</ul></div>` : '';
    const meCard = teacher ? html`<div class="card"><h2>${d.className ? 'Lớp ' + d.className : 'Bảng xếp hạng'}</h2><p class="mut">${d.total} học sinh có điểm trong kỳ này.</p><p class="mut sm">Giáo viên và quản trị viên không vào bảng — chỉ xem để theo dõi lớp.</p></div>`
      : d.me?.rank ? html`<div class="card"><h2>Vị trí của em</h2><p class="streak-num"><b>${d.me.rank}</b><span>hạng · ${d.me.points} điểm · ${d.me.days} ngày đã làm</span></p><p class="mut">${d.me.move === 'new' ? 'Em mới lên bảng kỳ này.' : d.me.move > 0 ? `Tăng ${d.me.move} hạng so với kỳ trước.` : d.me.move < 0 ? `Giảm ${-d.me.move} hạng so với kỳ trước.` : 'Giữ nguyên hạng so với kỳ trước.'}</p><p class="mut">${d.me.toNext !== null ? `Còn ${d.me.toNext} điểm nữa để lên một hạng.` : d.me.toNextDays !== null ? `Em bằng điểm bạn trên — làm thêm ${d.me.toNextDays} ngày nữa để vượt lên.` : 'Em đang dẫn đầu bảng này.'}</p>${d.me.visible ? '' : html`<p class="note">Em đã tắt hiển thị tên mình — chỉ mình em thấy hạng này.</p>`}<div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn pri" data-a="today">Làm đề hôm nay</button><button class="btn" data-a="optOut" data-hidden="${d.optOut ? '0' : '1'}">${d.optOut ? 'Bật hiển thị tên em' : 'Tắt hiển thị tên em'}</button></div></div>`
      : html`<div class="card"><h2>Vị trí của em</h2><p class="mut">Em chưa có kết quả trong kỳ này. Làm đề hôm nay để lên bảng nhé.</p><div class="row"><button class="btn pri" data-a="today">Làm đề hôm nay</button></div></div>`;
    const explain = board === 'daily'
      ? 'Bảng Làm đề cộng điểm Đề hôm nay trong kỳ (mỗi đề tối đa 10 điểm). Bằng điểm thì em làm nhiều ngày hơn đứng trên; vẫn bằng thì đồng hạng. Bảng không xét ai làm nhanh hơn.'
      : 'Bảng Chăm học cộng điểm tích lũy Bảng vàng trong kỳ: điểm danh, đọc học liệu, làm đề nghiêm túc, ôn câu sai, câu hỏi hay được thầy/cô đánh dấu. Xem chi tiết ở Bảng vàng.';
    put(m, html`${head('Xếp hạng', d.periodLabel)}
      ${boardSeg}
      <div class="today-grid">
        <div class="span-l">
          <div class="card"><div class="row sp" style="flex-wrap:wrap;gap:8px"><h2>${d.scope === 'class' ? 'Lớp ' + (d.className || 'của em') : d.scope === 'grade' ? 'Khối ' + d.grade : 'Toàn trường'}</h2><div class="row" style="flex-wrap:wrap;gap:8px">${scopeSeg}${seg([['day', 'Hôm nay'], ['week', 'Tuần này'], ['month', 'Tháng này'], ['semester', 'Học kỳ']], period, 'period')}</div></div>
          ${d.notice ? html`<p class="note">${d.notice}</p>` : ''}
          ${podium}${list}
          ${!d.podium.length && !d.list.length && !d.notice ? html`<p class="mut">Chưa có bảng để hiện. Thử đổi kỳ hoặc phạm vi khác.</p>` : ''}
          </div>
          ${above}
        </div>
        <div class="span-r">${meCard}
          <div class="card"><h2>Cách tính điểm</h2><p class="mut sm">${explain}</p><p class="mut sm">Trong lớp hiện họ tên; ngoài lớp chỉ hiện biệt danh hoặc “Học sinh lớp N”. Em có thể tắt hiển thị tên mình mà vẫn thấy hạng của mình.</p></div>
        </div>
      </div>`);
  };
  await load(); render();
  return {
    board: async b => { board = b.dataset.k; await load(); render(); },
    period: async b => { period = b.dataset.k; await load(); render(); },
    scope: async b => { scope = b.dataset.k; classId = ''; await load(); render(); },
    classSel: async el => { classId = el.value; await load(); render(); },
    optOut: async b => { const hidden = b.dataset.hidden === '1'; await api('rankOptOut', { hidden }); toast(hidden ? 'Đã tắt hiển thị tên em trên bảng.' : 'Đã bật hiển thị tên em trên bảng.'); await load(); render(); },
    today: () => GO('#/hom-nay'),
    retry: async () => { await load(); render(); },
  };
}

/* ================= Trang Hôm nay — giáo viên + quản trị đề hôm nay (phần 5) ================= */
const vnDayStr = (ts = Date.now()) => new Date(ts + 7 * 36e5).toISOString().slice(0, 10);
const vnAdd = (d, n) => { const [y, mo, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, dd) + n * 864e5).toISOString().slice(0, 10); };
const fmtD = d => d ? d.split('-').reverse().join('/') : '';

export async function teacherToday(m) {
  let d, err = null;
  const load = async () => { try { d = await api('teacherToday'); err = null; } catch (e) { err = e; } };
  const render = () => {
    if (!d) { put(m, html`${head('Hôm nay', 'Không tải được dữ liệu hôm nay.')}${empty('Không tải được', err?.message || 'Kiểm tra mạng rồi thử lại.', html`<button class="btn pri" data-a="retry">Thử lại</button>`)}`); return; }
    const expiring = [...d.expiringToday.contests.map(c => ({ ...c, kind: 'Kỳ thi', href: '#/ky-thi/' + c.id, at: c.close_at })), ...d.expiringToday.essays.map(e => ({ ...e, kind: 'Tự luận', href: '#/tu-luan/' + e.id, at: e.due }))];
    const poolShort = d.pool.flatMap(p => p.days.filter(x => x.short).map(x => `${p.subject} · Khối ${p.grade} · ${fmtD(x.day)}`));
    put(m, html`${head('Hôm nay', `${d.weekday} · ${d.date}${d.isAdmin ? ' · Quản trị viên' : ''}`)}
    <div class="today-grid"><div class="span-l">
      <div class="card"><div class="row sp"><h2>Kỳ thi đang diễn ra</h2><a href="#/ky-thi">Tất cả</a></div>
        ${d.openContests.length ? html`<ul class="list">${d.openContests.slice(0, 6).map(c => html`<li><div class="grow"><a href="#/ky-thi/${c.id}">${c.title}</a><span class="sub">${c.class_name || ''}${c.code ? ' · Mã ' + c.code : ''}</span></div><span class="mut sm">${c.done}/${c.members} đã nộp${c.doing ? ' · ' + c.doing + ' đang làm' : ''}</span></li>`)}</ul>` : empty('Chưa có kỳ thi nào đang mở', 'Chọn một đề và giao cho lớp để bắt đầu.', html`<a class="btn pri" href="#/ky-thi/moi">Giao bài</a>`)}
      </div>
      <div class="card"><h2>Hết hạn hôm nay</h2>
        ${expiring.length ? html`<ul class="list">${expiring.map(x => html`<li><div class="grow"><a href="${x.href}">${x.title}</a><span class="sub">${x.kind}${x.class_name ? ' · ' + x.class_name : ''}</span></div><span class="mut sm">${dt(x.at)}</span></li>`)}</ul>` : html`<p class="mut">Không có bài nào hết hạn hôm nay.</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>Bài tự luận chờ chấm</h2><a href="#/tu-luan">Tất cả</a></div>
        ${d.essaysPending.length ? html`<ul class="list">${d.essaysPending.map(e => html`<li><div class="grow"><a href="#/tu-luan/${e.id}">${e.title}</a><span class="sub">${e.class_name} · đã nộp ${e.subs} bài</span></div><b>Còn ${e.pending} bài</b></li>`)}</ul>` : html`<p class="mut">Không có bài tự luận nào chờ chấm.</p>`}
      </div>
      <div class="card"><h2>Học sinh chờ duyệt</h2>
        ${d.pending.length || d.pendingUsers ? html`${d.pending.length ? html`<ul class="list">${d.pending.map(p => html`<li><div class="grow"><b>${p.name}</b><span class="sub">Xin vào lớp ${p.class_name}</span></div><a class="btn min" href="#/lop-hoc/${p.class_id}?tab=hs">Duyệt</a></li>`)}</ul>` : ''}${d.pendingUsers ? html`<p class="note warn"><a href="#/nguoi-dung">${d.pendingUsers} tài khoản chờ duyệt</a></p>` : ''}` : html`<p class="mut">Không có học sinh nào chờ duyệt.</p>`}
      </div>
    </div><div class="span-r">
      <div class="card"><div class="row sp"><h2>Đề hôm nay theo lớp</h2><a href="#/de-hom-nay">Quản trị đề</a></div>
        ${d.dailyByClass.length ? html`<ul class="list">${d.dailyByClass.map(c => html`<li><div class="grow"><b>${c.class_name}</b><span class="sub">Khối ${c.grade} · ${c.sets ? c.sets + ' môn có đề' : 'chưa có đề hôm nay'}</span></div><b>${c.done}/${c.members} em</b></li>`)}</ul>` : html`<p class="mut">Thầy/cô chưa phụ trách lớp nào. Tạo lớp rồi giao đề hôm nay cho lớp.</p>`}
      </div>
      <div class="card"><h2>Vắng từ 5 ngày trở lên</h2>
        ${d.absent.length ? html`<ul class="list">${d.absent.slice(0, 10).map(a => html`<li><div class="grow"><b>${a.name}</b><span class="sub">${a.class_name}${a.last ? ' · học gần nhất ' + fmtD(a.last) : ' · chưa học buổi nào'}</span></div><b>Vắng ${a.days} ngày</b></li>`)}</ul>${d.absent.length > 10 ? html`<p class="mut sm">Và ${d.absent.length - 10} em nữa.</p>` : ''}` : html`<p class="mut">Không có em nào vắng từ 5 ngày trở lên.</p>`}
      </div>
      <div class="card"><h2>Câu sai nhiều nhất hôm nay</h2>
        ${d.mostMissed ? html`<p><b>${d.mostMissed.text}</b></p><p class="mut">Sai ${d.mostMissed.wrong}/${d.mostMissed.total} lượt (${Math.round(d.mostMissed.rate * 100)}%) · Khối ${d.mostMissed.grade}</p>` : html`<p class="mut">Chưa có lượt làm đề hôm nay để thống kê.</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>Ngân hàng câu đề hôm nay</h2><a href="#/de-hom-nay">Quản trị đề</a></div>
        ${d.pool.length ? html`<ul class="list">${d.pool.map(p => html`<li><div class="grow"><b>${p.subject} · Khối ${p.grade}</b><span class="sub">${p.pool} câu trong ngân hàng · ${p.days.filter(x => x.has).length}/8 ngày đã có đề</span></div>${p.days.some(x => x.short) ? tag('Thiếu câu', 'warn') : ''}</li>`)}</ul>${poolShort.length ? html`<p class="note warn">Thiếu câu: ${poolShort.join('; ')}.</p>` : ''}` : html`<p class="mut">Chưa có câu nào trong ngân hàng đề hôm nay. Vào trang quản trị đề để đánh dấu câu.</p>`}
      </div>
      ${d.isAdmin ? html`<div class="card"><h2>Ngày thi &amp; hiện đáp án</h2><p class="mut">Ngày thi: ${d.exam.date ? fmtD(d.exam.date) + (d.exam.official ? ' (chính thức)' : ' (dự kiến)') : 'chưa nhập'}.</p><p class="mut">Hiện đáp án đề hôm nay sau 21:00: ${d.revealAfter21 ? 'đang bật' : 'đang tắt'}.</p><a class="btn" href="#/de-hom-nay">Đổi trong trang quản trị đề</a></div>` : ''}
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
    if (!status) { put(m, html`${head('Đề hôm nay', 'Ngân hàng câu, xem trước và đổi câu 7 ngày tới.')}${empty('Không tải được', err?.message || 'Kiểm tra mạng rồi thử lại.', html`<button class="btn pri" data-a="retry">Thử lại</button>`)}`); return; }
    const pairs = status.map(p => [p.subject_id + '|' + p.grade, `${p.subject} · Khối ${p.grade}`]);
    const exams = (library?.exams || []).filter(e => e.count > 0);
    put(m, html`${head('Đề hôm nay', 'Ngân hàng câu, xem trước và đổi câu 7 ngày tới.')}
    ${isAdmin ? html`<div class="card"><h2>Ngày thi &amp; hiện đáp án</h2>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>Ngày thi (đếm ngược trang Hôm nay)</span><input type="date" data-change="examDateCh" value="${edDate}"></label>
        <label class="f"><span>&nbsp;</span><span class="row"><input type="checkbox" data-change="examOfficialCh" ${edOfficial ? 'checked' : ''}> Ngày chính thức (không tick = dự kiến)</span></label>
        <button class="btn pri" data-a="saveExamDate">Lưu ngày thi</button>
      </div>
      <p class="mut sm">Chưa nhập ngày thi thì dòng đếm ngược trên trang Hôm nay sẽ ẩn.</p>
      <label class="row"><input type="checkbox" data-change="revealCh" ${reveal.after21 ? 'checked' : ''}> Hiện đáp án đề hôm nay sau 21:00 (trước 21:00 học sinh chỉ thấy điểm)</label>
    </div>` : ''}
    <div class="card"><h2>Ngân hàng câu</h2>
      ${status.length ? html`<ul class="list">${status.map(p => html`<li><div class="grow"><b>${p.subject} · Khối ${p.grade}</b><span class="sub">${p.pool} câu trong ngân hàng · ${p.days.filter(x => x.has).length}/8 ngày đã có đề${p.days.some(x => x.short) ? ' · thiếu câu ngày ' + p.days.filter(x => x.short).map(x => fmtD(x.day)).join(', ') : ''}</span></div>${p.days.some(x => x.short) ? tag('Thiếu câu', 'warn') : tag('Đủ câu', 'ok')}</li>`)}</ul>` : html`<p class="mut">Chưa có câu nào trong ngân hàng đề hôm nay. Chọn một đề bên dưới rồi đánh dấu câu "Dùng cho đề hôm nay".</p>`}
    </div>
    <div class="card"><h2>Đánh dấu câu cho đề hôm nay</h2>
      ${exams.length ? html`<label class="f" style="max-width:420px"><span>Đề của thầy/cô</span><select data-change="examSel" aria-label="Chọn đề">${opts([['', '— Chọn đề —'], ...exams.map(e => [e.id, `${e.title} · ${e.subject || subjName(e.subject_id)} · Khối ${e.grade} · ${e.count} câu${e.status === 'ready' ? '' : ' (bản nháp)'}`])], examId)}</select></label>
      ${pool ? html`${pool.questions.length ? html`<ul class="list today-daily t5-pool">${pool.questions.map(q => html`<li><div class="grow"><b>${q.text}</b><span class="sub">${TYPE[q.type] || q.type}${q.branch !== 'common' ? ' · ' + (q.branch === 'ICT' ? 'Tin học ứng dụng' : 'Khoa học máy tính') : ''}${q.usable ? '' : ' · ' + q.problems.join('; ')}</span></div>${q.inPool ? html`<button class="btn min" data-a="togglePool" data-qid="${q.id}" data-in="1">Bỏ đánh dấu</button>` : html`<button class="btn min pri" data-a="togglePool" data-qid="${q.id}" data-in="0" ${q.usable ? '' : 'disabled'}>Dùng cho đề hôm nay</button>`}</li>`)}</ul>` : html`<p class="mut">Đề này chưa có câu hỏi nào.</p>`}` : ''}` : html`<p class="mut">${isAdmin ? 'Quản trị viên không có đề riêng — giáo viên đánh dấu câu trong đề của mình; quản trị vẫn xem trước và đổi câu ở mục dưới.' : 'Thầy/cô chưa có đề nào có câu hỏi. Soạn đề rồi quay lại đây đánh dấu câu.'}</p>`}
    </div>
    <div class="card"><h2>Xem trước &amp; đổi câu 7 ngày tới</h2>
      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:end">
        <label class="f" style="min-width:180px"><span>Môn</span><select data-change="prevSubj" aria-label="Chọn môn">${opts(pairs.map(([k, t]) => [k, t]), prevSubj + '|' + prevGrade)}</select></label>
        <label class="f"><span>Ngày</span><select data-change="prevDay" aria-label="Chọn ngày">${opts(Array.from({ length: 7 }, (_, i) => { const d = vnAdd(vnDayStr(), i + 1); return [d, fmtD(d)]; }), prevDay)}</select></label>
      </div>
      ${prev ? (prev.set ? html`<p class="mut">${prev.set.title} · ${prev.set.questions.length} câu · ${prev.set.duration} phút</p><ul class="list today-daily t5-pool">${prev.set.questions.map((q, i) => html`<li><div class="grow"><b>${i + 1}. ${q.text}</b><span class="sub">${TYPE[q.type] || q.type}${q.branch !== 'common' ? ' · ' + q.branch : ''} · Đáp án: ${q.type === 'mc' ? (q.options?.[q.answer] ?? '') : q.type === 'tf' ? 'Đúng/Sai' : q.answer ?? ''}${q.explain ? ' · ' + q.explain : ''}</span></div><button class="btn min" data-a="swap" data-qid="${q.id}">Đổi câu</button></li>`)}</ul>` : html`<p class="note warn">Ngày ${fmtD(prev.day)} chưa có đề (${subjName(prev.subject_id)} · Khối ${prev.grade}) — ngân hàng chưa đủ câu hoặc câu đã dùng trong 30 ngày. Thêm câu vào ngân hàng rồi quay lại.</p>`) : html`<p class="mut">Đang tải bản xem trước…</p>`}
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
      toast(wasIn ? 'Đã bỏ đánh dấu câu.' : 'Đã đánh dấu câu cho đề hôm nay.');
      await loadPool(); render();
    },
    prevSubj: async el => { const [s, g] = el.value.split('|'); prevSubj = s; prevGrade = g; await refreshPrev(); },
    prevDay: async el => { prevDay = el.value; await refreshPrev(); },
    examDateCh: el => { edDate = el.value; },
    examOfficialCh: el => { edOfficial = el.checked; },
    saveExamDate: async () => { if (!edDate) { toast('Chọn ngày thi trước đã.', true); return; } await api('setExamDate', { date: edDate, official: edOfficial }); toast('Đã lưu ngày thi.'); examDate = { date: edDate, official: edOfficial }; },
    revealCh: async el => { await api('setDailyReveal', { after21: el.checked }); reveal.after21 = el.checked; toast(el.checked ? 'Đã bật hiện đáp án sau 21:00.' : 'Đã tắt hiện đáp án sau 21:00.'); },
    swap: async b => {
      const oldQid = b.dataset.qid;
      const cands = (await api('dailyCandidates', { day: prevDay, subject_id: prevSubj, grade: Number(prevGrade) })).filter(q => (q.branch || 'common') === (prev.set.questions.find(x => x.id === oldQid)?.branch || 'common'));
      if (!cands.length) { toast('Không còn câu ứng viên cùng nhánh để đổi.', true); return; }
      modal({
        title: 'Đổi câu', okText: '', foot: false,
        body: html`<p class="mut">Chọn câu thay thế (cùng nhánh, chưa dùng trong 30 ngày):</p><ul class="list">${cands.map(q => html`<li><div class="grow"><b>${q.text}</b><span class="sub">${TYPE[q.type] || q.type}${q.explain ? ' · ' + q.explain : ''}</span></div><button class="btn min pri" data-a="pick" data-qid="${q.id}">Chọn</button></li>`)}</ul>`,
        acts: {
          pick: async (btn, e, dlg) => {
            await api('dailySwap', { day: prevDay, subject_id: prevSubj, grade: Number(prevGrade), old_qid: oldQid, new_qid: btn.dataset.qid });
            toast('Đã đổi câu.'); dlg.close(); await refreshPrev();
          },
        },
      });
    },
  };
}
