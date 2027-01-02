// Đấu trường Lý thuyết & Trận trên lớp 15 phút — Đợt 1 (trò a, b, c, d).
// Hỗ trợ: 3 khu (Lý thuyết / Thực hành / Tổng hợp), máy chiếu 1920px,
// điện thoại 360px (nút to không cuộn), giáo viên Chơi thử không lưu điểm,
// chỉ chiếu thứ hạng đội + top 5 cá nhân, không hiện tiêu chí trình độ.
import { $, api, html, put, raw, st, modal, toast, head, esc, rich, confirm } from './core.js';
import { qrSvg } from './qr.js';

const AL = 'ABCD';
const GAME_META = {
  quick: { lbl: 'a. Trả lời nhanh', short: 'Trả lời nhanh', desc: '4 lựa chọn, tốc độ + độ chính xác' },
  tf_reason: { lbl: 'b. Đúng hay sai', short: 'Đúng/Sai + Lý do', desc: 'Chọn Đúng hoặc Sai; nếu Sai chọn lý do sai' },
  match: { lbl: 'c. Ghép đôi', short: 'Ghép đôi', desc: 'Ghép thuật ngữ với định nghĩa tương ứng' },
  fill: { lbl: 'd. Điền từ', short: 'Điền từ', desc: 'Điền từ còn thiếu trong định nghĩa / công thức' },
};
const LVL_LBL = { nb: 'Nhận biết', th: 'Thông hiểu', vd: 'Vận dụng' };
const ZONE_LBL = { theory: 'Lý thuyết', practice: 'Thực hành', mixed: 'Tổng hợp' };
const TEAM_MODE_LBL = { random: 'Ngẫu nhiên', group: 'Theo tổ', balanced: 'Cân bằng trình độ', pick: 'Tự chọn' };
const STAGE_LABELS = { warmup: 'Khởi động', team: 'Đồng đội', sprint: 'Bứt phá', review: 'Nhìn lại' };

export const C = {
  matchId: null,
  state: null,
  skew: 0,
  poll: null,
  tick: null,
  projector: false,
  // Trạng thái trả lời cục bộ cho câu hiện tại
  qKey: null,
  sel: null,          // quick: 0..3 | tf_reason: { tf: bool, reason: idx } | match: [rIdx,...] | fill: string
  matchLeft: null,    // index bên trái đang chọn để ghép đôi
  chosenPts: 1,       // mức điểm Bứt phá (1, 2, 3)
  submitted: false,
  slowWarn: false,
  reviewIdx: 0,
  // Dữ liệu danh sách & bộ lọc Kho Lý thuyết
  matches: [],
  subjects: [],
  classes: [],
  exams: [],
  items: [],
  itemsWarn: false,
  f: { zone: 'theory', subject_id: '', grade: '', level: '', game_type: '', lesson: '' },
};

export function stopClassTimers() {
  if (C.poll) clearInterval(C.poll);
  if (C.tick) clearInterval(C.tick);
  C.poll = C.tick = null;
}

const isTeacher = () => st.me && st.me.role !== 'student';

export async function loadClassData() {
  const [matches, subjects] = await Promise.all([
    api('arenaClassList').catch(() => []),
    api('subjects').catch(() => []),
  ]);
  C.matches = matches || [];
  C.subjects = subjects || [];
  if (isTeacher()) {
    const [cls, lib] = await Promise.all([
      api('classes').catch(() => []),
      api('library').catch(() => ({ exams: [] })),
    ]);
    C.classes = Array.isArray(cls) ? cls : (cls?.items || []);
    C.exams = Array.isArray(lib?.exams) ? lib.exams : [];
  }
}

export async function loadTheoryItems() {
  const r = await api('arenaTheoryList', C.f).catch(() => ({ items: [], warnTooFew: true }));
  C.items = r.items || [];
  C.itemsWarn = !!r.warnTooFew;
}

/* =========================================================================
 * 1. SẢNH TRẬN TRÊN LỚP (15 PHÚT)
 * ========================================================================= */
export function renderClassLobby(soundBtn) {
  const tc = isTeacher();
  return html`
  <div class="card">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <div>
        <h2 style="margin:0">Trận trên lớp 15 phút</h2>
        <p class="mut sm" style="margin:4px 0 0">Khởi động 3' → Đồng đội 6' → Bứt phá 3' → Nhìn lại 3' · Hỗ trợ công thức Toán, Lý, Hóa, bảng, mã nguồn.</p>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        ${tc ? html`
          <button class="btn pri" data-a="cmOpenCreate">+ Mở trận trên lớp</button>
          <button class="btn" data-a="cmStartTrial">Chơi thử (không lưu điểm)</button>
        ` : ''}
        <button class="btn" data-a="cmRefresh">Làm mới</button>
        ${soundBtn}
      </div>
    </div>
    ${!tc ? html`
      <div class="row mt" style="gap:8px;flex-wrap:wrap;align-items:flex-end">
        <label class="f" style="flex:1;min-width:200px;margin:0">
          <span>Nhập mã phòng (6 ký tự) hoặc quét QR trên bảng</span>
          <input id="cmJoinCode" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="VD: AB12CD" style="text-transform:uppercase;font-weight:700;letter-spacing:.12em">
        </label>
        <button class="btn pri" data-a="cmJoinByCode">Vào phòng</button>
      </div>
    ` : ''}
  </div>

  <div class="card mt">
    <h3 style="margin-top:0">${tc ? 'Các trận đã tạo gần đây' : 'Phòng đang mở'}</h3>
    ${C.matches.length === 0 ? html`
      <p class="mut">${tc ? 'Chưa có trận nào. Bấm "+ Mở trận trên lớp" hoặc "Chơi thử" để bắt đầu ngay.' : 'Hiện chưa có phòng nào đang mở. Hỏi thầy cô mã phòng để tham gia!'}</p>
    ` : html`
      <div class="cm-list">
        ${C.matches.map(r => html`
          <div class="cm-item">
            <div class="grow">
              <b>${r.title}</b>
              <div class="mut sm">
                Mã: <span class="mono" style="font-weight:700">${r.code}</span> ·
                Khu: ${ZONE_LBL[r.zone] || r.zone} ·
                ${r.players || 0} người ·
                <span class="tag ${r.status === 'live' ? 'ok' : r.status === 'finished' ? '' : 'warn'}">${statusLbl(r.status)}</span>
                ${r.is_trial ? html` <span class="tag">Chơi thử</span>` : ''}
              </div>
            </div>
            <button class="btn ${r.status === 'finished' ? '' : 'pri'} min" data-a="cmOpenMatch" data-id="${r.id}" data-code="${r.code}">
              ${tc ? (r.status === 'finished' ? 'Xem lại' : 'Điều khiển') : 'Vào trận'}
            </button>
          </div>
        `)}
      </div>
    `}
  </div>`;
}

