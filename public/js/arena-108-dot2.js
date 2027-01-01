// Giao diện 9 bộ máy Đợt 2 (9, 10, 11, 12, 13, 16, 17, 21, 23) cho Đấu trường 108 trò.
// Mọi trò đều hỗ trợ chạm 2 lần (360px) và bàn phím; bản đồ Việt Nam có đủ Hoàng Sa & Trường Sa.
import { html, raw, rich, esc } from './core.js';

const AL = 'ABCD';

function diagramSvg(kind) {
  if (kind === 'plant_cell') {
    return `<svg viewBox="0 0 360 220" class="d2-svg" aria-hidden="true">
      <rect x="26" y="18" width="308" height="184" rx="22" fill="#DCFCE7" stroke="#15803D" stroke-width="6"/>
      <rect x="38" y="30" width="284" height="160" rx="16" fill="#F0FDF4" stroke="#22C55E" stroke-width="2" stroke-dasharray="6 4"/>
      <circle cx="180" cy="105" r="34" fill="#DDD6FE" stroke="#6D28D9" stroke-width="3"/>
      <circle cx="180" cy="105" r="10" fill="#6D28D9"/>
      <ellipse cx="102" cy="136" rx="24" ry="13" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>
      <ellipse cx="258" cy="142" rx="22" ry="12" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 360 220" class="d2-svg" aria-hidden="true">
    <rect x="30" y="128" width="300" height="14" rx="4" fill="#92400E"/>
    <rect x="125" y="88" width="110" height="40" rx="6" fill="#DBEAFE" stroke="#1D4E89" stroke-width="3"/>
    <text x="180" y="113" text-anchor="middle" font-size="14" font-weight="700" fill="#1D4E89">Quyển sách</text>
    <line x1="180" y1="88" x2="180" y2="32" stroke="#16A34A" stroke-width="4"/>
    <polygon points="180,22 172,36 188,36" fill="#16A34A"/>
    <line x1="180" y1="128" x2="180" y2="184" stroke="#DC2626" stroke-width="4"/>
    <polygon points="180,194 172,180 188,180" fill="#DC2626"/>
  </svg>`;
}

function vietnamMapSvg() {
  return `<svg viewBox="0 0 360 320" class="d2-svg" aria-label="Bản đồ Việt Nam có đủ Hoàng Sa và Trường Sa">
    <rect width="360" height="320" rx="12" fill="#E0F2FE"/>
    <!-- Đất liền Việt Nam (lược đồ hành chính trực quan) -->
    <path d="M115,24 L160,30 L175,58 L152,85 L156,120 L178,155 L196,195 L186,238 L155,275 L128,288 L120,262 L138,236 L152,202 L145,165 L126,125 L112,86 L98,54 Z" fill="#86EFAC" stroke="#15803D" stroke-width="2.5"/>
    <!-- Quần đảo Hoàng Sa -->
    <g fill="#FDE047" stroke="#B45309" stroke-width="1.5">
      <circle cx="250" cy="142" r="5"/><circle cx="262" cy="148" r="4"/><circle cx="254" cy="156" r="3.5"/>
    </g>
    <text x="256" y="174" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A">Quần đảo Hoàng Sa</text>
    <!-- Quần đảo Trường Sa -->
    <g fill="#FDE047" stroke="#B45309" stroke-width="1.5">
      <circle cx="275" cy="236" r="5"/><circle cx="288" cy="245" r="4"/><circle cx="272" cy="252" r="4"/><circle cx="284" cy="258" r="3.5"/>
    </g>
    <text x="278" y="276" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A">Quần đảo Trường Sa</text>
    <text x="12" y="308" font-size="10" fill="#334155">Biển Đông · Bản đồ hành chính VN (Cập nhật 2027)</text>
  </svg>`;
}

const VN_SPOTS = [
  { x: 40, y: 20, name: 'Vùng 1 (Miền Bắc)' },
  { x: 71, y: 46, name: 'Vùng 2 (Quần đảo Hoàng Sa)' },
  { x: 77, y: 76, name: 'Vùng 3 (Quần đảo Trường Sa)' },
  { x: 44, y: 78, name: 'Vùng 4 (Miền Nam)' },
];

function barChartSvg(nhan = [], giaTri = [], donVi = '') {
  const max = Math.max(1, ...giaTri.map(Number));
  const bw = Math.floor(280 / Math.max(1, nhan.length));
  return `<svg viewBox="0 0 360 190" class="d2-svg" aria-hidden="true">
    <line x1="40" y1="150" x2="340" y2="150" stroke="#64748B" stroke-width="2"/>
    <line x1="40" y1="20" x2="40" y2="150" stroke="#64748B" stroke-width="2"/>
    ${nhan.map((lb, i) => {
      const v = Number(giaTri[i]) || 0;
      const h = Math.round((v / max) * 110);
      const x = 52 + i * bw;
      return `<rect x="${x}" y="${150 - h}" width="${Math.max(24, bw - 16)}" height="${h}" rx="4" fill="#1D4E89"/>
        <text x="${x + Math.max(24, bw - 16) / 2}" y="${144 - h}" text-anchor="middle" font-size="11" font-weight="700" fill="#EA580C">${v}${donVi ? ' ' + donVi : ''}</text>
        <text x="${x + Math.max(24, bw - 16) / 2}" y="168" text-anchor="middle" font-size="11" fill="#334155">${esc(lb)}</text>`;
    }).join('')}
  </svg>`;
}

export function renderDot2Engine(eid, q, rev, canPlay, dis, A) {
  // 9. Tìm chỗ sai & chọn cách sửa
  if (eid === 9) {
    const cur = (A.val && typeof A.val === 'object') ? A.val : { pos: null, fix: null };
    return html`
      <p class="mut sm">Bước 1: Chạm vào đoạn bị sai. Bước 2: Chọn cách sửa đúng:</p>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        ${(q.doan || []).map((seg, i) => html`<button type="button" class="btn ${cur.pos === i ? 'pri' : ''}" data-a="d2Pos" data-i="${i}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="mono">${seg}</span></button>`)}
      </div>
      ${cur.pos !== null ? html`
        <div class="mt">
          <p class="lab">Chọn cách sửa cho đoạn đã chọn:</p>
          <div class="arena-opts-grid">
            ${(q.suaChon || []).map((s, j) => html`<button type="button" class="an arena-big-btn ${cur.fix === j ? 'sel' : ''}" data-a="d2Fix" data-j="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${AL[j]}</span><span class="mono">${s}</span></button>`)}
          </div>
        </div>
      ` : ''}`;
  }

  // 10. Gắn nhãn lên hình
  if (eid === 10) {
    const pts = q.diem || [], labels = q.nhan || [];
    if (!Array.isArray(A.val)) A.val = pts.map(() => -1);
    return html`
      <p class="mut sm">Chạm 1 nhãn bên dưới rồi chạm vào điểm số trên hình:</p>
      <div class="row mt" style="gap:6px;flex-wrap:wrap">
        ${labels.map((lb, li) => html`<button type="button" class="btn min ${A.selLeft === li ? 'pri' : ''}" data-a="d2Lbl" data-i="${li}" ${(!canPlay || dis) ? 'disabled' : ''}>🏷️ ${lb}</button>`)}
      </div>
      <div class="d2-stage mt">
        ${raw(diagramSvg(q.hinh))}
        ${pts.map((pt, pi) => html`<button type="button" class="d2-pin ${A.val[pi] >= 0 ? 'done' : ''}" style="left:${pt.x}%;top:${pt.y}%" data-a="d2Pin" data-p="${pi}" ${(!canPlay || dis) ? 'disabled' : ''}>${A.val[pi] >= 0 ? labels[A.val[pi]] : `Điểm ${pi + 1}`}</button>`)}
      </div>`;
  }

  // 11. Trục số / Trục thời gian / Thang pH
  if (eid === 11) {
    const min = q.min ?? 0, max = q.max ?? 100, step = q.step ?? 1;
    const cur = Number.isFinite(Number(A.val)) ? Number(A.val) : Math.round((min + max) / 2);
    if (A.val === null) A.val = cur;
    return html`
      <div class="card mt" style="text-align:center">
        <div style="font-size:1.8rem;font-weight:800;color:#1D4E89" id="d2AxisVal">${cur}${q.donVi ? ' ' + q.donVi : ''}</div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${cur}" data-input="d2Axis" ${(!canPlay || dis) ? 'disabled' : ''} style="width:100%;margin:12px 0">
        <div class="row sp mut sm"><span>${min}</span><span>${Math.round((min + max) / 2)}</span><span>${max}</span></div>
      </div>`;
  }

  // 12. Bản đồ Việt Nam (đủ Hoàng Sa & Trường Sa)
  if (eid === 12) {
    const labels = q.nhan || [];
    if (!Array.isArray(A.val)) A.val = VN_SPOTS.map(() => -1);
    return html`
      <p class="mut sm">Bản đồ hành chính Việt Nam (Cập nhật ${q.ngayCapNhat || '2027'} — GV Địa lí duyệt trước khi dùng). Chạm tên địa danh rồi chạm vị trí trên bản đồ:</p>
      <div class="row mt" style="gap:6px;flex-wrap:wrap">
        ${labels.map((lb, li) => html`<button type="button" class="btn min ${A.selLeft === li ? 'pri' : ''}" data-a="d2Lbl" data-i="${li}" ${(!canPlay || dis) ? 'disabled' : ''}>📍 ${lb}</button>`)}
      </div>
      <div class="d2-stage d2-map-stage mt">
        ${raw(vietnamMapSvg())}
        ${VN_SPOTS.map((sp, pi) => html`<button type="button" class="d2-pin ${A.val[pi] >= 0 ? 'done' : ''}" style="left:${sp.x}%;top:${sp.y}%" data-a="d2Pin" data-p="${pi}" ${(!canPlay || dis) ? 'disabled' : ''}>${A.val[pi] >= 0 ? labels[A.val[pi]] : `Vị trí ${pi + 1}`}</button>`)}
      </div>`;
  }

  // 13. Dựng câu / Công thức / Lệnh SQL
  if (eid === 13) {
    if (!Array.isArray(A.val)) A.val = [];
    const pool = q.manhXao || [];
    return html`
      <div class="card mt" style="min-height:54px;background:var(--soft)">
        <div class="mut sm">Kết quả đang ghép:</div>
        <div class="mono" style="font-size:1.1rem;font-weight:700;margin-top:4px">${A.val.length ? A.val.join(' ') : '(Chạm các mảnh bên dưới theo đúng thứ tự)'}</div>
      </div>
      <div class="row mt" style="gap:8px;flex-wrap:wrap">
        ${pool.map((tok, i) => html`<button type="button" class="btn" data-a="d2Tok" data-t="${tok}" ${(!canPlay || dis) ? 'disabled' : ''}>${tok}</button>`)}
        ${canPlay && !dis && A.val.length ? html`<button type="button" class="btn min bad" data-a="d2TokClr">Xóa làm lại</button>` : ''}
      </div>`;
  }

  // 16. Mê cung
  if (eid === 16) {
    const steps = q.buoc || [];
    if (!Array.isArray(A.val)) A.val = steps.map(() => -1);
    return html`
      <div class="cm-list mt">
        ${steps.map((st, si) => html`
          <div class="card">
            <b>🧭 ${st.hoi}</b>
            <div class="row mt" style="gap:8px;flex-wrap:wrap">
              ${(st.nhanh || []).map((br, bi) => html`<button type="button" class="btn min ${A.val[si] === bi ? 'pri' : ''}" data-a="d2Maze" data-s="${si}" data-b="${bi}" ${(!canPlay || dis) ? 'disabled' : ''}>${AL[bi]}. ${br}</button>`)}
            </div>
          </div>
        `)}
      </div>`;
  }

  // 17. Thoát phòng (3–6 mật mã nối nhau)
  if (eid === 17) {
    const locks = q.khoa || [];
    if (!Array.isArray(A.val)) A.val = locks.map(() => '');
    return html`
      <div class="cm-list mt">
        ${locks.map((lk, li) => html`
          <label class="f card">
            <span>🔐 <b>${lk.goiY}</b></span>
            <input data-input="d2Lock" data-i="${li}" value="${A.val[li] || ''}" ${(!canPlay || dis) ? 'disabled' : ''} placeholder="Nhập mật mã khóa ${li + 1}...">
          </label>
        `)}
      </div>`;
  }

  // 21. Đọc bảng & Biểu đồ
  if (eid === 21) {
    return html`
      <div class="d2-stage mt">${raw(barChartSvg(q.nhan, q.giaTri, q.donVi))}</div>
      <div class="arena-opts-grid mt">
        ${(q.luaChon || []).map((o, j) => html`<button type="button" class="an arena-big-btn ${A.val === j ? 'sel' : ''}" data-a="a108Opt" data-i="${j}" ${(!canPlay || dis) ? 'disabled' : ''}><span class="L">${AL[j]}</span><span>${rich(o)}</span></button>`)}
      </div>`;
  }

  // 23. Tình huống nhập vai
  if (eid === 23) {
    const opts = q.luaChon || [];
    const revOpts = rev?.luaChon || [];
    return html`
      <div class="cm-list mt">
        ${opts.map((o, j) => {
          const rOpt = revOpts[j];
          const cls = rev ? (rOpt?.ok ? 'good' : A.val === j ? 'wrong' : '') : (A.val === j ? 'sel' : '');
          return html`<button type="button" class="an arena-big-btn ${cls}" data-a="a108Opt" data-i="${j}" ${(!canPlay || dis) ? 'disabled' : ''}>
            <span class="L">${AL[j]}</span>
            <div class="grow">
              <div>${rich(o.text)}</div>
              ${rev && rOpt?.hauQua ? html`<div class="sm mut mt">👉 ${rOpt.hauQua}</div>` : ''}
            </div>
          </button>`;
        })}
      </div>`;
  }
  return '';
}

export function buildDot2Handlers(A, redrawMatch) {
  return {
    d2Pos: el => { A.val = { pos: +el.dataset.i, fix: null }; redrawMatch(); },
    d2Fix: el => { A.val = { ...(A.val || {}), fix: +el.dataset.j }; redrawMatch(); },
    d2Lbl: el => { A.selLeft = +el.dataset.i; redrawMatch(); },
    d2Pin: el => {
      if (A.selLeft === null || !Array.isArray(A.val)) return;
      A.val[+el.dataset.p] = A.selLeft; A.selLeft = null; redrawMatch();
    },
    d2Axis: el => {
      A.val = Number(el.value);
      const out = document.querySelector('#d2AxisVal');
      if (out) out.textContent = el.value + (A.state?.question?.donVi ? ' ' + A.state.question.donVi : '');
    },
    d2Tok: el => { if (!Array.isArray(A.val)) A.val = []; A.val = [...A.val, el.dataset.t]; redrawMatch(); },
    d2TokClr: () => { A.val = []; redrawMatch(); },
    d2Maze: el => { if (Array.isArray(A.val)) { A.val[+el.dataset.s] = +el.dataset.b; redrawMatch(); } },
    d2Lock: el => { if (Array.isArray(A.val)) A.val[+el.dataset.i] = el.value; },
  };
}
