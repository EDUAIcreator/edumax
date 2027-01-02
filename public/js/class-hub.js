// Nâng cấp "Lớp của tôi" — Đợt 1 (public/js/class-hub.js):
// - Nhân bản lớp, thông báo nhiều lớp, cài đặt mã mời / đổi mã QR.
// - Hồ sơ học sinh + ghi chú riêng giáo viên (HS không thấy).
// - Bài giao: 4 cột (Sắp mở / Đang mở / Chờ chấm / Đã xong) + Ma trận HS × Bài.
// - Trang Học sinh "Lớp của tôi": chuyển lớp nhanh, Việc của em (đủ 100% bài), 6 tab.
import { $, api, html, put, raw, st, modal, toast, dt, esc, num, copy, empty, confirm } from './core.js';
import { qrSvg } from './qr.js';

export const TAB_ALIAS = {
  'tong-quan': 'tong-quan', tongquan: 'tong-quan', overview: 'tong-quan',
  hs: 'hs', hocsinh: 'hs', 'hoc-sinh': 'hs', students: 'hs',
  bai: 'bai', 'bai-giao': 'bai', baitap: 'bai', 'bai-tap': 'bai',
  diem: 'diem', 'bang-diem': 'diem', grades: 'diem',
  chuyencan: 'chuyencan', 'chuyen-can': 'chuyencan', attendance: 'chuyencan',
  tailieu: 'tailieu', 'tai-lieu': 'tailieu', 'thong-bao': 'tailieu',
  lich: 'lich', 'lich-lop': 'lich', schedule: 'lich',
  'to-hd': 'to-hd', tohd: 'to-hd', teams: 'to-hd',
  'phan-tich': 'phan-tich', phantich: 'phan-tich', analytics: 'phan-tich',
  streak: 'streak', kienthuc: 'kienthuc', duan: 'duan', xh: 'xh',
};
export const normalizeClassTab = rawTab => TAB_ALIAS[String(rawTab || '').toLowerCase()] || 'tong-quan';

/* ---------- 1. Nhân bản lớp & Thông báo hàng loạt ---------- */
export function openCloneClassModal(cls, onDone) {
  modal({
    title: `Nhân bản lớp: ${cls.name}`,
    okText: 'Tạo bản sao lớp',
    body: html`
      <p class="note">Chỉ sao chép <b>cài đặt lớp và bài giao</b>. <b>Không</b> sao chép học sinh và điểm số.</p>
      <label class="f mt"><span>Tên lớp mới</span><input name="name" value="${cls.name} (Bản sao)" maxlength="100" required></label>
    `,
    ok: async f => {
      const r = await api('classClone', { id: cls.id, name: f.name });
      toast(`Đã nhân bản lớp "${r.name}" (${r.copied_contests} bài giao, 0 học sinh).`);
      onDone?.(r);
    },
  });
}

export function openBulkNoticeModal(classIds, onDone) {
  modal({
    title: `Đăng thông báo tới ${classIds.length} lớp`,
    wide: true,
    okText: 'Đăng thông báo',
    body: html`
      <label class="f"><span>Tiêu đề thông báo</span><input name="title" maxlength="180" required placeholder="VD: Lịch kiểm tra giữa kỳ"></label>
      <label class="f"><span>Nội dung</span><textarea name="body" rows="4" required></textarea></label>
      <label class="chk mt"><input type="checkbox" name="important" checked><span>Đánh dấu quan trọng (hiện nút "Em đã đọc")</span></label>
    `,
    ok: async f => {
      await api('newsSave', {
        title: f.title, body: f.body, category: 'notice',
        scope: 'class', class_ids: classIds, status: 'published', important: !!f.important,
      });
      toast(`Đã đăng thông báo tới ${classIds.length} lớp!`);
      onDone?.();
    },
  });
}

