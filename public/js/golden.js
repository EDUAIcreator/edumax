// Bảng vàng người học — giao diện thẻ trang tổng quan + lịch sử điểm (phần 2).
// Ảnh đại diện là 8 hình mẫu vẽ bằng SVG (không dùng ảnh thật của học sinh).
// Khung ảnh đổi màu theo mốc điểm tích lũy: Đồng 20 · Bạc 100 · Vàng 300 ·
// Kim cương 1.000. Không có voucher, không có đề VIP.
import { html, api, modal, toast, reload, put, raw, $, $$, st } from './core.js';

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
export const frameLabel = f => f.tier ? `Khung ${f.label}` : 'Chưa có khung';

/** Thẻ Bảng vàng ở trang tổng quan học sinh. g = kết quả api('goldenMine'). */
export function goldenCard(g) {
  if (!g) return '';
  const badges = (g.badges || []).map(b => html`<span class="gold-badge" title="${b.desc}"><span class="gold-badge-ring" style="--ring:${b.ring}"></span>${b.label}</span>`);
  return html`<div class="card gold-card">
    <div class="gold-head"><h2>Bảng vàng người học</h2><span class="gold-frame" style="--fc:${g.frame.color}">${g.frame.tier ? 'Khung ' + g.frame.label : 'Chưa có khung'}</span></div>
    <div class="gold-nums"><div><b>${g.total}</b><span>điểm tích lũy</span></div><div><b>+${g.today}</b><span>hôm nay</span></div></div>
    <p class="mut">Điểm danh, đọc học liệu, làm đề nghiêm túc, ôn câu sai — điểm này không cộng vào điểm học tập.</p>
    ${badges.length ? html`<div class="gold-badges">${badges}</div>` : ''}
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="btn" data-a="attend" ${g.attended ? 'disabled' : ''}>${g.attended ? 'Đã điểm danh hôm nay' : 'Điểm danh hôm nay · +1'}</button>
      <button class="btn soft" data-a="goldenHistory">Vì sao tôi có điểm này</button>
    </div>
  </div>`;
}
const KIND_DOT = { attendance: 'var(--p)', material: 'var(--ok)', exam: 'var(--p)', mistake: 'var(--warn)', goodq: 'var(--warn)', revoke: 'var(--bad)' };
export function historyHtml(list, total) {
  if (!list.length) return html`<p class="mut">Chưa có điểm nào. Điểm danh mỗi ngày để có điểm đầu tiên.</p>`;
  return html`<p class="mut">Tổng <b>${total}</b> điểm tích lũy.</p><ul class="gold-hist">${list.map(r => html`<li><span class="gold-dot" style="--dc:${KIND_DOT[r.kind] || 'var(--mut)'}"></span><span class="gold-hist-label">${r.label}${r.reason ? ` — ${r.reason}` : ''}</span><span class="mut">${r.day}</span><b class="${r.points > 0 ? 'ok' : 'bad'}">${r.points > 0 ? '+' : ''}${r.points}</b></li>`)}</ul>`;
}
export async function goldenHistory() {
  const h = await api('goldenHistory').catch(e => { toast(e.message || 'Không tải được lịch sử điểm.'); return null; });
  if (!h) return;
  modal({ title: 'Vì sao tôi có điểm này', body: historyHtml(h.list, h.total), okText: 'Đóng', ok: () => { } });
}
export async function attend() {
  const r = await api('goldenAttend').catch(e => { toast(e.message || 'Điểm danh chưa được.'); return null; });
  if (!r) return;
  if (r.awarded > 0) { toast(`Đã điểm danh, +${r.awarded} điểm. Tổng ${r.total} điểm.`); if (r.newBadges?.length) toast(`Chúc mừng! Bạn đạt huy hiệu “${r.newBadges[0].label}”.`); }
  else toast('Hôm nay bạn đã điểm danh rồi.');
  reload();
}

/* ================= Phần 5: riêng tư =================
   Mặc định KHÔNG công khai. Trang này chỉ để học sinh tự bật/tắt và xem trước
   đúng những gì người khác sẽ thấy: biệt danh, ảnh đại diện mẫu, điểm. */
