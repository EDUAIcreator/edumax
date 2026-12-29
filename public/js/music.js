/* Trình phát nhạc nền — xem đặc tả nhạc nền.
 * Phần 5+4: giao diện quản lý cho quản trị viên (thẻ trong trang Người dùng).
 * Phần 1 (trình phát: nút + bảng nhạc + một thẻ <audio> duy nhất) sẽ thêm
 * vào file này sau; khởi tạo một lần qua <script type="module"> trong
 * index.html — xem .preview/music/WIRING.md (không sửa public/js/app.js). */
import { $, api, upload, html, confirm, toast, reload, st } from './core.js';
import { t, tHtml, tStr, setLang, getLang } from './i18n.js';

/* Đợt 1 lỗi 7 — nút nhạc từng được nạp 2 lần: index.html nạp
 * /js/music.js?v=… còn teacher.js import ./music.js không có ?v=…
 * (trình duyệt coi là 2 module khác nhau) nên buildDom chạy 2 lần:
 * 2 nút nhạc, 2 thanh mini, 2 bảng, 2 thẻ <audio>. Cờ trên window
 * (dùng chung cho cả 2 thực thể module) để chỉ thực thể đầu tiên
 * khởi tạo trình phát; thực thể còn lại chỉ xuất các hàm thuần
 * (musicAdminCard/musicAdminActions) cho teacher.js dùng. */
const CLAIMED = (() => { if (window.__edumaxMusicClaimed) return false; window.__edumaxMusicClaimed = true; return true; })();

const GROUP_LABEL = { focus: 'Tập trung', relax: 'Thư giãn', nature: 'Âm thanh thiên nhiên', season: 'Theo mùa' };
const day = s => (s || '').split('-').reverse().join('/');

/* Thẻ quản lý nhạc trong trang Người dùng (chỉ quản trị viên; MU lấy từ
 * api('musicList')). Nghe thử dùng <audio controls preload="none"> nên
 * chưa bấm phát thì không tải byte nhạc nào.
 * Đợt 1 lỗi 1 (28/12): tham số map của hàng bài nhạc từng tên là `t` nên che
 * hàm dịch `t()` import từ i18n.js — `t('music.nguon_a_href')` ném
 * "t is not a function" ngay khi có ≥1 bài nhạc, cả trang #/nguoi-dung rơi
 * vào "Không tải được nội dung". Đổi tham số thành `tr`, giữ nguyên các
 * lệnh gọi t('...') cho hàm dịch. */
