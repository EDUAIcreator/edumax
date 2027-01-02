// Khung "Gửi nhóm Zalo" (Mục A, B, C, D8):
// - Dùng chung cho Kỳ thi & bài tập, Bài tự luận, Lớp học, Lịch thi.
// - Tái sử dụng qrSvg từ ./qr.js (không trùng nút chép link hay QR).
// - Định dạng tin nhắn chuẩn mục A (giữ đúng xuống dòng, chỉ dùng chữ thường và dấu "•", không ** hay #).
// - 6 mẫu sẵn + giáo viên tự sửa mẫu, chèn biến bằng nút bấm, kiểm tra lỗi {}, "Về mẫu gốc".
// - Nhiều lớp: chọn "Mỗi lớp một tin" (mặc định) hoặc "Một tin chung", dấu "Đã chép" cho từng lớp.
// - KHÔNG ghi "Đã gửi" (vì web không biết tin đã vào nhóm Zalo hay chưa).
import { $, api, html, put, raw, modal, toast, tag, save } from './core.js';
import { qrSvg } from './qr.js';

const VAR_BUTTONS = ['{lớp}', '{loại}', '{tên bài}', '{hạn nộp}', '{link}', '{chưa nộp}', '{lịch thi}'];

function buildMessage(tplBody, info, item) {
  let text = String(tplBody || '');
  const map = {
    '{lớp}': item.class_bracket || '(CÁC LỚP)',
    '{loại}': info.loai || '(bài tập mới)',
    '{tên bài}': info.title || '',
    '{hạn nộp}': item.deadline_text || 'Không giới hạn',
    '{link}': item.url || '',
    '{mở bài}': item.open_text || '',
    '{thời gian làm}': info.duration_min ? `${info.duration_min} phút` : '',
    '{chưa nộp}': item.unsubmitted_text || 'các bạn chưa nộp',
    '{lịch thi}': item.sched_text || 'Xem chi tiết trong Lịch thi',
  };
  for (const [k, v] of Object.entries(map)) text = text.replaceAll(k, v);

  // A3 & A4: Nếu chưa đến giờ mở hoặc có thời gian làm bài -> chèn thêm dòng ngay trước "• Link:"
  const extraLines = [];
  if (item.open_text && !text.includes('Mở bài:')) extraLines.push(`• Mở bài: ${item.open_text}`);
  if (info.duration_min > 0 && !text.includes('Thời gian làm:') && tplBody.includes('{hạn nộp}')) {
    extraLines.push(`• Thời gian làm: ${info.duration_min} phút`);
  }
  if (extraLines.length) {
    if (text.includes('• Link:')) text = text.replace('• Link:', `${extraLines.join('\n')}\n• Link:`);
    else text += `\n${extraLines.join('\n')}`;
  }
  return text;
}

async function copyTextSafe(text, textareaEl) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Đã chép, mở Zalo và dán vào nhóm.');
    return true;
  } catch {
    if (textareaEl) {
      textareaEl.focus();
      textareaEl.select();
      try {
        if (document.execCommand('copy')) {
          toast('Đã chép, mở Zalo và dán vào nhóm.');
          return true;
        }
      } catch { }
    }
    toast('Trình duyệt chặn chép tự động — đã bôi đen sẵn, bạn bấm Ctrl+C để chép nhé.', true);
    return false;
  }
}

function downloadQrPng(url, filename) {
  const svgStr = qrSvg(url, 512);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const imgUrl = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 512;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 512);
    ctx.drawImage(img, 0, 0, 512, 512);
    URL.revokeObjectURL(imgUrl);
    cv.toBlob(png => {
      if (png) save(`${filename}.png`, png, 'image/png');
      else save(`${filename}.svg`, svgStr, 'image/svg+xml');
    }, 'image/png');
  };
  img.onerror = () => {
    URL.revokeObjectURL(imgUrl);
    save(`${filename}.svg`, svgStr, 'image/svg+xml');
  };
  img.src = imgUrl;
}

