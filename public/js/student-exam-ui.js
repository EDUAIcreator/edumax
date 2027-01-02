// Giao diện Học sinh xem Lịch thi, SBD, Sơ đồ chỗ ngồi & Phiếu dự thi (Mục A, B, C, D, E1, G2, H):
// - Dùng chung một nguồn dữ liệu duy nhất (studentExamOverview / upcomingExamSessionsForUser).
// - SBD cao >= 42px, chữ đậm, hiện ĐỦ mọi chữ số, trình đọc màn hình đọc từng chữ số.
// - Sơ đồ 4x6x2 khớp 100% với giáo viên & Excel: Bảng trên giữa, Bàn giám thị trái, Cửa phải, Dãy 1 phía cửa.
// - Ghế học sinh tô nổi "EM NGỒI ĐÂY" + SBD; ghế khác xám, KHÔNG hiện tên hay SBD bạn khác.
// - Lưu đệm offline vào localStorage để mất mạng vẫn xem lại được kèm giờ cập nhật.
import { $, html, modal, toast, tag, save } from './core.js';

const OFFLINE_KEY = 'edumax-my-exam-cache-v1';
const SEEN_CHANGE_KEY = 'edumax-exam-change-seen-v1';
const VN_WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

export function fmtExamDateFull(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return String(iso || 'Thầy/cô sẽ cập nhật');
  const d = new Date(`${iso}T12:00:00+07:00`);
  const [y, m, day] = iso.split('-');
  return `${VN_WD[d.getUTCDay()]}, ${day}/${m}/${y}`;
}

export function fmtUpdatedVn(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms) + 7 * 36e5);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export function fmtCountdown(startMs, serverNowMs) {
  if (!startMs || !serverNowMs) return '';
  const diff = startMs - serverNowMs;
  if (diff <= 0 || diff > 24 * 3600_000) return '';
  const mins = Math.ceil(diff / 60_000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `Còn ${h} giờ ${m} phút` : `Còn ${m} phút`;
}

export function saveExamOfflineCache(data) {
  try { localStorage.setItem(OFFLINE_KEY, JSON.stringify({ data, saved_at: Date.now() })); } catch { }
}
export function loadExamOfflineCache() {
  try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) || 'null'); } catch { return null; }
}

function isSbdChangeSeen(termId, sbd) {
  try {
    const m = JSON.parse(localStorage.getItem(SEEN_CHANGE_KEY) || '{}');
    return m[`sbd:${termId}`] === sbd;
  } catch { return false; }
}
function markSbdChangeSeen(termId, sbd) {
  try {
    const m = JSON.parse(localStorage.getItem(SEEN_CHANGE_KEY) || '{}');
    m[`sbd:${termId}`] = sbd;
    localStorage.setItem(SEEN_CHANGE_KEY, JSON.stringify(m));
  } catch { }
}

