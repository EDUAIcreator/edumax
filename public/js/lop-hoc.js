/* ================= Lớp học — phần (a) =================
 * Danh sách lớp + đầu trang lớp + tab Tổng quan (giáo viên và học sinh).
 * Chỉ chứa phần (a): các tab khác (Bài tập, Học sinh, Bảng điểm…) vẫn dùng
 * nội dung cũ trong teacher.js. Màu/biểu tượng của lớp: 8 màu + 10 icon từ
 * bộ ic() sẵn có (không emoji); màu mặc định suy ra từ khối/tên khi lớp
 * chưa chọn (danh sách CLASS_ICONS phải khớp server/api.mjs).
 * QR vào lớp: qr.js tự viết trong repo, không thêm thư viện. */
import { $, esc, html, put, api, ic, tag, num, dt, day, fold, empty, toast, copy, modal, raw } from './core.js';
import { t, tStr } from './i18n.js';
/* Chuỗi thường từ t() để nối chuỗi/ghép chuỗi (join, +): t() ở HEAD trả
 * chuỗi; bản refactor song ngữ trong cây làm việc trả đối tượng Raw — lấy
 * .s khi cần chuỗi. Trong template html`` thì dùng t() trực tiếp. */
const ts = (k, v) => { const r = t(k, v); return typeof r === 'string' ? r : r.s; };
import { qrSvg } from './qr.js';
import { avatarHtml } from './avatar.js';
import { streakCardHtml } from './streak-ui.js';

/* 8 màu lớp: chỉ làm điểm nhấn (dải màu + chip icon), không tô cả trang. */
export const CLASS_COLORS = [
  { name: 'Mực xanh', band: '#1d4e89', soft: '#e6eef8', ink: '#1d4e89' },
  { name: 'Xanh ngọc', band: '#0d6978', soft: '#e2f2f4', ink: '#0d6978' },
  { name: 'Xanh lá', band: '#1f6b4f', soft: '#e2f2ea', ink: '#1f6b4f' },
  { name: 'Tím', band: '#5a45a0', soft: '#ece8f7', ink: '#5a45a0' },
  { name: 'Hồng', band: '#a3315c', soft: '#f9e6ee', ink: '#a3315c' },
  { name: 'Cam', band: '#e4572e', soft: '#fdeee7', ink: '#c2410c' },
  { name: 'Vàng nâu', band: '#8a5700', soft: '#fdf1da', ink: '#8a5700' },
  { name: 'Xám đá', band: '#566274', soft: '#eef1f5', ink: '#566274' },
];
export const CLASS_ICONS = ['book', 'pen', 'cal', 'bank', 'chat', 'star', 'flag', 'users', 'img', 'tag'];
export const CLASS_ICON_LABELS = { book: 'Sách', pen: 'Bút', cal: 'Lịch', bank: 'Trường', chat: 'Thảo luận', star: 'Nổi bật', flag: 'Mục tiêu', users: 'Nhóm', img: 'Mỹ thuật', tag: 'Nhãn' };

/* Màu mặc định khi lớp chưa chọn: theo khối, rồi theo tên (băm ổn định). */
export const classColorIdx = c => {
  if (Number.isInteger(c.color) && c.color >= 0 && c.color < 8) return c.color;
  if (Number.isInteger(c.grade)) return ((c.grade % 8) + 8) % 8;
  let h = 0; for (const ch of String(c.name || '')) h = (h * 31 + ch.codePointAt(0)) % 8;
  return h;
};
export const classColor = c => CLASS_COLORS[classColorIdx(c)];
export const classIconName = c => CLASS_ICONS.includes(c.icon) ? c.icon : 'cls';
export const joinUrl = code => `https://edumax.id.vn/#/lop-hoc?code=${code}`;
/* Năm học của lớp: cột school_year đã lưu thắng (tính năng 1); chưa có
 *  thì suy ra từ ngày tạo lớp: năm học bắt đầu 01/09 (vd tạo 12/2026 →
 *  2026–2027). */
