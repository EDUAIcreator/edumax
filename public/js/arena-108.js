// Sảnh & Bộ máy Đấu trường 108 trò chơi học tập — Đợt 1 (10 bộ máy: 1,2,3,4,5,6,7,8,14,15).
// Hỗ trợ: chạm hai lần + bàn phím cho mọi trò kéo thả, chế độ máy chiếu 1920px (chữ >= 32px),
// Chơi thử / Tự luyện / Tổ chức cho lớp (mã 6 ký tự + QR), Nhìn lại 3 câu sai & xuất Excel.
import { $, api, html, put, raw, st, modal, toast, head, esc, rich, confirm } from './core.js';
import { qrSvg } from './qr.js';
import { renderDot2Engine, buildDot2Handlers } from './arena-108-dot2.js';
import { renderDot3Engine, buildDot3Handlers } from './arena-108-dot3.js';

const AL = 'ABCD';
const isTc = () => st.me && (st.me.role === 'teacher' || st.me.role === 'admin');
const isAdm = () => st.me && st.me.role === 'admin';

export const A = {
  games: [],
  engines: [],
  readyCount: 0,
  classes: [],
  f: { subject: '', engine_id: '', q: '' },
  sessionId: null,
  state: null,
  skew: 0,
  poll: null,
  tick: null,
  projector: false,
  // Trạng thái trả lời cục bộ
  qKey: null,
  val: null,
  selLeft: null,
  memState: null,
  boardAns: null,
  boardPick: null,
  submitted: false,
  revIdx: 0,
};

export function stopA108Timers() {
  if (A.poll) clearInterval(A.poll);
  if (A.tick) clearInterval(A.tick);
  A.poll = A.tick = null;
}

export async function loadA108Catalog() {
  const r = await api('a108Catalog', {
    subject: A.f.subject || undefined,
    engine_id: A.f.engine_id ? +A.f.engine_id : undefined,
    q: A.f.q || undefined,
  }).catch(() => ({ games: [], engines: [], ready_count: 0 }));
  // Ưu tiên hiện trò Sẵn sàng (Tin học & Ôn tập lên trước)
  const prio = s => s === 'Tin học' ? 0 : s === 'Ôn tập mọi môn' ? 1 : 2;
  A.games = (r.games || []).sort((a, b) => (a.status === 'ready' ? 0 : 1) - (b.status === 'ready' ? 0 : 1) || prio(a.subject) - prio(b.subject) || a.id - b.id);
  A.engines = r.engines || [];
  A.readyCount = r.ready_count || 0;
  if (isTc() && !A.classes.length) {
    const cls = await api('classes').catch(() => []);
    A.classes = Array.isArray(cls) ? cls : (cls?.items || []);
  }
}

/* =========================================================================
 * 1. SẢNH 108 TRÒ CHƠI (LỌC MÔN / BỘ MÁY / TÌM KIẾM + VÀO BẰNG MÃ)
 * ========================================================================= */
