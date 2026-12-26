/* Phòng code EduMax — chạy hoàn toàn trong trình duyệt, máy chủ không chạy mã.
   Python: Pyodide trong Web Worker. SQL: sql.js trong Web Worker.
   HTML/CSS/JS: xem trước trong iframe sandbox, không đọc được dữ liệu EduMax. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const LANGS = { python: 'Python', cpp: 'C++', sql: 'SQL', html: 'HTML/CSS/JS' };
const MODES = { python: 'text/x-python', cpp: 'text/x-c++src', sql: 'text/x-sql', html: 'text/html', css: 'text/css', js: 'text/javascript' };
const EXTS = { py: 'python', sql: 'sql', cpp: 'cpp', c: 'cpp', h: 'cpp', html: 'html', css: 'html', js: 'html' };
const MAX_BYTES = 200 * 1024, MAX_PROJECTS = 100, RUN_TIMEOUT = 5000, OUT_LIMIT = 20000;
const PY_ERR = {
  SyntaxError: 'Lỗi cú pháp: Python không hiểu câu lệnh. Kiểm tra dấu hai chấm, dấu ngoặc và chính tả.',
  IndentationError: 'Lỗi thụt dòng: các dòng trong cùng một khối phải thụt vào giống nhau (thường 4 khoảng trắng).',
  NameError: 'Tên chưa được định nghĩa: kiểm tra chính tả của biến hoặc hàm, hoặc biến chưa được gán giá trị.',
  TypeError: 'Lỗi kiểu dữ liệu: ví dụ cộng số với chữ, hoặc gọi hàm với sai kiểu dữ liệu.',
  ZeroDivisionError: 'Lỗi chia cho 0: không thể chia một số cho 0.',
  IndexError: 'Lỗi chỉ số: vị trí trong danh sách vượt quá số phần tử có sẵn.',
  EOFError: 'Chương trình cần nhập dữ liệu (input()) nhưng ô "Dữ liệu vào" đã hết dòng. Hãy viết sẵn dữ liệu vào rồi chạy lại.',
  ValueError: 'Lỗi giá trị: dữ liệu nhập vào không đúng dạng, ví dụ nhập chữ vào chỗ cần số.'
};
let me = null, lang = 'python', htab = 'html', cm = null, escArmed = false;
let project = null, projects = [], saveTimer = null, running = false, runTimer = null, runStart = 0;
let pyWorker = null, pyState = 'idle'; // idle | loading | ready | dead
let sqlWorker = null, sqlState = 'idle', sqlBytes = null, sqlSample = 'library', sqlDirty = false;
const docs = {};
const blankCode = () => ({ py: '', cpp: '', sql: '', html: '', css: '', js: '' });
const fieldOf = () => lang === 'html' ? htab : lang;
const live = m => { $('#live').textContent = m; };
const fmtTime = ms => (ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây';

/* ---------- IndexedDB: dự án lưu theo từng người dùng ---------- */
let idbP = null;
function idb() {
  if (idbP) return idbP;
  idbP = new Promise((ok, no) => {
    const req = indexedDB.open('edumax-code', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'key' });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  return idbP;
}
const idbTx = (mode, fn) => idb().then(db => new Promise((ok, no) => {
  const tx = db.transaction('projects', mode), st = tx.objectStore('projects');
  const r = fn(st);
  tx.oncomplete = () => ok(r && r.result !== undefined ? r.result : undefined);
  tx.onerror = () => no(tx.error);
}));
const idbPut = p => idbTx('readwrite', st => st.put(p));
const idbDel = key => idbTx('readwrite', st => st.delete(key));
const idbAll = () => idb().then(db => new Promise((ok, no) => {
  const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
  req.onsuccess = () => ok(req.result.filter(p => p.owner === me.username));
  req.onerror = () => no(req.error);
}));
const codeBytes = c => new TextEncoder().encode(JSON.stringify(c || {})).length;

/* ---------- Hộp thoại ---------- */
function dlg({ title, text, field, fieldLabel, okText = 'Đồng ý', value = '' }) {
  const d = $('#dlg');
  $('#dlgTitle').textContent = title;
  $('#dlgText').textContent = text || '';
  $('#dlgFieldWrap').hidden = !field;
  $('#dlgFieldLabel').textContent = fieldLabel || '';
  $('#dlgField').value = value;
  $('#dlgOk').textContent = okText;
  $('#dlgOk').value = 'ok'; // form method=dialog trả về value của nút bấm; nếu không đặt, returnValue sẽ là nhãn nút và onClose không nhận ra là "đồng ý"
  $('#dlgCancel').hidden = false;
  return new Promise(res => {
    const close = v => { d.removeEventListener('close', onClose); res(v); };
    const onClose = () => close(d.returnValue === 'ok' ? (field ? $('#dlgField').value : true) : false);
    d.addEventListener('close', onClose);
    $('#dlgCancel').onclick = () => { d.returnValue = ''; d.close(); };
    d.showModal();
    (field ? $('#dlgField') : $('#dlgOk')).focus();
  });
}
const say = m => { $('#runStatus').textContent = m; live(m); };

/* ---------- Giao diện sáng/tối (chung khóa localStorage với app EduMax) ---------- */
function themePrefs() { try { return JSON.parse(localStorage.getItem('edumax-theme')) || {}; } catch { return {}; } }
function applyTheme() {
  const p = themePrefs();
  document.documentElement.dataset.dark = p.dark ? '1' : '0';
  document.documentElement.dataset.theme = p.theme || 0;
  $('#btnDark').textContent = p.dark ? 'Sáng' : 'Tối';
  if (cm) cm.setOption('theme', p.dark ? 'material-darker' : 'default');
}

/* ---------- Trình soạn mã ---------- */
function buildEditor() {
  for (const [k, mode] of Object.entries(MODES)) docs[k] = CodeMirror.Doc('', mode);
  cm = CodeMirror.fromTextArea($('#editor'), {
    lineNumbers: true, indentUnit: 4, tabSize: 4, indentWithTabs: false,
    autoCloseBrackets: true, matchBrackets: true, styleActiveLine: true,
    lineWrapping: true, theme: themePrefs().dark ? 'material-darker' : 'default',
    extraKeys: {
      'Ctrl-Enter': () => run(),
      'Cmd-Enter': () => run(),
      'Esc': () => { escArmed = true; $('#escHint').hidden = false; },
      'Tab': c => {
        if (escArmed) { escArmed = false; $('#escHint').hidden = true; c.getInputField().blur(); $('#btnRun').focus(); }
        else c.execCommand('insertTab');
      }
    }
  });
  cm.on('change', () => {
    if (!project) return;
    project.code[fieldOf()] = cm.getValue();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveProject, 800);
  });
  cm.on('keydown', () => { escArmed = false; $('#escHint').hidden = true; });
}

