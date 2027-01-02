// Phần 3A: Bảng quản lý "Link phụ huynh" cho Giáo viên / Quản trị — public/js/parent-links.js
// - Tạo link cho 1 em / nhiều em / cả lớp (tối đa 3 link/em).
// - Chép 2 tin nhắn Zalo tách riêng (Link + Mã 6 số), tải QR, in phiếu A4 (8 phiếu/trang có đường cắt).
// - Thu hồi, Cấp lại, Gia hạn, "Xem như phụ huynh" & Hộp thư tin nhắn phụ huynh.
import { $, api, html, put, modal, toast, confirm, copy, esc, dt } from './core.js';
import { qrSvg } from './qr.js';

const originUrl = path => `${location.origin}${path}`;
const fmtDate = ms => ms ? new Date(Number(ms)).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';

export function printParentSlipsA4(items) {
  const w = window.open('', '_blank');
  if (!w) { toast('Trình duyệt đang chặn cửa sổ bật lên — hãy cho phép để in phiếu.', true); return; }
  const pages = [];
  for (let i = 0; i < items.length; i += 8) {
    const chunk = items.slice(i, i + 8);
    pages.push(`<section class="pg"><div class="grid">${chunk.map(it => {
      const fullUrl = originUrl(it.path);
      return `<div class="slip">
        <div class="sh"><b>EDUMAX · PHIẾU THEO DÕI PHỤ HUYNH</b></div>
        <div class="sm">Học sinh: <b>${esc(it.student_name)}</b>${it.class_name ? ` · Lớp ${esc(it.class_name)}` : ''}</div>
        <div class="sm">Dành cho: ${esc(it.label)} · Hạn: ${fmtDate(it.expires_at)}</div>
        <div class="row">
          <div class="qr">${qrSvg(fullUrl, 84)}</div>
          <div class="info">
            <div class="sm">Quét mã QR hoặc mở link:</div>
            <div class="url">${esc(fullUrl)}</div>
            <div class="pin">Mã xác nhận 6 số: <b>${esc(it.pin)}</b></div>
            <div class="hint">Giữ bí mật mã này. Không chia sẻ ra ngoài gia đình.</div>
          </div>
        </div>
      </div>`;
    }).join('')}</div></section>`);
  }
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu Link phụ huynh (8 phiếu/trang A4)</title><style>
    @page{size:A4 portrait;margin:8mm}*{box-sizing:border-box}body{margin:0;font:12px/1.35 Arial,sans-serif;color:#111}
    .pg{page-break-after:always}.pg:last-child{page-break-after:auto}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
    .slip{border:1.2px dashed #555;border-radius:6px;padding:7px 9px;height:66mm;display:flex;flex-direction:column;justify-content:space-between}
    .sh{font-size:11px;color:#1d4e89;border-bottom:1px solid #cbd5e1;padding-bottom:3px;margin-bottom:3px}
    .sm{font-size:11px}.row{display:flex;gap:8px;align-items:center;margin-top:4px}.qr{flex:none}.info{min-width:0;flex:1}
    .url{font:10px ui-monospace,Consolas,monospace;word-break:break-all;margin:2px 0}.pin{font-size:12px;margin:3px 0}.hint{font-size:9.5px;color:#555}
  </style></head><body>${pages.join('')}<script>window.addEventListener('load',()=>window.print());</script></body></html>`);
  w.document.close();
}

function showCreatedLinksModal(created) {
  modal({
    title: `Đã tạo ${created.length} link phụ huynh (chỉ hiện mã 6 số một lần)`,
    wide: true,
    cancel: 'Đóng',
    ok: null,
    body: html`
      <div class="note warn mb"><b>Lưu ý bảo mật:</b> Mã link và mã 6 số chỉ hiển thị một lần tại đây. Khi gửi qua Zalo, hãy gửi <b>Link</b> và <b>Mã 6 số</b> ở 2 tin nhắn riêng biệt.</div>
      <div class="row wrap mb" style="gap:8px">
        <button type="button" class="btn pri" id="plPrintAll">🖨 In phiếu A4 (8 phiếu/trang có đường cắt)</button>
      </div>
      <div class="tw"><table>
        <thead><tr><th>Học sinh</th><th>Nhãn</th><th>Link & Mã 6 số</th><th>Gửi Zalo (2 tin riêng)</th></tr></thead>
        <tbody>
          ${created.map((it, idx) => html`<tr>
            <td><b>${it.student_name}</b><div class="mut sm">${it.class_name || ''}</div></td>
            <td>${it.label}</td>
            <td class="mono sm"><div>${originUrl(it.path)}</div><div>Mã 6 số: <b>${it.pin}</b></div></td>
            <td><div class="row wrap" style="gap:4px">
              <button type="button" class="btn min" data-cp1="${idx}">Chép tin 1 (Link)</button>
              <button type="button" class="btn min" data-cp2="${idx}">Chép tin 2 (Mã 6 số)</button>
            </div></td>
          </tr>`)}
        </tbody>
      </table></div>`,
  });
  setTimeout(() => {
    document.getElementById('plPrintAll')?.addEventListener('click', () => printParentSlipsA4(created));
    document.querySelectorAll('[data-cp1]').forEach(b => b.addEventListener('click', () => {
      const it = created[+b.dataset.cp1];
      copy(`Kính gửi phụ huynh em ${it.student_name}, thầy/cô gửi đường dẫn theo dõi tình hình học tập của con trên EduMax:\n${originUrl(it.path)}\n(Mã xác nhận 6 số sẽ gửi ở tin nhắn tiếp theo.)`, 'Đã chép tin nhắn 1 (Link).');
    }));
    document.querySelectorAll('[data-cp2]').forEach(b => b.addEventListener('click', () => {
      const it = created[+b.dataset.cp2];
      copy(`Mã xác nhận 6 số để mở trang theo dõi của em ${it.student_name}: ${it.pin}\n(Vui lòng giữ riêng trong gia đình.)`, 'Đã chép tin nhắn 2 (Mã 6 số).');
    }));
  }, 30);
}

export async function openParentLinksModal(classId, className = '') {
  let data = await api('parentLinksList', { class_id: classId });
  const dlg = modal({
    title: `Link phụ huynh${className ? ' — Lớp ' + className : ''}`,
    wide: true,
    cancel: 'Đóng',
    ok: null,
    body: html`<div id="plHost">Đang tải...</div>`,
  });

  const draw = () => {
    const host = $('#plHost', dlg);
    if (!host) return;
    put(host, html`
      <div class="row sp wrap mb" style="gap:8px">
        <div class="row wrap" style="gap:6px">
          <input id="plLabel" value="Phụ huynh" placeholder="Nhãn (Mẹ / Bố / Giám hộ)" style="width:170px">
          <button type="button" class="btn pri min" id="plCreateAll">Cấp link cho cả lớp (${data.students.length} em)</button>
        </div>
        <button type="button" class="btn min" id="plInboxBtn">Hộp thư phụ huynh</button>
      </div>
      <div class="tw" style="max-height:420px;overflow:auto">
        <table>
          <thead><tr><th>Học sinh</th><th>Link đang hoạt động (tối đa 3)</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${data.students.map(s => html`<tr>
              <td><b>${s.name}</b><div class="mut sm mono">${s.username}</div></td>
              <td>
                ${s.links.filter(l => l.active).length ? s.links.filter(l => l.active).map(l => html`
                  <div class="row wrap" style="gap:6px;margin-bottom:4px;align-items:center">
                    <span class="tag ok">${l.label}</span>
                    <span class="mut sm">${l.last_seen_at ? 'Xem: ' + dt(l.last_seen_at) : 'Chưa mở'} · ${l.device_count} thiết bị · Hạn ${fmtDate(l.expires_at)}</span>
                    <button type="button" class="btn min" data-pl-act="extend" data-lid="${l.id}">Gia hạn</button>
                    <button type="button" class="btn min" data-pl-act="reissue" data-lid="${l.id}">Cấp lại</button>
                    <button type="button" class="btn min dan" data-pl-act="revoke" data-lid="${l.id}">Thu hồi</button>
                  </div>
                `) : html`<span class="mut sm">Chưa có link</span>`}
              </td>
              <td>
                <div class="row wrap" style="gap:4px">
                  <button type="button" class="btn min pri" data-pl-add="${s.id}">+ Cấp link</button>
                  <button type="button" class="btn min" data-pl-prev="${s.id}">Xem như PH</button>
                </div>
              </td>
            </tr>`)}
          </tbody>
        </table>
      </div>
    `);

    $('#plCreateAll', host)?.addEventListener('click', () => {
      const label = ($('#plLabel', host)?.value || 'Phụ huynh').trim();
      confirm('Cấp link cho cả lớp?', `Tạo link phụ huynh (${label}) cho các em chưa đủ 3 link trong lớp?`, 'Tạo link', async () => {
        const r = await api('parentLinkCreate', { student_ids: data.students.map(s => s.id), label });
        data = await api('parentLinksList', { class_id: classId });
        draw();
        showCreatedLinksModal(r.created);
      });
    });

    host.querySelectorAll('[data-pl-add]').forEach(b => b.addEventListener('click', async () => {
      const label = ($('#plLabel', host)?.value || 'Phụ huynh').trim();
      try {
        const r = await api('parentLinkCreate', { student_id: b.dataset.plAdd, label });
        data = await api('parentLinksList', { class_id: classId });
        draw();
        showCreatedLinksModal(r.created);
      } catch (e) { toast(e.message, true); }
    }));

    host.querySelectorAll('[data-pl-act]').forEach(b => b.addEventListener('click', async () => {
      const act = b.dataset.plAct, lid = b.dataset.lid;
      try {
        const r = await api('parentLinkAction', { link_id: lid, action: act });
        data = await api('parentLinksList', { class_id: classId });
        draw();
        if (act === 'reissue' && r.created) showCreatedLinksModal([r.created]);
        else toast(act === 'revoke' ? 'Đã thu hồi link — mọi thiết bị mất quyền ngay.' : 'Đã gia hạn link.');
      } catch (e) { toast(e.message, true); }
    }));

    host.querySelectorAll('[data-pl-prev]').forEach(b => b.addEventListener('click', async () => {
      try {
        const pv = await api('parentPreviewAsTeacher', { student_id: b.dataset.plPrev });
        modal({
          title: `Xem như phụ huynh — ${pv.student.name}`,
          wide: true,
          cancel: 'Đóng',
          ok: null,
          body: html`
            <div class="note mb"><b>${pv.summary_sentence}</b></div>
            <p class="sm"><b>Việc cần làm:</b> ${pv.todo.length} bài · <b>Kết quả đã công bố:</b> ${pv.results.length} bài · <b>Lịch thi:</b> ${pv.exams.length} buổi (đã ẩn mã đề).</p>
            <p class="sm"><b>Điểm mạnh:</b> ${pv.strengths}</p>
            <p class="sm"><b>Phần cần ôn:</b> ${pv.to_improve}</p>`,
        });
      } catch (e) { toast(e.message, true); }
    }));

    $('#plInboxBtn', host)?.addEventListener('click', async () => {
      const ib = await api('parentTeacherMessages');
      modal({
        title: 'Hộp thư tin nhắn phụ huynh',
        wide: true,
        cancel: 'Đóng',
        ok: null,
        body: html`
          <p class="mut sm">Giờ làm việc hiện tại: <b>${ib.prefs.work_hours}</b> · Trạng thái: <b>${ib.prefs.muted ? 'Đang tắt nhận tin' : 'Đang mở'}</b></p>
          ${ib.messages.length ? html`<ul class="list">${ib.messages.map(m => html`<li>
            <div><b>${m.student_name}</b> (${m.parent_label}) · <span class="tag">${m.kind}</span> · <span class="mut sm">${dt(m.created_at)}</span></div>
            <p class="sm">${m.body}</p>
            ${m.reply ? html`<p class="sm mut"><b>Đã trả lời:</b> ${m.reply}</p>` : ''}
          </li>`)}</ul>` : html`<p class="mut">Chưa có tin nhắn nào từ phụ huynh.</p>`}`,
      });
    });
  };

  draw();
}
