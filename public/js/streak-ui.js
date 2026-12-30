// Giao diện chuỗi học tập — cá heo EduMax (phần 1+2).
// Chỉ vẽ bằng SVG + CSS, không thư viện, không GIF. Mọi con số (số ngày,
// tuần, mốc) lấy từ action `streak` của máy chủ (server/streak.mjs) —
// module này KHÔNG tự tính chuỗi, chỉ trình bày. Không phụ thuộc DOM nên
// test được bằng Node thuần (routes.js cũng thuần, chỉ dữ liệu + hàm).
import { url } from './routes.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
import { tStr, tHtml, fmtDate, getLang } from './i18n.js';
import frag from '../i18n/frag.student.js';
/* Dịch qua từ điển; khi test Node chưa tải từ điển thì dùng lại câu tiếng
 * Việt trong fragment làm dự phòng (không viết cứng câu VI trong code). */
const sub = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, n) => { const v = vars[n]; if (v === undefined) return _; return v && v.__edumax_raw === true ? v.s : String(v); });
const pickVi = (k, vars = {}) => { const c = vars.count; if (c !== undefined) { const k1 = c === 1 ? k + '_one' : k + '_other'; if (frag.vi[k1] !== undefined) return frag.vi[k1]; } return frag.vi[k]; };
const th = (k, vars = {}) => tHtml(k, vars) || sub(pickVi(k, vars)?? '', vars);
const ts = (k, vars = {}) => tStr(k, vars) || sub(pickVi(k, vars)?? '', vars);
/* Huy hiệu: nhãn/mô tả cố định theo key (server/streak.mjs BADGES).
   Dịch theo key; chưa có khóa thì giữ nguyên chuỗi máy chủ. */
const badgeLbl = b => ts('streak.badge.' + b.key + '.label') || b.label;
const badgeDesc = b => ts('streak.badge.' + b.key + '.desc') || b.desc;
const TIER_KEYS = ['sleep', 'wake', 'swim', 'break', 'surf', 'king', 'legend'];
const tierName = i => ts('streak.tier.' + TIER_KEYS[i]) || TIERS[i]?.name || '';
const msName = n => tierName(tierOf(n));
const wkLbl = s => ts('streak.wk.' + s) || (WK_META[s] || WK_META.future).lbl;
const wdLbl = i => ts('streak.wd.' + i) || WD[i];
const accLabel = k => ts('streak.acc.' + k) || ACCESSORIES.find(a => a.key === k)?.label || k;
/* Ngày/tháng ngắn cho aria-label tuần: VI "21/12", EN "21 Dec". */
const fmtDM = d => { const s = fmtDate(d); return getLang() === 'en' ? s.replace(/ \d{4}$/, '') : s.slice(0, 5); };

/** 7 dạng cá heo theo số ngày liên tiếp — 7 tên riêng, mốc 0 · 1 · 3 · 7 ·
 * 14 · 30 · 100 ngày: Ngủ (mắt nhắm, chữ Z) → Thức giấc (mặt trời mọc) →
 * Bơi khỏe (bọt nước + vệt bơi) → Bứt phá (nhảy khỏi mặt nước, giọt bắn) →
 * Lướt sóng (ván + kính râm) → Vua biển (vương miện + sao vàng) → Huyền
 * thoại (thiên hà, sao). Mỗi dạng nhìn là phân biệt được. */
export const TIERS = [
  { name: 'Ngủ', grad: ['#E0F2FE', '#BAE6FD'], ink: '#0C4A6E', sub: '#075985', body: ['#38BDF8', '#0284C7'], size: 96, tilt: -4 },
  { name: 'Thức giấc', grad: ['#7DD3FC', '#38BDF8'], ink: '#082F49', sub: '#0C4A6E', body: ['#0284C7', '#0369A1'], size: 108, tilt: -10 },
  { name: 'Bơi khỏe', grad: ['#5EEAD4', '#38BDF8'], ink: '#083344', sub: '#155E75', body: ['#0D9488', '#0369A1'], size: 122, tilt: -16 },
  { name: 'Bứt phá', grad: ['#FDBA74', '#FB7185'], ink: '#431407', sub: '#7C2D12', body: ['#EA580C', '#E11D48'], size: 136, tilt: -28 },
  { name: 'Lướt sóng', grad: ['#C4B5FD', '#F472B6'], ink: '#2E1065', sub: '#4C1D95', body: ['#7C3AED', '#DB2777'], size: 148, tilt: -14 },
  { name: 'Vua biển', grad: ['#FDE68A', '#FB923C'], ink: '#451A03', sub: '#7C2D12', body: ['#D97706', '#EA580C'], size: 160, tilt: -8 },
  { name: 'Huyền thoại', grad: ['#0F172A', '#6D28D9'], ink: '#FFFFFF', sub: '#E9D5FF', body: ['#A5B4FC', '#C084FC'], size: 176, tilt: -20 },
];
export const tierOf = n => { n = Math.max(0, Math.floor(n || 0)); return n === 0 ? 0 : n <= 2 ? 1 : n <= 6 ? 2 : n <= 13 ? 3 : n <= 29 ? 4 : n <= 99 ? 5 : 6; };

/** Mốc ăn mừng: mốc 50 không có huy hiệu riêng trong server/streak.mjs
 * (huy hiệu là 3·7·14·30·60·100) nhưng vẫn là mốc đổi dạng ở phần 3. */