function statusLbl(s) {
  return { lobby: 'Đang chờ vào', live: 'Đang đấu', paused: 'Tạm dừng', review: 'Nhìn lại', finished: 'Đã kết thúc' }[s] || s;
}

/* =========================================================================
 * 2. KHO LÝ THUYẾT (3 KHU: LÝ THUYẾT / THỰC HÀNH / TỔNG HỢP + TRÒ a, b, c, d)
 * ========================================================================= */
export function renderTheoryBank() {
  const tc = isTeacher();
  return html`
  <div class="card">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <div>
        <h2 style="margin:0">Kho câu hỏi Đấu trường (Trò a, b, c, d)</h2>
        <p class="mut sm" style="margin:4px 0 0">Chọn khu Lý thuyết / Thực hành, lọc theo môn, khối, bài học, mức độ. Tự động chặn câu thuộc kỳ thi đang/sắp mở.</p>
      </div>
      ${tc ? html`
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button class="btn pri" data-a="thAdd">+ Soạn câu mới</button>
          <button class="btn" data-a="thImport">Nhập từ Đề của tôi</button>
        </div>
      ` : ''}
    </div>

    <div class="fg mt" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">
      <label class="f"><span>Khu</span>
        <select data-change="thFilter" data-k="zone">
          <option value="theory" ${C.f.zone === 'theory' ? 'selected' : ''}>Lý thuyết</option>
          <option value="practice" ${C.f.zone === 'practice' ? 'selected' : ''}>Thực hành</option>
          <option value="" ${!C.f.zone ? 'selected' : ''}>Tất cả (Tổng hợp)</option>
        </select>
      </label>
      <label class="f"><span>Môn học</span>
        <select data-change="thFilter" data-k="subject_id">
          <option value="">Tất cả môn</option>
          ${C.subjects.map(s => html`<option value="${s.id}" ${C.f.subject_id === s.id ? 'selected' : ''}>${s.name}</option>`)}
        </select>
      </label>
      <label class="f"><span>Khối</span>
        <select data-change="thFilter" data-k="grade">
          <option value="">Tất cả khối</option>
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<option value="${g}" ${String(C.f.grade) === String(g) ? 'selected' : ''}>Khối ${g}</option>`)}
        </select>
      </label>
      <label class="f"><span>Trò chơi</span>
        <select data-change="thFilter" data-k="game_type">
          <option value="">Cả 4 trò (a, b, c, d)</option>
          ${Object.entries(GAME_META).map(([k, v]) => html`<option value="${k}" ${C.f.game_type === k ? 'selected' : ''}>${v.lbl}</option>`)}
        </select>
      </label>
      <label class="f"><span>Mức độ</span>
        <select data-change="thFilter" data-k="level">
          <option value="">Tất cả mức</option>
          ${Object.entries(LVL_LBL).map(([k, v]) => html`<option value="${k}" ${C.f.level === k ? 'selected' : ''}>${v}</option>`)}
        </select>
      </label>
    </div>

    ${C.itemsWarn ? html`<div class="note warn mt">Bộ câu hiện có <b>${C.items.length}</b> câu (dưới 10 câu). Nên bổ sung thêm hoặc nhập từ "Đề của tôi" để trận đấu đa dạng hơn.</div>` : ''}

    <div class="cm-list mt">
      ${C.items.length === 0 ? html`<div class="card" style="background:var(--soft);text-align:center;padding:18px">
        <p style="margin:0 0 6px"><b>Kho Lý thuyết đang trống</b></p>
        <p class="mut sm" style="margin:0 0 12px">${tc ? 'Bạn có thể tạo câu hỏi lý thuyết mới hoặc nhập nhanh câu hỏi sẵn có từ "Đề của tôi" (hệ thống tự chặn câu đang dùng cho kỳ thi mở).' : 'Giáo viên chưa thêm câu hỏi nào vào Kho Lý thuyết cho bộ lọc này.'}</p>
        ${tc ? html`<div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><button type="button" class="btn pri min" data-a="thAdd">+ Soạn câu mới</button><button type="button" class="btn min" data-a="thImport">Nhập từ Đề của tôi</button></div>` : ''}
      </div>` : C.items.map((it, i) => html`
        <div class="cm-item">
          <div class="grow">
            <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:4px">
              <span class="tag">${GAME_META[it.game_type]?.short || it.game_type}</span>
              <span class="tag">${ZONE_LBL[it.zone] || it.zone}</span>
              <span class="tag">${LVL_LBL[it.level] || it.level}</span>
              <span class="mut sm">Khối ${it.grade}${it.lesson ? ' · ' + it.lesson : ''}</span>
            </div>
            <div>${rich(it.prompt)}</div>
          </div>
          ${tc ? html`<button class="btn min bad" data-a="thDel" data-id="${it.id}">Xóa</button>` : ''}
        </div>
      `)}
    </div>
  </div>`;
}

/* =========================================================================
 * 3. MÀN HÌNH ĐANG DIỄN RA TRẬN TRÊN LỚP (GIÁO VIÊN / MÁY CHIẾU / HỌC SINH 360px)
 * ========================================================================= */
export function drawClassMatch(m, soundBtn) {
  const stt = C.state;
  if (!stt) { put(m, html`${head('Trận trên lớp')}<div class="sk"></div>`); return; }

  // Reset lựa chọn cục bộ khi chuyển câu
  const curKey = `${stt.id}:${stt.q_idx}:${stt.status}`;
  if (C.qKey !== curKey) {
    C.qKey = curKey;
    C.sel = null;
    C.matchLeft = null;
    C.chosenPts = 1;
    C.submitted = !!stt.my_answer;
    C.slowWarn = false;
  }

  const host = stt.is_host && !stt.is_trial; // Khi Chơi thử, GV vừa là host vừa chơi như HS!
  const projCls = C.projector ? ' arena-proj' : '';
  const leftSec = stt.phase === 'question' && stt.q_deadline
    ? Math.max(0, Math.ceil((stt.q_deadline - (Date.now() + C.skew)) / 1000)) : 0;

  let body = '';
  if (stt.status === 'lobby') {
    const joinUrl = `${location.origin}/#/dau-truong?ma=${stt.code}`;
    body = html`
    <div class="card arena-lobby-box">
      <div class="row" style="gap:20px;align-items:center;flex-wrap:wrap;justify-content:center">
        <div class="arena-qr">${raw(qrSvg(joinUrl, C.projector ? 240 : 168))}</div>
        <div style="text-align:center">
          <div class="mut">Mã phòng vào trận</div>
          <div class="arena-big-code mono">${stt.code}</div>
          <div class="mut sm">Quét QR hoặc vào <b>edumax.id.vn/#/dau-truong</b> nhập mã</div>
          <div class="mt"><b>${stt.total_players}</b> người đã vào phòng · Chia đội: <b>${TEAM_MODE_LBL[stt.team_mode] || stt.team_mode}</b></div>
          ${stt.is_host ? html`
            <div class="row mt" style="justify-content:center;gap:8px;flex-wrap:wrap">
              <button class="btn pri" data-a="cmCtrl" data-act="start">Bắt đầu trận (${stt.total_q} câu)</button>
              <button class="btn" data-a="cmToggleProj">${C.projector ? 'Thoát máy chiếu' : 'Chế độ máy chiếu (1920px)'}</button>
            </div>
          ` : html`<p class="note mt">Đang chờ thầy cô bấm bắt đầu trận… ${stt.me ? html`Bạn thuộc đội <b>${stt.me.team_name}</b>.` : ''}</p>`}
        </div>
      </div>
      ${stt.is_host && stt.players?.length ? html`
        <div class="mt">
          <h3 style="margin:8px 0">Danh sách đã vào (${stt.players.length})</h3>
          <div class="cm-players">
            ${stt.players.map(p => html`
              <span class="cm-pill">
                <b>${p.name}</b> <small class="mut">(${p.team_name})</small>
                ${!C.projector ? html`<button type="button" class="btn min" title="Thêm 10 giây hỗ trợ riêng (chỉ giáo viên thấy)" data-a="cmExtraSec" data-uid="${p.user_id}" data-sec="${(p.extra_sec || 0) + 10}">+${p.extra_sec || 0}s</button>` : ''}
              </span>
            `)}
          </div>
        </div>
      ` : ''}
    </div>`;
  } else if (stt.status === 'paused') {
    body = html`
    <div class="card" style="text-align:center;padding:32px">
      <h2>Trận đấu đang tạm dừng</h2>
      <p class="mut">Điểm số và tiến độ vẫn được giữ nguyên. ${stt.is_host ? 'Bấm Tiếp tục để chơi tiếp.' : 'Vui lòng chờ thầy cô tiếp tục.'}</p>
      ${stt.is_host ? html`<button class="btn pri" data-a="cmCtrl" data-act="resume">Tiếp tục trận</button>` : ''}
    </div>`;
  } else if (stt.status === 'review') {
    const rev = stt.review_top3 || [];
    const cur = rev[C.reviewIdx] || rev[0];
    body = html`
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <h2 style="margin:0">Chặng 4: Nhìn lại (${rev.length} câu sai nhiều nhất)</h2>
        ${stt.is_host ? html`
          <div class="row" style="gap:6px">
            <button class="btn" data-a="cmRevStep" data-d="-1" ${C.reviewIdx <= 0 ? 'disabled' : ''}>← Câu trước</button>
            <button class="btn" data-a="cmRevStep" data-d="1" ${C.reviewIdx >= rev.length - 1 ? 'disabled' : ''}>Câu sau →</button>
            <button class="btn pri" data-a="cmCtrl" data-act="finish">Kết thúc & Bảng xếp hạng</button>
          </div>
        ` : ''}
      </div>
      ${cur ? html`
        <div class="mt">
          <span class="tag bad">Tỉ lệ đúng: ${cur.correct_rate}%</span>
          <span class="tag">${GAME_META[cur.question?.game_type]?.short || ''}</span>
          <div class="mt" style="font-size:1.15em">${rich(cur.question?.prompt || '')}</div>
          <div class="ex mt"><b>Đáp án & Lời giải:</b> ${renderRevealSummary(cur.question, cur.answer)} ${cur.answer?.explain ? rich(cur.answer.explain) : ''}</div>
        </div>
      ` : html`<p class="mut mt">Cả lớp làm rất tốt, không có câu nào sai nhiều!</p>`}
    </div>`;
  } else if (stt.status === 'finished') {
    body = html`
    <div class="card arena-result win">
      <h2>Kết thúc trận: ${stt.title}</h2>
      ${stt.is_trial ? html`<p class="note">Chế độ Chơi thử — không lưu điểm và không cộng Bảng vàng.</p>` : html`<p class="mut sm">Điểm Đấu trường không vào sổ điểm học tập; cộng Bảng vàng tối đa 30 điểm/ngày.</p>`}
      ${renderLeaderboard(stt)}
      <div class="row mt" style="justify-content:center;gap:8px">
        <button class="btn pri" data-a="cmBack">Về Đấu trường</button>
        ${stt.is_host ? html`<button class="btn" data-a="cmToggleProj">${C.projector ? 'Thoát máy chiếu' : 'Chiếu kết quả'}</button>` : ''}
      </div>
    </div>`;
  } else if (stt.question) {
    // Đang LIVE: phase === 'question' hoặc 'reveal'
    const q = stt.question;
    const isBet = stt.stage?.mode === 'bet';
    const isReveal = stt.phase === 'reveal';
    const canPlay = !!stt.me && !C.projector;
    const disabled = C.submitted || isReveal;

    body = html`
    <div class="arena-stages">
      ${(stt.stages || []).map((sg, i) => html`<span class="arena-stg ${sg.key === stt.stage?.key ? 'on' : ''}">${i + 1}. ${STAGE_LABELS[sg.key] || sg.name} (${sg.minutes}')</span>`)}
    </div>
    <div class="arena-progress mt">
      <span>Câu <b>${stt.q_idx + 1}/${stt.total_q}</b> · ${GAME_META[q.game_type]?.short || ''}</span>
      <span class="arena-bar"><i style="width:${((stt.q_idx + (isReveal ? 1 : 0)) / Math.max(1, stt.total_q)) * 100}%"></i></span>
      <span id="cmTimer" class="arena-timer ${leftSec <= 5 && !isReveal ? 'urgent' : ''}">${isReveal ? 'Hết giờ' : leftSec + 's'}</span>
    </div>

    ${C.slowWarn ? html`<div class="note warn">Bạn bấm hơi nhanh! Hãy đọc kỹ đề một chút — câu bấm vội sẽ không được cộng điểm tốc độ.</div>` : ''}

    <section class="card qc arena-360">
      <div class="qh">
        <b>Câu ${stt.q_idx + 1}</b>
        <span class="mut sm">Đã trả lời: <b>${stt.answered_count}/${stt.total_players}</b></span>
      </div>
      <div class="arena-prompt">${rich(q.prompt)}</div>

      ${isBet && canPlay && !disabled ? html`
        <div class="row mt" style="gap:6px;align-items:center">
          <span class="sm"><b>Chặng Bứt phá — Chọn mức điểm:</b></span>
          ${[1, 2, 3].map(pt => html`<button type="button" class="btn min ${C.chosenPts === pt ? 'pri' : ''}" data-a="cmBet" data-pt="${pt}">${pt} điểm</button>`)}
          <span class="mut sm">(Sai không trừ)</span>
        </div>
      ` : ''}

      ${renderGameBody(q, stt.reveal_answer, canPlay, disabled)}

      ${canPlay && !isReveal ? html`
        <div class="row mt" style="justify-content:space-between;align-items:center">
          <button class="btn pri arena-submit-btn" data-a="cmSubmit" ${C.submitted ? 'disabled' : ''}>${C.submitted ? 'Đã gửi câu trả lời ✓' : 'Gửi đáp án'}</button>
          ${stt.me ? html`<span class="mut sm">Đội <b>${stt.me.team_name}</b> · Điểm: <b>${stt.me.score}</b></span>` : ''}
        </div>
      ` : ''}

      ${isReveal && stt.reveal_answer ? html`
        <div class="ex mt">
          <b>Đáp án đúng:</b> ${renderRevealSummary(q, stt.reveal_answer)}
          ${stt.reveal_answer.explain ? html`<div class="mt">${rich(stt.reveal_answer.explain)}</div>` : ''}
          ${stt.my_answer ? html`<p class="mt"><b>Kết quả của bạn:</b> ${stt.my_answer.pct === 100 ? 'Chính xác!' : stt.my_answer.pct > 0 ? `Đúng một phần (${stt.my_answer.pct}%)` : 'Chưa đúng'} · <b>+${stt.my_answer.points}</b> điểm</p>` : ''}
        </div>
      ` : ''}

      ${stt.is_host ? html`
        <div class="row mt" style="gap:8px;flex-wrap:wrap;border-top:1px solid var(--bd);padding-top:12px">
          ${!isReveal ? html`<button class="btn" data-a="cmCtrl" data-act="reveal">Hiện đáp án ngay</button>` : ''}
          <button class="btn pri" data-a="cmCtrl" data-act="next">${stt.q_idx + 1 >= stt.total_q ? 'Chuyển sang Nhìn lại →' : 'Câu tiếp theo →'}</button>
          <button class="btn" data-a="cmCtrl" data-act="pause">Tạm dừng</button>
          <button class="btn" data-a="cmToggleProj">${C.projector ? 'Thoát máy chiếu' : 'Máy chiếu 1920px'}</button>
          <button class="btn bad" data-a="cmCtrl" data-act="finish">Kết thúc sớm</button>
        </div>
      ` : ''}
    </section>

    ${(isReveal || C.projector || host) ? html`<div class="card mt">${renderLeaderboard(stt)}</div>` : ''}`;
  }

  put(m, html`
  <div class="arena-wrap${projCls}">
    ${!C.projector ? head(stt.title, `Mã phòng: ${stt.code} · ${statusLbl(stt.status)}${stt.is_trial ? ' · Chơi thử' : ''}`) : html`
      <div class="arena-proj-bar">
        <b>${stt.title}</b>
        <span>Mã phòng: <b class="mono">${stt.code}</b> · ${stt.total_players} HS</span>
        <button class="btn min" data-a="cmToggleProj">Thoát máy chiếu</button>
      </div>
    `}
    ${body}
    ${!C.projector ? html`<div class="row mt"><button class="btn" data-a="cmBack">← Rời phòng / Quay lại</button>${soundBtn}</div>` : ''}
  </div>`);

  if (stt.phase === 'question') startClassTick();
}

function renderGameBody(q, reveal, canPlay, disabled) {
  const p = q.payload || {};
  if (q.game_type === 'quick') {
    const opts = p.options || [];
    return html`<div class="arena-opts-grid">
      ${opts.map((o, j) => {
        const isRight = reveal && reveal.answer === j;
        const isSel = C.sel === j;
        const cls = reveal ? (isRight ? 'good' : isSel ? 'wrong' : '') : (isSel ? 'sel' : '');
        return html`<button type="button" class="an arena-big-btn ${cls}" data-a="cmQuick" data-i="${j}" ${(!canPlay || disabled) ? 'disabled' : ''} aria-pressed="${isSel}">
          <span class="L">${AL[j]}</span><span class="grow">${rich(o)}</span>
        </button>`;
      })}
    </div>`;
  }
  if (q.game_type === 'tf_reason') {
    const cur = (C.sel && typeof C.sel === 'object') ? C.sel : { tf: null, reason: null };
    const reasons = p.reasons || [];
    return html`
    <div class="arena-opts-grid" style="grid-template-columns:1fr 1fr">
      ${[[true, 'ĐÚNG'], [false, 'SAI']].map(([v, lbl]) => {
        const isRight = reveal && reveal.tf === v;
        const isSel = cur.tf === v;
        const cls = reveal ? (isRight ? 'good' : isSel ? 'wrong' : '') : (isSel ? 'sel' : '');
        return html`<button type="button" class="an arena-big-btn ${cls}" data-a="cmTf" data-v="${v}" ${(!canPlay || disabled) ? 'disabled' : ''} aria-pressed="${isSel}"><b>${lbl}</b></button>`;
      })}
    </div>
    ${(cur.tf === false || (reveal && reveal.tf === false)) && reasons.length ? html`
      <div class="mt">
        <p class="lab">Vì sao sai? Chọn lý do đúng:</p>
        <div class="arena-opts-grid">
          ${reasons.map((r, j) => {
            const isRight = reveal && reveal.reason === j;
            const isSel = cur.reason === j;
            const cls = reveal ? (isRight ? 'good' : isSel ? 'wrong' : '') : (isSel ? 'sel' : '');
            return html`<button type="button" class="an arena-big-btn ${cls}" data-a="cmReason" data-i="${j}" ${(!canPlay || disabled) ? 'disabled' : ''} aria-pressed="${isSel}">
              <span class="L">${j + 1}</span><span class="grow">${rich(r)}</span>
            </button>`;
          })}
        </div>
      </div>
    ` : ''}`;
  }
  if (q.game_type === 'match') {
    const left = p.left || [], right = p.right || [];
    const mapping = Array.isArray(C.sel) ? C.sel : left.map(() => -1);
    return html`
    <p class="mut sm">Chạm 1 thuật ngữ bên trái, rồi chạm định nghĩa tương ứng bên phải để ghép đôi:</p>
    <div class="arena-match-grid">
      <div class="arena-match-col">
        ${left.map((txt, i) => {
          const paired = mapping[i] >= 0;
          const isCur = C.matchLeft === i;
          return html`<button type="button" class="an arena-match-btn ${isCur ? 'sel' : paired ? 'good' : ''}" data-a="cmMatchL" data-i="${i}" ${(!canPlay || disabled) ? 'disabled' : ''}>
            <span class="L">${i + 1}</span><span class="grow">${rich(txt)}</span>
            ${paired ? html`<span class="tag ok">→ ${AL[mapping[i]] || mapping[i] + 1}</span>` : ''}
          </button>`;
        })}
      </div>
      <div class="arena-match-col">
        ${right.map((txt, j) => {
          const pairedBy = mapping.indexOf(j);
          return html`<button type="button" class="an arena-match-btn ${pairedBy >= 0 ? 'good' : ''}" data-a="cmMatchR" data-j="${j}" ${(!canPlay || disabled) ? 'disabled' : ''}>
            <span class="L">${AL[j] || j + 1}</span><span class="grow">${rich(txt)}</span>
            ${pairedBy >= 0 ? html`<span class="tag">${pairedBy + 1}</span>` : ''}
          </button>`;
        })}
      </div>
    </div>`;
  }
  if (q.game_type === 'fill') {
    const val = typeof C.sel === 'string' ? C.sel : '';
    return html`
    <label class="f mt">
      <span>Nhập từ / cụm từ còn thiếu ${p.hint ? `(Gợi ý: ${p.hint})` : ''}</span>
      <input id="cmFillInput" type="text" value="${val}" placeholder="Gõ đáp án của bạn..." data-input="cmFill" ${(!canPlay || disabled) ? 'disabled' : ''} autocomplete="off" style="font-size:1.1em;padding:12px">
    </label>`;
  }
  return '';
}

function renderRevealSummary(q, ans) {
  if (!q || !ans) return '';
  if (q.game_type === 'quick') return html`<b>${AL[ans.answer] || ''}</b> — ${rich((q.payload?.options || [])[ans.answer] || '')}`;
  if (q.game_type === 'tf_reason') return html`<b>${ans.tf ? 'ĐÚNG' : 'SAI'}</b>${!ans.tf && q.payload?.reasons?.[ans.reason] ? html` · Lý do: ${rich(q.payload.reasons[ans.reason])}` : ''}`;
  if (q.game_type === 'match') return html`Ghép đúng: ${(ans.pairs || []).map((r, i) => `${i + 1}→${AL[r] || r + 1}`).join(', ')}`;
  if (q.game_type === 'fill') return html`<b>${(ans.accepted || []).join(' / ')}</b>`;
  return '';
}

function renderLeaderboard(stt) {
  return html`
  <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px">
    <div>
      <h3 style="margin:0 0 8px">Thứ hạng Đội (điểm trung bình)</h3>
      ${(stt.teams || []).length === 0 ? html`<p class="mut sm">Chưa có đội.</p>` : html`
        <ol class="cm-lb">
          ${stt.teams.map((tm, i) => html`<li><span class="cm-rk">${i + 1}</span><b class="grow">${tm.team_name}</b><span class="mut sm">${tm.members} TV</span><b>${tm.avg_score} đ</b></li>`)}
        </ol>
      `}
    </div>
    <div>
      <h3 style="margin:0 0 8px">Top 5 Cá nhân</h3>
      ${(stt.top5 || []).length === 0 ? html`<p class="mut sm">Chưa có điểm.</p>` : html`
        <ol class="cm-lb">
          ${stt.top5.map((u, i) => html`<li><span class="cm-rk">${i + 1}</span><b class="grow">${u.name}</b><span class="mut sm">${u.team_name}</span><b>${u.score} đ</b></li>`)}
        </ol>
      `}
    </div>
  </div>`;
}

function startClassTick() {
  if (C.tick) clearInterval(C.tick);
  C.tick = setInterval(() => {
    const el = document.querySelector('#cmTimer');
    if (!el || !C.state || C.state.phase !== 'question' || !C.state.q_deadline) return;
    const left = Math.max(0, Math.ceil((C.state.q_deadline - (Date.now() + C.skew)) / 1000));
    el.textContent = left > 0 ? left + 's' : 'Hết giờ';
    el.classList.toggle('urgent', left <= 5);
  }, 250);
}

export function startClassPoll(m, soundBtn) {
  stopClassTimers();
  const sigOf = s => !s ? '' : `${s.status}|${s.phase}|${s.q_idx}|${s.answered_mine ? 1 : 0}|${s.reveal ? 1 : 0}|${s.phase === 'lobby' ? (s.players?.length || 0) : 0}`;
  const once = async () => {
    if (!C.matchId) return;
    try {
      const prev = C.state;
      const stt = await api('arenaClassState', { match_id: C.matchId });
      C.skew = stt.now - Date.now();
      C.state = stt;
      if (prev && stt.phase === 'question' && sigOf(prev) === sigOf(stt)) return;
      drawClassMatch(m, soundBtn);
    } catch { /* mất mạng tạm thời, sẽ thử lại sau 1.2s */ }
  };
  C.poll = setInterval(once, 1200);
  once();
}

/* =========================================================================
 * 4. HỘP THOẠI GIÁO VIÊN: TẠO TRẬN / SOẠN CÂU / NHẬP TỪ ĐỀ CỦA TÔI
 * ========================================================================= */
export function openCreateMatchModal(m, soundBtn, isTrial = false) {
  modal({
    title: isTrial ? 'Chơi thử Trận trên lớp (không lưu điểm)' : 'Mở Trận trên lớp 15 phút',
    okText: isTrial ? 'Bắt đầu chơi thử' : 'Tạo phòng & lấy mã QR',
    body: html`
      <label class="f"><span>Tên trận đấu</span><input name="title" value="${isTrial ? 'Chơi thử Đấu trường Lý thuyết' : 'Đấu trường Lý thuyết 15 phút'}" required></label>
      <div class="fg">
        <label class="f"><span>Khu nội dung</span>
          <select name="zone" id="cmZoneSel">
            <option value="theory">Lý thuyết (khái niệm, định nghĩa, công thức)</option>
            <option value="practice">Thực hành (tính toán, đọc/viết mã)</option>
            <option value="mixed">Tổng hợp (trộn Lý thuyết + Thực hành)</option>
          </select>
        </label>
        <label class="f"><span>Tỉ lệ Lý thuyết (%) khi Tổng hợp</span><input name="theory_ratio" type="number" min="0" max="100" value="60"></label>
      </div>
      <div class="fg">
        <label class="f"><span>Môn học (tùy chọn)</span>
          <select name="subject_id"><option value="">Tất cả môn</option>${C.subjects.map(s => html`<option value="${s.id}">${s.name}</option>`)}</select>
        </label>
        <label class="f"><span>Khối (tùy chọn)</span>
          <select name="grade"><option value="">Tất cả khối</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<option value="${g}">Khối ${g}</option>`)}</select>
        </label>
      </div>
      <div class="fg">
        <label class="f"><span>Cách chia đội (nhóm 4 em; lẻ thành 3–5)</span>
          <select name="team_mode">
            <option value="random">Ngẫu nhiên</option>
            <option value="group">Theo tổ</option>
            <option value="balanced">Cân bằng trình độ (ẩn tiêu chí với HS)</option>
            <option value="pick">Học sinh tự chọn đội</option>
          </select>
        </label>
        <label class="f"><span>Số câu (mặc định 15 câu / 15 phút)</span><input name="qcount" type="number" min="4" max="30" value="15"></label>
      </div>
      <label class="row" style="gap:8px;align-items:center"><input type="checkbox" name="speed_bonus" checked> <span>Bật điểm tốc độ (tối đa +20%, tự tắt nếu bấm bừa &lt; 1,5 giây)</span></label>
    `,
    ok: async f => {
      const r = await api('arenaClassCreate', {
        title: f.title, zone: f.zone, theory_ratio: +f.theory_ratio || 60,
        subject_id: f.subject_id || null, grade: f.grade ? +f.grade : null,
        team_mode: f.team_mode, speed_bonus: !!f.speed_bonus, is_trial: isTrial,
      });
      C.matchId = r.id;
      C.state = null;
      if (isTrial) await api('arenaClassJoin', { code: r.code }).catch(() => null);
      toast(`Đã mở phòng ${r.code} (${r.qcount} câu)`);
      startClassPoll(m, soundBtn);
    },
  });
}