export function privacySection(p) {
  if (!p) return '';
  return html`<div class="card gold-privacy">
    <h2>Riêng tư trên Bảng vàng</h2>
    <p class="mut">Bảng vàng chỉ hiện <b>biệt danh</b>, <b>ảnh đại diện mẫu</b> và <b>điểm</b> của bạn.
    Không ai thấy tên thật, tên đăng nhập, lớp hay trường của bạn. Bạn có thể bật rồi tắt bất cứ lúc nào —
    tắt là biến khỏi bảng ngay.</p>
    <label class="f"><span>Biệt danh (3–20 ký tự, duy nhất)</span>
      <input id="gnick" maxlength="20" value="${p.nickname || ''}" placeholder="Ví dụ: Sao Biển" autocomplete="off"></label>
    <p class="mut sm">Biệt danh không được trùng tên thật hay tên đăng nhập, không chứa số điện thoại, đường link hay từ không phù hợp.</p>
    <div class="row"><button class="btn" data-a="saveNick">Lưu biệt danh</button></div>
    <p class="lab mt">Ảnh đại diện mẫu</p>
    <div class="gold-avatars">${p.avatars.map(k => html`<button type="button" class="gold-av ${k === p.avatar ? 'sel' : ''}" data-a="pickAvatar" data-av="${k}" aria-pressed="${k === p.avatar}" aria-label="Chọn ảnh ${k}"><span class="gold-av-img">${avatarSvg(k, null)}</span><span>${k}</span></button>`)}</div>
    <label class="gold-switch mt"><input type="checkbox" id="gpub" ${p.public ? 'checked' : ''} data-change="togglePublic">
      <span>Cho mọi người thấy điểm của tôi trên Bảng vàng</span></label>
    <p class="mut sm">${p.public ? (p.visible ? 'Bạn đang xuất hiện trên bảng.' : 'Bạn đã bật công khai nhưng đang bị ẩn (lớp của bạn đã tắt bảng, hoặc quản trị viên đã tắt phần công khai).') : 'Hiện bạn không xuất hiện trên bảng.'}</p>
    <div class="row"><button class="btn soft" data-a="showPreview">Xem trước những gì người khác thấy</button></div>
    <div id="goldPrev" class="mt"></div>
    <h3 class="mt">Báo cáo biệt danh không phù hợp</h3>
    <p class="mut sm">Thấy biệt danh thô tục, mạo danh hay lộ thông tin cá nhân? Gửi báo cáo — chỉ quản trị viên xem được.</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <input id="grep-nick" placeholder="Biệt danh cần báo cáo" style="flex:1;min-width:140px" autocomplete="off">
      <input id="grep-reason" placeholder="Lý do" style="flex:2;min-width:180px" autocomplete="off">
      <button class="btn" data-a="sendReport">Gửi báo cáo</button>
    </div>
  </div>`;
}
export function previewCard(v) {
  if (!v || !v.nickname) return html`<p class="mut">Hãy chọn biệt danh trước để xem trước.</p>`;
  return html`<div class="gold-prev"><span class="gold-av-img">${avatarSvg(v.avatar, v.frame.color)}</span><div><b>${v.nickname}</b><span class="sub">${v.frame.tier ? 'Khung ' + v.frame.label + ' · ' : ''}${v.points} điểm tích lũy</span></div><span class="mut sm">${v.visible ? 'Đang hiển thị công khai' : 'Chưa hiển thị (đang tắt công khai)'}</span></div>`;
}
export function classOffSection(list, globalOff) {
  if (!list?.length) return '';
  return html`<div class="card"><h2>Bảng vàng của lớp tôi</h2>
    ${globalOff ? html`<p class="note warn">Quản trị viên đã tắt mọi phần công khai của Bảng vàng.</p>` : ''}
    <p class="mut sm">Tắt bảng cho một lớp thì học sinh lớp đó không xuất hiện trên bảng công khai nữa, nhưng điểm tích lũy của các em vẫn giữ nguyên.</p>
    <ul class="list">${list.map(c => html`<li><div class="grow"><b>${c.name}</b><span class="sub">${c.off ? 'Đã tắt bảng cho lớp này' : 'Đang mở bảng cho lớp này'}</span></div><button class="btn min" data-a="goldClassOff" data-i="${c.id}" data-off="${c.off ? 0 : 1}">${c.off ? 'Mở lại bảng' : 'Tắt bảng'}</button></li>`)}</ul>
  </div>`;
}
export async function saveNick() {
  const v = document.querySelector('#gnick')?.value || '';
  const r = await api('goldenSetProfile', { nickname: v }).catch(e => { toast(e.message || 'Không lưu được biệt danh.'); return null; });
  if (!r) return; toast(v.trim() ? 'Đã lưu biệt danh.' : 'Đã xóa biệt danh (công khai cũng đã tắt).'); reload();
}
export async function pickAvatar(el) { await api('goldenSetProfile', { avatar: el.dataset.av }).catch(e => toast(e.message || 'Không đổi được ảnh.')); reload(); }
export async function togglePublic(el) {
  const r = await api('goldenSetProfile', { public: el.checked }).catch(e => { toast(e.message || 'Không đổi được.'); el.checked = !el.checked; return null; });
  if (r) toast(r.public ? 'Bạn đã bật công khai trên Bảng vàng.' : 'Đã tắt công khai — bạn biến khỏi bảng ngay.');
  reload();
}
export async function showPreview() {
  const v = await api('goldenPreview').catch(e => { toast(e.message || 'Không xem trước được.'); return null; });
  if (!v) return; const box = document.querySelector('#goldPrev'); if (box) put(box, previewCard(v));
}
export async function sendReport() {
  const nick = document.querySelector('#grep-nick')?.value || '', reason = document.querySelector('#grep-reason')?.value || '';
  const r = await api('goldenReport', { nickname: nick, reason }).catch(e => { toast(e.message || 'Không gửi được báo cáo.'); return null; });
  if (r) { toast('Đã gửi báo cáo cho quản trị viên.'); const n = document.querySelector('#grep-nick'), s = document.querySelector('#grep-reason'); if (n) n.value = ''; if (s) s.value = ''; }
}
export async function goldClassOff(el) {
  const off = el.dataset.off === '1';
  await api('goldenClassOff', { class_id: el.dataset.i, off }).catch(e => { toast(e.message || 'Không đổi được.'); return; });
  toast(off ? 'Đã tắt bảng cho lớp này.' : 'Đã mở lại bảng cho lớp này.'); reload();
}

