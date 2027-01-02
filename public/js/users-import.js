// Phần C: Nhập Excel 8 cột ngay tại trang Người dùng (4 bước: Tải mẫu -> Chọn file -> Kiểm tra 3 nhóm -> Hoàn tất)
import { $, api, html, put, modal, toast, opts, save } from './core.js';
import { xlsxBytes } from './xlsx.mjs';
import { slipsHtml } from './slips.mjs';

const TEMPLATE_HEADER = ['Họ tên', 'Ngày sinh', 'Giới tính', 'Lớp', 'Trường học', 'Email / tên đăng nhập', 'SĐT hoặc Email phụ huynh', 'Mật khẩu tạm'];
const TEMPLATE_WIDTHS = [28, 14, 10, 14, 26, 22, 22, 16];

function downloadTemplate() {
  const buf = xlsxBytes({
    name: 'Mau_8_cot',
    header: TEMPLATE_HEADER,
    widths: TEMPLATE_WIDTHS,
    centerCols: [1, 2],
    monoCols: [5, 7],
    rows: [
      ['Nguyễn Văn An', '15/05/2011', 'Nam', '10A1', 'THPT Mẫu', '', '', ''],
      ['Trần Thị Bình', '20/08/2011', 'Nữ', '10A1', 'THPT Mẫu', '', '', ''],
    ],
  });
  save('Mau_nhap_tai_khoan_8_cot.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

function parsePasted(text) {
  return String(text || '').replace(/^\ufeff/, '').split(/\r?\n/)
    .map(l => l.trim()).filter(Boolean)
    .map(l => l.split(l.includes('\t') ? '\t' : l.includes(';') ? ';' : ',').map(x => x.trim().replace(/^"|"$/g, '')))
    .filter(r => r.some(Boolean) && !/^họ tên|ho ten|username/i.test(r[0]));
}

export function openUsersImportModal(classes = [], onDone) {
  let step = 1;
  let rows = [];
  let preview = null;
  let result = null;
  let defaultCls = classes[0]?.id || '';

  const dlg = modal({
    title: 'Nhập tài khoản từ Excel (8 cột)',
    wide: true,
    cancel: 'Đóng',
    ok: null,
    body: html`<div id="uiHost"></div>`,
  });

  const draw = () => {
    const host = $('#uiHost', dlg);
    if (!host) return;
    const stepsBar = html`<div class="row wrap mb" style="gap:6px">
      ${[[1, '1. Tải mẫu'], [2, '2. Nhập dữ liệu'], [3, '3. Kiểm tra'], [4, '4. Hoàn tất']].map(([n, l]) =>
        html`<span class="tag ${step === n ? 'p' : step > n ? 'ok' : ''}">${l}</span>`
      )}
    </div>`;

    if (step === 1) {
      put(host, html`
        ${stepsBar}
        <p>Sử dụng đúng mẫu 8 cột: <b>Họ tên, Ngày sinh, Giới tính, Lớp, Trường học, Email / tên đăng nhập, SĐT hoặc Email phụ huynh, Mật khẩu tạm</b>.</p>
        <p class="mut sm">Để trống cột Tên đăng nhập hoặc Mật khẩu tạm thì hệ thống sẽ tự tạo tự động. Không tự ghi đè tài khoản cũ.</p>
        <div class="row wrap mt" style="gap:8px">
          <button type="button" class="btn" id="uiDlTpl">Tải file Excel mẫu 8 cột</button>
          <button type="button" class="btn pri" id="uiStep2">Tiếp tục: Chọn file / Dán dữ liệu →</button>
        </div>
      `);
      $('#uiDlTpl', host)?.addEventListener('click', downloadTemplate);
      $('#uiStep2', host)?.addEventListener('click', () => { step = 2; draw(); });
      return;
    }

    if (step === 2) {
      put(host, html`
        ${stepsBar}
        <label class="f"><span>Lớp mặc định (nếu cột Lớp để trống)</span>
          <select id="uiDefCls">${opts([['', 'Không gán lớp mặc định'], ...classes.map(c => [c.id, c.name])], defaultCls)}</select>
        </label>
        <label class="f"><span>Chọn file CSV / TXT (hoặc dán bảng từ Excel bên dưới)</span>
          <input type="file" id="uiFile" accept=".csv,.txt,.tsv">
        </label>
        <label class="f"><span>Dán trực tiếp từ Excel (8 cột, phân tách bằng Tab hoặc dấu phẩy)</span>
          <textarea id="uiPaste" rows="7" placeholder="Nguyễn Văn An	15/05/2011	Nam	10A1	THPT Mẫu"></textarea>
        </label>
        <div class="row sp mt">
          <button type="button" class="btn" id="uiBack1">← Quay lại</button>
          <button type="button" class="btn pri" id="uiCheck">Kiểm tra dữ liệu →</button>
        </div>
      `);
      $('#uiBack1', host)?.addEventListener('click', () => { step = 1; draw(); });
      $('#uiFile', host)?.addEventListener('change', async e => {
        const f = e.target.files?.[0];
        if (!f) return;
        const txt = await f.text();
        const ta = $('#uiPaste', host);
        if (ta) ta.value = txt;
      });
      $('#uiCheck', host)?.addEventListener('click', async () => {
        defaultCls = $('#uiDefCls', host)?.value || '';
        rows = parsePasted($('#uiPaste', host)?.value || '');
        if (!rows.length) { toast('Chưa có dòng dữ liệu nào để kiểm tra.', true); return; }
        try {
          preview = await api('usersImportPreview', { rows });
          step = 3;
          draw();
        } catch (e) { toast(e.message, true); }
      });
      return;
    }

    if (step === 3 && preview) {
      const c = preview.counts;
      put(host, html`
        ${stepsBar}
        <div class="row wrap mb" style="gap:8px">
          <span class="tag ok">Hợp lệ: ${c.valid}</span>
          <span class="tag bad">Cần sửa: ${c.fix}</span>
          <span class="tag warn">Có thể trùng (bỏ qua, không ghi đè): ${c.duplicate}</span>
        </div>
        <div class="tw" style="max-height:320px;overflow:auto">
          <table>
            <thead><tr><th>#</th><th>Trạng thái</th><th>Họ tên</th><th>Ngày sinh</th><th>Lớp</th><th>Tên đăng nhập</th><th>Ghi chú</th></tr></thead>
            <tbody>
              ${preview.items.map((it, idx) => html`<tr>
                <td>${it.row_no}</td>
                <td>${it.bucket === 'valid' ? html`<span class="tag ok">Hợp lệ</span>` : it.bucket === 'fix' ? html`<span class="tag bad">Cần sửa</span>` : html`<span class="tag warn">Trùng</span>`}</td>
                <td><input data-er="${idx}" data-ec="0" value="${it.name}" style="min-width:140px"></td>
                <td><input data-er="${idx}" data-ec="1" value="${it.dob}" style="width:110px"></td>
                <td><input data-er="${idx}" data-ec="3" value="${it.class_name}" style="width:90px"></td>
                <td><input data-er="${idx}" data-ec="5" value="${it.username}" class="mono" style="width:120px"></td>
                <td class="sm mut">${it.errs?.length ? it.errs.join('; ') : (it.dup_reason || 'Sẵn sàng')}</td>
              </tr>`)}
            </tbody>
          </table>
        </div>
        <div class="row sp mt">
          <div class="row" style="gap:6px">
            <button type="button" class="btn" id="uiBack2">← Sửa danh sách</button>
            <button type="button" class="btn" id="uiRecheck">Kiểm tra lại sau khi sửa</button>
          </div>
          <button type="button" class="btn pri" id="uiCommit" ${c.valid ? '' : 'disabled'}>Tạo ${c.valid} tài khoản hợp lệ</button>
        </div>
      `);
      host.querySelectorAll('[data-er]').forEach(inp => inp.addEventListener('change', () => {
        const ri = +inp.dataset.er, ci = +inp.dataset.ec;
        if (!rows[ri]) rows[ri] = [];
        rows[ri][ci] = inp.value.trim();
      }));
      $('#uiBack2', host)?.addEventListener('click', () => { step = 2; draw(); });
      $('#uiRecheck', host)?.addEventListener('click', async () => {
        preview = await api('usersImportPreview', { rows });
        draw();
      });
      $('#uiCommit', host)?.addEventListener('click', async () => {
        try {
          result = await api('usersImportCommit', { rows, default_class_id: defaultCls || undefined });
          step = 4;
          draw();
          onDone?.();
        } catch (e) { toast(e.message, true); }
      });
      return;
    }

    if (step === 4 && result) {
      put(host, html`
        ${stepsBar}
        <div class="note ok mb"><b>Hoàn tất:</b> Đã tạo <b>${result.created}</b> tài khoản mới${result.skipped ? ` (bỏ qua ${result.skipped} dòng lỗi/trùng, không ghi đè tài khoản cũ)` : ''}.</div>
        <div class="row wrap mb" style="gap:8px">
          <button type="button" class="btn pri" id="uiExpXlsx">Xuất danh sách Excel (8 cột)</button>
          <button type="button" class="btn" id="uiPrintSlips">In phiếu tài khoản</button>
        </div>
        <div class="tw" style="max-height:240px;overflow:auto">
          <table><thead><tr><th>Họ tên</th><th>Lớp</th><th>Tên đăng nhập</th><th>Mật khẩu tạm</th></tr></thead><tbody>
            ${result.slips.map(s => html`<tr><td><b>${s.name}</b></td><td>${s.class_name || '—'}</td><td class="mono">${s.username}</td><td class="mono">${s.pass}</td></tr>`)}
          </tbody></table>
        </div>
      `);
      $('#uiExpXlsx', host)?.addEventListener('click', () => {
        const buf = xlsxBytes({
          name: 'Tai_khoan_moi',
          header: TEMPLATE_HEADER,
          widths: TEMPLATE_WIDTHS,
          centerCols: [1, 2],
          monoCols: [5, 7],
          rows: result.slips.map(s => [s.name, s.dob || '', s.gender || '', s.class_name || '', s.school || '', s.username, s.parent || '', s.pass]),
        });
        save('Danh_sach_tai_khoan_moi.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      });
      $('#uiPrintSlips', host)?.addEventListener('click', () => {
        const w = window.open('', '_blank');
        if (w) { w.document.write(slipsHtml(result.slips, '')); w.document.close(); }
      });
    }
  };

  draw();
}