export const MILESTONES = [
  { n: 3, name: 'Bơi khỏe' }, { n: 7, name: 'Bứt phá' }, { n: 14, name: 'Lướt sóng' },
  { n: 30, name: 'Vua biển' }, { n: 50, name: 'Vua biển' }, { n: 100, name: 'Huyền thoại' },
];
export function nextMilestone(current) {
  const next = MILESTONES.find(m => m.n > current) || null;
  const prev = [...MILESTONES].reverse().find(m => m.n <= current) || { n: 0, name: '' };
  return { next, prev, pct: next ? Math.min(100, Math.round((current - prev.n) / (next.n - prev.n) * 100)) : 100 };
}

const SHIELD = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor"/></svg>';
const WK_META = {
  studied: { sym: '✓', cls: 'done', lbl: 'Đã học' },
  rest: { sym: SHIELD, cls: 'shield', lbl: 'Ngày nghỉ tự động' },
  break: { sym: SHIELD, cls: 'shield', lbl: 'Nghỉ lễ' },
  missed: { sym: '✕', cls: 'missed', lbl: 'Bỏ lỡ' },
  today: { sym: '•', cls: 'today', lbl: 'Hôm nay' },
  future: { sym: '·', cls: 'future', lbl: 'Chưa tới' },
};
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const STAR = (x, y, s, f) => `<path d="M0-6 L1.5-1.5 L6 0 L1.5 1.5 L0 6 L-1.5 1.5 L-6 0 L-1.5-1.5 Z" transform="translate(${x} ${y}) scale(${s})" fill="${f}"/>`;

/** Phụ kiện cá heo mở khóa theo chuỗi dài nhất (phần 4 dùng để chọn;
 * phần 3 dùng để vẽ phụ kiện trong hiệu ứng và ảnh thành tích). `need` là
 * số ngày chuỗi dài nhất tối thiểu. Phụ kiện trùng với nét vẽ sẵn của mức
 * (kính ở mức 14–29, vương miện ở 30–99, sao ở 100+) thì không vẽ lại. */
export const ACCESSORIES = [
  { key: 'bubbles', label: 'Bong bóng', need: 3 },
  { key: 'glasses', label: 'Kính râm', need: 14 },
  { key: 'crown', label: 'Vương miện', need: 30 },
  { key: 'stars', label: 'Sao thiên hà', need: 100 },
];
export const unlockedAcc = longest => ACCESSORIES.filter(a => (longest || 0) >= a.need).map(a => a.key);
const ACC_BITS = {
  bubbles: `<circle cx="146" cy="38" r="4" fill="#FFF" opacity=".85"/><circle cx="158" cy="24" r="3" fill="#FFF" opacity=".7"/><circle cx="132" cy="28" r="2.5" fill="#FFF" opacity=".6"/>`,
  glasses: `<rect x="138" y="56" width="36" height="13" rx="6.5" fill="#111827"/><line x1="138" y1="62" x2="126" y2="58" stroke="#111827" stroke-width="2.5" stroke-linecap="round"/>`,
  crown: `<path d="M126 38 L134 14 L145 28 L156 10 L167 26 L176 38 Q151 46 126 38 Z" fill="#FBBF24" stroke="#B45309" stroke-width="1.5" stroke-linejoin="round"/><circle cx="151" cy="29" r="3" fill="#EF4444"/>`,
  stars: `${STAR(30, 30, .8, '#FFF')}${STAR(178, 26, .7, '#FDE68A')}${STAR(186, 110, .6, '#FFF')}`,
};
const ACC_NATIVE = { bubbles: 2, glasses: 4, crown: 5, stars: 6 };

/** Cá heo SVG tự vẽ (viewBox 200×150). `tier` 0–6, `size` là chiều rộng
 * hiển thị (px). `wave: true` giơ vây lên vẫy tay (dùng khi mất chuỗi).
 * `uid` để id gradient không trùng khi nhiều cá heo cùng trang. */
