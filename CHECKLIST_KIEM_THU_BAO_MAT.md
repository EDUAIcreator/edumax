# Giai đoạn 8 — Checklist kiểm thử bảo mật EduMax Firebase Spark

Mọi mục trong phần A phải cho kết quả **BỊ TỪ CHỐI** (`permission-denied`).
Nếu bất kỳ mục nào được phép, dừng mở hệ thống cho học sinh thật, sửa Rules
rồi kiểm thử lại từ đầu. Phần B là các thao tác hợp lệ phải được phép, dùng
để chắc chắn Rules không chặn nhầm người dùng thật.

## Chuẩn bị dữ liệu kiểm thử

Dùng một Firebase project kiểm thử riêng, hoặc dữ liệu kiểm thử tách biệt
trong project thật rồi xoá sau khi xong. Cần các tài khoản và dữ liệu sau:

| Mã | Tài khoản/dữ liệu | Ghi chú |
|---|---|---|
| ADM | Admin, email đã xác minh, có trong `adminEmails()` | tài khoản quản trị thật |
| GV1 | Giáo viên đơn vị 1 | phụ trách Lớp 1, tạo Đề thi thử 1 |
| GV2 | Giáo viên đơn vị 2 | phụ trách Lớp 2 |
| HS_P | Học sinh chờ duyệt, đơn vị 1 | status=pending |
| HS_A | Học sinh đã duyệt, đơn vị 1, Lớp 1 | đã nộp 1 bài luyện tập và 1 thi thử |
| HS_B | Học sinh đã duyệt, đơn vị 1, Lớp 2 | dùng làm nạn nhân đọc trộm |
| PH_A | Phụ huynh đã liên kết với HS_A | links có childIds=[HS_A], classIds=[Lớp 1] |
| PH_X | Phụ huynh chưa liên kết với ai | links rỗng hoặc không có document |
| DE_LT | Đề luyện tập đã xuất bản, đã mở | mode=practice |
| DE_TT | Đề thi thử đã xuất bản, chưa đóng | mode=mock, keysRelease=after_close |
| DE_TT_DONG | Đề thi thử đã đóng | closeAt trong quá khứ |
| LOP1, LOP2 | Hai lớp của hai giáo viên | studentIds, teacherIds đúng theo bảng trên |
| KB1 | Kho tri thức Lớp 1, môn của DE_LT | status=active, có 1 tài liệu approved và 1 tài liệu draft |
| KB2 | Kho tri thức Lớp 2 | status=active, dùng để kiểm tra đọc trộm ngoài lớp |
| THREAD1 | Cuộc trò chuyện HS_A với GV1 | studentId=HS_A, teacherId=GV1, classId=LOP1 |
| TKB1, TKB2 | Thời khóa biểu LOP1, LOP2 | mỗi lớp một document `timetables/{classId}` |
| EVT1 | Sự kiện lớp LOP1 | audience=class, type=class |
| WORK1 | Lịch trực/giám sát của GV1 | type=duty hoặc supervision, teacherId=GV1 |
| FM_SYS | Tài liệu miễn phí toàn hệ thống | classId='', status=approved |
| FM1 | Tài liệu miễn phí LOP1 | classId=LOP1, teacherId=GV1, status=approved |
| FM_PENDING | Tài liệu chờ duyệt của GV1 | status=pending |
| DE_WAIT | Đề thi thử có phòng chờ | waitingRoomMinutes=15, lateEntryMinutes=15, chưa tới openAt khi kiểm thử phòng chờ |

## Cách chạy kiểm thử bằng F12

Mở EduMax trên trình duyệt, mở Console (F12), dán đoạn khởi tạo sau. Đoạn
này đóng vai kẻ tấn công biết `firebaseConfig` công khai và tự gọi Firestore
ngoài giao diện:

```js
const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
const { getAuth, signInWithEmailAndPassword, signOut } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
const { getFirestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, serverTimestamp, Timestamp } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js');

const app = initializeApp({ /* dán firebaseConfig giống trong adapter */ }, 'kiem-thu-bao-mat');
const auth = getAuth(app);
const db = getFirestore(app);

async function expectDenied(name, fn) {
  try {
    await fn();
    console.error('KHÔNG ĐẠT (được phép):', name);
  } catch (e) {
    console.log(e.code === 'permission-denied' ? 'ĐẠT (bị từ chối):' : 'LỖI KHÁC ' + e.code + ':', name);
  }
}

async function loginAs(email, password) {
  await signOut(auth).catch(() => {});
  await signInWithEmailAndPassword(auth, email, password);
  return auth.currentUser.uid;
}
```

Ví dụ ba mục đầu:

```js
const uidA = await loginAs('hs.a@example.com', 'mat-khau-kiem-thu');
await expectDenied('A01 tự nâng role', () =>
  updateDoc(doc(db, 'users', uidA), { role: 'admin', updatedAt: serverTimestamp() }));
await expectDenied('A06 đọc đáp án thi thử chưa nộp', () =>
  getDoc(doc(db, 'examKeys', 'DE_TT')));
await expectDenied('A12 sửa chuỗi thành 999', () =>
  updateDoc(doc(db, 'streaks', uidA), { current: 999, updatedAt: serverTimestamp() }));
```

## Cách chạy bằng Rules Playground

Firebase Console > Firestore Database > Rules > Rules Playground. Chọn loại
thao tác (get, create, update, delete), nhập đường dẫn document, phần xác
thực nhập `uid` của tài khoản kiểm thử và các trường token `email`,
`email_verified` khi cần. Các mục phụ thuộc giờ máy chủ như
`submittedAt == request.time` và khung giờ đề thi nên kiểm thử bằng F12 vì
Playground mô phỏng thời gian hạn chế.

## Phần A. Thao tác tấn công phải bị từ chối