/** Mục C: Vẽ sơ đồ chỗ ngồi 4x6x2 khớp 100% giáo viên & Excel, vừa màn hình 360px, chạm để phóng to. */
export function renderStudentSeatingMap(ev) {
  if (!ev || ev.seat_no == null || !ev.room_grid) {
    return html`<div class="note mb"><b>Chưa có chỗ ngồi.</b> Thầy/cô sẽ cập nhật sơ đồ chỗ ngồi trước giờ thi.</div>`;
  }
  const g = ev.room_grid;
  const rowsN = Math.max(1, Number(g.rows_n) || 6);
  const colsN = Math.max(1, Number(g.cols_n) || 4);
  const spd = Math.max(1, Number(g.seats_per_desk) || 2);
  const doorRight = (g.door_pos || 'right') !== 'left';
  const broken = new Set((g.broken_seats || []).map(Number));
  const perAisle = rowsN * spd;

  // Nhìn từ cuối lớp lên bảng: cửa bên phải => Dãy 1 ở bên phải (cột cuối bên phải), Dãy 4 ở bên trái!
  const aisleOrder = [];
  if (doorRight) {
    for (let c = colsN; c >= 1; c--) aisleOrder.push(c);
  } else {
    for (let c = 1; c <= colsN; c++) aisleOrder.push(c);
  }

  return html`
    <div class="stu-map-wrap">
      ${ev.direction ? html`<div class="note ok mb" style="font-size:15px"><b>Chỉ đường tới chỗ của em:</b> ${ev.direction}</div>` : ''}
      <div class="stu-map-stage" id="stuMapStage" title="Chạm để phóng to / thu nhỏ">
        <div class="stu-map-front">
          <span class="stu-map-desk-gv">${doorRight ? 'Bàn giám thị' : 'Cửa ra vào'}</span>
          <span class="stu-map-board">BẢNG</span>
          <span class="stu-map-door">${doorRight ? 'Cửa ra vào' : 'Bàn giám thị'}</span>
        </div>
        <div class="stu-map-grid" style="grid-template-columns:repeat(${colsN}, minmax(0, 1fr))">
          ${aisleOrder.map(aisleNo => html`
            <div class="stu-aisle">
              <div class="stu-aisle-hd">Dãy ${aisleNo}</div>
              ${Array.from({ length: rowsN }, (_, rIdx) => {
                const deskNo = rIdx + 1;
                const baseSeat = (aisleNo - 1) * perAisle + rIdx * spd;
                // Trong bàn 2 ghế, số nhỏ ở gần cửa hơn: cửa phải => ghế trái là baseSeat+2, ghế phải là baseSeat+1
                const seatNos = [];
                if (doorRight) {
                  for (let k = spd; k >= 1; k--) seatNos.push(baseSeat + k);
                } else {
                  for (let k = 1; k <= spd; k++) seatNos.push(baseSeat + k);
                }
                return html`
                  <div class="stu-desk">
                    <div class="stu-desk-no">Bàn ${deskNo}</div>
                    <div class="stu-desk-seats" style="grid-template-columns:repeat(${spd}, minmax(0, 1fr))">
                      ${seatNos.map(sn => {
                        const isMe = Number(ev.seat_no) === sn;
                        const isBroken = broken.has(sn);
                        return html`<div class="stu-seat${isMe ? ' me' : ''}${isBroken ? ' brk' : ''}" aria-label="${isMe ? `Chỗ của em, ghế số ${sn}` : `Ghế ${sn}`}">
                          <span class="stu-sn">${sn}</span>
                          ${isMe ? html`<b class="stu-me-lbl">EM NGỒI ĐÂY</b><span class="stu-me-sbd">${ev.sbd || ''}</span>` : ''}
                        </div>`;
                      })}
                    </div>
                  </div>`;
              })}
            </div>
          `)}
        </div>
      </div>
      <p class="mut sm mt" style="text-align:center">Phòng <b>${ev.room_name || '—'}</b>${ev.location ? ` (${ev.location})` : ''} · Chạm sơ đồ để phóng to. Các ghế khác ẩn thông tin bạn cùng phòng.</p>
    </div>
  `;
}

export function openStudentSeatingModal(ev) {
  const dlg = modal({
    title: `Sơ đồ chỗ ngồi — Phòng ${ev.room_name || '—'}`,
    wide: true,
    cancel: 'Đóng',
    foot: false,
    body: renderStudentSeatingMap(ev),
  });
  $('#stuMapStage', dlg)?.addEventListener('click', e => e.currentTarget.classList.toggle('zoomed'));
}

