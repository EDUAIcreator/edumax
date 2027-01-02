/* ================= In ấn PDF khổ A4 — Danh mục "Thi" (Đợt 2) =================
 * 7 mẫu in chuẩn A4, tiếng Việt đầy đủ dấu, lặp lại tiêu đề bảng mỗi trang
 * (thead { display: table-header-group }), có tên trường, tên đợt thi, ngày in,
 * số trang (@bottom-right counter(page)).
 *   1. Danh sách phòng dán cửa (chỉ SBD, Họ tên, Lớp — Ngày sinh mặc định TẮT)
 *   2. Danh sách ký nộp bài (thêm Mã đề, Số tờ, Chữ ký, Ghi chú)
 *   3. Sơ đồ chỗ ngồi (Bảng, Bàn GV, Cửa, dãy ghế)
 *   4. Thẻ dự thi (chia lưới A4 cắt phát học sinh)
 *   5. Nhãn dán bàn (lưới lớn SBD, Họ tên, Lớp, Số chỗ)
 *   6. Lịch thi toàn trường
 *   7. Lịch giám thị */
import { esc } from './core.js';

const todayVi = () => {
  const d = new Date(Date.now() + 7 * 36e5);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
const dobVi = iso => iso ? String(iso).split('-').reverse().join('/') : '';

const PRINT_CSS = `
@page { size: A4; margin: 14mm 12mm 16mm 12mm; @bottom-right { content: "Trang " counter(page) " / " counter(pages); font-size: 10pt; color: #475569; } @bottom-left { content: "EduMax · In ngày ${todayVi()}"; font-size: 10pt; color: #475569; } }
@page landscape { size: A4 landscape; margin: 7mm 8mm 8mm 8mm; @bottom-right { content: "Trang " counter(page) " / " counter(pages); font-size: 8.5pt; color: #475569; } @bottom-left { content: "EduMax · In ngày ${todayVi()}"; font-size: 8.5pt; color: #475569; } }
.a4-land { page: landscape; }
* { box-sizing: border-box; }
body { font-family: "Be Vietnam Pro", "Segoe UI", Arial, sans-serif; color: #111; margin: 0; font-size: 11pt; line-height: 1.35; }
.doc-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #1e293b; padding-bottom: 6px; margin-bottom: 8px; }
.doc-head h1 { font-size: 14pt; margin: 0 0 2px; text-transform: uppercase; }
.doc-head p { margin: 0; font-size: 10pt; color: #334155; }
.doc-meta { text-align: right; font-size: 9.5pt; color: #334155; }
.page-break { page-break-before: always; break-before: page; }
table { width: 100%; border-collapse: collapse; margin-top: 8px; }
thead { display: table-header-group; }
tr { page-break-inside: avoid; break-inside: avoid; }
th, td { border: 1px solid #334155; padding: 6px 8px; text-align: left; }
th { background: #f1f5f9; font-weight: 700; font-size: 10.5pt; }
td.c, th.c { text-align: center; }
.mono { font-family: Consolas, ui-monospace, monospace; font-weight: 700; letter-spacing: .04em; }
.sign-box { display: flex; justify-content: space-between; margin-top: 18px; page-break-inside: avoid; }
.sign-box > div { width: 42%; text-align: center; }
.sign-box b { display: block; margin-bottom: 42px; }
.cards-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.exam-card { border: 1.5px solid #1e293b; border-radius: 8px; padding: 10px 12px; page-break-inside: avoid; break-inside: avoid; }
.exam-card h3 { margin: 0 0 4px; font-size: 12pt; text-transform: uppercase; text-align: center; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
.exam-card .kv { display: flex; justify-content: space-between; font-size: 10.5pt; margin: 3px 0; }
.labels-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.desk-label { border: 1.5px dashed #334155; border-radius: 6px; padding: 10px 8px; text-align: center; page-break-inside: avoid; break-inside: avoid; }
.desk-label .seat-big { font-size: 20pt; font-weight: 900; line-height: 1.1; color: #0f172a; }
.desk-label .sbd { font-size: 15pt; font-weight: 800; letter-spacing: .06em; margin: 3px 0; }
.room-stage { display: flex; justify-content: space-between; align-items: center; margin: 4px 0 8px; gap: 10px; }
.room-board { flex: 1; text-align: center; border: 2px solid #1e293b; padding: 4px; font-weight: 800; font-size: 10pt; background: #f8fafc; letter-spacing: .08em; }
.room-door, .room-desk { border: 1px solid #475569; padding: 4px 8px; font-size: 8.5pt; font-weight: 700; border-radius: 4px; }
.seat-box { border: 1px solid #334155; border-radius: 4px; padding: 2px 4px; min-height: 36px; font-size: 7.8pt; line-height: 1.18; background: #fff; }
.seat-box.v0 { background: #eff6ff; }
.seat-box.v1 { background: #f0fdf4; }
.seat-box.v2 { background: #fefce8; }
.seat-box.v3 { background: #fdf2f8; }
.seat-box.empty { border-style: dashed; color: #94a3b8; }
.seat-box.broken { background: #e2e8f0; color: #64748b; text-align: center; border-style: dashed; }
.seat-box .sn { font-size: 7pt; color: #475569; display: flex; justify-content: space-between; align-items: center; }
.seat-box .sbd-b { font-size: 8.5pt; font-weight: 800; }
.seat-box .nm { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.seat-box .sub { font-size: 7pt; color: #334155; display: flex; justify-content: space-between; }
.land-foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 8px; padding-top: 6px; border-top: 1px solid #cbd5e1; font-size: 8.5pt; }
.land-sign { display: flex; gap: 36px; text-align: center; }
.land-sign > div { min-width: 120px; }
.land-sign b { display: block; margin-bottom: 24px; }
.v-chip { display: inline-block; border: 1px solid #334155; border-radius: 3px; padding: 1px 6px; margin-right: 6px; font-weight: 700; font-size: 8pt; }
.noprint { margin: 12px; text-align: center; }
@media print { .noprint { display: none !important; } }
`;

function openPrintDoc(title, bodyHtml, { landscape = false } = {}) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const pageOverride = landscape ? '@page { size: A4 landscape; margin: 9mm 10mm 10mm 10mm; }' : '';
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}${pageOverride}</style></head><body><div class="noprint"><button onclick="window.print()" style="padding:8px 18px;font-size:14px;font-weight:700;cursor:pointer">In / Lưu PDF khổ A4${landscape ? ' ngang' : ''}</button></div>${bodyHtml}</body></html>`);
  w.document.close();
  return true;
}

const docHeader = (school, term, heading, sub = '') => `<div class="doc-head"><div><p><b>${esc(school || 'TRƯỜNG HỌC · EDUMAX')}</b></p><h1>${esc(heading)}</h1><p>${esc(term.title)}${term.school_year ? ' · Năm học ' + esc(term.school_year) : ''}</p></div><div class="doc-meta">${sub ? `<div><b>${esc(sub)}</b></div>` : ''}<div>Ngày in: ${todayVi()}</div></div></div>`;

/** 1. Danh sách phòng dán cửa (chỉ SBD, Họ tên, Lớp — Ngày sinh mặc định TẮT). */
export function printDoorList(term, rooms, { school = '', showDob = false } = {}) {
  const pages = rooms.map((r, idx) => `<section class="${idx ? 'page-break' : ''}">
    ${docHeader(school, term, `Danh sách phòng thi — ${r.name}`, `${r.location ? r.location + ' · ' : ''}Sĩ số: ${r.students.length}`)}
    <table><thead><tr><th class="c" style="width:44px">STT</th><th class="c" style="width:110px">Số báo danh</th><th>Họ và tên</th><th class="c" style="width:110px">Lớp</th>${showDob ? '<th class="c" style="width:100px">Ngày sinh</th>' : ''}</tr></thead>
    <tbody>${r.students.map((s, i) => `<tr><td class="c">${i + 1}</td><td class="c mono">${esc(s.sbd || '—')}</td><td>${esc(s.name)}</td><td class="c">${esc(s.class_name || '')}</td>${showDob ? `<td class="c">${esc(dobVi(s.dob))}</td>` : ''}</tr>`).join('')}</tbody></table>
  </section>`).join('');
  return openPrintDoc(`Danh sách dán cửa — ${term.title}`, pages);
}

/** 2. Danh sách ký nộp bài (có cột Mã đề, Số tờ, Chữ ký). */
export function printSubmitSheet(term, rooms, { school = '' } = {}) {
  const pages = rooms.map((r, idx) => `<section class="${idx ? 'page-break' : ''}">
    ${docHeader(school, term, `Danh sách thu bài thi — ${r.name}`, `GT1: ${r.proctor1_name || '............'} · GT2: ${r.proctor2_name || '............'}`)}
    <table><thead><tr><th class="c" style="width:38px">STT</th><th class="c" style="width:95px">SBD</th><th>Họ và tên</th><th class="c" style="width:76px">Lớp</th><th class="c" style="width:62px">Mã đề</th><th class="c" style="width:58px">Số tờ</th><th class="c" style="width:96px">Chữ ký</th><th style="width:90px">Ghi chú</th></tr></thead>
    <tbody>${r.students.map((s, i) => `<tr><td class="c">${i + 1}</td><td class="c mono">${esc(s.sbd || '—')}</td><td>${esc(s.name)}</td><td class="c">${esc(s.class_name || '')}</td><td class="c mono">${esc(s.variant_code || '')}</td><td></td><td></td><td></td></tr>`).join('')}</tbody></table>
    <div class="sign-box"><div><b>Giám thị 1</b>(Ký, ghi rõ họ tên)</div><div><b>Giám thị 2</b>(Ký, ghi rõ họ tên)</div></div>
  </section>`).join('');
  return openPrintDoc(`Danh sách ký nộp bài — ${term.title}`, pages);
}

/** 3. Sơ đồ chỗ ngồi A4 NGANG vừa 1 trang đủ 6 hàng bàn (2 bản: 'door' dán cửa & 'proctor' giám thị).
 *  Bố cục mặc định nhìn từ cuối lớp lên bảng: Bàn GT bên trái, Bảng ở giữa, Cửa bên phải, Dãy 1 ở phía cửa (bên phải), ghế số nhỏ gần cửa hơn. */
export function printSeatingChart(term, room, seats, { school = '', sessionLabel = '', mode = 'proctor', proctor1 = '', proctor2 = '' } = {}) {
  const rowsN = Number(room.rows_n) || 6, colsN = Number(room.cols_n) || 4, spd = Number(room.seats_per_desk) || 2;
  const broken = new Set(room.broken_seats || []);
  for (const dk of (room.broken_desks || [])) {
    for (let k = 1; k <= spd; k++) broken.add((dk - 1) * spd + k);
  }
  const bySeat = new Map(seats.filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
  const distinctVars = [...new Set(seats.map(s => s.variant_code).filter(Boolean))].sort();
  const varIdx = new Map(distinctVars.map((v, i) => [v, i % 4]));
  const isDoor = mode === 'door';
  const doorRight = (room.door_pos || 'right') !== 'left';
  const dOrder = [...Array(colsN).keys()];
  const kOrder = [...Array(spd).keys()];
  if (doorRight) { dOrder.reverse(); kOrder.reverse(); }

  let colHtml = '';
  for (const d of dOrder) {
    let desks = '';
    for (let r = 0; r < rowsN; r++) {
      let pair = '';
      for (const k of kOrder) {
        const no = d * (rowsN * spd) + r * spd + k + 1;
        if (broken.has(no)) pair += `<div class="seat-box broken"><div class="sn"><span>#${no}</span></div><div>Hỏng</div></div>`;
        else {
          const s = bySeat.get(no);
          if (s) {
            const vCls = !isDoor && s.variant_code && varIdx.has(s.variant_code) ? 'v' + varIdx.get(s.variant_code) : '';
            pair += isDoor
              ? `<div class="seat-box"><div class="sn"><span>#${no}</span></div><div class="mono sbd-b">${esc(s.sbd || '')}</div><div class="nm">${esc(s.name)}</div></div>`
              : `<div class="seat-box ${vCls}"><div class="sn"><span>#${no}</span><span class="mono">${esc(s.variant_code || '')}</span></div><div class="mono sbd-b">${esc(s.sbd || '')}</div><div class="nm">${esc(s.name)}</div><div class="sub"><span>${esc(s.class_name || '')}</span><span>☐</span></div></div>`;
          } else {
            pair += `<div class="seat-box empty"><div class="sn"><span>#${no}</span></div><div>Trống</div></div>`;
          }
        }
      }
      desks += `<div style="margin-bottom:3px"><div style="font-size:6.8pt;color:#64748b;margin-bottom:1px">Bàn ${r + 1}</div><div style="display:grid;grid-template-columns:repeat(${spd},minmax(0,1fr));gap:2.5px">${pair}</div></div>`;
    }
    colHtml += `<div style="border:1px solid #94a3b8;border-radius:5px;padding:3px 4px;background:#fff"><div style="text-align:center;font-weight:800;font-size:8.5pt;margin-bottom:3px;border-bottom:1px solid #e2e8f0;padding-bottom:2px">Dãy ${d + 1} (${d * rowsN * spd + 1}–${(d + 1) * rowsN * spd})</div>${desks}</div>`;
  }
  const p1 = proctor1 || room.proctor1_name || '..................';
  const p2 = proctor2 || room.proctor2_name || '..................';
  const doorLbl = { left: 'Cửa (trái)', right: 'Cửa (phải)', front: 'Cửa (trước)', back: 'Cửa (sau)' }[room.door_pos || 'right'] || 'Cửa (phải)';
  const deskLbl = 'Bàn giám thị';
  const leftStage = (room.desk_pos || 'left') === 'left' ? `<div class="room-desk">${deskLbl}</div>` : `<div class="room-door">${doorLbl}</div>`;
  const rightStage = (room.desk_pos || 'left') === 'left' ? `<div class="room-door">${doorLbl}</div>` : `<div class="room-desk">${deskLbl}</div>`;
  const legend = !isDoor && distinctVars.length
    ? `<div><b>Chú thích mã đề:</b> ${distinctVars.map((v, i) => `<span class="v-chip" style="background:${['#eff6ff', '#f0fdf4', '#fefce8', '#fdf2f8'][i % 4]}">Mã ${esc(v)}</span>`).join('')}</div>`
    : `<div><b>Ghi chú:</b> Sĩ số ${seats.length} học sinh · ${colsN} dãy × ${rowsN} bàn × ${spd} ghế (nhìn từ cuối lớp lên bảng)</div>`;

  const html = `<section class="a4-land">
    ${docHeader(school, term, `Sơ đồ chỗ ngồi (${isDoor ? 'Bản dán cửa' : 'Bản giám thị'}) — ${room.name}`, `${sessionLabel ? sessionLabel + ' · ' : ''}${room.location ? room.location + ' · ' : ''}Sĩ số: ${seats.length} · GT1: ${p1} · GT2: ${p2}`)}
    <div class="room-stage">${leftStage}<div class="room-board">BẢNG</div>${rightStage}</div>
    <div style="display:grid;grid-template-columns:repeat(${colsN},minmax(0,1fr));gap:8px">${colHtml}</div>
    <div class="land-foot">
      ${legend}
      <div class="land-sign"><div><b>Giám thị 1</b>(${esc(p1)})</div><div><b>Giám thị 2</b>(${esc(p2)})</div></div>
    </div>
  </section>`;
  return openPrintDoc(`Sơ đồ chỗ ngồi ${room.name} (${isDoor ? 'Dán cửa' : 'Giám thị'}) — ${term.title}`, html, { landscape: true });
}

