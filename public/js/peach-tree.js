// Cây đào hái lì xì Tết — Đợt 2 (public/js/peach-tree.js).
// Hình cây đào tự vẽ bằng SVG thuần (~6 KB, không bản quyền), 24 hoặc 48 phong bao đỏ vàng,
// chọn được bằng chuột, chạm 360px và bàn phím, chế độ máy chiếu 1920px, hái hộ em vắng,
// chơi thử không tính lượt, tải Excel & đồng bộ nguyên tử từ máy chủ.
import { $, api, html, put, raw, st, modal, toast, dt, esc } from './core.js';

const isTc = () => st.me && (st.me.role === 'teacher' || st.me.role === 'admin');
const toLocalInput = ts => ts ? new Date(ts + 7 * 36e5).toISOString().slice(0, 16) : '';
const fromLocalInput = s => s ? Date.parse(s + ':00+07:00') : null;

/* Tọa độ (x%, y%) phân bố đều trên tán cây đào cho 24 và 48 phong bao */
function envelopeCoords(count) {
  const pts = [];
  // 4 tầng tán từ trên xuống dưới (hình vòm cây đào cân đối)
  const rows = count === 48
    ? [
        { y: 16, xs: [34, 42, 50, 58, 66] },
        { y: 27, xs: [20, 27, 34, 41, 48, 55, 62, 69, 76, 83] },
        { y: 40, xs: [12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90] },
        { y: 53, xs: [15, 22, 29, 36, 43, 50, 57, 64, 71, 78, 85] },
        { y: 65, xs: [21, 30, 39, 55, 64, 73, 81, 26] },
      ]
    : [
        { y: 18, xs: [36, 46, 56, 66] },
        { y: 31, xs: [22, 32, 42, 52, 62, 72, 81] },
        { y: 45, xs: [16, 26, 36, 46, 56, 66, 76, 85] },
        { y: 59, xs: [22, 34, 58, 70, 80] },
      ];
  for (const r of rows) {
    for (const x of r.xs) {
      if (pts.length < count) pts.push([x, r.y]);
    }
  }
  return pts;
}

