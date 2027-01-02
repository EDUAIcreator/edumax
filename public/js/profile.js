// Phần 2: Trang "Hồ sơ của tôi" (#/ho-so-cua-toi) cho Học sinh, Giáo viên, Quản trị viên — public/js/profile.js
// - Chỉnh sửa ảnh đại diện (cắt tròn, xoay, phóng to, chọn sẵn, xóa), họ tên, ngày sinh, giới tính, trường, email, SĐT, giới thiệu ngắn, ngôn ngữ, sáng/tối, đổi mật khẩu.
// - Lưu xong cập nhật ngay ảnh & tên ở thanh bên, không cần tải lại trang.
import { $, $$, api, html, put, st, modal, toast, head, opts, ic } from './core.js';
import { avatarHtml, openAvatarDialog } from './avatar.js';

export async function myProfilePage(m) {
  let p = await api('myProfile');
  const isTc = p.role === 'teacher' || p.role === 'admin';
  const ROLE_LBL = { student: 'Học sinh', teacher: 'Giáo viên', admin: 'Quản trị viên' };

  const draw = () => {
    put(m, html`
      ${head('Hồ sơ của tôi', `${ROLE_LBL[p.role] || p.role} · @${p.username}`)}
      ${p.parent_privacy_notice ? html`<div class="note mb"><b>Quyền riêng tư:</b> ${p.parent_privacy_notice} Bạn cùng lớp chỉ thấy họ tên, ảnh đại diện và giới thiệu ngắn.</div>` : ''}

      <div class="cols">
        <div class="card">
          <div class="row sp wrap mb" style="gap:12px;align-items:center">
            <div class="row" style="gap:14px;align-items:center">
              ${avatarHtml(p.avatar, 72)}
              <div>
                <h2 style="margin:0" lang="vi">${p.name}</h2>
                <div class="mut sm mono">@${p.username} · ${ROLE_LBL[p.role] || p.role}</div>
                ${p.classes?.length ? html`<div class="mut sm">Lớp: ${p.classes.map(c => c.name).join(', ')}</div>` : ''}
              </div>
            </div>
            <button type="button" class="btn pri" data-a="editAvatar">Đổi ảnh đại diện</button>
          </div>

          <form id="profForm" novalidate>
            <div class="fg">
              <label class="f"><span>Họ và tên *</span><input name="name" value="${p.name}" maxlength="80" required><small class="err" id="err_name"></small></label>
              <label class="f"><span>Ngày sinh</span><input type="date" name="dob" value="${p.dob || ''}"><small class="err" id="err_dob"></small></label>
            </div>
            <div class="fg">
              <label class="f"><span>Giới tính</span><select name="gender">${opts([['', '—'], ['Nam', 'Nam'], ['Nữ', 'Nữ'], ['Khác', 'Khác']], p.gender || '')}</select></label>
              <label class="f"><span>Trường học</span><input name="school" value="${p.school || ''}" maxlength="120" placeholder="VD: Trường THPT ..."></label>
            </div>
            <div class="fg">
              <label class="f"><span>Email</span><input type="email" name="email" value="${p.email || ''}" maxlength="120" placeholder="ten@email.com"><small class="err" id="err_email"></small></label>
              <label class="f"><span>Số điện thoại</span><input type="tel" name="phone" value="${p.phone || ''}" maxlength="20" placeholder="09xxxxxxxx"><small class="err" id="err_phone"></small></label>
            </div>
            ${isTc ? html`
              <div class="fg">
                <label class="f"><span>Môn dạy</span><input name="teach_subject" value="${p.teach_subject || ''}" maxlength="80" placeholder="VD: Tin học"></label>
                <label class="f"><span>Tổ chuyên môn</span><input name="teach_dept" value="${p.teach_dept || ''}" maxlength="80" placeholder="VD: Tổ Toán - Tin"></label>
              </div>
            ` : ''}
            <label class="f"><span>Giới thiệu ngắn (hiển thị với bạn cùng lớp)</span><textarea name="bio" rows="2" maxlength="300" placeholder="Một câu ngắn về sở thích hoặc mục tiêu học tập...">${p.bio || ''}</textarea></label>
            <div class="fg">
              <label class="f"><span>Ngôn ngữ</span><select name="lang">${opts([['vi', 'Tiếng Việt'], ['en', 'English']], p.lang || 'vi')}</select></label>
              <label class="f"><span>Giao diện</span><select name="dark">${opts([['0', 'Sáng'], ['1', 'Tối']], p.dark ? '1' : '0')}</select></label>
            </div>
            <div class="row mt" style="gap:8px">
              <button type="submit" class="btn pri" id="profSaveBtn">Lưu thay đổi</button>
              <span class="mut sm">Tên đăng nhập, vai trò, lớp và điểm không tự chỉnh ở đây.</span>
            </div>
          </form>
        </div>

        <aside>
          <div class="card">
            <h2 style="margin-top:0">Đổi mật khẩu</h2>
            <p class="mut sm">Nhập mật khẩu hiện tại để xác nhận đổi sang mật khẩu mới.</p>
            <form id="pwForm" novalidate>
              <label class="f"><span>Mật khẩu cũ *</span><input type="password" name="old" autocomplete="current-password" required></label>
              <label class="f"><span>Mật khẩu mới * (tối thiểu 8 ký tự)</span><input type="password" name="pass" autocomplete="new-password" minlength="8" required></label>
              <label class="f"><span>Nhập lại mật khẩu mới *</span><input type="password" name="pass2" autocomplete="new-password" minlength="8" required></label>
              <button type="submit" class="btn mt">Cập nhật mật khẩu</button>
            </form>
          </div>
        </aside>
      </div>
    `);

    const pf = $('#profForm', m);
    if (pf) pf.onsubmit = async e => {
      e.preventDefault();
      $$('.err', pf).forEach(el => { el.textContent = ''; });
      const fd = new FormData(pf);
      const name = String(fd.get('name') || '').trim();
      const email = String(fd.get('email') || '').trim();
      const phone = String(fd.get('phone') || '').trim();
      let bad = false;
      if (name.length < 2) { $('#err_name', pf).textContent = 'Nhập họ và tên từ 2 ký tự trở lên.'; bad = true; }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('#err_email', pf).textContent = 'Email không đúng định dạng.'; bad = true; }
      if (phone && !/^[0-9+\s().-]{8,20}$/.test(phone)) { $('#err_phone', pf).textContent = 'Số điện thoại không hợp lệ (8–15 chữ số).'; bad = true; }
      if (bad) return;
      try {
        p = await api('updateMyProfile', {
          name,
          dob: String(fd.get('dob') || ''),
          gender: String(fd.get('gender') || ''),
          school: String(fd.get('school') || ''),
          email,
          phone,
          bio: String(fd.get('bio') || ''),
          lang: String(fd.get('lang') || 'vi'),
          dark: fd.get('dark') === '1',
          ...(isTc ? { teach_subject: String(fd.get('teach_subject') || ''), teach_dept: String(fd.get('teach_dept') || '') } : {}),
        });
        if (st.me) {
          st.me.name = p.name;
          st.me.avatar = p.avatar;
          st.me.lang = p.lang;
          if (st.me.prefs) st.me.prefs.dark = p.dark;
          document.documentElement.dataset.dark = p.dark ? '1' : '0';
          const meNameEl = document.querySelector('.side .me .me-lbl b');
          if (meNameEl) meNameEl.textContent = p.name;
        }
        toast('Đã lưu hồ sơ cá nhân.');
        draw();
      } catch (err) { toast(err.message || 'Không lưu được hồ sơ.', true); }
    };

    const pwf = $('#pwForm', m);
    if (pwf) pwf.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(pwf);
      const old = String(fd.get('old') || ''), pass = String(fd.get('pass') || ''), pass2 = String(fd.get('pass2') || '');
      if (pass.length < 8) { toast('Mật khẩu mới cần ít nhất 8 ký tự.', true); return; }
      if (pass !== pass2) { toast('Hai lần nhập mật khẩu mới chưa khớp.', true); return; }
      try {
        await api('changePassword', { old, pass, pass2 });
        pwf.reset();
        toast('Đã đổi mật khẩu thành công.');
      } catch (err) { toast(err.message || 'Đổi mật khẩu thất bại.', true); }
    };
  };

  draw();
  return {
    editAvatar: async () => {
      await openAvatarDialog();
      p = await api('myProfile');
      if (st.me) st.me.avatar = p.avatar;
      const avHost = document.querySelector('.side .me .av');
      if (avHost) {
        const tmp = document.createElement('div');
        put(tmp, avatarHtml(p.avatar, 36));
        if (tmp.firstElementChild) avHost.replaceWith(tmp.firstElementChild);
      }
      draw();
    },
  };
}
