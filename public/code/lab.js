// Giao diện Phòng thực hành Code (Đợt 1 + Đợt 2 — public/code/lab.js):
// - Gắn phía trên Phòng code gốc (/code/), giữ nguyên toàn bộ trình soạn mã & ví dụ tự luyện.
// - Giáo viên: 4 mục (Bài thực hành, Bài nộp, Kho đề, Tự luyện).
// - Học sinh: 3 mục (Bài được giao, Tự luyện, Bài đã lưu).
// - An toàn tuyệt đối (Mục F): HTML xem trước trong iframe sandbox="allow-scripts" (KHÔNG allow-same-origin).
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dt = ts => ts ? new Date(ts).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : 'Không giới hạn';

async function api(action, body = {}) {
  const r = await fetch(`/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1' },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(d.error || 'Lỗi máy chủ');
    e.status = r.status; e.code = d.code;
    throw e;
  }
  return d;
}

const QUICK_KEYS = ['    ', '(', ')', '[', ']', '{', '}', ':', '=', '"', "'", '_', '<', '>'];

function parseFillTemplate(raw) {
  // Giáo viên bôi đen / bọc {{đáp_án_1|đáp_án_2}} -> tách thành template_code chứa ___BLANK_1___ và danh sách blanks
  const blanks = [];
  let idx = 0;
  const tpl = String(raw || '').replace(/\{\{([^{}]+)\}\}/g, (_, inner) => {
    idx++;
    const id = `b${idx}`;
    const answer_list = inner.split('|').map(x => x.trim()).filter(Boolean);
    blanks.push({ id, idx, answer_list, points: 1 });
    return `___BLANK_${idx}___`;
  });
  return { template_code: tpl, blanks };
}

function showMsg(text, isErr = false) {
  let box = document.getElementById('clToast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'clToast';
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:999;padding:10px 14px;border-radius:10px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.2);max-width:340px';
    document.body.append(box);
  }
  box.style.background = isErr ? '#b91c1c' : '#1D4E89';
  box.style.color = '#fff';
  box.textContent = text;
  box.hidden = false;
  clearTimeout(box._t);
  box._t = setTimeout(() => { box.hidden = true; }, 3200);
}

async function initCodeLab() {
  const bar = document.getElementById('labNavBar');
  const host = document.getElementById('labWorkspace');
  const origLayout = document.getElementById('layout');
  const origMTabs = document.querySelector('.mtabs');
  if (!bar || !host) return;

  let me = null;
  try { me = await api('me'); } catch { return; }
  if (!me || !me.id) return;

  const isTeacher = me.role === 'teacher' || me.role === 'admin';
  const params = new URLSearchParams(location.search);
  const initLabId = params.get('lab') || '';
  let activeTab = initLabId ? (isTeacher ? 'labs' : 'assigned') : (isTeacher ? 'labs' : 'assigned');

  const setOriginalVisible = vis => {
    if (origLayout) origLayout.hidden = !vis;
    if (origMTabs) origMTabs.hidden = !vis;
    host.hidden = vis;
  };

  const renderBar = () => {
    const tabs = isTeacher
      ? [['labs', 'Bài thực hành'], ['subs', 'Bài nộp'], ['bank', 'Kho đề'], ['practice', 'Tự luyện']]
      : [['assigned', 'Bài được giao'], ['practice', 'Tự luyện'], ['saved', 'Bài đã lưu']];
    bar.hidden = false;
    bar.innerHTML = tabs.map(([k, lbl]) =>
      `<button type="button" class="lab-tab${activeTab === k ? ' on' : ''}" data-lt="${k}">${esc(lbl)}</button>`
    ).join('');
    bar.querySelectorAll('[data-lt]').forEach(b => b.addEventListener('click', () => {
      activeTab = b.dataset.lt;
      renderBar();
      routeTab();
    }));
  };

  /* ---------- HỌC SINH: DANH SÁCH BÀI ĐƯỢC GIAO & LÀM BÀI ---------- */
  async function renderStudentList() {
    setOriginalVisible(false);
    host.innerHTML = '<div class="lab-box"><p class="mut">Đang tải bài thực hành được giao...</p></div>';
    const list = await api('codeLabMyList').catch(() => []);
    if (!list.length) {
      host.innerHTML = `<div class="lab-box"><h2>Bài thực hành được giao</h2><p class="mut">Hiện chưa có bài thực hành nào được giao. Em có thể chuyển sang mục <b>Tự luyện</b> để viết thử Python, SQL hoặc HTML/CSS/JS nhé.</p></div>`;
      return;
    }
    host.innerHTML = `<div class="lab-box">
      <h2>Bài thực hành được giao (${list.length})</h2>
      <div class="lab-grid">${list.map(x => `
        <article class="lab-card">
          <div class="lab-row-sp"><b>${esc(x.title)}</b><span class="lab-bdg">${x.latest_status === 'submitted' ? 'Đã nộp' : x.latest_status === 'returned' ? 'Cần sửa lại' : x.latest_status === 'draft' ? 'Đang làm' : 'Chưa mở'}</span></div>
          <p class="mut sm">${x.question_count} câu · ${x.langs.map(l => l.toUpperCase()).join(', ')} · Hạn: ${esc(dt(x.close_at))}</p>
          <p class="sm">Đã nộp: <b>${x.submit_count}/${x.max_submits}</b>${x.latest_receipt ? ` · Biên nhận: <code>${esc(x.latest_receipt)}</code>` : ''}${x.latest_score !== null ? ` · Điểm: <b>${x.latest_score}</b>` : ''}</p>
          <button type="button" class="btn run" data-openlab="${esc(x.id)}">${x.latest_status === 'not_opened' ? 'Làm bài' : 'Mở bài'}</button>
        </article>`).join('')}</div>
    </div>`;
    host.querySelectorAll('[data-openlab]').forEach(b => b.addEventListener('click', () => openStudentLab(b.dataset.openlab)));
  }

  async function openStudentLab(labId) {
    setOriginalVisible(false);
    host.innerHTML = '<div class="lab-box"><p class="mut">Đang mở bài thực hành...</p></div>';
    let data;
    try { data = await api('codeLabOpen', { id: labId }); }
    catch (e) { host.innerHTML = `<div class="lab-box"><p style="color:#b91c1c">${esc(e.message)}</p><button type="button" class="btn" id="clBack">← Quay lại</button></div>`; document.getElementById('clBack')?.addEventListener('click', renderStudentList); return; }

    const { lab } = data;
    const lsKey = `edumax-clab-draft-${lab.id}`;
    const localSaved = (() => { try { return JSON.parse(localStorage.getItem(lsKey) || 'null'); } catch { return null; } })();
    const answers = { ...(data.draft?.answers || {}), ...(localSaved?.answers || {}) };
    let version = data.draft?.version || 0;
    let pasteCount = data.draft?.paste_count || 0;
    let qIdx = 0;
    let saveTimer = null;
    let pyWorker = null;
    const runChecked = new Set();

    const setSaveStatus = txt => { const el = document.getElementById('clSaveSt'); if (el) el.textContent = txt; };

    const saveDraft = async (force = false) => {
      setSaveStatus('Đang lưu...');
      try { localStorage.setItem(lsKey, JSON.stringify({ answers, updated: Date.now() })); } catch { }
      try {
        const r = await api('codeLabSaveDraft', { lab_id: lab.id, answers, paste_count: pasteCount, base_version: version, force });
        version = r.version;
        setSaveStatus(`Đã lưu (${new Date(r.updated).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})`);
      } catch (e) {
        if (e.status === 409) {
          if (window.confirm('Bài làm đã được sửa từ máy hoặc thẻ khác. Bấm OK để giữ bản trên máy này, hoặc Hủy để tải bản mới nhất từ máy chủ.')) {
            return saveDraft(true);
          } else {
            localStorage.removeItem(lsKey);
            return openStudentLab(labId);
          }
        }
        setSaveStatus('Chưa lưu được (đã giữ tạm trên máy)');
      }
    };

    const scheduleSave = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => saveDraft(false), 2000);
    };

    const drawSolve = () => {
      const q = lab.questions[qIdx];
      const curAns = answers[q.id] || (q.lang === 'html' ? { html: q.starter_code || '', css: '', js: '' } : (q.mode === 'fill' ? { blanks: {} } : { code: q.starter_code || '' }));
      answers[q.id] = curAns;

      let editorHtml = '';
      if (q.mode === 'fill' && q.blanks?.length) {
        let rendered = esc(q.template_code || '');
        for (const b of q.blanks) {
          const val = esc(curAns.blanks?.[b.id] || '');
          rendered = rendered.replace(`___BLANK_${b.idx}___`, `<input type="text" class="cl-blank-inp" data-bid="${esc(b.id)}" value="${val}" placeholder="Ô ${b.idx} (${b.points}đ)" aria-label="Chỗ trống ${b.idx}">`);
        }
        editorHtml = `<div class="cl-fill-box"><p class="mut sm">Chỉ gõ vào các ô trống được đánh số (phần mã còn lại đã khóa):</p><pre class="cl-fill-pre">${rendered}</pre></div>`;
      } else if (q.lang === 'html') {
        editorHtml = `
          <div class="cl-subtabs"><button type="button" class="btn min on" data-ht="html">index.html</button><button type="button" class="btn min" data-ht="css">style.css</button><button type="button" class="btn min" data-ht="js">script.js</button></div>
          <textarea id="clCodeArea" class="cl-ta" rows="16" spellcheck="false">${esc(curAns.html || '')}</textarea>`;
      } else {
        editorHtml = `<textarea id="clCodeArea" class="cl-ta" rows="16" spellcheck="false" placeholder="Gõ mã ${q.lang.toUpperCase()} tại đây...">${esc(curAns.code || '')}</textarea>`;
      }

      host.innerHTML = `<div class="lab-solve">
        <div class="lab-solve-top">
          <button type="button" class="btn min" id="clBackList">← Danh sách</button>
          <b>${esc(lab.title)}</b>
          <span id="clSaveSt" class="mut sm">Đã lưu</span>
          <button type="button" class="btn run" id="clSubmitBtn">Nộp bài</button>
        </div>
        <div class="lab-solve-grid">
          <aside class="lab-pane">
            <div class="lab-q-pills">${lab.questions.map((x, i) => `<button type="button" class="btn min${i === qIdx ? ' run' : ''}" data-qi="${i}">Câu ${x.no}</button>`).join('')}</div>
            <h3>Câu ${q.no}: ${esc(q.title)} <small class="mut">(${q.lang.toUpperCase()} · ${q.points}đ)</small></h3>
            <div style="white-space:pre-wrap;line-height:1.55;font-size:14.5px">${esc(q.prompt || 'Xem yêu cầu giáo viên giao.')}</div>
            ${q.sample_in ? `<h4>Dữ liệu vào mẫu</h4><pre class="cl-pre">${esc(q.sample_in)}</pre>` : ''}
            ${q.sample_out ? `<h4>Kết quả mẫu</h4><pre class="cl-pre">${esc(q.sample_out)}</pre>` : ''}
            ${q.hints?.length ? `<details class="mt"><summary>Gợi ý (${q.hints.length})</summary><ul>${q.hints.map(h => `<li>${esc(h)}</li>`).join('')}</ul></details>` : ''}
          </aside>
          <section class="lab-pane">
            ${editorHtml}
            <div class="cl-qkeys">${QUICK_KEYS.map(k => `<button type="button" class="btn min" data-qk="${esc(k)}">${k === '    ' ? 'Tab' : esc(k)}</button>`).join('')}</div>
          </section>
          <section class="lab-pane">
            <div class="lab-row-sp">
              <b>Chạy thử & Kết quả</b>
              <div>
                ${lab.allow_run ? `<button type="button" class="btn min run" id="clRunBtn">Chạy thử</button><button type="button" class="btn min" id="clStopBtn" hidden>Dừng</button>` : ''}
              </div>
            </div>
            ${q.lang === 'python' ? `<label class="sm mut" style="display:block;margin-top:8px">Dữ liệu đầu vào (stdin)</label><textarea id="clStdin" rows="4" class="cl-ta" style="min-height:70px">${esc(q.sample_in || '')}</textarea>` : ''}
            ${q.lang === 'html'
              ? `<iframe id="clHtmlFrame" sandbox="allow-scripts" style="width:100%;height:300px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;margin-top:8px" title="Xem trước an toàn"></iframe>`
              : `<pre id="clOut" class="cl-pre" style="min-height:180px;margin-top:8px">Bấm "Chạy thử" để kiểm tra kết quả.</pre>`}
          </section>
        </div>
      </div>`;

      document.getElementById('clBackList')?.addEventListener('click', () => { saveDraft(false); renderStudentList(); });
      host.querySelectorAll('[data-qi]').forEach(b => b.addEventListener('click', () => { saveDraft(false); qIdx = Number(b.dataset.qi); drawSolve(); }));

      let htmlPart = 'html';
      const ta = document.getElementById('clCodeArea');
      if (ta) {
        ta.addEventListener('input', () => {
          if (q.lang === 'html') curAns[htmlPart] = ta.value;
          else curAns.code = ta.value;
          scheduleSave();
        });
        ta.addEventListener('paste', e => {
          if (!lab.allow_paste) { e.preventDefault(); showMsg('Giáo viên không bật chức năng dán mã cho bài này.', true); return; }
          pasteCount++;
        });
        ta.addEventListener('keydown', e => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const s = ta.selectionStart, end = ta.selectionEnd;
            ta.value = ta.value.slice(0, s) + '    ' + ta.value.slice(end);
            ta.setSelectionRange(s + 4, s + 4);
            ta.dispatchEvent(new Event('input'));
          }
        });
      }
      host.querySelectorAll('[data-ht]').forEach(b => b.addEventListener('click', () => {
        htmlPart = b.dataset.ht;
        host.querySelectorAll('[data-ht]').forEach(x => x.classList.toggle('on', x === b));
        if (ta) ta.value = curAns[htmlPart] || '';
      }));
      host.querySelectorAll('.cl-blank-inp').forEach(inp => inp.addEventListener('input', () => {
        curAns.blanks = curAns.blanks || {};
        curAns.blanks[inp.dataset.bid] = inp.value;
        scheduleSave();
      }));
      host.querySelectorAll('[data-qk]').forEach(b => b.addEventListener('click', () => {
        if (!ta) return;
        const s = ta.selectionStart, end = ta.selectionEnd, v = b.dataset.qk;
        ta.value = ta.value.slice(0, s) + v + ta.value.slice(end);
        ta.focus(); ta.setSelectionRange(s + v.length, s + v.length);
        ta.dispatchEvent(new Event('input'));
      }));

      // Chạy thử an toàn trong Web Worker (Python) hoặc iframe sandbox KHÔNG allow-same-origin (HTML)
      document.getElementById('clRunBtn')?.addEventListener('click', () => {
        runChecked.add(q.id);
        if (q.lang === 'html') {
          const fr = document.getElementById('clHtmlFrame');
          if (fr) fr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${curAns.css || ''}</style></head><body>${curAns.html || ''}<script>${curAns.js || ''}<\/script></body></html>`;
          return;
        }
        const outEl = document.getElementById('clOut');
        const stopBtn = document.getElementById('clStopBtn');
        if (q.lang === 'python') {
          if (pyWorker) { pyWorker.terminate(); pyWorker = null; }
          if (outEl) outEl.textContent = 'Đang chạy Python...';
          if (stopBtn) stopBtn.hidden = false;
          pyWorker = new Worker('/code/py-worker.js');
          const killTimer = setTimeout(() => {
            if (pyWorker) { pyWorker.terminate(); pyWorker = null; }
            if (outEl) outEl.textContent += '\n[Đã tự dừng sau 10 giây — kiểm tra xem có vòng lặp vô hạn không nhé!]';
            if (stopBtn) stopBtn.hidden = true;
          }, 10000);
          pyWorker.onmessage = ev => {
            const d = ev.data || {};
            if (d.type === 'out') outEl.textContent = (outEl.textContent === 'Đang chạy Python...' ? '' : outEl.textContent) + (d.text || '');
            if (d.type === 'err') outEl.textContent = `Lỗi Python: ${d.text || ''}\nGợi ý: Kiểm tra lại dấu hai chấm (:), thụt lề 4 dấu cách hoặc tên biến ở dòng báo lỗi nhé.`;
            if (d.type === 'done' || d.type === 'err') { clearTimeout(killTimer); if (stopBtn) stopBtn.hidden = true; }
          };
          const stdin = document.getElementById('clStdin')?.value || '';
          let codeToRun = curAns.code || '';
          if (q.mode === 'fill') {
            codeToRun = q.template_code || '';
            for (const b of (q.blanks || [])) codeToRun = codeToRun.replace(`___BLANK_${b.idx}___`, curAns.blanks?.[b.id] || '');
          }
          pyWorker.postMessage({ type: 'run', code: codeToRun, stdin });
        } else {
          if (outEl) outEl.textContent = 'Chạy thử SQL dùng cơ sở dữ liệu mẫu trong Web Worker (mở mục Tự luyện → SQL để xem chi tiết bảng).';
        }
      });
      document.getElementById('clStopBtn')?.addEventListener('click', () => {
        if (pyWorker) { pyWorker.terminate(); pyWorker = null; }
        document.getElementById('clStopBtn').hidden = true;
        showMsg('Đã dừng chương trình.');
      });

      // Nộp bài có bảng xác nhận câu đã làm / chưa làm / chưa chạy thử (C5)
      document.getElementById('clSubmitBtn')?.addEventListener('click', async () => {
        const lines = lab.questions.map(x => {
          const a = answers[x.id];
          const hasWork = x.mode === 'fill' ? Object.values(a?.blanks || {}).some(v => String(v).trim()) : !!(a?.code || a?.html || '').trim();
          return `- Câu ${x.no} (${x.title}): ${hasWork ? 'Đã làm' : 'CHƯA LÀM'}${!runChecked.has(x.id) ? ' · chưa chạy thử' : ''}`;
        }).join('\n');
        if (!window.confirm(`Xác nhận nộp bài "${lab.title}"?\n\n${lines}`)) return;
        try {
          const r = await api('codeLabSubmit', { lab_id: lab.id, answers, paste_count: pasteCount });
          localStorage.removeItem(lsKey);
          showMsg(`Đã nộp thành công! Mã biên nhận: ${r.receipt_code} (lần ${r.submit_no})`);
          renderStudentList();
        } catch (e) { showMsg(e.message, true); }
      });
    };

    drawSolve();
  }

  /* ---------- GIÁO VIÊN: BÀI THỰC HÀNH / KHO ĐỀ / BÀI NỘP / TẢI ZIP ---------- */
  async function renderTeacherLabs(isBank = false) {
    setOriginalVisible(false);
    const list = await api('codeLabList', { bank: isBank }).catch(() => []);
    host.innerHTML = `<div class="lab-box">
      <div class="lab-row-sp">
        <h2>${isBank ? 'Kho đề thực hành' : 'Bài thực hành đã giao'} (${list.length})</h2>
        <button type="button" class="btn run" id="clNewBtn">+ Soạn bài thực hành mới</button>
      </div>
      ${list.length ? `<div class="lab-grid">${list.map(x => `
        <article class="lab-card">
          <div class="lab-row-sp"><b>${esc(x.title)}</b><span class="lab-bdg">${x.published ? 'Đã công bố điểm' : 'Đang mở'}</span></div>
          <p class="mut sm">${x.question_count} câu · ${x.langs.map(l => l.toUpperCase()).join(', ')} · Lớp: ${esc(x.classes.map(c => c.name).join(', ') || 'Chưa giao')}</p>
          <p class="sm">Đã nộp: <b>${x.submitted_students}</b> em · Hạn: ${esc(dt(x.close_at))}</p>
          <div class="lab-acts">
            <button type="button" class="btn min run" data-vsub="${esc(x.id)}">Xem bài nộp & ZIP</button>
            <button type="button" class="btn min" data-editlab="${esc(x.id)}">Sửa</button>
            <button type="button" class="btn min" data-zalolab="${esc(x.id)}">Gửi nhóm Zalo</button>
            <button type="button" class="btn min" data-dellab="${esc(x.id)}">Xóa</button>
          </div>
        </article>`).join('')}</div>` : '<p class="mut">Chưa có bài thực hành nào. Bấm "+ Soạn bài thực hành mới" để bắt đầu.</p>'}
    </div>`;

    document.getElementById('clNewBtn')?.addEventListener('click', () => openTeacherEditor(null, isBank));
    host.querySelectorAll('[data-editlab]').forEach(b => b.addEventListener('click', () => openTeacherEditor(b.dataset.editlab, isBank)));
    host.querySelectorAll('[data-vsub]').forEach(b => b.addEventListener('click', () => { activeTab = 'subs'; renderBar(); renderSubmissionsView(b.dataset.vsub); }));
    host.querySelectorAll('[data-dellab]').forEach(b => b.addEventListener('click', async () => {
      if (!window.confirm('Xóa bài thực hành này?')) return;
      await api('codeLabDelete', { id: b.dataset.dellab });
      showMsg('Đã xóa.'); renderTeacherLabs(isBank);
    }));
    host.querySelectorAll('[data-zalolab]').forEach(b => b.addEventListener('click', async () => {
      try {
        const info = await api('zaloShareInfo', { kind: 'code_lab', target_id: b.dataset.zalolab });
        const item = info.per_class[0] || info.shared;
        const msg = `Quý phụ huynh và các bạn học sinh lớp ${item.class_bracket} chú ý, thầy/cô vừa giao (bài thực hành code mới) trên edumax.id.vn:\n\n• Tên: ${info.title}\n• Thời hạn: ${item.deadline_text}\n• Link: ${item.url}\n\nCác bạn sắp xếp thời gian hoàn thành bài tập đúng hạn nhé!`;
        await navigator.clipboard.writeText(msg);
        showMsg('Đã chép tin nhắn gửi nhóm Zalo!');
      } catch (e) { showMsg(e.message, true); }
    }));
  }

  async function openTeacherEditor(editId, isBank = false) {
    setOriginalVisible(false);
    const [classes, existing] = await Promise.all([
      api('classes').catch(() => []),
      editId ? api('codeLabGetTeacher', { id: editId }) : Promise.resolve(null),
    ]);
    const activeCls = classes.filter(c => !c.archived);
    const qs = existing?.questions?.length ? existing.questions : [{ id: 'q1', no: 1, title: 'Câu 1', lang: 'python', mode: 'blank', prompt: '', starter_code: '', template_code: '', blanks: [], sample_in: '', sample_out: '', points: 10 }];

    const drawForm = () => {
      host.innerHTML = `<div class="lab-box">
        <div class="lab-row-sp"><h2>${editId ? 'Sửa bài thực hành' : 'Soạn bài thực hành mới'}</h2><button type="button" class="btn min" id="ceBack">← Quay lại</button></div>
        <div class="lab-form">
          <label><span>Tên bài thực hành</span><input id="ceTitle" value="${esc(existing?.title || '')}" placeholder="VD: Bài thực hành 1 - Vòng lặp for trong Python"></label>
          <div class="lab-f2">
            <label><span>Hạn nộp (tùy chọn)</span><input type="datetime-local" id="ceClose"></label>
            <label><span>Số lần nộp tối đa</span><input type="number" id="ceMaxSub" min="1" max="20" value="${existing?.max_submits || 3}"></label>
          </div>
          <div><span>Giao cho lớp</span><div class="lab-cls-list">${activeCls.map(c => `<label><input type="checkbox" name="ceCls" value="${esc(c.id)}" ${existing?.class_ids?.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div></div>
          <div class="lab-cls-list">
            <label><input type="checkbox" id="ceBank" ${isBank || existing?.is_bank ? 'checked' : ''}> Lưu vào Kho đề</label>
            <label><input type="checkbox" id="ceLate" ${existing?.allow_late !== false ? 'checked' : ''}> Cho nộp muộn</label>
            <label><input type="checkbox" id="ceRun" ${existing?.allow_run !== false ? 'checked' : ''}> Cho chạy thử</label>
            <label><input type="checkbox" id="cePaste" ${existing?.allow_paste !== false ? 'checked' : ''}> Cho dán code (chỉ ghi nhận số lần dán)</label>
          </div>
          <h3>Danh sách câu hỏi (${qs.length}/10)</h3>
          <div id="ceQs">${qs.map((q, i) => `
            <div class="lab-card" style="margin-bottom:10px">
              <div class="lab-row-sp"><b>Câu ${i + 1}</b>${qs.length > 1 ? `<button type="button" class="btn min" data-rmq="${i}">Xóa câu</button>` : ''}</div>
              <div class="lab-f3">
                <label><span>Tên câu</span><input data-qf="title" data-qi="${i}" value="${esc(q.title)}"></label>
                <label><span>Ngôn ngữ</span><select data-qf="lang" data-qi="${i}"><option value="python" ${q.lang === 'python' ? 'selected' : ''}>Python</option><option value="sql" ${q.lang === 'sql' ? 'selected' : ''}>SQL</option><option value="html" ${q.lang === 'html' ? 'selected' : ''}>HTML/CSS/JS</option></select></label>
                <label><span>Kiểu làm</span><select data-qf="mode" data-qi="${i}"><option value="blank" ${q.mode === 'blank' ? 'selected' : ''}>Ô trống</option><option value="fill" ${q.mode === 'fill' ? 'selected' : ''}>Điền chỗ trống</option><option value="debug" ${q.mode === 'debug' ? 'selected' : ''}>Sửa lỗi</option></select></label>
              </div>
              <label><span>Đề bài</span><textarea data-qf="prompt" data-qi="${i}" rows="3">${esc(q.prompt)}</textarea></label>
              ${q.mode === 'fill'
                ? `<label><span>Code mẫu có chỗ trống (bọc đoạn cần giấu bằng <code>{{đáp án}}</code>, nhiều đáp án ngăn bằng <code>|</code>)</span><textarea data-qf="fill_raw" data-qi="${i}" rows="4" placeholder="for i in range({{1, 11|1,11}}):\n    print({{i}})">${esc(q.fill_raw || q.template_code || '')}</textarea></label>`
                : `<label><span>${q.mode === 'debug' ? 'Code có lỗi cho học sinh sửa' : 'Code khởi đầu (tùy chọn)'}</span><textarea data-qf="starter_code" data-qi="${i}" rows="3">${esc(q.starter_code || '')}</textarea></label>`}
              <div class="lab-f3">
                <label><span>Dữ liệu vào mẫu</span><textarea data-qf="sample_in" data-qi="${i}" rows="2">${esc(q.sample_in || '')}</textarea></label>
                <label><span>Kết quả mẫu</span><textarea data-qf="sample_out" data-qi="${i}" rows="2">${esc(q.sample_out || '')}</textarea></label>
                <label><span>Điểm</span><input type="number" data-qf="points" data-qi="${i}" value="${q.points || 10}"></label>
              </div>
            </div>`).join('')}</div>
          <div class="lab-acts">
            ${qs.length < 10 ? '<button type="button" class="btn" id="ceAddQ">+ Thêm câu</button>' : ''}
            <button type="button" class="btn" id="ceImportTxt">Nhập nhanh từ Word / dán chữ</button>
            <button type="button" class="btn run" id="ceSave">Lưu & Giao bài</button>
          </div>
        </div>
      </div>`;

      document.getElementById('ceBack')?.addEventListener('click', () => renderTeacherLabs(isBank));
      host.querySelectorAll('[data-qf]').forEach(el => el.addEventListener('input', () => {
        const q = qs[Number(el.dataset.qi)], f = el.dataset.qf;
        q[f] = f === 'points' ? Number(el.value) || 0 : el.value;
        if (f === 'mode') drawForm();
      }));
      host.querySelectorAll('[data-rmq]').forEach(b => b.addEventListener('click', () => { qs.splice(Number(b.dataset.rmq), 1); drawForm(); }));
      document.getElementById('ceAddQ')?.addEventListener('click', () => {
        qs.push({ id: `q${qs.length + 1}`, no: qs.length + 1, title: `Câu ${qs.length + 1}`, lang: 'python', mode: 'blank', prompt: '', starter_code: '', template_code: '', blanks: [], sample_in: '', sample_out: '', points: 10 });
        drawForm();
      });
      document.getElementById('ceImportTxt')?.addEventListener('click', () => {
        const raw = window.prompt('Dán nội dung đề (mỗi câu bắt đầu bằng "Câu 1:", "Câu 2:"...):');
        if (!raw || !raw.trim()) return;
        const blocks = raw.split(/(?=^Câu\s+\d+\s*[:.])/im).map(s => s.trim()).filter(Boolean);
        if (!blocks.length) { showMsg('Không tìm thấy dòng bắt đầu bằng "Câu 1:".', true); return; }
        qs.length = 0;
        blocks.slice(0, 10).forEach((b, idx) => {
          const lines = b.split(/\r?\n/);
          const headLine = lines.shift().replace(/^Câu\s+\d+\s*[:.]\s*/i, '').trim() || `Câu ${idx + 1}`;
          const body = lines.join('\n').trim();
          const langM = /\b(sql|html|css|javascript)\b/i.exec(headLine + ' ' + body);
          const lang = langM ? (langM[1].toLowerCase() === 'sql' ? 'sql' : 'html') : 'python';
          const ptM = /\((\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\)/i.exec(headLine + ' ' + body);
          qs.push({ id: `q${idx + 1}`, no: idx + 1, title: headLine.slice(0, 120), lang, mode: 'blank', prompt: body || headLine, starter_code: '', template_code: '', blanks: [], sample_in: '', sample_out: '', points: ptM ? Number(ptM[1].replace(',', '.')) : 10 });
        });
        showMsg(`Đã tách được ${qs.length} câu từ văn bản!`);
        drawForm();
      });
      document.getElementById('ceSave')?.addEventListener('click', async () => {
        const preparedQs = qs.map((q, i) => {
          if (q.mode === 'fill' && q.fill_raw) {
            const p = parseFillTemplate(q.fill_raw);
            return { ...q, no: i + 1, template_code: p.template_code, blanks: p.blanks };
          }
          return { ...q, no: i + 1 };
        });
        const class_ids = [...host.querySelectorAll('input[name="ceCls"]:checked')].map(x => x.value);
        const closeVal = document.getElementById('ceClose')?.value;
        try {
          await api('codeLabSave', {
            id: editId || undefined,
            title: document.getElementById('ceTitle')?.value || '',
            questions: preparedQs,
            class_ids,
            is_bank: document.getElementById('ceBank')?.checked,
            allow_late: document.getElementById('ceLate')?.checked,
            allow_run: document.getElementById('ceRun')?.checked,
            allow_paste: document.getElementById('cePaste')?.checked,
            max_submits: Number(document.getElementById('ceMaxSub')?.value) || 3,
            close_at: closeVal ? Date.parse(closeVal) : null,
          });
          showMsg('Đã lưu bài thực hành!');
          renderTeacherLabs(isBank);
        } catch (e) { showMsg(e.message, true); }
      });
    };
    drawForm();
  }

  async function renderSubmissionsView(labId) {
    setOriginalVisible(false);
    const labs = await api('codeLabList', { bank: false }).catch(() => []);
    if (!labs.length) { host.innerHTML = '<div class="lab-box"><p class="mut">Chưa có bài thực hành nào được giao.</p></div>'; return; }
    const selLabId = labId || labs[0].id;
    let data = await api('codeLabSubmissions', { lab_id: selLabId });
    let selStuIdx = -1;

    const drawSubs = () => {
      host.innerHTML = `<div class="lab-box">
        <div class="lab-row-sp" style="flex-wrap:wrap;gap:8px">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <select id="csLab">${labs.map(l => `<option value="${esc(l.id)}" ${l.id === data.lab.id ? 'selected' : ''}>${esc(l.title)}</option>`).join('')}</select>
            <select id="csCls">${data.classes.map(c => `<option value="${esc(c.id)}" ${c.id === data.class_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn" id="csBatchTest">Kiểm tra với dữ liệu mẫu</button>
            <button type="button" class="btn" id="csStopBatch" hidden>Dừng chạy mẫu</button>
            <button type="button" class="btn" id="csSimBtn">Gợi ý bài giống nhau</button>
            <button type="button" class="btn" id="csZipBtn">Tải bài nộp (ZIP)</button>
            <button type="button" class="btn run" id="csPubBtn">${data.lab.published ? 'Cập nhật sổ điểm chung' : 'Công bố điểm vào sổ điểm'}</button>
          </div>
        </div>
        <div id="csBatchBox" class="mut sm" style="margin-top:8px"></div>
        <div id="csSimBox" style="margin-top:8px"></div>
        <div class="lab-tw" style="margin-top:12px">
          <table class="lab-tbl">
            <thead><tr><th>STT</th><th>Học sinh</th><th>Trạng thái</th><th>Số lần nộp</th><th>Giờ nộp</th><th>Điểm</th><th></th></tr></thead>
            <tbody>${data.rows.map((r, i) => `
              <tr>
                <td>${r.stt}</td>
                <td><b>${esc(r.name)}</b><br><small class="mut">${esc(r.username)}</small></td>
                <td>${r.status === 'submitted' ? 'Đã nộp' : r.status === 'late' ? 'Nộp muộn' : r.status === 'returned' ? 'Đã trả' : r.status === 'draft' ? 'Đang làm' : 'Chưa mở'}</td>
                <td>${r.submit_count}</td>
                <td>${r.submitted_at ? esc(dt(r.submitted_at)) : '—'}</td>
                <td><b>${r.score ?? '—'}</b></td>
                <td>${r.latest_sub_id ? `<button type="button" class="btn min" data-gradei="${i}">Xem & Chấm</button>` : '<span class="mut sm">—</span>'}</td>
              </tr>`).join('')}</tbody>
          </table>
        </div>
        ${selStuIdx >= 0 && data.rows[selStuIdx] ? renderGradePanel(data.lab, data.rows[selStuIdx]) : ''}
      </div>`;

      document.getElementById('csLab')?.addEventListener('change', e => renderSubmissionsView(e.target.value));
      document.getElementById('csCls')?.addEventListener('change', async e => { data = await api('codeLabSubmissions', { lab_id: data.lab.id, class_id: e.target.value }); selStuIdx = -1; drawSubs(); });
      document.getElementById('csPubBtn')?.addEventListener('click', async () => {
        const r = await api('codeLabPublishScores', { lab_id: data.lab.id });
        showMsg(`Đã công bố và đồng bộ ${r.synced} điểm vào sổ điểm chung!`);
        data = await api('codeLabSubmissions', { lab_id: data.lab.id, class_id: data.class_id });
        drawSubs();
      });
      document.getElementById('csZipBtn')?.addEventListener('click', async () => {
        const pv = await api('codeLabZipPreview', { lab_id: data.lab.id, class_ids: data.class_id ? [data.class_id] : [] });
        if (!window.confirm(`Tải bài nộp ZIP:\n${pv.summary}\n\nBấm OK để tải ngay.`)) return;
        const qs = new URLSearchParams({ classes: data.class_id || '', mode: 'latest', drafts: '0' });
        location.href = `/zip/code-lab/${encodeURIComponent(data.lab.id)}?${qs.toString()}`;
      });
      document.getElementById('csSimBtn')?.addEventListener('click', async () => {
        const box = document.getElementById('csSimBox');
        if (!box) return;
        box.innerHTML = '<p class="mut sm">Đang rà soát gợi ý trong lớp...</p>';
        try {
          const r = await api('codeLabSimilarity', { lab_id: data.lab.id, class_id: data.class_id });
          if (!r.pairs?.length) { box.innerHTML = '<div class="lab-card"><small>Không phát hiện cặp bài nộp nào giống nhau cao trong lớp này.</small></div>'; return; }
          box.innerHTML = `<div class="lab-card"><b>Gợi ý cần xem lại (${r.pairs.length} cặp)</b> <small class="mut">— ${esc(r.note)}</small><ul>${r.pairs.map(p => `<li>Câu ${p.question_no}: <b>${esc(p.student_a.name)}</b> và <b>${esc(p.student_b.name)}</b> (~${p.similarity}%) <span class="lab-bdg">${esc(p.label)}</span></li>`).join('')}</ul></div>`;
        } catch (e) { showMsg(e.message, true); }
      });
      let stopBatch = false;
      document.getElementById('csStopBatch')?.addEventListener('click', () => { stopBatch = true; });
      document.getElementById('csBatchTest')?.addEventListener('click', async () => {
        const pyQ = data.lab.questions.find(q => q.lang === 'python' && (q.sample_out || '').trim());
        if (!pyQ) { showMsg('Bài này chưa có câu Python có "Kết quả mẫu" để kiểm tra tự động.', true); return; }
        const submittedRows = data.rows.filter(r => r.latest_sub_id);
        if (!submittedRows.length) { showMsg('Chưa có bài nộp nào.', true); return; }
        const box = document.getElementById('csBatchBox'), stopB = document.getElementById('csStopBatch');
        stopBatch = false;
        if (stopB) stopB.hidden = false;
        let passed = 0, done = 0;
        const expected = String(pyQ.sample_out || '').trim();
        for (const r of submittedRows) {
          if (stopBatch) break;
          done++;
          if (box) box.textContent = `Đang chạy gợi ý trên máy giáo viên: ${done}/${submittedRows.length} (${r.name})...`;
          const code = r.answers?.[pyQ.id]?.code || '';
          const ok = await new Promise(resolve => {
            const w = new Worker('/code/py-worker.js');
            let out = '';
            const tm = setTimeout(() => { w.terminate(); resolve(false); }, 5000);
            w.onmessage = ev => {
              const m = ev.data || {};
              if (m.type === 'out') out += (m.text || '');
              if (m.type === 'done' || m.type === 'err') { clearTimeout(tm); w.terminate(); resolve(m.type === 'done' && out.trim() === expected); }
            };
            w.onerror = () => { clearTimeout(tm); w.terminate(); resolve(false); };
            w.postMessage({ type: 'run', code, stdin: pyQ.sample_in || '' });
          });
          if (ok) passed++;
        }
        if (stopB) stopB.hidden = true;
        if (box) box.textContent = `${stopBatch ? 'Đã dừng sớm · ' : ''}Kết quả gợi ý câu ${pyQ.no} (giáo viên tự duyệt điểm): ${passed}/${done} bài khớp kết quả mẫu.`;
      });
      host.querySelectorAll('[data-gradei]').forEach(b => b.addEventListener('click', () => { selStuIdx = Number(b.dataset.gradei); drawSubs(); }));
      document.getElementById('cgPrev')?.addEventListener('click', () => { if (selStuIdx > 0) { selStuIdx--; drawSubs(); } });
      document.getElementById('cgNext')?.addEventListener('click', () => { if (selStuIdx < data.rows.length - 1) { selStuIdx++; drawSubs(); } });
      document.getElementById('cgSave')?.addEventListener('click', async () => {
        const r = data.rows[selStuIdx];
        const sc = document.getElementById('cgScore')?.value;
        const cm = document.getElementById('cgComment')?.value || '';
        await api('codeLabGrade', { submission_id: r.latest_sub_id, score: sc === '' ? null : Number(sc), comments: { general: cm } });
        r.score = sc === '' ? null : Number(sc);
        showMsg('Đã lưu điểm và nhận xét.');
        drawSubs();
      });
      document.getElementById('cgReturn')?.addEventListener('click', async () => {
        const r = data.rows[selStuIdx];
        await api('codeLabReturn', { submission_id: r.latest_sub_id, note: document.getElementById('cgComment')?.value || '' });
        showMsg('Đã trả bài cho học sinh sửa lại.');
        data = await api('codeLabSubmissions', { lab_id: data.lab.id, class_id: data.class_id });
        drawSubs();
      });
    };

    function renderGradePanel(lab, r) {
      return `<div class="lab-card" style="margin-top:16px;border:2px solid #1D4E89">
        <div class="lab-row-sp"><b>Bài làm của ${esc(r.name)} (${esc(r.username)}) · Biên nhận ${esc(r.receipt_code)}</b><span class="mut sm">Số lần dán: ${r.paste_count}</span></div>
        ${lab.questions.map(q => {
          const a = r.answers?.[q.id];
          const af = r.auto_fill?.[q.id];
          const codeTxt = q.lang === 'html'
            ? `<!-- index.html -->\n${a?.html || ''}\n/* style.css */\n${a?.css || ''}\n// script.js\n${a?.js || ''}`
            : (q.mode === 'fill' ? JSON.stringify(a?.blanks || {}, null, 2) : (a?.code || '(Chưa làm)'));
          return `<div style="margin-top:10px">
            <b>Câu ${q.no}: ${esc(q.title)} (${q.lang.toUpperCase()})</b>${af ? ` <span class="lab-bdg">Gợi ý điền chỗ trống: ${af.earned}/${af.total}đ</span>` : ''}
            <pre class="cl-pre">${esc(codeTxt)}</pre>
            ${q.lang === 'html' && a?.html ? `<iframe sandbox="allow-scripts" srcdoc="${esc(`<!doctype html><html><head><style>${a.css || ''}</style></head><body>${a.html || ''}<script>${a.js || ''}<\/script></body></html>`)}" style="width:100%;height:200px;border:1px solid #cbd5e1;border-radius:8px;background:#fff" title="Xem trước bài học sinh"></iframe>` : ''}
          </div>`;
        }).join('')}
        <div class="lab-f2" style="margin-top:12px">
          <label><span>Điểm</span><input type="number" id="cgScore" step="0.25" min="0" max="100" value="${r.score ?? ''}"></label>
          <label><span>Nhận xét chung / theo dòng</span><input id="cgComment" value="${esc(r.comments?.general || '')}" placeholder="VD: Dòng 5 cần kiểm tra lại điều kiện dừng..."></label>
        </div>
        <div class="lab-acts" style="margin-top:10px">
          <button type="button" class="btn min" id="cgPrev" ${selStuIdx <= 0 ? 'disabled' : ''}>← Em trước</button>
          <button type="button" class="btn min" id="cgNext" ${selStuIdx >= data.rows.length - 1 ? 'disabled' : ''}>Em sau →</button>
          <button type="button" class="btn run" id="cgSave">Lưu điểm & nhận xét</button>
          <button type="button" class="btn" id="cgReturn">Trả bài cho học sinh sửa</button>
        </div>
      </div>`;
    }

    drawSubs();
  }

  const routeTab = () => {
    if (activeTab === 'practice') { setOriginalVisible(true); return; }
    if (activeTab === 'saved') {
      setOriginalVisible(true);
      document.querySelector('[data-ltab="files"]')?.click();
      return;
    }
    if (activeTab === 'assigned') {
      if (initLabId) openStudentLab(initLabId);
      else renderStudentList();
      return;
    }
    if (activeTab === 'labs') { renderTeacherLabs(false); return; }
    if (activeTab === 'bank') { renderTeacherLabs(true); return; }
    if (activeTab === 'subs') { renderSubmissionsView(initLabId || null); return; }
  };

  renderBar();
  routeTab();
}

initCodeLab();
