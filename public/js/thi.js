/* ================= Danh mục "Thi" — Giao diện Đợt 1 =================
 * Giáo viên / Quản trị: 5 tab (Đợt thi, Lịch thi, Phòng thi, Số báo danh, Sơ đồ chỗ ngồi).
 * Học sinh: "Lịch thi của tôi" (chỉ thấy đợt Đã công bố của chính mình + lịch cũ).
 * Đầy đủ song ngữ VI/EN, sáng/tối, đáp ứng 360 / 390 / 1440 px. */
import { $, $$, api, esc, html, put, st, ic, modal, confirm, menu, toast, head, empty, tabs, seg, tag, opts, save, reload } from './core.js';
import { t, tStr } from './i18n.js';
import * as S from './student.js';
import { printDoorList, printSubmitSheet, printSeatingChart, printExamCards, printDeskLabels, printSchoolSchedule, printProctorSchedule } from './thi-print.js';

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

function stepsBarHtml(term) {
  if (!term?.steps) return '';
  return html`<div class="thi-steps" role="list" aria-label="${t('thi.steps_aria')}">
    ${term.steps.map((s, i) => html`<div class="thi-step ${s.ok ? 'ok' : ''}" role="listitem">
      <span class="thi-step-n">${i + 1}</span>
      <div class="grow">
        <b>${t(STEP_LBL[s.key])}</b>
        <small>${s.ok
          ? t('thi.step_done', { count: s.count })
          : s.key === 'students' ? t('thi.step_miss_students')
          : s.key === 'schedule' ? t('thi.step_miss_schedule')
          : s.key === 'sbd' ? t('thi.step_miss_sbd', { n: s.missing })
          : s.key === 'rooms' ? (s.shortSeats ? t('thi.step_short_seats', { n: s.shortSeats }) : t('thi.step_miss_rooms', { n: s.missing }))
          : t('thi.step_miss_seating', { n: s.missing })}</small>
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
    ctx.fillText(`• ${s.subject_name}: ${s.exam_date} · Có mặt ${s.arrive_time} · Làm bài ${s.start_time} (${s.duration_min}')`, 44, 326 + i * 24);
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
  const rowsN = Number(tm.room_grid.rows_n) || 5, colsN = Number(tm.room_grid.cols_n) || 4, spd = Number(tm.room_grid.seats_per_desk) || 2;
  const totalCols = colsN * spd;
  const broken = new Set(tm.room_grid.broken_seats || []);
  const colBlocks = [];
  for (let d = 0; d < colsN; d++) {
    const desks = [];
    for (let r = 0; r < rowsN; r++) {
      const pair = [];
      for (let k = 0; k < spd; k++) {
        const no = r * totalCols + (d * spd + k) + 1;
        const mine = no === Number(tm.seat_no);
        const brk = broken.has(no);
        pair.push(html`<div class="thi-seat ${mine ? 'sel' : brk ? 'broken' : 'empty'}" style="min-height:46px;cursor:default">
          <div class="thi-seat-top"><span>#${no}</span></div>
          ${mine ? html`<div class="thi-seat-name">${t('thi.my_seat_label')}</div>` : brk ? html`<div class="thi-seat-sub">${t('thi.seat_broken')}</div>` : ''}
        </div>`);
      }
      desks.push(html`<div class="thi-desk-pair" style="grid-template-columns:repeat(${spd},minmax(0,1fr))">${pair}</div>`);
    }
    colBlocks.push(html`<div class="thi-col"><div class="thi-col-h">Dãy ${d + 1}</div>${desks}</div>`);
  }
  return html`<div class="mt"><h3>${t('thi.my_seat_only')} — ${tm.room_name} (${colsN} dãy × ${rowsN} bàn × ${spd} ghế)</h3>
    <div class="thi-stage"><div class="thi-door">${t('thi.seat_door')}</div><div class="thi-board">${t('thi.seat_board')}</div><div class="thi-desk">${t('thi.seat_desk')}</div></div>
    <div class="tw"><div class="thi-aisles" style="grid-template-columns:repeat(${colsN},minmax(180px,1fr))">${colBlocks}</div></div></div>`;
}