/* ================= Phần 3: bảng cá nhân =================
   Top 10 theo kỳ (Tuần này mặc định / Tháng này / Tất cả), tuần bắt đầu
   thứ Hai giờ Việt Nam. Bằng điểm thì đồng hạng (1, 2, 2, 4). Học sinh đã
   đăng nhập thấy cả hạng của mình và còn bao nhiêu điểm nữa thì lên hạng
   trên, kể cả ngoài top 10. Không bao giờ hiện ai là cuối bảng. */
const PERIODS = [['week', 'Tuần này'], ['month', 'Tháng này'], ['all', 'Tất cả']];
const GOLD_TABS = role => [
  ['bang', 'Bảng xếp hạng'],
  ['lich-su', 'Lịch sử điểm'],
  ...(role === 's' ? [['rieng-tu', 'Cài đặt riêng tư']] : []),
  ...(role !== 's' ? [['lop', 'Bảng vàng của lớp tôi']] : []),
  ...(role === 'a' ? [['quan-tri', 'Quản trị']] : []),
];
function boardRow(r) {
  return html`<li class="gold-row"><span class="gold-rank ${r.rank <= 3 ? 'r' + r.rank : ''}">${r.rank}</span><span class="gold-av-img" style="--ring:${r.frame.color}">${avatarSvg(r.avatar, r.frame.color)}</span><span class="gold-nick">${r.nickname}</span>${r.frame.tier ? html`<span class="gold-frame" style="--fc:${r.frame.color}">Khung ${r.frame.label}</span>` : ''}<b class="gold-pts">${r.points} điểm</b></li>`;
}
function adminSection(rates, reports, globalOff) {
  return html`<div class="card"><h2>Quản trị Bảng vàng</h2>
    <div class="row"><button class="btn ${globalOff ? '' : 'soft'}" data-a="setGlobal" data-v="${globalOff ? 0 : 1}">${globalOff ? 'Bật lại phần công khai' : 'Tắt mọi phần công khai'}</button></div>
    ${globalOff ? html`<p class="note warn">Đang tắt mọi phần công khai — không học sinh nào xuất hiện trên bảng.</p>` : ''}
    <h3 class="mt">Mức điểm</h3>
    <p class="mut sm">Đổi mức chỉ ảnh hưởng điểm mới cộng, không làm thay đổi điểm đã có.</p>
    <div class="fg">${Object.entries(rates.defs).map(([k, d]) => html`<label class="f"><span>${d[3]}</span><input type="number" name="r_${k}" value="${rates.rates[k]}" min="${d[1]}" max="${d[2]}"></label>`)}</div>
    <div class="row"><button class="btn" data-a="saveRates">Lưu mức điểm</button></div>
    <h3 class="mt">Báo cáo biệt danh (${reports.list.filter(r => r.status !== 'done').length} chưa xử lý)</h3>
    ${reports.list.length ? html`<ul class="list">${reports.list.map(r => html`<li><div class="grow"><b>${r.target_nick || '(đã xóa biệt danh)'}</b><span class="sub">${r.reason} — ${r.by_name} · ${r.status === 'done' ? 'đã xử lý' : 'chưa xử lý'}</span></div>${r.status === 'done' ? '' : html`<button class="btn min" data-a="doneReport" data-i="${r.id}">Đã xử lý</button>`}</li>`)}</ul>` : html`<p class="mut">Chưa có báo cáo nào.</p>`}
    <h3 class="mt">Đổi biệt danh học sinh</h3>
    <p class="mut sm">Tìm theo tên thật hoặc tên đăng nhập (chỉ quản trị viên thấy mục này).</p>
    <div class="row" style="flex-wrap:wrap;gap:8px"><input id="goldFindQ" placeholder="Tìm theo tên hoặc tên đăng nhập" style="flex:1;min-width:180px" autocomplete="off"><button class="btn" data-a="findUser">Tìm</button></div>
    <div id="goldUsers" class="mt"></div>
  </div>`;
}
/** Trang Bảng vàng — route #/bang-vang (wiring trong .preview/golden-board/WIRING.md). */
export async function board(m, a, qs) {
  const period = ['week', 'month', 'all'].includes(qs.get('ky')) ? qs.get('ky') : 'week';
  const role = st.me.role[0];
  const tabs = GOLD_TABS(role);
  const tab = tabs.some(([k]) => k === qs.get('tab')) ? qs.get('tab') : 'bang';
  const b = await api('goldenBoard', { period });
  let prof = null, hist = null, classes = null, rates = null, reports = null;
  if (tab === 'rieng-tu') prof = await api('goldenProfile');
  if (tab === 'lich-su') hist = await api('goldenHistory');
  if (tab === 'lop') classes = await api('goldenClassesOff');
  if (tab === 'quan-tri') { rates = await api('goldenRates'); reports = await api('goldenReports'); }
  const meCard = role === 's' ? (b.me?.rank
    ? html`<div class="card gold-me"><b>Hạng của bạn: #${b.me.rank}</b> · ${b.me.points} điểm trong kỳ này${b.me.toNext !== null ? html` · còn <b>${b.me.toNext} điểm</b> nữa để lên hạng trên` : ' · bạn đang dẫn đầu bảng'}.${b.me.visible ? '' : ' Chỉ mình bạn thấy hạng này vì bạn chưa bật công khai.'}</div>`
    : html`<div class="card gold-me">Bạn chưa có điểm trong kỳ này — <button class="btn min" data-a="attend">điểm danh hôm nay · +1</button> để bắt đầu.</div>`) : '';
  const boardTab = html`${meCard}${b.top.length
    ? html`<ol class="gold-list">${b.top.map(boardRow)}</ol><p class="mut sm">Top ${b.top.length} trong ${b.total} học sinh đang công khai điểm kỳ này.</p>`
    : html`<p class="mut">Chưa có học sinh nào công khai điểm trong kỳ này.</p>`}`;
  const tabBody = tab === 'bang' ? boardTab
    : tab === 'lich-su' ? html`<div class="card"><h2>Vì sao tôi có điểm này</h2>${historyHtml(hist.list, hist.total)}</div>`
    : tab === 'rieng-tu' ? privacySection(prof)
    : tab === 'lop' ? (classes.list.length ? classOffSection(classes.list, classes.globalOff) : html`<div class="card"><h2>Bảng vàng của lớp tôi</h2><p class="mut">Chưa có lớp nào bị tắt bảng.</p></div>`)
    : adminSection(rates, reports, b.globalOff);
  put(m, html`<h1>Bảng vàng người học</h1>
    <p class="mut">Xếp hạng điểm tích lũy của học sinh đã chọn công khai. Bảng chỉ hiện biệt danh, ảnh đại diện mẫu và điểm — không bao giờ hiện tên thật, tên đăng nhập, lớp hay trường. Tổng điểm toàn trường: <b>${b.school}</b>.</p>
    ${b.globalOff ? html`<p class="note warn">Quản trị viên đang tắt mọi phần công khai của Bảng vàng.</p>` : ''}
    <div class="seg" role="group" aria-label="Kỳ xếp hạng">${PERIODS.map(([k, l]) => html`<button data-a="per" data-k="${k}" aria-pressed="${period === k}">${l}</button>`)}</div>
    <div class="tabs mt" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" data-a="tab" data-k="${k}" aria-selected="${tab === k}">${l}</button>`)}</div>
    ${tabBody}`);
  return {
    per: b2 => { location.hash = '#/bang-vang?ky=' + b2.dataset.k + '&tab=' + tab; },
    tab: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=' + b2.dataset.k; },
    goldenHistory, attend, saveNick, pickAvatar, togglePublic, showPreview, sendReport, goldClassOff,
    saveRates: async () => {
      const rs = {};
      $$('input[name^="r_"]').forEach(i => { rs[i.name.slice(2)] = Number(i.value); });
      const r = await api('goldenRates', { rates: rs }).catch(e => { toast(e.message || 'Không lưu được mức điểm.'); return null; });
      if (r) { toast('Đã lưu mức điểm.'); reload(); }
    },
    setGlobal: async el => {
      await api('goldenGlobalOff', { off: el.dataset.v === '1' }).catch(e => { toast(e.message || 'Không đổi được.'); return; });
      toast(el.dataset.v === '1' ? 'Đã tắt mọi phần công khai.' : 'Đã bật lại phần công khai.'); reload();
    },
    doneReport: async el => { await api('goldenReportDone', { id: el.dataset.i }); toast('Đã đánh dấu đã xử lý.'); reload(); },
    findUser: async () => {
      const q = $('#goldFindQ')?.value || '';
      const r = await api('goldenFindUser', { q }).catch(e => { toast(e.message || 'Không tìm được.'); return null; });
      if (!r) return;
      const box = $('#goldUsers'); if (!box) return;
      put(box, r.length ? html`<ul class="list">${r.map(u => html`<li><div class="grow"><b>${u.name}</b><span class="sub">${u.username} · ${{ s: 'Học sinh', t: 'Giáo viên', a: 'Quản trị viên' }[u.role[0]]}</span></div><input data-nick="${u.id}" placeholder="Biệt danh mới (trống = xóa)" style="min-width:160px" autocomplete="off"><button class="btn min" data-a="setNick" data-i="${u.id}">Đổi biệt danh</button></li>`)}</ul>` : html`<p class="mut">Không tìm thấy ai.</p>`);
    },
    setNick: async el => {
      const inp = document.querySelector(`input[data-nick="${el.dataset.i}"]`);
      const r = await api('goldenSetNickname', { user_id: el.dataset.i, nickname: inp?.value || '' }).catch(e => { toast(e.message || 'Không đổi được biệt danh.'); return null; });
      if (r) { toast('Đã đổi biệt danh.'); reload(); }
    },
  };
}