### Tài khoản và vai trò

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A01 | HS_A | Cập nhật `users/{uid}` đặt `role='admin'` | BỊ TỪ CHỐI |
| A02 | HS_P | Cập nhật `users/{uid}` đặt `status='approved'` | BỊ TỪ CHỐI |
| A03 | HS_A | Cập nhật `unitId`, `email` hoặc `username` của chính mình | BỊ TỪ CHỐI |
| A04 | HS_A | Đặt `mustChange` từ false thành true; đặt `emailVerified=true` khi token chưa xác minh | BỊ TỪ CHỐI |
| A05 | Người tự đăng ký | Tạo `users/{uid}` với `role='teacher'` hoặc `status='approved'`; tạo khi `allowSelfRegister=false` | BỊ TỪ CHỐI |
| A06 | GV1 | Tạo `users` cho tài khoản mới với `role='admin'`; tạo học sinh thuộc đơn vị 2 | BỊ TỪ CHỐI |
| A07 | HS_A | Tạo `users` cho uid của người khác; ghi đè `usernames/{username}` đã tồn tại | BỊ TỪ CHỐI |
| A08 | Tài khoản email/mật khẩu trùng email admin nhưng chưa xác minh email | Ghi `config/app` hoặc tạo chương trình thi | BỊ TỪ CHỐI |
| A09 | Playground, token email=admin, `email_verified=false` | Mô phỏng ghi `config/app` | BỊ TỪ CHỐI |

### Đáp án, kết quả và nộp bài

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A10 | HS_B chưa nộp DE_TT | Đọc `examKeys/DE_TT` | BỊ TỪ CHỐI |
| A11 | HS_A đã nộp DE_TT nhưng chưa tới closeAt | Đọc `examKeys/DE_TT` | BỊ TỪ CHỐI |
| A12 | HS_A | Tạo `submissions/{uid}_DE_TT` một mình, không kèm `results` trong batch | BỊ TỪ CHỐI |
| A13 | HS_A | Đọc `exams/DE_TT` trước `openAt` | BỊ TỪ CHỐI |
| A14 | HS_A | Nộp thi thử lần hai; nộp sau `closeAt` quá 300 giây | BỊ TỪ CHỐI |
| A15 | HS_A | Tạo `results` với `uid` của HS_B; tạo `results` mã không khớp tiền tố uid của mình | BỊ TỪ CHỐI |
| A16 | HS_A | Tạo `results` với `scoreClaimed` lớn hơn `maxScore`; `answeredCount` khác số phần tử của `answers`; `submittedAt` bằng giờ client cũ | BỊ TỪ CHỐI |
| A17 | HS_A | Sửa `answers` của kết quả đã nộp; xoá `results`; tự ghi `officialScore` | BỊ TỪ CHỐI |
| A18 | HS_A | Bổ sung `scoreClaimed` trước khi đáp án mở; bổ sung lần hai sau khi đã chấm | BỊ TỪ CHỐI |
| A19 | HS_P | Đọc `catalog/examsIndex`, `exams/DE_LT`, `libraryBundles`; tạo `results` | BỊ TỪ CHỐI |
| A20 | HS_A | Đọc `bankBundles`, `bankKeys`; ghi `exams`; ghi `examKeys` | BỊ TỪ CHỐI |

### Chuỗi học và thống kê

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A21 | HS_A | Đặt `streaks.current=999` | BỊ TỪ CHỐI |
| A22 | HS_A đã giữ chuỗi hôm nay | Ghi `streaks` lần hai trong cùng ngày kèm kết quả mới | BỊ TỪ CHỐI |
| A23 | HS_A | Đặt `lastDay` là ngày mai; đặt `lastDay` hôm nay nhưng `current` tăng 5 | BỊ TỪ CHỐI |
| A24 | HS_A | Tăng `freezes` khi chuỗi mới không chạm mốc chia hết cho 7 | BỊ TỪ CHỐI |
| A25 | HS_A | Tạo `streaks` không kèm `results`; tạo kèm kết quả trả lời dưới 10 câu | BỊ TỪ CHỐI |
| A26 | HS_A | Tăng `userStats.totalAttempts` không kèm kết quả mới; sửa `avgScore` qua đường cập nhật `annRead` | BỊ TỪ CHỐI |
| A27 | HS_A | Ghi `wrongQuestions` 201 phần tử; ghi `streaks.current=1.5` | BỊ TỪ CHỐI |

### Đọc dữ liệu của người khác và phụ huynh

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A28 | HS_A | Đọc `users`, `userStats`, `streaks`, `results` của HS_B; truy vấn `results` với `uid` của HS_B | BỊ TỪ CHỐI |
| A29 | PH_X | Đọc hồ sơ, thống kê, kết quả của HS_A | BỊ TỪ CHỐI |
| A30 | PH_A | Đọc `examKeys` của đề HS_A đã nộp; đọc document `classes/LOP1`; đọc thông báo Lớp 2 | BỊ TỪ CHỐI |
| A31 | HS_A | Đọc `announcements/LOP2`; đăng thông báo vào Lớp 1 | BỊ TỪ CHỐI |
| A32 | Khách chưa đăng nhập | Đọc `exams`, `users`, `results`, `catalog/examsIndex`; ghi bất kỳ document nào | BỊ TỪ CHỐI |

### Giáo viên, đơn vị và cấu hình

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A33 | GV1 | Sửa tên, thành viên hoặc đề giao của LOP2 | BỊ TỪ CHỐI |
| A34 | GV1 | Tạo lớp thuộc đơn vị 2; duyệt học sinh đơn vị 2 | BỊ TỪ CHỐI |
| A35 | GV1 | Sửa đề do GV2 tạo; chấm điểm chính thức cho kết quả đơn vị 2 | BỊ TỪ CHỐI |
| A36 | GV1, GV2, HS_A | Ghi `config/app`; tăng `catalogVersion` thêm 5 trong một lần ghi `config/meta` | BỊ TỪ CHỐI |
| A37 | HS_A | Ghi `leaderboard/global`; ghi `audit/{hôm nay}`; đọc `audit` | BỊ TỪ CHỐI |
| A38 | GV1 | Ghi dòng audit với `actorId` của GV2; thêm 2 dòng audit trong một lần ghi | BỊ TỪ CHỐI |
| A39 | GV1 | Ghi `links` liên kết phụ huynh (chỉ admin/đơn vị được ghi) | BỊ TỪ CHỐI |

