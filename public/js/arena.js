// Đấu trường — phần 1: Luyện với cá heo (chơi với máy).
// Trang #/dau-truong: đầu trang (hạng, thắng, điểm đấu) + tab Phòng chờ |
// Tìm ngẫu nhiên + luyện bot. Phòng người–người, mã phòng, ghép ngẫu nhiên
// thuộc phần 2–3: các nút đó hiện thông báo "sắp có", không giả vờ mở được.
// Trận bot: polling arenaBotState 1 giây (chưa cần SSE ở phần 1); đồng hồ
// đếm ngược theo deadline của máy chủ (hiệu chỉnh skew); tải lại trang
// giữa trận thì vào lại đúng trận qua sessionStorage + arenaHome.active.
import { $, api, html, put, st, ic, modal, toast, head, empty, esc, rich, qimg, confirm } from './core.js';
import { t, tStr } from './i18n.js';
import { avatarSvg } from './golden.js';
import { C as CM, stopClassTimers, loadClassData, loadTheoryItems, renderClassLobby, renderTheoryBank, drawClassMatch, startClassPoll, buildClassHandlers } from './arena-class.js';
import { A as A108, stopA108Timers, loadA108Catalog, renderA108Lobby, startA108Poll, buildA108Handlers } from './arena-108.js';

const STORE_KEY = 'arena-match';
const AL = 'ABCD';
const RANK_COLOR = ['#5B7FA6', '#1D4E89', '#0D7A5F', '#E4572E', '#B8860B'];
const rankLabel = k => tStr('arena.rank_' + k) || k;

/* Mục 7 (28/12) — âm thanh riêng của đấu trường.
 * LƯU Ý: trước mục này đấu trường KHÔNG có âm thanh riêng nào (grep toàn
 * bộ public/js: không có Audio/beep nào trong arena.js; tiếng duy nhất
 * gần đó là tiếng ăn mừng chuỗi trong streak-ui.js, chỉ dùng ở phòng
 * thi). Mục 7 yêu cầu "âm thanh riêng giữ nguyên, có nút tắt riêng" nên
 * thêm kênh âm thanh tối thiểu bằng WebAudio (không file, không máy
 * chủ): tiếng khi hiện đáp án (đúng/sai/một phần) và tiếng kết quả trận
 * (thắng/hòa/thua). Kênh này độc lập với nhạc nền (<audio> trong
 * music.js): tắt nhạc nền không tắt tiếng đấu trường và ngược lại.
 * Mặc định BẬT, lưu localStorage 'edumax-arena-sound' ('0' = tắt).
 * window.__edumaxArena là móc kiểm thử (trạng thái bật/tắt + tiếng
 * cuối đã phát) để test headless xác minh được mà không cần nghe. */
