// Bảng vàng người học — giao diện thẻ trang tổng quan + lịch sử điểm (phần 2).
// Ảnh đại diện là 8 hình mẫu vẽ bằng SVG (không dùng ảnh thật của học sinh).
// Khung ảnh đổi màu theo mốc điểm tích lũy: Đồng 20 · Bạc 100 · Vàng 300 ·
// Kim cương 1.000. Không có voucher, không có đề VIP.
import { html, api, modal, toast, reload, put, raw, $, $$, st } from './core.js';
import { t, tStr, fmtScore, fmtDate } from './i18n.js';
/* Huy hiệu: nhãn cố định theo key (server/streak.mjs BADGES). */
const badgeLbl = b => tStr('streak.badge.' + b.key + '.label') || b.label;

export const AVATARS = [
  { key: 'ca-heo', label: 'Cá heo', bg: '#0154AB' },
  { key: 'sao-bien', label: 'Sao biển', bg: '#E4572E' },
  { key: 'rua', label: 'Rùa biển', bg: '#2E7D5B' },
  { key: 'ca', label: 'Cá', bg: '#0E7490' },
  { key: 'so', label: 'Sò', bg: '#9333EA' },
  { key: 'ngoc-trai', label: 'Ngọc trai', bg: '#DB2777' },
  { key: 'thuyen', label: 'Thuyền giấy', bg: '#CA8A04' },
  { key: 'mat-troi', label: 'Mặt trời', bg: '#EA580C' },
];
const GLYPH = {
  'ca-heo': '<path d="M4 16c2-5 6-8 11-8 3 0 5 1 6 3l2-1c-1 3-3 5-6 6l3 2c-2 2-5 3-8 3-5 0-8-2-8-5z" fill="#fff"/><circle cx="15" cy="10" r="1" fill="#0154AB"/>',
  'sao-bien': '<path d="M12 3l2.5 6.5L21 10l-5 4.5L17.5 21 12 17.5 6.5 21 8 14.5 3 10l6.5-.5z" fill="#fff"/>',
  'rua': '<circle cx="12" cy="13" r="7" fill="#fff"/><circle cx="12" cy="13" r="4" fill="none" stroke="#2E7D5B" stroke-width="1.5"/><circle cx="20" cy="9" r="2.5" fill="#fff"/>',
  'ca': '<ellipse cx="10" cy="12" rx="7" ry="4.5" fill="#fff"/><path d="M16 12l6-4v8z" fill="#fff"/><circle cx="7" cy="11" r="1" fill="#0E7490"/>',
  'so': '<path d="M4 14a8 8 0 0 1 16 0z" fill="#fff"/><path d="M12 14V6M8 14l-2-6M16 14l2-6" stroke="#9333EA" stroke-width="1.2"/><rect x="3" y="14" width="18" height="2.5" rx="1" fill="#fff"/>',
  'ngoc-trai': '<circle cx="12" cy="10" r="4.5" fill="#fff"/><path d="M4 15c2 3 5 4 8 4s6-1 8-4z" fill="#fff"/>',
  'thuyen': '<path d="M12 4v9l6 4V8z" fill="#fff"/><path d="M11 4L6 13h5z" fill="#fff" opacity=".7"/><path d="M4 17h16l-2.5 4h-11z" fill="#fff"/>',
  'mat-troi': '<circle cx="12" cy="12" r="5" fill="#fff"/><g stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.5 4.5l2 2M17.5 17.5l2 2M19.5 4.5l-2 2M6.5 17.5l-2 2"/></g>',
};
export function avatarSvg(key, frameColor) {
  const a = AVATARS.find(x => x.key === key) || AVATARS[0];
  const ring = frameColor ? `<circle cx="12" cy="12" r="10.5" fill="none" stroke="${frameColor}" stroke-width="2.5"/>` : '';
  return raw(`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${a.bg}"/>${GLYPH[a.key]}${ring}</svg>`);
}
export const frameLabel = f => f.tier ? tStr('golden.frame_name', { label: f.label }) : tStr('golden.no_frame');