/** Mở hộp thoại Gửi nhóm Zalo cho bài giao / tự luận / lớp học / lịch thi. */
export async function openZaloShareModal({ kind = 'contest', target_id, defaultTpl = 'assign', heading = '' }) {
  let info;
  try {
    info = await api('zaloShareInfo', { kind, target_id });
  } catch (e) {
    toast(e.message || 'Không tạo được tin gửi nhóm Zalo.', true);
    return;
  }

  let tplKey = defaultTpl;
  if (kind === 'exam_term' && defaultTpl === 'assign') tplKey = 'exam_sched';
  if (kind === 'class' && defaultTpl === 'assign') tplKey = 'general';

  let mode = info.per_class.length > 1 ? 'per_class' : 'shared';
  let editingTpl = false;
  const copiedSet = new Set();

  const dlg = modal({
    title: heading || 'Gửi nhóm Zalo',
    wide: true,
    cancel: 'Đóng',
    foot: false,
    body: html`<div id="zaloHost"></div>`,
  });
  const host = $('#zaloHost', dlg);

  const curTpl = () => info.templates.find(x => x.key === tplKey) || info.templates[0];

  const draw = () => {
    const tpl = curTpl();
    const items = (mode === 'per_class' && info.per_class.length > 1) ? info.per_class : [info.shared];

    put(host, html`
      <div class="row sp wrap mb" style="gap:8px">
        <div class="row wrap" style="gap:6px">
          ${info.templates.map(tp => html`<button type="button" class="btn min ${tp.key === tplKey ? 'pri' : ''}" data-ztpl="${tp.key}">${tp.name}</button>`)}
        </div>
        <button type="button" class="btn min" id="zEditTplBtn">${editingTpl ? 'Xong sửa mẫu' : 'Sửa mẫu này'}</button>
      </div>

      ${editingTpl ? html`
        <div class="card mb" style="padding:12px 14px;background:var(--soft)">
          <div class="row wrap mb" style="gap:6px">
            <span class="sm mut">Chèn nhanh ô tự điền:</span>
            ${VAR_BUTTONS.map(v => html`<button type="button" class="btn min" data-zvar="${v}">${v}</button>`)}
          </div>
          <textarea id="zTplArea" rows="6" style="font-family:inherit;line-height:1.5">${tpl.body}</textarea>
          <div class="row sp wrap mt" style="gap:8px">
            <button type="button" class="btn min" id="zTplReset">Về mẫu gốc</button>
            <button type="button" class="btn min pri" id="zTplSave">Lưu mẫu riêng</button>
          </div>
        </div>
      ` : ''}

      ${info.per_class.length > 1 ? html`
        <div class="row mb" style="gap:8px">
          <button type="button" class="btn min ${mode === 'per_class' ? 'pri' : ''}" data-zmode="per_class">Mỗi lớp một tin (${info.per_class.length} lớp)</button>
          <button type="button" class="btn min ${mode === 'shared' ? 'pri' : ''}" data-zmode="shared">Một tin chung</button>
        </div>
      ` : ''}

      <div style="display:grid;gap:14px">
        ${items.map((it, idx) => {
          const msg = buildMessage(tpl.body, info, it);
          const isCopied = copiedSet.has(it.code);
          return html`
            <div class="card" style="padding:14px;margin:0">
              <div class="row sp wrap mb" style="gap:8px">
                <div>
                  <b>${it.class_name || info.title}</b>
                  <span class="mut sm" style="margin-left:6px">${it.url}</span>
                  ${isCopied ? html` ${tag('Đã chép', 'ok')}` : ''}
                  ${it.disabled ? html` ${tag('Link đang tắt', 'bad')}` : ''}
                </div>
                <button type="button" class="btn min" data-ztog="${it.code}" data-zdis="${it.disabled ? '0' : '1'}">${it.disabled ? 'Bật lại link' : 'Tắt link'}</button>
              </div>
              <textarea class="z-msg" id="zMsg${idx}" rows="7" style="line-height:1.5;font-size:14.5px;margin-bottom:10px">${msg}</textarea>
              <div class="row wrap" style="gap:8px">
                <button type="button" class="btn pri" data-zcopy="${idx}" data-zcode="${it.code}">Chép tin nhắn</button>
                ${typeof navigator.share === 'function' ? html`<button type="button" class="btn" data-zshare="${idx}">Chia sẻ (chọn Zalo)</button>` : ''}
                <button type="button" class="btn" data-zlink="${it.url}">Chỉ chép link</button>
                <button type="button" class="btn" data-zqr="${it.url}" data-zname="${it.code}">Tải mã QR</button>
              </div>
            </div>
          `;
        })}
      </div>

      <p class="mut sm mt" style="margin-bottom:0">Mẹo: Dán link <b>${info.shared.url}</b> vào nhóm Zalo sẽ tự hiện tên bài, lớp, hạn nộp và ảnh EduMax. Không chia sẻ link riêng của phụ huynh vào nhóm chung.</p>
    `);

    host.querySelectorAll('[data-ztpl]').forEach(b => b.addEventListener('click', () => { tplKey = b.dataset.ztpl; draw(); }));
    host.querySelectorAll('[data-zmode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.zmode; draw(); }));
    $('#zEditTplBtn', host)?.addEventListener('click', () => { editingTpl = !editingTpl; draw(); });

    host.querySelectorAll('[data-zvar]').forEach(b => b.addEventListener('click', () => {
      const ta = $('#zTplArea', host); if (!ta) return;
      const v = b.dataset.zvar, s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
      ta.value = ta.value.slice(0, s) + v + ta.value.slice(e);
      ta.focus(); ta.setSelectionRange(s + v.length, s + v.length);
    }));

    $('#zTplSave', host)?.addEventListener('click', async () => {
      const body = $('#zTplArea', host)?.value || '';
      try {
        const r = await api('zaloTemplateSave', { key: tplKey, body });
        info.templates = r.templates;
        editingTpl = false;
        toast('Đã lưu mẫu riêng của bạn.');
        draw();
      } catch (e) { toast(e.message, true); }
    });

    $('#zTplReset', host)?.addEventListener('click', async () => {
      try {
        const r = await api('zaloTemplateSave', { key: tplKey, reset: true });
        info.templates = r.templates;
        toast('Đã khôi phục về mẫu gốc.');
        draw();
      } catch (e) { toast(e.message, true); }
    });

    host.querySelectorAll('[data-zcopy]').forEach(b => b.addEventListener('click', async () => {
      const ta = $(`#zMsg${b.dataset.zcopy}`, host);
      const ok = await copyTextSafe(ta?.value || '', ta);
      if (ok) { copiedSet.add(b.dataset.zcode); draw(); }
    }));

    host.querySelectorAll('[data-zshare]').forEach(b => b.addEventListener('click', async () => {
      const ta = $(`#zMsg${b.dataset.zshare}`, host);
      try {
        await navigator.share({ title: info.title, text: ta?.value || '' });
      } catch (e) {
        if (e?.name !== 'AbortError') toast('Không mở được bảng chia sẻ, hãy dùng nút Chép tin nhắn.', true);
      }
    }));

    host.querySelectorAll('[data-zlink]').forEach(b => b.addEventListener('click', () => copyTextSafe(b.dataset.zlink, null)));

    host.querySelectorAll('[data-zqr]').forEach(b => b.addEventListener('click', () => {
      downloadQrPng(b.dataset.zqr, `EduMax-QR-${b.dataset.zname}`);
      toast('Đã tải mã QR.');
    }));

    host.querySelectorAll('[data-ztog]').forEach(b => b.addEventListener('click', async () => {
      const code = b.dataset.ztog, disabled = b.dataset.zdis === '1';
      try {
        await api('shortLinkToggle', { code, disabled });
        for (const it of [info.shared, ...info.per_class]) if (it.code === code) it.disabled = disabled;
        toast(disabled ? 'Đã tạm tắt đường dẫn ngắn.' : 'Đã bật lại đường dẫn ngắn.');
        draw();
      } catch (e) { toast(e.message, true); }
    }));
  };

  draw();
}