export const schoolYearOf = c => {
  if (c && String(c.school_year || '').trim()) return String(c.school_year).trim();
  const d = new Date((c.created || Date.now()) + 7 * 36e5), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const start = m >= 9 ? y : y - 1;
  return `${start}–${start + 1}`;
};
/* Khối ghi trong tên lớp ("10A1" → 10, "A1" → null) — dùng cho cảnh báo
 *  tên/khối lệch (tính năng 1): chỉ cảnh báo, không tự sửa tên. */
export const nameGradeOf = name => {
  const m = String(name || '').match(/(?:^|\D)(6|7|8|9|10|11|12)(?!\d)/);
  return m ? +m[1] : null;
};
export const nameGradeMismatch = (name, grade) => { const g = nameGradeOf(name); return grade !== null && grade !== undefined && grade !== '' && g !== null && g !== +grade; };
export const gradeLabel = g => (g === null || g === undefined || g === '' ? ts('khoilop.grade_unspecified') : ts('core.grade', { grade: g }));
/* Năm học kế tiếp ("2026–2027" → "2027–2028"). */
export const nextSchoolYear = y => {
  const m = String(y || '').match(/(\d{4})\D+(\d{4})/);
  if (!m) return y || '';
  const s = +m[1] + 1;
  return `${s}–${s + 1}`;
};

/* ---------- Thẻ lớp (danh sách) ---------- */
const avStack = c => (c.avatars || []).length ? html`<span class="lh-avs">${c.avatars.map(a => html`<span class="lh-av">${avatarHtml(a, 28)}</span>`)}</span>` : '';
const dueLine = c => {
  if (!c.nextDue) return '';
  const days = Math.max(0, Math.round((c.nextDue.close_at - Date.now()) / 864e5));
  return html`<p class="lh-due">${days === 0 ? t('class.due_today', { title: esc(c.nextDue.title) }) : t('class.due_soon', { title: esc(c.nextDue.title), days })}</p>`;
};
const todoLine = c => {
  const bits = [];
  if (c.pending) bits.push(ts('class.waiting_approval', { count: c.pending }));
  /* --- Bài chờ chấm (27/12): số trên thẻ bấm được, mở trang Chờ chấm đã
   * lọc theo lớp này. --- */
  if (c.pendingGrade) bits.push(html`<a href="#/cho-cham?class=${c.id}">${ts('class.waiting_grading', { count: c.pendingGrade })}</a>`);
  return bits.length ? html`<p class="lh-todo">${bits.flatMap((b, i) => i ? [raw(' · '), b] : [b])}</p>` : html`<p class="lh-todo ok">${t('class.all_done')}</p>`;
};
export const classCardHtml = (c, role) => {
  const col = classColor(c);
  return html`<article class="card lh-card">
    <a class="lh-band" href="${c.mine === 'pending' ? '#/lop-hoc' : '#/lop-hoc/' + c.id}" style="--band:${col.band};--band-soft:${col.soft};--band-ink:${col.ink}" aria-label="${c.name}">
      <span class="lh-ic">${ic(classIconName(c))}</span>
      <span class="lh-band-tx"><b>${c.name}</b><small>${c.school || ''}${c.school && c.grade ? ' · ' : ''}${c.grade ? 'Khối ' + c.grade : ''}</small></span>
      ${c.mine === 'pending' ? tag('Chờ duyệt', 'warn') : ''}
    </a>
    <div class="lh-body">
      <div class="lh-stats"><span><b>${c.students}</b>${t('class.students')}</span><span><b>${c.open ?? c.contests}</b>${t('class.open_assignments')}</span><span><b>${c.avg === null || c.avg === undefined ? '—' : num(c.avg)}</b>${t('class.avg')}</span></div>
      <div class="row sp"><span class="lh-teacher">${avatarHtml(c.teacher_avatar, 24)}<span>${c.teacher}</span></span>${avStack(c)}</div>
      ${role === 'student' ? dueLine(c) : todoLine(c)}
      <div class="row sp"><span class="mut sm">${t('class.school_year', { year: schoolYearOf(c) })}${c.code ? html` · <span class="mono">${c.code}</span>` : ''}</span>
      <span class="row"><button type="button" class="ic" data-a="pin" data-i="${c.id}" aria-pressed="${!!c.pinned}" aria-label="${c.pinned ? t('class.unpin') : t('class.pin')}" title="${c.pinned ? t('class.unpin') : t('class.pin')}">${ic('star')}</button>
      ${role === 'student' ? html`<a class="btn min pri" href="#/lop-hoc/${c.id}">${t('class.enter')}</a>` : html`<a class="btn min" href="#/lop-hoc/${c.id}">Mở lớp</a>`}</span></div>
    </div>
  </article>`;
};
export const classRowHtml = (c, role) => {
  const col = classColor(c);
  return html`<article class="card lh-row">
    <a class="lh-ic" href="${c.mine === 'pending' ? '#/lop-hoc' : '#/lop-hoc/' + c.id}" style="--band:${col.band};--band-soft:${col.soft}" aria-label="${c.name}">${ic(classIconName(c))}</a>
    <div class="grow"><a href="#/lop-hoc/${c.id}"><b>${c.name}</b></a><span class="sub">${c.school || ''}${c.school && c.grade ? ' · ' : ''}${c.grade ? 'Khối ' + c.grade : ''} · ${t('class.school_year', { year: schoolYearOf(c) })}</span>${role === 'student' ? dueLine(c) : todoLine(c)}</div>
    <div class="lh-stats"><span><b>${c.students}</b>${t('class.students')}</span><span><b>${c.open ?? c.contests}</b>${t('class.open_assignments')}</span><span><b>${c.avg === null || c.avg === undefined ? '—' : num(c.avg)}</b>${t('class.avg')}</span></div>
    <button type="button" class="ic" data-a="pin" data-i="${c.id}" aria-pressed="${!!c.pinned}" aria-label="${c.pinned ? t('class.unpin') : t('class.pin')}" title="${c.pinned ? t('class.unpin') : t('class.pin')}">${ic('star')}</button>
  </article>`;
};

