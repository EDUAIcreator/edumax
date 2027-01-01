// Nâng cấp "Lớp của tôi" — Đợt 2 (public/js/class-hub-dot2.js):
// - C.4 Bảng điểm kiểu Excel: cố định cột tên & tiêu đề, phím mũi tên/Enter/dán cột, hoàn tác,
//   ô trống = chưa có điểm (không tính 0), Lưu nháp vs Công bố, lịch sử sửa, xuất Excel, in phiếu điểm.
// - C.5 Chuyên cần ngày/tiết: mặc định Có mặt, chạm 1 lần đổi trạng thái (1 tay trên điện thoại),
//   tổng hợp tháng + Excel, duyệt đơn xin nghỉ của học sinh.
// - C.6 Tài liệu theo chương/bài (hẹn giờ, đổi thứ tự, hỏi đáp) & Thông báo lớp (ghim, hẹn giờ, xem ai đã đọc).
// - C.7 & D.3 Lịch lớp (tiết học + hạn bài giao).
import { $, api, html, put, raw, modal, toast, dt, esc, num, empty, confirm } from './core.js';

const ATT_STATES = ['present', 'late', 'excused', 'unexcused'];
const ATT_META = {
  present: { icon: '✓', label: 'Có mặt', cls: 'att-ok' },
  late: { icon: '⏰', label: 'Muộn', cls: 'att-late' },
  excused: { icon: '📝', label: 'Vắng có phép', cls: 'att-exc' },
  unexcused: { icon: '✕', label: 'Vắng không phép', cls: 'att-unexc' },
};

/* =========================================================================
 * 1. BẢNG ĐIỂM KIỂU EXCEL (C.4)
 * ========================================================================= */