/* ---------- Dự án ---------- */
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
function newProject(l, code, name) {
  const n = projects.filter(p => p.lang === l).length + 1;
  return { key: me.username + '::' + newId(), id: newId(), owner: me.username, lang: l, name: name || `Bài ${LANGS[l]} ${n}`, code: { ...blankCode(), ...(code || {}) }, updatedAt: Date.now() };
}
async function saveProject() {
  if (!project) return;
  if (codeBytes(project.code) > MAX_BYTES) { say('Dự án đã vượt 200 KB — hãy xóa bớt mã rồi lưu lại.'); return; }
  project.updatedAt = Date.now();
  try { await idbPut(project); renderProjects(); $('#quota').textContent = `${projects.length}/${MAX_PROJECTS} dự án · tối đa 200 KB mỗi dự án`; }
  catch { say('Không lưu được nháp trên trình duyệt này (bộ nhớ đầy hoặc bị chặn).'); }
}
function openProject(p) {
  if (project) project.code[fieldOf()] = cm.getValue();
  project = p;
  lang = p.lang;
  syncLangUI();
  cm.swapDoc(docs[fieldOf()]);
  cm.setValue(p.code[fieldOf()] || '');
  docs[fieldOf()].clearHistory();
  cm.focus();
  renderProjects();
}
async function loadProjects() {
  projects = await idbAll();
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  const last = projects.find(p => p.lang === 'python');
  project = last || newProject('python');
  if (!last) { await idbPut(project); projects.unshift(project); }
  renderProjects();
}
function renderProjects() {
  const list = projects.filter(p => p.lang === lang);
  $('#projects').innerHTML = list.length ? '' : '<li class="mut sm">Chưa có tệp nào. Mã bạn soạn sẽ tự lưu thành nháp.</li>';
  for (const p of list) {
    const li = document.createElement('li');
    li.className = project && p.id === project.id ? 'on' : '';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'name';
    b.innerHTML = esc(p.name) + '<small>' + new Date(p.updatedAt).toLocaleDateString('vi-VN') + ' · ' + Math.max(1, Math.round(codeBytes(p.code) / 1024)) + ' KB</small>';
    b.onclick = () => openProject(p);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'del'; del.textContent = 'Xóa'; del.setAttribute('aria-label', 'Xóa ' + p.name);
    del.onclick = async () => {
      if (!await dlg({ title: 'Xóa dự án?', text: `"${p.name}" sẽ bị xóa khỏi trình duyệt này.`, okText: 'Xóa' })) return;
      await idbDel(p.key);
      projects = projects.filter(x => x.id !== p.id);
      if (project && project.id === p.id) { project = null; await loadProjects(); setLang(lang); }
      renderProjects();
    };
    li.append(b, del);
    $('#projects').append(li);
  }
  $('#quota').textContent = `${projects.length}/${MAX_PROJECTS} dự án · tối đa 200 KB mỗi dự án`;
}

