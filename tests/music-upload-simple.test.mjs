// Kiểm thử rút gọn đăng nhạc nền (Mục A, B, C, D, E) trên DATA_DIR tạm:
// - File 1 MB, đúng 30 MB (30*1024*1024), 30 MB + 1 byte (từ chối 413 với thông báo tiếng Việt)
// - Đủ 4 định dạng: MP3, M4A, OGG, WAV
// - Ảnh PNG đổi đuôi thành .mp3 -> từ chối, không lưu rác
// - Tên tiếng Việt có dấu + lọc mã độc (<script>)
// - 5 file tải lên cùng lúc
// - Hủy giữa chừng -> xóa file tạm trên đĩa
// - Tài khoản học sinh gọi thẳng API -> 403
// - Đổi tên, xóa + Hoàn tác, HTTP Range (206), và sao lưu bao gồm file nhạc.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const MB = 1024 * 1024;
const MAX_30MB = 30 * MB;
const PORT = 49920 + Math.floor(Math.random() * 70);
const BASE = `http://127.0.0.1:${PORT}`;

function makeAudioBuf(kind, totalSize = 4096) {
  const b = Buffer.alloc(totalSize);
  if (kind === 'mp3') { b.write('ID3', 0, 'latin1'); b[3] = 3; }
  else if (kind === 'm4a') { b.writeUInt32BE(24, 0); b.write('ftypM4A ', 4, 'latin1'); }
  else if (kind === 'ogg') { b.write('OggS', 0, 'latin1'); }
  else if (kind === 'wav') { b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(totalSize - 8, 4); b.write('WAVEfmt ', 8, 'latin1'); }
  else if (kind === 'png') { Buffer.from('89504e470d0a1a0a0000000d', 'hex').copy(b, 0); }
  return b;
}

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