const ARENA_SOUND_KEY = 'edumax-arena-sound';
/* Mặc định TẮT âm thanh Đấu trường theo yêu cầu (bật thủ công = '1'). */
const arenaSoundOn = () => { try { return localStorage.getItem(ARENA_SOUND_KEY) === '1'; } catch { return false; } };
let arenaCtx = null, arenaLastCue = null;
function arenaTone(freq, delay, dur, type = 'sine', vol = 0.1) {
  try {
    arenaCtx = arenaCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (arenaCtx.state === 'suspended') void arenaCtx.resume();
    const t0 = arenaCtx.currentTime + delay;
    const o = arenaCtx.createOscillator(), g = arenaCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(arenaCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  } catch { /* không có WebAudio thì im lặng, không chặn trận đấu */ }
}
const ARENA_CUES = {
  correct: [[880, 0, 0.18], [1318, 0.12, 0.28]],
  partial: [[659, 0, 0.2]],
  wrong: [[220, 0, 0.3, 'triangle']],
  win: [[523, 0, 0.16], [659, 0.12, 0.16], [784, 0.24, 0.3]],
  draw: [[440, 0, 0.2], [440, 0.18, 0.25]],
  lose: [[392, 0, 0.25, 'triangle'], [262, 0.2, 0.35, 'triangle']],
  toggle: [[988, 0, 0.12]],
};
function playArenaCue(kind) {
  if (!arenaSoundOn() || !ARENA_CUES[kind]) return;
  arenaLastCue = kind;
  for (const [f, d, dur, ty] of ARENA_CUES[kind]) arenaTone(f, d, dur, ty);
}
const arenaSoundBtn = () => html`<button type="button" class="btn" data-a="sound" aria-pressed="${arenaSoundOn()}">${t(arenaSoundOn() ? 'arena.sound_on' : 'arena.sound_off')}</button>`;
if (typeof window !== 'undefined') window.__edumaxArena = { soundOn: arenaSoundOn, playCue: playArenaCue, get lastCue() { return arenaLastCue; } };

let S = null; // trạng thái trang: {home, topics, rooms, tab, level, topic, qcount, match, st, sel, submitted, skew, poll, tick, net}
const stopTimers = () => { if (!S) return; if (S.poll) clearInterval(S.poll); if (S.tick) clearInterval(S.tick); S.poll = S.tick = null; };

/** Trang Đấu trường — route #/dau-truong (học sinh, giáo viên, quản trị). */
export async function arena(m, _a, qs) {
  stopTimers();
  stopClassTimers();
  stopA108Timers();
  const isStu = st.me?.role === 'student';
  const [home, topics, rooms] = isStu
    ? await Promise.all([api('arenaHome'), api('arenaTopics'), api('arenaRooms')])
    : [null, [], { count: 0 }];
  await Promise.all([loadA108Catalog(), loadClassData(), loadTheoryItems()]);
  const urlCode = String(qs?.get('ma') || '').trim().toUpperCase();
  const a108Code = String(qs?.get('a108') || '').trim().toUpperCase();
  S = { home, topics, rooms, isStu, tab: '108', level: 2, topic: null, qcount: 5, match: null, st: null, sel: null, submitted: false, skew: 0, poll: null, tick: null, net: false, done: null, cuedReveal: null, cuedResult: null };
  if (a108Code) {
    try {
      const r = await api('a108Join', { code: a108Code });
      A108.sessionId = r.id; A108.state = null;
      startA108Poll(m, arenaSoundBtn());
    } catch (e) { toast(e.message, true); drawLobby(m); }
  } else if (urlCode) {
    try {
      const r = await api('arenaClassJoin', { code: urlCode });
      CM.matchId = r.match_id; CM.state = null;
      startClassPoll(m, arenaSoundBtn());
    } catch (e) { toast(e.message, true); drawLobby(m); }
  } else if (isStu) {
    const saved = (() => { try { return sessionStorage.getItem(STORE_KEY); } catch { return null; } })();
    if (saved) { try { S.st = await api('arenaBotState', { match_id: saved }); S.match = saved; } catch { try { sessionStorage.removeItem(STORE_KEY); } catch { } } }
    if (S.match && S.st) { drawMatch(m); if (S.st.status !== 'finished' && S.st.status !== 'cancelled') startPoll(m); }
    else drawLobby(m);
  } else {
    drawLobby(m);
  }
  const classHandlers = buildClassHandlers(m, () => drawLobby(m), arenaSoundBtn());
  const a108Handlers = buildA108Handlers(m, () => drawLobby(m), arenaSoundBtn());
  return {
    ...classHandlers,
    ...a108Handlers,
    stop: () => { stopTimers(); stopClassTimers(); stopA108Timers(); },
    tab: el => { stopTimers(); stopClassTimers(); stopA108Timers(); CM.matchId = null; A108.sessionId = null; S.tab = el.dataset.k; S.match = null; S.st = null; drawLobby(m); },
    refresh: async () => { stopTimers(); if (S.isStu) { S.home = await api('arenaHome'); S.rooms = await api('arenaRooms'); } await Promise.all([loadA108Catalog(), loadClassData()]); drawLobby(m); },
    soonCreate: () => toast(tStr('arena.create_soon')),
    soonJoin: () => {
      modal({
        title: tStr('arena.join_code'), cancel: t('common.close'),
        body: html`<label class="f"><span>${t('arena.join_code')}</span><input id="arenaCode" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="${t('arena.join_code_ph')}"></label><p class="mut sm">${t('arena.join_soon')}</p>`,
        okText: t('arena.join'), ok: () => toast(tStr('arena.join_soon')),
      });
    },
    soonRandom: () => toast(tStr('arena.random_soon')),
    botSetup: () => { $('#arenaBotSetup')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
    level: el => { S.level = +el.dataset.k; drawLobby(m); },
    qcount: el => { S.qcount = +el.dataset.k; drawLobby(m); },
    topic: el => { S.topic = el.value || null; },
    startBot: async () => {
      if (!S.topic) { toast(tStr('arena.need_topic'), true); return; }
      const [subjectId, grade] = S.topic.split('|');
      const r = await api('arenaBotStart', { level: S.level, subject_id: subjectId, grade: +grade, qcount: S.qcount }).catch(e => { toast(e.message, true); return null; });
      if (!r) return;
      S.match = r.match_id; S.st = null; S.sel = null; S.submitted = false;
      try { sessionStorage.setItem(STORE_KEY, r.match_id); } catch { }
      drawMatch(m); startPoll(m);
    },
    resume: () => { if (S.home.active) { S.match = S.home.active.id; S.st = null; drawMatch(m); startPoll(m); } },
    opt: el => { if (S.submitted || S.st?.phase !== 'question') return; S.sel = +el.dataset.i; drawMatch(m); },
    tf: el => {
      if (S.submitted || S.st?.phase !== 'question') return;
      const cur = Array.isArray(S.sel) ? [...S.sel] : [null, null, null, null];
      cur[+el.dataset.j] = el.dataset.v === 'true';
      S.sel = cur; drawMatch(m);
    },
    submit: async el => {
      const q = S.st?.question;
      if (!q || S.submitted || S.st?.phase !== 'question') return;
      if (q.type === 'mc' && !Number.isInteger(S.sel)) { toast(tStr('arena.pick_option'), true); return; }
      if (q.type === 'tf' && (!Array.isArray(S.sel) || S.sel.some(v => typeof v !== 'boolean'))) { toast(tStr('arena.pick_all'), true); return; }
      S.submitted = true; drawMatch(m);
      const r = await api('arenaBotAnswer', { match_id: S.match, value: S.sel }).catch(e => { toast(e.message, true); return null; });
      if (r?.duplicate) S.submitted = true;
      await pollOnce(m);
    },
    leave: () => confirm(tStr('arena.leave'), tStr('arena.leave_confirm'), tStr('arena.leave'), async () => {
      stopTimers();
      await api('arenaBotLeave', { match_id: S.match }).catch(() => null);
      S.st = await api('arenaBotState', { match_id: S.match }).catch(() => null);
      S.done = { forfeit: true };
      drawResult(m);
    }, true),
    rematch: async () => {
      S.sel = null; S.submitted = false; S.done = null;
      const [subjectId, grade] = (S.topic || (S.st ? S.st.subject_id + '|' + S.st.grade : '')).split('|');
      if (!subjectId) { drawLobby(m); return; }
      const r = await api('arenaBotStart', { level: S.st?.level || S.level, subject_id: subjectId, grade: +grade, qcount: S.st?.qcount || S.qcount }).catch(e => { toast(e.message, true); return null; });
      if (!r) { drawLobby(m); return; }
      S.match = r.match_id; S.st = null;
      try { sessionStorage.setItem(STORE_KEY, r.match_id); } catch { }
      drawMatch(m); startPoll(m);
    },
    back: async () => { stopTimers(); S.match = null; S.st = null; S.done = null; S.home = await api('arenaHome'); S.rooms = await api('arenaRooms'); drawLobby(m); },
    /* Mục 7: nút tắt riêng tiếng đấu trường (kênh WebAudio, độc lập với
     * nhạc nền). Tắt thì hết tiếng đấu trường, bật lại thì có tiếng;
     * không chạm tới nhạc nền. */
    sound: () => {
      const on = !arenaSoundOn();
      try { localStorage.setItem(ARENA_SOUND_KEY, on ? '1' : '0'); } catch { }
      document.querySelectorAll('[data-a=sound]').forEach(b => { b.setAttribute('aria-pressed', String(on)); b.textContent = tStr(on ? 'arena.sound_on' : 'arena.sound_off'); });
      if (on) playArenaCue('toggle');
    },
  };
}

function rankBadge(p) {
  const r = p.rank || { key: 'tap-boi', index: 0 };
  return html`<span class="arena-rank" style="--rc:${RANK_COLOR[r.index] || '#5B7FA6'}">${rankLabel(r.key)}</span>`;
}
function topicOptions() {
  const bySubj = new Map();
  for (const tp of S.topics) {
    if (!bySubj.has(tp.subject)) bySubj.set(tp.subject, []);
    bySubj.get(tp.subject).push(tp);
  }
  return [...bySubj.entries()].map(([subj, list]) => html`<optgroup label="${subj}">${list.map(tp => {
    const ok = tp.have >= 20, v = tp.subject_id + '|' + tp.grade;
    return html`<option value="${v}" ${S.topic === v ? 'selected' : ''} ${ok ? '' : 'disabled'}>${subj} · Khối ${tp.grade} (${tp.have}/20${ok ? '' : ' — ' + tStr('arena.topic_too_few', { have: tp.have })})</option>`;
  })}</optgroup>`);
}
function drawLobby(m) {
  const h = S.home;
  put(m, html`
  ${head(t('arena.title'), S.isStu ? t('arena.sub') : 'Khu Lý thuyết & Trận trên lớp 15 phút (Giáo viên & Quản trị)')}
  ${h?.active ? html`<div class="note"><b>${t('arena.resume')}</b> <button class="btn min" data-a="resume">${t('arena.resume_btn')}</button></div>` : ''}
  ${h ? html`
  <div class="card arena-head">
    <span class="gold-av-img">${avatarSvg('ca-heo', '#1D4E89')}</span>
    <div class="grow"><b lang="vi">${h.name}</b><div class="mut sm">${t('arena.rank')} ${rankBadge(h)}</div></div>
    <div class="arena-stats">
      <span><b>${h.total}</b> ${t('arena.points')}</span>
      <span><b>${h.wins}</b> ${t('arena.wins_label')}</span>
      <span><b>${h.draws}</b> ${t('arena.draws_label')}</span>
      <span><b>${h.losses}</b> ${t('arena.losses_label')}</span>
      <span class="mut sm">${h.left_today > 0 ? tStr('arena.matches_left_today', { count: h.left_today }) : tStr('arena.no_matches_left')}</span>
    </div>
  </div>` : ''}
  <div class="tabs" role="tablist">
    <button role="tab" data-a="tab" data-k="108" aria-selected="${S.tab === '108'}">Trò chơi học tập (${A108.readyCount} sẵn sàng)</button>
    <button role="tab" data-a="tab" data-k="class" aria-selected="${S.tab === 'class'}">Trận trên lớp (15')</button>
    <button role="tab" data-a="tab" data-k="theory" aria-selected="${S.tab === 'theory'}">Kho Lý thuyết${CM.items.length ? ` (${CM.items.length})` : ''}</button>
    ${S.isStu ? html`<button role="tab" data-a="tab" data-k="bot" aria-selected="${S.tab === 'bot'}">${t('arena.bot')}</button>` : ''}
  </div>
  ${S.tab === '108' ? renderA108Lobby(arenaSoundBtn()) : S.tab === 'class' ? renderClassLobby(arenaSoundBtn()) : S.tab === 'theory' ? renderTheoryBank() : html`
  <div class="card mt" id="arenaBotSetup">
    <h2>${t('arena.bot')}</h2>
    <p class="mut sm">${t('arena.bot_note')} · ${t('arena.bot_win_pts', { count: 5 })} · ${t('arena.bot_draw_pts', { count: 2 })} · ${t('arena.bot_loss_pts', { count: 1 })}</p>
    <p class="lab">${t('arena.bot_pick_level')}</p>
    <div class="arena-levels">
      ${[1, 2, 3].map(l => html`<button type="button" class="arena-level ${S.level === l ? 'on' : ''}" data-a="level" data-k="${l}" aria-pressed="${S.level === l}"><b>${t('arena.bot_level_' + l)}</b><span>${t('arena.bot_level_' + l + '_desc')}</span></button>`)}
    </div>
    <div class="fg mt">
      <label class="f"><span>${t('arena.topic')}</span><select data-change="topic">${html`<option value="">${t('arena.topic_ph')}</option>`}${topicOptions()}</select></label>
      <label class="f"><span>${t('arena.qcount')}</span><span class="seg">${[5, 7, 10].map(n => html`<button type="button" data-a="qcount" data-k="${n}" aria-pressed="${S.qcount === n}">${n}</button>`)}</span></label>
    </div>
    <div class="row mt"><button class="btn pri" data-a="startBot">${t('arena.start')}</button>${arenaSoundBtn()}</div>
  </div>`}`);
}

/* ---------- Màn hình trận đấu ---------- */
function scoreLine(st) {
  return html`<div class="arena-score">
    <span class="arena-me"><b>${esc(st.me?.name || '')}</b><b>${st.my.score}</b><small>${t('arena.correct_count')}: ${st.my.correct}</small></span>
    <span class="arena-vs">–</span>
    <span class="arena-bot"><img src="/logo.png" alt="" class="arena-bot-img"><span><b>${t('arena.bot_name')}</b><small>${t('arena.bot_note')}</small></span><b>${st.bot.score}</b><small>${t('arena.correct_count')}: ${st.bot.correct}</small></span>
  </div>`;
}
function drawMatch(m) {
  const st = S.st;
  if (!st) { put(m, html`${head(t('arena.title'))}<div class="sk"></div><div class="sk"></div>`); return; }
  if (st.status === 'finished') { drawResult(m); return; }
  if (st.status === 'cancelled') {
    put(m, html`${head(t('arena.title'))}<div class="note warn">${t('arena.cancelled_restart')}</div><div class="row"><button class="btn" data-a="back">${t('arena.back_arena')}</button></div>`);
    return;
  }
  const q = st.question;
  const total = st.qcount, idx = st.q_index;
  let body = '';
  if (st.phase === 'countdown') {
    const left = Math.max(0, Math.ceil((st.starts_at - (Date.now() + S.skew)) / 1000));
    body = html`<div class="arena-count"><b>${left}</b><p>${t('arena.countdown')}</p></div>`;
  } else if (q) {
    const answered = st.answered_mine || S.submitted;
    const reveal = st.phase === 'reveal' ? st.reveal : null;
    const left = st.phase === 'question' ? Math.max(0, Math.ceil((st.deadline - (Date.now() + S.skew)) / 1000)) : 0;
    const opts = q.type === 'mc'
      ? html`<div role="radiogroup" aria-label="${t('arena.question_of', { n: idx + 1, total })}">${q.options.map((o, j) => {
          const isRight = reveal && reveal.answer === j;
          const isMine = reveal && reveal.mine && reveal.mine.value === j;
          const cls = reveal ? (isRight ? 'good' : isMine ? 'wrong' : '') : (S.sel === j ? 'sel' : '');
          return html`<button type="button" class="an ${cls}" data-a="opt" data-i="${j}" ${answered && !reveal ? 'disabled' : ''} aria-pressed="${S.sel === j}"><span class="L">${AL[j]}</span>${rich(o)}${reveal && isRight ? html`<span class="tag ok">${t('arena.correct_answer')}</span>` : ''}${reveal && isMine && !isRight ? html`<span class="tag bad">${t('arena.your_answer')}</span>` : ''}</button>`;
        })}</div>`
      : html`<div>${q.options.map((o, j) => {
          const mine = reveal?.mine?.value?.[j], ans = reveal?.answer?.[j];
          const cls = reveal ? (mine === ans ? 'good' : typeof mine === 'boolean' ? 'wrong' : '') : '';
          return html`<div class="an tfrow ${cls}"><b>${'abcd'[j]})</b><div class="tf-txt">${rich(o)}</div><span class="tfb" role="group" aria-label="${'abcd'[j]}">${[[true, tStr('arena.true')], [false, tStr('arena.false')]].map(([v, lbl]) => html`<button type="button" data-a="tf" data-j="${j}" data-v="${v}" aria-pressed="${S.sel?.[j] === v}" ${answered && !reveal ? 'disabled' : ''}>${lbl}</button>`)}</span><span class="sm">${reveal ? `${t('arena.your_answer')}: ${mine === true ? tStr('arena.true') : mine === false ? tStr('arena.false') : '—'} · ${t('arena.correct_answer')}: ${ans ? tStr('arena.true') : tStr('arena.false')}` : ''}</span></div>`;
        })}</div>`;
    body = html`
    <div class="arena-progress"><span>${t('arena.question_of', { n: idx + 1, total })}</span><span class="arena-bar"><i style="width:${((idx + (reveal ? 1 : 0)) / total) * 100}%"></i></span><span id="arenaTimer" class="arena-timer">${st.phase === 'question' ? tStr('arena.time_left', { seconds: left }) : tStr('arena.time_up')}</span></div>
    <section class="card qc"><div class="qh"><b>${t('arena.question_of', { n: idx + 1, total })}</b></div>${rich(q.text)}${qimg(q.image)}${opts}
      ${st.phase === 'question' ? html`<div class="row mt"><button class="btn pri" data-a="submit" ${answered ? 'disabled' : ''}>${t('arena.submit')}</button><span class="mut sm">${answered ? tStr('arena.you_answered') : (st.bot_answered ? tStr('arena.bot_answered') : tStr('arena.bot_thinking'))}</span></div>` : ''}
      ${reveal ? html`<div class="ex mt"><b>${t('arena.explain')}</b>${rich(reveal.explain || '')}</div>
      <p class="mt">${reveal.mine ? html`${reveal.mine.pct === 100 ? tStr('arena.correct') : reveal.mine.pct ? tStr('arena.partial') : tStr('arena.wrong')} · +${reveal.mine.points} ${t('common.points', { count: reveal.mine.points })}` : tStr('arena.not_answered')} · ${t('arena.bot_points')}: +${reveal.bot?.points ?? 0}</p>` : ''}
    </section>`;
  }
  put(m, html`
  ${head(t('arena.title'))}
  ${S.net ? html`<p class="note warn">${t('arena.reconnecting')}</p>` : ''}
  <div class="card">${scoreLine({ ...st, me: { name: st.me?.name || S.home.first_name } })}</div>
  ${body}
  <div class="row mt"><button class="btn" data-a="leave">${t('arena.leave')}</button><button class="btn" data-a="back">${t('arena.back_arena')}</button>${arenaSoundBtn()}</div>`);
  if (st.phase === 'question') startTick(m);
}
function startTick(m) {
  if (S.tick) clearInterval(S.tick);
  S.tick = setInterval(() => {
    const el = document.querySelector('#arenaTimer');
    if (!el || !S.st || S.st.phase !== 'question') return;
    const left = Math.max(0, Math.ceil((S.st.deadline - (Date.now() + S.skew)) / 1000));
    el.textContent = tStr('arena.time_left', { seconds: left });
    el.classList.toggle('urgent', left <= 5);
  }, 250);
}
async function pollOnce(m) {
  if (!S.match) return;
  try {
    const st = await api('arenaBotState', { match_id: S.match });
    S.net = false;
    S.skew = st.now - Date.now();
    /* Mục 7: vừa chuyển sang hiện đáp án thì phát tiếng đấu trường
     * (đúng/sai/một phần) — mỗi câu chỉ một lần, kể cả khi tải lại
     * trang giữa lúc hiện đáp án. */
    const revealKey = st.phase === 'reveal' ? S.match + ':' + st.q_index : null;
    if (revealKey && S.cuedReveal !== revealKey) {
      S.cuedReveal = revealKey;
      const pct = st.reveal?.mine?.pct;
      playArenaCue(pct === 100 ? 'correct' : pct ? 'partial' : 'wrong');
    }
    const changed = !S.st || S.st.phase !== st.phase || S.st.q_index !== st.q_index || S.st.status !== st.status || S.st.answered_mine !== st.answered_mine;
    if (st.phase === 'question' && S.st?.phase === 'question' && S.st.q_index === st.q_index) {
      // cùng câu: chỉ cập nhật điểm + trạng thái bot, giữ lựa chọn đang chọn
      S.st = st;
      const sc = document.querySelector('.arena-score');
      if (sc) { const tmp = document.createElement('div'); put(tmp, scoreLine({ ...st, me: { name: S.home.first_name } })); sc.replaceWith(tmp.firstElementChild); }
    } else {
      if (st.phase === 'question' && (!S.st || S.st.q_index !== st.q_index)) { S.sel = null; S.submitted = false; }
      S.st = st;
      if (st.status === 'finished') { stopTimers(); drawResult(m); return; }
      drawMatch(m);
    }
    if (st.phase === 'countdown') { const el = document.querySelector('.arena-count b'); if (el) el.textContent = Math.max(0, Math.ceil((st.starts_at - (Date.now() + S.skew)) / 1000)); }
  } catch (e) {
    S.net = true;
    const note = document.querySelector('.note.warn');
    if (!note) drawMatch(m);
  }
}
function startPoll(m) {
  if (S.poll) clearInterval(S.poll);
  S.poll = setInterval(() => pollOnce(m), 1000);
  pollOnce(m);
}
async function drawResult(m) {
  stopTimers();
  let r = null;
  try { r = await api('arenaResult', { match_id: S.match }); } catch (e) { /* trận bị hủy thì không có kết quả */ }
  try { sessionStorage.removeItem(STORE_KEY); } catch { }
  if (!r) {
    put(m, html`${head(t('arena.title'))}<div class="note warn">${t('arena.cancelled_restart')}</div><div class="row"><button class="btn" data-a="back">${t('arena.back_arena')}</button></div>`);
    return;
  }
  S.st = { ...S.st, status: 'finished' };
  const win = r.outcome === 'win', draw = r.outcome === 'draw';
  /* Mục 7: tiếng kết quả trận (thắng/hòa/thua) — mỗi trận chỉ một lần. */
  if (S.match && S.cuedResult !== S.match) { S.cuedResult = S.match; playArenaCue(win ? 'win' : draw ? 'draw' : 'lose'); }
  const up = r.rank_after.index > r.rank_before.index;
  put(m, html`
  ${head(t('arena.results_title'))}
  ${S.done?.forfeit ? html`<p class="note warn">${t('arena.forfeit_lose')}</p>` : ''}
  <div class="card arena-result ${win ? 'win' : draw ? 'draw' : 'lose'}">
    <h2>${win ? t('arena.you_win') : draw ? t('arena.you_draw') : t('arena.you_lose')}</h2>
    <p><b>${r.my_score}</b> – <b>${r.bot_score}</b> · ${t('arena.correct_count')}: ${r.my_correct}/${r.questions.length} – ${r.bot_correct}/${r.questions.length}</p>
    <p>${t('arena.points_awarded')}: <b>+${r.points_awarded}</b> ${t('arena.points')}${r.points_awarded === 0 ? html` · <span class="mut">${t('arena.no_points_today')}</span>` : ''}</p>
    <p>${t('arena.rank')}: ${rankBadge(r.rank_after)}${up ? html` <span class="tag ok">${t('arena.rank_up', { rank: rankLabel(r.rank_after.key) })}</span>` : ''}</p>
    <div class="row"><button class="btn pri" data-a="rematch">${t('arena.rematch')}</button><a class="btn" href="#/so-cau-sai">${t('arena.review_mistakes')}</a><button class="btn" data-a="back">${t('arena.back_arena')}</button>${arenaSoundBtn()}</div>
  </div>
  <h2 class="mt">${t('arena.results_title')}</h2>
  ${r.questions.map((it, i) => {
    const q = it.question;
    const mine = it.mine, ok = mine?.pct === 100;
    return html`<div class="card" id="rq${i}"><div class="qh"><b>${t('arena.question_of', { n: i + 1, total: r.questions.length })}</b><span class="tag ${ok ? 'ok' : mine ? 'bad' : ''}">${mine ? (ok ? tStr('arena.correct') : mine.pct ? tStr('arena.partial') : tStr('arena.wrong')) : tStr('arena.not_answered')}</span><span class="mut sm">+${mine?.points ?? 0}</span></div>
    ${rich(q.text)}${qimg(q.image)}
    ${q.type === 'mc' ? html`${q.options.map((o, j) => html`<div class="an ${it.answer === j ? 'good' : mine?.value === j ? 'wrong' : ''}"><span class="L">${AL[j]}</span>${rich(o)}${it.answer === j ? html`<span class="tag ok">${t('arena.correct_answer')}</span>` : ''}${mine?.value === j && it.answer !== j ? html`<span class="tag bad">${t('arena.your_answer')}</span>` : ''}</div>`)}` : html`${q.options.map((o, j) => { const a = mine?.value?.[j]; return html`<div class="an ${a === it.answer[j] ? 'good' : typeof a === 'boolean' ? 'wrong' : ''}"><b>${'abcd'[j]})</b>${rich(o)}<span class="sm">${t('arena.your_answer')}: <b>${a === true ? tStr('arena.true') : a === false ? tStr('arena.false') : '—'}</b> · ${t('arena.correct_answer')}: <b>${it.answer[j] ? tStr('arena.true') : tStr('arena.false')}</b></span></div>`; })}`}
    ${it.explain ? html`<div class="ex"><b>${t('arena.explain')}</b>${rich(it.explain)}</div>` : ''}</div>`;
  })}`);
}
