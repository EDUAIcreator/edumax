// Hộp thoại "Xuất danh sách SBD" dùng chung cho 3 tab (Số báo danh, Phòng thi, Sơ đồ chỗ ngồi) & Bản in PDF A4 — public/js/thi-sbd-export.js
import { $, api, esc, html, put, modal, toast, save } from './core.js';

const PREF_KEY = 'edumax-sbd-export-prefs-v1';
const loadPrefs = () => {
  try {
    return {
      scope: 'term', format: 'xlsx', sort: 'seat', extra_cols: [],
      font_preset: 'Arial:11', include_variant: true, include_signatures: true, school_name: '',
      ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}'),
    };
  } catch {
    return { scope: 'term', format: 'xlsx', sort: 'seat', extra_cols: [], font_preset: 'Arial:11', include_variant: true, include_signatures: true, school_name: '' };
  }
};
const savePrefs = p => { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { } };

const dlXlsx = r => {
  const bin = atob(r.xlsx), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  save(r.filename, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
};

/* ---------- In PDF: 2 tờ A4/phòng (Danh sách + Sơ đồ 4 dãy) hoặc Bản dán cửa (không mã đề) ---------- */
export function printSbdRoomPackPdf(data, { doorOnly = false } = {}) {
  const w = window.open('', '_blank');
  if (!w) { toast('Trình duyệt đang chặn cửa sổ bật lên — hãy cho phép để in PDF.', true); return false; }

  const extra = new Set(data.extra_cols || []);
  const schoolLine = data.school_name ? `<div class="sch">${esc(data.school_name.toUpperCase())}</div>` : '';
  const includeVariant = data.include_variant !== false;
  const includeSignatures = data.include_signatures !== false;
  const fontCss = data.font_family === 'Times New Roman' ? '"Times New Roman",Times,serif' : 'Arial,Helvetica,sans-serif';
  const basePt = Number(data.font_size) === 12 ? 11 : 10;
  const pages = [];

  for (const rs of (data.rooms || [])) {
    const baseName = String(rs.room_name || '').replace(/^Phòng\s+/i, '').trim() || rs.room_name;
    const proctors = [rs.proctor1_name && `Giám thị 1: ${rs.proctor1_name}`, rs.proctor2_name && `Giám thị 2: ${rs.proctor2_name}`].filter(Boolean).join(' · ');
    const sigHtml = includeSignatures ? `
      <div class="sigs">
        <div><b>GIÁM THỊ 1</b><br><i>(Ký, ghi rõ họ tên)</i><div class="sigsp"></div><b>${esc(rs.proctor1_name || '')}</b></div>
        <div><b>GIÁM THỊ 2</b><br><i>(Ký, ghi rõ họ tên)</i><div class="sigsp"></div><b>${esc(rs.proctor2_name || '')}</b></div>
      </div>` : '';

    if (doorOnly) {
      // Bản dán cửa: CHỈ STT, SBD, Họ và tên, Lớp, Ghế — KHÔNG có mã đề!
      const rowsHtml = rs.students.map((s, i) => `
        <tr>
          <td class="c">${i + 1}</td>
          <td class="c b">${esc(s.sbd)}</td>
          <td class="nm">${esc(s.name)}</td>
          <td class="c">${esc(s.class_name)}</td>
          <td class="c b">${s.seat_no ?? ''}</td>
        </tr>`).join('');
      pages.push(`
        <section class="page">
          <div class="hd">
            ${schoolLine}
            <h1>DANH SÁCH DÁN CỬA PHÒNG THI ${esc(baseName.toUpperCase())}</h1>
            <p>${esc(rs.term_title)}${rs.school_year ? ' · Năm học ' + esc(rs.school_year) : ''}</p>
            <p>Ngày giờ thi: <b>${esc(rs.exam_time)}</b> · Sĩ số: <b>${rs.students.length}</b> học sinh</p>
          </div>
          <table>
            <thead><tr><th style="width:40px">STT</th><th style="width:110px">SBD</th><th>Họ và tên</th><th style="width:90px">Lớp</th><th style="width:65px">Ghế</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="ft">${esc(data.footer)}</div>
        </section>
      `);
      continue;
    }

    // Tờ 1: Danh sách phòng đầy đủ (font >= 10pt, tên dài xuống dòng, in đen trắng rõ)
    const exCols = [
      extra.has('dob') && ['Ngày sinh', s => esc(s.dob)],
      extra.has('sign') && ['Ký tên', () => ''],
      extra.has('score') && ['Điểm', () => ''],
      extra.has('notes') && ['Ghi chú', s => esc(s.notes || '')],
    ].filter(Boolean);

    const rowsHtml = rs.students.map((s, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td class="c">${s.seat_no ?? ''}</td>
        <td class="c">${s.day ?? ''}</td>
        <td class="c">${s.ban ?? ''}</td>
        <td class="c b">${esc(s.sbd)}</td>
        <td class="nm">${esc(s.name)}</td>
        <td class="c">${esc(s.class_name)}</td>
        ${includeVariant ? `<td class="c b">${esc(s.variant_code)}</td>` : ''}
        ${exCols.map(([, fn]) => `<td class="c">${fn(s)}</td>`).join('')}
      </tr>`).join('');

    pages.push(`
      <section class="page">
        <div class="hd">
          ${schoolLine}
          <h1>PHÒNG THI ${esc(baseName.toUpperCase())}${rs.subject_name ? ' · ' + esc(rs.subject_name.toUpperCase()) : ''}</h1>
          <p>${esc(rs.term_title)}${rs.school_year ? ' · Năm học ' + esc(rs.school_year) : ''}</p>
          <p>Ngày giờ thi: <b>${esc(rs.exam_time)}</b>${proctors ? ' · ' + esc(proctors) : ''}</p>
        </div>
        <table>
          <thead><tr>
            <th style="width:34px">STT</th><th style="width:42px">Ghế</th><th style="width:40px">Dãy</th><th style="width:40px">Bàn</th>
            <th style="width:92px">SBD</th><th>Họ và tên</th><th style="width:70px">Lớp</th>${includeVariant ? '<th style="width:58px">Mã đề</th>' : ''}
            ${exCols.map(([lbl]) => `<th>${esc(lbl)}</th>`).join('')}
          </tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="sum">Tổng cộng: ${rs.students.length} học sinh</div>
        ${sigHtml}
        <div class="ft">${esc(data.footer)}</div>
      </section>
    `);

    // Tờ 2: Sơ đồ chỗ ngồi theo cấu hình phòng (bảng, bàn giám thị, cửa, các dãy)
    const colsN = Number(rs.cols_n) || 4, rowsN = Number(rs.rows_n) || 6, spd = Number(rs.seats_per_desk) || 2;
    const bySeat = new Map(rs.students.filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
    const broken = new Set((rs.broken_seats || []).map(Number));
    const doorRight = (rs.door_pos || 'right') !== 'left';
    const dOrder = [...Array(colsN).keys()];
    const kOrder = [...Array(spd).keys()];
    if (doorRight) { dOrder.reverse(); kOrder.reverse(); }

    const aislesHtml = dOrder.map(d => {
      const desks = [];
      for (let r = 0; r < rowsN; r++) {
        const pair = kOrder.map(k => {
          const no = d * (rowsN * spd) + r * spd + k + 1;
          const s = bySeat.get(no);
          if (broken.has(no)) return `<div class="seat brk">#${no}<br>Hỏng</div>`;
          if (!s) return `<div class="seat emp">#${no}</div>`;
          return `<div class="seat"><div class="st"><span>#${no}</span><b>${esc(s.variant_code)}</b></div><div class="sbd">${esc(s.sbd)}</div><div class="snm">${esc(s.name)}</div></div>`;
        }).join('');
        desks.push(`<div class="desk" style="grid-template-columns:repeat(${spd},1fr)">${pair}</div>`);
      }
      return `<div class="aisle"><div class="ah">Dãy ${d + 1}</div>${desks.join('')}</div>`;
    }).join('');

    pages.push(`
      <section class="page">
        <div class="hd">
          ${schoolLine}
          <h1>SƠ ĐỒ CHỖ NGỒI — PHÒNG ${esc(baseName.toUpperCase())}</h1>
          <p>${esc(rs.term_title)} · Ngày giờ thi: <b>${esc(rs.exam_time)}</b> · Sĩ số: <b>${rs.students.length}</b></p>
        </div>
        <div class="stage">
          <div class="box">${(rs.desk_pos || 'left') === 'left' ? 'BÀN GIÁM THỊ' : 'CỬA RA VÀO'}</div>
          <div class="board">BẢNG LỚP (${colsN} dãy × ${rowsN} bàn × ${spd} ghế)</div>
          <div class="box">${(rs.desk_pos || 'left') === 'left' ? 'CỬA RA VÀO' : 'BÀN GIÁM THỊ'}</div>
        </div>
        <div class="aisles" style="grid-template-columns:repeat(${colsN},1fr)">${aislesHtml}</div>
        ${sigHtml}
        <div class="ft">${esc(data.footer)}</div>
      </section>
    `);
  }

  w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${doorOnly ? 'Danh sách dán cửa phòng thi' : 'Danh sách SBD & Sơ đồ phòng thi'}</title><style>
    @page{size:A4 portrait;margin:10mm}
    *{box-sizing:border-box}
    body{font-family:${fontCss};font-size:${basePt}pt;color:#000;margin:0;background:#fff}
    .page{page-break-after:always;padding-bottom:6mm}
    .page:last-child{page-break-after:auto}
    .hd{text-align:center;margin-bottom:8px}
    .sch{font-size:10.5pt;font-weight:700;letter-spacing:.3px;margin-bottom:2px}
    .hd h1{font-size:13pt;margin:0 0 3px}
    .hd p{font-size:10pt;margin:2px 0;color:#222}
    table{width:100%;border-collapse:collapse;font-size:${basePt}pt}
    th,td{border:1px solid #444;padding:3.5px 5px;vertical-align:middle}
    th{background:#d6e8fa;font-weight:700;text-align:center}
    td.c{text-align:center}
    td.b{font-weight:700}
    td.nm{word-break:break-word;line-height:1.25}
    .sum{margin-top:6px;font-weight:700;font-size:${basePt}pt}
    .sigs{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:10px;text-align:center;font-size:9.5pt}
    .sigsp{height:38px}
    .stage{display:grid;grid-template-columns:1fr 2fr 1fr;gap:8px;margin:8px 0}
    .board,.box{border:1.5px solid #222;padding:5px;text-align:center;font-weight:700;font-size:9.5pt}
    .box{border-style:dashed}
    .aisles{display:grid;gap:8px}
    .aisle{display:flex;flex-direction:column;gap:5px}
    .ah{text-align:center;font-weight:700;font-size:9.5pt;background:#eee;padding:2px;border:1px solid #888}
    .desk{display:grid;gap:3px;border:1px solid #666;padding:3px;border-radius:4px}
    .seat{border:1px solid #888;padding:3px 4px;min-height:48px;font-size:8.5pt;line-height:1.2}
    .seat.emp{border-style:dashed;color:#777}
    .seat.brk{background:#eee;color:#555;text-align:center}
    .st{display:flex;justify-content:space-between;font-size:8pt}
    .sbd{font-weight:700;font-size:9.5pt;margin-top:1px}
    .snm{word-break:break-word;margin-top:1px}
    .ft{margin-top:8px;font-size:8.5pt;color:#444;font-style:italic}
  </style></head><body>${pages.join('')}<script>window.addEventListener('load',()=>window.print());</script></body></html>`);
  w.document.close();
  return true;
}

/* ---------- Hộp thoại "Xuất danh sách SBD" dùng chung 3 tab ---------- */
export function openUnifiedSbdExportModal({ terms = [], curTerm, selRoomId = '', selSessId = '', defaultScope = null, onGoto } = {}) {
  if (!curTerm) { toast('Hãy chọn một đợt thi trước.', true); return; }
  const prefs = loadPrefs();
  let scope = defaultScope || prefs.scope || 'term';
  if (scope === 'room' && !selRoomId) scope = 'term';
  let format = prefs.format || 'xlsx';
  let sort = prefs.sort || 'seat';
  let fontPreset = prefs.font_preset || 'Arial:11';
  let includeVariant = prefs.include_variant !== false;
  let includeSignatures = prefs.include_signatures !== false;
  let schoolName = prefs.school_name || '';
  let schoolEdited = !!prefs.school_name;
  const extraSet = new Set(prefs.extra_cols || []);
  const multiTermIds = new Set([curTerm.id]);
  let precheck = null;

  const dlg = modal({
    title: 'Xuất danh sách SBD theo sơ đồ phòng thi',
    wide: true,
    cancel: 'Đóng',
    ok: null,
    body: html`
      <div class="fg mb">
        <label class="f"><span>a. Phạm vi xuất</span>
          <select id="exScope">
            ${selRoomId ? html`<option value="room" ${scope === 'room' ? 'selected' : ''}>Phòng đang xem</option>` : ''}
            <option value="term" ${scope === 'term' ? 'selected' : ''}>Cả đợt thi (${curTerm.title})</option>
            ${terms.length > 1 ? html`<option value="multi" ${scope === 'multi' ? 'selected' : ''}>Nhiều đợt thi (gộp chung)</option>` : ''}
          </select>
        </label>
        <label class="f"><span>b. Định dạng</span>
          <select id="exFmt">
            <option value="xlsx" ${format === 'xlsx' ? 'selected' : ''}>Excel (.xlsx — Trang Tra SBD + mỗi phòng 1 trang)</option>
            <option value="pdf" ${format === 'pdf' ? 'selected' : ''}>PDF để in (mỗi phòng 2 tờ A4: Danh sách + Sơ đồ)</option>
          </select>
        </label>
        <label class="f"><span>c. Sắp xếp trang phòng</span>
          <select id="exSort">
            <option value="seat" ${sort === 'seat' ? 'selected' : ''}>Theo số ghế (mặc định)</option>
            <option value="sbd" ${sort === 'sbd' ? 'selected' : ''}>Theo SBD</option>
            <option value="name" ${sort === 'name' ? 'selected' : ''}>Theo tên A–Z</option>
          </select>
        </label>
      </div>

      <div id="exMultiBox" class="mb" style="display:${scope === 'multi' ? '' : 'none'}">
        <div class="sm" style="margin-bottom:4px"><b>Chọn các đợt thi cần xuất chung:</b></div>
        <div class="row wrap" style="gap:8px">
          ${terms.map(tm => html`<label class="chk" style="margin:0"><input type="checkbox" data-mt="${tm.id}" ${multiTermIds.has(tm.id) ? 'checked' : ''}><span>${tm.title}</span></label>`)}
        </div>
      </div>

      <div class="fg mb">
        <label class="f"><span>Tên trường (đầu mỗi trang phòng, để trống nếu không cần)</span>
          <input id="exSchool" type="text" maxlength="120" value="${schoolName}" placeholder="VD: TRƯỜNG THPT ...">
        </label>
        <label class="f"><span>Phông chữ & cỡ chữ</span>
          <select id="exFont">
            <option value="Arial:11" ${fontPreset === 'Arial:11' ? 'selected' : ''}>Arial 11 (mặc định)</option>
            <option value="Times New Roman:11" ${fontPreset === 'Times New Roman:11' ? 'selected' : ''}>Times New Roman 11</option>
            <option value="Times New Roman:12" ${fontPreset === 'Times New Roman:12' ? 'selected' : ''}>Times New Roman 12</option>
          </select>
        </label>
      </div>

      <div class="mb">
        <div class="sm" style="margin-bottom:4px"><b>d. Cột & trình bày trang phòng:</b></div>
        <div class="row wrap" style="gap:12px">
          <label class="chk" style="margin:0"><input type="checkbox" id="exIncVar" ${includeVariant ? 'checked' : ''}><span>Hiện cột Mã đề</span></label>
          <label class="chk" style="margin:0"><input type="checkbox" id="exIncSig" ${includeSignatures ? 'checked' : ''}><span>Chỗ ký Giám thị 1, 2</span></label>
          ${[['dob', 'Ngày sinh'], ['sign', 'Ký tên'], ['score', 'Điểm'], ['notes', 'Ghi chú']].map(([k, lbl]) =>
            html`<label class="chk" style="margin:0"><input type="checkbox" data-excol="${k}" ${extraSet.has(k) ? 'checked' : ''}><span>${lbl}</span></label>`
          )}
        </div>
      </div>

      <div id="exPreHost"><p class="mut sm">Đang kiểm tra dữ liệu trực tiếp từ máy chủ...</p></div>

      <div class="row wrap mt" style="gap:8px;justify-content:flex-end">
        <button type="button" class="btn" id="exDoorBtn">🚪 In Danh sách dán cửa phòng (không mã đề)</button>
        <button type="button" class="btn pri" id="exGoBtn">${format === 'pdf' ? '🖨 In PDF (2 tờ A4/phòng)' : '⬇ Xuất file Excel (.xlsx)'}</button>
      </div>
    `,
  });

  const buildPayload = () => {
    const [font_family, font_size_s] = String(fontPreset || 'Arial:11').split(':');
    return {
      scope,
      term_id: curTerm.id,
      term_ids: scope === 'multi' ? [...multiTermIds] : [curTerm.id],
      room_id: scope === 'room' ? selRoomId : undefined,
      session_id: scope === 'room' ? selSessId : undefined,
      sort,
      extra_cols: [...extraSet],
      school_name: schoolName,
      font_family,
      font_size: Number(font_size_s) || 11,
      include_variant: includeVariant,
      include_signatures: includeSignatures,
    };
  };

  const runPrecheck = async () => {
    const host = $('#exPreHost', dlg);
    if (!host) return;
    put(host, html`<p class="mut sm">Đang kiểm tra số liệu từng phòng...</p>`);
    try {
      precheck = await api('examSbdExportPrecheck', buildPayload());
      if (!schoolEdited && precheck?.detected_school) {
        schoolName = precheck.detected_school;
        const scIn = $('#exSchool', dlg);
        if (scIn && !scIn.value) scIn.value = schoolName;
      }
    } catch (e) {
      put(host, html`<div class="note bad">${e.message}</div>`);
      precheck = null;
      return;
    }
    put(host, html`
      ${precheck.stale_since_last_export ? html`<div class="note warn mb"><b>Sơ đồ đã thay đổi từ lần xuất trước, hãy xuất lại.</b></div>` : ''}
      ${(precheck.warnings || []).map(w => html`<div class="note ${w.blocking ? 'bad' : 'warn'} mb">${w.text}</div>`)}
      <div class="tw" style="max-height:220px;overflow:auto">
        <table>
          <thead><tr><th>Phòng</th><th>Buổi thi</th><th class="n">Sĩ số</th><th class="n">SBD</th><th class="n">Chỗ</th><th class="n">Mã đề</th><th>Cảnh báo</th></tr></thead>
          <tbody>
            ${precheck.rooms.map(r => html`
              <tr>
                <td><b>${r.room_name}</b>${precheck.multi_term ? html`<div class="mut sm">${r.term_title}</div>` : ''}</td>
                <td class="sm">${r.exam_time}</td>
                <td class="n"><b>${r.total}</b></td>
                <td class="n">${r.has_sbd}/${r.total}</td>
                <td class="n">${r.has_seat}/${r.total}</td>
                <td class="n">${r.has_code}/${r.total}</td>
                <td>
                  ${r.warnings.length ? r.warnings.map(w => html`
                    <div class="row wrap" style="gap:4px;margin-bottom:2px">
                      <span class="tag ${w.blocking ? 'bad' : 'warn'}">${w.text}</span>
                      <button type="button" class="btn min" data-fix-tab="${w.tab}" data-fix-term="${r.term_id}" data-fix-room="${r.room_id}" data-fix-sess="${r.session_id || ''}">Sửa →</button>
                    </div>
                  `) : html`<span class="tag ok">Đủ</span>`}
                </td>
              </tr>
            `)}
          </tbody>
        </table>
      </div>
      ${precheck.has_blocking ? html`
        <label class="row mt" style="gap:8px;padding:8px 10px;background:var(--bads);border-radius:8px">
          <input type="checkbox" id="exConfirmBlock">
          <span><b>Phát hiện trùng ghế hoặc trùng SBD trong cùng đợt.</b> Tôi xác nhận vẫn muốn xuất file này.</span>
        </label>
      ` : ''}
    `);
    host.querySelectorAll('[data-fix-tab]').forEach(b => b.addEventListener('click', () => {
      dlg.close();
      onGoto?.({ tab: b.dataset.fixTab, term_id: b.dataset.fixTerm, room_id: b.dataset.fixRoom, session_id: b.dataset.fixSess });
    }));
  };

  const syncPrefs = () => savePrefs({
    scope, format, sort, extra_cols: [...extraSet],
    font_preset: fontPreset, include_variant: includeVariant, include_signatures: includeSignatures, school_name: schoolName,
  });

  $('#exSchool', dlg)?.addEventListener('input', e => { schoolName = e.target.value; schoolEdited = true; syncPrefs(); });
  $('#exFont', dlg)?.addEventListener('change', e => { fontPreset = e.target.value; syncPrefs(); });
  $('#exIncVar', dlg)?.addEventListener('change', e => { includeVariant = e.target.checked; syncPrefs(); });
  $('#exIncSig', dlg)?.addEventListener('change', e => { includeSignatures = e.target.checked; syncPrefs(); });

  $('#exScope', dlg)?.addEventListener('change', e => {
    scope = e.target.value;
    const mb = $('#exMultiBox', dlg);
    if (mb) mb.style.display = scope === 'multi' ? '' : 'none';
    syncPrefs();
    runPrecheck();
  });
  $('#exFmt', dlg)?.addEventListener('change', e => {
    format = e.target.value;
    const btn = $('#exGoBtn', dlg);
    if (btn) btn.textContent = format === 'pdf' ? '🖨 In PDF (2 tờ A4/phòng)' : '⬇ Xuất file Excel (.xlsx)';
    syncPrefs();
  });
  $('#exSort', dlg)?.addEventListener('change', e => { sort = e.target.value; syncPrefs(); });
  dlg.querySelectorAll('[data-excol]').forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) extraSet.add(cb.dataset.excol); else extraSet.delete(cb.dataset.excol);
    syncPrefs();
  }));
  dlg.querySelectorAll('[data-mt]').forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) multiTermIds.add(cb.dataset.mt); else multiTermIds.delete(cb.dataset.mt);
    if (multiTermIds.size) runPrecheck();
  }));

  const doExport = async (overrideFormat = null, doorOnly = false) => {
    const confirmBlocking = !!$('#exConfirmBlock', dlg)?.checked;
    if (precheck?.has_blocking && !confirmBlocking) {
      toast('Hãy tick xác nhận bên dưới trước khi xuất file có trùng ghế / trùng SBD.', true);
      return;
    }
    const fmt = overrideFormat || (format === 'pdf' ? 'pdf_data' : 'xlsx');
    try {
      const r = await api('examSbdExportGenerate', { ...buildPayload(), format: fmt, confirm_blocking: confirmBlocking });
      if (fmt === 'pdf_data') {
        printSbdRoomPackPdf(r, { doorOnly });
      } else {
        dlXlsx(r);
        toast(`Đã xuất ${r.filename} (${r.total_students} học sinh, ${r.total_sheets} trang).`);
      }
      dlg.close();
    } catch (e) { toast(e.message, true); }
  };

  $('#exGoBtn', dlg)?.addEventListener('click', () => doExport());
  $('#exDoorBtn', dlg)?.addEventListener('click', () => doExport('pdf_data', true));

  runPrecheck();
}