export function musicAdminCard(MU) {
  if (!MU) return '';
  return html`<div class="card" id="musicAdmin"><div class="row sp"><h2>${t('music.quan_ly_nhac_nen')}</h2><label class="chk" style="margin:0"><input type="checkbox" data-change="muToggle" ${MU.enabled ? 'checked' : ''}><span>${t('music.bat_nhac_nen_cho_moi_nguoi')}</span></label></div>
  <p class="mut sm">${t('music.chi_quan_tri_vien_tai_nhac')} <code>node scripts/make-sample-music.mjs</code> ${t('music.roi_tai_file_len_day')}</p>
  ${MU.tracks.length ? html`<div class="tw"><table><thead><tr><th>${t('music.bai')}</th><th>${t('music.nhom')}</th><th>${t('music.trang_thai')}</th><th>${t('music.nghe_thu')}</th><th></th></tr></thead><tbody>${MU.tracks.map((tr, i) => html`<tr><td class="t0"><b lang="vi" data-user-content>${tr.title}</b><small>${tr.artist} ${t('music.nguon_a_href')} <a href="${tr.license_url}" target="_blank" rel="noopener">${tr.source}</a></small></td><td>${GROUP_LABEL[tr.grp] || tr.grp}${tr.grp === 'season' && tr.season_label ? html`<small> · ${tr.season_label}</small>` : ''}</td><td>${tr.hidden ? tStr('music.da_an') : tStr('music.dang_hien')}</td><td><audio controls preload="none" src="/file/${tr.file_id}" style="width:180px;height:32px" aria-label="${t('music.nghe_thu')} ${tr.title}"></audio></td><td><div class="row"><button class="btn min" data-a="muUp" data-i="${tr.id}" ${i === 0 ? 'disabled' : ''} aria-label="${t('music.dua_len_tren', { title: esc(tr.title) })}">↑</button><button class="btn min" data-a="muDown" data-i="${tr.id}" ${i === MU.tracks.length - 1 ? 'disabled' : ''} aria-label="${t('music.dua_xuong_duoi', { title: esc(tr.title) })}">↓</button><button class="btn min" data-a="muHide" data-i="${tr.id}">${tr.hidden ? tStr('music.hien_lai') : tStr('music.an')}</button><button class="btn min dan" data-a="muDel" data-i="${tr.id}">${t('music.xoa')}</button></div></td></tr>`)}</tbody></table></div>` : html`<p class="mut">${t('music.chua_co_bai_nhac_nao')}</p>`}  <h3 class="mt">${t('music.dang_bai_nhac_moi')}</h3>
  <div class="row" style="align-items:flex-end"><label class="f grow" style="margin:0"><span>${t('music.tep_mp3_hoac_m4a_toi_da')}</span><input type="file" id="muFile" accept=".mp3,.m4a,audio/mpeg,audio/mp4"></label><label class="f" style="margin:0"><span>${t('music.ten_bai')}</span><input id="muTitle" maxlength="200" placeholder="${t('music.placeholder_bai_thu')}"></label><label class="f" style="margin:0"><span>${t('music.tac_gia')}</span><input id="muArtist" maxlength="200" placeholder="${t('music.placeholder_tac_gia_thu')}"></label></div>
  <div class="row mt" style="align-items:flex-end"><label class="f" style="margin:0"><span>${t('music.nhom')}</span><select id="muGrp" data-change="muGrp">${Object.entries(GROUP_LABEL).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label><label class="f" id="muSeasonWrap" style="margin:0" hidden><span>${t('music.mua')}</span><select id="muSeason">${MU.seasons.map(s => html`<option value="${s.id}">${s.label} · ${day(s.start_day)} – ${day(s.end_day)}</option>`)}</select></label><label class="f grow" style="margin:0"><span>${t('music.nguon_va_giay_phep_bat_buoc')}</span><input id="muSource" maxlength="500" placeholder="${t('music.placeholder_nguon_thu')}"></label><label class="f grow" style="margin:0"><span>${t('music.lien_ket_giay_phep_bat_buoc')}</span><input id="muLicense" maxlength="500" placeholder="https://…"></label><button class="btn pri" data-a="muSave">${t('music.dang_bai')}</button></div>
  <h3 class="mt">${t('music.nhac_theo_mua')}</h3>
  ${MU.seasons.length ? html`<ul class="list">${MU.seasons.map(s => html`<li><div class="grow"><b>${s.label}</b><span class="sub">${day(s.start_day)} – ${day(s.end_day)}</span></div><button class="btn min dan" data-a="muSeasonDel" data-i="${s.id}">${t('music.xoa_mua')}</button></li>`)}</ul>` : html`<p class="mut">${t('music.chua_dat_mua_nao')}</p>`}
  <div class="row" style="align-items:flex-end"><label class="f" style="margin:0"><span>${t('music.mua')}</span><select id="muSeasonLabel">${MU.seasonsAllowed.map(s => html`<option>${s}</option>`)}</select></label><label class="f" style="margin:0"><span>${t('music.tu_ngay')}</span><input type="date" id="muSeasonStart"></label><label class="f" style="margin:0"><span>${t('music.den_ngay')}</span><input type="date" id="muSeasonEnd"></label><button class="btn" data-a="muSeasonSave">${t('music.dat_mua')}</button></div>
  <p class="mut sm">${t('music.muc_ghi_cong_bang_nhac_cua')}</p></div>`;
}

const list = () => api('musicList');
export function musicAdminActions() {
  return {
    muToggle: async b => { await api('musicEnabled', { enabled: b.checked }); toast(b.checked ? tStr('music.da_bat_nhac_nen') : tStr('music.da_tat_nhac_nen')); reload(); },
    muGrp: b => { const w = $('#muSeasonWrap'); if (w) w.hidden = b.value !== 'season'; },
    muSave: async () => {
      const f = $('#muFile')?.files?.[0];
      if (!f) throw new Error(tStr('music.hay_chon_tep_mp3_hoac_m4a_truoc'));
      const grp = $('#muGrp').value;
      const up = await upload('music', f);
      await api('musicSave', { file_id: up.id, title: $('#muTitle').value, artist: $('#muArtist').value, grp, season_id: grp === 'season' ? $('#muSeason').value : '', source: $('#muSource').value, license_url: $('#muLicense').value });
      toast(tStr('music.da_dang_bai_nhac')); reload();
    },
    muHide: async b => { const r = await api('musicList'); const t = r.tracks.find(x => x.id === b.dataset.i); await api('musicToggle', { id: b.dataset.i, hidden: !t?.hidden }); toast(t?.hidden ? tStr('music.da_hien_lai_bai') : tStr('music.da_an_bai')); reload(); },
    muDel: b => confirm(tStr('music.xoa_bai_nhac_nay'), tStr('music.tep_nhac_tren_dia_cung_bi_xoa_va_khong_khoi_p'), tStr('music.xoa_bai'), async () => { await api('musicDelete', { id: b.dataset.i }); toast(tStr('music.da_xoa_bai_nhac')); reload(); }),
    muUp: async b => { const r = await list(), ids = r.tracks.map(x => x.id), i = ids.indexOf(b.dataset.i); if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await api('musicReorder', { ids }); reload(); } },
    muDown: async b => { const r = await list(), ids = r.tracks.map(x => x.id), i = ids.indexOf(b.dataset.i); if (i >= 0 && i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; await api('musicReorder', { ids }); reload(); } },
    muSeasonSave: async () => { await api('musicSeasonSave', { label: $('#muSeasonLabel').value, start_day: $('#muSeasonStart').value, end_day: $('#muSeasonEnd').value }); toast(tStr('music.da_dat_mua')); reload(); },
    muSeasonDel: b => confirm(tStr('music.xoa_mua_nay'), tStr('music.chi_xoa_duoc_khi_khong_con_bai_nhac_nao_thuoc'), tStr('music.xoa_mua'), async () => { await api('musicSeasonDelete', { id: b.dataset.i }); toast(tStr('music.da_xoa_mua')); reload(); }),
  };
}