export function openAddTheoryModal(onSaved) {
  const dlg = modal({
    title: 'Soạn câu hỏi Đấu trường (Trò a, b, c, d)',
    okText: 'Lưu câu hỏi',
    body: html`
      <div class="fg">
        <label class="f"><span>Trò chơi</span>
          <select name="game_type" id="thGameSel">
            <option value="quick">a. Trả lời nhanh (4 lựa chọn)</option>
            <option value="tf_reason">b. Đúng hay sai + chọn lý do sai</option>
            <option value="match">c. Ghép đôi thuật ngữ – định nghĩa</option>
            <option value="fill">d. Điền từ còn thiếu</option>
          </select>
        </label>
        <label class="f"><span>Khu</span>
          <select name="zone">
            <option value="theory">Lý thuyết</option>
            <option value="practice">Thực hành</option>
          </select>
        </label>
      </div>
      <div class="fg">
        <label class="f"><span>Môn học</span>
          <select name="subject_id"><option value="">Chung</option>${C.subjects.map(s => html`<option value="${s.id}">${s.name}</option>`)}</select>
        </label>
        <label class="f"><span>Khối</span>
          <select name="grade">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<option value="${g}">Khối ${g}</option>`)}</select>
        </label>
        <label class="f"><span>Mức độ</span>
          <select name="level"><option value="nb">Nhận biết</option><option value="th">Thông hiểu</option><option value="vd">Vận dụng</option></select>
        </label>
      </div>
      <label class="f"><span>Bài học / Chủ đề</span><input name="lesson" placeholder="VD: Bài 1. Mệnh đề"></label>
      <label class="f"><span>Nội dung câu hỏi (hỗ trợ $LaTeX$, bảng, khối mã)</span><textarea name="prompt" rows="3" required placeholder="VD: Công thức tính nồng độ mol là gì?"></textarea></label>
      <div id="thGameFields"></div>
      <label class="f"><span>Lời giải ngắn (hiện sau khi hết giờ)</span><input name="explain" placeholder="Giải thích ngắn gọn để hiện ở bước Nhìn lại"></label>
    `,
    ok: async f => {
      let payload = {}, answer = {};
      if (f.game_type === 'quick') {
        payload = { options: [f.o0, f.o1, f.o2, f.o3].map(s => String(s || '').trim()) };
        if (payload.options.some(x => !x)) throw new Error('Nhập đủ 4 lựa chọn A, B, C, D.');
        answer = { answer: +f.ans_quick || 0 };
      } else if (f.game_type === 'tf_reason') {
        const tf = f.ans_tf === 'true';
        const reasons = [f.r0, f.r1, f.r2].map(s => String(s || '').trim()).filter(Boolean);
        payload = { reasons };
        answer = { tf, reason: +f.ans_reason || 0 };
      } else if (f.game_type === 'match') {
        const lines = String(f.pairs || '').split('\n').map(l => l.trim()).filter(Boolean);
        const left = [], right = [];
        for (const l of lines) {
          const [a, b] = l.split('|').map(x => (x || '').trim());
          if (a && b) { left.push(a); right.push(b); }
        }
        if (left.length < 2) throw new Error('Nhập ít nhất 2 cặp theo dạng: Thuật ngữ | Định nghĩa');
        payload = { left, right };
        answer = { pairs: left.map((_, i) => i) };
      } else if (f.game_type === 'fill') {
        const accepted = String(f.accepted || '').split('|').map(x => x.trim()).filter(Boolean);
        if (!accepted.length) throw new Error('Nhập ít nhất 1 đáp án chấp nhận.');
        payload = { hint: String(f.hint || '').trim() };
        answer = { accepted };
      }
      await api('arenaTheorySave', {
        game_type: f.game_type, zone: f.zone, subject_id: f.subject_id || null,
        grade: +f.grade || 10, level: f.level, lesson: f.lesson, prompt: f.prompt,
        payload, answer, explain: f.explain,
      });
      toast('Đã lưu câu hỏi vào Kho Đấu trường');
      await onSaved();
    },
  });
  const box = $('#thGameFields', dlg), sel = $('#thGameSel', dlg);
  const drawFields = () => {
    const gt = sel.value;
    if (gt === 'quick') {
      put(box, html`
        <div class="fg">
          <label class="f"><span>Đáp án A</span><input name="o0" required></label>
          <label class="f"><span>Đáp án B</span><input name="o1" required></label>
          <label class="f"><span>Đáp án C</span><input name="o2" required></label>
          <label class="f"><span>Đáp án D</span><input name="o3" required></label>
        </div>
        <label class="f"><span>Đáp án đúng</span><select name="ans_quick"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>`);
    } else if (gt === 'tf_reason') {
      put(box, html`
        <label class="f"><span>Phát biểu trên là:</span><select name="ans_tf"><option value="false">Sai (cần chọn lý do sai)</option><option value="true">Đúng</option></select></label>
        <label class="f"><span>Lý do 1 (nếu Sai)</span><input name="r0" placeholder="VD: Sai đơn vị đo"></label>
        <label class="f"><span>Lý do 2</span><input name="r1" placeholder="VD: Sai điều kiện áp dụng"></label>
        <label class="f"><span>Lý do 3</span><input name="r2" placeholder="VD: Nhầm lẫn hai khái niệm"></label>
        <label class="f"><span>Lý do đúng nhất</span><select name="ans_reason"><option value="0">Lý do 1</option><option value="1">Lý do 2</option><option value="2">Lý do 3</option></select></label>`);
    } else if (gt === 'match') {
      put(box, html`
        <label class="f"><span>Các cặp ghép đôi (mỗi dòng 1 cặp, ngăn bằng dấu |)</span>
          <textarea name="pairs" rows="4" placeholder="Axit | Làm quỳ tím hóa đỏ&#10;Bazơ | Làm quỳ tím hóa xanh&#10;Muối | Gồm kim loại và gốc axit"></textarea>
        </label>`);
    } else if (gt === 'fill') {
      put(box, html`
        <label class="f"><span>Các đáp án đúng (ngăn cách bằng dấu |)</span><input name="accepted" placeholder="VD: nguyên tử | atom" required></label>
        <label class="f"><span>Gợi ý nhỏ (tùy chọn)</span><input name="hint" placeholder="VD: 2 từ tiếng Việt"></label>`);
    }
  };
  sel.onchange = drawFields;
  drawFields();
}

export function openImportExamModal(onImported) {
  if (!C.exams.length) { toast('Chưa có đề nào trong "Đề của tôi".', true); return; }
  modal({
    title: 'Nhập câu hỏi từ "Đề của tôi" vào Đấu trường',
    okText: 'Nhập câu hỏi',
    body: html`
      <p class="mut sm">Hệ thống tự động gợi ý nhãn Lý thuyết / Thực hành và <b>chặn đề thuộc kỳ thi đang mở hoặc sắp mở</b>.</p>
      <label class="f"><span>Chọn đề</span>
        <select name="exam_id">${C.exams.map(e => html`<option value="${e.id}">${e.title}</option>`)}</select>
      </label>
      <label class="f"><span>Gắn nhãn Bài học (tùy chọn)</span><input name="lesson" placeholder="VD: Chương 1"></label>
    `,
    ok: async f => {
      const r = await api('arenaTheoryImportExam', { exam_id: f.exam_id, lesson: f.lesson });
      toast(`Đã nhập ${r.imported} câu (${r.suggested_theory} Lý thuyết, ${r.suggested_practice} Thực hành)`);
      await onImported();
    },
  });
}

/* =========================================================================
 * 5. HANDLERS GẮN VÀO ARENA.JS
 * ========================================================================= */
export function buildClassHandlers(m, redrawLobby, soundBtn) {
  return {
    cmRefresh: async () => { await loadClassData(); redrawLobby(); },
    cmOpenCreate: () => openCreateMatchModal(m, soundBtn, false),
    cmStartTrial: () => openCreateMatchModal(m, soundBtn, true),
    cmJoinByCode: async () => {
      const codeVal = String($('#cmJoinCode')?.value || '').trim().toUpperCase();
      if (!codeVal) { toast('Nhập mã phòng 6 ký tự.', true); return; }
      const r = await api('arenaClassJoin', { code: codeVal });
      C.matchId = r.match_id; C.state = null;
      toast(`Đã vào phòng · Đội ${r.team_name}`);
      startClassPoll(m, soundBtn);
    },
    cmOpenMatch: async el => {
      const id = el.dataset.id, codeVal = el.dataset.code;
      if (!isTeacher()) await api('arenaClassJoin', { code: codeVal });
      C.matchId = id; C.state = null;
      startClassPoll(m, soundBtn);
    },
    cmCtrl: async el => {
      const act = el.dataset.act;
      await api('arenaClassControl', { match_id: C.matchId, act });
      C.state = await api('arenaClassState', { match_id: C.matchId });
      drawClassMatch(m, soundBtn);
    },
    cmExtraSec: async el => {
      await api('arenaClassControl', { match_id: C.matchId, act: 'extra_sec', user_id: el.dataset.uid, extra_sec: +el.dataset.sec });
      C.state = await api('arenaClassState', { match_id: C.matchId });
      drawClassMatch(m, soundBtn);
      toast('Đã cập nhật thời gian hỗ trợ riêng (chỉ giáo viên thấy).');
    },
    cmToggleProj: () => {
      C.projector = !C.projector;
      drawClassMatch(m, soundBtn);
    },
    cmRevStep: el => {
      const rev = C.state?.review_top3 || [];
      C.reviewIdx = Math.max(0, Math.min(rev.length - 1, C.reviewIdx + (+el.dataset.d)));
      drawClassMatch(m, soundBtn);
    },
    cmBet: el => { C.chosenPts = +el.dataset.pt; drawClassMatch(m, soundBtn); },
    cmQuick: el => { if (C.submitted) return; C.sel = +el.dataset.i; drawClassMatch(m, soundBtn); },
    cmTf: el => {
      if (C.submitted) return;
      const cur = (C.sel && typeof C.sel === 'object') ? { ...C.sel } : { tf: null, reason: null };
      cur.tf = el.dataset.v === 'true';
      if (cur.tf) cur.reason = null;
      C.sel = cur; drawClassMatch(m, soundBtn);
    },
    cmReason: el => {
      if (C.submitted) return;
      const cur = (C.sel && typeof C.sel === 'object') ? { ...C.sel } : { tf: false, reason: null };
      cur.tf = false; cur.reason = +el.dataset.i;
      C.sel = cur; drawClassMatch(m, soundBtn);
    },
    cmMatchL: el => { if (C.submitted) return; C.matchLeft = +el.dataset.i; drawClassMatch(m, soundBtn); },
    cmMatchR: el => {
      if (C.submitted || C.matchLeft === null) return;
      const leftLen = (C.state?.question?.payload?.left || []).length;
      const arr = Array.isArray(C.sel) ? [...C.sel] : Array(leftLen).fill(-1);
      arr[C.matchLeft] = +el.dataset.j;
      C.sel = arr; C.matchLeft = null;
      drawClassMatch(m, soundBtn);
    },
    cmFill: el => { C.sel = el.value; },
    cmSubmit: async () => {
      const q = C.state?.question;
      if (!q || C.submitted) return;
      if (q.game_type === 'quick' && !Number.isInteger(C.sel)) { toast('Chọn một đáp án trước khi gửi.', true); return; }
      if (q.game_type === 'tf_reason' && (typeof C.sel?.tf !== 'boolean' || (C.sel.tf === false && (q.payload?.reasons?.length > 0) && !Number.isInteger(C.sel.reason)))) {
        toast('Chọn Đúng/Sai và lý do sai trước khi gửi.', true); return;
      }
      if (q.game_type === 'match' && (!Array.isArray(C.sel) || C.sel.some(x => x < 0))) { toast('Ghép đủ các cặp trước khi gửi.', true); return; }
      if (q.game_type === 'fill' && !String(C.sel || '').trim()) { toast('Nhập đáp án trước khi gửi.', true); return; }
      C.submitted = true;
      const r = await api('arenaClassAnswer', { match_id: C.matchId, value: C.sel, chosen_pts: C.chosenPts });
      C.slowWarn = !!r.slowDownWarn;
      C.state = await api('arenaClassState', { match_id: C.matchId });
      drawClassMatch(m, soundBtn);
    },
    cmBack: async () => {
      stopClassTimers();
      C.matchId = null; C.state = null; C.projector = false;
      await loadClassData();
      redrawLobby();
    },
    thFilter: async el => {
      C.f[el.dataset.k] = el.value;
      await loadTheoryItems();
      redrawLobby();
    },
    thAdd: () => openAddTheoryModal(async () => { await loadTheoryItems(); redrawLobby(); }),
    thImport: () => openImportExamModal(async () => { await loadTheoryItems(); redrawLobby(); }),
    thDel: el => confirm('Xóa câu hỏi', 'Xóa câu hỏi này khỏi Kho Đấu trường?', 'Xóa', async () => {
      await api('arenaTheoryDelete', { id: el.dataset.id });
      await loadTheoryItems();
      redrawLobby();
    }, true),
  };
}
