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


/* ---------- Bổ sung: Khung "Gửi lịch thi vào Zalo" (Thi > Lịch thi & từng buổi thi) ---------- */
const EXAM_COPY_KEY = 'edumax-zalo-exam-copied-v1';
function loadCopiedExamSessions() {
  try { return JSON.parse(localStorage.getItem(EXAM_COPY_KEY) || '{}'); } catch { return {}; }
}
function markExamSessionCopied(sessionId, timeFull) {
  try {
    const m = loadCopiedExamSessions();
    m[sessionId] = { at: Date.now(), time: timeFull };
    localStorage.setItem(EXAM_COPY_KEY, JSON.stringify(m));
  } catch { }
}
export function wasExamSessionCopied(sessionId) {
  const m = loadCopiedExamSessions();
  return m[sessionId] || null;
}

function buildExamZaloMessage(tplBody, it, oldTimeStr = '') {
  let s = String(tplBody || '');
  const map = {
    '{lớp}': it.class_bracket,
    '{môn}': it.subject_name,
    '{giờ thi}': it.time_full,
    '{giờ mới}': it.time_full,
    '{giờ cũ}': oldTimeStr || '(ghi giờ cũ tại đây)',
    '{giờ có mặt}': it.arrive_time,
    '{thời lượng}': `${it.duration_min} phút`,
    '{phòng}': it.room_name,
    '{link}': it.url,
  };
  for (const [k, v] of Object.entries(map)) s = s.replaceAll(k, v);
  return s;
}