export function dolphinSvg(tier, size, opts = {}) {
  const T = TIERS[tier] || TIERS[0], uid = opts.uid || ('t' + tier), wave = !!opts.wave;
  const [b0, b1] = T.body;
  const eye = tier === 0
    ? `<path d="M146 66 Q152 70 158 66" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>`
    : `<circle cx="152" cy="64" r="4.5" fill="#0F172A"/><circle cx="153.5" cy="62.5" r="1.5" fill="#FFF"/>`;
  const extras = [
    tier === 0 ? `<text x="148" y="36" font-size="17" font-weight="700" fill="#FFF">Z</text><text x="162" y="22" font-size="12" font-weight="700" fill="#FFF">z</text><path d="M18 128 Q34 120 50 128 T82 128 T114 128 T146 128 T178 128" stroke="#FFF" stroke-width="3" fill="none" opacity=".65" stroke-linecap="round"/><path d="M34 140 Q50 132 66 140 T98 140 T130 140 T162 140" stroke="#FFF" stroke-width="3" fill="none" opacity=".4" stroke-linecap="round"/>` : '',
    tier === 1 ? `<circle cx="28" cy="26" r="9" fill="#FDE68A"/><g stroke="#FBBF24" stroke-width="2.5" stroke-linecap="round"><line x1="28" y1="11" x2="28" y2="15"/><line x1="28" y1="37" x2="28" y2="41"/><line x1="13" y1="26" x2="17" y2="26"/><line x1="39" y1="26" x2="43" y2="26"/></g><circle cx="150" cy="30" r="4" fill="#FFF" opacity=".85"/><circle cx="160" cy="18" r="2.5" fill="#FFF" opacity=".6"/>` : '',
    tier === 2 ? `<circle cx="146" cy="38" r="4" fill="#FFF" opacity=".85"/><circle cx="158" cy="24" r="3" fill="#FFF" opacity=".7"/><circle cx="132" cy="28" r="2.5" fill="#FFF" opacity=".6"/><circle cx="120" cy="14" r="2" fill="#FFF" opacity=".5"/><g stroke="#FFF" stroke-width="3" stroke-linecap="round" opacity=".7"><line x1="22" y1="104" x2="40" y2="104"/><line x1="16" y1="116" x2="36" y2="116"/><line x1="26" y1="92" x2="42" y2="92"/></g>` : '',
    tier === 3 ? `<circle cx="60" cy="128" r="4" fill="#BAE6FD"/><circle cx="86" cy="135" r="3" fill="#BAE6FD"/><circle cx="120" cy="130" r="4.5" fill="#BAE6FD"/><circle cx="152" cy="124" r="3" fill="#BAE6FD"/><circle cx="100" cy="120" r="2.5" fill="#FFF" opacity=".8"/>` : '',
    tier === 4 ? `<ellipse cx="100" cy="132" rx="72" ry="7" fill="#F59E0B"/><ellipse cx="100" cy="132" rx="72" ry="7" fill="none" stroke="#B45309" stroke-width="1"/><path d="M18 142 Q34 136 50 142 T82 142 T114 142 T146 142 T178 142" stroke="#FFF" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/><rect x="138" y="56" width="36" height="13" rx="6.5" fill="#111827"/><line x1="138" y1="62" x2="126" y2="58" stroke="#111827" stroke-width="2.5" stroke-linecap="round"/>` : '',
    tier === 5 ? `<path d="M126 38 L134 14 L145 28 L156 10 L167 26 L176 38 Q151 46 126 38 Z" fill="#FBBF24" stroke="#B45309" stroke-width="1.5" stroke-linejoin="round"/><circle cx="151" cy="29" r="3" fill="#EF4444"/>${STAR(28, 28, 1, '#FDE68A')}${STAR(176, 18, .8, '#FDE68A')}${STAR(188, 96, .9, '#FDE68A')}${STAR(20, 116, .8, '#FDE68A')}${STAR(100, 8, .7, '#FDE68A')}` : '',
    tier === 6 ? `${STAR(80, 70, .9, '#FDE68A')}${STAR(120, 58, .7, '#FFF')}${STAR(140, 92, .8, '#FDE68A')}${STAR(95, 96, .6, '#FFF')}${STAR(162, 78, .6, '#FFF')}${STAR(30, 30, .8, '#FFF')}${STAR(178, 26, .7, '#FDE68A')}${STAR(186, 110, .6, '#FFF')}${STAR(14, 120, .7, '#FDE68A')}` : '',
  ].join('');
  const accBits = opts.acc && ACC_NATIVE[opts.acc] !== tier ? (ACC_BITS[opts.acc] || '') : '';
  return `<svg class="stk-dol-svg" width="${size}" height="${Math.round(size * 0.75)}" viewBox="0 0 200 150" role="img" aria-label="${esc(ts('streak.dolphin_aria', { tier: tierName(tier) }))}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="dolg${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b0}"/><stop offset="1" stop-color="${b1}"/></linearGradient></defs><g transform="rotate(${T.tilt} 100 85)"><path d="M42 82 L16 64 Q32 76 36 86 L14 98 Q30 96 44 90 Z" fill="url(#dolg${uid})"/><ellipse cx="108" cy="82" rx="62" ry="26" fill="url(#dolg${uid})"/><ellipse cx="112" cy="93" rx="50" ry="14" fill="#FFF" opacity=".35"/><ellipse cx="166" cy="70" rx="13" ry="7" fill="url(#dolg${uid})"/><path d="M98 60 Q104 36 124 30 Q116 50 120 62 Z" fill="${b1}"/>${wave ? `<path d="M100 100 Q112 76 128 72 Q122 92 112 104 Z" fill="url(#dolg${uid})"/>` : `<ellipse cx="102" cy="104" rx="15" ry="6" fill="url(#dolg${uid})" transform="rotate(25 102 104)"/>`}<path d="M120 58 Q124 54 128 58" stroke="#0F172A" stroke-width="2" fill="none" opacity=".6" stroke-linecap="round"/>${eye}<path d="M160 78 Q168 82 175 75" stroke="#0F172A" stroke-width="2.5" fill="none" stroke-linecap="round"/>${tier === 6 ? `${STAR(80, 70, .9, '#FDE68A')}${STAR(120, 58, .7, '#FFF')}${STAR(140, 92, .8, '#FDE68A')}${STAR(95, 96, .6, '#FFF')}${STAR(162, 78, .6, '#FFF')}` : ''}</g>${extras}${accBits}</svg>`;
}

/** Bản nhỏ cho thanh trên cùng: cá heo + số ngày. Chưa học hôm nay thì mờ.
 *  Bấm vào mở trang Chuỗi của em (#/chuoi — R-002). */
export function streakChipHtml(s) {
  if (!s) return '';
  const t = tierOf(s.current), T = TIERS[t];
  return `<a class="stk-chip${s.studied ? ' done' : ' todo'}" href="${url('streak')}" aria-label="${esc(ts('streak.aria_days_milestone', { count: s.current, tier: tierName(t) }))}${s.studied ? '' : esc(ts('streak.chip_not_studied'))}">${dolphinSvg(t, 30, { uid: 'chip' })}<b>${s.current}</b><span>${th('streak.days_n', { count: s.current })}</span></a>`;
}

function badgesHtml(s) {
  if (!s.badges?.length) return '';
  return `<div class="badge-row" aria-label="${esc(ts('streak.badges_earned'))}">${s.badges.map(b => `<span class="badge" style="--ring:${esc(b.ring)}" title="${esc(badgeDesc(b))}"><img src="/logo.png" alt=""><b>${esc(badgeLbl(b))}</b></span>`).join('')}</div><p class="stk-note">${th('streak.badge_milestones_note')}</p>`;
}