/* ---------- 2. Mời vào lớp: Mã, Link, QR, Hạn & Đổi mã ---------- */
export function openInviteModal(cls, inviteCfg, onChanged) {
  const joinLink = `${location.origin}/#/lop-hoc?code=${cls.code}`;
  const toLoc = ts => ts ? new Date(ts + 7 * 36e5).toISOString().slice(0, 16) : '';
  const dlg = modal({
    title: `Mời học sinh vào lớp ${cls.name}`,
    wide: true,
    okText: 'Lưu cài đặt mời',
    body: html`
      <div class="row" style="gap:18px;align-items:center;flex-wrap:wrap;justify-content:center">
        <div class="arena-qr">${raw(qrSvg(joinLink, 196))}</div>
        <div style="flex:1;min-width:220px">
          <div class="mut sm">Mã vào lớp</div>
          <div class="mono" style="font-size:2rem;font-weight:800;letter-spacing:.14em;color:var(--p)">${cls.code}</div>
          <div class="row mt" style="gap:6px;flex-wrap:wrap">
            <button type="button" class="btn min" id="invCopyCode">Sao chép mã</button>
            <button type="button" class="btn min" id="invCopyLink">Sao chép liên kết</button>
            <button type="button" class="btn min bad" id="invRotate">Đổi mã mới (hủy mã cũ)</button>
          </div>
          <p class="mut sm mt">Khi đổi mã mới, mã cũ sẽ hết tác dụng ngay lập tức.</p>
        </div>
      </div>
      <div class="fg mt">
        <label class="chk"><input type="checkbox" name="require_approval" ${inviteCfg?.require_approval !== false ? 'checked' : ''}><span>Cần giáo viên duyệt trước khi vào lớp</span></label>
        <label class="f"><span>Hạn hiệu lực mã mời (tùy chọn)</span><input type="datetime-local" name="expires_at" value="${toLoc(inviteCfg?.expires_at)}"></label>
      </div>
    `,
    ok: async f => {
      const exp = f.expires_at ? Date.parse(f.expires_at + ':00+07:00') : null;
      const r = await api('classRotateCode', { class_id: cls.id, rotate: false, require_approval: !!f.require_approval, expires_at: exp });
      toast('Đã lưu cài đặt mã mời.');
      onChanged?.(r);
    },
  });
  $('#invCopyCode', dlg).onclick = () => copy(cls.code, 'Đã sao chép mã lớp');
  $('#invCopyLink', dlg).onclick = () => copy(joinLink, 'Đã sao chép liên kết mời');
  $('#invRotate', dlg).onclick = async () => {
    const r = await api('classRotateCode', { class_id: cls.id, rotate: true, require_approval: inviteCfg?.require_approval !== false });
    toast(`Đã đổi sang mã mới: ${r.code} (mã cũ đã vô hiệu).`);
    dlg.close();
    onChanged?.(r);
  };
}

/* ---------- 3. Hồ sơ từng học sinh + Ghi chú riêng giáo viên ---------- */
export async function openStudentProfileModal(classId, userId, onSaved) {
  const data = await api('classStudentProfile', { class_id: classId, user_id: userId }).catch(e => { toast(e.message, true); return null; });
  if (!data) return;
  const { student, meta, attempts, avg } = data;
  modal({
    title: `Hồ sơ học sinh: ${student.name}`,
    wide: true,
    okText: 'Lưu tổ, chức vụ & ghi chú',
    body: html`
      <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <span class="mut sm">@${student.username}${student.dob ? ' · NS: ' + student.dob.split('-').reverse().join('/') : ''}</span>
        <span class="tag ok">Điểm TB: ${avg === null ? '—' : num(avg)} · ${attempts.length} bài đã nộp</span>
      </div>
      <div class="fg">
        <label class="f"><span>Tổ</span><input name="team_name" value="${meta.team_name || ''}" placeholder="VD: Tổ 1"></label>
        <label class="f"><span>Chức vụ</span>
          <select name="role_title">
            ${['', 'Lớp trưởng', 'Lớp phó', 'Tổ trưởng', 'Bí thư'].map(r => html`<option value="${r}" ${(meta.role_title || '') === r ? 'selected' : ''}>${r || 'Học sinh'}</option>`)}
          </select>
        </label>
      </div>
      <label class="f mt">
        <span>Ghi chú riêng của giáo viên <small class="mut">(Học sinh KHÔNG thấy, không xuất trong file mặc định)</small></span>
        <textarea name="private_note" rows="3" placeholder="VD: Cần hỗ trợ thêm phần giải phương trình...">${meta.private_note || ''}</textarea>
      </label>
      <h4 class="mt" style="margin-bottom:6px">Bài đã làm gần đây (${attempts.length})</h4>
      ${attempts.length ? html`<ul class="list">${attempts.slice(0, 8).map(a => html`<li><div class="grow"><a href="#/ket-qua/${a.id}">${a.title}</a><span class="sub">${dt(a.submitted)}</span></div><b>${a.score === null ? 'Chờ chấm' : num(a.score) + ' đ'}</b></li>`)}</ul>` : html`<p class="mut sm">Chưa có bài nộp nào.</p>`}
    `,
    ok: async f => {
      await api('classStudentMetaSave', { class_id: classId, user_id: userId, team_name: f.team_name, role_title: f.role_title, private_note: f.private_note });
      toast('Đã lưu hồ sơ & ghi chú riêng.');
      onSaved?.();
    },
  });
}