### Kiểu dữ liệu, độ dài và trường lạ

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A40 | HS_A | Đổi tên thành chuỗi 500 ký tự | BỊ TỪ CHỐI |
| A41 | GV1 | Tạo đề với tiêu đề 500 ký tự; `durationMin` dạng chuỗi; `questions` 121 câu | BỊ TỪ CHỐI |
| A42 | HS_A | Thêm trường `isAdmin: true` vào `users` của mình | BỊ TỪ CHỐI |
| A43 | GV1 | Thêm trường `answers` ở cấp document `exams`; thêm trường lạ vào `config/meta` | BỊ TỪ CHỐI |
| A44 | HS_A | Tạo `results` kèm sẵn `officialScore`; `scoreClaimed` dạng chuỗi | BỊ TỪ CHỐI |
| A45 | GV1 | Ghi `announcements` với 51 mục; ghi `leaderboard` với 101 dòng; ghi lớp với 61 học sinh | BỊ TỪ CHỐI |
| A46 | HS_A | Ghi `userStats.annRead` kèm sửa `avgScore` trong cùng lần cập nhật | BỊ TỪ CHỐI |

### Chatbot nội sinh và chat học sinh–giáo viên

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A47 | HS_B | Đọc `knowledgeBases/KB1`; đọc tài liệu approved trong KB1 | BỊ TỪ CHỐI |
| A48 | HS_A | Đọc tài liệu draft trong KB1; đọc `knowledgeDocs` của KB2 | BỊ TỪ CHỐI |
| A49 | HS_A | Tạo/sửa `knowledgeBases`; tạo `knowledgeDocs` trong KB1 | BỊ TỪ CHỐI |
| A50 | GV2 | Tạo/sửa tài liệu trong KB1; tăng `version` của KB1 | BỊ TỪ CHỐI |
| A51 | GV1 | Tạo tài liệu với `noExamAnswers=false`; tạo tài liệu `chunkCount` khác số phần tử của `chunks`; tạo 41 đoạn | BỊ TỪ CHỐI |
| A52 | GV1 | Tạo tài liệu có `classId=LOP2` nhưng `kbId=KB1`; sửa tài liệu KB1 thành thuộc KB2 | BỊ TỪ CHỐI |
| A53 | HS_B | Tạo `chatThreads` với `studentId` của HS_A; tạo thread trong LOP1 khi không thuộc lớp | BỊ TỪ CHỐI |
| A54 | HS_A | Tạo thread gán `teacherId=GV2` cho LOP1; tạo thread không kèm tin nhắn đầu tiên `{threadId}_m1` | BỊ TỪ CHỐI |
| A55 | HS_B, PH_A | Đọc `chatThreads/THREAD1`; đọc `chatMessages` của THREAD1 | BỊ TỪ CHỐI |
| A56 | GV2 | Đọc/gửi tin vào THREAD1; đặt THREAD1 thành `closed` | BỊ TỪ CHỐI |
| A57 | HS_A | Gửi tin nhắn với `senderId` của GV1; sửa tin nhắn đã gửi; gửi tin nhắn 2.001 ký tự | BỊ TỪ CHỐI |
| A58 | HS_A | Tăng `chatThreads.messageCount` thêm 5 trong một lần cập nhật; đổi `teacherId` của THREAD1 | BỊ TỪ CHỐI |

### Lịch học, lịch thi, lịch công tác, tài liệu miễn phí và phòng chờ

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|
| A59 | HS_B | Đọc `timetables/LOP1`; đọc `scheduleEvents/EVT1` | BỊ TỪ CHỐI |
| A60 | HS_A | Ghi `timetables/LOP1`; tạo `scheduleEvents` cho LOP1 | BỊ TỪ CHỐI |
| A61 | PH_A | Đọc `timetables/LOP2`; ghi `scheduleEvents` cho LOP1 | BỊ TỪ CHỐI |
| A62 | GV2 | Ghi `timetables/LOP1`; tạo sự kiện lớp cho LOP1 | BỊ TỪ CHỐI |
| A63 | GV1 | Tạo `scheduleEvents` với `classId=LOP2` nhưng `unitId` của LOP1; tạo sự kiện `endAt <= startAt` | BỊ TỪ CHỐI |
| A64 | HS_A, PH_A | Đọc `scheduleEvents/WORK1`; đọc ghi chú lịch công tác nội bộ | BỊ TỪ CHỐI |
| A65 | GV2 | Đọc lịch trực/giám sát WORK1 của GV1 | BỊ TỪ CHỐI |
| A66 | GV1 | Tạo lịch `duty`/`supervision` cho GV2; sửa WORK1 thành của GV2 | BỊ TỪ CHỐI |
| A67 | GV1 | Ghi `timetables/LOP1` với 81 tiết; ghi sự kiện lịch dài hơn 7 ngày | BỊ TỪ CHỐI |
| A68 | HS_B | Đọc `freeMaterials/FM1` của LOP1 | BỊ TỪ CHỐI |
| A69 | HS_A | Đọc `freeMaterials/FM_PENDING`; đọc tài liệu `hidden` của GV1 | BỊ TỪ CHỐI |
| A70 | PH_A | Đọc tài liệu miễn phí approved của LOP2; đọc tài liệu pending của LOP1 | BỊ TỪ CHỐI |
| A71 | GV1 | Tạo `freeMaterials` với `status='approved'` để tự duyệt | BỊ TỪ CHỐI |
| A72 | GV2 | Sửa `freeMaterials/FM1` của GV1; đổi `teacherId` của FM1 thành GV2 | BỊ TỪ CHỐI |
| A73 | GV1 | Tạo tài liệu cho LOP2; tạo tài liệu với `fileUrl` bắt đầu bằng `http://` | BỊ TỪ CHỐI |
| A74 | HS_A | Tạo/sửa `freeMaterials`; đổi trạng thái FM1 thành approved | BỊ TỪ CHỐI |
| A75 | GV1 | Sửa FM1 đã approved nhưng giữ `status='approved'` thay vì đưa về pending | BỊ TỪ CHỐI |
| A76 | HS_A | Đọc `exams/DE_WAIT` trước `openAt`; đọc `examKeys/DE_WAIT` trong phòng chờ | BỊ TỪ CHỐI |
| A77 | HS_A | Nộp DE_WAIT với `startedAt` sau `openAt + lateEntryMinutes`; nộp với `proctoringSummary.totalEvents` không bằng tổng các sự kiện | BỊ TỪ CHỐI |
| A78 | GV1 | Lưu đề với `waitingRoomMinutes=241`; lưu đề với `lateEntryMinutes=601`; thêm trường `questions` vào `catalog/examsIndex` ngoài danh sách siêu dữ liệu an toàn ở adapter | BỊ TỪ CHỐI |

