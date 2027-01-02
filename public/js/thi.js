/* ================= Danh mục "Thi" — Giao diện Đợt 1 =================
 * Giáo viên / Quản trị: 5 tab (Đợt thi, Lịch thi, Phòng thi, Số báo danh, Sơ đồ chỗ ngồi).
 * Học sinh: "Lịch thi của tôi" (chỉ thấy đợt Đã công bố của chính mình + lịch cũ).
 * Đầy đủ song ngữ VI/EN, sáng/tối, đáp ứng 360 / 390 / 1440 px. */
import { $, $$, api, esc, html, put, st, ic, modal, confirm, menu, toast, head, empty, tabs, seg, tag, opts, save, reload } from './core.js';
import { t, tStr } from './i18n.js';
import * as S from './student.js';
import { printDoorList, printSubmitSheet, printSeatingChart, printExamCards, printDeskLabels, printSchoolSchedule, printProctorSchedule, printSbdList } from './thi-print.js';
import { openUnifiedSbdExportModal } from './thi-sbd-export.js';
import { openZaloExamModal, wasExamSessionCopied } from './zalo-share.js';
import { renderStudentSeatingMap, downloadStudentSlipPng, saveExamOfflineCache, loadExamOfflineCache, fmtExamDateFull, fmtUpdatedVn, fmtCountdown, isSlipOutdated, openExamReadinessModal } from './student-exam-ui.js';

const dlXlsx = r => {
  const bin = atob(r.xlsx), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  save(r.filename, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
};
const fileToB64 = async file => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin);
};

const STATUS_TAG = s => s === 'published' ? tag(tStr('thi.st_published'), 'ok')
  : s === 'ended' ? tag(tStr('thi.st_ended'), '')
  : tag(tStr('thi.st_draft'), 'warn');
const MODE_LBL = m => tStr('thi.mode_' + (m || 'paper'));
const STEP_LBL = {
  students: 'thi.step_students',
  schedule: 'thi.step_schedule',
  sbd: 'thi.step_sbd',
  rooms: 'thi.step_rooms',
  seating: 'thi.step_seating',
};

const shortClassName = name => String(name || '').replace(/\s*[-–—]\s*[^-–—]+$/, '').trim() || String(name || '');
const fmtDateVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
const formatSessionOption = s => {
  if (!s) return '';
  const clsPart = s.scope === 'class' && s.class_names?.length
    ? s.class_names.map(shortClassName).join(', ')
    : 'Thi chung';
  return `${clsPart} · ${s.subject_name} · ${fmtDateVn(s.exam_date)} ${s.start_time}`;
};
const PAT_LBL = {
  snake: 'Theo SBD (chữ S)',
  row: 'Theo hàng ngang',
  random: 'Ngẫu nhiên',
  interleave: 'Xen kẽ lớp',
  manual: 'Đã chỉnh tay',
};

function stepsBarHtml(term) {
  if (!term?.steps) return '';
  return html`<div class="thi-steps" role="list" aria-label="${t('thi.steps_aria')}">
    ${term.steps.map((s, i) => html`<div class="thi-step ${s.ok ? 'ok' : ''} ${s.key === 'seating' ? 'clickable' : ''}" role="listitem" ${s.key === 'seating' ? 'data-a="goStep5Missing" title="Bấm để mở phòng còn thiếu chỗ hoặc mã đề"' : ''}>
      <span class="thi-step-n">${i + 1}</span>
      <div class="grow">
        <b>${t(STEP_LBL[s.key])}</b>
        <small>${s.key === 'seating'
          ? `Chỗ ngồi ${s.count}/${s.total ?? s.count} · Mã đề ${s.coded ?? 0}/${s.total ?? s.count}`
          : s.ok ? t('thi.step_done', { count: s.count })
          : s.key === 'students' ? t('thi.step_miss_students')
          : s.key === 'schedule' ? t('thi.step_miss_schedule')
          : s.key === 'sbd' ? t('thi.step_miss_sbd', { n: s.missing })
          : (s.shortSeats ? t('thi.step_short_seats', { n: s.shortSeats }) : t('thi.step_miss_rooms', { n: s.missing }))}</small>
      </div>
    </div>`)}
  </div>`;
}

/* ---------- Thẻ dự thi PNG & file lịch .ics cho Học sinh (Đợt 3) ---------- */
function downloadCardPng(studentName, tm) {
  const c = document.createElement('canvas');
  c.width = 780; c.height = 440;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fffdf9'; ctx.fillRect(0, 0, 780, 440);
  ctx.strokeStyle = '#1d4e89'; ctx.lineWidth = 6; ctx.strokeRect(12, 12, 756, 416);
  ctx.fillStyle = '#1d4e89'; ctx.fillRect(12, 12, 756, 78);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.fillText('THẺ DỰ THI · EDUMAX', 36, 54);
  ctx.font = '16px "Segoe UI", Arial, sans-serif';
  ctx.fillText(tm.title + (tm.school_year ? ' · ' + tm.school_year : ''), 36, 78);
  ctx.fillStyle = '#17212e'; ctx.font = 'bold 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Họ và tên: ' + (studentName || ''), 36, 136);
  ctx.fillStyle = '#b91c1c'; ctx.font = 'bold 34px Consolas, monospace';
  ctx.fillText('SBD: ' + (tm.sbd || '—'), 36, 186);
  ctx.fillStyle = '#17212e'; ctx.font = '20px "Segoe UI", Arial, sans-serif';
  ctx.fillText(`Lớp: ${tm.class_name || '—'}   ·   Phòng: ${tm.room_name || '—'}   ·   Chỗ: ${tm.seat_no ?? '—'}`, 36, 228);
  if (tm.location) ctx.fillText(`Địa điểm: ${tm.location}`, 36, 260);
  ctx.fillStyle = '#475569'; ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Lịch thi:', 36, 300);
  ctx.font = '15px "Segoe UI", Arial, sans-serif';
  (tm.sessions || []).slice(0, 4).forEach((s, i) => {
    ctx.fillText(`• ${s.subject_name}: ${fmtDateVn(s.exam_date)} · Có mặt ${s.arrive_time} · Làm bài ${s.start_time} (${s.duration_min}')`, 44, 326 + i * 24);
  });
  c.toBlob(blob => { if (blob) save(`the-du-thi-${tm.sbd || tm.id.slice(0, 6)}.png`, blob, 'image/png'); });
}