/* ================= Phần 1: trình phát (nút + bảng nhạc) =================
 * Một thẻ <audio> duy nhất, tạo một lần ở đây, nằm ngoài #app/#main nên
 * chuyển trang trong EduMax không ngắt nhạc. Chưa bấm phát thì không đặt
 * src nên không tải byte nhạc nào (preload="none"). Nhạc mặc định TẮT
 * (không tự phát): chỉ phát khi người dùng bấm; mở lại trang thì hiện
 * "Tiếp tục nghe". Nhiều tab: BroadcastChannel — tab nào phát thì các
 * tab khác dừng. Khởi tạo một lần qua <script type="module"> trong
 * index.html — xem .preview/music/WIRING.md (không sửa public/js/app.js).
 * Đợt 1 lỗi 7: CHỈ MỘT nút nhạc duy nhất trong toàn app (#musicBtn),
 * nằm TRONG thanh chrome (không nổi đè nội dung): desktop thì cạnh
 * chuông trong sidebar, điện thoại thì cạnh chuông trên thanh trên
 * (placeBtn dời nút khi đổi cỡ màn hình). Thanh mini cũ đã bỏ: khi
 * đang phát, chính nút nhạc hiện sóng nhạc + bảng nhạc có nút phát/
 * tạm dừng và "Tiếp tục nghe", nên mini không còn cần và từng đè
 * lên thanh nút dính đáy ở màn hình soạn đề trên điện thoại. */

const LS = 'edumax-music';
const TAB = Math.random().toString(36).slice(2);
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loadStore = () => { try { const s = JSON.parse(localStorage.getItem(LS) || '{}'); return s && typeof s === 'object' ? s : {}; } catch { return {}; } };
let store = loadStore();
store.volume = typeof store.volume === 'number' ? Math.min(1, Math.max(0, store.volume)) : 0.8;
store.repeat = ['off', 'all', 'one'].includes(store.repeat) ? store.repeat : 'off';
store.enabled = store.enabled !== false;
store.sleepMin = [0, 15, 30, 60].includes(store.sleepMin) ? store.sleepMin : 0;
const saveStore = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch { } };

const NOTE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
const PREV_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>';
const NEXT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>';
const REPEAT_LABEL = { get off() { return tStr('music.tat'); }, get all() { return tStr('music.repeat_all'); }, get one() { return tStr('music.mot_bai'); } };

let audio = null, btn = null, panel = null, inited = false;
/* Phần 2: lượt làm bài đang ở trong phòng thi (null = không ở trong phòng thi),
 * showResume = nhạc đang tạm dừng vì âm thanh khác (video/tệp nghe);
 * bảng nhạc hiện nút "Tiếp tục nghe" để phát lại (không tự phát lại). */
let inExamId = null, showResume = false, lastAudioErr = 0;
let player = null, playerLoaded = false, current = null, playing = false, panelOpen = false;
let lastMe = null, sleepTimer = null;
/* Phần 2 đặt true khi vào chế độ Thi (ẩn nút nhạc, dừng nhạc). */
let examHidden = false;
export const setExamHidden = v => { examHidden = !!v; paint(); };
const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('edumax-music') : null;

async function ensurePlayer() {
  if (playerLoaded) return player;
  playerLoaded = true;
  try { player = await api('musicPlayer'); } catch { player = null; }
  return player;
}
const flatTracks = () => (player?.groups || []).flatMap(g => g.tracks.map(t => ({ ...t, group: g.key })));
const resumeTrack = () => flatTracks().find(t => t.id === store.trackId) || null;