/* ---------- Màn hình Học sinh: "Lịch thi của tôi" ---------- */
async function studentThiPage(m, a, qs) {
  const d = await api('myExamSchedule');
  const terms = d.terms || [];
  const stuName = d.student_name || st.me?.name || '';
  const nowMs = Date.now();
  const upcoming = [];
  for (const tm of terms) {
    for (const s of tm.sessions || []) {
      const ts = Date.parse(`${s.exam_date}T${s.start_time}:00+07:00`);
      upcoming.push({ ...s, term: tm, ts });
    }
  }
  upcoming.sort((x, y) => x.ts - y.ts);
  const nextEv = upcoming.find(x => x.ts > nowMs);
  const cdText = nextEv ? (() => {
    const diff = nextEv.ts - nowMs;
    const days = Math.floor(diff / 864e5), hrs = Math.floor((diff % 864e5) / 36e5);
    return days > 0 ? tStr('thi.cd_days', { days, hrs }) : tStr('thi.cd_hours', { hrs: Math.max(1, hrs) });
  })() : '';

  put(m, html`${head(tStr('nav.my_exam_schedule'), tStr('thi.student_sub'))}
    ${nextEv ? html`<div class="card thi-next"><div class="row sp"><div><span class="tag ok">${t('thi.next_exam')}</span><h2 class="mt" style="margin-bottom:4px">${nextEv.subject_name}</h2><p class="mut sm">${nextEv.term.title} · ${nextEv.exam_date} · ${t('thi.arrive')} ${nextEv.arrive_time} · ${t('thi.start')} ${nextEv.start_time} (${nextEv.duration_min}')</p></div><div class="thi-cd"><b>${cdText}</b>${nextEv.term.sbd ? html`<small>${t('thi.sbd')}: <span class="mono">${nextEv.term.sbd}</span></small>` : ''}</div></div></div>` : ''}
    ${terms.length ? terms.map((tm, idx) => html`<section class="card">
      <div class="row sp"><div><h2>${tm.title}</h2><p class="mut sm">${tm.school_year || ''}${tm.class_name ? ' · ' + tm.class_name : ''}${tm.sbd ? html` · <b>${t('thi.sbd')}: <span class="mono">${tm.sbd}</span></b>` : ''}${tm.room_name ? html` · ${t('thi.room')}: <b>${tm.room_name}</b>` : ''}${tm.seat_no ? html` · ${t('thi.seat')}: <b>${tm.seat_no}</b>` : ''}</p></div>
        <div class="row"><button type="button" class="btn min pri" data-a="savePng" data-i="${idx}">${t('thi.save_card_png')}</button><button type="button" class="btn min" data-a="saveIcs" data-i="${idx}">${t('thi.add_ics')}</button></div>
      </div>
      ${tm.sessions.length ? html`<div class="tw"><table><thead><tr><th>${t('thi.col_subject')}</th><th>${t('thi.col_date')}</th><th>${t('thi.arrive')}</th><th>${t('thi.start')}</th><th class="n">${t('thi.col_dur')}</th><th>${t('thi.col_mode')}</th><th>${t('thi.col_notes')}</th></tr></thead><tbody>
        ${tm.sessions.map(s => html`<tr><td><b>${s.subject_name}</b></td><td>${s.exam_date}</td><td>${s.arrive_time}</td><td>${s.start_time}</td><td class="n">${s.duration_min}'</td><td>${tag(MODE_LBL(s.mode), s.mode === 'online' ? 'p' : '')}</td><td class="mut sm">${s.notes || '—'}</td></tr>`)}
      </tbody></table></div>` : html`<p class="mut">${t('thi.no_sessions')}</p>`}
      ${studentSeatMapHtml(tm)}
    </section>`) : html`<div class="card"><p class="mut">${t('thi.student_empty')}</p></div>`}
    <div id="legacySched"></div>`);
  // Giữ lịch thi cũ (#/lich-thi) ngay bên dưới để không mất dữ liệu cũ
  const leg = $('#legacySched', m);
  if (leg) { try { await S.schedule(leg, a, qs); } catch { } }
  return {
    savePng: b => { const tm = terms[+b.dataset.i]; if (tm) downloadCardPng(stuName, tm); },
    saveIcs: b => { const tm = terms[+b.dataset.i]; if (tm) downloadTermIcs(tm); },
  };
}

/* ---------- Lịch thi theo Tháng / Tuần / Danh sách ---------- */
function renderSessionsView(sessions, viewMode, refDate) {
  if (viewMode === 'list') {
    if (!sessions.length) return empty(tStr('thi.no_sessions'), tStr('thi.no_sessions_sub'));
    return html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('thi.col_subject')}</th><th>${t('thi.col_grade')}</th><th>${t('thi.col_date')}</th><th>${t('thi.arrive')}</th><th>${t('thi.start')}</th><th class="n">${t('thi.col_dur')}</th><th>${t('thi.col_mode')}</th><th>${t('thi.col_notes')}</th><th></th></tr></thead><tbody>
      ${sessions.map(s => html`<tr>
        <td><b>${s.subject_name}</b>${s.contest_title ? html`<small class="mut">${t('thi.linked_contest')}: ${s.contest_title}</small>` : ''}</td>
        <td>${s.grade ? tStr('material.khoi') + ' ' + s.grade : tStr('thi.all_grades')}</td>
        <td>${s.exam_date}</td><td>${s.arrive_time}</td><td>${s.start_time}</td><td class="n">${s.duration_min}'</td>
        <td>${tag(MODE_LBL(s.mode), s.mode === 'online' ? 'p' : '')}</td>
        <td class="mut sm">${s.notes || '—'}</td>
        <td><div class="row"><button type="button" class="btn min" data-a="editSess" data-i="${s.id}">${t('material.sua')}</button><button type="button" class="btn min dan" data-a="delSess" data-i="${s.id}">${t('music.xoa')}</button></div></td>
      </tr>`)}
    </tbody></table></div></div>`;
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
        ${list.map(s => html`<button type="button" class="thi-cal-ev" data-a="editSess" data-i="${s.id}"><b>${s.start_time} ${s.subject_name}</b><small>${s.grade ? 'K' + s.grade + ' · ' : ''}${s.duration_min}'</small></button>`)}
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
  let viewMode = qs.get('xem') || 'list';
  let sbdPreview = null;
  let termSessData = null, termStuData = null, termRoomsData = null, catRooms = [], seatData = null;
  let selRoomId = qs.get('phong') || sessionStorage.getItem('edumax-thi-room') || '';
  let selSessId = qs.get('buoi') || '';
  let lastRoomMove = null, lastSeatSwap = null, pickedSeat = null, seatWarn = '', attMode = false;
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
  if (curTerm && tab === 'sbd') termStuData = await api('examTermStudents', { term_id: curTerm.id });
  if (curTerm && (tab === 'phong-thi' || tab === 'so-do')) {
    [termRoomsData, catRooms] = await Promise.all([api('examTermRooms', { term_id: curTerm.id }), api('examCatalogRooms')]);
    if (!selRoomId || !termRoomsData.rooms.some(r => r.id === selRoomId)) selRoomId = termRoomsData.rooms[0]?.id || '';
    if (selRoomId) try { sessionStorage.setItem('edumax-thi-room', selRoomId); } catch { }
    if (tab === 'so-do' && selRoomId) {
      if (curTerm.seating_mode === 'per_session' && !selSessId) selSessId = termSessData?.sessions?.[0]?.id || '';
      seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId });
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
        <div class="f"><span>${t('thi.grades')}</span><div class="row">${[6, 7, 8, 9, 10, 11, 12].map(g => html`<label class="chk" style="margin:0 10px 6px 0"><input type="checkbox" name="g_${g}" ${selGrades.has(g) ? 'checked' : ''}><span>${t('material.khoi')} ${g}</span></label>`)}</div></div>
        <div class="f"><span>${t('thi.classes')}</span><div class="kl-students">${activeClasses.map(c => html`<label class="chk"><input type="checkbox" name="c_${c.id}" ${selClasses.has(c.id) ? 'checked' : ''}><span>${c.name}${c.grade ? ' (K' + c.grade + ')' : ''}</span></label>`)}</div></div>`,
      okText: tStr('common.save'),
      ok: async f => {
        const grades = [6, 7, 8, 9, 10, 11, 12].filter(g => f['g_' + g]);
        const class_ids = activeClasses.filter(c => f['c_' + c.id]).map(c => c.id);
        const r = await api('saveExamTerm', { id: tm?.id, title: f.title, school_year: f.school_year, start_date: f.start_date, end_date: f.end_date, status: f.status || tm?.status || 'draft', grades, class_ids });
        try { sessionStorage.setItem('edumax-thi-term', r.id); } catch { }
        toast(tStr('thi.saved'));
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
    modal({
      title: s ? tStr('thi.edit_session') : tStr('thi.new_session'),
      wide: true,
      body: html`
        <div class="fg">
          <label class="f"><span>${t('thi.col_subject')}</span><input name="subject_name" list="subjList" value="${s?.subject_name || ''}" required><datalist id="subjList">${subjects.map(x => html`<option value="${x.name}"></option>`)}</datalist></label>
          <label class="f"><span>${t('thi.col_grade')}</span><select name="grade">${opts([['', tStr('thi.all_grades')], ...[6, 7, 8, 9, 10, 11, 12].map(g => [String(g), tStr('material.khoi') + ' ' + g])], s?.grade ? String(s.grade) : '')}</select></label>
        </div>
        <div class="fg">
          <label class="f"><span>${t('thi.col_date')}</span><input type="date" name="exam_date" value="${s?.exam_date || curTerm.start_date || ''}" required></label>
          <label class="f"><span>${t('thi.arrive')}</span><input type="time" name="arrive_time" value="${s?.arrive_time || '07:15'}" required></label>
          <label class="f"><span>${t('thi.start')}</span><input type="time" name="start_time" value="${s?.start_time || '07:30'}" required></label>
          <label class="f"><span>${t('thi.col_dur')}</span><input type="number" name="duration_min" min="5" max="360" value="${s?.duration_min || 60}" required></label>
        </div>
        <div class="fg">
          <label class="f"><span>${t('thi.col_mode')}</span><select name="mode">${opts([['paper', tStr('thi.mode_paper')], ['lab', tStr('thi.mode_lab')], ['online', tStr('thi.mode_online')]], s?.mode || 'paper')}</select></label>
          <label class="f"><span>${t('thi.link_contest')}</span><select name="contest_id">${opts([['', '—'], ...contests.map(c => [c.id, c.title])], s?.contest_id || '')}</select></label>
        </div>
        ${s?.contest_id ? html`<label class="chk"><input type="checkbox" name="sync_contest_time"><span>${t('thi.ask_sync_contest')}</span></label>` : ''}
        <label class="f"><span>${t('thi.col_notes')}</span><textarea name="notes" rows="2">${s?.notes || ''}</textarea></label>`,
      okText: tStr('common.save'),
      ok: async f => {
        await api('saveExamTermSession', {
          id: s?.id,
          term_id: curTerm.id,
          subject_name: f.subject_name,
          grade: f.grade || null,
          exam_date: f.exam_date,
          arrive_time: f.arrive_time,
          start_time: f.start_time,
          duration_min: Number(f.duration_min) || 60,
          mode: f.mode,
          contest_id: f.contest_id || null,
          sync_contest_time: !!f.sync_contest_time,
          notes: f.notes,
        });
        toast(tStr('thi.saved'));
        reload();
      },
    });
  };

  const renderMain = () => {
    const termPicker = terms.length ? html`<div class="row mb" style="align-items:center"><label class="row" style="gap:8px"><b>${t('thi.current_term')}:</b><select data-change="pickTerm" style="width:auto;min-width:240px">${opts(terms.map(x => [x.id, `${x.title} (${x.school_year || '—'})`]), curTerm?.id || '')}</select></label>${curTerm ? STATUS_TAG(curTerm.status) : ''}</div>` : '';
    let body = '';
    if (tab === 'dot-thi') {
      body = html`
        ${curTerm ? stepsBarHtml(curTerm) : ''}
        ${terms.length ? html`<div class="card flat"><div class="tw"><table><thead><tr><th>${t('thi.term_title')}</th><th>${t('thi.school_year')}</th><th>${t('thi.date_range')}</th><th>${t('thi.status')}</th><th></th></tr></thead><tbody>
          ${terms.map(tm => html`<tr>
            <td><b>${tm.title}</b><small class="mut">${tm.steps[0].count} ${t('class.students')} · ${tm.steps[1].count} ${t('thi.sessions_word')}</small></td>
            <td>${tm.school_year || '—'}</td>
            <td>${tm.start_date || '—'}${tm.end_date ? ' → ' + tm.end_date : ''}</td>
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
      const sessList = termSessData?.sessions || [];
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${conflicts.length ? html`<div class="note bad" role="alert"><b>${t('thi.conflicts_title', { count: conflicts.length })}</b><ul>${conflicts.map(c => html`<li>${c.message}</li>`)}</ul></div>` : ''}
        <div class="row sp mb">
          ${seg([['list', tStr('thi.view_list')], ['week', tStr('thi.view_week')], ['month', tStr('thi.view_month')]], viewMode, 'view')}
          <div class="row">
            <button type="button" class="btn pri min" data-a="newSess">${ic('plus')}${t('thi.new_session')}</button>
            <button type="button" class="btn min" data-a="impSess">${t('thi.import_xlsx')}</button>
            <button type="button" class="btn min" data-a="expSess">${t('thi.export_xlsx')}</button>
          </div>
        </div>
        ${renderSessionsView(sessList, viewMode, curTerm.start_date)}
        <div id="legacySched" class="mt"></div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    } else if (tab === 'sbd') {
      const stu = termStuData?.students || [];
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        <div class="card">
          <h2>${t('thi.sbd_auto_title')}</h2>
          ${curTerm.sbd_locked ? html`<div class="note warn">${t('thi.sbd_locked_note')}</div>` : ''}
          <div class="fg">
            <label class="f"><span>${t('thi.sbd_prefix')}</span><input id="sbdPref" value="${curTerm.sbd_prefix || ''}" placeholder="vd K10-" maxlength="12"></label>
            <label class="f"><span>${t('thi.sbd_start')}</span><input id="sbdStart" type="number" min="1" value="${curTerm.sbd_start || 100001}"></label>
            <label class="f"><span>${t('thi.sbd_digits')}</span><input id="sbdDigits" type="number" min="1" max="12" value="${curTerm.sbd_digits || 6}"></label>
          </div>
          <div class="row">
            <button type="button" class="btn" data-a="pvSbd">${t('thi.sbd_preview')}</button>
            <button type="button" class="btn pri" data-a="genSbd">${t('thi.sbd_generate')}</button>
            <button type="button" class="btn" data-a="impSbd">${t('thi.sbd_import')}</button>
          </div>
          ${sbdPreview ? html`<div class="mt"><h3>${t('thi.sbd_preview_title', { count: sbdPreview.count })}</h3><div class="tw"><table><thead><tr><th>${t('thi.sbd')}</th><th>${t('teacher.ho_ten')}</th><th>${t('mobile.lop')}</th><th>${t('thi.col_grade')}</th></tr></thead><tbody>${sbdPreview.sample.map(r => html`<tr><td class="mono"><b>${r.new_sbd}</b></td><td>${r.name}</td><td>${r.class_name || '—'}</td><td>${r.grade ? 'K' + r.grade : '—'}</td></tr>`)}</tbody></table></div></div>` : ''}
        </div>
        <div class="card flat"><div class="tw"><table><thead><tr><th>#</th><th>${t('thi.sbd')}</th><th>${t('teacher.ho_ten')}</th><th>${t('mobile.lop')}</th><th>${t('thi.col_grade')}</th></tr></thead><tbody>
          ${stu.length ? stu.map((s, i) => html`<tr><td class="n">${i + 1}</td><td class="mono"><b>${s.sbd || '—'}</b></td><td>${s.name}</td><td>${s.class_name || '—'}</td><td>${s.grade ? 'K' + s.grade : '—'}</td></tr>`) : html`<tr><td colspan="5" class="mut">${t('thi.step_miss_students')}</td></tr>`}
        </tbody></table></div></div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    } else if (tab === 'phong-thi') {
      const rd = termRoomsData;
      const rooms = rd?.rooms || [];
      const warns = rd?.warnings || [];
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${rd?.shortSeats ? html`<div class="note bad" role="alert">${t('thi.rooms_short_warn', { n: rd.shortSeats })}</div>` : ''}
        ${warns.length ? html`<div class="note warn" role="alert"><ul>${warns.map(w => html`<li>${w.message}</li>`)}</ul></div>` : ''}
        ${rd?.suggestBalance ? html`<div class="note">${t('thi.rooms_balance_hint')} <button type="button" class="btn min pri" data-a="balanceRooms">${t('thi.rooms_balance_btn')}</button></div>` : ''}
        <div class="card">
          <h2>${t('thi.rooms_auto_title')}</h2>
          <div class="fg">
            <label class="f"><span>${t('thi.rooms_max')} (≤ 48)</span><input id="rmMax" type="number" min="1" max="48" value="24"></label>
            <label class="f"><span>${t('thi.rooms_mode')}</span><select id="rmMode">${opts([['sbd', tStr('thi.rmode_sbd')], ['class', tStr('thi.rmode_class')], ['mix', tStr('thi.rmode_mix')]], 'sbd')}</select></label>
          </div>
          <div class="row">
            <button type="button" class="btn pri" data-a="autoRooms">${t('thi.rooms_assign_btn')}</button>
            <button type="button" class="btn" data-a="addRoom">${ic('plus')}${t('thi.rooms_add')}</button>
            <button type="button" class="btn" data-a="catRooms">${t('thi.rooms_catalog')} (${catRooms.length})</button>
            ${lastRoomMove ? html`<button type="button" class="btn" data-a="undoMove">${t('thi.room_undo_move')}</button>` : ''}
            <button type="button" class="btn" data-a="printMenu">${t('thi.print_menu')}</button>
            <button type="button" class="btn" data-a="expRooms">${t('thi.export_xlsx')}</button>
          </div>
        </div>
        ${rooms.length ? html`<div class="grid">${rooms.map(r => html`<article class="card">
          <div class="row sp"><div><h3>${r.name} ${r.is_support ? tag(tStr('thi.room_support'), 'p') : ''}</h3><small class="mut">${r.location ? r.location + ' · ' : ''}${r.students.length}/${r.usable_capacity} ${t('class.students')}${r.broken_seats.length ? ` · ${r.broken_seats.length} ${tStr('thi.seat_broken')}` : ''}</small></div>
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
      const rowsN = rm ? (Number(rm.rows_n) || 5) : 5;
      const colsN = rm ? (Number(rm.cols_n) || 4) : 4;
      const spd = rm ? (Number(rm.seats_per_desk) || 2) : 2;
      const totalCols = colsN * spd;
      const broken = new Set(rm?.broken_seats || []);
      const colBlocks = [];
      const ATT_TAG = s => s?.attendance === 'present' ? tag(tStr('thi.att_present'), 'ok')
        : s?.attendance === 'absent' ? tag(tStr('thi.att_absent'), 'bad')
        : s?.attendance === 'late' ? tag(tStr('thi.att_late'), 'warn') : '';
      for (let d = 0; d < colsN; d++) {
        const desks = [];
        for (let r = 0; r < rowsN; r++) {
          const pair = [];
          for (let k = 0; k < spd; k++) {
            const no = r * totalCols + (d * spd + k) + 1;
            const isBroken = broken.has(no), s = bySeat.get(no);
            const cls = isBroken ? 'broken' : s ? (s.locked ? 'locked' : '') : 'empty';
            pair.push(html`<div class="thi-seat ${cls} ${pickedSeat === no ? 'sel' : ''}" data-seat="${no}" draggable="${!attMode && !isBroken && !!s && !s.locked}">
              <div class="thi-seat-top"><span>#${no}</span><span>${s?.variant_code ? html`<b class="mono">${s.variant_code}</b>` : ''}${!attMode && s ? html` <button type="button" class="thi-lock-btn" data-lock="${s.user_id}" data-v="${s.locked ? 0 : 1}" title="${s.locked ? tStr('thi.seat_unlocked') : tStr('thi.seat_locked')}">${s.locked ? '🔒' : '🔓'}</button>` : ''}</span></div>
              ${isBroken ? html`<div class="thi-seat-sub">${t('thi.seat_broken')}</div>` : s ? html`<div class="mono" style="font-size:12px">${s.sbd || ''}</div><div class="thi-seat-name">${s.name}</div><div class="thi-seat-sub">${s.class_name || ''}</div>${ATT_TAG(s)}` : html`<div class="thi-seat-sub">${t('thi.seat_empty')}</div>`}
            </div>`);
          }
          desks.push(html`<div class="thi-desk-wrap"><span class="thi-desk-lbl">Bàn ${r + 1}</span><div class="thi-desk-pair" style="grid-template-columns:repeat(${spd},minmax(0,1fr))">${pair}</div></div>`);
        }
        colBlocks.push(html`<div class="thi-col"><div class="thi-col-h">Dãy ${d + 1}</div>${desks}</div>`);
      }
      body = curTerm ? html`
        ${stepsBarHtml(curTerm)}
        ${seatWarn ? html`<div class="note warn">${seatWarn}</div>` : ''}
        <div class="card">
          <div class="row sp mb">
            <div class="row">
              <select data-change="pickRoom" style="width:auto;min-width:170px">${opts(rooms.map(r => [r.id, `${r.name} (${r.students.length})`]), selRoomId)}</select>
              ${seg([['shared', tStr('thi.seat_mode_shared')], ['per_session', tStr('thi.seat_mode_session')]], curTerm.seating_mode || 'shared', 'seatMode')}
              ${seg([['edit', tStr('thi.edit_mode')], ['att', tStr('thi.att_mode')]], attMode ? 'att' : 'edit', 'attToggle')}
              ${curTerm.seating_mode === 'per_session' && termSessData?.sessions?.length ? html`<select data-change="pickSess" style="width:auto">${opts(termSessData.sessions.map(s => [s.id, `${s.subject_name} (${s.exam_date} ${s.start_time})`]), selSessId)}</select>` : ''}
            </div>
            <div class="row">
              ${lastSeatSwap ? html`<button type="button" class="btn min" data-a="undoSeat">${t('thi.seat_undo')}</button>` : ''}
              ${rm ? html`<button type="button" class="btn min" data-a="printSeat">${t('thi.print_seat')}</button>` : ''}
            </div>
          </div>
          ${rm ? html`<div class="fg">
            <label class="f"><span>${t('thi.seat_pattern')}</span><select id="seatPat">${opts([['snake', tStr('thi.pat_snake')], ['column', tStr('thi.pat_column')], ['random', tStr('thi.pat_random')], ['interleave', tStr('thi.pat_interleave')]], 'snake')}</select></label>
            <label class="f"><span>${t('thi.seat_variants')}</span><input id="seatVars" value="101, 102, 103, 104"></label>
          </div>
          <div class="row mb"><button type="button" class="btn pri" data-a="arrangeSeats">${t('thi.seat_arrange')}</button><small class="mut">${t('thi.seat_hint')}</small></div>
          <div class="thi-stage"><div class="thi-door">${t('thi.seat_door')}</div><div class="thi-board">${t('thi.seat_board')} (${colsN} dãy × ${rowsN} bàn × ${spd} ghế)</div><div class="thi-desk">${t('thi.seat_desk')}</div></div>
          <div class="tw"><div class="thi-aisles" id="seatGrid" style="grid-template-columns:repeat(${colsN},minmax(220px,1fr))">${colBlocks}</div></div>` : html`<p class="mut">${t('thi.step_miss_rooms', { n: curTerm.steps[0].count })}</p>`}
        </div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    }

    put(m, html`${head(tStr('nav.thi'), tStr('thi.head_sub'), html`<button type="button" class="btn pri" data-a="newTerm">${ic('plus')}${t('thi.new_term')}</button>`)}
      ${tabs(TABS, tab)}
      ${termPicker}
      ${body}`);
    if (tab === 'lich-thi') {
      const leg = $('#legacySched', m);
      if (leg) S.schedule(leg, a, qs).catch(() => {});
    }
    if (tab === 'so-do') {
      const rm = seatData?.room || null;
      const bySeat = new Map((seatData?.seats || []).filter(s => s.seat_no).map(s => [Number(s.seat_no), s]));
      const grid = $('#seatGrid', m);
      if (grid && rm) {
        let dragFrom = null;
        const doSwap = async (sa, sb) => {
          if (!sa || !sb || sa === sb) return;
          try {
            seatData = await api('swapExamSeats', { term_id: curTerm.id, room_id: rm.id, session_id: selSessId, seat_a: sa, seat_b: sb });
            lastSeatSwap = { room_id: rm.id, session_id: selSessId, a: sa, b: sb };
            pickedSeat = null;
            toast(tStr('thi.seat_swapped', { a: sa, b: sb }));
            renderMain();
          } catch (e) { toast(e.message || tStr('common.error'), true); pickedSeat = null; renderMain(); }
        };
        grid.addEventListener('dragstart', e => { const c = e.target.closest('[data-seat]'); if (c) dragFrom = +c.dataset.seat; });
        grid.addEventListener('dragover', e => { if (e.target.closest('[data-seat]')) e.preventDefault(); });
        grid.addEventListener('drop', e => { const c = e.target.closest('[data-seat]'); if (c && dragFrom) { e.preventDefault(); const to = +c.dataset.seat; const from = dragFrom; dragFrom = null; doSwap(from, to); } });
        grid.addEventListener('click', async e => {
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
    newTerm: () => openTermForm(null),
    editTerm: b => openTermForm(terms.find(x => x.id === b.dataset.i)),
    stuTerm: b => openStudentsModal(terms.find(x => x.id === b.dataset.i)),
    cloneTerm: async b => { const r = await api('cloneExamTerm', { id: b.dataset.i }); try { sessionStorage.setItem('edumax-thi-term', r.id); } catch { } toast(tStr('thi.cloned')); reload(); },
    delTerm: b => confirm(tStr('thi.del_term_title'), tStr('thi.del_term_body'), tStr('music.xoa'), async () => { await api('deleteExamTerm', { id: b.dataset.i }); toast(tStr('rubrics.da_xoa')); reload(); }),
    newSess: () => openSessionForm(null),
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
    pvSbd: async () => {
      sbdPreview = await api('previewExamSbd', { term_id: curTerm.id, prefix: $('#sbdPref')?.value || '', start: Number($('#sbdStart')?.value) || 1, digits: Number($('#sbdDigits')?.value) || 6 });
      renderMain();
    },
    genSbd: async () => {
      const payload = { term_id: curTerm.id, prefix: $('#sbdPref')?.value || '', start: Number($('#sbdStart')?.value) || 1, digits: Number($('#sbdDigits')?.value) || 6 };
      const runGen = async (confirmRenumber = false) => {
        const r = await api('generateExamSbd', { ...payload, confirm_renumber: confirmRenumber });
        toast(tStr('thi.sbd_done', { count: r.count, first: r.first, last: r.last }));
        sbdPreview = null;
        reload();
      };
      if (curTerm.sbd_locked) confirm(tStr('thi.sbd_renum_title'), tStr('thi.sbd_renum_body'), tStr('thi.sbd_generate'), () => runGen(true));
      else await runGen(false);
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
    autoRooms: async () => {
      termRoomsData = await api('autoAssignExamRooms', { term_id: curTerm.id, max_per_room: Number($('#rmMax')?.value) || 24, mode: $('#rmMode')?.value || 'sbd', balance: false });
      toast(tStr('thi.saved')); reload();
    },
    balanceRooms: async () => {
      termRoomsData = await api('autoAssignExamRooms', { term_id: curTerm.id, max_per_room: Number($('#rmMax')?.value) || 24, mode: $('#rmMode')?.value || 'sbd', balance: true });
      toast(tStr('thi.saved')); reload();
    },
    addRoom: () => {
      const proctors = termRoomsData?.proctors || [];
      modal({
        title: tStr('thi.rooms_add'), wide: true,
        body: html`
          ${catRooms.length ? html`<label class="f"><span>${t('thi.rooms_catalog')}</span><select name="room_id">${opts([['', '— Nhập mới —'], ...catRooms.map(c => [c.id, `${c.name} (${c.capacity} chỗ)`])], '')}</select></label>` : ''}
          <div class="fg"><label class="f"><span>${t('thi.room_name')}</span><input name="name" placeholder="Phòng 01" required></label><label class="f"><span>${t('thi.room_loc')}</span><input name="location" placeholder="Dãy A, tầng 2"></label></div>
          <div class="fg"><label class="f"><span>${t('thi.room_cap')} (≤ 48)</span><input type="number" name="capacity" value="40" min="1" max="48"></label><label class="f"><span>${t('thi.room_rows')}</span><input type="number" name="rows_n" value="5" min="1" max="12"></label><label class="f"><span>${t('thi.room_cols')}</span><input type="number" name="cols_n" value="4" min="1" max="6"></label><label class="f"><span>${t('thi.room_spd')}</span><input type="number" name="seats_per_desk" value="2" min="1" max="4"></label></div>
          <label class="f"><span>${t('thi.room_broken')}</span><input name="broken_seats" placeholder="vd 3, 12"></label>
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
          <label class="f"><span>${t('thi.room_broken')}</span><input name="broken_seats" value="${(r.broken_seats || []).join(', ')}"></label>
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
    goSeat: b => { try { sessionStorage.setItem('edumax-thi-room', b.dataset.i); } catch { } location.hash = `#/thi?tab=so-do&dot=${curTerm.id}&phong=${b.dataset.i}`; },
    expRooms: async () => { const r = await api('exportExamTermRooms', { term_id: curTerm.id }); dlXlsx(r); },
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
    pickRoom: async b => { selRoomId = b.value; pickedSeat = null; try { sessionStorage.setItem('edumax-thi-room', selRoomId); } catch { } seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId }); renderMain(); },
    pickSess: async b => { selSessId = b.value; pickedSeat = null; seatData = await api('examSeating', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId }); renderMain(); },
    seatMode: async b => { await api('setExamSeatingMode', { term_id: curTerm.id, seating_mode: b.dataset.k }); reload(); },
    arrangeSeats: async () => {
      if (!selRoomId) return;
      const r = await api('autoArrangeExamSeats', { term_id: curTerm.id, room_id: selRoomId, session_id: selSessId, pattern: $('#seatPat')?.value || 'snake', variants: $('#seatVars')?.value || '' });
      seatData = r; seatWarn = r.variantWarning || ''; pickedSeat = null;
      toast(tStr('thi.saved'));
      renderMain();
    },
    undoSeat: async () => {
      if (!lastSeatSwap) return;
      seatData = await api('swapExamSeats', { term_id: curTerm.id, room_id: lastSeatSwap.room_id, session_id: lastSeatSwap.session_id, seat_a: lastSeatSwap.a, seat_b: lastSeatSwap.b });
      lastSeatSwap = null;
      toast(tStr('thi.saved'));
      renderMain();
    },
    printSeat: () => {
      if (!seatData?.room) return;
      if (!printSeatingChart(curTerm, seatData.room, seatData.seats)) toast(tStr('thi.popup_blocked'), true);
    },
  };
}
