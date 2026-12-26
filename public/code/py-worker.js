/* Chạy Python bằng Pyodide trong Web Worker. Mã chỉ chạy trong trình duyệt
   của người dùng, máy chủ không chạy mã. Worker bị hủy khi chạy quá lâu
   (máy chính dừng sau 10 giây) hoặc in quá nhiều (giới hạn 1 MB), trang
   chính không bao giờ bị treo theo. Chỉ tải Pyodide khi mở tab Python. */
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
    // `capped` phải khai báo NGOÀI try: biến let/const trong try không nhìn
    // thấy từ catch (hai khối có phạm vi riêng) — đặt trong try sẽ làm
    // ReferenceError ở catch và mất luôn thông báo lỗi.
    let capped = false;
    try {
      await ensure();
      const input = String(d.stdin || '');
      let pos = 0;
      const LIMIT = 1000000; // giới hạn kết quả 1 MB
      pyodide.setStdin({ stdin: () => (pos >= input.length ? null : input.charCodeAt(pos++)) });
      // Pyodide đổi lỗi JS ném ra từ hàm ghi stdout thành OSError [Errno 29]
      // nên không nhận ra bằng nội dung thông báo — dùng cờ `capped` để biết
      // chính xác là do vượt giới hạn.
      const cap = s => { out += s; if (out.length > LIMIT) { capped = true; throw new Error('__TOO_MUCH_OUTPUT__'); } };
      pyodide.setStdout({ batched: cap });
      pyodide.setStderr({ batched: cap });
      await pyodide.runPythonAsync(d.code);
      postMessage({ type: 'done', out });
    } catch (err) {
      if (capped) { postMessage({ type: 'error', error: '__TOO_MUCH_OUTPUT__', out, eof: false }); return; }
      const msg = String(err && err.message || err);
      postMessage({ type: 'error', error: msg, out, eof: /EOFError/.test(msg) });
    }
  }
};