/* ---------- 4. Bài giao: 4 Cột + Ma trận Học sinh × Bài ---------- */
const CELL_BADGE = {
  none: ['○', 'Chưa làm', 'ch-st-none'],
  doing: ['⏳', 'Đang làm', 'ch-st-doing'],
  submitted: ['✓', 'Đã nộp', 'ch-st-sub'],
  late: ['⚠', 'Nộp muộn', 'ch-st-late'],
  graded: ['★', 'Đã chấm', 'ch-st-grd'],
};

export function renderTeacherAssignmentsHub(mat, viewMode = 'board') {
  if (!mat) return html`<div class="sk" style="height:160px"></div>`;
  const cols = [
    ['soon', 'Sắp mở', mat.buckets.soon],
    ['open', 'Đang mở', mat.buckets.open],
    ['grading', 'Chờ chấm', mat.buckets.grading],
    ['done', 'Đã xong', mat.buckets.done],
  ];
  return html`
  <div class="row sp mb" style="flex-wrap:wrap;gap:8px">
    <div class="row" style="gap:6px">
      <button type="button" class="btn min ${viewMode === 'board' ? 'pri' : ''}" data-a="chAsgView" data-k="board">4 Cột trạng thái</button>
      <button type="button" class="btn min ${viewMode === 'matrix' ? 'pri' : ''}" data-a="chAsgView" data-k="matrix">Ma trận HS × Bài</button>
    </div>
    <a class="btn pri min" href="#/ky-thi/moi?class=${mat.class_id}">+ Giao bài mới</a>
  </div>
  ${viewMode === 'board' ? html`
    <div class="ch-4col">
      ${cols.map(([key, lbl, list]) => html`
        <div class="ch-col">
          <div class="ch-col-h"><b>${lbl}</b><span class="tag">${list.length}</span></div>
          ${list.length ? list.map(x => html`
            <article class="card ch-asg-it">
              <a href="#/ky-thi/${x.id}"><b>${x.title}</b></a>
              <div class="mut sm mt">Đã nộp: <b>${x.done}/${x.members}</b>${x.pendingGrade ? ` · Chờ chấm: ${x.pendingGrade}` : ''}</div>
              <div class="mut sm">${x.close_at ? 'Hạn: ' + dt(x.close_at) : 'Không hạn đóng'}</div>
              <div class="prog mt"><i style="width:${x.members ? Math.round((x.done / x.members) * 100) : 0}%"></i></div>
              <div class="row mt" style="gap:6px"><button type="button" class="btn min" data-a="zaloC" data-i="${x.id}">Gửi nhóm Zalo</button><a class="btn min" href="#/ky-thi/${x.id}">Mở bài</a></div>
            </article>
          `) : html`<p class="mut sm" style="padding:8px">Trống</p>`}
        </div>
      `)}
    </div>
  ` : html`
    <div class="card flat">
      ${mat.students.length && mat.contests.length ? html`
        <div class="tw ch-matrix-wrap">
          <table class="ch-matrix">
            <thead><tr><th class="ch-sticky-col">Học sinh (${mat.students.length})</th>${mat.contests.slice(0, 12).map(ct => html`<th title="${ct.title}"><a href="#/ky-thi/${ct.id}">${ct.title.slice(0, 18)}${ct.title.length > 18 ? '…' : ''}</a></th>`)}</tr></thead>
            <tbody>
              ${mat.students.map(s => html`
                <tr>
                  <td class="ch-sticky-col"><b>${s.name}</b></td>
                  ${mat.contests.slice(0, 12).map(ct => {
                    const cell = mat.matrix[s.id]?.[ct.id] || { state: 'none', label: 'Chưa làm' };
                    const [ico, lbl, cls] = CELL_BADGE[cell.state] || CELL_BADGE.none;
                    return html`<td><span class="ch-cell ${cls}">${ico} ${cell.score != null ? num(cell.score) : lbl}</span></td>`;
                  })}
                </tr>
              `)}
            </tbody>
          </table>
        </div>
      ` : html`<p class="mut" style="padding:16px">Chưa đủ dữ liệu học sinh hoặc bài giao để dựng ma trận.</p>`}
    </div>
  `}`;
}

