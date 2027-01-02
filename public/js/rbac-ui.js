// Giao diện Phân quyền Giáo viên (Đợt 2) & Công cụ dọn dữ liệu / Gộp trùng 30 ngày (Đợt 3) — public/js/rbac-ui.js
import { $, api, html, put, modal, toast, dt, confirm, opts, tag, empty } from './core.js';

const TPL_LBL = { teacher: 'Giáo viên', head: 'Tổ trưởng', full: 'Toàn quyền', custom: 'Tùy chỉnh' };
const SCOPE_OPTS = [['own', 'Lớp mình dạy'], ['grade', 'Khối'], ['school', 'Toàn trường']];

/* =========================================================================
 * 1. TAB "QUYỀN": DANH SÁCH GIÁO VIÊN, CÔNG TẮC NHÓM a–g & XEM THỬ QUYỀN
 * ========================================================================= */
export async function renderPermsTab(host) {
  put(host, html`<div class="card"><p class="mut">Đang tải danh sách phân quyền giáo viên...</p></div>`);
  let cat, list;
  try {
    [cat, list] = await Promise.all([api('permCatalog'), api('teacherPermsList')]);
  } catch (e) {
    put(host, html`<div class="card"><p class="err">${e.message}</p></div>`);
    return;
  }

  let previewData = null;

  const draw = () => {
    put(host, html`
      ${previewData ? html`
        <div class="card mb" style="border:2px solid var(--warn);background:var(--warns)">
          <div class="row sp wrap" style="gap:8px">
            <div>
              <b>👁 Đang xem thử với quyền của: ${previewData.teacher.name} (${previewData.teacher.username})</b>
              <div class="mut sm">Chế độ chỉ đọc — chỉ xem menu và phạm vi quyền, không thao tác thay giáo viên này.</div>
            </div>
            <button type="button" class="btn min pri" id="rbExitPrev">Thoát xem thử</button>
          </div>
          <div class="row wrap mt" style="gap:6px">
            ${previewData.visible_menus.map(mn => html`<span class="badge ${mn.on ? 'ok' : ''}">${mn.on ? '✓' : '✕'} ${mn.label}</span>`)}
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="row sp wrap mb" style="gap:8px">
          <div>
            <h2 style="margin:0">Phân quyền giáo viên (${list.length})</h2>
            <p class="mut sm" style="margin:2px 0 0">Chỉ hiển thị tài khoản có vai trò <b>Giáo viên</b> (tài khoản Quản trị viên mặc định có toàn quyền hệ thống, không cần bật công tắc riêng). Đổi quyền có hiệu lực ngay lập tức.</p>
          </div>
        </div>
        ${!list.length ? empty('Chưa có tài khoản giáo viên nào') : html`
          <div class="tw">
            <table>
              <thead><tr><th>Giáo viên</th><th>Mẫu quyền</th><th>Số quyền bật</th><th>Khối / Hạn</th><th>Thao tác</th></tr></thead>
              <tbody>
                ${list.map(t => html`
                  <tr>
                    <td><b>${t.name}</b><div class="mut sm mono">${t.username}</div></td>
                    <td><span class="badge ${t.has_sensitive ? 'warn' : 'ok'}">${TPL_LBL[t.template] || t.template}</span></td>
                    <td><b>${t.active_count}/${t.total_count}</b></td>
                    <td class="mut sm">${t.grades?.length ? 'Khối ' + t.grades.join(', ') : '—'}${t.expires_at ? ` · Hạn ${dt(t.expires_at)}` : ''}</td>
                    <td>
                      <div class="row wrap" style="gap:6px">
                        <button type="button" class="btn min pri" data-rb-edit="${t.id}">⚙ Chỉnh quyền</button>
                        <button type="button" class="btn min" data-rb-prev="${t.id}">👁 Xem thử</button>
                      </div>
                    </td>
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `);

    $('#rbExitPrev', host)?.addEventListener('click', () => { previewData = null; draw(); });
    host.querySelectorAll('[data-rb-prev]').forEach(b => b.addEventListener('click', async () => {
      try {
        previewData = await api('previewTeacherPerms', { user_id: b.dataset.rbPrev });
        draw();
      } catch (e) { toast(e.message, true); }
    }));
    host.querySelectorAll('[data-rb-edit]').forEach(b => b.addEventListener('click', () => {
      const teacher = list.find(x => x.id === b.dataset.rbEdit);
      if (!teacher) return;
      openEditPermsModal(teacher, cat, () => renderPermsTab(host));
    }));
  };
  draw();
}

function openEditPermsModal(teacher, cat, onSaved) {
  let curTpl = teacher.template || 'teacher';
  let curPerms = JSON.parse(JSON.stringify(teacher.perms || {}));
  const selGrades = new Set(teacher.grades || []);
  const expIso = teacher.expires_at ? new Date(teacher.expires_at + 7 * 3600000).toISOString().slice(0, 10) : '';

  const dlg = modal({
    title: `Phân quyền: ${teacher.name} (${teacher.username})`,
    wide: true,
    okText: 'Lưu phân quyền',
    body: html`
      <div class="fg mb">
        <label class="f"><span>Mẫu quyền nhanh</span>
          <select name="template" id="rbTplSel">
            <option value="teacher" ${curTpl === 'teacher' ? 'selected' : ''}>Giáo viên (Mặc định: a–f, Lớp mình dạy)</option>
            <option value="head" ${curTpl === 'head' ? 'selected' : ''}>Tổ trưởng (a–f, phạm vi Khối)</option>
            <option value="full" ${curTpl === 'full' ? 'selected' : ''}>Toàn quyền (a–g, Toàn trường)</option>
            <option value="custom" ${curTpl === 'custom' ? 'selected' : ''}>Tùy chỉnh từng công tắc</option>
          </select>
        </label>
        <label class="f"><span>Ngày hết hạn quyền (để trống = không hết hạn)</span>
          <input type="date" name="expires_date" value="${expIso}">
        </label>
      </div>
      <div class="mb">
        <div class="sm" style="margin-bottom:4px"><b>Khối phụ trách</b> (khi chọn phạm vi Khối):</div>
        <div class="row wrap" style="gap:6px">
          ${[1,2,3,4,5,6,7,8,9,10,11,12].map(g => html`<label class="chk" style="margin:0"><input type="checkbox" name="g_${g}" ${selGrades.has(g) ? 'checked' : ''}><span>K${g}</span></label>`)}
        </div>
      </div>
      <div id="rbSensWarn" class="note bad mb" style="display:none"><b>Cảnh báo quyền nhạy cảm:</b> Bạn đang bật nhóm <b>g (Hệ thống)</b> hoặc phạm vi <b>Toàn trường</b> — giáo viên này sẽ truy cập và quản lý dữ liệu toàn trường (nhưng vẫn bị khóa không tác động được quản trị viên).</div>
      <div style="max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px">
        ${cat.groups.map(g => html`
          <div class="mb">
            <b style="color:${g.sensitive ? 'var(--bad)' : 'var(--p)'}">${g.label}</b>
            ${g.items.map(it => {
              const st = curPerms[it.key] || { on: false, scope: 'own' };
              return html`
                <div class="row sp wrap mt" style="gap:6px;padding:4px 0;border-bottom:1px dashed var(--line)">
                  <label class="row" style="gap:8px;cursor:pointer">
                    <input type="checkbox" data-pk="${it.key}" ${st.on ? 'checked' : ''}>
                    <span class="sm">${it.label}</span>
                  </label>
                  <select data-ps="${it.key}" style="width:auto;min-height:30px;padding:2px 8px">
                    ${opts(SCOPE_OPTS, st.scope || 'own')}
                  </select>
                </div>
              `;
            })}
          </div>
        `)}
      </div>
      <label class="f mt"><span><b>Nhập mật khẩu của bạn để xác nhận cấp quyền</b></span>
        <input type="password" name="confirm_pass" required placeholder="Mật khẩu đăng nhập hiện tại của bạn">
      </label>
    `,
    ok: async f => {
      const perms = {};
      dlg.querySelectorAll('[data-pk]').forEach(cb => {
        const k = cb.dataset.pk;
        const sc = dlg.querySelector(`[data-ps="${k}"]`)?.value || 'own';
        perms[k] = { on: cb.checked, scope: sc };
      });
      const grades = [1,2,3,4,5,6,7,8,9,10,11,12].filter(g => f['g_' + g]);
      const expires_at = f.expires_date ? Date.parse(`${f.expires_date}T23:59:59+07:00`) : null;
      await api('saveTeacherPerms', {
        user_id: teacher.id,
        template: f.template,
        perms,
        grades,
        expires_at,
        confirm_pass: f.confirm_pass,
      });
      toast(`Đã cập nhật quyền cho ${teacher.name} (có hiệu lực ngay).`);
      onSaved?.();
    },
  });

  const checkSens = () => {
    let sens = false;
    const gKeys = new Set(cat.groups.find(g => g.key === 'g')?.items.map(i => i.key) || []);
    dlg.querySelectorAll('[data-pk]').forEach(cb => {
      if (!cb.checked) return;
      const sc = dlg.querySelector(`[data-ps="${cb.dataset.pk}"]`)?.value;
      if (gKeys.has(cb.dataset.pk) || sc === 'school') sens = true;
    });
    const w = $('#rbSensWarn', dlg);
    if (w) w.style.display = sens ? '' : 'none';
  };
  checkSens();

  $('#rbTplSel', dlg)?.addEventListener('change', e => {
    const tpl = e.target.value;
    const tData = cat.templates?.[tpl]?.perms;
    if (!tData) return;
    dlg.querySelectorAll('[data-pk]').forEach(cb => {
      const v = tData[cb.dataset.pk];
      if (!v) return;
      cb.checked = !!v.on;
      const sel = dlg.querySelector(`[data-ps="${cb.dataset.pk}"]`);
      if (sel) sel.value = v.scope || 'own';
    });
    checkSens();
  });
  dlg.querySelectorAll('[data-pk],[data-ps]').forEach(el => el.addEventListener('change', checkSens));
}

/* =========================================================================
 * 2. ĐỢT 3: CÔNG CỤ DỌN DỮ LIỆU & GỘP TRÙNG HOÀN TÁC TRONG 30 NGÀY
 * ========================================================================= */
export async function openCleanupMergeModal(onDone) {
  let scan;
  try { scan = await api('usersCleanupScan'); }
  catch (e) { toast(e.message, true); return; }

  const dlg = modal({
    title: 'Công cụ dọn dữ liệu & Gộp tài khoản trùng',
    wide: true,
    cancel: 'Đóng',
    ok: null,
    body: html`
      <p class="mut sm mb">Hệ thống <b>chỉ đề xuất</b>, không tự sửa hay tự gộp. Mọi lần gộp đều giữ nguyên bài làm & điểm của cả hai tài khoản và <b>hoàn tác được trong 30 ngày</b>.</p>

      <h3>1. Tài khoản nghi trùng (${scan.duplicates.length} nhóm)</h3>
      ${!scan.duplicates.length ? html`<p class="mut sm">Không phát hiện cặp tài khoản trùng tên + ngày sinh.</p>` : html`
        <div class="mb">
          ${scan.duplicates.map((g, gi) => html`
            <div class="card" style="margin-bottom:8px">
              <b>${g.name}</b> <span class="mut sm">· Ngày sinh ${g.dob}</span>
              <ul class="list mt">
                ${g.members.map((mb, mi) => html`
                  <li>
                    <div class="grow"><b>${mb.username}</b> <span class="mut sm">(${mb.classes.join(', ') || 'Chưa có lớp'})</span></div>
                    ${mi > 0 ? html`<button type="button" class="btn min pri" data-merge-keep="${g.members[0].id}" data-merge-drop="${mb.id}" data-keep-u="${g.members[0].username}" data-drop-u="${mb.username}">Gộp vào ${g.members[0].username}</button>` : html`<span class="badge ok">Tài khoản gốc</span>`}
                  </li>
                `)}
              </ul>
            </div>
          `)}
        </div>
      `}

      <h3>2. Tên viết HOA / viết thường không đều (${scan.bad_case.length})</h3>
      ${!scan.bad_case.length ? html`<p class="mut sm">Tất cả họ tên đều chuẩn chữ hoa đầu từ.</p>` : html`
        <ul class="list mb">
          ${scan.bad_case.slice(0, 20).map(b => html`
            <li>
              <div class="grow"><span class="mut">${b.current}</span> → <b>${b.suggested}</b> <small class="mono">(${b.username})</small></div>
              <button type="button" class="btn min" data-fix-case="${b.id}" data-name="${b.suggested}">Chuẩn hóa</button>
            </li>
          `)}
        </ul>
      `}

      <h3>3. Học sinh chưa có lớp (${scan.no_class.length})</h3>
      ${!scan.no_class.length ? html`<p class="mut sm">Tất cả học sinh đều đã vào lớp.</p>` : html`
        <p class="mut sm mb">${scan.no_class.slice(0, 15).map(s => `${s.name} (${s.username})`).join(', ')}${scan.no_class.length > 15 ? ` và ${scan.no_class.length - 15} em khác...` : ''}</p>
      `}

      ${scan.merges?.length ? html`
        <h3>4. Lịch sử gộp gần đây (hoàn tác trong 30 ngày)</h3>
        <ul class="list">
          ${scan.merges.map(mg => html`
            <li>
              <div class="grow"><b>${mg.merge_name}</b> → <b>${mg.keep_name}</b><div class="sub">${dt(mg.created)}</div></div>
              ${mg.undone ? html`<span class="badge">Đã hoàn tác</span>` : html`<button type="button" class="btn min" data-undo-merge="${mg.id}">↩ Hoàn tác gộp</button>`}
            </li>
          `)}
        </ul>
      ` : ''}
    `,
  });

  dlg.querySelectorAll('[data-merge-keep]').forEach(b => b.addEventListener('click', async () => {
    if (!await confirm(`Gộp tài khoản ${b.dataset.dropU} vào ${b.dataset.keepU}? Toàn bộ lớp, bài làm và điểm của cả hai sẽ được giữ lại (hoàn tác được trong 30 ngày).`)) return;
    const r = await api('usersMergeAccounts', { keep_id: b.dataset.mergeKeep, merge_id: b.dataset.mergeDrop });
    toast(`Đã gộp thành công (${r.moved_attempts} bài làm, ${r.added_classes} lớp).`);
    dlg.close();
    onDone?.();
  }));
  dlg.querySelectorAll('[data-fix-case]').forEach(b => b.addEventListener('click', async () => {
    await api('usersFixNameCase', { user_id: b.dataset.fixCase, name: b.dataset.name });
    toast(`Đã chuẩn hóa thành "${b.dataset.name}".`);
    b.disabled = true; b.textContent = '✓ Đã sửa';
    onDone?.();
  }));
  dlg.querySelectorAll('[data-undo-merge]').forEach(b => b.addEventListener('click', async () => {
    if (!await confirm('Hoàn tác lần gộp này và khôi phục tài khoản cũ cùng bài làm về như trước?')) return;
    await api('usersUndoMerge', { id: b.dataset.undoMerge });
    toast('Đã hoàn tác gộp tài khoản.');
    dlg.close();
    onDone?.();
  }));
}