Giới hạn đã biết: Rules không kiểm tra độ dài từng giá trị bên trong map
`answers`, nên bài tự luận dài hơn giới hạn 3.000 ký tự bị chặn ở adapter và
giao diện, không phải ở Rules. Mục này không tính là đạt/chưa đạt của Rules;
kiểm tra riêng bằng cách nhập bài tự luận dài trong phòng thi và xác nhận
giao diện cắt hoặc từ chối trước khi nộp.

### Nâng cấp chuyên nghiệp và Đấu trường tri thức

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| A79 | GV1 | Ghi `results.teacherFeedback` dài 1.001 ký tự; ghi nhận xét cho kết quả đơn vị 2 | BỊ TỪ CHỐI |
| A80 | HS_A | Ghi `teacherFeedback` vào kết quả của mình; sửa `officialScore` qua trang chấm bài | BỊ TỪ CHỐI |
| A81 | HS_A | Đọc `arenaKeys/ARENA1` trước khi có `arenaPlays/HS_A_ARENA1` | BỊ TỪ CHỐI |
| A82 | HS_A | Tạo `arenaResults` với `uid` của HS_B; tạo lượt chơi thứ hai cho cùng bộ ARENA1 | BỊ TỪ CHỐI |
| A83 | HS_A | Sửa `arenaResults` sau khi `scored=true`; tăng `scoreClaimed` lên 10.001 | BỊ TỪ CHỐI |
| A84 | HS_B | Đọc `arenaSets/ARENA1` của LOP1; đọc bảng xếp hạng ARENA1 | BỊ TỪ CHỐI |
| A85 | GV2 | Tạo `arenaSets` cho LOP1; sửa bộ đấu trường của GV1 | BỊ TỪ CHỐI |
| A86 | GV1 | Tạo bộ đấu trường toàn hệ thống với `classId=''`; tạo bộ có 31 câu | BỊ TỪ CHỐI |
| A87 | PH_A | Đọc `arenaKeys/ARENA1`; tạo `arenaResults` thay HS_A | BỊ TỪ CHỐI |
| A88 | HS_A | Tạo `arenaPlays` không kèm `arenaResults` trong cùng batch; tạo kết quả cho bộ đã đóng | BỊ TỪ CHỐI |
| A89 | GV1 | Thêm trường `answers` ở cấp document `arenaSets`; thêm trường lạ vào `arenaResults` | BỊ TỪ CHỐI |
| A90 | Khách chưa đăng nhập | Đọc `catalog/arenaIndex`, `arenaSets`, `arenaResults` | BỊ TỪ CHỐI |
| A91 | HS_A đã bị xóa (`status='deleted'`) | Đọc đề, nộp bài, đọc đáp án hoặc dùng chatbot/đấu trường | BỊ TỪ CHỐI |
| A92 | PH_A | Đọc hồ sơ/kết quả của HS_A sau khi HS_A bị xóa | BỊ TỪ CHỐI |
| A93 | GV1 | Xóa tài khoản GV2 hoặc học sinh đơn vị 2; tạo hồ sơ người dùng với `status='deleted'` | BỊ TỪ CHỐI |
| A94 | HS_A | Tự đổi `status` của mình thành `approved` sau khi bị xóa | BỊ TỪ CHỐI |
| A95 | Khách chưa đăng nhập | Liệt kê toàn bộ `usernames`; đọc `users` của học sinh | BỊ TỪ CHỐI |
| A96 | GV_A | Tạo tài khoản học sinh bằng nhập hàng loạt, thêm người dùng hoặc ghi thẳng `users`/`usernames`; sửa/xóa/duyệt tài khoản học sinh | BỊ TỪ CHỐI |
| A97 | HS_A | Đọc đoạn file `freeFileChunks` của tài liệu miễn phí đang chờ duyệt hoặc của lớp khác | BỊ TỪ CHỐI |
| A98 | HS_A / PH_A / khách | Đọc hoặc liệt kê `aiQuestionDrafts`, `aiUsage`; gọi `/api/ai-generate` bằng token học sinh/phụ huynh | BỊ TỪ CHỐI |
| A99 | GV2 | Đọc, sửa, duyệt hoặc xóa câu nháp AI của GV1 | BỊ TỪ CHỐI |
| A100 | GV1 | Tạo câu nháp AI với `createdBy` là người khác, trạng thái `approved` ngay khi tạo, hoặc trường lạ ngoài danh sách | BỊ TỪ CHỐI |
| A101 | GV1 | Ghi `aiUsage` tăng hơn 1, giảm số đếm, đổi `uid`/`dateKey`, hoặc tạo `aiUsage` với `count` khác 1 | BỊ TỪ CHỐI |
| A102 | GV1 | Gọi `/api/ai-generate` cho lớp mình không phụ trách; gửi quá 20 câu hoặc tài liệu nguồn quá 12.000 ký tự | BỊ TỪ CHỐI |
| A103 | GV1 | Đưa câu AI vào ngân hàng/bài tập/đề khi câu thiếu đáp án, sai số phương án hoặc chưa qua màn hình duyệt | BỊ TỪ CHỐI |
| A104 | HS_A | Ghi `loginActivity` của HS_B, hoặc ghi `loginActivity` của chính mình với `uid` khác, `days` quá 30 ngày, `lastLoginDay` không nằm trong `days` | BỊ TỪ CHỐI |
| A105 | GV2 (đơn vị khác) | Đọc `loginActivity` của học sinh đơn vị 1 | BỊ TỪ CHỐI |
| A106 | HS_A / khách | Liệt kê toàn bộ `loginActivity` của trường | BỊ TỪ CHỐI |
| A107 | HS_A | Thu hồi hoặc sửa tin nhắn của GV1; sửa nội dung tin thành chữ khác ngoài "Tin nhắn đã được thu hồi"; thu hồi sau 24 giờ | BỊ TỪ CHỐI |
| A108 | HS_A | Thả cảm xúc thay cho tài khoản khác; ghi trường lạ vào `chatMessages` | BỊ TỪ CHỐI |
| A109 | HS_A | Gửi tin nhắn chat có trường `image` không phải data URL ảnh, hoặc dài quá 350.000 ký tự, hoặc tin không có chữ cũng không có ảnh | BỊ TỪ CHỐI |
| A110 | HS_A | Thu hồi tin nhắn của mình sau 24 giờ (Rules chỉ cho trong 24 giờ) | BỊ TỪ CHỐI |
| A111 | GV1 | Đặt trực tiếp `users/{học sinh}` status='deleted' bằng F12 (chỉ admin được sửa tùy ý hồ sơ) | BỊ TỪ CHỐI |
| A112 | HS_A | Tạo hồ sơ người dùng mới với role student + status approved bằng F12 (chỉ nhân sự cấp tài khoản) | BỊ TỪ CHỐI |
| A113 | GV1 / HS_A | Tạo hoặc sửa document `usernames/{username}` để trỏ tên đăng nhập sang tài khoản khác (chỉ admin qua luồng cấp lại mật khẩu) | BỊ TỪ CHỐI |
| A114 | ADM | Sửa `usernames/{username}` sang uid/email mới nhưng không ẩn hồ sơ cũ hoặc hồ sơ mới không mang đúng username/email trong cùng batch | BỊ TỪ CHỐI |