/** Buổi trong ngày theo giờ VN (gương của skyOf phía máy chủ): sáng <11,
 * chiều <18, tối còn lại — nền thẻ đổi theo buổi. */
export const skyOf = h => (h < 11 ? 'morning' : h < 18 ? 'afternoon' : 'evening');
const PACE_KEYS = ['', 'light', 'medium', 'hard'];
const paceLabel = n => ts('streak.pace.' + (PACE_KEYS[n] || 'medium')) || ['Nhẹ', 'Vừa', 'Bứt phá'][n - 1] || 'Vừa';
/** Nhịp + số việc hôm nay của một bản tóm tắt: máy chủ trả pace/todayTasks;
 * dữ liệu cũ/thiếu (vd thẻ ở trang lớp) thì đã học = đủ nhịp, chưa học = 0. */
export const paceOfSummary = s => {
  const pace = Number.isInteger(s?.pace) && [1, 2, 3].includes(s.pace) ? s.pace : 2;
  const done = Number.isInteger(s?.todayTasks) ? s.todayTasks : (s?.studied ? pace : 0);
  return { pace, done, paceDone: done >= pace };
};
/** Hàng nhịp: vòng tiến độ "done/pace việc" + 3 nút chọn nhịp (Nhẹ/Vừa/Bứt
 * phá). Vòng là SVG tĩnh (không chuyển động), chỉ chữ và màu đổi. Nút dùng
 * data-a="stkPace" — trang chứa thẻ phải có action stkPace (daily.js,
 * student.js); ở trang lớp thì ẩn hàng này (opts.pace=false). */
export function paceRowHtml(s) {
  const { pace, done } = paceOfSummary(s);
  const C = 2 * Math.PI * 15.5, off = C * (1 - Math.min(1, done / pace));
  const ring = `<span class="stk-ring" role="img" aria-label="${esc(ts('streak.today_progress', { done, pace }))}"><svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="15.5" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="5"/><circle cx="22" cy="22" r="15.5" fill="none" stroke="#FFF" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 22 22)"/></svg><b>${done}/${pace}</b></span>`;
  const btns = [1, 2, 3].map(n => `<button type="button" class="stk-pace-btn${n === pace ? ' sel' : ''}" data-a="stkPace" data-pace="${n}" aria-pressed="${n === pace}">${esc(paceLabel(n))}</button>`).join('');
  return `<div class="stk-pace"><div class="stk-pace-prog">${ring}<span class="stk-pace-txt">${th('streak.today_progress', { done, pace })}<small>${th('streak.pace_label')}</small></span></div><div class="stk-pace-pick" role="group" aria-label="${esc(ts('streak.pace_label'))}">${btns}</div></div>`;
}

/** Thẻ chuỗi đầy đủ. `s` là kết quả action `streak` của máy chủ.
 * `extraCls` thêm class lưới của trang gọi (vd 'span-r' ở trang Hôm nay).
 * `opts.pace === false` thì ẩn hàng chọn nhịp (thẻ tóm tắt ở trang lớp).
 * Trả về chuỗi HTML thuần — trang gọi bọc bằng raw() của core.js. */