export function renderA108Lobby(soundBtn) {
  const subjects = [...new Set(A.games.map(g => g.subject))];
  return html`
  <div class="card a108-hero">
    <div class="row sp" style="flex-wrap:wrap;gap:10px;align-items:center">
      <div>
        <h2 style="margin:0">Đấu trường trò chơi học tập (GDPT 2018)</h2>
        <p class="mut sm" style="margin:4px 0 0">Đang mở sẵn sàng: <b>${A.readyCount}/108</b> trò chơi${108 - A.readyCount > 0 ? ` · ${108 - A.readyCount} trò đang hoàn thiện (ẩn với học sinh)` : ''}.</p>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <input id="a108CodeInp" maxlength="6" placeholder="Mã phòng 6 ký tự" style="width:150px;text-transform:uppercase;font-weight:700">
        <button type="button" class="btn pri" data-a="a108JoinCode">Vào trận</button>
        ${soundBtn}
      </div>
    </div>

    <div class="fg mt" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
      <label class="f"><span>Tìm trò chơi</span><input type="search" value="${A.f.q}" placeholder="VD: nhị phân, kéo co..." data-input="a108Search"></label>
      <label class="f"><span>Môn học</span>
        <select data-change="a108Filter" data-k="subject">
          <option value="">Tất cả môn</option>
          ${subjects.map(s => html`<option value="${s}" ${A.f.subject === s ? 'selected' : ''}>${s}</option>`)}
        </select>
      </label>
      <label class="f"><span>Bộ máy (24/24)</span>
        <select data-change="a108Filter" data-k="engine_id">
          <option value="">Tất cả 24 bộ máy</option>
          ${A.engines.map(e => html`<option value="${e.id}" ${String(A.f.engine_id) === String(e.id) ? 'selected' : ''}>#${e.id} ${e.name}</option>`)}
        </select>
      </label>
    </div>
  </div>

  <div class="a108-grid mt">
    ${A.games.map(g => html`
      <article class="card a108-card ${g.status !== 'ready' ? 'planned' : ''}" style="--gc:${g.color}">
        <div class="row sp" style="gap:6px">
          <span class="a108-subj" style="background:${g.color}18;color:${g.color}">${g.subject}</span>
          <span class="tag ${g.status === 'ready' ? 'ok' : 'warn'}">${g.status === 'ready' ? 'Sẵn sàng' : 'Đang làm'}</span>
        </div>
        <h3 style="margin:8px 0 4px;font-size:1.05rem" lang="vi">#${g.id} ${g.name}</h3>
        <p class="mut sm" style="margin:0 0 8px">${g.desc}</p>
        <div class="mut sm" style="margin-bottom:10px">⚙️ ${g.engine_name} · ${g.grade_label} · ⏱ ${g.duration}</div>
        <div class="row sp" style="gap:6px;flex-wrap:wrap;align-items:center">
          ${g.status === 'ready' ? html`
            <button type="button" class="btn pri min" data-a="a108Detail" data-id="${g.id}">Mở trò chơi →</button>
          ` : html`<span class="mut sm">Đang hoàn thiện (ẩn với học sinh)</span>`}
          ${isAdm() && g.status === 'ready' ? html`
            <label class="chk a108-vis-sw" style="margin:0;font-size:.82rem"><input type="checkbox" data-change="a108Toggle" data-id="${g.id}" data-name="${g.name}" ${g.enabled ? 'checked' : ''}><span>Học sinh thấy trò này</span></label>
          ` : ''}
        </div>
      </article>
    `)}
  </div>`;
}

/* =========================================================================
 * 2. TRANG CHI TIẾT 1 TRÒ (3 BƯỚC CHƠI + CHƠI THỬ / TỰ LUYỆN / TỔ CHỨC LỚP)
 * ========================================================================= */
function openGameDetail(gameId, m, soundBtn) {
  const g = A.games.find(x => x.id === gameId);
  if (!g) return;
  const dlg = modal({
    title: `#${g.id} ${g.name}`,
    wide: true,
    foot: false,
    body: html`
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <span class="tag ok">${g.subject}</span>
        <span class="tag">${g.engine_name}</span>
        <span class="tag">${g.grade_label}</span>
        <span class="tag">⏱ ${g.duration}</span>
      </div>
      <p><b>Mục tiêu & Năng lực:</b> ${g.competency}. ${g.desc}.</p>
      <p class="mut sm"><b>Ví dụ minh họa:</b> ${g.example}</p>
      <div class="card mt">
        <b>Cách chơi 3 bước:</b>
        <ol style="margin:6px 0 0;padding-left:20px">${g.steps3.map(s => html`<li>${s}</li>`)}</ol>
      </div>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" id="gdTrial">Chơi thử (Bộ mẫu, 0đ)</button>
        <button type="button" class="btn pri" id="gdSolo">Tự luyện ngay →</button>
        ${isTc() ? html`<button type="button" class="btn pri" id="gdClass">Tổ chức cho lớp (QR + Máy chiếu)</button>` : ''}
        <button type="button" class="btn" id="gdClose">Đóng</button>
      </div>
    `,
  });
  const start = async mode => {
    dlg.close();
    const r = await api('a108Create', { game_id: g.id, mode }).catch(e => { toast(e.message, true); return null; });
    if (!r) return;
    A.sessionId = r.id; A.state = null;
    startA108Poll(m, soundBtn);
  };
  $('#gdTrial', dlg).onclick = () => start('trial');
  $('#gdSolo', dlg).onclick = () => start('solo');
  const bCls = $('#gdClass', dlg);
  if (bCls) bCls.onclick = () => {
    dlg.close();
    modal({
      title: `Tổ chức cho lớp: ${g.name}`,
      okText: 'Mở phòng & lấy mã QR',
      body: html`
        <label class="f"><span>Tên trận đấu</span><input name="title" value="${g.name} (Bộ mẫu)"></label>
        <div class="fg">
          <label class="f"><span>Chọn lớp (để trống nếu mở chung)</span>
            <select name="class_id"><option value="">Tất cả lớp</option>${A.classes.map(c => html`<option value="${c.id}">${c.name}</option>`)}</select>
          </label>
          <label class="f"><span>Cách chia đội</span>
            <select name="team_mode">
              <option value="random">Ngẫu nhiên</option>
              <option value="group">Theo tổ</option>
              <option value="balanced">Cân bằng trình độ (ẩn tiêu chí)</option>
              <option value="pick">Tự chọn</option>
            </select>
          </label>
        </div>
        <label class="chk mt"><input type="checkbox" name="speed_bonus" checked><span>Bật điểm nhanh (+20đ, tắt khi bấm bừa &lt; 1,5s × 3)</span></label>
      `,
      ok: async f => {
        const r = await api('a108Create', { game_id: g.id, mode: 'class', title: f.title, class_id: f.class_id || null, team_mode: f.team_mode, speed_bonus: !!f.speed_bonus });
        A.sessionId = r.id; A.state = null;
        startA108Poll(m, soundBtn);
      },
    });
  };
  $('#gdClose', dlg).onclick = () => dlg.close();
}