/* Cây đào tự vẽ hoàn toàn bằng SVG (< 6 KB): chậu sứ, thân nâu, cành cong, hoa đào nhiều lớp, lộc xanh */
function peachTreeSvg() {
  const blossoms = [
    [250, 145, 1.1], [350, 95, 1.2], [470, 75, 1.25], [590, 105, 1.1], [690, 165, 1.05],
    [165, 235, 1.15], [305, 195, 1], [435, 160, 1.15], [555, 185, 1.1], [745, 245, 1.1],
    [135, 315, 1], [235, 290, 1.05], [365, 265, 1.1], [625, 275, 1.15], [775, 325, 1],
    [205, 370, 0.95], [685, 365, 1.05], [520, 240, 1], [415, 225, 0.9], [655, 190, 0.95],
  ];
  const leaves = [
    [280, 130, -25], [405, 92, 18], [525, 95, -20], [645, 140, 28], [190, 210, -35],
    [715, 210, 32], [150, 285, -18], [755, 290, 24], [330, 240, -15], [595, 245, 20],
    [265, 345, -28], [655, 345, 26],
  ];
  return `<svg class="pt-svg" viewBox="0 0 900 580" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="ptGlow" cx="50%" cy="38%" r="52%">
        <stop offset="0%" stop-color="#FFF1F2" stop-opacity=".95"/>
        <stop offset="65%" stop-color="#FFE4E6" stop-opacity=".45"/>
        <stop offset="100%" stop-color="#FEF3C7" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="ptTrunk" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#4A2C16"/><stop offset="50%" stop-color="#754624"/><stop offset="100%" stop-color="#3E2411"/>
      </linearGradient>
      <linearGradient id="ptPot" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#1E3A8A"/><stop offset="50%" stop-color="#2563EB"/><stop offset="100%" stop-color="#1D4E89"/>
      </linearGradient>
    </defs>
    <ellipse cx="450" cy="245" rx="410" ry="215" fill="url(#ptGlow)"/>
    <ellipse cx="450" cy="548" rx="145" ry="18" fill="rgba(15,23,42,.14)"/>
    <!-- Thân và cành đào cong -->
    <g fill="none" stroke="url(#ptTrunk)" stroke-linecap="round" stroke-linejoin="round">
      <path d="M446,455 Q430,385 452,320 Q468,265 442,205 Q428,165 462,102" stroke-width="34"/>
      <path d="M444,335 Q355,305 255,325 Q185,338 128,312" stroke-width="18"/>
      <path d="M452,315 Q545,285 645,308 Q720,326 785,308" stroke-width="18"/>
      <path d="M446,258 Q350,210 245,215 Q185,218 145,245" stroke-width="15"/>
      <path d="M450,245 Q555,195 660,212 Q725,222 762,248" stroke-width="15"/>
      <path d="M445,190 Q365,130 275,135 Q230,138 195,165" stroke-width="12"/>
      <path d="M455,180 Q535,115 635,125 Q685,132 715,168" stroke-width="12"/>
      <path d="M454,132 Q415,82 355,88" stroke-width="9"/>
      <path d="M460,126 Q510,75 575,92" stroke-width="9"/>
    </g>
    <!-- Chậu sứ hoa văn -->
    <path d="M352,448 L548,448 L526,536 Q450,552 374,536 Z" fill="url(#ptPot)" stroke="#1E3A8A" stroke-width="3"/>
    <rect x="340" y="436" width="220" height="18" rx="9" fill="#EFF6FF" stroke="#1D4E89" stroke-width="3"/>
    <path d="M376,478 Q412,494 450,478 T524,478" fill="none" stroke="#93C5FD" stroke-width="3" opacity=".85"/>
    <circle cx="450" cy="505" r="14" fill="none" stroke="#FDE047" stroke-width="2.5" opacity=".9"/>
    <circle cx="450" cy="505" r="5" fill="#FDE047"/>
    <!-- Lộc xanh non -->
    <g fill="#22C55E" opacity=".9">
      ${leaves.map(([x, y, a]) => `<ellipse cx="${x}" cy="${y}" rx="12" ry="5" transform="rotate(${a} ${x} ${y})"/>`).join('')}
    </g>
    <!-- Hoa đào nhiều lớp -->
    <g>
      ${blossoms.map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})">
        <circle cx="0" cy="-9" r="7" fill="#F472B6"/><circle cx="8.5" cy="-3" r="7" fill="#F472B6"/>
        <circle cx="5.2" cy="7.2" r="7" fill="#F472B6"/><circle cx="-5.2" cy="7.2" r="7" fill="#F472B6"/>
        <circle cx="-8.5" cy="-3" r="7" fill="#F472B6"/>
        <circle cx="0" cy="0" r="6.5" fill="#FBCFE8"/>
        <circle cx="0" cy="0" r="2.8" fill="#FACC15"/>
      </g>`).join('')}
    </g>
  </svg>`;
}

/* =========================================================================
 * 1. THẺ RÚT GỌN TRÊN TRANG HÔM NAY (MỤC d: CÂY ĐÀO LÌ XÌ ĐANG MỞ)
 * ========================================================================= */
export function renderPeachShowcaseCard(trees) {
  const open = (trees || []).filter(t => t.status !== 'closed');
  if (!open.length) {
    if (!isTc()) return '';
    return html`
    <section class="hn-sec hn-reveal">
      <div class="card pt-banner-card">
        <div class="row sp" style="flex-wrap:wrap;gap:10px;align-items:center">
          <div>
            <h2 class="hn-sec-t" style="margin:0">🌸 Cây đào hái lì xì Xuân 2027</h2>
            <p class="mut sm" style="margin:4px 0 0">Mở cây đào 24 hoặc 48 phong bao cho lớp hái tự do hoặc chiếu máy chiếu hái tại lớp.</p>
          </div>
          <button type="button" class="btn pri" data-a="ptOpenCreate">+ Mở Cây đào lì xì</button>
        </div>
      </div>
    </section>`;
  }
  const t0 = open[0];
  return html`
  <section class="hn-sec hn-reveal" id="hnPeach">
    <div class="card pt-banner-card">
      <div class="row sp" style="flex-wrap:wrap;gap:12px;align-items:center">
        <div>
          <span class="tag ${t0.is_open_now ? 'ok' : 'warn'}">${t0.is_open_now ? '🌸 Đang mở hái lì xì' : 'Tạm dừng / Sắp mở'}</span>
          <h2 style="margin:6px 0 2px" lang="vi">${t0.title}</h2>
          <p class="mut sm" style="margin:0">Còn <b>${t0.remaining}/${t0.total_envelopes}</b> phong bao · Lượt của bạn: <b>${t0.my_picks}/${t0.max_picks}</b></p>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button type="button" class="btn pri" data-a="ptOpenTree" data-id="${t0.id}">🧧 Hái lì xì ngay →</button>
          ${isTc() ? html`<button type="button" class="btn" data-a="ptOpenCreate">+ Tạo cây mới</button>` : ''}
        </div>
      </div>
    </div>
  </section>`;
}

/* =========================================================================
 * 2. GIAO DIỆN TOÀN PHẦN CÂY ĐÀO LÌ XÌ (MODAL / VIEW + MÁY CHIẾU 1920px)
 * ========================================================================= */
export function openPeachTreeModal(treeId, onChanged) {
  let state = null, activeTreeNo = 1, projector = false, trialMode = false, pickForUser = '', pollTimer = null;

  const dlg = modal({
    title: '🌸 Cây đào hái lì xì Tết 2027',
    wide: true,
    foot: false,
    body: html`<div id="ptRoot"><div class="sk"></div></div>`,
  });
  dlg.classList.add('pt-dlg');
  dlg.addEventListener('close', () => { if (pollTimer) clearInterval(pollTimer); onChanged?.(); });

  const root = $('#ptRoot', dlg);

  const load = async () => {
    try {
      state = await api('peachState', { id: treeId });
      draw();
    } catch (e) {
      put(root, html`<p class="note warn">${esc(e.message || 'Không tải được cây đào.')}</p>`);
    }
  };

  const triggerPick = async slot => {
    if (!state) return;
    const doCall = async riddleAnswer => {
      const r = await api('peachPick', {
        id: state.id, slot,
        trial: trialMode || undefined,
        for_user_id: pickForUser || undefined,
        riddle_answer: riddleAnswer || undefined,
      }).catch(e => { toast(e.message, true); return null; });
      if (!r) return;
      if (r.wrong_riddle) { toast(r.message, true); return; }
      if (r.taken) { toast(r.message, true); await load(); return; }
      if (r.already_picked) {
        toast(r.message, true);
        if (r.gift) showGiftModal(r.gift, false);
        return;
      }
      if (r.ok && r.gift) {
        spawnPetals(root);
        showGiftModal(r.gift, !!r.trial);
        await load();
      }
    };

    if (!trialMode && !pickForUser && !state.is_host && state.condition === 'riddle') {
      modal({
        title: 'Giải câu đố để mở phong bao #' + slot,
        okText: 'Trả lời & Mở lì xì',
        body: html`<p><b>Câu đố:</b> ${esc(state.riddle_q)}</p><label class="f"><span>Đáp án của em (sai được thử lại, không mất lượt)</span><input name="ans" required autofocus></label>`,
        ok: async f => { await doCall(f.ans); },
      });
    } else {
      await doCall('');
    }
  };

  const draw = () => {
    if (!state) return;
    const startSlot = (activeTreeNo - 1) * state.per_tree + 1;
    const endSlot = activeTreeNo * state.per_tree;
    const treeEnvs = state.envelopes.filter(e => e.slot >= startSlot && e.slot <= endSlot);
    const coords = envelopeCoords(state.per_tree);
    const remainCount = state.envelopes.filter(e => !e.claimed).length;

    put(root, html`
    <div class="pt-wrap${projector ? ' pt-proj' : ''}">
      <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div>
          <h2 style="margin:0" lang="vi">${state.title}</h2>
          <div class="mut sm">
            Còn <b>${remainCount}/${state.total_envelopes}</b> phong bao ·
            ${state.mode === 'class' ? 'Chế độ Hái tại lớp (máy chiếu)' : 'Hái tự do'} ·
            Mở: ${dt(state.open_at)} – ${dt(state.close_at)}
          </div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          ${state.is_host ? html`
            <button type="button" class="btn min ${trialMode ? 'pri' : ''}" id="ptTrialBtn">${trialMode ? 'Đang Chơi thử ✓' : 'Chơi thử'}</button>
            <button type="button" class="btn min" id="ptProjBtn">${projector ? 'Thoát máy chiếu' : 'Máy chiếu 1920px'}</button>
            ${state.status === 'open'
              ? html`<button type="button" class="btn min" id="ptPauseBtn">Tạm dừng</button>`
              : html`<button type="button" class="btn min pri" id="ptOpenBtn">Mở lại</button>`}
            ${state.status !== 'closed' ? html`<button type="button" class="btn min bad" id="ptCloseBtn">Đóng</button>` : ''}
            <button type="button" class="btn min" id="ptXlsxBtn">Tải Excel</button>
          ` : ''}
          <button type="button" class="btn min" id="ptDoneBtn">Đóng cửa sổ</button>
        </div>
      </div>

      ${state.is_host && state.students?.length ? html`
        <div class="row mb" style="gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;border-radius:10px;background:var(--soft)">
          <label class="row" style="gap:8px;align-items:center;flex:1;min-width:220px">
            <span class="sm"><b>Hái tại lớp / Hái hộ em vắng:</b></span>
            <select id="ptForStu" style="flex:1;max-width:300px">
              <option value="">-- Không chọn (GV tự xem / Chơi thử) --</option>
              ${state.students.map(s => html`<option value="${s.id}" ${pickForUser === s.id ? 'selected' : ''}>${s.name} (${s.class_name})</option>`)}
            </select>
          </label>
        </div>
      ` : ''}

      ${state.num_trees > 1 ? html`
        <div class="row mb" style="gap:6px;flex-wrap:wrap">
          ${Array.from({ length: state.num_trees }, (_, i) => i + 1).map(n => html`
            <button type="button" class="btn min ${activeTreeNo === n ? 'pri' : ''}" data-ptree="${n}">Cây ${n} (${(n - 1) * state.per_tree + 1}–${n * state.per_tree})</button>
          `)}
        </div>
      ` : ''}

      <!-- Vùng cây đào SVG + các phong bao lì xì bấm được -->
      <div class="pt-stage" role="region" aria-label="Cây đào hái lì xì">
        ${raw(peachTreeSvg())}
        <div class="pt-envs">
          ${treeEnvs.map((e, idx) => {
            if (e.claimed) return ''; // Phong bao đã hái biến mất khỏi cây của mọi người!
            const [x, y] = coords[idx] || [50, 40];
            return html`<button type="button" class="pt-env" data-slot="${e.slot}"
              style="left:${x}%;top:${y}%;--sway:${((idx % 5) * 0.45).toFixed(2)}s"
              aria-label="Hái phong bao lì xì số ${e.slot}">
              <span class="pt-env-n">${e.slot}</span>
            </button>`;
          })}
        </div>
      </div>

      <!-- Bảng chọn số nhanh trên điện thoại 360px & bàn phím -->
      <details class="mt pt-quick-pick">
        <summary class="sm mut" style="cursor:pointer">Chọn nhanh theo số phong bao còn lại (${treeEnvs.filter(e => !e.claimed).length} phong bao)</summary>
        <div class="pt-num-grid mt">
          ${treeEnvs.filter(e => !e.claimed).map(e => html`<button type="button" class="btn min pt-num-btn" data-slot="${e.slot}">🧧 ${e.slot}</button>`)}
        </div>
      </details>

      <!-- Quà của riêng em (chỉ em đó & giáo viên thấy) -->
      ${state.my_gifts?.length ? html`
        <div class="card mt pt-my-gifts">
          <h3 style="margin:0 0 6px">🎁 Lì xì của em</h3>
          ${state.my_gifts.map(g => html`
            <div class="pt-gift-item">
              <div><b>Phong bao #${g.slot}: ${g.gift_label}</b> ${g.delivered ? html`<span class="tag ok">Đã trao</span>` : ''}</div>
              <p class="mut sm" style="margin:4px 0 0">💌 ${g.wish}</p>
            </div>
          `)}
        </div>
      ` : ''}

      <!-- Danh sách trao quà cho giáo viên (ẩn khi đang chế độ máy chiếu) -->
      ${state.is_host && !projector && state.claims?.length ? html`
        <div class="card mt">
          <h3 style="margin:0 0 8px">Danh sách học sinh đã hái (${state.claims.length})</h3>
          <div class="cm-list">
            ${state.claims.map(c => html`
              <div class="cm-item">
                <div class="grow">
                  <b>#${c.slot} · ${c.claimed_by_name}</b> ${c.picked_by_teacher ? html`<span class="tag">Hái hộ</span>` : ''}
                  <div class="mut sm">🎁 ${c.gift_label} · ${dt(c.claimed_at)}</div>
                </div>
                <label class="chk">
                  <input type="checkbox" data-deliver="${c.slot}" ${c.delivered ? 'checked' : ''}>
                  <span>Đã trao</span>
                </label>
              </div>
            `)}
          </div>
        </div>
      ` : ''}
    </div>`);

    // Gắn sự kiện
    root.querySelectorAll('[data-slot]').forEach(b => b.onclick = () => triggerPick(+b.dataset.slot));
    root.querySelectorAll('[data-ptree]').forEach(b => b.onclick = () => { activeTreeNo = +b.dataset.ptree; draw(); });
    root.querySelectorAll('[data-deliver]').forEach(cb => cb.onchange = async () => {
      await api('peachControl', { id: state.id, act: 'deliver', slot: +cb.dataset.deliver, delivered: cb.checked });
      toast(cb.checked ? 'Đã đánh dấu Đã trao' : 'Đã bỏ đánh dấu');
    });
    const selStu = $('#ptForStu', root);
    if (selStu) selStu.onchange = () => { pickForUser = selStu.value; };
    const bTrial = $('#ptTrialBtn', root);
    if (bTrial) bTrial.onclick = () => { trialMode = !trialMode; draw(); };
    const bProj = $('#ptProjBtn', root);
    if (bProj) bProj.onclick = () => { projector = !projector; draw(); };
    const bPause = $('#ptPauseBtn', root);
    if (bPause) bPause.onclick = async () => { await api('peachControl', { id: state.id, act: 'paused' }); await load(); };
    const bOpen = $('#ptOpenBtn', root);
    if (bOpen) bOpen.onclick = async () => { await api('peachControl', { id: state.id, act: 'open' }); await load(); };
    const bClose = $('#ptCloseBtn', root);
    if (bClose) bClose.onclick = async () => { await api('peachControl', { id: state.id, act: 'closed' }); await load(); };
    const bXlsx = $('#ptXlsxBtn', root);
    if (bXlsx) bXlsx.onclick = async () => {
      const r = await api('peachExportXlsx', { id: state.id });
      const bin = atob(r.b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = r.filename || 'cay-dao-li-xi.xlsx';
      a.click();
    };
    const bDone = $('#ptDoneBtn', root);
    if (bDone) bDone.onclick = () => dlg.close();
  };

  load();
  pollTimer = setInterval(() => { if (state?.status === 'open') load(); }, 5000);
}

function showGiftModal(gift, isTrial) {
  modal({
    title: isTrial ? '🧧 Mở thử phong bao lì xì' : '🧧 Chúc mừng em nhận được lì xì!',
    cancel: 'Đóng',
    body: html`
      <div class="pt-open-reveal">
        <div class="pt-open-emoji">🧧✨</div>
        <h3 style="margin:6px 0;color:#B3261E">${gift.gift_label}</h3>
        <p style="font-size:1.05em;line-height:1.55">💌 ${gift.wish}</p>
        ${gift.gift_type === 'voucher' ? html`<p class="note">Phiếu quà này chỉ em và thầy/cô thấy — đưa thầy/cô xem khi nhận quà tại lớp nhé!</p>` : ''}
        ${isTrial ? html`<p class="mut sm">Chế độ Chơi thử — không trừ lượt và không làm mất phong bao thật.</p>` : ''}
      </div>`,
  });
}

function spawnPetals(host) {
  if (document.documentElement.dataset.calm === '1') return;
  const burst = document.createElement('div');
  burst.className = 'pt-burst';
  for (let i = 0; i < 8; i++) {
    const p = document.createElement('span');
    p.style.left = `${20 + i * 8}%`;
    p.style.animationDelay = `${(i * 0.12).toFixed(2)}s`;
    burst.appendChild(p);
  }
  host.appendChild(burst);
  setTimeout(() => burst.remove(), 2200);
}

/* =========================================================================
 * 3. HỘP THOẠI GIÁO VIÊN TẠO CÂY ĐÀO LÌ XÌ
 * ========================================================================= */
export function openCreatePeachModal(classes, onCreated) {
  const nowTs = Date.now();
  const dlg = modal({
    title: '🌸 Tạo Cây đào hái lì xì cho lớp',
    wide: true,
    okText: 'Mở Cây đào lì xì',
    body: html`
      <label class="f"><span>Tên chương trình</span><input name="title" value="Cây đào hái lì xì Xuân 2027" required></label>
      <div class="mt">
        <span class="lab">Chọn lớp tham gia:</span>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:4px">
          ${classes.map(c => html`<label class="chk"><input type="checkbox" name="cid_${c.id}"><span>${c.name}</span></label>`)}
        </div>
      </div>
      <div class="fg mt">
        <label class="f"><span>Giờ mở</span><input type="datetime-local" name="open_at" value="${toLocalInput(nowTs)}" required></label>
        <label class="f"><span>Giờ đóng</span><input type="datetime-local" name="close_at" value="${toLocalInput(nowTs + 7 * 864e5)}" required></label>
      </div>
      <div class="fg mt">
        <label class="f"><span>Số phong bao mỗi cây</span>
          <select name="per_tree"><option value="24">24 phong bao / cây</option><option value="48" selected>48 phong bao / cây</option></select>
        </label>
        <label class="f"><span>Số lượt mỗi em</span><input type="number" name="max_picks" min="1" max="3" value="1"></label>
        <label class="f"><span>Cách tổ chức</span>
          <select name="mode"><option value="free">Hái tự do trên máy học sinh</option><option value="class">Hái tại lớp (chiếu máy chiếu)</option></select>
        </label>
      </div>
      <div class="fg mt">
        <label class="f"><span>Điều kiện hái</span>
          <select name="condition" id="ptCondSel">
            <option value="none">Không cần điều kiện</option>
            <option value="assigned">Làm xong ít nhất 1 bài được giao</option>
            <option value="riddle">Trả lời đúng 1 câu đố (sai được thử lại)</option>
          </select>
        </label>
      </div>
      <div id="ptRiddleBox" class="fg mt" hidden>
        <label class="f"><span>Câu đố</span><input name="riddle_q" placeholder="VD: Năm 2027 là năm con gì?"></label>
        <label class="f"><span>Đáp án đúng (ngăn bằng |)</span><input name="riddle_a" placeholder="VD: con dê | mùi | đinh mùi"></label>
      </div>
      <div class="mt">
        <span class="lab">Cơ cấu quà (mọi phong bao đều có quà, không có bao trống):</span>
        <div class="fg mt" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
          <label class="f"><span>2 điểm Bảng vàng (số lượng)</span><input type="number" name="q_points" min="0" value="20"></label>
          <label class="f"><span>Lời khen đặc biệt</span><input type="number" name="q_praise" min="0" value="10"></label>
          <label class="f"><span>Câu đố vui</span><input type="number" name="q_riddle" min="0" value="8"></label>
          <label class="f"><span>Khung ảnh Tết</span><input type="number" name="q_frame" min="0" value="5"></label>
          <label class="f"><span>Phiếu quà trao tại lớp</span><input type="number" name="q_voucher" min="0" value="5"></label>
        </div>
        <label class="f mt"><span>Tên phiếu quà trao tại lớp</span><input name="voucher_lbl" value="Phiếu quà tại lớp: 1 cây bút / chọn chỗ ngồi 1 ngày"></label>
        <label class="chk mt"><input type="checkbox" name="allow_auto_fill" checked><span>Tự bổ sung "2 điểm Bảng vàng" nếu tổng số quà ít hơn số học sinh</span></label>
      </div>
    `,
    ok: async f => {
      const classIds = classes.filter(c => f['cid_' + c.id]).map(c => c.id);
      const gifts = [
        { type: 'points', qty: +f.q_points || 0, label: '2 điểm Bảng vàng' },
        { type: 'praise', qty: +f.q_praise || 0, label: 'Lời khen đặc biệt từ thầy cô' },
        { type: 'riddle', qty: +f.q_riddle || 0, label: 'Câu đố vui đầu xuân' },
        { type: 'frame', qty: +f.q_frame || 0, label: 'Khung ảnh Tết 2027' },
        { type: 'voucher', qty: +f.q_voucher || 0, label: f.voucher_lbl || 'Phiếu quà tại lớp' },
      ].filter(g => g.qty > 0);
      const r = await api('peachCreate', {
        title: f.title, class_ids: classIds,
        open_at: fromLocalInput(f.open_at), close_at: fromLocalInput(f.close_at),
        per_tree: +f.per_tree || 48, max_picks: +f.max_picks || 1,
        mode: f.mode, condition: f.condition,
        riddle_q: f.riddle_q, riddle_a: f.riddle_a,
        gifts, allow_auto_fill: !!f.allow_auto_fill,
      });
      toast(`Đã mở Cây đào lì xì (${r.total_envelopes} phong bao, ${r.num_trees} cây)!`);
      await onCreated?.(r.id);
    },
  });
  const cSel = $('#ptCondSel', dlg), rBox = $('#ptRiddleBox', dlg);
  if (cSel && rBox) cSel.onchange = () => { rBox.hidden = cSel.value !== 'riddle'; };
}