export function streakCardHtml(s, extraCls = '', opts = {}) {
  const t = tierOf(s.current), T = TIERS[t], ms = nextMilestone(s.current);
  /* --- Chuỗi học tập (phần 4): màu thẻ + phụ kiện do học sinh chọn (đã
     mở khóa, máy chủ kiểm tra khi lưu). Không chọn thì dùng mức thật. --- */
  const cardTier = Number.isInteger(s.prefs?.card) && s.prefs.card >= 0 && s.prefs.card <= 6 ? s.prefs.card : t;
  const acc = typeof s.prefs?.acc === 'string' ? s.prefs.acc : null;
  /* --- Chuỗi học tập (mục 2): nhịp + buổi trong ngày. Đủ nhịp thì thẻ có
     viền vàng (class stk-gold); nền đổi theo buổi (stk-sky-*). --- */
  const { pace, done, paceDone } = paceOfSummary(s);
  const sky = typeof s.sky === 'string' && ['morning', 'afternoon', 'evening'].includes(s.sky) ? s.sky : skyOf(typeof s.hour === 'number' ? s.hour : 12);
  const week = (s.week || []).map((c, i) => {
    const m = WK_META[c.status] || WK_META.future;
    return `<div class="stk-wc ${m.cls}" title="${esc(fmtDM(c.day))}: ${esc(wkLbl(c.status))}"><b>${wdLbl(i)}</b><span>${m.sym}</span></div>`;
  }).join('');
  const weekAria = (s.week || []).map((c, i) => `${wdLbl(i)} ${fmtDM(c.day)}: ${wkLbl(c.status)}`).join(', ');
  const progTxt = ms.next ? th('streak.days_to_milestone', { count: ms.next.n - s.current, milestone: msName(ms.next.n) }) : th('streak.top_milestone');
  /* --- Chuỗi học tập (phần 5): dòng khiên bảo vệ (chỉ hiện khi máy chủ
     trả shields) + sau 22:00 chưa học thì nhắc đi ngủ thay nút giữ chuỗi. --- */
  const shieldLine = Number.isInteger(s.shields)
    ? `<p class="stk-shield" title="${esc(ts('streak.shield_title'))}">${M_SHIELD}<span>${th('streak.shield_label')} <b>${s.shields}</b></span></p>`
    : '';
  /* --- Chuỗi học tập (mục 2): chỉ cần 1 việc là giữ được chuỗi; đủ nhịp
     thì hiện "Hôm nay xong rồi, giỏi lắm!" + viền vàng. Đã giữ chuỗi nhưng
     chưa đủ nhịp thì vẫn hiện một nút chính để làm thêm cho đủ nhịp. --- */
  const cta = paceDone
    ? `<p class="stk-done" role="status">${th('streak.done_today')}</p>`
    : s.studied
      ? `<p class="stk-kept" role="status">${th('streak.kept_today', { count: pace - done })}</p><a class="btn pri stk-cta-btn" href="${esc(s.next?.href || '#/luyen-de')}">${th('streak.cta_pace_more', { count: pace - done })}</a>`
      : s.hour >= 22
        ? `<p class="stk-sleep" role="status">${th('streak.go_to_bed')}</p>`
        : `<a class="btn pri stk-cta-btn" href="${esc(s.next?.href || '#/luyen-de')}">${th('streak.cta_keep_streak')}</a>`;
  const stateLine = s.state === 'broken'
    ? `<p class="stk-note"><b>${th('streak.restart')}</b> <span lang="vi" data-user-content>${esc(s.brokenMsg || '')}</span></p>`
    : s.state === 'none'
      ? `<p class="stk-note">${th('streak.start_small')}</p>`
      : s.studied ? '' : `<p class="stk-note">${th('streak.not_studied_yet')}</p>`;
  return `<article class="stk stk-t${cardTier} stk-sky-${sky}${paceDone ? ' stk-gold' : ''}${extraCls ? ' ' + esc(extraCls) : ''}" role="img" aria-label="${esc(ts('streak.aria_days_milestone', { count: s.current, tier: tierName(t) }))}"><div class="stk-top"><h2><a href="#/chuoi">${th('streak.streak_title')}</a></h2><span class="stk-tier">${esc(tierName(t))}</span><button class="ic" data-a="hideStreak" aria-label="${esc(ts('streak.hide_card'))}">✕</button></div>${s.newBadges?.length ? `<div class="note ok" role="status"><b>${th('streak.congrats')}</b> ${th('streak.new_badge_earned', { labels: s.newBadges.map(b => badgeLbl(b)).join(', ') })}</div>` : ''}<div class="stk-main"><div class="stk-num"><b>${s.current}</b><span>${th('streak.days_in_a_row', { count: s.current })}</span><p class="stk-sub">${th('streak.record_longest', { count: s.longest })} · ${th('streak.record_total', { count: s.total })}</p></div><div class="stk-dol" aria-hidden="true">${dolphinSvg(s.state === 'broken' ? 1 : t, TIERS[s.state === 'broken' ? 1 : t].size, { uid: 'card', wave: s.state === 'broken', acc })}</div></div>${opts.pace === false ? '' : paceRowHtml(s)}<div class="stk-week" role="img" aria-label="${esc(weekAria)}">${week}</div><p class="stk-prog-lbl">${progTxt}</p><div class="stk-prog" role="progressbar" aria-valuenow="${ms.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(ts('streak.progress_to_milestone', { milestone: ms.next ? msName(ms.next.n) : ts('streak.highest') }))}"><div class="stk-fill" style="width:${ms.pct}%"><svg class="stk-wave" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6 Q15 0 30 6 T60 6 T90 6 T120 6 V10 H0 Z" fill="#FFF" opacity=".55"/><path d="M60 6 Q75 0 90 6 T120 6 T150 6 T180 6 V10 H60 Z" fill="#FFF" opacity=".55"/></svg></div></div>${stateLine}${shieldLine}${cta}${badgesHtml(s)}</article>`;
}

/* ================= Hiệu ứng ăn mừng khi vừa hoàn thành (phần 3) =================
 * Trình tự dưới 2,5 giây: tối nhẹ → cá heo nhảy → số lật → ô hôm nay sáng
 * lên, bọt nước tỏa ra → câu khen. Đạt mốc: thêm pháo giấy 3 giây, cá heo
 * đổi dạng, huy hiệu mới, nút tải ảnh thành tích (chỉ tên gọi, số ngày,
 * huy hiệu — không trường, lớp). Bấm bất kỳ đâu hoặc Esc để bỏ qua, không
 * chặn xem điểm. Âm thanh mặc định TẮT (WebAudio, không file). Máy chủ ghi
 * mốc đã ăn mừng nên tải lại/đổi máy không chạy lại — xem streakCelebrate. */

/** Câu khen xoay vòng theo số ngày (không dùng dữ liệu cá nhân khác). */
const PRAISE = [
  'Giỏi lắm! Chuỗi của bạn dài thêm một ngày.',
  'Bạn giữ chuỗi rất đều. Tiếp tục nhé!',
  'Một ngày học nữa — chuỗi vẫn đang lớn lên.',
  'Tuyệt vời! Hôm nay bạn đã học xong.',
];
export const praiseFor = n => { const i = Math.max(0, n || 0) % PRAISE.length; return ts('streak.praise.' + i) || PRAISE[i]; };

/** 7 ô thứ Hai–Chủ nhật của tuần này (chỉ để hiển thị trong hiệu ứng:
 * hôm nay đã học xong nên sáng lên, các ngày khác để mờ). */
function celWeek() {
  const now = Date.now() + 7 * 36e5, d = new Date(now);
  const dow = (d.getUTCDay() + 6) % 7, mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow));
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(mon.getTime() + i * 864e5);
    return { lbl: wdLbl(i), num: day.getUTCDate(), today: i === dow };
  });
}

/** Âm thanh ngắn vui bằng WebAudio (không file, không thư viện).
 * Chỉ gọi khi học sinh đã bật trong cài đặt (mặc định tắt). */
