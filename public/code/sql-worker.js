/* Chạy SQLite (sql.js) trong Web Worker. Dữ liệu mẫu chỉ nằm trong
   trình duyệt; worker bị hủy khi truy vấn quá lâu, trang chính không treo. */
importScripts('/code/samples.js');
let SQL = null, db = null, sample = 'library';
async function prefetch() {
  const total = 659806;
  const r = await fetch('/vendor/sql.js/sql-wasm.wasm');
  if (!r.ok) throw new Error('Không tải được sql-wasm.wasm (HTTP ' + r.status + ')');
  const reader = r.body.getReader();
  let done = 0;
  for (;;) {
    const { done: d, value } = await reader.read();
    if (d) break;
    done += value.length;
    postMessage({ type: 'progress', done, total, file: 'sql-wasm.wasm' });
  }
}
async function ensure(bytes, name) {
  if (name) sample = name;
  if (db) return;
  await prefetch();
  importScripts('/vendor/sql.js/sql-wasm.js');
  SQL = await initSqlJs({ locateFile: f => '/vendor/sql.js/' + f });
  db = bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
  if (!bytes) { db.exec('PRAGMA foreign_keys=ON'); db.exec(CODE_SAMPLES[sample].seed); }
}
function schemaOf() {
  const t = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const names = t.length ? t[0].values.map(r => r[0]) : [];
  return names.map(name => {
    const cols = db.exec(`PRAGMA table_info("${name}")`)[0]?.values.map(r => ({ name: r[1], type: r[2], pk: r[5] > 0 })) || [];
    const fks = db.exec(`PRAGMA foreign_key_list("${name}")`)[0]?.values.map(r => ({ from: r[3], table: r[2], to: r[4] })) || [];
    return { table: name, cols, fks };
  });
}
onmessage = async e => {
  const d = e.data || {};
  try {
    if (d.type === 'init') { await ensure(d.bytes, d.sample); postMessage({ type: 'ready', schema: schemaOf() }); return; }
    if (d.type === 'run') {
      await ensure(d.bytes, d.sample);
      const results = db.exec(d.sql);
      const changed = db.getRowsModified();
      const bytes = db.export();
      postMessage({ type: 'done', results, changed, bytes, schema: schemaOf() }, [bytes.buffer]);
      return;
    }
    if (d.type === 'schema') { await ensure(d.bytes); postMessage({ type: 'schema', schema: schemaOf() }); return; }
    if (d.type === 'reset') {
      await ensure(d.bytes);
      sample = d.sample || sample;
      db.close();
      db = new SQL.Database();
      db.exec('PRAGMA foreign_keys=ON');
      db.exec(CODE_SAMPLES[sample].seed);
      const bytes = db.export();
      postMessage({ type: 'done', results: [], changed: 0, bytes, schema: schemaOf(), reset: true }, [bytes.buffer]);
      return;
    }
  } catch (err) {
    postMessage({ type: 'error', error: String(err && err.message || err) });
  }
};
