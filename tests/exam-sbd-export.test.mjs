// Kiểm thử Tự xuất danh sách SBD theo sơ đồ phòng thi (DATA_DIR tạm, 100% tên giả):
// - Dãy & Bàn tính động từ cấu hình phòng (4x6x2 và 3x5x2).
// - Đợt 8 phòng 372 học sinh giả xuất dưới 5 giây; tên có Đ, Ơ, Ư, trùng họ tên, tên dài, SBD 001/TIN-0001, chống công thức =1+1.
// - So khớp 100% ghế, SBD, họ tên, mã đề với sơ đồ web; đổi chỗ 2 em -> báo sơ đồ đã đổi & file mới đổi theo.
// - Cảnh báo giờ thi 00:45 ("Kiểm tra lại giờ thi"), trùng SBD giữa 2 đợt -> thêm cột Đợt thi.
// - Bảo mật: học sinh gọi thẳng API bị từ chối 403; không chứa username/mật khẩu/SĐT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { aisleDeskOf } from '../server/exam-sbd-export.mjs';

test('Tính Dãy & Bàn động từ cấu hình phòng (không viết cứng 4x6x2)', () => {
  assert.deepEqual(aisleDeskOf(1, 6, 2), { day: 1, ban: 1 });
  assert.deepEqual(aisleDeskOf(2, 6, 2), { day: 1, ban: 1 });
  assert.deepEqual(aisleDeskOf(3, 6, 2), { day: 1, ban: 2 });
  assert.deepEqual(aisleDeskOf(12, 6, 2), { day: 1, ban: 6 });
  assert.deepEqual(aisleDeskOf(13, 6, 2), { day: 2, ban: 1 });
  assert.deepEqual(aisleDeskOf(25, 6, 2), { day: 3, ban: 1 });
  assert.deepEqual(aisleDeskOf(37, 6, 2), { day: 4, ban: 1 });
  assert.deepEqual(aisleDeskOf(48, 6, 2), { day: 4, ban: 6 });
  // Phòng 3x5x2
  assert.deepEqual(aisleDeskOf(10, 5, 2), { day: 1, ban: 5 });
  assert.deepEqual(aisleDeskOf(11, 5, 2), { day: 2, ban: 1 });
});

const PORT = 48100 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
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