let AC = null;
export function playCheer() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    AC = AC || new Ctx();
    if (AC.state === 'suspended') AC.resume().catch(() => {});
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t0 = AC.currentTime + i * 0.09;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.12, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
      o.connect(g); g.connect(AC.destination);
      o.start(t0); o.stop(t0 + 0.4);
    });
    return true;
  } catch { return false; }
}

/** Ảnh thành tích PNG 1080×1080 vẽ bằng canvas: nền chuyển màu theo mức,
 * cá heo, tên gọi, số ngày, huy hiệu (hoặc tên mức). Không trường, lớp. */
export async function achievementImage(c) {
  const t = tierOf(c.current), T = TIERS[t];
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1080;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1080, 1080);
  g.addColorStop(0, T.grad[0]); g.addColorStop(1, T.grad[1]);
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(dolphinSvg(t, 700, { uid: 'ach', acc: c.acc || null })); });
  x.drawImage(img, 190, 120, 700, 525);
  x.fillStyle = T.ink; x.textAlign = 'center';
  x.font = '700 84px system-ui, sans-serif';
  x.fillText(String(c.name || ts('streak.you')).slice(0, 30), 540, 750);
  x.font = '700 140px system-ui, sans-serif';
  x.fillText(ts('streak.canvas_days', { count: c.current }), 540, 900);
  x.font = '600 52px system-ui, sans-serif';
  x.fillText(c.badge ? th('streak.badge_label', { label: badgeLbl(c.badge) }) : th('streak.milestone_label', { tier: tierName(t) }), 540, 985);
  x.font = '500 40px system-ui, sans-serif'; x.fillStyle = T.sub;
  x.fillText(ts('streak.edumax_streak'), 540, 1052);
  return cv.toDataURL('image/png');
}

/** HTML lớp phủ ăn mừng. `c` là kết quả action `streakCelebrate`:
 * { current, prev, milestone, badge, name }. Mốc 50 không có huy hiệu
 * riêng nên badge là null — giao diện chỉ chúc mừng cột mốc, không bịa
 * huy hiệu. Ảnh thành tích chỉ có tên gọi, số ngày, huy hiệu. */
export function celebrationHtml(c) {
  const t = tierOf(c.current), T = TIERS[t], ms = c.milestone || null;
  const week = celWeek().map(w => `<div class="stk-cel-wc${w.today ? ' today' : ''}"><b>${w.lbl}</b><span>${w.today ? '✓' : w.num}</span></div>`).join('');
  const badgeLine = !ms ? '' : c.badge
    ? `<p class="stk-cel-badge" role="status">${th('streak.new_badge')} <b>${esc(badgeLbl(c.badge))}</b> — ${esc(badgeDesc(c.badge))}</p>`
    : `<p class="stk-cel-badge" role="status">${th('streak.reached_milestone')} <b>${th('streak.canvas_days', { count: ms })}</b> ${th('streak.keep_place')} ${esc(tierName(t))}!</p>`;
  const dl = ms ? `<button class="btn stk-cel-dl" data-dl type="button">${th('streak.download_image')}</button>` : '';
  return `<div class="stk-cel" role="dialog" aria-modal="true" aria-label="${esc(ts('streak.celebrate_title'))}"><div class="stk-cel-dim"></div><div class="stk-cel-card stk-t${t}" role="img" aria-label="${esc(ts('streak.aria_days_milestone', { count: c.current, tier: tierName(t) }))}"><div class="stk-cel-dol" aria-hidden="true">${dolphinSvg(t, 176, { uid: 'cel', acc: c.acc || null })}</div><p class="stk-cel-flip" aria-live="polite"><span class="stk-cel-old">${c.prev}</span><span class="stk-cel-arrow" aria-hidden="true">→</span><span class="stk-cel-new">${c.current}</span><span class="stk-cel-unit">${th('streak.days_in_a_row', { count: c.current })}</span></p><div class="stk-cel-week" aria-label="${esc(ts('streak.cel_week_aria'))}">${week}</div><div class="stk-cel-bubbles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div><p class="stk-cel-praise">${esc(praiseFor(c.current))}</p>${badgeLine}${dl}<p class="stk-cel-hint">${th('streak.tap_anywhere')}</p><button class="stk-cel-sound" data-sound type="button" aria-pressed="${c.soundOn ? 'true' : 'false'}">${th('streak.sound_label')} ${c.soundOn ? th('streak.sound_on') : th('streak.sound_off')}</button></div><canvas class="stk-cel-conf" aria-hidden="true"></canvas></div>`;
}

/** Pháo giấy trên canvas: tối đa 80 hạt, chạy `ms` mili-giây rồi xóa canvas.
 * Dừng khi tab bị ẩn. Trả về hàm dừng. */
export function startConfetti(canvas, ms = 3000) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  const COLORS = ['#F59E0B', '#EF4444', '#10B981', '#3B82F6', '#A855F7', '#FDE68A', '#FFFFFF'];
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  resize();
  const ps = Array.from({ length: 80 }, () => ({
    x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height * 0.3,
    vx: (Math.random() - 0.5) * 2.4, vy: 1.6 + Math.random() * 2.6,
    s: 5 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.2,
    c: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));
  let raf = 0, stop = false;
  const endAt = performance.now() + ms;
  const tick = () => {
    if (stop || document.hidden) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (performance.now() < endAt) raf = requestAnimationFrame(tick);
    else { ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.remove(); }
  };
  raf = requestAnimationFrame(tick);
  const onHide = () => { if (document.hidden) { stop = true; cancelAnimationFrame(raf); ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.remove(); } };
  document.addEventListener('visibilitychange', onHide);
  return () => { stop = true; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onHide); ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.remove(); };
}

