// Nâng cấp trang "Người dùng" — Đợt 1 (public/js/users-hub.js):
// - KPI đầu trang bấm để lọc ngay: Học sinh, Giáo viên, Chờ duyệt, Chưa từng đăng nhập, Đã khóa.
// - 5 tab: Học sinh, Giáo viên, Chờ duyệt, Quyền, Nhật ký + nút Thùng rác.
// - Tìm không dấu, lọc, phân trang 25/50/100 ở máy chủ ("1–50 trong 618"), chọn cột & nhớ lựa chọn.
// - Chờ duyệt: lớp xin vào, phát hiện tài khoản nghi trùng (cùng tên + ngày sinh), duyệt kèm xếp lớp, từ chối có lý do.
// - Chọn nhiều người + "Chọn tất cả N người khớp bộ lọc", xác nhận ghi rõ số lượng, in phiếu mật khẩu tạm.
// - Hồ sơ mở ở khung bên phải (Thông tin, Lớp, Bài làm, Đăng nhập, Quyền, Lịch sử).
// - Tạo 1 tài khoản gợi ý tên đăng nhập không dấu + ngày tháng sinh, báo trùng ngay khi gõ.
// - Dòng gọn ~56px, aria-label="Chọn ..." (sửa lỗi cũ), điện thoại 360px đổi sang thẻ.
import { $, api, html, put, modal, toast, dt, confirm, opts, grades, tag, empty, ic, menu, st, reload } from './core.js';
import { avatarHtml } from './avatar.js';
import { slipsHtml } from './slips.mjs';
import { renderPermsTab, openCleanupMergeModal } from './rbac-ui.js';
import { musicAdminCard, bindMusicAdmin } from './music.js';
import { openUsersImportModal } from './users-import.js';

const COL_KEY = 'edumax-users-cols-v1';
const DEF_STU_COLS = { dob: true, classes: true, status: true, last_login: true, created: false };
const loadCols = () => { try { return { ...DEF_STU_COLS, ...JSON.parse(localStorage.getItem(COL_KEY) || '{}') }; } catch { return { ...DEF_STU_COLS }; } };
const saveCols = c => { try { localStorage.setItem(COL_KEY, JSON.stringify(c)); } catch { } };

const fmtDob = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : (iso || ''); };
const ROLE_LBL = { student: 'Học sinh', teacher: 'Giáo viên', admin: 'Quản trị' };
const ST_TAG = st => st === 'active' ? tag('Đang dùng', 'ok') : st === 'pending' ? tag('Chờ duyệt', 'warn') : tag('Đã khóa', 'bad');