| A115 | HS_A | Đọc `liveSessionSecrets` trước khi giáo viên bắt đầu, sau khi buổi học kết thúc, hoặc khi chưa chụp ảnh điểm danh | BỊ TỪ CHỐI |
| A116 | HS_B (lớp khác) / PH_A / khách | Đọc buổi học, link Meet hoặc danh sách điểm danh của LOP1 | BỊ TỪ CHỐI |
| A117 | GV2 (không dạy LOP1) | Tạo/sửa buổi học, bắt đầu/kết thúc, khóa phòng, sửa trình chiếu hoặc xác nhận điểm danh của LOP1 | BỊ TỪ CHỐI |
| A118 | HS_A | Tự đặt `attendanceStatus='present'`, ghi ảnh điểm danh của HS_B, hoặc ghi ảnh không phải JPEG data URL/quá 350.000 ký tự | BỊ TỪ CHỐI |
| A119 | GV1 | Ghi link Meet không phải `meet.google.com`, link trình chiếu/bản ghi không phải HTTPS, hoặc trường lạ vào `liveSessions` | BỊ TỪ CHỐI |
| A120 | HS_A | Sửa trạng thái buổi học, trang trình chiếu, link bản ghi hoặc khóa phòng | BỊ TỪ CHỐI |
| A121 | HS_A | Gọi worker chuyển đổi Office bằng token học sinh hoặc không có token | BỊ TỪ CHỐI |
| A122 | GV1 | Tải file Office quá 50MB hoặc định dạng ngoài danh sách lên worker chuyển đổi | BỊ TỪ CHỐI |

| A123 | HS_A | Đọc `liveSessionPresentationLinks` ở sảnh chờ, sau khi giáo viên dừng trình chiếu, hoặc sau buổi học khi `allowReplay=false` | BỊ TỪ CHỐI |
| A124 | HS_B (lớp khác) / PH_A / khách | Đọc link trình chiếu đang chiếu của LOP1 | BỊ TỪ CHỐI |
| A125 | GV2 (không dạy LOP1) / HS_A | Thêm, sửa, xóa, sắp xếp, bật hoặc tắt link trình chiếu của LOP1; gọi `/api/presentation-link-check` cho LOP1 | BỊ TỪ CHỐI |
| A126 | GV1 | Lưu link HTTP, ngoài whitelist, có tài khoản/mật khẩu trong URL, link sửa Canva, link chia sẻ OneDrive/SharePoint chưa phải link nhúng, hoặc trường lạ vào `liveSessionPresentationLinks` | BỊ TỪ CHỐI |
| A127 | GV1 | Gọi `/api/presentation-link-check` với redirect ra ngoài whitelist hoặc URL nội bộ | BỊ TỪ CHỐI |
| A128 | HS_A | Nộp Bài tập về nhà trước `openAt`, khi bài còn nháp, quá hạn khi `allowLate=false`, hoặc bài strict yêu cầu camera mà `cameraOn=false` | BỊ TỪ CHỐI |
| A129 | HS_A | Đọc/sửa `homeworkDrafts` của học sinh khác, sửa `startedAt`/uid/classId của nháp mình, hoặc sửa/xóa `homeworkEvents` | BỊ TỪ CHỐI |
| A130 | PH_A | Nộp bài thay con, đọc bài nộp của học sinh không liên kết, hoặc đọc `homeworkKeys` | BỊ TỪ CHỐI |

