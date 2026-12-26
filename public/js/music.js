/* Trình phát nhạc nền — xem đặc tả nhạc nền.
 * Phần 5+4: giao diện quản lý cho quản trị viên (thẻ trong trang Người dùng).
 * Phần 1 (trình phát: nút + bảng nhạc + một thẻ <audio> duy nhất) sẽ thêm
 * vào file này sau; khởi tạo một lần qua <script type="module"> trong
 * index.html — xem .preview/music/WIRING.md (không sửa public/js/app.js). */
import { $, api, upload, html, confirm, toast, reload, st } from './core.js';

const GROUP_LABEL = { focus: 'Tập trung', relax: 'Thư giãn', nature: 'Âm thanh thiên nhiên', season: 'Theo mùa' };
const day = s => (s || '').split('-').reverse().join('/');

/* Thẻ quản lý nhạc trong trang Người dùng (chỉ quản trị viên; MU lấy từ
 * api('musicList')). Nghe thử dùng <audio controls preload="none"> nên
 * chưa bấm phát thì không tải byte nhạc nào. */
export function musicAdminCard(MU) {
  if (!MU) return '';
  return html`<div class="card" id="musicAdmin"><div class="row sp"><h2>Quản lý nhạc nền</h2><label class="chk" style="margin:0"><input type="checkbox" data-change="muToggle" ${MU.enabled ? 'checked' : ''}><span>Bật nhạc nền cho mọi người</span></label></div>
  <p class="mut sm">Chỉ quản trị viên tải nhạc lên. Mỗi bài bắt buộc có “Nguồn và giấy phép” kèm liên kết thì mới đăng được. Không tải nhạc từ YouTube, Spotify, Zing MP3 hay trang khác — bài thử tự tạo bằng mã: chạy <code>node scripts/make-sample-music.mjs</code> rồi tải file lên đây.</p>
  ${MU.tracks.length ? html`<div class="tw"><table><thead><tr><th>Bài</th><th>Nhóm</th><th>Trạng thái</th><th>Nghe thử</th><th></th></tr></thead><tbody>${MU.tracks.map((t, i) => html`<tr><td class="t0"><b>${t.title}</b><small>${t.artist} · Nguồn: <a href="${t.license_url}" target="_blank" rel="noopener">${t.source}</a></small></td><td>${GROUP_LABEL[t.grp] || t.grp}${t.grp === 'season' && t.season_label ? html`<small> · ${t.season_label}</small>` : ''}</td><td>${t.hidden ? 'Đã ẩn' : 'Đang hiện'}</td><td><audio controls preload="none" src="/file/${t.file_id}" style="width:180px;height:32px" aria-label="Nghe thử ${t.title}"></audio></td><td><div class="row"><button class="btn min" data-a="muUp" data-i="${t.id}" ${i === 0 ? 'disabled' : ''} aria-label="Đưa ${t.title} lên trên">↑</button><button class="btn min" data-a="muDown" data-i="${t.id}" ${i === MU.tracks.length - 1 ? 'disabled' : ''} aria-label="Đưa ${t.title} xuống dưới">↓</button><button class="btn min" data-a="muHide" data-i="${t.id}">${t.hidden ? 'Hiện lại' : 'Ẩn'}</button><button class="btn min dan" data-a="muDel" data-i="${t.id}">Xóa</button></div></td></tr>`)}</tbody></table></div>` : html`<p class="mut">Chưa có bài nhạc nào. Tải bài đầu tiên ở dưới.</p>`}
  <h3 class="mt">Đăng bài nhạc mới</h3>
  <div class="row" style="align-items:flex-end"><label class="f grow" style="margin:0"><span>Tệp MP3 hoặc M4A (tối đa 10 MB)</span><input type="file" id="muFile" accept=".mp3,.m4a,audio/mpeg,audio/mp4"></label><label class="f" style="margin:0"><span>Tên bài</span><input id="muTitle" maxlength="200" placeholder="Bài thử — tự tạo bằng mã"></label><label class="f" style="margin:0"><span>Tác giả</span><input id="muArtist" maxlength="200" placeholder="EduMax (bản im lặng để thử)"></label></div>
  <div class="row mt" style="align-items:flex-end"><label class="f" style="margin:0"><span>Nhóm</span><select id="muGrp" data-change="muGrp">${Object.entries(GROUP_LABEL).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label><label class="f" id="muSeasonWrap" style="margin:0" hidden><span>Mùa</span><select id="muSeason">${MU.seasons.map(s => html`<option value="${s.id}">${s.label} · ${day(s.start_day)} – ${day(s.end_day)}</option>`)}</select></label><label class="f grow" style="margin:0"><span>Nguồn và giấy phép (bắt buộc)</span><input id="muSource" maxlength="500" placeholder="Ví dụ: Tự tạo bằng mã — khung MP3 im lặng"></label><label class="f grow" style="margin:0"><span>Liên kết giấy phép (bắt buộc, http/https)</span><input id="muLicense" maxlength="500" placeholder="https://…"></label><button class="btn pri" data-a="muSave">Đăng bài</button></div>
  <h3 class="mt">Nhạc theo mùa</h3>
  ${MU.seasons.length ? html`<ul class="list">${MU.seasons.map(s => html`<li><div class="grow"><b>${s.label}</b><span class="sub">${day(s.start_day)} – ${day(s.end_day)}</span></div><button class="btn min dan" data-a="muSeasonDel" data-i="${s.id}">Xóa mùa</button></li>`)}</ul>` : html`<p class="mut">Chưa đặt mùa nào. Đúng dịp, nhóm Theo mùa sẽ lên đầu danh sách nhạc; hết ngày tự ẩn.</p>`}
  <div class="row" style="align-items:flex-end"><label class="f" style="margin:0"><span>Mùa</span><select id="muSeasonLabel">${MU.seasonsAllowed.map(s => html`<option>${s}</option>`)}</select></label><label class="f" style="margin:0"><span>Từ ngày</span><input type="date" id="muSeasonStart"></label><label class="f" style="margin:0"><span>Đến ngày</span><input type="date" id="muSeasonEnd"></label><button class="btn" data-a="muSeasonSave">Đặt mùa</button></div>
  <p class="mut sm">Mục Ghi công: bảng nhạc của học sinh/giáo viên hiện nguồn và giấy phép của từng bài đang nghe.</p></div>`;
}