function setSession(t) {
  try {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || 'EduMax' });
    navigator.mediaSession.setActionHandler('play', () => togglePlay());
    navigator.mediaSession.setActionHandler('pause', () => pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => stepTrack(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => stepTrack(1));
  } catch { /* trình duyệt không hỗ trợ hết thì thôi */ }
}
function scheduleSleep() {
  clearTimeout(sleepTimer); sleepTimer = null;
  if (store.sleepMin && store.sleepUntil > Date.now() && playing)
    sleepTimer = setTimeout(() => fadeStop(), store.sleepUntil - Date.now());
}
function setSleep(min) {
  store.sleepMin = min; store.sleepUntil = min ? Date.now() + min * 60000 : 0; saveStore();
  scheduleSleep(); paint();
}
/* Nhỏ dần âm lượng ~1,5 giây rồi dừng (phần 2 dùng khi vào chế độ Thi). */
export function fadeStop() {
  if (!audio || !playing) { if (audio) pause(); return; }
  const v0 = audio.volume, t0 = Date.now();
  const step = () => {
    if (!playing) return;
    const k = 1 - (Date.now() - t0) / 1500;
    if (k > 0) { audio.volume = Math.max(0, v0 * k); setTimeout(step, 100); }
    else { pause(); audio.volume = store.volume; }
  };
  step();
}
function pause() { if (!audio) return; audio.pause(); playing = false; paint(); }
/* Dừng hẳn: tắt tiếng + gỡ src để không giữ kết nối (phần 2 dùng khi đăng xuất). */
export function stopAll() { clearTimeout(sleepTimer); sleepTimer = null; showResume = false; if (!audio) return; pause(); audio.removeAttribute('src'); audio.load(); current = null; paint(); }
async function playTrack(t) {
  if (!t) return;
  const p = await ensurePlayer();
  if (!p?.enabled) { toast(tStr('music.nhac_nen_dang_tat')); return; }
  if (!store.enabled) { toast(tStr('music.ban_da_tat_nhac_nen_bat')); return; }
  if (current?.id !== t.id || !audio.getAttribute('src')) { audio.src = '/file/' + t.file_id; current = t; }
  try { await audio.play(); }
  catch { if (Date.now() - lastAudioErr > 2000) toast(tStr('music.khong_phat_duoc_bai_nay_thu')); return; }
  playing = true; showResume = false;
  store.trackId = t.id; saveStore();
  bc?.postMessage({ t: 'play', tab: TAB });
  setSession(t); scheduleSleep(); paint();
}
function togglePlay() {
  if (playing) { pause(); return; }
  if (current) { playTrack(current); return; }
  const rt = resumeTrack(), all = flatTracks();
  playTrack(rt || all[0]);
}
function stepTrack(d) {
  const all = flatTracks(); if (!all.length) return;
  const i = all.findIndex(t => t.id === current?.id);
  playTrack(all[(i < 0 ? (d > 0 ? -1 : 0) : i + d + all.length) % all.length]);
}
function cycleRepeat() {
  store.repeat = store.repeat === 'off' ? 'all' : store.repeat === 'all' ? 'one' : 'off';
  audio.loop = store.repeat === 'one'; saveStore(); paint();
}