/* ---------- Đầu trang lớp (gọn dưới 160px) ---------- */
export const classHeaderHtml = (c, s) => {
  const col = classColor(c);
  return html`<div class="lh-head" style="--band:${col.band};--band-soft:${col.soft}">
    <span class="lh-ic lg">${ic(classIconName(c))}</span>
    <div class="grow"><h1>${c.name}</h1><p class="mut">${[c.school, c.grade && 'Khối ' + c.grade, ts('class.students_count', { count: c.count }), ts('class.teacher_label') + ': ' + c.teacher].filter(Boolean).join(' · ')}</p>${c.descr ? html`<p class="mut sm lh-descr">${c.descr}</p>` : ''}</div>
    <div class="lh-head-r">
      ${c.code ? html`<div class="lh-code"><small>${t('class.class_code')}</small><span class="mono">${c.code}</span><span class="row"><button type="button" class="btn min" data-a="copy">${t('class.copy_code')}</button><button type="button" class="btn min" data-a="qr">QR</button></span></div>` : ''}
      ${!s ? html`<button type="button" class="btn" data-a="preview">${t('teacher.xem_nhu_hoc_sinh')}</button><a class="btn pri" href="#/ky-thi/moi?class=${c.id}">${t('class.assign')}</a><button type="button" class="btn" data-a="more">${t('class.more')} ${ic('down')}</button>` : ''}
    </div>
  </div>
  <div class="lh-bar" id="lhBar"><span class="lh-ic sm">${ic(classIconName(c))}</span><b class="grow">${c.name}</b><span id="lhBarTabs"></span></div>`;
};
export const showQr = c => modal({
  title: t('class.qr_title', { name: esc(c.name) }), cancel: t('common.close'),
  body: html`<div style="text-align:center">${raw(qrSvg(joinUrl(c.code), 220))}</div><p class="mut" style="text-align:center">${t('class.qr_hint', { code: c.code })}</p><p style="text-align:center"><a href="${joinUrl(c.code)}">${joinUrl(c.code)}</a></p>`,
});

