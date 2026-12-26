/* Chạy Python bằng Pyodide trong Web Worker. Mã chỉ chạy trong trình duyệt
   của người dùng, máy chủ không chạy mã. Worker bị hủy khi chạy quá lâu
   hoặc in quá nhiều, trang chính không bao giờ bị treo theo. */
let pyodide = null;
const FILES = [
  ['pyodide.asm.js', 1229099],
  ['pyodide.asm.wasm', 10088051],
  ['python_stdlib.zip', 2341872]
];
async function prefetch() {
  const total = FILES.reduce((a, f) => a + f[1], 0);
  let done = 0;
  for (const [name] of FILES) {
    const r = await fetch('/vendor/pyodide/' + name);
    if (!r.ok) throw new Error('Không tải được ' + name + ' (HTTP ' + r.status + ')');
    const reader = r.body.getReader();
    for (;;) {
      const { done: d, value } = await reader.read();
      if (d) break;
      done += value.length;
      postMessage({ type: 'progress', done, total, file: name });
    }
  }
}
async function ensure() {
  if (pyodide) return;
  await prefetch(); // tải trước để báo tiến độ thật; lần sau trình duyệt lấy từ cache
  importScripts('/vendor/pyodide/pyodide.js');
  pyodide = await loadPyodide({ indexURL: '/vendor/pyodide/' });
}
onmessage = async e => {
  const d = e.data || {};
  if (d.type === 'init') {
    try { await ensure(); postMessage({ type: 'ready' }); }
    catch (err) { postMessage({ type: 'error', error: String(err && err.message || err) }); }
    return;
  }
  if (d.type === 'run') {
    let out = '';
    try {
      await ensure();
      const input = String(d.stdin || '');
      let pos = 0;
      const LIMIT = 20000;
      pyodide.setStdin({ stdin: () => (pos >= input.length ? null : input.charCodeAt(pos++)) });
      const cap = s => { out += s; if (out.length > LIMIT) throw new Error('__TOO_MUCH_OUTPUT__'); };
      pyodide.setStdout({ batched: cap });
      pyodide.setStderr({ batched: cap });
      await pyodide.runPythonAsync(d.code);
      postMessage({ type: 'done', out });
    } catch (err) {
      postMessage({ type: 'error', error: String(err && err.message || err), out });
    }
  }
};