/** Mục D1: Tải Phiếu dự thi PNG (kèm sơ đồ mini 4x6x2, giờ cập nhật) + tùy chọn in PDF 1 trang. */
export function downloadStudentSlipPng(ev) {
  const W = 1080, H = 1320;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Header xanh EduMax
  ctx.fillStyle = '#1D4E89';
  ctx.fillRect(0, 0, W, 170);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, Segoe UI, sans-serif';
  ctx.fillText('PHIẾU DỰ THI — EDUMAX', 56, 78);
  ctx.font = '26px system-ui, Segoe UI, sans-serif';
  ctx.fillText(String(ev.term_title || 'Kỳ kiểm tra').slice(0, 52), 56, 128);

  // Khối SBD nổi bật
  ctx.fillStyle = '#eff6ff';
  ctx.strokeStyle = '#1D4E89';
  ctx.lineWidth = 4;
  ctx.fillRect(56, 206, W - 112, 165);
  ctx.strokeRect(56, 206, W - 112, 165);
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('SỐ BÁO DANH', 90, 254);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 82px Consolas, monospace';
  ctx.fillText(ev.sbd || 'CHƯA CẤP', 90, 344);

  // Thông tin thí sinh & buổi thi
  let y = 428;
  const line = (lbl, val) => {
    ctx.fillStyle = '#475569';
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillText(lbl, 56, y);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(String(val || 'Thầy/cô sẽ cập nhật').slice(0, 48), 300, y);
    y += 48;
  };
  line('Họ và tên:', ev.student_name || '');
  if (ev.student_dob) line('Ngày sinh:', ev.student_dob.split('-').reverse().join('/'));
  line('Lớp:', ev.class_name || '');
  line('Môn thi:', ev.subject_name || '');
  line('Ngày thi:', fmtExamDateFull(ev.exam_date));
  line('Giờ thi:', ev.time_pending ? 'Giờ thi đang được xác nhận' : `${ev.start_time} (${ev.duration_min || 45} phút) · Có mặt ${ev.arrive_time}`);
  line('Phòng thi:', `${ev.room_name || 'Chưa xếp phòng'}${ev.location ? ` (${ev.location})` : ''}`);
  line('Vị trí chỗ ngồi:', ev.seat_no != null ? `Ghế #${ev.seat_no} · Dãy ${ev.day} · Bàn ${ev.ban} · ${ev.side}` : 'Chưa có chỗ ngồi');

  if (ev.direction) {
    ctx.fillStyle = '#1D4E89';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(ev.direction.slice(0, 74), 56, y + 10);
    y += 48;
  }

  // Sơ đồ mini 4x6x2 nếu đã xếp chỗ
  if (ev.seat_no != null && ev.room_grid) {
    const g = ev.room_grid;
    const rowsN = Number(g.rows_n) || 6, colsN = Number(g.cols_n) || 4, spd = Number(g.seats_per_desk) || 2;
    const perAisle = rowsN * spd;
    const mapX = 56, mapY = y + 20, mapW = W - 112, mapH = 330;
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2;
    ctx.strokeRect(mapX, mapY, mapW, mapH);
    ctx.fillStyle = '#1D4E89';
    ctx.fillRect(mapX + mapW / 2 - 100, mapY + 10, 200, 30);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui';
    ctx.fillText('BẢNG', mapX + mapW / 2 - 26, mapY + 31);
    ctx.fillStyle = '#475569'; ctx.font = '16px system-ui';
    ctx.fillText('Bàn giám thị', mapX + 14, mapY + 30);
    ctx.fillText('Cửa ra vào', mapX + mapW - 96, mapY + 30);

    const colW = (mapW - 40) / colsN;
    const rowH = (mapH - 72) / rowsN;
    for (let ci = 0; ci < colsN; ci++) {
      const aisleNo = colsN - ci; // Dãy 1 bên phải (phía cửa)
      const cx = mapX + 20 + ci * colW;
      ctx.fillStyle = '#64748b'; ctx.font = 'bold 15px system-ui';
      ctx.fillText(`Dãy ${aisleNo}`, cx + colW / 2 - 22, mapY + 58);
      for (let ri = 0; ri < rowsN; ri++) {
        const ry = mapY + 66 + ri * rowH;
        const base = (aisleNo - 1) * perAisle + ri * spd;
        const sw = (colW - 18) / spd;
        for (let k = 0; k < spd; k++) {
          const sn = base + (spd - k);
          const isMe = sn === Number(ev.seat_no);
          ctx.fillStyle = isMe ? '#1D4E89' : '#e2e8f0';
          ctx.fillRect(cx + 6 + k * (sw + 2), ry, sw, rowH - 6);
          if (isMe) {
            ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3;
            ctx.strokeRect(cx + 6 + k * (sw + 2), ry, sw, rowH - 6);
            ctx.fillStyle = '#fff'; ctx.font = 'bold 15px system-ui';
            ctx.fillText('EM', cx + 10 + k * (sw + 2), ry + rowH / 2 + 2);
          }
        }
      }
    }
  }

  ctx.fillStyle = '#64748b';
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText(`Cập nhật lúc ${fmtUpdatedVn(ev.updated || Date.now())} · edumax.id.vn`, 56, H - 36);

  cv.toBlob(blob => {
    if (blob) save(`Phieu-du-thi-${ev.sbd || 'EduMax'}.png`, blob, 'image/png');
    toast('Đã lưu Phiếu dự thi (ảnh PNG).');
  }, 'image/png');
}

