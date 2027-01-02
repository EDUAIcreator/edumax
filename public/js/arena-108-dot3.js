// Giao diện 5 bộ máy Đợt 3 cuối cùng (18, 19, 20, 22, 24) — hoàn thiện trọn 24/24 bộ máy (108/108 trò).
// - Bộ máy 18: luôn ghi rõ công thức & điều kiện bỏ qua.
// - Bộ máy 20: mô phỏng Robot thuần toán học trên trình duyệt (không eval, không gọi mạng, tối đa 50 bước).
// - Bộ máy 22: đọc mẫu qua Web Speech API, mặc định không lưu ghi âm, không chấm giọng vùng miền.
import { html, raw, rich, toast } from './core.js';

const AL = 'ABCD';

function simRobotPos(q, cmds = []) {
  const dirs = ['N', 'E', 'S', 'W'];
  const dx = { N: 0, E: 1, S: 0, W: -1 }, dy = { N: -1, E: 0, S: 1, W: 0 };
  const n = Number(q.luoi) || 4;
  let x = q.start?.[0] ?? 0, y = q.start?.[1] ?? 0, di = Math.max(0, dirs.indexOf(q.start?.[2] || 'E'));
  const path = [[x, y]];
  for (const c of cmds.slice(0, 50)) {
    if (c === 'Tiến') { x = Math.max(0, Math.min(n - 1, x + dx[dirs[di]])); y = Math.max(0, Math.min(n - 1, y + dy[dirs[di]])); path.push([x, y]); }
    else if (c === 'Rẽ phải') di = (di + 1) % 4;
    else if (c === 'Rẽ trái') di = (di + 3) % 4;
  }
  return { x, y, dir: dirs[di], path, n };
}

function robotGridSvg(q, cmds = []) {
  const st = simRobotPos(q, cmds);
  const sz = 64, total = st.n * sz;
  const cells = [];
  for (let r = 0; r < st.n; r++) {
    for (let c = 0; c < st.n; c++) {
      const isGoal = c === q.dich?.[0] && r === q.dich?.[1];
      const isBot = c === st.x && r === st.y;
      cells.push(`<rect x="${c * sz + 2}" y="${r * sz + 2}" width="${sz - 4}" height="${sz - 4}" rx="8" fill="${isGoal ? '#DCFCE7' : '#F8FAFC'}" stroke="#CBD5E1" stroke-width="2"/>`);
      if (isGoal) cells.push(`<text x="${c * sz + sz / 2}" y="${r * sz + sz / 2 + 8}" text-anchor="middle" font-size="24">🏁</text>`);
      if (isBot) cells.push(`<text x="${c * sz + sz / 2}" y="${r * sz + sz / 2 + 8}" text-anchor="middle" font-size="24">🤖</text>`);
    }
  }
  const pts = st.path.map(([px, py]) => `${px * sz + sz / 2},${py * sz + sz / 2}`).join(' ');
  return `<svg viewBox="0 0 ${total} ${total}" style="max-width:280px;width:100%;display:block;margin:0 auto" aria-label="Lưới Robot tìm đường">
    ${cells.join('')}
    <polyline points="${pts}" fill="none" stroke="#1D4E89" stroke-width="4" stroke-dasharray="6 4" stroke-linecap="round"/>
  </svg>`;
}