/* =========================================================================
 * 3. MÀN HÌNH CHƠI 10 BỘ MÁY (1, 2, 3, 4, 5, 6, 7, 8, 14, 15) + MÁY CHIẾU
 * ========================================================================= */
export function drawA108Session(m, soundBtn) {
  const stt = A.state;
  if (!stt) { put(m, html`${head('Đấu trường 108')}<div class="sk"></div>`); return; }

  const key = `${stt.id}:${stt.q_idx}:${stt.status}`;
  if (A.qKey !== key) {
    A.qKey = key;
    A.val = null;
    A.selLeft = null;
    A.memState = null;
    A.boardAns = null;
    A.boardPick = null;
    A.submitted = !!stt.my_answer;
  }

  const leftSec = stt.phase === 'question' && stt.q_deadline
    ? Math.max(0, Math.ceil((stt.q_deadline - (Date.now() + A.skew)) / 1000)) : 0;

  let body = '';
  if (stt.status === 'lobby') {
    const joinUrl = `${location.origin}/#/dau-truong?a108=${stt.code}`;
    body = html`
    <div class="card" style="text-align:center">
      <div class="row" style="justify-content:center;gap:20px;flex-wrap:wrap;align-items:center">
        <div class="arena-qr">${raw(qrSvg(joinUrl, A.projector ? 240 : 168))}</div>
        <div>
          <div class="mut">Mã phòng Đấu trường</div>
          <div class="arena-big-code mono">${stt.code}</div>
          <div><b>${stt.total_players}</b> người đã vào phòng</div>
          ${stt.is_host ? html`
            <div class="row mt" style="justify-content:center;gap:8px;flex-wrap:wrap">
              <button class="btn pri" data-a="a108Ctrl" data-act="start">Bắt đầu (${stt.total_q} câu)</button>
              <button class="btn" data-a="a108Proj">${A.projector ? 'Thoát máy chiếu' : 'Máy chiếu 1920px'}</button>
            </div>
          ` : html`<p class="note mt">Đang chờ thầy cô bắt đầu trận…</p>`}
        </div>
      </div>
    </div>`;
  } else if (stt.status === 'paused') {
    body = html`<div class="card" style="text-align:center;padding:28px"><h2>Trận đấu đang tạm dừng</h2>${stt.is_host ? html`<button class="btn pri" data-a="a108Ctrl" data-act="resume">Tiếp tục</button>` : ''}</div>`;
  } else if (stt.status === 'review') {
    const rev = stt.review_top3 || [];
    const cur = rev[A.revIdx] || rev[0];
    body = html`
    <div class="card">
      <div class="row sp" style="flex-wrap:wrap;gap:8px">
        <h2 style="margin:0">Nhìn lại (3 câu sai nhiều nhất)</h2>
        <div class="row" style="gap:6px">
          <button class="btn min" data-a="a108Rev" data-d="-1" ${A.revIdx <= 0 ? 'disabled' : ''}>← Trước</button>
          <button class="btn min" data-a="a108Rev" data-d="1" ${A.revIdx >= rev.length - 1 ? 'disabled' : ''}>Sau →</button>
          ${stt.is_host ? html`<button class="btn pri min" data-a="a108Ctrl" data-act="finish">Kết thúc & Vinh danh</button>` : ''}
        </div>
      </div>
      ${cur ? html`<div class="mt"><span class="tag bad">Tỉ lệ đúng: ${cur.correct_rate}%</span><div class="mt">${rich(cur.question?.de || '')}</div><div class="ex mt"><b>Lời giải:</b> ${rich(cur.answer?.loiGiai || 'Xem đáp án chuẩn của câu hỏi.')}</div></div>` : html`<p class="mut mt">Không có câu sai!</p>`}
    </div>`;
  } else if (stt.status === 'finished') {
    body = html`
    <div class="card arena-result win">
      <h2>Kết thúc: ${stt.title}</h2>
      ${stt.mode === 'trial' ? html`<p class="note">Chế độ Chơi thử — không lưu điểm.</p>` : html`<p class="mut sm">Hoàn thành trận +5đ Bảng vàng (đúng ≥ 80% thêm +3đ, trần 30đ/ngày).</p>`}
      ${renderTop3Awards(stt)}
      <div class="row mt" style="justify-content:center;gap:8px;flex-wrap:wrap">
        <button class="btn pri" data-a="a108Back">Về Sảnh 108 trò</button>
        ${stt.is_host ? html`<button class="btn" data-a="a108Xlsx">Tải báo cáo Excel (.xlsx)</button>` : ''}
      </div>
    </div>`;
  } else if (stt.question) {
    const q = stt.question;
    const isRev = stt.phase === 'reveal';
    const canPlay = !!stt.me && !A.projector;
    const dis = A.submitted || isRev;

    body = html`
    <div class="arena-progress">
      <span>Câu <b>${stt.q_idx + 1}/${stt.total_q}</b>${stt.is_sample ? ' · Bộ mẫu' : ''}</span>
      <span class="arena-bar"><i style="width:${((stt.q_idx + (isRev ? 1 : 0)) / Math.max(1, stt.total_q)) * 100}%"></i></span>
      <span id="a108Timer" class="arena-timer">${isRev ? 'Hết giờ' : leftSec + 's'}</span>
    </div>

    ${stt.engine_id === 14 ? renderRaceTrack(stt) : ''}

    <section class="card qc arena-360 mt">
      <div class="arena-prompt">${rich(q.de || '')}</div>
      ${renderEngineBody(stt.engine_id, q, stt.reveal_answer, canPlay, dis, m, soundBtn)}

      ${canPlay && !isRev && ![4].includes(stt.engine_id) ? html`
        <div class="row sp mt" style="gap:8px;flex-wrap:wrap">
          <button class="btn pri arena-submit-btn" data-a="a108Submit" ${A.submitted ? 'disabled' : ''}>${A.submitted ? 'Đã gửi ✓' : 'Gửi đáp án'}</button>
          ${stt.me ? html`<span class="mut sm">Điểm: <b>${stt.me.score}</b></span>` : ''}
        </div>
      ` : ''}

      ${isRev && stt.reveal_answer ? html`
        <div class="ex mt">
          <b>Lời giải:</b> ${rich(stt.reveal_answer.loiGiai || 'Đã chấm điểm trên máy chủ.')}
          ${stt.my_answer ? html`<div class="mt"><b>Kết quả:</b> ${stt.my_answer.pct}% · <b>+${stt.my_answer.points}</b> điểm${stt.my_answer.slow_warn ? ' (Hãy đọc kỹ đề, tránh bấm vội < 1,5s!)' : ''}</div>` : ''}
        </div>
      ` : ''}

      ${(stt.is_host || stt.mode === 'solo' || stt.mode === 'trial') ? html`
        <div class="row mt" style="gap:8px;flex-wrap:wrap;border-top:1px solid var(--bd);padding-top:10px">
          ${!isRev && stt.is_host ? html`<button class="btn min" data-a="a108Ctrl" data-act="reveal">Hiện đáp án</button>` : ''}
          ${isRev || stt.is_host ? html`<button class="btn pri min" data-a="a108Ctrl" data-act="next">${stt.q_idx + 1 >= stt.total_q ? 'Nhìn lại & Kết thúc →' : 'Câu tiếp theo →'}</button>` : ''}
          ${stt.is_host ? html`<button class="btn min" data-a="a108Proj">${A.projector ? 'Thoát máy chiếu' : 'Máy chiếu 1920px'}</button>` : ''}
        </div>
      ` : ''}
    </section>`;
  }

  put(m, html`
  <div class="arena-wrap${A.projector ? ' arena-proj a108-proj' : ''}">
    ${!A.projector ? head(stt.title, `Mã: ${stt.code} · Bộ máy #${stt.engine_id}`) : html`
      <div class="arena-proj-bar"><b>${stt.title}</b><span>Mã: <b class="mono">${stt.code}</b></span><button class="btn min" data-a="a108Proj">Thoát máy chiếu</button></div>
    `}
    ${body}
    ${!A.projector ? html`<div class="row mt"><button class="btn" data-a="a108Back">← Về Sảnh 108 trò</button>${soundBtn}</div>` : ''}
  </div>`);

  if (stt.phase === 'question') {
    if (A.tick) clearInterval(A.tick);
    A.tick = setInterval(() => {
      const el = document.querySelector('#a108Timer');
      if (!el || !A.state || A.state.phase !== 'question' || !A.state.q_deadline) return;
      const l = Math.max(0, Math.ceil((A.state.q_deadline - (Date.now() + A.skew)) / 1000));
      el.textContent = l > 0 ? l + 's' : 'Hết giờ';
    }, 250);
  }
}