/** Hiện lớp phủ ăn mừng. Trình tự dưới 2,5 giây (khi không bật giảm chuyển
 * động): tối nhẹ → cá heo nhảy → số lật → ô hôm nay sáng + bọt nước →
 * câu khen. Đạt mốc thì pháo giấy 3 giây. Bấm bất kỳ đâu hoặc Esc để đóng;
 * nút tải ảnh và nút âm thanh không đóng lớp phủ khi bấm. Trả về { close }
 * hoặc null khi tab đang ẩn (máy chủ đã ghi mốc nên không hiện lại). */
export function showCelebration(c, opts = {}) {
  if (typeof document === 'undefined' || document.hidden) return null;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const host = document.createElement('div');
  host.innerHTML = celebrationHtml({ ...c, soundOn: !!opts.sound });
  const el = host.firstElementChild;
  document.body.appendChild(el);
  const card = el.querySelector('.stk-cel-card');
  const conf = el.querySelector('.stk-cel-conf');
  let closed = false, stopConf = () => {};
  const timers = [];
  const close = () => {
    if (closed) return; closed = true;
    timers.forEach(clearTimeout); stopConf();
    document.removeEventListener('keydown', onKey);
    el.remove(); opts.onClose?.();
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-sound]')) {
      const b = e.target.closest('[data-sound]');
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      b.textContent = ts('streak.sound_toggle', { state: on ? ts('streak.sound_on') : ts('streak.sound_off') });
      if (on) playCheer();
      opts.onSound?.(on);
      return;
    }
    if (e.target.closest('[data-dl]')) {
      const b = e.target.closest('[data-dl]');
      b.disabled = true; b.textContent = ts('streak.creating_image');
      try {
        const url = await achievementImage(c);
        const a = document.createElement('a');
        a.href = url; a.download = `thanh-tich-chuoi-${c.current}-ngay.png`;
        document.body.appendChild(a); a.click(); a.remove();
      } catch { /* tạo ảnh lỗi thì vẫn đóng lớp phủ, không chặn xem điểm */ }
      close();
      return;
    }
    close();
  });
  const at = (ms, fn) => timers.push(setTimeout(fn, reduced ? 0 : ms));
  at(60, () => el.classList.add('on'));
  at(220, () => card.classList.add('jump'));
  at(700, () => card.classList.add('flip'));
  at(1100, () => card.classList.add('today'));
  at(1500, () => card.classList.add('praise'));
  if (c.milestone && !reduced) stopConf = startConfetti(conf, 3000);
  if (opts.sound) playCheer();
  try { navigator.vibrate?.(20); } catch { /* rung không bắt buộc */ }
  return { close };
}

/* ================= Trang chuỗi của em (phần 4) =================
 * Lịch cả tháng tô màu theo số việc đã làm, chuỗi hiện tại/dài nhất/tổng
 * số ngày học, bộ sưu tập huy hiệu (đã đạt rực màu + nghiêng theo chuột,
 * chưa đạt xám + ghi điều kiện), đổi màu thẻ + phụ kiện đã mở khóa.
 * Không bán, không quay thưởng. `d` là kết quả action `streakPage`.
 * Không trường, lớp. */