export async function renderTeacherGradebookTab(host, classId) {
  put(host, html`<div class="card"><p class="mut">Đang tải bảng điểm...</p></div>`);
  let gb;
  try { gb = await api('classGradebookGet', { class_id: classId }); }
  catch (e) { put(host, html`<div class="card"><p class="err">${e.message}</p></div>`); return; }

  const undoStack = [];
  let dirty = new Map(); // key "colId:userId" -> { col_id, user_id, score }

  const draw = () => {
    const anyPub = gb.cols.some(c => c.published);
    put(host, html`
      <div class="card">
        <div class="row sp wrap" style="gap:8px">
          <div>
            <h2 style="margin:0">Bảng điểm lớp</h2>
            <p class="mut sm" style="margin:2px 0 0">Ô trống là <b>chưa có điểm</b> (không tính 0). Dùng mũi tên/Enter để di chuyển, dán trực tiếp cả cột từ Excel.</p>
          </div>
          <div class="row wrap" style="gap:6px">
            <button type="button" class="btn sm pri" id="gbAddCol">+ Thêm cột điểm</button>
            <button type="button" class="btn sm" id="gbUndo" ${undoStack.length ? '' : 'disabled'}>↩ Hoàn tác (${undoStack.length})</button>
            <button type="button" class="btn sm ok" id="gbSave" ${dirty.size ? '' : 'disabled'}>💾 Lưu nháp (${dirty.size})</button>
            <button type="button" class="btn sm" id="gbPubAll">${anyPub ? 'Ẩn về nháp' : '📢 Công bố điểm'}</button>
            <a class="btn sm" href="/xlsx/gradebook/${classId}" target="_blank">⬇ Xuất Excel</a>
          </div>
        </div>

        ${!gb.cols.length ? empty('Chưa có cột điểm nào', 'Bấm "+ Thêm cột điểm" để tạo cột kiểm tra miệng, 15 phút, giữa kỳ hoặc cuối kỳ.') : html`
          <div class="ch-gb-wrap mt">
            <table class="ch-gb-tbl">
              <thead>
                <tr>
                  <th class="ch-sticky-col">Họ tên học sinh</th>
                  ${gb.cols.map(col => html`
                    <th>
                      <div class="ch-gb-colhd">
                        <span>${col.title}</span>
                        <span class="badge ${col.published ? 'ok' : ''}">hs ${col.weight} · ${col.published ? 'Công bố' : 'Nháp'}</span>
                        <div class="row" style="gap:4px;justify-content:center;margin-top:4px">
                          <button type="button" class="btn sm" data-gb-edit="${col.id}" title="Sửa cột">✎</button>
                          <button type="button" class="btn sm" data-gb-pub="${col.id}" data-pub="${col.published ? 0 : 1}" title="Công bố/Nháp">${col.published ? '👁' : '📢'}</button>
                          <button type="button" class="btn sm" data-gb-del="${col.id}" title="Xóa cột">🗑</button>
                        </div>
                      </div>
                    </th>
                  `)}
                  <th>Điểm TB</th>
                  <th>Phiếu</th>
                </tr>
              </thead>
              <tbody>
                ${gb.rows.map((r, ri) => html`
                  <tr>
                    <td class="ch-sticky-col"><b>${r.name}</b><div class="mut sm">${r.username}</div></td>
                    ${gb.cols.map((col, ci) => {
                      const k = `${col.id}:${r.id}`;
                      const cur = dirty.has(k) ? dirty.get(k).score : gb.cells[k]?.score;
                      const val = cur === null || cur === undefined ? '' : String(cur);
                      return html`
                        <td>
                          <input class="ch-gb-in ${dirty.has(k) ? 'dirty' : ''}" type="text" inputmode="decimal"
                            data-r="${ri}" data-c="${ci}" data-col="${col.id}" data-uid="${r.id}"
                            value="${val}" placeholder="—">
                        </td>
                      `;
                    })}
                    <td class="num"><b>${r.avg === null || r.avg === undefined ? '—' : num(r.avg)}</b></td>
                    <td><button type="button" class="btn sm" data-gb-print="${r.id}">🖨 In</button></td>
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        `}

        ${gb.history?.length ? html`
          <details class="mt">
            <summary class="mut sm" style="cursor:pointer">Lịch sử sửa điểm gần đây (${gb.history.length} thay đổi)</summary>
            <ul class="list mt">
              ${gb.history.slice(0, 20).map(h => html`
                <li>
                  <div class="grow">
                    <b>${h.student_name || h.user_id}</b> · ${h.col_title || 'Cột điểm'}:
                    <span>${h.old_score === null ? 'trống' : h.old_score}</span> → <b>${h.new_score === null ? 'trống' : h.new_score}</b>
                  </div>
                  <span class="mut sm">${h.actor_name} · ${dt(h.created)}</span>
                </li>
              `)}
            </ul>
          </details>
        ` : ''}
      </div>
    `);

    const openColModal = (col = null) => modal({
      title: col ? `Sửa cột điểm: ${col.title}` : 'Thêm cột điểm mới',
      okText: col ? 'Lưu cột' : 'Tạo cột',
      body: html`
        <label class="f"><span>Tên cột điểm</span><input name="title" value="${col?.title || ''}" placeholder="VD: KT 15 phút lần 1" required maxlength="80"></label>
        <div class="row mt" style="gap:10px">
          <label class="f grow"><span>Hệ số</span><input name="weight" type="number" step="0.5" min="0.5" max="10" value="${col?.weight ?? 1}"></label>
          <label class="f grow"><span>Làm tròn (chữ số thập phân)</span>
            <select name="round_digits">
              <option value="0" ${col?.round_digits === 0 ? 'selected' : ''}>0 (số nguyên)</option>
              <option value="1" ${(col?.round_digits ?? 1) === 1 ? 'selected' : ''}>1 (VD: 8.5)</option>
              <option value="2" ${col?.round_digits === 2 ? 'selected' : ''}>2 (VD: 8.55)</option>
            </select>
          </label>
        </div>
      `,
      ok: async f => {
        await api('classGradeColSave', { class_id: classId, id: col?.id, title: f.title, weight: Number(f.weight) || 1, round_digits: Number(f.round_digits) });
        toast(col ? 'Đã cập nhật cột điểm.' : 'Đã thêm cột điểm mới.');
        renderTeacherGradebookTab(host, classId);
      },
    });

    $('#gbAddCol', host)?.addEventListener('click', () => openColModal());
    host.querySelectorAll('[data-gb-edit]').forEach(b => b.addEventListener('click', () => {
      const col = gb.cols.find(x => x.id === b.dataset.gbEdit);
      if (col) openColModal(col);
    }));
    host.querySelectorAll('[data-gb-del]').forEach(b => b.addEventListener('click', async () => {
      if (!await confirm('Xóa cột điểm này cùng toàn bộ điểm trong cột?')) return;
      await api('classGradeColDelete', { class_id: classId, id: b.dataset.gbDel });
      toast('Đã xóa cột điểm.');
      renderTeacherGradebookTab(host, classId);
    }));
    host.querySelectorAll('[data-gb-pub]').forEach(b => b.addEventListener('click', async () => {
      await api('classGradePublish', { class_id: classId, col_id: b.dataset.gbPub, published: b.dataset.pub === '1' });
      toast(b.dataset.pub === '1' ? 'Đã công bố cột điểm cho học sinh.' : 'Đã chuyển cột điểm về nháp.');
      renderTeacherGradebookTab(host, classId);
    }));
    $('#gbPubAll', host)?.addEventListener('click', async () => {
      const target = !anyPub;
      await api('classGradePublish', { class_id: classId, published: target });
      toast(target ? 'Đã công bố toàn bộ bảng điểm.' : 'Đã ẩn bảng điểm về nháp.');
      renderTeacherGradebookTab(host, classId);
    });

    const recordChange = (colId, userId, rawVal) => {
      const k = `${colId}:${userId}`;
      const prev = dirty.has(k) ? dirty.get(k).score : (gb.cells[k]?.score ?? null);
      const trimmed = String(rawVal ?? '').trim().replace(',', '.');
      const next = trimmed === '' ? null : Number(trimmed);
      if (next !== null && (!Number.isFinite(next) || next < 0 || next > 10)) {
        toast('Điểm phải từ 0 đến 10 hoặc để trống.', true);
        return false;
      }
      if (prev === next) return true;
      undoStack.push({ col_id: colId, user_id: userId, prev });
      dirty.set(k, { col_id: colId, user_id: userId, score: next });
      return true;
    };

    host.querySelectorAll('.ch-gb-in').forEach(inp => {
      inp.addEventListener('change', () => {
        if (recordChange(inp.dataset.col, inp.dataset.uid, inp.value)) {
          inp.classList.add('dirty');
          const sb = $('#gbSave', host); if (sb) { sb.disabled = false; sb.textContent = `💾 Lưu nháp (${dirty.size})`; }
          const ub = $('#gbUndo', host); if (ub) { ub.disabled = false; ub.textContent = `↩ Hoàn tác (${undoStack.length})`; }
        }
      });
      inp.addEventListener('keydown', e => {
        const r = Number(inp.dataset.r), c = Number(inp.dataset.c);
        let nr = r, nc = c;
        if (e.key === 'ArrowDown' || e.key === 'Enter') { nr = r + 1; e.preventDefault(); }
        else if (e.key === 'ArrowUp') { nr = r - 1; e.preventDefault(); }
        else if (e.key === 'ArrowRight') { nc = c + 1; e.preventDefault(); }
        else if (e.key === 'ArrowLeft') { nc = c - 1; e.preventDefault(); }
        else return;
        const target = host.querySelector(`.ch-gb-in[data-r="${nr}"][data-c="${nc}"]`);
        if (target) { target.focus(); target.select(); }
      });
      inp.addEventListener('paste', e => {
        const text = e.clipboardData?.getData('text') || '';
        if (!text.includes('\n') && !text.includes('\t')) return;
        e.preventDefault();
        const startR = Number(inp.dataset.r), startC = Number(inp.dataset.c);
        const lines = text.replace(/\r/g, '').split('\n').filter(l => l.length > 0);
        lines.forEach((line, dr) => {
          line.split('\t').forEach((val, dc) => {
            const cell = host.querySelector(`.ch-gb-in[data-r="${startR + dr}"][data-c="${startC + dc}"]`);
            if (cell && recordChange(cell.dataset.col, cell.dataset.uid, val.trim())) {
              cell.value = val.trim();
              cell.classList.add('dirty');
            }
          });
        });
        const sb = $('#gbSave', host); if (sb) { sb.disabled = false; sb.textContent = `💾 Lưu nháp (${dirty.size})`; }
        const ub = $('#gbUndo', host); if (ub) { ub.disabled = false; ub.textContent = `↩ Hoàn tác (${undoStack.length})`; }
        toast(`Đã dán ${lines.length} dòng điểm. Bấm "Lưu nháp" để ghi lại.`);
      });
    });

    $('#gbUndo', host)?.addEventListener('click', () => {
      const last = undoStack.pop();
      if (!last) return;
      const k = `${last.col_id}:${last.user_id}`;
      dirty.set(k, { col_id: last.col_id, user_id: last.user_id, score: last.prev });
      draw();
    });

    $('#gbSave', host)?.addEventListener('click', async () => {
      if (!dirty.size) return;
      try {
        await api('classGradeCellsSave', { class_id: classId, updates: [...dirty.values()] });
        toast(`Đã lưu ${dirty.size} ô điểm (có ghi lịch sử sửa).`);
        renderTeacherGradebookTab(host, classId);
      } catch (e) { toast(e.message, true); }
    });

    host.querySelectorAll('[data-gb-print]').forEach(b => b.addEventListener('click', () => {
      const stu = gb.rows.find(x => x.id === b.dataset.gbPrint);
      if (!stu) return;
      modal({
        title: `Phiếu điểm: ${stu.name}`,
        okText: '🖨 In phiếu điểm',
        body: html`
          <div class="card">
            <h3 style="margin:0 0 6px">${gb.class_name} — Phiếu điểm học sinh</h3>
            <p class="mut sm">Học sinh: <b>${stu.name}</b> (${stu.username})</p>
            <table class="tbl mt">
              <thead><tr><th>Cột điểm</th><th>Hệ số</th><th>Điểm</th></tr></thead>
              <tbody>
                ${gb.cols.map(col => {
                  const val = gb.cells[`${col.id}:${stu.id}`]?.score;
                  return html`<tr><td>${col.title}</td><td>${col.weight}</td><td><b>${val === null || val === undefined ? 'Chưa có điểm' : num(val)}</b></td></tr>`;
                })}
                <tr><td colspan="2"><b>Điểm trung bình</b></td><td><b>${stu.avg === null || stu.avg === undefined ? '—' : num(stu.avg)}</b></td></tr>
              </tbody>
            </table>
          </div>
        `,
        ok: () => { window.print(); return false; },
      });
    }));
  };
  draw();
}

/* =========================================================================
 * 2. CHUYÊN CẦN NGÀY/TIẾT & ĐƠN XIN NGHỈ (C.5)
 * ========================================================================= */
export async function renderTeacherAttendanceTab(host, classId) {
  let attDate = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  let period = 1;
  let sub = 'day'; // day | month | leaves | history
  let month = attDate.slice(0, 7);

  const draw = async () => {
    put(host, html`<div class="card"><p class="mut">Đang tải chuyên cần...</p></div>`);
    if (sub === 'month') {
      const m = await api('classAttMonthly', { class_id: classId, month });
      put(host, html`
        <div class="card">
          <div class="row sp wrap" style="gap:8px">
            <div class="row wrap" style="gap:6px">
              <button type="button" class="btn sm" data-asub="day">Điểm danh buổi</button>
              <button type="button" class="btn sm pri" data-asub="month">Tổng hợp tháng</button>
              <button type="button" class="btn sm" data-asub="leaves">Đơn xin nghỉ</button>
            </div>
            <div class="row" style="gap:6px">
              <input type="month" id="attMonthIn" value="${month}">
              <a class="btn sm" href="/xlsx/attendance/${classId}?class=${month}" target="_blank">⬇ Xuất Excel</a>
            </div>
          </div>
          <p class="mut sm mt">Tháng <b>${m.month}</b> — Tổng số buổi đã điểm danh: <b>${m.total_sessions}</b></p>
          <div class="tblw mt">
            <table class="tbl">
              <thead><tr><th>Họ tên</th><th class="num">Có mặt</th><th class="num">Muộn</th><th class="num">Có phép</th><th class="num">Không phép</th></tr></thead>
              <tbody>
                ${m.rows.map(r => html`<tr><td><b>${r.name}</b></td><td class="num">${r.present}</td><td class="num">${r.late}</td><td class="num">${r.excused}</td><td class="num">${r.unexcused}</td></tr>`)}
              </tbody>
            </table>
          </div>
        </div>
      `);
      host.querySelectorAll('[data-asub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.asub; draw(); }));
      $('#attMonthIn', host)?.addEventListener('change', e => { month = e.target.value; draw(); });
      return;
    }

    const d = await api('classAttDayGet', { class_id: classId, date: attDate, period });
    const pendingLeaves = (d.leaves || []).filter(x => x.status === 'pending').length;

    if (sub === 'leaves') {
      put(host, html`
        <div class="card">
          <div class="row wrap" style="gap:6px">
            <button type="button" class="btn sm" data-asub="day">Điểm danh buổi</button>
            <button type="button" class="btn sm" data-asub="month">Tổng hợp tháng</button>
            <button type="button" class="btn sm pri" data-asub="leaves">Đơn xin nghỉ (${pendingLeaves})</button>
          </div>
          <h3 class="mt">Đơn xin nghỉ học của học sinh</h3>
          ${!d.leaves.length ? empty('Chưa có đơn xin nghỉ nào') : html`
            <ul class="list mt">
              ${d.leaves.map(l => html`
                <li>
                  <div class="grow">
                    <b>${l.student_name}</b> · Ngày <b>${l.att_date}</b> (Tiết ${l.period})
                    <div class="sub">${l.reason}</div>
                  </div>
                  ${l.status === 'pending' ? html`
                    <div class="row" style="gap:6px">
                      <button type="button" class="btn sm ok" data-lr-act="approved" data-id="${l.id}">✓ Duyệt</button>
                      <button type="button" class="btn sm" data-lr-act="rejected" data-id="${l.id}">✕ Từ chối</button>
                    </div>
                  ` : html`<span class="badge ${l.status === 'approved' ? 'ok' : ''}">${l.status === 'approved' ? 'Đã duyệt (Có phép)' : 'Từ chối'}</span>`}
                </li>
              `)}
            </ul>
          `}
        </div>
      `);
      host.querySelectorAll('[data-asub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.asub; draw(); }));
      host.querySelectorAll('[data-lr-act]').forEach(b => b.addEventListener('click', async () => {
        await api('classLeaveReview', { class_id: classId, id: b.dataset.id, status: b.dataset.lrAct });
        toast(b.dataset.lrAct === 'approved' ? 'Đã duyệt đơn & tự đánh Vắng có phép.' : 'Đã từ chối đơn.');
        draw();
      }));
      return;
    }

    const localMap = new Map(d.rows.map(r => [r.id, r.status]));
    put(host, html`
      <div class="card">
        <div class="row sp wrap" style="gap:8px">
          <div class="row wrap" style="gap:6px">
            <button type="button" class="btn sm pri" data-asub="day">Điểm danh buổi</button>
            <button type="button" class="btn sm" data-asub="month">Tổng hợp tháng</button>
            <button type="button" class="btn sm" data-asub="leaves">Đơn xin nghỉ ${pendingLeaves ? `(${pendingLeaves})` : ''}</button>
          </div>
          <div class="row wrap" style="gap:6px">
            <input type="date" id="attDateIn" value="${attDate}">
            <select id="attPerIn">${[1,2,3,4,5,6,7,8,9,10].map(p => html`<option value="${p}" ${p === period ? 'selected' : ''}>Tiết ${p}</option>`)}</select>
            <button type="button" class="btn sm ok" id="attSaveBtn">💾 Lưu điểm danh</button>
          </div>
        </div>
        <p class="mut sm mt">Mặc định cả lớp <b>Có mặt</b>. Chạm vào tên học sinh để xoay nhanh: <b>Có mặt → Muộn → Vắng có phép → Vắng không phép</b>.</p>
        <div class="row wrap mt" style="gap:8px" id="attSummaryBar">
          <span class="badge ok">✓ Có mặt: ${d.summary.present}</span>
          <span class="badge">⏰ Muộn: ${d.summary.late}</span>
          <span class="badge">📝 Có phép: ${d.summary.excused}</span>
          <span class="badge warn">✕ Không phép: ${d.summary.unexcused}</span>
        </div>
        <div class="ch-att-grid mt">
          ${d.rows.map((r, i) => {
            const m = ATT_META[r.status] || ATT_META.present;
            return html`
              <button type="button" class="ch-att-card ${m.cls}" data-att-uid="${r.id}">
                <span class="ch-att-idx">${i + 1}</span>
                <span class="ch-att-name">${r.name}</span>
                <span class="ch-att-st">${m.icon} ${m.label}</span>
              </button>
            `;
          })}
        </div>
      </div>
    `);

    host.querySelectorAll('[data-asub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.asub; draw(); }));
    $('#attDateIn', host)?.addEventListener('change', e => { attDate = e.target.value; draw(); });
    $('#attPerIn', host)?.addEventListener('change', e => { period = Number(e.target.value) || 1; draw(); });
    host.querySelectorAll('[data-att-uid]').forEach(btn => btn.addEventListener('click', () => {
      const uid = btn.dataset.attUid;
      const cur = localMap.get(uid) || 'present';
      const next = ATT_STATES[(ATT_STATES.indexOf(cur) + 1) % ATT_STATES.length];
      localMap.set(uid, next);
      const m = ATT_META[next];
      btn.className = `ch-att-card ${m.cls}`;
      const stEl = btn.querySelector('.ch-att-st');
      if (stEl) stEl.textContent = `${m.icon} ${m.label}`;
    }));
    $('#attSaveBtn', host)?.addEventListener('click', async () => {
      const marks = [...localMap.entries()].map(([user_id, status]) => ({ user_id, status }));
      await api('classAttMark', { class_id: classId, date: attDate, period, marks });
      toast(`Đã lưu điểm danh ngày ${attDate} (Tiết ${period}).`);
      draw();
    });
  };
  draw();
}

/* =========================================================================
 * 3. TÀI LIỆU THEO CHƯƠNG/BÀI & THÔNG BÁO LỚP (C.6)
 * ========================================================================= */
export async function renderTeacherMaterialsNoticesTab(host, classId) {
  let sub = 'res'; // res | notices
  const draw = async () => {
    put(host, html`<div class="card"><p class="mut">Đang tải...</p></div>`);
    if (sub === 'notices') {
      const list = await api('classNoticesList', { class_id: classId });
      put(host, html`
        <div class="card">
          <div class="row sp wrap" style="gap:8px">
            <div class="row" style="gap:6px">
              <button type="button" class="btn sm" data-mnsub="res">📚 Tài liệu theo chương/bài</button>
              <button type="button" class="btn sm pri" data-mnsub="notices">📢 Thông báo lớp (${list.length})</button>
            </div>
            <button type="button" class="btn sm pri" id="mnAddNotice">+ Đăng thông báo</button>
          </div>
          ${!list.length ? empty('Chưa có thông báo lớp nào') : html`
            <div class="mt">
              ${list.map(n => html`
                <div class="card" style="margin-bottom:8px">
                  <div class="row sp wrap">
                    <b>${n.pinned ? '📌 ' : ''}${n.title}</b>
                    <div class="row" style="gap:6px">
                      <button type="button" class="btn sm" data-n-reads="${n.id}">👁 Đã đọc ${n.read_count}/${n.total_students}</button>
                      <button type="button" class="btn sm" data-n-del="${n.id}">🗑</button>
                    </div>
                  </div>
                  <p class="mt" style="white-space:pre-line;margin-bottom:4px">${n.body}</p>
                  ${n.attachment_url ? html`<a href="${n.attachment_url}" target="_blank" class="sm">📎 Tệp đính kèm</a>` : ''}
                  <div class="mut sm">${dt(n.created)}${n.publish_at && n.publish_at > Date.now() ? ` · ⏰ Hẹn giờ: ${dt(n.publish_at)}` : ''}</div>
                </div>
              `)}
            </div>
          `}
        </div>
      `);
      host.querySelectorAll('[data-mnsub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.mnsub; draw(); }));
      $('#mnAddNotice', host)?.addEventListener('click', () => modal({
        title: 'Đăng thông báo lớp',
        okText: 'Đăng thông báo',
        body: html`
          <label class="f"><span>Tiêu đề</span><input name="title" required maxlength="160"></label>
          <label class="f mt"><span>Nội dung</span><textarea name="body" rows="4" required></textarea></label>
          <label class="f mt"><span>Liên kết đính kèm (tùy chọn)</span><input name="attachment_url" placeholder="https://..."></label>
          <label class="f mt"><span>Hẹn giờ mở (để trống = đăng ngay)</span><input name="publish_at" type="datetime-local"></label>
          <label class="row mt" style="gap:8px"><input type="checkbox" name="pinned" value="1"> <span>Ghim lên đầu lớp</span></label>
        `,
        ok: async f => {
          await api('classNoticeSave', {
            class_id: classId, title: f.title, body: f.body,
            attachment_url: f.attachment_url || '',
            pinned: !!f.pinned,
            publish_at: f.publish_at ? new Date(f.publish_at).getTime() : null,
          });
          toast('Đã đăng thông báo lớp.');
          draw();
        },
      }));
      host.querySelectorAll('[data-n-reads]').forEach(b => b.addEventListener('click', () => {
        const n = list.find(x => x.id === b.dataset.nReads);
        if (!n) return;
        modal({
          title: `Đã đọc (${n.read_count}/${n.total_students})`,
          okText: 'Đóng',
          body: !n.readers?.length ? html`<p class="mut">Chưa có học sinh nào bấm xác nhận đã đọc.</p>` : html`
            <ul class="list">${n.readers.map(r => html`<li><b>${r.name}</b><span class="mut sm">${dt(r.read_at)}</span></li>`)}</ul>
          `,
          ok: () => true,
        });
      }));
      host.querySelectorAll('[data-n-del]').forEach(b => b.addEventListener('click', async () => {
        if (!await confirm('Xóa thông báo này?')) return;
        await api('classNoticeDelete', { class_id: classId, id: b.dataset.nDel });
        toast('Đã xóa thông báo.');
        draw();
      }));
      return;
    }

    const list = await api('classResourcesList', { class_id: classId });
    put(host, html`
      <div class="card">
        <div class="row sp wrap" style="gap:8px">
          <div class="row" style="gap:6px">
            <button type="button" class="btn sm pri" data-mnsub="res">📚 Tài liệu theo chương/bài (${list.length})</button>
            <button type="button" class="btn sm" data-mnsub="notices">📢 Thông báo lớp</button>
          </div>
          <button type="button" class="btn sm pri" id="mnAddRes">+ Thêm tài liệu</button>
        </div>
        ${!list.length ? empty('Chưa có tài liệu nào', 'Thêm bài giảng, video hoặc liên kết xếp theo chương và bài.') : html`
          <div class="mt">
            ${list.map((r, i) => html`
              <div class="card" style="margin-bottom:8px">
                <div class="row sp wrap" style="gap:6px">
                  <div>
                    <span class="badge">${r.chapter} › ${r.lesson}</span>
                    <b style="margin-left:6px">${r.title}</b>
                  </div>
                  <div class="row" style="gap:4px">
                    <button type="button" class="btn sm" data-r-move="-1" data-idx="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn sm" data-r-move="1" data-idx="${i}" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
                    <button type="button" class="btn sm" data-r-del="${r.id}">🗑</button>
                  </div>
                </div>
                ${r.body ? html`<p class="mut sm mt" style="margin-bottom:4px">${r.body}</p>` : ''}
                ${r.url ? html`<a href="${r.url}" target="_blank" class="sm">🔗 Mở tài liệu / video</a>` : ''}
                <div class="mut sm mt">Hỏi đáp: ${r.comments_enabled ? `Đang bật (${r.comments.length} câu hỏi)` : 'Đã tắt'}</div>
                ${r.comments.length ? html`
                  <ul class="list mt">
                    ${r.comments.map(cm => html`
                      <li>
                        <div class="grow"><b>${cm.user_name}</b>: ${cm.hidden ? html`<em class="mut">(Đã ẩn)</em>` : cm.body}</div>
                        <button type="button" class="btn sm" data-cm-hide="${cm.id}" data-h="${cm.hidden ? 0 : 1}">${cm.hidden ? 'Hiện' : 'Ẩn'}</button>
                      </li>
                    `)}
                  </ul>
                ` : ''}
              </div>
            `)}
          </div>
        `}
      </div>
    `);
    host.querySelectorAll('[data-mnsub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.mnsub; draw(); }));
    $('#mnAddRes', host)?.addEventListener('click', () => modal({
      title: 'Thêm tài liệu học tập',
      okText: 'Lưu tài liệu',
      body: html`
        <div class="row" style="gap:8px">
          <label class="f grow"><span>Chương</span><input name="chapter" value="Chương 1" required></label>
          <label class="f grow"><span>Bài</span><input name="lesson" value="Bài 1" required></label>
        </div>
        <label class="f mt"><span>Tiêu đề</span><input name="title" required maxlength="160"></label>
        <label class="f mt"><span>Liên kết (bài giảng, PDF, YouTube...)</span><input name="url" placeholder="https://..."></label>
        <label class="f mt"><span>Mô tả / Ghi chú</span><textarea name="body" rows="3"></textarea></label>
        <label class="f mt"><span>Hẹn giờ mở (để trống = mở ngay)</span><input name="publish_at" type="datetime-local"></label>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="comments_enabled" value="1" checked> <span>Cho học sinh hỏi bài dưới tài liệu</span></label>
      `,
      ok: async f => {
        await api('classResourceSave', {
          class_id: classId, chapter: f.chapter, lesson: f.lesson, title: f.title,
          url: f.url || '', body: f.body || '',
          publish_at: f.publish_at ? new Date(f.publish_at).getTime() : null,
          comments_enabled: !!f.comments_enabled,
        });
        toast('Đã thêm tài liệu.');
        draw();
      },
    }));
    host.querySelectorAll('[data-r-move]').forEach(b => b.addEventListener('click', async () => {
      const idx = Number(b.dataset.idx), dir = Number(b.dataset.rMove);
      const ids = list.map(x => x.id);
      const swap = idx + dir;
      if (swap < 0 || swap >= ids.length) return;
      [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
      await api('classResourceReorder', { class_id: classId, ids });
      draw();
    }));
    host.querySelectorAll('[data-r-del]').forEach(b => b.addEventListener('click', async () => {
      if (!await confirm('Xóa tài liệu này?')) return;
      await api('classResourceDelete', { class_id: classId, id: b.dataset.rDel });
      draw();
    }));
    host.querySelectorAll('[data-cm-hide]').forEach(b => b.addEventListener('click', async () => {
      await api('classResourceCommentHide', { class_id: classId, id: b.dataset.cmHide, hidden: b.dataset.h === '1' });
      draw();
    }));
  };
  draw();
}

/* =========================================================================
 * 4. LỊCH LỚP (C.7 & D.3)
 * ========================================================================= */
export async function renderClassScheduleTab(host, classId, isTeacher = false) {
  put(host, html`<div class="card"><p class="mut">Đang tải lịch lớp...</p></div>`);
  const d = await api('classScheduleList', { class_id: classId });
  const kindLbl = { lesson: '📘 Tiết học', exam: '📝 Lịch thi', event: '🎉 Sự kiện', deadline: '⏰ Hạn bài' };
  put(host, html`
    <div class="card">
      <div class="row sp wrap" style="gap:8px">
        <h2 style="margin:0">Lịch lớp</h2>
        ${isTeacher ? html`<button type="button" class="btn sm pri" id="schAddBtn">+ Thêm tiết học / sự kiện</button>` : ''}
      </div>
      ${!d.items.length ? empty('Chưa có lịch học hoặc hạn bài nào') : html`
        <ul class="list mt">
          ${d.items.map(it => html`
            <li>
              <div class="grow">
                <span class="badge">${kindLbl[it.kind] || it.kind}</span>
                <b style="margin-left:6px">${it.title}</b>
                <div class="sub">${dt(it.start_at)}${it.room ? ` · Phòng ${it.room}` : ''}${it.note ? ` · ${it.note}` : ''}</div>
              </div>
              ${isTeacher && it.source === 'custom' ? html`<button type="button" class="btn sm" data-sch-del="${it.id}">🗑</button>` : ''}
            </li>
          `)}
        </ul>
      `}
    </div>
  `);
  $('#schAddBtn', host)?.addEventListener('click', () => modal({
    title: 'Thêm lịch lớp',
    okText: 'Lưu lịch',
    body: html`
      <label class="f"><span>Tên tiết học / sự kiện</span><input name="title" required maxlength="140"></label>
      <div class="row mt" style="gap:8px">
        <label class="f grow"><span>Loại</span>
          <select name="kind"><option value="lesson">Tiết học</option><option value="exam">Lịch thi</option><option value="event">Sự kiện lớp</option></select>
        </label>
        <label class="f grow"><span>Phòng / Địa điểm</span><input name="room" placeholder="P.201 hoặc Online"></label>
      </div>
      <label class="f mt"><span>Thời gian bắt đầu</span><input name="start_at" type="datetime-local" required></label>
      <label class="f mt"><span>Ghi chú</span><input name="note" maxlength="200"></label>
    `,
    ok: async f => {
      await api('classScheduleSave', {
        class_id: classId, title: f.title, kind: f.kind,
        start_at: new Date(f.start_at).getTime(), room: f.room || '', note: f.note || '',
      });
      toast('Đã thêm vào lịch lớp.');
      renderClassScheduleTab(host, classId, isTeacher);
    },
  }));
  host.querySelectorAll('[data-sch-del]').forEach(b => b.addEventListener('click', async () => {
    await api('classScheduleDelete', { class_id: classId, id: b.dataset.schDel });
    renderClassScheduleTab(host, classId, isTeacher);
  }));
}

/* =========================================================================
 * 5. HỌC SINH ĐỢT 2: TÀI LIỆU + HỎI ĐÁP, THÔNG BÁO (EM ĐÃ ĐỌC), LỊCH & XIN NGHỈ
 * ========================================================================= */
export async function mountStudentDot2Tab(host, subTab, classId) {
  if (!host) return;
  if (subTab === 'tai-lieu') {
    const list = await api('classResourcesList', { class_id: classId }).catch(() => []);
    put(host, !list.length ? html`<div class="card"><p class="mut">Chưa có tài liệu riêng của lớp.</p></div>` : html`
      <div>
        ${list.map(r => html`
          <div class="card mb">
            <span class="badge">${r.chapter} › ${r.lesson}</span>
            <h3 style="margin:6px 0 4px">${r.title}</h3>
            ${r.body ? html`<p class="sm mut">${r.body}</p>` : ''}
            ${r.url ? html`<a class="btn sm" href="${r.url}" target="_blank">🔗 Mở tài liệu / video</a>` : ''}
            ${r.comments_enabled ? html`
              <div class="mt">
                <b class="sm">Hỏi bài (${r.comments.length})</b>
                ${r.comments.length ? html`<ul class="list mt">${r.comments.map(cm => html`<li><div><b>${cm.user_name}</b>: ${cm.body}</div></li>`)}</ul>` : ''}
                <form class="row mt" style="gap:6px" data-res-ask="${r.id}">
                  <input class="grow" name="body" placeholder="Đặt câu hỏi cho thầy cô..." maxlength="500" required>
                  <button type="submit" class="btn sm pri">Gửi</button>
                </form>
              </div>
            ` : ''}
          </div>
        `)}
      </div>
    `);
    host.querySelectorAll('[data-res-ask]').forEach(form => form.addEventListener('submit', async e => {
      e.preventDefault();
      const inp = form.querySelector('input[name="body"]');
      if (!inp?.value.trim()) return;
      await api('classResourceCommentAdd', { class_id: classId, resource_id: form.dataset.resAsk, body: inp.value.trim() });
      toast('Đã gửi câu hỏi tới giáo viên.');
      mountStudentDot2Tab(host, subTab, classId);
    }));
  } else if (subTab === 'thong-bao') {
    const list = await api('classNoticesList', { class_id: classId }).catch(() => []);
    put(host, !list.length ? html`<div class="card"><p class="mut">Chưa có thông báo riêng của lớp.</p></div>` : html`
      <div>
        ${list.map(n => html`
          <article class="card mb">
            <div class="row sp wrap">
              <b>${n.pinned ? '📌 ' : ''}${n.title}</b>
              <span class="mut sm">${dt(n.created)}</span>
            </div>
            <p class="sm mt" style="white-space:pre-line">${n.body}</p>
            ${n.attachment_url ? html`<a href="${n.attachment_url}" target="_blank" class="sm">📎 Tệp đính kèm</a>` : ''}
            <div class="mt">
              ${n.i_read ? html`<span class="badge ok">✓ Em đã đọc</span>` : html`<button type="button" class="btn sm pri" data-stu-read="${n.id}">✓ Em đã đọc</button>`}
            </div>
          </article>
        `)}
      </div>
    `);
    host.querySelectorAll('[data-stu-read]').forEach(b => b.addEventListener('click', async () => {
      await api('classNoticeMarkRead', { class_id: classId, notice_id: b.dataset.stuRead });
      toast('Đã xác nhận em đã đọc.');
      mountStudentDot2Tab(host, subTab, classId);
    }));
  } else if (subTab === 'lich') {
    const [sch, myAtt] = await Promise.all([
      api('classScheduleList', { class_id: classId }).catch(() => ({ items: [] })),
      api('studentMyAttAndLeaves', { class_id: classId }).catch(() => ({ marks: [], leaves: [] })),
    ]);
    const kindLbl = { lesson: '📘 Tiết học', exam: '📝 Lịch thi', event: '🎉 Sự kiện', deadline: '⏰ Hạn bài' };
    put(host, html`
      <div class="card mb">
        <div class="row sp wrap" style="gap:8px">
          <h3 style="margin:0">Lịch học & Hạn bài của lớp</h3>
          <button type="button" class="btn sm pri" id="stuLeaveBtn">✉ Gửi đơn xin nghỉ học</button>
        </div>
        ${!sch.items.length ? html`<p class="mut sm mt">Chưa có lịch học nào được đăng.</p>` : html`
          <ul class="list mt">${sch.items.map(it => html`<li><div class="grow"><span class="badge">${kindLbl[it.kind] || it.kind}</span> <b>${it.title}</b><div class="sub">${dt(it.start_at)}${it.room ? ` · Phòng ${it.room}` : ''}</div></div></li>`)}</ul>
        `}
      </div>
      <div class="card">
        <h3 style="margin:0 0 8px">Chuyên cần & Đơn xin nghỉ của em</h3>
        ${myAtt.leaves.length ? html`
          <ul class="list mb">${myAtt.leaves.map(l => html`<li><div class="grow"><b>Xin nghỉ ${l.att_date} (Tiết ${l.period})</b><div class="sub">${l.reason}</div></div><span class="badge ${l.status === 'approved' ? 'ok' : ''}">${l.status === 'pending' ? 'Chờ duyệt' : l.status === 'approved' ? 'Đã duyệt' : 'Từ chối'}</span></li>`)}</ul>
        ` : ''}
        ${myAtt.marks.length ? html`
          <ul class="list">${myAtt.marks.slice(0, 15).map(m => html`<li><span>Ngày <b>${m.att_date}</b> (Tiết ${m.period})</span><span class="badge">${(ATT_META[m.status] || ATT_META.present).icon} ${(ATT_META[m.status] || ATT_META.present).label}</span></li>`)}</ul>
        ` : html`<p class="mut sm">Chưa có ghi nhận vắng/muộn nào.</p>`}
      </div>
    `);
    $('#stuLeaveBtn', host)?.addEventListener('click', () => modal({
      title: 'Gửi đơn xin nghỉ học',
      okText: 'Gửi đơn tới giáo viên',
      body: html`
        <div class="row" style="gap:8px">
          <label class="f grow"><span>Ngày nghỉ</span><input name="att_date" type="date" value="${new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)}" required></label>
          <label class="f grow"><span>Tiết</span><input name="period" type="number" min="1" max="10" value="1" required></label>
        </div>
        <label class="f mt"><span>Lý do xin nghỉ</span><textarea name="reason" rows="3" required maxlength="400" placeholder="VD: Em bị ốm, xin phép nghỉ buổi học hôm nay..."></textarea></label>
      `,
      ok: async f => {
        await api('classLeaveSubmit', { class_id: classId, att_date: f.att_date, period: Number(f.period) || 1, reason: f.reason });
        toast('Đã gửi đơn xin nghỉ học tới giáo viên.');
        mountStudentDot2Tab(host, subTab, classId);
      },
    }));
  }
}