/** Thẻ Bảng vàng ở trang tổng quan học sinh. g = kết quả api('goldenMine'). */
export function goldenCard(g) {
  if (!g) return '';
  const badges = (g.badges || []).map(b => html`<span class="gold-badge" title="${b.desc}" lang="vi" data-user-content><span class="gold-badge-ring" style="--ring:${b.ring}"></span>${b.label}</span>`);
  return html`<div class="card gold-card">
    <div class="gold-head"><h2>${t('golden.board_title')}</h2><span class="gold-frame" style="--fc:${g.frame.color}">${frameLabel(g.frame)}</span></div>
    <div class="gold-nums"><div><b>${g.total}</b><span>${t('golden.points_label')}</span></div><div><b>+${g.today}</b><span>${t('golden.today_lc')}</span></div></div>
    <p class="mut">${t('golden.points_note')}</p>
    ${badges.length ? html`<div class="gold-badges">${badges}</div>` : ''}
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="btn" data-a="attend" ${g.attended ? 'disabled' : ''}>${g.attended ? tStr('golden.attended_today') : tStr('golden.attend_today_plus')}</button>
      <button class="btn soft" data-a="goldenHistory">${t('golden.why_points')}</button>
    </div>
  </div>`;
}
const KIND_DOT = { attendance: 'var(--p)', material: 'var(--ok)', exam: 'var(--p)', mistake: 'var(--warn)', goodq: 'var(--warn)', revoke: 'var(--bad)' };
const KIND_TXT = { attendance: 'golden.how_attend', material: 'golden.how_material', exam: 'golden.how_exam', mistake: 'golden.how_mistake', goodq: 'golden.how_goodq', revoke: 'golden.how_revoke' };
/* Nhãn mức điểm trong form quản trị: máy chủ gửi kèm nhãn VI (d[3]); dịch ở client theo khóa này, giữ d[3] làm dự phòng. */
const RATE_TXT = { attendance: 'golden.how_attend', material: 'golden.how_material', exam: 'golden.how_exam', mistake: 'golden.how_mistake', goodq: 'golden.how_goodq', material_daily_max: 'golden.rate_material_max', goodq_daily_max: 'golden.rate_goodq_max', daily_cap: 'golden.rate_daily_cap' };
export function historyHtml(list, total) {
  if (!list.length) return html`<p class="mut">${t('golden.no_points_yet')}</p>`;
  return html`<p class="mut">${t('golden.total_label')} <b>${total}</b> ${t('golden.points_suffix')}</p><ul class="gold-hist">${list.map(r => html`<li><span class="gold-dot" style="--dc:${KIND_DOT[r.kind] || 'var(--mut)'}"></span><span class="gold-hist-label">${KIND_TXT[r.kind] ? tStr(KIND_TXT[r.kind]) : html`<span lang="vi" data-user-content>${r.label}</span>`}${r.reason ? html` — <span lang="vi" data-user-content>${r.reason}</span>` : ''}</span><span class="mut">${fmtDate(r.day)}</span><b class="${r.points > 0 ? 'ok' : 'bad'}">${r.points > 0 ? '+' : ''}${r.points}</b></li>`)}</ul>`;
}
export async function goldenHistory() {
  const h = await api('goldenHistory').catch(e => { toast(e.message || tStr('golden.history_load_fail')); return null; });
  if (!h) return;
  modal({ title: tStr('golden.why_points'), body: historyHtml(h.list, h.total), cancel: tStr('common.close'), ok: null });
}
export async function attend() {
  const r = await api('goldenAttend').catch(e => { toast(e.message || tStr('golden.attend_fail')); return null; });
  if (!r) return;
  if (r.awarded > 0) { toast(tStr('golden.attend_toast', { awarded: r.awarded, total: r.total })); if (r.newBadges?.length) toast(tStr('golden.new_badge', { badge: badgeLbl(r.newBadges[0]) })); }
  else toast(tStr('golden.already_attended'));
  reload();
}

/* ================= Phần 5: riêng tư =================
   Mặc định KHÔNG công khai. Trang này chỉ để học sinh tự bật/tắt và xem trước
   đúng những gì người khác sẽ thấy: biệt danh, ảnh đại diện mẫu, điểm. */
export function privacySection(p) {
  if (!p) return '';
  return html`<div class="card gold-privacy">
    <h2>${t('golden.privacy_title')}</h2>
    <p class="mut">${t('golden.privacy_intro_a')} <b>${t('golden.nickname_word')}</b>, <b>${t('golden.avatar_word')}</b> ${t('golden.and_word')} <b>${t('golden.points_word')}</b> ${t('golden.privacy_intro_b')}</p>
    <label class="f"><span>${t('golden.nickname_label')}</span>
      <input id="gnick" maxlength="20" value="${p.nickname || ''}" placeholder="${tStr('golden.nickname_example')}" autocomplete="off"></label>
    <p class="mut sm">${t('golden.nickname_rules')}</p>
    <div class="row"><button class="btn" data-a="saveNick">${t('golden.save_nick')}</button></div>
    <p class="lab mt">${t('golden.avatar_label')}</p>
    <div class="gold-avatars">${p.avatars.map(k => html`<button type="button" class="gold-av ${k === p.avatar ? 'sel' : ''}" data-a="pickAvatar" data-av="${k}" aria-pressed="${k === p.avatar}" aria-label="${tStr('golden.choose_avatar', { key: k })}"><span class="gold-av-img">${avatarSvg(k, null)}</span><span>${k}</span></button>`)}</div>
    <label class="gold-switch mt"><input type="checkbox" id="gpub" ${p.public ? 'checked' : ''} data-change="togglePublic">
      <span>${t('golden.show_points')}</span></label>
    <p class="mut sm">${p.public ? (p.visible ? tStr('golden.visible_now') : tStr('golden.visible_hidden')) : tStr('golden.not_visible')}</p>
    <div class="row"><button class="btn soft" data-a="showPreview">${t('golden.preview_btn')}</button></div>
    <div id="goldPrev" class="mt"></div>
    <h3 class="mt">${t('golden.report_title')}</h3>
    <p class="mut sm">${t('golden.report_hint')}</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <input id="grep-nick" placeholder="${tStr('golden.report_nick_ph')}" style="flex:1;min-width:140px" autocomplete="off">
      <input id="grep-reason" placeholder="${tStr('golden.report_reason_ph')}" style="flex:2;min-width:180px" autocomplete="off">
      <button class="btn" data-a="sendReport">${t('golden.send_report')}</button>
    </div>
  </div>`;
}
export function previewCard(v) {
  if (!v || !v.nickname) return html`<p class="mut">${t('golden.pick_nick_first')}</p>`;
  return html`<div class="gold-prev"><span class="gold-av-img">${avatarSvg(v.avatar, v.frame.color)}</span><div><b>${v.nickname}</b><span class="sub">${v.frame.tier ? frameLabel(v.frame) + ' · ' : ''}${v.points} ${t('golden.points_accum', { count: v.points })}</span></div><span class="mut sm">${v.visible ? tStr('golden.showing_public') : tStr('golden.not_showing')}</span></div>`;
}
/* --- Chăm học chỉ đọc với quản trị (mục 3, 28/12): quản trị xem danh
   sách lớp + trạng thái tắt/mở bảng nhưng không có nút đóng/mở (máy chủ
   cũng chặn goldenClassOff với quản trị). Giáo viên vẫn thấy nút ở lớp
   mình dạy. --- */