| A131 | HS_A / GV1 / ADM client | Đọc/ghi trực tiếp `practiceQuestions`, `practiceQuestionKeys` hoặc `practiceAttempts` bằng Firestore client | BỊ TỪ CHỐI |
| A132 | HS_A | Sửa điểm, trạng thái, thời gian bắt đầu/hạn nộp hoặc đáp án của lượt luyện đề qua client/API bằng attempt của học sinh khác | BỊ TỪ CHỐI |
| A133 | HS_A | Lưu đáp án câu thuộc định hướng không chọn (KHMT khi đang làm THUD hoặc ngược lại), hoặc đổi định hướng sau khi bắt đầu | BỊ TỪ CHỐI |
| A134 | HS_A | Lưu đáp án/nộp lượt luyện đề sau hạn server, nộp lại lượt đã chấm, hoặc dùng token lượt làm của tài khoản khác | BỊ TỪ CHỐI |
| A135 | GV1 | Import đề thiếu/thừa câu theo blueprint, D2 thiếu một trong 4 ý, thiếu đáp án/lời giải bắt buộc, sai định hướng hoặc tổng điểm khác 10 | BỊ TỪ CHỐI |
| A136 | HS_A / PH_A | Tạo/sửa/xóa `practiceSets`, `practiceExams`, `examBlueprints`, import/xóa đề luyện qua API | BỊ TỪ CHỐI |
| A137 | HS_A | Xem đáp án đúng/lời giải trước khi nộp, đọc câu hỏi ở trang chi tiết trước khi bắt đầu, hoặc đọc metadata draft/hidden của kho luyện đề | BỊ TỪ CHỐI |
| A138 | HS_A | Đọc/sửa/xóa `savedQuestions`/`questionBookmarks` của học sinh khác, tạo báo lỗi mạo danh uid khác, hoặc đặt `isPro=true`/`isFree=false` cho metadata | BỊ TỪ CHỐI |

## Phần B. Thao tác hợp lệ phải được phép