/** 4. Thẻ dự thi (lưới 2 cột trên A4). */
export function printExamCards(term, rooms, sessions, { school = '' } = {}) {
  const allStus = rooms.flatMap(r => r.students.map(s => ({ ...s, room_name: r.name, location: r.location })));
const fmtDateVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
  const sessBrief = (sessions || []).slice(0, 6).map(s => `${s.subject_name} (${fmtDateVn(s.exam_date)} ${s.start_time})`).join('; ');
  const cards = allStus.map(s => `<div class="exam-card">
    <h3>Thẻ dự thi · ${esc(term.title)}</h3>
    <div class="kv"><span>Họ và tên:</span><b>${esc(s.name)}</b></div>
    <div class="kv"><span>Số báo danh:</span><b class="mono">${esc(s.sbd || '—')}</b></div>
    <div class="kv"><span>Lớp:</span><b>${esc(s.class_name || '—')}</b></div>
    <div class="kv"><span>Phòng / Chỗ:</span><b>${esc(s.room_name)}${s.seat_no ? ' · Chỗ ' + s.seat_no : ''}</b></div>
    ${sessBrief ? `<div style="font-size:9pt;color:#334155;margin-top:4px;border-top:1px dotted #cbd5e1;padding-top:3px">Lịch: ${esc(sessBrief)}</div>` : ''}
  </div>`).join('');
  return openPrintDoc(`Thẻ dự thi — ${term.title}`, `${docHeader(school, term, 'Thẻ dự thi học sinh', `Tổng: ${allStus.length} thẻ`)}<div class="cards-grid">${cards}</div>`);
}