export function classOffSection(list, globalOff, readOnly = false) {
  if (!list?.length) return '';
  return html`<div class="card"><h2>${t('golden.my_class_board')}</h2>
    ${globalOff ? html`<p class="note warn">${t('golden.admin_off_all')}</p>` : ''}
    <p class="mut sm">${t('golden.class_off_hint')}</p>
    <ul class="list">${list.map(c => html`<li><div class="grow"><b>${c.name}</b><span class="sub">${c.off ? tStr('golden.class_off') : tStr('golden.class_on')}</span></div>${readOnly ? '' : html`<button class="btn min" data-a="goldClassOff" data-i="${c.id}" data-off="${c.off ? 0 : 1}">${c.off ? tStr('golden.reopen_board') : tStr('golden.close_board')}</button>`}</li>`)}</ul>
  </div>`;
}
export async function saveNick() {
  const v = document.querySelector('#gnick')?.value || '';
  const r = await api('goldenSetProfile', { nickname: v }).catch(e => { toast(e.message || tStr('golden.nick_save_fail')); return null; });
  if (!r) return; toast(v.trim() ? tStr('golden.nick_saved') : tStr('golden.nick_deleted')); reload();
}
export async function pickAvatar(el) { await api('goldenSetProfile', { avatar: el.dataset.av }).catch(e => toast(e.message || tStr('golden.avatar_fail'))); reload(); }
export async function togglePublic(el) {
  const r = await api('goldenSetProfile', { public: el.checked }).catch(e => { toast(e.message || tStr('golden.toggle_fail')); el.checked = !el.checked; return null; });
  if (r) toast(r.public ? tStr('golden.public_on') : tStr('golden.public_off'));
  reload();
}
export async function showPreview() {
  const v = await api('goldenPreview').catch(e => { toast(e.message || tStr('golden.preview_fail')); return null; });
  if (!v) return; const box = document.querySelector('#goldPrev'); if (box) put(box, previewCard(v));
}
export async function sendReport() {
  const nick = document.querySelector('#grep-nick')?.value || '', reason = document.querySelector('#grep-reason')?.value || '';
  const r = await api('goldenReport', { nickname: nick, reason }).catch(e => { toast(e.message || tStr('golden.report_fail')); return null; });
  if (r) { toast(tStr('golden.report_sent')); const n = document.querySelector('#grep-nick'), s = document.querySelector('#grep-reason'); if (n) n.value = ''; if (s) s.value = ''; }
}
export async function goldClassOff(el) {
  const off = el.dataset.off === '1';
  await api('goldenClassOff', { class_id: el.dataset.i, off }).catch(e => { toast(e.message || tStr('golden.toggle_fail')); return; });
  toast(off ? tStr('golden.class_off_done') : tStr('golden.class_on_done')); reload();
}

/* ================= Phần 4: bảng trường và lớp =================
   Tab "Bảng xếp hạng" có thêm tab con Cá nhân | Trường. Bảng trường đọc từ
   sổ điểm (server/schools.mjs): mặc định Trung bình, có chế độ Tổng điểm;
   chỉ hiện trường có từ 10 học sinh có điểm. Bấm vào trường xem điểm theo
   khối; danh sách lớp và top lớp chỉ hiện với người trong trường đã đăng
   nhập (lớp có từ 5 em có điểm mới có top). */