export async function usersHubPage(m) {
  const classes = (await api('classes').catch(() => [])).filter(c => !c.archived);
  const trashList = await api('deletedUsers').catch(() => []);
  const MU = st.me?.role === 'admin' ? await api('musicList').catch(() => null) : null;
  const B = st.me?.role === 'admin' ? await api('backups').catch(() => []) : [];

  const hq = new URLSearchParams((location.hash.split('?')[1]) || '');
  const state = {
    tab: hq.get('tab') || 'students', // students | teachers | pending | perms | audit
    q: hq.get('q') || '',
    grade: hq.get('grade') || '',
    class_id: hq.get('class_id') || '',
    status: hq.get('status') || '',
    no_class: hq.get('no_class') === '1',
    never_logged: hq.get('never_logged') === '1',
    sort: hq.get('sort') || 'name',
    dir: hq.get('dir') || 'asc',
    page: Math.max(1, Number(hq.get('page')) || 1),
    page_size: 50,
    cols: loadCols(),
    sel: new Set(),
    allMatchIds: [],
    data: null,
    auditData: null,
    auditQ: '',
    auditKind: '',
    auditFrom: '',
    auditTo: '',
    auditPage: 1,
    drawerUserId: null,
    drawerData: null,
    drawerTab: 'info',
  };

  let searchTimer = null;

  const syncUrl = () => {
    try {
      const p = new URLSearchParams();
      if (state.tab && state.tab !== 'students') p.set('tab', state.tab);
      if (state.q) p.set('q', state.q);
      if (state.grade) p.set('grade', state.grade);
      if (state.class_id) p.set('class_id', state.class_id);
      if (state.status) p.set('status', state.status);
      if (state.no_class) p.set('no_class', '1');
      if (state.never_logged) p.set('never_logged', '1');
      if (state.sort && state.sort !== 'name') p.set('sort', state.sort);
      const qs = p.toString();
      const base = (location.hash.split('?')[0]) || '#/nguoi-dung';
      history.replaceState(null, '', qs ? `${base}?${qs}` : base);
    } catch { }
  };

  const fetchList = async () => {
    syncUrl();
    if (state.tab === 'audit') {
      state.auditData = await api('auditLogList', {
        q: state.auditQ,
        kind: state.auditKind || '',
        date_from: state.auditFrom || '',
        date_to: state.auditTo || '',
        page: state.auditPage || 1,
        page_size: 50,
      });
      draw();
      return;
    }
    if (state.tab === 'perms' || state.tab === 'music') {
      draw();
      return;
    }
    state.data = await api('usersQuery', {
      tab: state.tab,
      q: state.q,
      grade: state.grade,
      class_id: state.class_id,
      status: state.status,
      no_class: state.no_class,
      never_logged: state.never_logged,
      sort: state.sort,
      dir: state.dir,
      page: state.page,
      page_size: state.page_size,
    });
    state.allMatchIds = state.data.all_matching_ids || [];
    draw();
  };

  const openDrawer = async userId => {
    state.drawerUserId = userId;
    state.drawerTab = 'info';
    state.drawerData = null;
    draw();
    try {
      state.drawerData = await api('userProfileDrawer', { user_id: userId });
      draw();
    } catch (e) { toast(e.message, true); state.drawerUserId = null; draw(); }
  };

  const openCreateModal = () => {
    let suggestTimer = null;
    const dlg = modal({
      title: 'Tạo một tài khoản mới',
      okText: 'Tạo tài khoản',
      body: html`
        <label class="f"><span>Vai trò</span>
          <select name="role"><option value="student">Học sinh</option><option value="teacher">Giáo viên</option><option value="admin">Quản trị viên</option></select>
        </label>
        <label class="f mt"><span>Họ và tên</span><input name="name" id="cuName" required maxlength="100" placeholder="VD: Nguyễn Minh An"></label>
        <label class="f mt"><span>Ngày sinh (dd/mm/yyyy hoặc yyyy-mm-dd)</span><input name="dob" id="cuDob" placeholder="05/04/2011"></label>
        <label class="f mt"><span>Tên đăng nhập (tự gợi ý = họ tên không dấu + ngày tháng sinh)</span>
          <input name="username" id="cuUser" required maxlength="40" placeholder="nguyenminhan0504">
          <small id="cuCheck" class="mut">Nhập họ tên và ngày sinh để gợi ý tự động.</small>
        </label>
        <p class="mut sm mt">Mật khẩu tạm ngẫu nhiên sẽ được tạo và chỉ hiện <b>một lần</b> sau khi lưu (có nút in phiếu), bắt buộc đổi khi đăng nhập lần đầu.</p>
      `,
      ok: async f => {
        const r = await api('createUser', { name: f.name, username: f.username, role: f.role, dob: f.dob || '' });
        modal({
          title: 'Đã tạo tài khoản thành công',
          okText: '🖨 In phiếu tài khoản',
          cancel: 'Đóng',
          body: html`
            <div class="note ok">Mật khẩu tạm chỉ hiện <b>một lần duy nhất</b>. Hãy sao chép hoặc in phiếu cho người dùng.</div>
            <ul class="list mt">
              <li><span>Họ tên</span><b>${f.name}</b></li>
              <li><span>Tên đăng nhập</span><b class="mono">${f.username}</b></li>
              <li><span>Mật khẩu tạm</span><b class="mono" style="font-size:1.25rem;color:var(--p)">${r.pass}</b></li>
            </ul>
          `,
          ok: () => {
            const w = window.open('', '_blank');
            if (w) { w.document.write(slipsHtml([{ name: f.name, username: f.username, pass: r.pass }], '')); w.document.close(); }
            return false;
          },
        });
        fetchList();
      },
    });
    let userTouched = false;
    const uIn = $('#cuUser', dlg), nIn = $('#cuName', dlg), dIn = $('#cuDob', dlg), chk = $('#cuCheck', dlg);
    const runSuggest = () => {
      clearTimeout(suggestTimer);
      suggestTimer = setTimeout(async () => {
        if (!nIn?.value.trim() && !uIn?.value.trim()) return;
        const r = await api('suggestUsername', { name: nIn.value, dob: dIn.value, username: userTouched ? uIn.value : '' }).catch(() => null);
        if (!r) return;
        if (!userTouched && uIn) uIn.value = r.suggestion;
        if (chk) {
          chk.innerHTML = (userTouched && r.taken)
            ? `<span style="color:var(--bad)">✕ Tên đăng nhập <b>${r.check}</b> đã tồn tại. Gợi ý: <b>${r.suggestion}</b></span>`
            : `<span style="color:var(--ok)">✓ Có thể dùng tên đăng nhập này.</span>`;
        }
      }, 220);
    };
    nIn?.addEventListener('input', runSuggest);
    dIn?.addEventListener('input', runSuggest);
    uIn?.addEventListener('input', () => { userTouched = true; runSuggest(); });
  };

  const runBulk = async (action, extra = {}) => {
    const ids = [...state.sel];
    if (!ids.length) return;
    const labels = {
      approve: `Duyệt ${ids.length} tài khoản đã chọn?`,
      lock: `Khóa ${ids.length} tài khoản đã chọn?`,
      unlock: `Mở khóa ${ids.length} tài khoản đã chọn?`,
      reset_pass: `Đặt lại mật khẩu tạm ngẫu nhiên cho ${ids.length} tài khoản?`,
      delete: `Chuyển ${ids.length} tài khoản vào Thùng rác 30 ngày? (Giữ nguyên bài làm & điểm trong báo cáo lớp)`,
    };
    if (action === 'assign_class' || action === 'move_class') {
      modal({
        title: action === 'assign_class' ? `Xếp lớp cho ${ids.length} tài khoản` : `Chuyển lớp cho ${ids.length} tài khoản`,
        okText: 'Xác nhận',
        body: html`
          ${action === 'move_class' ? html`<label class="f mb"><span>Từ lớp (tùy chọn)</span><select name="from_class_id">${opts([['', 'Giữ lớp cũ / Không chọn'], ...classes.map(c => [c.id, c.name])], state.class_id)}</select></label>` : ''}
          <label class="f"><span>Đến lớp</span><select name="class_id" required>${opts(classes.map(c => [c.id, `${c.name}${c.grade ? ' (K' + c.grade + ')' : ''}`]), '')}</select></label>
        `,
        ok: async f => {
          const r = await api('usersBulkAction', { action, user_ids: ids, class_id: f.class_id, to_class_id: f.class_id, from_class_id: f.from_class_id });
          toast(`Đã cập nhật ${r.affected} tài khoản.`);
          state.sel.clear();
          fetchList();
        },
      });
      return;
    }
    if (labels[action] && !await confirm(labels[action])) return;
    try {
      const r = await api('usersBulkAction', { action, user_ids: ids, ...extra });
      toast(`Đã xử lý ${r.affected} tài khoản.`);
      state.sel.clear();
      if (action === 'reset_pass' && r.slips?.length) {
        modal({
          title: `Mật khẩu tạm mới (${r.slips.length} tài khoản)`,
          okText: '🖨 In phiếu mật khẩu',
          cancel: 'Đóng',
          wide: true,
          body: html`
            <div class="note ok mb">Mật khẩu tạm chỉ hiện <b>một lần</b>. Hãy in phiếu ngay.</div>
            <div class="tw"><table><thead><tr><th>Họ tên</th><th>Tên đăng nhập</th><th>Mật khẩu tạm</th></tr></thead><tbody>
              ${r.slips.map(s => html`<tr><td><b>${s.name}</b></td><td class="mono">${s.username}</td><td class="mono"><b>${s.pass}</b></td></tr>`)}
            </tbody></table></div>
          `,
          ok: () => {
            const w = window.open('', '_blank');
            if (w) { w.document.write(slipsHtml(r.slips, '')); w.document.close(); }
            return false;
          },
        });
      }
      fetchList();
    } catch (e) { toast(e.message, true); }
  };

  const drawDrawer = () => {
    if (!state.drawerUserId) return '';
    const dd = state.drawerData;
    const u = dd?.user;
    const rowsCur = state.data?.rows || [];
    const curIdx = rowsCur.findIndex(x => x.id === state.drawerUserId);
    const prevId = curIdx > 0 ? rowsCur[curIdx - 1].id : null;
    const nextId = curIdx >= 0 && curIdx < rowsCur.length - 1 ? rowsCur[curIdx + 1].id : null;
    return html`
      <div class="uh-drawer-bg" id="uhDrawerBg"></div>
      <aside class="uh-drawer" role="dialog" aria-label="Hồ sơ người dùng">
        <div class="row sp" style="padding:14px 16px;border-bottom:1px solid var(--line);gap:8px">
          <div class="row" style="gap:10px;align-items:center;min-width:0">
            ${u ? avatarHtml(u.avatar, 40) : ''}
            <div style="min-width:0"><b>${u ? u.name : 'Đang tải hồ sơ...'}</b>${u ? html`<div class="mut sm mono">${u.username} · ${ROLE_LBL[u.role] || u.role}</div>` : ''}</div>
          </div>
          <div class="row" style="gap:4px">
            <button type="button" class="btn min" id="uhDrPrev" ${prevId ? '' : 'disabled'} title="Người trước">←</button>
            <button type="button" class="btn min" id="uhDrNext" ${nextId ? '' : 'disabled'} title="Người sau">→</button>
            <button type="button" class="btn min" id="uhDrawerClose">Đóng</button>
          </div>
        </div>
        ${!dd ? html`<p class="mut" style="padding:16px">Đang tải...</p>` : html`
          <div class="tabs" style="padding:0 12px">
            ${[['info', 'Thông tin'], ['classes', `Lớp (${dd.classes.length})`], ...(u.role === 'student' ? [['attempts', `Bài làm (${dd.attempts.length})`]] : [['perms', 'Quyền']]), ['logins', 'Đăng nhập'], ['history', 'Lịch sử']].map(([tk, tl]) =>
              html`<button type="button" data-dtab="${tk}" aria-selected="${state.drawerTab === tk}">${tl}</button>`
            )}
          </div>
          <div style="padding:14px 16px;overflow:auto;flex:1">
            ${state.drawerTab === 'info' ? html`
              <form id="uhQuickEditForm">
                <label class="f"><span>Họ và tên</span><input name="name" value="${u.name}" maxlength="80" required></label>
                <label class="f"><span>Ngày sinh</span><input type="date" name="dob" value="${u.dob || ''}"></label>
                <button type="submit" class="btn pri min mb">Lưu thông tin</button>
              </form>
              <ul class="list">
                <li><span>Tên đăng nhập</span><b class="mono">${u.username}</b></li>
                <li><span>Vai trò</span><b>${ROLE_LBL[u.role] || u.role}</b></li>
                <li><span>Trạng thái</span>${ST_TAG(u.status)}</li>
                <li><span>Lần vào gần nhất</span><b>${u.last_seen_label || 'Chưa vào'}</b></li>
                <li><span>Ngày tạo</span><span>${dt(u.created)}</span></li>
                <li><span>Phiên đang mở</span><b>${dd.active_sessions} thiết bị</b></li>
              </ul>
            ` : state.drawerTab === 'classes' ? (dd.classes.length ? html`
              <ul class="list">${dd.classes.map(c => html`<li><a href="#/lop-hoc/${c.id}"><b>${c.name}</b></a><span class="mut sm">${c.grade ? 'Khối ' + c.grade : ''}</span></li>`)}</ul>
            ` : html`<p class="mut">Chưa thuộc lớp nào.</p>`)
            : state.drawerTab === 'attempts' ? (dd.attempts.length ? html`
              <ul class="list">${dd.attempts.map(a => html`<li><div class="grow"><b>${a.title}</b><div class="sub">${dt(a.submitted || a.started)}</div></div><b>${a.score == null ? '—' : a.score + ' đ'}</b></li>`)}</ul>
            ` : html`<p class="mut">Chưa có bài làm nào.</p>`)
            : state.drawerTab === 'perms' ? html`
              <div class="note">Mẫu quyền hiện tại: <b>${u.perm_template || 'Giáo viên'}</b>. Mở tab <b>Quyền</b> để bật tắt chi tiết từng nhóm quyền.</div>
            `
            : state.drawerTab === 'logins' ? (dd.logins.length ? html`
              <ul class="list">${dd.logins.map(l => html`<li><span>${dt(l.at)}</span><small class="mut">${String(l.ua || '').slice(0, 42)}</small></li>`)}</ul>
            ` : html`<p class="mut">Chưa từng đăng nhập.</p>`)
            : (dd.history.length ? html`
              <ul class="list">${dd.history.map(h => html`<li><div class="grow"><b>${h.action}</b><div class="sub">${h.actor_name || 'Hệ thống'} · ${dt(h.at)}</div></div></li>`)}</ul>
            ` : html`<p class="mut">Chưa có lịch sử thay đổi.</p>`)}
          </div>
        `}
      </aside>
    `;
  };

  const openMetricsAuditModal = async () => {
    let data;
    try { data = await api('metricsAudit'); }
    catch (e) { toast(e.message || 'Không chạy được đối chiếu số liệu.', true); return; }
    modal({
      title: 'Kiểm tra đối chiếu số liệu hệ thống (chỉ đọc)',
      wide: true,
      cancel: 'Đóng',
      ok: null,
      body: html`
        <div class="note ${data.ok ? 'ok' : 'bad'} mb">
          ${data.ok ? '<b>Tất cả số liệu khớp 100% giữa các trang!</b>' : html`<b>Phát hiện ${data.mismatch_count} mục lệch số liệu.</b> Chỉ báo cáo, hệ thống không tự sửa dữ liệu.`}
        </div>
        <div class="tw mb"><table>
          <thead><tr><th>Chỉ số</th><th>Nguồn A</th><th class="n">Số A</th><th>Nguồn B</th><th class="n">Số B</th><th>Trạng thái</th></tr></thead>
          <tbody>
            ${(data.items || []).map(x => html`<tr>
              <td><a href="${x.href}"><b>${x.label}</b></a></td>
              <td class="mut sm">${x.source_a}</td><td class="n"><b>${x.val_a}</b></td>
              <td class="mut sm">${x.source_b}</td><td class="n"><b>${x.val_b}</b></td>
              <td>${x.match ? tag('Khớp', 'ok') : tag('Lệch', 'bad')}</td>
            </tr>`)}
          </tbody>
        </table></div>
        <details><summary><b>Bảng định nghĩa nguồn số liệu dùng chung (${(data.catalog || []).length} mục)</b></summary>
          <div class="tw mt"><table><thead><tr><th>Chỉ số</th><th>Định nghĩa</th><th>Hàm máy chủ</th></tr></thead><tbody>
            ${(data.catalog || []).map(c => html`<tr><td><b>${c.label}</b></td><td class="sm">${c.definition}</td><td class="mono sm">${c.server_fn}</td></tr>`)}
          </tbody></table></div>
        </details>
      `,
    });
  };

  const openSystemSettingsModal = async () => {
    const freshMU = st.me?.role === 'admin' ? await api('musicList').catch(() => MU) : null;
    const dlg = modal({
      title: 'Cài đặt hệ thống — Nhạc nền & Sao lưu',
      wide: true,
      cancel: 'Đóng',
      ok: null,
      body: html`
        ${musicAdminCard(freshMU)}
        <div class="card mt">
          <div class="row sp"><h2>Sao lưu dữ liệu</h2><button type="button" class="btn" id="sysBkBtn">Sao lưu ngay</button></div>
          <p class="mut sm">Tự động sao lưu mỗi ngày, giữ 7 bản gần nhất (gồm cả tệp nhạc nền).</p>
          ${B.length ? html`<ul class="list">${B.map(b => html`<li><div class="grow"><b>${b.name}</b><span class="sub">${b.created ? dt(b.created) : ''}</span></div></li>`)}</ul>` : html`<p class="mut">Chưa có bản sao lưu nào.</p>`}
        </div>
      `,
    });
    bindMusicAdmin(dlg, freshMU);
    $('#sysBkBtn', dlg)?.addEventListener('click', async () => { await api('backupNow'); toast('Đã sao lưu.'); reload(); });
  };

  const draw = () => {
    const d = state.data;
    const cnt = d?.counts || { students: 0, teachers: 0, pending: 0, never_logged: 0, locked: 0, total: 0 };
    const rows = d?.rows || [];
    const TABS = [
      ['students', `Học sinh (${cnt.students})`],
      ['teachers', `Giáo viên (${cnt.teachers}${cnt.admins ? ` + ${cnt.admins} QT` : ''})`],
      ['pending', `Chờ duyệt (${cnt.pending})`],
      ['perms', `Quyền (${cnt.teachers} GV)`],
      ['audit', 'Nhật ký'],
    ];

    const activeChips = [];
    if (state.q) activeChips.push(['q', `Tìm: "${state.q}"`]);
    if (state.grade) activeChips.push(['grade', `Khối ${state.grade}`]);
    if (state.class_id) activeChips.push(['class_id', `Lớp: ${classes.find(c => c.id === state.class_id)?.name || state.class_id}`]);
    if (state.status) activeChips.push(['status', `Trạng thái: ${state.status === 'active' ? 'Đang dùng' : state.status === 'pending' ? 'Chờ duyệt' : 'Đã khóa'}`]);
    if (state.no_class) activeChips.push(['no_class', 'Chưa có lớp']);
    if (state.never_logged) activeChips.push(['never_logged', 'Chưa từng vào']);

    put(m, html`
      <div class="row sp wrap mb" style="gap:8px;align-items:center">
        <div>
          <h1 style="margin:0">Người dùng</h1>
          <p class="mut sm" style="margin:2px 0 0">Quản lý tài khoản học sinh, giáo viên, phê duyệt và nhật ký hệ thống.</p>
        </div>
        <div class="row wrap" style="gap:6px">
          <button type="button" class="btn pri" id="uhAddMenuBtn">${ic('plus')} Thêm người dùng ▾</button>
          <button type="button" class="btn" id="uhMoreMenuBtn">Thêm ▾</button>
        </div>
      </div>

      <!-- KPI đầu trang bấm lọc ngay -->
      <div class="uh-kpis mb">
        <button type="button" class="uh-kpi ${state.tab === 'students' && !state.never_logged && !state.status ? 'on' : ''}" data-kpi="students"><span>Học sinh</span><b>${cnt.students}</b></button>
        <button type="button" class="uh-kpi ${state.tab === 'teachers' ? 'on' : ''}" data-kpi="teachers"><span>Giáo viên</span><b>${cnt.teachers}</b>${cnt.admins || cnt.teachers_inactive ? html`<small class="mut" style="display:block;font-size:11.5px;margin-top:2px">${[cnt.admins && `+ ${cnt.admins} quản trị`, cnt.teachers_inactive && `${cnt.teachers_inactive} khóa/chờ`].filter(Boolean).join(' · ')}</small>` : ''}</button>
        <button type="button" class="uh-kpi ${state.tab === 'pending' ? 'on' : ''}" data-kpi="pending"><span>Chờ duyệt</span><b style="color:var(--warn)">${cnt.pending}</b></button>
        <button type="button" class="uh-kpi ${state.never_logged ? 'on' : ''}" data-kpi="never"><span>Chưa từng vào</span><b>${cnt.never_logged}</b></button>
        <button type="button" class="uh-kpi ${state.status === 'locked' ? 'on' : ''}" data-kpi="locked"><span>Đã khóa</span><b style="color:var(--bad)">${cnt.locked}</b></button>
      </div>

      <div class="tabs mb">
        ${TABS.map(([tk, tl]) => html`<button type="button" data-utab="${tk}" aria-selected="${state.tab === tk}">${tl}</button>`)}
      </div>

      ${state.tab === 'perms' ? html`<div id="uhPermsHost"></div>`
      : state.tab === 'audit' ? html`
        <div class="card">
          <div class="uh-flt-row mb">
            <h2 style="margin:0;margin-right:auto">Nhật ký hệ thống</h2>
            <input type="search" id="uhAuditQ" value="${state.auditQ}" placeholder="Tìm người thao tác, hành động, đối tượng..." style="max-width:260px">
            <select id="uhAuditKind" style="width:auto">${opts([['', 'Mọi loại việc'], ['user', 'Tài khoản'], ['class', 'Lớp học'], ['exam', 'Đề & Thi'], ['perm', 'Phân quyền']], state.auditKind || '')}</select>
            <input type="date" id="uhAuditFrom" value="${state.auditFrom || ''}" aria-label="Từ ngày" style="width:auto">
            <input type="date" id="uhAuditTo" value="${state.auditTo || ''}" aria-label="Đến ngày" style="width:auto">
          </div>
          ${!state.auditData?.rows?.length ? empty('Chưa có bản ghi nhật ký nào khớp bộ lọc') : html`
            <div class="tw"><table><thead><tr><th>Thời gian</th><th>Người thao tác</th><th>Hành động</th><th>Đối tượng</th></tr></thead><tbody>
              ${state.auditData.rows.map(r => html`<tr><td style="white-space:nowrap">${dt(r.at)}</td><td><b>${r.actor_name || 'Hệ thống'}</b></td><td>${r.action_label || r.action}${r.group_count > 1 ? html` <span class="tag">${r.group_count} mục</span>` : ''}</td><td class="mut sm">${r.target_label || r.target || '—'}</td></tr>`)}
            </tbody></table></div>
            <div class="pager mt">
              <span class="mut sm"><b>${state.auditData.from}–${state.auditData.to}</b> trong <b>${state.auditData.total}</b></span>
              <div class="row" style="gap:6px">
                <button type="button" class="btn min" id="uhAudPrev" ${(state.auditPage || 1) <= 1 ? 'disabled' : ''}>← Trước</button>
                <span class="sm">Trang ${state.auditData.page}/${state.auditData.pages}</span>
                <button type="button" class="btn min" id="uhAudNext" ${state.auditData.page >= state.auditData.pages ? 'disabled' : ''}>Sau →</button>
              </div>
            </div>
          `}
        </div>
      ` : html`
        <!-- Thanh lọc gọn 1 hàng + chip bộ lọc đang bật -->
        <div class="card mb">
          <div class="uh-flt-row">
            <input type="search" id="uhQ" value="${state.q}" placeholder="Tìm tên, tên đăng nhập, lớp...">
            <select id="uhGrade">${opts([['', 'Khối'], ...grades.map(([g]) => [String(g), 'Khối ' + g])], state.grade)}</select>
            <select id="uhCls">${opts([['', 'Lớp'], ...classes.map(c => [c.id, c.name + (c.school ? ' · ' + c.school : '')])], state.class_id)}</select>
            <select id="uhStatus">${opts([['', 'Trạng thái'], ['active', 'Đang dùng'], ['pending', 'Chờ duyệt'], ['locked', 'Đã khóa']], state.status)}</select>
            <button type="button" class="btn min" id="uhMoreFltBtn">Lọc thêm ▾</button>
          </div>
          ${activeChips.length ? html`
            <div class="uh-chips">
              ${activeChips.map(([ck, cl]) => html`<span class="uh-chip">${cl}<button type="button" data-rmflt="${ck}" aria-label="Bỏ lọc ${cl}">×</button></span>`)}
              <button type="button" class="btn min" id="uhClrAllFlt">Xóa lọc</button>
            </div>
          ` : ''}
        </div>

        <!-- Bảng máy tính (~60px mỗi dòng, tiêu đề dính) -->
        ${!rows.length ? empty('Không tìm thấy tài khoản nào khớp bộ lọc', 'Thử xóa bớt bộ lọc để xem lại danh sách đầy đủ.', activeChips.length ? html`<button type="button" class="btn pri" id="uhEmptyClr">Xóa bộ lọc</button>` : '') : html`
          <div class="card flat desk-tbl">
            <div class="tw" style="max-height:68vh;overflow:auto">
              <table class="uh-tbl">
                <thead>
                  <tr>
                    <th style="width:36px"><input type="checkbox" id="uhChkPage" aria-label="Chọn tất cả dòng trên trang này" ${rows.length && rows.every(r => state.sel.has(r.id)) ? 'checked' : ''}></th>
                    <th>Người dùng</th>
                    ${state.tab === 'teachers' ? html`<th>Số lớp</th><th>Mẫu quyền</th>` : html`
                      ${state.cols.dob ? html`<th>Ngày sinh</th>` : ''}
                      ${state.cols.classes ? html`<th>Lớp</th>` : ''}
                    `}
                    ${state.tab === 'pending' ? html`<th>Nghi trùng</th>` : ''}
                    ${state.cols.status ? html`<th>Trạng thái</th>` : ''}
                    ${state.cols.last_login ? html`<th>Lần vào gần nhất</th>` : ''}
                    ${state.cols.created ? html`<th>Ngày tạo</th>` : ''}
                    <th style="width:120px">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(u => html`
                    <tr class="uh-row">
                      <td><input type="checkbox" data-usel="${u.id}" aria-label="Chọn ${u.name}" ${state.sel.has(u.id) ? 'checked' : ''}></td>
                      <td>
                        <div class="uh-user-cell">
                          ${avatarHtml(u.avatar, 36)}
                          <button type="button" class="uh-name-btn" data-uopen="${u.id}">
                            <span class="uh-name" lang="vi">${u.name}</span>
                            <span class="uh-uname mono">${u.username}${state.tab === 'teachers' || u.role !== 'student' ? ' · ' + (ROLE_LBL[u.role] || u.role) : ''}</span>
                          </button>
                        </div>
                      </td>
                      ${state.tab === 'teachers' ? html`
                        <td><b>${u.class_count}</b> lớp · <b>${u.student_count || 0}</b> HS</td>
                        <td><span class="badge">${u.perm_template}</span></td>
                      ` : html`
                        ${state.cols.dob ? html`<td>${u.dob ? fmtDob(u.dob) : html`<button type="button" class="lnk sm" data-adddob="${u.id}">Bổ sung</button>`}</td>` : ''}
                        ${state.cols.classes ? html`<td>${u.classes.length ? u.classes.map(c => html`<span class="tag" title="${c.name}${c.school ? ' · ' + c.school : ''}">${c.short_name || c.name}</span> ` ) : html`<span class="mut">Chưa có lớp</span>`}</td>` : ''}
                      `}
                      ${state.tab === 'pending' ? html`<td>${u.possible_dups?.length ? html`<span class="tag warn">Trùng: ${u.possible_dups.map(p => p.username).join(', ')}</span>` : '—'}</td>` : ''}
                      ${state.cols.status ? html`<td>${ST_TAG(u.status)}</td>` : ''}
                      ${state.cols.last_login ? html`<td class="mut sm" title="${u.last_login ? dt(u.last_login) : ''}">${u.last_seen_label || (u.last_login ? dt(u.last_login) : 'Chưa vào')}</td>` : ''}
                      ${state.cols.created ? html`<td class="mut sm">${dt(u.created)}</td>` : ''}
                      <td>
                        <div class="row" style="gap:4px;flex-wrap:nowrap">
                          ${u.status === 'pending' ? html`<button type="button" class="btn min pri" data-uapp="${u.id}">Duyệt</button>` : ''}
                          <button type="button" class="ic" data-umenu="${u.id}" aria-label="Thao tác với ${u.name}">${ic('dots')}</button>
                        </div>
                      </td>
                    </tr>
                  `)}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Thẻ điện thoại 360px -->
          <div class="mob-cards">
            ${rows.map(u => html`
              <div class="card mcard">
                <div class="row sp">
                  <div class="uh-user-cell">
                    <input type="checkbox" data-usel="${u.id}" aria-label="Chọn ${u.name}" ${state.sel.has(u.id) ? 'checked' : ''}>
                    ${avatarHtml(u.avatar, 36)}
                    <button type="button" class="uh-name-btn" data-uopen="${u.id}">
                      <span class="uh-name" lang="vi">${u.name}</span>
                      <span class="uh-uname mono">${u.username}</span>
                    </button>
                  </div>
                  <div class="row" style="gap:4px">
                    ${u.status === 'pending' ? html`<button type="button" class="btn min pri" data-uapp="${u.id}">Duyệt</button>` : ''}
                    <button type="button" class="ic" data-umenu="${u.id}" aria-label="Thao tác với ${u.name}">${ic('dots')}</button>
                  </div>
                </div>
                <p class="mut sm mt" style="margin-bottom:0">
                  ${ST_TAG(u.status)} · ${u.classes.length ? u.classes.map(c => c.name).join(', ') : 'Chưa có lớp'} · ${u.last_seen_label || (u.last_login ? dt(u.last_login) : 'Chưa vào')}
                </p>
              </div>
            `)}
          </div>

          <!-- Phân trang máy chủ: 25 / 50 / 100 & "1–50 trong 618" -->
          <div class="pager mt">
            <span class="mut sm"><b>${d.from}–${d.to}</b> trong <b>${d.total}</b></span>
            <div class="row" style="gap:6px">
              <select id="uhPSize" style="width:auto">${opts([[25, '25 / trang'], [50, '50 / trang'], [100, '100 / trang']], state.page_size)}</select>
              <button type="button" class="btn min" id="uhPrev" ${d.page <= 1 ? 'disabled' : ''}>← Trước</button>
              <span class="sm">Trang ${d.page}/${d.pages}</span>
              <button type="button" class="btn min" id="uhNext" ${d.page >= d.pages ? 'disabled' : ''}>Sau →</button>
            </div>
          </div>
        `}
      `}

      ${state.sel.size ? html`
        <div class="uh-float-bar" role="region" aria-label="Thao tác hàng loạt">
          <b>Đã chọn ${state.sel.size}</b>
          ${state.allMatchIds.length > state.sel.size ? html`<button type="button" class="btn min" id="uhSelAllMatch">Chọn tất cả ${state.allMatchIds.length}</button>` : ''}
          <button type="button" class="btn min ok" data-bulk="approve">Duyệt</button>
          <button type="button" class="btn min" data-bulk="assign_class">Xếp lớp</button>
          <button type="button" class="btn min" data-bulk="move_class">Chuyển lớp</button>
          <button type="button" class="btn min" data-bulk="reset_pass">Đặt lại mật khẩu</button>
          <span style="width:1px;height:20px;background:var(--line)"></span>
          <button type="button" class="btn min dan" data-bulk="lock">Khóa</button>
          <button type="button" class="btn min dan" data-bulk="delete">Xóa</button>
          <button type="button" class="btn min" id="uhClearSel">Bỏ chọn</button>
        </div>
      ` : ''}

      ${drawDrawer()}
    `);

    // Bind events
    $('#uhAddMenuBtn', m)?.addEventListener('click', e => menu(e.currentTarget, [
      ['Tạo một tài khoản', openCreateModal],
      ['Nhập từ Excel (8 cột)', () => openUsersImportModal(classes, fetchList)],
      ['Gửi mã vào lớp (mở Lớp học)', () => { location.hash = '#/lop-hoc'; }],
    ]));
    $('#uhMoreMenuBtn', m)?.addEventListener('click', e => menu(e.currentTarget, [
      ['Dọn dữ liệu & Gộp trùng', () => openCleanupMergeModal(fetchList)],
      [`Thùng rác (${trashList.length})`, () => { location.hash = '#/thung-rac'; }],
      st.me?.role === 'admin' && ['Cài đặt hệ thống (Nhạc nền & Sao lưu)', openSystemSettingsModal],
      st.me?.role === 'admin' && ['Đối chiếu số liệu hệ thống (chỉ đọc)', openMetricsAuditModal],
    ]));
    $('#uhMoreFltBtn', m)?.addEventListener('click', e => menu(e.currentTarget, [
      [`${state.no_class ? '✓ ' : ''}Chỉ học sinh chưa có lớp`, () => { state.no_class = !state.no_class; state.page = 1; fetchList(); }],
      [`${state.never_logged ? '✓ ' : ''}Chỉ tài khoản chưa từng vào`, () => { state.never_logged = !state.never_logged; state.page = 1; fetchList(); }],
      ['Sắp xếp: Tên A–Z (theo tên)', () => { state.sort = 'name'; state.page = 1; fetchList(); }],
      ['Sắp xếp: Lần vào gần nhất', () => { state.sort = 'last_login'; state.page = 1; fetchList(); }],
      ['Sắp xếp: Ngày tạo mới nhất', () => { state.sort = 'created'; state.page = 1; fetchList(); }],
      ['Chọn cột hiển thị...', () => modal({
        title: 'Chọn cột hiển thị (nhớ lựa chọn)',
        okText: 'Áp dụng',
        body: html`
          <label class="row mt" style="gap:8px"><input type="checkbox" name="dob" value="1" ${state.cols.dob ? 'checked' : ''}><span>Ngày sinh</span></label>
          <label class="row mt" style="gap:8px"><input type="checkbox" name="classes" value="1" ${state.cols.classes ? 'checked' : ''}><span>Lớp học</span></label>
          <label class="row mt" style="gap:8px"><input type="checkbox" name="status" value="1" ${state.cols.status ? 'checked' : ''}><span>Trạng thái</span></label>
          <label class="row mt" style="gap:8px"><input type="checkbox" name="last_login" value="1" ${state.cols.last_login ? 'checked' : ''}><span>Lần vào gần nhất</span></label>
          <label class="row mt" style="gap:8px"><input type="checkbox" name="created" value="1" ${state.cols.created ? 'checked' : ''}><span>Ngày tạo</span></label>
        `,
        ok: f => { state.cols = { dob: !!f.dob, classes: !!f.classes, status: !!f.status, last_login: !!f.last_login, created: !!f.created }; saveCols(state.cols); draw(); },
      })],
    ]));
    m.querySelectorAll('[data-rmflt]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.rmflt;
      if (k === 'no_class' || k === 'never_logged') state[k] = false; else state[k] = '';
      state.page = 1; fetchList();
    }));
    const clrAllFlt = () => { state.q = ''; state.grade = ''; state.class_id = ''; state.status = ''; state.no_class = false; state.never_logged = false; state.page = 1; fetchList(); };
    $('#uhClrAllFlt', m)?.addEventListener('click', clrAllFlt);
    $('#uhEmptyClr', m)?.addEventListener('click', clrAllFlt);
    $('#uhAuditKind', m)?.addEventListener('change', e => { state.auditKind = e.target.value; state.auditPage = 1; fetchList(); });
    $('#uhAuditFrom', m)?.addEventListener('change', e => { state.auditFrom = e.target.value; state.auditPage = 1; fetchList(); });
    $('#uhAuditTo', m)?.addEventListener('change', e => { state.auditTo = e.target.value; state.auditPage = 1; fetchList(); });
    $('#uhAudPrev', m)?.addEventListener('click', () => { if ((state.auditPage || 1) > 1) { state.auditPage = (state.auditPage || 1) - 1; fetchList(); } });
    $('#uhAudNext', m)?.addEventListener('click', () => { if (state.auditData && (state.auditPage || 1) < state.auditData.pages) { state.auditPage = (state.auditPage || 1) + 1; fetchList(); } });
    m.querySelectorAll('[data-adddob]').forEach(b => b.addEventListener('click', () => {
      const u = rows.find(x => x.id === b.dataset.adddob);
      if (!u) return;
      modal({
        title: `Bổ sung ngày sinh — ${u.name}`, okText: 'Lưu',
        body: html`<label class="f"><span>Ngày sinh</span><input type="date" name="dob" required></label>`,
        ok: async f => { await api('userQuickUpdate', { user_id: u.id, dob: f.dob }); toast('Đã cập nhật ngày sinh.'); fetchList(); },
      });
    }));
    $('#uhDrPrev', m)?.addEventListener('click', () => { const cur = rows.findIndex(x => x.id === state.drawerUserId); if (cur > 0) openDrawer(rows[cur - 1].id); });
    $('#uhDrNext', m)?.addEventListener('click', () => { const cur = rows.findIndex(x => x.id === state.drawerUserId); if (cur >= 0 && cur < rows.length - 1) openDrawer(rows[cur + 1].id); });
    $('#uhQuickEditForm', m)?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      try {
        await api('userQuickUpdate', { user_id: state.drawerUserId, name: String(fd.get('name') || ''), dob: String(fd.get('dob') || '') });
        toast('Đã lưu thông tin.');
        await openDrawer(state.drawerUserId);
        fetchList();
      } catch (err) { toast(err.message, true); }
    });
    const pHost = $('#uhPermsHost', m);
    if (pHost && state.tab === 'perms') renderPermsTab(pHost);
    m.querySelectorAll('[data-kpi]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.kpi;
      state.page = 1; state.sel.clear();
      state.status = ''; state.never_logged = false;
      if (k === 'students') state.tab = 'students';
      else if (k === 'teachers') state.tab = 'teachers';
      else if (k === 'pending') state.tab = 'pending';
      else if (k === 'never') { state.tab = 'students'; state.never_logged = true; }
      else if (k === 'locked') { state.tab = 'students'; state.status = 'locked'; }
      fetchList();
    }));
    m.querySelectorAll('[data-utab]').forEach(b => b.addEventListener('click', () => {
      state.tab = b.dataset.utab; state.page = 1; state.sel.clear(); state.status = ''; state.never_logged = false;
      fetchList();
    }));
    $('#uhQ', m)?.addEventListener('input', e => {
      state.q = e.target.value; state.page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(fetchList, 180);
    });
    $('#uhAuditQ', m)?.addEventListener('input', e => {
      state.auditQ = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(fetchList, 200);
    });
    $('#uhGrade', m)?.addEventListener('change', e => { state.grade = e.target.value; state.page = 1; fetchList(); });
    $('#uhCls', m)?.addEventListener('change', e => { state.class_id = e.target.value; state.page = 1; fetchList(); });
    $('#uhStatus', m)?.addEventListener('change', e => { state.status = e.target.value; state.page = 1; fetchList(); });
    $('#uhNoCls', m)?.addEventListener('change', e => { state.no_class = e.target.checked; state.page = 1; fetchList(); });
    $('#uhNever', m)?.addEventListener('change', e => { state.never_logged = e.target.checked; state.page = 1; fetchList(); });
    $('#uhSort', m)?.addEventListener('change', e => { state.sort = e.target.value; state.page = 1; fetchList(); });
    $('#uhPSize', m)?.addEventListener('change', e => { state.page_size = Number(e.target.value) || 50; state.page = 1; fetchList(); });
    $('#uhPrev', m)?.addEventListener('click', () => { if (state.page > 1) { state.page--; fetchList(); } });
    $('#uhNext', m)?.addEventListener('click', () => { if (state.data && state.page < state.data.pages) { state.page++; fetchList(); } });

    $('#uhColsBtn', m)?.addEventListener('click', () => modal({
      title: 'Chọn cột hiển thị (nhớ lựa chọn)',
      okText: 'Áp dụng',
      body: html`
        <label class="row mt" style="gap:8px"><input type="checkbox" name="dob" value="1" ${state.cols.dob ? 'checked' : ''}><span>Ngày sinh</span></label>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="classes" value="1" ${state.cols.classes ? 'checked' : ''}><span>Lớp học</span></label>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="status" value="1" ${state.cols.status ? 'checked' : ''}><span>Trạng thái</span></label>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="last_login" value="1" ${state.cols.last_login ? 'checked' : ''}><span>Lần vào gần nhất</span></label>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="created" value="1" ${state.cols.created ? 'checked' : ''}><span>Ngày tạo</span></label>
      `,
      ok: f => {
        state.cols = { dob: !!f.dob, classes: !!f.classes, status: !!f.status, last_login: !!f.last_login, created: !!f.created };
        saveCols(state.cols);
        draw();
      },
    }));

    $('#uhChkPage', m)?.addEventListener('change', e => {
      for (const r of rows) { if (e.target.checked) state.sel.add(r.id); else state.sel.delete(r.id); }
      draw();
    });
    m.querySelectorAll('[data-usel]').forEach(cb => cb.addEventListener('change', () => {
      if (cb.checked) state.sel.add(cb.dataset.usel); else state.sel.delete(cb.dataset.usel);
      draw();
    }));
    $('#uhSelAllMatch', m)?.addEventListener('click', () => { state.allMatchIds.forEach(id => state.sel.add(id)); draw(); });
    $('#uhClearSel', m)?.addEventListener('click', () => { state.sel.clear(); draw(); });
    m.querySelectorAll('[data-bulk]').forEach(b => b.addEventListener('click', () => runBulk(b.dataset.bulk)));
    m.querySelectorAll('[data-uopen]').forEach(b => b.addEventListener('click', () => openDrawer(b.dataset.uopen)));
    m.querySelectorAll('[data-uapp]').forEach(b => b.addEventListener('click', async () => {
      await api('usersBulkAction', { action: 'approve', user_ids: [b.dataset.uapp] });
      toast('Đã duyệt tài khoản.');
      fetchList();
    }));
    m.querySelectorAll('[data-umenu]').forEach(b => b.addEventListener('click', () => {
      const u = rows.find(x => x.id === b.dataset.umenu);
      if (!u) return;
      menu(b, [
        ['Xem hồ sơ chi tiết', () => openDrawer(u.id)],
        u.status === 'pending' && ['Duyệt kèm xếp lớp', () => { state.sel = new Set([u.id]); runBulk('assign_class'); api('usersBulkAction', { action: 'approve', user_ids: [u.id] }).then(fetchList); }],
        u.status === 'pending' && ['Từ chối (nhập lý do)', () => modal({
          title: `Từ chối yêu cầu: ${u.name}`, okText: 'Từ chối',
          body: html`<label class="f"><span>Lý do từ chối</span><input name="reason" required value="Chưa khớp danh sách lớp"></label>`,
          ok: async f => { await api('usersBulkAction', { action: 'reject', user_ids: [u.id], reason: f.reason }); toast('Đã từ chối.'); fetchList(); },
        })],
        ['Đặt lại mật khẩu tạm', () => { state.sel = new Set([u.id]); runBulk('reset_pass'); }],
        u.status !== 'locked' ? ['Khóa tài khoản', () => { state.sel = new Set([u.id]); runBulk('lock'); }] : ['Mở khóa tài khoản', () => { state.sel = new Set([u.id]); runBulk('unlock'); }],
        ['Xóa (vào Thùng rác 30 ngày)', () => { state.sel = new Set([u.id]); runBulk('delete'); }, 'dan'],
      ]);
    }));

    // Drawer events
    const closeDrawer = () => { state.drawerUserId = null; state.drawerData = null; draw(); };
    $('#uhDrawerBg', m)?.addEventListener('click', closeDrawer);
    $('#uhDrawerClose', m)?.addEventListener('click', closeDrawer);
    m.querySelectorAll('[data-dtab]').forEach(b => b.addEventListener('click', () => { state.drawerTab = b.dataset.dtab; draw(); }));
  };

  await fetchList();
  return {
    bk: async () => { await api('backupNow'); toast('Đã sao lưu.'); reload(); },
    sysSettings: () => openSystemSettingsModal(),
  };
}