function renderPanel() {
  if (!panel || !player) return;
  const cur = store.group && player.groups.some(g => g.key === store.group) ? store.group : player.groups[0]?.key;
  store.group = cur;
  panel.querySelector('.music-groups').innerHTML = player.groups.map(g => `<button type="button" role="tab" aria-selected="${g.key === cur}" data-g="${g.key}">${esc(g.label)}</button>`).join('');
  const list = player.groups.find(g => g.key === cur)?.tracks || [];
  panel.querySelector('.music-tracks').innerHTML = list.length
    ? list.map(t => `<button type="button" class="music-track${current?.id === t.id ? ' on' : ''}" data-tid="${t.id}"${current?.id === t.id ? ' aria-current="true"' : ''}><b lang="vi" data-user-content>${esc(t.title)}</b><span>${esc(t.artist)}</span></button>`).join('')
    : `<p class="mut">${tStr('music.nhom_nay_chua_co_bai_nao')}</p>`;
  const cr = panel.querySelector('[data-f=credits]');
  if (cr) cr.innerHTML = (player.credits || []).map(c => `<li><b lang="vi" data-user-content>${esc(c.title)}</b> — ${esc(c.artist)} ${tHtml('music.nguon_a_href_2')} <a href="${esc(c.license_url)}" target="_blank" rel="noopener">${esc(c.source)}</a></li>`).join('') || `<li>${tStr('music.chua_co_bai_nao')}</li>`;
}
function paint() {
  if (!btn) return;
  const logged = !!st.me;
  /* Nút nhạc duy nhất: ẩn khi chưa đăng nhập, khi đang thi, hoặc khi
   * quản trị đã tắt nhạc nền cho mọi người. */
  btn.hidden = !logged || examHidden || player?.enabled === false;
  btn.classList.toggle('playing', playing);
  btn.setAttribute('aria-pressed', String(playing));
  btn.setAttribute('aria-label', playing ? tStr('music.nhac_nen_dang_phat', { title: current?.title || '' }) : tStr('music.nhac_nen'));
  if (panel) {
    const title = panel.querySelector('[data-f=title]');
    if (title) title.textContent = current ? current.title : tStr('music.chua_chon_bai');
    const artist = panel.querySelector('[data-f=artist]');
    if (artist) artist.textContent = current ? current.artist : '';
    const playBtn = panel.querySelector('[data-m=play]');
    if (playBtn) { playBtn.innerHTML = playing ? PAUSE_SVG : PLAY_SVG; playBtn.setAttribute('aria-label', playing ? tStr('music.tam_dung') : tStr('music.phat')); }
    const rep = panel.querySelector('[data-f=repeat]');
    if (rep) rep.textContent = REPEAT_LABEL[store.repeat];
    const tog = panel.querySelector('[data-m=enable]');
    if (tog) tog.setAttribute('aria-checked', String(store.enabled));
    panel.querySelectorAll('[data-m=sleep]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === store.sleepMin)));
    const resume = panel.querySelector('[data-m=resume]');
    if (resume) { const rt = resumeTrack(); resume.hidden = !(rt && !playing && panelOpen); const b = resume.querySelector('[data-f=resume]'); if (b && rt) b.textContent = rt.title; }
  }
  if (panel) panel.querySelectorAll('.music-track').forEach(b => {
    const on = b.dataset.tid === current?.id;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch { }
}
/* Đợt 1 lỗi 7: đặt MỘT nút nhạc duy nhất vào đúng chỗ trong thanh
 * chrome — desktop: ngay sau chuông trong sidebar (.me .row);
 * điện thoại (≤900px): ngay sau chuông trên thanh trên (.top).
 * Nút là phần tử duy nhất nên chỉ "dời" chứ không tạo thêm; chrome
 * dựng lại (mobile.js vẽ lại .top khi đổi cỡ màn hình) thì nút bị
 * gỡ khỏi cây — sync() chạy mỗi 2 giây nên tự gắn lại. */
function placeBtn() {
  if (!btn) return;
  const mob = matchMedia('(max-width: 900px)').matches;
  const host = mob ? document.querySelector('.top .mbell') : document.querySelector('#bellSlot');
  const parent = host?.parentElement;
  if (!parent) return;
  if (btn.parentElement !== parent || btn.previousElementSibling !== host) parent.insertBefore(btn, host.nextSibling);
}
/* Mục 5 (28/12) — neo bảng nhạc PHÍA TRÊN thanh nút dính đáy.
 * Nguyên nhân gốc: bảng neo cố định bottom:84px (desktop) / 76px
 * (điện thoại) nên khi thanh .bar dính đáy hiện ra ở cuối trang soạn
 * đề / nộp tự luận, hoặc nút chính dính trong aside #sum ở trang giao
 * bài, bảng đè lên nút — đo thật: soạn đề 1440×900 che nút "Lưu để
 * giao bài" 5.960 px²; giao bài 1440×900 che kín nút "Tạo kỳ thi và
 * lấy mã" 11.676 px²; soạn đề 390 px che nút Lưu 5.054 px².
 * Cách neo mới: đo vị trí thật của các thanh đáy đang hiện trong
 * viewport (.bar, .mnav, .lh-fab) và nút chính dính (#sum .btn.pri)
 * rồi đặt đáy bảng ngay trên mép trên của chúng (+12px); chỉ xét
 * phần tử giao với bề ngang của bảng; bảng quá cao thì cuộn bên
 * trong (max-height theo đáy mới, giữ trần 560px). Chạy khi mở bảng,
 * khi cuộn / đổi cỡ màn hình, và mỗi lần sync() (trang vẽ lại). */
function anchorPanel() {
  if (!panel || !panelOpen) return;
  const vh = innerHeight;
  const mob = matchMedia('(max-width: 900px)').matches;
  let clear = mob ? 76 : 84; /* đáy mặc định trong CSS: trên .mnav / đáy trang */
  const pr = panel.getBoundingClientRect();
  const consider = el => {
    if (!el || el.hidden) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    if (r.height <= 0 || r.top >= vh || r.bottom <= 0) return;
    if (Math.min(pr.right, r.right) - Math.max(pr.left, r.left) <= 0) return;
    clear = Math.max(clear, Math.ceil(vh - r.top) + 12);
  };
  /* Thanh nút dính đáy + thanh dưới điện thoại + nút "Giao bài" cố định
   * ở đáy trang lớp (.lh-fab, chỉ hiện ≤900px). */
  document.querySelectorAll('.bar, .mnav, .lh-fab').forEach(consider);
  /* Nút chính dính trong aside tóm tắt ở trang giao bài
   * (#/ky-thi/moi, "Tạo kỳ thi và lấy mã"): aside sticky trên desktop,
   * nằm cuối luồng trên điện thoại — khi nút đang hiện trong viewport
   * thì bảng phải nằm trên nó. */
  document.querySelectorAll('#sum .btn.pri').forEach(consider);
  panel.style.bottom = clear + 'px';
  panel.style.maxHeight = `min(560px, calc(100dvh - ${clear + 16}px))`;
}
async function togglePanel(force) {
  panelOpen = force !== undefined ? force : !panelOpen;
  if (panelOpen) { await ensurePlayer(); renderPanel(); panel.hidden = false; paint(); anchorPanel(); panel.querySelector('.music-x')?.focus(); /* phần 6: mở bảng thì đưa tiêu điểm vào trong bảng */ }
  else { const inside = panel.contains(document.activeElement); panel.hidden = true; panel.style.bottom = ''; panel.style.maxHeight = ''; paint(); if (inside) btn?.focus(); /* phần 6: đóng bảng thì trả tiêu điểm về nút nhạc */ }
}
async function sync() {
  const me = st.me?.id || null;
  if (me && me !== lastMe) { lastMe = me; playerLoaded = false; await ensurePlayer(); renderPanel(); }
  if (!me) {
    lastMe = null;
    if (playing || current) stopAll(); /* đăng xuất: dừng hẳn, không giữ bài */
    if (inExamId) { inExamId = null; setExamHidden(false); }
    applyQuiet(false);
  } else {
    const m = /^#\/lam-bai\/([\w-]+)$/.exec(hashPath());
    if (m) checkExam(m[1]);
    else if (inExamId) { inExamId = null; setExamHidden(false); /* ra khỏi phòng thi: không tự phát lại */ }
    /* Mục 7: vào làm bài tự luận / vào trận đấu trường thì tắt nhạc nền
     * + ẩn nút nhạc; ra khỏi thì hiện lại nút, không tự phát lại.
     * sync() chạy mỗi 2 giây nên bắt được cả khi trang vẽ xong sau
     * hashchange (trang tự luận/trận vẽ bất đồng bộ sau khi gọi API). */
    applyQuiet(inEssayDoing() || inArenaMatch());
  }
  placeBtn(); /* chrome có thể đã dựng lại: gắn lại nút nhạc nếu bị gỡ */
  if (panelOpen) anchorPanel(); /* trang vẽ lại có thể dời thanh .bar: neo lại bảng */
  paint();
}
/* Phần 2: vào phòng thi — hỏi máy chủ xem lượt làm này có phải chế độ Thi
 * hay giáo viên đã tắt nhạc; nếu đúng thì nhỏ dần rồi dừng + ẩn nút nhạc
 * (cả tab khác đang phát cũng dừng qua BroadcastChannel). Luyện tập: cho nghe. */
async function checkExam(id) {
  if (inExamId === id) return;
  inExamId = id;
  let st8 = null;
  try { st8 = await api('musicExamState', { attempt_id: id }); } catch { st8 = null; }
  if (inExamId !== id) return; /* đã rời khỏi trong lúc chờ máy chủ */
  if (st8?.inExam && (st8.mode === 'exam' || st8.musicOff)) {
    setExamHidden(true);
    if (panelOpen) togglePanel(false);
    bc?.postMessage({ t: 'stop', tab: TAB });
    fadeStop();
  } else setExamHidden(false);
}

/* Mục 7 (28/12) — tắt nhạc nền khi đang LÀM BÀI TỰ LUẬN và khi đang
 * TRONG TRẬN ĐẤU TRƯỜNG, giống phòng thi; ra khỏi thì hiện lại nút,
 * KHÔNG tự phát lại. Nhận biết bằng route + dấu hiệu DOM của chính
 * trang đó (không cần gọi thêm API):
 * - Tự luận: route #/tu-luan/<id> VÀ trang có ô làm bài (.essaybox).
 *   Trang xem điểm/bài đã nộp (học sinh, e.can=false) và trang giáo
 *   viên (danh sách bài nộp) không có ô này nên nhạc vẫn dùng được.
 * - Đấu trường: route #/dau-truong VÀ màn hình trận đang vẽ
 *   (.arena-score, chỉ drawMatch vẽ). Phòng chờ (drawLobby) và trang
 *   kết quả (drawResult) không có nên nhạc vẫn dùng được bình thường.
 * Âm thanh riêng của đấu trường (WebAudio trong arena.js) là kênh
 * độc lập — tắt nhạc nền không tắt tiếng đấu trường và ngược lại. */
let quietMode = false; /* đang ở chế độ im lặng (tự luận / đấu trường) */
/* Đường dẫn hash đã bỏ phần query (?lang=en…): app cũng tách query trước
 * khi khớp route (app.js go()), nên nhận biết ở đây phải tách giống vậy
 * — không thì vào tự luận/trận bằng link ?lang=en sẽ không tắt nhạc. */
const hashPath = () => (location.hash || '').split('?')[0];
const inEssayDoing = () => /^#\/tu-luan\/([\w-]+)$/.test(hashPath()) && !!document.querySelector('.essaybox');
const inArenaMatch = () => hashPath() === '#/dau-truong' && !!document.querySelector('.arena-score');
function applyQuiet(on) {
  if (on === quietMode) return;
  quietMode = on;
  if (on) {
    setExamHidden(true);
    if (panelOpen) togglePanel(false);
    bc?.postMessage({ t: 'stop', tab: TAB });
    fadeStop();
  } else if (!inExamId) setExamHidden(false); /* ra khỏi: hiện lại nút, không tự phát lại */
}
export const isQuietMode = () => quietMode;

function buildDom() {
  audio = document.createElement('audio');
  audio.preload = 'none'; audio.id = 'edumax-music-audio'; audio.volume = store.volume;
  audio.loop = store.repeat === 'one'; /* phần 7: khôi phục lặp sau khi tải lại trang */
  document.body.appendChild(audio);
  audio.addEventListener('play', () => { playing = true; paint(); });
  audio.addEventListener('pause', () => { playing = false; paint(); });
  audio.addEventListener('ended', () => {
    if (store.repeat === 'one') return; // audio.loop đã xử lý
    if (store.repeat === 'all') { stepTrack(1); return; }
    playing = false; paint();
  });
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    lastAudioErr = Date.now(); /* phần 7: để playTrack khỏi báo trùng */
    playing = false; toast(tStr('music.khong_tai_duoc_bai_nhac_nay')); paint();
  });
  if (bc) bc.onmessage = e => {
    const m = e.data || {}; if (m.tab === TAB) return;
    if (m.t === 'play' && playing) pause();
    if (m.t === 'stop') stopAll();
  };

  /* Đợt 1 lỗi 7: nút nhạc DUY NHẤT (#musicBtn), dạng nút biểu tượng
   * trong thanh chrome (class .ic như chuông), KHÔNG nổi fixed nên
   * không đè được bất kỳ nút nào. Tạo xong thì placeBtn() dời vào
   * đúng chỗ (sidebar desktop / thanh trên điện thoại); chưa có chỗ
   * (chưa đăng nhập, chrome chưa dựng) thì nằm ở body và đang ẩn. */
  btn = document.createElement('button');
  btn.id = 'musicBtn'; btn.className = 'music-btn ic'; btn.type = 'button';
  btn.setAttribute('aria-label', tStr('music.nhac_nen')); btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = NOTE_SVG + '<span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span>';
  btn.hidden = true;
  btn.addEventListener('click', () => togglePanel());
  document.body.appendChild(btn);
  placeBtn();

  panel = document.createElement('div');
  panel.id = 'musicPanel'; panel.className = 'music-panel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', tStr('music.nhac_nen'));
  panel.innerHTML = `<div class="music-head"><h2>${tHtml('music.nhac_nen')}</h2><button type="button" class="music-x" data-m="close" aria-label="${tHtml('music.dong_bang_nhac')}">✕</button></div>
  <label class="music-switch"><span>${tHtml('music.bat_nhac_nen')}</span><button type="button" class="music-toggle" data-m="enable" role="switch" aria-checked="true" aria-label="${tHtml('music.bat_hoac_tat_nhac_nen')}"><i></i></button></label>
  <div class="music-now" aria-live="polite"><b data-f="title">${tHtml('music.chua_chon_bai')}</b><span data-f="artist"></span></div>
  <div class="music-transport">
    <button type="button" data-m="prev" aria-label="${tHtml('music.bai_truoc')}">${PREV_SVG}</button>
    <button type="button" data-m="play" class="music-play" aria-label="${tHtml('music.phat')}">${PLAY_SVG}</button>
    <button type="button" data-m="next" aria-label="${tHtml('music.bai_sau')}">${NEXT_SVG}</button>
    <button type="button" data-m="repeat" aria-label="${tHtml('music.lap_lai')}">↻ <span data-f="repeat">${tHtml('music.tat')}</span></button>
  </div>
  <div class="music-vol"><label for="musicVol">${tHtml('music.am_luong')}</label><input id="musicVol" type="range" min="0" max="100" value="${Math.round(store.volume * 100)}" aria-label="${tHtml('music.am_luong')}"><span class="music-ios-note" hidden>${tHtml('music.dung_nut_am_luong_tren_may')}</span></div>
  <div class="music-sleep" role="group" aria-label="${tHtml('music.hen_gio_tat')}"><span>${tHtml('music.hen_gio_tat')}</span><button type="button" data-m="sleep" data-v="0" aria-pressed="true">${tHtml('music.tat')}</button><button type="button" data-m="sleep" data-v="15">${tHtml('music.15_phut')}</button><button type="button" data-m="sleep" data-v="30">${tHtml('music.30_phut')}</button><button type="button" data-m="sleep" data-v="60">${tHtml('music.60_phut')}</button></div>
  <div class="music-groups" role="tablist" aria-label="${tHtml('music.nhom_nhac')}"></div>
  <div class="music-tracks"></div>
  <button type="button" class="music-resume" data-m="resume" hidden>${tHtml('music.tiep_tuc_nghe')} <b data-f="resume"></b></button>
  <div class="music-credits"><h3>${tHtml('music.ghi_cong')}</h3><ul data-f="credits"></ul></div>`;
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-m],[data-g],[data-tid]'); if (!b) return;
    if (b.dataset.g) { store.group = b.dataset.g; saveStore(); renderPanel(); return; }
    if (b.dataset.tid) { const t = flatTracks().find(x => x.id === b.dataset.tid); playTrack(t); return; }
    const m = b.dataset.m;
    if (m === 'close') togglePanel(false);
    else if (m === 'play') togglePlay();
    else if (m === 'prev') stepTrack(-1);
    else if (m === 'next') stepTrack(1);
    else if (m === 'repeat') cycleRepeat();
    else if (m === 'sleep') setSleep(+b.dataset.v);
    else if (m === 'resume') { const rt = resumeTrack(); if (rt) playTrack(rt); }
    else if (m === 'enable') { store.enabled = !store.enabled; saveStore(); if (!store.enabled) pause(); paint(); }
  });
  panel.querySelector('#musicVol').addEventListener('input', e => {
    store.volume = +e.target.value / 100; audio.volume = store.volume; saveStore();
  });
  if (isIOS()) {
    const v = panel.querySelector('#musicVol'); if (v) v.hidden = true;
    const n = panel.querySelector('.music-ios-note'); if (n) n.hidden = false;
  }
  document.body.appendChild(panel);

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panelOpen) togglePanel(false); });
  /* Phần 2: mở video/tệp nghe/hoạt động có âm thanh khác thì tạm dừng nhạc;
   * khi âm thanh kia hết hoặc tạm dừng thì hiện nút "Phát tiếp" (thanh nhỏ
   * + nút "Tiếp tục nghe" trong bảng). Không tự phát lại. */
  document.addEventListener('play', e => {
    if (!audio || e.target === audio || !playing) return;
    pause(); showResume = true;
    const done = () => { showResume = true; paint(); };
    e.target.addEventListener('ended', done, { once: true });
    e.target.addEventListener('pause', done, { once: true });
    paint();
  }, true);
  document.addEventListener('click', e => {
    const v = e.target.closest?.('.yt[data-a=yt], a[href*="youtube.com/watch"], a[href*="youtu.be/"]');
    if (!v || !playing) return;
    pause(); showResume = true; paint();
  });
  /* Mục "Nhạc nền" trong menu Thêm trên điện thoại (nối sau, xem WIRING.md). */
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-music-open]');
    if (b) { e.preventDefault(); togglePanel(true); }
  });
}

/* Khởi tạo một lần khi module được nạp (script tag ở index.html hoặc
 * import từ trang quản trị). Gọi lại cũng không tạo thêm thẻ audio. */
export async function initMusic() {
  if (!CLAIMED || inited || typeof document === 'undefined') return; inited = true;
  /* Chờ từ điển tải xong mới vẽ: buildDom/paint gọi tStr() — chạy trước
   * initLang sẽ ra nhãn rỗng + lỗi console 'missing key'. persist:false để
   * không ghi đè lựa chọn EN đã lưu (giai đoạn A ép VI tạm thời). */
  await setLang(getLang(), { persist: false });
  buildDom();
  addEventListener('hashchange', sync);
  matchMedia('(max-width: 900px)').addEventListener('change', placeBtn);
  /* Mục 5: cuộn trang / đổi cỡ màn hình có thể đưa thanh .bar vào
   * hoặc ra khỏi viewport trong lúc bảng đang mở — neo lại bảng. */
  addEventListener('scroll', () => { if (panelOpen) anchorPanel(); }, { passive: true });
  addEventListener('resize', () => { if (panelOpen) anchorPanel(); });
  setInterval(sync, 2000);
  sync();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMusic, { once: true });
else initMusic();