function schoolRow(r, mode, period) {
  return html`<li class="gold-row gold-row-school ${r.rank <= 3 ? 'm' + r.rank : ''}">${rankHtml(r.rank)}<span class="gold-nick"><a href="#/bang-vang?ky=${period}&tab=bang&xem=truong&truong=${r.slug}">${r.name}</a>${r.province ? html` <span class="mut sm">· ${r.province}</span>` : ''}</span><span class="mut sm">${t('golden.students_with_points', { count: r.students })}</span><b class="gold-pts">${mode === 'total' ? fmtScore(r.total) : tStr('golden.school_avg_points', { avg: r.avg })}</b></li>`;
}
function schoolDetailHtml(d, period) {
  return html`<div class="row"><a class="btn min" href="#/bang-vang?ky=${period}&tab=bang&xem=truong">${t('golden.all_schools')}</a></div>
  <div class="card"><h2 lang="vi" data-user-content>${d.school.name}</h2><p class="mut">${d.school.province ? html`<span lang="vi" data-user-content>${d.school.province}</span> · ` : ''}${t('golden.school_meta', { students: d.school.students, total: d.school.total })}${d.school.rank ? t('golden.school_rank_avg', { rank: d.school.rank }) : ''}</p>
  <h3>${t('golden.points_by_grade')}</h3>
  ${d.grades.length ? html`<ul class="list">${d.grades.map(g => html`<li><div class="grow"><b>${g.grade ? t('daily.grade_n', { grade: g.grade }) : t('golden.grade_unknown')}</b><span class="sub">${t('golden.grade_meta', { students: g.students, avg: g.avg })}</span></div><b>${t('golden.school_total_points', { points: g.total })}</b></li>`)}</ul>` : html`<p class="mut">${t('golden.no_points_period')}</p>`}
  </div>
  ${d.classes === null ? html`<p class="mut sm">${t('golden.only_school_members')}</p>`
    : d.classes.length ? html`<div class="card"><h2>${t('golden.classes_in_school')}</h2><ul class="list">${d.classes.map(c => html`<li><div class="grow"><b lang="vi" data-user-content>${c.name}</b><span class="sub">${c.grade ? tStr('daily.grade_n', { grade: c.grade }) + ' · ' : ''}${t('golden.class_meta', { students: c.students, total: c.total })}</span>${c.top ? html`<span class="sub">${t('golden.top_class')}</span><span class="gold-top">${c.top.map(tp => html`<span class="gold-top-one"><span class="gold-av-img">${avatarSvg(tp.avatar, tp.frame.color)}</span><span lang="vi" data-user-content>${tp.nickname}</span> · ${t('golden.school_total_points', { points: tp.points })}</span>`)}</span>` : html`<span class="sub">${t('golden.no_top_class')}</span>`}</div></li>`)}</ul></div>`
    : html`<p class="mut">${t('golden.no_classes_points')}</p>`}`;
}
function schoolAdminSection(req, sug, list, merges) {
  return html`<div class="card"><h2>${t('golden.schools_title')}</h2>
    <h3 class="mt">${t('golden.new_school_requests', { count: req.list.filter(r => r.status === 'pending').length })}</h3>
    ${req.list.length ? html`<ul class="list">${req.list.map(r => html`<li><div class="grow"><b lang="vi" data-user-content>${r.name}</b><span class="sub">${r.province ? html`<span lang="vi" data-user-content>${r.province}</span>` : t('golden.no_province')} · <span lang="vi" data-user-content>${r.by_name}</span> · ${t('golden.status_' + r.status)}</span></div>${r.status === 'pending' ? html`<button class="btn min" data-a="decideReq" data-i="${r.id}" data-ok="1">${t('golden.approve_btn')}</button><button class="btn min" data-a="decideReq" data-i="${r.id}" data-ok="0">${t('golden.reject_btn')}</button>` : ''}</li>`)}</ul>` : html`<p class="mut">${t('golden.no_requests')}</p>`}
    <h3 class="mt">${t('golden.typed_unlinked', { count: sug.list.length })}</h3>
    <p class="mut sm">${t('golden.link_hint')}</p>
    ${sug.list.length ? html`<ul class="list">${sug.list.map(r => html`<li><div class="grow"><b lang="vi" data-user-content>${r.text}</b><span class="sub">${t('golden.unlinked_meta', { classes: r.classes, students: r.students })}</span>${r.suggestions.length ? html`<span class="sub">${t('golden.suggest_label')} ${r.suggestions.map(s => s.name + (s.match === 'exact' ? tStr('golden.exact_match') : tStr('golden.near_match'))).join(', ')}</span>` : html`<span class="sub">${t('golden.no_near_match')}</span>`}</div>${r.suggestions.map(s => html`<button class="btn min" data-a="applySug" data-t="${r.text}" data-i="${s.id}">${t('golden.attach_btn')} ${s.name}</button>`)}</li>`)}</ul>` : html`<p class="mut">${t('golden.all_attached')}</p>`}
    <h3 class="mt">${t('golden.merge_schools')}</h3>
    <p class="mut sm">${t('golden.merge_hint')}</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <select id="mergeFrom" aria-label="${tStr('golden.source_school_aria')}">${list.list.map(s => html`<option value="${s.id}">${s.name} (${tStr('golden.students_with_points', { n: s.students })})</option>`)}</select>
      <span aria-hidden="true">→</span>
      <select id="mergeTo" aria-label="${tStr('golden.target_school_aria')}">${list.list.map(s => html`<option value="${s.id}">${s.name} (${tStr('golden.students_with_points', { n: s.students })})</option>`)}</select>
      <button class="btn" data-a="mergePrev">${t('golden.preview_short')}</button>
    </div>
    <div id="mergePrev" class="mt"></div>
    <h3 class="mt">${t('golden.merge_log')}</h3>
    ${merges.list.length ? html`<ul class="list">${merges.list.map(m => html`<li><div class="grow"><b><span lang="vi" data-user-content>${m.from_name}</span> → <span lang="vi" data-user-content>${m.to_name}</span></b><span class="sub"><span lang="vi" data-user-content>${m.by_name}</span> · ${m.undone ? tStr('golden.undone_label') : tStr('golden.active_label')}</span></div>${m.undone ? '' : html`<button class="btn min" data-a="mergeUndo" data-i="${m.id}">${t('golden.undo_btn')}</button>`}</li>`)}</ul>` : html`<p class="mut">${t('golden.no_merges')}</p>`}
  </div>`;
}
/* ================= Hết Bảng vàng — phần 4 ================= */

/* ================= Phần 6: giao diện =================
   Huy chương SVG vẽ riêng cho hạng 1–3 (vòng + ruy băng, số hạng luôn hiện
   trong huy chương, không chỉ dựa vào màu); nút điểm danh hai trạng thái;
   khách bấm điểm danh thì đăng nhập rồi quay lại điểm danh (cờ
   sessionStorage 'gold-attend-after-login', xem student.js home() +
   board()). */
const MEDAL = { 1: '#D4A017', 2: '#8A97A5', 3: '#B07845' };
function medalSvg(rank) {
  const c = MEDAL[rank];
  return raw(`<svg class="gold-medal-svg" viewBox="0 0 32 40" aria-hidden="true"><path d="M10 2 L14 14 L8 16 Z" fill="${c}" opacity=".65"/><path d="M22 2 L18 14 L24 16 Z" fill="${c}" opacity=".65"/><circle cx="16" cy="24" r="12" fill="${c}"/><circle cx="16" cy="24" r="9.5" fill="none" stroke="#fff" stroke-width="1.5" opacity=".7"/><text x="16" y="28.5" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">${rank}</text></svg>`);
}
function rankHtml(rank) {
  if (rank <= 3) return html`<span class="gold-rank gold-medal m${rank}" role="img" aria-label="${tStr('golden.rank_aria', { rank })}">${medalSvg(rank)}</span>`;
  return html`<span class="gold-rank">${rank}</span>`;
}
const ATTEND_FLAG = 'gold-attend-after-login';
export async function attendOrLogin() {
  if (st.me) { await attend(); return; }
  try { sessionStorage.setItem(ATTEND_FLAG, '1'); } catch { }
  location.hash = '#/dang-nhap';
}
function howToHtml(r) {
  const row = (label, val) => html`<li><div class="grow"><b>${label}</b></div>${val === null ? '' : html`<b>+${fmtScore(val)}</b>`}</li>`;
  return html`<ul class="list">
    ${row(tStr('golden.how_attend'), r ? r.attendance : null)}
    ${row(tStr('golden.how_material'), r ? r.material : null)}
    ${row(tStr('golden.how_exam'), r ? r.exam : null)}
    ${row(tStr('golden.how_mistake'), r ? r.mistake : null)}
    ${row(tStr('golden.how_goodq'), r ? r.goodq : null)}
  </ul>
  ${r ? html`<p class="mut">${t('golden.how_max', { mat: r.material_daily_max, goodq: r.goodq_daily_max, cap: r.daily_cap })}</p>`
    : html`<p class="mut">${t('golden.how_rates_login')}</p>`}`;
}
export async function showHowTo() {
  let r = null;
  if (st.me) r = await api('goldenRatesPublic').catch(() => null);
  modal({ title: tStr('golden.how_to_title'), body: howToHtml(r?.rates || null), cancel: tStr('common.close'), ok: null });
}
/* ================= Hết Bảng vàng — phần 6 (helper) ================= */