/** Mục A: Thẻ lớn "Thi sắp tới" ở ĐẦU TRANG HÔM NAY của học sinh (không bị banner đẩy xuống). */
export function renderStudentUpcomingHero(list) {
  if (!list?.length) return '';
  const primary = list[0];
  const others = list.slice(1, 6);
  const cd = !primary.time_pending ? fmtCountdown(primary.start_ms, primary.server_now) : '';
  const sbdDigitsAria = primary.sbd ? primary.sbd.split('').join(' ') : 'chưa có';
  const showSbdChanged = primary.prev_sbd && primary.sbd && primary.prev_sbd !== primary.sbd && !isSbdChangeSeen(primary.term_id, primary.sbd);

  const posText = primary.seat_no != null
    ? `Phòng ${primary.room_name || '—'} · Dãy ${primary.day} · Bàn ${primary.ban} · ${primary.side}`
    : (primary.room_name ? `Phòng ${primary.room_name} · Chưa có chỗ ngồi` : 'Thầy/cô sẽ cập nhật phòng thi');

  return html`
    <section class="stu-exam-hero" data-testid="student-exam-hero" aria-label="Lịch thi sắp tới của em">
      <div class="row sp wrap" style="gap:8px;margin-bottom:6px">
        <span class="stu-eh-term">${primary.term_title}</span>
        ${tag(primary.status_label || 'Chính thức', primary.is_past ? '' : primary.time_pending ? 'warn' : 'ok')}
      </div>
      <h2 class="stu-eh-subj">${primary.subject_name}</h2>
      <div class="stu-eh-date">${fmtExamDateFull(primary.exam_date)}</div>
      ${primary.time_pending
        ? html`<div class="note warn mt" style="margin-bottom:10px"><b>Giờ thi đang được xác nhận.</b> Thầy/cô sẽ cập nhật lại giờ chính xác sớm.</div>`
        : html`<div class="stu-eh-time">
            <b>${primary.start_time}</b> <span>(${primary.duration_min || 45} phút)</span>
            <span>· Có mặt lúc <b>${primary.arrive_time}</b></span>
            ${cd ? html`<span class="stu-eh-cd">${cd}</span>` : ''}
          </div>`}

      ${showSbdChanged ? html`
        <div class="note warn row sp wrap mt" id="stuSbdChgNote" style="gap:8px;margin-bottom:8px">
          <span><b>SBD của em đã đổi:</b> ${primary.prev_sbd} thành <b>${primary.sbd}</b></span>
          <button type="button" class="btn min pri" data-se-seen="${primary.term_id}" data-se-sbd="${primary.sbd}">Em đã xem</button>
        </div>
      ` : ''}

      <div class="stu-eh-sbd-box">
        <span class="stu-eh-sbd-lbl">SỐ BÁO DANH</span>
        <div class="stu-eh-sbd-val" aria-label="Số báo danh ${sbdDigitsAria}">${primary.sbd || 'Thầy/cô sẽ cập nhật'}</div>
      </div>

      <div class="stu-eh-pos">${posText}</div>

      <div class="stu-eh-acts">
        <button type="button" class="btn pri" data-se-map="0">Xem sơ đồ chỗ ngồi</button>
        <button type="button" class="btn" data-se-slip="0">Lưu phiếu dự thi</button>
        <a class="btn" href="#/thi">Tất cả lịch thi</a>
      </div>

      ${others.length ? html`
        <div class="stu-eh-more">
          <div class="mut sm" style="margin-bottom:6px">Các buổi thi tiếp theo (${others.length}):</div>
          ${others.map((ev, i) => html`
            <div class="stu-eh-mini">
              <div><b>${ev.subject_name}</b> · ${fmtExamDateFull(ev.exam_date)}</div>
              <div class="mut sm">${ev.time_pending ? 'Giờ thi đang được xác nhận' : `${ev.start_time} (${ev.duration_min}')`} · ${ev.room_name ? `Phòng ${ev.room_name}` : 'Chưa xếp phòng'}</div>
            </div>
          `)}
        </div>
      ` : ''}
    </section>
  `;
}

export function bindStudentUpcomingHero(root, list) {
  if (!root || !list?.length) return;
  root.querySelectorAll('[data-se-map]').forEach(b => b.addEventListener('click', () => {
    const ev = list[Number(b.dataset.seMap)];
    if (ev) openStudentSeatingModal(ev);
  }));
  root.querySelectorAll('[data-se-slip]').forEach(b => b.addEventListener('click', () => {
    const ev = list[Number(b.dataset.seSlip)];
    if (ev) downloadStudentSlipPng(ev);
  }));
  root.querySelectorAll('[data-se-seen]').forEach(b => b.addEventListener('click', () => {
    markSbdChangeSeen(b.dataset.seSeen, b.dataset.seSbd);
    document.getElementById('stuSbdChgNote')?.remove();
    toast('Đã ghi nhận em đã xem SBD mới.');
  }));
}