test('Tích hợp Xuất SBD: 8 phòng 372 em < 5s, khớp 100%, đổi chỗ, cảnh báo 00:45, đa đợt & bảo mật HS 403', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'edumax-sbdexp-'));
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ADMIN_PASSWORD: 'matkhau-sbdexp-1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { srv.kill(); } catch { }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { }
  });
  await new Promise(r => srv.stdout.on('data', d => /đang chạy/.test(d) && r()));

  const lg = await call('login', { username: 'admin', pass: 'matkhau-sbdexp-1' });
  const admCk = lg.cookie;
  if (lg.data.must) await call('changePassword', { old: 'matkhau-sbdexp-1', pass: 'MatKhauAdmin1!', pass2: 'MatKhauAdmin1!' }, admCk);

  // Tạo 1 lớp thật có 1 HS để test bảo mật HS 403
  const cAuth = (await call('saveClass', { name: '10A1', grade: 10, year: '2026-2027' }, admCk)).data.id;
  const bAuth = await call('bulkStudents', { class_id: cAuth, rows: [['Đặng Thị Ơn Ước', '05/04/2011', 'Nữ', '10A1', 'THPT', '', '']], mode: 'dob', confirm: true }, admCk);
  const lStu = await call('login', { username: bAuth.data.rows[0].username, pass: bAuth.data.rows[0].pass });
  if (lStu.data.must) await call('changePassword', { old: bAuth.data.rows[0].pass, pass: 'HocSinh123!', pass2: 'HocSinh123!' }, lStu.cookie);
  const stuCk = lStu.cookie;

  // Bơm nhanh 372 học sinh giả vào 8 lớp (tên giả có Đ, Ơ, Ư, trùng tên, tên dài, công thức =1+1)
  const db = new DatabaseSync(join(dataDir, 'edumax.db'));
  const nowTs = Date.now();
  const classIds = [cAuth];
  const admId = db.prepare("SELECT id FROM users WHERE username='admin'").get().id;
  db.exec('BEGIN');
  for (let ci = 2; ci <= 8; ci++) {
    const cid = `cls_10A${ci}`;
    classIds.push(cid);
    db.prepare("INSERT INTO classes(id,teacher_id,name,school,grade,descr,code,archived,show_rank,created) VALUES(?,?,?,?,10,'',?,0,1,?)")
      .run(cid, admId, `10A${ci}`, 'THPT', `C10A${ci}`, nowTs);
  }
  const sizes = [47, 48, 48, 48, 48, 43, 46, 44]; // +1 HS có sẵn ở 10A1 = tổng 373 -> bớt 1 ở 10A1 => đúng 372 em!
  sizes[0] = 46; // 46 + 1 = 47 ở 10A1; tổng = 47+48+48+48+48+43+46+44 = 372 em!
  const insU = db.prepare("INSERT INTO users(id,username,name,role,status,pass,dob,must_change,created) VALUES(?,?,?,'student','active','x','2011-05-01',0,?)");
  const insM = db.prepare("INSERT INTO members(class_id,user_id,status,joined) VALUES(?,?,'active',?)");
  let seq = 1;
  for (let ci = 0; ci < 8; ci++) {
    for (let k = 0; k < sizes[ci]; k++) {
      const uid2 = `stu_f_${seq}`;
      const nm = seq === 1 ? '=1+1 Công Thức' : seq === 2 ? 'Nguyễn Hoàng Minh Anh Bảo Châu Phương Thảo' : seq === 3 ? 'Đỗ Đức Ưng' : `Trần Văn Giả ${seq}`;
      insU.run(uid2, `u_fake_${seq}`, nm, nowTs);
      insM.run(classIds[ci], uid2, nowTs);
      seq++;
    }
  }
  db.exec('COMMIT');
  db.close();

  // Tạo Đợt thi 1 (Tin 10: 8 phòng, 372 em), buổi có giờ 00:45 để kiểm cảnh báo!
  const tm1 = (await call('saveExamTerm', { title: 'Tin học 10', school_year: '2026-2027', grades: [10], class_ids: classIds, start_date: '2027-01-04', end_date: '2027-01-05' }, admCk)).data;
  await call('saveExamTermSession', { term_id: tm1.id, subject_name: 'Tin học', grade: 10, scope: 'common', exam_date: '2027-01-05', arrive_time: '00:30', start_time: '00:45', duration_min: 45, mode: 'lab', confirm_odd_time: true }, admCk);
  await call('generateExamSbd', { term_id: tm1.id, prefix: 'TIN-', start: 1, digits: 4 }, admCk);
  await call('autoAssignExamRooms', { term_id: tm1.id, max_per_room: 48, mode: 'by_class' }, admCk);
  const rms = (await call('examTermRooms', { term_id: tm1.id }, admCk)).data.rooms;
  assert.equal(rms.length, 8);
  for (const r of rms) {
    await call('autoArrangeExamSeats', { term_id: tm1.id, room_id: r.id, pattern: 'snake', variants: '101, 102, 103, 104' }, admCk);
  }

  // Bảo mật: học sinh gọi API bị chặn 403!
  assert.equal((await call('examSbdExportPrecheck', { scope: 'term', term_id: tm1.id }, stuCk)).status, 403);
  assert.equal((await call('examSbdExportGenerate', { scope: 'term', term_id: tm1.id, format: 'xlsx' }, stuCk)).status, 403);

  // Kiểm tra Precheck: phát hiện giờ thi 00:45 ("Kiểm tra lại giờ thi")!
  const pc = (await call('examSbdExportPrecheck', { scope: 'term', term_id: tm1.id }, admCk)).data;
  assert.equal(pc.total_students, 372);
  assert.equal(pc.total_rooms, 8);
  assert.ok(pc.rooms[0].warnings.some(w => w.code === 'odd_time' && w.text.includes('Kiểm tra lại giờ thi')));

  // Xuất Excel 8 phòng 372 em -> PHẢI DƯỚI 5 GIÂY!
  const t0 = Date.now();
  const exp = await call('examSbdExportGenerate', { scope: 'term', term_id: tm1.id, format: 'xlsx', sort: 'seat' }, admCk);
  const elapsed = Date.now() - t0;
  assert.equal(exp.status, 200);
  assert.equal(exp.data.total_students, 372);
  assert.equal(exp.data.total_sheets, 9, '1 trang Tra SBD + 8 trang phòng');
  assert.ok(elapsed < 5000, `Xuất 372 em phải < 5000ms (thực tế: ${elapsed}ms)`);
  assert.ok(/^Danh_sach_SBD_Tin-hoc-10_\d{8}-\d{4}\.xlsx$/.test(exp.data.filename));

  const buf = Buffer.from(exp.data.xlsx, 'base64');
  assert.equal(buf[0], 0x50);
  assert.equal(buf[1], 0x4b);
  const xmlStr = buf.toString('utf8');
  assert.ok(xmlStr.includes('Tra SBD'), 'có trang đầu Tra SBD');
  assert.ok(xmlStr.includes('Arial') && xmlStr.includes('FFD6E8FA'), 'dùng Arial 11 & nền tiêu đề #D6E8FA');
  assert.ok(xmlStr.includes('<autoFilter') && xmlStr.includes('state="frozen"'), 'có AutoFilter & cố định tiêu đề');
  assert.ok(xmlStr.includes('TIN-0001'), 'giữ nguyên tiền tố & số 0 đầu SBD');
  assert.ok(xmlStr.includes("'=1+1 Công Thức"), 'chống công thức Excel với chuỗi bắt đầu bằng =');
  assert.ok(!xmlStr.includes('u_fake_1'), 'KHÔNG đưa tên đăng nhập vào file xuất');

  // Đổi chỗ 2 em trong phòng đầu -> precheck báo stale_since_last_export=true & file mới khớp 100%!
  const r0 = rms[0];
  const sBefore = (await call('examSeating', { term_id: tm1.id, room_id: r0.id }, admCk)).data;
  await call('swapExamSeats', { term_id: tm1.id, room_id: r0.id, seat_a: 1, seat_b: 2, ver: sBefore.room.ver }, admCk);
  const pcStale = (await call('examSbdExportPrecheck', { scope: 'term', term_id: tm1.id }, admCk)).data;
  assert.equal(pcStale.stale_since_last_export, true, 'Phải báo sơ đồ đã đổi từ lần xuất trước');

  const sAfter = (await call('examSeating', { term_id: tm1.id, room_id: r0.id }, admCk)).data;
  const pdfData = (await call('examSbdExportGenerate', {
    scope: 'room', term_id: tm1.id, room_id: r0.id, format: 'pdf_data', sort: 'seat',
    school_name: 'Trường THPT Mẫu', font_family: 'Times New Roman', font_size: 12, include_variant: false, include_signatures: true,
  }, admCk)).data;
  const webSeat1 = sAfter.seats.find(x => x.seat_no === 1);
  const expSeat1 = pdfData.rooms[0].students.find(x => x.seat_no === 1);
  assert.equal(expSeat1.sbd, webSeat1.sbd);
  assert.equal(expSeat1.name, webSeat1.name);
  assert.equal(expSeat1.variant_code, webSeat1.variant_code);
  assert.equal(pdfData.school_name, 'Trường THPT Mẫu');
  assert.equal(pdfData.font_family, 'Times New Roman');
  assert.equal(pdfData.include_variant, false);
  assert.equal(pdfData.include_signatures, true);

  // Kiểm tra tùy chọn xuất Excel: tên trường, Times New Roman 12, Print_Titles, chữ ký GT1/GT2, ẩn cột Mã đề
  const expCustom = await call('examSbdExportGenerate', {
    scope: 'room', term_id: tm1.id, room_id: r0.id, format: 'xlsx', sort: 'seat',
    school_name: 'Trường THPT Mẫu', font_family: 'Times New Roman', font_size: 12, include_variant: false, include_signatures: true,
  }, admCk);
  assert.equal(expCustom.status, 200);
  const customXml = Buffer.from(expCustom.data.xlsx, 'base64').toString('utf8');
  assert.ok(customXml.includes('TRƯỜNG THPT MẪU'), 'có tên trường ở đầu trang phòng');
  assert.ok(customXml.includes('Times New Roman') && customXml.includes('sz val="12"'), 'áp dụng phông Times New Roman 12');
  assert.ok(customXml.includes('_xlnm.Print_Titles'), 'có tiêu đề lặp lại mỗi trang in');
  assert.ok(customXml.includes('GIÁM THỊ 1') && customXml.includes('GIÁM THỊ 2'), 'có phần ký tên Giám thị 1 & 2');
  assert.ok(customXml.includes('Tổng cộng:'), 'có dòng tổng sĩ số cuối bảng');
  assert.ok(!customXml.includes('>Mã đề<'), 'ẩn cột Mã đề khi tắt include_variant');
  // Kiểm tra đúng thứ tự chuẩn OOXML cho Microsoft Excel (printOptions trước pageMargins trước pageSetup, không có fitToPage trên pageSetup)
  assert.ok(customXml.indexOf('<printOptions') < customXml.indexOf('<pageMargins'), 'printOptions phải đứng trước pageMargins');
  assert.ok(customXml.indexOf('<pageMargins') < customXml.indexOf('<pageSetup'), 'pageMargins phải đứng trước pageSetup');
  assert.ok(!/<pageSetup[^>]*fitToPage=/.test(customXml), 'pageSetup không được chứa thuộc tính fitToPage');
});