export function renderDot3Engine(eid, q, rev, canPlay, dis, A) {
  // 18. Mô phỏng thanh trượt (ghi rõ công thức + điều kiện bỏ qua)
  if (eid === 18) {
    const min = q.min ?? 0, max = q.max ?? 100, step = q.step ?? 1;
    const rawNum = (A.val !== null && A.val !== undefined && A.val !== '') ? Number(A.val) : NaN;
    const cur = Number.isFinite(rawNum) ? Math.max(min, Math.min(max, rawNum)) : Math.round((min + max) / 2);
    if (A.val === null || A.val === undefined || A.val === '') A.val = cur;
    return html`
      <div class="note mt">
        <div>📐 <b>Công thức:</b> <span class="mono">${q.congThuc || '—'}</span></div>
        <div class="sm mut">ℹ️ <b>Giả thiết mô hình:</b> ${q.boQua || 'Mô hình lí tưởng'}</div>
      </div>
      <div class="card mt" style="text-align:center">
        <div style="font-size:2rem;font-weight:800;color:#EA580C" id="d3SimVal">${cur}${q.donVi || ''}</div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${cur}" data-input="d3Sim" ${(!canPlay || dis) ? 'disabled' : ''} style="width:100%;margin:12px 0">
        <div class="row sp mut sm"><span>${min}${q.donVi || ''}</span><span>${max}${q.donVi || ''}</span></div>
      </div>`;
  }

  // 19. Lắp ráp (chạm bộ phận -> chạm vị trí nối)
  if (eid === 19) {
    const parts = q.boPhan || [], slots = q.viTri || [];
    if (!Array.isArray(A.val)) A.val = slots.map(() => -1);
    return html`
      <p class="mut sm">Chạm 1 bộ phận bên trên, rồi chạm vào vị trí lắp ráp đúng bên dưới:</p>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        ${parts.map((p, pi) => html`<button type="button" class="btn min ${A.selLeft === pi ? 'pri' : ''}" data-a="d3Part" data-i="${pi}" ${(!canPlay || dis) ? 'disabled' : ''}>🔧 ${p}</button>`)}
      </div>
      <div class="arena-opts-grid mt">
        ${slots.map((sl, si) => html`<button type="button" class="an arena-big-btn ${A.val[si] >= 0 ? 'good' : ''}" data-a="d3Slot" data-s="${si}" ${(!canPlay || dis) ? 'disabled' : ''}>
          <span class="L">${si + 1}</span>
          <div class="grow"><b>${sl}</b><div class="sm mut">${A.val[si] >= 0 ? 'Đã lắp: ' + parts[A.val[si]] : '(Trống)'}</div></div>
        </button>`)}
      </div>`;
  }

  // 20. Lập trình Robot (mô phỏng an toàn trên trình duyệt)
  if (eid === 20) {
    if (!Array.isArray(A.val)) A.val = [];
    const blocks = q.khoi || ['Tiến', 'Rẽ phải', 'Rẽ trái'];
    return html`
      <div class="mt">${raw(robotGridSvg(q, A.val))}</div>
      <div class="card mt" style="background:var(--soft)">
        <div class="mut sm">Chuỗi lệnh hiện tại (${A.val.length} bước, tối đa 50):</div>
        <div class="mono" style="font-weight:700;margin-top:4px">${A.val.length ? A.val.join(' → ') : '(Chưa có lệnh — bấm các khối bên dưới)'}</div>
      </div>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        ${blocks.map(b => html`<button type="button" class="btn pri min" data-a="d3Cmd" data-c="${b}" ${(!canPlay || dis) ? 'disabled' : ''}>+ ${b}</button>`)}
        ${canPlay && !dis && A.val.length ? html`<button type="button" class="btn min bad" data-a="d3CmdClr">Xóa lệnh</button>` : ''}
      </div>`;
  }

  // 22. Nghe và nói (Web Speech API, mặc định không lưu ghi âm, không chấm giọng vùng miền)
  if (eid === 22) {
    return html`
      <div class="card mt" style="background:var(--soft)">
        <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
          <button type="button" class="btn pri" data-a="d3Speak" data-txt="${q.vanBanDoc || ''}" data-lang="${q.lang || 'en-US'}">🔊 Nghe đọc mẫu</button>
          <span class="mut sm">${q.cheDo === 'noi' ? 'Đọc to theo mẫu — không lưu ghi âm, không chấm giọng vùng miền.' : 'Bấm nghe rồi chọn đáp án đúng.'}</span>
        </div>
      </div>
      <div class="arena-opts-grid mt">
        ${(q.luaChon || []).map((o, j) => html`<button type="button" class="an arena-big-btn ${A.val === j ? 'sel' : ''}" data-a="a108Opt" data-i="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${AL[j]}</span><span>${rich(o)}</span></button>`)}
      </div>`;
  }

  // 24. Nhiệm vụ nhóm (tiêu chí chấm rõ ràng)
  if (eid === 24) {
    const val = typeof A.val === 'string' ? A.val : '';
    return html`
      <div class="card mt" style="background:var(--soft)">
        <b>Tiêu chí giáo viên chấm sản phẩm:</b>
        <ul style="margin:6px 0 0;padding-left:20px">${(q.tieuChi || []).map(tc => html`<li class="sm">${tc}</li>`)}</ul>
      </div>
      <label class="f mt">
        <span>Bài trình bày / Kế hoạch của nhóm (tối thiểu 15 ký tự)</span>
        <textarea id="d3GroupTxt" rows="4" data-input="d3Group" ${(!canPlay || dis) ? 'disabled' : ''} placeholder="Ghi mục tiêu, phân công thành viên và kết quả dự kiến...">${val}</textarea>
      </label>`;
  }
  return '';
}

export function buildDot3Handlers(A, redrawMatch) {
  return {
    d3Sim: el => {
      A.val = Number(el.value);
      const out = document.querySelector('#d3SimVal');
      if (out) out.textContent = el.value + (A.state?.question?.donVi || '');
    },
    d3Part: el => { A.selLeft = +el.dataset.i; redrawMatch(); },
    d3Slot: el => {
      if (A.selLeft === null || !Array.isArray(A.val)) return;
      A.val[+el.dataset.s] = A.selLeft; A.selLeft = null; redrawMatch();
    },
    d3Cmd: el => { if (!Array.isArray(A.val)) A.val = []; if (A.val.length < 50) { A.val = [...A.val, el.dataset.c]; redrawMatch(); } },
    d3CmdClr: () => { A.val = []; redrawMatch(); },
    d3Speak: el => {
      try {
        if (typeof speechSynthesis === 'undefined') { toast('Trình duyệt không hỗ trợ đọc mẫu.', true); return; }
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(el.dataset.txt || '');
        u.lang = el.dataset.lang || 'en-US';
        u.rate = 0.9;
        speechSynthesis.speak(u);
      } catch { toast('Không phát được âm thanh đọc mẫu.', true); }
    },
    d3Group: el => { A.val = el.value; },
  };
}
