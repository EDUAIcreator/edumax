/* Học tập hợp tác: dự án nhóm + hỏi đáp của lớp.
 * Không có tin nhắn riêng giữa học sinh — mọi trao đổi đều trong không gian
 * nhóm/lớp mà giáo viên thấy được. Mọi nội dung người dùng đều render qua
 * html`` / rich() nên đã thoát ký tự, không chèn được mã HTML/JS. */
import { $, $$, api, html, raw, put, st, modal, confirm, toast, head, empty, num, dt, day, size, opts, tag, toLocal, fromLocal, rich } from './core.js';
/* Nối các mục hiển thị lặp lại bằng dấu xuống dòng: html`` nối mảng bằng ''
   nên văn bản phẳng (textContent) của các mục dính liền — hai tiêu chí chấm
   "A" và "B" đọc thành "AB". Dấu '\n' không đổi hiển thị (khoảng trắng giữa
   các khối bị trình duyệt bỏ qua) nhưng tách các mục trong văn bản. */
const sepRows = a => raw(a.map(String).join('\n'));
import { t as tr, tStr, tHtml } from './i18n.js';
/* --- Ảnh đại diện khung tròn (phần 3): avatar người viết + nhãn Giáo viên trong Hỏi đáp --- */
import { avatarHtml, teacherTag } from './avatar.js';
const GO = h => location.hash = h, T = () => st.me.role !== 'student';
const warnAnon = () => html`<p class="note" style="margin:8px 0 0"><b>${tr('collab.dang_an_ten_chi_giau_ten')}</b> ${tr('collab.moi_bai_dang_trong_lop_deu')}</p>`;

/* ---------- Danh sách dự án ---------- */
export async function projects(m) {
  const list = await api('collabProjects');
  put(m, html`${head(tr('collab.du_an_nhom'), tr('collab.du_an_sub'), T() ? html`<a class="btn pri" href="#/du-an/moi">${tr('collab.tao_du_an')}</a>` : '')}
  ${list.length ? html`<div class="g">${sepRows(list.map(p => html`<a class="card cc" href="#/du-an/${p.id}"><div class="row sp"><h3>${p.title}</h3>${p.due ? tag(tStr('collab.han', { date: day(p.due) })) : ''}</div><p class="mut sm">${p.class_name} · ${tStr('collab.groups_count', { count: p.groups })}${p.myGroup ? ' · ' + tStr('collab.ban_da_vao_nhom') : st.me.role === 'student' ? ' · ' + tStr('collab.ban_chua_vao_nhom') : ''}</p><p class="sm">${p.goal}</p></a>`))}</div>` : empty(tStr('collab.chua_co_du_an'), T() ? tStr('collab.tao_du_an_dau_tien') : tStr('collab.giao_vien_se_tao'), T() ? html`<a class="btn pri" href="#/du-an/moi">${tr('collab.tao_du_an')}</a>` : '')}`);
  return {};
}

/* ---------- Tạo / sửa dự án (giáo viên) ---------- */
export async function projectEdit(m, [id]) {
  const classes = (await api('classes')).filter(c => !c.archived && (c.teacher_id === st.me.id || st.me.role === 'admin'));
  const p = id ? await api('collabProject', { id }) : null;
  if (id && !p) { put(m, html`${head(tr('collab.khong_tim_thay_du_an'))}${empty(tStr('collab.du_an_khong_ton_tai'), tStr('collab.co_the_du_an_da_bi_xoa'))}`); return {}; }
  if (!classes.length) { put(m, html`${head(tr('collab.tao_du_an_nhom'))}${empty(tStr('collab.ban_chua_co_lop_nao'), tStr('collab.tao_lop_truoc'), html`<a class="btn pri" href="#/lop-hoc">${tr('collab.toi_lop_hoc')}</a>`)}`); return {}; }
  put(m, html`${head(p ? tr('collab.sua_du_an_nhom') : tr('collab.tao_du_an_nhom'), tr('collab.muc_tieu_sub'), p ? html`<a class="btn" href="#/du-an/${p.id}">${tr('collab.xem_du_an')}</a>` : '')}
  <div class="card" style="max-width:720px"><div class="row" style="flex-wrap:wrap">
  <label class="f" style="flex:1;min-width:220px"><span>${tr('collab.lop')}</span><select id="pc">${opts(classes.map(c => [c.id, c.name]), p?.class_id || classes[0].id)}</select></label>
  <label class="f" style="flex:1;min-width:220px"><span>${tr('collab.han_nop')}</span><input type="datetime-local" id="pd" value="${p?.due ? toLocal(p.due) : ''}"></label></div>
  <label class="f"><span>${tr('collab.ten_du_an')}</span><input id="pt" maxlength="200" value="${p?.title || ''}" placeholder="${tr('collab.vi_du_lam_video_gioi_thieu')}"></label>
  <label class="f"><span>${tr('collab.muc_tieu')}</span><textarea id="pg" rows="3" maxlength="2000" placeholder="${tr('collab.placeholder_muc_tieu')}">${p?.goal || ''}</textarea></label>
  <label class="f"><span>${tr('collab.san_pham_nop')}</span><textarea id="pp" rows="2" maxlength="2000" placeholder="${tr('collab.placeholder_san_pham')}">${p?.product || ''}</textarea></label>
  <label class="f"><span>${tr('collab.tieu_chi_cham_moi_dong_mot')}</span><textarea id="pcri" rows="4" placeholder="${tr('collab.placeholder_tieu_chi')}">${(p?.criteria || []).join('\n')}</textarea></label>
  <div class="row"><button class="btn pri" data-a="save">${tr('collab.luu_du_an')}</button><a class="btn" href="#/du-an">${tr('common.cancel')}</a></div></div>`);
  return {
    save: async () => {
      const criteria = $('#pcri').value.split('\n').map(s => s.trim()).filter(Boolean);
      const r = await api('saveProject', { id: p?.id, class_id: $('#pc').value, title: $('#pt').value, goal: $('#pg').value, product: $('#pp').value, criteria, due: fromLocal($('#pd').value) });
      toast(tStr('collab.da_luu_du_an')); GO('#/du-an/' + r.id);
    },
  };
}