const list = () => api('musicList');
export function musicAdminActions() {
  return {
    muToggle: async b => { await api('musicEnabled', { enabled: b.checked }); toast(b.checked ? 'Đã bật nhạc nền.' : 'Đã tắt nhạc nền.'); reload(); },
    muGrp: b => { const w = $('#muSeasonWrap'); if (w) w.hidden = b.value !== 'season'; },
    muSave: async () => {
      const f = $('#muFile')?.files?.[0];
      if (!f) throw new Error('Hãy chọn tệp MP3 hoặc M4A trước.');
      const grp = $('#muGrp').value;
      const up = await upload('music', f);
      await api('musicSave', { file_id: up.id, title: $('#muTitle').value, artist: $('#muArtist').value, grp, season_id: grp === 'season' ? $('#muSeason').value : '', source: $('#muSource').value, license_url: $('#muLicense').value });
      toast('Đã đăng bài nhạc.'); reload();
    },
    muHide: async b => { const r = await api('musicList'); const t = r.tracks.find(x => x.id === b.dataset.i); await api('musicToggle', { id: b.dataset.i, hidden: !t?.hidden }); toast(t?.hidden ? 'Đã hiện lại bài.' : 'Đã ẩn bài.'); reload(); },
    muDel: b => confirm('Xóa bài nhạc này?', 'Tệp nhạc trên đĩa cũng bị xóa và không khôi phục được.', 'Xóa bài', async () => { await api('musicDelete', { id: b.dataset.i }); toast('Đã xóa bài nhạc.'); reload(); }),
    muUp: async b => { const r = await list(), ids = r.tracks.map(x => x.id), i = ids.indexOf(b.dataset.i); if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await api('musicReorder', { ids }); reload(); } },
    muDown: async b => { const r = await list(), ids = r.tracks.map(x => x.id), i = ids.indexOf(b.dataset.i); if (i >= 0 && i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; await api('musicReorder', { ids }); reload(); } },
    muSeasonSave: async () => { await api('musicSeasonSave', { label: $('#muSeasonLabel').value, start_day: $('#muSeasonStart').value, end_day: $('#muSeasonEnd').value }); toast('Đã đặt mùa.'); reload(); },
    muSeasonDel: b => confirm('Xóa mùa này?', 'Chỉ xóa được khi không còn bài nhạc nào thuộc mùa này.', 'Xóa mùa', async () => { await api('musicSeasonDelete', { id: b.dataset.i }); toast('Đã xóa mùa.'); reload(); }),
  };
}