/* ---------- Ngôn ngữ ---------- */
function syncLangUI() {
  $$('.langs [data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  $('#htmlTabs').hidden = lang !== 'html';
  $('#cppNote').hidden = lang !== 'cpp';
  $('#stdinBox').hidden = lang !== 'python';
  $('#sqlBox').hidden = lang !== 'sql';
  $('#viewBox').hidden = lang !== 'html';
  $('#btnRun').disabled = lang === 'cpp';
  $('#btnRun').innerHTML = lang === 'html' ? 'Xem trước <kbd>Ctrl+Enter</kbd>' : 'Chạy <kbd>Ctrl+Enter</kbd>';
  $$('#htmlTabs [data-htab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.htab === htab)));
  cm.setOption('indentUnit', lang === 'python' ? 4 : 2);
  cm.setOption('tabSize', lang === 'python' ? 4 : 2);
  renderExamples();
}
async function setLang(l) {
  if (project) { project.code[fieldOf()] = cm.getValue(); await saveProject(); }
  lang = l;
  const last = projects.filter(p => p.lang === l).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  project = last || newProject(l);
  if (!last) { await idbPut(project); projects.unshift(project); }
  syncLangUI();
  cm.swapDoc(docs[fieldOf()]);
  cm.setValue(project.code[fieldOf()] || '');
  docs[fieldOf()].clearHistory();
  renderProjects();
  if (l === 'sql') ensureSql(false);
}
function setHtab(t) {
  if (project) project.code[fieldOf()] = cm.getValue();
  htab = t;
  syncLangUI();
  cm.swapDoc(docs[t]);
  cm.setValue(project.code[t] || '');
  docs[t].clearHistory();
  cm.focus();
}

/* ---------- Ví dụ ---------- */
function renderExamples() {
  const box = $('#exList');
  box.innerHTML = '';
  const h = document.createElement('h3');
  h.textContent = 'Ví dụ ' + LANGS[lang];
  box.append(h);
  for (const ex of CODE_EXAMPLES[lang] || []) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'exitem';
    b.innerHTML = '<b>' + esc(ex.title) + '</b><span>' + esc(ex.desc) + '</span>';
    b.onclick = () => showExample(ex);
    box.append(b);
  }
  const p = document.createElement('p');
  p.className = 'mut sm';
  p.textContent = lang === 'cpp' ? 'C++ đang được chuẩn bị, sẽ chạy được ở giai đoạn 5.' : 'Bấm một ví dụ để mở vào trình soạn.';
  box.append(p);
}
async function showExample(ex) {
  const code = lang === 'html' ? { html: ex.html || '', css: ex.css || '', js: ex.js || '' } : { [lang]: ex.code || '' };
  const p = newProject(lang, code, 'Ví dụ: ' + ex.title);
  if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 dự án. Hãy xóa bớt dự án cũ trước.'); return; }
  if (project) project.code[fieldOf()] = cm.getValue();
  project = p;
  await idbPut(p);
  projects.unshift(p);
  syncLangUI();
  cm.swapDoc(docs[fieldOf()]);
  cm.setValue(project.code[fieldOf()] || '');
  docs[fieldOf()].clearHistory();
  renderProjects();
  const d = $('#exDetail');
  d.hidden = false;
  d.innerHTML = '<h3>' + esc(ex.title) + '</h3><p class="mut sm">' + esc(ex.desc) + '</p><div class="try"><b>Thử sửa</b>' + esc(ex.try) + '</div>';
  if (innerWidth <= 900) setMtab('code');
  cm.focus();
}

/* ---------- Chạy ---------- */
function setRunning(on) {
  running = on;
  $('#btnRun').disabled = on || lang === 'cpp';
  $('#btnStop').disabled = !on;
}
function showProgress(done, total, label) {
  const w = $('#progress');
  if (total == null) { w.hidden = true; return; }
  w.hidden = false;
  $('#progressFill').style.width = Math.min(100, Math.round(done / total * 100)) + '%';
  $('#progressText').textContent = (label || 'Đang tải') + ' — ' + Math.round(done / 1024) + '/' + Math.round(total / 1024) + ' KB';
}
function outHtml(html) { $('#output').innerHTML = html; }
function outText(t, cls) {
  const pre = $('#output');
  pre.textContent = '';
  const s = document.createElement('span');
  if (cls) s.className = cls;
  s.textContent = t;
  pre.append(s);
}
function killWorker(which) {
  if (which === 'py' && pyWorker) { pyWorker.terminate(); pyWorker = null; pyState = 'dead'; }
  if (which === 'sql' && sqlWorker) { sqlWorker.terminate(); sqlWorker = null; sqlState = 'dead'; }
  setRunning(false);
  showProgress();
}
async function run() {
  if (running) return;
  if (lang === 'cpp') return;
  if (lang === 'html') { renderPreview(); return; }
  if (project) project.code[fieldOf()] = cm.getValue();
  if (lang === 'python') return runPython();
  if (lang === 'sql') return runSql();
}
function pyExplain(err) {
  if (/__TOO_MUCH_OUTPUT__/.test(err)) return 'Chương trình in quá nhiều (giới hạn ' + OUT_LIMIT.toLocaleString('vi-VN') + ' ký tự), đã dừng lại.';
  const m = /(\w+Error)\s*:/.exec(err);
  return m && PY_ERR[m[1]] ? PY_ERR[m[1]] : '';
}
function runPython() {
  const code = cm.getValue();
  if (!code.trim()) { outText('Chưa có mã để chạy.', 'err'); return; }
  setRunning(true);
  $('#sqlOut').innerHTML = '';
  outText('');
  say('Đang tải Python…');
  runStart = Date.now();
  const stdin = $('#stdin').value;
  const to = () => {
    killWorker('py');
    outText('Chương trình chạy quá 5 giây, đã dừng lại. Trang vẫn hoạt động bình thường — hãy kiểm tra vòng lặp của bạn.', 'err');
    say('Đã dừng vì chạy quá 5 giây.');
  };
  const onMsg = e => {
    const d = e.data || {};
    if (d.type === 'progress') { showProgress(d.done, d.total, 'Đang tải Python'); return; }
    if (d.type === 'ready') { showProgress(); pyState = 'ready'; if (pyWorker) pyWorker._resolveReady && pyWorker._resolveReady(true); return; }
    if (d.type === 'done' || d.type === 'error') {
      if (pyState === 'loading') { if (pyWorker) pyWorker._resolveReady && pyWorker._resolveReady(false); return; }
      clearTimeout(runTimer);
      setRunning(false);
      showProgress();
      const dur = fmtTime(Date.now() - runStart);
      if (d.type === 'done') {
        outText((d.out || '') + (d.out && !d.out.endsWith('\n') ? '\n' : '') + '— Chạy xong trong ' + dur + '.', 'ok');
        say('Chạy xong trong ' + dur + '.');
      } else {
        const pre = $('#output');
        pre.textContent = '';
        if (d.out) { const o = document.createElement('span'); o.textContent = d.out; pre.append(o); }
        const er = document.createElement('span');
        er.className = 'err';
        er.textContent = (d.out ? '\n' : '') + d.error;
        pre.append(er);
        const ex = pyExplain(d.error);
        if (ex) { const x = document.createElement('div'); x.className = 'err'; x.style.cssText = 'font-weight:400;margin-top:8px'; x.textContent = 'Gợi ý: ' + ex; pre.append(x); }
        say('Chương trình báo lỗi.');
      }
      if (innerWidth <= 900) setMtab('out');
    }
  };
  const start = async () => {
    if (!pyWorker) {
      pyState = 'loading';
      pyWorker = new Worker('/code/py-worker.js');
      pyWorker.onmessage = onMsg;
      pyWorker.onerror = () => { killWorker('py'); outText('Không khởi động được Python. Hãy tải lại trang và thử lại.', 'err'); };
      const ready = new Promise(res => { pyWorker._resolveReady = res; });
      pyWorker.postMessage({ type: 'init' });
      const ok = await Promise.race([ready, new Promise(r => setTimeout(() => r(false), 60000))]);
      if (!ok) { killWorker('py'); setRunning(false); outText('Không tải được Python trong 60 giây. Hãy kiểm tra mạng rồi thử lại.', 'err'); return; }
    }
    say('Đang chạy Python…');
    runStart = Date.now();
    runTimer = setTimeout(to, RUN_TIMEOUT);
    pyWorker.postMessage({ type: 'run', code, stdin });
  };
  start().catch(err => { clearTimeout(runTimer); setRunning(false); outText('Không chạy được Python: ' + err.message, 'err'); });
}
async function ensureSql(showProg) {
  if (sqlWorker && sqlState === 'ready') return true;
  if (!sqlWorker) {
    sqlState = 'loading';
    sqlWorker = new Worker('/code/sql-worker.js');
    sqlWorker.onmessage = e => {
      const d = e.data || {};
      if (d.type === 'progress' && showProg) showProgress(d.done, d.total, 'Đang tải SQLite');
      if (d.type === 'ready') { sqlState = 'ready'; showProgress(); renderSchema(d.schema); }
      if (d.type === 'error') { sqlState = 'dead'; showProgress(); say('Không khởi động được SQLite: ' + d.error); }
    };
    sqlWorker.onerror = () => { sqlState = 'dead'; showProgress(); say('Không khởi động được SQLite. Hãy tải lại trang.'); };
    sqlWorker.postMessage({ type: 'init', bytes: sqlBytes });
  }
  return true;
}
function runSql() {
  const sql = cm.getValue();
  if (!sql.trim()) { outText('Chưa có câu lệnh SQL để chạy.', 'err'); return; }
  setRunning(true);
  $('#sqlOut').innerHTML = '';
  outText('');
  say('Đang tải SQLite…');
  const to = () => {
    killWorker('sql');
    outText('Truy vấn chạy quá 5 giây, đã dừng lại. Trang vẫn hoạt động bình thường — hãy kiểm tra câu lệnh của bạn (ví dụ vòng lặp đệ quy không có điểm dừng).', 'err');
    say('Đã dừng vì chạy quá 5 giây.');
  };
  const onMsg = e => {
    const d = e.data || {};
    if (d.type === 'progress') { showProgress(d.done, d.total, 'Đang tải SQLite'); return; }
    if (d.type === 'done') {
      clearTimeout(runTimer);
      setRunning(false);
      showProgress();
      if (d.bytes) sqlBytes = d.bytes;
      if (d.reset) { sqlDirty = false; say('Đã khôi phục dữ liệu mẫu.'); }
      else if ((d.results || []).length) sqlDirty = true;
      if (d.schema) renderSchema(d.schema);
      renderSqlResults(d);
      say((d.reset ? 'Đã khôi phục dữ liệu mẫu. ' : '') + 'Chạy xong trong ' + fmtTime(Date.now() - runStart) + '.');
      if (innerWidth <= 900) setMtab('out');
      return;
    }
    if (d.type === 'error') {
      clearTimeout(runTimer);
      setRunning(false);
      showProgress();
      outText('Lỗi SQL: ' + d.error, 'err');
      say('Truy vấn báo lỗi.');
    }
  };
  const go = async () => {
    await ensureSql(true);
    const waitReady = () => new Promise(res => {
      if (sqlState === 'ready') return res(true);
      const iv = setInterval(() => { if (sqlState === 'ready') { clearInterval(iv); res(true); } if (sqlState === 'dead') { clearInterval(iv); res(false); } }, 100);
      setTimeout(() => { clearInterval(iv); res(sqlState === 'ready'); }, 30000);
    });
    if (!await waitReady()) { setRunning(false); outText('Không khởi động được SQLite. Hãy tải lại trang và thử lại.', 'err'); return; }
    sqlWorker.onmessage = onMsg;
    say('Đang chạy SQL…');
    runStart = Date.now();
    runTimer = setTimeout(to, RUN_TIMEOUT);
    sqlWorker.postMessage({ type: 'run', sql });
  };
  go().catch(err => { clearTimeout(runTimer); setRunning(false); outText('Không chạy được SQL: ' + err.message, 'err'); });
}
function renderSqlResults(d) {
  const box = $('#sqlOut');
  box.innerHTML = '';
  const sets = d.results || [];
  if (!sets.length) {
    outText('Đã chạy xong. Số dòng thay đổi: ' + (d.changed ?? 0) + '.', 'ok');
    return;
  }
  for (const s of sets) {
    const wrap = document.createElement('div');
    wrap.className = 'tw';
    const rows = s.values || [];
    const shown = rows.slice(0, 200);
    const note = rows.length > 200 ? '<p class="mut sm">Chỉ hiện 200 dòng đầu trong tổng số ' + rows.length + ' dòng.</p>' : '';
    wrap.innerHTML = '<table><thead><tr>' + (s.columns || []).map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
      shown.map(r => '<tr>' + r.map(v => '<td>' + esc(v === null ? 'NULL' : v) + '</td>').join('') + '</tr>').join('') + '</tbody></table>' + note;
    box.append(wrap);
  }
  outText('Trả về ' + sets.reduce((a, s) => a + (s.values || []).length, 0) + ' dòng.', 'ok');
}
function renderSchema(schema) {
  const box = $('#schema');
  if (!schema) { box.innerHTML = ''; return; }
  box.innerHTML = '<h3 class="sm" style="margin:12px 0 6px">Sơ đồ bảng</h3>' + schema.map(t => {
    const fks = Object.fromEntries((t.fks || []).map(f => [f.from, f]));
    return '<table><thead><tr><th colspan="3">' + esc(t.table) + '</th></tr></thead><tbody>' +
      t.cols.map(c => '<tr><td>' + esc(c.name) + (c.pk ? ' <span class="pk">Khóa chính</span>' : '') + (fks[c.name] ? ' <span class="fk">→ ' + esc(fks[c.name].table) + '(' + esc(fks[c.name].to) + ')</span>' : '') + '</td><td>' + esc(c.type || '') + '</td></tr>').join('') +
      '</tbody></table>';
  }).join('');
}

/* ---------- HTML/CSS/JS: xem trước trong iframe sandbox ----------
 * Không dùng srcdoc/blob: tài liệu nạp qua đó KẾ THỪA CSP của trang cha
 * (script-src 'self' 'wasm-unsafe-eval', không unsafe-inline) nên mọi
 * <script> nội tuyến trong khung xem trước đều bị chặn. Khung xem trước
 * là một trang riêng (/code/preview.html) được tải bằng điều hướng thường,
 * nhận CSP_PREVIEW riêng từ máy chủ và nhận mã qua postMessage. */
let previewReady = false;
function renderPreview() {
  const html = project.code.html || '', css = project.code.css || '', js = project.code.js || '';
  $('#consoleOut').innerHTML = '';
  $('#consoleBox').hidden = false;
  $('#previewWrap').hidden = false;
  $('#previewWrap').classList.toggle('phone', $('#viewSel').value === 'phone');
  const frame = $('#preview');
  const send = () => { try { frame.contentWindow.postMessage({ type: 'preview', html, css, js }, '*'); } catch (e) {} };
  if (previewReady) send();
  else {
    if (!frame.getAttribute('src')) frame.src = '/code/preview.html';
    frame.addEventListener('load', () => { previewReady = true; send(); }, { once: true });
  }
  say('Đã xem trước trang web.');
  if (innerWidth <= 900) setMtab('out');
}

/* ---------- Kéo đổi độ rộng cột ---------- */
function grip(el, cssVar, min, max, isLeft) {
  const move = e => {
    const r = $('#layout').getBoundingClientRect();
    let v = isLeft ? e.clientX - r.left : r.right - e.clientX;
    v = Math.max(min, Math.min(max, v));
    document.documentElement.style.setProperty(cssVar, v + 'px');
  };
  const up = () => { el.classList.remove('dragging'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); try { localStorage.setItem('edumax-code-' + cssVar, document.documentElement.style.getPropertyValue(cssVar)); } catch {} };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  el.addEventListener('keydown', e => {
    const cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || (isLeft ? 264 : 400);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const d = (e.key === 'ArrowRight' ? 1 : -1) * (isLeft ? 1 : -1) * 20;
      document.documentElement.style.setProperty(cssVar, Math.max(min, Math.min(max, cur + d)) + 'px');
    }
  });
}