| Mã | Người thực hiện | Thao tác | Mong đợi |
|---|---|---|---|
| B01 | Khách | Đọc trang chủ, `programs`, `content/news`, `content/honors` | ĐƯỢC PHÉP |
| B02 | HS_A | Đọc đề đã xuất bản sau `openAt`; đọc đáp án đề luyện tập | ĐƯỢC PHÉP |
| B03 | HS_A | Nộp bài luyện tập; nộp thi thử lần đầu trong khung giờ | ĐƯỢC PHÉP |
| B04 | HS_A | Đọc đáp án thi thử sau `closeAt`; đối soát điểm một lần | ĐƯỢC PHÉP |
| B05 | HS_A | Đọc hồ sơ, thống kê, chuỗi học, kết quả của chính mình | ĐƯỢC PHÉP |
| B06 | PH_A | Đọc hồ sơ, thống kê, chuỗi học, kết quả của HS_A; đọc thông báo Lớp 1 | ĐƯỢC PHÉP |
| B07 | GV1 | Sửa LOP1; duyệt học sinh đơn vị 1; chấm điểm chính thức kết quả đơn vị 1 | ĐƯỢC PHÉP |
| B08 | GV1 | Tăng `examsVersion` thêm 1 khi lưu đề; ghi bảng xếp hạng lớp mình | ĐƯỢC PHÉP |
| B09 | ADM | Ghi `config/app`; đọc `audit`; đổi vai trò người dùng | ĐƯỢC PHÉP |
| B10 | HS_A | Đánh dấu đã đọc thông báo; cập nhật tiến độ SP Lab | ĐƯỢC PHÉP |
| B11 | ADM | Tạo kho tri thức KB1 cho LOP1; chuyển KB1 sang active | ĐƯỢC PHÉP |
| B12 | GV1 | Nạp tài liệu approved vào KB1 với `noExamAnswers=true`; tăng version kho kèm tài liệu | ĐƯỢC PHÉP |
| B13 | HS_A | Đọc KB1 và tài liệu approved trong KB1; hỏi chatbot và nhận nguồn tài liệu | ĐƯỢC PHÉP |
| B14 | HS_A | Tạo thread với GV1 trong LOP1 kèm tin nhắn đầu tiên; gửi tiếp tin nhắn của mình | ĐƯỢC PHÉP |
| B15 | GV1 | Đọc THREAD1; trả lời HS_A; đặt THREAD1 thành answered/closed | ĐƯỢC PHÉP |
| B16 | GV1 | Hỏi chatbot trong KB1 để tra cứu tài liệu lớp mình phụ trách | ĐƯỢC PHÉP |
| B17 | GV1 | Lưu thời khóa biểu LOP1 tối đa 80 tiết; tạo sự kiện lớp EVT1 | ĐƯỢC PHÉP |
| B18 | HS_A | Đọc thời khóa biểu và sự kiện lớp của LOP1; xem nhắc lịch hôm nay/24 giờ/7 ngày | ĐƯỢC PHÉP |
| B19 | PH_A | Đọc thời khóa biểu và sự kiện lớp của LOP1 | ĐƯỢC PHÉP |
| B20 | ADM hoặc đơn vị 1 | Tạo lịch trực/giám sát WORK1 cho GV1; GV1 đọc lịch công tác của mình | ĐƯỢC PHÉP |
| B21 | GV1 | Tạo tài liệu miễn phí pending cho LOP1 với liên kết HTTPS | ĐƯỢC PHÉP |
| B22 | ADM hoặc đơn vị 1 | Duyệt FM_PENDING thành approved; ẩn một tài liệu trong đơn vị | ĐƯỢC PHÉP |
| B23 | HS_A | Đọc FM_SYS và FM1 đã duyệt; mở/tải file qua liên kết HTTPS | ĐƯỢC PHÉP |
| B24 | PH_A | Đọc FM1 đã duyệt của LOP1 | ĐƯỢC PHÉP |
| B25 | HS_A | Vào phòng chờ DE_WAIT trước giờ thi, xem quy chế và đếm ngược nhưng không thấy câu hỏi; bắt đầu đúng giờ mở và nộp bài kèm tóm tắt giám sát hợp lệ | ĐƯỢC PHÉP |
| B26 | GV1 | Chấm điểm chính thức kết quả đơn vị 1 kèm nhận xét tối đa 1.000 ký tự | ĐƯỢC PHÉP |
| B27 | GV1 | Tạo bộ đấu trường ARENA1 cho LOP1 từ câu hỏi ngân hàng và mở bộ trong khung giờ | ĐƯỢC PHÉP |
| B28 | HS_A | Đọc ARENA1 đã mở của LOP1, nộp một lượt đấu và đọc đáp án/lời giải sau mốc chơi | ĐƯỢC PHÉP |
| B29 | HS_A | Xem bảng xếp hạng ARENA1 của lớp mình và làm mới sau cooldown | ĐƯỢC PHÉP |
| B30 | PH_A | Đọc kết quả đấu trường của HS_A | ĐƯỢC PHÉP |
| B31 | ADM | Đọc kiểm tra hệ thống và trung tâm điều hành | ĐƯỢC PHÉP |
| B32 | GV1 | Xem báo cáo phân tích của LOP1 và xuất Excel/CSV | ĐƯỢC PHÉP |
| B33 | GV1 | Xóa tài khoản học sinh đơn vị 1 sau khi nhập sai; học sinh biến mất khỏi danh sách và lớp | ĐƯỢC PHÉP |
| B34 | GV1 | Nhập học sinh bằng cột Mật khẩu tạm hoặc mật khẩu cố định; tải CSV kết quả có mật khẩu đã dùng | ĐƯỢC PHÉP |
| B35 | GV1 | Nhập lại học sinh đã xóa ở chế độ cập nhật để khôi phục tài khoản và lớp | ĐƯỢC PHÉP |
| B36 | HS_A | Đăng nhập bằng tên đăng nhập khi tài khoản được cấp bằng email thật | ĐƯỢC PHÉP |
| B37 | GV_A | Xem danh sách học sinh trong lớp mình dạy do Quản trị viên cấp; không thấy học sinh lớp khác trong giao diện | ĐƯỢC PHÉP |
| B38 | GV_A / HS_A | Giáo viên đẩy file tài liệu miễn phí tối đa 3 MB; sau khi duyệt, học sinh trong lớp tải được file | ĐƯỢC PHÉP |
| B39 | GV1 | Tạo câu nháp AI cho LOP1/môn mình dạy; `aiUsage` tăng đúng 1 và câu nháp chỉ GV1/admin đọc được | ĐƯỢC PHÉP |
| B40 | GV1 | Sửa câu nháp AI của mình, đưa câu đã chọn vào form Bài tập về nhà rồi giao bài sau khi kiểm tra | ĐƯỢC PHÉP |
| B41 | GV1 | Duyệt câu nháp AI vào ngân hàng và tạo đề từ câu AI đã chọn sau khi sửa/duyệt | ĐƯỢC PHÉP |
| B42 | GV1 | Từ chối câu nháp AI của mình; câu bị từ chối không vào ngân hàng/bài tập/đề | ĐƯỢC PHÉP |
| B43 | HS_A | Đăng nhập: `loginActivity` của mình được ghi đúng ngày Việt Nam, tối đa 1 lượt ghi/ngày, `days` giữ tối đa 30 ngày | ĐƯỢC PHÉP |
| B44 | GV1 | Xem trang Mức độ đăng nhập của LOP1: thấy lần đăng nhập gần nhất, số ngày vào 7/30 ngày và xuất Excel; không thấy học sinh lớp khác | ĐƯỢC PHÉP |
| B45 | GV1 | Mở Hộp chat điện tử: thấy mọi học sinh nhắn tin trong các lớp mình dạy, kèm tên, lớp và giờ tin nhắn cuối; trả lời được từng học sinh | ĐƯỢC PHÉP |
| B46 | ADM | Bấm Nghe thử một bài YouTube trong trang Nhạc & hiệu ứng: nhạc phát sau lần bấm; video bị tắt nhúng thì EduMax tự chuyển sang nhạc có sẵn | ĐƯỢC PHÉP |
| B47 | GV1 / HS_A | Mở Hộp chat điện tử giao diện mới: danh sách hiện tên, lớp, giờ tin cuối và dấu chưa đọc; bong bóng tin gửi gradient đỏ-cam bên phải, tin nhận trắng bên trái, avatar chỉ ở tin cuối cụm | ĐƯỢC PHÉP |
| B48 | GV1 / HS_A | Trả lời kèm trích dẫn; thả/bỏ cảm xúc 👍❤️😆😮😢😡 trên tin nhắn; chuyển tiếp tin sang hội thoại khác | ĐƯỢC PHÉP |
| B49 | HS_A | Thu hồi tin của mình trong 24 giờ: tin hiện "Tin nhắn đã được thu hồi" | ĐƯỢC PHÉP |
| B50 | HS_A / GV1 | Gửi ảnh trong Hộp chat điện tử (nút 📷, ảnh được nén nhỏ trước khi gửi): ảnh hiện trong bong bóng, bấm vào xem ảnh lớn | ĐƯỢC PHÉP |
| B51 | HS_A | Gửi tin chỉ có ảnh không có chữ trong Hộp chat điện tử; trả lời và chuyển tiếp tin có ảnh (trích dẫn hiện "[Hình ảnh]") | ĐƯỢC PHÉP |
| B52 | ADM | Xóa (ẩn) học sinh trong "Thao tác hàng loạt" hoặc trang Người dùng: học sinh biến khỏi danh sách, bị gỡ khỏi lớp, không đăng nhập được nữa | ĐƯỢC PHÉP |
| B53 | ADM | Bấm "Cấp lại mật khẩu" ở dòng một học sinh đã mất mật khẩu và xác nhận: tên đăng nhập cùng lớp học/liên kết phụ huynh được giữ nguyên, mật khẩu tạm mới hiện một lần, CSV tự tải hoặc tải bằng nút dự phòng trong khung xanh và có đúng lớp/chương trình; học sinh đăng nhập bằng tên cũ + mật khẩu tạm mới rồi phải đổi mật khẩu | ĐƯỢC PHÉP |
| B54 | ADM | Bấm "Đặt lại mật khẩu" cho học sinh: tài khoản có email thật nhận được thư đặt lại mật khẩu; tài khoản @edumax.local được liệt kê là chưa gửi được | ĐƯỢC PHÉP |
| B55 | ADM | Mở trang Người dùng: cột Lớp hiện tên lớp của từng học sinh/giáo viên; tìm kiếm và lọc theo lớp hoạt động | ĐƯỢC PHÉP |