function renderRaceTrack(stt) {
  const teams = (stt.teams || []).slice(0, 4);
  if (!teams.length) return '';
  const maxS = Math.max(100, ...teams.map(t => t.avg || 0));
  return html`<div class="card mt" style="padding:10px 14px">
    <div class="sm mut" style="margin-bottom:6px">🏁 <b>Đường đua / Kéo co các đội</b></div>
    ${teams.map(t => html`
      <div class="row" style="gap:8px;align-items:center;margin:4px 0">
        <span style="width:110px;font-size:.85rem;font-weight:700">${t.team_name}</span>
        <div class="prog" style="flex:1;height:14px"><i style="width:${Math.min(100, Math.round(((t.avg || 0) / maxS) * 100))}%"></i></div>
        <b style="width:48px;text-align:right;font-size:.85rem">${t.avg}đ</b>
      </div>
    `)}
  </div>`;
}

function renderTop3Awards(stt) {
  return html`
  <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;text-align:left">
    <div>
      <h3 style="margin:0 0 8px">🏆 Top 3 Cá nhân</h3>
      ${(stt.top3 || []).length ? html`<ol class="cm-lb">${stt.top3.map((u, i) => html`<li><span class="cm-rk">${i + 1}</span><b class="grow">${u.name}</b><b>${u.score}đ</b></li>`)}</ol>` : html`<p class="mut sm">Chưa có điểm.</p>`}
    </div>
    <div>
      <h3 style="margin:0 0 8px">🌟 Danh hiệu</h3>
      <p class="sm">🚀 <b>Tiến bộ nhất:</b> ${stt.awards?.most_improved || '—'}</p>
      <p class="sm">🤝 <b>Đồng đội tốt:</b> ${stt.awards?.best_team || '—'}</p>
    </div>
  </div>`;
}