/* ---------- Tab Tổng quan ---------- */
const retryBlock = (key, err) => html`<div class="card"><p class="mut">${t('class.load_error')}${err ? ' ' + err.message : ''}</p><button class="btn" data-a="ovRetry" data-k="${key}">${t('class.retry')}</button></div>`;
const statBox = (label, value, sub) => html`<div><span>${label}</span><b>${value}</b>${sub ? html`<small>${sub}</small>` : ''}</div>`;
export const overviewTeacherHtml = o => {
  const done = x => x.members ? Math.min(100, Math.round(x.done / x.members * 100)) : 0;
  return html`<div class="lh-ov">
    <div>
      <div class="card"><div class="row sp"><h2>${t('class.todo')}</h2></div>
        ${o.todo.pending || o.todo.pendingGrade || o.todo.pendingLeft || o.todo.expiringToday ? html`<ul class="list">
          ${o.todo.pending ? html`<li><div class="grow"><a href="#/lop-hoc/${o.class.id}?tab=hs"><b>${t('class.todo_pending', { count: o.todo.pending })}</b></a><span class="sub">Duyệt trong tab Học sinh.</span></div>${tag(o.todo.pending + '', 'warn')}</li>` : ''}
          ${o.todo.pendingGrade ? html`<li><div class="grow"><a href="#/cho-cham?class=${o.class.id}"><b>${t('class.todo_grading', { count: o.todo.pendingGrade })}</b></a><span class="sub">Bài tự luận và trắc nghiệm đã nộp chưa có điểm.</span></div>${tag(o.todo.pendingGrade + '', 'warn')}</li>` : ''}
          ${o.todo.pendingLeft ? html`<li><div class="grow"><a href="#/cho-cham?class=${o.class.id}&left=1"><b>${t('class.todo_left', { count: o.todo.pendingLeft })}</b></a></div>${tag(o.todo.pendingLeft + '', 'warn')}</li>` : ''}
          ${o.todo.expiringToday ? html`<li><div class="grow"><b>${t('class.todo_expiring', { count: o.todo.expiringToday })}</b><span class="sub">Nhắc học sinh nộp trước giờ đóng.</span></div>${tag(o.todo.expiringToday + '', 'warn')}</li>` : ''}
        </ul>` : html`<p class="mut">${t('class.todo_empty')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('class.open_now')}</h2><a href="#/lop-hoc/${o.class.id}?tab=bai">Tất cả</a></div>
        ${o.open.length ? html`<ul class="list">${o.open.map(x => html`<li><div class="grow"><a href="#/ky-thi/${x.id}"><b>${x.title}</b></a><span class="sub">${x.close_at ? 'Hạn ' + dt(x.close_at) : 'Không hạn đóng'} · ${x.done}/${x.members} đã nộp</span><div class="prog"><i style="width:${done(x)}%"></i></div></div><b>${done(x)}%</b></li>`)}</ul>` : empty(t('class.open_empty'), t('class.open_empty_sub'), html`<a class="btn pri" href="#/ky-thi/moi?class=${o.class.id}">${t('class.assign')}</a>`)}
      </div>
      <div class="card"><div class="row sp"><h2>${t('class.class_news')}</h2></div>
        ${o.notices.length ? html`<ul class="list">${o.notices.map(x => html`<li><div class="grow"><b>${x.title}</b><span class="sub">${dt(x.created)}</span><span class="sub">${x.body}</span></div></li>`)}</ul>` : html`<p class="mut">${t('class.news_empty')}</p>`}
      </div>
    </div>
    <aside>
      <div class="card"><div class="stats lh-stats4">
        ${statBox(t('class.today_in'), o.stats.today)}
        ${statBox(t('class.submit_rate'), o.stats.submitRate === null ? '—' : Math.round(o.stats.submitRate * 100) + '%')}
        ${statBox(t('class.avg'), o.stats.avg === null ? '—' : num(o.stats.avg))}
        ${statBox(t('class.attention'), o.stats.attention)}
      </div></div>
      <div class="card"><div class="row sp"><h2>${t('class.week_schedule')}</h2><a href="#/lich-thi">Lịch thi</a></div>
        ${o.week.length ? html`<ul class="list">${o.week.map(s => html`<li><div class="grow"><a href="#/lich-thi/${s.key}">${s.title}</a><span class="sub">${s.class_name || ''} · ${day(s.start_at)} · ${new Date(s.start_at).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}</span></div></li>`)}</ul>` : html`<p class="mut">${t('class.week_empty')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('class.attention')}</h2><a href="#/lop-hoc/${o.class.id}?tab=chuyencan">Chuyên cần</a></div>
        ${o.attention.length ? html`<ul class="list">${o.attention.map(x => html`<li><div class="grow"><a href="#/lop-hoc/${o.class.id}?tab=chuyencan"><b>${x.name}</b></a><span class="sub">${x.reasons.join(' · ')}</span></div></li>`)}</ul>` : html`<p class="mut">${t('class.attention_empty')}</p>`}
      </div>
    </aside>
  </div>`;
};
export const overviewStudentHtml = o => {
  const next = o.next;
  return html`<div class="lh-ov stu">
    <div>
      <div class="card lh-next"><h2>${t('class.next_action')}</h2>
        ${next ? html`<p><b>${next.title}</b></p><p class="mut">${(next.my_close ?? next.close_at) ? tStr('daily.han_nop', { date: dt(next.my_close ?? next.close_at) }) : tStr('daily.khong_han_dong')} · ${next.mine.done}/${next.sets.length} bộ đề đã làm</p><a class="btn pri" href="${next.mine.doing ? '#/lam-bai/' + next.mine.doing : '#/vao-thi/' + next.code}">${next.mine.doing ? 'Làm tiếp' : next.mine.done >= next.sets.length ? t('teacher.lam_lai') : 'Làm bài ngay'}</a>`
          : empty(t('class.next_empty'), t('class.next_empty_sub'), html`<a class="btn" href="#/luyen-de">Luyện đề</a>`)}
      </div>
      <div class="card"><div class="row sp"><h2>${t('class.due_list')}</h2><a href="#/lop-hoc/${o.class.id}?tab=bai">Tất cả bài</a></div>
        ${o.due.length ? html`<ul class="list">${o.due.map(x => html`<li><div class="grow"><a href="#/vao-thi/${x.code}"><b>${x.title}</b></a><span class="sub">${(x.my_close ?? x.close_at) ? tStr('daily.han_nop', { date: dt(x.my_close ?? x.close_at) }) : tStr('daily.khong_han_dong')}</span></div>${x.mine.doing ? tag('Đang làm dở', 'warn') : x.mine.done >= x.sets.length ? tag(tStr('teacher.nhom_da_nop') + (x.attemptsLeft > 0 ? ' · ' + tStr('teacher.con_luot', { count: x.attemptsLeft }) : ''), 'ok') : tag('Chưa làm', '')}</li>`)}</ul>` : html`<p class="mut">${t('class.next_empty')}</p>`}
      </div>
      <div class="card"><div class="row sp"><h2>${t('class.new_notices')}</h2></div>
        ${o.notices.length ? html`<ul class="list">${o.notices.map(x => html`<li><div class="grow"><b>${x.title}</b><span class="sub">${dt(x.created)}</span><span class="sub">${x.body}</span></div></li>`)}</ul>` : html`<p class="mut">${t('class.news_empty')}</p>`}
      </div>
    </div>
    <aside>
      <div class="card"><h2>${t('class.my_progress')}</h2>
        <div class="stats lh-stats4">${statBox('Bài đã làm', `${o.mine.done}/${o.mine.sets}`)}${statBox(t('class.avg'), o.mine.avg === null ? '—' : num(o.mine.avg))}</div>
        ${o.mine.sets ? html`<div class="prog"><i style="width:${Math.min(100, Math.round(o.mine.done / o.mine.sets * 100))}%"></i></div>` : ''}
      </div>
      <div class="card"><h2>${t('class.my_streak')}</h2>${raw(streakCardHtml({ today: o.streak.today, studied: o.streak.studied, current: o.streak.current, longest: o.streak.longest, total: o.streak.total, state: o.streak.state, week: o.streak.week, badges: [], newBadges: [], next: o.streak.next }, '', { pace: false }))}</div>
    </aside>
  </div>`;
};
/* Tải tab Tổng quan có lỗi riêng + nút Thử lại (không làm hỏng các tab khác). */
export async function loadOverview(id, box) {
  put(box, html`<div class="sk" style="height:180px"></div><div class="sk" style="height:120px"></div>`);
  try {
    const o = await api('classOverview', { id });
    put(box, o.role === 'teacher' ? overviewTeacherHtml(o) : overviewStudentHtml(o));
    return o;
  } catch (e) {
    put(box, retryBlock('ov', e));
    return null;
  }
}
export const retryOverview = async (id, box) => loadOverview(id, box);

/* ================= Điều chỉnh khối lớp — lên lớp cuối năm (tính năng 1) =================
 *  Wizard một hộp thoại, hai bước: (1) chọn lớp → (2) xem trước từng lớp
 *  (tên mới sửa được, học sinh bỏ chọn thì ở lại lớp cũ) → xác nhận.
 *  Lớp 12 chỉ lưu trữ, không tạo lớp mới. Học sinh đang làm bài thi thì
 *  lớp đó bị chặn ở bước xem trước. Bài làm + điểm giữ nguyên (gắn với
 *  tài khoản, không gắn với lớp). */
const promotePickBody = list => html`<p class="mut">${t('khoilop.pick_hint')}</p>
  <div class="kl-pick">${list.map(c => html`<label class="chk kl-pick-row"><input type="checkbox" name="cls:${c.id}" ${c.grade === null || c.grade === undefined ? 'disabled' : 'checked'}><span><b>${c.name}</b> <span class="mut sm">· ${gradeLabel(c.grade)} · ${t('class.school_year', { year: schoolYearOf(c) })} · ${ts('class.students_count', { count: c.students })}</span>${c.grade === null || c.grade === undefined ? html`<br><span class="mut sm">${t('khoilop.no_grade_note')}</span>` : ''}${c.grade >= 12 ? html`<br><span class="mut sm">${t('khoilop.grade12_note')}</span>` : ''}</span></label>`)}</div>`;
const promotePreviewBody = pv => html`<p class="note">${t('khoilop.preview_note')}</p>
  ${pv.items.map(it => it.blocked ? html`<div class="card kl-pv"><div class="row sp"><b>${it.old.name}</b>${tag(t('khoilop.blocked'), 'warn')}</div><p class="mut sm">${it.blocked}</p></div>`
    : it.archive_only ? html`<div class="card kl-pv"><div class="row sp"><b>${it.old.name}</b>${tag(t('khoilop.archived_only'), '')}</div><p class="mut sm">${t('khoilop.grade12_note')} · ${ts('class.students_count', { count: it.students.length })}</p><input type="hidden" name="arc:${it.old.id}" value="1"></div>`
    : html`<div class="card kl-pv">
      <div class="row sp"><b>${it.old.name}</b><span class="mut sm">${gradeLabel(it.old.grade)} → ${gradeLabel(it.new_grade)}</span></div>
      <div class="fg"><label class="f"><span>${t('khoilop.new_name')}</span><input name="nm:${it.old.id}" value="${it.new_name}" maxlength="80"></label>
      <label class="f"><span>${t('khoilop.new_year')}</span><input name="yr:${it.old.id}" value="${it.new_year}" maxlength="9"></label></div>
      <p class="mut sm">${t('khoilop.exclude_hint')}</p>
      <div class="kl-students">${it.students.map(s => html`<label class="chk"><input type="checkbox" name="mv:${it.old.id}:${s.id}" checked><span>${s.name} <span class="mut sm">${s.username}</span></span></label>`)}</div>
      <p class="mut sm">${ts('class.students_count', { count: it.students.length })}</p>
    </div>`)}
  <p><button type="button" class="btn min" data-a="back">← ${t('khoilop.back')}</button></p>`;
export function openPromoteWizard(list, onDone) {
  const act = list.filter(c => !c.archived);
  if (!act.length) { toast(ts('khoilop.no_classes'), true); return; }
  let phase = 1, pv = null, dlg = null;
  const body = () => phase === 1 ? promotePickBody(act) : promotePreviewBody(pv);
  dlg = modal({
    title: tStr('khoilop.title'), wide: true, okText: tStr('khoilop.preview'),
    body: body(),
    acts: {
      back: () => { phase = 1; pv = null; put($('.bd', dlg), body()); const b = $('footer .pri', dlg); if (b) b.textContent = tStr('khoilop.preview'); },
    },
    ok: async d => {
      if (phase === 1) {
        const ids = act.filter(c => d['cls:' + c.id]).map(c => c.id);
        if (!ids.length) { toast(ts('khoilop.pick_none'), true); return false; }
        pv = await api('promotePreview', { class_ids: ids });
        phase = 2; put($('.bd', dlg), body());
        const b = $('footer .pri', dlg); if (b) b.textContent = tStr('khoilop.confirm');
        return false;
      }
      const items = [];
      for (const it of pv.items) {
        if (it.blocked) continue;
        if (it.archive_only) { items.push({ old_id: it.old.id, new_name: null, excluded: [] }); continue; }
        const moved = it.students.filter(s => d['mv:' + it.old.id + ':' + s.id]);
        items.push({ old_id: it.old.id, new_name: d['nm:' + it.old.id], school_year: d['yr:' + it.old.id], excluded: it.students.filter(s => !moved.includes(s)).map(s => s.id) });
      }
      if (!items.length) { toast(ts('khoilop.pick_none'), true); return false; }
      const r = await api('promoteClasses', { items });
      toast(ts('khoilop.done', { count: r.items.length }));
      if (onDone) onDone(r);
    },
  });
  return dlg;
}
/* Lịch sử lên lớp + hoàn tác trong 7 ngày (tính năng 1). */
export async function openPromoteHistory(onDone) {
  const h = await api('promoteHistory', {});
  const dlg = modal({
    title: tStr('khoilop.history'), wide: true, cancel: tStr('common.close'), ok: null,
    body: html`${h.items.length ? html`<div class="kl-hist">${h.items.map(p => html`<div class="card"><div class="row sp"><b>${day(p.created)}</b><span>${p.undone ? tag(t('khoilop.undone'), '') : p.can_undo ? tag(ts('khoilop.undo_until', { date: day(p.expires_at) }), 'warn') : tag(t('khoilop.undo_expired'), '')}</span></div>
      <ul class="list">${p.summary.map(s => html`<li><div class="grow"><b>${s.old_name} → ${s.new_name || tStr('khoilop.archived_only')}</b><span class="sub">${ts('khoilop.move_count', { moved: s.moved, stayed: s.stayed })}${s.archived_old ? ' · ' + tStr('khoilop.old_archived') : ''}</span></div></li>`)}</ul>
      ${p.can_undo ? html`<button type="button" class="btn" data-a="undo" data-i="${p.id}">${t('khoilop.undo')}</button>` : ''}</div>`)}</div>` : html`<p class="mut">${t('khoilop.no_history')}</p>`}`,
    acts: {
      undo: async b => {
        const r = await api('undoPromotion', { id: b.dataset.i });
        toast(ts('khoilop.undo_done'));
        if (r.kept_new?.length) toast(ts('khoilop.undo_kept', { names: r.kept_new.join(', ') }), true);
        dlg.close();
        if (onDone) onDone();
      },
    },
  });
  return dlg;
}