/* ---------- Tab trên điện thoại ---------- */
function setMtab(t) {
  $('#layout').dataset.mtab = t;
  $$('.mtabs [data-mtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mtab === t)));
  if (t === 'code') setTimeout(() => cm.refresh(), 30);
}

/* ---------- Khởi động ---------- */
async function init() {
  applyTheme();
  try {
    const r = await fetch('/api/me', { method: 'POST', headers: { 'X-EduMax': '1', 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) { location.href = '/#/dang-nhap'; return; }
    me = await r.json();
    if (me.status !== 'active' || me.must) { location.href = '/#/'; return; }
  } catch { location.href = '/#/dang-nhap'; return; }
  $('#meName').textContent = me.name + ' · ' + ({ s: 'Học sinh', t: 'Giáo viên', a: 'Quản trị viên' }[me.role[0]] || '');
  buildEditor();
  try {
    const lw = localStorage.getItem('edumax-code---lw'), rw = localStorage.getItem('edumax-code---rw');
    if (lw) document.documentElement.style.setProperty('--lw', lw);
    if (rw) document.documentElement.style.setProperty('--rw', rw);
  } catch {}
  grip($('#gripL'), '--lw', 200, 480, true);
  grip($('#gripR'), '--rw', 300, 640, false);
  $$('.langs [data-lang]').forEach(b => b.addEventListener('click', () => { if (b.dataset.lang !== lang) setLang(b.dataset.lang); }));
  $$('#htmlTabs [data-htab]').forEach(b => b.addEventListener('click', () => setHtab(b.dataset.htab)));
  $$('.mtabs [data-mtab]').forEach(b => b.addEventListener('click', () => setMtab(b.dataset.mtab)));
  $$('.ltabs [data-ltab]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.ltab;
    $$('.ltabs [data-ltab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('#exList').hidden = t !== 'ex';
    $('#fileList').hidden = t !== 'files';
  }));
  $('#btnRun').addEventListener('click', run);
  $('#btnStop').addEventListener('click', () => {
    clearTimeout(runTimer);
    if (lang === 'python') { killWorker('py'); outText('Đã dừng chương trình.', 'err'); }
    if (lang === 'sql') { killWorker('sql'); outText('Đã dừng truy vấn.', 'err'); }
    say('Đã dừng.');
  });
  $('#btnDark').addEventListener('click', () => {
    const p = { ...themePrefs(), dark: !themePrefs().dark };
    try { localStorage.setItem('edumax-theme', JSON.stringify(p)); } catch {}
    applyTheme();
  });
  const setFs = d => {
    const cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--cm-fs')) || 15;
    const v = Math.max(12, Math.min(20, cur + d));
    document.documentElement.style.setProperty('--cm-fs', v + 'px');
    cm.refresh();
  };
  $('#btnFontDown').addEventListener('click', () => setFs(-1));
  $('#btnFontUp').addEventListener('click', () => setFs(1));
  $('#btnNew').addEventListener('click', async () => {
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 dự án. Hãy xóa bớt dự án cũ trước.'); return; }
    if (project) project.code[fieldOf()] = cm.getValue();
    project = newProject(lang);
    await idbPut(project);
    projects.unshift(project);
    cm.swapDoc(docs[fieldOf()]);
    cm.setValue('');
    docs[fieldOf()].clearHistory();
    renderProjects();
    cm.focus();
  });
  $('#btnDup').addEventListener('click', async () => {
    if (!project) return;
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 dự án. Hãy xóa bớt dự án cũ trước.'); return; }
    const p = { ...structuredClone(project), id: newId(), key: me.username + '::' + newId(), name: project.name + ' (bản sao)', updatedAt: Date.now() };
    project = p;
    await idbPut(p);
    projects.unshift(p);
    renderProjects();
    say('Đã nhân bản thành "' + p.name + '".');
  });
  $('#btnRename').addEventListener('click', async () => {
    if (!project) return;
    const name = await dlg({ title: 'Đổi tên dự án', field: true, fieldLabel: 'Tên mới', value: project.name, okText: 'Đổi tên' });
    if (!name || !String(name).trim()) return;
    project.name = String(name).trim().slice(0, 80);
    await saveProject();
  });
  $('#btnDownload').addEventListener('click', () => {
    if (!project) return;
    project.code[fieldOf()] = cm.getValue();
    const c = project.code;
    let name, text, type = 'text/plain';
    if (lang === 'python') { name = project.name + '.py'; text = c.py; }
    else if (lang === 'cpp') { name = project.name + '.cpp'; text = c.cpp; }
    else if (lang === 'sql') { name = project.name + '.sql'; text = c.sql; }
    else { name = project.name + '.html'; text = '<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<title>' + project.name.replace(/[<>&]/g, '') + '</title>\n<style>\n' + c.css + '\n</style>\n</head>\n<body>\n' + c.html + '\n<script>\n' + c.js + '\n</script>\n</body>\n</html>\n'; type = 'text/html'; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#btnOpen').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_BYTES) { say('Tệp quá 200 KB, không mở được.'); return; }
    const ext = f.name.split('.').pop().toLowerCase();
    const l = EXTS[ext];
    if (!l) { say('Chỉ mở được tệp .py, .sql, .html, .cpp, .css, .js.'); return; }
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 dự án. Hãy xóa bớt dự án cũ trước.'); return; }
    const text = await f.text();
    const code = {};
    if (l === 'html' && ext === 'css') code.css = text;
    else if (l === 'html' && ext === 'js') code.js = text;
    else if (l === 'html') code.html = text;
    else code[l] = text;
    if (project) project.code[fieldOf()] = cm.getValue();
    project = newProject(l, code, f.name.replace(/\.[^.]+$/, ''));
    await idbPut(project);
    projects.unshift(project);
    lang = l;
    syncLangUI();
    cm.swapDoc(docs[fieldOf()]);
    cm.setValue(project.code[fieldOf()] || '');
    docs[fieldOf()].clearHistory();
    renderProjects();
    say('Đã mở ' + f.name + '.');
  });
  $('#sampleSel').addEventListener('change', async e => {
    const v = e.target.value;
    if (v === sqlSample) return;
    if (sqlDirty && !await dlg({ title: 'Đổi cơ sở dữ liệu mẫu?', text: 'Dữ liệu bạn đã thay đổi trong mẫu hiện tại sẽ mất. Dữ liệu mẫu mới sẽ được tạo lại từ đầu.', okText: 'Đổi mẫu' })) { e.target.value = sqlSample; return; }
    sqlSample = v;
    sqlBytes = null;
    sqlDirty = false;
    killWorker('sql');
    sqlState = 'idle';
    $('#sqlOut').innerHTML = '';
    outText('');
    await ensureSql(true);
    say('Đã chuyển sang cơ sở dữ liệu mẫu ' + CODE_SAMPLES[v].name + '.');
  });
  $('#btnResetDb').addEventListener('click', async () => {
    if (!await dlg({ title: 'Khôi phục dữ liệu mẫu?', text: 'Mọi thay đổi bạn đã làm trên cơ sở dữ liệu mẫu sẽ mất.', okText: 'Khôi phục' })) return;
    setRunning(true);
    say('Đang khôi phục dữ liệu mẫu…');
    const onMsg = e => {
      const d = e.data || {};
      if (d.type === 'progress') { showProgress(d.done, d.total, 'Đang tải SQLite'); return; }
      if (d.type === 'done' && d.reset) {
        setRunning(false);
        showProgress();
        if (d.bytes) sqlBytes = d.bytes;
        sqlDirty = false;
        if (d.schema) renderSchema(d.schema);
        outText('Đã khôi phục dữ liệu mẫu ' + CODE_SAMPLES[sqlSample].name + '.', 'ok');
        say('Đã khôi phục dữ liệu mẫu.');
      }
      if (d.type === 'error') { setRunning(false); showProgress(); outText('Không khôi phục được: ' + d.error, 'err'); }
    };
    const go = async () => {
      await ensureSql(true);
      sqlWorker.onmessage = onMsg;
      sqlWorker.postMessage({ type: 'reset', sample: sqlSample });
    };
    go().catch(err => { setRunning(false); outText('Không khôi phục được: ' + err.message, 'err'); });
  });
  $('#viewSel').addEventListener('change', () => { if (lang === 'html') renderPreview(); });
  $('#stdin').addEventListener('input', () => {});
  addEventListener('message', e => {
    if (e.source !== $('#preview').contentWindow || !e.data || !e.data.edumaxConsole) return;
    const box = $('#consoleOut');
    const line = document.createElement('div');
    if (e.data.level === 'error') line.className = 'cerr';
    if (e.data.level === 'warn') line.className = 'cwarn';
    line.textContent = (e.data.level === 'log' ? '' : '[' + e.data.level + '] ') + e.data.text;
    box.append(line);
    box.scrollTop = box.scrollHeight;
  });
  await loadProjects();
  syncLangUI();
  cm.swapDoc(docs[fieldOf()]);
  cm.setValue(project.code[fieldOf()] || '');
  renderExamples();
  setMtab('code');
  if (lang === 'sql') ensureSql(false);
}
init();