/* ================= Phần 1: trình phát (nút + bảng nhạc) =================
 * Một thẻ <audio> duy nhất, tạo một lần ở đây, nằm ngoài #app/#main nên
 * chuyển trang trong EduMax không ngắt nhạc. Chưa bấm phát thì không đặt
 * src nên không tải byte nhạc nào (preload="none"). Nhạc mặc định TẮT
 * (không tự phát): chỉ phát khi người dùng bấm; mở lại trang thì hiện
 * "Tiếp tục nghe". Nhiều tab: BroadcastChannel — tab nào phát thì các
 * tab khác dừng. Khởi tạo một lần qua <script type="module"> trong
 * index.html — xem .preview/music/WIRING.md (không sửa public/js/app.js). */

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
const REPEAT_LABEL = { off: 'Tắt', all: 'Tất cả', one: 'Một bài' };

let audio = null, fab = null, panel = null, mini = null, inited = false;
/* Phần 2: lượt làm bài đang ở trong phòng thi (null = không ở trong phòng thi),
 * showResume = nhạc đang tạm dừng vì âm thanh khác, hiện nút "Phát tiếp". */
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
  if (!p?.enabled) { toast('Nhạc nền đang tắt.'); return; }
  if (!store.enabled) { toast('Bạn đã tắt nhạc nền. Bật lại ở công tắc trong bảng nhạc nhé.'); return; }
  if (current?.id !== t.id || !audio.getAttribute('src')) { audio.src = '/file/' + t.file_id; current = t; }
  try { await audio.play(); }
  catch { if (Date.now() - lastAudioErr > 2000) toast('Không phát được bài này. Thử bài khác nhé.'); return; }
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
    ? list.map(t => `<button type="button" class="music-track${current?.id === t.id ? ' on' : ''}" data-tid="${t.id}"${current?.id === t.id ? ' aria-current="true"' : ''}><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></button>`).join('')
    : '<p class="mut">Nhóm này chưa có bài nào.</p>';
  const cr = panel.querySelector('[data-f=credits]');
  if (cr) cr.innerHTML = (player.credits || []).map(c => `<li><b>${esc(c.title)}</b> — ${esc(c.artist)} · Nguồn: <a href="${esc(c.license_url)}" target="_blank" rel="noopener">${esc(c.source)}</a></li>`).join('') || '<li>Chưa có bài nào.</li>';
}
function paint() {
  if (!fab) return;
  const logged = !!st.me;
  fab.hidden = !logged || examHidden || player?.enabled === false;
  fab.classList.toggle('playing', playing);
  fab.setAttribute('aria-pressed', String(playing));
  fab.setAttribute('aria-label', playing ? `Nhạc nền: đang phát ${current?.title || ''}. Bấm để mở bảng nhạc.` : 'Nhạc nền');
  if (panel) {
    const title = panel.querySelector('[data-f=title]');
    if (title) title.textContent = current ? current.title : 'Chưa chọn bài';
    const artist = panel.querySelector('[data-f=artist]');
    if (artist) artist.textContent = current ? current.artist : '';
    const playBtn = panel.querySelector('[data-m=play]');
    if (playBtn) { playBtn.innerHTML = playing ? PAUSE_SVG : PLAY_SVG; playBtn.setAttribute('aria-label', playing ? 'Tạm dừng' : 'Phát'); }
    const rep = panel.querySelector('[data-f=repeat]');
    if (rep) rep.textContent = REPEAT_LABEL[store.repeat];
    const tog = panel.querySelector('[data-m=enable]');
    if (tog) tog.setAttribute('aria-checked', String(store.enabled));
    panel.querySelectorAll('[data-m=sleep]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === store.sleepMin)));
    const resume = panel.querySelector('[data-m=resume]');
    if (resume) { const rt = resumeTrack(); resume.hidden = !(rt && !playing && panelOpen); const b = resume.querySelector('[data-f=resume]'); if (b && rt) b.textContent = rt.title; }
  }
  if (mini) {
    mini.hidden = (!playing && !showResume) || !logged || examHidden;
    const mt = mini.querySelector('[data-f=mini-title]');
    if (mt) mt.textContent = current?.title || '';
    const mp = mini.querySelector('[data-m=play]');
    if (mp) { mp.innerHTML = playing ? PAUSE_SVG : PLAY_SVG; mp.setAttribute('aria-label', playing ? 'Tạm dừng' : (showResume ? 'Phát tiếp' : 'Phát')); }
  }
  /* Phần 6: bài đang phát được tô sáng + aria-current ngay khi đổi bài,
   * không chờ bảng vẽ lại (renderPanel chỉ chạy khi mở/đổi nhóm). */
  if (panel) panel.querySelectorAll('.music-track').forEach(b => {
    const on = b.dataset.tid === current?.id;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch { }
}
async function togglePanel(force) {
  panelOpen = force !== undefined ? force : !panelOpen;
  if (panelOpen) { await ensurePlayer(); renderPanel(); panel.hidden = false; paint(); panel.querySelector('.music-x')?.focus(); /* phần 6: mở bảng thì đưa tiêu điểm vào trong bảng */ }
  else { const inside = panel.contains(document.activeElement); panel.hidden = true; paint(); if (inside) fab?.focus(); /* phần 6: đóng bảng thì trả tiêu điểm về nút nhạc */ }
}
async function sync() {
  const me = st.me?.id || null;
  if (me && me !== lastMe) { lastMe = me; playerLoaded = false; await ensurePlayer(); renderPanel(); }
  if (!me) {
    lastMe = null;
    if (playing || current) stopAll(); /* đăng xuất: dừng hẳn, không giữ bài */
    if (inExamId) { inExamId = null; setExamHidden(false); }
  } else {
    const m = /^#\/lam-bai\/([\w-]+)$/.exec(location.hash || '');
    if (m) checkExam(m[1]);
    else if (inExamId) { inExamId = null; setExamHidden(false); /* ra khỏi phòng thi: không tự phát lại */ }
  }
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
    playing = false; toast('Không tải được bài nhạc này. Thử bài khác nhé.'); paint();
  });
  if (bc) bc.onmessage = e => {
    const m = e.data || {}; if (m.tab === TAB) return;
    if (m.t === 'play' && playing) pause();
    if (m.t === 'stop') stopAll();
  };

  fab = document.createElement('button');
  fab.id = 'musicFab'; fab.className = 'music-fab'; fab.type = 'button';
  fab.setAttribute('aria-label', 'Nhạc nền'); fab.setAttribute('aria-pressed', 'false');
  fab.innerHTML = NOTE_SVG + '<span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span>';
  fab.hidden = true;
  fab.addEventListener('click', () => togglePanel());
  document.body.appendChild(fab);

  mini = document.createElement('div');
  mini.id = 'musicMini'; mini.className = 'music-mini'; mini.hidden = true;
  mini.innerHTML = `<span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="grow" data-f="mini-title"></span><button type="button" data-m="play" aria-label="Phát">${PLAY_SVG}</button><button type="button" data-m="open" aria-label="Mở bảng nhạc">Bảng nhạc</button>`;
  mini.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'play') togglePlay();
    else if (b.dataset.m === 'open') togglePanel(true);
  });
  document.body.appendChild(mini);

  panel = document.createElement('div');
  panel.id = 'musicPanel'; panel.className = 'music-panel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Nhạc nền');
  panel.innerHTML = `<div class="music-head"><h2>Nhạc nền</h2><button type="button" class="music-x" data-m="close" aria-label="Đóng bảng nhạc">✕</button></div>
  <label class="music-switch"><span>Bật nhạc nền</span><button type="button" class="music-toggle" data-m="enable" role="switch" aria-checked="true" aria-label="Bật hoặc tắt nhạc nền"><i></i></button></label>
  <div class="music-now" aria-live="polite"><b data-f="title">Chưa chọn bài</b><span data-f="artist"></span></div>
  <div class="music-transport">
    <button type="button" data-m="prev" aria-label="Bài trước">${PREV_SVG}</button>
    <button type="button" data-m="play" class="music-play" aria-label="Phát">${PLAY_SVG}</button>
    <button type="button" data-m="next" aria-label="Bài sau">${NEXT_SVG}</button>
    <button type="button" data-m="repeat" aria-label="Lặp lại">↻ <span data-f="repeat">Tắt</span></button>
  </div>
  <div class="music-vol"><label for="musicVol">Âm lượng</label><input id="musicVol" type="range" min="0" max="100" value="${Math.round(store.volume * 100)}" aria-label="Âm lượng"><span class="music-ios-note" hidden>Dùng nút âm lượng trên máy</span></div>
  <div class="music-sleep" role="group" aria-label="Hẹn giờ tắt"><span>Hẹn giờ tắt</span><button type="button" data-m="sleep" data-v="0" aria-pressed="true">Tắt</button><button type="button" data-m="sleep" data-v="15">15 phút</button><button type="button" data-m="sleep" data-v="30">30 phút</button><button type="button" data-m="sleep" data-v="60">60 phút</button></div>
  <div class="music-groups" role="tablist" aria-label="Nhóm nhạc"></div>
  <div class="music-tracks"></div>
  <button type="button" class="music-resume" data-m="resume" hidden>Tiếp tục nghe: <b data-f="resume"></b></button>
  <div class="music-credits"><h3>Ghi công</h3><ul data-f="credits"></ul></div>`;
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
export function initMusic() {
  if (inited || typeof document === 'undefined') return; inited = true;
  buildDom();
  addEventListener('hashchange', sync);
  setInterval(sync, 2000);
  sync();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMusic, { once: true });
else initMusic();