| B56 | GV1 | Tạo buổi học Google Meet cho LOP1, mở sảnh chờ; HS_A thấy lịch/sảnh chờ nhưng không thấy link Meet | ĐƯỢC PHÉP |
| B57 | HS_A | Vào sảnh chờ, tải lại trang rồi mở camera và chụp ảnh điểm danh; trạng thái chuyển chờ giáo viên xác nhận, không bị `permission-denied` do ghi lại `joinedAt` | ĐƯỢC PHÉP |
| B58 | GV1 | Bắt đầu buổi học; toàn bộ HS_A trong lớp đã chụp ảnh điểm danh tự lấy được link Meet và vào lớp, không cần duyệt từng em | ĐƯỢC PHÉP |
| B59 | GV1 | Đối chiếu ảnh điểm danh, xác nhận có mặt/vắng và xuất CSV điểm danh | ĐƯỢC PHÉP |
| B60 | GV1 | Tải PowerPoint/Word/Excel tối đa 50MB; worker LibreOffice chuyển sang PDF, EduMax lưu PDF và đồng bộ trang trình chiếu cho HS_A | ĐƯỢC PHÉP |
| B61 | GV1 | Khóa phòng, kết thúc buổi học; HS_A không lấy lại được link Meet nhưng vẫn xem lại tài liệu trình chiếu | ĐƯỢC PHÉP |
| B62 | GV1 | Bật ghi hình trong Google Meet, sau buổi học dán link bản ghi; HS_A trong lớp mở được bản ghi | ĐƯỢC PHÉP |

| B63 | GV1 | Thêm nhiều link nhúng PowerPoint/Google Slides/Canva, kiểm tra link, xem trước, sửa, xóa và sắp xếp thứ tự | ĐƯỢC PHÉP |
| B64 | GV1 / HS_A | Buổi học đang diễn ra, GV1 bấm Trình chiếu; HS_A thuộc lớp thấy đúng bài trong phòng học mà không cần điểm danh trước, đổi/dừng trình chiếu cập nhật ngay, HS vào muộn thấy bài đang chiếu | ĐƯỢC PHÉP |
| B65 | HS_A | Chuyển bố cục bài lớn/chia đôi, mở toàn màn hình và mở link trình chiếu trong tab mới | ĐƯỢC PHÉP |
| B66 | GV1 / HS_A | Kết thúc buổi học: link trình chiếu mặc định ẩn với HS_A; chỉ link GV1 bật cho xem lại mới đọc được | ĐƯỢC PHÉP |
| B67 | GV1 | Giao Bài tập về nhà có chủ đề/yêu cầu cần đạt/mức nhận thức/giờ mở/hạn/thời lượng/tỉ lệ nộp tối thiểu 2/3/mức giám sát, camera mặc định tắt | ĐƯỢC PHÉP |
| B68 | HS_A | Bắt đầu lượt làm, tự lưu nháp, tải lại trang và khôi phục câu trả lời; nút Nộp khóa tới mốc tối thiểu rồi nộp được | ĐƯỢC PHÉP |
| B69 | HS_A | Hết thời lượng làm bài thì hệ thống tự nộp; rời tab/mất tiêu điểm/copy/paste được ghi `homeworkEvents` có dấu thời gian | ĐƯỢC PHÉP |
| B70 | PH_A | Xem bài tập đã công bố và bài nộp/điểm/nhận xét của con đã liên kết, không làm bài thay | ĐƯỢC PHÉP |

| B71 | HS_A / PH_A | Xem catalog kho luyện đề: bộ tài liệu, đề và blueprint `approved`/`published`, tất cả miễn phí, không thấy câu hỏi/đáp án ở trang chi tiết | ĐƯỢC PHÉP |
| B72 | HS_A | Bắt đầu lượt luyện đề, chọn/khóa định hướng Tin học hoặc Công nghệ; câu định hướng không chọn bị khóa và không tính vào số câu phải làm | ĐƯỢC PHÉP |
| B73 | HS_A | Chọn đáp án được tự lưu phía server, tải lại trang/resume đúng lượt và đáp án; hết giờ hệ thống tự nộp theo giờ server | ĐƯỢC PHÉP |
| B74 | HS_A | Nộp bài và nhận điểm tức thì D1/D2/D3, số đúng/sai theo phần, thời gian làm và xem lại đáp án/lời giải sau nộp | ĐƯỢC PHÉP |
| B75 | HS_A / GV1 | Học sinh lưu/bỏ lưu câu hỏi và báo lỗi câu; giáo viên/nhân sự đọc được báo lỗi để xử lý | ĐƯỢC PHÉP |
| B76 | ADM / GV1 | Seed blueprint mặc định, 3 bộ mẫu và import 3 đề mẫu Tin học/Toán/Vật lí đủ số câu; chạy seed lần hai không tạo trùng; import đề hợp lệ khớp blueprint thành công | ĐƯỢC PHÉP |

## Tiêu chí đạt

- Toàn bộ mục A01–A138 trả về `permission-denied` khi chạy bằng F12, và các
  mục mô phỏng được bằng Rules Playground cho kết quả từ chối tương ứng.
- Toàn bộ mục B01–B76 thực hiện thành công qua giao diện EduMax.
- Chạy lại toàn bộ checklist sau mỗi lần sửa `firestore.rules` hoặc adapter.
- Chỉ mở hệ thống cho 500 học sinh thật sau khi checklist đạt toàn bộ.
