/* Phòng code EduMax v2 — CodeMirror 6, lưu bài theo tài khoản trên máy chủ,
   Python chạy bằng Pyodide trong Web Worker, SQL bằng sql.js, HTML xem
   trước trong iframe sandbox. Mã chỉ chạy trong trình duyệt, máy chủ
   không chạy mã học sinh. */
import { createCodeEditor } from '/vendor/codemirror6/codemirror6.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const LANGS = { python: 'Python', sql: 'SQL', html: 'HTML/CSS/JS' };
const FILE_NAMES = { python: 'main.py', sql: 'query.sql', html: 'index.html', css: 'style.css', js: 'script.js', cpp: 'main.cpp' };
const MAX_BYTES = 200 * 1024, MAX_PROJECTS = 100, RUN_TIMEOUT = 10000, OUT_LIMIT = 1000000;
const PY_ERR = {
  SyntaxError: 'Lỗi cú pháp: Python không hiểu câu lệnh. Kiểm tra dấu hai chấm, dấu ngoặc và chính tả.',
  IndentationError: 'Lỗi thụt dòng: các dòng trong cùng một khối phải thụt vào giống nhau (thường 4 khoảng trắng).',
  NameError: 'Tên chưa được định nghĩa: kiểm tra chính tả của biến hoặc hàm, hoặc biến chưa được gán giá trị.',
  TypeError: 'Lỗi kiểu dữ liệu: ví dụ cộng số với chữ, hoặc gọi hàm với sai kiểu dữ liệu.',
  ValueError: 'Lỗi giá trị: dữ liệu nhập vào không đúng dạng, ví dụ nhập chữ vào chỗ cần số.',
  IndexError: 'Lỗi chỉ số: vị trí trong danh sách vượt quá số phần tử có sẵn.',
  ZeroDivisionError: 'Lỗi chia cho 0: không thể chia một số cho 0.',
};
const TEMPLATES = {
  python: 'print("Xin chào Việt Nam!")\nprint("Mình đang học Python ở Phòng code.")\n',
  sql: '-- Viết câu lệnh SQL ở đây, rồi bấm Chạy.\nSELECT * FROM Sach;\n',
  html: '<h1>Xin chào!</h1>\n<p>Trang web đầu tiên của mình.</p>\n',
  css: 'body { font-family: sans-serif; padding: 16px; }\nh1 { color: #0154AB; }\n',
  js: 'console.log("Xin chào!");\n',
};
let me = null, lang = 'python', htab = 'html', editor = null, escArmed = false;
let project = null, projects = [], saveTimer = null, prefsTimer = null, running = false, runTimer = null, runStart = 0;
let pyWorker = null, pyState = 'idle'; // idle | loading | ready | dead
let sqlWorker = null, sqlState = 'idle', sqlBytes = null, sqlSample = 'library', sqlDirty = false;
let online = navigator.onLine;
const live = m => { $('#live').textContent = m; };
const fmtTime = ms => (ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây';
const codeBytes = c => new TextEncoder().encode(JSON.stringify(c || {})).length;

/* ---------- Gọi API EduMax ---------- */
async function api(name, body = {}) {
  const r = await fetch('/api/' + name, { method: 'POST', headers: { 'X-EduMax': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
  return j;
}

/* ---------- IndexedDB v2: bộ đệm ngoại tuyến + hàng đợi đồng bộ ---------- */
let idbP = null;
function idb() {
  if (idbP) return idbP;
  idbP = new Promise((ok, no) => {
    const req = indexedDB.open('edumax-code-v2', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('projects', { keyPath: 'id' }); req.result.createObjectStore('meta', { keyPath: 'key' }); };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  return idbP;
}
const idbTx = (store, mode, fn) => idb().then(db => new Promise((ok, no) => {
  const tx = db.transaction(store, mode), st = tx.objectStore(store);
  const r = fn(st);
  tx.oncomplete = () => ok(r && r.result !== undefined ? r.result : undefined);
  tx.onerror = () => no(tx.error);
}));
const idbPutProject = p => idbTx('projects', 'readwrite', st => st.put(p));
const idbDelProject = id => idbTx('projects', 'readwrite', st => st.delete(id));
const idbAllProjects = () => idbTx('projects', 'readonly', st => st.getAll());
const idbPutMeta = (key, value) => idbTx('meta', 'readwrite', st => st.put({ key, value }));
const idbGetMeta = key => idbTx('meta', 'readonly', st => st.get(key)).then(r => r?.value);

/* Chuyển bài cũ (IndexedDB v1 'edumax-code', chỉ lưu trên trình duyệt) lên
   máy chủ — chạy một lần cho mỗi tài khoản, giữ nguyên kho cũ làm dự phòng. */
async function migrateOld() {
  try {
    if (await idbGetMeta('migrated:' + me.username)) return;
    const old = await new Promise(res => {
      const q = indexedDB.open('edumax-code', 1);
      // Hồ sơ chưa từng mở Phòng code v1: kho được tạo mới, TRỐNG, không có
      // store 'projects' — gọi transaction() sẽ ném NotFoundError và treo
      // luôn lời hứa (init await mãi, danh sách bài trên máy chủ không tải).
      q.onsuccess = () => {
        try {
          if (!q.result.objectStoreNames.contains('projects')) { res([]); return; }
          const tx = q.result.transaction('projects', 'readonly'); const r = tx.objectStore('projects').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]);
        } catch { res([]); }
      };
      q.onerror = () => res([]);
    });
    const mine = old.filter(p => p.owner === me.username);
    if (!mine.length) { await idbPutMeta('migrated:' + me.username, 1); return; }
    // Lấy danh sách trên máy chủ để không chuyển trùng (theo id và theo tên+ngôn ngữ).
    let have = new Set(), haveNames = new Set();
    try { const rows = await api('codeList'); have = new Set(rows.map(p => p.id)); haveNames = new Set(rows.map(p => p.lang + '::' + p.name)); } catch { /* mất mạng: thử lại lần sau */ }
    let moved = 0;
    for (const p of mine) {
      if (have.has(p.id) || haveNames.has(p.lang + '::' + p.name)) continue;
      try {
        const code = normCode(p.code); // chuẩn hóa khóa v1 ('py' → 'python') trước khi đưa lên máy chủ
        await api('codeSave', { id: p.id, lang: p.lang, name: p.name, code, stdin: '' });
        await idbPutProject({ id: p.id, lang: p.lang, name: p.name, code, stdin: '', updatedAt: p.updatedAt || Date.now(), pendingSync: 0 });
        moved++;
      } catch { /* bài nào lỗi thì để lại kho cũ, không chặn bài khác */ }
    }
    await idbPutMeta('migrated:' + me.username, 1);
    if (moved) { projects = await listProjects(); renderProjects(); say(`Đã chuyển ${moved} bài cũ của bạn lên máy chủ.`); }
  } catch { /* không có mạng hoặc kho cũ trống thì bỏ qua, thử lại lần sau */ }
}

/* ---------- Hộp thoại ---------- */
function dlg({ title, text, field, fieldLabel, okText = 'Đồng ý', value = '' }) {
  const d = $('#dlg');
  $('#dlgTitle').textContent = title;
  $('#dlgText').textContent = text || '';
  $('#dlgFieldWrap').hidden = !field;
  $('#dlgFieldLabel').textContent = fieldLabel || '';
  $('#dlgField').value = value;
  $('#dlgOk').textContent = okText;
  $('#dlgOk').value = 'ok';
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
const say = m => { $('#runState').textContent = m; live(m); };
const saySave = (m, cls) => { const el = $('#saveState'); el.textContent = m; el.className = 'mut sm ' + (cls || ''); };

/* ---------- Giao diện sáng/tối (chung khóa localStorage với app EduMax) ---------- */
function themePrefs() { try { return JSON.parse(localStorage.getItem('edumax-theme')) || {}; } catch { return {}; } }
function applyTheme() {
  const p = themePrefs();
  document.documentElement.dataset.dark = p.dark ? '1' : '0';
  document.documentElement.dataset.theme = p.theme || 0;
  $('#btnDark').textContent = p.dark ? 'Sáng' : 'Tối';
  if (editor) editor.setDark(!!p.dark);
}

/* ---------- Trình soạn mã (CodeMirror 6) ---------- */
function buildEditor() {
  editor = createCodeEditor($('#editor'), {
    lang, value: '', dark: !!themePrefs().dark, fontSize: prefs.font || 15, tabSize: lang === 'python' ? 4 : 2,
    onChange: () => { if (!project) return; project.code[fieldOf()] = editor.getValue(); scheduleSave(); },
    onRun: () => run(),
    onSave: () => saveNow(),
    onEsc: armed => { escArmed = armed; $('#escHint').hidden = !armed; },
    onLeave: () => $('#btnRun').focus(),
  });
}

/* ---------- Lựa chọn riêng theo tài khoản (tab, tỉ lệ khung, cỡ chữ) ---------- */
let prefs = { tab: 'python', splitL: null, splitR: null, font: 15 };
function localPrefsKey() { return 'edumax-code-v2-prefs:' + (me ? me.username : ''); }
function readLocalPrefs() { try { return JSON.parse(localStorage.getItem(localPrefsKey())) || {}; } catch { return {}; } }
async function loadPrefs() {
  let p = {};
  try { p = await api('codePrefs'); } catch { /* mất mạng: dùng bản lưu trên máy */ }
  const local = readLocalPrefs();
  prefs = { tab: p.tab || local.tab || 'python', splitL: p.splitL ?? local.splitL ?? null, splitR: p.splitR ?? local.splitR ?? null, font: p.font ?? local.font ?? 15 };
  try { localStorage.setItem(localPrefsKey(), JSON.stringify(prefs)); } catch {}
  if (prefs.splitL) document.documentElement.style.setProperty('--lw', prefs.splitL + 'px');
  if (prefs.splitR) document.documentElement.style.setProperty('--rw', prefs.splitR + 'px');
  document.documentElement.style.setProperty('--cm-fs', prefs.font + 'px');
}
function savePrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(async () => {
    try { localStorage.setItem(localPrefsKey(), JSON.stringify(prefs)); } catch {}
    try { await api('codeSavePrefs', { tab: prefs.tab, splitL: prefs.splitL, splitR: prefs.splitR, font: prefs.font }); } catch { /* mất mạng: đã lưu trên máy, đồng bộ ở lần sau */ }
  }, 500);
}

/* ---------- Dự án ("Bài của em") — lưu trên máy chủ, bộ đệm khi mất mạng ---------- */
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const blankCode = () => ({ python: '', sql: '', html: '', css: '', js: '' });
// Bản cũ (v1) lưu mã Python dưới khóa 'py' (và 'cpp' cho C++); bản v2 dùng
// khóa 'python'. Chuẩn hóa khi đọc để bài cũ không bị "mất" (mở ra trống
// vì khóa 'py' không còn được đọc). Ưu tiên nội dung 'python' nếu đã có.
function normCode(c) {
  const code = { ...blankCode(), ...(c || {}) };
  if ((code.python == null || code.python === '') && typeof code.py === 'string' && code.py !== '') code.python = code.py;
  delete code.py; delete code.cpp;
  return code;
}
const fieldOf = () => lang === 'html' ? htab : lang;
const fileNameOf = () => FILE_NAMES[fieldOf()] || 'main.py';
function newProject(l, code, name) {
  const n = projects.filter(p => p.lang === l).length + 1;
  return { id: newId(), lang: l, name: name || `Bài ${LANGS[l]} ${n}`, code: normCode(code), stdin: '', updatedAt: Date.now() };
}
async function listProjects() {
  try {
    const rows = await api('codeList');
    for (const r of rows) await idbPutProject({ id: r.id, lang: r.lang, name: r.name, code: null, stdin: '', updatedAt: r.updated, pendingSync: 0 });
    return rows.map(r => ({ id: r.id, lang: r.lang, name: r.name, updatedAt: r.updated, bytes: r.bytes }));
  } catch {
    const cached = await idbAllProjects();
    return cached.filter(p => p.code).map(p => ({ id: p.id, lang: p.lang, name: p.name, updatedAt: p.updatedAt, bytes: codeBytes(p.code) }));
  }
}
function scheduleSave() {
  saySave('Đang soạn…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 2000);
}
async function saveNow() {
  if (!project) return;
  clearTimeout(saveTimer);
  project.code[fieldOf()] = editor.getValue();
  project.stdin = $('#stdin').value;
  if (codeBytes(project.code) > MAX_BYTES) { saySave('Bài đã vượt 200 KB — hãy xóa bớt mã rồi lưu lại.', 'warn'); return; }
  project.updatedAt = Date.now();
  saySave('Đang lưu…');
  try {
    const r = await api('codeSave', { id: project.id, lang: project.lang, name: project.name, code: project.code, stdin: project.stdin });
    project.id = r.id;
    await idbPutProject({ ...project, pendingSync: 0 });
    saySave('Đã lưu', 'ok');
    renderProjects();
    $('#quota').textContent = `${projects.length}/${MAX_PROJECTS} bài · tối đa 200 KB mỗi bài`;
  } catch {
    // Mất mạng: lưu tạm trên máy, đồng bộ lại khi có mạng.
    await idbPutProject({ ...project, pendingSync: 1 });
    saySave('Chưa có mạng — đã lưu tạm trên máy', 'warn');
    renderProjects();
  }
}
/* Đồng bộ các bài đang chờ (khi vừa có mạng lại). */
async function syncPending() {
  if (!navigator.onLine) return;
  const cached = await idbAllProjects();
  const pending = cached.filter(p => p.pendingSync);
  for (const p of pending) {
    try {
      await api('codeSave', { id: p.id, lang: p.lang, name: p.name, code: p.code || {}, stdin: p.stdin || '' });
      await idbPutProject({ ...p, pendingSync: 0 });
    } catch { /* vẫn lỗi thì giữ lại chờ lần sau */ }
  }
  if (pending.length) { projects = await listProjects(); renderProjects(); saySave('Đã đồng bộ lại các bài lưu tạm', 'ok'); }
}
async function openProject(p, full) {
  if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; await saveNow(); }
  let data = full;
  if (!data) {
    try { data = await api('codeGet', { id: p.id }); }
    catch {
      const cached = await idbAllProjects();
      data = cached.find(x => x.id === p.id) || null;
      if (!data) { say('Không mở được bài này (chưa có mạng và chưa lưu tạm trên máy).'); return; }
    }
  }
  project = { id: data.id, lang: data.lang, name: data.name, code: normCode(data.code), stdin: data.stdin || '', updatedAt: data.updated || Date.now() };
  lang = project.lang;
  if (lang === 'html') htab = 'html';
  syncLangUI();
  editor.setLang(fieldOf(), lang === 'python' ? 4 : 2);
  editor.setValue(project.code[fieldOf()] || '');
  editor.setErrorLine(null);
  $('#stdin').value = project.stdin || '';
  renderProjects();
  updateFileName();
}
async function loadProjects() {
  projects = await listProjects();
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  const last = projects.find(p => p.lang === (prefs.tab || 'python')) || projects.find(p => p.lang === 'python');
  if (last) { await openProject(last); }
  else {
    project = newProject(prefs.tab || 'python');
    projects.unshift(project);
    await idbPutProject({ ...project, pendingSync: online ? 0 : 1 });
    if (online) { try { const r = await api('codeSave', { id: project.id, lang: project.lang, name: project.name, code: project.code, stdin: '' }); project.id = r.id; } catch {} }
    renderProjects();
    updateFileName();
  }
}
function renderProjects() {
  const list = projects.filter(p => p.lang === lang);
  $('#projects').innerHTML = list.length ? '' : '<li class="mut sm">Chưa có bài nào. Mã bạn soạn sẽ tự lưu thành bài của em.</li>';
  for (const p of list) {
    const li = document.createElement('li');
    li.className = project && p.id === project.id ? 'on' : '';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'name';
    b.innerHTML = esc(p.name) + '<small>' + new Date(p.updatedAt).toLocaleDateString('vi-VN') + ' · ' + Math.max(1, Math.round((p.bytes ?? codeBytes(p.code)) / 1024)) + ' KB</small>';
    b.onclick = () => openProject(p);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'del'; del.textContent = 'Xóa'; del.setAttribute('aria-label', 'Xóa ' + p.name);
    del.onclick = async () => {
      if (!await dlg({ title: 'Xóa bài?', text: `"${p.name}" sẽ bị xóa khỏi tài khoản của bạn (cả trên máy chủ và trên máy này).`, okText: 'Xóa' })) return;
      try { await api('codeDelete', { id: p.id }); } catch { /* mất mạng: vẫn xóa bản tạm, máy chủ sẽ xóa ở lần đồng bộ sau */ }
      await idbDelProject(p.id);
      projects = projects.filter(x => x.id !== p.id);
      if (project && project.id === p.id) { project = null; await loadProjects(); }
      renderProjects();
    };
    li.append(b, del);
    $('#projects').append(li);
  }
  $('#quota').textContent = `${projects.length}/${MAX_PROJECTS} bài · tối đa 200 KB mỗi bài`;
}
function updateFileName() { $('#fileName').textContent = fileNameOf(); }

/* ---------- Ngôn ngữ ---------- */
function syncLangUI() {
  $$('.langs [data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  $('#htmlTabs').hidden = lang !== 'html';
  $('#pyBox').hidden = lang !== 'python';
  $('#sqlBox').hidden = lang !== 'sql';
  $('#viewBox').hidden = lang !== 'html';
  $('#previewWrap').hidden = lang !== 'html';
  $('#consoleBox').hidden = lang !== 'html';
  $('#btnRun').innerHTML = lang === 'html' ? 'Xem trước <kbd>Ctrl+Enter</kbd>' : 'Chạy <kbd>Ctrl+Enter</kbd>';
  $$('#htmlTabs [data-htab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.htab === htab)));
  if (!running) say(LANGS[lang] + ' sẵn sàng');
  updateFileName();
  renderExamples();
}
async function setLang(l) {
  if (l === lang) return;
  if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; await saveNow(); }
  lang = l;
  prefs.tab = l;
  savePrefs();
  const last = projects.filter(p => p.lang === l).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (last) await openProject(last);
  else {
    project = newProject(l);
    projects.unshift(project);
    await idbPutProject({ ...project, pendingSync: online ? 0 : 1 });
    if (online) { try { const r = await api('codeSave', { id: project.id, lang: project.lang, name: project.name, code: project.code, stdin: '' }); project.id = r.id; } catch {} }
    syncLangUI();
    editor.setLang(fieldOf(), l === 'python' ? 4 : 2);
    editor.setValue(project.code[fieldOf()] || '');
    editor.setErrorLine(null);
    $('#stdin').value = '';
    renderProjects();
  }
  updateFileName();
  if (l === 'sql') ensureSql(false);
}
function setHtab(t) {
  if (project) project.code[fieldOf()] = editor.getValue();
  htab = t;
  syncLangUI();
  editor.setLang(t, 2);
  editor.setValue(project.code[t] || '');
  editor.setErrorLine(null);
  editor.focus();
  updateFileName();
}

/* ---------- Ví dụ ---------- */
function renderExamples() {
  const box = $('#exList');
  box.innerHTML = '';
  const h = document.createElement('h3');
  h.textContent = 'Ví dụ ' + LANGS[lang];
  box.append(h);
  for (const ex of (typeof CODE_EXAMPLES !== 'undefined' ? CODE_EXAMPLES[lang] : []) || []) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'exitem';
    b.innerHTML = '<b>' + esc(ex.title) + '</b><span>' + esc(ex.desc) + '</span>';
    b.onclick = () => showExample(ex);
    box.append(b);
  }
  const p = document.createElement('p');
  p.className = 'mut sm';
  p.textContent = 'Bấm một ví dụ để mở vào trình soạn.';
  box.append(p);
}
async function showExample(ex) {
  const code = lang === 'html' ? { html: ex.html || '', css: ex.css || '', js: ex.js || '' } : { [lang]: ex.code || '' };
  const p = newProject(lang, code, 'Ví dụ: ' + ex.title);
  if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 bài. Hãy xóa bớt bài cũ trước.'); return; }
  if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; await saveNow(); }
  project = p;
  projects.unshift(p);
  await idbPutProject({ ...p, pendingSync: online ? 0 : 1 });
  if (online) { try { const r = await api('codeSave', { id: p.id, lang: p.lang, name: p.name, code: p.code, stdin: '' }); project.id = r.id; } catch {} }
  syncLangUI();
  editor.setLang(fieldOf(), lang === 'python' ? 4 : 2);
  editor.setValue(project.code[fieldOf()] || '');
  editor.setErrorLine(null);
  renderProjects();
  updateFileName();
  const d = $('#exDetail');
  d.hidden = false;
  d.innerHTML = '<h3>' + esc(ex.title) + '</h3><p class="mut sm">' + esc(ex.desc) + '</p><div class="try"><b>Thử sửa</b>' + esc(ex.try) + '</div>';
  if (innerWidth <= 900) setMtab('code');
  editor.focus();
}

/* ---------- Chạy ---------- */
function setRunning(on) {
  running = on;
  const btn = $('#btnRun');
  btn.disabled = false;
  if (on) { btn.classList.remove('run'); btn.classList.add('stop'); btn.innerHTML = 'Dừng'; }
  else { btn.classList.remove('stop'); btn.classList.add('run'); btn.innerHTML = lang === 'html' ? 'Xem trước <kbd>Ctrl+Enter</kbd>' : 'Chạy <kbd>Ctrl+Enter</kbd>'; }
}
function showProgress(done, total, label) {
  const w = $('#progress');
  if (total == null) { w.hidden = true; return; }
  w.hidden = false;
  $('#progressFill').style.width = Math.min(100, Math.round(done / total * 100)) + '%';
  $('#progressText').textContent = (label || 'Đang tải') + ' — ' + Math.round(done / 1024) + '/' + Math.round(total / 1024) + ' KB';
}
function outText(t, cls) {
  const pre = $('#output');
  pre.textContent = '';
  const s = document.createElement('span');
  if (cls) s.className = cls;
  s.textContent = t;
  pre.append(s);
  return pre;
}
function outError(original, hint, mainLine) {
  const pre = $('#output');
  pre.textContent = '';
  if (mainLine) { const m = document.createElement('span'); m.className = 'err'; m.textContent = mainLine + '\n'; pre.append(m); }
  if (original) { const o = document.createElement('span'); o.className = 'err'; o.style.fontWeight = '400'; o.textContent = original; pre.append(o); }
  if (hint) { const h = document.createElement('span'); h.className = 'hintline'; h.textContent = 'Gợi ý: ' + hint; pre.append(h); }
  return pre;
}
function errLineOf(text) {
  const m = [...String(text || '').matchAll(/File "<exec>", line (\d+)/g)];
  return m.length ? +m[m.length - 1][1] : null;
}
function pyExplain(err) {
  if (/__TOO_MUCH_OUTPUT__/.test(err)) return { hint: 'Chương trình in quá nhiều (giới hạn 1 MB), đã dừng lại.' };
  const m = /(\w+Error)\s*:/.exec(err);
  return m && PY_ERR[m[1]] ? { hint: PY_ERR[m[1]] } : {};
}
/* Giải thích lỗi SQLite bằng tiếng Việt, giữ nguyên thông báo gốc.
 * Hàm thuần (không dùng DOM hay biến ngoài) để test Node có thể trích
 * ra và chạy trực tiếp. */
function sqlExplain(err) {
  const m = String(err || '');
  let t;
  if ((t = /near "([^"]+)": syntax error/.exec(m))) return { main: 'Lỗi cú pháp gần "' + t[1] + '".', hint: 'Kiểm tra chính tả, dấu phẩy, dấu ngoặc và thứ tự từ khóa (SELECT … FROM … WHERE …).' };
  if (/syntax error/.test(m)) return { main: 'Lỗi cú pháp SQL.', hint: 'Kiểm tra chính tả, dấu phẩy, dấu ngoặc và thứ tự từ khóa (SELECT … FROM … WHERE …).' };
  if ((t = /no such table: (\S+)/.exec(m))) return { main: 'Không có bảng "' + t[1] + '".', hint: 'Kiểm tra tên bảng trong Sơ đồ bảng bên trên — có thể bạn gõ sai tên bảng.' };
  if ((t = /no such column: (\S+)/.exec(m))) return { main: 'Không có cột "' + t[1] + '".', hint: 'Kiểm tra tên cột trong Sơ đồ bảng — có thể bạn gõ sai tên cột, hoặc cột đó ở bảng khác.' };
  if ((t = /no such function: (\S+)/.exec(m))) return { main: 'Không có hàm "' + t[1] + '".', hint: 'SQLite không có hàm này — kiểm tra lại tên hàm, hoặc dùng một hàm khác.' };
  if ((t = /UNIQUE constraint failed: ([\w.]+)/.exec(m))) return { main: 'Trùng giá trị duy nhất ở ' + t[1] + '.', hint: 'Giá trị này đã có trong bảng rồi, không thêm trùng được — đổi giá trị khác hoặc sửa dòng đã có.' };
  if ((t = /NOT NULL constraint failed: ([\w.]+)/.exec(m))) return { main: 'Thiếu giá trị ở cột ' + t[1] + '.', hint: 'Cột này bắt buộc phải có giá trị, không được để trống.' };
  if (/FOREIGN KEY constraint failed/.test(m)) return { main: 'Vi phạm khóa ngoại.', hint: 'Giá trị bạn ghi tham chiếu tới một dòng không có trong bảng cha — kiểm tra mã đã có trong bảng cha chưa.' };
  if ((t = /ambiguous column name: (\S+)/.exec(m))) return { main: 'Tên cột "' + t[1] + '" mơ hồ (có ở nhiều bảng).', hint: 'Ghi rõ tên bảng trước tên cột, ví dụ TenBang.' + t[1] + '.' };
  if (/attempt to write a readonly database/.test(m)) return { main: 'Cơ sở dữ liệu đang ở chế độ chỉ đọc.', hint: 'Bấm "Khôi phục dữ liệu mẫu" để tạo lại dữ liệu mẫu rồi thử lại.' };
  if (/cannot start a transaction within a transaction/.test(m)) return { main: 'Không mở được giao dịch mới khi đang trong một giao dịch.', hint: 'Chia nhỏ câu lệnh ra, hoặc bỏ BEGIN/COMMIT thừa.' };
  return { main: '', hint: '' };
}
/* Hiện lỗi SQL vào khung kết quả SQL: dòng chính tiếng Việt, thông báo
 * gốc, rồi gợi ý — giống cách Python hiện lỗi ở khung kết quả của nó. */
function sqlError(original, hint, mainLine) {
  const box = $('#sqlOut');
  box.innerHTML = '';
  if (mainLine) { const m = document.createElement('p'); m.className = 'err'; m.textContent = mainLine; box.append(m); }
  if (original) { const o = document.createElement('p'); o.className = 'err'; o.style.fontWeight = '400'; o.textContent = original; box.append(o); }
  if (hint) { const h = document.createElement('p'); h.className = 'hintline'; h.textContent = 'Gợi ý: ' + hint; box.append(h); }
}
function killWorker(which) {
  if (which === 'py' && pyWorker) { pyWorker.terminate(); pyWorker = null; pyState = 'dead'; }
  if (which === 'sql' && sqlWorker) { sqlWorker.terminate(); sqlWorker = null; sqlState = 'dead'; }
  setRunning(false);
  showProgress();
}
async function run() {
  if (running) { stopRun(); return; }
  if (lang === 'html') { renderPreview(); return; }
  if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; }
  if (lang === 'python') return runPython();
  if (lang === 'sql') return runSql();
}
function stopRun() {
  clearTimeout(runTimer);
  if (lang === 'python') { killWorker('py'); outText('Đã dừng chương trình.', 'err'); }
  if (lang === 'sql') {
    killWorker('sql');
    // Khung kết quả Python đang ẩn khi ở tab SQL nên ghi vào khung SQL.
    const p = document.createElement('p'); p.className = 'err'; p.textContent = 'Đã dừng truy vấn.'; $('#sqlOut').append(p);
  }
  say(LANGS[lang] + ' sẵn sàng');
}
function runPython() {
  const code = editor.getValue();
  if (!code.trim()) { outText('Chưa có mã để chạy.', 'err'); return; }
  setRunning(true);
  editor.setErrorLine(null);
  const sqlOut = $('#sqlOut'); if (sqlOut) sqlOut.innerHTML = '';
  outText('');
  $('#runTime').textContent = '';
  say('Đang tải Python…');
  runStart = Date.now();
  const stdin = $('#stdin').value;
  const to = () => {
    killWorker('py');
    outText('Chương trình chạy quá 10 giây, đã dừng lại. Trang vẫn hoạt động bình thường — hãy kiểm tra vòng lặp của bạn.', 'err');
    say('Đã dừng vì chạy quá 10 giây.');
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
      $('#runTime').textContent = dur;
      if (d.type === 'done') {
        outText((d.out || '') + (d.out && !d.out.endsWith('\n') ? '\n' : '') + '— Chạy xong trong ' + dur + '.', 'ok');
        say('Chạy xong trong ' + dur + '.');
        // Ghi ngày học chuỗi (mỗi học sinh tối đa 1 ngày; lỗi mạng thì bỏ qua).
        api('codeSolved', { ref: project ? project.id : 'python' }).catch(() => {});
      } else {
        // Kết quả vượt 1 MB: worker cắt ở 1 MB và gửi kèm phần đầu — hiển thị
        // rõ cho học sinh, không lộ mã lỗi nội bộ '__TOO_MUCH_OUTPUT__'.
        if (d.error && d.error.includes('__TOO_MUCH_OUTPUT__')) {
          outText((d.out || '') + '\n— Kết quả đã vượt quá 1 MB nên đã dừng lại, chỉ giữ lại 1 MB đầu tiên. Hãy in ít hơn hoặc ghi ra từng phần.', 'ok');
          say('Kết quả đã vượt quá 1 MB.');
          if (innerWidth <= 900) setMtab('out');
          return;
        }
        const line = errLineOf(d.error);
        if (line) editor.setErrorLine(line);
        if (d.eof) {
          // Thiếu dòng nhập: báo đúng câu quy định, giữ nguyên thông báo gốc.
          outError(d.error, '', 'Chương trình cần thêm dữ liệu đầu vào');
        } else {
          const ex = pyExplain(d.error);
          outError(d.error, ex.hint || '');
        }
        if (d.out) { const pre = $('#output'); const o = document.createElement('span'); o.textContent = d.out; pre.prepend(o); }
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
    sqlWorker.postMessage({ type: 'init', bytes: sqlBytes, sample: sqlSample });
  }
  return true;
}
function runSql() {
  const sql = editor.getValue();
  const sqlStatus = (t, cls) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = t; $('#sqlOut').append(p); };
  if (!sql.trim()) { sqlStatus('Chưa có câu lệnh SQL để chạy.', 'err'); return; }
  setRunning(true);
  $('#sqlOut').innerHTML = '';
  say('Đang tải SQLite…');
  const to = () => {
    killWorker('sql');
    sqlStatus('Truy vấn chạy quá 10 giây, đã dừng lại. Trang vẫn hoạt động bình thường — hãy kiểm tra câu lệnh của bạn (ví dụ vòng lặp đệ quy không có điểm dừng).', 'err');
    say('Đã dừng vì chạy quá 10 giây.');
  };
  const onMsg = e => {
    const d = e.data || {};
    if (d.type === 'progress') { showProgress(d.done, d.total, 'Đang tải SQLite'); return; }
    if (d.type === 'done') {
      clearTimeout(runTimer);
      setRunning(false);
      showProgress();
      const dur = Date.now() - runStart;
      if (d.bytes) sqlBytes = d.bytes;
      if (d.reset) { sqlDirty = false; say('Đã khôi phục dữ liệu mẫu.'); }
      else if (d.changed > 0) sqlDirty = true; // chỉ SELECT thì dữ liệu không đổi, không đánh dấu "đã sửa"
      if (d.schema) renderSchema(d.schema);
      renderSqlResults(d, dur);
      say((d.reset ? 'Đã khôi phục dữ liệu mẫu. ' : '') + 'Chạy xong trong ' + fmtTime(dur) + '.');
      // Chạy SQL thành công cũng ghi ngày học chuỗi như Python (tối đa 1 ngày).
      if (!d.reset) api('codeSolved', { ref: project ? project.id : 'sql' }).catch(() => {});
      if (innerWidth <= 900) setMtab('out');
      return;
    }
    if (d.type === 'error') {
      clearTimeout(runTimer);
      setRunning(false);
      showProgress();
      const ex = sqlExplain(d.error);
      sqlError(d.error, ex.hint, ex.main || 'Truy vấn báo lỗi.');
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
    if (!await waitReady()) { setRunning(false); sqlStatus('Không khởi động được SQLite. Hãy tải lại trang và thử lại.', 'err'); return; }
    sqlWorker.onmessage = onMsg;
    say('Đang chạy SQL…');
    runStart = Date.now();
    runTimer = setTimeout(to, RUN_TIMEOUT);
    sqlWorker.postMessage({ type: 'run', sql });
  };
  go().catch(err => { clearTimeout(runTimer); setRunning(false); sqlStatus('Không chạy được SQL: ' + err.message, 'err'); });
}
const SQL_MAX_ROWS = 1000; // tối đa 1000 dòng hiển thị cho mỗi tập kết quả
function renderSqlResults(d, durMs) {
  const box = $('#sqlOut');
  box.innerHTML = '';
  const sets = d.results || [];
  const dur = durMs != null ? fmtTime(durMs) : '';
  if (!sets.length) {
    const p = document.createElement('p');
    p.className = 'ok';
    p.textContent = 'Đã chạy xong' + (dur ? ' trong ' + dur : '') + '. Số dòng thay đổi: ' + (d.changed ?? 0) + '.';
    box.append(p);
    return;
  }
  let total = 0;
  for (const s of sets) {
    const wrap = document.createElement('div');
    wrap.className = 'tw';
    const rows = s.values || [];
    total += rows.length;
    const shown = rows.slice(0, SQL_MAX_ROWS);
    const note = rows.length > SQL_MAX_ROWS ? '<p class="mut sm">Chỉ hiện ' + SQL_MAX_ROWS + ' dòng đầu trong tổng số ' + rows.length + ' dòng.</p>' : '';
    const cell = v => v === null ? 'NULL' : (v instanceof Uint8Array ? '[dữ liệu nhị phân]' : v);
    wrap.innerHTML = '<table><thead><tr>' + (s.columns || []).map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
      shown.map(r => '<tr>' + r.map(v => '<td>' + esc(cell(v)) + '</td>').join('') + '</tr>').join('') + '</tbody></table>' + note;
    box.append(wrap);
  }
  const p = document.createElement('p');
  p.className = 'ok';
  p.textContent = 'Trả về ' + total + ' dòng' + (dur ? ' trong ' + dur : '') + '.';
  box.append(p);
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
 * Khung xem trước là một trang riêng (/code/preview.html) được tải bằng
 * điều hướng thường, nhận CSP_PREVIEW riêng từ máy chủ và nhận mã qua
 * postMessage. Iframe có sandbox="allow-scripts" (không allow-same-origin)
 * nên mã trong khung không đọc được cookie/DOM/API hay gọi mạng. */
let previewReady = false, previewPayload = null, previewBound = false;
function renderPreview() {
  const html = project.code.html || '', css = project.code.css || '', js = project.code.js || '';
  $('#consoleOut').innerHTML = '';
  $('#consoleBox').hidden = false;
  $('#previewWrap').hidden = false;
  $('#previewWrap').classList.toggle('phone', $('#viewSel').value === 'phone');
  // Ghi nhớ bản mã mới nhất để gửi khi khung tải xong.
  previewPayload = { html, css, js };
  const frame = $('#preview');
  if (!previewBound) {
    previewBound = true;
    // Một trình nghe duy nhất: mỗi lần khung tải xong thì gửi đúng bản mã mới nhất.
    frame.addEventListener('load', () => {
      previewReady = true;
      if (previewPayload) { try { frame.contentWindow.postMessage({ type: 'preview', ...previewPayload }, '*'); } catch (e) {} }
    });
  }
  // Tải lại khung mỗi lần xem trước để mã chạy trong tài liệu mới: biến toàn cục
  // (let/const), bộ hẹn giờ và sự kiện của lần chạy trước không còn sót lại.
  // (Nếu chỉ gửi mã vào cùng một tài liệu, bấm Xem trước lần 2 với cùng mã let
  // sẽ báo "đã khai báo rồi" và mã không chạy nữa.)
  frame.src = '/code/preview.html';
  say('Đã xem trước trang web.');
  if (innerWidth <= 900) setMtab('out');
}

/* ---------- Kéo đổi độ rộng cột (nhớ theo tài khoản) ---------- */
function grip(el, cssVar, min, max, isLeft, prefKey) {
  const move = e => {
    const r = $('#layout').getBoundingClientRect();
    let v = isLeft ? e.clientX - r.left : r.right - e.clientX;
    v = Math.max(min, Math.min(max, v));
    document.documentElement.style.setProperty(cssVar, v + 'px');
  };
  const up = () => {
    el.classList.remove('dragging');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    const v = parseInt(document.documentElement.style.getPropertyValue(cssVar)) || 0;
    if (v) { prefs[prefKey] = v; savePrefs(); }
  };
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
      const v = Math.max(min, Math.min(max, cur + d));
      document.documentElement.style.setProperty(cssVar, v + 'px');
      prefs[prefKey] = v; savePrefs();
    }
  });
}

/* ---------- Tab trên điện thoại ---------- */
function setMtab(t) {
  $('#layout').dataset.mtab = t;
  $$('.mtabs [data-mtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mtab === t)));
  if (t === 'code') setTimeout(() => editor && editor.focus(), 30);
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
  await loadPrefs();
  buildEditor();
  if (prefs.splitL) document.documentElement.style.setProperty('--lw', prefs.splitL + 'px');
  if (prefs.splitR) document.documentElement.style.setProperty('--rw', prefs.splitR + 'px');
  grip($('#gripL'), '--lw', 200, 480, true, 'splitL');
  grip($('#gripR'), '--rw', 300, 640, false, 'splitR');
  $$('.langs [data-lang]').forEach(b => b.addEventListener('click', () => { if (b.dataset.lang !== lang) setLang(b.dataset.lang); }));
  $$('#htmlTabs [data-htab]').forEach(b => b.addEventListener('click', () => setHtab(b.dataset.htab)));
  $$('.mtabs [data-mtab]').forEach(b => b.addEventListener('click', () => setMtab(b.dataset.mtab)));
  $$('.ltabs [data-ltab]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.ltab;
    $$('.ltabs [data-ltab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('#exList').hidden = t !== 'ex';
    $('#exDetail').hidden = t !== 'ex' ? true : $('#exDetail').hidden;
    $('#fileList').hidden = t !== 'files';
  }));
  $('#btnRun').addEventListener('click', run);
  $('#btnClearOut').addEventListener('click', () => { $('#output').textContent = ''; $('#runTime').textContent = ''; editor.setErrorLine(null); });
  $('#btnDark').addEventListener('click', () => {
    const p = { ...themePrefs(), dark: !themePrefs().dark };
    try { localStorage.setItem('edumax-theme', JSON.stringify(p)); } catch {}
    applyTheme();
  });
  const setFs = d => {
    const cur = prefs.font || 15;
    const v = Math.max(12, Math.min(20, cur + d));
    prefs.font = v;
    document.documentElement.style.setProperty('--cm-fs', v + 'px');
    editor.setFontSize(v);
    savePrefs();
  };
  $('#btnFontDown').addEventListener('click', () => setFs(-1));
  $('#btnFontUp').addEventListener('click', () => setFs(1));
  $('#btnFormat').addEventListener('click', () => {
    if (!project) return;
    editor.format();
    project.code[fieldOf()] = editor.getValue();
    scheduleSave();
    say('Đã định dạng lại mã.');
  });
  $('#btnRestore').addEventListener('click', async () => {
    if (!project) return;
    const isHtml = lang === 'html';
    if (!await dlg({ title: 'Khôi phục mẫu?', text: isHtml ? 'Cả ba phần HTML, CSS và JavaScript sẽ được đưa về mẫu ban đầu. Bạn vẫn có thể bấm Hoàn tác bằng Ctrl+Z ngay sau đó.' : 'Mã đang soạn sẽ được đưa về mẫu ban đầu của ' + (LANGS[lang] || lang) + '. Bạn vẫn có thể bấm Hoàn tác bằng Ctrl+Z ngay sau đó.', okText: 'Khôi phục' })) return;
    if (isHtml) {
      // Khôi phục cả ba phần cùng lúc: chỉ khôi phục riêng phần HTML sẽ để
      // lại mã JavaScript cũ tham chiếu tới phần tử không còn tồn tại, khiến
      // mã báo lỗi ngay khi xem trước.
      project.code.html = TEMPLATES.html || '';
      project.code.css = TEMPLATES.css || '';
      project.code.js = TEMPLATES.js || '';
      editor.setValue(project.code[htab] || '');
    } else {
      const field = fieldOf();
      const template = TEMPLATES[lang] || '';
      editor.setValue(template);
      project.code[field] = template;
    }
    await saveNow();
    say('Đã khôi phục mẫu.');
  });
  $('#btnDownload').addEventListener('click', () => {
    if (!project) return;
    project.code[fieldOf()] = editor.getValue();
    const c = project.code;
    let name, text, type = 'text/plain';
    if (lang === 'python') { name = project.name + '.py'; text = c.python; }
    else if (lang === 'cpp') { name = project.name + '.cpp'; text = c.cpp; }
    else if (lang === 'sql') { name = project.name + '.sql'; text = c.sql; }
    else { name = project.name + '.html'; text = '<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<title>' + project.name.replace(/[<>&]/g, '') + '</title>\n<style>\n' + c.css + '\n</style>\n</head>\n<body>\n' + c.html + '\n<script>\n' + c.js + '\n</script>\n</body>\n</html>\n'; type = 'text/html'; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#btnNew').addEventListener('click', async () => {
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 bài. Hãy xóa bớt bài cũ trước.'); return; }
    if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; await saveNow(); }
    project = newProject(lang);
    projects.unshift(project);
    await idbPutProject({ ...project, pendingSync: online ? 0 : 1 });
    if (online) { try { const r = await api('codeSave', { id: project.id, lang: project.lang, name: project.name, code: project.code, stdin: '' }); project.id = r.id; } catch {} }
    editor.setValue('');
    editor.setErrorLine(null);
    $('#stdin').value = '';
    renderProjects();
    updateFileName();
    editor.focus();
  });
  $('#btnDup').addEventListener('click', async () => {
    if (!project) return;
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 bài. Hãy xóa bớt bài cũ trước.'); return; }
    project.code[fieldOf()] = editor.getValue();
    project.stdin = $('#stdin').value;
    const p = { ...structuredClone(project), id: newId(), name: project.name + ' (bản sao)', updatedAt: Date.now() };
    project = p;
    projects.unshift(p);
    await idbPutProject({ ...p, pendingSync: online ? 0 : 1 });
    if (online) { try { const r = await api('codeSave', { id: p.id, lang: p.lang, name: p.name, code: p.code, stdin: p.stdin }); project.id = r.id; } catch {} }
    renderProjects();
    updateFileName();
    say('Đã nhân bản thành "' + p.name + '".');
  });
  $('#btnRename').addEventListener('click', async () => {
    if (!project) return;
    const name = await dlg({ title: 'Đổi tên bài', field: true, fieldLabel: 'Tên mới', value: project.name, okText: 'Đổi tên' });
    if (!name || !String(name).trim()) return;
    project.name = String(name).trim().slice(0, 80);
    await saveNow();
    updateFileName();
  });
  $('#btnDelete').addEventListener('click', async () => {
    if (!project) return;
    if (!await dlg({ title: 'Xóa bài?', text: `"${project.name}" sẽ bị xóa khỏi tài khoản của bạn (cả trên máy chủ và trên máy này).`, okText: 'Xóa' })) return;
    try { await api('codeDelete', { id: project.id }); } catch {}
    await idbDelProject(project.id);
    projects = projects.filter(x => x.id !== project.id);
    project = null;
    await loadProjects();
  });
  $('#btnOpen').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_BYTES) { say('Tệp quá 200 KB, không mở được.'); return; }
    const ext = f.name.split('.').pop().toLowerCase();
    const EXTS = { py: 'python', sql: 'sql', cpp: 'cpp', c: 'cpp', h: 'cpp', html: 'html', css: 'html', js: 'html' };
    const l = EXTS[ext];
    if (!l) { say('Chỉ mở được tệp .py, .sql, .html, .cpp, .css, .js.'); return; }
    if (projects.length >= MAX_PROJECTS) { say('Đã đủ 100 bài. Hãy xóa bớt bài cũ trước.'); return; }
    const text = await f.text();
    const code = {};
    if (l === 'html' && ext === 'css') code.css = text;
    else if (l === 'html' && ext === 'js') code.js = text;
    else if (l === 'html') code.html = text;
    else code[l] = text;
    if (project) { project.code[fieldOf()] = editor.getValue(); project.stdin = $('#stdin').value; await saveNow(); }
    project = newProject(l, code, f.name.replace(/\.[^.]+$/, ''));
    projects.unshift(project);
    await idbPutProject({ ...project, pendingSync: online ? 0 : 1 });
    if (online) { try { const r = await api('codeSave', { id: project.id, lang: project.lang, name: project.name, code: project.code, stdin: '' }); project.id = r.id; } catch {} }
    lang = l;
    syncLangUI();
    editor.setLang(fieldOf(), l === 'python' ? 4 : 2);
    editor.setValue(project.code[fieldOf()] || '');
    editor.setErrorLine(null);
    renderProjects();
    updateFileName();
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
    await ensureSql(true);
    say('Đã chuyển sang cơ sở dữ liệu mẫu ' + (typeof CODE_SAMPLES !== 'undefined' ? CODE_SAMPLES[v].name : v) + '.');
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
        const p = document.createElement('p');
        p.className = 'ok';
        p.textContent = 'Đã khôi phục dữ liệu mẫu ' + (typeof CODE_SAMPLES !== 'undefined' ? CODE_SAMPLES[sqlSample].name : sqlSample) + '.';
        $('#sqlOut').append(p);
        say('Đã khôi phục dữ liệu mẫu.');
      }
      if (d.type === 'error') { setRunning(false); showProgress(); const p = document.createElement('p'); p.className = 'err'; p.textContent = 'Không khôi phục được: ' + d.error; $('#sqlOut').append(p); }
    };
    const go = async () => {
      await ensureSql(true);
      sqlWorker.onmessage = onMsg;
      sqlWorker.postMessage({ type: 'reset', sample: sqlSample });
    };
    go().catch(err => { setRunning(false); const p = document.createElement('p'); p.className = 'err'; p.textContent = 'Không khôi phục được: ' + err.message; $('#sqlOut').append(p); });
  });
  $('#viewSel').addEventListener('change', () => { if (lang === 'html') renderPreview(); });
  $('#stdin').addEventListener('input', () => { if (project) { project.stdin = $('#stdin').value; scheduleSave(); } });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); }
  });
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
  addEventListener('online', () => { online = true; saySave('Đã có mạng — đang đồng bộ…'); syncPending(); });
  addEventListener('offline', () => { online = false; saySave('Chưa có mạng — bài sẽ lưu tạm trên máy', 'warn'); });
  await migrateOld(); // chuyển bài cũ lên máy chủ TRƯỚC khi mở danh sách bài (tránh trùng tên)
  await loadProjects();
  lang = prefs.tab && LANGS[prefs.tab] ? prefs.tab : 'python';
  if (project && project.lang !== lang) { /* loadProjects đã mở bài theo tab đã lưu */ }
  syncLangUI();
  editor.setLang(fieldOf(), lang === 'python' ? 4 : 2);
  editor.setValue(project ? project.code[fieldOf()] || '' : '');
  editor.setErrorLine(null);
  if (project) $('#stdin').value = project.stdin || '';
  renderExamples();
  renderProjects();
  updateFileName();
  setMtab('code');
  if (lang === 'sql') ensureSql(false);
  await syncPending();
}
init();