function downloadTermIcs(tm) {
  const pad = n => String(n).padStart(2, '0');
  const toIcsUtc = (dateStr, hm, addMin = 0) => {
    const ms = Date.parse(`${dateStr}T${hm}:00+07:00`) + addMin * 60000;
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  };
  const escIcs = s => String(s || '').replace(/[\\,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
  const evs = (tm.sessions || []).map(s => [
    'BEGIN:VEVENT',
    `UID:edumax-${tm.id}-${s.id}@edumax.id.vn`,
    `DTSTAMP:${toIcsUtc(s.exam_date, s.start_time)}`,
    `DTSTART:${toIcsUtc(s.exam_date, s.arrive_time)}`,
    `DTEND:${toIcsUtc(s.exam_date, s.start_time, Number(s.duration_min) || 60)}`,
    `SUMMARY:${escIcs(`Thi ${s.subject_name} — ${tm.title}`)}`,
    `LOCATION:${escIcs([tm.room_name, tm.location].filter(Boolean).join(' - '))}`,
    `DESCRIPTION:${escIcs(`SBD: ${tm.sbd || '—'} · Chỗ: ${tm.seat_no ?? '—'} · Làm bài: ${s.start_time} (${s.duration_min} phút)${s.notes ? ' · ' + s.notes : ''}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Sắp đến giờ thi EduMax', 'END:VALARM',
    'END:VEVENT',
  ].join('\r\n')).join('\r\n');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//EduMax//Thi//VI\r\n${evs}\r\nEND:VCALENDAR\r\n`;
  save(`lich-thi-${tm.id.slice(0, 6)}.ics`, ics, 'text/calendar;charset=utf-8');
}

function studentSeatMapHtml(tm) {
  if (!tm.room_grid || !tm.seat_no) return '';
  const rowsN = Number(tm.room_grid.rows_n) || 6, colsN = Number(tm.room_grid.cols_n) || 4, spd = Number(tm.room_grid.seats_per_desk) || 2;
  const broken = new Set(tm.room_grid.broken_seats || []);
  for (const dk of (tm.room_grid.broken_desks || [])) for (let k = 1; k <= spd; k++) broken.add((dk - 1) * spd + k);
  const doorRight = (tm.room_grid.door_pos || 'right') !== 'left';
  const dOrder = [...Array(colsN).keys()];
  const kOrder = [...Array(spd).keys()];
  if (doorRight) { dOrder.reverse(); kOrder.reverse(); }
  const colBlocks = [];
  for (const d of dOrder) {
    const desks = [];
    for (let r = 0; r < rowsN; r++) {
      const pair = [];
      for (const k of kOrder) {
        const no = d * (rowsN * spd) + r * spd + k + 1;
        const mine = no === Number(tm.seat_no);
        const brk = broken.has(no);
        pair.push(html`<div class="thi-seat ${mine ? 'sel' : brk ? 'broken' : 'empty'}" style="min-height:46px;cursor:default">
          <div class="thi-seat-top"><span>#${no}</span></div>
          ${mine ? html`<div class="thi-seat-name">${t('thi.my_seat_label')}</div>` : brk ? html`<div class="thi-seat-sub">${t('thi.seat_broken')}</div>` : ''}
        </div>`);
      }
      desks.push(html`<div class="thi-desk-pair" style="grid-template-columns:repeat(${spd},minmax(0,1fr))">${pair}</div>`);
    }
    colBlocks.push(html`<div class="thi-col"><div class="thi-col-h">Dãy ${d + 1} (${d * rowsN * spd + 1}–${(d + 1) * rowsN * spd})</div>${desks}</div>`);
  }
  const deskLeft = (tm.room_grid.desk_pos || 'left') === 'left';
  return html`<div class="mt"><h3>${t('thi.my_seat_only')} — ${tm.room_name} (${colsN} dãy × ${rowsN} bàn × ${spd} ghế)</h3>
    <div class="thi-room-canvas">
      <div class="thi-stage">${deskLeft ? html`<div class="thi-desk">${t('thi.seat_desk')}</div>` : html`<div class="thi-door">${t('thi.seat_door')}</div>`}<div class="thi-board">${t('thi.seat_board')}</div>${deskLeft ? html`<div class="thi-door">${t('thi.seat_door')}</div>` : html`<div class="thi-desk">${t('thi.seat_desk')}</div>`}</div>
      <div class="tw"><div class="thi-aisles" style="grid-template-columns:repeat(${colsN},minmax(150px,1fr))">${colBlocks}</div></div>
    </div></div>`;
}

/* ---------- Màn hình Học sinh: "Lịch thi của em" (Mục B, C, D, G2) ---------- */
async function studentThiPage(m, a, qs) {
  let d = null, offlineAt = null;
  try {
    d = await api('myExamSchedule');
    saveExamOfflineCache(d);
  } catch {
    const cached = loadExamOfflineCache();
    if (cached?.data) { d = cached.data; offlineAt = cached.saved_at; }
  }
  if (!d) {
    put(m, html`${head('Lịch thi của em', 'Không có kết nối mạng và chưa có bản lưu trên máy.')}<div class="card"><p class="mut">Hãy kết nối mạng và tải lại trang.</p></div>`);
    return {};
  }
  const terms = d.terms || [];
  const stuName = d.student_name || st.me?.name || '';
  const stuDob = d.student_dob || '';
  const srvNow = d.server_now || Date.now();

  const buildEv = (tm, s) => ({
    ...s,
    term_id: tm.id,
    term_title: tm.title,
    class_name: tm.class_name || '',
    student_name: stuName,
    student_dob: stuDob,
    sbd: tm.sbd || '',
    prev_sbd: tm.prev_sbd || '',
    room_name: s?.room_name || tm.room_name || '',
    location: s?.location || tm.location || '',
    seat_no: s?.seat_no ?? tm.seat_no ?? null,
    day: s?.day ?? tm.day ?? null,
    ban: s?.ban ?? tm.ban ?? null,
    side: s?.side || tm.side || '',
    direction: s?.direction || tm.direction || '',
    room_grid: s?.room_grid || tm.room_grid || null,
    updated: tm.updated || srvNow,
    server_now: srvNow,
  });

  put(m, html`
    ${head('Lịch thi của em', 'Chỉ hiển thị lịch thi, số báo danh và chỗ ngồi của riêng em.')}
    ${offlineAt ? html`<div class="note warn mb">Đang mất mạng — hiển thị bản lưu lúc <b>${fmtUpdatedVn(offlineAt)}</b>.</div>` : ''}
    ${terms.length ? terms.map((tm, idx) => {
      const firstEv = buildEv(tm, tm.sessions?.[0] || {});
      const sbdAria = tm.sbd ? tm.sbd.split('').join(' ') : 'chưa có';
      return html`<section class="card mb">
        <div class="row sp wrap mb" style="gap:8px">
          <div>
            <h2 style="margin:0">${tm.title}</h2>
            <p class="mut sm" style="margin:4px 0 0">${tm.school_year || ''}${tm.class_name ? ` · Lớp ${tm.class_name}` : ''}</p>
          </div>
          <div class="row wrap" style="gap:8px">
            <button type="button" class="btn pri" data-a="savePng" data-i="${idx}">Lưu phiếu dự thi</button>
            <button type="button" class="btn" data-a="saveIcs" data-i="${idx}">Thêm vào lịch điện thoại (.ics)</button>
          </div>
        </div>
        ${isSlipOutdated(tm.id, tm.updated) ? html`<div class="note warn row sp wrap mb" style="gap:8px"><span><b>Phiếu dự thi đã lưu trước đó đã cũ</b> (thông tin thi vừa được cập nhật), hãy lưu lại phiếu mới!</span><button type="button" class="btn min pri" data-a="savePng" data-i="${idx}">Lưu lại phiếu mới</button></div>` : ''}
        <div class="stu-eh-sbd-box mb">
          <span class="stu-eh-sbd-lbl">SỐ BÁO DANH</span>
          <div class="stu-eh-sbd-val" aria-label="Số báo danh ${sbdAria}">${tm.sbd || 'Thầy/cô sẽ cập nhật'}</div>
          <div class="stu-eh-pos" style="margin-top:6px">
            ${tm.seat_no != null ? `Phòng ${tm.room_name || '—'}${tm.location ? ` (${tm.location})` : ''} · Dãy ${tm.day} · Bàn ${tm.ban} · ${tm.side}` : (tm.room_name ? `Phòng ${tm.room_name} · Chưa có chỗ ngồi` : 'Thầy/cô sẽ cập nhật phòng thi')}
          </div>
        </div>
        ${tm.sessions?.length ? html`<div class="tw mb"><table><thead><tr><th>Môn thi</th><th>Ngày thi</th><th>Giờ có mặt</th><th>Giờ làm bài</th><th class="n">Thời lượng</th><th>Phòng</th><th>Ghi chú</th></tr></thead><tbody>
          ${tm.sessions.map(s => {
            const cd = !s.time_pending ? fmtCountdown(s.start_ms, srvNow) : '';
            return html`<tr>
              <td><b>${s.subject_name}</b> ${tag(s.status_label || 'Chính thức', s.is_past ? '' : s.time_pending ? 'warn' : 'ok')}</td>
              <td>${fmtExamDateFull(s.exam_date)}</td>
              <td>${s.time_pending ? html`<span class="mut">Đang xác nhận</span>` : (s.arrive_time || 'Thầy/cô sẽ cập nhật')}</td>
              <td>${s.time_pending ? html`<span class="tag warn">Giờ thi đang được xác nhận</span>` : html`<b>${s.start_time}</b>${cd ? html`<div class="mut sm">${cd}</div>` : ''}`}</td>
              <td class="n">${s.duration_min || 45} phút</td>
              <td>${s.room_name || tm.room_name || 'Thầy/cô sẽ cập nhật'}</td>
              <td class="mut sm">${s.notes || 'Thầy/cô sẽ cập nhật'}</td>
            </tr>`;
          })}
        </tbody></table></div>` : html`<p class="mut">Thầy/cô sẽ cập nhật lịch chi tiết.</p>`}
        ${renderStudentSeatingMap(firstEv)}
      </section>`;
    }) : html`<div class="card"><p class="mut">Hiện chưa có đợt thi nào được công bố cho lớp của em.</p></div>`}
  `);
  m.querySelectorAll('#stuMapStage').forEach(el => el.addEventListener('click', () => el.classList.toggle('zoomed')));
  return {
    savePng: b => { const tm = terms[+b.dataset.i]; if (tm) downloadStudentSlipPng(buildEv(tm, tm.sessions?.[0] || {})); },
    saveIcs: b => { const tm = terms[+b.dataset.i]; if (tm) downloadTermIcs(tm); },
  };
}

const isOddExamTime = hhmm => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return false;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins < 6 * 60 || mins > 18 * 60;
};

/* ---------- Lịch thi theo Tháng / Tuần / Danh sách ---------- */
function renderSessionsView(sessions, viewMode, refDate) {
  if (viewMode === 'list') {
    if (!sessions.length) return empty(tStr('thi.no_sessions'), tStr('thi.no_sessions_sub'));
    const oddSessions = sessions.filter(s => isOddExamTime(s.arrive_time) || isOddExamTime(s.start_time));
    return html`${oddSessions.length ? html`<div class="note warn mb" role="alert"><b>⚠ Cảnh báo giờ thi ngoài khung 06:00–18:00:</b> Có ${oddSessions.length} buổi thi (${oddSessions.map(s => `${(s.class_names && s.class_names.length ? s.class_names.join(', ') : s.subject_name)} — ${fmtDateVn(s.exam_date)} ${s.start_time}`).join('; ')}). Hãy bấm <b>Sửa</b> để kiểm tra lại giờ 24h nếu bị nhầm sáng/chiều.</div>` : ''}<div class="card flat desk-tbl"><div class="tw"><table><thead><tr><th>${t('thi.col_subject')}</th><th>${t('thi.col_grade')}</th><th>${t('thi.col_date')}</th><th>${t('thi.arrive')}</th><th>${t('thi.start')}</th><th class="n">${t('thi.col_dur')}</th><th>${t('thi.col_mode')}</th><th>${t('thi.col_notes')}</th><th></th></tr></thead><tbody>
      ${sessions.map(s => {
        const odd = isOddExamTime(s.arrive_time) || isOddExamTime(s.start_time);
        return html`<tr>
        <td><b>${s.subject_name}</b>${s.contest_title ? html`<small class="mut">${t('thi.linked_contest')}: ${s.contest_title}</small>` : ''}</td>
        <td>${s.scope === 'class' ? html`${tag(tStr('thi.scope_class'), 'p')} <small>${(s.class_names || []).join(', ')}</small>` : html`${tag(tStr('thi.scope_common'), '')} <small class="mut">${s.grade ? tStr('material.khoi') + ' ' + s.grade : tStr('thi.all_grades')}</small>`}</td>
        <td>${fmtDateVn(s.exam_date)}</td><td>${s.arrive_time}</td><td><b>${s.start_time}</b>${odd ? html` <div>${tag('⚠ Ngoài 06:00–18:00', 'warn')}</div>` : ''}</td><td class="n">${s.duration_min}'</td>
        <td>${tag(MODE_LBL(s.mode), s.mode === 'online' ? 'p' : '')}</td>
        <td class="mut sm">${s.notes || '—'}</td>
        <td><div class="row"><button type="button" class="btn min" data-a="zaloSess" data-i="${s.id}">Gửi Zalo</button><button type="button" class="btn min" data-a="editSess" data-i="${s.id}">${t('material.sua')}</button><button type="button" class="btn min dan" data-a="delSess" data-i="${s.id}">${t('music.xoa')}</button></div></td>
      </tr>`;
      })}
    </tbody></table></div></div>
    <div class="mob-cards">${sessions.map(s => {
      const odd = isOddExamTime(s.arrive_time) || isOddExamTime(s.start_time);
      return html`<div class="card mcard"><div class="row sp"><b class="mcard-t">${s.subject_name}</b>${tag(MODE_LBL(s.mode), s.mode === 'online' ? 'p' : '')}</div><p class="mut sm">${fmtDateVn(s.exam_date)} · <b>${s.start_time}</b> (${s.duration_min}')${s.scope === 'class' && s.class_names?.length ? ` · ${s.class_names.join(', ')}` : ''}</p>${odd ? html`<p class="sm">${tag('⚠ Ngoài 06:00–18:00 — kiểm tra giờ 24h', 'warn')}</p>` : ''}${s.notes ? html`<p class="sm">${s.notes}</p>` : ''}<div class="row"><button type="button" class="btn min" data-a="zaloSess" data-i="${s.id}">Gửi Zalo</button><button type="button" class="btn min" data-a="editSess" data-i="${s.id}">${t('material.sua')}</button><button type="button" class="btn min dan" data-a="delSess" data-i="${s.id}">${t('music.xoa')}</button></div></div>`;
    })}</div>`;
  }
  const byDate = new Map();
  for (const s of sessions) { if (!byDate.has(s.exam_date)) byDate.set(s.exam_date, []); byDate.get(s.exam_date).push(s); }
  const d0 = refDate ? new Date(refDate + 'T00:00:00+07:00') : new Date(Date.now() + 7 * 36e5);
  const days = [];
  if (viewMode === 'week') {
    const dow = (d0.getUTCDay() + 6) % 7;
    const mon = new Date(d0.getTime() - dow * 864e5);
    for (let i = 0; i < 7; i++) days.push(new Date(mon.getTime() + i * 864e5).toISOString().slice(0, 10));
  } else {
    const y = d0.getUTCFullYear(), mo = d0.getUTCMonth();
    const first = new Date(Date.UTC(y, mo, 1));
    const startOff = (first.getUTCDay() + 6) % 7;
    const gridStart = new Date(first.getTime() - startOff * 864e5);
    for (let i = 0; i < 35; i++) days.push(new Date(gridStart.getTime() + i * 864e5).toISOString().slice(0, 10));
  }
  const WDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  return html`<div class="card flat"><div class="thi-cal-head">${WDAYS.map(w => html`<div>${w}</div>`)}</div>
    <div class="thi-cal-grid">${days.map(day => {
      const list = byDate.get(day) || [];
      return html`<div class="thi-cal-cell"><div class="thi-cal-d">${day.slice(8)}/${day.slice(5, 7)}</div>
        ${list.map(s => html`<button type="button" class="thi-cal-ev" data-a="editSess" data-i="${s.id}"><b>${s.start_time} ${s.subject_name}</b><small>${s.scope === 'class' ? ((s.class_names || []).join(',') + ' · ') : (s.grade ? 'K' + s.grade + ' · ' : '')}${s.duration_min}'</small></button>`)}
      </div>`;
    })}</div></div>`;
}

/* ---------- Trang chính Giáo viên / Quản trị: 5 tab ---------- */
export async function thiPage(m, a, qs) {
  if (st.me.role === 'student') return studentThiPage(m, a, qs);
  const TABS = [
    ['dot-thi', tStr('thi.tab_terms')],
    ['lich-thi', tStr('thi.tab_schedule')],
    ['phong-thi', tStr('thi.tab_rooms')],
    ['sbd', tStr('thi.tab_sbd')],
    ['so-do', tStr('thi.tab_seating')],
  ];
  const tab = TABS.some(([k]) => k === qs.get('tab')) ? qs.get('tab') : 'dot-thi';
  const [terms, classes, subjects, contests] = await Promise.all([
    api('examTerms'),
    api('classes'),
    api('subjects'),
    api('contests'),
  ]);
  const activeClasses = classes.filter(c => !c.archived);
  let termId = qs.get('dot') || sessionStorage.getItem('edumax-thi-term') || terms[0]?.id || '';
  if (termId && !terms.some(x => x.id === termId)) termId = terms[0]?.id || '';
  if (termId) try { sessionStorage.setItem('edumax-thi-term', termId); } catch { }
  const curTerm = terms.find(x => x.id === termId) || null;
  let viewMode = qs.get('xem') || (window.innerWidth < 640 ? 'list' : 'month'), sessScopeFilter = 'all';
  let sbdPreview = null, sbdVersions = [], sbdDirty = false, sbdSort = 'sbd', sbdSaving = false;
  let sbdSelClasses = null, sbdOrder = null, sbdFormat = 'seq', sbdPrefix = '', sbdStart = 1, sbdDigits = 3, sbdStep = 1, sbdSuffix = '';
  let termSessData = null, termStuData = null, termRoomsData = null, catRooms = [], seatData = null, audit4x5 = null;
  let selRoomId = qs.get('phong') || sessionStorage.getItem('edumax-thi-room') || '';
  let selSessId = qs.get('buoi') || sessionStorage.getItem('edumax-thi-sess') || '';
  const getRoomSessionsMap = () => seatData?.room_sessions || termRoomsData?.room_sessions || termSessData?.room_sessions || {};
  const getSessionRoomsMap = () => seatData?.session_rooms || termRoomsData?.session_rooms || termSessData?.session_rooms || {};
  const syncSeatUrl = () => {
    if (!curTerm || tab !== 'so-do') return;
    try {
      if (selRoomId) sessionStorage.setItem('edumax-thi-room', selRoomId);
      if (selSessId) sessionStorage.setItem('edumax-thi-sess', selSessId);
    } catch { }
    const nextHash = `#/thi?tab=so-do&dot=${curTerm.id}${selRoomId ? '&phong=' + selRoomId : ''}${curTerm.seating_mode === 'per_session' && selSessId ? '&buoi=' + selSessId : ''}`;
    if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
  };
  let lastRoomMove = null, undoStack = [], redoStack = [], pickedSeat = null, seatWarn = '', attMode = false;
  let rotated = false, colorMode = 'variant', seatSearch = '', projectorMode = false, projShowNames = false, zoomAisle = null;
  /* Hàng đợi điểm danh offline khi mạng yếu */
  const ATT_Q_KEY = 'edumax-thi-att-queue';
  const flushAttQueue = async () => {
    let q = [];
    try { q = JSON.parse(localStorage.getItem(ATT_Q_KEY) || '[]'); } catch { q = []; }
    if (!q.length) return;
    const rem = [];
    let okN = 0;
    for (const item of q) {
      try { await api('markExamAttendance', item); okN++; } catch { rem.push(item); }
    }
    try { if (rem.length) localStorage.setItem(ATT_Q_KEY, JSON.stringify(rem)); else localStorage.removeItem(ATT_Q_KEY); } catch { }
    if (okN) toast(tStr('thi.att_synced', { n: okN }));
  };
  const onOnlineAtt = () => { flushAttQueue(); };
  addEventListener('online', onOnlineAtt);
  flushAttQueue();

  if (curTerm && (tab === 'lich-thi' || tab === 'so-do' || tab === 'phong-thi')) termSessData = await api('examTermSessions', { term_id: curTerm.id });
  if (curTerm && tab === 'sbd') {
    [termStuData, sbdVersions] = await Promise.all([
      api('examTermStudents', { term_id: curTerm.id }),
      api('examSbdVersions', { term_id: curTerm.id }),
    ]);
    const cc = termStuData.class_counts || [];
    sbdSelClasses = new Set(cc.map(c => c.class_id));
    const activeVer = sbdVersions[0] || null;
    sbdOrder = (activeVer?.order_mode && ['name_az', 'by_class', 'shuffle_in_class', 'shuffle_all', 'interleave', 'reverse', 'custom'].includes(activeVer.order_mode))
      ? activeVer.order_mode
      : (cc.length > 1 ? 'interleave' : 'shuffle_in_class');
    sbdFormat = (activeVer?.format_mode && ['seq', 'grade', 'class', 'room', 'custom'].includes(activeVer.format_mode))
      ? activeVer.format_mode
      : 'seq';
    sbdDirty = false;
    sbdPrefix = curTerm.sbd_prefix || '';
    sbdStart = curTerm.sbd_start || 1;
    sbdDigits = curTerm.sbd_digits || Math.max(3, String(termStuData.students.length || 1).length);
    sbdStep = curTerm.sbd_step || 1;
    sbdSuffix = curTerm.sbd_suffix || '';
  }
  if (curTerm && (tab === 'phong-thi' || tab === 'so-do')) {
    [termRoomsData, catRooms, audit4x5] = await Promise.all([api('examTermRooms', { term_id: curTerm.id }), api('examCatalogRooms'), api('examAuditRooms4x5x2')]);
    if (!selRoomId || !termRoomsData.rooms.some(r => r.id === selRoomId)) selRoomId = termRoomsData.rooms[0]?.id || '';
    if (selRoomId) try { sessionStorage.setItem('edumax-thi-room', selRoomId); } catch { }
    if (tab === 'so-do' && selRoomId) {
      if (curTerm.seating_mode === 'per_session') {
        const rsMap = termRoomsData?.room_sessions || termSessData?.room_sessions || {};
        const validForRoom = rsMap[selRoomId] || [];
        // Nếu URL không chỉ định ?buoi= cụ thể, hoặc buổi lưu tạm không thuộc phòng này -> tự chọn đúng buổi của phòng
        if (!qs.get('buoi') && (!selSessId || (validForRoom.length && !validForRoom.includes(selSessId)))) {
          selSessId = validForRoom[0] || termSessData?.sessions?.[0]?.id || '';
        } else if (!selSessId) {
          selSessId = validForRoom[0] || termSessData?.sessions?.[0]?.id || '';
        }
      } else {
        selSessId = '';
      }
      seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId });
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      syncSeatUrl();
    }
  }

  const goTab = (k, extra = '') => { location.hash = `#/thi?tab=${k}${curTerm ? '&dot=' + curTerm.id : ''}${extra}`; };

  const openTermForm = tm => {
    const selGrades = new Set(tm?.grades || []);
    const selClasses = new Set(tm?.class_ids || []);
    modal({
      title: tm ? tStr('thi.edit_term') : tStr('thi.new_term'),
      wide: true,
      body: html`
        <label class="f"><span>${t('thi.term_title')}</span><input name="title" value="${tm?.title || ''}" placeholder="${t('thi.term_title_ph')}" maxlength="160" required></label>
        <div class="fg">
          <label class="f"><span>${t('thi.school_year')}</span><input name="school_year" value="${tm?.school_year || '2026-2027'}" maxlength="20"></label>
          <label class="f"><span>${t('thi.start_date')}</span><input type="date" name="start_date" value="${tm?.start_date || ''}"></label>
          <label class="f"><span>${t('thi.end_date')}</span><input type="date" name="end_date" value="${tm?.end_date || ''}"></label>
          ${tm ? html`<label class="f"><span>${t('thi.status')}</span><select name="status">${opts([['draft', tStr('thi.st_draft')], ['published', tStr('thi.st_published')], ['ended', tStr('thi.st_ended')]], tm.status)}</select></label>` : ''}
        </div>
        <div class="f"><span>${t('thi.grades')}</span><div class="row">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => html`<label class="chk" style="margin:0 10px 6px 0"><input type="checkbox" name="g_${g}" ${selGrades.has(g) ? 'checked' : ''}><span>${t('material.khoi')} ${g}</span></label>`)}</div></div>
        <div class="f"><span>${t('thi.classes')}</span><div class="kl-students">${activeClasses.map(c => html`<label class="chk"><input type="checkbox" name="c_${c.id}" ${selClasses.has(c.id) ? 'checked' : ''}><span>${c.name}${c.grade ? ' (K' + c.grade + ')' : ''}</span></label>`)}</div></div>`,
      okText: tStr('common.save'),
      ok: async f => {
        const grades = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter(g => f['g_' + g]);
        const class_ids = activeClasses.filter(c => f['c_' + c.id]).map(c => c.id);
        const r = await api('saveExamTerm', { id: tm?.id, title: f.title, school_year: f.school_year, start_date: f.start_date, end_date: f.end_date, status: f.status || tm?.status || 'draft', grades, class_ids });
        try { sessionStorage.setItem('edumax-thi-term', r.id); } catch { }
        const timeChanged = s && (s.exam_date !== f.exam_date || s.start_time !== f.start_time || s.arrive_time !== f.arrive_time);
        const copiedPrev = s ? wasExamSessionCopied(s.id) : null;
        toast(tStr('thi.saved'));
        if (timeChanged && copiedPrev) {
          const oldT = copiedPrev.time || `${s.start_time} (${fmtDateVn(s.exam_date)})`;
          confirm('Lịch đã đổi, gửi tin đính chính?', `Buổi thi "${f.subject_name}" vừa đổi lịch từ ${oldT} sang ${f.start_time} (${fmtDateVn(f.exam_date)}). Bạn có muốn mở khung soạn tin đính chính gửi nhóm Zalo không?`, 'Mở tin đính chính Zalo', () => {
            openZaloExamModal({ term_id: curTerm.id, session_id: s.id, defaultTpl: 'exam_fix', oldTime: oldT, heading: 'Lịch đã đổi — Gửi tin đính chính vào Zalo' });
          });
        }
        reload();
      },
    });
  };

  const openStudentsModal = async tm => {
    const data = await api('examTermStudents', { term_id: tm.id });
    const allMyStudents = [];
    for (const c of activeClasses) {
      try {
        const det = await api('classDetail', { id: c.id });
        for (const s of det.students || []) allMyStudents.push({ id: s.id, name: s.name, username: s.username, class_id: c.id, class_name: c.name });
      } catch { }
    }
    const uniqAll = [...new Map(allMyStudents.map(x => [x.id, x])).values()];
    const inIds = new Set(data.students.map(s => s.user_id));
    const addable = uniqAll.filter(x => !inIds.has(x.id));
    const dlg = modal({
      title: `${tStr('thi.students_modal')} — ${tm.title} (${data.students.length})`,
      wide: true,
      cancel: tStr('common.close'),
      ok: null,
      body: html`
        ${addable.length ? html`<div class="row mb"><select id="addStuSel" style="flex:1">${opts([['', tStr('thi.pick_add_student')], ...addable.map(x => [x.id + '|' + x.class_id, `${x.name} (${x.class_name})`])], '')}</select><button type="button" class="btn pri min" data-a="addOne">${t('thi.add_student')}</button></div>` : ''}
        <div class="tw"><table><thead><tr><th>#</th><th>${t('thi.sbd')}</th><th>${t('teacher.ho_ten')}</th><th>${t('mobile.lop')}</th><th></th></tr></thead><tbody>
          ${data.students.map((s, i) => html`<tr><td class="n">${i + 1}</td><td class="mono">${s.sbd || '—'}</td><td><b>${s.name}</b></td><td>${s.class_name || '—'}</td><td><button type="button" class="btn min dan" data-a="rmOne" data-u="${s.user_id}">${t('thi.remove_student')}</button></td></tr>`)}
        </tbody></table></div>`,
      acts: {
        addOne: async () => {
          const val = $('#addStuSel', dlg)?.value || '';
          if (!val) return;
          const [user_id, class_id] = val.split('|');
          const r = await api('toggleExamTermStudent', { term_id: tm.id, user_id, class_id, remove: false });
          toast(r.sbd ? tStr('thi.added_with_sbd', { sbd: r.sbd }) : tStr('thi.saved'));
          dlg.close(); reload();
        },
        rmOne: async b => {
          await api('toggleExamTermStudent', { term_id: tm.id, user_id: b.dataset.u, remove: true });
          toast(tStr('thi.removed_student'));
          dlg.close(); reload();
        },
      },
    });
  };

  const openSessionForm = s => {
    if (!curTerm) return;
    const termCls = (curTerm.classes && curTerm.classes.length) ? curTerm.classes : activeClasses;
    const initScope = s?.scope === 'class' ? 'class' : 'common';
    const selCids = new Set(s?.class_ids || []);
    const dlg = modal({
      title: s ? tStr('thi.edit_session') : tStr('thi.new_session'),
      wide: true,
      body: html`
        <div class="fg">
          <label class="f"><span>${t('thi.col_subject')}</span><input name="subject_name" list="subjList" value="${s?.subject_name || ''}" required><datalist id="subjList">${subjects.map(x => html`<option value="${x.name}"></option>`)}</datalist></label>
          <label class="f"><span>${t('thi.scope_label')}</span><select name="scope" id="sessScopeSel">${opts([['common', tStr('thi.scope_common_sub')], ['class', tStr('thi.scope_class_sub')]], initScope)}</select></label>
        </div>
        <div id="sessCommonBox" style="${initScope === 'class' ? 'display:none' : ''}">
          <label class="f"><span>${t('thi.col_grade')}</span><select name="grade">${opts([['', tStr('thi.all_grades')], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => [String(g), tStr('material.khoi') + ' ' + g])], s?.grade ? String(s.grade) : '')}</select></label>
        </div>
        <div id="sessClassBox" style="${initScope === 'class' ? '' : 'display:none'}">
          <div class="f"><span>${t('thi.classes')}</span><div class="sbd-cls-chips">${termCls.map(c => html`<label class="sbd-cls-chip"><input type="checkbox" name="sc_${c.id}" ${selCids.has(c.id) ? 'checked' : ''}><span><b>${c.name}</b></span></label>`)}</div></div>
        </div>
        <div class="row wrap mb" style="gap:6px">
          <span class="mut sm">Chọn nhanh khung giờ 24h:</span>
          <button type="button" class="btn min" id="preSang">Sáng (07:15 / 07:30)</button>
          <button type="button" class="btn min" id="preChieu">Chiều (12:45 / 13:00)</button>
        </div>
        <div class="fg">
          <label class="f"><span>${t('thi.col_date')}</span><input type="date" name="exam_date" value="${s?.exam_date || curTerm.start_date || ''}" required></label>
          <label class="f"><span>${t('thi.arrive')} (24h, VD 12:45)</span><input type="text" inputmode="numeric" name="arrive_time" list="thiTimeList" value="${s?.arrive_time || '07:15'}" placeholder="12:45" pattern="[0-2][0-9]:[0-5][0-9]" required></label>
          <label class="f"><span>${t('thi.start')} (24h, VD 13:00)</span><input type="text" inputmode="numeric" name="start_time" list="thiTimeList" value="${s?.start_time || '07:30'}" placeholder="13:00" pattern="[0-2][0-9]:[0-5][0-9]" required></label>
          <label class="f"><span>${t('thi.col_dur')}</span><input type="number" name="duration_min" min="5" max="360" value="${s?.duration_min || 60}" required></label>
          <datalist id="thiTimeList"><option value="07:00"><option value="07:15"><option value="07:30"><option value="08:00"><option value="09:45"><option value="10:00"><option value="10:40"><option value="10:55"><option value="12:45"><option value="13:00"><option value="13:15"><option value="13:30"><option value="14:00"><option value="15:15"><option value="15:30"></datalist>
        </div>
        <div id="oddTimeWarn" class="note warn mb" style="display:${(isOddExamTime(s?.arrive_time) || isOddExamTime(s?.start_time)) ? '' : 'none'}">
          <b>⚠ Giờ thi nằm ngoài khung 06:00–18:00!</b> Hãy kiểm tra xem có nhập nhầm giờ chiều (ví dụ <code>12:45</code> thay vì <code>00:45</code>) không.
          <label class="chk mt" style="margin-bottom:0"><input type="checkbox" name="confirm_odd_time"><span>Tôi xác nhận đúng giờ thi ngoài 06:00–18:00 này</span></label>
        </div>
        <div class="fg">
          <label class="f"><span>${t('thi.col_mode')}</span><select name="mode">${opts([['paper', tStr('thi.mode_paper')], ['lab', tStr('thi.mode_lab')], ['online', tStr('thi.mode_online')]], s?.mode || 'paper')}</select></label>
          <label class="f"><span>${t('thi.link_contest')}</span><select name="contest_id">${opts([['', '—'], ...contests.map(c => [c.id, c.title])], s?.contest_id || '')}</select></label>
        </div>
        ${s?.contest_id ? html`<label class="chk"><input type="checkbox" name="sync_contest_time"><span>${t('thi.ask_sync_contest')}</span></label>` : ''}
        <label class="f"><span>${t('thi.col_notes')}</span><textarea name="notes" rows="2">${s?.notes || ''}</textarea></label>`,
      okText: tStr('common.save'),
      ok: async f => {
        const sc = f.scope === 'class' ? 'class' : 'common';
        const class_ids = sc === 'class' ? termCls.filter(c => f['sc_' + c.id]).map(c => c.id) : [];
        const odd = isOddExamTime(f.arrive_time) || isOddExamTime(f.start_time);
        if (odd && !f.confirm_odd_time) {
          const w = $('#oddTimeWarn', dlg);
          if (w) w.style.display = '';
          throw new Error('Giờ thi ngoài khung 06:00–18:00 — hãy kiểm tra định dạng 24h hoặc tick xác nhận để lưu.');
        }
        await api('saveExamTermSession', {
          id: s?.id,
          term_id: curTerm.id,
          subject_name: f.subject_name,
          scope: sc,
          class_ids,
          grade: sc === 'class' ? null : (f.grade || null),
          exam_date: f.exam_date,
          arrive_time: f.arrive_time,
          start_time: f.start_time,
          duration_min: Number(f.duration_min) || 60,
          mode: f.mode,
          contest_id: f.contest_id || null,
          sync_contest_time: !!f.sync_contest_time,
          confirm_odd_time: !!f.confirm_odd_time,
          notes: f.notes,
        });
        const timeChanged = s && (s.exam_date !== f.exam_date || s.start_time !== f.start_time || s.arrive_time !== f.arrive_time);
        const copiedPrev = s ? wasExamSessionCopied(s.id) : null;
        toast(tStr('thi.saved'));
        if (timeChanged && copiedPrev) {
          const oldT = copiedPrev.time || `${s.start_time} (${fmtDateVn(s.exam_date)})`;
          confirm('Lịch đã đổi, gửi tin đính chính?', `Buổi thi "${f.subject_name}" vừa đổi lịch từ ${oldT} sang ${f.start_time} (${fmtDateVn(f.exam_date)}). Bạn có muốn mở khung soạn tin đính chính gửi nhóm Zalo không?`, 'Mở tin đính chính Zalo', () => {
            openZaloExamModal({ term_id: curTerm.id, session_id: s.id, defaultTpl: 'exam_fix', oldTime: oldT, heading: 'Lịch đã đổi — Gửi tin đính chính vào Zalo' });
          });
        }
        reload();
      },
    });
    const selEl = $('#sessScopeSel', dlg);
    if (selEl) selEl.addEventListener('change', () => {
      const isCls = selEl.value === 'class';
      const cb = $('#sessCommonBox', dlg), lb = $('#sessClassBox', dlg);
      if (cb) cb.style.display = isCls ? 'none' : '';
      if (lb) lb.style.display = isCls ? '' : 'none';
    });
    const checkOdd = () => {
      const ia = dlg.querySelector('input[name="arrive_time"]')?.value || '';
      const is = dlg.querySelector('input[name="start_time"]')?.value || '';
      const w = $('#oddTimeWarn', dlg);
      if (w) w.style.display = (isOddExamTime(ia) || isOddExamTime(is)) ? '' : 'none';
    };
    dlg.querySelector('input[name="arrive_time"]')?.addEventListener('input', checkOdd);
    dlg.querySelector('input[name="start_time"]')?.addEventListener('input', checkOdd);
    const setTm = (a, st2) => { const ia = dlg.querySelector('input[name="arrive_time"]'), is = dlg.querySelector('input[name="start_time"]'); if (ia) ia.value = a; if (is) is.value = st2; checkOdd(); };
    $('#preSang', dlg)?.addEventListener('click', () => setTm('07:15', '07:30'));
    $('#preChieu', dlg)?.addEventListener('click', () => setTm('12:45', '13:00'));
  };

  const openBatchClassModal = () => {
    if (!curTerm) return;
    const termCls = (curTerm.classes && curTerm.classes.length) ? curTerm.classes : activeClasses;
    const dlg = modal({
      title: tStr('thi.batch_class_sched'),
      wide: true,
      body: html`
        <p class="mut sm" style="margin-bottom:10px">${t('thi.batch_class_help')}</p>
        <div class="fg">
          <label class="f"><span>${t('thi.col_subject')}</span><input name="subject_name" list="subjList2" required><datalist id="subjList2">${subjects.map(x => html`<option value="${x.name}"></option>`)}</datalist></label>
          <label class="f"><span>${t('thi.col_dur')}</span><input type="number" name="duration_min" min="5" max="360" value="45" required></label>
          <label class="f"><span>${t('thi.col_mode')}</span><select name="mode">${opts([['paper', tStr('thi.mode_paper')], ['lab', tStr('thi.mode_lab')], ['online', tStr('thi.mode_online')]], 'paper')}</select></label>
        </div>
        <div class="row wrap mb" style="gap:6px">
          <span class="mut sm">Áp nhanh giờ 24h cho tất cả lớp:</span>
          <button type="button" class="btn min" id="bPreSang">Sáng (07:15 / 07:30)</button>
          <button type="button" class="btn min" id="bPreChieu">Chiều (12:45 / 13:00)</button>
        </div>
        <div class="tw"><table><thead><tr><th>${t('mobile.lop')}</th><th>${t('thi.col_date')}</th><th>${t('thi.arrive')} (24h)</th><th>${t('thi.start')} (24h)</th><th>${t('thi.col_notes')}</th></tr></thead><tbody>
          ${termCls.map(c => html`<tr>
            <td><b>${c.name}</b></td>
            <td><input type="date" name="d_${c.id}" value="${curTerm.start_date || ''}" style="min-width:130px"></td>
            <td><input type="text" inputmode="numeric" name="a_${c.id}" value="07:15" pattern="[0-2][0-9]:[0-5][0-9]" style="width:82px"></td>
            <td><input type="text" inputmode="numeric" name="s_${c.id}" value="07:30" pattern="[0-2][0-9]:[0-5][0-9]" style="width:82px"></td>
            <td><input name="n_${c.id}" placeholder="Phòng / ghi chú"></td>
          </tr>`)}
        </tbody></table></div>
        <div id="batchOddWarn" class="note warn mt" style="display:none">
          <b>⚠ Có lớp có giờ thi ngoài khung 06:00–18:00.</b> Kiểm tra lại định dạng 24 giờ trước khi lưu.
          <label class="chk mt" style="margin-bottom:0"><input type="checkbox" name="confirm_odd_time"><span>Tôi xác nhận đúng các giờ thi ngoài 06:00–18:00</span></label>
        </div>`,
      okText: tStr('common.save'),
      ok: async f => {
        const items = termCls
          .filter(c => f['d_' + c.id] && f['s_' + c.id])
          .map(c => ({ class_id: c.id, exam_date: f['d_' + c.id], arrive_time: f['a_' + c.id] || f['s_' + c.id], start_time: f['s_' + c.id], notes: f['n_' + c.id] || '' }));
        const hasOdd = items.some(it => isOddExamTime(it.arrive_time) || isOddExamTime(it.start_time));
        if (hasOdd && !f.confirm_odd_time) {
          const w = $('#batchOddWarn', dlg);
          if (w) w.style.display = '';
          throw new Error('Có lớp có giờ thi ngoài 06:00–18:00 — hãy kiểm tra định dạng 24h hoặc tick xác nhận.');
        }
        const r = await api('saveExamClassSessions', { term_id: curTerm.id, subject_name: f.subject_name, duration_min: Number(f.duration_min) || 45, mode: f.mode, items, confirm_odd_time: !!f.confirm_odd_time });
        toast(tStr('thi.batch_class_done', { n: r.created }));
        reload();
      },
    });
    const setAll = (a, st2) => {
      dlg.querySelectorAll('input[name^="a_"]').forEach(el => { el.value = a; });
      dlg.querySelectorAll('input[name^="s_"]').forEach(el => { el.value = st2; });
    };
    $('#bPreSang', dlg)?.addEventListener('click', () => setAll('07:15', '07:30'));
    $('#bPreChieu', dlg)?.addEventListener('click', () => setAll('12:45', '13:00'));
  };

  const renderMain = () => {
    const termPicker = terms.length ? html`<div class="row mb thi-term-bar"><label class="thi-term-lbl"><b>${t('thi.current_term')}:</b><select class="thi-term-sel" data-change="pickTerm">${opts(terms.map(x => [x.id, `${x.title} (${x.school_year || '—'})`]), curTerm?.id || '')}</select></label>${curTerm ? STATUS_TAG(curTerm.status) : ''}${curTerm ? html`<button type="button" class="btn min" data-a="stuReady" data-i="${curTerm.id}">Sẵn sàng & Phiếu dự thi (HS)</button>` : ''}</div>` : '';
    let body = '';
    if (tab === 'dot-thi') {
      body = html`
        ${curTerm ? stepsBarHtml(curTerm) : ''}
        ${terms.length ? html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('thi.term_title')}</th><th>${t('thi.school_year')}</th><th>${t('thi.date_range')}</th><th>${t('thi.status')}</th><th></th></tr></thead><tbody>
          ${terms.map(tm => html`<tr>
            <td><b>${tm.title}</b><small class="mut">${tm.steps[0].count} ${t('class.students')} · ${tm.steps[1].count} ${t('thi.sessions_word')}</small></td>
            <td>${tm.school_year || '—'}</td>
            <td>${tm.start_date ? fmtDateVn(tm.start_date) : '—'}${tm.end_date ? ' → ' + fmtDateVn(tm.end_date) : ''}</td>
            <td>${STATUS_TAG(tm.status)}</td>
            <td><div class="row">
              <button type="button" class="btn min" data-a="editTerm" data-i="${tm.id}">${t('material.sua')}</button>
              <button type="button" class="btn min" data-a="stuTerm" data-i="${tm.id}">${t('thi.students_btn')}</button>
              ${tm.status === 'draft' ? html`<button type="button" class="btn min pri" data-a="pubTerm" data-i="${tm.id}">${t('thi.publish_btn')}</button>` : ''}
              <button type="button" class="btn min" data-a="cloneTerm" data-i="${tm.id}">${t('thi.clone')}</button>
              ${tm.status !== 'published' ? html`<button type="button" class="btn min dan" data-a="delTerm" data-i="${tm.id}">${t('music.xoa')}</button>` : ''}
            </div></td>
          </tr>`)}
        </tbody></table></div></div>` : empty(tStr('thi.empty_terms'), tStr('thi.empty_terms_sub'), html`<button type="button" class="btn pri" data-a="newTerm">${t('thi.new_term')}</button>`)}`;
    } else if (tab === 'lich-thi') {
      const conflicts = termSessData?.conflicts || [];
      const allSess = termSessData?.sessions || [];
      const sessList = sessScopeFilter === 'all' ? allSess : allSess.filter(s => s.scope === sessScopeFilter);
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${conflicts.length ? html`<div class="note bad" role="alert"><b>${t('thi.conflicts_title', { count: conflicts.length })}</b><ul>${conflicts.map(c => html`<li>${c.message}</li>`)}</ul></div>` : ''}
        <div class="row sp mb">
          <div class="row">
            ${seg([['list', tStr('thi.view_list')], ['week', tStr('thi.view_week')], ['month', tStr('thi.view_month')]], viewMode, 'view')}
            ${seg([['all', tStr('thi.scope_all')], ['common', tStr('thi.scope_common')], ['class', tStr('thi.scope_class')]], sessScopeFilter, 'sessScope')}
          </div>
          <div class="row">
            <button type="button" class="btn pri min" data-a="newSess">${ic('plus')}${t('thi.new_session')}</button>
            <button type="button" class="btn min" data-a="zaloTerm">Gửi lịch thi vào Zalo</button>
            <button type="button" class="btn min" data-a="batchClassSess">${t('thi.batch_class_sched')}</button>
            <button type="button" class="btn min" data-a="impSess">${t('thi.import_xlsx')}</button>
            <button type="button" class="btn min" data-a="expSess">${t('thi.export_xlsx')}</button>
          </div>
        </div>
        ${renderSessionsView(sessList, viewMode, curTerm.start_date)}` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    } else if (tab === 'sbd') {
      const stuAll = termStuData?.students || [];
      const classCounts = termStuData?.class_counts || [];
      const selSet = sbdSelClasses || new Set(classCounts.map(c => c.class_id));
      const filteredStu = stuAll.filter(s => selSet.size === 0 || selSet.has(s.class_id || ''));
      const selClsCount = classCounts.filter(c => selSet.has(c.class_id)).length;
      const hasRooms = !!termStuData?.has_rooms;
      const hasActivity = !!termStuData?.has_activity;
      const classFmtBlocked = sbdOrder === 'shuffle_all' || sbdOrder === 'interleave';
      if (classFmtBlocked && sbdFormat === 'class') sbdFormat = 'seq';
      if (!hasRooms && sbdFormat === 'room') sbdFormat = 'seq';
      const ORDERS = [
        ['name_az', tStr('thi.sbd_ord_name_az')],
        ['by_class', tStr('thi.sbd_ord_by_class')],
        ['shuffle_in_class', tStr('thi.sbd_ord_shuffle_in_class')],
        ['shuffle_all', tStr('thi.sbd_ord_shuffle_all')],
        ['interleave', tStr('thi.sbd_ord_interleave')],
        ['reverse', tStr('thi.sbd_ord_reverse')],
        ['custom', tStr('thi.sbd_ord_custom')],
      ];
      const FORMATS = [
        ['seq', tStr('thi.sbd_fmt_seq'), false],
        ['grade', tStr('thi.sbd_fmt_grade'), false],
        ['class', tStr('thi.sbd_fmt_class'), classFmtBlocked],
        ['room', tStr('thi.sbd_fmt_room'), !hasRooms],
        ['custom', tStr('thi.sbd_fmt_custom'), false],
      ];
      const fmtDt = ms => {
        if (!ms) return '';
        const d = new Date(ms + 7 * 36e5);
        return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
      };
      const activeVer = sbdVersions[0] || null;
      const seatStep = curTerm?.steps?.[4] || {};
      const seatedTotal = Number(seatStep.count || 0);
      const codedTotal = Number(seatStep.coded || 0);
      const missingVariants = seatedTotal > 0 && codedTotal < seatedTotal;
      const baseRows = sbdPreview ? sbdPreview.rows : filteredStu.map(s => ({ ...s, old_sbd: s.prev_sbd || '', new_sbd: s.sbd || '', pinned: s.sbd_pin }));
      const displayRows = [...baseRows].sort((a, b) => {
        if (sbdPreview) return 0; // Khi đang xem trước giữ đúng thứ tự vừa xếp/đảo
        if (sbdSort === 'name') return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
        if (sbdSort === 'class') return String(a.class_name || '').localeCompare(String(b.class_name || ''), 'vi') || String(a.new_sbd || '').localeCompare(String(b.new_sbd || ''), 'vi', { numeric: true });
        return String(a.new_sbd || 'ZZZZ').localeCompare(String(b.new_sbd || 'ZZZZ'), 'vi', { numeric: true });
      });
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${hasActivity ? html`<div class="note bad" role="alert">${t('thi.sbd_activity_lock')}</div>` : ''}
        ${missingVariants ? html`<div class="note bad row sp wrap" role="alert" style="gap:8px">
          <span><b>⚠ Chưa có mã đề (${codedTotal}/${seatedTotal}).</b> Một số chỗ ngồi chưa được gán mã đề.</span>
          <a class="btn min pri" href="#/thi?tab=so-do">Gán lại mã đề</a>
        </div>` : ''}
        ${curTerm.sbd_locked && !hasActivity ? html`<div class="note warn">${t('thi.sbd_locked_note')}</div>` : ''}

        <div class="card sbd-step-card">
          <div class="row sp mb">
            <div class="sbd-step-head" style="margin-bottom:0"><span class="sbd-step-num">1</span><h2>${t('thi.sbd_step1')}</h2></div>
            <div class="row">
              <button type="button" class="btn min" data-a="stuTerm" data-i="${curTerm.id}">${t('thi.students_btn')}</button>
              <button type="button" class="btn min pri" data-a="openSbdExport">⬇ Xuất danh sách SBD</button>
            </div>
          </div>
          <p class="mut sm" style="margin-bottom:8px"><b>${t('thi.sbd_total_sel', { n: filteredStu.length, cls: selClsCount })}</b></p>
          <div class="sbd-cls-chips">
            ${classCounts.map(c => html`<label class="sbd-cls-chip"><input type="checkbox" data-change="toggleSbdCls" data-cid="${c.class_id}" ${selSet.has(c.class_id) ? 'checked' : ''}><span><b>${c.class_name}</b> · ${c.count}</span></label>`)}
          </div>
          <label class="chk"><input type="checkbox" data-change="togglePerSubj" ${curTerm.seating_mode === 'per_session' ? 'checked' : ''}><span>${t('thi.sbd_per_subj_opt')}</span></label>
        </div>

        <div class="card sbd-step-card">
          <div class="row sp wrap mb" style="gap:8px">
            <div class="sbd-step-head" style="margin-bottom:0"><span class="sbd-step-num">2</span><h2>${t('thi.sbd_step2')}</h2></div>
            ${sbdDirty || sbdPreview ? tag('Chưa lưu', 'warn') : ''}
          </div>
          ${activeVer ? html`<div class="note ok mb" style="padding:10px 12px"><b>Đang dùng:</b> Lần ${activeVer.ver_no}, ${activeVer.order_label || activeVer.order_mode}, lúc ${fmtDt(activeVer.created_at)} (${activeVer.format_label || activeVer.format_mode})</div>` : ''}
          <div class="sbd-step2-grid">
            <div>
              <p class="mut sm" style="margin-bottom:6px"><b>${t('thi.sbd_order_title')}</b></p>
              <div class="sbd-opt-grid">
                ${ORDERS.map(([k, lbl]) => html`<label class="sbd-opt ${sbdOrder === k ? 'on' : ''}"><input type="radio" name="sbdOrd" value="${k}" data-change="pickSbdOrder" ${sbdOrder === k ? 'checked' : ''}><span>${lbl}</span></label>`)}
              </div>
            </div>
            <div>
              <p class="mut sm" style="margin-bottom:6px"><b>${t('thi.sbd_format_title')}</b></p>
              <div class="sbd-opt-grid">
                ${FORMATS.map(([k, lbl, dis]) => html`<label class="sbd-opt ${sbdFormat === k ? 'on' : ''} ${dis ? 'dis' : ''}"><input type="radio" name="sbdFmt" value="${k}" data-change="pickSbdFmt" ${sbdFormat === k ? 'checked' : ''} ${dis ? 'disabled' : ''}><span>${lbl}</span></label>`)}
              </div>
            </div>
          </div>
          ${sbdFormat === 'custom' || sbdFormat === 'seq' || sbdFormat === 'grade' ? html`<div class="fg">
            ${sbdFormat === 'custom' ? html`<label class="f"><span>${t('thi.sbd_prefix')}</span><input id="sbdPref" value="${sbdPrefix}" placeholder="vd K10-" maxlength="12"></label>` : ''}
            <label class="f"><span>${t('thi.sbd_start')}</span><input id="sbdStart" type="number" min="1" value="${sbdStart}"></label>
            <label class="f"><span>${t('thi.sbd_digits')}</span><input id="sbdDigits" type="number" min="1" max="12" value="${sbdDigits}"></label>
            ${sbdFormat === 'custom' ? html`<label class="f"><span>${t('thi.sbd_step_n')}</span><input id="sbdStep" type="number" min="1" max="1000" value="${sbdStep}"></label><label class="f"><span>${t('thi.sbd_suffix')}</span><input id="sbdSuffix" value="${sbdSuffix}" maxlength="12"></label>` : ''}
          </div>` : ''}
          <div class="row">
            <button type="button" class="btn pri" data-a="sbdShuffle" ${hasActivity ? 'disabled' : ''}>Xem trước (chưa lưu)</button>
            <button type="button" class="btn" data-a="impSbd" ${hasActivity ? 'disabled' : ''}>${t('thi.sbd_import')}</button>
          </div>
        </div>

        <div class="card sbd-step-card sbd-safe-foot">
          <div class="row sp wrap mb" style="gap:8px">
            <div class="sbd-step-head" style="margin-bottom:0"><span class="sbd-step-num">3</span><h2>${t('thi.sbd_step3')}</h2></div>
            <div class="row wrap" style="gap:6px">
              ${!sbdPreview ? html`<select data-change="pickSbdSort" aria-label="Sắp xếp bảng SBD" style="width:auto">
                <option value="sbd" ${sbdSort === 'sbd' ? 'selected' : ''}>Xếp theo SBD</option>
                <option value="name" ${sbdSort === 'name' ? 'selected' : ''}>Xếp theo tên</option>
                <option value="class" ${sbdSort === 'class' ? 'selected' : ''}>Xếp theo lớp</option>
              </select>` : html`
                <button type="button" class="btn" data-a="sbdReshuffle" ${hasActivity || sbdSaving ? 'disabled' : ''}>Đảo lại (xem trước)</button>
                <button type="button" class="btn pri" data-a="sbdApply" ${hasActivity || sbdSaving || sbdPreview.digitsWarning ? 'disabled' : ''}>${sbdSaving ? 'Đang lưu...' : 'Lưu số mới'}</button>
              `}
            </div>
          </div>
          ${sbdPreview ? html`
            ${sbdPreview.digitsWarning ? html`<div class="note bad" role="alert">${sbdPreview.digitsWarning}</div>` : ''}
            ${sbdPreview.order_mode === 'interleave' ? html`<div class="note ${sbdPreview.sameClassPairs > 0 ? 'warn' : 'ok'}">${sbdPreview.sameClassPairs > 0 ? t('thi.sbd_same_cls_warn', { n: sbdPreview.sameClassPairs, min: sbdPreview.minPossiblePairs }) : t('thi.sbd_same_cls_ok')}</div>` : ''}
            <div class="sbd-pv-strip">
              <div><b>${t('thi.sbd_first_last', { first: sbdPreview.first5.map(x => x.new_sbd).join(', '), last: sbdPreview.last5.map(x => x.new_sbd).join(', ') })}</b></div>
              <small class="mut mono">${t('thi.sbd_seed_lbl', { code: sbdPreview.shuffle_code })}</small>
            </div>` : ''}

          <div class="tw sbd-desk-tbl"><table id="sbdTbl"><thead><tr><th class="n">#</th><th>${t('teacher.ho_ten')}</th><th>${t('mobile.lop')}</th><th>${t('thi.sbd_old_col')}</th><th>${t('thi.sbd_new_col')}</th><th>${t('thi.sbd_pin')}</th></tr></thead><tbody>
            ${displayRows.length ? displayRows.map((r, i) => html`<tr data-uid="${r.user_id}" draggable="${sbdPreview && sbdOrder === 'custom'}">
              <td class="n mut">${i + 1}</td>
              <td><b>${r.name}</b></td>
              <td>${r.class_name || '—'}</td>
              <td class="mono mut">${r.old_sbd || '—'}</td>
              <td>${r.new_sbd ? html`<span class="sbd-pill">${r.new_sbd}</span>` : html`<span class="mut">—</span>`}</td>
              <td><button type="button" class="btn min" data-a="pinSbd" data-u="${r.user_id}" data-v="${r.pinned ? 0 : 1}" title="${t('thi.sbd_pin')}">${r.pinned ? '🔒' : '🔓'}</button></td>
            </tr>`) : html`<tr><td colspan="6" class="mut">${t('thi.step_miss_students')}</td></tr>`}
          </tbody></table></div>

          <div class="sbd-cards-m">
            ${displayRows.map((r, i) => html`<div class="sbd-m-card">
              <div><b>${i + 1}. ${r.name}</b><div class="mut sm">${r.class_name || '—'}${r.old_sbd && r.old_sbd !== r.new_sbd ? ` · ${tStr('thi.sbd_old_col')}: ${r.old_sbd}` : ''}</div></div>
              <div class="row" style="gap:6px">${r.new_sbd ? html`<span class="sbd-pill">${r.new_sbd}</span>` : html`<span class="mut">—</span>`}<button type="button" class="btn min" data-a="pinSbd" data-u="${r.user_id}" data-v="${r.pinned ? 0 : 1}">${r.pinned ? '🔒' : '🔓'}</button></div>
            </div>`)}
          </div>

          ${sbdVersions.length ? html`<div class="mt"><h3>Lịch sử các lần cấp SBD</h3><div class="tw"><table><thead><tr><th>Phiên bản</th><th>Kiểu xếp &amp; định dạng</th><th>Người thao tác</th><th>Thời gian cấp số</th><th>Thao tác</th></tr></thead><tbody>
            ${sbdVersions.map((v, vi) => html`<tr><td><b>Lần ${v.ver_no}</b>${vi === 0 ? html` ${tag('Đang dùng', 'ok')}` : ''}</td><td class="sm">${v.summary}</td><td>${v.created_name || '—'}</td><td class="sm mut">${fmtDt(v.created_at)}</td><td>${vi === 0 ? html`<span class="mut sm">Bản hiện tại</span>` : html`<button type="button" class="btn min" data-a="restoreSbd" data-i="${v.id}" data-n="${v.ver_no}" ${hasActivity ? 'disabled' : ''}>Khôi phục</button>`}</td></tr>`)}
          </tbody></table></div></div>` : ''}
        </div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    } else if (tab === 'phong-thi') {
      const rd = termRoomsData;
      const rooms = rd?.rooms || [];
      const warns = rd?.warnings || [];
      const totalStus = curTerm?.steps?.[0]?.count || 0;
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${audit4x5?.draftRooms?.length ? html`<div class="note warn">${t('thi.audit_4x5_draft', { n: audit4x5.draftRooms.length, list: audit4x5.draftRooms.map(x => `${x.term_title}: ${x.name}`).join(', ') })} <button type="button" class="btn min pri" data-a="upgrade4x6">${t('thi.audit_4x5_btn')}</button></div>` : ''}
        ${audit4x5?.publishedRooms?.length ? html`<div class="note">${t('thi.audit_4x5_pub', { n: audit4x5.publishedRooms.length, list: audit4x5.publishedRooms.map(x => `${x.term_title}: ${x.name}`).join(', ') })}</div>` : ''}
        ${rd?.shortSeats ? html`<div class="note bad" role="alert">${t('thi.rooms_short_warn', { n: rd.shortSeats })}</div>` : ''}
        ${warns.length ? html`<div class="note warn" role="alert"><ul>${warns.map(w => html`<li>${w.message}</li>`)}</ul></div>` : ''}
        ${rd?.suggestBalance ? html`<div class="note">${t('thi.rooms_balance_hint')} <button type="button" class="btn min pri" data-a="balanceRooms">${t('thi.rooms_balance_btn')}</button></div>` : ''}
        <div class="card">
          <h2>${t('thi.rooms_auto_title')}</h2>
          ${rd?.perClassOnly ? html`<div class="note ok" style="margin-bottom:10px">${t('thi.rooms_per_class_note')}</div>` : ''}
          ${totalStus > 0 ? html`<p class="mut sm" style="margin-bottom:10px">${t('thi.rooms_preview_need', { total: totalStus, r24: Math.ceil(totalStus / 24), r48: Math.ceil(totalStus / 48) })}</p>` : ''}
          <div class="fg">
            <label class="f"><span>${t('thi.rooms_max')} (1–48)</span><input id="rmMax" type="number" min="1" max="48" value="24"></label>
            <label class="f"><span>${t('thi.rooms_mode')}</span><select id="rmMode" ${rd?.perClassOnly ? 'disabled' : ''}>${opts(rd?.perClassOnly ? [['class', tStr('thi.rmode_class')]] : [['class', tStr('thi.rmode_class')], ['sbd', tStr('thi.rmode_sbd')], ['mix', tStr('thi.rmode_mix')]], rd?.hasPerClass ? 'class' : 'sbd')}</select></label>
          </div>
          <div class="row mb" style="gap:6px">
            <button type="button" class="btn min" data-a="presetMax" data-v="24">24 em (1 em/bàn · mặc định)</button>
            <button type="button" class="btn min" data-a="presetMax" data-v="36">36 em (12 bàn đầu đôi)</button>
            <button type="button" class="btn min" data-a="presetMax" data-v="48">48 em (2 em/bàn · tối đa)</button>
          </div>
          <div class="row">
            <button type="button" class="btn pri" data-a="autoRooms">${t('thi.rooms_assign_btn')}</button>
            <button type="button" class="btn" data-a="roomsByClass">${t('thi.rooms_by_class_btn')}</button>
            ${rooms.length ? html`<button type="button" class="btn" data-a="applyTpl">${t('thi.rooms_apply_tpl')}</button>` : ''}
            <button type="button" class="btn" data-a="addRoom">${ic('plus')}${t('thi.rooms_add')}</button>
            <button type="button" class="btn" data-a="catRooms">${t('thi.rooms_catalog')} (${catRooms.length})</button>
            ${lastRoomMove ? html`<button type="button" class="btn" data-a="undoMove">${t('thi.room_undo_move')}</button>` : ''}
            <button type="button" class="btn" data-a="printMenu">${t('thi.print_menu')}</button>
            <button type="button" class="btn pri" data-a="openSbdExport">⬇ Xuất danh sách SBD</button>
          </div>
        </div>
        ${rooms.length ? html`<div class="grid">${rooms.map(r => html`<article class="card">
          <div class="row sp"><div><h3>${r.name} ${r.is_support ? tag(tStr('thi.room_support'), 'p') : ''}</h3><small class="mut">${r.location ? r.location + ' · ' : ''}${r.students.length}/${r.usable_capacity} ${t('class.students')} · ${r.cols_n}×${r.rows_n}×${r.seats_per_desk}${r.broken_seats.length || (r.broken_desks || []).length ? ` · ${r.broken_seats.length + (r.broken_desks || []).length * r.seats_per_desk} ${tStr('thi.seat_broken')}` : ''}</small></div>
            <div class="row"><button type="button" class="btn min" data-a="editRoom" data-i="${r.id}">${t('material.sua')}</button><button type="button" class="btn min" data-a="goSeat" data-i="${r.id}">${t('thi.tab_seating')}</button><button type="button" class="btn min dan" data-a="delRoom" data-i="${r.id}">${t('music.xoa')}</button></div>
          </div>
          <p class="mut sm mt" style="margin-bottom:8px">${t('thi.room_p1')}: <b>${r.proctor1_name || '—'}</b> · ${t('thi.room_p2')}: <b>${r.proctor2_name || '—'}</b></p>
          ${r.students.length ? html`<div class="tw" style="max-height:220px;overflow:auto"><table><thead><tr><th>${t('thi.sbd')}</th><th>${t('teacher.ho_ten')}</th><th>${t('mobile.lop')}</th><th></th></tr></thead><tbody>
            ${r.students.map(s => html`<tr><td class="mono">${s.sbd || '—'}</td><td>${s.name}${s.support_note ? html`<small class="mut">${s.support_note}</small>` : ''}</td><td>${s.class_name || '—'}</td><td><button type="button" class="btn min" data-a="moveStu" data-u="${s.user_id}" data-r="${r.id}">${t('thi.room_move')}</button></td></tr>`)}
          </tbody></table></div>` : html`<p class="mut sm">${t('thi.seat_empty')}</p>`}
        </article>`)}</div>` : empty(tStr('thi.tab_rooms'), tStr('thi.rooms_auto_title'))}` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    } else {
      const rooms = termRoomsData?.rooms || [];
      const rm = seatData?.room || null;
      const seats = seatData?.seats || [];
      const bySeat = new Map(seats.filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
      const rowsN = rm ? (Number(rm.rows_n) || 6) : 6;
      const colsN = rm ? (Number(rm.cols_n) || 4) : 4;
      const spd = rm ? (Number(rm.seats_per_desk) || 2) : 2;
      const broken = new Set(rm?.broken_seats || []);
      for (const dk of (rm?.broken_desks || [])) for (let k = 1; k <= spd; k++) broken.add((dk - 1) * spd + k);
      const conflictSet = new Set(seatData?.variantConflictSeats || []);
      const distinctVars = [...new Set(seats.map(s => s.variant_code).filter(Boolean))].sort();
      const varMap = new Map(distinctVars.map((v, i) => [v, i % 4]));
      const distinctCls = [...new Set(seats.map(s => s.class_name).filter(Boolean))].sort();
      const clsMap = new Map(distinctCls.map((c, i) => [c, i % 6]));
      const qSearch = seatSearch.trim().toLowerCase();
      const isCompact = !projectorMode && zoomAisle === null && window.innerWidth <= 600;
      const attCnt = seatData?.attendanceCounts || { present: 0, absent: 0, late: 0, total: seats.length };
      const ATT_TAG = s => s?.attendance === 'present' ? tag(tStr('thi.att_present'), 'ok')
        : s?.attendance === 'absent' ? tag(tStr('thi.att_absent'), 'bad')
        : s?.attendance === 'late' ? tag(tStr('thi.att_late'), 'warn') : '';

      // Mặc định nhìn từ cuối lớp lên bảng: cửa bên phải -> Dãy 4..Dãy 1 từ trái sang phải, ghế số nhỏ (k=0) ở phía cửa (bên phải)
      const doorRight = (rm?.door_pos || 'right') !== 'left';
      const dOrder = [...Array(colsN).keys()];
      const rOrder = [...Array(rowsN).keys()];
      const kOrder = [...Array(spd).keys()];
      if (doorRight) { dOrder.reverse(); kOrder.reverse(); }
      if (rotated) { dOrder.reverse(); rOrder.reverse(); kOrder.reverse(); }

      const buildAisleBlocks = (forProj = false) => {
        const blocks = [];
        for (const d of dOrder) {
          if (!forProj && zoomAisle !== null && zoomAisle !== d) continue;
          const desks = [];
          for (const r of rOrder) {
            const pair = [];
            for (const k of kOrder) {
              const no = d * (rowsN * spd) + r * spd + k + 1;
              const isBroken = broken.has(no), s = bySeat.get(no);
              let colorCls = '';
              if (!isBroken && s) {
                if (colorMode === 'variant' && s.variant_code && varMap.has(s.variant_code)) colorCls = 'v' + varMap.get(s.variant_code);
                else if (colorMode === 'class' && s.class_name && clsMap.has(s.class_name)) colorCls = 'c' + clsMap.get(s.class_name);
                else if (colorMode === 'att' && s.attendance) colorCls = 'att-' + s.attendance;
              }
              const isMatch = !!(qSearch && s && (String(s.name || '').toLowerCase().includes(qSearch) || String(s.sbd || '').toLowerCase().includes(qSearch)));
              const isWarn = !isBroken && conflictSet.has(no);
              const cls = [
                'thi-seat',
                forProj ? 'thi-proj-seat' : '',
                isBroken ? 'broken' : s ? (s.locked ? 'locked' : colorCls) : 'empty',
                pickedSeat === no ? 'sel' : '',
                isWarn ? 'v-warn' : '',
                isMatch ? 'match' : '',
              ].filter(Boolean).join(' ');
              const tip = s ? `#${no} · ${s.sbd || '—'} · ${s.name}${s.class_name ? ' (' + s.class_name + ')' : ''}${s.variant_code ? ' · Mã ' + s.variant_code : ''}` : `#${no}`;
              const shortSbd = s?.sbd || '';
              if (forProj) {
                pair.push(html`<div class="${cls}" title="${tip}">
                  <div class="thi-seat-top"><span class="thi-seat-no">${no}</span>${s?.variant_code ? html`<span class="thi-var-badge mono">${s.variant_code}</span>` : ''}</div>
                  ${isBroken ? html`<div class="thi-seat-sub">${t('thi.seat_broken')}</div>` : s ? html`<div class="mono thi-seat-sbd">${s.sbd || '—'}</div>${projShowNames ? html`<div class="thi-seat-name">${s.name}</div>` : ''}` : ''}
                </div>`);
              } else {
                pair.push(html`<div class="${cls}" data-seat="${no}" title="${tip}" draggable="${!attMode && !isBroken && !!s && !s.locked && !isCompact}">
                  <div class="thi-seat-top"><span class="thi-seat-no">${no}</span><span style="display:inline-flex;align-items:center;gap:2px">${s?.variant_code ? html`<span class="thi-var-badge mono">${s.variant_code}</span>` : ''}${!attMode && s ? html`<button type="button" class="thi-lock-btn" data-lock="${s.user_id}" data-v="${s.locked ? 0 : 1}" title="${s.locked ? tStr('thi.seat_unlocked') : tStr('thi.seat_locked')}">${s.locked ? '🔒' : '🔓'}</button>` : ''}</span></div>
                  ${isBroken ? html`<div class="thi-seat-sub">${t('thi.seat_broken')}</div>` : s ? html`<div><div class="mono thi-seat-sbd">${shortSbd}</div><div class="thi-seat-name">${s.name}</div><div class="thi-seat-sub">${shortClassName(s.class_name)}</div>${ATT_TAG(s)}</div>` : ''}
                </div>`);
              }
            }
            desks.push(html`<div class="thi-desk-wrap"><span class="thi-desk-lbl">B${r + 1}</span><div class="thi-desk-pair" style="grid-template-columns:repeat(${spd},minmax(0,1fr))">${pair}</div></div>`);
          }
          blocks.push(html`<div class="thi-col" data-aisle="${d}"><div class="thi-col-h">Dãy ${d + 1} <small>(${d * rowsN * spd + 1}–${(d + 1) * rowsN * spd})</small></div>${desks}</div>`);
        }
        return blocks;
      };

      const doorLbl = tStr('thi.seat_door') + ' (' + tStr('thi.pos_' + (rm?.door_pos || 'right')) + ')';
      const deskLbl = tStr('thi.seat_desk');
      const leftStg = (rm?.desk_pos || 'left') === 'left' ? html`<div class="thi-desk">${deskLbl}</div>` : html`<div class="thi-door">${doorLbl}</div>`;
      const rightStg = (rm?.desk_pos || 'left') === 'left' ? html`<div class="thi-door">${doorLbl}</div>` : html`<div class="thi-desk">${deskLbl}</div>`;
      const stageHtml = html`<div class="thi-stage ${rotated ? 'bottom' : ''}">${rotated ? rightStg : leftStg}<div class="thi-board">${t('thi.seat_board')} · ${colsN}×${rowsN}×${spd}</div>${rotated ? leftStg : rightStg}</div>`;

      const allSessions = termSessData?.sessions || [];
      const rsMap = getRoomSessionsMap();
      const srMap = getSessionRoomsMap();
      const curSessObj = allSessions.find(s => s.id === selSessId) || null;
      const curSessLbl = curSessObj ? formatSessionOption(curSessObj) : '';
      const isMismatch = !!seatData?.sessionMismatch;
      const sugSessObj = allSessions.find(s => s.id === seatData?.suggestedSessionId) || null;
      const visibleRooms = (curTerm.seating_mode === 'per_session' && selSessId && (srMap[selSessId] || []).length)
        ? rooms.filter(r => (srMap[selSessId] || []).includes(r.id) || r.id === selRoomId)
        : rooms;
      const patUsed = seatData?.patternUsed || '';
      const patBadgeText = patUsed ? (PAT_LBL[patUsed] || patUsed) : 'Chưa rõ kiểu xếp';
      const varsDefault = seatData?.variantsUsed || '101, 102, 103, 104';

      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${seatData?.mixedClasses ? html`<div class="note warn" role="alert">${t('thi.seat_mixed_warn', { n: seatData.classNamesInRoom.length, list: seatData.classNamesInRoom.join(', ') })} <button type="button" class="btn min pri" data-a="splitByClass">${t('thi.seat_split_class_btn')}</button></div>` : ''}
        ${seatData?.overCapacity ? html`<div class="note bad" role="alert">${t('thi.rooms_short_warn', { n: seatData.overCapacity })}</div>` : ''}
        ${seatWarn ? html`<div class="note warn">${seatWarn}</div>` : ''}
        ${rm && !isMismatch && projectorMode ? html`<div class="thi-proj-wrap">
          <div class="row sp mb">
            <div><h2 style="margin:0">${rm.name} — ${curTerm.title}</h2><small class="mut">${curSessLbl ? curSessLbl + ' · ' : ''}${rotated ? t('thi.seat_view_proctor') : t('thi.seat_view_back')}</small></div>
            <div class="row">
              <label class="chk" style="margin:0"><input type="checkbox" data-change="toggleProjNames" ${projShowNames ? 'checked' : ''}><span>${t('thi.seat_proj_names')}</span></label>
              <button type="button" class="btn min" data-a="rotateSeat">${t('thi.seat_rotate')}</button>
              <button type="button" class="btn pri" data-a="closeProj">${t('common.close')}</button>
            </div>
          </div>
          <div class="thi-room-canvas">
            ${!rotated ? stageHtml : ''}
            <div class="thi-aisles" style="grid-template-columns:repeat(${colsN},minmax(0,1fr))">${buildAisleBlocks(true)}</div>
            ${rotated ? stageHtml : ''}
          </div>
        </div>` : ''}
        <div class="card">
          <div class="thi-toolbar">
            <div class="row wrap">
              <select data-change="pickRoom" style="width:auto;min-width:155px;font-weight:700">${opts(visibleRooms.map(r => [r.id, `${r.name} (${r.students.length})`]), selRoomId)}</select>
              ${!isMismatch ? seg([['edit', tStr('thi.edit_mode')], ['att', tStr('thi.att_mode')]], attMode ? 'att' : 'edit', 'attToggle') : ''}
              ${curTerm.seating_mode === 'per_session' && allSessions.length ? html`<select data-change="pickSess" style="width:auto;max-width:340px">${opts(allSessions.map(s => [s.id, formatSessionOption(s)]), selSessId)}</select>` : ''}
            </div>
            <div class="row wrap">
              ${undoStack.length ? html`<button type="button" class="btn min" data-a="undoSeat">${t('thi.seat_undo')}</button>` : ''}
              ${redoStack.length ? html`<button type="button" class="btn min" data-a="redoSeat">${t('thi.seat_redo')}</button>` : ''}
              ${rm && !isMismatch ? html`<button type="button" class="btn min" data-a="rotateSeat">${t('thi.seat_rotate')}</button>
                <button type="button" class="btn min" data-a="openProj">${t('thi.seat_projector')}</button>
                <button type="button" class="btn min" data-a="openSbdExport">⬇ Xuất danh sách SBD</button>
                <button type="button" class="btn min pri" data-a="printSeatMenu">${t('thi.print_seat')}</button>` : ''}
            </div>
          </div>
          ${rm && isMismatch ? html`
            <div class="note warn mt" style="padding:18px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
              <div>
                <b style="font-size:1.05rem">Phòng này không thi buổi này</b>
                <div class="mut sm mt">Phòng <b>${rm.name}</b> không có lịch thi ở buổi <b>${curSessLbl || 'đang chọn'}</b>.${sugSessObj ? html` Buổi thi đúng của phòng này là <b>${formatSessionOption(sugSessObj)}</b>.` : ''}</div>
              </div>
              ${sugSessObj ? html`<button type="button" class="btn pri" data-a="openCorrectSess" data-i="${sugSessObj.id}">Mở đúng buổi →</button>` : ''}
            </div>
          ` : rm ? html`
          <div class="thi-subbar">
            <div class="row wrap">
              ${seg([['variant', tStr('thi.seat_color_variant')], ['class', tStr('thi.seat_color_class')], ['att', tStr('thi.seat_color_att')]], colorMode, 'seatColor')}
              <span class="thi-att-pill">${t('thi.seat_att_bar', { present: attCnt.present, total: attCnt.total, late: attCnt.late, absent: attCnt.absent })}</span>
              <span class="badge ${patUsed === 'manual' ? 'warn' : ''}" title="Kiểu xếp thực tế của sơ đồ hiện tại">Kiểu xếp: <b>${patBadgeText}</b></span>
            </div>
            <input id="seatSearchIn" type="search" value="${seatSearch}" placeholder="${t('thi.seat_search_ph')}" style="max-width:220px;min-height:36px;padding:6px 10px">
          </div>
          <div class="thi-arrange-bar">
            <select id="seatPat" aria-label="${t('thi.seat_pattern')}">${opts([['snake', tStr('thi.pat_snake')], ['row', tStr('thi.pat_row')], ['random', tStr('thi.pat_random')], ['interleave', tStr('thi.pat_interleave')]], ['snake', 'row', 'random', 'interleave'].includes(patUsed) ? patUsed : 'snake')}</select>
            <input id="seatVars" value="${varsDefault}" aria-label="${t('thi.seat_variants')}" style="width:155px" placeholder="101, 102, 103, 104">
            <button type="button" class="btn pri min" data-a="arrangeSeats">${t('thi.seat_arrange')}</button>
            <button type="button" class="btn min" data-a="assignVariantsOnly" title="Giữ nguyên chỗ ngồi, chỉ gán mã đề không trùng cạnh/trước sau/qua lối đi">Chỉ gán mã đề</button>
            ${seg([['shared', tStr('thi.seat_mode_shared')], ['per_session', tStr('thi.seat_mode_session')]], curTerm.seating_mode || 'shared', 'seatMode')}
            <small class="mut" style="margin-left:auto">${rotated ? t('thi.seat_view_proctor') : t('thi.seat_view_back')}</small>
          </div>
          ${zoomAisle !== null ? html`<div class="row mb"><button type="button" class="btn min pri" data-a="unzoomAisle">${t('thi.seat_zoom_all')}</button></div>` : (isCompact ? html`<p class="mut sm" style="margin-bottom:8px">${t('thi.seat_mobile_hint')}</p>` : '')}
          <div class="thi-scroll-hint">← Kéo ngang trong khung để xem đủ ${colsN} dãy →</div>
          <div class="thi-room-canvas">
            ${!rotated ? stageHtml : ''}
            <div class="tw thi-seat-tw"><div class="thi-aisles ${isCompact ? 'compact' : ''} ${zoomAisle !== null ? 'zoomed' : ''}" id="seatGrid" style="grid-template-columns:repeat(${zoomAisle !== null ? 1 : colsN},minmax(${isCompact ? '0' : '150px'},1fr))">${buildAisleBlocks(false)}</div></div>
            ${rotated ? stageHtml : ''}
          </div>
          <p class="mut sm mt" style="margin-bottom:0">${t('thi.seat_hint')}</p>` : html`<p class="mut">${t('thi.step_miss_rooms', { n: curTerm.steps[0].count })}</p>`}
        </div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    }

    put(m, html`${head(tStr('nav.thi'), tStr('thi.head_sub'), html`<button type="button" class="btn pri" data-a="newTerm">${ic('plus')}${t('thi.new_term')}</button>`)}
      ${tabs(TABS, tab)}
      ${termPicker}
      ${body}`);
    if (tab === 'sbd' && sbdPreview && sbdOrder === 'custom') {
      const tbl = $('#sbdTbl tbody', m);
      if (tbl) {
        let dragUid = null;
        tbl.addEventListener('dragstart', e => { const tr = e.target.closest('tr[data-uid]'); if (tr) dragUid = tr.dataset.uid; });
        tbl.addEventListener('dragover', e => { if (e.target.closest('tr[data-uid]')) e.preventDefault(); });
        tbl.addEventListener('drop', async e => {
          const tr = e.target.closest('tr[data-uid]');
          if (!tr || !dragUid || tr.dataset.uid === dragUid) return;
          e.preventDefault();
          const ids = sbdPreview.rows.map(r => r.user_id);
          const from = ids.indexOf(dragUid), to = ids.indexOf(tr.dataset.uid);
          if (from < 0 || to < 0) return;
          ids.splice(to, 0, ids.splice(from, 1)[0]);
          dragUid = null;
          sbdPreview = await api('previewExamSbdV2', {
            term_id: curTerm.id,
            class_ids: sbdSelClasses ? [...sbdSelClasses] : undefined,
            order_mode: 'custom',
            format_mode: sbdFormat,
            custom_order: ids,
            prefix: $('#sbdPref')?.value ?? sbdPrefix,
            start: Number($('#sbdStart')?.value) || sbdStart,
            digits: Number($('#sbdDigits')?.value) || sbdDigits,
            step: Number($('#sbdStep')?.value) || sbdStep,
            suffix: $('#sbdSuffix')?.value ?? sbdSuffix,
          });
          renderMain();
        });
      }
    }
    if (tab === 'so-do') {
      const rm = seatData?.room || null;
      const bySeat = new Map((seatData?.seats || []).filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
      const searchIn = $('#seatSearchIn', m);
      if (searchIn) searchIn.addEventListener('input', e => { seatSearch = e.target.value; renderMain(); const el2 = $('#seatSearchIn', m); if (el2) { el2.focus(); el2.setSelectionRange(seatSearch.length, seatSearch.length); } });
      const grid = $('#seatGrid', m);
      if (grid && rm) {
        let dragFrom = null;
        const doSwap = async (sa, sb, { isUndo = false, isRedo = false } = {}) => {
          if (!sa || !sb || sa === sb) return;
          const runSwap = async (confirmPub = false) => {
            try {
              seatData = await api('swapExamSeats', { term_id: curTerm.id, room_id: rm.id, session_id: selSessId, seat_a: sa, seat_b: sb, ver: rm.ver, confirm_published: confirmPub });
              if (!isUndo && !isRedo) { undoStack.push({ room_id: rm.id, session_id: selSessId, a: sa, b: sb }); redoStack = []; }
              pickedSeat = null;
              toast(tStr('thi.seat_swapped', { a: sa, b: sb }));
              renderMain();
            } catch (e) {
              if (e.code === 'seat_conflict') {
                seatData = await api('examSeating', { term_id: curTerm.id, room_id: rm.id, session_id: selSessId });
                toast(tStr('thi.seat_conflict_reload'), true);
              } else toast(e.message || tStr('common.error'), true);
              pickedSeat = null; renderMain();
            }
          };
          if (curTerm.status === 'published') confirm(tStr('thi.tab_seating'), tStr('thi.seat_pub_confirm'), tStr('common.save'), () => runSwap(true));
          else await runSwap(false);
        };
        grid.addEventListener('dragstart', e => { const c = e.target.closest('[data-seat]'); if (c) dragFrom = +c.dataset.seat; });
        grid.addEventListener('dragover', e => { if (e.target.closest('[data-seat]')) e.preventDefault(); });
        grid.addEventListener('drop', e => { const c = e.target.closest('[data-seat]'); if (c && dragFrom) { e.preventDefault(); const to = +c.dataset.seat; const from = dragFrom; dragFrom = null; doSwap(from, to); } });
        grid.addEventListener('click', async e => {
          // Điện thoại chế độ thu gọn toàn phòng: chạm vào dãy để phóng to dãy đó
          if (grid.classList.contains('compact')) {
            const col = e.target.closest('[data-aisle]');
            if (col) { zoomAisle = +col.dataset.aisle; renderMain(); return; }
          }
          const lk = e.target.closest('[data-lock]');
          if (lk) {
            e.stopPropagation();
            await api('toggleExamSeatLock', { term_id: curTerm.id, room_id: rm.id, session_id: selSessId, user_id: lk.dataset.lock, locked: lk.dataset.v === '1' });
            seatData = await api('examSeating', { term_id: curTerm.id, room_id: rm.id, session_id: selSessId });
            toast(lk.dataset.v === '1' ? tStr('thi.seat_locked') : tStr('thi.seat_unlocked'));
            renderMain();
            return;
          }
          const c = e.target.closest('[data-seat]');
          if (!c || c.classList.contains('broken')) return;
          const no = +c.dataset.seat;
          if (attMode) {
            const stu = bySeat.get(no);
            if (!stu) return;
            modal({
              title: `${tStr('thi.att_mode')} — ${stu.name} (${stu.sbd || '#' + no})`,
              body: html`<label class="f"><span>${t('thi.status')}</span><select name="status">${opts([['present', tStr('thi.att_present')], ['late', tStr('thi.att_late')], ['absent', tStr('thi.att_absent')], ['', tStr('thi.att_none')]], stu.attendance || 'present')}</select></label>
                <label class="f"><span>${t('thi.att_note')}</span><input name="note" value="${stu.att_note || ''}" maxlength="200"></label>`,
              okText: tStr('common.save'),
              ok: async f => {
                const payload = { term_id: curTerm.id, room_id: rm.id, session_id: selSessId, user_id: stu.user_id, status: f.status, note: f.note };
                try {
                  await api('markExamAttendance', payload);
                  stu.attendance = f.status; stu.att_note = f.note;
                  toast(tStr('thi.saved'));
                } catch {
                  let q = []; try { q = JSON.parse(localStorage.getItem(ATT_Q_KEY) || '[]'); } catch { }
                  q.push(payload);
                  try { localStorage.setItem(ATT_Q_KEY, JSON.stringify(q)); } catch { }
                  stu.attendance = f.status; stu.att_note = f.note;
                  toast(tStr('thi.att_offline_saved'));
                }
                const list = seatData?.seats || [];
                seatData.attendanceCounts = {
                  present: list.filter(x => x.attendance === 'present').length,
                  absent: list.filter(x => x.attendance === 'absent').length,
                  late: list.filter(x => x.attendance === 'late').length,
                  total: list.length,
                };
                renderMain();
              },
            });
            return;
          }
          if (pickedSeat === null) { pickedSeat = no; renderMain(); }
          else if (pickedSeat === no) { pickedSeat = null; renderMain(); }
          else { const from = pickedSeat; pickedSeat = null; await doSwap(from, no); }
        });
      }
    }
  };

  renderMain();
  return {
    stop: () => { removeEventListener('online', onOnlineAtt); },
    tab: b => goTab(b.dataset.k),
    pubTerm: async b => {
      const id = b.dataset.i;
      const chk = await api('examPrePublishCheck', { term_id: id });
      modal({
        title: tStr('thi.publish_title'),
        wide: true,
        body: html`
          ${chk.ok ? html`<div class="note ok">${t('thi.publish_ok')}</div>` : html`<div class="note warn"><ul>${chk.issues.map(x => html`<li>${x}</li>`)}</ul></div>`}
          <label class="chk mt"><input type="checkbox" name="send_notify"><span>${t('thi.publish_send_notify')}</span></label>`,
        okText: tStr('thi.publish_confirm'),
        ok: async f => {
          const r = await api('publishExamTerm', { term_id: id, send_notify: !!f.send_notify });
          toast(tStr('thi.published_done', { n: r.notified }));
          reload();
        },
      });
    },
    attToggle: b => { attMode = b.dataset.k === 'att'; pickedSeat = null; renderMain(); },
    pickTerm: b => { try { sessionStorage.setItem('edumax-thi-term', b.value); } catch { } location.hash = `#/thi?tab=${tab}&dot=${b.value}`; },
    view: b => { viewMode = b.dataset.k; renderMain(); },
    sessScope: b => { sessScopeFilter = b.dataset.k; renderMain(); },
    batchClassSess: () => openBatchClassModal(),
    newTerm: () => openTermForm(null),
    editTerm: b => openTermForm(terms.find(x => x.id === b.dataset.i)),
    stuTerm: b => openStudentsModal(terms.find(x => x.id === b.dataset.i)),
    cloneTerm: async b => { const r = await api('cloneExamTerm', { id: b.dataset.i }); try { sessionStorage.setItem('edumax-thi-term', r.id); } catch { } toast(tStr('thi.cloned')); reload(); },
    delTerm: b => confirm(tStr('thi.del_term_title'), tStr('thi.del_term_body'), tStr('music.xoa'), async () => { await api('deleteExamTerm', { id: b.dataset.i }); toast(tStr('rubrics.da_xoa')); reload(); }),
    newSess: () => openSessionForm(null),
    zaloTerm: () => curTerm && openZaloExamModal({ term_id: curTerm.id }),
    zaloSess: b => curTerm && openZaloExamModal({ term_id: curTerm.id, session_id: b.dataset.i }),
    editSess: b => openSessionForm((termSessData?.sessions || []).find(x => x.id === b.dataset.i)),
    delSess: b => confirm(tStr('thi.del_sess_title'), tStr('thi.del_sess_body'), tStr('music.xoa'), async () => { await api('deleteExamTermSession', { term_id: curTerm.id, id: b.dataset.i }); toast(tStr('rubrics.da_xoa')); reload(); }),
    expSess: async () => { const r = await api('exportExamTermSessions', { term_id: curTerm.id }); dlXlsx(r); },
    impSess: () => modal({
      title: tStr('thi.import_xlsx'),
      wide: true,
      body: html`<p class="mut sm">${t('thi.import_sess_help')}</p><label class="f"><span>Excel (.xlsx)</span><input type="file" id="impSessFile" accept=".xlsx"></label><label class="f"><span>${t('thi.or_paste')}</span><textarea id="impSessText" rows="6" placeholder="Toán;10;15/01/2027;07:15;07:30;90;Giấy;Mang máy tính"></textarea></label>`,
      okText: tStr('rubrics.nhap'),
      ok: async (f, dlg) => {
        const file = $('#impSessFile', dlg)?.files[0];
        const r = file ? await api('importExamTermSessions', { term_id: curTerm.id, xlsx: await fileToB64(file) }) : await api('importExamTermSessions', { term_id: curTerm.id, text: $('#impSessText', dlg)?.value || '' });
        toast(tStr('thi.imported_res', { n: r.imported, err: r.errors.length }));
        if (r.errors.length) alert(r.errors.join('\n'));
        reload();
      },
    }),
    toggleSbdCls: b => {
      if (!sbdSelClasses) sbdSelClasses = new Set();
      if (b.checked) sbdSelClasses.add(b.dataset.cid); else sbdSelClasses.delete(b.dataset.cid);
      sbdOrder = sbdSelClasses.size > 1 ? 'interleave' : 'shuffle_in_class';
      sbdPreview = null;
      renderMain();
    },
    togglePerSubj: async b => {
      await api('setExamSeatingMode', { term_id: curTerm.id, seating_mode: b.checked ? 'per_session' : 'shared' });
      curTerm.seating_mode = b.checked ? 'per_session' : 'shared';
      toast(tStr('thi.saved'));
    },
    pickSbdOrder: b => { sbdOrder = b.value; sbdDirty = true; sbdPreview = null; renderMain(); },
    pickSbdFmt: b => { sbdFormat = b.value; sbdDirty = true; sbdPreview = null; renderMain(); },
    pickSbdSort: b => { sbdSort = b.value; renderMain(); },
    sbdShuffle: async () => {
      sbdPrefix = $('#sbdPref')?.value ?? sbdPrefix;
      sbdStart = Number($('#sbdStart')?.value) || sbdStart;
      sbdDigits = Number($('#sbdDigits')?.value) || sbdDigits;
      sbdStep = Number($('#sbdStep')?.value) || sbdStep;
      sbdSuffix = $('#sbdSuffix')?.value ?? sbdSuffix;
      try {
        sbdPreview = await api('previewExamSbdV2', {
          term_id: curTerm.id,
          class_ids: sbdSelClasses ? [...sbdSelClasses] : undefined,
          order_mode: sbdOrder,
          format_mode: sbdFormat,
          prefix: sbdPrefix, start: sbdStart, digits: sbdDigits, step: sbdStep, suffix: sbdSuffix,
          reshuffle: true,
        });
        renderMain();
      } catch (e) { toast(e.message || tStr('common.error'), true); }
    },
    sbdReshuffle: async () => {
      try {
        sbdPreview = await api('previewExamSbdV2', {
          term_id: curTerm.id,
          class_ids: sbdSelClasses ? [...sbdSelClasses] : undefined,
          order_mode: sbdOrder,
          format_mode: sbdFormat,
          prefix: sbdPrefix, start: sbdStart, digits: sbdDigits, step: sbdStep, suffix: sbdSuffix,
          reshuffle: true,
        });
        renderMain();
      } catch (e) { toast(e.message || tStr('common.error'), true); }
    },
    sbdApply: () => {
      if (!sbdPreview || sbdSaving) return;
      const pv = sbdPreview;
      const needModal = pv.hasRooms || pv.requirePhrase || curTerm.status === 'published';
      const doCommit = async (roomAction = 'keep', phrase = '') => {
        if (sbdSaving) return;
        sbdSaving = true;
        renderMain();
        try {
          const r = await api('applyExamSbdV2', {
            term_id: curTerm.id,
            rows: pv.rows,
            shuffle_code: pv.shuffle_code,
            order_mode: pv.order_mode,
            format_mode: pv.format_mode,
            prefix: sbdPrefix, start: sbdStart, digits: sbdDigits, step: sbdStep, suffix: sbdSuffix,
            sbd_ver: pv.sbd_ver,
            room_action: roomAction,
            confirm_phrase: phrase,
          });
          sbdPreview = null;
          sbdDirty = false;
          toast(`Đã đổi SBD của ${r.changedCount || r.count} em (Lần ${r.version}).`);
          const changedIds = pv.rows.filter(x => x.old_sbd && x.old_sbd !== x.new_sbd).map(x => x.user_id);
          await reload();
          setTimeout(() => document.getElementById('sbdTbl')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
          if (curTerm.status === 'published' && changedIds.length > 0) {
            confirm('Gửi thông báo SBD đã thay đổi?', `Có ${changedIds.length} em bị đổi SBD. Hệ thống KHÔNG tự gửi thông báo. Bạn có muốn gửi thông báo "SBD đã thay đổi" tới ${changedIds.length} em này không?`, 'Gửi thông báo', async () => {
              await api('notifyExamTermChange', { term_id: curTerm.id, user_ids: changedIds, message: 'Số báo danh của em đã được cập nhật. Hãy mở mục "Lịch thi của tôi" để xem số báo danh mới.' });
              toast(`Đã gửi thông báo tới ${changedIds.length} em.`);
            });
          }
        } catch (e) { toast(e.message || tStr('common.error'), true); }
        finally { sbdSaving = false; }
      };
      if (!needModal) { doCommit('keep', ''); return; }
      modal({
        title: 'Xác nhận lưu SBD mới',
        wide: true,
        body: html`
          <div class="note warn mb">
            <b>Tóm tắt thay đổi:</b>
            <ul style="margin:6px 0 0;padding-left:18px">
              <li>Số học sinh bị đổi SBD: <b>${pv.changedCount || 0} / ${pv.rows.length} em</b>.</li>
              <li>Danh sách SBD, danh sách dán cửa hoặc thẻ dự thi đã xuất trước đây sẽ bị cũ — cần xuất lại sau khi lưu.</li>
              <li>Mặc định hệ thống <b>GIỮ NGUYÊN chỗ ngồi và mã đề</b> (không xóa mã đề).</li>
            </ul>
          </div>
          ${pv.hasRooms ? html`<div class="f"><span><b>Xử lý phòng thi, chỗ ngồi và mã đề:</b></span>
            <label class="chk"><input type="radio" name="room_action" value="keep" checked><span>Giữ nguyên phòng, chỗ ngồi và mã đề hiện tại (Khuyên dùng)</span></label>
            <label class="chk"><input type="radio" name="room_action" value="reassign"><span>Chia lại phòng theo SBD mới (Lưu ý: sẽ xóa chỗ ngồi &amp; mã đề cũ, cần gán lại mã đề)</span></label>
          </div>` : ''}
          ${pv.requirePhrase ? html`<div class="note bad mt">${t('thi.sbd_phrase_warn', { n: pv.changedCount })}</div>
            <label class="f"><span>Gõ chính xác: ĐỔI SỐ</span><input name="confirm_phrase" placeholder="ĐỔI SỐ" required></label>` : ''}`,
        okText: 'Lưu số mới',
        ok: async f => { await doCommit(f.room_action || 'keep', f.confirm_phrase || ''); },
      });
    },
    pinSbd: async b => {
      const pin = b.dataset.v === '1';
      await api('toggleExamSbdPin', { term_id: curTerm.id, user_id: b.dataset.u, pinned: pin });
      toast(pin ? tStr('thi.sbd_pinned') : tStr('thi.sbd_unpinned'));
      termStuData = await api('examTermStudents', { term_id: curTerm.id });
      if (sbdPreview) {
        const it = sbdPreview.rows.find(x => x.user_id === b.dataset.u);
        if (it) it.pinned = pin;
      }
      renderMain();
    },
    restoreSbd: b => {
      const vid = b.dataset.i, vno = b.dataset.n;
      const needPhrase = curTerm.status === 'published' || curTerm.sbd_printed;
      const runRes = async (phrase = '') => {
        try {
          const r = await api('restoreExamSbdVersion', { term_id: curTerm.id, version_id: vid, confirm_phrase: phrase });
          toast(r.missing_note ? `Đã khôi phục Lần ${vno}. Lưu ý: ${r.missing_note}` : `Đã khôi phục Lần ${vno} (gồm cả chỗ ngồi & mã đề).`);
          sbdPreview = null;
          reload();
        } catch (e) { toast(e.message || tStr('common.error'), true); }
      };
      if (needPhrase) {
        modal({
          title: `${tStr('thi.sbd_restore')} — ${tStr('thi.sbd_ver_label', { n: vno })}`,
          body: html`<div class="note warn">${t('thi.sbd_phrase_warn', { n: termStuData?.students?.length || 0 })}</div><label class="f"><span>ĐỔI SỐ</span><input name="confirm_phrase" placeholder="ĐỔI SỐ" required></label>`,
          okText: tStr('thi.sbd_restore'),
          ok: async f => { await runRes(f.confirm_phrase || ''); },
        });
      } else confirm(tStr('thi.sbd_restore'), `${tStr('thi.sbd_restore')} ${tStr('thi.sbd_ver_label', { n: vno })}?`, tStr('thi.sbd_restore'), () => runRes(''));
    },
    sbdExportModal: async () => {
      const ALL_COLS = [
        ['stt', 'STT', true],
        ['sbd', tStr('thi.sbd'), true],
        ['prev_sbd', tStr('thi.sbd_old_col'), false],
        ['name', tStr('teacher.ho_ten'), true],
        ['dob', 'Ngày sinh', false],
        ['gender', 'Giới tính', false],
        ['class_name', tStr('mobile.lop'), true],
        ['room_name', tStr('thi.room'), true],
        ['seat_no', tStr('thi.seat'), true],
        ['notes', tStr('thi.col_notes'), true],
      ];
      const rmsData = termRoomsData || await api('examTermRooms', { term_id: curTerm.id }).catch(() => ({ rooms: [] }));
      const allRms = rmsData?.rooms || [];
      modal({
        title: tStr('thi.sbd_export_menu'),
        wide: true,
        cancel: tStr('common.close'),
        ok: null,
        body: html`
          <label class="f"><span>${t('thi.sbd_export_menu')}</span><select id="sbdExpView">${opts([['by_sbd', tStr('thi.sbd_exp_by_sbd')], ['by_class', tStr('thi.sbd_exp_by_class')], ['diff', tStr('thi.sbd_exp_diff')]], 'by_sbd')}</select></label>
          ${allRms.length ? html`<div class="f mt"><span>Chọn phòng thi (để trống = tất cả)</span><div class="row wrap">${allRms.map(r => html`<label class="chk" style="margin:0 12px 6px 0"><input type="checkbox" name="r_${r.id}" checked><span>${r.name} (${r.students.length})</span></label>`)}</div></div>` : ''}
          <div class="f mt"><span>${t('thi.sbd_exp_cols')}</span><div class="row wrap">${ALL_COLS.map(([k, lbl, on]) => html`<label class="chk" style="margin:0 12px 6px 0"><input type="checkbox" name="c_${k}" ${on ? 'checked' : ''}><span>${lbl}</span></label>`)}</div></div>
          <div class="row mt">
            <button type="button" class="btn pri" data-a="doSbdXlsx">${t('thi.export_xlsx')}</button>
            <button type="button" class="btn" data-a="doSbdPdf">${t('thi.sbd_print_pdf')}</button>
          </div>`,
        acts: {
          doSbdXlsx: async (b2, e2, dlg2) => {
            const view = $('#sbdExpView', dlg2)?.value || 'by_sbd';
            const cols = ALL_COLS.filter(([k]) => $(`input[name="c_${k}"]`, dlg2)?.checked).map(([k]) => k);
            const room_ids = allRms.length ? allRms.filter(r => $(`input[name="r_${r.id}"]`, dlg2)?.checked).map(r => r.id) : undefined;
            const r = await api('exportExamSbdXlsx', { term_id: curTerm.id, view, cols, room_ids: room_ids?.length === allRms.length ? undefined : room_ids, mark_printed: true });
            dlXlsx(r);
            toast(`Đã xuất Excel SBD (${r.row_count ?? ''} học sinh).`);
          },
          doSbdPdf: (b2, e2, dlg2) => {
            const view = $('#sbdExpView', dlg2)?.value || 'by_sbd';
            const cols = ALL_COLS.filter(([k]) => $(`input[name="c_${k}"]`, dlg2)?.checked).map(([k]) => k);
            if (!printSbdList(curTerm, termStuData?.students || [], { view, cols })) toast(tStr('thi.popup_blocked'), true);
          },
        },
      });
    },
    impSbd: () => modal({
      title: tStr('thi.sbd_import'),
      wide: true,
      body: html`<p class="mut sm">${t('thi.sbd_import_help')}</p><label class="f"><span>Excel (.xlsx)</span><input type="file" id="impSbdFile" accept=".xlsx"></label><label class="f"><span>${t('thi.or_paste')}</span><textarea id="impSbdText" rows="6" placeholder="100001;Nguyễn Văn An;10A1"></textarea></label>`,
      okText: tStr('rubrics.nhap'),
      ok: async (f, dlg) => {
        const file = $('#impSbdFile', dlg)?.files[0];
        const r = file ? await api('importExamSbd', { term_id: curTerm.id, xlsx: await fileToB64(file), confirm_renumber: true }) : await api('importExamSbd', { term_id: curTerm.id, text: $('#impSbdText', dlg)?.value || '', confirm_renumber: true });
        toast(tStr('thi.imported_res', { n: r.imported, err: r.errors.length }));
        if (r.errors.length) alert(r.errors.join('\n'));
        reload();
      },
    }),
    /* --- Đợt 2: Phòng thi, Sơ đồ chỗ ngồi, In ấn PDF A4 --- */
    presetMax: b => { const el = $('#rmMax', m); if (el) el.value = b.dataset.v; },
    applyTpl: async () => {
      const r = await api('applyExamRoomTemplate', { term_id: curTerm.id, template_id: 'tpl-4x6x2' });
      toast(tStr('thi.rooms_applied_tpl', { name: r.template, n: r.applied }));
      reload();
    },
    upgrade4x6: () => confirm(tStr('thi.audit_4x5_btn'), tStr('thi.audit_4x5_draft', { n: audit4x5?.draftRooms?.length || 0, list: (audit4x5?.draftRooms || []).map(x => x.name).join(', ') }), tStr('common.save'), async () => {
      const r = await api('upgradeDraftRooms4x6x2', { rearrange: true });
      toast(tStr('thi.audit_4x5_done', { n: r.upgradedCount }));
      reload();
    }),
    autoRooms: async () => {
      termRoomsData = await api('autoAssignExamRooms', { term_id: curTerm.id, max_per_room: Number($('#rmMax')?.value) || 24, mode: $('#rmMode')?.value || 'sbd', balance: false });
      toast(tStr('thi.saved')); reload();
    },
    roomsByClass: async () => {
      const r = await api('autoAssignExamRooms', { term_id: curTerm.id, max_per_room: Number($('#rmMax')?.value) || 48, mode: 'class', balance: true });
      toast(tStr('thi.seat_split_done', { n: r.rooms.length })); reload();
    },
    splitByClass: async () => {
      const r = await api('autoAssignExamRooms', { term_id: curTerm.id, one_room_per_class: true, mode: 'class', balance: true });
      const firstId = r.rooms[0]?.id || '';
      if (firstId) try { sessionStorage.setItem('edumax-thi-room', firstId); } catch { }
      toast(tStr('thi.seat_split_done', { n: r.rooms.length }));
      location.hash = `#/thi?tab=so-do&dot=${curTerm.id}${firstId ? '&phong=' + firstId : ''}`;
    },
    balanceRooms: async () => {
      termRoomsData = await api('autoAssignExamRooms', { term_id: curTerm.id, max_per_room: Number($('#rmMax')?.value) || 24, mode: $('#rmMode')?.value || 'sbd', balance: true });
      toast(tStr('thi.saved')); reload();
    },
    addRoom: () => {
      const proctors = termRoomsData?.proctors || [];
      const stdTpl = catRooms.find(c => c.name === 'Phòng chuẩn 4 x 6 x 2') || catRooms[0];
      modal({
        title: tStr('thi.rooms_add'), wide: true,
        body: html`
          ${catRooms.length ? html`<label class="f"><span>${t('thi.rooms_catalog')}</span><select name="room_id">${opts([['', '— Nhập mới —'], ...catRooms.map(c => [c.id, `${c.name} (${c.capacity} chỗ)`])], stdTpl?.id || '')}</select></label>` : ''}
          <div class="fg"><label class="f"><span>${t('thi.room_name')}</span><input name="name" placeholder="Phòng 01" required></label><label class="f"><span>${t('thi.room_loc')}</span><input name="location" placeholder="Dãy A, tầng 2"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_cap')} (≤ 48)</span><input type="number" name="capacity" value="48" min="1" max="48"></label><label class="f"><span>${t('thi.room_rows')}</span><input type="number" name="rows_n" value="6" min="1" max="12"></label><label class="f"><span>${t('thi.room_cols')}</span><input type="number" name="cols_n" value="4" min="1" max="6"></label><label class="f"><span>${t('thi.room_spd')}</span><input type="number" name="seats_per_desk" value="2" min="1" max="4"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_door')}</span><select name="door_pos">${opts([['right', tStr('thi.pos_right')], ['left', tStr('thi.pos_left')], ['front', tStr('thi.pos_front')], ['back', tStr('thi.pos_back')]], 'right')}</select></label><label class="f"><span>${t('thi.room_desk_pos')}</span><select name="desk_pos">${opts([['left', tStr('thi.pos_left')], ['right', tStr('thi.pos_right')]], 'left')}</select></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_broken_desks')}</span><input name="broken_desks" placeholder="vd 1, 7"></label><label class="f"><span>${t('thi.room_broken')}</span><input name="broken_seats" placeholder="vd 3, 14"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_p1')}</span><select name="proctor1_id">${opts([['', '—'], ...proctors.map(p => [p.id, p.name])], '')}</select></label><label class="f"><span>${t('thi.room_p2')}</span><select name="proctor2_id">${opts([['', '—'], ...proctors.map(p => [p.id, p.name])], '')}</select></label></div>
          <label class="chk"><input type="checkbox" name="is_support"><span>${t('thi.room_support')}</span></label>`,
        okText: tStr('common.save'),
        ok: async f => { await api('saveExamTermRoom', { term_id: curTerm.id, ...f, is_support: !!f.is_support }); toast(tStr('thi.saved')); reload(); },
      });
    },
    editRoom: b => {
      const r = (termRoomsData?.rooms || []).find(x => x.id === b.dataset.i);
      const proctors = termRoomsData?.proctors || [];
      if (!r) return;
      modal({
        title: `${tStr('material.sua')} — ${r.name}`, wide: true,
        body: html`
          <div class="fg"><label class="f"><span>${t('thi.room_name')}</span><input name="name" value="${r.name}" required></label><label class="f"><span>${t('thi.room_loc')}</span><input name="location" value="${r.location || ''}"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_cap')} (≤ 48)</span><input type="number" name="capacity" value="${r.capacity}" min="1" max="48"></label><label class="f"><span>${t('thi.room_rows')}</span><input type="number" name="rows_n" value="${r.rows_n}" min="1" max="12"></label><label class="f"><span>${t('thi.room_cols')}</span><input type="number" name="cols_n" value="${r.cols_n}" min="1" max="6"></label><label class="f"><span>${t('thi.room_spd')}</span><input type="number" name="seats_per_desk" value="${r.seats_per_desk}" min="1" max="4"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_door')}</span><select name="door_pos">${opts([['left', tStr('thi.pos_left')], ['right', tStr('thi.pos_right')], ['front', tStr('thi.pos_front')], ['back', tStr('thi.pos_back')]], r.door_pos || 'left')}</select></label><label class="f"><span>${t('thi.room_desk_pos')}</span><select name="desk_pos">${opts([['right', tStr('thi.pos_right')], ['left', tStr('thi.pos_left')]], r.desk_pos || 'right')}</select></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_broken_desks')}</span><input name="broken_desks" value="${(r.broken_desks || []).join(', ')}"></label><label class="f"><span>${t('thi.room_broken')}</span><input name="broken_seats" value="${(r.broken_seats || []).join(', ')}"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_p1')}</span><select name="proctor1_id">${opts([['', '—'], ...proctors.map(p => [p.id, p.name])], r.proctor1_id || '')}</select></label><label class="f"><span>${t('thi.room_p2')}</span><select name="proctor2_id">${opts([['', '—'], ...proctors.map(p => [p.id, p.name])], r.proctor2_id || '')}</select></label></div>
          <label class="chk"><input type="checkbox" name="is_support" ${r.is_support ? 'checked' : ''}><span>${t('thi.room_support')}</span></label>`,
        okText: tStr('common.save'),
        ok: async f => { await api('saveExamTermRoom', { id: r.id, term_id: curTerm.id, ...f, is_support: !!f.is_support }); toast(tStr('thi.saved')); reload(); },
      });
    },
    delRoom: b => confirm(tStr('music.xoa'), tStr('thi.del_sess_body'), tStr('music.xoa'), async () => { await api('deleteExamTermRoom', { term_id: curTerm.id, id: b.dataset.i }); toast(tStr('rubrics.da_xoa')); reload(); }),
    catRooms: () => modal({
      title: tStr('thi.rooms_catalog'), wide: true, cancel: tStr('common.close'), ok: null,
      body: html`<div class="row mb"><button type="button" class="btn pri min" data-a="newCat">${t('thi.rooms_new_cat')}</button></div>
        ${catRooms.length ? html`<div class="tw"><table><thead><tr><th>${t('thi.room_name')}</th><th>${t('thi.room_loc')}</th><th class="n">${t('thi.room_cap')}</th><th></th></tr></thead><tbody>${catRooms.map(c => html`<tr><td><b>${c.name}</b></td><td>${c.location || '—'}</td><td class="n">${c.capacity}</td><td><button type="button" class="btn min dan" data-a="delCat" data-i="${c.id}">${t('music.xoa')}</button></td></tr>`)}</tbody></table></div>` : html`<p class="mut">—</p>`}`,
      acts: {
        newCat: (a2, e2, dlg2) => {
          dlg2.close();
          modal({
            title: tStr('thi.rooms_new_cat'),
            body: html`<label class="f"><span>${t('thi.room_name')}</span><input name="name" required></label><label class="f"><span>${t('thi.room_loc')}</span><input name="location"></label><div class="fg"><label class="f"><span>${t('thi.room_cap')}</span><input type="number" name="capacity" value="24"></label><label class="f"><span>${t('thi.room_broken')}</span><input name="broken_seats"></label></div>`,
            okText: tStr('common.save'),
            ok: async f => { await api('saveExamCatalogRoom', f); toast(tStr('thi.saved')); reload(); },
          });
        },
        delCat: async (b2, e2, dlg2) => { await api('deleteExamCatalogRoom', { id: b2.dataset.i }); dlg2.close(); reload(); },
      },
    }),
    moveStu: b => {
      const rooms = termRoomsData?.rooms || [];
      const curR = b.dataset.r, uid2 = b.dataset.u;
      modal({
        title: tStr('thi.room_move'),
        body: html`<label class="f"><span>${t('thi.tab_rooms')}</span><select name="to_room_id">${opts(rooms.filter(r => r.id !== curR).map(r => [r.id, `${r.name} (${r.students.length}/${r.usable_capacity})`]), '')}</select></label>`,
        okText: tStr('thi.room_move'),
        ok: async f => {
          if (!f.to_room_id) return;
          const res = await api('moveExamStudentRoom', { term_id: curTerm.id, user_id: uid2, to_room_id: f.to_room_id });
          if (res.prev_room_id) lastRoomMove = { user_id: uid2, to_room_id: res.prev_room_id };
          toast(tStr('thi.saved'));
          termRoomsData = await api('examTermRooms', { term_id: curTerm.id });
          renderMain();
        },
      });
    },
    undoMove: async () => {
      if (!lastRoomMove) return;
      await api('moveExamStudentRoom', { term_id: curTerm.id, user_id: lastRoomMove.user_id, to_room_id: lastRoomMove.to_room_id });
      lastRoomMove = null;
      toast(tStr('thi.saved'));
      termRoomsData = await api('examTermRooms', { term_id: curTerm.id });
      renderMain();
    },
    goSeat: b => {
      const rid = b.dataset.i;
      const firstSess = (getRoomSessionsMap()[rid] || [])[0] || '';
      try { sessionStorage.setItem('edumax-thi-room', rid); if (firstSess) sessionStorage.setItem('edumax-thi-sess', firstSess); } catch { }
      location.hash = `#/thi?tab=so-do&dot=${curTerm.id}&phong=${rid}${curTerm.seating_mode === 'per_session' && firstSess ? '&buoi=' + firstSess : ''}`;
    },
    goStep5Missing: () => {
      const s5 = curTerm?.steps?.find(x => x.key === 'seating');
      const rid = s5?.firstMissingRoomId || selRoomId || termRoomsData?.rooms?.[0]?.id || '';
      const sid = s5?.firstMissingSessionId || (rid ? (getRoomSessionsMap()[rid] || [])[0] : '') || '';
      location.hash = `#/thi?tab=so-do&dot=${curTerm.id}${rid ? '&phong=' + rid : ''}${curTerm.seating_mode === 'per_session' && sid ? '&buoi=' + sid : ''}`;
    },
    openCorrectSess: async b => {
      selSessId = b.dataset.i || '';
      pickedSeat = null; zoomAisle = null; undoStack = []; redoStack = [];
      syncSeatUrl();
      seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId });
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      renderMain();
    },
    openSbdExport: () => openUnifiedSbdExportModal({
      terms,
      curTerm,
      selRoomId: tab === 'so-do' ? selRoomId : '',
      selSessId: tab === 'so-do' ? selSessId : '',
      onGoto: ({ tab: tk, term_id, room_id, session_id }) => {
        location.hash = `#/thi?tab=${tk}&dot=${term_id || curTerm.id}${room_id ? '&phong=' + room_id : ''}${session_id ? '&buoi=' + session_id : ''}`;
      },
    }),
    expRooms: async () => {
      const rooms = termRoomsData?.rooms || [];
      if (!rooms.length) { toast('Chưa có phòng thi nào để xuất.', true); return; }
      const dlg = modal({
        title: 'Chọn phòng thi để xuất Excel SBD',
        okText: '⬇ Xuất Excel',
        body: html`
          <div class="row sp mb">
            <span class="mut sm">Chọn 1 hoặc nhiều phòng cần xuất danh sách SBD, chỗ ngồi và mã đề:</span>
            <div class="row" style="gap:6px">
              <button type="button" class="btn min" id="exRmAll">Chọn tất cả</button>
              <button type="button" class="btn min" id="exRmNone">Bỏ chọn</button>
            </div>
          </div>
          <div class="kl-students">
            ${rooms.map(r => html`<label class="chk"><input type="checkbox" name="rm_${r.id}" checked><span><b>${r.name}</b> <small class="mut">(${r.students.length} em${r.location ? ' · ' + r.location : ''})</small></span></label>`)}
          </div>
        `,
        ok: async f => {
          const room_ids = rooms.filter(r => f['rm_' + r.id]).map(r => r.id);
          if (!room_ids.length) { toast('Hãy chọn ít nhất 1 phòng thi.', true); return false; }
          const r = await api('exportExamTermRooms', { term_id: curTerm.id, room_ids });
          dlXlsx(r);
          toast(`Đã xuất Excel (${r.row_count ?? 0} học sinh, ${room_ids.length} phòng thi).`);
        },
      });
      $('#exRmAll', dlg)?.addEventListener('click', () => dlg.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; }));
      $('#exRmNone', dlg)?.addEventListener('click', () => dlg.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = false; }));
    },
    expOneRoom: async b => { const rid = b.dataset.i; const sid = curTerm.seating_mode === 'per_session' ? ((getRoomSessionsMap()[rid] || [])[0] || '') : ''; const r = await api('exportExamTermRooms', { term_id: curTerm.id, room_id: rid, session_id: sid }); dlXlsx(r); toast(`Đã xuất Excel (${r.row_count ?? 0} học sinh).`); },
    expSeatXlsx: async () => { if (!selRoomId) return; const r = await api('exportExamTermRooms', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId }); dlXlsx(r); toast(`Đã xuất Excel (${r.row_count ?? 0} học sinh).`); },
    printMenu: b => {
      const rooms = termRoomsData?.rooms || [], sess = termSessData?.sessions || [];
      const checkPop = ok => { if (!ok) toast(tStr('thi.popup_blocked'), true); };
      menu(b, [
        [tStr('thi.print_door'), () => checkPop(printDoorList(curTerm, rooms))],
        [tStr('thi.print_submit'), () => checkPop(printSubmitSheet(curTerm, rooms))],
        [tStr('thi.print_cards'), () => checkPop(printExamCards(curTerm, rooms, sess))],
        [tStr('thi.print_labels'), () => checkPop(printDeskLabels(curTerm, rooms))],
        [tStr('thi.print_sched'), () => checkPop(printSchoolSchedule(curTerm, sess))],
        [tStr('thi.print_proctor'), () => checkPop(printProctorSchedule(curTerm, rooms))],
      ]);
    },
    pickRoom: async b => {
      selRoomId = b.value; pickedSeat = null; zoomAisle = null; undoStack = []; redoStack = []; seatWarn = '';
      if (curTerm.seating_mode === 'per_session') {
        const rSess = getRoomSessionsMap()[selRoomId] || [];
        if (rSess.length && !rSess.includes(selSessId)) selSessId = rSess[0];
      }
      syncSeatUrl();
      seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId });
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      renderMain();
    },
    pickSess: async b => {
      selSessId = b.value; pickedSeat = null; zoomAisle = null; undoStack = []; redoStack = []; seatWarn = '';
      if (curTerm.seating_mode === 'per_session') {
        const sRooms = getSessionRoomsMap()[selSessId] || [];
        if (sRooms.length && !sRooms.includes(selRoomId)) selRoomId = sRooms[0];
      }
      syncSeatUrl();
      seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId });
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      renderMain();
    },
    seatMode: async b => { await api('setExamSeatingMode', { term_id: curTerm.id, seating_mode: b.dataset.k }); reload(); },
    seatColor: b => { colorMode = b.dataset.k; renderMain(); },
    rotateSeat: () => { rotated = !rotated; renderMain(); },
    openProj: () => { projectorMode = true; renderMain(); },
    closeProj: () => { projectorMode = false; renderMain(); },
    toggleProjNames: b => { projShowNames = !!b.checked; renderMain(); },
    unzoomAisle: () => { zoomAisle = null; renderMain(); },
    arrangeSeats: async () => {
      if (!selRoomId || seatData?.sessionMismatch) return;
      const pattern = $('#seatPat')?.value || 'snake';
      const variants = $('#seatVars')?.value || '';
      let pv;
      try {
        pv = await api('autoArrangeExamSeats', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId, pattern, variants, preview: true });
      } catch (e) { toast(e.message || tStr('common.error'), true); return; }
      const sessObj = (termSessData?.sessions || []).find(s => s.id === selSessId);
      modal({
        title: `Xem trước xếp chỗ — ${pv.room_name}`,
        okText: 'Lưu sơ đồ này',
        body: html`
          ${pv.isPublished ? html`<div class="note bad mb"><b>Đợt thi đã công bố!</b> Lưu sẽ đổi chỗ của <b>${pv.changedCount} học sinh</b> (giữ nguyên ${pv.lockedCount} em đã khóa chỗ).</div>` : ''}
          <ul class="list">
            <li><span>Phòng / Buổi</span><b>${pv.room_name}${sessObj ? ' · ' + formatSessionOption(sessObj) : ''}</b></li>
            <li><span>Kiểu xếp</span><b>${PAT_LBL[pv.pattern] || pv.pattern}</b></li>
            <li><span>Mã đề</span><b>${pv.variants.length ? pv.variants.join(', ') : 'Không gán'}</b></li>
            <li><span>Sĩ số / Ghế khả dụng</span><b>${pv.totalStudents} / ${pv.usableCap} ghế</b></li>
            <li><span>Số em đổi chỗ / Giữ khóa</span><b>${pv.changedCount} đổi chỗ · ${pv.lockedCount} giữ khóa</b></li>
          </ul>
          ${pv.variantWarning ? html`<div class="note warn mt">${pv.variantWarning}</div>` : ''}
        `,
        ok: async () => {
          const r = await api('autoArrangeExamSeats', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId, pattern, variants, confirm_published: true });
          if (r.beforeSnapshot?.length) { undoStack.push({ type: 'snapshot', room_id: selRoomId, session_id: selSessId, snapshot: r.beforeSnapshot }); redoStack = []; }
          seatData = r;
          if (r.term?.steps) curTerm.steps = r.term.steps;
          seatWarn = [r.capacityWarning, r.variantWarning].filter(Boolean).join(' ');
          pickedSeat = null;
          toast(`Đã xếp chỗ ${r.room?.name || ''} (${r.changedCount ?? 0} em đổi chỗ). Có thể bấm Hoàn tác.`);
          renderMain();
        },
      });
    },
    assignVariantsOnly: async () => {
      if (!selRoomId || seatData?.sessionMismatch) return;
      const variants = $('#seatVars')?.value || '';
      let pv;
      try {
        pv = await api('assignExamVariantsOnly', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId, variants, preview: true });
      } catch (e) { toast(e.message || tStr('common.error'), true); return; }
      const sessObj = (termSessData?.sessions || []).find(s => s.id === selSessId);
      modal({
        title: `Xem trước gán mã đề — ${pv.room_name}`,
        okText: 'Lưu mã đề (giữ nguyên chỗ)',
        body: html`
          ${pv.isPublished ? html`<div class="note warn mb"><b>Đợt thi đã công bố:</b> Giữ nguyên 100% chỗ ngồi, chỉ cập nhật mã đề cho <b>${pv.changedCount} em</b>.</div>` : ''}
          <ul class="list">
            <li><span>Phòng / Buổi</span><b>${pv.room_name}${sessObj ? ' · ' + formatSessionOption(sessObj) : ''}</b></li>
            <li><span>Chỗ ngồi</span><b>Giữ nguyên 100% (0 em đổi chỗ)</b></li>
            <li><span>Mã đề áp dụng</span><b>${pv.variants.join(', ')}</b></li>
            <li><span>Số em được gán / cập nhật mã</span><b>${pv.changedCount} / ${pv.totalSeated} em</b></li>
          </ul>
          ${pv.variantWarning ? html`<div class="note warn mt">${pv.variantWarning}</div>` : html`<div class="note ok mt">✓ Đã kiểm tra: cùng bàn, trước sau và qua lối đi đều khác mã đề.</div>`}
        `,
        ok: async () => {
          const r = await api('assignExamVariantsOnly', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId, variants, confirm_published: true });
          if (r.beforeSnapshot?.length) { undoStack.push({ type: 'snapshot', room_id: selRoomId, session_id: selSessId, snapshot: r.beforeSnapshot }); redoStack = []; }
          seatData = r;
          if (r.term?.steps) curTerm.steps = r.term.steps;
          seatWarn = r.variantWarning || '';
          toast(`Đã gán mã đề cho ${r.room?.name || ''} (giữ nguyên chỗ ngồi).`);
          renderMain();
        },
      });
    },
    undoSeat: async () => {
      const op = undoStack.pop();
      if (!op) return;
      if (op.type === 'snapshot') {
        seatData = await api('restoreExamSeatingSnapshot', { term_id: curTerm.id, room_id: op.room_id, session_id: op.session_id, snapshot: op.snapshot });
      } else {
        seatData = await api('swapExamSeats', { term_id: curTerm.id, room_id: op.room_id, session_id: op.session_id, seat_a: op.a, seat_b: op.b, ver: seatData?.room?.ver, confirm_published: curTerm.status === 'published' });
        redoStack.push(op);
      }
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      toast('Đã hoàn tác sơ đồ chỗ ngồi.');
      renderMain();
    },
    redoSeat: async () => {
      const op = redoStack.pop();
      if (!op) return;
      seatData = await api('swapExamSeats', { term_id: curTerm.id, room_id: op.room_id, session_id: op.session_id, seat_a: op.a, seat_b: op.b, ver: seatData?.room?.ver, confirm_published: curTerm.status === 'published' });
      undoStack.push(op);
      if (seatData?.term?.steps) curTerm.steps = seatData.term.steps;
      toast(tStr('thi.saved'));
      renderMain();
    },
    printSeatMenu: b => {
      if (!seatData?.room || seatData?.sessionMismatch) return;
      const rmFull = (termRoomsData?.rooms || []).find(x => x.id === seatData.room.id) || seatData.room;
      const sess = (termSessData?.sessions || []).find(s => s.id === selSessId) || termSessData?.sessions?.[0];
      const sessLbl = sess ? formatSessionOption(sess) : '';
      const checkPop = ok => { if (!ok) toast(tStr('thi.popup_blocked'), true); };
      menu(b, [
        [tStr('thi.print_seat_door'), () => checkPop(printSeatingChart(curTerm, rmFull, seatData.seats, { sessionLabel: sessLbl, mode: 'door' }))],
        [tStr('thi.print_seat_proctor'), () => checkPop(printSeatingChart(curTerm, rmFull, seatData.seats, { sessionLabel: sessLbl, mode: 'proctor' }))],
        [tStr('thi.print_labels'), () => checkPop(printDeskLabels(curTerm, [{ ...rmFull, students: seatData.seats }]))],
      ]);
    },
    stuReady: b => openExamReadinessModal(b.dataset.i || curTerm?.id),
  };
}