/** 5. Nhãn dán bàn (số chỗ to, SBD đậm, họ tên — lưới 3 cột trên A4). */
export function printDeskLabels(term, rooms, { school = '' } = {}) {
  const allStus = rooms.flatMap(r => r.students.map(s => ({ ...s, room_name: r.name })));
  const labels = allStus.map(s => `<div class="desk-label">
    <div style="font-size:9pt;color:#475569">${esc(s.room_name)}</div>
    <div class="seat-big">CHỖ ${s.seat_no ?? '—'}</div>
    <div class="sbd mono">${esc(s.sbd || '—')}</div>
    <div style="font-weight:700;font-size:11pt">${esc(s.name)}</div>
    <div style="font-size:9pt;color:#334155">${esc(s.class_name || '')}</div>
  </div>`).join('');
  return openPrintDoc(`Nhãn dán bàn — ${term.title}`, `${docHeader(school, term, 'Nhãn dán bàn thi', `Tổng: ${allStus.length} nhãn`)}<div class="labels-grid">${labels}</div>`);
}

/** 6. Lịch thi toàn trường (phân biệt rõ Thi chung & Thi riêng theo lớp). */
export function printSchoolSchedule(term, sessions, { school = '' } = {}) {
  const modeLbl = { paper: 'Giấy', lab: 'Phòng máy', online: 'Trực tuyến' };
  const scopeLbl = s => s.scope === 'class' ? `Thi riêng (${(s.class_names || []).join(', ') || 'Lớp'})` : (s.grade ? `Thi chung · Khối ${s.grade}` : 'Thi chung');
  const fmtDateVn2 = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
  const rows = (sessions || []).map((s, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(s.subject_name)}</b></td><td class="c">${esc(scopeLbl(s))}</td><td class="c">${esc(fmtDateVn2(s.exam_date))}</td><td class="c">${esc(s.arrive_time)}</td><td class="c">${esc(s.start_time)}</td><td class="c">${s.duration_min}'</td><td class="c">${esc(modeLbl[s.mode] || s.mode)}</td><td>${esc(s.notes || '')}</td></tr>`).join('');
  return openPrintDoc(`Lịch thi — ${term.title}`, `${docHeader(school, term, 'Lịch thi toàn trường')}<table><thead><tr><th class="c">STT</th><th>Môn thi</th><th class="c">Phạm vi / Lớp</th><th class="c">Ngày thi</th><th class="c">Có mặt</th><th class="c">Làm bài</th><th class="c">Thời lượng</th><th class="c">Hình thức</th><th>Ghi chú</th></tr></thead><tbody>${rows}</tbody></table>`);
}

/** 7. Lịch giám thị. */
export function printProctorSchedule(term, rooms, { school = '' } = {}) {
  const rows = (rooms || []).map((r, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.location || '')}</td><td class="c">${r.students.length}/${r.usable_capacity}</td><td>${esc(r.proctor1_name || '—')}</td><td>${esc(r.proctor2_name || '—')}</td></tr>`).join('');
  return openPrintDoc(`Lịch phân công giám thị — ${term.title}`, `${docHeader(school, term, 'Lịch phân công giám thị')}<table><thead><tr><th class="c">STT</th><th>Phòng thi</th><th>Địa điểm</th><th class="c">Sĩ số</th><th>Giám thị 1</th><th>Giám thị 2</th></tr></thead><tbody>${rows}</tbody></table>`);
}

/** 8. In danh sách Số báo danh (3 kiểu: by_sbd | by_class | diff; chọn cột, ngày sinh mặc định tắt). */
export function printSbdList(term, students, { view = 'by_sbd', cols = null, school = '' } = {}) {
  const COLS = {
    stt: { label: 'STT', cls: 'c' },
    sbd: { label: 'Số báo danh', cls: 'c mono' },
    prev_sbd: { label: 'SBD cũ', cls: 'c mono' },
    name: { label: 'Họ và tên', cls: '' },
    dob: { label: 'Ngày sinh', cls: 'c' },
    gender: { label: 'Giới tính', cls: 'c' },
    class_name: { label: 'Lớp', cls: 'c' },
    room_name: { label: 'Phòng thi', cls: 'c' },
    seat_no: { label: 'Số chỗ', cls: 'c' },
    notes: { label: 'Ghi chú', cls: '' },
  };
  const defCols = view === 'diff'
    ? ['stt', 'prev_sbd', 'sbd', 'name', 'class_name', 'room_name', 'seat_no']
    : ['stt', 'sbd', 'name', 'class_name', 'room_name', 'seat_no', 'notes'];
  const active = (Array.isArray(cols) && cols.length ? cols : defCols).filter(c => COLS[c]);
  const list = (students || []).slice();
  if (view === 'by_class') list.sort((a, b) => String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  else list.sort((a, b) => String(a.sbd || 'zzz').localeCompare(String(b.sbd || 'zzz'), 'vi', { numeric: true }));

  const heading = view === 'by_class' ? 'Danh sách Số báo danh theo lớp'
    : view === 'diff' ? 'Bảng đối chiếu Số báo danh cũ và mới'
    : 'Danh sách Số báo danh';
  const cellVal = (r, i, c) => {
    if (c === 'stt') return String(i + 1);
    if (c === 'sbd') return esc(r.sbd || '—');
    if (c === 'prev_sbd') return esc(r.prev_sbd || '—');
    if (c === 'name') return `<b>${esc(r.name || '')}</b>`;
    if (c === 'dob') return esc(dobVi(r.dob));
    if (c === 'gender') return '';
    if (c === 'class_name') return esc(r.class_name || '');
    if (c === 'room_name') return esc(r.room_name || '');
    if (c === 'seat_no') return r.seat_no != null ? String(r.seat_no) : '';
    if (c === 'notes') return esc(r.support_note || '');
    return '';
  };
  const headRow = active.map(c => `<th class="${COLS[c].cls.includes('c') ? 'c' : ''}">${COLS[c].label}</th>`).join('');
  const bodyRows = list.map((r, i) => `<tr>${active.map(c => `<td class="${COLS[c].cls}">${cellVal(r, i, c)}</td>`).join('')}</tr>`).join('');
  return openPrintDoc(`${heading} — ${term.title}`, `${docHeader(school, term, heading, `Tổng: ${list.length} học sinh`)}<table><thead><tr>${headRow}</tr></thead><tbody>${bodyRows}</tbody></table>`);
}