const ymShift = (ym, k) => { const [y, m] = ym.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + k, 1)); return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`; };
const LV = n => n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : 3;
const M_SHIELD = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor"/></svg>';
const M_STATUS = {
  studied: c => th('streak.studied_tasks', { count: c.count }),
  rest: () => th('streak.status_rest'),
  break: () => th('streak.status_break'),
  missed: () => th('streak.status_missed'),
  today: () => th('streak.status_today'),
  future: () => th('streak.status_future'),
};
export function streakPageHtml(d) {
  const t = tierOf(d.current), T = TIERS[t], maxTier = tierOf(d.longest);
  const cardTier = Number.isInteger(d.prefs?.card) && d.prefs.card >= 0 && d.prefs.card <= 6 ? d.prefs.card : t;
  const acc = typeof d.prefs?.acc === 'string' ? d.prefs.acc : null;
  const unlocked = unlockedAcc(d.longest);
  const [y, m] = d.month.ym.split('-').map(Number);
  const curYm = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7);
  const firstDow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: firstDow }, () => '<div class="stk-mc empty" aria-hidden="true"></div>').join('') + d.month.days.map(c => {
    const n = +c.day.slice(8);
    const lbl = `${fmtDate(c.day)}: ${(M_STATUS[c.status] || M_STATUS.future)(c)}`;
    const inner = c.status === 'studied' ? `<b>${n}</b><span>${c.count} ${th('streak.tasks_n', { count: c.count })}</span>`
      : c.status === 'rest' || c.status === 'break' ? `<b>${n}</b><span class="stk-mc-sh">${M_SHIELD}</span>`
      : `<b>${n}</b><span>${c.status === 'missed' ? '✕' : c.status === 'today' ? '•' : '·'}</span>`;
    return `<div class="stk-mc lv${LV(c.count)} st-${c.status}" title="${esc(lbl)}">${inner}</div>`;
  }).join('');
  const badges = d.badgesAll.map(b => `<button type="button" class="stk-badge${b.earned ? ' earned' : ' locked'}" style="--ring:${esc(b.ring)}" title="${esc(badgeDesc(b))}${b.earned && b.at ? esc(ts('streak.earned_on', { date: fmtDate(new Date(b.at + 7 * 36e5).toISOString().slice(0, 10)) })) : ''}" aria-label="${esc(badgeLbl(b))}: ${b.earned ? ts('streak.earned') : ts('streak.not_earned') + ' — ' + esc(badgeDesc(b))}"><img src="/logo.png" alt=""><b>${esc(badgeLbl(b))}</b><span>${b.earned ? ts('streak.earned') : esc(badgeDesc(b))}</span></button>`).join('');
  const cardPick = `<button type="button" class="stk-pick-opt${d.prefs?.card == null ? ' sel' : ''}" data-a="stkCard" data-tier="null" aria-pressed="${d.prefs?.card == null}">${th('streak.card_default', { tier: tierName(t) })}</button>` + TIERS.map((tier, i) => {
    const open = i <= maxTier;
    return `<span class="stk-swatch-wrap"><button type="button" class="stk-swatch${open ? '' : ' locked'}${d.prefs?.card === i ? ' sel' : ''}" style="background:linear-gradient(135deg, ${tier.grad[0]}, ${tier.grad[1]})" data-a="stkCard" data-tier="${i}" ${open ? '' : 'disabled'} aria-pressed="${d.prefs?.card === i}" aria-label="${esc(ts('streak.card_color_label', { tier: tierName(i) }))}${open ? '' : esc(ts('streak.not_unlocked'))}"></button><span>${esc(tierName(i))}</span></span>`;
  }).join('');
  const accPick = `<button type="button" class="stk-pick-opt${!acc ? ' sel' : ''}" data-a="stkAcc" data-acc="null" aria-pressed="${!acc}">${th('streak.acc_none')}</button>` + ACCESSORIES.map(a => {
    const open = unlocked.includes(a.key);
    return `<button type="button" class="stk-pick-opt${acc === a.key ? ' sel' : ''}${open ? '' : ' locked'}" data-a="stkAcc" data-acc="${a.key}" ${open ? '' : 'disabled'} aria-pressed="${acc === a.key}">${esc(accLabel(a.key))}${open ? '' : ' ' + th('streak.acc_need_days', { count: a.need })}</button>`;
  }).join('');
  return `<div class="stk-page"><article class="stk stk-t${cardTier} stk-sky-${typeof d.sky === 'string' && ['morning', 'afternoon', 'evening'].includes(d.sky) ? d.sky : skyOf(typeof d.hour === 'number' ? d.hour : 12)}${paceOfSummary(d).paceDone ? ' stk-gold' : ''} stk-page-head" role="img" aria-label="${esc(ts('streak.aria_days_milestone', { count: d.current, tier: tierName(t) }))}"><div class="stk-main"><div class="stk-num"><b>${d.current}</b><span>${th('streak.days_in_a_row', { count: d.current })}</span><p class="stk-sub">${th('streak.record_longest', { count: d.longest })} · ${th('streak.record_total', { count: d.total })}</p></div><div class="stk-dol" aria-hidden="true">${dolphinSvg(d.state === 'broken' ? 1 : t, TIERS[d.state === 'broken' ? 1 : t].size, { uid: 'page', wave: d.state === 'broken', acc })}</div></div>${paceRowHtml(d)}${/* --- Chuỗi học tập (phần 5): dòng khiên bảo vệ --- */ Number.isInteger(d.shields) ? `<p class="stk-shield" title="${esc(ts('streak.shield_title'))}">${M_SHIELD}<span>${th('streak.shield_label')} <b>${d.shields}</b></span></p>` : ''}${d.state === 'broken' ? `<p class="stk-note"><b>${th('streak.restart')}</b> <span lang="vi" data-user-content>${esc(d.brokenMsg || '')}</span></p>` : ''}</article><div class="card"><div class="row sp"><h2>${th('streak.month_title', { m, y })}</h2><div class="row"><a class="btn min" href="#/chuoi?thang=${ymShift(d.month.ym, -1)}">${th('streak.prev_month')}</a>${d.month.ym >= curYm ? `<span class="btn min" aria-disabled="true">${th('streak.next_month')}</span>` : `<a class="btn min" href="#/chuoi?thang=${ymShift(d.month.ym, 1)}">${th('streak.next_month')}</a>`}</div></div><div class="stk-month" role="img" aria-label="${esc(ts('streak.month_cal_aria', { m, y }))}">${WD.map((w, i) => `<div class="stk-mc-h">${wdLbl(i)}</div>`).join('')}${cells}</div><p class="mut sm" style="margin:10px 0 0">${th('streak.month_legend')}</p></div><div class="card"><h2>${th('streak.badge_collection')}</h2><div class="stk-badges">${badges}</div><p class="mut sm" style="margin:10px 0 0">${th('streak.badge_collection_note')}</p></div><div class="card"><h2>${th('streak.change_colors')}</h2><p class="mut sm">${th('streak.change_colors_note')}</p><h3 class="mt">${th('streak.card_color')}</h3><div class="stk-pick-row">${cardPick}</div><h3 class="mt">${th('streak.dolphin_acc')}</h3><div class="stk-pick-row">${accPick}</div><h3 class="mt">${th('streak.sound_remind')}</h3><div class="stk-pick-row"><button type="button" class="btn stk-toggle" data-a="stkSound" aria-pressed="${d.prefs?.sound ? 'true' : 'false'}">${th('streak.sound_celebration', { state: d.prefs?.sound ? th('streak.sound_on') : th('streak.sound_off') })}</button><button type="button" class="btn stk-toggle" data-a="stkRemind" aria-pressed="${d.prefs?.remind !== false ? 'true' : 'false'}">${th('streak.remind_toggle', { state: d.prefs?.remind !== false ? th('streak.sound_on') : th('streak.sound_off') })}</button></div></div></div>`;
}