/* ================= Phần 3: bảng cá nhân =================
   Top 10 theo kỳ (Tuần này mặc định / Tháng này / Tất cả), tuần bắt đầu
   thứ Hai giờ Việt Nam. Bằng điểm thì đồng hạng (1, 2, 2, 4). Học sinh đã
   đăng nhập thấy cả hạng của mình và còn bao nhiêu điểm nữa thì lên hạng
   trên, kể cả ngoài top 10. Không bao giờ hiện ai là cuối bảng. */
const PERIODS = [['week', 'Tuần này'], ['month', 'Tháng này'], ['all', 'Tất cả']];
/* Nhãn kỳ lazy: PERIODS giữ dữ liệu VI gốc, hiển thị qua helper này. */
const PERIOD_KEYS = { week: 'daily.this_week', month: 'daily.this_month', all: 'golden.period_all' };
const periodLbl = k => tStr(PERIOD_KEYS[k]) || PERIODS.find(p => p[0] === k)?.[1] || k;
const GOLD_TABS = role => [
  ['bang', tStr('daily.rank_board')],
  /* --- Gộp Xếp hạng vào Bảng vàng (ĐỢT 1 lỗi 2, 28/12): bảng Chăm học
     cũ (chỉ còn sau khi bỏ "Đề hôm nay") thành tab riêng trong trang này,
     cho cả 3 vai trò — quản trị xem như giáo viên. --- */
  ['cham-hoc', tStr('daily.cham_hoc_tab')],
  ...(role !== 'a' ? [['arena', tStr('arena.board_tab')]] : []),
  ['lich-su', tStr('golden.history')],
  ...(role === 's' ? [['rieng-tu', tStr('golden.privacy_settings')]] : []),
  ...(role !== 's' ? [['lop', tStr('golden.my_class_board')]] : []),
  ...(role === 'a' ? [['quan-tri', tStr('golden.admin_tab')]] : []),
];
function boardRow(r) {
  return html`<li class="gold-row ${r.rank <= 3 ? 'm' + r.rank : ''}">${rankHtml(r.rank)}<span class="gold-av-img" style="--ring:${r.frame.color}">${avatarSvg(r.avatar, r.frame.color)}</span><span class="gold-nick" lang="vi"><b>${r.name || r.nickname}</b>${r.className ? html`<small class="mut" style="display:block;font-weight:400">${r.className}</small>` : ''}</span>${r.frame.tier ? html`<span class="gold-frame" style="--fc:${r.frame.color}">Khung ${r.frame.label}</span>` : ''}<b class="gold-pts">${t('golden.school_total_points', { points: r.points })}</b></li>`;
}
function adminSection(rates, reports, globalOff) {
  return html`<div class="card"><h2>${t('golden.admin_board')}</h2>
    <div class="row"><button class="btn ${globalOff ? '' : 'soft'}" data-a="setGlobal" data-v="${globalOff ? 0 : 1}">${globalOff ? tStr('golden.enable_public') : tStr('golden.disable_public')}</button></div>
    ${globalOff ? html`<p class="note warn">${t('golden.public_off_note')}</p>` : ''}
    <h3 class="mt">${t('golden.rates_title')}</h3>
    <p class="mut sm">${t('golden.rates_hint')}</p>
    <div class="fg">${Object.entries(rates.defs).map(([k, d]) => html`<label class="f"><span>${RATE_TXT[k] ? tStr(RATE_TXT[k]) : d[3]}</span><input type="number" name="r_${k}" value="${rates.rates[k]}" min="${d[1]}" max="${d[2]}"></label>`)}</div>
    <div class="row"><button class="btn" data-a="saveRates">${t('golden.save_rates')}</button></div>
  </div>`;
}
/* --- Đấu trường (phần 1): tab Đấu trường trong Bảng vàng — bảng tuần,
 * trong lớp / trong khối, điểm từ arena_ledger (tách riêng điểm học tập). --- */
