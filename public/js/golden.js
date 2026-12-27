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

/* ================= Phần 4: bảng trường và lớp =================
   Tab "Bảng xếp hạng" có thêm tab con Cá nhân | Trường. Bảng trường đọc từ
   sổ điểm (server/schools.mjs): mặc định Trung bình, có chế độ Tổng điểm;
   chỉ hiện trường có từ 10 học sinh có điểm. Bấm vào trường xem điểm theo
   khối; danh sách lớp và top lớp chỉ hiện với người trong trường đã đăng
   nhập (lớp có từ 5 em có điểm mới có top). */
function schoolRow(r, mode, period) {
  return html`<li class="gold-row gold-row-school ${r.rank <= 3 ? 'm' + r.rank : ''}">${rankHtml(r.rank)}<span class="gold-nick"><a href="#/bang-vang?ky=${period}&tab=bang&xem=truong&truong=${r.slug}">${r.name}</a>${r.province ? html` <span class="mut sm">· ${r.province}</span>` : ''}</span><span class="mut sm">${r.students} học sinh có điểm</span><b class="gold-pts">${mode === 'total' ? r.total + ' điểm' : r.avg + ' điểm/em'}</b></li>`;
}
function schoolDetailHtml(d, period) {
  return html`<div class="row"><a class="btn min" href="#/bang-vang?ky=${period}&tab=bang&xem=truong">← Tất cả trường</a></div>
  <div class="card"><h2>${d.school.name}</h2><p class="mut">${d.school.province || ''} · ${d.school.students} học sinh có điểm · tổng ${d.school.total} điểm${d.school.rank ? ` · hạng #${d.school.rank} (theo trung bình)` : ''}</p>
  <h3>Điểm theo khối</h3>
  ${d.grades.length ? html`<ul class="list">${d.grades.map(g => html`<li><div class="grow"><b>${g.grade ? 'Khối ' + g.grade : 'Chưa rõ khối'}</b><span class="sub">${g.students} học sinh có điểm · trung bình ${g.avg} điểm/em</span></div><b>${g.total} điểm</b></li>`)}</ul>` : html`<p class="mut">Chưa có điểm trong kỳ này.</p>`}
  </div>
  ${d.classes === null ? html`<p class="mut sm">Chỉ người trong trường đã đăng nhập mới thấy danh sách lớp và top học sinh từng lớp.</p>`
    : d.classes.length ? html`<div class="card"><h2>Lớp trong trường</h2><ul class="list">${d.classes.map(c => html`<li><div class="grow"><b>${c.name}</b><span class="sub">${c.grade ? 'Khối ' + c.grade + ' · ' : ''}${c.students} học sinh có điểm · ${c.total} điểm</span>${c.top ? html`<span class="sub">Top lớp: </span><span class="gold-top">${c.top.map(t => html`<span class="gold-top-one"><span class="gold-av-img">${avatarSvg(t.avatar, t.frame.color)}</span>${t.nickname} · ${t.points} điểm</span>`)}</span>` : html`<span class="sub">Chưa đủ 5 em có điểm để hiện top lớp.</span>`}</div></li>`)}</ul></div>`
    : html`<p class="mut">Chưa có lớp nào có điểm trong kỳ này.</p>`}`;
}
function schoolAdminSection(req, sug, list, merges) {
  return html`<div class="card"><h2>Trường học</h2>
    <h3 class="mt">Đề nghị trường mới (${req.list.filter(r => r.status === 'pending').length} chờ duyệt)</h3>
    ${req.list.length ? html`<ul class="list">${req.list.map(r => html`<li><div class="grow"><b>${r.name}</b><span class="sub">${r.province || 'Chưa ghi tỉnh'} · ${r.by_name} · ${{ pending: 'chờ duyệt', approved: 'đã duyệt', rejected: 'đã từ chối' }[r.status]}</span></div>${r.status === 'pending' ? html`<button class="btn min" data-a="decideReq" data-i="${r.id}" data-ok="1">Duyệt</button><button class="btn min" data-a="decideReq" data-i="${r.id}" data-ok="0">Từ chối</button>` : ''}</li>`)}</ul>` : html`<p class="mut">Chưa có đề nghị nào.</p>`}
    <h3 class="mt">Trường gõ tay chưa gắn (${sug.list.length})</h3>
    <p class="mut sm">Chỉ gợi ý ghép — bấm "Gắn" để gắn trường chuẩn cho các lớp đang ghi tên đó. Không tự gộp.</p>
    ${sug.list.length ? html`<ul class="list">${sug.list.map(r => html`<li><div class="grow"><b>${r.text}</b><span class="sub">${r.classes} lớp · ${r.students} học sinh</span>${r.suggestions.length ? html`<span class="sub">Gợi ý: ${r.suggestions.map(s => `${s.name}${s.match === 'exact' ? ' (khớp chính xác)' : ' (gần giống)'}`).join(', ')}</span>` : html`<span class="sub">Chưa tìm thấy trường chuẩn gần giống — hãy duyệt đề nghị trường mới ở trên.</span>`}</div>${r.suggestions.map(s => html`<button class="btn min" data-a="applySug" data-t="${r.text}" data-i="${s.id}">Gắn với ${s.name}</button>`)}</li>`)}</ul>` : html`<p class="mut">Mọi tên trường gõ tay đã được gắn.</p>`}
    <h3 class="mt">Gộp trường trùng</h3>
    <p class="mut sm">Gộp hai trường trùng tên: học sinh và lớp của trường nguồn chuyển sang trường đích, điểm không đổi. Có nhật ký và hoàn tác.</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <select id="mergeFrom" aria-label="Trường nguồn">${list.list.map(s => html`<option value="${s.id}">${s.name} (${s.students} học sinh)</option>`)}</select>
      <span aria-hidden="true">→</span>
      <select id="mergeTo" aria-label="Trường đích">${list.list.map(s => html`<option value="${s.id}">${s.name} (${s.students} học sinh)</option>`)}</select>
      <button class="btn" data-a="mergePrev">Xem trước</button>
    </div>
    <div id="mergePrev" class="mt"></div>
    <h3 class="mt">Nhật ký gộp trường</h3>
    ${merges.list.length ? html`<ul class="list">${merges.list.map(m => html`<li><div class="grow"><b>${m.from_name} → ${m.to_name}</b><span class="sub">${m.by_name} · ${m.undone ? 'đã hoàn tác' : 'đang có hiệu lực'}</span></div>${m.undone ? '' : html`<button class="btn min" data-a="mergeUndo" data-i="${m.id}">Hoàn tác</button>`}</li>`)}</ul>` : html`<p class="mut">Chưa gộp trường lần nào.</p>`}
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
  if (rank <= 3) return html`<span class="gold-rank gold-medal m${rank}" role="img" aria-label="Hạng ${rank}">${medalSvg(rank)}</span>`;
  return html`<span class="gold-rank">${rank}</span>`;
}
const ATTEND_FLAG = 'gold-attend-after-login';
export async function attendOrLogin() {
  if (st.me) { await attend(); return; }
  try { sessionStorage.setItem(ATTEND_FLAG, '1'); } catch { }
  location.hash = '#/dang-nhap';
}
function howToHtml(r) {
  const row = (label, val) => html`<li><div class="grow"><b>${label}</b></div>${val === null ? '' : html`<b>+${val} điểm</b>`}</li>`;
  return html`<ul class="list">
    ${row('Điểm danh mỗi ngày', r ? r.attendance : null)}
    ${row('Đọc một học liệu (lần đầu)', r ? r.material : null)}
    ${row('Làm một đề nghiêm túc', r ? r.exam : null)}
    ${row('Ôn đủ câu sai đến hạn mỗi ngày', r ? r.mistake : null)}
    ${row('Câu hỏi được giáo viên đánh dấu hay', r ? r.goodq : null)}
  </ul>
  ${r ? html`<p class="mut">Đọc học liệu tối đa ${r.material_daily_max} điểm/ngày; câu hỏi hay tối đa ${r.goodq_daily_max} điểm/ngày; tối đa ${r.daily_cap} điểm/ngày. Điểm tích lũy không cộng vào điểm học tập.</p>`
    : html`<p class="mut">Mức điểm do quản trị viên đặt. Đăng nhập để xem mức điểm hiện tại.</p>`}`;
}
export async function showHowTo() {
  let r = null;
  if (st.me) r = await api('goldenRatesPublic').catch(() => null);
  modal({ title: 'Cách tích điểm', body: howToHtml(r?.rates || null), okText: 'Đóng', ok: () => { } });
}
/* ================= Hết Bảng vàng — phần 6 (helper) ================= */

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
  return html`<li class="gold-row ${r.rank <= 3 ? 'm' + r.rank : ''}">${rankHtml(r.rank)}<span class="gold-av-img" style="--ring:${r.frame.color}">${avatarSvg(r.avatar, r.frame.color)}</span><span class="gold-nick">${r.nickname}</span>${r.frame.tier ? html`<span class="gold-frame" style="--fc:${r.frame.color}">Khung ${r.frame.label}</span>` : ''}<b class="gold-pts">${r.points} điểm</b></li>`;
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
  /* --- Bảng vàng (phần 6): trạng thái điểm danh cho nút ở cột trái. --- */
  let mine = null;
  if (role === 's') mine = await api('goldenMine').catch(() => null);
  /* --- Bảng vàng (phần 4): tab con Cá nhân | Trường + chi tiết trường. --- */
  const view = qs.get('xem') === 'truong' ? 'truong' : 'ca-nhan';
  const mode = qs.get('che-do') === 'total' ? 'total' : 'avg';
  const schoolSlug = qs.get('truong') || '';
  let schoolBoard = null, schoolDetail = null;
  if (tab === 'bang' && view === 'truong') {
    if (schoolSlug) schoolDetail = await api('schoolDetail', { slug: schoolSlug, period }).catch(e => { toast(e.message || 'Không mở được trường.'); return null; });
    else schoolBoard = await api('schoolBoard', { period, mode });
  }
  let prof = null, hist = null, classes = null, rates = null, reports = null, schoolReq = null, schoolSug = null, schoolList = null, schoolMerges = null;
  if (tab === 'rieng-tu') prof = await api('goldenProfile');
  if (tab === 'lich-su') hist = await api('goldenHistory');
  if (tab === 'lop') classes = await api('goldenClassesOff');
  if (tab === 'quan-tri') { rates = await api('goldenRates'); reports = await api('goldenReports'); schoolReq = await api('schoolRequests'); schoolSug = await api('schoolSuggestions'); schoolList = await api('schoolList'); schoolMerges = await api('schoolMerges'); }
  const meCard = role === 's' ? (b.me?.rank
    ? html`<div class="card gold-me"><b>Hạng của bạn: #${b.me.rank}</b> · ${b.me.points} điểm trong kỳ này${b.me.toNext !== null ? html` · còn <b>${b.me.toNext} điểm</b> nữa để lên hạng trên` : ' · bạn đang dẫn đầu bảng'}.${b.me.visible ? '' : ' Chỉ mình bạn thấy hạng này vì bạn chưa bật công khai.'}</div>`
    : html`<div class="card gold-me">Bạn chưa có điểm trong kỳ này — <button class="btn min" data-a="attend">điểm danh hôm nay · +1</button> để bắt đầu.</div>`) : '';
  const boardTab = view === 'truong'
    ? html`<div class="seg" role="group" aria-label="Bảng xếp hạng theo"><button data-a="xem" data-k="ca-nhan" aria-pressed="false">Cá nhân</button><button data-a="xem" data-k="truong" aria-pressed="true">Trường</button></div>
      ${schoolDetail ? schoolDetailHtml(schoolDetail, period)
        : schoolBoard ? html`<div class="seg mt" role="group" aria-label="Cách xếp hạng trường"><button data-a="cheDo" data-k="avg" aria-pressed="${mode === 'avg'}">Trung bình</button><button data-a="cheDo" data-k="total" aria-pressed="${mode === 'total'}">Tổng điểm</button></div>
          <p class="mut sm">Xếp theo ${mode === 'total' ? 'tổng điểm' : 'trung bình mỗi học sinh có điểm'} — chỉ hiện trường có từ 10 học sinh có điểm. Bấm vào tên trường để xem điểm theo khối.</p>
          ${schoolBoard.schools.length ? html`<ol class="gold-list">${schoolBoard.schools.map(r => schoolRow(r, mode, period))}</ol>` : html`<p class="mut">Chưa có trường nào đủ 10 học sinh có điểm trong kỳ này.</p>`}`
        : html`<p class="mut">Không tải được bảng trường.</p>`}`
    : html`<div class="seg" role="group" aria-label="Bảng xếp hạng theo"><button data-a="xem" data-k="ca-nhan" aria-pressed="true">Cá nhân</button><button data-a="xem" data-k="truong" aria-pressed="false">Trường</button></div>
      ${meCard}
      ${b.total < 10 ? html`<p class="note" role="status">Bảng vàng sẽ mở khi có 10 bạn tham gia.</p>` : ''}
      ${b.top.length
        ? html`<ol class="gold-list">${b.top.map(boardRow)}</ol><p class="mut sm">Top ${b.top.length} trong ${b.total} học sinh đang công khai điểm kỳ này.</p>`
        : html`<p class="mut">Chưa có học sinh nào công khai điểm trong kỳ này.</p>`}`;
  const tabBody = tab === 'bang' ? boardTab
    : tab === 'lich-su' ? html`<div class="card"><h2>Vì sao tôi có điểm này</h2>${historyHtml(hist.list, hist.total)}</div>`
    : tab === 'rieng-tu' ? privacySection(prof)
    : tab === 'lop' ? (classes.list.length ? classOffSection(classes.list, classes.globalOff) : html`<div class="card"><h2>Bảng vàng của lớp tôi</h2><p class="mut">Chưa có lớp nào bị tắt bảng.</p></div>`)
    : html`${adminSection(rates, reports, b.globalOff)}${schoolAdminSection(schoolReq, schoolSug, schoolList, schoolMerges)}`;
  /* --- Bảng vàng (phần 6): bố cục 40/60 cho tab Bảng xếp hạng (máy tính);
     điện thoại xếp dọc (xem CSS .gold-layout). Các tab khác giữ nguyên bố
     cục đầy đủ như phần 3 đã duyệt. --- */
  const leftCol = html`<div class="gold-side">
    <h1>Bảng vàng người học</h1>
    <p class="mut">Xếp hạng điểm tích lũy của học sinh đã chọn công khai. Bảng chỉ hiện biệt danh, ảnh đại diện mẫu và điểm — không bao giờ hiện tên thật, tên đăng nhập, lớp hay trường.</p>
    <p class="mut"><b>Cách tích điểm:</b> điểm danh mỗi ngày, đọc học liệu, làm đề nghiêm túc, ôn đủ câu sai đến hạn, câu hỏi được giáo viên đánh dấu hay. Tối đa 30 điểm/ngày.</p>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${role === 's' ? html`<button class="btn pri" data-a="attend" ${mine?.attended ? 'disabled' : ''}>${mine?.attended ? 'Đã điểm danh, +1' : 'Điểm danh hôm nay'}</button>` : ''}
      <button class="btn" data-a="howTo">Cách tích điểm</button>
    </div>
    <p class="mut sm">Tổng điểm toàn trường: <b>${b.school}</b>.</p>
  </div>`;
  put(m, html`${b.globalOff ? html`<p class="note warn">Quản trị viên đang tắt mọi phần công khai của Bảng vàng.</p>` : ''}
    ${tab === 'bang' ? '' : html`<h1>Bảng vàng người học</h1><p class="mut">Xếp hạng điểm tích lũy của học sinh đã chọn công khai. Tổng điểm toàn trường: <b>${b.school}</b>.</p>`}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" data-a="tab" data-k="${k}" aria-selected="${tab === k}">${l}</button>`)}</div>
    ${tab === 'bang'
      ? html`<div class="gold-layout">${leftCol}<div class="gold-main"><div class="seg" role="group" aria-label="Kỳ xếp hạng">${PERIODS.map(([k, l]) => html`<button data-a="per" data-k="${k}" aria-pressed="${period === k}">${l}</button>`)}</div>${boardTab}</div></div>`
      : tabBody}`);
  /* --- Bảng vàng (phần 6): khách bấm "Điểm danh hôm nay" rồi đăng nhập
     xong (student.js home() đưa về đây) thì điểm danh ngay một lần. --- */
  let afterLogin = false;
  try { afterLogin = sessionStorage.getItem(ATTEND_FLAG) === '1'; sessionStorage.removeItem(ATTEND_FLAG); } catch { }
  if (afterLogin && role === 's' && mine && !mine.attended) attend();
  return {
    per: b2 => { location.hash = '#/bang-vang?ky=' + b2.dataset.k + '&tab=' + tab + (tab === 'bang' && view === 'truong' ? '&xem=truong' : ''); },
    tab: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=' + b2.dataset.k; },
    /* --- Bảng vàng (phần 4): chuyển tab con + quản trị trường. --- */
    xem: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=bang&xem=' + b2.dataset.k; },
    cheDo: b2 => { location.hash = '#/bang-vang?ky=' + period + '&tab=bang&xem=truong&che-do=' + b2.dataset.k; },
    decideReq: async el => { const r = await api('schoolDecide', { id: el.dataset.i, ok: el.dataset.ok === '1' }).catch(e => { toast(e.message || 'Không xử lý được.'); return null; }); if (r) { toast(el.dataset.ok === '1' ? 'Đã duyệt trường mới.' : 'Đã từ chối đề nghị.'); reload(); } },
    applySug: async el => { const r = await api('schoolApplySuggestion', { text: el.dataset.t, school_id: el.dataset.i }).catch(e => { toast(e.message || 'Không gắn được.'); return null; }); if (r) { toast(`Đã gắn trường cho ${r.classes} lớp.`); reload(); } },
    mergePrev: async () => {
      const from = document.querySelector('#mergeFrom')?.value, to = document.querySelector('#mergeTo')?.value;
      if (!from || !to || from === to) { toast('Hãy chọn hai trường khác nhau.', true); return; }
      const p = await api('schoolMergePreview', { from_id: from, to_id: to }).catch(e => { toast(e.message || 'Không xem trước được.'); return null; });
      if (!p) return;
      const box = document.querySelector('#mergePrev'); if (!box) return;
      put(box, html`<div class="card"><p>Gộp <b>${p.from.name}</b> vào <b>${p.to.name}</b>: chuyển ${p.users} học sinh, ${p.classes} lớp, tổng ${p.points} điểm tích lũy của các em. Điểm của từng em không đổi.</p><div class="row"><button class="btn" data-a="mergeGo" data-f="${from}" data-t="${to}">Xác nhận gộp</button></div></div>`);
    },
    mergeGo: async el => { const r = await api('schoolMerge', { from_id: el.dataset.f, to_id: el.dataset.t }).catch(e => { toast(e.message || 'Không gộp được.'); return null; }); if (r) { toast(`Đã gộp trường (${r.users} học sinh, ${r.classes} lớp). Có thể hoàn tác.`); reload(); } },
    mergeUndo: async el => { const r = await api('schoolMergeUndo', { id: el.dataset.i }).catch(e => { toast(e.message || 'Không hoàn tác được.'); return null; }); if (r) { toast(`Đã hoàn tác gộp trường (${r.users} học sinh, ${r.classes} lớp).`); reload(); } },
    goldenHistory, attend, attendOrLogin, showHowTo, howTo: () => showHowTo(), saveNick, pickAvatar, togglePublic, showPreview, sendReport, goldClassOff,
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
  let b = null;
  try { const r = await fetch('/api/golden-board?period=week'); b = await r.json(); } catch { b = null; }
  put(m, html`<div class="guest">
    <header class="guest-top"><a class="logo" href="#/"><img src="/logo.png" alt="" width="44" height="44"><span>EduMax<small>Học chắc từng bước</small></span></a><nav class="guest-nav" aria-label="Tài khoản"><a class="btn" href="#/dang-nhap">Đăng nhập</a><a class="btn pri" href="#/dang-ky">Đăng ký</a></nav></header>
    <section class="guest-hero"><h1>Mọi kỳ thi, một nền tảng ôn luyện</h1><p class="mut">EduMax giúp học sinh ôn luyện nhiều kỳ thi trên một nền tảng: làm bài có điểm ngay, xem lời giải từng câu, ôn lại đúng câu mình sai.</p><div class="row" style="flex-wrap:wrap;gap:8px"><a class="btn pri" href="#/dang-nhap">Đăng nhập</a><a class="btn" href="#/dang-ky">Đăng ký tài khoản học sinh</a></div></section>
    <section class="guest-board card" aria-label="Bảng vàng người học"><h2>Bảng vàng người học</h2><p class="mut">Điểm tích lũy cho việc học đều đặn — bảng chỉ hiện biệt danh, ảnh đại diện mẫu và điểm.</p>
      ${!b ? html`<p class="mut">Chưa tải được Bảng vàng.</p>`
      : b.disabled ? html`<p class="mut">Bảng vàng đang tạm tắt.</p>`
      : html`${b.total < 10 ? html`<p class="note" role="status">Bảng vàng sẽ mở khi có 10 bạn tham gia.</p>` : ''}
        ${b.top.length ? html`<ol class="gold-list">${b.top.map(boardRow)}</ol><p class="mut sm">Top ${b.top.length} trong ${b.total} học sinh đang công khai điểm tuần này.</p>` : html`<p class="mut">Chưa có học sinh nào công khai điểm.</p>`}
        <div class="row mt" style="flex-wrap:wrap;gap:8px"><button class="btn pri" id="guestAttend">Điểm danh hôm nay</button><button class="btn" id="guestHowTo">Cách tích điểm</button></div>`}
    </section>
    <section class="guest-feats"><h2>Tính năng chính</h2><ul class="guest-feat-list">
      <li><b>Làm bài, có điểm ngay</b><span class="mut">Nộp bài là biết điểm và xem được lời giải từng câu.</span></li>
      <li><b>Ôn lại đúng câu mình sai</b><span class="mut">Câu sai được nhắc ôn lại đúng lúc, đến khi thuộc.</span></li>
      <li><b>Bảng vàng người học</b><span class="mut">Điểm danh, đọc học liệu, làm đề nghiêm túc đều được cộng điểm.</span></li>
      <li><b>Lịch thi và nhắc ôn</b><span class="mut">Xem lịch thi các kỳ và ôn lại câu sai đến hạn.</span></li>
    </ul></section>
    <footer class="guest-foot">© 2026 EduMax · edumax.id.vn</footer>
  </div>`);
  const at = $('#guestAttend', m), hw = $('#guestHowTo', m);
  if (at) at.addEventListener('click', attendOrLogin);
  if (hw) hw.addEventListener('click', () => showHowTo());
}
/* ================= Hết Bảng vàng — phần 1 ================= */
