import { createReadStream, createWriteStream, statSync, unlinkSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs';
import { pipeline } from 'node:stream/promises'; import { Transform } from 'node:stream'; import { join, extname } from 'node:path';
import { FILES, one, run, uid, now } from './db.mjs'; import { E, limit } from './auth.mjs';
const MB = 1048576, LIM = { img: 8, word: 20, mat: Number(process.env.MAX_UPLOAD_MB) || 100, music: 10 /* Nhạc nền: tối đa 10 MB mỗi bài, xem server/music.mjs */, avatar: 0.3 /* Ảnh đại diện: tối đa 300 KB mỗi tệp, xem server/avatar.mjs */ };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.zip': 'application/zip' };
const IMG = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
function magic(b, ext) {
  const h = b.toString('hex', 0, 12), a = b.toString('latin1', 0, 12);
  return ({ '.png': h.startsWith('89504e47'), '.jpg': h.startsWith('ffd8ff'), '.jpeg': h.startsWith('ffd8ff'), '.gif': a.startsWith('GIF8'), '.webp': a.startsWith('RIFF') && a.slice(8) === 'WEBP', '.pdf': a.startsWith('%PDF'), '.docx': a.startsWith('PK'), '.xlsx': a.startsWith('PK'), '.pptx': a.startsWith('PK'), '.zip': a.startsWith('PK'), '.doc': h.startsWith('d0cf11e0'), '.xls': h.startsWith('d0cf11e0'), '.ppt': h.startsWith('d0cf11e0'), '.mp4': a.slice(4, 8) === 'ftyp', '.m4a': a.slice(4, 8) === 'ftyp', '.webm': h.startsWith('1a45dfa3'), '.wav': a.startsWith('RIFF'), '.mp3': a.startsWith('ID3') || (b[0] === 255 && (b[1] & 0xe0) === 0xe0) })[ext];
}
/* --- Ảnh đại diện (avatar): loại riêng, chỉ JPG/PNG/WebP, không SVG/GIF --- */
const AVATAR_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const okExt = (kind, x) => kind === 'img' ? IMG.includes(x) : kind === 'word' ? ['.doc', '.docx'].includes(x) : kind === 'music' ? ['.mp3', '.m4a'].includes(x) /* Nhạc nền: chỉ MP3/M4A */ : kind === 'avatar' ? AVATAR_EXT.includes(x) : !!MIME[x];
const add = (u, id, kind, name, ext, size) => run('INSERT INTO files(id,owner,kind,name,mime,size,created,updated) VALUES(?,?,?,?,?,?,?,?)', id, u.id, kind, name, MIME[ext], size, now(), now());
export function saveBuffer(u, kind, name, buf) { const x = extname(name).toLowerCase(); if (!okExt(kind, x) || !magic(buf, x) || buf.length > LIM[kind] * MB) return null; const id = uid(); writeFileSync(join(FILES, id), buf); add(u, id, kind, name, x, buf.length); return id; }
export async function upload(req, u, kind, name) {
  /* --- Ảnh đại diện: học sinh cũng được tải loại 'avatar' (ngoài 'img');
   * kiểm tra kích thước/EXIF đầy đủ nằm ở server/avatar.mjs setUpload. --- */
  if (!LIM[kind] || (u.role === 'student' && kind !== 'img' && kind !== 'avatar')) throw new E('Bạn không có quyền tải loại tệp này.', 403); limit('up' + u.id, 100, 36e5);
  /* --- Nhạc nền: chỉ quản trị viên được tải loại 'music' (giáo viên và
   * học sinh đều bị chặn ở đây, kể cả khi gọi API trực tiếp). --- */
  if (kind === 'music' && u.role !== 'admin') throw new E('Chỉ quản trị viên mới tải nhạc lên được.', 403);
  name = String(name || '').normalize('NFC').replace(/[\\/\u0000-\u001f]/g, '_').slice(-180); const x = extname(name).toLowerCase(); if (!okExt(kind, x)) throw new E('Định dạng tệp chưa được hỗ trợ.');
  const id = uid(), p = join(FILES, id), max = LIM[kind] * MB; let n = 0;
  try { await pipeline(req, new Transform({ transform(c, _, cb) { n += c.length; cb(n > max ? new E(`Tệp vượt quá ${LIM[kind]} MB.`, 413) : null, c); } }), createWriteStream(p)); const fd = openSync(p, 'r'), b = Buffer.alloc(12); readSync(fd, b, 0, 12, 0); closeSync(fd); if (!magic(b, x)) throw new E('Nội dung tệp không khớp với định dạng.'); } catch (e) { try { unlinkSync(p); } catch { } throw e; }
  add(u, id, kind, name, x, n); return { id, name, size: n, mime: MIME[x], kind: 'file' };
}
/* --- Ảnh đại diện: cache riêng theo trạng thái duyệt (no-store khi chờ duyệt,
 * private, no-cache khi đã duyệt); tệp thường giữ private, max-age=3600. --- */
export function send(req, res, f, dl, cache) {
  const p = join(FILES, f.id); let size; try { size = statSync(p).size; } catch { res.writeHead(404).end(); return; }
  const inline = !dl && /^(image|video|audio)\/|pdf$/.test(f.mime), h = { 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache || 'private, max-age=3600', 'Accept-Ranges': 'bytes', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}` };
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, b = size - 1, st = 200;
  if (r && (r[1] || r[2])) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, size - r[2]); if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; } st = 206; h['Content-Range'] = `bytes ${a}-${b}/${size}`; }
  h['Content-Length'] = b - a + 1; res.writeHead(st, h); createReadStream(p, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
}
export const file = id => one('SELECT * FROM files WHERE id=? AND deleted IS NULL', id);