/* ---------- Chi tiết dự án + không gian nhóm ---------- */
export async function project(m, [id]) {
  let p = await api('collabProject', { id });
  const teacher = T();
  let openGid = p.myGroup || null, g = null, myScore = null, gmode = 'random', snaps = [];
  /* Bản lưu nhóm cũ (mục 1, 28/12): chỉ giáo viên dạy lớp + quản trị thấy. */
  const loadSnaps = async () => { if (!teacher) return; try { snaps = await api('collabSnapshots', { project_id: id }); } catch { snaps = []; } };
  const rg = () => p.regroup || { groups: 0, tasks: 0, files: 0, scores: 0, lock: null };
  const draw = () => put(m, html`${head(p.title, `${p.class_name}${p.due ? ' · ' + tStr('collab.han_nop_dt', { date: dt(p.due) }) : ''}`, html`<a class="btn" href="#/du-an">${tr('collab.tat_ca_du_an')}</a><a class="btn" href="#/hoi-dap/${p.class_id}">${tr('collab.hoi_dap_cua_lop')}</a>${teacher ? html`<a class="btn" href="#/du-an/moi/${p.id}">${tr('material.sua')}</a><button class="btn dan" data-a="del">${tr('collab.xoa_du_an')}</button>` : ''}`, [[tr('collab.du_an_nhom'), '#/du-an'], [p.title]])}
  <div class="cols"><div>
  <div class="card"><h2>${tr('collab.muc_tieu')}</h2><p>${rich(p.goal || tStr('collab.chua_ghi_muc_tieu'))}</p><h2>${tr('collab.san_pham_nop')}</h2><p>${rich(p.product || tStr('collab.chua_ghi_san_pham'))}</p>${p.criteria?.length ? html`<h2>${tr('collab.tieu_chi_cham')}</h2><ul>${sepRows(p.criteria.map(c => html`<li>${c}</li>`))}</ul>` : ''}</div>
  <div class="card"><div class="row sp"><h2>${tr('collab.cac_moc')}</h2>${teacher ? html`<button class="btn min" data-a="msAdd">${tr('collab.them_moc')}</button>` : ''}</div>${p.milestones.length ? html`<ul class="list">${sepRows(p.milestones.map(x => html`<li><div class="grow"><b style="${x.done ? 'text-decoration:line-through' : ''}">${x.title}</b><span class="sub">${x.due ? tStr('collab.han', { date: dt(x.due) }) : tStr('collab.khong_dat_han')}${x.done ? ' · ' + tStr('collab.da_xong') : ''}</span></div>${teacher ? html`<button class="btn min" data-a="msT" data-i="${x.id}">${x.done ? tr('collab.mo_lai') : tr('collab.danh_dau_xong')}</button><button class="btn min dan" data-a="msD" data-i="${x.id}">${tr('music.xoa')}</button>` : ''}</li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_co_moc_nao')}</p>`}</div>
  ${myScore !== null ? html`<div class="card"><h2>${tr('collab.diem_cua_ban')}</h2>${myScore.final === null ? html`<p class="mut">${tr('collab.giao_vien_chua_cham')}</p>` : html`<p>${tr('collab.diem_nhom_label')} <b>${num(myScore.group_score)}</b> · ${tr('collab.dieu_chinh_label')} <b>${myScore.adj > 0 ? '+' : ''}${num(myScore.adj)}</b>${myScore.reason ? html` <span class="mut">(${myScore.reason})</span>` : ''}<br>${tr('collab.diem_cuoi_label')} <b>${num(myScore.final)}</b> / 10</p>`}</div>` : ''}
  <div class="card"><div class="row sp"><h2>${tr('collab.nhom_count', { count: p.groups.length })}</h2>${teacher ? html`<button class="btn min" data-a="grp">${tr('collab.chia_nhom')}</button>` : ''}</div>${p.groups.length ? html`<ul class="list">${sepRows(p.groups.map(x => html`<li><div class="grow"><b>${x.name}</b><span class="sub">${x.members.map(y => y.name).join(', ') || tStr('collab.chua_co_thanh_vien')} · ${tStr('collab.viec_xong', { done: x.done, total: x.tasks })}</span></div>${teacher || x.id === p.myGroup ? html`<button class="btn min pri" data-a="open" data-i="${x.id}">${openGid === x.id ? tr('collab.dang_mo') : tr('collab.mo_khong_gian_nhom')}</button>` : tag(tStr('collab.chi_thanh_vien'))}</li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_chia_nhom')}${teacher ? ' ' + tStr('collab.bam_chia_nhom') : ''}</p>`}</div>
  <div id="gs">${g ? groupHtml(g) : openGid ? html`<div class="card"><p class="mut">${tr('collab.dang_tai_khong_gian')}</p></div>` : ''}</div>
  </div><aside>
  <div class="card"><h2>${tr('collab.luu_y')}</h2><p class="sm">${tr('collab.moi_trao_doi_trong_nhom_deu')} <b>${tr('collab.khong_co_tin_nhan_rieng_giua')}</b></p><p class="sm">${tr('collab.ghi_chu_chung_co_so_phien')}</p></div>
  ${teacher ? html`<div class="card"><h2>${tr('collab.danh_gia_trong_nhom')}</h2><p class="mut sm">${tr('collab.hoc_sinh_tu_danh_gia')}</p><button class="btn" data-a="reviews">${tr('collab.xem_tat_ca_danh_gia')}</button></div>` : ''}
  ${teacher ? html`<div class="card"><h2>${tr('collab.ban_luu')}</h2><p class="mut sm">${tr('collab.ban_luu_giu_30_ngay')}</p>${snaps.length ? html`<ul class="list">${sepRows(snaps.map(s => html`<li><div class="grow"><b>${tStr('collab.ban_luu_tom_tat', { groups: s.summary.groups || 0, tasks: s.summary.tasks || 0, files: s.summary.files || 0, scores: s.summary.scores || 0 })}</b><span class="sub">${tStr('collab.ban_luu_tao_luc', { date: dt(s.created), name: s.by_name })} · ${tStr('collab.ban_luu_het_han', { date: dt(s.expires) })}</span></div><button class="btn min" data-a="restoreSnap" data-i="${s.id}">${tr('collab.khoi_phuc')}</button></li>`))}</ul>` : html`<p class="mut">${tr('collab.ban_luu_khong_co')}</p>`}</div>` : ''}
  </aside></div>`);
  const groupHtml = gd => {
    const mine = gd.group.members.some(x => x.id === st.me.id);
    const col = (k, t) => html`<div class="card" style="flex:1;min-width:200px"><h3>${t}</h3>${(gd.tasks.filter(x => x.status === k).length ? sepRows(gd.tasks.filter(x => x.status === k).map(x => html`<div class="row sp" style="border-top:1px solid var(--bd);padding:6px 0"><div class="grow"><b>${x.title}</b><span class="sub">${x.assignee_name ? tStr('collab.giao_cho', { name: x.assignee_name }) : tStr('collab.chua_giao')} · ${x.by_name || ''}</span></div><div class="row">${k !== 'todo' ? html`<button class="btn min" data-a="mvT" data-i="${x.id}" data-k="${k === 'done' ? 'doing' : 'todo'}" title="${tr('collab.chuyen_ve_cot_truoc')}">‹</button>` : ''}${k !== 'done' ? html`<button class="btn min" data-a="mvT" data-i="${x.id}" data-k="${k === 'todo' ? 'doing' : 'done'}" title="${tr('collab.chuyen_sang_cot_sau')}">›</button>` : ''}${x.created_by === st.me.id || gd.teacher ? html`<button class="btn min dan" data-a="delT" data-i="${x.id}">${tr('music.xoa')}</button>` : ''}</div></div>`)) : html`<p class="mut sm">${tr('collab.chua_co_viec_nao')}</p>`)}</div>`;
    return html`<div class="card"><div class="row sp"><h2>${tStr('collab.khong_gian_nhom_name', { name: gd.group.name })}</h2>${gd.teacher ? '' : html`<span class="mut sm">${tr('collab.ban_la_thanh_vien')}</span>`}</div>
    <h3>${tr('collab.bang_viec')}</h3><div class="row" style="align-items:flex-start;flex-wrap:wrap">${col('todo', tStr('collab.can_lam'))}${col('doing', tStr('collab.dang_lam'))}${col('done', tStr('collab.xong'))}</div>
    <div class="row" style="margin-top:8px"><input id="nt" placeholder="${tr('collab.ten_viec_moi')}" maxlength="200" style="flex:2;min-width:160px"><select id="na" style="flex:1;min-width:140px"><option value="">${tr('collab.chua_giao_cho_ai')}</option>${opts(gd.group.members.map(x => [x.id, x.name]))}</select><button class="btn pri" data-a="addT">${tr('collab.them_viec')}</button></div>
    <h3 style="margin-top:16px">${tr('collab.ghi_chu_chung')}</h3><p class="mut sm">${tr('collab.phien_ban_hien_tai', { ver: gd.note.ver || 0 })}${gd.note.by_name ? ' · ' + tStr('collab.luu_lan_cuoi_boi', { name: gd.note.by_name }) : ''}${gd.note.updated ? ' · ' + dt(gd.note.updated) : ''}${tr('collab.neu_ban_khac_vua_luu')}</p>
    <textarea id="nb" rows="6" data-ver="${gd.note.ver || 0}" placeholder="${tr('collab.ghi_chu_chung_cua_nhom')}">${gd.note.body || ''}</textarea>
    <div class="row"><button class="btn pri" data-a="saveN">${tr('collab.luu_ghi_chu')}</button><button class="btn" data-a="reloadN">${tr('collab.tai_lai_ban_moi_nhat')}</button></div>
    <h3 style="margin-top:16px">${tr('collab.tep_cua_nhom')}</h3>${gd.files.length ? html`<ul class="list">${sepRows(gd.files.map(f => html`<li><div class="grow"><a href="/file/${f.file_id}" target="_blank" rel="noopener">${f.name}</a><span class="sub">${size(f.size)} · ${f.by_name} · ${dt(f.created)}</span></div>${f.user_id === st.me.id || gd.teacher ? html`<button class="btn min dan" data-a="delF" data-i="${f.id}">${tr('music.xoa')}</button>` : ''}</li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_co_tep_nao')}</p>`}
    <p class="mut sm">${tr('collab.tai_len_toi_da_8_mb')}</p>
    <input type="file" data-change="upF" aria-label="${tr('collab.tai_tep_len_nhom')}">
    <h3 style="margin-top:16px">${tr('collab.nhat_ky_dong_gop')}</h3><p class="mut sm">${tr('collab.de_giao_vien_tham_khao_khi')}</p>
    ${gd.log.length ? html`<ul class="list">${sepRows(gd.log.map(l => html`<li><div class="grow"><b>${l.action}</b> — ${l.detail}<span class="sub">${l.name || ''} · ${dt(l.at)}</span></div></li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_co_hoat_dong')}</p>`}
    ${gd.teacher ? html`<h3 style="margin-top:16px">${tr('collab.cham_diem_nhom')}</h3><div class="row"><label class="f" style="margin:0"><span>${tr('collab.diem_nhom_0_10')}</span><input type="number" id="gScore" min="0" max="10" step="0.25" style="width:110px" value="${gd.scores[0]?.group_score ?? ''}"></label></div>${sepRows(gd.group.members.map(x => { const s = gd.scores.find(y => y.user_id === x.id); return html`<div class="row" style="align-items:flex-end"><label class="f grow" style="margin:0"><span>${tStr('collab.dieu_chinh_cua', { name: x.name })}</span><input type="number" class="adj" data-u="${x.id}" min="-10" max="10" step="0.25" style="width:100px" value="${s?.adj ?? ''}" placeholder="0"></label><label class="f grow" style="margin:0"><span>${tr('collab.ly_do')}</span><input class="adjR" data-u="${x.id}" maxlength="500" value="${s?.reason ?? ''}" placeholder="${tr('collab.placeholder_ly_do')}"></label></div>`; }))}<div class="row" style="margin-top:8px"><button class="btn pri" data-a="grade">${tr('collab.luu_diem')}</button></div>
    <h3 style="margin-top:16px">${tr('collab.chuyen_hoc_sinh')}</h3>${sepRows(gd.group.members.map(x => html`<div class="row"><span class="grow">${x.name}</span><select data-change="mvM" data-u="${x.id}" style="width:auto"><option value="${gd.group.id}">${tStr('collab.o_lai', { name: gd.group.name })}</option>${p.groups.filter(y => y.id !== gd.group.id).map(y => html`<option value="${y.id}">→ ${y.name}</option>`)}<option value="">${tr('collab.go_khoi_nhom')}</option></select></div>`))}` : ''}
    ${!gd.teacher && mine ? html`<h3 style="margin-top:16px">${tr('collab.danh_gia_trong_nhom')}</h3><p class="mut sm">${tr('collab.chi_giao_vien_doc')}</p>${sepRows(gd.group.members.map(x => html`<div class="row" style="align-items:flex-end"><label class="f grow" style="margin:0"><span>${x.id === st.me.id ? tr('collab.tu_danh_gia') : tStr('collab.danh_gia_name', { name: x.name })}</span><textarea class="pr" data-to="${x.id}" rows="2" maxlength="2000" placeholder="${x.id === st.me.id ? tStr('collab.dong_gop_cua_ban') : tStr('collab.dong_gop_cua', { name: x.name })}"></textarea></label><button class="btn min pri" data-a="pr" data-to="${x.id}">${tr('collab.gui')}</button></div>`))}` : ''}
    </div>`;
  };
  const loadGroup = async gid => { openGid = gid; g = null; draw(); try { g = await api('groupDetail', { group_id: gid }); } catch (e) { toast(e.message, true); g = null; openGid = null; } /* Số đếm việc trong danh sách nhóm (x.done/x.tasks) lấy từ collabProject: trước đây chỉ tải lại groupDetail nên draw() vẽ lại bằng dữ liệu dự án cũ, số đếm giữ 0/0 tới khi tải lại trang. */ if (g) { try { p = await api('collabProject', { id }); } catch { /* giữ số đếm cũ nếu tải lại dự án lỗi */ } } draw(); };
  const reloadProject = async () => { p = await api('collabProject', { id }); await loadSnaps(); if (openGid) { try { g = await api('groupDetail', { group_id: openGid }); } catch { g = null; } } draw(); };
  if (!teacher && p.myGroup) { try { myScore = await api('myGroupScore', { project_id: id }); } catch { /* chưa chấm */ } }
  if (openGid) { try { g = await api('groupDetail', { group_id: openGid }); } catch { openGid = null; } }
  await loadSnaps();
  draw();
  return {
    del: () => confirm(tStr('collab.xoa_du_an_nhom'), tStr('collab.viec_ghi_chu_tep_va_diem_cua_cac_nhom_trong_d'), tStr('collab.xoa_du_an'), async () => { await api('deleteProject', { id }); toast(tStr('collab.da_xoa_du_an')); GO('#/du-an'); }),
    msAdd: () => modal({ title: tStr('collab.them_moc'), body: html`<label class="f"><span>${tr('collab.ten_moc')}</span><input name="title" maxlength="200" required></label><label class="f"><span>${tr('collab.han_khong_bat_buoc')}</span><input type="datetime-local" name="due"></label>`, ok: async fd => { await api('saveMilestone', { project_id: id, title: fd.title, due: fromLocal(fd.due) }); await reloadProject(); } }),
    msT: async el => { await api('toggleMilestone', { id: el.dataset.i }); await reloadProject(); },
    msD: async el => { await api('deleteMilestone', { id: el.dataset.i }); await reloadProject(); },
    grp: async () => {
      const c = await api('classDetail', { id: p.class_id });
      const students = c.students || [];
      let groups = [{ name: 'Nhóm 1', members: [] }, { name: 'Nhóm 2', members: [] }];
      const has = p.groups.length > 0;
      const locked = has && !!rg().lock;
      const dlg = modal({ title: has ? tStr('collab.chia_lai_nhom') : tStr('collab.chia_nhom'), wide: true, body: html`${has ? html`<p class="note">${tStr('collab.chia_lai_bao_luu', { groups: rg().groups, tasks: rg().tasks, files: rg().files, scores: rg().scores })} ${tr('collab.ban_luu_giu_30_ngay')} ${tr('collab.hoc_sinh_se_mat')}</p>${locked ? html`<p class="note" style="border-color:#c0392b"><b>${tr('collab.chia_lai_canh_bao')}</b></p><label class="sm"><input type="checkbox" id="rgAck"> ${tr('collab.chia_lai_tick')}</label>` : ''}` : ''}
      <div class="row" style="align-items:flex-end"><label class="f" style="margin:0"><span>${tr('collab.cach_chia')}</span><select id="gm">${opts([['random', tStr('collab.ngau_nhien')], ['manual', tStr('collab.chia_thu_cong')]], gmode)}</select></label><label class="f" style="margin:0"><span>${tr('collab.so_nhom_ngau_nhien')}</span><input type="number" id="gn" min="2" max="20" value="4" style="width:90px"></label></div>
      <div id="gman" style="display:none"><p class="mut sm">${tr('collab.moi_em_chi_o_mot_nhom')}</p><div id="grows"></div><button type="button" class="btn min" data-a="gAdd">${tr('collab.them_nhom')}</button></div>`,
        okText: has ? tStr('collab.chia_lai_nhom') : tStr('collab.chia_nhom'),
        ok: async () => {
          /* Khi đã có điểm/bài nộp thì ô tick là cửa bắt buộc — không tick
           * thì không gửi groupize (máy chủ kiểm tra lại d.ack). */
          const ack = !!$('#rgAck')?.checked;
          if (locked && !ack) { toast(tStr('collab.chia_lai_khong_tick'), true); return false; }
          if ($('#gm').value === 'random') { const r = await api('groupize', { project_id: id, mode: 'random', count: +$('#gn').value || 4, replace: has, ack }); toast(r.snapshot ? tStr('collab.da_chia_lai_va_luu') : `${tStr('collab.da_chia_thanh_nhom', { count: r.groups })}`); }
          else {
            const rows = $$('#grows .grow2'); const gs = rows.map(r => ({ name: $('input', r).value.trim() || 'Nhóm', members: $$('input[type=checkbox]:checked', r).map(x => x.value) }));
            const r = await api('groupize', { project_id: id, mode: 'manual', groups: gs, replace: has, ack }); toast(r.snapshot ? tStr('collab.da_chia_lai_va_luu') : tStr('collab.da_chia_nhom_theo_tay'));
          }
          openGid = null; g = null; await reloadProject();
        }, acts: {
          gAdd: () => { const d = document.createElement('div'); d.className = 'grow2 card flat'; d.style.margin = '8px 0'; d.innerHTML = `<div class="row"><input placeholder="${tHtml('collab.ten_nhom')}" maxlength="80" style="flex:1"><button type="button" class="btn min dan" onclick="this.closest('.grow2').remove()">${tHtml('collab.xoa_nhom')}</button></div><div class="row" style="flex-wrap:wrap">${students.map(s => `<label class="sm" style="margin-right:10px"><input type="checkbox" value="${s.id}"> ${esc0(s.name)}</label>`).join('')}</div>`; $('#grows').append(d); },
        } });
      /* Ô tick bắt buộc: chưa tick thì nút "Chia lại" không bấm được. */
      if (locked) { const ack = $('#rgAck', dlg), okBtn = $('footer .pri', dlg); const syncAck = () => { if (okBtn) okBtn.disabled = !ack.checked; }; ack.addEventListener('change', syncAck); syncAck(); }
      const syncMode = () => { $('#gman').style.display = $('#gm').value === 'manual' ? '' : 'none'; if ($('#gm').value === 'manual' && !$('#grows').children.length) { $('#grows').innerHTML = ''; groups.forEach(() => document.querySelector('[data-a="gAdd"]')?.click()); } };
      $('#gm').addEventListener('change', syncMode); syncMode();
      // Một em chỉ tick ở một nhóm: bỏ tick ở nhóm khác khi tick mới.
      $('#grows').addEventListener('change', e => { if (e.target.type === 'checkbox' && e.target.checked) $$('#grows input[type=checkbox]:checked').forEach(x => { if (x !== e.target && x.value === e.target.value) x.checked = false; }); });
    },
    restoreSnap: el => confirm(tStr('collab.khoi_phuc_ban_luu'), tStr('collab.khoi_phuc_xac_nhan'), tStr('collab.khoi_phuc'), async () => {
      const r = await api('restoreSnapshot', { snapshot_id: el.dataset.i });
      toast(tStr('collab.da_khoi_phuc_ban_luu') + (r.skipped_files ? ' ' + tStr('collab.khoi_phuc_bo_tep', { count: r.skipped_files }) : ''));
      openGid = null; g = null; await reloadProject();
    }),
    open: el => loadGroup(el.dataset.i),
    addT: async () => { const t = $('#nt').value.trim(); if (!t) return toast(tStr('collab.nhap_ten_viec'), true); await api('saveTask', { group_id: openGid, title: t, assignee: $('#na').value || null }); await loadGroup(openGid); },
    mvT: async el => { await api('moveTask', { id: el.dataset.i, status: el.dataset.k }); await loadGroup(openGid); },
    delT: async el => { await api('deleteTask', { id: el.dataset.i }); await loadGroup(openGid); },
    saveN: async () => {
      const body = $('#nb').value, base = +$('#nb').dataset.ver;
      const r = await api('saveGroupNote', { group_id: openGid, base_ver: base, body });
      if (r.conflict) {
        modal({ title: tStr('collab.xung_dot_ghi_chu'), wide: true, body: html`<p>${tr('collab.xung_dot_mo_ta', { ver: r.current.ver, updated: r.current.updated ? ' · ' + dt(r.current.updated) : '', base })} <b>${tr('collab.he_thong_khong_ghi_de_lang')}</b> ${tr('collab.hay_chon_mot_trong_hai_cach')}</p><h3>${tr('collab.ban_cua_ban', { base })}</h3><pre style="white-space:pre-wrap;background:var(--bg2);padding:8px;border-radius:8px">${body}</pre><h3>${tr('collab.ban_moi_nhat', { ver: r.current.ver })}</h3><pre style="white-space:pre-wrap;background:var(--bg2);padding:8px;border-radius:8px">${r.current.body || tStr('collab.trong')}</pre><p class="mut sm">${tr('collab.muon_gop_tay_sao_chep_phan')}</p>`, okText: tStr('collab.luu_de_len_ban_moi'), ok: async () => { await api('saveGroupNote', { group_id: openGid, base_ver: r.current.ver, body }); toast(tStr('collab.da_luu_de_len_ban_moi_nhat')); await loadGroup(openGid); }, foot: true });
      } else { toast(tStr('collab.da_luu_ghi_chu', { ver: r.ver })); await loadGroup(openGid); }
    },
    reloadN: () => loadGroup(openGid),
    upF: async el => { const f = el.files?.[0]; if (!f) return; if (f.size > 8 * 1048576) return toast(tStr('collab.tep_toi_da_8_mb'), true); const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); }); await api('collabUpload', { group_id: openGid, name: f.name, data }); toast(tStr('collab.da_tai_tep_len_nhom')); await loadGroup(openGid); },
    delF: async el => { await api('deleteGroupFile', { id: el.dataset.i }); await loadGroup(openGid); },
    grade: async () => { const adjs = $$('.adj').map(x => ({ user_id: x.dataset.u, adj: +x.value || 0, reason: $(`.adjR[data-u="${x.dataset.u}"]`).value })); await api('gradeGroup', { project_id: id, group_id: openGid, group_score: +$('#gScore').value, adjustments: adjs }); toast(tStr('collab.da_luu_diem_nhom')); await loadGroup(openGid); },
    pr: async el => { const ta = $(`.pr[data-to="${el.dataset.to}"]`); await api('peerReview', { project_id: id, to_id: el.dataset.to, body: ta.value }); toast(tStr('collab.da_gui_danh_gia_chi_giao_vien_xem')); ta.value = ''; },
    reviews: async () => { const rs = await api('peerReviews', { project_id: id }); modal({ title: tStr('collab.danh_gia_trong_nhom'), wide: true, body: rs.length ? html`<ul class="list">${sepRows(rs.map(r => html`<li><div class="grow"><b>${r.from_name} → ${r.to_name}</b><span class="sub">${dt(r.created)}</span><span>${r.body}</span></div></li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_co_danh_gia_nao')}</p>`, foot: false }); },
    mvM: async el => { await api('moveMember', { group_id: openGid, user_id: el.dataset.u, to_group_id: el.value || null }); toast(tStr('collab.da_chuyen_nhom_quyen_xem_nhom_cu_mat_ngay')); await reloadProject(); },
  };
}
const esc0 = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ---------- Hỏi đáp của lớp ---------- */
export async function qa(m, [classId], qs) {
  let list = await api('qaList', { class_id: classId });
  let cls = null; try { cls = await api('classDetail', { id: classId }); } catch { /* lớp có thể đã ẩn với vai trò này */ }
  const teacher = T();
  let openTid = qs?.get('t') || null, thread = null, reports = null, mutes = null;
  const draw = () => put(m, html`${head(tStr('collab.hoi_dap_title', { name: cls?.name || tStr('collab.lop') }), tr('collab.hoi_dap_sub'), html`<a class="btn" href="#/lop-hoc/${classId}">${tr('collab.ve_lop')}</a>`, [[tr('collab.lop_hoc'), '#/lop-hoc'], [tr('collab.hoi_dap')]])}
  ${list.muted ? html`<div class="note"><b>${tr('collab.ban_dang_bi_tam_dung')}</b> ${tr('collab.hay_hoi_giao_vien')}</div>` : ''}
  <div class="cols"><div>
  ${openTid && thread ? html`<div class="card"><div class="row sp"><h2>${thread.title}</h2><a class="btn min" href="#/hoi-dap/${classId}">${tr('collab.tat_ca_cau_hoi')}</a></div>
  <p class="mut sm">${thread.lesson ? tStr('collab.bai_lesson', { lesson: thread.lesson }) + ' · ' : ''}<span class="avt-cell">${avatarHtml(thread.avatar, 28)}<span>${thread.author}</span>${thread.avatar?.role === 'teacher' ? teacherTag('teacher') : ''}</span> · ${dt(thread.created)}${thread.locked ? ' · ' + tStr('collab.da_khoa_binh_luan') : ''}${thread.hidden ? ' · ' + tStr('collab.bai_nay_da_bi_an') : ''}</p>
  <div>${rich(thread.body)}</div>
  <div class="row"><button class="btn min" data-a="voteT" data-i="${thread.id}">${thread.voted ? '★' : '☆'} ${tStr('collab.huu_ich', { votes: thread.votes })}</button>${teacher ? html`<button class="btn min" data-a="lockT" data-i="${thread.id}" data-locked="${thread.locked ? '1' : '0'}">${thread.locked ? tr('collab.mo_khoa_binh_luan') : tr('collab.khoa_binh_luan')}</button><button class="btn min" data-a="hideT" data-t="thread" data-i="${thread.id}" data-hidden="${thread.hidden ? '1' : '0'}">${thread.hidden ? tr('collab.hien_lai_cau_hoi') : tr('collab.an_cau_hoi')}</button>` : html`<button class="btn min" data-a="repT" data-t="thread" data-i="${thread.id}">${tr('collab.bao_cao')}</button>`}</div>
  <h3 style="margin-top:16px">${tr('collab.cau_tra_loi_count', { count: thread.answers.length })}</h3>
  ${thread.answers.length ? html`<ul class="list">${sepRows(thread.answers.map(a => html`<li><div class="grow"><div>${rich(a.body)}</div><span class="sub"><span class="avt-cell">${avatarHtml(a.avatar, 24)}<span>${a.author}</span>${a.avatar?.role === 'teacher' ? teacherTag('teacher') : ''}</span> · ${dt(a.created)}${a.correct ? ' · ✓ ' + tStr('collab.cau_tra_loi_dung') : ''}${a.hidden ? ' · ' + tStr('collab.da_an_voi_hoc_sinh') : ''}</span></div><div class="row"><button class="btn min" data-a="voteA" data-i="${a.id}">${a.voted ? '★' : '☆'} ${a.votes}</button>${teacher ? html`<button class="btn min" data-a="corr" data-i="${a.id}">${tr('collab.danh_dau_dung')}</button><button class="btn min" data-a="hideT" data-t="answer" data-i="${a.id}" data-hidden="${a.hidden ? '1' : '0'}">${a.hidden ? tr('collab.hien_lai') : tr('collab.an')}</button>` : html`<button class="btn min" data-a="repT" data-t="answer" data-i="${a.id}">${tr('collab.bao_cao')}</button>`}</div></li>`))}</ul>` : html`<p class="mut">${tr('collab.chua_co_cau_tra_loi')}</p>`}
  ${thread.locked ? html`<p class="note">${tr('collab.chu_de_da_bi_khoa')}</p>` : list.muted ? '' : html`<label class="f"><span>${tr('collab.cau_tra_loi_cua_ban')}</span><textarea id="ab" rows="3" maxlength="5000" placeholder="${tr('collab.placeholder_tra_loi')}"></textarea></label><button class="btn pri" data-a="ans">${tr('collab.gui_cau_tra_loi')}</button>`}
  </div>` : html`<div class="card"><div class="row sp"><h2>${tr('collab.cau_hoi_trong_lop', { count: list.list.length })}</h2></div>
  ${list.list.length ? html`<ul class="list">${sepRows(list.list.map(t => html`<li><span class="avt-cell">${avatarHtml(t.avatar, 32)}</span><div class="grow"><a href="#/hoi-dap/${classId}?t=${t.id}"><b>${t.title}</b></a><span class="sub">${t.lesson ? tStr('collab.bai_lesson', { lesson: t.lesson }) + ' · ' : ''}${t.author}${t.avatar?.role === 'teacher' ? teacherTag('teacher') : ''} · ${dt(t.created)} · ${tStr('collab.tra_loi_count', { count: t.answers })} · ★ ${t.votes}${t.correct ? ' · ✓ ' + tStr('collab.da_co_cau_tra_loi_dung') : ''}${t.hidden ? ' · ' + tStr('music.da_an') : ''}${t.locked ? ' · ' + tStr('collab.da_khoa') : ''}</span></div><button class="btn min" data-a="voteT" data-i="${t.id}">${t.voted ? '★' : '☆'} ${t.votes}</button></li>`))}</ul>` : empty(tStr('collab.chua_co_cau_hoi'), tStr('collab.dat_cau_hoi_dau_tien'))}
  </div>
  ${list.muted ? '' : html`<div class="card"><h2>${tr('collab.dat_cau_hoi_moi')}</h2><label class="f"><span>${tr('collab.bai_hoc')}</span><input id="ql" maxlength="200" placeholder="${tr('collab.placeholder_bai_hoc')}"></label><label class="f"><span>${tr('collab.tieu_de_cau_hoi')}</span><input id="qt" maxlength="200" placeholder="${tr('collab.placeholder_tieu_de')}"></label><label class="f"><span>${tr('collab.noi_dung')}</span><textarea id="qb" rows="3" maxlength="5000" placeholder="${tr('collab.placeholder_noi_dung')}"></textarea></label><label class="sm"><input type="checkbox" id="qa"> ${tr('collab.dang_an_ten')}</label>${warnAnon()}<div class="row" style="margin-top:8px"><button class="btn pri" data-a="ask">${tr('collab.dang_cau_hoi')}</button></div></div>`}`}
  </div><aside>
  ${teacher ? html`<div class="card"><h2>${tr('collab.noi_dung_bi_bao_cao')}</h2>${reports === null ? html`<p class="mut">${tr('collab.dang_tai')}</p>` : reports.length ? html`<ul class="list">${sepRows(reports.map(r => html`<li><div class="grow"><b>${r.title || tStr('collab.da_xoa')}</b><span class="sub">${r.reporter} ${tStr('collab.bao_cao_prefix')} ${r.reason} · ${dt(r.created)}</span></div><button class="btn min dan" data-a="hideR" data-t="${r.target}" data-i="${r.target_id}">${tr('collab.an_bai')}</button></li>`))}</ul>` : html`<p class="mut">${tr('collab.khong_co_bao_cao')}</p>`}</div>
  <div class="card"><h2>${tr('collab.tam_dung_quyen_dang')}</h2>${mutes === null ? html`<p class="mut">${tr('collab.dang_tai')}</p>` : mutes.length ? html`<ul class="list">${sepRows(mutes.map(x => html`<li><div class="grow"><b>${x.name}</b><span class="sub">${x.reason} · ${dt(x.created)}</span></div><button class="btn min" data-a="unmute" data-i="${x.user_id}">${tr('collab.mo_lai_quyen')}</button></li>`))}</ul>` : html`<p class="mut">${tr('collab.khong_co_hoc_sinh_bi_tam_dung')}</p>`}
  <div class="row" style="margin-top:8px"><select id="mu" style="flex:1;min-width:120px"><option value="">${tr('collab.chon_hoc_sinh')}</option>${opts((cls?.students || []).map(s => [s.id, s.name]))}</select></div>
  <label class="f"><span>${tr('collab.ly_do_tam_dung')}</span><input id="mr" maxlength="500" placeholder="${tr('collab.placeholder_ly_do_tam_dung')}"></label>
  <button class="btn dan" data-a="mute">${tr('collab.tam_dung_dang')}</button></div>` : html`<div class="card"><h2>${tr('collab.luu_y')}</h2><p class="sm">${tr('collab.cau_hoi_hay')}</p><p class="sm">${tr('collab.thay_noi_dung')}</p></div>`}
  </aside></div>`);
  const reloadList = async () => { list = await api('qaList', { class_id: classId }); if (openTid) { try { thread = await api('qaThread', { id: openTid }); } catch { openTid = null; thread = null; } } draw(); };
  const loadTeacher = async () => { if (!teacher) return; try { [reports, mutes] = await Promise.all([api('qaReports', { class_id: classId }), api('qaMutes', { class_id: classId })]); } catch { /* không chặn trang chính */ } draw(); };
  if (openTid) { try { thread = await api('qaThread', { id: openTid }); } catch { openTid = null; } }
  draw(); loadTeacher();
  return {
    ask: async () => { const r = await api('qaAsk', { class_id: classId, lesson: $('#ql').value, title: $('#qt').value, body: $('#qb').value, anon: $('#qa').checked }); toast(tStr('collab.da_dang_cau_hoi')); await reloadList(); },
    ans: async () => { await api('qaAnswer', { thread_id: openTid, body: $('#ab').value }); toast(tStr('collab.da_gui_cau_tra_loi')); await reloadList(); },
    voteT: async el => { await api('qaVote', { target: 'thread', id: el.dataset.i }); await reloadList(); },
    voteA: async el => { await api('qaVote', { target: 'answer', id: el.dataset.i }); await reloadList(); },
    corr: async el => { await api('qaCorrect', { id: el.dataset.i }); toast(tStr('collab.da_danh_dau_cau_tra_loi')); await reloadList(); },
    repT: el => modal({ title: tStr('collab.bao_cao_noi_dung'), body: html`<p class="mut sm">${tr('collab.giao_vien_se_xem_bao_cao')}</p><label class="f"><span>${tr('collab.ly_do_bao_cao')}</span><input name="reason" maxlength="500" placeholder="${tr('collab.placeholder_ly_do_bao_cao')}" required></label>`, ok: async fd => { await api('qaReport', { target: el.dataset.t, id: el.dataset.i, reason: fd.reason }); toast(tStr('collab.da_gui_bao_cao_cho_giao')); } }),
    hideT: async el => { const hidden = el.dataset.hidden !== '1'; await api('qaHide', { target: el.dataset.t, id: el.dataset.i, hidden }); await reloadList(); loadTeacher(); },
    hideR: async el => { await api('qaHide', { target: el.dataset.t, id: el.dataset.i, hidden: true }); toast(tStr('collab.da_an_bai_bi_bao_cao')); await reloadList(); loadTeacher(); },
    lockT: async el => { const locked = el.dataset.locked !== '1'; await api('qaLock', { thread_id: el.dataset.i, locked }); await reloadList(); },
    mute: async () => { const u = $('#mu').value; if (!u) return toast(tStr('collab.chon_hoc_sinh_can_tam_dung'), true); await api('qaMute', { class_id: classId, user_id: u, reason: $('#mr').value }); toast(tStr('collab.da_tam_dung_quyen_dang_cua')); await loadTeacher(); },
    unmute: async el => { await api('qaUnmute', { class_id: classId, user_id: el.dataset.i }); toast(tStr('collab.da_mo_lai_quyen_dang')); await loadTeacher(); },
  };
}
