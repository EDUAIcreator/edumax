// Công cụ kiểm tra liên kết & phân quyền trước mỗi lần cập nhật web (Mục F):
// 1. Quét toàn bộ liên kết #/... trong public/js/*.js, xác nhận khớp bảng route R trong public/js/app.js.
// 2. Chạy máy chủ tạm trên DATA_DIR, kiểm tra quyền truy cập API với cả 3 vai trò: Học sinh, Giáo viên, Quản trị.
import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const appSrc = readFileSync(join(ROOT, 'public', 'js', 'app.js'), 'utf8');

// Trích bảng route regex từ R = [...] trong public/js/app.js
const routeRegexes = [];
for (const m of appSrc.matchAll(/\[(\/\^\\\/[^,\n]+?\/),/g)) {
  try {
    const raw = m[1];
    const re = new RegExp(raw.slice(1, -1));
    routeRegexes.push(re);
  } catch { }
}
// Thêm các route tĩnh chuẩn (đăng nhập, đăng ký, phòng code)
routeRegexes.push(/^\/dang-nhap$/, /^\/dang-ky$/, /^\/$/);

// Quét mọi link tĩnh #/... trong public/js/*.js (bỏ qua tiền tố của template literal #/de/${id})
const jsDir = join(ROOT, 'public', 'js');
const staticLinks = new Set();
for (const f of readdirSync(jsDir).filter(x => x.endsWith('.js'))) {
  const s = readFileSync(join(jsDir, f), 'utf8');
  for (const m of s.matchAll(/#(\/[a-z0-9-]+(?:\/[a-z0-9-]+)?(?:\?[a-z0-9_=&-]+)?)(["'`\s<])/gi)) {
    const p = m[1].split('?')[0];
    if (p.includes('$') || p.endsWith('/')) continue;
    staticLinks.add(p);
  }
}

const linkResults = [];
let deadLinks = 0;
for (const p of [...staticLinks].sort()) {
  const ok = routeRegexes.some(re => re.test(p));
  if (!ok) deadLinks++;
  linkResults.push({ path: '#' + p, ok });
}

// Kiểm tra thực tế 3 vai trò trên máy chủ tạm
const PORT = 49960 + Math.floor(Math.random() * 30);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'edumax-links-'));
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
  cwd: ROOT,
  env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'links-pass' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function call(action, body = {}, cookie = '') {
  const res = await fetch(`${BASE}/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EduMax': '1', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie };
}

const roleMatrix = [];
try {
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));
  const lg = await call('login', { username: 'admin', pass: 'links-pass' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'links-pass', pass: 'LinksPass123!', pass2: 'LinksPass123!' }, admCk);

  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const mkRole = (id, uname, role) => {
    const raw = `tok-${id}`;
    const h = createHash('sha256').update(raw).digest('hex');
    db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,created) VALUES(?,?,?,?,'active','x',0,?)").run(id, uname, uname, role, Date.now());
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(h, id, Date.now() + 86400_000);
    return `edumax=${raw}`;
  };
  const tcCk = mkRole('lnk-tc', 'gv_links', 'teacher');
  const stCk = mkRole('lnk-st', 'hs_links', 'student');

  const checks = [
    ['metricsAudit', {}, admCk, 200, 'admin'],
    ['metricsAudit', {}, tcCk, 403, 'teacher'],
    ['metricsAudit', {}, stCk, 403, 'student'],
    ['teacherToday', {}, admCk, 200, 'admin'],
    ['teacherToday', {}, tcCk, 200, 'teacher'],
    ['teacherToday', {}, stCk, 403, 'student'],
    ['todayHubSummary', {}, stCk, 200, 'student'],
    ['myExamSchedule', {}, stCk, 200, 'student'],
    ['notices', { limit: 10 }, admCk, 200, 'admin'],
    ['notices', { limit: 10 }, tcCk, 200, 'teacher'],
    ['notices', { limit: 10 }, stCk, 200, 'student'],
    ['usersQuery', { tab: 'pending' }, admCk, 200, 'admin'],
    ['usersQuery', { tab: 'pending' }, stCk, 403, 'student'],
    ['examTerms', {}, tcCk, 200, 'teacher'],
    ['examTerms', {}, stCk, 403, 'student'],
    ['codeLabMyList', {}, stCk, 200, 'student'],
  ];

  let roleFail = 0;
  for (const [ep, body, ck, expectStatus, role] of checks) {
    const r = await call(ep, body, ck);
    const ok = r.status === expectStatus;
    if (!ok) roleFail++;
    roleMatrix.push({ ep, role, expect: expectStatus, actual: r.status, ok });
  }

  // Kiểm tra đối chiếu số liệu nhất quán (Mục B3)
  const aud = await call('metricsAudit', {}, admCk);
  const audOk = aud.status === 200 && aud.data.ok === true;

  console.log(`=== KIỂM TRA LIÊN KẾT TĨNH (${linkResults.length} đường dẫn) ===`);
  if (deadLinks) {
    for (const x of linkResults.filter(r => !r.ok)) console.log(`  [FAIL] ${x.path}`);
  } else {
    console.log(`  [OK] 100% đường dẫn #/... khớp bảng route (${linkResults.length}/${linkResults.length})`);
  }
  console.log(`\n=== KIỂM TRA PHÂN QUYỀN 3 VAI TRÒ (${roleMatrix.length} ca) ===`);
  for (const r of roleMatrix) {
    if (!r.ok) console.log(`  [FAIL] ${r.role} -> ${r.ep}: expect ${r.expect}, got ${r.actual}`);
  }
  if (!roleFail) console.log(`  [OK] ${roleMatrix.length}/${roleMatrix.length} ca phân quyền đạt`);
  console.log(`\n=== ĐỐI CHIẾU SỐ LIỆU (B3) ===`);
  console.log(`  ${audOk ? '[OK]' : '[FAIL]'} ok=${aud.data?.ok}, mismatch=${aud.data?.mismatch_count}`);
  db.close();
  if (deadLinks || roleFail || !audOk) process.exitCode = 1;
} finally {
  try { srv.kill(); } catch { }
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
}