export async function openZaloExamModal({ term_id, session_id = '', defaultTpl = 'exam_new', oldTime = '', heading = '' }) {
  let info;
  try {
    info = await api('zaloExamScheduleInfo', { term_id, session_id: session_id || undefined });
  } catch (e) {
    toast(e.message || 'Không tải được lịch thi để gửi Zalo.', true);
    return;
  }

  let tplKey = defaultTpl;
  let oldTimeVal = oldTime || '';
  const copiedCodes = new Set();
  const confirmedOddCodes = new Set();

  const dlg = modal({
    title: heading || (session_id ? 'Gửi lịch thi vào Zalo' : `Gửi cả đợt vào Zalo — ${info.term_title}`),
    wide: true,
    cancel: 'Đóng',
    foot: false,
    body: html`<div id="zExamHost"></div>`,
  });
  const host = $('#zExamHost', dlg);

  const draw = () => {
    const tpl = info.templates.find(x => x.key === tplKey) || info.templates[0];
    put(host, html`
      <div class="row wrap mb" style="gap:6px">
        ${info.templates.map(tp => html`<button type="button" class="btn min ${tp.key === tplKey ? 'pri' : ''}" data-zetpl="${tp.key}">${tp.name}</button>`)}
      </div>

      ${tplKey === 'exam_fix' ? html`
        <label class="f mb">
          <span>Giờ cũ (để ghi rõ trong tin đính chính)</span>
          <input id="zeOldTime" value="${oldTimeVal}" placeholder="VD: 00:45 thứ Hai, 04/01/2027">
        </label>
      ` : ''}

      <div style="display:grid;gap:14px;max-height:62vh;overflow:auto;padding-right:2px">
        ${info.items.map((it, idx) => {
          const msg = buildExamZaloMessage(tpl.body, it, oldTimeVal);
          const lockedByOdd = it.odd_time && !confirmedOddCodes.has(it.code);
          const isCopied = copiedCodes.has(it.code);
          return html`
            <div class="card" style="padding:14px;margin:0;${it.odd_time ? 'border-color:var(--warn)' : ''}">
              <div class="row sp wrap mb" style="gap:8px">
                <div>
                  <b>${it.class_name} · ${it.subject_name}</b>
                  <span class="mut sm" style="margin-left:6px">${it.url}</span>
                  ${isCopied ? html` ${tag('Đã chép', 'ok')}` : ''}
                  ${it.odd_time ? html` ${tag('⚠ Kiểm tra lại giờ thi', 'warn')}` : ''}
                </div>
                <span class="mut sm">${it.start_time} · ${it.date_weekday}</span>
              </div>
              ${it.odd_time ? html`
                <div class="note warn mb" style="padding:10px 12px">
                  <b>Kiểm tra lại giờ thi:</b> Buổi thi đang ghi <b>${it.start_time}</b> (có mặt ${it.arrive_time}), ngoài khung 06:00–21:00. Nút chép tạm khóa để tránh gửi nhầm giờ cho phụ huynh.
                  <label class="row mt" style="gap:8px;font-size:13.5px"><input type="checkbox" data-zeodd="${it.code}" ${confirmedOddCodes.has(it.code) ? 'checked' : ''}><span>Tôi đã kiểm tra và xác nhận giờ thi này là đúng (mở khóa chép tin)</span></label>
                </div>
              ` : ''}
              <textarea id="zeMsg${idx}" rows="8" style="line-height:1.5;font-size:14.5px;margin-bottom:10px">${msg}</textarea>
              <div class="row wrap" style="gap:8px">
                <button type="button" class="btn pri" data-zecopy="${idx}" data-zecode="${it.code}" data-zesess="${it.session_id}" data-zetime="${it.time_full}" ${lockedByOdd ? 'disabled' : ''}>Chép tin nhắn</button>
                ${typeof navigator.share === 'function' ? html`<button type="button" class="btn" data-zeshare="${idx}" ${lockedByOdd ? 'disabled' : ''}>Chia sẻ (chọn Zalo)</button>` : ''}
                <button type="button" class="btn" data-zelink="${it.url}" ${lockedByOdd ? 'disabled' : ''}>Chỉ chép link</button>
                <button type="button" class="btn" data-zeqr="${it.url}" data-zename="${it.code}" ${lockedByOdd ? 'disabled' : ''}>Tải mã QR</button>
              </div>
            </div>
          `;
        })}
      </div>
      <p class="mut sm mt" style="margin-bottom:0">Tin gửi nhóm tuyệt đối không chứa mã đề, SBD hay chỗ ngồi cá nhân. Học sinh bấm link và đăng nhập sẽ thấy đúng SBD và chỗ ngồi của mình.</p>
    `);

    host.querySelectorAll('[data-zetpl]').forEach(b => b.addEventListener('click', () => { tplKey = b.dataset.zetpl; draw(); }));
    $('#zeOldTime', host)?.addEventListener('input', e => {
      oldTimeVal = e.target.value;
      info.items.forEach((it, idx) => {
        const ta = $(`#zeMsg${idx}`, host);
        if (ta) ta.value = buildExamZaloMessage(tpl.body, it, oldTimeVal);
      });
    });
    host.querySelectorAll('[data-zeodd]').forEach(cb => cb.addEventListener('change', () => {
      if (cb.checked) confirmedOddCodes.add(cb.dataset.zeodd);
      else confirmedOddCodes.delete(cb.dataset.zeodd);
      draw();
    }));
    host.querySelectorAll('[data-zecopy]').forEach(b => b.addEventListener('click', async () => {
      const ta = $(`#zeMsg${b.dataset.zecopy}`, host);
      const ok = await copyTextSafe(ta?.value || '', ta);
      if (ok) {
        copiedCodes.add(b.dataset.zecode);
        markExamSessionCopied(b.dataset.zesess, b.dataset.zetime);
        draw();
      }
    }));
    host.querySelectorAll('[data-zeshare]').forEach(b => b.addEventListener('click', async () => {
      const ta = $(`#zeMsg${b.dataset.zeshare}`, host);
      try { await navigator.share({ title: info.term_title, text: ta?.value || '' }); }
      catch (e) { if (e?.name !== 'AbortError') toast('Không mở được bảng chia sẻ, hãy dùng Chép tin nhắn.', true); }
    }));
    host.querySelectorAll('[data-zelink]').forEach(b => b.addEventListener('click', () => copyTextSafe(b.dataset.zelink, null)));
    host.querySelectorAll('[data-zeqr]').forEach(b => b.addEventListener('click', () => {
      downloadQrPng(b.dataset.zeqr, `EduMax-LichThi-${b.dataset.zename}`);
      toast('Đã tải mã QR lịch thi.');
    }));
  };

  draw();
}