/* ---------- 5. Học sinh: "Lớp của tôi" (đủ mọi bài + 6 tab) ---------- */
export function renderStudentMyClass(hub, subTab = 'bai-tap') {
  if (!hub) return html`<div class="sk" style="height:180px"></div>`;
  const cls = hub.class;
  const tabList = [
    ['bai-tap', `Bài tập (${hub.all_tasks.length})`],
    ['tai-lieu', `Tài liệu (${hub.materials.length})`],
    ['thong-bao', `Thông báo (${hub.notices.length})`],
    ['diem', `Điểm của em (${hub.my_scores.length})`],
    ['lich', 'Lịch'],
    ['lop-em', `Lớp em (${hub.classmates.length})`],
  ];

  let body = '';
  if (subTab === 'bai-tap') {
    body = hub.all_tasks.length ? html`
      <div class="hn-asg-grid">
        ${hub.all_tasks.map(x => html`
          <article class="card">
            <div class="row sp"><b>${x.title}</b><span class="tag ${x.doing_id ? 'warn' : x.done_count ? 'ok' : ''}">${x.doing_id ? 'Đang làm' : x.done_count ? 'Đã nộp' : 'Chưa làm'}</span></div>
            <div class="mut sm mt">${x.duration ? `⏱ ${x.duration} phút · ` : ''}${x.close_at ? 'Hạn ' + dt(x.close_at) : 'Không hạn đóng'}</div>
            <div class="row sp mt">
              <span class="sm">${x.best !== null ? `Điểm: ${num(x.best)}` : `Còn ${x.attempts_left} lượt`}</span>
              <a class="btn min pri" href="${x.doing_id ? '#/lam-bai/' + x.doing_id : '#/vao-thi/' + x.code}">${x.doing_id ? 'Làm tiếp' : x.done_count ? 'Xem / Làm lại' : 'Làm bài'}</a>
            </div>
          </article>
        `)}
      </div>` : empty('Chưa có bài tập nào', 'Khi thầy cô giao bài, tất cả bài sẽ hiển thị tại đây.');
  } else if (subTab === 'tai-lieu') {
    body = html`<div id="stuDot2Host"><div class="card"><p class="mut">Đang tải tài liệu lớp...</p></div></div>
      ${hub.materials.length ? html`<div class="card mt"><h3 style="margin-top:0">Học liệu chung</h3><ul class="list">${hub.materials.map(m => html`<li><div class="grow"><a href="#/tai-lieu/${m.id}"><b>${m.title}</b></a><span class="sub">${m.descr || ''}</span></div><a class="btn min" href="#/tai-lieu/${m.id}">Mở</a></li>`)}</ul></div>` : ''}`;
  } else if (subTab === 'thong-bao') {
    body = html`<div id="stuDot2Host"><div class="card"><p class="mut">Đang tải thông báo lớp...</p></div></div>
      ${hub.notices.length ? html`<div class="mt">${hub.notices.map(n => html`<article class="card mb"><div class="row sp"><b>${n.title}</b><span class="mut sm">${dt(n.created)}</span></div><p class="sm mt" style="white-space:pre-wrap">${n.body}</p></article>`)}</div>` : ''}`;
  } else if (subTab === 'diem') {
    const pg = hub.published_grades || { cols: [], avg: null };
    body = html`
      ${hub.score_delta !== null ? html`<div class="note mb">So với bài trước của chính em: <b>${hub.score_delta >= 0 ? `+${hub.score_delta}` : hub.score_delta} điểm</b> (không xếp hạng cuối lớp).</div>` : ''}
      ${pg.cols.length ? html`
        <div class="card mb">
          <div class="row sp"><h3 style="margin:0">Bảng điểm đã công bố</h3>${pg.avg !== null ? html`<b>Điểm TB: ${num(pg.avg)}</b>` : ''}</div>
          <ul class="list mt">${pg.cols.map(c => html`<li><div class="grow"><b>${c.title}</b> <span class="mut sm">(hệ số ${c.weight})</span>${c.note ? html`<div class="sub">${c.note}</div>` : ''}</div><b>${c.score === null ? 'Chưa có điểm' : `${num(c.score)} điểm`}</b></li>`)}</ul>
        </div>
      ` : ''}
      ${hub.my_scores.length ? html`<div class="card"><h3 style="margin-top:0">Điểm bài kiểm tra trực tuyến</h3><ul class="list">${hub.my_scores.map(s => html`<li><div class="grow"><a href="#/ket-qua/${s.id}"><b>${s.title}</b></a><span class="sub">${dt(s.submitted)}</span></div><b>${num(s.score)} điểm</b></li>`)}</ul></div>` : (!pg.cols.length ? empty('Chưa có điểm công bố', 'Điểm đã công bố của em sẽ hiện tại đây.') : '')}`;
  } else if (subTab === 'lich') {
    body = html`<div id="stuDot2Host"><div class="card"><p class="mut">Đang tải lịch lớp & chuyên cần của em...</p></div></div>
      <div class="card mt"><a class="btn pri" href="#/thi">Mở Lịch thi của tôi →</a></div>`;
  } else if (subTab === 'lop-em') {
    body = html`
      <div class="card">
        <h3 style="margin-top:0">Bạn cùng lớp (${hub.classmates.length})</h3>
        <p class="mut sm">Chỉ hiển thị tên, tổ và chức vụ — bảo vệ quyền riêng tư ngày sinh, tài khoản và điểm số của từng bạn.</p>
        <div class="cm-players mt">
          ${hub.classmates.map(m => html`<span class="cm-pill"><b>${m.name}</b>${m.team_name ? html` <small class="mut">· ${m.team_name}</small>` : ''}${m.role_title ? html` <span class="tag ok">${m.role_title}</span>` : ''}</span>`)}
        </div>
      </div>
      <div id="stuDot3Host" class="mt"></div>`;
  }

  return html`
  <div class="card mb" style="border-left:4px solid var(--p)">
    <div class="row sp" style="flex-wrap:wrap;gap:8px;align-items:center">
      <div>
        <h2 style="margin:0">${cls.name}${cls.grade ? ` · Khối ${cls.grade}` : ''}</h2>
        <div class="mut sm">Giáo viên: <b>${cls.teacher_name}</b></div>
      </div>
      ${hub.my_classes.length > 1 ? html`
        <label class="row" style="gap:6px;align-items:center">
          <span class="sm mut">Đổi lớp:</span>
          <select data-change="stuSwitchClass" style="width:auto">
            ${hub.my_classes.map(mc => html`<option value="${mc.id}" ${mc.id === cls.id ? 'selected' : ''}>${mc.name}</option>`)}
          </select>
        </label>
      ` : ''}
    </div>
  </div>

  <!-- Việc của em: hiện TẤT CẢ bài còn phải làm (giao 5 thấy đủ 5!) -->
  <section class="card mb" data-testid="student-todo-all">
    <h3 style="margin:0 0 8px">Việc của em (${hub.todo_tasks.length} bài cần làm)</h3>
    ${hub.todo_tasks.length ? html`
      <ul class="list">
        ${hub.todo_tasks.map(x => html`
          <li>
            <div class="grow">
              <b>${x.title}</b>
              <span class="sub">${x.duration ? `${x.duration} phút · ` : ''}${x.close_at ? 'Hạn ' + dt(x.close_at) : 'Không hạn đóng'}</span>
            </div>
            <a class="btn min pri" href="${x.doing_id ? '#/lam-bai/' + x.doing_id : '#/vao-thi/' + x.code}">${x.doing_id ? 'Làm tiếp' : 'Làm bài'}</a>
          </li>
        `)}
      </ul>
    ` : html`<p class="mut sm">Tuyệt vời! Em đã hoàn thành hết các bài đang mở của lớp này.</p>`}
  </section>

  <div class="tabs ch-stu-tabs" role="tablist">
    ${tabList.map(([tk, lbl]) => html`<button role="tab" data-a="stuSubTab" data-k="${tk}" aria-selected="${subTab === tk}">${lbl}</button>`)}
  </div>
  <div class="mt">${body}</div>`;
}