function renderEngineBody(eid, q, rev, canPlay, dis) {
  if (eid === 1 || eid === 14) {
    return html`<div class="arena-opts-grid">
      ${(q.luaChon || []).map((o, j) => {
        const isR = rev && rev.dapAn === j, isS = A.val === j;
        const cls = rev ? (isR ? 'good' : isS ? 'wrong' : '') : (isS ? 'sel' : '');
        return html`<button type="button" class="an arena-big-btn ${cls}" data-a="a108Opt" data-i="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${AL[j]}</span><span class="grow">${rich(o)}</span></button>`;
      })}
    </div>`;
  }
  if (eid === 2) {
    const cur = (A.val && typeof A.val === 'object') ? A.val : { tf: null, reason: null };
    return html`
    <div class="arena-opts-grid" style="grid-template-columns:1fr 1fr">
      ${[[true, 'ĐÚNG'], [false, 'SAI']].map(([v, lbl]) => html`<button type="button" class="an arena-big-btn ${cur.tf === v ? 'sel' : ''}" data-a="a108Tf" data-v="${v}" ${(!canPlay || dis) ? 'disabled' : ''}><b>${lbl}</b></button>`)}
    </div>
    ${cur.tf === false && (q.lyDo || []).length ? html`<div class="mt"><p class="lab">Chọn lý do sai:</p><div class="arena-opts-grid">${q.lyDo.map((r, j) => html`<button type="button" class="an arena-big-btn ${cur.reason === j ? 'sel' : ''}" data-a="a108Reason" data-i="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${j + 1}</span><span class="grow">${rich(r)}</span></button>`)}</div></div>` : ''}`;
  }
  if (eid === 3) {
    const left = q.trai || [], right = q.phai || [];
    const arr = Array.isArray(A.val) ? A.val : left.map(() => -1);
    return html`<p class="mut sm">Chạm 1 thẻ bên trái rồi chạm thẻ tương ứng bên phải:</p>
    <div class="arena-match-grid">
      <div class="arena-match-col">${left.map((t, i) => html`<button type="button" class="an arena-match-btn ${A.selLeft === i ? 'sel' : arr[i] >= 0 ? 'good' : ''}" data-a="a108ML" data-i="${i}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${i + 1}</span><span class="grow">${rich(t)}</span>${arr[i] >= 0 ? html`<span class="tag ok">→ ${AL[arr[i]]}</span>` : ''}</button>`)}</div>
      <div class="arena-match-col">${right.map((t, j) => html`<button type="button" class="an arena-match-btn" data-a="a108MR" data-j="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${AL[j]}</span><span class="grow">${rich(t)}</span></button>`)}</div>
    </div>`;
  }
  if (eid === 4) {
    if (!A.memState) {
      const cards = [];
      (q.cap || []).forEach(([a, b, pid]) => {
        cards.push({ pid, txt: a, open: false, done: false });
        cards.push({ pid, txt: b, open: false, done: false });
      });
      for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
      A.memState = { cards, flipped: [], matched: 0, total: (q.cap || []).length };
    }
    return html`<div class="mg-mem-grid mt">${A.memState.cards.map((c, idx) => html`<button type="button" class="mg-mem-card ${c.done ? 'done' : c.open ? 'open' : ''}" data-a="a108Mem" data-ci="${idx}" ${(!canPlay || dis || c.done) ? 'disabled' : ''}>${c.open || c.done ? esc(c.txt) : '❓'}</button>`)}</div>`;
  }
  if (eid === 5) {
    return html`<label class="f mt"><span>Nhập đáp án ${q.goiY ? `(${q.goiY})` : ''}</span><input id="a108Fill" value="${typeof A.val === 'string' ? A.val : ''}" data-input="a108Fill" ${(!canPlay || dis) ? 'disabled' : ''} placeholder="Gõ đáp án..."></label>`;
  }
  if (eid === 6) {
    // Sắp thứ tự: nút Lên/Xuống (hỗ trợ đầy đủ chạm 360px + bàn phím!)
    if (!Array.isArray(A.val)) A.val = [...(q.mucXao || [])];
    return html`<p class="mut sm">Bấm mũi tên ↑ ↓ để xếp đúng thứ tự từ đầu đến cuối:</p>
    <div class="cm-list mt">${A.val.map((txt, i) => html`
      <div class="cm-item">
        <span class="cm-rk">${i + 1}</span>
        <span class="grow">${rich(txt)}</span>
        ${canPlay && !dis ? html`<button type="button" class="btn min" data-a="a108Ord" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Đưa lên">↑</button><button type="button" class="btn min" data-a="a108Ord" data-i="${i}" data-d="1" ${i === A.val.length - 1 ? 'disabled' : ''} aria-label="Đưa xuống">↓</button>` : ''}
      </div>`)}
    </div>`;
  }
  if (eid === 7) {
    // Phân loại: chạm thẻ -> chạm nhóm đích
    const cards = q.the || [], groups = q.nhom || [];
    if (!Array.isArray(A.val)) A.val = cards.map(() => -1);
    return html`<p class="mut sm">Chạm 1 thẻ bên dưới, rồi chạm vào nhóm đúng:</p>
    <div class="row mt" style="gap:8px;flex-wrap:wrap">${cards.map((c, i) => html`<button type="button" class="btn min ${A.selLeft === i ? 'pri' : A.val[i] >= 0 ? 'ok' : ''}" data-a="a108ClsC" data-i="${i}" ${(!canPlay || dis) ? 'disabled' : ''}>${c.text}${A.val[i] >= 0 ? ` → ${groups[A.val[i]]}` : ''}</button>`)}</div>
    <div class="arena-opts-grid mt">${groups.map((g, gi) => html`<button type="button" class="an arena-big-btn" data-a="a108ClsG" data-g="${gi}" ${(!canPlay || dis) ? 'disabled' : ''}><b>📂 ${g}</b></button>`)}</div>`;
  }
  if (eid === 8) {
    const rows = q.hang || [];
    if (!Array.isArray(A.val)) A.val = rows.map(() => '');
    return html`<div class="mt">${rows.map((r, i) => html`<label class="f"><span><b>Hàng ${i + 1} (${r.len} chữ):</b> ${r.goiY}</span><input data-input="a108Cw" data-i="${i}" value="${A.val[i] || ''}" ${(!canPlay || dis) ? 'disabled' : ''} placeholder="Nhập ${r.len} chữ..."></label>`)}</div>`;
  }
  if (eid === 15) {
    const cells = q.o || [];
    if (!Array.isArray(A.boardAns)) A.boardAns = cells.map(() => -1);
    const activeCell = A.boardPick !== null ? cells[A.boardPick] : null;
    return html`
    <div class="a108-board mt" style="grid-template-columns:repeat(${q.kichThuoc || 3},minmax(0,1fr))">
      ${cells.map((_, ci) => html`<button type="button" class="a108-cell ${A.boardAns[ci] >= 0 ? 'done' : A.boardPick === ci ? 'sel' : ''}" data-a="a108Cell" data-ci="${ci}" ${(!canPlay || dis) ? 'disabled' : ''}>${A.boardAns[ci] >= 0 ? `✓ #${ci + 1}` : `Ô ${ci + 1}`}</button>`)}
    </div>
    ${activeCell ? html`<div class="card mt"><b>Ô #${A.boardPick + 1}:</b> ${rich(activeCell.de)}<div class="arena-opts-grid mt">${activeCell.luaChon.map((o, j) => html`<button type="button" class="an ${A.boardAns[A.boardPick] === j ? 'sel' : ''}" data-a="a108CellOpt" data-j="${j}"><span class="L">${AL[j]}</span><span>${rich(o)}</span></button>`)}</div></div>` : ''}`;
  }
  if ([9, 10, 11, 12, 13, 16, 17, 21, 23].includes(eid)) {
    return renderDot2Engine(eid, q, rev, canPlay, dis, A);
  }
  if ([18, 19, 20, 22, 24].includes(eid)) {
    return renderDot3Engine(eid, q, rev, canPlay, dis, A);
  }
  return '';
}

export function startA108Poll(m, soundBtn) {
  stopA108Timers();
  const sigOf = s => !s ? '' : `${s.status}|${s.phase}|${s.q_idx}|${s.answered_mine ? 1 : 0}|${s.reveal ? 1 : 0}|${s.phase === 'lobby' ? (s.players?.length || 0) : 0}`;
  const once = async () => {
    if (!A.sessionId) return;
    try {
      const prev = A.state;
      const stt = await api('a108State', { session_id: A.sessionId });
      A.skew = stt.now - Date.now();
      A.state = stt;
      // Chỉ vẽ lại khi pha/câu/trạng thái thay đổi — KHÔNG vẽ lại mỗi giây làm mất thanh trượt, ô gõ hay thẻ đang kéo!
      if (prev && stt.phase === 'question' && sigOf(prev) === sigOf(stt)) return;
      drawA108Session(m, soundBtn);
    } catch { }
  };
  A.poll = setInterval(once, 1400);
  once();
}

/* =========================================================================
 * 4. HANDLERS GẮN VÀO ARENA.JS
 * ========================================================================= */
export function buildA108Handlers(m, redrawLobby, soundBtn) {
  const redrawMatch = () => drawA108Session(m, soundBtn);
  return {
    ...buildDot2Handlers(A, redrawMatch),
    ...buildDot3Handlers(A, redrawMatch),
    a108Search: async el => { A.f.q = el.value; await loadA108Catalog(); redrawLobby(); },
    a108Filter: async el => { A.f[el.dataset.k] = el.value; await loadA108Catalog(); redrawLobby(); },
    a108Detail: el => openGameDetail(+el.dataset.id, m, soundBtn),
    a108Toggle: async el => {
      const gid = +el.dataset.id, wantOn = !!el.checked, gname = el.dataset.name || `#${gid}`;
      if (!wantOn) {
        el.checked = true;
        confirm('Ẩn trò chơi với học sinh?', `Tắt hiển thị trò "${gname}" với học sinh? Học sinh sẽ không còn thấy trò này trong Đấu trường.`, 'Ẩn trò này', async () => {
          await api('a108AdminToggle', { game_id: gid, enabled: false });
          await loadA108Catalog(); redrawLobby();
        });
        return;
      }
      await api('a108AdminToggle', { game_id: gid, enabled: true });
      await loadA108Catalog(); redrawLobby();
    },
    a108JoinCode: async () => {
      const c = String($('#a108CodeInp')?.value || '').trim().toUpperCase();
      if (!c) { toast('Nhập mã phòng 6 ký tự.', true); return; }
      const r = await api('a108Join', { code: c });
      A.sessionId = r.id; A.state = null;
      startA108Poll(m, soundBtn);
    },
    a108Ctrl: async el => {
      await api('a108Control', { session_id: A.sessionId, act: el.dataset.act });
      A.state = await api('a108State', { session_id: A.sessionId });
      redrawMatch();
    },
    a108Proj: () => { A.projector = !A.projector; redrawMatch(); },
    a108Rev: el => { A.revIdx = Math.max(0, A.revIdx + (+el.dataset.d)); redrawMatch(); },
    a108Opt: el => { A.val = +el.dataset.i; redrawMatch(); },
    a108Tf: el => { A.val = { tf: el.dataset.v === 'true', reason: null }; redrawMatch(); },
    a108Reason: el => { A.val = { tf: false, reason: +el.dataset.i }; redrawMatch(); },
    a108ML: el => { A.selLeft = +el.dataset.i; redrawMatch(); },
    a108MR: el => {
      if (A.selLeft === null) return;
      const len = (A.state?.question?.trai || []).length;
      const arr = Array.isArray(A.val) ? [...A.val] : Array(len).fill(-1);
      arr[A.selLeft] = +el.dataset.j; A.val = arr; A.selLeft = null; redrawMatch();
    },
    a108Mem: async el => {
      const ms = A.memState; if (!ms) return;
      const c = ms.cards[+el.dataset.ci]; if (!c || c.open || c.done) return;
      c.open = true; ms.flipped.push(c); redrawMatch();
      if (ms.flipped.length === 2) {
        const [c1, c2] = ms.flipped;
        if (c1.pid === c2.pid) {
          c1.done = c2.done = true; ms.matched++; ms.flipped = []; redrawMatch();
          if (ms.matched === ms.total) {
            A.submitted = true;
            await api('a108Answer', { session_id: A.sessionId, value: { matched: ms.matched } });
            A.state = await api('a108State', { session_id: A.sessionId });
            redrawMatch();
          }
        } else {
          setTimeout(() => { c1.open = c2.open = false; ms.flipped = []; redrawMatch(); }, 600);
        }
      }
    },
    a108Fill: el => { A.val = el.value; },
    a108Ord: el => {
      if (!Array.isArray(A.val)) return;
      const i = +el.dataset.i, j = i + (+el.dataset.d);
      if (j < 0 || j >= A.val.length) return;
      [A.val[i], A.val[j]] = [A.val[j], A.val[i]];
      redrawMatch();
    },
    a108ClsC: el => { A.selLeft = +el.dataset.i; redrawMatch(); },
    a108ClsG: el => {
      if (A.selLeft === null || !Array.isArray(A.val)) return;
      A.val[A.selLeft] = +el.dataset.g; A.selLeft = null; redrawMatch();
    },
    a108Cw: el => { if (Array.isArray(A.val)) A.val[+el.dataset.i] = el.value; },
    a108Cell: el => { A.boardPick = +el.dataset.ci; redrawMatch(); },
    a108CellOpt: el => {
      if (A.boardPick === null || !Array.isArray(A.boardAns)) return;
      A.boardAns[A.boardPick] = +el.dataset.j; A.val = A.boardAns; redrawMatch();
    },
    a108Submit: async () => {
      if (A.submitted) return;
      const valToSend = A.state?.engine_id === 15 ? A.boardAns : A.val;
      if (valToSend === null || valToSend === undefined) { toast('Chọn hoặc nhập đáp án trước khi gửi.', true); return; }
      A.submitted = true;
      await api('a108Answer', { session_id: A.sessionId, value: valToSend });
      A.state = await api('a108State', { session_id: A.sessionId });
      redrawMatch();
    },
    a108Xlsx: async () => {
      const r = await api('a108ExportXlsx', { session_id: A.sessionId });
      const bin = atob(r.b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = r.filename || 'dau-truong.xlsx';
      a.click();
    },
    a108Back: async () => {
      stopA108Timers();
      A.sessionId = null; A.state = null; A.projector = false;
      await loadA108Catalog();
      redrawLobby();
    },
  };
}