function arenaRow(r) {
  return html`<li class="gold-row ${r.rank <= 3 ? 'm' + r.rank : ''}">${rankHtml(r.rank)}<span class="gold-av-img">${avatarSvg(r.avatar, '#1D4E89')}</span><span class="gold-nick">${r.name}</span><span class="arena-rank" style="--rc:${['#5B7FA6', '#1D4E89', '#0D7A5F', '#E4572E', '#B8860B'][r.arenaRank?.index || 0]}">${tStr('arena.rank_' + (r.arenaRank?.key || 'tap-boi').replace(/-/g, '_'))}</span><b class="gold-pts">${r.points} ${t('arena.board_points')}</b></li>`;
}
function arenaTabHtml(d, qs) {
  if (!d) return html`<p class="mut">${t('golden.load_fail')}</p>`;
  const scope = qs.get('pham-vi') === 'khoi' ? 'grade' : 'class';
  const rows = [...(d.podium || []), ...(d.list || [])];
  return html`<div class="card"><h2>${t('arena.board_tab')} · ${d.periodLabel}</h2>
    <div class="seg" role="group" aria-label="${t('arena.board_tab')}"><button data-a="arenaScope" data-k="lop" aria-pressed="${scope === 'class'}">${t('arena.board_scope_class')}</button><button data-a="arenaScope" data-k="khoi" aria-pressed="${scope === 'grade'}">${t('arena.board_scope_grade')}</button></div>
    ${d.classes ? html`<label class="f mt"><span>${t('golden.my_class_board')}</span><select data-change="arenaClass">${d.classes.map(c => html`<option value="${c.id}" ${c.id === d.classId ? 'selected' : ''}>${c.name}</option>`)}</select></label>` : ''}
    ${d.notice ? html`<p class="note">${d.notice}</p>` : ''}
    ${d.me?.rank ? html`<div class="card gold-me"><b>${t('arena.board_me')}: ${d.me.rank}</b> · ${d.me.points} ${t('arena.board_points')}${d.me.toNext !== null ? html` · ${t('golden.points_to_next_rank', { count: d.me.toNext })}` : ''}</div>` : ''}
    ${rows.length ? html`<ol class="gold-list">${rows.map(arenaRow)}</ol><p class="mut sm">${t('golden.top_count', { top: rows.length, total: d.total })}</p>` : html`<p class="mut">${t('arena.board_empty')}</p>`}
    ${d.above?.length ? html`<h3 class="mt">${t('arena.board_me')}</h3><ol class="gold-list">${d.above.map(arenaRow)}</ol>` : ''}
  </div>`;
}
/** Trang Bảng vàng — route #/bang-vang (wiring trong .preview/golden-board/WIRING.md). */
export async function board(m, a, qs) {
  const period = ['week', 'month', 'all'].includes(qs.get('ky')) ? qs.get('ky') : 'week';
  const role = st.me.role[0];
  const tabs = GOLD_TABS(role);
  const tab = tabs.some(([k]) => k === qs.get('tab')) ? qs.get('tab') : 'bang';
  const b = await api('goldenBoard', { period });
  /* --- Bảng vàng (phần 6): trạng thái điểm danh cho nút ở cột trái. --- */
  let mine = null;
  if (role === 's') mine = await api('goldenMine').catch(() => null);
  /* --- Bảng vàng (phần 4): tab con Cá nhân | Trường + chi tiết trường. --- */
  const view = qs.get('xem') === 'truong' ? 'truong' : 'ca-nhan';
  const mode = qs.get('che-do') === 'total' ? 'total' : 'avg';
  const schoolSlug = qs.get('truong') || '';
  let schoolBoard = null, schoolDetail = null;
  if (tab === 'bang' && view === 'truong') {
    if (schoolSlug) schoolDetail = await api('schoolDetail', { slug: schoolSlug, period }).catch(e => { toast(e.message || tStr('golden.open_school_fail')); return null; });
    else schoolBoard = await api('schoolBoard', { period, mode });
  }
  let prof = null, hist = null, classes = null, rates = null, reports = null, schoolReq = null, schoolSug = null, schoolList = null, schoolMerges = null, arenaData = null;
  if (tab === 'arena') arenaData = await api('arenaBoard', { scope: qs.get('pham-vi') === 'khoi' ? 'grade' : 'class', class_id: qs.get('lop') || '' }).catch(e => { toast(e.message || tStr('golden.load_fail')); return null; });
  if (tab === 'rieng-tu') prof = await api('goldenProfile');
  if (tab === 'lich-su') hist = await api('goldenHistory');
  if (tab === 'lop') classes = await api('goldenClassesOff');
  if (tab === 'quan-tri') { rates = await api('goldenRates'); reports = await api('goldenReports'); schoolReq = await api('schoolRequests'); schoolSug = await api('schoolSuggestions'); schoolList = await api('schoolList'); schoolMerges = await api('schoolMerges'); }
  const meCard = role === 's' ? (b.me?.rank
    ? html`<div class="card gold-me"><b>${t('golden.rank_of', { rank: b.me.rank, total: b.total })}</b> · ${t('golden.points_this_period', { count: b.me.points })}${b.me.toNext !== null ? html` · ${t('golden.points_to_next_rank', { count: b.me.toNext })}` : t('golden.leading_board')}.</div>`
    : html`<div class="card gold-me">${t('golden.no_points_yet_period')} <button class="btn min" data-a="attend">${t('golden.attend_today_plus_lc')}</button> ${t('golden.to_start')}</div>`) : '';
  const boardTab = view === 'truong'
    ? html`<div class="seg mt" role="group" aria-label="${tStr('golden.board_by_aria')}"><button data-a="xem" data-k="ca-nhan" aria-pressed="false">${t('golden.view_personal')}</button><button data-a="xem" data-k="truong" aria-pressed="true">${t('golden.view_school')}</button></div>
      ${schoolDetail ? schoolDetailHtml(schoolDetail, period)
        : schoolBoard ? html`<div class="seg mt" role="group" aria-label="${tStr('golden.board_sort_aria')}"><button data-a="cheDo" data-k="avg" aria-pressed="${mode === 'avg'}">${t('golden.sort_avg')}</button><button data-a="cheDo" data-k="total" aria-pressed="${mode === 'total'}">${t('golden.sort_total')}</button></div>
          <p class="mut sm">${t('golden.sort_by')} ${mode === 'total' ? tStr('golden.sort_total_lc') : tStr('golden.sort_avg_per')} ${t('golden.schools_note')}</p>
          ${schoolBoard.schools.length ? html`<ol class="gold-list">${schoolBoard.schools.map(r => schoolRow(r, mode, period))}</ol>` : html`<p class="mut">${t('golden.no_schools_period')}</p>`}`
        : html`<p class="mut">${t('golden.schools_load_fail')}</p>`}`
    : html`<div class="seg mt" role="group" aria-label="${tStr('golden.board_by_aria')}"><button data-a="xem" data-k="ca-nhan" aria-pressed="true">${t('golden.view_personal')}</button><button data-a="xem" data-k="truong" aria-pressed="false">${t('golden.view_school')}</button></div>
      ${meCard}
      ${b.top.length
        ? html`<ol class="gold-list">${b.top.map(boardRow)}</ol><p class="mut sm">${t('golden.top_count', { top: b.top.length, total: b.total })}</p>`
        : html`<p class="mut">${t('golden.no_public_period')}</p>`}`;
  const tabBody = tab === 'bang' ? boardTab
    : tab === 'cham-hoc' ? html`<div id="chamHocBox"></div>`
    : tab === 'arena' ? arenaTabHtml(arenaData, qs)
    : tab === 'lich-su' ? html`<div class="card"><h2>${t('golden.why_points')}</h2>${historyHtml(hist.list, hist.total)}</div>`
    : tab === 'rieng-tu' ? privacySection(prof)
    : tab === 'lop' ? (classes.list.length ? classOffSection(classes.list, classes.globalOff, role === 'a') : html`<div class="card"><h2>${t('golden.my_class_board')}</h2><p class="mut">${t('golden.no_classes_off')}</p></div>`)
    : html`${adminSection(rates, reports, b.globalOff)}${schoolAdminSection(schoolReq, schoolSug, schoolList, schoolMerges)}`;
  /* --- Bảng vàng (phần 6): bố cục 40/60 cho tab Bảng xếp hạng (máy tính);
     điện thoại xếp dọc (xem CSS .gold-layout). Các tab khác giữ nguyên bố
     cục đầy đủ như phần 3 đã duyệt. --- */
  const leftCol = html`<div class="gold-side">
    <h1>${t('golden.board_title')}</h1>
    <p class="mut">${t('golden.board_desc')}</p>
    <p class="mut">${t('golden.how_to_summary')}</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${role === 's' ? html`<button class="btn pri" data-a="attend" ${mine?.attended ? 'disabled' : ''}>${mine?.attended ? tStr('golden.attended_toast') : tStr('golden.attend_today')}</button>` : ''}
      <button class="btn" data-a="howTo">${t('golden.how_to_title')}</button>
    </div>
    <p class="mut sm">${t('golden.school_total_label')} <b>${b.school}</b>.</p>
  </div>`;
  put(m, html`${b.globalOff ? html`<p class="note warn">${t('golden.public_off_banner')}</p>` : ''}
    ${tab === 'bang' ? '' : html`<h1>${t('golden.board_title')}</h1><p class="mut">${t('golden.board_desc')} ${t('golden.school_total', { total: b.school })}</p>`}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" data-a="tab" data-k="${k}" aria-selected="${tab === k}">${l}</button>`)}</div>
    ${tab === 'bang'
      ? html`<div class="gold-layout">${leftCol}<div class="gold-main"><div class="seg" role="group" aria-label="${tStr('golden.period_aria')}">${PERIODS.map(([k]) => html`<button data-a="per" data-k="${k}" aria-pressed="${period === k}">${periodLbl(k)}</button>`)}</div>${boardTab}</div></div>`
      : tabBody}`);
  /* --- Gộp Xếp hạng vào Bảng vàng (ĐỢT 1 lỗi 2, 28/12): tab Chăm học
     vẽ đúng bảng Chăm học cũ (daily.js rankSection — cùng API rankData,
     cùng cách tính điểm, không đụng logic điểm Bảng vàng) trong khung tab;
     các handler của nó (period/scope/classSel/optOut/practice/retry) gộp
     vào H của trang này, không trùng tên handler sẵn có. --- */
  let rankH = {};
  if (tab === 'cham-hoc') {
    const box = document.querySelector('#chamHocBox');
    if (box) { const { rankSection } = await import('./daily.js'); rankH = await rankSection(box); }
  }
  /* --- Bảng vàng (phần 6): khách bấm "Điểm danh hôm nay" rồi đăng nhập
     xong (student.js home() đưa về đây) thì điểm danh ngay một lần. --- */
  let afterLogin = false;
  try { afterLogin = sessionStorage.getItem(ATTEND_FLAG) === '1'; sessionStorage.removeItem(ATTEND_FLAG); } catch { }
  if (afterLogin && role === 's' && mine && !mine.attended) attend();
  return {
    ...rankH,
    per: b2 => { location.hash = '#/bang-vang?ky=' + b2.dataset.k + '&tab=' + tab + (tab === 'bang' && view === 'truong' ? '&xem=truong' : ''); },
    tab: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=' + b2.dataset.k; },
    arenaScope: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=arena&pham-vi=' + b2.dataset.k; },
    arenaClass: el => { location.hash = '#/bang-vang?ky=' + period + '&tab=arena&pham-vi=lop&lop=' + el.value; },
    /* --- Bảng vàng (phần 4): chuyển tab con + quản trị trường. --- */
    xem: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=bang&xem=' + b2.dataset.k; },
    cheDo: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=bang&xem=truong&che-do=' + b2.dataset.k; },
    decideReq: async el => { const r = await api('schoolDecide', { id: el.dataset.i, ok: el.dataset.ok === '1' }).catch(e => { toast(e.message || tStr('golden.decide_fail')); return null; }); if (r) { toast(el.dataset.ok === '1' ? tStr('golden.school_approved') : tStr('golden.school_rejected')); reload(); } },
    applySug: async el => { const r = await api('schoolApplySuggestion', { text: el.dataset.t, school_id: el.dataset.i }).catch(e => { toast(e.message || tStr('golden.link_fail')); return null; }); if (r) { toast(tStr('golden.attached_school', { classes: r.classes })); reload(); } },
    mergePrev: async () => {
      const from = document.querySelector('#mergeFrom')?.value, to = document.querySelector('#mergeTo')?.value;
      if (!from || !to || from === to) { toast(tStr('golden.pick_two_schools'), true); return; }
      const p = await api('schoolMergePreview', { from_id: from, to_id: to }).catch(e => { toast(e.message || tStr('golden.preview_fail')); return null; });
      if (!p) return;
      const box = document.querySelector('#mergePrev'); if (!box) return;
      put(box, html`<div class="card"><p>${t('golden.merge_word')} <b>${p.from.name}</b> ${t('golden.merge_into')} <b>${p.to.name}</b>${t('golden.merge_preview_tail', { users: p.users, classes: p.classes, points: p.points })}</p><div class="row"><button class="btn" data-a="mergeGo" data-f="${from}" data-t="${to}">${t('golden.confirm_merge')}</button></div></div>`);
    },
    mergeGo: async el => { const r = await api('schoolMerge', { from_id: el.dataset.f, to_id: el.dataset.t }).catch(e => { toast(e.message || tStr('golden.merge_fail')); return null; }); if (r) { toast(tStr('golden.merged_toast', { users: r.users, classes: r.classes })); reload(); } },
    mergeUndo: async el => { const r = await api('schoolMergeUndo', { id: el.dataset.i }).catch(e => { toast(e.message || tStr('golden.undo_fail')); return null; }); if (r) { toast(tStr('golden.undone_toast', { users: r.users, classes: r.classes })); reload(); } },
    goldenHistory, attend, attendOrLogin, showHowTo, howTo: () => showHowTo(), saveNick, pickAvatar, togglePublic, showPreview, sendReport, goldClassOff,
    saveRates: async () => {
      const rs = {};
      $$('input[name^="r_"]').forEach(i => { rs[i.name.slice(2)] = Number(i.value); });
      const r = await api('goldenRates', { rates: rs }).catch(e => { toast(e.message || tStr('golden.rates_save_fail')); return null; });
      if (r) { toast(tStr('golden.rates_saved')); reload(); }
    },
    setGlobal: async el => {
      await api('goldenGlobalOff', { off: el.dataset.v === '1' }).catch(e => { toast(e.message || tStr('golden.toggle_fail')); return; });
      toast(el.dataset.v === '1' ? tStr('golden.public_off_done') : tStr('golden.public_on_done')); reload();
    },
  };
}

/* ================= Phần 1: trang chủ công khai =================
   Người chưa đăng nhập mở edumax.id.vn thấy trang này: thanh trên có logo,
   nút Đăng nhập / Đăng ký; giới thiệu ngắn; Bảng vàng (dữ liệu thật từ API
   công khai GET /api/golden-board, không dùng tên giả); tính năng chính;
   chân trang. Không bịa số liệu hay lời khen.
   Wiring (parent áp dụng trong app.js go()): khách ở '/' hoặc hash rỗng thì
   gọi guestHome(app); '#/dang-nhap' vẫn là loginPage, '#/dang-ky' vẫn là
   regPage; người đã đăng nhập giữ nguyên Tổng quan và các route cũ.
   Nút điểm danh/khám phá ở đây tự gắn listener (không dùng H của go(),
   vì go() trả về sớm với khách chưa đăng nhập). */
export async function guestHome(m) {
  let b = null, isAll = false;
  try {
    const r = await fetch('/api/golden-board?period=week'); b = await r.json();
    if (b && Array.isArray(b.top) && b.top.length === 0 && !b.disabled) {
      const r2 = await fetch('/api/golden-board?period=all');
      const b2 = await r2.json();
      if (b2 && Array.isArray(b2.top) && b2.top.length) { b = b2; isAll = true; }
    }
  } catch { b = null; }
  /* API lỗi (vd bị giới hạn 429) trả payload không có top/total: coi như chưa
     tải được để hiện "Không tải được bảng" thay vì vỡ trang (b.top.length). */
  if (!b || !Array.isArray(b.top) || typeof b.total !== 'number') b = null;
  put(m, html`<div class="guest">
    <header class="guest-top"><a class="logo" href="#/"><img src="/logo.png" alt="" width="44" height="44"><span>EduMax<small>${t('app.tagline')}</small></span></a><nav class="guest-nav" aria-label="Tài khoản"><a class="btn" href="#/dang-nhap">${t('auth.login.submit')}</a><a class="btn pri" href="#/dang-ky">${t('golden.register_btn')}</a></nav></header>
    <section class="guest-hero"><h1>${t('golden.hero_title')}</h1><p class="mut">${t('golden.hero_sub')}</p><div class="row" style="flex-wrap:wrap;gap:8px"><a class="btn pri" href="#/dang-nhap">${t('auth.login.submit')}</a><a class="btn" href="#/dang-ky">${t('auth.login.register_link')}</a></div></section>
    <section class="guest-board card" aria-label="Bảng vàng người học"><h2>${t('golden.board_title')}</h2><p class="mut">Vinh danh các học sinh tích cực và có kết quả học tập tốt nhất (hiển thị họ tên và lớp của học sinh, không hiện tên tài khoản).</p>
      ${!b ? html`<p class="mut">${t('golden.load_fail')}</p>`
      : b.disabled ? html`<p class="mut">${t('golden.board_off_short')}</p>`
      : html`${b.top.length ? html`<ol class="gold-list">${b.top.map(boardRow)}</ol><p class="mut sm">Top ${b.top.length} trong ${b.total} học sinh dẫn đầu${isAll ? ' toàn thời gian' : ' tuần này'}.</p>` : html`<p class="mut">Chưa có học sinh nào có điểm trong kỳ này.</p>`}
        <div class="row mt" style="flex-wrap:wrap;gap:8px"><button class="btn pri" id="guestAttend">${t('golden.attend_today')}</button><button class="btn" id="guestHowTo">${t('golden.how_to_title')}</button></div>`}
    </section>
    <section class="guest-feats"><h2>${t('golden.features_title')}</h2><ul class="guest-feat-list">
      <li><b>${t('auth.login.sea_1')}</b><span class="mut">${t('golden.feat_1_desc')}</span></li>
      <li><b>${t('auth.login.sea_3')}</b><span class="mut">${t('golden.feat_2_desc')}</span></li>
      <li><b>${t('golden.board_title')}</b><span class="mut">${t('golden.feat_3_desc')}</span></li>
      <li><b>${t('golden.feat_4')}</b><span class="mut">${t('golden.feat_4_desc')}</span></li>
    </ul></section>
    <footer class="guest-foot">© 2026 EduMax · edumax.id.vn</footer>
  </div>`);
  const at = $('#guestAttend', m), hw = $('#guestHowTo', m);
  if (at) at.addEventListener('click', attendOrLogin);
  if (hw) hw.addEventListener('click', () => showHowTo());
  dispatchEvent(new Event('edumax-guest-home'));
}
/* ================= Hết Bảng vàng — phần 1 ================= */