async function uploadMusic(name, buf, cookie) {
  const res = await fetch(`${BASE}/api/upload?kind=music&name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'X-EduMax': '1', Cookie: cookie, 'Content-Length': String(buf.length) },
    body: buf,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Đăng nhạc nền rút gọn: 30 MB, 4 định dạng, chống giả mạo, 5 file song song, hủy giữa chừng, học sinh bị chặn, HTTP Range, Hoàn tác & Sao lưu', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-music-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-music' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-music' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-music', pass: 'AdminPass123!', pass2: 'AdminPass123!' }, admCk);

  // Tạo tài khoản học sinh để kiểm tra quyền
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const rawTok = 'stu-music-tok';
  const hashTok = createHash('sha256').update(rawTok).digest('hex');
  db.prepare("INSERT INTO users(id,username,name,role,status,pass,must_change,created) VALUES('stu-m1','hs_nhac','Học Sinh Thử','student','active','x',0,?)").run(Date.now());
  db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(hashTok, 'stu-m1', Date.now() + 86400_000);
  const stuCk = `edumax=${rawTok}`;

  // 1. Học sinh gọi thẳng API tải nhạc và lưu nhạc -> 403
  const stuUp = await uploadMusic('test.mp3', makeAudioBuf('mp3', 2048), stuCk);
  assert.equal(stuUp.status, 403, 'Học sinh không được tải nhạc');
  const stuSave = await call('musicSave', { file_id: 'fake' }, stuCk);
  assert.equal(stuSave.status, 403, 'Học sinh không được lưu nhạc');

  // 2. Ảnh PNG đổi đuôi thành .mp3 -> bị từ chối với câu tiếng Việt chuẩn, không để rác trên đĩa
  const filesDir = join(dataDir, 'files');
  const beforeFiles = readdirSync(filesDir).length;
  const fakeMp3 = await uploadMusic('anh_gia.mp3', makeAudioBuf('png', 2048), admCk);
  assert.equal(fakeMp3.status, 400);
  assert.match(fakeMp3.data.error, /File này không phải nhạc/);
  assert.equal(readdirSync(filesDir).length, beforeFiles, 'File giả mạo phải bị xóa ngay khỏi đĩa');

  // 3. File 1 MB, đủ 4 định dạng (MP3, M4A, OGG, WAV), tên tiếng Việt có dấu + ký tự _ - và thẻ HTML
  const up1mb = await uploadMusic('Nhạc_tập-trung_mùa_xuân.mp3', makeAudioBuf('mp3', 1 * MB), admCk);
  assert.equal(up1mb.status, 200);
  const sv1 = await call('musicSave', { file_id: up1mb.data.id, duration_sec: 125 }, admCk);
  assert.equal(sv1.status, 200);
  assert.equal(sv1.data.title, 'Nhạc tập trung mùa xuân', 'Tự lấy tên từ file, đổi _ và - thành khoảng trắng');

  for (const [ext, kind] of [['m4a', 'm4a'], ['ogg', 'ogg'], ['wav', 'wav']]) {
    const u = await uploadMusic(`bai_${ext}-<b>xss</b>.${ext}`, makeAudioBuf(kind, 4096), admCk);
    assert.equal(u.status, 200, `Định dạng .${ext} phải tải lên được`);
    const s = await call('musicSave', { file_id: u.data.id }, admCk);
    assert.equal(s.status, 200);
    assert.ok(!s.data.title.includes('<'), 'Phải lọc thẻ HTML trong tên bài');
  }

  // 4. Đúng 30 MB (30*1024*1024 byte) -> ĐẠT; 30 MB + 1 byte -> TỪ CHỐI 413
  const up30 = await uploadMusic('dung_30mb.wav', makeAudioBuf('wav', MAX_30MB), admCk);
  assert.equal(up30.status, 200, 'File đúng 30 MB phải cho qua');
  const sv30 = await call('musicSave', { file_id: up30.data.id }, admCk);
  assert.equal(sv30.status, 200);

  const upOver = await uploadMusic('qua_30mb.mp3', makeAudioBuf('mp3', MAX_30MB + 1), admCk);
  assert.equal(upOver.status, 413, 'File 30 MB + 1 byte phải bị từ chối 413');
  assert.match(upOver.data.error, /vượt mức 30 MB/);

  // 5. 5 file cùng lúc
  const batch = await Promise.all([1, 2, 3, 4, 5].map(async i => {
    const u = await uploadMusic(`song_song_${i}.mp3`, makeAudioBuf('mp3', 8192), admCk);
    assert.equal(u.status, 200);
    const s = await call('musicSave', { file_id: u.data.id }, admCk);
    assert.equal(s.status, 200);
    return s.data.id;
  }));
  assert.equal(batch.length, 5);

  // 6. Hủy giữa chừng (ngắt socket khi mới gửi một nửa) -> xóa file tạm trên đĩa
  const countBeforeAbort = readdirSync(filesDir).length;
  await new Promise(resolve => {
    const req = http.request({
      hostname: '127.0.0.1', port: PORT,
      path: '/api/upload?kind=music&name=bi_huy.mp3', method: 'POST',
      headers: { 'X-EduMax': '1', Cookie: admCk, 'Content-Length': String(2 * MB) },
    });
    req.on('error', () => {});
    req.write(makeAudioBuf('mp3', 64 * 1024));
    setTimeout(() => { req.destroy(); setTimeout(resolve, 300); }, 80);
  });
  assert.equal(readdirSync(filesDir).length, countBeforeAbort, 'Hủy giữa chừng phải xóa file tạm trên đĩa');

  // 7. Đổi tên, Xóa + Hoàn tác
  const rn = await call('musicRename', { id: sv1.data.id, title: 'Nhạc học bài mới' }, admCk);
  assert.equal(rn.status, 200);
  assert.equal(rn.data.title, 'Nhạc học bài mới');

  const del = await call('musicDelete', { id: sv1.data.id }, admCk);
  assert.equal(del.status, 200);
  const lstAfterDel = await call('musicList', {}, admCk);
  assert.ok(!lstAfterDel.data.tracks.some(x => x.id === sv1.data.id), 'Bài đã xóa phải biến mất khỏi danh sách');
  assert.ok(lstAfterDel.data.storage && typeof lstAfterDel.data.storage.music_bytes === 'number', 'Phải trả về thông tin dung lượng');

  const res1 = await call('musicRestore', { id: sv1.data.id }, admCk);
  assert.equal(res1.status, 200);
  const lstAfterRes = await call('musicList', {}, admCk);
  assert.ok(lstAfterRes.data.tracks.some(x => x.id === sv1.data.id), 'Hoàn tác phải khôi phục bài nhạc');

  // 8. HTTP Range (206 Partial Content) cho học sinh phát và tua trên iPhone
  const rangeRes = await fetch(`${BASE}/file/${up1mb.data.id}`, {
    headers: { Cookie: stuCk, Range: 'bytes=0-1023' },
  });
  assert.equal(rangeRes.status, 206, 'Phải hỗ trợ HTTP 206 Partial Content');
  assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
  assert.equal((await rangeRes.arrayBuffer()).byteLength, 1024);

  // 9. Sao lưu phải chứa file nhạc mới
  const bk = await call('backupNow', {}, admCk);
  assert.equal(bk.status, 200);
  const bkDir = join(dataDir, 'backups');
  const latestBk = readdirSync(bkDir)[0];
  assert.ok(readdirSync(join(bkDir, latestBk, 'files')).includes(up1mb.data.id), 'File nhạc mới phải có trong bản sao lưu');

  db.close();
});
