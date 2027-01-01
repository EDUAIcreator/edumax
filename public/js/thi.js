/* ================= Danh mục "Thi" — Giao diện Đợt 1 =================
 * Giáo viên / Quản trị: 5 tab (Đợt thi, Lịch thi, Phòng thi, Số báo danh, Sơ đồ chỗ ngồi).
 * Học sinh: "Lịch thi của tôi" (chỉ thấy đợt Đã công bố của chính mình + lịch cũ).
 * Đầy đủ song ngữ VI/EN, sáng/tối, đáp ứng 360 / 390 / 1440 px. */
import { $, $$, api, esc, html, put, st, ic, modal, confirm, toast, head, empty, tabs, seg, tag, opts, save, reload } from './core.js';
import { t, tStr } from './i18n.js';
import * as S from './student.js';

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

/* ---------- Màn hình Học sinh: "Lịch thi của tôi" ---------- */
async function studentThiPage(m, a, qs) {
  const d = await api('myExamSchedule');
  const terms = d.terms || [];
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
    ${terms.length ? terms.map(tm => html`<section class="card">
      <div class="row sp"><div><h2>${tm.title}</h2><p class="mut sm">${tm.school_year || ''}${tm.class_name ? ' · ' + tm.class_name : ''}${tm.sbd ? html` · <b>${t('thi.sbd')}: <span class="mono">${tm.sbd}</span></b>` : ''}${tm.room_name ? html` · ${t('thi.room')}: <b>${tm.room_name}</b>` : ''}${tm.seat_no ? html` · ${t('thi.seat')}: <b>${tm.seat_no}</b>` : ''}</p></div></div>
      ${tm.sessions.length ? html`<div class="tw"><table><thead><tr><th>${t('thi.col_subject')}</th><th>${t('thi.col_date')}</th><th>${t('thi.arrive')}</th><th>${t('thi.start')}</th><th class="n">${t('thi.col_dur')}</th><th>${t('thi.col_mode')}</th><th>${t('thi.col_notes')}</th></tr></thead><tbody>
        ${tm.sessions.map(s => html`<tr><td><b>${s.subject_name}</b></td><td>${s.exam_date}</td><td>${s.arrive_time}</td><td>${s.start_time}</td><td class="n">${s.duration_min}'</td><td>${tag(MODE_LBL(s.mode), s.mode === 'online' ? 'p' : '')}</td><td class="mut sm">${s.notes || '—'}</td></tr>`)}
      </tbody></table></div>` : html`<p class="mut">${t('thi.no_sessions')}</p>`}
    </section>`) : html`<div class="card"><p class="mut">${t('thi.student_empty')}</p></div>`}
    <div id="legacySched"></div>`);
  // Giữ lịch thi cũ (#/lich-thi) ngay bên dưới để không mất dữ liệu cũ
  const leg = $('#legacySched', m);
  if (leg) { try { await S.schedule(leg, a, qs); } catch { } }
  return {};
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
  let termSessData = null, termStuData = null;

  if (curTerm && tab === 'lich-thi') termSessData = await api('examTermSessions', { term_id: curTerm.id });
  if (curTerm && (tab === 'sbd' || tab === 'phong-thi' || tab === 'so-do')) termStuData = await api('examTermStudents', { term_id: curTerm.id });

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
    } else {
      body = curTerm ? html`${stepsBarHtml(curTerm)}<div class="card"><h2>${tab === 'phong-thi' ? t('thi.tab_rooms') : t('thi.tab_seating')}</h2><p class="mut">${t('thi.phase2_note')}</p></div>` : empty(tStr('thi.pick_term_first'), tStr('thi.empty_terms_sub'));
    }

    put(m, html`${head(tStr('nav.thi'), tStr('thi.head_sub'), html`<button type="button" class="btn pri" data-a="newTerm">${ic('plus')}${t('thi.new_term')}</button>`)}
      ${tabs(TABS, tab)}
      ${termPicker}
      ${body}`);
    if (tab === 'lich-thi') {
      const leg = $('#legacySched', m);
      if (leg) S.schedule(leg, a, qs).catch(() => {});
    }
  };

  renderMain();
  return {
    tab: b => goTab(b.dataset.k),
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
  };
}
