// Trình phát nhạc nền (xem đặc tả nhạc nền).
// An toàn: nhạc dùng loại tệp riêng 'music' (không dùng chung 'img'/'avatar'),
// chỉ quản trị viên tải lên; máy chủ quyết định quyền xem theo từng bài
// (canMusic) và theo trạng thái kỳ thi (musicExamState), kiểm tra lại chữ
// ký tệp thật qua server/files.mjs (MP3/M4A), tối đa 10 MB mỗi bài.
// Bài chỉ được đăng khi đã điền đủ "Nguồn và giấy phép" kèm liên kết.
// Migration: chỉ tạo thêm bảng mới (CREATE TABLE IF NOT EXISTS) + thêm một
// cột music_off vào contests (pragma-checked, mặc định 0 nên dữ liệu cũ
// giữ nguyên hành vi). Sao lưu trước khi chạy trên dữ liệu thật:
//   node scripts/backup.mjs --force
// (gồm cơ sở dữ liệu data/edumax.db và thư mục data/files nơi chứa nhạc).
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, one, all, run, uid, now } from './db.mjs';
import { E } from './auth.mjs';
import { configOf } from './exam-config.mjs';
import { musicDiskStats } from './files.mjs';

/* --- Bảng mới (chỉ cộng thêm) --- */
run(`CREATE TABLE IF NOT EXISTS music_tracks(id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id), title TEXT NOT NULL, artist TEXT NOT NULL, grp TEXT NOT NULL, season_id TEXT, source TEXT NOT NULL, license_url TEXT NOT NULL, pos INTEGER NOT NULL DEFAULT 0, hidden INTEGER DEFAULT 0, created INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS music_seasons(id TEXT PRIMARY KEY, label TEXT NOT NULL, start_day TEXT NOT NULL, end_day TEXT NOT NULL, created INTEGER)`);
run(`CREATE TABLE IF NOT EXISTS music_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
if (!one("SELECT 1 FROM pragma_table_info('music_tracks') WHERE name='duration_sec'")) run('ALTER TABLE music_tracks ADD COLUMN duration_sec INTEGER');
if (!one("SELECT 1 FROM pragma_table_info('music_tracks') WHERE name='deleted'")) run('ALTER TABLE music_tracks ADD COLUMN deleted INTEGER DEFAULT 0');
// --- Nhạc nền: cờ tắt nhạc của từng kỳ thi (giáo viên đặt khi giao bài) ---
if (!one("SELECT 1 FROM pragma_table_info('contests') WHERE name='music_off'")) run('ALTER TABLE contests ADD COLUMN music_off INTEGER DEFAULT 0');

export const GROUPS = { focus: 'Tập trung', relax: 'Thư giãn', nature: 'Âm thanh thiên nhiên', season: 'Theo mùa' };
export const SEASONS = ['Tết', 'Trung thu', 'Khai giảng', '20/11', 'Giáng sinh'];
const VN = 7 * 36e5;
export const vnDay = (ts = now()) => new Date(ts + VN).toISOString().slice(0, 10);
const getSetting = (k, dflt) => one('SELECT value FROM music_settings WHERE key=?', k)?.value ?? dflt;
const setSetting = (k, v) => run('INSERT INTO music_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
export const musicEnabled = () => getSetting('enabled', '1') === '1';
const str = (v, max, label) => { const s = String(v ?? '').normalize('NFC').trim(); if (!s) throw new E(`Vui lòng nhập ${label}.`); if (s.length > max) throw new E(`${label} quá dài (tối đa ${max} ký tự).`); return s; };
const sanitizeTitle = v => String(v ?? '').normalize('NFC').replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
export const titleFromFilename = name => sanitizeTitle(String(name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')) || 'Nhạc nền';
const urlOk = v => { const s = String(v || '').trim(); if (!s) return ''; let u; try { u = new URL(s); } catch { throw new E('Liên kết giấy phép không hợp lệ.'); } if (!/^https?:$/.test(u.protocol)) throw new E('Liên kết giấy phép phải bắt đầu bằng http:// hoặc https://.'); return u.href; };
const dayOk = v => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) || Number.isNaN(Date.parse(v))) throw new E('Ngày không hợp lệ (dạng YYYY-MM-DD).'); return String(v); };
const seasonActive = s => s && s.start_day <= vnDay() && vnDay() <= s.end_day;

/* --- Quyền xem tệp nhạc: chỉ khi tính năng đang bật và bài đang hiện ---
 * (chủ tệp/quản trị viên đã được canFile cho qua trước khi tới đây). */
export function canMusic(u, f) {
  if (!musicEnabled()) return false;
  const t = one('SELECT t.*, s.start_day, s.end_day FROM music_tracks t LEFT JOIN music_seasons s ON s.id=t.season_id WHERE t.file_id=? AND coalesce(t.deleted,0)=0', f.id);
  if (!t || t.hidden) return false;
  if (t.grp === 'season' && !seasonActive(t)) return false;
  return true;
}

/* --- Danh sách cho bảng nhạc (người đã đăng nhập): chỉ bài đang hiện ---
 * Nhóm theo mùa chỉ hiện khi đang trong dịp; nhóm đó lên đầu danh sách. */
export function playerData() {
  if (!musicEnabled()) return { enabled: false, groups: [], credits: [] };
  const rows = all('SELECT t.*, s.label season_label, s.start_day, s.end_day FROM music_tracks t LEFT JOIN music_seasons s ON s.id=t.season_id WHERE t.hidden=0 AND coalesce(t.deleted,0)=0 ORDER BY t.pos');
  const vis = rows.filter(t => t.grp !== 'season' || seasonActive(t));
  const groups = [];
  const seasonal = vis.filter(t => t.grp === 'season');
  if (seasonal.length) groups.push({ key: 'season', label: `Theo mùa · ${seasonal[0].season_label}`, tracks: seasonal.map(pub) });
  for (const k of ['focus', 'relax', 'nature']) { const ts = vis.filter(t => t.grp === k); if (ts.length) groups.push({ key: k, label: GROUPS[k], tracks: ts.map(pub) }); }
  const seen = new Set(), credits = [];
  for (const t of vis) {
    if (!t.source && !t.license_url) continue;
    const k = t.source + '|' + t.license_url;
    if (!seen.has(k)) { seen.add(k); credits.push({ title: t.title, artist: t.artist, source: t.source, license_url: t.license_url }); }
  }
  return { enabled: true, groups, credits };
  function pub(t) { return { id: t.id, file_id: t.file_id, title: t.title, artist: t.artist || '', source: t.source || '', license_url: t.license_url || '', season_label: t.season_label || null, duration_sec: t.duration_sec ?? null }; }
}

/* --- Quản trị viên: danh sách đầy đủ (kể cả bài đã ẩn) + dung lượng ổ đĩa --- */
export function adminList() {
  return {
    enabled: musicEnabled(),
    tracks: all(`SELECT t.*, s.label season_label, coalesce(f.size, 0) size
      FROM music_tracks t
      LEFT JOIN music_seasons s ON s.id=t.season_id
      LEFT JOIN files f ON f.id=t.file_id
      WHERE coalesce(t.deleted,0)=0
      ORDER BY t.pos, t.created DESC`).map(t => ({ ...t, file_id: t.file_id, size: Number(t.size || 0), duration_sec: t.duration_sec ?? null })),
    seasons: all('SELECT * FROM music_seasons ORDER BY start_day'),
    storage: musicDiskStats(),
  };
}
export function setEnabled(u, v) { if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới đổi được cài đặt này.', 403); setSetting('enabled', v ? '1' : '0'); return { enabled: musicEnabled() }; }
export function saveTrack(u, d) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới đăng nhạc được.', 403);
  const f = one("SELECT * FROM files WHERE id=? AND deleted IS NULL", String(d.file_id || ''));
  if (!f || f.kind !== 'music') throw new E('Chưa chọn tệp nhạc đã tải lên.');
  if (f.owner !== u.id && u.role !== 'admin') throw new E('Không dùng được tệp này.');
  if (one('SELECT 1 FROM music_tracks WHERE file_id=? AND coalesce(deleted,0)=0', f.id)) throw new E('Tệp này đã là một bài nhạc.');
  const title = sanitizeTitle(d.title) || titleFromFilename(f.name);
  const artist = sanitizeTitle(d.artist || '');
  const source = sanitizeTitle(d.source || '');
  const license_url = urlOk(d.license_url || '');
  const grp = GROUPS[String(d.grp || '')] ? String(d.grp) : 'focus';
  let season_id = null;
  if (grp === 'season') { season_id = String(d.season_id || ''); if (!one('SELECT 1 FROM music_seasons WHERE id=?', season_id)) throw new E('Hãy chọn một mùa cho nhóm Theo mùa.'); }
  const durRaw = Number(d.duration_sec);
  const duration_sec = Number.isFinite(durRaw) && durRaw >= 0 && durRaw <= 86400 ? Math.round(durRaw) : null;
  const pos = (one('SELECT coalesce(max(pos),-1) m FROM music_tracks WHERE coalesce(deleted,0)=0')?.m ?? -1) + 1;
  const id = uid();
  run('INSERT INTO music_tracks(id,file_id,title,artist,grp,season_id,source,license_url,pos,hidden,duration_sec,deleted,created) VALUES(?,?,?,?,?,?,?,?,?,0,?,0,?)', id, f.id, title, artist, grp, season_id, source, license_url, pos, duration_sec, now());
  return { id, title, size: Number(f.size || 0), duration_sec, file_id: f.id };
}
export function renameTrack(u, d) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới đổi tên nhạc được.', 403);
  const t = one('SELECT * FROM music_tracks WHERE id=? AND coalesce(deleted,0)=0', String(d?.id || ''));
  if (!t) throw new E('Không tìm thấy bài nhạc.', 404);
  const title = sanitizeTitle(d?.title);
  if (!title) throw new E('Tên bài không được để trống.');
  run('UPDATE music_tracks SET title=? WHERE id=?', title, t.id);
  return { id: t.id, title };
}
export function deleteTrack(u, id) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới xóa nhạc được.', 403);
  const t = one('SELECT * FROM music_tracks WHERE id=? AND coalesce(deleted,0)=0', String(id || ''));
  if (!t) throw new E('Không tìm thấy bài nhạc.', 404);
  // Xóa mềm để hỗ trợ Hoàn tác ngay trên giao diện; tệp sẽ được dọn khi quá hạn 7 ngày
  run('UPDATE music_tracks SET deleted=? WHERE id=?', now(), t.id);
  // Dọn các bài đã xóa quá 7 ngày
  const cutoff = now() - 7 * 86400_000;
  for (const old of all('SELECT id, file_id FROM music_tracks WHERE deleted > 0 AND deleted < ?', cutoff)) {
    run('DELETE FROM music_tracks WHERE id=?', old.id);
    run('UPDATE files SET deleted=1 WHERE id=?', old.file_id);
    try { unlinkSync(join(FILES, old.file_id)); } catch { }
  }
  return { ok: true, id: t.id, title: t.title };
}
export function restoreTrack(u, id) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới khôi phục nhạc được.', 403);
  const t = one('SELECT * FROM music_tracks WHERE id=? AND deleted > 0', String(id || ''));
  if (!t) throw new E('Không tìm thấy bài nhạc để hoàn tác.', 404);
  run('UPDATE music_tracks SET deleted=0 WHERE id=?', t.id);
  return { ok: true, id: t.id, title: t.title };
}
export function toggleTrack(u, id, hidden) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới đổi được.', 403);
  const t = one('SELECT * FROM music_tracks WHERE id=?', String(id || ''));
  if (!t) throw new E('Không tìm thấy bài nhạc.');
  run('UPDATE music_tracks SET hidden=? WHERE id=?', hidden ? 1 : 0, t.id);
  return { hidden: !!hidden };
}
export function reorderTracks(u, ids) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới sắp xếp được.', 403);
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new E('Danh sách sắp xếp không hợp lệ.');
  const have = new Set(all('SELECT id FROM music_tracks').map(x => x.id));
  const clean = [...new Set(ids.map(String))].filter(id => have.has(id));
  if (clean.length !== ids.length) throw new E('Có bài nhạc không còn tồn tại.');
  clean.forEach((id, i) => run('UPDATE music_tracks SET pos=? WHERE id=?', i, id));
  return { ok: true };
}
export function saveSeason(u, d) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới đặt mùa được.', 403);
  const label = str(d.label, 40, 'tên mùa');
  if (!SEASONS.includes(label)) throw new E('Mùa chỉ chọn trong: ' + SEASONS.join(', ') + '.');
  const start_day = dayOk(d.start_day), end_day = dayOk(d.end_day);
  if (end_day < start_day) throw new E('Ngày kết thúc phải sau ngày bắt đầu.');
  if (d.id) { if (!one('SELECT 1 FROM music_seasons WHERE id=?', String(d.id))) throw new E('Không tìm thấy mùa.'); run('UPDATE music_seasons SET label=?,start_day=?,end_day=? WHERE id=?', label, start_day, end_day, d.id); return { id: d.id }; }
  const id = uid(); run('INSERT INTO music_seasons(id,label,start_day,end_day,created) VALUES(?,?,?,?,?)', id, label, start_day, end_day, now()); return { id };
}
export function deleteSeason(u, id) {
  if (u.role !== 'admin') throw new E('Chỉ quản trị viên mới xóa mùa được.', 403);
  const s = one('SELECT * FROM music_seasons WHERE id=?', String(id || ''));
  if (!s) throw new E('Không tìm thấy mùa.');
  if (one('SELECT 1 FROM music_tracks WHERE season_id=?', s.id)) throw new E('Còn bài nhạc thuộc mùa này. Hãy chuyển nhóm hoặc xóa bài trước.');
  run('DELETE FROM music_seasons WHERE id=?', s.id);
  return { ok: true };
}

/* --- Trạng thái kỳ thi cho một lượt làm: máy chủ quyết định chế độ Thi /
 * Luyện tập và cờ tắt nhạc; lượt không phải kỳ thi (luyện tập, đề hôm nay)
 * thì không tính là đang thi. Lượt của người khác hoặc không tồn tại thì
 * trả "không thi" (không lộ sự tồn tại). --- */
export function examState(u, attemptId) {
  const a = one("SELECT a.id, s.contest_id FROM attempts a JOIN sets s ON s.id=a.set_id WHERE a.id=? AND a.user_id=? AND a.kind='contest' AND a.submitted IS NULL", String(attemptId || ''), u.id);
  if (!a || !a.contest_id) return { inExam: false };
  const c = one('SELECT music_off, reveal, max_attempts FROM contests WHERE id=?', a.contest_id);
  if (!c) return { inExam: false };
  const cfg = configOf({ id: a.contest_id, reveal: c.reveal, max_attempts: c.max_attempts });
  return { inExam: true, mode: cfg.mode === 'practice' ? 'practice' : 'exam', musicOff: !!c.music_off };
}
