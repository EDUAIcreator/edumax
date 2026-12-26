// ============================================================================
// EduMax — js/firebase-adapter.js
// Lớp kết nối Firebase (Auth + Cloud Firestore) cho EduMax trên gói Spark.
//
// Cách dùng trong index.html (không cần build):
//   <script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>
//   <script type="module">
//     import * as EduMaxFirebase from './js/firebase-adapter.js';
//     await EduMaxFirebase.initEduMaxFirebase();
//     EduMaxFirebase.subscribeAuth(({ user, profile }) => { /* cập nhật giao diện */ });
//   </script>
//
// ★★★ BẮT BUỘC SỬA TRƯỚC KHI DÙNG:
//   1. Dán firebaseConfig thật vào FIREBASE_CONFIG bên dưới.
//   2. ADMIN_EMAILS phải khớp danh sách trong firestore.rules.
//   3. Thêm domain Vercel và localhost vào Authorized domains của Firebase Auth.
//
// Nguyên tắc dữ liệu:
//   - Không lưu mật khẩu/mã băm trong Firestore; mật khẩu chỉ nằm ở Firebase Auth.
//   - localStorage chỉ giữ cache danh mục, bản nháp bài làm và tuỳ chọn giao diện.
//   - Không dùng onSnapshot; đọc bằng getDoc/query một lần kèm cache theo phiên bản.
// ============================================================================

// ============================================================================
// 1. CONFIG
// ============================================================================

// ★★★ DÁN firebaseConfig THẬT TẠI ĐÂY (Firebase Console > Project settings)
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCLbbBbuZXKXdl49vH6eZsQxQccu4n2WsU',
  authDomain: 'edumax-44cf9.firebaseapp.com',
  projectId: 'edumax-44cf9',
  storageBucket: 'edumax-44cf9.firebasestorage.app',
  messagingSenderId: '973914644062',
  appId: '1:973914644062:web:2c02a6251e96d61d4fdecf',
};

// ★★★ PHẢI KHỚP adminEmails() TRONG firestore.rules
const ADMIN_EMAILS = ['binhdo1104.gv@gmail.com'];

// Tên đăng nhập nội bộ ánh xạ thành email {username}@edumax.local.
// Hộp thư này không tồn tại nên không nhận được thư đặt lại mật khẩu.
const INTERNAL_EMAIL_DOMAIN = 'edumax.local';

const REFRESH_COOLDOWN_MS = 10000; // nút Làm mới: tối thiểu 10 giây giữa hai lần
const AUTO_REFRESH_MS = 90000; // tự làm mới 90 giây, chỉ khi tab đang hiển thị
const MAX_QUESTIONS_PER_EXAM = 120;
const MAX_QUESTIONS_PER_BANK_BUNDLE = 100;
const MAX_STUDENTS_PER_CLASS = 60;
const MAX_WRONG_QUESTIONS = 200;
const STREAK_HISTORY_DAYS = 35;
const DAILY_GOAL_MIN_ANSWERED = 10;
const MAX_KNOWLEDGE_TEXT_CHARS = 60000;
const MAX_KNOWLEDGE_CHUNKS = 40;
const MAX_KNOWLEDGE_CHUNK_CHARS = 1800;
const MAX_CHAT_TEXT_CHARS = 2000;
const CHAT_SEND_COOLDOWN_MS = 3000;
const MAX_TIMETABLE_ENTRIES = 80;
const MAX_SCHEDULE_EVENTS_PER_CLASS_VIEW = 160;
const SCHEDULE_REMINDER_DAYS = 7;
const DEFAULT_EXAM_RULES_TEXT = 'Thí sinh làm bài độc lập, không mở tài liệu hay ứng dụng khác trong lúc thi. Hãy kiểm tra thiết bị, mạng và không gian yên tĩnh trước giờ thi. Hệ thống ghi nhận ở mức trình duyệt các sự kiện chuyển tab, mất tiêu điểm hoặc thoát toàn màn hình; đây là dữ liệu tham khảo, không phải giám sát tuyệt đối. Hãy kiểm tra kỹ trước khi nộp bài.';

const CATALOG_CACHE_KEY = 'edumax_catalog_cache_v1';
const DRAFT_KEY_PREFIX = 'edumax_draft_';
const LOCAL_ANN_READ_KEY = 'edumax_ann_read_local';
const LOCAL_LAB_PROGRESS_KEY = 'edumax_lab_progress_local';

// ============================================================================
// 2. FIREBASE INIT (SDK v10 modular qua CDN, ghim phiên bản 10.14.1)
// ============================================================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  linkWithPopup,
  verifyBeforeUpdateEmail,
  deleteUser,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  collection,
  getDoc,
  getDocFromCache,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  arrayUnion,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const authReady = setPersistence(auth, browserLocalPersistence).catch(() => {});

let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch (error) {
  db = getFirestore(app);
}

// Firebase Storage: chỉ dùng cho ảnh bài tự luận (essay-photos/...).
// Storage phải được bật trong Firebase Console trước (xem HUONG_DAN_BAT_STORAGE.md).
// Nếu Storage chưa bật, các hàm dưới đây ném lỗi và giao diện dùng bản lưu tạm trên trình duyệt.
const storage = getStorage(app);

let secondaryAuth = null;
async function getSecondaryAuth() {
  if (!secondaryAuth) {
    const secondaryApp = initializeApp(FIREBASE_CONFIG, 'edumax-secondary');
    secondaryAuth = getAuth(secondaryApp);
    await setPersistence(secondaryAuth, inMemoryPersistence).catch(() => {});
  }
  return secondaryAuth;
}

// ============================================================================
// 3. LỖI TIẾNG VIỆT VÀ TIỆN ÍCH NỀN
// ============================================================================

class EduMaxError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'EduMaxError';
    this.code = code || 'edumax/unknown';
    this.cause = cause || null;
  }
}

const ERROR_MESSAGES = {
  'permission-denied': 'Bạn không có quyền thực hiện thao tác này, hoặc nội dung chưa được mở.',
  unauthenticated: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
  unavailable: 'Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.',
  'resource-exhausted': 'Hệ thống đã chạm hạn mức miễn phí hôm nay. Hãy thử lại sau.',
  aborted: 'Dữ liệu vừa thay đổi bởi thao tác khác. Hãy thử lại.',
  'already-exists': 'Dữ liệu này đã tồn tại.',
  'not-found': 'Không tìm thấy dữ liệu cần thiết.',
  'invalid-argument': 'Dữ liệu gửi lên chưa hợp lệ. Hãy kiểm tra lại.',
  'deadline-exceeded': 'Kết nối quá chậm. Hãy thử lại.',
  cancelled: 'Thao tác đã bị huỷ.',
  'failed-precondition': 'Thao tác chưa đủ điều kiện để thực hiện.',
  'auth/invalid-credential': 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  'auth/user-not-found': 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  'auth/wrong-password': 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  'auth/email-already-in-use': 'Email này đã được dùng cho một tài khoản khác.',
  'auth/weak-password': 'Mật khẩu quá yếu. Hãy đặt mật khẩu dài ít nhất 8 ký tự.',
  'auth/too-many-requests': 'Đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại.',
  'auth/network-request-failed': 'Không kết nối được tới máy chủ. Hãy kiểm tra mạng.',
  'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.',
  'auth/popup-closed-by-user': 'Bạn đã đóng cửa sổ đăng nhập.',
  'auth/cancelled-popup-request': 'Yêu cầu đăng nhập trước đó đã bị huỷ. Hãy thử lại.',
  'auth/account-exists-with-different-credential': 'Email này đã có tài khoản bằng mật khẩu. Hãy đăng nhập bằng mật khẩu rồi liên kết Google trong hồ sơ.',
  'auth/credential-already-in-use': 'Tài khoản Google này đã liên kết với một tài khoản EduMax khác.',
  'auth/requires-recent-login': 'Hãy đăng nhập lại rồi thực hiện thao tác này.',
  'auth/operation-not-allowed': 'Phương thức đăng nhập này chưa được bật trong Firebase.',
  'auth/operation-not-supported-in-this-environment': 'Trình duyệt hiện tại không hỗ trợ đăng nhập Google. Hãy mở trang bằng trình duyệt chính của máy.',
};

function friendlyError(error) {
  if (error instanceof EduMaxError) return error;
  const code = (error && error.code) || '';
  const message = ERROR_MESSAGES[code]
    || 'Đã xảy ra lỗi không mong muốn. Hãy thử lại sau.';
  return new EduMaxError(code || 'edumax/unknown', message, error);
}

async function guard(fn) {
  try {
    return await fn();
  } catch (error) {
    throw friendlyError(error);
  }
}

function toMillis(value) {
  if (value == null) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1000000);
  }
  return null;
}

function toTimestamp(value) {
  const ms = toMillis(value);
  return ms == null ? null : Timestamp.fromMillis(ms);
}

function normalizeValue(value) {
  if (value instanceof Timestamp) return value.toMillis();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((key) => { out[key] = normalizeValue(value[key]); });
    return out;
  }
  return value;
}

function snapData(snap) {
  if (!snap || !snap.exists()) return null;
  return { id: snap.id, ...normalizeValue(snap.data()) };
}

async function getRaw(ref) {
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

async function getData(ref) {
  return snapData(await getDoc(ref));
}

async function queryData(q) {
  const snap = await getDocs(q);
  return snap.docs.map(snapData);
}

function sortBy(list, key, desc) {
  return [...list].sort((a, b) => {
    const av = a[key] == null ? 0 : a[key];
    const bv = b[key] == null ? 0 : b[key];
    return desc ? bv - av : av - bv;
  });
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function randomId(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const suffix = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${suffix}`;
}

// ============================================================================
// 4. AUTH — đăng nhập, đăng ký, hồ sơ, mật khẩu
// ============================================================================

let currentUser = null;
let currentProfile = null;
const authListeners = new Set();

function isAdminEmail(user) {
  return !!user
    && !!user.email
    && user.emailVerified === true
    && ADMIN_EMAILS.includes(user.email);
}

function getSession() {
  return { user: currentUser, profile: currentProfile };
}

function requireUser() {
  if (!currentUser) throw new EduMaxError('edumax/not-signed-in', 'Hãy đăng nhập để tiếp tục.');
  return currentUser;
}

function requireProfile() {
  requireUser();
  if (!currentProfile) throw new EduMaxError('edumax/no-profile', 'Tài khoản chưa có hồ sơ EduMax.');
  return currentProfile;
}

function requireApprovedStudent() {
  const profile = requireProfile();
  if (profile.role !== 'student' || profile.status !== 'approved') {
    throw new EduMaxError('edumax/not-approved-student', 'Tài khoản học sinh chưa được duyệt.');
  }
  return profile;
}

function requireStaff() {
  const profile = currentProfile;
  if (isAdminEmail(currentUser)) return profile;
  if (!profile || !['teacher', 'unit'].includes(profile.role)) {
    throw new EduMaxError('edumax/not-staff', 'Chỉ giáo viên, đơn vị hoặc quản trị mới thực hiện được thao tác này.');
  }
  return profile;
}

function requireAdmin() {
  requireUser();
  if (!isAdminEmail(currentUser)) {
    throw new EduMaxError('edumax/not-admin', 'Chỉ quản trị viên mới thực hiện được thao tác này.');
  }
  return currentProfile;
}

function requireApprovedUser() {
  const profile = requireProfile();
  if (!isAdminEmail(currentUser) && profile.status !== 'approved') {
    throw new EduMaxError('edumax/not-approved', 'Tài khoản chưa được duyệt.');
  }
  return profile;
}

async function loadProfile(uid) {
  return getData(doc(db, 'users', uid));
}

async function refreshSessionProfile() {
  currentProfile = currentUser ? await loadProfile(currentUser.uid) : null;
  if (currentProfile) recordLoginActivity().catch(() => {});
  return currentProfile;
}

let loginActivityDayKey = '';
async function recordLoginActivity() {
  const user = currentUser, profile = currentProfile;
  if (!user || !profile) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const key = user.uid + '_' + today;
  if (loginActivityDayKey === key) return null;
  loginActivityDayKey = key;
  try {
    const ref = doc(db, 'loginActivity', user.uid);
    const old = await getData(ref);
    if (old && old.lastLoginDay === today) return old;
    const days = [...((old && old.days) || []), today].filter((d, i, a) => a.indexOf(d) === i).slice(-30);
    await setDoc(ref, { uid: user.uid, unitId: profile.unitId || '', lastLoginAt: serverTimestamp(), lastLoginDay: today, days }, { merge: true });
    return { lastLoginDay: today, days };
  } catch (e) { loginActivityDayKey = ''; return null; }
}

async function loadLoginActivity(uids) {
  const out = {};
  const toMs = x => { if (!x) return 0; if (typeof x === 'number') return x; if (x.toDate) return x.toDate().getTime(); if (x.seconds) return x.seconds * 1000; const t = Date.parse(x); return isNaN(t) ? 0 : t; };
  await Promise.all((uids || []).map(async (uid) => { try { const d = await getData(doc(db, 'loginActivity', uid)); out[uid] = d ? { ...d, lastLoginAtMs: toMs(d.lastLoginAt) } : null; } catch (e) { out[uid] = null; } }));
  return out;
}

function notifyAuthListeners(extra) {
  const payload = {
    user: currentUser,
    profile: currentProfile,
    isAdminEmail: isAdminEmail(currentUser),
    needsProfile: !!currentUser && !currentProfile,
    ...(extra || {}),
  };
  authListeners.forEach((fn) => {
    try { fn(payload); } catch (error) { /* giao diện tự xử lý lỗi hiển thị */ }
  });
}

function subscribeAuth(callback) {
  authListeners.add(callback);
  callback({
    user: currentUser,
    profile: currentProfile,
    isAdminEmail: isAdminEmail(currentUser),
    needsProfile: !!currentUser && !currentProfile,
  });
  return () => authListeners.delete(callback);
}

async function initEduMaxFirebase() {
  await authReady;
  try {
    await getRedirectResult(auth);
  } catch (error) {
    // Lỗi redirect được báo qua subscribeAuth khi giao diện sẵn sàng.
  }
  return new Promise((resolve) => {
    let resolved = false;
    onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      try {
        currentProfile = user ? await loadProfile(user.uid) : null;
      } catch (error) {
        currentProfile = null;
        notifyAuthListeners({ error: friendlyError(error) });
      }
      notifyAuthListeners();
      if (!resolved) {
        resolved = true;
        resolve(getSession());
      }
    });
  });
}

function usernameToEmail(username) {
  return `${String(username || '').trim().toLowerCase()}@${INTERNAL_EMAIL_DOMAIN}`;
}

function sanitizeUsername(raw) {
  const base = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 32);
  return base.length >= 3 ? base : `hs${base}`.slice(0, 32);
}

async function loginWithEmail(email, password) {
  return guard(async () => {
    await authReady;
    const cred = await signInWithEmailAndPassword(auth, String(email).trim(), password);
    currentUser = cred.user;
    await refreshSessionProfile();
    notifyAuthListeners();
    return getSession();
  });
}

async function loginWithUsername(username, password) {
  const cleanUsername = String(username || '').trim().toLowerCase();
  const slugUsername = cleanUsername.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '');
  let email = usernameToEmail(cleanUsername);
  try {
    await authReady;
    for (const candidate of [...new Set([cleanUsername, slugUsername])]) {
      if (!candidate) continue;
      const alias = await getData(doc(db, 'usernames', candidate));
      if (alias && alias.email) { email = alias.email; break; }
    }
  } catch (_) {
    // Rules cũ chưa cho tra cứu tên đăng nhập: giữ cách đăng nhập nội bộ.
  }
  return loginWithEmail(email, password);
}

async function loginWithGoogle() {
  await authReady;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    currentUser = cred.user;
    await refreshSessionProfile();
    notifyAuthListeners();
    return { ...getSession(), redirecting: false };
  } catch (error) {
    const code = error && error.code;
    if (['auth/popup-blocked', 'auth/cancelled-popup-request', 'auth/operation-not-supported-in-this-environment'].includes(code)) {
      await signInWithRedirect(auth, provider);
      return { user: null, profile: null, redirecting: true };
    }
    throw friendlyError(error);
  }
}

async function logout() {
  return guard(async () => {
    await signOut(auth);
    currentUser = null;
    currentProfile = null;
    notifyAuthListeners();
  });
}

async function createProfileBatch(user, profileFields) {
  // Tên đăng nhập đã có người khác giữ thì Rules từ chối cả batch (usernames
  // không cho ghi đè). Đổi sang tên dự phòng gắn hậu tố uid để hồ sơ vẫn tạo được.
  let username = profileFields.username;
  try {
    const alias = await getData(doc(db, 'usernames', username));
    if (alias && alias.uid !== user.uid) {
      username = sanitizeUsername(username + '_' + String(user.uid).slice(0, 6));
    }
  } catch (_) {}
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid), {
    ...profileFields,
    username,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'usernames', username), {
    uid: user.uid,
    email: profileFields.email,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

async function registerStudent({ name, email, username, password, unitId }) {
  return guard(async () => {
    await authReady;
    const cleanUsername = sanitizeUsername(username || String(email).split('@')[0]);
    const cred = await createUserWithEmailAndPassword(auth, String(email).trim(), password);
    try {
      await createProfileBatch(cred.user, {
        name: String(name).trim(),
        email: cred.user.email,
        username: cleanUsername,
        role: 'student',
        status: 'pending',
        unitId,
        mustChange: false,
        emailVerified: cred.user.emailVerified === true,
      });
    } catch (error) {
      await deleteUser(cred.user).catch(() => {});
      await signOut(auth).catch(() => {});
      throw error;
    }
    await sendEmailVerification(cred.user).catch(() => {});
    currentUser = cred.user;
    await refreshSessionProfile();
    notifyAuthListeners();
    return getSession();
  });
}

async function ensureProfileForCurrentUser({ name, username, unitId } = {}) {
  return guard(async () => {
    const user = requireUser();
    const existing = await loadProfile(user.uid);
    if (existing) {
      currentProfile = existing;
      notifyAuthListeners();
      return existing;
    }
    if (isAdminEmail(user)) {
      await createProfileBatch(user, {
        name: name || user.displayName || 'Quản trị hệ thống',
        email: user.email,
        username: sanitizeUsername(username || user.email.split('@')[0]),
        role: 'admin',
        status: 'approved',
        unitId: '',
        mustChange: false,
        emailVerified: true,
      });
      await refreshSessionProfile();
      notifyAuthListeners();
      return currentProfile;
    }
    const appConfig = await getData(doc(db, 'config', 'app'));
    if (!appConfig || appConfig.allowSelfRegister !== true) {
      await signOut(auth).catch(() => {});
      throw new EduMaxError('edumax/not-provisioned', 'Tài khoản này chưa được quản trị cấp. Hãy liên hệ giáo viên hoặc quản trị viên.');
    }
    if (!unitId) {
      throw new EduMaxError('edumax/missing-unit', 'Hãy chọn trường/đơn vị để hoàn tất đăng ký.');
    }
    await createProfileBatch(user, {
      name: name || user.displayName || 'Học sinh',
      email: user.email,
      username: sanitizeUsername(username || user.email.split('@')[0]),
      role: 'student',
      status: 'pending',
      unitId,
      mustChange: false,
      emailVerified: user.emailVerified === true,
    });
    await refreshSessionProfile();
    notifyAuthListeners();
    return currentProfile;
  });
}

async function syncEmailVerifiedFlag() {
  return guard(async () => {
    const user = requireUser();
    await user.reload();
    const profile = await loadProfile(user.uid);
    if (profile && user.emailVerified && !profile.emailVerified) {
      await updateDoc(doc(db, 'users', user.uid), {
        emailVerified: true,
        updatedAt: serverTimestamp(),
      });
      await refreshSessionProfile();
      notifyAuthListeners();
    }
    return currentProfile;
  });
}

async function changePassword(currentPassword, newPassword) {
  return guard(async () => {
    const user = requireUser();
    if (!user.email) throw new EduMaxError('edumax/no-email', 'Tài khoản chưa có email đăng nhập.');
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
    await updateDoc(doc(db, 'users', user.uid), {
      mustChange: false,
      updatedAt: serverTimestamp(),
    });
    await refreshSessionProfile();
    notifyAuthListeners();
  });
}

async function linkGoogleAccount() {
  return guard(async () => {
    const user = requireUser();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await linkWithPopup(user, provider);
    await syncEmailVerifiedFlag();
  });
}

async function requestRealEmailChange(newEmail) {
  return guard(async () => {
    const user = requireUser();
    await verifyBeforeUpdateEmail(user, String(newEmail).trim());
  });
}

async function requestPasswordReset(identifier) {
  return guard(async () => {
    const value = String(identifier || '').trim();
    const email = value.includes('@') ? value : usernameToEmail(value);
    if (email.endsWith(`@${INTERNAL_EMAIL_DOMAIN}`)) {
      throw new EduMaxError(
        'edumax/internal-email-reset',
        'Tài khoản tên đăng nhập nội bộ không nhận được thư đặt lại mật khẩu. Hãy liên hệ giáo viên để được cấp tên đăng nhập mới, hoặc đăng nhập bằng Google đã liên kết.',
      );
    }
    await sendPasswordResetEmail(auth, email);
  });
}

// ============================================================================
// 5. CACHE VÀ DATA LAYER
// ============================================================================

const memoryCache = new Map();
const lastRefreshAt = new Map();
let catalogMem = null;

function canRefresh(key) {
  const last = lastRefreshAt.get(key) || 0;
  return Date.now() - last >= REFRESH_COOLDOWN_MS;
}

function markRefreshed(key) {
  lastRefreshAt.set(key, Date.now());
}

function startAutoRefresh(callback, intervalMs = AUTO_REFRESH_MS) {
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') callback();
  }, intervalMs);
  return () => clearInterval(timer);
}

function readCatalogCache() {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writeCatalogCache(bundle) {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(bundle));
  } catch (error) {
    // Cache danh mục là tuỳ chọn; bỏ qua khi trình duyệt hết chỗ lưu.
  }
}

async function loadMeta() {
  return guard(async () => {
    try {
      return await getData(doc(db, 'config', 'meta'));
    } catch (error) {
      const cached = await getDocFromCache(doc(db, 'config', 'meta')).catch(() => null);
      if (cached) return snapData(cached);
      throw error;
    }
  });
}

async function loadAppConfig() {
  return guard(() => getData(doc(db, 'config', 'app')));
}

async function fetchCatalogParts(light = false) {
  const [programs, units, news, honors, footer, feedbacks, appearance] = await Promise.all([
    queryData(collection(db, 'programs')),
    light ? [] : queryData(collection(db, 'units')),
    getData(doc(db, 'content', 'news')),
    getData(doc(db, 'content', 'honors')),
    getData(doc(db, 'content', 'footer')),
    getData(doc(db, 'content', 'feedbacks')),
    getData(doc(db, 'content', 'appearance')).catch(() => null),
  ]);
  return {
    programs: sortBy(programs.filter((p) => p.active !== false), 'order'),
    units: sortBy(units.filter((u) => u.active !== false), 'name'),
    news: news ? news.items || [] : [],
    honors: honors ? honors.items || [] : [],
    footer: footer && footer.items && footer.items[0] ? footer.items[0] : null,
    feedbacks: feedbacks ? feedbacks.items || [] : [],
    appearance: appearance && appearance.items && appearance.items[0] ? appearance.items[0] : null,
  };
}

async function fetchExamsIndex() {
  const data = await getData(doc(db, 'catalog', 'examsIndex'));
  return data ? data.items || [] : [];
}

async function loadCatalog({ force = false, light = false } = {}) {
  return guard(async () => {
    /* Memo bộ nhớ 90s (25/12/2026, P2-4): lần mount lại trong cùng phiên
       không đọc lại config/meta từ máy chủ. Hết 90s hoặc force=true
       (nút Làm mới) thì kiểm tra lại meta; đổi catalogVersion mới nạp lại
       phần dữ liệu. Giới hạn Spark: không onSnapshot, không đọc thừa. */
    const nowMs = Date.now();
    if (!force && catalogMem && (nowMs - catalogMem.at < 90000) && !(catalogMem.light && !light)) {
      return { meta: catalogMem.meta, ...catalogMem.data };
    }
    const meta = await loadMeta();
    if (!meta) throw new EduMaxError('edumax/not-bootstrapped', 'Hệ thống chưa được khởi tạo cấu hình.');
    const cached = readCatalogCache();
    const catalogFresh = cached && cached.catalogVersion === meta.catalogVersion && !(cached.light && !light);
    const examsFresh = cached && cached.examsVersion === meta.examsVersion;
    if (!force && catalogFresh && examsFresh) return { meta, ...cached.data };
    const data = {
      programs: catalogFresh ? cached.data.programs : [],
      units: catalogFresh ? cached.data.units : [],
      news: catalogFresh ? cached.data.news : [],
      honors: catalogFresh ? cached.data.honors : [],
      footer: catalogFresh ? (cached.data.footer || null) : null,
      feedbacks: catalogFresh ? (cached.data.feedbacks || []) : [],
      appearance: catalogFresh ? (cached.data.appearance || null) : null,
      examsIndex: examsFresh ? cached.data.examsIndex : [],
    };
    if (!catalogFresh || force) Object.assign(data, await fetchCatalogParts(light));
    if ((!examsFresh || force) && currentUser) data.examsIndex = await fetchExamsIndex();
    writeCatalogCache({
      light,
      catalogVersion: meta.catalogVersion,
      examsVersion: meta.examsVersion,
      savedAt: Date.now(),
      data,
    });
    markRefreshed('catalog');
    catalogMem = { at: Date.now(), light, meta, data };
    return { meta, ...data };
  });
}

async function loadLibraryBundle(programId, subjectId) {
  return guard(async () => {
    const key = `library_${programId}_${subjectId}`;
    if (memoryCache.has(key)) return memoryCache.get(key);
    const data = await getData(doc(db, 'libraryBundles', `${programId}_${subjectId}`));
    const items = data ? data.items || [] : [];
    memoryCache.set(key, items);
    return items;
  });
}

async function loadExam(examId) {
  return guard(async () => {
    const exam = await getData(doc(db, 'exams', examId));
    if (!exam) throw new EduMaxError('edumax/exam-not-found', 'Không tìm thấy đề thi.');
    exam.questions = (exam.questions || []).map(stripAnswerFields);
    return exam;
  });
}

async function loadExamKeys(examId) {
  return guard(async () => {
    const keys = await getData(doc(db, 'examKeys', examId));
    if (!keys) throw new EduMaxError('edumax/keys-not-found', 'Đề thi chưa có đáp án.');
    return keys;
  });
}

async function loadSubmission(examId) {
  return guard(async () => {
    const user = requireUser();
    return getData(doc(db, 'submissions', `${user.uid}_${examId}`));
  });
}

async function loadMyStats() {
  return guard(async () => {
    const user = requireUser();
    return getData(doc(db, 'userStats', user.uid));
  });
}

async function loadMyStreak() {
  return guard(async () => {
    const user = requireUser();
    return getData(doc(db, 'streaks', user.uid));
  });
}

async function loadMyClasses() {
  return guard(async () => {
    const profile = requireProfile();
    if (profile.role === 'student') {
      const rows = await queryData(query(collection(db, 'classes'), where('studentIds', 'array-contains', profile.id)));
      return rows.filter((c) => c.active !== false);
    }
    if (profile.role === 'teacher') {
      return queryData(query(collection(db, 'classes'), where('teacherIds', 'array-contains', profile.id)));
    }
    if (profile.role === 'unit') {
      return queryData(query(collection(db, 'classes'), where('unitId', '==', profile.unitId)));
    }
    if (profile.role === 'admin' || isAdminEmail(currentUser)) {
      return queryData(collection(db, 'classes'));
    }
    return [];
  });
}

async function loadClass(classId) {
  return guard(() => getData(doc(db, 'classes', classId)));
}

function readLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}

function writeLocalJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Bỏ qua lỗi lưu tuỳ chọn giao diện.
  }
}

async function loadAnnouncementsForMe(known = {}) {
  return guard(async () => {
    const profile = requireProfile();
    const scopes = ['global'];
    if (profile.role === 'student' || profile.role === 'teacher') {
      const classes = known.classes || await loadMyClasses();
      classes.forEach((c) => scopes.push(c.id));
    }
    if (profile.role === 'parent') {
      const links = await getData(doc(db, 'links', profile.id));
      (links && links.classIds ? links.classIds : []).forEach((id) => scopes.push(id));
    }
    const docs = await Promise.all(scopes.map(async (scopeId) => {
      const data = await getData(doc(db, 'announcements', scopeId)).catch(() => null);
      return data ? { scopeId, className: data.className, items: data.items || [] } : null;
    }));
    const stats = known.stats !== undefined ? known.stats : await loadMyStats().catch(() => null);
    const annRead = { ...readLocalJson(LOCAL_ANN_READ_KEY, {}), ...((stats && stats.annRead) || {}) };
    const merged = [];
    docs.filter(Boolean).forEach((group) => {
      group.items.forEach((item) => {
        merged.push({
          ...item,
          scopeId: group.scopeId,
          className: group.className,
          read: (annRead[group.scopeId] || 0) >= (item.createdAt || 0),
        });
      });
    });
    return sortBy(merged, 'createdAt', true);
  });
}

async function markAnnouncementsRead(scopeIds) {
  return guard(async () => {
    const user = requireUser();
    const now = Date.now();
    const stats = await loadMyStats();
    if (!stats) {
      const local = readLocalJson(LOCAL_ANN_READ_KEY, {});
      scopeIds.forEach((scopeId) => { local[scopeId] = now; });
      writeLocalJson(LOCAL_ANN_READ_KEY, local);
      return;
    }
    const annRead = { ...(stats.annRead || {}) };
    scopeIds.forEach((scopeId) => { annRead[scopeId] = now; });
    await updateDoc(doc(db, 'userStats', user.uid), {
      annRead,
      updatedAt: serverTimestamp(),
    });
  });
}

async function updateLabProgress(key, value) {
  return guard(async () => {
    const user = requireUser();
    const stats = await loadMyStats();
    if (!stats) {
      const local = readLocalJson(LOCAL_LAB_PROGRESS_KEY, {});
      local[key] = value;
      writeLocalJson(LOCAL_LAB_PROGRESS_KEY, local);
      return;
    }
    await updateDoc(doc(db, 'userStats', user.uid), {
      labProgress: { ...(stats.labProgress || {}), [key]: value },
      updatedAt: serverTimestamp(),
    });
  });
}

async function loadLeaderboard(scope) {
  return guard(async () => {
    const data = await getData(doc(db, 'leaderboard', scope));
    return data ? data.entries || [] : [];
  });
}

async function loadMyResults(maxItems = 50) {
  return guard(async () => {
    const user = requireUser();
    const rows = await queryData(query(collection(db, 'results'), where('uid', '==', user.uid)));
    return sortBy(rows, 'submittedAt', true).slice(0, maxItems);
  });
}

async function loadResult(resultId) {
  return guard(() => getData(doc(db, 'results', resultId)));
}

async function loadUser(uid) {
  return guard(() => getData(doc(db, 'users', uid)));
}

async function loadChildBundle(childUid) {
  return guard(async () => {
    const [child, stats, streak, results] = await Promise.all([
      loadUser(childUid),
      getData(doc(db, 'userStats', childUid)),
      getData(doc(db, 'streaks', childUid)),
      queryData(query(collection(db, 'results'), where('uid', '==', childUid))),
    ]);
    return {
      child,
      stats,
      streak,
      results: sortBy(results, 'submittedAt', true).slice(0, 20),
    };
  });
}

async function loadPendingStudents() {
  return guard(async () => {
    if (isAdminEmail(currentUser)) {
      return queryData(query(collection(db, 'users'), where('status', '==', 'pending')));
    }
    const profile = requireStaff();
    const rows = await queryData(query(collection(db, 'users'), where('unitId', '==', profile.unitId)));
    return rows.filter((u) => u.status === 'pending');
  });
}

async function loadUnitUsers() {
  return guard(async () => {
    if (isAdminEmail(currentUser)) return queryData(collection(db, 'users'));
    const profile = requireStaff();
    return queryData(query(collection(db, 'users'), where('unitId', '==', profile.unitId)));
  });
}

async function loadExamResults(examId) {
  return guard(async () => {
    let rows;
    if (isAdminEmail(currentUser)) {
      rows = await queryData(query(collection(db, 'results'), where('examId', '==', examId)));
    } else {
      const profile = requireStaff();
      rows = await queryData(query(
        collection(db, 'results'),
        where('examId', '==', examId),
        where('unitId', '==', profile.unitId),
      ));
    }
    return sortBy(rows, 'submittedAt', true);
  });
}

// Hàng đợi chấm bài chỉ nạp kết quả của tối đa 8 đề trong một lần mở trang
// để tránh đọc toàn bộ lịch sử kết quả trên gói Spark.
async function loadGradingQueue({ examIds = [], maxExams = 8 } = {}) {
  return guard(async () => {
    requireStaff();
    const ids = [...new Set((examIds || []).map((id) => String(id || '')).filter(Boolean))].slice(0, Math.max(1, Math.min(8, Number(maxExams) || 8)));
    const groups = await Promise.all(ids.map((examId) => loadExamResults(examId).catch(() => [])));
    return sortBy(groups.flat(), 'submittedAt', true);
  });
}

async function loadBankBundlesBySubject(subjectId) {
  return guard(async () => {
    requireStaff();
    return queryData(query(collection(db, 'bankBundles'), where('subjectId', '==', subjectId)));
  });
}

// Bản nháp bài làm lưu ở localStorage (không chứa đáp án hay mật khẩu).
function saveDraft(examId, answers, startedAtMs) {
  writeLocalJson(`${DRAFT_KEY_PREFIX}${examId}`, { answers, startedAtMs, savedAt: Date.now() });
}

function loadDraft(examId) {
  return readLocalJson(`${DRAFT_KEY_PREFIX}${examId}`, null);
}

function clearDraft(examId) {
  try {
    localStorage.removeItem(`${DRAFT_KEY_PREFIX}${examId}`);
  } catch (error) {
    // Bỏ qua lỗi xoá bản nháp.
  }
}

// ============================================================================
// 6. CHẤM ĐIỂM PHÍA CLIENT VÀ NỘP BÀI
// Điểm tính ở đây là scoreClaimed (chưa kiểm chứng). Điểm chính thức do
// giáo viên tính lại từ answers + examKeys ở mục Admin.
// ============================================================================

function normalizeShortAnswer(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/,/g, '.');
}

function parseNumberVN(value) {
  const normalized = normalizeShortAnswer(value).replace(/\s/g, '');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function scoreQuestion(question, keyEntry, answer) {
  const points = Number(question.points) || 0;
  if (!keyEntry) return { score: 0, points, correct: false, pending: true };
  if (question.type === 'mcq') {
    const correct = answer === keyEntry.answer;
    return { score: correct ? points : 0, points, correct, pending: false };
  }
  if (question.type === 'truefalse') {
    const expected = Array.isArray(keyEntry.answer) ? keyEntry.answer : [];
    const given = Array.isArray(answer) ? answer : [];
    const statementPoints = Array.isArray(question.statementPoints) && question.statementPoints.length === 4
      ? question.statementPoints
      : [points / 4, points / 4, points / 4, points / 4];
    let score = 0;
    expected.forEach((expectedValue, index) => {
      if (given[index] === expectedValue) score += Number(statementPoints[index]) || 0;
    });
    return { score: round2(score), points, correct: score === points, pending: false };
  }
  if (question.type === 'short') {
    const accepted = Array.isArray(keyEntry.accepted) ? keyEntry.accepted : [keyEntry.answer];
    let correct = accepted.some((item) => normalizeShortAnswer(item) === normalizeShortAnswer(answer));
    if (!correct && keyEntry.tolerance != null) {
      const givenNum = parseNumberVN(answer);
      correct = accepted.some((item) => {
        const expectedNum = parseNumberVN(item);
        return givenNum != null && expectedNum != null
          && Math.abs(givenNum - expectedNum) <= Number(keyEntry.tolerance);
      });
    }
    return { score: correct ? points : 0, points, correct, pending: false };
  }
  // Tự luận: client không chấm, chờ giáo viên ghi điểm chính thức.
  return { score: 0, points, correct: false, pending: true };
}

function computeScore(exam, examKeys, answers) {
  const keyMap = (examKeys && examKeys.answers) || {};
  const sectionScores = {};
  const details = [];
  let score = 0;
  (exam.questions || []).forEach((question) => {
    const result = scoreQuestion(question, keyMap[question.id], answers[question.id]);
    score += result.score;
    sectionScores[question.sectionId] = round2((sectionScores[question.sectionId] || 0) + result.score);
    details.push({ qid: question.id, sectionId: question.sectionId, ...result });
  });
  return { score: round2(score), sectionScores, details };
}

function cleanAnswers(answers) {
  const cleaned = {};
  Object.entries(answers || {}).forEach(([qid, value]) => {
    if (value == null || value === '') return;
    if (Array.isArray(value) && !value.some((item) => typeof item === 'boolean')) return;
    cleaned[qid] = value;
  });
  return cleaned;
}

function todayVNClient() {
  return Math.floor((Date.now() + 25200000) / 86400000);
}

function buildStatsAfterSubmit(oldStats, input) {
  const {
    profile, exam, resultId, scored, scoreResult, submittedAtMs,
  } = input;
  const bySubject = { ...((oldStats && oldStats.bySubject) || {}) };
  const subjectAgg = { attempts: 0, scored: 0, total10: 0, ...(bySubject[exam.subjectId] || {}) };
  subjectAgg.attempts += 1;
  let wrongQuestions = [...((oldStats && oldStats.wrongQuestions) || [])];
  if (scored && scoreResult) {
    subjectAgg.scored += 1;
    subjectAgg.total10 = round2(subjectAgg.total10 + (exam.maxScore > 0 ? (scoreResult.score / exam.maxScore) * 10 : 0));
    scoreResult.details.forEach((detail) => {
      const index = wrongQuestions.findIndex((w) => w.qid === detail.qid && w.examId === exam.id);
      if (!detail.pending && !detail.correct) {
        if (index >= 0) {
          wrongQuestions[index] = {
            ...wrongQuestions[index],
            wrongCount: (wrongQuestions[index].wrongCount || 1) + 1,
            lastWrongAt: submittedAtMs,
          };
        } else {
          wrongQuestions.push({
            qid: detail.qid,
            examId: exam.id,
            subjectId: exam.subjectId,
            wrongCount: 1,
            lastWrongAt: submittedAtMs,
          });
        }
      } else if (detail.correct && index >= 0) {
        const nextCount = (wrongQuestions[index].wrongCount || 1) - 1;
        if (nextCount <= 0) wrongQuestions.splice(index, 1);
        else wrongQuestions[index] = { ...wrongQuestions[index], wrongCount: nextCount };
      }
    });
    wrongQuestions = sortBy(wrongQuestions, 'lastWrongAt', true).slice(0, MAX_WRONG_QUESTIONS);
  }
  bySubject[exam.subjectId] = subjectAgg;
  const totals = Object.values(bySubject).reduce(
    (acc, item) => ({ scored: acc.scored + (item.scored || 0), total10: acc.total10 + (item.total10 || 0) }),
    { scored: 0, total10: 0 },
  );
  const recent = [
    {
      resultId,
      examId: exam.id,
      title: exam.title,
      mode: exam.mode,
      score: scored && scoreResult ? scoreResult.score : null,
      maxScore: exam.maxScore,
      submittedAt: submittedAtMs,
    },
    ...((oldStats && oldStats.recent) || []),
  ].slice(0, 20);
  return {
    unitId: profile.unitId,
    totalAttempts: ((oldStats && oldStats.totalAttempts) || 0) + 1,
    avgScore: totals.scored > 0 ? round2(totals.total10 / totals.scored) : 0,
    bySubject,
    recent,
    wrongQuestions,
    annRead: { ...readLocalJson(LOCAL_ANN_READ_KEY, {}), ...((oldStats && oldStats.annRead) || {}) },
    labProgress: { ...readLocalJson(LOCAL_LAB_PROGRESS_KEY, {}), ...((oldStats && oldStats.labProgress) || {}) },
    lastResultId: resultId,
    lastScoredResultId: scored ? resultId : ((oldStats && oldStats.lastScoredResultId) || ''),
    updatedAt: serverTimestamp(),
  };
}

function buildStreakAfterSubmit(oldStreak, profile, answeredCount, totalQuestions, resultId) {
  const goal = Math.min(DAILY_GOAL_MIN_ANSWERED, totalQuestions);
  if (answeredCount < goal) return null;
  const today = todayVNClient();
  if (!oldStreak) {
    return {
      unitId: profile.unitId,
      current: 1,
      best: 1,
      lastDay: today,
      freezes: 0,
      history: [today],
      lastResultId: resultId,
      updatedAt: serverTimestamp(),
    };
  }
  if (oldStreak.lastDay >= today) return null;
  const gap = today - oldStreak.lastDay;
  let current = 1;
  let freezes = oldStreak.freezes || 0;
  if (gap === 1) {
    current = (oldStreak.current || 0) + 1;
  } else if (gap === 2 && freezes > 0) {
    current = (oldStreak.current || 0) + 1;
    freezes -= 1;
  }
  if (current % 7 === 0 && freezes < 3) freezes += 1;
  const history = [...(oldStreak.history || []), today].slice(-STREAK_HISTORY_DAYS);
  return {
    unitId: profile.unitId,
    current,
    best: Math.max(oldStreak.best || 0, current),
    lastDay: today,
    freezes,
    history,
    lastResultId: resultId,
    updatedAt: serverTimestamp(),
  };
}

function cleanProctoringSummary(summary = {}) {
  const clamp = (value) => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
  const tabHidden = clamp(summary.tabHidden);
  const blur = clamp(summary.blur);
  const fullscreenExit = clamp(summary.fullscreenExit);
  const copyBlocked = clamp(summary.copyBlocked);
  const contextMenuBlocked = clamp(summary.contextMenuBlocked);
  return {
    tabHidden,
    blur,
    fullscreenExit,
    copyBlocked,
    contextMenuBlocked,
    totalEvents: tabHidden + blur + fullscreenExit + copyBlocked + contextMenuBlocked,
  };
}

async function submitExam({ exam, answers, startedAtMs, classId = '', proctoringSummary = {} }) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const cleaned = cleanAnswers(answers);
    const answeredCount = Object.keys(cleaned).length;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const submission = await loadSubmission(exam.id);
        if (exam.mode === 'mock' && submission && submission.mockAttempts >= 1) {
          throw new EduMaxError('edumax/mock-already-submitted', 'Bạn đã nộp kỳ thi thử này rồi.');
        }
        const attemptNo = ((submission && submission.attempts) || 0) + 1;
        const resultId = `${profile.id}_${exam.id}_${attemptNo}`;
        const submittedAtMs = Date.now();
        let scoreResult = null;
        if (exam.mode === 'practice') {
          const keys = await loadExamKeys(exam.id);
          scoreResult = computeScore(exam, keys, cleaned);
        }
        const [oldStats, oldStreak] = await Promise.all([
          loadMyStats(),
          loadMyStreak(),
        ]);
        const batch = writeBatch(db);
        batch.set(doc(db, 'results', resultId), {
          uid: profile.id,
          examId: exam.id,
          subjectId: exam.subjectId,
          programId: exam.programId,
          classId: classId || '',
          unitId: profile.unitId,
          mode: exam.mode,
          answers: cleaned,
          answeredCount,
          totalQuestions: exam.totalQuestions,
          startedAt: Timestamp.fromMillis(startedAtMs),
          submittedAt: serverTimestamp(),
          durationSec: Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1000)),
          scoreClaimed: scoreResult ? scoreResult.score : 0,
          sectionScoresClaimed: scoreResult ? scoreResult.sectionScores : {},
          proctoringSummary: cleanProctoringSummary(proctoringSummary),
          maxScore: exam.maxScore,
          attemptNo,
        });
        batch.set(doc(db, 'submissions', `${profile.id}_${exam.id}`), {
          uid: profile.id,
          examId: exam.id,
          unitId: profile.unitId,
          attempts: attemptNo,
          mockAttempts: exam.mode === 'mock' ? 1 : ((submission && submission.mockAttempts) || 0),
          lastSubmittedAt: serverTimestamp(),
          lastMode: exam.mode,
          lastResultId: resultId,
        });
        batch.set(doc(db, 'userStats', profile.id), buildStatsAfterSubmit(oldStats, {
          profile,
          exam,
          resultId,
          scored: !!scoreResult,
          scoreResult,
          submittedAtMs,
        }));
        const streakData = buildStreakAfterSubmit(
          oldStreak, profile, answeredCount, exam.totalQuestions, resultId,
        );
        if (streakData) batch.set(doc(db, 'streaks', profile.id), streakData);
        await batch.commit();
        clearDraft(exam.id);
        let reconciled = null;
        if (!scoreResult) {
          reconciled = await reconcileResult(resultId).catch(() => null);
        }
        return {
          resultId,
          score: scoreResult ? scoreResult.score : (reconciled ? reconciled.score : null),
          pendingScore: !scoreResult && !reconciled,
          details: scoreResult ? scoreResult.details : (reconciled ? reconciled.details : null),
        };
      } catch (error) {
        lastError = error;
        const code = error && error.code;
        if (code !== 'aborted' && code !== 'permission-denied') throw error;
      }
    }
    throw lastError;
  });
}

async function reconcileResult(resultId) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const result = await loadResult(resultId);
    if (!result) throw new EduMaxError('edumax/result-not-found', 'Không tìm thấy kết quả.');
    if (result.sectionScoresClaimed && Object.keys(result.sectionScoresClaimed).length > 0) {
      return { resultId, score: result.scoreClaimed, alreadyScored: true };
    }
    const [exam, keys, oldStats] = await Promise.all([
      loadExam(result.examId),
      loadExamKeys(result.examId),
      loadMyStats(),
    ]);
    const scoreResult = computeScore(exam, keys, result.answers || {});
    const stats = buildStatsAfterSubmit(oldStats, {
      profile,
      exam,
      resultId,
      scored: true,
      scoreResult,
      submittedAtMs: result.submittedAt || Date.now(),
    });
    // Đối soát không tăng tổng số lượt: hoàn lại phần buildStats đã cộng.
    stats.totalAttempts = oldStats ? oldStats.totalAttempts : 1;
    stats.lastResultId = oldStats ? oldStats.lastResultId : resultId;
    stats.recent = (oldStats && oldStats.recent ? oldStats.recent : []).map((item) => (
      item.resultId === resultId ? { ...item, score: scoreResult.score } : item
    ));
    const batch = writeBatch(db);
    batch.update(doc(db, 'results', resultId), {
      scoreClaimed: scoreResult.score,
      sectionScoresClaimed: scoreResult.sectionScores,
    });
    batch.set(doc(db, 'userStats', profile.id), stats);
    await batch.commit();
    return { resultId, score: scoreResult.score, details: scoreResult.details };
  });
}

async function reconcilePendingScores() {
  return guard(async () => {
    const stats = await loadMyStats();
    if (!stats || !Array.isArray(stats.recent)) return 0;
    let done = 0;
    for (const item of stats.recent) {
      if (item.score == null && item.resultId) {
        const result = await reconcileResult(item.resultId).catch(() => null);
        if (result) done += 1;
      }
    }
    return done;
  });
}

// ============================================================================
// 7. RENDER AN TOÀN (giao diện React/htm tự thoát chữ; các hàm này dành
// cho những chỗ buộc phải chạm vào DOM trực tiếp)
// ============================================================================

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setText(element, value) {
  if (element) element.textContent = value == null ? '' : String(value);
}

function sanitizeUrl(url) {
  const value = String(url || '').trim();
  return value.startsWith('https://') ? value : '';
}

function formatDateVN(value) {
  const ms = toMillis(value);
  if (ms == null) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatDateTimeVN(value) {
  const ms = toMillis(value);
  if (ms == null) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

function formatScore10(score, maxScore) {
  if (score == null || !maxScore) return '—';
  return String(round2((score / maxScore) * 10)).replace('.', ',');
}

function dayIntLabel(dayInt) {
  const date = new Date(dayInt * 86400000);
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getUTCFullYear()}`;
}

function streakCalendar(streak) {
  const today = todayVNClient();
  const activeDays = new Set((streak && streak.history) || []);
  const days = [];
  for (let offset = STREAK_HISTORY_DAYS - 1; offset >= 0; offset -= 1) {
    const dayInt = today - offset;
    days.push({ dayInt, label: dayIntLabel(dayInt), active: activeDays.has(dayInt), isToday: offset === 0 });
  }
  return days;
}

function shuffleArray(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ============================================================================
// 8. KIỂM TRA CẤU TRÚC PHÍA CLIENT (phần Rules không lặp qua mảng được)
// ============================================================================

const QUESTION_PUBLIC_FIELDS = ['id', 'sectionId', 'type', 'stem', 'options', 'statements', 'points', 'statementPoints', 'imageUrl', 'code', 'orient', 'topic'];

function stripAnswerFields(question) {
  const clean = {};
  QUESTION_PUBLIC_FIELDS.forEach((field) => {
    if (question[field] !== undefined) clean[field] = question[field];
  });
  if (clean.imageUrl) clean.imageUrl = sanitizeUrl(clean.imageUrl);
  return clean;
}

function splitExamQuestions(questions) {
  const examQuestions = [];
  const answers = {};
  (questions || []).forEach((question) => {
    examQuestions.push(stripAnswerFields(question));
    const entry = {
      points: Number(question.points) || 0,
      explanation: question.explanation || '',
      sectionId: question.sectionId,
    };
    if (question.type === 'mcq' || question.type === 'truefalse') entry.answer = question.answer;
    if (question.type === 'short') {
      entry.accepted = Array.isArray(question.accepted) && question.accepted.length
        ? question.accepted
        : [question.answer];
      if (question.tolerance != null) entry.tolerance = Number(question.tolerance);
    }
    if (question.type === 'essay' || question.type === 'code') entry.rubric = question.rubric || '';
    answers[question.id] = entry;
  });
  return { examQuestions, answers };
}

function validateExamClient(input) {
  const errors = [];
  const questions = input.questions || [];
  const sections = input.sections || [];
  if (!input.title) errors.push('Đề thi chưa có tiêu đề.');
  if (!sections.length) errors.push('Đề thi chưa có phần thi.');
  if (!questions.length) errors.push('Đề thi chưa có câu hỏi.');
  if (questions.length > MAX_QUESTIONS_PER_EXAM) errors.push(`Đề thi tối đa ${MAX_QUESTIONS_PER_EXAM} câu.`);
  const durationMin = Number(input.durationMin);
  if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) errors.push('Thời lượng thi phải từ 1 đến 600 phút.');
  const waitingRoomMinutes = input.waitingRoomMinutes == null ? 15 : Number(input.waitingRoomMinutes);
  if (!Number.isInteger(waitingRoomMinutes) || waitingRoomMinutes < 0 || waitingRoomMinutes > 240) errors.push('Thời gian mở phòng chờ phải từ 0 đến 240 phút.');
  const lateEntryMinutes = input.lateEntryMinutes == null ? 15 : Number(input.lateEntryMinutes);
  if (!Number.isInteger(lateEntryMinutes) || lateEntryMinutes < 0 || lateEntryMinutes > 600) errors.push('Hạn vào phòng thi muộn phải từ 0 đến 600 phút.');
  if (input.openAtMs && input.closeAtMs && Number(input.closeAtMs) <= Number(input.openAtMs)) errors.push('Giờ đóng đề phải sau giờ mở đề.');
  if (input.rulesText && String(input.rulesText).length > 2000) errors.push('Quy định/quy chế thi tối đa 2000 ký tự.');
  if (input.supervision && !['M0', 'M1', 'M2', 'M3', 'M4'].includes(input.supervision)) errors.push('Mức giám sát chưa hợp lệ.');
  const sectionIds = new Set(sections.map((s) => s.id));
  const seenQids = new Set();
  questions.forEach((question, index) => {
    const label = `Câu ${index + 1}`;
    if (!question.id || seenQids.has(question.id)) errors.push(`${label}: mã câu trống hoặc trùng.`);
    seenQids.add(question.id);
    if (!sectionIds.has(question.sectionId)) errors.push(`${label}: phần thi không tồn tại.`);
    if (!question.stem) errors.push(`${label}: chưa có nội dung câu hỏi.`);
    if (!(Number(question.points) > 0)) errors.push(`${label}: điểm câu phải lớn hơn 0.`);
    if (question.imageUrl && !sanitizeUrl(question.imageUrl)) errors.push(`${label}: URL ảnh phải bắt đầu bằng https://.`);
    if (question.type === 'mcq') {
      if (!Array.isArray(question.options) || question.options.length !== 4) errors.push(`${label}: trắc nghiệm cần đúng 4 phương án.`);
      if (!['A', 'B', 'C', 'D'].includes(question.answer)) errors.push(`${label}: đáp án phải là A, B, C hoặc D.`);
    }
    if (question.type === 'truefalse') {
      if (!Array.isArray(question.statements) || question.statements.length !== 4) errors.push(`${label}: câu đúng/sai cần đúng 4 ý.`);
      if (!Array.isArray(question.answer) || question.answer.length !== 4 || question.answer.some((v) => typeof v !== 'boolean')) {
        errors.push(`${label}: đáp án đúng/sai cần 4 giá trị đúng/sai.`);
      }
    }
    if (question.type === 'short') {
      const accepted = Array.isArray(question.accepted) ? question.accepted : [question.answer];
      if (!accepted.length || accepted.some((v) => v == null || v === '')) errors.push(`${label}: chưa có đáp án trả lời ngắn.`);
    }
    if (question.type === 'essay' && !question.rubric) errors.push(`${label}: câu tự luận cần thang chấm.`);
  });
  return errors;
}

function estimateDocSizeKb(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj)).length;
  return Math.round((bytes / 1024) * 10) / 10;
}

// ============================================================================
// 9. ADMIN — cấu hình, danh mục, đề thi, lớp, chấm điểm, báo cáo
// ============================================================================

async function bumpMetaInBatch(batch, kind) {
  const metaRaw = await getRaw(doc(db, 'config', 'meta'));
  if (!metaRaw) throw new EduMaxError('edumax/not-bootstrapped', 'Hệ thống chưa được khởi tạo cấu hình.');
  batch.set(doc(db, 'config', 'meta'), {
    catalogVersion: metaRaw.catalogVersion + (kind === 'catalog' ? 1 : 0),
    examsVersion: metaRaw.examsVersion + (kind === 'exams' ? 1 : 0),
    updatedAt: serverTimestamp(),
    updatedBy: requireUser().uid,
  });
}

async function bootstrapDefaultConfig() {
  return guard(async () => {
    if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới khởi tạo được cấu hình.');
    const existing = await getData(doc(db, 'config', 'meta'));
    if (existing) return { created: false };
    const uid = requireUser().uid;
    const batch = writeBatch(db);
    batch.set(doc(db, 'config', 'app'), {
      siteName: 'EduMax',
      slogan: 'Mọi kỳ thi, một nền tảng ôn luyện',
      maintenance: false,
      allowSelfRegister: false,
      features: {},
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    batch.set(doc(db, 'config', 'meta'), {
      catalogVersion: 1,
      examsVersion: 1,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    batch.set(doc(db, 'content', 'news'), { items: [], updatedAt: serverTimestamp(), updatedBy: uid });
    batch.set(doc(db, 'content', 'honors'), { items: [], updatedAt: serverTimestamp(), updatedBy: uid });
    batch.set(doc(db, 'catalog', 'examsIndex'), { items: [], updatedAt: serverTimestamp(), updatedBy: uid });
    batch.set(doc(db, 'announcements', 'global'), {
      className: 'Toàn trường',
      items: [],
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();
    return { created: true };
  });
}

async function saveProgram(program) {
  return guard(async () => {
    if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới sửa được chương trình thi.');
    const batch = writeBatch(db);
    batch.set(doc(db, 'programs', program.id), {
      name: program.name,
      code: program.code || program.id,
      order: Number(program.order) || 0,
      active: program.active !== false,
      subjects: program.subjects || [],
      desc: program.desc || '',
      icon: program.icon || 'book',
      color: program.color || '#b5121b',
      scale: program.scale || '10',
      year: program.year || '',
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    await bumpMetaInBatch(batch, 'catalog');
    await batch.commit();
    memoryCache.clear();
  });
}

async function saveUnit(unit) {
  return guard(async () => {
    if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới sửa được đơn vị.');
    const batch = writeBatch(db);
    batch.set(doc(db, 'units', unit.id), {
      name: unit.name,
      code: unit.code,
      active: unit.active !== false,
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    await bumpMetaInBatch(batch, 'catalog');
    await batch.commit();
  });
}

async function saveContent(docId, items) {
  return guard(async () => {
    if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới sửa được nội dung công khai.');
    const batch = writeBatch(db);
    batch.set(doc(db, 'content', docId), {
      items: items.slice(0, docId === 'news' ? 50 : 100),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    await bumpMetaInBatch(batch, 'catalog');
    await batch.commit();
  });
}

async function saveLibraryBundle(programId, subjectId, items) {
  return guard(async () => {
    requireStaff();
    const batch = writeBatch(db);
    batch.set(doc(db, 'libraryBundles', `${programId}_${subjectId}`), {
      programId,
      subjectId,
      items: items.slice(0, 100),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    await bumpMetaInBatch(batch, 'catalog');
    await batch.commit();
    memoryCache.delete(`library_${programId}_${subjectId}`);
  });
}

async function saveExam(input) {
  return guard(async () => {
    requireStaff();
    const errors = validateExamClient(input);
    if (errors.length) throw new EduMaxError('edumax/invalid-exam', errors.join(' '));
    const examId = input.id || randomId('exam');
    const { examQuestions, answers } = splitExamQuestions(input.questions);
    const maxScore = round2(examQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0));
    const existingExam = await getRaw(doc(db, 'exams', examId));
    const existingKeys = await getRaw(doc(db, 'examKeys', examId));
    const uid = requireUser().uid;
    const examDoc = {
      title: input.title,
      code: input.code || '',
      programId: input.programId,
      subjectId: input.subjectId,
      mode: input.mode,
      keysRelease: input.keysRelease || (input.mode === 'mock' ? 'after_close' : 'after_submit'),
      durationMin: Number(input.durationMin) || 45,
      openAt: toTimestamp(input.openAtMs),
      closeAt: toTimestamp(input.closeAtMs),
      waitingRoomMinutes: input.waitingRoomMinutes == null ? (input.mode === 'practice' ? 0 : 15) : Number(input.waitingRoomMinutes),
      lateEntryMinutes: input.lateEntryMinutes == null ? (input.mode === 'practice' ? 0 : 15) : Number(input.lateEntryMinutes),
      status: input.status || 'draft',
      supervision: input.supervision || 'M1',
      rulesText: String(input.rulesText || '').trim() || DEFAULT_EXAM_RULES_TEXT,
      shuffleQuestions: !!input.shuffleQuestions,
      shuffleOptions: !!input.shuffleOptions,
      structureId: input.structureId || 'tudo',
      orient: input.orient || '',
      sections: input.sections,
      questions: examQuestions,
      totalQuestions: examQuestions.length,
      maxScore,
      createdBy: existingExam ? existingExam.createdBy : uid,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (estimateDocSizeKb({ ...examDoc, openAt: 0, closeAt: 0 }) > 300) {
      throw new EduMaxError('edumax/exam-too-large', 'Đề thi vượt quá 300 KB. Hãy rút gọn nội dung câu hỏi hoặc chia đề.');
    }
    const batch = writeBatch(db);
    batch.set(doc(db, 'exams', examId), examDoc);
    batch.set(doc(db, 'examKeys', examId), {
      answers,
      closeAt: examDoc.closeAt,
      mode: examDoc.mode,
      keysRelease: examDoc.keysRelease,
      totalQuestions: examDoc.totalQuestions,
      createdBy: existingKeys ? existingKeys.createdBy : uid,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    const indexRaw = await getRaw(doc(db, 'catalog', 'examsIndex'));
    const indexItems = ((indexRaw && indexRaw.items) || []).filter((item) => item.examId !== examId);
    indexItems.push({
      examId,
      title: examDoc.title,
      code: examDoc.code,
      programId: examDoc.programId,
      subjectId: examDoc.subjectId,
      mode: examDoc.mode,
      durationMin: examDoc.durationMin,
      totalQuestions: examDoc.totalQuestions,
      maxScore: examDoc.maxScore,
      openAt: input.openAtMs,
      closeAt: input.closeAtMs,
      waitingRoomMinutes: examDoc.waitingRoomMinutes,
      lateEntryMinutes: examDoc.lateEntryMinutes,
      keysRelease: examDoc.keysRelease,
      supervision: examDoc.supervision,
      rulesText: examDoc.rulesText,
      shuffleQuestions: examDoc.shuffleQuestions,
      shuffleOptions: examDoc.shuffleOptions,
      structureId: examDoc.structureId,
      orient: examDoc.orient,
      status: examDoc.status,
    });
    batch.set(doc(db, 'catalog', 'examsIndex'), {
      items: indexItems.slice(0, 200),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await bumpMetaInBatch(batch, 'exams');
    await batch.commit();
    return { examId, maxScore };
  });
}

async function saveBankBundle(input) {
  return guard(async () => {
    requireStaff();
    const questions = input.questions || [];
    if (!questions.length || questions.length > MAX_QUESTIONS_PER_BANK_BUNDLE) {
      throw new EduMaxError('edumax/invalid-bank', `Mỗi gói ngân hàng cần 1–${MAX_QUESTIONS_PER_BANK_BUNDLE} câu.`);
    }
    const bundleId = input.id || randomId('bank');
    const { examQuestions, answers } = splitExamQuestions(questions);
    const uid = requireUser().uid;
    const batch = writeBatch(db);
    batch.set(doc(db, 'bankBundles', bundleId), {
      programId: input.programId,
      subjectId: input.subjectId,
      topic: input.topic || '',
      questions: examQuestions,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    batch.set(doc(db, 'bankKeys', bundleId), {
      programId: input.programId,
      subjectId: input.subjectId,
      answers,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();
    return { bundleId };
  });
}

// ============================================================================
// AI TẠO CÂU NHÁP — gọi Vercel Function giữ khóa Gemini; AI chỉ tạo nháp.
// Giáo viên phải sửa/duyệt trước khi câu vào ngân hàng, bài tập hoặc đề thi.
// ============================================================================

const AI_QUESTION_TYPES = ['mcq', 'truefalse', 'short', 'essay', 'code'];

function requireAiTeacher() {
  const user = requireUser();
  if (isAdminEmail(user)) return currentProfile || { id: user.uid, role: 'admin', status: 'approved' };
  const profile = requireProfile();
  if (profile.role !== 'teacher' || profile.status !== 'approved') {
    throw new EduMaxError('edumax/ai-teacher-only', 'Chỉ giáo viên đã được duyệt hoặc quản trị mới tạo câu bằng AI.');
  }
  return profile;
}

function cleanAiString(value) {
  const s = String(value == null ? '' : value);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xDC00 && n <= 0xDFFF) { out += s[i] + s[i + 1]; i++; }
      continue;
    }
    if (c >= 0xDC00 && c <= 0xDFFF) continue;
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) continue;
    out += s[i];
  }
  return out;
}

function cleanAiText(value, max, label, required) {
  const text = cleanAiString(value).trim();
  if (required && !text) throw new EduMaxError('edumax/ai-invalid', `${label} chưa có nội dung.`);
  return cleanAiString(text.slice(0, max));
}

function sanitizeAiFirestoreValue(value) {
  if (typeof value === 'string') return cleanAiString(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value == null) return value == null ? null : value;
  if (Array.isArray(value)) return value.map((v) => sanitizeAiFirestoreValue(v)).filter((v) => v !== undefined);
  if (typeof value === 'object') {
    const out = {};
    Object.entries(value).forEach(([k, v]) => {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return;
      out[k] = sanitizeAiFirestoreValue(v);
    });
    return out;
  }
  return cleanAiString(value);
}

function cleanAiId(value, label, required) {
  const id = cleanAiText(value, 80, label, required);
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) throw new EduMaxError('edumax/ai-invalid', `${label} chưa hợp lệ.`);
  return id;
}

function normalizeAiQuestion(raw, input, index, requestId) {
  const typeMap = { tf: 'truefalse', truefalse: 'truefalse', mcq: 'mcq', short: 'short', essay: 'essay', code: 'code' };
  const type = typeMap[String(raw && raw.type || '').toLowerCase().replace(/[^a-z]/g, '')] || '';
  if (!AI_QUESTION_TYPES.includes(type)) throw new EduMaxError('edumax/ai-invalid', `Câu AI ${index + 1}: dạng câu chưa hợp lệ.`);
  if (type === 'code' && input.purpose !== 'homework') throw new EduMaxError('edumax/ai-invalid', `Câu AI ${index + 1}: câu lập trình chỉ dùng cho Bài tập về nhà.`);
  const q = {
    id: `aiq_${String(requestId || Date.now()).replace(/[^A-Za-z0-9_-]/g, '').slice(-16)}_${index + 1}`,
    sectionId: 'sec_ai',
    type,
    stem: cleanAiText(raw.stem, 4000, `Câu AI ${index + 1}`, true),
    points: (() => { const p = Number(raw.points); return Number.isFinite(p) && p > 0 ? Math.max(0.25, Math.min(10, p)) : 1; })(),
    explanation: cleanAiText(raw.explanation, 2000, 'Lời giải'),
    topic: cleanAiText(raw.topic || input.topic, 120, 'Chuyên đề'),
    orient: cleanAiText(raw.orient || input.orient, 80, 'Định hướng'),
    difficulty: cleanAiText(raw.difficulty || input.difficulty, 40, 'Mức độ'),
    sourceNote: cleanAiText(raw.sourceNote, 300, 'Ghi chú nguồn'),
  };
  if (type === 'mcq') {
    q.options = (Array.isArray(raw.options) ? raw.options : []).slice(0, 4).map((o) => cleanAiText(o, 500, 'Phương án'));
    while (q.options.length < 4) q.options.push('');
    q.answer = String(raw.answer || '').trim().toUpperCase().slice(0, 1);
  }
  if (type === 'truefalse') {
    q.statements = (Array.isArray(raw.statements) ? raw.statements : []).slice(0, 4).map((o) => cleanAiText(o, 500, 'Ý đúng/sai'));
    while (q.statements.length < 4) q.statements.push('');
    const tf = Array.isArray(raw.answerTf) ? raw.answerTf : (Array.isArray(raw.answer) ? raw.answer : []);
    q.answer = [0, 1, 2, 3].map((i) => tf[i] === true || tf[i] === 'Đ' || tf[i] === 'true');
    q.statementPoints = [q.points / 4, q.points / 4, q.points / 4, q.points / 4];
  }
  if (type === 'short') {
    const accepted = (Array.isArray(raw.accepted) ? raw.accepted : [raw.answer]).map((v) => cleanAiText(v, 200, 'Đáp án')).filter(Boolean);
    q.accepted = accepted.slice(0, 8);
    q.answer = q.accepted[0] || '';
    if (raw.tolerance != null && Number.isFinite(Number(raw.tolerance))) q.tolerance = Number(raw.tolerance);
  }
  if (type === 'essay') q.rubric = cleanAiText(raw.rubric, 2000, 'Thang chấm');
  if (type === 'code') {
    q.language = cleanAiText(raw.language || 'Python', 40, 'Ngôn ngữ lập trình');
    q.starterCode = cleanAiText(raw.starterCode, 4000, 'Code mẫu');
    q.rubric = cleanAiText(raw.rubric, 2000, 'Thang chấm');
    q.code = q.starterCode;
  }
  const errors = validateAiQuestion(q, index);
  if (errors.length) throw new EduMaxError('edumax/ai-invalid', errors.join(' '));
  return q;
}

function validateAiQuestion(q, index) {
  const label = `Câu AI ${index + 1}`;
  const errors = [];
  if (!q.stem) errors.push(`${label}: chưa có nội dung.`);
  if (!(Number(q.points) > 0)) errors.push(`${label}: điểm phải lớn hơn 0.`);
  if (q.type === 'mcq') {
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some((o) => !o)) errors.push(`${label}: trắc nghiệm cần đúng 4 phương án có nội dung.`);
    if (!['A', 'B', 'C', 'D'].includes(q.answer)) errors.push(`${label}: đáp án phải là A, B, C hoặc D.`);
  }
  if (q.type === 'truefalse') {
    if (!Array.isArray(q.statements) || q.statements.length !== 4 || q.statements.some((o) => !o)) errors.push(`${label}: đúng/sai cần đúng 4 ý có nội dung.`);
    if (!Array.isArray(q.answer) || q.answer.length !== 4 || q.answer.some((v) => typeof v !== 'boolean')) errors.push(`${label}: đáp án đúng/sai cần 4 giá trị.`);
  }
  if (q.type === 'short' && (!Array.isArray(q.accepted) || !q.accepted.length)) errors.push(`${label}: chưa có đáp án trả lời ngắn.`);
  if ((q.type === 'essay' || q.type === 'code') && !q.rubric) errors.push(`${label}: cần thang chấm.`);
  return errors;
}

function aiDraftDoc(input, question, requestId, model) {
  return {
    programId: input.programId || '',
    subjectId: input.subjectId,
    subjectName: input.subjectName || '',
    topic: input.topic || '',
    purpose: input.purpose,
    classId: input.classId || '',
    question: sanitizeAiFirestoreValue(question),
    status: 'draft',
    createdBy: requireUser().uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    requestId,
    model: model || '',
    reviewedBy: '',
    reviewedAt: null,
    bankBundleId: '',
  };
}

async function generateAiQuestions(input = {}) {
  return guard(async () => {
    requireAiTeacher();
    const purpose = ['homework', 'exam', 'bank'].includes(input.purpose) ? input.purpose : 'exam';
    const counts = {
      mcq: Math.max(0, Math.min(20, parseInt(input.counts && input.counts.mcq, 10) || 0)),
      truefalse: Math.max(0, Math.min(20, parseInt(input.counts && (input.counts.truefalse != null ? input.counts.truefalse : input.counts.tf), 10) || 0)),
      short: Math.max(0, Math.min(20, parseInt(input.counts && input.counts.short, 10) || 0)),
      essay: Math.max(0, Math.min(20, parseInt(input.counts && input.counts.essay, 10) || 0)),
      code: purpose === 'homework' ? Math.max(0, Math.min(20, parseInt(input.counts && input.counts.code, 10) || 0)) : 0,
    };
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total < 1 || total > 20) throw new EduMaxError('edumax/ai-invalid', 'Mỗi lần AI tạo từ 1 đến 20 câu.');
    const cleanInput = {
      purpose,
      programId: cleanAiId(input.programId, 'Chương trình'),
      programName: cleanAiText(input.programName, 120, 'Chương trình'),
      subjectId: cleanAiId(input.subjectId, 'Môn học', true),
      subjectName: cleanAiText(input.subjectName, 120, 'Môn học', true),
      classId: cleanAiId(input.classId, 'Lớp'),
      gradeLevel: cleanAiText(input.gradeLevel, 40, 'Lớp/cấp'),
      topic: cleanAiText(input.topic, 160, 'Chủ đề'),
      learningGoal: cleanAiText(input.learningGoal, 500, 'Mục tiêu học tập'),
      difficulty: cleanAiText(input.difficulty || 'mixed', 40, 'Mức độ'),
      orient: cleanAiText(input.orient, 80, 'Định hướng'),
      sourceText: cleanAiText(input.sourceText, 12000, 'Tài liệu nguồn'),
      counts,
    };
    const token = await requireUser().getIdToken();
    const response = await fetch('/api/ai-generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(cleanInput),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      throw new EduMaxError(data.code || 'edumax/ai-failed', data.message || 'Chưa tạo được câu bằng AI. Hãy kiểm tra cấu hình Gemini trên Vercel.');
    }
    const requestId = cleanAiText(data.requestId, 80, 'Mã yêu cầu AI') || randomId('ai');
    const questions = (data.questions || []).map((raw, i) => normalizeAiQuestion(raw, cleanInput, i, requestId));
    const draftRows = questions.map((question) => {
      const id = randomId('aidraft');
      const dataDoc = aiDraftDoc(cleanInput, question, requestId, data.model);
      return { id, dataDoc, draft: { id, ...dataDoc, question: dataDoc.question, status: 'draft' } };
    });
    try {
      const batch = writeBatch(db);
      draftRows.forEach((row) => batch.set(doc(db, 'aiQuestionDrafts', row.id), row.dataDoc));
      await batch.commit();
    } catch (e) {
      if (!e || e.code !== 'invalid-argument') throw e;
      const saved = [];
      let lastError = e;
      for (const row of draftRows) {
        try {
          await setDoc(doc(db, 'aiQuestionDrafts', row.id), row.dataDoc);
          saved.push(row.draft);
        } catch (err) {
          lastError = err;
        }
      }
      if (!saved.length) {
        const detail = cleanAiString(lastError && lastError.message || '').replace(/\s+/g, ' ').slice(0, 220);
        throw new EduMaxError('edumax/ai-save', `AI đã tạo câu nhưng chưa lưu được câu nháp${detail ? `: ${detail}` : '.'}`);
      }
      return { requestId, model: data.model || '', usage: data.usage || null, drafts: saved };
    }
    return { requestId, model: data.model || '', usage: data.usage || null, drafts: draftRows.map((row) => row.draft) };
  });
}

async function loadAiQuestionDrafts(filter = {}) {
  return guard(async () => {
    const profile = requireAiTeacher();
    const uid = requireUser().uid;
    const q = isAdminEmail(requireUser())
      ? query(collection(db, 'aiQuestionDrafts'))
      : query(collection(db, 'aiQuestionDrafts'), where('createdBy', '==', uid));
    const rows = await queryData(q);
    return rows
      .filter((r) => !filter.purpose || r.purpose === filter.purpose)
      .filter((r) => !filter.subjectId || r.subjectId === filter.subjectId)
      .filter((r) => !filter.status || r.status === filter.status)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 100);
  });
}

async function updateAiQuestionDraft(draftId, question) {
  return guard(async () => {
    requireAiTeacher();
    const id = cleanAiId(draftId, 'Mã câu nháp AI', true);
    const draft = await getData(doc(db, 'aiQuestionDrafts', id));
    if (!draft) throw new EduMaxError('edumax/ai-not-found', 'Không tìm thấy câu nháp AI.');
    const normalized = normalizeAiQuestion(question, { purpose: draft.purpose, topic: draft.topic, orient: question.orient || '', difficulty: question.difficulty || '' }, 0, draft.requestId);
    normalized.id = draft.question && draft.question.id ? draft.question.id : normalized.id;
    const safeQuestion = sanitizeAiFirestoreValue(normalized);
    await updateDoc(doc(db, 'aiQuestionDrafts', id), { question: safeQuestion, updatedAt: serverTimestamp() });
    return { id, question: safeQuestion };
  });
}

async function rejectAiQuestionDraft(draftId) {
  return guard(async () => {
    requireAiTeacher();
    const id = cleanAiId(draftId, 'Mã câu nháp AI', true);
    await updateDoc(doc(db, 'aiQuestionDrafts', id), {
      status: 'rejected', reviewedBy: requireUser().uid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    return { id };
  });
}

async function markAiQuestionDraftsUsed(draftIds, usedFor) {
  return guard(async () => {
    requireAiTeacher();
    const ids = [...new Set((draftIds || []).map((id) => cleanAiId(id, 'Mã câu nháp AI', true)))].slice(0, 50);
    if (!ids.length) return { updated: 0 };
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.update(doc(db, 'aiQuestionDrafts', id), {
        status: 'approved',
        reviewedBy: requireUser().uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        bankBundleId: cleanAiText(usedFor || 'bank', 80, 'Nơi dùng câu AI', true),
      });
    });
    await batch.commit();
    return { updated: ids.length };
  });
}

function buildExamFromRows(rows, meta) {
  const typeMap = {
    mcq: 'mcq', tracnghiem: 'mcq', multiple: 'mcq',
    tf: 'truefalse', truefalse: 'truefalse', dungsai: 'truefalse',
    short: 'short', traloi: 'short',
    essay: 'essay', tuluan: 'essay',
  };
  const sectionTitles = {
    mcq: 'Phần I. Trắc nghiệm nhiều lựa chọn',
    truefalse: 'Phần II. Trắc nghiệm đúng/sai',
    short: 'Phần III. Trắc nghiệm trả lời ngắn',
    essay: 'Phần IV. Tự luận',
    chung: 'Phần chung',
    cs: 'Phần Khoa học máy tính',
    ud: 'Phần Tin học ứng dụng',
  };
  const sections = [];
  const sectionByKey = new Map();
  const questions = rows.map((row, index) => {
    const type = typeMap[String(row.type || 'mcq').toLowerCase().replace(/[^a-z]/g, '')] || 'mcq';
    const sectionKey = row.section || type;
    if (!sectionByKey.has(sectionKey)) {
      const section = { id: `sec_${sectionKey}`, title: sectionTitles[sectionKey] || String(sectionKey), type };
      sectionByKey.set(sectionKey, section);
      sections.push(section);
    }
    const question = {
      id: row.id || `q${index + 1}`,
      sectionId: sectionByKey.get(sectionKey).id,
      type,
      stem: row.stem || row.question || '',
      points: Number(row.points) || 1,
      explanation: row.explanation || '',
      imageUrl: row.imageUrl || '',
      code: row.code || '',
    };
    if (type === 'mcq') {
      question.options = [row.optionA, row.optionB, row.optionC, row.optionD].map((v) => v || '');
      question.answer = String(row.answer || 'A').trim().toUpperCase();
    }
    if (type === 'truefalse') {
      question.statements = [row.statementA, row.statementB, row.statementC, row.statementD].map((v) => v || '');
      question.answer = String(row.answer || '')
        .split(/[;,]/)
        .map((v) => ['true', 'dung', 'đúng', '1', 't'].includes(v.trim().toLowerCase()));
      const per = question.points / 4;
      question.statementPoints = [per, per, per, per];
    }
    if (type === 'short') {
      question.accepted = String(row.answer || '').split('|').map((v) => v.trim()).filter(Boolean);
      if (row.tolerance != null && row.tolerance !== '') question.tolerance = Number(row.tolerance);
    }
    if (type === 'essay') question.rubric = row.rubric || row.answer || '';
    return question;
  });
  return { ...meta, sections, questions };
}

async function saveClass(input) {
  return guard(async () => {
    requireStaff();
    const classId = input.id || randomId('class');
    const existing = await getRaw(doc(db, 'classes', classId));
    const uid = requireUser().uid;
    await setDoc(doc(db, 'classes', classId), {
      name: input.name,
      unitId: input.unitId,
      // 25/12/2026 (Đợt 3): "Trường học" của lớp — ghi khi được truyền vào,
      // giữ nguyên trường đã lưu khi lần ghi này không nhắc tới (setDoc ghi
      // đè toàn bộ doc nên không được đặt '' một cách vô điều kiện).
      school: input.school !== undefined ? String(input.school || '').trim().slice(0, 120) : (existing ? String(existing.school || '') : ''),
      programId: input.programId || '',
      teacherIds: (input.teacherIds || []).slice(0, 5),
      studentIds: (input.studentIds || []).slice(0, MAX_STUDENTS_PER_CLASS),
      assignments: (input.assignments || []).slice(0, 50),
      active: input.active !== false,
      createdBy: existing ? existing.createdBy : uid,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    return { classId };
  });
}

async function setClassStudents(classId, studentIds) {
  return guard(async () => {
    requireStaff();
    if (studentIds.length > MAX_STUDENTS_PER_CLASS) {
      throw new EduMaxError('edumax/class-full', `Một lớp tối đa ${MAX_STUDENTS_PER_CLASS} học sinh.`);
    }
    await updateDoc(doc(db, 'classes', classId), {
      studentIds,
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
  });
}

async function addClassAssignment(classId, examId) {
  return guard(async () => {
    requireStaff();
    const raw = await getRaw(doc(db, 'classes', classId));
    if (!raw) throw new EduMaxError('edumax/class-not-found', 'Không tìm thấy lớp học.');
    const assignments = [...(raw.assignments || [])];
    if (!assignments.some((item) => item.examId === examId)) {
      assignments.push({ examId, addedAt: Date.now() });
    }
    await updateDoc(doc(db, 'classes', classId), {
      assignments: assignments.slice(0, 50),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
  });
}

async function approveStudent(uid, approved = true) {
  return guard(async () => {
    const profile = requireStaff();
    if (profile.role === 'teacher') throw new EduMaxError('edumax/teacher-view-only', 'Giáo viên chỉ xem học sinh trong lớp mình dạy; chỉ Quản trị viên mới cấp hoặc sửa tài khoản học sinh.');
    await updateDoc(doc(db, 'users', uid), {
      status: approved ? 'approved' : 'pending',
      updatedAt: serverTimestamp(),
    });
  });
}

async function adminSetUserRole(uid, role, unitId) {
  return guard(async () => {
    if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới đổi được vai trò.');
    await updateDoc(doc(db, 'users', uid), {
      role,
      unitId,
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
  });
}

async function linkParent(input, childIdArg, classIdsArg, unitIdArg) {
  return guard(async () => {
    requireStaff();
    const args = input && typeof input === 'object'
      ? input
      : { parentUid: input, childIds: childIdArg, classIds: classIdsArg, unitId: unitIdArg };
    const parentUid = String(args.parentUid || '');
    const childIds = (Array.isArray(args.childIds) ? args.childIds : [args.childIds]).filter(Boolean).map(String);
    const classIds = (Array.isArray(args.classIds) ? args.classIds : [args.classIds]).filter(Boolean).map(String);
    if (!parentUid || !childIds.length) {
      throw new EduMaxError('edumax/link-invalid', 'Thiếu phụ huynh hoặc học sinh cần liên kết.');
    }
    const existing = await getData(doc(db, 'links', parentUid)).catch(() => null);
    const mergedChildIds = [...new Set([...(existing?.childIds || []), ...childIds])].slice(0, 6);
    const mergedClassIds = [...new Set([...(existing?.classIds || []), ...classIds])].slice(0, 6);
    await setDoc(doc(db, 'links', parentUid), {
      childIds: mergedChildIds,
      classIds: mergedClassIds,
      unitId: String(args.unitId || existing?.unitId || ''),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    return { parentUid, childIds: mergedChildIds, classIds: mergedClassIds };
  });
}

async function publishAnnouncement(scopeId, { title, body, pinned = false }) {
  return guard(async () => {
    const profile = requireStaff();
    const raw = await getRaw(doc(db, 'announcements', scopeId));
    let className = raw ? raw.className : 'Toàn trường';
    if (!raw && scopeId !== 'global') {
      const classData = await loadClass(scopeId);
      className = classData ? classData.name : scopeId;
    }
    const item = {
      id: randomId('ann'),
      title: String(title || '').slice(0, 200),
      body: String(body || '').slice(0, 2000),
      pinned: !!pinned,
      authorId: profile.id,
      authorName: profile.name,
      createdAt: Date.now(),
    };
    await setDoc(doc(db, 'announcements', scopeId), {
      className,
      items: [item, ...((raw && raw.items) || [])].slice(0, 50),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    return item;
  });
}

async function updateLeaderboard(scope) {
  return guard(async () => {
    requireStaff();
    let studentIds = [];
    let title = 'Xếp hạng toàn trường';
    if (scope.startsWith('class_')) {
      const classData = await loadClass(scope.slice('class_'.length));
      if (!classData) throw new EduMaxError('edumax/class-not-found', 'Không tìm thấy lớp học.');
      studentIds = classData.studentIds || [];
      title = `Xếp hạng lớp ${classData.name}`;
    } else {
      if (!isAdminEmail(currentUser)) throw new EduMaxError('edumax/admin-only', 'Chỉ quản trị mới cập nhật xếp hạng toàn trường.');
      const users = await queryData(query(collection(db, 'users'), where('role', '==', 'student')));
      studentIds = users.map((u) => u.id);
    }
    const entries = [];
    for (const uid of studentIds) {
      const [user, stats] = await Promise.all([
        loadUser(uid),
        getData(doc(db, 'userStats', uid)),
      ]);
      if (user && stats) {
        entries.push({
          uid,
          name: user.name,
          avgScore: stats.avgScore || 0,
          totalAttempts: stats.totalAttempts || 0,
        });
      }
    }
    const sorted = sortBy(entries, 'avgScore', true).slice(0, 100);
    await setDoc(doc(db, 'leaderboard', scope), {
      title,
      entries: sorted,
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
    return sorted;
  });
}

async function gradeExamOfficial(examId, essayScoresByResultId = {}, feedbackByResultId = {}) {
  return guard(async () => {
    requireStaff();
    const [exam, keys, results] = await Promise.all([
      loadExam(examId),
      loadExamKeys(examId),
      loadExamResults(examId),
    ]);
    const graded = [];
    for (let start = 0; start < results.length; start += 400) {
      const batch = writeBatch(db);
      results.slice(start, start + 400).forEach((result) => {
        const auto = computeScore(exam, keys, result.answers || {});
        const essayScore = Number(essayScoresByResultId[result.id]) || 0;
        const officialScore = Math.min(exam.maxScore, round2(auto.score + essayScore));
        const gradeUpdate = {
          officialScore,
          gradedBy: requireUser().uid,
          gradedAt: serverTimestamp(),
        };
        if (Object.prototype.hasOwnProperty.call(feedbackByResultId || {}, result.id)) {
          gradeUpdate.teacherFeedback = String(feedbackByResultId[result.id] || '').trim().slice(0, 1000);
        }
        batch.update(doc(db, 'results', result.id), gradeUpdate);
        graded.push({ resultId: result.id, uid: result.uid, officialScore });
      });
      await batch.commit();
    }
    return { gradedCount: graded.length, graded };
  });
}

async function buildWeeklyReport(classId) {
  return guard(async () => {
    requireStaff();
    const classData = await loadClass(classId);
    if (!classData) throw new EduMaxError('edumax/class-not-found', 'Không tìm thấy lớp học.');
    const rows = [];
    for (const uid of classData.studentIds || []) {
      const [user, stats, streak] = await Promise.all([
        loadUser(uid),
        getData(doc(db, 'userStats', uid)),
        getData(doc(db, 'streaks', uid)),
      ]);
      rows.push({
        uid,
        name: user ? user.name : uid,
        username: user ? user.username : '',
        totalAttempts: stats ? stats.totalAttempts : 0,
        avgScore: stats ? stats.avgScore : 0,
        streakCurrent: streak ? streak.current : 0,
        streakBest: streak ? streak.best : 0,
        wrongCount: stats && stats.wrongQuestions ? stats.wrongQuestions.length : 0,
      });
    }
    return { className: classData.name, generatedAt: Date.now(), rows };
  });
}

function auditDayId() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}${get('month')}${get('day')}`;
}

async function writeAudit(action, target, detail) {
  return guard(async () => {
    requireStaff();
    const dayId = auditDayId();
    const ref = doc(db, 'audit', dayId);
    const entry = {
      ts: Timestamp.now(),
      actorId: requireUser().uid,
      action: String(action).slice(0, 80),
      target: String(target || '').slice(0, 200),
      detail: String(detail || '').slice(0, 500),
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const raw = await getRaw(ref);
      try {
        if (!raw) {
          await setDoc(ref, { entries: [entry], updatedAt: serverTimestamp() });
        } else {
          await updateDoc(ref, {
            entries: [...(raw.entries || []), entry].slice(0, 500),
            updatedAt: serverTimestamp(),
          });
        }
        return;
      } catch (error) {
        if (attempt === 1) throw error;
      }
    }
  });
}

// ============================================================================
// 10. TẠO TÀI KHOẢN HÀNG LOẠT VÀ XUẤT FILE
// Mật khẩu tạm chỉ giữ trong bộ nhớ và file xuất; không ghi localStorage.
// ============================================================================

function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const password = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${password}7`;
}

function parseCsvLine(line, delimiter) {
  const cells = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(header) {
  return String(header || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function mapAccountRow(row) {
  const pick = (...keys) => {
    for (const key of keys) {
      if (row[key] != null && row[key] !== '') return String(row[key]).trim();
    }
    return '';
  };
  return {
    name: pick('name', 'hoten', 'hovaten', 'fullname'),
    username: sanitizeUsername(pick('username', 'tendangnhap', 'taikhoan')),
    email: pick('email'),
    password: pick('password', 'matkhau'),
    unitId: pick('unitid', 'donvi', 'truong', 'unit'),
    classId: pick('classid', 'lop', 'class'),
    role: pick('role', 'vaitro') || 'student',
  };
}

function parseAccountsCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes(';') ? ';' : (lines[0].includes('\t') ? '\t' : ',');
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line, delimiter);
    const row = {};
    headers.forEach((header, index) => { row[header] = cells[index] || ''; });
    return mapAccountRow(row);
  });
}

async function parseAccountsFile(file) {
  return guard(async () => {
    const name = (file && file.name) || '';
    if (name.toLowerCase().endsWith('.csv')) return parseAccountsCsv(await file.text());
    if (!window.XLSX) {
      throw new EduMaxError('edumax/missing-xlsx', 'Chưa nạp thư viện đọc Excel. Hãy dùng file CSV hoặc nạp SheetJS trước.');
    }
    const buffer = await file.arrayBuffer();
    const workbook = window.XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = window.XLSX.utils.sheet_to_json(sheet, { defval: '' });
    return rows.map((row) => {
      const normalized = {};
      Object.entries(row).forEach(([key, value]) => { normalized[normalizeHeader(key)] = value; });
      return mapAccountRow(normalized);
    });
  });
}

// 25/12/2026 (Đợt 3 — trường/lớp học sinh): khóa so sánh trường học —
// không phân biệt dấu, hoa/thường, khoảng trắng thừa.
function normSchoolKey(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ');
}

async function bulkCreateAccounts(rows, { onProgress, onChunk, chunkSize = 20 } = {}) {
  return guard(async () => {
    const profile = requireStaff();
    // 25/12/2026 (Đợt 3): giáo viên được tạo hàng loạt học sinh của trường
    // mình (shim đã kiểm tra lớp/trường); vẫn cấm tạo giáo viên/quản trị.
    if (profile.role === 'teacher' && rows.some((row) => (row.role || 'student') !== 'student')) {
      throw new EduMaxError('edumax/teacher-students-only', 'Giáo viên chỉ thêm được tài khoản học sinh.');
    }
    if (profile.role !== 'admin' && profile.role !== 'teacher' && rows.some((row) => ['student', 'teacher', 'admin'].includes(row.role || 'student'))) {
      throw new EduMaxError('edumax/admin-only', 'Chỉ Quản trị viên mới cấp tài khoản học sinh, giáo viên hoặc quản trị.');
    }
    const secondary = await getSecondaryAuth();
    // 26/12/2026 (sửa "không nhập được hàng loạt" + 1 HS = 1 tài khoản):
    // tải danh sách tài khoản 1 lần để chống trùng theo mã HS + trường
    // và họ tên + lớp + ngày sinh (trước đây chỉ kiểm alias username).
    // Dùng chung uuFindDuplicateStudent với UI/server khi có trong cùng
    // file build; không có thì chỉ kiểm alias như trước. Đọc lỗi (vd
    // giáo viên bị Rules chặn liệt kê users) thì bỏ qua dedup theo danh
    // sách, vẫn giữ kiểm tra alias từng dòng.
    let dedupUsers = [];
    try { dedupUsers = await loadAllUsers(); } catch (e) { dedupUsers = []; }
    const createdInCall = [];
    const results = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const result = { ...row, status: 'pending', tempPassword: '', error: '' };
      try {
        if (!row.name || !row.username) throw new EduMaxError('edumax/invalid-row', 'Thiếu họ tên hoặc tên đăng nhập.');
        // Tên đăng nhập làm id document usernames/{username}: chứa khoảng
        // trắng hoặc / thì Firestore từ chối đường dẫn — báo rõ theo dòng
        // thay vì lỗi đường dẫn khó hiểu (cùng guard cleanUsername server).
        if (/[/\s]/.test(String(row.username))) throw new EduMaxError('edumax/invalid-username', 'Tên đăng nhập không được chứa khoảng trắng hoặc dấu /.');
        if (String(row.username).length > 32) throw new EduMaxError('edumax/invalid-username', 'Tên đăng nhập quá dài (tối đa 32 ký tự theo Rules).');
        // 25/12/2026 (Đợt 5 — bắt buộc trường/lớp): chốt chặn cuối ở
        // adapter — học sinh thiếu trường hoặc thiếu lớp thì lỗi theo dòng,
        // không tạo tài khoản; giáo viên thiếu workUnit thì lỗi theo dòng.
        if ((row.role || 'student') === 'student') {
          if (!row.classId) throw new EduMaxError('edumax/class-required', 'Thiếu lớp học.');
        }
        if ((row.role || 'student') === 'teacher' && !String(row.workUnit || '').trim()) {
          throw new EduMaxError('edumax/school-required', 'Thiếu Đơn vị công tác (trường học).');
        }
        // 25/12/2026 (Đợt 3): trường của học sinh mới — giáo viên: trường
        // trong dòng nhập (shim đã ép bằng workUnit) phải khớp "Đơn vị công
        // tác" của mình, thiếu thì lấy workUnit; quản trị: lấy từ dòng nhập.
        const school = String(row.school || (profile.role === 'teacher' ? profile.workUnit || '' : '')).trim().slice(0, 120);
        if ((row.role || 'student') === 'student' && !school) throw new EduMaxError('edumax/school-required', 'Thiếu trường học.');
        if (profile.role === 'teacher' && row.school) {
          const mySchoolKey = normSchoolKey(profile.workUnit || '');
          if (mySchoolKey && normSchoolKey(row.school) !== mySchoolKey) throw new EduMaxError('edumax/school-mismatch', 'Tài khoản này thuộc trường khác (' + String(row.school).trim() + '). Bạn chỉ thêm được học sinh cho trường của mình.');
        }
        // 26/12/2026 (1 HS = 1 tài khoản): trùng định danh thì báo đúng
        // dòng, không tạo trùng (shim phân biệt bằng cờ duplicate để bỏ
        // qua bước khôi phục theo username).
        if ((row.role || 'student') === 'student' && typeof uuFindDuplicateStudent === 'function') {
          const dup = uuFindDuplicateStudent(dedupUsers.concat(createdInCall), {
            username: row.username, studentCode: row.studentCode || '', fullName: row.name, dob: row.dob || '', classId: row.classId || '', school,
          });
          if (dup) {
            result.status = 'exists';
            result.duplicate = true;
            result.error = (typeof uuDuplicateMessage === 'function' ? uuDuplicateMessage(dup, '') : 'Đã có tài khoản cho học sinh này.') + ' Bỏ qua dòng này.';
            results.push(result);
            if (onProgress) onProgress({ done: index + 1, total: rows.length, result });
            continue;
          }
        }
        // 25/12/2026: đơn vị không còn bắt buộc (phân hệ Đơn vị đã gỡ) — unitId có thể rỗng.
        const existingUsername = await getData(doc(db, 'usernames', row.username));
        if (existingUsername) {
          result.status = 'exists';
          result.error = 'Tên đăng nhập đã tồn tại, bỏ qua.';
          results.push(result);
          if (onProgress) onProgress({ done: index + 1, total: rows.length, result });
          continue;
        }
        const email = row.email || usernameToEmail(row.username);
        if (row.password && String(row.password).length < 8) {
          throw new EduMaxError('edumax/weak-temp-password', 'Mật khẩu tạm trong file phải dài ít nhất 8 ký tự.');
        }
        const tempPassword = row.password || generateTempPassword();
        const cred = await createUserWithEmailAndPassword(secondary, email, tempPassword);
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', cred.user.uid), {
            name: row.name,
            email,
            username: row.username,
            role: row.role || 'student',
            status: 'approved',
            unitId: row.unitId || '',
            school, // 25/12/2026 (Đợt 3): "Trường học" — text, tối đa 120 ký tự
            workUnit: row.workUnit || '', // 25/12/2026: "Đơn vị công tác" (text tự do, không bắt buộc)
            // 26/12/2026 (sửa "không thêm/sửa/xóa được tài khoản"): ghi đủ
            // lớp + mã HS + ngày sinh + SĐT vào hồ sơ — trước đây tài khoản
            // tạo qua đường này không có classes[]/enrollment nên kiểm tra
            // phạm vi server (t.classes/enrollments) coi em không thuộc
            // lớp nào: giáo viên không sửa/xóa được, danh sách lớp qua
            // server không thấy em.
            classes: (row.role || 'student') === 'student' && row.classId ? [row.classId] : [],
            studentCode: String(row.studentCode || '').trim().slice(0, 40),
            dob: String(row.dob || '').trim().slice(0, 40),
            phone: String(row.phone || '').trim().slice(0, 40),
            // 26/12/2026 (thêm Giới tính HS): chỉ ghi code hợp lệ; giá trị
            // lạ/không có thì '' (chưa ghi). Shim đã chuẩn hóa trước khi gọi.
            gender: (row.gender === 'male' || row.gender === 'female') ? row.gender : '',
            mustChange: true,
            emailVerified: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'usernames', row.username), {
            uid: cred.user.uid,
            email,
            createdAt: serverTimestamp(),
          });
          await batch.commit();
        } catch (batchError) {
          await deleteUser(cred.user).catch(() => {});
          throw batchError;
        }
        // 26/12/2026: liên kết lớp ghi best-effort SAU khi tài khoản đã
        // tạo xong — trước đây batch.update classes/{id} nằm trong cùng
        // batch nên Rules validClass (chỉ chấp nhận đúng key set lớp
        // legacy) từ chối là cả tài khoản không tạo được. classes[] trên
        // hồ sơ + enrollment dưới đây đã đủ để server nhận diện lớp.
        try {
          if (row.classId && (row.role || 'student') === 'student') {
            await updateDoc(doc(db, 'classes', row.classId), {
              studentIds: arrayUnion(cred.user.uid),
              updatedAt: serverTimestamp(),
              updatedBy: requireUser().uid,
            }).catch(() => {});
            // Enrollment chỉ quản trị tạo được qua Rules (giáo viên không
            // phải GVCN bị chặn); giáo viên đi đường server API để tạo
            // enrollment. Lỗi ở đây không chặn tài khoản đã tạo.
            if (profile.role === 'admin') {
              const enrId = 'enr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
              await setDoc(doc(db, 'enrollments', enrId), {
                id: enrId, classId: row.classId, studentUid: cred.user.uid, status: 'active', joinedAt: serverTimestamp(), by: requireUser().uid,
              }).catch(() => {});
            }
          }
        } catch (e) { /* liên kết lớp lỗi: giữ tài khoản đã tạo */ }
        result.status = 'created';
        result.email = email;
        result.tempPassword = tempPassword;
        result.uid = cred.user.uid;
        if ((row.role || 'student') === 'student') {
          createdInCall.push({ id: cred.user.uid, uid: cred.user.uid, name: row.name, username: row.username, role: 'student', status: 'approved', school, classes: row.classId ? [row.classId] : [], studentCode: String(row.studentCode || '').trim(), dob: String(row.dob || '').trim() });
        }
      } catch (error) {
        result.status = 'error';
        result.error = friendlyError(error).message;
      } finally {
        await signOut(secondary).catch(() => {});
      }
      results.push(result);
      if (onProgress) onProgress({ done: index + 1, total: rows.length, result });
      if (onChunk && (index + 1) % chunkSize === 0) onChunk(results.slice(index + 1 - chunkSize, index + 1));
    }
    return results;
  });
}

// Cấp lại tài khoản cho học sinh đã mất mật khẩu: Firebase Spark không cho
// quản trị đặt lại mật khẩu hộ, nên tạo tên đăng nhập mới + mật khẩu tạm mới,
// chuyển lớp học và liên kết phụ huynh sang tài khoản mới, rồi ẩn tài khoản cũ.
// Mật khẩu tạm chỉ trả về trong kết quả để xuất file, không lưu Firestore.
async function reissueStudentAccounts(uids) {
  return guard(async () => {
    const profile = requireStaff();
    if (profile.role !== 'admin') throw new EduMaxError('edumax/admin-only', 'Chỉ Quản trị viên mới cấp lại tài khoản.');
    const secondary = await getSecondaryAuth();
    const actorUid = requireUser().uid;
    const classes = await loadAllClasses();
    const links = await queryData(collection(db, 'links'));
    const results = [];
    for (const uid of uids) {
      const result = { uid, oldUid: uid, status: 'pending', tempPassword: '', username: '', email: '', oldUsername: '', name: '', error: '' };
      try {
        const old = await getData(doc(db, 'users', uid));
        if (!old) throw new EduMaxError('edumax/user-not-found', 'Không tìm thấy tài khoản.');
        if (old.role === 'admin') throw new EduMaxError('edumax/reissue-admin', 'Không cấp lại tài khoản quản trị.');
        if (old.status === 'deleted') throw new EduMaxError('edumax/reissue-deleted', 'Tài khoản đã bị ẩn.');
        if (old.role !== 'student' && old.role !== 'parent') throw new EduMaxError('edumax/reissue-role', 'Chỉ cấp lại tài khoản học sinh hoặc phụ huynh.');
        const username = String(old.username || '').trim().toLowerCase();
        if (!username) throw new EduMaxError('edumax/reissue-username', 'Tài khoản chưa có tên đăng nhập để cấp lại mật khẩu.');
        const alias = await getData(doc(db, 'usernames', username));
        if (alias && alias.uid !== uid) throw new EduMaxError('edumax/reissue-username-conflict', 'Tên đăng nhập đang trỏ tới một tài khoản khác nên chưa thể cấp lại an toàn.');
        const tempPassword = generateTempPassword();
        // Firebase client không đổi được mật khẩu của người khác. Tạo Auth thay thế
        // với email nội bộ riêng nhưng giữ nguyên tên đăng nhập qua usernames/{username}.
        const email = usernameToEmail(username + '.r' + Math.random().toString(36).slice(2, 8));
        const cred = await createUserWithEmailAndPassword(secondary, email, tempPassword);
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', cred.user.uid), {
            name: old.name, email, username, role: old.role,
            status: 'approved', unitId: old.unitId || '', mustChange: true,
            emailVerified: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'usernames', username), { uid: cred.user.uid, email, createdAt: serverTimestamp() });
          const classUpdates = [];
          for (const cls of classes) {
            const inStudents = (cls.studentIds || []).includes(uid);
            const inTeachers = (cls.teacherIds || []).includes(uid);
            if (!inStudents && !inTeachers) continue;
            const studentIds = inStudents ? (cls.studentIds || []).map((x) => (x === uid ? cred.user.uid : x)) : (cls.studentIds || []);
            const teacherIds = inTeachers ? (cls.teacherIds || []).map((x) => (x === uid ? cred.user.uid : x)) : (cls.teacherIds || []);
            classUpdates.push({ cls, studentIds, teacherIds });
            batch.update(doc(db, 'classes', cls.id), {
              studentIds, teacherIds,
              updatedAt: serverTimestamp(), updatedBy: actorUid,
            });
          }
          const linkUpdates = [];
          for (const link of links) {
            if (!(link.childIds || []).includes(uid)) continue;
            const childIds = (link.childIds || []).map((x) => (x === uid ? cred.user.uid : x));
            linkUpdates.push({ link, childIds });
            batch.update(doc(db, 'links', link.id), {
              childIds,
              updatedAt: serverTimestamp(), updatedBy: actorUid,
            });
          }
          batch.update(doc(db, 'users', uid), { status: 'deleted', updatedAt: serverTimestamp() });
          await batch.commit();
          classUpdates.forEach(({ cls, studentIds, teacherIds }) => { cls.studentIds = studentIds; cls.teacherIds = teacherIds; });
          linkUpdates.forEach(({ link, childIds }) => { link.childIds = childIds; });
        } catch (batchError) {
          await deleteUser(cred.user).catch(() => {});
          throw batchError;
        }
        result.status = 'created';
        result.uid = cred.user.uid;
        result.username = username;
        result.email = email;
        result.oldUsername = old.username || '';
        result.name = old.name || '';
        result.tempPassword = tempPassword;
      } catch (error) {
        result.status = 'error';
        result.error = friendlyError(error).message;
      } finally {
        await signOut(secondary).catch(() => {});
      }
      results.push(result);
    }
    return results;
  });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportAccountsFile(results, filename = 'edumax-tai-khoan.xlsx') {
  const rows = results.map((r) => ({
    'Họ tên': r.name || '',
    'Tên đăng nhập': r.username || '',
    Email: r.email || '',
    'Mật khẩu tạm': r.tempPassword || '',
    Lớp: r.classId || '',
    'Đơn vị': r.unitId || '',
    'Vai trò': r.role || 'student',
    'Trạng thái': r.status || '',
    'Ghi chú': r.error || '',
  }));
  if (window.XLSX) {
    const sheet = window.XLSX.utils.json_to_sheet(rows);
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, 'TaiKhoan');
    window.XLSX.writeFile(workbook, filename);
    return;
  }
  const headers = Object.keys(rows[0] || { 'Họ tên': '' });
  const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => `"${String(row[h] || '').replace(/"/g, '""')}"`).join(','))].join('\n');
  downloadBlob(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }), filename.replace(/\.xlsx$/i, '.csv'));
}

function exportRowsFile(rows, filename, sheetName = 'DuLieu') {
  if (window.XLSX) {
    const sheet = window.XLSX.utils.json_to_sheet(rows);
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
    window.XLSX.writeFile(workbook, filename);
    return;
  }
  const headers = Object.keys(rows[0] || {});
  const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => `"${String(row[h] == null ? '' : row[h]).replace(/"/g, '""')}"`).join(','))].join('\n');
  downloadBlob(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }), filename.replace(/\.xlsx$/i, '.csv'));
}

// ============================================================================
// 11. CÔNG CỤ DI CHUYỂN DỮ LIỆU TỪ BẢN localStorage CŨ
// Mật khẩu băm ở bản cũ không chuyển được sang Firebase Auth; tài khoản
// được cấp mật khẩu tạm mới. Kết quả làm bài cũ không ghi thẳng thành
// results được vì Rules chống giả mạo chỉ cho học sinh tự tạo kết quả
// của mình với giờ máy chủ; hãy xuất báo cáo cũ để lưu trữ riêng.
// ============================================================================

function readLegacyLocalDb() {
  const candidates = [
    'edumax_local_db_v5',
    'edumax_local_db_v4',
    'edumax_local_db_v3',
    'edumax_local_db',
  ];
  for (const key of candidates) {
    const data = readLocalJson(key, null);
    if (data && (data.programs || data.exams || data.users || data.questions)) {
      return { key, data };
    }
  }
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith('edumax_local_db')) {
      const data = readLocalJson(key, null);
      if (data) return { key, data };
    }
  }
  return null;
}

function legacyUsersToBulkRows(legacy) {
  const users = (legacy && legacy.users) || [];
  return users
    .filter((u) => ['student', 'teacher', 'parent', 'unit'].includes(u.role))
    .map((u) => ({
      name: u.name || u.fullName || '',
      username: sanitizeUsername(u.username || String(u.email || '').split('@')[0]),
      email: u.email && !String(u.email).endsWith(`@${INTERNAL_EMAIL_DOMAIN}`) ? u.email : '',
      unitId: u.unitId || u.schoolId || '',
      classId: u.classId || '',
      role: u.role,
    }));
}

async function migrateLegacyCatalog(legacy, { dryRun = true } = {}) {
  return guard(async () => {
    requireStaff();
    const report = { dryRun, programs: 0, exams: 0, bankBundles: 0, classes: 0, warnings: [], errors: [] };
    const programs = legacy.programs || legacy.examPrograms || [];
    const subjects = legacy.subjects || [];
    for (const program of programs) {
      const programSubjects = subjects
        .filter((s) => !s.programId || s.programId === program.id)
        .map((s) => ({
          id: s.id,
          code: s.code || s.id,
          name: s.name,
          order: s.order || 0,
          topics: s.topics || [],
        }));
      const payload = {
        id: program.id,
        name: program.name,
        code: program.code || program.id,
        order: program.order || 0,
        active: program.active !== false,
        subjects: programSubjects,
      };
      if (estimateDocSizeKb(payload) > 300) report.warnings.push(`Chương trình ${program.id} vượt 300 KB.`);
      if (!dryRun) {
        try { await saveProgram(payload); report.programs += 1; } catch (e) { report.errors.push(friendlyError(e).message); }
      } else {
        report.programs += 1;
      }
    }
    const questions = legacy.questions || [];
    const bySubject = new Map();
    questions.forEach((q) => {
      const key = q.subjectId || 'unknown';
      if (!bySubject.has(key)) bySubject.set(key, []);
      bySubject.get(key).push(q);
    });
    for (const [subjectId, subjectQuestions] of bySubject.entries()) {
      for (let start = 0; start < subjectQuestions.length; start += MAX_QUESTIONS_PER_BANK_BUNDLE) {
        const chunk = subjectQuestions.slice(start, start + MAX_QUESTIONS_PER_BANK_BUNDLE);
        if (!dryRun) {
          try {
            await saveBankBundle({
              programId: chunk[0].programId || (programs[0] && programs[0].id) || 'default',
              subjectId,
              topic: chunk[0].topic || '',
              questions: chunk,
            });
            report.bankBundles += 1;
          } catch (e) { report.errors.push(friendlyError(e).message); }
        } else {
          report.bankBundles += 1;
        }
      }
    }
    const exams = legacy.exams || [];
    for (const exam of exams) {
      const payload = {
        id: exam.id,
        title: exam.title,
        code: exam.code || '',
        programId: exam.programId,
        subjectId: exam.subjectId,
        mode: exam.mode || 'practice',
        keysRelease: exam.keysRelease || 'after_submit',
        durationMin: exam.durationMin || 45,
        openAtMs: toMillis(exam.openAt) || Date.now(),
        closeAtMs: toMillis(exam.closeAt) || Date.now() + 86400000,
        status: exam.status || 'draft',
        sections: exam.sections || [{ id: 'sec_all', title: 'Phần thi', type: 'mcq' }],
        questions: exam.questions || [],
      };
      const errors = validateExamClient(payload);
      if (errors.length) {
        report.warnings.push(`Đề ${exam.id}: ${errors.join(' ')}`);
        continue;
      }
      if (!dryRun) {
        try { await saveExam(payload); report.exams += 1; } catch (e) { report.errors.push(friendlyError(e).message); }
      } else {
        report.exams += 1;
      }
    }
    const classes = legacy.classes || [];
    for (const classData of classes) {
      if (!dryRun) {
        try {
          await saveClass({
            id: classData.id,
            name: classData.name,
            unitId: classData.unitId || '',
            teacherIds: [],
            studentIds: [],
            assignments: [],
            active: true,
          });
          report.classes += 1;
        } catch (e) { report.errors.push(friendlyError(e).message); }
      } else {
        report.classes += 1;
      }
    }
    if (classes.length) {
      report.warnings.push('Thành viên lớp ở bản cũ dùng mã nội bộ cũ nên không chuyển trực tiếp; hãy gán học sinh vào lớp sau khi tạo tài khoản mới.');
    }
    return report;
  });
}

// ============================================================================
// 12. XUẤT API
// ============================================================================


// ============================================================================
// 11. BỔ SUNG KHI TÍCH HỢP GIAO DIỆN EDUMAX
// ============================================================================

async function updateMyName(name) {
  return guard(async () => {
    const user = requireUser();
    const clean = String(name || '').trim();
    if (!clean || clean.length > 120) throw new EduMaxError('edumax/invalid-name', 'Họ tên không hợp lệ.');
    await updateDoc(doc(db, 'users', user.uid), { name: clean, updatedAt: serverTimestamp() });
    if (currentProfile) currentProfile = { ...currentProfile, name: clean };
    notifyAuthListeners();
    return currentProfile;
  });
}

async function adminUpdateUser(uid, patch = {}) {
  return guard(async () => {
    const profile = requireStaff();
    // 26/12/2026 (sửa "không sửa được tài khoản"): giáo viên được sửa
    // thông tin cơ bản của học sinh trong lớp mình (đường dự phòng khi
    // API updateAccount chưa triển khai); đổi vai trò/trạng thái/lớp/
    // trường vẫn chỉ quản trị (đổi lớp đi đường server để đồng bộ
    // enrollments). Trước đây giáo viên bị chặn hẳn ở đây dù server cho
    // sửa học sinh lớp mình (student.edit).
    if (profile.role === 'teacher') {
      const target = await getData(doc(db, 'users', uid));
      if (!target) throw new EduMaxError('edumax/user-not-found', 'Không tìm thấy tài khoản.');
      if (target.role !== 'student') throw new EduMaxError('edumax/teacher-students-only', 'Giáo viên chỉ sửa được tài khoản học sinh.');
      const myClasses = await loadMyClasses().catch(() => []);
      const inMyClass = myClasses.some((c) => (c.studentIds || []).includes(uid))
        || (Array.isArray(target.classes) && target.classes.some((cid) => myClasses.some((c) => c.id === cid)));
      if (!inMyClass) throw new EduMaxError('edumax/teacher-scope', 'Học sinh không thuộc lớp bạn phụ trách.');
      if (patch.role !== undefined || patch.status !== undefined || patch.classes !== undefined || patch.classId !== undefined || patch.school !== undefined || patch.workUnit !== undefined || patch.unitId !== undefined) {
        throw new EduMaxError('edumax/teacher-edit-limited', 'Giáo viên chỉ sửa được họ tên, ngày sinh, mã HS, email, SĐT, liên hệ phụ huynh của học sinh lớp mình. Đổi lớp/trạng thái/vai trò/trường dùng trang Người dùng & Tài khoản (máy chủ).');
      }
    }
    const data = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) data.name = String(patch.name).trim();
    if (patch.role !== undefined) data.role = patch.role;
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.unitId !== undefined) data.unitId = patch.unitId;
    if (patch.school !== undefined) data.school = String(patch.school).trim().slice(0, 120); // 25/12/2026 (Đợt 3): "Trường học"
    // 26/12/2026: nhận đủ trường sửa 1 tài khoản — trước đây shim chỉ
    // truyền name/role/status/unitId (+school) nên đổi lớp/mã HS/ngày
    // sinh/SĐT/Đơn vị công tác bị mất im lặng.
    if (patch.workUnit !== undefined) data.workUnit = String(patch.workUnit).trim().slice(0, 120);
    if (patch.studentCode !== undefined) data.studentCode = String(patch.studentCode).trim().slice(0, 40);
    if (patch.dob !== undefined) data.dob = String(patch.dob).trim().slice(0, 40);
    if (patch.phone !== undefined) data.phone = String(patch.phone).trim().slice(0, 40);
    if (patch.email !== undefined) data.email = String(patch.email).trim().slice(0, 120);
    // 26/12/2026 (thêm Giới tính HS): chỉ ghi code hợp lệ (male/female/'');
    // giá trị lạ thì bỏ qua, không ghi đè thành giá trị sai.
    if (patch.gender !== undefined) {
      const g = String(patch.gender).trim().toLowerCase();
      if (g === '' || g === 'male' || g === 'female') data.gender = g;
      else if (g === 'nam' || g === 'm') data.gender = 'male';
      else if (g === 'nữ' || g === 'nu' || g === 'f') data.gender = 'female';
    }
    if (patch.parentContact !== undefined) data.parentContact = String(patch.parentContact).trim().slice(0, 120);
    if (patch.classes !== undefined && Array.isArray(patch.classes)) data.classes = patch.classes.map((c) => String(c)).filter(Boolean);
    else if (patch.classId !== undefined) data.classes = patch.classId ? [String(patch.classId)] : [];
    await updateDoc(doc(db, 'users', uid), data);
    return { uid };
  });
}

async function adminDeleteUser(uid) {
  return guard(async () => {
    const profile = requireStaff();
    const target = await getData(doc(db, 'users', uid));
    if (!target) throw new EduMaxError('edumax/user-not-found', 'Không tìm thấy tài khoản.');
    if (target.role === 'admin') throw new EduMaxError('edumax/delete-admin', 'Không thể xóa tài khoản quản trị.');
    if (profile.role !== 'admin' && target.unitId !== profile.unitId) {
      throw new EduMaxError('edumax/delete-scope', 'Bạn chỉ xóa được tài khoản trong đơn vị của mình.');
    }
    if (profile.role === 'teacher') {
      throw new EduMaxError('edumax/teacher-view-only', 'Giáo viên chỉ xem học sinh trong lớp mình dạy; chỉ Quản trị viên mới cấp hoặc sửa tài khoản học sinh.');
    }
    const classes = profile.role === 'admin'
      ? await loadAllClasses()
      : profile.role === 'unit'
        ? await loadUnitClasses(profile.unitId)
        : await loadMyClasses();
    const actorUid = requireUser().uid;
    // Kiểm tra GV duy nhất trước khi xóa (giữ ngữ nghĩa cũ, mở rộng sang
    // ownerId/homeroomUid — xem server runBulkDelete ngày 26/12/2026).
    const classUpdates = [];
    for (const cls of classes) {
      const studentIds = cls.studentIds || [];
      const teacherIds = cls.teacherIds || [];
      const isOwner = cls.ownerId === uid;
      const isHomeroom = cls.homeroomUid === uid;
      if (!studentIds.includes(uid) && !teacherIds.includes(uid) && !isOwner && !isHomeroom) continue;
      const nextTeacherIds = teacherIds.filter((id) => id !== uid);
      if ((teacherIds.includes(uid) || isOwner || isHomeroom) && nextTeacherIds.length < 1 && !(cls.ownerId && cls.ownerId !== uid)) {
        throw new EduMaxError('edumax/delete-sole-teacher', `Không thể xóa giáo viên duy nhất của lớp ${cls.name}. Hãy gán giáo viên khác trước.`);
      }
      const next = {
        studentIds: studentIds.filter((id) => id !== uid),
        teacherIds: nextTeacherIds,
        updatedAt: serverTimestamp(),
        updatedBy: actorUid,
      };
      if (isOwner) next.ownerId = '';
      if (isHomeroom) next.homeroomUid = '';
      classUpdates.push({ id: cls.id, next });
    }
    // 26/12/2026 (sửa "không xóa được tài khoản"): xóa mềm tài khoản
    // TRƯỚC, dọn liên kết best-effort sau — trước đây mọi thứ nằm trong
    // cùng batch nên Rules validClass từ chối update lớp (lớp do server
    // tạo không đúng key set legacy) là cả tài khoản không xóa được.
    await updateDoc(doc(db, 'users', uid), { status: 'deleted', updatedAt: serverTimestamp() });
    for (const cu of classUpdates) {
      await updateDoc(doc(db, 'classes', cu.id), cu.next).catch(() => {});
    }
    // 26/12/2026: xóa alias usernames/{username} + hủy enrollments đang
    // active — trước đây alias còn trỏ tới tài khoản đã xóa nên tên đăng
    // nhập không bao giờ tái dùng được, enrollment còn active nên học
    // sinh đã xóa vẫn hiện trong danh sách lớp qua server.
    if (target.username) {
      await deleteDoc(doc(db, 'usernames', String(target.username))).catch(() => {});
    }
    if (target.role === 'student') {
      const enrollments = await queryData(query(collection(db, 'enrollments'), where('studentUid', '==', uid))).catch(() => []);
      for (const e of enrollments) {
        if (e.status === 'active') await updateDoc(doc(db, 'enrollments', e.id), { status: 'deleted', updatedAt: serverTimestamp() }).catch(() => {});
      }
    }
    if (profile.role !== 'teacher') {
      if (target.role === 'parent') {
        await deleteDoc(doc(db, 'links', uid)).catch(() => {});
      }
      if (target.role === 'student') {
        const links = profile.role === 'admin'
          ? await queryData(collection(db, 'links')).catch(() => [])
          : await queryData(query(collection(db, 'links'), where('unitId', '==', profile.unitId))).catch(() => []);
        for (const link of links) {
          if (!(link.childIds || []).includes(uid)) continue;
          const nextChildIds = (link.childIds || []).filter((id) => id !== uid);
          if (!nextChildIds.length) {
            await deleteDoc(doc(db, 'links', link.id)).catch(() => {});
          } else {
            await updateDoc(doc(db, 'links', link.id), {
              childIds: nextChildIds,
              updatedAt: serverTimestamp(),
              updatedBy: actorUid,
            }).catch(() => {});
          }
        }
      }
    }
    return { uid };
  });
}

async function loadAllUsers() {
  return guard(async () => queryData(collection(db, 'users')));
}

async function loadAllClasses() {
  return guard(async () => queryData(collection(db, 'classes')));
}

async function loadAccountLinkAudit() {
  return guard(async () => {
    requireAdmin();
    const [users, classes, links, usernames, units, catalog] = await Promise.all([
      queryData(collection(db, 'users')).catch(() => []),
      queryData(collection(db, 'classes')).catch(() => []),
      queryData(collection(db, 'links')).catch(() => []),
      queryData(collection(db, 'usernames')).catch(() => []),
      queryData(collection(db, 'units')).catch(() => []),
      loadCatalog().catch(() => ({ programs: [] })),
    ]);
    const issues = [];
    const add = (severity, type, message) => { if (issues.length < 300) issues.push({ severity, type, message }); };
    const userById = new Map(users.map((u) => [u.id, u]));
    const classById = new Map(classes.map((c) => [c.id, c]));
    const unitIds = new Set(units.map((u) => u.id));
    const programById = new Map((catalog.programs || []).map((p) => [p.id, p]));
    const labelUser = (u) => u ? `${u.name || 'Không tên'} (${u.username || u.email || u.id})` : 'tài khoản không tồn tại';
    const labelClass = (c) => c ? c.name || c.id : 'lớp không tồn tại';
    const seenUsername = new Map();
    const seenEmail = new Map();
    users.forEach((u) => {
      const username = String(u.username || '').trim().toLowerCase();
      const email = String(u.email || '').trim().toLowerCase();
      if (username) {
        if (seenUsername.has(username)) add('error', 'Trùng tên đăng nhập', `${labelUser(u)} trùng tên đăng nhập với ${labelUser(userById.get(seenUsername.get(username)))}.`);
        else seenUsername.set(username, u.id);
      }
      if (email) {
        if (seenEmail.has(email)) add('error', 'Trùng email', `${labelUser(u)} trùng email với ${labelUser(userById.get(seenEmail.get(email)))}.`);
        else seenEmail.set(email, u.id);
      }
      if (u.role !== 'admin' && u.unitId && unitIds.size && !unitIds.has(u.unitId)) add('error', 'Đơn vị không tồn tại', `${labelUser(u)} thuộc đơn vị không còn tồn tại.`);
      if (u.status === 'pending') add('warn', 'Tài khoản chờ duyệt', `${labelUser(u)} đang chờ duyệt.`);
    });
    const usernameByUid = new Map();
    usernames.forEach((row) => {
      const u = userById.get(row.uid);
      if (!u) { add('error', 'Tên đăng nhập mồ côi', `Tên đăng nhập ${row.id} trỏ tới tài khoản không tồn tại.`); return; }
      usernameByUid.set(row.uid, row);
      if (String(row.email || '').toLowerCase() !== String(u.email || '').toLowerCase()) add('error', 'Tên đăng nhập lệch email', `Tên đăng nhập ${row.id} không khớp email của ${labelUser(u)}.`);
      if (u.username && String(u.username).toLowerCase() !== String(row.id).toLowerCase()) add('warn', 'Tên đăng nhập lệch hồ sơ', `Hồ sơ ${labelUser(u)} ghi tên đăng nhập khác với bảng tra cứu ${row.id}.`);
      if (u.status === 'deleted') add('warn', 'Tên đăng nhập của tài khoản đã xóa', `Tên đăng nhập ${row.id} vẫn còn dù tài khoản đã bị xóa.`);
    });
    users.filter((u) => u.username && u.status !== 'deleted').forEach((u) => {
      if (!usernameByUid.has(u.id)) add('warn', 'Thiếu bảng tra cứu tên đăng nhập', `${labelUser(u)} chưa có bản ghi tra cứu tên đăng nhập, đăng nhập bằng tên đăng nhập có thể lỗi.`);
    });
    const studentClasses = new Map();
    const teacherClasses = new Map();
    classes.forEach((c) => {
      if (c.unitId && unitIds.size && !unitIds.has(c.unitId)) add('error', 'Lớp thuộc đơn vị không tồn tại', `Lớp ${labelClass(c)} thuộc đơn vị không còn tồn tại.`);
      if (c.programId) {
        const program = programById.get(c.programId);
        if (!program) add('error', 'Lớp thuộc chương trình không tồn tại', `Lớp ${labelClass(c)} gắn với chương trình không còn tồn tại.`);
        else if (!(program.subjects || []).length) add('warn', 'Chương trình của lớp chưa có môn', `Lớp ${labelClass(c)} thuộc chương trình “${program.name || c.programId}” chưa có môn học.`);
      }
      const teachers = (c.teacherIds || []).map((id) => userById.get(id));
      if (!(c.teacherIds || []).length) add('error', 'Lớp chưa có giáo viên', `Lớp ${labelClass(c)} chưa có giáo viên phụ trách.`);
      if (!teachers.some((u) => u && u.role === 'teacher' && u.status === 'approved')) add('warn', 'Lớp chưa có giáo viên thật', `Lớp ${labelClass(c)} chưa có giáo viên đã duyệt phụ trách.`);
      (c.teacherIds || []).forEach((id) => {
        const u = userById.get(id);
        teacherClasses.set(id, [...(teacherClasses.get(id) || []), c.id]);
        if (!u) add('error', 'Giáo viên lớp không tồn tại', `Lớp ${labelClass(c)} chứa mã giáo viên không tồn tại.`);
        else if (u.status === 'deleted') add('error', 'Giáo viên lớp đã bị xóa', `Lớp ${labelClass(c)} còn chứa ${labelUser(u)} đã bị xóa.`);
        else if (!['teacher', 'admin', 'unit'].includes(u.role)) add('error', 'Vai trò giáo viên lớp sai', `Lớp ${labelClass(c)} chứa ${labelUser(u)} không phải giáo viên.`);
        else if (u.unitId && c.unitId && u.unitId !== c.unitId) add('warn', 'Giáo viên khác đơn vị với lớp', `${labelUser(u)} khác đơn vị với lớp ${labelClass(c)}.`);
      });
      (c.studentIds || []).forEach((id) => {
        const u = userById.get(id);
        studentClasses.set(id, [...(studentClasses.get(id) || []), c.id]);
        if (!u) add('error', 'Học sinh lớp không tồn tại', `Lớp ${labelClass(c)} chứa mã học sinh không tồn tại.`);
        else if (u.status === 'deleted') add('error', 'Học sinh lớp đã bị xóa', `Lớp ${labelClass(c)} còn chứa ${labelUser(u)} đã bị xóa.`);
        else if (u.role !== 'student') add('error', 'Vai trò học sinh lớp sai', `Lớp ${labelClass(c)} chứa ${labelUser(u)} không phải học sinh.`);
        else if (u.unitId && c.unitId && u.unitId !== c.unitId) add('warn', 'Học sinh khác đơn vị với lớp', `${labelUser(u)} khác đơn vị với lớp ${labelClass(c)}.`);
      });
    });
    let studentsWithoutClass = 0;
    let teachersWithoutClass = 0;
    users.forEach((u) => {
      if (u.role === 'student' && u.status === 'approved') {
        const list = studentClasses.get(u.id) || [];
        if (!list.length) { studentsWithoutClass += 1; add('warn', 'Học sinh chưa xếp lớp', `${labelUser(u)} chưa thuộc lớp nào.`); }
        if (list.length > 1) add('warn', 'Học sinh thuộc nhiều lớp', `${labelUser(u)} thuộc ${list.length} lớp: ${list.map((id) => labelClass(classById.get(id))).join(', ')}.`);
      }
      if (u.role === 'teacher' && u.status === 'approved' && !(teacherClasses.get(u.id) || []).length) {
        teachersWithoutClass += 1;
        add('warn', 'Giáo viên chưa được gán lớp', `${labelUser(u)} chưa phụ trách lớp nào.`);
      }
    });
    const linkedParents = new Set();
    const linkedStudents = new Set();
    links.forEach((row) => {
      const parent = userById.get(row.id);
      linkedParents.add(row.id);
      if (!parent) add('error', 'Liên kết phụ huynh mồ côi', 'Có liên kết phụ huynh trỏ tới tài khoản không tồn tại.');
      else if (parent.role !== 'parent') add('error', 'Liên kết phụ huynh sai vai trò', `${labelUser(parent)} có liên kết phụ huynh nhưng không phải phụ huynh.`);
      else if (parent.status === 'deleted') add('error', 'Phụ huynh đã xóa còn liên kết', `${labelUser(parent)} đã bị xóa nhưng vẫn còn liên kết với con.`);
      (row.childIds || []).forEach((childId) => {
        const child = userById.get(childId);
        linkedStudents.add(childId);
        if (!child) add('error', 'Liên kết con không tồn tại', `${labelUser(parent)} liên kết với học sinh không tồn tại.`);
        else if (child.role !== 'student') add('error', 'Liên kết con sai vai trò', `${labelUser(parent)} liên kết với ${labelUser(child)} không phải học sinh.`);
        else {
          const childClassIds = studentClasses.get(childId) || [];
          childClassIds.forEach((classId) => {
            if (!(row.classIds || []).includes(classId)) add('warn', 'Liên kết phụ huynh thiếu lớp của con', `${labelUser(parent)} chưa có lớp ${labelClass(classById.get(classId))} của ${labelUser(child)} trong liên kết.`);
          });
          if (parent && parent.unitId && child.unitId && parent.unitId !== child.unitId) add('warn', 'Phụ huynh khác đơn vị với con', `${labelUser(parent)} khác đơn vị với ${labelUser(child)}.`);
        }
      });
      (row.classIds || []).forEach((classId) => {
        const c = classById.get(classId);
        if (!c) add('error', 'Liên kết lớp phụ huynh không tồn tại', `${labelUser(parent)} liên kết với lớp không tồn tại.`);
        else if (!(row.childIds || []).some((childId) => (c.studentIds || []).includes(childId))) add('warn', 'Liên kết lớp phụ huynh không khớp con', `${labelUser(parent)} có lớp ${labelClass(c)} nhưng không có con nào trong lớp đó.`);
      });
    });
    const parentsWithoutLink = users.filter((u) => u.role === 'parent' && u.status === 'approved' && !linkedParents.has(u.id));
    parentsWithoutLink.forEach((u) => add('warn', 'Phụ huynh chưa liên kết con', `${labelUser(u)} chưa được liên kết với học sinh nào.`));
    const studentsWithoutParent = users.filter((u) => u.role === 'student' && u.status === 'approved' && !linkedStudents.has(u.id)).length;
    const byRole = {};
    const byStatus = {};
    users.forEach((u) => { byRole[u.role || 'unknown'] = (byRole[u.role || 'unknown'] || 0) + 1; byStatus[u.status || 'unknown'] = (byStatus[u.status || 'unknown'] || 0) + 1; });
    return {
      checkedAt: Date.now(),
      summary: {
        users: users.length,
        classes: classes.length,
        links: links.length,
        usernames: usernames.length,
        studentsWithoutClass,
        teachersWithoutClass,
        parentsWithoutLink: parentsWithoutLink.length,
        studentsWithoutParent,
        errors: issues.filter((x) => x.severity === 'error').length,
        warnings: issues.filter((x) => x.severity === 'warn').length,
        byRole,
        byStatus,
      },
      issues,
    };
  });
}

async function loadUnitClasses(unitId) {
  return guard(async () => queryData(query(collection(db, 'classes'), where('unitId', '==', unitId))));
}

async function removeClassAssignment(classId, examId) {
  return guard(async () => {
    requireStaff();
    const raw = await getRaw(doc(db, 'classes', classId));
    if (!raw) throw new EduMaxError('edumax/class-not-found', 'Không tìm thấy lớp học.');
    await updateDoc(doc(db, 'classes', classId), {
      assignments: (raw.assignments || []).filter((item) => item.examId !== examId),
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
  });
}

async function loadBankKeys(bundleId) {
  return guard(async () => {
    requireStaff();
    return getData(doc(db, 'bankKeys', bundleId));
  });
}

async function loadAudit(dateStr) {
  return guard(async () => {
    requireStaff();
    const data = await getData(doc(db, 'audit', dateStr));
    return data ? data.entries || [] : [];
  });
}

async function loadMyLinks() {
  return guard(async () => {
    const user = requireUser();
    return getData(doc(db, 'links', user.uid));
  });
}

async function loadWrongQuestions(stats) {
  return guard(async () => {
    const wrong = (stats && stats.wrongQuestions) || [];
    const byExam = new Map();
    wrong.forEach((w) => {
      if (!byExam.has(w.examId)) byExam.set(w.examId, []);
      byExam.get(w.examId).push(w);
    });
    const out = [];
    for (const [examId, items] of [...byExam.entries()].slice(0, 10)) {
      try {
        const exam = await loadExam(examId);
        const keys = await loadExamKeys(examId);
        const qmap = new Map((exam.questions || []).map((q) => [q.id, q]));
        items.forEach((w) => {
          const q = qmap.get(w.qid);
          if (!q) return;
          const entry = (keys.answers || {})[w.qid] || {};
          out.push({
            ...q,
            subjectId: exam.subjectId,
            answer: q.type === 'short' ? ((entry.accepted || [])[0] || '') : entry.answer,
            explanation: entry.explanation || '',
            wrongCount: w.wrongCount || 1,
          });
        });
      } catch (e) { /* đáp án chưa mở: bỏ qua đề này */ }
    }
    return out;
  });
}

// ============================================================================
// 12. CHATBOT NỘI SINH VÀ CHAT HỌC SINH–GIÁO VIÊN
// Kho tri thức theo lớp/môn. Chatbot chỉ tìm trong tài liệu đã duyệt của
// kho được chọn, trả lời trích xuất kèm nguồn và không đọc examKeys.
// ============================================================================

const KNOWLEDGE_STOPWORDS = new Set([
  'la', 'cua', 'va', 'cac', 'cho', 'trong', 'mot', 'nhung', 'duoc', 'co', 'khong',
  'nay', 'do', 'khi', 'voi', 'tu', 'den', 'the', 'nao', 'gi', 'sao', 'vi', 'tai',
  'em', 'ban', 'minh', 'hay', 'can', 'phai', 'se', 'da', 'dang', 've', 'theo',
]);

function normalizeVietnameseText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function tokenizeVietnamese(value) {
  return normalizeVietnameseText(value)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((term) => term.length >= 2 && !KNOWLEDGE_STOPWORDS.has(term));
}

function chunkKnowledgeText(text, title = '') {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) throw new EduMaxError('edumax/knowledge-empty', 'Tài liệu chưa có nội dung để nạp.');
  if (clean.length > MAX_KNOWLEDGE_TEXT_CHARS) {
    throw new EduMaxError('edumax/knowledge-too-long', `Tài liệu quá dài. Hãy chia nhỏ dưới ${MAX_KNOWLEDGE_TEXT_CHARS} ký tự.`);
  }
  const blocks = clean.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const chunks = [];
  let current = '';
  const push = () => {
    const value = current.trim();
    if (!value) return;
    chunks.push({
      id: `c${chunks.length + 1}`,
      title: String(title || '').slice(0, 160),
      text: value.slice(0, MAX_KNOWLEDGE_CHUNK_CHARS),
      terms: [...new Set(tokenizeVietnamese(`${title} ${value}`))].slice(0, 80),
    });
    current = '';
  };
  blocks.forEach((block) => {
    if ((current + '\n\n' + block).length <= MAX_KNOWLEDGE_CHUNK_CHARS) {
      current = current ? `${current}\n\n${block}` : block;
      return;
    }
    push();
    if (block.length <= MAX_KNOWLEDGE_CHUNK_CHARS) {
      current = block;
      return;
    }
    for (let i = 0; i < block.length; i += MAX_KNOWLEDGE_CHUNK_CHARS - 120) {
      current = block.slice(i, i + MAX_KNOWLEDGE_CHUNK_CHARS);
      push();
    }
  });
  push();
  if (!chunks.length || chunks.length > MAX_KNOWLEDGE_CHUNKS) {
    throw new EduMaxError('edumax/knowledge-chunks', `Tài liệu phải chia được thành tối đa ${MAX_KNOWLEDGE_CHUNKS} đoạn.`);
  }
  return chunks;
}

function validateKnowledgeChunks(chunks) {
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > MAX_KNOWLEDGE_CHUNKS) {
    throw new EduMaxError('edumax/knowledge-chunks', 'Tài liệu chưa được chia đoạn hợp lệ.');
  }
  let total = 0;
  return chunks.map((chunk, index) => {
    const text = String((chunk && chunk.text) || '').trim();
    if (!text || text.length > MAX_KNOWLEDGE_CHUNK_CHARS) {
      throw new EduMaxError('edumax/knowledge-chunk-text', 'Một đoạn tài liệu trống hoặc quá dài.');
    }
    total += text.length;
    if (total > MAX_KNOWLEDGE_TEXT_CHARS) {
      throw new EduMaxError('edumax/knowledge-too-long', 'Tài liệu quá dài.');
    }
    return {
      id: String((chunk && chunk.id) || `c${index + 1}`).slice(0, 40),
      title: String((chunk && chunk.title) || '').slice(0, 160),
      text,
      terms: [...new Set(tokenizeVietnamese(`${(chunk && chunk.title) || ''} ${text}`))].slice(0, 80),
    };
  });
}

const loadedScripts = new Map();
function loadScriptOnce(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (!loadedScripts.has(src)) {
    loadedScripts.set(src, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve(globalName ? window[globalName] : true);
      script.onerror = () => reject(new EduMaxError('edumax/library-load', 'Không tải được thư viện đọc tài liệu. Hãy kiểm tra mạng rồi thử lại.'));
      document.head.appendChild(script);
    }));
  }
  return loadedScripts.get(src);
}

async function extractKnowledgeFile(file) {
  return guard(async () => {
    if (!file) throw new EduMaxError('edumax/file-missing', 'Hãy chọn file tài liệu.');
    if (file.size > 3 * 1024 * 1024) {
      throw new EduMaxError('edumax/file-too-large', 'File tài liệu tối đa 3 MB trong bản Spark.');
    }
    const name = String(file.name || '').toLowerCase();
    let text = '';
    let sourceType = 'txt';
    if (/\.(txt|md|csv|json)$/.test(name) || String(file.type || '').startsWith('text/')) {
      text = await file.text();
      sourceType = name.endsWith('.md') ? 'md' : name.endsWith('.csv') ? 'csv' : name.endsWith('.json') ? 'json' : 'txt';
    } else if (name.endsWith('.docx')) {
      const mammoth = await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js', 'mammoth');
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      text = result.value || '';
      sourceType = 'docx';
    } else if (name.endsWith('.pdf')) {
      const pdfjs = await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'pdfjsLib');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages = [];
      for (let pageNo = 1; pageNo <= Math.min(pdf.numPages, 30); pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const content = await page.getTextContent();
        pages.push(content.items.map((item) => item.str).join(' '));
      }
      text = pages.join('\n\n');
      sourceType = 'pdf';
      if (text.trim().length < 50) {
        throw new EduMaxError('edumax/pdf-scanned', 'PDF này không có lớp chữ đọc được, có thể là PDF quét ảnh. Hãy dùng PDF có chữ hoặc dán nội dung văn bản.');
      }
    } else {
      throw new EduMaxError('edumax/file-type', 'Chỉ hỗ trợ file TXT, MD, CSV, JSON, DOCX hoặc PDF có chữ.');
    }
    if (text.length > MAX_KNOWLEDGE_TEXT_CHARS) {
      throw new EduMaxError('edumax/knowledge-too-long', `Nội dung trích xuất quá dài. Hãy chia tài liệu dưới ${MAX_KNOWLEDGE_TEXT_CHARS} ký tự.`);
    }
    return { text, sourceType, sourceName: file.name || '' };
  });
}

async function getClassOrThrow(classId) {
  const classData = await loadClass(classId);
  if (!classData) throw new EduMaxError('edumax/class-not-found', 'Không tìm thấy lớp học.');
  return classData;
}

function assertKnowledgeClassAccess(classData, { write = false } = {}) {
  const profile = requireApprovedUser();
  if (isAdminEmail(currentUser)) return profile;
  if (profile.role === 'unit' && profile.unitId === classData.unitId) return profile;
  if (profile.role === 'teacher' && (classData.teacherIds || []).includes(profile.id)) return profile;
  if (!write && profile.role === 'student' && (classData.studentIds || []).includes(profile.id)) return profile;
  throw new EduMaxError('edumax/knowledge-scope', 'Bạn không thuộc phạm vi lớp/môn của kho tri thức này.');
}

async function loadKnowledgeBase(kbId) {
  return guard(async () => {
    const kb = await getData(doc(db, 'knowledgeBases', kbId));
    if (!kb) throw new EduMaxError('edumax/kb-not-found', 'Không tìm thấy kho tri thức.');
    return kb;
  });
}

async function loadKnowledgeBasesForClass(classId) {
  return guard(async () => {
    const classData = await getClassOrThrow(classId);
    assertKnowledgeClassAccess(classData);
    const profile = requireApprovedUser();
    const rows = profile.role === 'student'
      ? await queryData(query(collection(db, 'knowledgeBases'), where('classId', '==', classId), where('status', '==', 'active')))
      : await queryData(query(collection(db, 'knowledgeBases'), where('classId', '==', classId)));
    return sortBy(rows, 'name');
  });
}

async function loadKnowledgeBasesForMe() {
  return guard(async () => {
    const profile = requireApprovedUser();
    const classes = await loadMyClasses();
    const groups = await Promise.all(classes.map((c) => loadKnowledgeBasesForClass(c.id).catch(() => [])));
    return groups.flat();
  });
}

async function saveKnowledgeBase(input = {}) {
  return guard(async () => {
    requireAdmin();
    const classData = await getClassOrThrow(String(input.classId || ''));
    const kbId = String(input.id || randomId('kb'));
    const existing = input.id ? await getData(doc(db, 'knowledgeBases', kbId)) : null;
    const data = {
      name: String(input.name || '').trim().slice(0, 160),
      unitId: classData.unitId,
      programId: String(input.programId || classData.programId || ''),
      subjectId: String(input.subjectId || ''),
      classId: classData.id,
      topic: String(input.topic || '').trim().slice(0, 160),
      status: ['draft', 'active', 'archived'].includes(input.status) ? input.status : 'draft',
      version: existing ? (Number(existing.version) || 0) + 1 : 1,
      createdBy: existing ? existing.createdBy : requireUser().uid,
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    };
    if (!data.name || !data.programId || !data.subjectId) {
      throw new EduMaxError('edumax/kb-invalid', 'Hãy nhập tên kho, chương trình và môn học.');
    }
    if (classData.programId && data.programId !== classData.programId) {
      await updateDoc(doc(db, 'classes', classData.id), {
        programId: data.programId,
        updatedAt: serverTimestamp(),
        updatedBy: requireUser().uid,
      });
    }
    await setDoc(doc(db, 'knowledgeBases', kbId), data);
    memoryCache.delete(`knowledgeDocs_${kbId}`);
    return { id: kbId, ...data, updatedAt: Date.now() };
  });
}

async function loadKnowledgeDocs(kbId, { force = false } = {}) {
  return guard(async () => {
    const kb = await loadKnowledgeBase(kbId);
    const classData = await getClassOrThrow(kb.classId);
    assertKnowledgeClassAccess(classData);
    const key = `knowledgeDocs_${kbId}`;
    const cached = memoryCache.get(key);
    if (!force && cached && cached.version === kb.version) return cached.docs;
    if (!force && cached && !canRefresh(key)) return cached.docs;
    const profile = requireApprovedUser();
    const rows = profile.role === 'student'
      ? await queryData(query(collection(db, 'knowledgeDocs'), where('kbId', '==', kbId), where('classId', '==', kb.classId), where('noExamAnswers', '==', true), where('status', '==', 'approved')))
      : await queryData(query(collection(db, 'knowledgeDocs'), where('kbId', '==', kbId), where('classId', '==', kb.classId), where('noExamAnswers', '==', true)));
    const docs = sortBy(rows, 'title');
    memoryCache.set(key, { version: kb.version, docs });
    markRefreshed(key);
    return docs;
  });
}

async function saveKnowledgeDoc(input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const kb = await loadKnowledgeBase(String(input.kbId || ''));
    const classData = await getClassOrThrow(kb.classId);
    assertKnowledgeClassAccess(classData, { write: true });
    if (input.noExamAnswers !== true) {
      throw new EduMaxError('edumax/knowledge-answers', 'Hãy xác nhận tài liệu không chứa đáp án đề thi đang khóa.');
    }
    const title = String(input.title || '').trim().slice(0, 200);
    if (!title) throw new EduMaxError('edumax/knowledge-title', 'Hãy nhập tiêu đề tài liệu.');
    const chunks = validateKnowledgeChunks(input.chunks || chunkKnowledgeText(input.text || '', title));
    const docId = String(input.id || randomId('kdoc'));
    const existing = input.id ? await getData(doc(db, 'knowledgeDocs', docId)) : null;
    if (existing && existing.kbId !== kb.id) {
      throw new EduMaxError('edumax/knowledge-doc-scope', 'Tài liệu không thuộc kho tri thức đã chọn.');
    }
    const data = {
      kbId: kb.id,
      unitId: kb.unitId,
      programId: kb.programId,
      subjectId: kb.subjectId,
      classId: kb.classId,
      topic: String(input.topic || kb.topic || '').trim().slice(0, 160),
      title,
      sourceName: String(input.sourceName || '').slice(0, 200),
      sourceType: ['paste', 'txt', 'md', 'csv', 'json', 'pdf', 'docx', 'link'].includes(input.sourceType) ? input.sourceType : 'paste',
      status: ['draft', 'approved', 'archived'].includes(input.status) ? input.status : 'draft',
      noExamAnswers: true,
      chunkCount: chunks.length,
      chunks,
      createdBy: existing ? existing.createdBy : profile.id,
      createdAt: existing ? Timestamp.fromMillis(toMillis(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'knowledgeDocs', docId), data);
    batch.update(doc(db, 'knowledgeBases', kb.id), {
      version: (Number(kb.version) || 0) + 1,
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    });
    await batch.commit();
    memoryCache.delete(`knowledgeDocs_${kb.id}`);
    return { id: docId, ...data, createdAt: Date.now(), updatedAt: Date.now() };
  });
}

async function setKnowledgeDocStatus(kbId, docId, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['draft', 'approved', 'archived'].includes(status)) {
      throw new EduMaxError('edumax/knowledge-status', 'Trạng thái tài liệu không hợp lệ.');
    }
    const kb = await loadKnowledgeBase(kbId);
    const classData = await getClassOrThrow(kb.classId);
    assertKnowledgeClassAccess(classData, { write: true });
    const batch = writeBatch(db);
    batch.update(doc(db, 'knowledgeDocs', docId), { status, updatedAt: serverTimestamp(), updatedBy: profile.id });
    batch.update(doc(db, 'knowledgeBases', kb.id), {
      version: (Number(kb.version) || 0) + 1,
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    });
    await batch.commit();
    memoryCache.delete(`knowledgeDocs_${kb.id}`);
    return { id: docId, status };
  });
}

function searchKnowledgeChunks(chunks, question, { topic = '' } = {}) {
  const queryTerms = [...new Set(tokenizeVietnamese(question))];
  const phrase = normalizeVietnameseText(question).trim();
  const topicNorm = normalizeVietnameseText(topic);
  const rows = (chunks || []).filter((chunk) => !topicNorm || normalizeVietnameseText(`${chunk.topic || ''} ${chunk.docTopic || ''}`).includes(topicNorm));
  const df = new Map();
  rows.forEach((chunk) => {
    const terms = new Set(chunk.terms || tokenizeVietnamese(`${chunk.title || ''} ${chunk.text || ''}`));
    terms.forEach((term) => df.set(term, (df.get(term) || 0) + 1));
  });
  const scored = rows.map((chunk) => {
    const textNorm = normalizeVietnameseText(`${chunk.title || ''} ${chunk.docTitle || ''} ${chunk.text || ''}`);
    const termSet = new Set(chunk.terms || tokenizeVietnamese(textNorm));
    let score = 0;
    let matched = 0;
    queryTerms.forEach((term) => {
      if (!termSet.has(term) && !textNorm.includes(term)) return;
      matched += 1;
      const idf = Math.log(1 + (rows.length + 1) / ((df.get(term) || 0) + 1));
      const tf = textNorm.split(term).length - 1;
      score += idf * (1 + Math.min(tf, 5) * 0.25);
      if (normalizeVietnameseText(chunk.title || '').includes(term)) score += 0.8;
      if (normalizeVietnameseText(chunk.docTitle || '').includes(term)) score += 0.6;
    });
    if (phrase.length >= 8 && textNorm.includes(phrase)) score += 3;
    return { ...chunk, score: round2(score), matchedTerms: matched, queryTermCount: queryTerms.length };
  }).filter((chunk) => chunk.score > 0);
  return scored.sort((a, b) => b.score - a.score).slice(0, 5);
}

function extractAnswerSentences(chunk, question) {
  const terms = new Set(tokenizeVietnamese(question));
  const sentences = String(chunk.text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ranked = sentences.map((sentence) => {
    const norm = normalizeVietnameseText(sentence);
    let score = 0;
    terms.forEach((term) => { if (norm.includes(term)) score += 1; });
    return { sentence, score };
  }).sort((a, b) => b.score - a.score);
  const picked = ranked.filter((x) => x.score > 0).slice(0, 2).map((x) => x.sentence);
  return picked.length ? picked.join(' ') : String(chunk.text || '').slice(0, 500);
}

async function askKnowledgeBase({ kbId, question, topic = '' } = {}) {
  return guard(async () => {
    const q = String(question || '').trim();
    if (q.length < 3 || q.length > 1000) {
      throw new EduMaxError('edumax/question-length', 'Câu hỏi cần từ 3 đến 1000 ký tự.');
    }
    const kb = await loadKnowledgeBase(String(kbId || ''));
    const docs = (await loadKnowledgeDocs(kb.id)).filter((d) => d.status === 'approved' && d.noExamAnswers === true);
    const chunks = docs.flatMap((d) => (d.chunks || []).map((chunk) => ({
      ...chunk,
      docId: d.id,
      docTitle: d.title,
      docTopic: d.topic || '',
      topic: d.topic || '',
      sourceName: d.sourceName || '',
    })));
    const hits = searchKnowledgeChunks(chunks, q, { topic });
    const top = hits[0];
    const requiredMatches = Math.min(2, Math.max(1, tokenizeVietnamese(q).length));
    if (!top || top.matchedTerms < requiredMatches || top.score < 2.2) {
      return {
        found: false,
        answer: 'Tài liệu trong kho chưa có đủ căn cứ để trả lời chắc chắn. Bạn có thể gửi câu hỏi này cho giáo viên phụ trách.',
        sources: hits.slice(0, 3).map((hit) => ({ docId: hit.docId, title: hit.docTitle, excerpt: String(hit.text || '').slice(0, 240), score: hit.score })),
        kb,
      };
    }
    const answerText = extractAnswerSentences(top, q);
    const sources = [];
    hits.forEach((hit) => {
      if (!sources.some((s) => s.docId === hit.docId)) {
        sources.push({ docId: hit.docId, title: hit.docTitle, excerpt: String(hit.text || '').slice(0, 240), score: hit.score });
      }
    });
    return {
      found: true,
      answer: `Theo tài liệu “${top.docTitle}”: ${answerText}`,
      sources: sources.slice(0, 3),
      kb,
    };
  });
}

async function assertChatParticipant(thread, { write = false } = {}) {
  const profile = requireApprovedUser();
  if (isAdminEmail(currentUser)) return profile;
  if (profile.role === 'unit' && profile.unitId === thread.unitId) return profile;
  if (profile.role === 'student' && thread.studentId === profile.id) return profile;
  if (profile.role === 'teacher' && thread.teacherId === profile.id) return profile;
  if (profile.role === 'teacher') {
    const classData = await getClassOrThrow(thread.classId).catch(() => null);
    if (classData && (classData.teacherIds || []).includes(profile.id)) return profile;
  }
  throw new EduMaxError('edumax/chat-scope', write ? 'Bạn không có quyền gửi tin trong cuộc trò chuyện này.' : 'Bạn không có quyền xem cuộc trò chuyện này.');
}

async function createChatThread({ classId, subjectId, kbId = '', topic = '', question, sourceDocIds = [] } = {}) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const text = String(question || '').trim();
    if (!text || text.length > MAX_CHAT_TEXT_CHARS) {
      throw new EduMaxError('edumax/chat-length', `Nội dung hỏi cần từ 1 đến ${MAX_CHAT_TEXT_CHARS} ký tự.`);
    }
    const classData = await getClassOrThrow(String(classId || ''));
    assertKnowledgeClassAccess(classData);
    const teacherId = (classData.teacherIds || [])[0] || '';
    if (!teacherId) throw new EduMaxError('edumax/chat-no-teacher', 'Lớp này chưa có giáo viên phụ trách để nhận câu hỏi.');
    const threadId = randomId('thread');
    const messageId = `${threadId}_m1`;
    const now = serverTimestamp();
    const thread = {
      studentId: profile.id,
      studentName: profile.name || 'Học sinh',
      teacherId,
      classId: classData.id,
      subjectId: String(subjectId || ''),
      programId: classData.programId || '',
      unitId: classData.unitId,
      kbId: String(kbId || ''),
      topic: String(topic || '').slice(0, 160),
      status: 'open',
      messageCount: 1,
      lastMessageAt: now,
      lastSenderId: profile.id,
      questionPreview: text.slice(0, 240),
      createdAt: now,
      updatedAt: now,
    };
    const message = {
      threadId,
      studentId: profile.id,
      teacherId,
      classId: classData.id,
      subjectId: thread.subjectId,
      unitId: classData.unitId,
      senderId: profile.id,
      senderRole: 'student',
      kind: 'student',
      text,
      image: '',
      sourceDocIds: Array.isArray(sourceDocIds) ? sourceDocIds.slice(0, 10) : [],
      reactions: {},
      recalled: false,
      replyTo: null,
      createdAt: now,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'chatThreads', threadId), thread);
    batch.set(doc(db, 'chatMessages', messageId), message);
    await batch.commit();
    return { id: threadId, ...thread, lastMessageAt: Date.now(), createdAt: Date.now(), updatedAt: Date.now() };
  });
}

async function loadChatThreads({ classId = '' } = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    let rows = [];
    if (profile.role === 'student') {
      rows = await queryData(query(collection(db, 'chatThreads'), where('studentId', '==', profile.id)));
    } else if (profile.role === 'teacher') {
      const classes = await loadMyClasses().catch(() => []);
      const groups = await Promise.all([
        queryData(query(collection(db, 'chatThreads'), where('teacherId', '==', profile.id))).catch(() => []),
        ...classes.map((c) => queryData(query(collection(db, 'chatThreads'), where('classId', '==', c.id))).catch(() => [])),
      ]);
      rows = [...new Map(groups.flat().map((t) => [t.id, t])).values()];
    } else if (profile.role === 'unit') {
      rows = await queryData(query(collection(db, 'chatThreads'), where('unitId', '==', profile.unitId)));
    } else if (isAdminEmail(currentUser)) {
      rows = classId ? await queryData(query(collection(db, 'chatThreads'), where('classId', '==', classId))) : await queryData(collection(db, 'chatThreads'));
    }
    return sortBy(rows.filter((t) => !classId || t.classId === classId), 'lastMessageAt', true);
  });
}

async function loadChatThread(threadId) {
  return guard(async () => {
    const thread = await getData(doc(db, 'chatThreads', threadId));
    if (!thread) throw new EduMaxError('edumax/chat-not-found', 'Không tìm thấy cuộc trò chuyện.');
    await assertChatParticipant(thread);
    return thread;
  });
}

async function loadChatMessages(threadId) {
  return guard(async () => {
    await loadChatThread(threadId);
    const rows = await queryData(query(collection(db, 'chatMessages'), where('threadId', '==', threadId)));
    return sortBy(rows, 'createdAt');
  });
}

const lastChatSendAt = new Map();
async function sendChatMessage(threadId, text, opts = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const clean = String(text || '').trim();
    const image = String((opts && opts.image) || '');
    if (image && !/^data:image\/(jpeg|png|webp|gif);base64,/.test(image)) throw new EduMaxError('edumax/chat-image', 'Ảnh không đúng định dạng.');
    if (image.length > 350000) throw new EduMaxError('edumax/chat-image', 'Ảnh quá lớn, hãy chọn ảnh nhỏ hơn.');
    if ((!clean && !image) || clean.length > MAX_CHAT_TEXT_CHARS) {
      throw new EduMaxError('edumax/chat-length', `Tin nhắn cần từ 1 đến ${MAX_CHAT_TEXT_CHARS} ký tự.`);
    }
    const last = lastChatSendAt.get(threadId) || 0;
    if (Date.now() - last < CHAT_SEND_COOLDOWN_MS) {
      throw new EduMaxError('edumax/chat-cooldown', 'Bạn gửi quá nhanh. Hãy chờ vài giây rồi gửi tiếp.');
    }
    const thread = await loadChatThread(threadId);
    await assertChatParticipant(thread, { write: true });
    const messageId = randomId('msg');
    const now = serverTimestamp();
    const message = {
      threadId,
      studentId: thread.studentId,
      teacherId: thread.teacherId,
      classId: thread.classId,
      subjectId: thread.subjectId,
      unitId: thread.unitId,
      senderId: profile.id,
      senderRole: profile.role,
      kind: profile.role === 'student' ? 'student' : 'teacher',
      text: clean,
      image,
      sourceDocIds: [],
      reactions: {},
      recalled: false,
      replyTo: opts.replyTo && typeof opts.replyTo === 'object'
        ? { senderName: String(opts.replyTo.senderName || '').slice(0, 120), text: String(opts.replyTo.text || '').slice(0, 500) }
        : null,
      createdAt: now,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'chatMessages', messageId), message);
    batch.update(doc(db, 'chatThreads', threadId), {
      status: profile.role === 'student' ? 'open' : 'answered',
      messageCount: (Number(thread.messageCount) || 0) + 1,
      lastMessageAt: now,
      lastSenderId: profile.id,
      questionPreview: profile.role === 'student' ? clean.slice(0, 240) : thread.questionPreview,
      updatedAt: now,
    });
    await batch.commit();
    lastChatSendAt.set(threadId, Date.now());
    return { id: messageId, ...message, createdAt: Date.now() };
  });
}

// Tha/bo cam xuc cua chinh minh tren mot tin nhan (toi da 20 cam xuc/tin).
async function toggleChatReaction(threadId, messageId, emoji) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const allowed = ['👍', '❤️', '😆', '😮', '😢', '😡'];
    if (!allowed.includes(emoji)) throw new EduMaxError('edumax/chat-reaction', 'Cảm xúc không hợp lệ.');
    await loadChatThread(threadId);
    const ref = doc(db, 'chatMessages', String(messageId || ''));
    const msg = await getData(ref);
    if (!msg || msg.threadId !== threadId) throw new EduMaxError('edumax/chat-not-found', 'Không tìm thấy tin nhắn.');
    if (msg.recalled) throw new EduMaxError('edumax/chat-recalled', 'Tin nhắn đã được thu hồi.');
    const reactions = { ...(msg.reactions || {}) };
    if (reactions[profile.id] === emoji) delete reactions[profile.id];
    else reactions[profile.id] = emoji;
    if (Object.keys(reactions).length > 20) throw new EduMaxError('edumax/chat-reaction', 'Tin nhắn đã có quá nhiều cảm xúc.');
    await updateDoc(ref, { reactions });
    return reactions;
  });
}

// Thu hoi tin cua chinh minh trong 24 gio sau khi gui.
async function recallChatMessage(threadId, messageId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    await loadChatThread(threadId);
    const ref = doc(db, 'chatMessages', String(messageId || ''));
    const msg = await getData(ref);
    if (!msg || msg.threadId !== threadId) throw new EduMaxError('edumax/chat-not-found', 'Không tìm thấy tin nhắn.');
    if (msg.senderId !== profile.id) throw new EduMaxError('edumax/chat-recall', 'Chỉ thu hồi được tin nhắn của chính mình.');
    if (msg.recalled) return msg;
    const createdMs = msg.createdAt && msg.createdAt.toDate ? msg.createdAt.toDate().getTime()
      : (typeof msg.createdAt === 'number' ? msg.createdAt : Date.parse(msg.createdAt) || 0);
    if (Date.now() - createdMs > 24 * 60 * 60 * 1000) throw new EduMaxError('edumax/chat-recall', 'Chỉ thu hồi được trong 24 giờ sau khi gửi.');
    await updateDoc(ref, { text: 'Tin nhắn đã được thu hồi', recalled: true });
    return { ...msg, text: 'Tin nhắn đã được thu hồi', recalled: true };
  });
}

async function setChatThreadStatus(threadId, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['open', 'answered', 'closed'].includes(status)) {
      throw new EduMaxError('edumax/chat-status', 'Trạng thái cuộc trò chuyện không hợp lệ.');
    }
    const thread = await loadChatThread(threadId);
    await assertChatParticipant(thread, { write: true });
    if (profile.role === 'student' && status !== 'open') {
      throw new EduMaxError('edumax/chat-status', 'Học sinh chỉ có thể mở lại cuộc trò chuyện của mình.');
    }
    await updateDoc(doc(db, 'chatThreads', threadId), { status, updatedAt: serverTimestamp() });
    return { id: threadId, status };
  });
}

// ============================================================================
// 13. LỊCH HỌC, LỊCH THI, THỜI KHÓA BIỂU VÀ LỊCH CÔNG TÁC
// Thời khóa biểu lưu một document cho mỗi lớp. Sự kiện một lần lưu ở
// scheduleEvents; lịch thi tự lấy từ catalog/examsIndex. Nhắc lịch được suy
// ra ở client khi mở trang, không ghi thông báo cho từng học sinh.
// ============================================================================

// __SCHEDULE_PURE_START__
function scheduleWeekdayVN(ms) {
  const day = new Date(ms + 7 * 3600000).getUTCDay();
  return day === 0 ? 7 : day;
}

function vnDayStartMs(ms) {
  return Math.floor((ms + 7 * 3600000) / 86400000) * 86400000 - 7 * 3600000;
}

function parseScheduleTimeMs(value) {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value && typeof value.seconds === 'number') {
    return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1000000);
  }
  return null;
}

function parseTimeHHMM(value, label) {
  const text = String(value || '').trim();
  const match = text.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) throw new EduMaxError('edumax/schedule-time', `${label} phải có dạng HH:MM.`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function cleanScheduleText(value, max, label, required = false) {
  const text = String(value || '').trim();
  if (required && !text) throw new EduMaxError('edumax/schedule-invalid', `Hãy nhập ${label}.`);
  if (text.length > max) throw new EduMaxError('edumax/schedule-invalid', `${label} tối đa ${max} ký tự.`);
  return text;
}

function cleanScheduleId(value, max, label, required = false) {
  const text = cleanScheduleText(value, max, label, required);
  if (text && !/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new EduMaxError('edumax/schedule-invalid', `${label} chỉ gồm chữ, số, dấu gạch dưới và gạch ngang.`);
  }
  return text;
}

function validateTimetableEntries(entries) {
  if (!Array.isArray(entries)) throw new EduMaxError('edumax/timetable-invalid', 'Thời khóa biểu chưa hợp lệ.');
  if (entries.length > MAX_TIMETABLE_ENTRIES) {
    throw new EduMaxError('edumax/timetable-too-many', `Thời khóa biểu tối đa ${MAX_TIMETABLE_ENTRIES} tiết.`);
  }
  const seenIds = new Set();
  const normalized = entries.map((entry, index) => {
    const label = `Tiết ${index + 1}`;
    const id = cleanScheduleId(entry && entry.id ? entry.id : `e${index + 1}`, 64, `${label}: mã tiết`, true);
    if (seenIds.has(id)) throw new EduMaxError('edumax/timetable-duplicate', `${label}: mã tiết bị trùng.`);
    seenIds.add(id);
    const weekday = Number(entry && entry.weekday);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      throw new EduMaxError('edumax/timetable-weekday', `${label}: thứ trong tuần phải từ 1 đến 7.`);
    }
    const periodRaw = entry && entry.period != null && entry.period !== '' ? Number(entry.period) : 0;
    if (!Number.isInteger(periodRaw) || periodRaw < 0 || periodRaw > 20) {
      throw new EduMaxError('edumax/timetable-period', `${label}: tiết học phải từ 0 đến 20.`);
    }
    const startTime = cleanScheduleText(entry && entry.startTime, 5, `${label}: giờ bắt đầu`);
    const endTime = cleanScheduleText(entry && entry.endTime, 5, `${label}: giờ kết thúc`);
    let startMin = null;
    let endMin = null;
    if (startTime || endTime) {
      startMin = parseTimeHHMM(startTime, `${label}: giờ bắt đầu`);
      endMin = parseTimeHHMM(endTime, `${label}: giờ kết thúc`);
      if (endMin <= startMin) throw new EduMaxError('edumax/timetable-time', `${label}: giờ kết thúc phải sau giờ bắt đầu.`);
    } else if (!periodRaw) {
      throw new EduMaxError('edumax/timetable-time', `${label}: hãy nhập giờ học hoặc số tiết.`);
    }
    return {
      id,
      weekday,
      startTime,
      endTime,
      period: periodRaw,
      subjectId: cleanScheduleId(entry && entry.subjectId, 64, `${label}: mã môn`),
      subjectName: cleanScheduleText(entry && entry.subjectName, 120, `${label}: tên môn`, true),
      teacherId: cleanScheduleId(entry && entry.teacherId, 128, `${label}: mã giáo viên`),
      teacherName: cleanScheduleText(entry && entry.teacherName, 120, `${label}: tên giáo viên`),
      room: cleanScheduleText(entry && entry.room, 80, `${label}: phòng học`),
      note: cleanScheduleText(entry && entry.note, 300, `${label}: ghi chú`),
      _startMin: startMin == null ? periodRaw * 60 : startMin,
      _endMin: endMin == null ? periodRaw * 60 + 45 : endMin,
    };
  });
  normalized.sort((a, b) => a.weekday - b.weekday || a._startMin - b._startMin || a.period - b.period);
  for (let i = 1; i < normalized.length; i += 1) {
    const prev = normalized[i - 1];
    const cur = normalized[i];
    if (prev.weekday === cur.weekday && cur._startMin < prev._endMin) {
      throw new EduMaxError('edumax/timetable-overlap', 'Thời khóa biểu có hai tiết trùng giờ trong cùng một thứ.');
    }
  }
  return normalized.map(({ _startMin, _endMin, ...entry }) => entry);
}

function expandTimetableOccurrences(timetable, fromMs, toMs) {
  const out = [];
  if (!timetable || !Array.isArray(timetable.entries)) return out;
  const startDay = vnDayStartMs(fromMs);
  const endDay = vnDayStartMs(toMs);
  for (let day = startDay; day <= endDay; day += 86400000) {
    const weekday = scheduleWeekdayVN(day);
    timetable.entries.forEach((entry) => {
      if (entry.weekday !== weekday) return;
      const startMin = entry.startTime ? parseTimeHHMM(entry.startTime, 'Giờ bắt đầu') : (entry.period || 0) * 60;
      const endMin = entry.endTime ? parseTimeHHMM(entry.endTime, 'Giờ kết thúc') : startMin + 45;
      const startAt = day + startMin * 60000;
      const endAt = day + endMin * 60000;
      if (endAt < fromMs || startAt > toMs) return;
      out.push({
        id: `tt_${timetable.classId}_${entry.id}_${day}`,
        source: 'timetable',
        type: 'class',
        title: entry.subjectName,
        classId: timetable.classId,
        className: timetable.className || '',
        unitId: timetable.unitId || '',
        programId: timetable.programId || '',
        subjectId: entry.subjectId || '',
        subjectName: entry.subjectName || '',
        teacherId: entry.teacherId || '',
        teacherName: entry.teacherName || '',
        room: entry.room || '',
        note: entry.note || '',
        startAt,
        endAt,
        weekday,
        period: entry.period || 0,
      });
    });
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}

function examIndexToScheduleEvents(examsIndex, classes = []) {
  const programIds = new Set((classes || []).map((c) => c.programId).filter(Boolean));
  const assigned = new Map();
  (classes || []).forEach((c) => {
    (c.assignments || []).forEach((a) => assigned.set(a.examId, c));
  });
  return (examsIndex || [])
    .filter((item) => item && item.status === 'published' && item.openAt)
    .filter((item) => !classes.length || assigned.has(item.examId) || programIds.has(item.programId))
    .map((item) => {
      const cls = assigned.get(item.examId) || null;
      return {
        id: `exam_${item.examId}`,
        source: 'examIndex',
        type: 'exam',
        title: item.title || 'Lịch thi',
        classId: cls ? cls.id : '',
        className: cls ? cls.name : '',
        unitId: cls ? cls.unitId : '',
        programId: item.programId || '',
        subjectId: item.subjectId || '',
        subjectName: '',
        teacherId: '',
        teacherName: '',
        room: '',
        note: item.code ? `Mã đề: ${item.code}` : '',
        examId: item.examId,
        startAt: parseScheduleTimeMs(item.openAt),
        endAt: parseScheduleTimeMs(item.closeAt) || parseScheduleTimeMs(item.openAt),
      };
    })
    .filter((item) => item.startAt)
    .sort((a, b) => a.startAt - b.startAt);
}

function buildScheduleReminders(occurrences, nowMs = Date.now()) {
  const todayStart = vnDayStartMs(nowMs);
  const todayEnd = todayStart + 86400000 - 1;
  const next24End = nowMs + 24 * 3600000;
  const next7End = nowMs + SCHEDULE_REMINDER_DAYS * 86400000;
  const items = (occurrences || [])
    .filter((item) => item && item.endAt >= nowMs && item.startAt <= next7End)
    .map((item) => {
      let level = '7d';
      if (item.startAt <= todayEnd && item.endAt >= todayStart) level = 'today';
      else if (item.startAt <= next24End) level = '24h';
      return { ...item, reminderLevel: level, startsInMs: item.startAt - nowMs };
    })
    .sort((a, b) => a.startAt - b.startAt);
  return {
    today: items.filter((item) => item.reminderLevel === 'today'),
    next24h: items.filter((item) => item.reminderLevel !== '7d'),
    next7d: items,
  };
}
// __SCHEDULE_PURE_END__

const SCHEDULE_CLASS_TYPES = ['exam', 'class', 'other'];
const SCHEDULE_WORK_TYPES = ['work', 'meeting', 'duty', 'supervision'];
const SCHEDULE_EVENT_TYPES = [...SCHEDULE_CLASS_TYPES, ...SCHEDULE_WORK_TYPES];

function isScheduleWorkType(type) {
  return SCHEDULE_WORK_TYPES.includes(type);
}

async function loadScheduleParentLinks() {
  const profile = requireApprovedUser();
  if (profile.role !== 'parent') return null;
  return getData(doc(db, 'links', profile.id));
}

async function assertScheduleClassAccess(classData, { write = false } = {}) {
  const profile = requireApprovedUser();
  if (isAdminEmail(currentUser)) return profile;
  if (profile.role === 'unit' && profile.unitId === classData.unitId) return profile;
  if (profile.role === 'teacher' && (classData.teacherIds || []).includes(profile.id)) return profile;
  if (!write && profile.role === 'student' && (classData.studentIds || []).includes(profile.id)) return profile;
  throw new EduMaxError('edumax/schedule-scope', write ? 'Bạn không có quyền sửa lịch của lớp này.' : 'Bạn không thuộc phạm vi lịch của lớp này.');
}

async function loadScheduleClassAccess(classId, { write = false } = {}) {
  const profile = requireApprovedUser();
  const cid = cleanScheduleId(classId, 64, 'Mã lớp', true);
  if (profile.role === 'parent') {
    if (write) throw new EduMaxError('edumax/schedule-scope', 'Phụ huynh chỉ xem lịch của lớp con đã liên kết.');
    const links = await loadScheduleParentLinks();
    if (!links || !(links.classIds || []).includes(cid)) {
      throw new EduMaxError('edumax/schedule-scope', 'Bạn chỉ xem được lịch của lớp con đã liên kết.');
    }
    return { profile, classData: null, links, classId: cid };
  }
  const classData = await getClassOrThrow(cid);
  await assertScheduleClassAccess(classData, { write });
  return { profile, classData, links: null, classId: cid };
}

function normalizeTimetableDoc(data, fallback = {}) {
  const entries = data && Array.isArray(data.entries) ? data.entries : [];
  return {
    id: fallback.classId || (data && data.classId) || '',
    classId: (data && data.classId) || fallback.classId || '',
    className: (data && data.className) || fallback.className || '',
    unitId: (data && data.unitId) || fallback.unitId || '',
    programId: (data && data.programId) || fallback.programId || '',
    entries,
    updatedAt: data ? data.updatedAt : null,
    updatedBy: data ? data.updatedBy : '',
  };
}

async function loadTimetable(classId) {
  return guard(async () => {
    const access = await loadScheduleClassAccess(classId);
    const data = await getData(doc(db, 'timetables', access.classId));
    return normalizeTimetableDoc(data, {
      classId: access.classId,
      className: access.classData ? access.classData.name : '',
      unitId: access.classData ? access.classData.unitId : (access.links ? access.links.unitId : ''),
      programId: access.classData ? access.classData.programId || '' : '',
    });
  });
}

async function saveTimetable(classId, entries) {
  return guard(async () => {
    const access = await loadScheduleClassAccess(classId, { write: true });
    const classData = access.classData;
    const cleanEntries = validateTimetableEntries(entries || []);
    const data = {
      classId: classData.id,
      className: classData.name,
      unitId: classData.unitId,
      programId: classData.programId || '',
      entries: cleanEntries,
      updatedAt: serverTimestamp(),
      updatedBy: access.profile.id,
    };
    await setDoc(doc(db, 'timetables', classData.id), data);
    return normalizeTimetableDoc({ ...data, updatedAt: Date.now() }, { classId: classData.id });
  });
}

function normalizeScheduleEventDoc(data) {
  if (!data) return null;
  return {
    ...data,
    audience: data.audience || 'class',
    startAt: parseScheduleTimeMs(data.startAt),
    endAt: parseScheduleTimeMs(data.endAt),
  };
}

function canReadScheduleEventClient(event, profile, classData = null) {
  if (!event || !profile) return false;
  if (isAdminEmail(currentUser)) return true;
  if (profile.role === 'unit') return profile.unitId === event.unitId;
  if (profile.role === 'parent') return event.audience === 'class' && SCHEDULE_CLASS_TYPES.includes(event.type);
  if (profile.role === 'student') return event.audience === 'class' && SCHEDULE_CLASS_TYPES.includes(event.type);
  if (profile.role === 'teacher') {
    if (event.teacherId && event.teacherId === profile.id) return true;
    if (event.audience === 'class' && classData && (classData.teacherIds || []).includes(profile.id)) return true;
    if (event.type === 'meeting' && event.unitId === profile.unitId) return true;
    return false;
  }
  return false;
}

async function loadScheduleEventsForClass(classId) {
  return guard(async () => {
    const access = await loadScheduleClassAccess(classId);
    const rows = await queryData(query(collection(db, 'scheduleEvents'), where('classId', '==', access.classId)));
    return rows
      .map(normalizeScheduleEventDoc)
      .filter((event) => canReadScheduleEventClient(event, access.profile, access.classData))
      .sort((a, b) => (a.startAt || 0) - (b.startAt || 0))
      .slice(-MAX_SCHEDULE_EVENTS_PER_CLASS_VIEW);
  });
}

async function loadScheduleEvent(eventId) {
  return guard(async () => {
    const data = await getData(doc(db, 'scheduleEvents', cleanScheduleId(eventId, 80, 'Mã sự kiện', true)));
    if (!data) throw new EduMaxError('edumax/schedule-not-found', 'Không tìm thấy sự kiện lịch.');
    return normalizeScheduleEventDoc(data);
  });
}

function validateScheduleEventInput(input, { classData = null, profile, existing = null } = {}) {
  const type = cleanScheduleText(input && input.type, 24, 'Loại sự kiện', true);
  if (!SCHEDULE_EVENT_TYPES.includes(type)) throw new EduMaxError('edumax/schedule-type', 'Loại sự kiện lịch chưa hợp lệ.');
  const work = isScheduleWorkType(type);
  const audienceRaw = cleanScheduleText(input && input.audience, 24, 'Phạm vi hiển thị');
  const audience = work ? (audienceRaw || (type === 'meeting' ? 'staff' : 'teacher')) : 'class';
  if (!['class', 'staff', 'teacher', 'unit'].includes(audience)) {
    throw new EduMaxError('edumax/schedule-audience', 'Phạm vi hiển thị của sự kiện chưa hợp lệ.');
  }
  if (work && audience === 'class') throw new EduMaxError('edumax/schedule-audience', 'Lịch công tác nội bộ không hiển thị cho học sinh/phụ huynh.');
  if (!work && audience !== 'class') throw new EduMaxError('edumax/schedule-audience', 'Sự kiện lớp/lịch thi phải thuộc phạm vi lớp.');
  const startAt = parseScheduleTimeMs(input && input.startAt);
  const endAt = parseScheduleTimeMs(input && input.endAt);
  if (!startAt || !endAt || endAt <= startAt) throw new EduMaxError('edumax/schedule-time', 'Thời gian sự kiện chưa hợp lệ.');
  if (endAt - startAt > 7 * 86400000) throw new EduMaxError('edumax/schedule-time', 'Một sự kiện lịch tối đa 7 ngày.');
  const classId = classData ? classData.id : cleanScheduleId(input && input.classId, 64, 'Mã lớp');
  if (!work && !classId) throw new EduMaxError('edumax/schedule-class', 'Sự kiện lớp/lịch thi cần gắn với một lớp.');
  const unitId = classData ? classData.unitId : cleanScheduleId(input && input.unitId ? input.unitId : profile.unitId, 64, 'Mã đơn vị', true);
  const programId = cleanScheduleId(input && input.programId ? input.programId : (classData ? classData.programId || '' : ''), 64, 'Mã chương trình');
  if (classData && classData.programId && programId && programId !== classData.programId) {
    throw new EduMaxError('edumax/schedule-program', 'Chương trình của sự kiện không khớp chương trình của lớp.');
  }
  let teacherId = cleanScheduleId(input && input.teacherId, 128, 'Mã giáo viên');
  let teacherName = cleanScheduleText(input && input.teacherName, 120, 'Tên giáo viên');
  if (!teacherId && profile.role === 'teacher' && !work) {
    teacherId = profile.id;
    teacherName = teacherName || profile.name || '';
  }
  if (work && type !== 'meeting' && !teacherId) {
    throw new EduMaxError('edumax/schedule-teacher', 'Lịch công tác cần gắn giáo viên phụ trách.');
  }
  const examId = cleanScheduleId(input && input.examId, 80, 'Mã đề thi');
  if (examId && type !== 'exam') throw new EduMaxError('edumax/schedule-exam', 'Chỉ sự kiện lịch thi mới gắn mã đề.');
  return {
    title: cleanScheduleText(input && input.title, 200, 'Tiêu đề sự kiện', true),
    type,
    audience,
    classId,
    unitId,
    programId,
    subjectId: cleanScheduleId(input && input.subjectId, 64, 'Mã môn'),
    subjectName: cleanScheduleText(input && input.subjectName, 120, 'Tên môn'),
    teacherId,
    teacherName,
    room: cleanScheduleText(input && input.room, 80, 'Phòng/địa điểm'),
    startAt: Timestamp.fromMillis(startAt),
    endAt: Timestamp.fromMillis(endAt),
    examId,
    note: cleanScheduleText(input && input.note, 1000, 'Ghi chú'),
    createdBy: existing ? existing.createdBy : profile.id,
    createdAt: existing ? Timestamp.fromMillis(parseScheduleTimeMs(existing.createdAt) || Date.now()) : serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.id,
  };
}

async function assertScheduleEventWriteAccess(eventData, profile, classData = null) {
  if (isAdminEmail(currentUser)) return;
  if (profile.role === 'unit' && profile.unitId === eventData.unitId) return;
  if (profile.role === 'teacher' && !isScheduleWorkType(eventData.type) && classData && (classData.teacherIds || []).includes(profile.id)) return;
  throw new EduMaxError('edumax/schedule-scope', isScheduleWorkType(eventData.type)
    ? 'Chỉ quản trị hoặc đơn vị mới quản lý lịch công tác.'
    : 'Bạn không có quyền sửa sự kiện lịch này.');
}

async function saveScheduleEvent(input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const eventId = cleanScheduleId(input.id || randomId('evt'), 80, 'Mã sự kiện', true);
    const existing = input.id ? await loadScheduleEvent(eventId).catch(() => null) : null;
    const classId = cleanScheduleId(input.classId || (existing ? existing.classId : ''), 64, 'Mã lớp');
    let classData = null;
    if (classId) {
      const access = await loadScheduleClassAccess(classId, { write: true });
      classData = access.classData;
    }
    const data = validateScheduleEventInput({ ...input, classId }, { classData, profile, existing });
    await assertScheduleEventWriteAccess(data, profile, classData);
    if (existing && (existing.classId !== data.classId || existing.unitId !== data.unitId)) {
      throw new EduMaxError('edumax/schedule-scope', 'Không chuyển sự kiện lịch sang lớp hoặc đơn vị khác.');
    }
    await setDoc(doc(db, 'scheduleEvents', eventId), data);
    return normalizeScheduleEventDoc({ id: eventId, ...data, startAt: parseScheduleTimeMs(data.startAt), endAt: parseScheduleTimeMs(data.endAt), createdAt: Date.now(), updatedAt: Date.now() });
  });
}

async function deleteScheduleEvent(eventId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const existing = await loadScheduleEvent(eventId);
    let classData = null;
    if (existing.classId) classData = await getClassOrThrow(existing.classId).catch(() => null);
    await assertScheduleEventWriteAccess(existing, profile, classData);
    await deleteDoc(doc(db, 'scheduleEvents', existing.id));
    return { id: existing.id };
  });
}

async function loadWorkScheduleForMe({ unitId = '' } = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['admin', 'unit', 'teacher'].includes(profile.role) && !isAdminEmail(currentUser)) return [];
    let rows = [];
    if (isAdminEmail(currentUser)) {
      rows = unitId
        ? await queryData(query(collection(db, 'scheduleEvents'), where('unitId', '==', unitId)))
        : await queryData(collection(db, 'scheduleEvents'));
    } else if (profile.role === 'unit') {
      rows = await queryData(query(collection(db, 'scheduleEvents'), where('unitId', '==', profile.unitId)));
    } else if (profile.role === 'teacher') {
      const own = await queryData(query(collection(db, 'scheduleEvents'), where('teacherId', '==', profile.id)));
      const unitRows = profile.unitId
        ? await queryData(query(collection(db, 'scheduleEvents'), where('unitId', '==', profile.unitId))).catch(() => [])
        : [];
      const byId = new Map();
      [...own, ...unitRows].forEach((row) => byId.set(row.id, row));
      rows = [...byId.values()];
    }
    return rows
      .map(normalizeScheduleEventDoc)
      .filter((event) => isScheduleWorkType(event.type) && canReadScheduleEventClient(event, profile, null))
      .sort((a, b) => (a.startAt || 0) - (b.startAt || 0))
      .slice(-MAX_SCHEDULE_EVENTS_PER_CLASS_VIEW);
  });
}

async function loadScheduleClassesForMe() {
  const profile = requireApprovedUser();
  if (profile.role === 'parent') {
    const links = await loadScheduleParentLinks();
    return (links && links.classIds ? links.classIds : []).map((id) => ({ id, name: '', unitId: links.unitId || '', programId: '', assignments: [] }));
  }
  if (isAdminEmail(currentUser)) return loadAllClasses();
  if (profile.role === 'unit') return loadUnitClasses(profile.unitId);
  return loadMyClasses();
}

async function loadMySchedule({ nowMs = Date.now() } = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const classes = await loadScheduleClassesForMe();
    const catalog = await loadCatalog().catch(() => ({ examsIndex: [] }));
    const timetables = [];
    const events = [];
    for (const cls of classes) {
      const timetable = await loadTimetable(cls.id).catch(() => null);
      if (timetable) {
        if (!timetable.className && cls.name) timetable.className = cls.name;
        timetables.push(timetable);
      }
      const classEvents = await loadScheduleEventsForClass(cls.id).catch(() => []);
      events.push(...classEvents);
    }
    const workEvents = await loadWorkScheduleForMe({ unitId: classes[0] ? classes[0].unitId : '' }).catch(() => []);
    const examEvents = examIndexToScheduleEvents(catalog.examsIndex || [], classes);
    const weekStart = vnDayStartMs(nowMs) - (scheduleWeekdayVN(nowMs) - 1) * 86400000;
    const weekEnd = weekStart + 7 * 86400000 - 1;
    const reminderEnd = nowMs + SCHEDULE_REMINDER_DAYS * 86400000;
    const timetableOccurrences = timetables.flatMap((tt) => expandTimetableOccurrences(tt, weekStart, Math.max(weekEnd, reminderEnd)));
    const eventOccurrences = [...events, ...workEvents].map((event) => ({ ...event, source: 'scheduleEvent' }));
    const occurrences = [...timetableOccurrences, ...eventOccurrences, ...examEvents]
      .filter((item) => item.endAt >= weekStart && item.startAt <= Math.max(weekEnd, reminderEnd))
      .sort((a, b) => a.startAt - b.startAt);
    return {
      classes,
      timetables,
      events,
      workEvents,
      examEvents,
      occurrences,
      reminders: buildScheduleReminders(occurrences, nowMs),
      emailReminderReady: false,
      emailReminderNote: 'Email nhắc lịch cần email thật của người dùng cùng Vercel Function/dịch vụ email và lịch chạy nền; bản Spark thuần chỉ nhắc trong ứng dụng.',
    };
  });
}

// ============================================================================
// 14. TÀI LIỆU MIỄN PHÍ DO GIÁO VIÊN CUNG CẤP
// Firestore chỉ lưu siêu dữ liệu và liên kết HTTPS tới file ngoài hệ thống;
// không lưu file nhị phân và không dùng Firebase Storage.
// ============================================================================

const FREE_MATERIAL_FILE_TYPES = ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'zip', 'png', 'jpg', 'jpeg', 'mp3', 'mp4', 'link', 'other'];
const FREE_MATERIAL_MAX_BYTES = 3 * 1024 * 1024;
const FREE_MATERIAL_CHUNK_CHARS = 700000;
const FREE_MATERIAL_STATUSES = ['pending', 'approved', 'hidden'];

// __FREE_MATERIAL_PURE_START__
function validateFreeMaterialFields(input = {}) {
  const storage = input.storage === 'firestore' ? 'firestore' : 'link';
  const fileUrl = storage === 'firestore' ? '' : sanitizeUrl(input.fileUrl);
  if (storage === 'link' && !fileUrl) throw new EduMaxError('edumax/material-url', 'Hãy chọn file để đẩy lên hoặc nhập liên kết tài liệu bắt đầu bằng https://.');
  if (fileUrl.length > 1000) throw new EduMaxError('edumax/material-url', 'Liên kết tài liệu tối đa 1000 ký tự.');
  const fileId = storage === 'firestore' ? cleanScheduleId(input.fileId, 80, 'Mã file tài liệu', true) : '';
  const chunkCount = storage === 'firestore' ? Number(input.chunkCount || 1) : 0;
  if (storage === 'firestore' && (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 12)) throw new EduMaxError('edumax/material-file', 'File tài liệu chưa hợp lệ.');
  const mimeType = storage === 'firestore' ? cleanScheduleText(input.mimeType || 'application/octet-stream', 120, 'Loại nội dung file', true) : '';
  const fileType = cleanScheduleText(input.fileType || 'link', 24, 'Loại file', true).toLowerCase();
  if (!FREE_MATERIAL_FILE_TYPES.includes(fileType)) throw new EduMaxError('edumax/material-type', 'Loại file tài liệu chưa hợp lệ.');
  const status = cleanScheduleText(input.status || 'pending', 24, 'Trạng thái tài liệu', true);
  if (!FREE_MATERIAL_STATUSES.includes(status)) throw new EduMaxError('edumax/material-status', 'Trạng thái tài liệu chưa hợp lệ.');
  return {
    title: cleanScheduleText(input.title, 200, 'Tiêu đề tài liệu', true),
    description: cleanScheduleText(input.description, 1000, 'Mô tả tài liệu'),
    programId: cleanScheduleId(input.programId, 64, 'Mã chương trình', true),
    subjectId: cleanScheduleId(input.subjectId, 64, 'Mã môn', true),
    subjectName: cleanScheduleText(input.subjectName, 120, 'Tên môn', true),
    classId: cleanScheduleId(input.classId, 64, 'Mã lớp'),
    topic: cleanScheduleText(input.topic, 160, 'Chủ đề'),
    fileUrl,
    storage,
    fileId,
    chunkCount,
    mimeType,
    fileName: cleanScheduleText(input.fileName, 200, 'Tên file'),
    fileType,
    fileSizeText: cleanScheduleText(input.fileSizeText, 40, 'Dung lượng file'),
    teacherId: cleanScheduleId(input.teacherId, 128, 'Mã giáo viên', true),
    teacherName: cleanScheduleText(input.teacherName, 120, 'Tên giáo viên', true),
    unitId: cleanScheduleId(input.unitId, 64, 'Mã đơn vị', true),
    status,
  };
}
// __FREE_MATERIAL_PURE_END__

function normalizeFreeMaterialDoc(data) {
  if (!data) return null;
  return { ...data, fileUrl: sanitizeUrl(data.fileUrl) };
}

async function loadFreeMaterial(materialId) {
  return guard(async () => {
    const data = await getData(doc(db, 'freeMaterials', cleanScheduleId(materialId, 80, 'Mã tài liệu', true)));
    if (!data) throw new EduMaxError('edumax/material-not-found', 'Không tìm thấy tài liệu miễn phí.');
    return normalizeFreeMaterialDoc(data);
  });
}

async function loadFreeMaterialsForMe(filters = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const byId = new Map();
    const addRows = (rows) => (rows || []).forEach((row) => byId.set(row.id, normalizeFreeMaterialDoc(row)));
    const approvedSystem = () => queryData(query(
      collection(db, 'freeMaterials'),
      where('classId', '==', ''),
      where('status', '==', 'approved'),
    )).catch(() => []);
    const approvedClass = (classId) => queryData(query(
      collection(db, 'freeMaterials'),
      where('classId', '==', classId),
      where('status', '==', 'approved'),
    )).catch(() => []);
    if (isAdminEmail(currentUser)) {
      addRows(await queryData(collection(db, 'freeMaterials')));
    } else if (profile.role === 'unit') {
      addRows(await queryData(query(collection(db, 'freeMaterials'), where('unitId', '==', profile.unitId))));
    } else if (profile.role === 'teacher') {
      addRows(await queryData(query(collection(db, 'freeMaterials'), where('teacherId', '==', profile.id))));
      addRows(await approvedSystem());
      const classes = await loadMyClasses();
      for (const cls of classes) addRows(await approvedClass(cls.id));
    } else if (profile.role === 'student') {
      addRows(await approvedSystem());
      const classes = await loadMyClasses();
      for (const cls of classes) addRows(await approvedClass(cls.id));
    } else if (profile.role === 'parent') {
      const links = await loadScheduleParentLinks();
      for (const classId of (links && links.classIds ? links.classIds : [])) addRows(await approvedClass(classId));
    }
    const q = normalizeVietnameseText(filters.query || '');
    return [...byId.values()]
      .filter((item) => !filters.programId || item.programId === filters.programId)
      .filter((item) => !filters.subjectId || item.subjectId === filters.subjectId)
      .filter((item) => !filters.classId || item.classId === filters.classId)
      .filter((item) => !filters.teacherId || item.teacherId === filters.teacherId)
      .filter((item) => !filters.topic || normalizeVietnameseText(item.topic).includes(normalizeVietnameseText(filters.topic)))
      .filter((item) => !q || normalizeVietnameseText(`${item.title} ${item.description} ${item.subjectName} ${item.topic} ${item.teacherName}`).includes(q))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 300);
  });
}

async function saveFreeMaterial(input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['admin', 'unit', 'teacher'].includes(profile.role) && !isAdminEmail(currentUser)) {
      throw new EduMaxError('edumax/material-scope', 'Chỉ giáo viên, đơn vị hoặc quản trị mới cung cấp tài liệu miễn phí.');
    }
    const materialId = cleanScheduleId(input.id || randomId('mat'), 80, 'Mã tài liệu', true);
    const existing = input.id ? await loadFreeMaterial(materialId).catch(() => null) : null;
    const classId = cleanScheduleId(input.classId || (existing ? existing.classId : ''), 64, 'Mã lớp');
    let classData = null;
    if (classId) {
      const access = await loadScheduleClassAccess(classId, { write: true });
      classData = access.classData;
    }
    const teacherId = profile.role === 'teacher' ? profile.id : cleanScheduleId(input.teacherId || (existing ? existing.teacherId : profile.id), 128, 'Mã giáo viên', true);
    const teacherName = profile.role === 'teacher' ? (profile.name || '') : cleanScheduleText(input.teacherName || (existing ? existing.teacherName : profile.name || ''), 120, 'Tên giáo viên', true);
    const unitId = classData ? classData.unitId : cleanScheduleId(input.unitId || (existing ? existing.unitId : profile.unitId), 64, 'Mã đơn vị', true);
    if (!isAdminEmail(currentUser) && profile.role === 'unit' && unitId !== profile.unitId) {
      throw new EduMaxError('edumax/material-scope', 'Đơn vị chỉ quản lý tài liệu trong đơn vị của mình.');
    }
    if (!isAdminEmail(currentUser) && profile.role === 'teacher' && unitId !== profile.unitId) {
      throw new EduMaxError('edumax/material-scope', 'Giáo viên chỉ cung cấp tài liệu trong đơn vị của mình.');
    }
    if (existing && profile.role === 'teacher' && existing.teacherId !== profile.id) {
      throw new EduMaxError('edumax/material-scope', 'Giáo viên chỉ sửa tài liệu của mình.');
    }
    if (existing && (existing.classId !== classId || existing.unitId !== unitId || existing.teacherId !== teacherId)) {
      throw new EduMaxError('edumax/material-scope', 'Không chuyển tài liệu sang lớp, đơn vị hoặc giáo viên khác.');
    }
    const programId = cleanScheduleId(input.programId || (classData ? classData.programId || '' : ''), 64, 'Mã chương trình', true);
    if (classData && classData.programId && programId !== classData.programId) {
      throw new EduMaxError('edumax/material-program', 'Chương trình của tài liệu không khớp chương trình của lớp.');
    }
    const fields = validateFreeMaterialFields({
      ...input,
      classId,
      programId,
      teacherId,
      teacherName,
      unitId,
      status: profile.role === 'teacher' ? 'pending' : (input.status || (existing ? existing.status : 'pending')),
    });
    const data = {
      ...fields,
      createdBy: existing ? existing.createdBy : profile.id,
      createdAt: existing ? Timestamp.fromMillis(parseScheduleTimeMs(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    await setDoc(doc(db, 'freeMaterials', materialId), data);
    return normalizeFreeMaterialDoc({ id: materialId, ...data, createdAt: Date.now(), updatedAt: Date.now() });
  });
}

function freeMaterialFileMeta(file) {
  const name = String(file && file.name || '').slice(0, 200);
  const ext = (name.split('.').pop() || '').toLowerCase();
  return {
    fileName: name,
    fileType: FREE_MATERIAL_FILE_TYPES.includes(ext) ? ext : 'other',
    fileSizeText: file && file.size ? `${(file.size / 1024 / 1024).toFixed(file.size >= 1024 * 1024 ? 2 : 3)} MB` : '',
    mimeType: String(file && file.type || 'application/octet-stream').slice(0, 120),
  };
}

async function saveFreeMaterialWithFile(input = {}, file) {
  return guard(async () => {
    if (!file) throw new EduMaxError('edumax/material-file', 'Hãy chọn file tài liệu để đẩy lên.');
    if (file.size > FREE_MATERIAL_MAX_BYTES) throw new EduMaxError('edumax/material-file-size', 'File đẩy trực tiếp tối đa 3 MB. File lớn hơn hãy tải lên Google Drive rồi dán liên kết HTTPS.');
    const materialId = cleanScheduleId(input.id || randomId('mat'), 80, 'Mã tài liệu', true);
    const meta = freeMaterialFileMeta(file);
    const saved = await saveFreeMaterial({ ...input, id: materialId, storage: 'firestore', fileId: materialId, chunkCount: 1, ...meta });
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    const base64 = btoa(binary);
    const chunkCount = Math.max(1, Math.ceil(base64.length / FREE_MATERIAL_CHUNK_CHARS));
    const profile = requireApprovedUser();
    for (let index = 0; index < chunkCount; index += 1) {
      await setDoc(doc(db, 'freeFileChunks', `${materialId}_${index}`), {
        materialId,
        index,
        data: base64.slice(index * FREE_MATERIAL_CHUNK_CHARS, (index + 1) * FREE_MATERIAL_CHUNK_CHARS),
        ownerId: profile.id,
        createdAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'freeMaterials', materialId), { chunkCount, updatedAt: serverTimestamp(), updatedBy: profile.id });
    return { ...saved, chunkCount };
  });
}

async function freeMaterialBlob(materialOrId) {
  const material = typeof materialOrId === 'string' ? await loadFreeMaterial(materialOrId) : materialOrId;
  if (!material || material.storage !== 'firestore') return null;
  const loaded = await loadFreeMaterial(material.id);
  let base64 = '';
  for (let index = 0; index < Number(loaded.chunkCount || 0); index += 1) {
    const chunk = await getData(doc(db, 'freeFileChunks', `${loaded.id}_${index}`));
    if (!chunk || typeof chunk.data !== 'string') throw new EduMaxError('edumax/material-file-missing', 'File tài liệu chưa tải lên đầy đủ. Hãy liên hệ giáo viên cung cấp.');
    base64 += chunk.data;
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { material: loaded, blob: new Blob([bytes], { type: loaded.mimeType || 'application/octet-stream' }) };
}

async function loadFreeMaterialBlob(materialOrId) {
  return guard(async () => freeMaterialBlob(materialOrId));
}

async function downloadFreeMaterial(materialOrId) {
  return guard(async () => {
    const loaded = await freeMaterialBlob(materialOrId);
    if (!loaded) {
      const material = typeof materialOrId === 'string' ? await loadFreeMaterial(materialOrId) : materialOrId;
      return { id: material && material.id, fileUrl: material && material.fileUrl };
    }
    const url = URL.createObjectURL(loaded.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = loaded.material.fileName || loaded.material.title || 'tai-lieu';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return { id: loaded.material.id };
  });
}

async function setFreeMaterialStatus(materialId, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!FREE_MATERIAL_STATUSES.includes(status)) throw new EduMaxError('edumax/material-status', 'Trạng thái tài liệu chưa hợp lệ.');
    const existing = await loadFreeMaterial(materialId);
    if (!isAdminEmail(currentUser) && !(profile.role === 'unit' && profile.unitId === existing.unitId)) {
      throw new EduMaxError('edumax/material-scope', 'Chỉ quản trị hoặc đơn vị mới duyệt/ẩn tài liệu miễn phí.');
    }
    await updateDoc(doc(db, 'freeMaterials', existing.id), { status, updatedAt: serverTimestamp(), updatedBy: profile.id });
    return { id: existing.id, status };
  });
}

async function deleteFreeMaterial(materialId) {
  return guard(async () => {
    requireAdmin();
    const existing = await loadFreeMaterial(materialId);
    await deleteDoc(doc(db, 'freeMaterials', existing.id));
    return { id: existing.id };
  });
}


// ============================================================================
// 15. ĐẤU TRƯỜNG TRI THỨC — chơi bất đồng bộ, đáp án tách riêng
// arenaSets chỉ chứa câu hỏi công khai. Học sinh nộp bài tạo arenaPlays và
// arenaResults trong cùng batch; sau mốc chơi mới đọc arenaKeys để chấm
// điểm trò chơi một lần. Điểm này là scoreClaimed của trò chơi, không thay
// điểm chính thức của kỳ thi.
// ============================================================================

// __ARENA_PURE_START__
function validateArenaQuestions(questions) {
  const errors = [];
  const list = questions || [];
  if (!list.length || list.length > 30) errors.push('Bộ đấu trường cần 1–30 câu.');
  const seen = new Set();
  list.forEach((q, index) => {
    const label = `Câu ${index + 1}`;
    if (!q.id || seen.has(q.id)) errors.push(`${label}: mã câu trống hoặc trùng.`);
    seen.add(q.id);
    if (!q.stem) errors.push(`${label}: chưa có nội dung.`);
    if (q.type === 'mcq') {
      if (!Array.isArray(q.options) || q.options.length !== 4) errors.push(`${label}: trắc nghiệm cần đúng 4 phương án.`);
      if (!['A', 'B', 'C', 'D'].includes(q.answer)) errors.push(`${label}: đáp án phải là A, B, C hoặc D.`);
    } else if (q.type === 'truefalse') {
      if (!Array.isArray(q.statements) || q.statements.length !== 4) errors.push(`${label}: câu đúng/sai cần đúng 4 ý.`);
      if (!Array.isArray(q.answer) || q.answer.length !== 4 || q.answer.some((v) => typeof v !== 'boolean')) errors.push(`${label}: đáp án đúng/sai cần 4 giá trị đúng/sai.`);
    } else if (q.type === 'short') {
      const accepted = Array.isArray(q.accepted) ? q.accepted : [q.answer];
      if (!accepted.length || accepted.some((v) => v == null || String(v).trim() === '')) errors.push(`${label}: chưa có đáp án trả lời ngắn.`);
    } else {
      errors.push(`${label}: đấu trường chỉ dùng trắc nghiệm, đúng/sai hoặc trả lời ngắn.`);
    }
  });
  return errors;
}

function arenaAnswerCorrect(question, entry, answer) {
  if (!question || !entry) return false;
  if (question.type === 'mcq') return String(answer || '').trim().toUpperCase() === entry.answer;
  if (question.type === 'truefalse') return Array.isArray(answer) && Array.isArray(entry.answer) && entry.answer.every((v, i) => answer[i] === v);
  if (question.type === 'short') return (entry.accepted || []).some((x) => normalizeVietnameseText(x).trim().replace(/\s+/g, ' ') === normalizeVietnameseText(answer).trim().replace(/\s+/g, ' '));
  return false;
}

function computeArenaScore(questions, keys, answers, durationSec, totalSeconds) {
  let correctCount = 0;
  let streak = 0;
  let bestCombo = 0;
  let comboBonus = 0;
  (questions || []).forEach((q) => {
    const ok = arenaAnswerCorrect(q, (keys && keys.answers || {})[q.id], (answers || {})[q.id]);
    if (ok) {
      correctCount++;
      streak++;
      bestCombo = Math.max(bestCombo, streak);
      comboBonus += Math.min(50, Math.max(0, (streak - 1) * 10));
    } else {
      streak = 0;
    }
  });
  const total = Math.max(1, Number(totalSeconds) || 1);
  const speedRatio = Math.max(0, Math.min(1, 1 - (Number(durationSec) || 0) / total));
  const speedBonus = Math.round(correctCount * 50 * speedRatio);
  const scoreClaimed = correctCount * 100 + comboBonus + speedBonus;
  const xp = correctCount * 10 + bestCombo * 2;
  return { correctCount, bestCombo, comboBonus, speedBonus, scoreClaimed, xp };
}
// __ARENA_PURE_END__

function arenaIndexItem(setDoc, setId) {
  return {
    setId,
    title: setDoc.title,
    description: setDoc.description,
    programId: setDoc.programId,
    subjectId: setDoc.subjectId,
    subjectName: setDoc.subjectName,
    topic: setDoc.topic,
    classId: setDoc.classId,
    unitId: setDoc.unitId,
    teacherId: setDoc.teacherId,
    teacherName: setDoc.teacherName,
    status: setDoc.status,
    openAt: parseScheduleTimeMs(setDoc.openAt),
    closeAt: parseScheduleTimeMs(setDoc.closeAt),
    secondsPerQuestion: setDoc.secondsPerQuestion,
    totalSeconds: setDoc.totalSeconds,
    questionCount: setDoc.questionCount,
    challengeCode: setDoc.challengeCode,
  };
}

async function loadArenaIndex() {
  return guard(async () => {
    const profile = requireApprovedUser();
    const data = await getData(doc(db, 'catalog', 'arenaIndex')).catch(() => null);
    const items = data ? data.items || [] : [];
    if (isAdminEmail(currentUser)) return items;
    if (profile.role === 'unit') return items.filter((x) => x.unitId === profile.unitId);
    if (profile.role === 'teacher') {
      const classes = await loadMyClasses().catch(() => []);
      const classIds = new Set(classes.map((c) => c.id));
      return items.filter((x) => x.unitId === profile.unitId && (x.teacherId === profile.id || classIds.has(x.classId)));
    }
    if (profile.role === 'student') {
      const classes = await loadMyClasses().catch(() => []);
      const classIds = new Set(classes.map((c) => c.id));
      return items.filter((x) => x.unitId === profile.unitId && (!x.classId || classIds.has(x.classId)));
    }
    return [];
  });
}

async function loadArenaSet(setId) {
  return guard(async () => {
    const data = await getData(doc(db, 'arenaSets', cleanScheduleId(setId, 80, 'Mã bộ đấu trường', true)));
    if (!data) throw new EduMaxError('edumax/arena-not-found', 'Không tìm thấy bộ đấu trường.');
    return { ...data, questions: (data.questions || []).map(stripAnswerFields) };
  });
}

async function loadArenaKeys(setId) {
  return guard(() => getData(doc(db, 'arenaKeys', cleanScheduleId(setId, 80, 'Mã bộ đấu trường', true))));
}

async function loadMyArenaPlay(setId) {
  return guard(async () => {
    const user = requireUser();
    return getData(doc(db, 'arenaPlays', `${user.uid}_${setId}`)).catch(() => null);
  });
}

// ============================================================================
// BÀI TẬP VỀ NHÀ — giáo viên giao bài cho lớp mình dạy; học sinh nộp bài;
// đáp án tách riêng và chỉ mở sau khi học sinh đã nộp bài của chính mình.
// ============================================================================

const HOMEWORK_TYPES = ['qa', 'mixed', 'mcq', 'truefalse', 'short', 'essay', 'code', 'forum'];

async function saveHomework(input = {}) {
  return guard(async () => {
    const profile = requireStaff();
    const type = HOMEWORK_TYPES.includes(input.type) ? input.type : 'qa';
    const hwId = cleanScheduleId(input.id || randomId('hw'), 80, 'Mã bài tập', true);
    const classId = cleanScheduleId(input.classId, 64, 'Mã lớp', true);
    const access = await loadScheduleClassAccess(classId, { write: true });
    const classData = access.classData;
    const questions = (input.questions || []).slice(0, 50).map((q, i) => ({
      id: cleanScheduleId(q.id || `q${i + 1}`, 64, 'Mã câu hỏi', true),
      type: q.type || type,
      stem: cleanScheduleText(q.stem, 4000, 'Nội dung câu hỏi', true),
      options: Array.isArray(q.options) ? q.options.map((o) => cleanScheduleText(o, 500, 'Phương án')) : [],
      statements: Array.isArray(q.statements) ? q.statements.map((o) => cleanScheduleText(o, 500, 'Ý đúng/sai')) : [],
      language: cleanScheduleText(q.language, 40, 'Ngôn ngữ lập trình'),
      starterCode: cleanScheduleText(q.starterCode, 4000, 'Code mẫu'),
      points: Math.max(0.25, Math.min(10, Number(q.points) || 1)),
      answer: q.answer,
      accepted: q.accepted,
      rubric: q.rubric,
      explanation: q.explanation || '',
    }));
    if (['mixed', 'mcq', 'truefalse', 'short', 'essay', 'code'].includes(type) && !questions.length) {
      throw new EduMaxError('edumax/homework-questions', 'Bài tập cần ít nhất một câu hỏi.');
    }
    const { examQuestions, answers } = splitExamQuestions(questions);
    const publicQuestions = examQuestions.map((q, i) => ({
      id: q.id, type: q.type, stem: q.stem,
      options: q.options || [], statements: q.statements || [],
      language: questions[i].language || '', starterCode: questions[i].starterCode || '',
      points: Number(q.points) || 1,
    }));
    const dueAtMs = Number(input.dueAtMs) || (Date.now() + 7 * 86400000);
    const openAtMs = Number(input.openAtMs) || Date.now();
    const supervision = ['light', 'standard', 'strict'].includes(input.supervision) ? input.supervision : 'light';
    const cameraMode = supervision === 'strict' && input.cameraMode === 'required' ? 'required' : (input.cameraMode === 'optional' ? 'optional' : 'off');
    const uid = requireUser().uid;
    const batch = writeBatch(db);
    batch.set(doc(db, 'homeworks', hwId), {
      title: cleanScheduleText(input.title, 200, 'Tên bài tập', true),
      type,
      classId,
      unitId: classData.unitId,
      subjectId: cleanScheduleId(input.subjectId, 64, 'Mã môn', true),
      subjectName: cleanScheduleText(input.subjectName, 120, 'Tên môn'),
      teacherId: profile.role === 'teacher' ? uid : cleanScheduleId(input.teacherId || uid, 64, 'Mã giáo viên', true),
      teacherName: profile.name || '',
      instructions: cleanScheduleText(input.instructions, 3000, 'Hướng dẫn bài tập'),
      status: input.status === 'draft' ? 'draft' : 'published',
      topic: cleanScheduleText(input.topic, 200, 'Chủ đề'),
      learningOutcome: cleanScheduleText(input.learningOutcome, 1000, 'Yêu cầu cần đạt'),
      cognitiveLevel: ['know', 'understand', 'apply', 'mixed'].includes(input.cognitiveLevel) ? input.cognitiveLevel : 'mixed',
      competency: cleanScheduleText(input.competency, 500, 'Năng lực'),
      targetGroup: input.targetGroup === 'basic' ? 'foundation' : (['all', 'foundation', 'advanced', 'support'].includes(input.targetGroup) ? input.targetGroup : 'all'),
      openAt: Timestamp.fromMillis(openAtMs),
      dueAt: Timestamp.fromMillis(dueAtMs),
      durationMin: Math.max(0, Math.min(10080, Number(input.durationMin) || 0)),
      minSubmitRatio: Math.max(0, Math.min(1, input.minSubmitRatio == null ? (Number(input.durationMin) > 0 ? 2 / 3 : 0) : Number(input.minSubmitRatio) || 0)),
      supervision,
      cameraMode,
      allowPause: input.allowPause === true,
      allowLate: input.allowLate === true,
      latePenaltyPercentPerDay: Math.max(0, Math.min(100, Number(input.latePenaltyPercentPerDay) || 0)),
      maxAttempts: Math.max(1, Math.min(20, Number(input.maxAttempts) || 1)),
      scoreMode: ['highest', 'latest', 'average'].includes(input.scoreMode) ? input.scoreMode : 'latest',
      questions: publicQuestions,
      questionCount: publicQuestions.length,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    batch.set(doc(db, 'homeworkKeys', hwId), {
      answers,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();
    return { id: hwId };
  });
}

async function loadHomeworks(classIds = []) {
  return guard(async () => {
    const ids = [...new Set((classIds || []).filter(Boolean))].slice(0, 20);
    const rows = [];
    for (const classId of ids) {
      const part = await queryData(query(collection(db, 'homeworks'), where('classId', '==', classId))).catch(() => []);
      rows.push(...part);
    }
    return rows.map((r) => ({ ...r, dueAt: r.dueAt && r.dueAt.toMillis ? r.dueAt.toMillis() : r.dueAt, openAt: r.openAt && r.openAt.toMillis ? r.openAt.toMillis() : r.openAt }))
      .sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
  });
}

function cleanHomeworkAnswers(answers = {}) {
  const cleanAnswers = {};
  Object.entries(answers || {}).slice(0, 60).forEach(([k, v]) => {
    cleanAnswers[cleanScheduleId(k, 64, 'Mã câu hỏi', true)] = String(v == null ? '' : v).slice(0, 8000);
  });
  return cleanAnswers;
}

async function loadMyHomeworkDraft(hwId) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    return getData(doc(db, 'homeworkDrafts', `${profile.id}_${hwId}`)).catch(() => null);
  });
}

async function startHomeworkAttempt(hwId) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const hw = await getData(doc(db, 'homeworks', hwId));
    if (!hw) throw new EduMaxError('edumax/homework-not-found', 'Không tìm thấy bài tập.');
    if (hw.status === 'draft') throw new EduMaxError('edumax/homework-draft', 'Bài tập chưa được giáo viên công bố.');
    const openAtMs = hw.openAt && hw.openAt.toMillis ? hw.openAt.toMillis() : Number(hw.openAt || 0);
    if (openAtMs && Date.now() < openAtMs) throw new EduMaxError('edumax/homework-not-open', 'Bài tập chưa đến giờ mở.');
    const ref = doc(db, 'homeworkDrafts', `${profile.id}_${hwId}`);
    const existing = await getData(ref).catch(() => null);
    if (existing && existing.status !== 'submitted') return existing;
    const attemptNo = existing ? Math.min(Number(hw.maxAttempts || 1), Number(existing.attemptNo || 1) + 1) : 1;
    if (existing && Number(existing.attemptNo || 1) >= Number(hw.maxAttempts || 1)) {
      throw new EduMaxError('edumax/homework-attempts', 'Bạn đã dùng hết số lượt làm bài.');
    }
    const draft = {
      hwId,
      classId: hw.classId,
      unitId: hw.unitId,
      uid: profile.id,
      answers: {},
      status: 'active',
      attemptNo,
      elapsedSec: 0,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, draft);
    return { id: ref.id, ...draft, startedAt: Date.now(), updatedAt: Date.now() };
  });
}

async function saveHomeworkDraft(hwId, answers = {}, options = {}) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const ref = doc(db, 'homeworkDrafts', `${profile.id}_${hwId}`);
    const existing = await getData(ref).catch(() => null);
    if (!existing || existing.status === 'submitted') return { ok: false };
    await updateDoc(ref, {
      answers: cleanHomeworkAnswers(answers),
      status: options.status === 'paused' ? 'paused' : 'active',
      elapsedSec: Math.max(0, Math.min(604800, Number(options.elapsedSec) || 0)),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  });
}

async function logHomeworkEvent(hwId, type, detail = '') {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const hw = await getData(doc(db, 'homeworks', hwId));
    if (!hw) return { ok: false };
    const allowed = ['visibility_hidden', 'blur', 'fullscreen_exit', 'copy', 'paste', 'contextmenu', 'offline', 'online', 'resize', 'camera_off'];
    if (!allowed.includes(type)) return { ok: false };
    await setDoc(doc(collection(db, 'homeworkEvents')), {
      hwId,
      classId: hw.classId,
      unitId: hw.unitId,
      uid: profile.id,
      type,
      detail: cleanScheduleText(detail, 200, 'Chi tiết sự kiện'),
      createdAt: serverTimestamp(),
    });
    return { ok: true };
  });
}

async function submitHomework(hwId, answers = {}, options = {}) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const hw = await getData(doc(db, 'homeworks', hwId));
    if (!hw) throw new EduMaxError('edumax/homework-not-found', 'Không tìm thấy bài tập.');
    if (hw.status === 'draft') throw new EduMaxError('edumax/homework-draft', 'Bài tập chưa được giáo viên công bố.');
    const now = Date.now();
    const openAtMs = hw.openAt && hw.openAt.toMillis ? hw.openAt.toMillis() : Number(hw.openAt || 0);
    const dueAtMs = hw.dueAt && hw.dueAt.toMillis ? hw.dueAt.toMillis() : Number(hw.dueAt || 0);
    if (openAtMs && now < openAtMs) throw new EduMaxError('edumax/homework-not-open', 'Bài tập chưa đến giờ mở.');
    const late = !!(dueAtMs && now > dueAtMs);
    if (late && hw.allowLate !== true && options.autoSubmitted !== true) {
      throw new EduMaxError('edumax/homework-late', 'Bài tập đã quá hạn nộp.');
    }
    if (hw.cameraMode === 'required' && options.cameraOn !== true) {
      throw new EduMaxError('edumax/homework-camera', 'Bài ở mức giám sát nghiêm ngặt yêu cầu bật camera sau khi đồng ý quyền riêng tư.');
    }
    const draftRef = doc(db, 'homeworkDrafts', `${profile.id}_${hwId}`);
    const draft = await getData(draftRef).catch(() => null);
    const startedAtMs = draft && draft.startedAt && draft.startedAt.toMillis ? draft.startedAt.toMillis() : Number(draft && draft.startedAt || 0);
    const durationSec = Math.max(0, Number(hw.durationMin || 0) * 60);
    const elapsedSec = startedAtMs ? Math.max(0, Math.floor((now - startedAtMs) / 1000)) : Math.max(0, Number(draft && draft.elapsedSec) || 0);
    const minRatio = Math.max(0, Math.min(1, Number(hw.minSubmitRatio) || 0));
    if (durationSec && minRatio && options.autoSubmitted !== true && elapsedSec < durationSec * minRatio) {
      const waitMin = Math.ceil((durationSec * minRatio - elapsedSec) / 60);
      throw new EduMaxError('edumax/homework-too-early', `Bạn cần làm thêm khoảng ${waitMin} phút nữa mới được nộp bài.`);
    }
    const batch = writeBatch(db);
    batch.set(doc(db, 'homeworkSubs', `${profile.id}_${hwId}`), {
      hwId,
      classId: hw.classId,
      unitId: hw.unitId,
      uid: profile.id,
      answers: cleanHomeworkAnswers(answers),
      score: null,
      feedback: '',
      gradedBy: '',
      cameraOn: options.cameraOn === true,
      cameraStartedAt: options.cameraStartedAtMs ? Timestamp.fromMillis(Number(options.cameraStartedAtMs)) : null,
      attemptNo: Number(draft && draft.attemptNo) || 1,
      startedAt: startedAtMs ? Timestamp.fromMillis(startedAtMs) : null,
      elapsedSec,
      late,
      autoSubmitted: options.autoSubmitted === true,
      supervision: hw.supervision || 'light',
      proctoringSummary: cleanProctoringSummary(options.proctoringSummary || {}),
      submittedAt: serverTimestamp(),
    });
    if (draft) batch.update(draftRef, { status: 'submitted', answers: cleanHomeworkAnswers(answers), elapsedSec, updatedAt: serverTimestamp() });
    await batch.commit();
    return { ok: true, late };
  });
}

async function loadMyHomeworkSub(hwId) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    return getData(doc(db, 'homeworkSubs', `${profile.id}_${hwId}`)).catch(() => null);
  });
}

async function loadHomeworkKeys(hwId) {
  return guard(async () => getData(doc(db, 'homeworkKeys', hwId)));
}

async function loadHomeworkSubs(hwId) {
  return guard(async () => {
    requireStaff();
    return queryData(query(collection(db, 'homeworkSubs'), where('hwId', '==', hwId)));
  });
}

async function gradeHomeworkSub(subId, score, feedback) {
  return guard(async () => {
    requireStaff();
    await updateDoc(doc(db, 'homeworkSubs', subId), {
      score: score === '' || score == null ? null : Number(score),
      feedback: cleanScheduleText(feedback, 2000, 'Nhận xét'),
      gradedBy: requireUser().uid,
    });
    return { ok: true };
  });
}

async function createHomeworkPost(hwId, text) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const hw = await getData(doc(db, 'homeworks', hwId));
    if (!hw) throw new EduMaxError('edumax/homework-not-found', 'Không tìm thấy bài tập.');
    await setDoc(doc(collection(db, 'homeworkPosts')), {
      hwId,
      classId: hw.classId,
      unitId: hw.unitId,
      authorId: profile.id,
      authorName: profile.name || '',
      text: cleanScheduleText(text, 2000, 'Nội dung trao đổi', true),
      createdAt: serverTimestamp(),
    });
    return { ok: true };
  });
}

async function loadHomeworkPosts(hwId) {
  return guard(async () => {
    const rows = await queryData(query(collection(db, 'homeworkPosts'), where('hwId', '==', hwId)));
    return rows.sort((a, b) => {
      const ta = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
      return ta - tb;
    }).slice(-100);
  });
}

async function saveArenaSet(input = {}) {
  return guard(async () => {
    const profile = requireStaff();
    const errors = validateArenaQuestions(input.questions || []);
    if (errors.length) throw new EduMaxError('edumax/arena-questions', errors.join(' '));
    const setId = cleanScheduleId(input.id || randomId('arena'), 80, 'Mã bộ đấu trường', true);
    const existing = input.id ? await getData(doc(db, 'arenaSets', setId)).catch(() => null) : null;
    const classId = cleanScheduleId(input.classId || (existing ? existing.classId : ''), 64, 'Mã lớp');
    let classData = null;
    if (classId) {
      const access = await loadScheduleClassAccess(classId, { write: true });
      classData = access.classData;
    }
    if (profile.role === 'teacher' && !classId) {
      throw new EduMaxError('edumax/arena-scope', 'Giáo viên hãy chọn lớp phụ trách cho bộ đấu trường.');
    }
    const unitId = classData ? classData.unitId : cleanScheduleId(input.unitId || (existing ? existing.unitId : profile.unitId), 64, 'Mã đơn vị', true);
    if (!isAdminEmail(currentUser) && unitId !== profile.unitId) {
      throw new EduMaxError('edumax/arena-scope', 'Bạn chỉ quản lý bộ đấu trường trong đơn vị của mình.');
    }
    if (existing && (existing.classId !== classId || existing.unitId !== unitId)) {
      throw new EduMaxError('edumax/arena-scope', 'Không chuyển bộ đấu trường sang lớp hoặc đơn vị khác.');
    }
    const questions = (input.questions || []).map((q) => ({ ...q, points: Number(q.points) || 1 }));
    const { examQuestions, answers } = splitExamQuestions(questions);
    const secondsPerQuestion = Math.max(5, Math.min(300, Number(input.secondsPerQuestion) || 30));
    const totalSeconds = Math.max(30, Math.min(3600, Number(input.totalSeconds) || secondsPerQuestion * examQuestions.length));
    const openAtMs = Number(input.openAtMs) || Date.now();
    const closeAtMs = Number(input.closeAtMs) || (openAtMs + 7 * 86400000);
    if (closeAtMs <= openAtMs) throw new EduMaxError('edumax/arena-time', 'Giờ đóng đấu trường phải sau giờ mở.');
    const uid = requireUser().uid;
    const setDoc = {
      title: cleanScheduleText(input.title, 160, 'Tên bộ đấu trường', true),
      description: cleanScheduleText(input.description, 600, 'Mô tả bộ đấu trường'),
      programId: cleanScheduleId(input.programId || (classData ? classData.programId || '' : ''), 64, 'Mã chương trình', true),
      subjectId: cleanScheduleId(input.subjectId, 64, 'Mã môn', true),
      subjectName: cleanScheduleText(input.subjectName, 120, 'Tên môn'),
      topic: cleanScheduleText(input.topic, 160, 'Chủ đề'),
      classId,
      unitId,
      teacherId: profile.role === 'teacher' ? profile.id : cleanScheduleId(input.teacherId || (existing ? existing.teacherId : profile.id), 128, 'Mã giáo viên', true),
      teacherName: profile.role === 'teacher' ? (profile.name || '') : cleanScheduleText(input.teacherName || (existing ? existing.teacherName : profile.name || ''), 120, 'Tên giáo viên'),
      status: ['draft', 'open', 'closed'].includes(input.status) ? input.status : 'draft',
      openAt: toTimestamp(openAtMs),
      closeAt: toTimestamp(closeAtMs),
      secondsPerQuestion,
      totalSeconds,
      questions: examQuestions,
      questionCount: examQuestions.length,
      challengeCode: cleanScheduleText(input.challengeCode || setId, 24, 'Mã thách đấu'),
      createdBy: existing ? existing.createdBy : uid,
      createdAt: existing ? Timestamp.fromMillis(parseScheduleTimeMs(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'arenaSets', setId), setDoc);
    batch.set(doc(db, 'arenaKeys', setId), {
      answers,
      unitId,
      classId,
      questionCount: examQuestions.length,
      createdBy: existing ? existing.createdBy : uid,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    const indexRaw = await getRaw(doc(db, 'catalog', 'arenaIndex')).catch(() => null);
    const items = ((indexRaw && indexRaw.items) || []).filter((item) => item.setId !== setId);
    items.push(arenaIndexItem({ ...setDoc, openAt: openAtMs, closeAt: closeAtMs }, setId));
    batch.set(doc(db, 'catalog', 'arenaIndex'), {
      items: items.slice(0, 200),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();
    return { id: setId, ...arenaIndexItem({ ...setDoc, openAt: openAtMs, closeAt: closeAtMs }, setId) };
  });
}

async function submitArenaPlay({ setId, answers = {}, startedAtMs = Date.now() } = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (profile.role !== 'student') throw new EduMaxError('edumax/arena-student-only', 'Chỉ học sinh mới chơi Đấu trường tri thức.');
    const setDoc = await loadArenaSet(setId);
    const now = Date.now();
    if (setDoc.status !== 'open' || now < parseScheduleTimeMs(setDoc.openAt) || now > parseScheduleTimeMs(setDoc.closeAt)) {
      throw new EduMaxError('edumax/arena-closed', 'Bộ đấu trường chưa mở hoặc đã đóng.');
    }
    const resultId = `${profile.id}_${setDoc.id}_1`;
    const durationSec = Math.max(0, Math.min(3900, Math.round((now - Number(startedAtMs || now)) / 1000)));
    const cleanAnswers = {};
    (setDoc.questions || []).forEach((q) => {
      const a = answers[q.id];
      if (a == null || String(a).trim() === '') return;
      cleanAnswers[q.id] = q.type === 'truefalse' ? [0, 1, 2, 3].map((i) => Array.isArray(a) && a[i] === true) : String(a).trim().slice(0, 300);
    });
    const batch = writeBatch(db);
    batch.set(doc(db, 'arenaPlays', `${profile.id}_${setDoc.id}`), {
      uid: profile.id,
      setId: setDoc.id,
      unitId: setDoc.unitId,
      classId: setDoc.classId || '',
      resultId,
      playedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'arenaResults', resultId), {
      uid: profile.id,
      studentName: profile.name || '',
      setId: setDoc.id,
      setTitle: setDoc.title,
      subjectId: setDoc.subjectId,
      subjectName: setDoc.subjectName || '',
      classId: setDoc.classId || '',
      unitId: setDoc.unitId,
      answers: cleanAnswers,
      answeredCount: Object.keys(cleanAnswers).length,
      totalQuestions: setDoc.questionCount,
      correctCount: 0,
      bestCombo: 0,
      scoreClaimed: 0,
      xp: 0,
      durationSec,
      startedAt: toTimestamp(startedAtMs),
      submittedAt: serverTimestamp(),
      scored: false,
    });
    await batch.commit();
    const keys = await loadArenaKeys(setDoc.id);
    const score = computeArenaScore(setDoc.questions || [], keys, cleanAnswers, durationSec, setDoc.totalSeconds);
    await updateDoc(doc(db, 'arenaResults', resultId), {
      correctCount: score.correctCount,
      bestCombo: score.bestCombo,
      scoreClaimed: score.scoreClaimed,
      xp: score.xp,
      scored: true,
    });
    return { resultId, set: setDoc, keys, answers: cleanAnswers, durationSec, ...score };
  });
}

async function loadArenaLeaderboard(setId) {
  return guard(async () => {
    const rows = await queryData(query(collection(db, 'arenaResults'), where('setId', '==', setId)));
    return rows
      .filter((r) => r.scored)
      .sort((a, b) => (b.scoreClaimed || 0) - (a.scoreClaimed || 0) || (a.durationSec || 0) - (b.durationSec || 0))
      .slice(0, 50);
  });
}

async function loadArenaResultsForStudent(uid) {
  return guard(async () => {
    const rows = await queryData(query(collection(db, 'arenaResults'), where('uid', '==', uid)));
    return sortBy(rows, 'submittedAt', true).slice(0, 50);
  });
}

// ============================================================================
// PHÒNG HỌC TRỰC TUYẾN GOOGLE MEET — sảnh chờ và trình chiếu đồng bộ
// Link Meet nằm ở liveSessionSecrets, tách khỏi liveSessions. Rules chỉ cho
// học sinh đọc link khi buổi học đang live và học sinh thuộc lớp/được duyệt.
// ============================================================================

const LIVE_SESSION_STATUSES = ['scheduled', 'lobby_open', 'starting', 'live', 'ended', 'cancelled'];

function cleanLiveText(value, max, label, required = false) {
  const text = String(value == null ? '' : value).trim();
  if (required && !text) throw new EduMaxError('edumax/live-invalid', `Hãy nhập ${label}.`);
  if (text.length > max) throw new EduMaxError('edumax/live-invalid', `${label} tối đa ${max} ký tự.`);
  return text;
}

function cleanMeetUrl(value, label = 'Link Google Meet') {
  const text = cleanLiveText(value, 500, label, true);
  let url;
  try { url = new URL(text); } catch (_) {
    throw new EduMaxError('edumax/live-meet-url', `${label} chưa hợp lệ.`);
  }
  if (url.protocol !== 'https:' || url.hostname !== 'meet.google.com' || !/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\/|$)/i.test(url.pathname)) {
    throw new EduMaxError('edumax/live-meet-url', `${label} phải là link meet.google.com dạng abc-defg-hij.`);
  }
  return url.toString();
}

function cleanHttpsUrl(value, label, required = false) {
  const text = cleanLiveText(value, 1000, label, required);
  if (!text) return '';
  let url;
  try { url = new URL(text); } catch (_) {
    throw new EduMaxError('edumax/live-url', `${label} chưa hợp lệ.`);
  }
  if (url.protocol !== 'https:') throw new EduMaxError('edumax/live-url', `${label} phải bắt đầu bằng https://.`);
  return url.toString();
}

function normalizeLiveSession(data) {
  if (!data) return null;
  return {
    ...data,
    startAt: parseScheduleTimeMs(data.startAt),
    endAt: parseScheduleTimeMs(data.endAt),
    startedAt: parseScheduleTimeMs(data.startedAt),
    endedAt: parseScheduleTimeMs(data.endedAt),
    lockedAt: parseScheduleTimeMs(data.lockedAt),
    activePresentationAt: parseScheduleTimeMs(data.activePresentationAt),
  };
}

async function assertLiveClassAccess(classData, { write = false } = {}) {
  const profile = requireApprovedUser();
  if (isAdminEmail(currentUser)) return profile;
  if (profile.role === 'unit' && profile.unitId === classData.unitId) return profile;
  if (profile.role === 'teacher' && (classData.teacherIds || []).includes(profile.id)) return profile;
  if (!write && profile.role === 'student' && (classData.studentIds || []).includes(profile.id)) return profile;
  throw new EduMaxError('edumax/live-scope', write ? 'Bạn không có quyền quản lý buổi học của lớp này.' : 'Bạn không thuộc lớp của buổi học này.');
}

async function loadLiveSession(sessionId) {
  return guard(async () => {
    const id = cleanScheduleId(sessionId, 80, 'Mã buổi học', true);
    const data = await getData(doc(db, 'liveSessions', id));
    if (!data) throw new EduMaxError('edumax/live-not-found', 'Không tìm thấy buổi học.');
    return normalizeLiveSession(data);
  });
}

async function loadLiveSessionsForMe() {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (profile.role === 'parent') return [];
    const classes = await loadMyClasses();
    const groups = await Promise.all(classes.slice(0, 30).map(async (cls) => {
      const rows = await queryData(query(collection(db, 'liveSessions'), where('classId', '==', cls.id))).catch(() => []);
      return rows.map(normalizeLiveSession);
    }));
    const byId = new Map();
    groups.flat().forEach((s) => byId.set(s.id, s));
    return [...byId.values()].sort((a, b) => (b.startAt || 0) - (a.startAt || 0)).slice(0, 100);
  });
}

async function createLiveSession(input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!isAdminEmail(currentUser) && !['teacher', 'unit'].includes(profile.role)) {
      throw new EduMaxError('edumax/live-scope', 'Chỉ giáo viên, đơn vị hoặc quản trị mới tạo được buổi học.');
    }
    const classId = cleanScheduleId(input.classId, 64, 'Mã lớp', true);
    const classData = await getClassOrThrow(classId);
    await assertLiveClassAccess(classData, { write: true });
    const startAt = parseScheduleTimeMs(input.startAt);
    const endAt = parseScheduleTimeMs(input.endAt);
    if (!startAt || !endAt || endAt <= startAt || endAt - startAt > 12 * 3600000) {
      throw new EduMaxError('edumax/live-time', 'Thời gian buổi học chưa hợp lệ hoặc dài hơn 12 giờ.');
    }
    const sessionId = cleanScheduleId(input.id || randomId('live'), 80, 'Mã buổi học', true);
    const teacherId = cleanLiveText(input.teacherId || profile.id, 128, 'Mã giáo viên', true);
    const data = {
      title: cleanLiveText(input.title, 200, 'Tiêu đề buổi học', true),
      classId,
      className: classData.name || '',
      unitId: classData.unitId,
      programId: classData.programId || '',
      subjectName: cleanLiveText(input.subjectName, 120, 'Tên môn'),
      teacherId,
      teacherName: cleanLiveText(input.teacherName || profile.name || '', 120, 'Tên giáo viên'),
      provider: 'google_meet',
      status: 'scheduled',
      startAt: Timestamp.fromMillis(startAt),
      endAt: Timestamp.fromMillis(endAt),
      lobbyOpenMinutes: Math.max(0, Math.min(120, Math.floor(Number(input.lobbyOpenMinutes) || 10))),
      admissionMode: input.admissionMode === 'manual' ? 'manual' : 'auto',
      lockAfterMinutes: Math.max(0, Math.min(240, Math.floor(Number(input.lockAfterMinutes) || 0))),
      lockedAt: null,
      startedAt: null,
      endedAt: null,
      presentTitle: cleanLiveText(input.presentTitle, 200, 'Tên tài liệu trình chiếu'),
      presentUrl: cleanHttpsUrl(input.presentUrl, 'Link tài liệu trình chiếu'),
      presentPage: 1,
      presentRevision: 0,
      allowFreeView: input.allowFreeView !== false,
      allowDownload: input.allowDownload === true,
      activePresentationLinkId: '',
      activePresentationTitle: '',
      activePresentationProvider: '',
      activePresentationRevision: 0,
      activePresentationBy: '',
      activePresentationByName: '',
      activePresentationAt: null,
      presentationLayoutDefault: 'large',
      recordingRequired: input.recordingRequired !== false,
      recordingUrl: '',
      recordingStatus: input.recordingRequired === false ? 'not_required' : 'pending',
      createdBy: profile.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    const secret = {
      sessionId,
      classId,
      unitId: classData.unitId,
      teacherId,
      provider: 'google_meet',
      joinUrl: cleanMeetUrl(input.joinUrl),
      hostUrl: input.hostUrl ? cleanMeetUrl(input.hostUrl, 'Link host Google Meet') : cleanMeetUrl(input.joinUrl),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'liveSessions', sessionId), data);
    batch.set(doc(db, 'liveSessionSecrets', sessionId), secret);
    await batch.commit();
    return normalizeLiveSession({ id: sessionId, ...data, startAt, endAt, createdAt: Date.now(), updatedAt: Date.now() });
  });
}

async function updateLiveSessionStatus(sessionId, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!LIVE_SESSION_STATUSES.includes(status)) throw new EduMaxError('edumax/live-status', 'Trạng thái buổi học chưa hợp lệ.');
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const patch = { status, updatedAt: serverTimestamp(), updatedBy: profile.id };
    if (status === 'live' && !session.startedAt) patch.startedAt = serverTimestamp();
    if (status === 'ended') patch.endedAt = serverTimestamp();
    if (status === 'lobby_open' || status === 'scheduled') { patch.startedAt = null; patch.endedAt = null; patch.lockedAt = null; }
    await updateDoc(doc(db, 'liveSessions', session.id), patch);
    return loadLiveSession(session.id);
  });
}

async function setLiveSessionLocked(sessionId, locked) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    await updateDoc(doc(db, 'liveSessions', session.id), {
      lockedAt: locked ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    });
    return loadLiveSession(session.id);
  });
}

async function updateLivePresentation(sessionId, input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const patch = {
      presentTitle: cleanLiveText(input.presentTitle == null ? session.presentTitle : input.presentTitle, 200, 'Tên tài liệu trình chiếu'),
      presentUrl: cleanHttpsUrl(input.presentUrl == null ? session.presentUrl : input.presentUrl, 'Link tài liệu trình chiếu'),
      presentPage: Math.max(1, Math.min(2000, Math.floor(Number(input.presentPage == null ? session.presentPage : input.presentPage) || 1))),
      presentRevision: Math.floor(Number(session.presentRevision) || 0) + 1,
      allowFreeView: input.allowFreeView == null ? session.allowFreeView !== false : input.allowFreeView === true,
      allowDownload: input.allowDownload == null ? session.allowDownload === true : input.allowDownload === true,
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    await updateDoc(doc(db, 'liveSessions', session.id), patch);
    return loadLiveSession(session.id);
  });
}


const PRESENTATION_PROVIDERS = ['microsoft_onedrive', 'microsoft_sharepoint', 'google_slides', 'canva'];

function extractPresentationIframeSrc(input) {
  const text = String(input || '').trim();
  const match = text.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  return (match ? (match[1] || match[2] || '') : text).replace(/&amp;/g, '&').trim();
}

function normalizePresentationUrl(input) {
  const raw = extractPresentationIframeSrc(input);
  if (!raw || raw.length > 2000) throw new EduMaxError('edumax/presentation-url', 'Hãy dán link trình chiếu hoặc mã nhúng hợp lệ.');
  let url;
  try { url = new URL(raw); } catch (_) { throw new EduMaxError('edumax/presentation-url', 'Link trình chiếu chưa hợp lệ.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new EduMaxError('edumax/presentation-url', 'Link trình chiếu phải là HTTPS và không chứa tài khoản, mật khẩu hoặc cổng riêng.');
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  if (host === '1drv.ms') throw new EduMaxError('edumax/presentation-url', 'Link rút gọn OneDrive chưa đủ để nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
  if (host === 'onedrive.live.com') {
    if (path !== '/embed') throw new EduMaxError('edumax/presentation-url', 'Link OneDrive này chưa phải link nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
    return { provider: 'microsoft_onedrive', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'view.officeapps.live.com' && path === '/op/embed.aspx') {
    let inner;
    try { inner = new URL(url.searchParams.get('src') || ''); } catch (_) { throw new EduMaxError('edumax/presentation-url', 'Link Office viewer thiếu địa chỉ file hợp lệ.'); }
    if (inner.protocol !== 'https:' || inner.username || inner.password) throw new EduMaxError('edumax/presentation-url', 'File trong Office viewer phải là link HTTPS công khai.');
    return { provider: 'microsoft_onedrive', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'sharepoint.com' || host.endsWith('.sharepoint.com')) {
    const action = (url.searchParams.get('action') || '').toLowerCase();
    if (!(action === 'embedview' || /\/guestaccess\.aspx$/i.test(path) || /\/embed\.aspx$/i.test(path))) {
      throw new EduMaxError('edumax/presentation-url', 'Link SharePoint này chưa phải link nhúng. Hãy mở PowerPoint for the web, chọn File > Share > Embed rồi dán mã nhúng hoặc URL src.');
    }
    return { provider: 'microsoft_sharepoint', originalUrl: url.toString(), embedUrl: url.toString(), openUrl: url.toString() };
  }
  if (host === 'docs.google.com' && path.startsWith('/presentation/')) {
    const embed = new URL(url.toString());
    if (/^\/presentation\/d\/e\/[^/]+\/(embed|pubembed|pub)$/.test(path)) embed.pathname = path.replace(/\/(pubembed|pub)$/, '/embed');
    else if (/^\/presentation\/d\/[^/]+\/(edit|present|view|embed)$/.test(path)) embed.pathname = path.replace(/\/(edit|present|view)$/, '/embed');
    else throw new EduMaxError('edumax/presentation-url', 'Link Google Slides chưa đúng dạng. Hãy dùng File > Share > Publish to web > Embed.');
    embed.searchParams.set('start', 'false');
    embed.searchParams.set('loop', 'false');
    embed.hash = '';
    return { provider: 'google_slides', originalUrl: url.toString(), embedUrl: embed.toString(), openUrl: url.toString() };
  }
  if ((host === 'www.canva.com' || host === 'canva.com') && path.startsWith('/design/')) {
    if (/\/edit\/?$/.test(path)) throw new EduMaxError('edumax/presentation-url', 'Đây là link sửa Canva. Hãy chọn Share > Embed rồi dán mã nhúng hoặc link xem.');
    if (!/\/view\/?$/.test(path)) throw new EduMaxError('edumax/presentation-url', 'Link Canva chưa đúng dạng xem/nhúng. Hãy chọn Share > Embed rồi dán mã nhúng.');
    const embed = new URL(url.toString());
    embed.hostname = 'www.canva.com';
    embed.searchParams.set('embed', '');
    embed.hash = '';
    return { provider: 'canva', originalUrl: url.toString(), embedUrl: embed.toString(), openUrl: url.toString() };
  }
  throw new EduMaxError('edumax/presentation-url', 'Tên miền này chưa nằm trong danh sách trình chiếu được phép. Hiện hỗ trợ OneDrive, SharePoint, Google Slides và Canva.');
}

async function checkPresentationLink(sessionId, url) {
  return guard(async () => {
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const normalized = normalizePresentationUrl(url);
    const token = await currentUser.getIdToken();
    const response = await fetch('/api/presentation-link-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ sessionId: session.id, url: normalized.originalUrl }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new EduMaxError(data.code || 'edumax/presentation-check', data.message || 'Chưa kiểm tra được link trình chiếu.');
    return data;
  });
}

async function loadPresentationLinks(sessionId) {
  return guard(async () => {
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const rows = await queryData(query(collection(db, 'liveSessionPresentationLinks'), where('sessionId', '==', session.id)));
    return rows.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  });
}

async function savePresentationLink(sessionId, input = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const normalized = normalizePresentationUrl(input.embedUrl || input.originalUrl || input.url);
    const existingId = input.id ? cleanScheduleId(input.id, 80, 'Mã link trình chiếu', true) : '';
    const existing = existingId ? await getData(doc(db, 'liveSessionPresentationLinks', existingId)) : null;
    if (existingId && (!existing || existing.sessionId !== session.id)) throw new EduMaxError('edumax/presentation-not-found', 'Không tìm thấy link trình chiếu của buổi học này.');
    const siblings = existing ? [] : await loadPresentationLinks(session.id);
    const id = existingId || randomId('plink');
    const checkedAt = input.checkedAt ? Timestamp.fromMillis(parseScheduleTimeMs(input.checkedAt) || Date.now()) : (existing && existing.checkedAt ? Timestamp.fromMillis(parseScheduleTimeMs(existing.checkedAt) || Date.now()) : null);
    const data = {
      sessionId: session.id,
      classId: session.classId,
      unitId: session.unitId,
      title: cleanLiveText(input.title, 200, 'Tên bài trình chiếu', true),
      provider: normalized.provider,
      originalUrl: normalized.originalUrl,
      embedUrl: normalized.embedUrl,
      openUrl: normalized.openUrl,
      order: existing ? (Number(existing.order) || 0) : siblings.length,
      allowReplay: input.allowReplay === true,
      checkStatus: ['unchecked', 'ok', 'warning', 'blocked', 'unreachable'].includes(input.checkStatus) ? input.checkStatus : (existing ? existing.checkStatus || 'unchecked' : 'unchecked'),
      checkMessage: cleanLiveText(input.checkMessage == null ? (existing ? existing.checkMessage : '') : input.checkMessage, 500, 'Kết quả kiểm tra link'),
      checkedAt,
      createdBy: existing ? existing.createdBy : profile.id,
      createdByName: existing ? existing.createdByName || '' : profile.name || '',
      createdAt: existing && existing.createdAt ? Timestamp.fromMillis(parseScheduleTimeMs(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    await setDoc(doc(db, 'liveSessionPresentationLinks', id), data);
    return { id, ...data, checkedAt: checkedAt ? checkedAt.toMillis() : null, createdAt: existing ? parseScheduleTimeMs(existing.createdAt) : Date.now(), updatedAt: Date.now() };
  });
}

async function deletePresentationLink(sessionId, linkId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const id = cleanScheduleId(linkId, 80, 'Mã link trình chiếu', true);
    const existing = await getData(doc(db, 'liveSessionPresentationLinks', id));
    if (!existing || existing.sessionId !== session.id) throw new EduMaxError('edumax/presentation-not-found', 'Không tìm thấy link trình chiếu của buổi học này.');
    if (session.activePresentationLinkId === id) await setActivePresentationLink(session.id, '');
    await deleteDoc(doc(db, 'liveSessionPresentationLinks', id));
    return { id, deletedBy: profile.id };
  });
}

async function reorderPresentationLinks(sessionId, orderedIds) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const rows = await loadPresentationLinks(session.id);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ids = (Array.isArray(orderedIds) ? orderedIds : []).map((id) => cleanScheduleId(id, 80, 'Mã link trình chiếu', true));
    if (ids.length !== rows.length || ids.some((id) => !byId.has(id))) throw new EduMaxError('edumax/presentation-order', 'Thứ tự link trình chiếu chưa hợp lệ.');
    const batch = writeBatch(db);
    ids.forEach((id, index) => batch.update(doc(db, 'liveSessionPresentationLinks', id), { order: index, updatedAt: serverTimestamp(), updatedBy: profile.id }));
    await batch.commit();
    return loadPresentationLinks(session.id);
  });
}

async function setActivePresentationLink(sessionId, linkId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const id = linkId ? cleanScheduleId(linkId, 80, 'Mã link trình chiếu', true) : '';
    let link = null;
    if (id) {
      link = await getData(doc(db, 'liveSessionPresentationLinks', id));
      if (!link || link.sessionId !== session.id) throw new EduMaxError('edumax/presentation-not-found', 'Không tìm thấy link trình chiếu của buổi học này.');
      normalizePresentationUrl(link.embedUrl);
    }
    const sessionRef = doc(db, 'liveSessions', session.id);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessionRef);
      if (!snap.exists()) throw new EduMaxError('edumax/live-not-found', 'Không tìm thấy buổi học.');
      const current = snap.data();
      tx.update(sessionRef, {
        activePresentationLinkId: id,
        activePresentationTitle: link ? link.title || '' : '',
        activePresentationProvider: link ? link.provider || '' : '',
        activePresentationRevision: (Number(current.activePresentationRevision) || 0) + 1,
        activePresentationBy: profile.id,
        activePresentationByName: profile.name || '',
        activePresentationAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: profile.id,
      });
    });
    return loadLiveSession(session.id);
  });
}

async function loadActivePresentationLink(session) {
  return guard(async () => {
    if (!session || !session.activePresentationLinkId) return null;
    const data = await getData(doc(db, 'liveSessionPresentationLinks', session.activePresentationLinkId));
    if (!data || data.sessionId !== session.id) return null;
    return data;
  });
}

async function loadLiveSessionSecret(sessionId) {
  return guard(async () => {
    const id = cleanScheduleId(sessionId, 80, 'Mã buổi học', true);
    const data = await getData(doc(db, 'liveSessionSecrets', id));
    if (!data) throw new EduMaxError('edumax/live-secret-not-found', 'Buổi học chưa có link Google Meet.');
    return data;
  });
}

function livePresenceId(sessionId, uid) {
  return `${sessionId}_${uid}`;
}

async function enterLiveLobby(sessionId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData);
    const id = livePresenceId(session.id, profile.id);
    const existing = await getData(doc(db, 'liveSessionPresence', id)).catch(() => null);
    if (existing && ['admitted', 'joined', 'rejected'].includes(existing.status)) return existing;
    if (existing) {
      const status = profile.role === 'student' ? 'waiting' : 'joined';
      await updateDoc(doc(db, 'liveSessionPresence', id), { status, updatedAt: serverTimestamp() });
      return { ...existing, status, updatedAt: Date.now() };
    }
    const data = {
      sessionId: session.id,
      classId: session.classId,
      unitId: session.unitId,
      uid: profile.id,
      name: profile.name || '',
      role: profile.role,
      status: profile.role === 'student' ? 'waiting' : 'joined',
      attendanceStatus: existing && existing.attendanceStatus ? existing.attendanceStatus : 'not_submitted',
      attendancePhoto: existing && existing.attendancePhoto ? existing.attendancePhoto : '',
      attendanceAt: existing && existing.attendanceAt ? Timestamp.fromMillis(parseScheduleTimeMs(existing.attendanceAt) || Date.now()) : null,
      attendanceVerifiedBy: existing && existing.attendanceVerifiedBy ? existing.attendanceVerifiedBy : '',
      attendanceVerifiedAt: existing && existing.attendanceVerifiedAt ? Timestamp.fromMillis(parseScheduleTimeMs(existing.attendanceVerifiedAt) || Date.now()) : null,
      joinedAt: existing && existing.joinedAt ? Timestamp.fromMillis(parseScheduleTimeMs(existing.joinedAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'liveSessionPresence', id), data);
    return { id, ...data, joinedAt: Date.now(), updatedAt: Date.now() };
  });
}

async function joinLiveSession(sessionId) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    if (session.status !== 'live') throw new EduMaxError('edumax/live-not-live', 'Giáo viên chưa bắt đầu buổi học.');
    const presence = await enterLiveLobby(session.id);
    if (profile.role === 'student' && !presence.attendancePhoto) {
      throw new EduMaxError('edumax/live-attendance-required', 'Hãy chụp ảnh điểm danh bằng camera trước khi vào lớp.');
    }
    if (profile.role === 'student' && session.admissionMode === 'manual' && !['admitted', 'joined'].includes(presence.status)) {
      throw new EduMaxError('edumax/live-waiting-admission', 'Hãy chờ giáo viên duyệt vào lớp.');
    }
    const secret = await loadLiveSessionSecret(session.id);
    if (profile.role === 'student' && presence.status !== 'joined') {
      await updateDoc(doc(db, 'liveSessionPresence', livePresenceId(session.id, profile.id)), {
        status: 'joined',
        updatedAt: serverTimestamp(),
      });
    }
    return { session, joinUrl: secret.joinUrl };
  });
}

async function loadLivePresence(sessionId) {
  return guard(async () => {
    const id = cleanScheduleId(sessionId, 80, 'Mã buổi học', true);
    const rows = await queryData(query(collection(db, 'liveSessionPresence'), where('sessionId', '==', id)));
    return rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  });
}

async function setLivePresenceStatus(sessionId, uid, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['admitted', 'rejected', 'waiting'].includes(status)) throw new EduMaxError('edumax/live-presence-status', 'Trạng thái duyệt học sinh chưa hợp lệ.');
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const id = livePresenceId(session.id, cleanLiveText(uid, 128, 'Mã học sinh', true));
    const existing = await getData(doc(db, 'liveSessionPresence', id));
    if (!existing) throw new EduMaxError('edumax/live-presence-not-found', 'Học sinh chưa vào sảnh chờ.');
    await updateDoc(doc(db, 'liveSessionPresence', id), { status, updatedAt: serverTimestamp() });
    return { ...existing, status, updatedBy: profile.id };
  });
}


async function submitLiveAttendance(sessionId, photoDataUrl) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (profile.role !== 'student') throw new EduMaxError('edumax/live-attendance-role', 'Chỉ học sinh mới chụp ảnh điểm danh.');
    const photo = String(photoDataUrl || '');
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 350000) {
      throw new EduMaxError('edumax/live-attendance-photo', 'Ảnh điểm danh chưa hợp lệ hoặc quá lớn.');
    }
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData);
    const existing = await enterLiveLobby(session.id);
    const data = {
      status: existing.status === 'joined' ? 'joined' : 'waiting',
      attendanceStatus: 'pending',
      attendancePhoto: photo,
      attendanceAt: serverTimestamp(),
      attendanceVerifiedBy: '',
      attendanceVerifiedAt: null,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(doc(db, 'liveSessionPresence', livePresenceId(session.id, profile.id)), data);
    return { ...existing, ...data, attendanceAt: Date.now(), updatedAt: Date.now() };
  });
}

async function verifyLiveAttendance(sessionId, uid, status) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!['present', 'absent'].includes(status)) throw new EduMaxError('edumax/live-attendance-status', 'Trạng thái điểm danh chưa hợp lệ.');
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const id = livePresenceId(session.id, cleanLiveText(uid, 128, 'Mã học sinh', true));
    const existing = await getData(doc(db, 'liveSessionPresence', id));
    if (!existing) throw new EduMaxError('edumax/live-presence-not-found', 'Học sinh chưa vào sảnh chờ.');
    await updateDoc(doc(db, 'liveSessionPresence', id), {
      attendanceStatus: status,
      attendanceVerifiedBy: profile.id,
      attendanceVerifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...existing, attendanceStatus: status, attendanceVerifiedBy: profile.id };
  });
}

async function saveLiveRecording(sessionId, recordingUrl) {
  return guard(async () => {
    const profile = requireApprovedUser();
    const session = await loadLiveSession(sessionId);
    const classData = await getClassOrThrow(session.classId);
    await assertLiveClassAccess(classData, { write: true });
    const url = cleanHttpsUrl(recordingUrl, 'Link bản ghi buổi học');
    await updateDoc(doc(db, 'liveSessions', session.id), {
      recordingUrl: url,
      recordingStatus: url ? 'available' : (session.recordingRequired ? 'pending' : 'not_required'),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    });
    return loadLiveSession(session.id);
  });
}

async function uploadLiveDocumentToCloudinary(blob, fileName, cloud, preset) {
  if (!cloud || !preset) throw new EduMaxError('edumax/live-storage-config', 'Chưa cấu hình Cloudinary để lưu tài liệu trình chiếu. Hãy nhập Cloud name và Upload preset Unsigned.');
  const fd = new FormData();
  fd.append('file', blob, fileName);
  fd.append('upload_preset', preset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/auto/upload`, { method: 'POST', body: fd });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.secure_url) throw new EduMaxError('edumax/live-storage-upload', (json.error && json.error.message) || 'Không tải được tài liệu trình chiếu lên kho lưu trữ.');
  return json.secure_url;
}

async function convertAndUploadLiveDocument(file, options = {}) {
  return guard(async () => {
    const profile = requireApprovedUser();
    if (!isAdminEmail(currentUser) && !['teacher', 'unit'].includes(profile.role)) {
      throw new EduMaxError('edumax/live-scope', 'Chỉ giáo viên, đơn vị hoặc quản trị mới tải tài liệu trình chiếu.');
    }
    if (!file) throw new EduMaxError('edumax/live-file', 'Chưa chọn tài liệu trình chiếu.');
    if (file.size > 50 * 1024 * 1024) throw new EduMaxError('edumax/live-file-size', 'Tài liệu trình chiếu tối đa 50MB.');
    const name = String(file.name || 'tai-lieu');
    const ext = (name.split('.').pop() || '').toLowerCase();
    const officeExts = ['pptx', 'ppt', 'docx', 'doc', 'xlsx', 'xls', 'odp', 'odt', 'ods'];
    const directExts = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
    if (!officeExts.includes(ext) && !directExts.includes(ext)) {
      throw new EduMaxError('edumax/live-file-type', 'Hãy chọn PowerPoint, Word, Excel, PDF hoặc ảnh.');
    }
    let blob = file;
    let outName = name;
    let converted = false;
    if (officeExts.includes(ext)) {
      const converterUrl = String(options.converterUrl || '').trim().replace(/\/$/, '');
      if (!/^https:\/\//.test(converterUrl)) {
        throw new EduMaxError('edumax/live-converter-config', 'Chưa cấu hình máy chủ chuyển đổi Office. Hãy nhập URL worker chuyển đổi HTTPS rồi thử lại.');
      }
      const token = await currentUser.getIdToken();
      const fd = new FormData();
      fd.append('file', file, name);
      const response = await fetch(`${converterUrl}/convert`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new EduMaxError('edumax/live-convert-failed', json.error || 'Máy chủ chuyển đổi Office không xử lý được file này.');
      }
      blob = await response.blob();
      outName = name.replace(/\.[^.]+$/, '') + '.pdf';
      converted = true;
    }
    const url = await uploadLiveDocumentToCloudinary(blob, outName, String(options.cloud || '').trim(), String(options.preset || '').trim());
    return { url, title: name.replace(/\.[^.]+$/, ''), converted };
  });
}

function watchLiveSession(sessionId, onData, onError) {
  const id = cleanScheduleId(sessionId, 80, 'Mã buổi học', true);
  return onSnapshot(doc(db, 'liveSessions', id), (snap) => {
    onData(snap.exists() ? normalizeLiveSession(snapData(snap)) : null);
  }, (error) => { if (onError) onError(error); });
}

function watchLivePresence(sessionId, onData, onError) {
  const id = cleanScheduleId(sessionId, 80, 'Mã buổi học', true);
  return onSnapshot(query(collection(db, 'liveSessionPresence'), where('sessionId', '==', id)), (snap) => {
    onData(snap.docs.map(snapData).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi')));
  }, (error) => { if (onError) onError(error); });
}

function watchMyLivePresence(sessionId, onData, onError) {
  const profile = requireApprovedUser();
  const id = livePresenceId(cleanScheduleId(sessionId, 80, 'Mã buổi học', true), profile.id);
  return onSnapshot(doc(db, 'liveSessionPresence', id), (snap) => {
    onData(snap.exists() ? snapData(snap) : null);
  }, (error) => { if (onError) onError(error); });
}


// ============================================================================
// KHO LUYỆN ĐỀ — metadata đọc từ Firestore, câu hỏi/đáp án/attempt chỉ qua
// Vercel Function /api/practice-exam (server Admin). Client không đọc trực
// tiếp practiceQuestions, practiceQuestionKeys hoặc practiceAttempts.
// Tất cả đề trong bản này miễn phí; chưa triển khai PRO/thanh toán.
// ============================================================================

const PRACTICE_STATUSES = ['draft', 'approved', 'published', 'hidden'];
const PRACTICE_EXAM_TYPES = ['official', 'illustrative', 'province_mock', 'school_mock', 'sample', 'other'];

function practiceStaffProfile() {
  const profile = requireApprovedUser();
  if (!isAdminEmail(currentUser) && !['admin', 'unit', 'teacher'].includes(profile.role)) {
    throw new EduMaxError('edumax/practice-staff-only', 'Chỉ giáo viên, đơn vị hoặc quản trị mới quản lý kho luyện đề.');
  }
  return profile;
}

function practiceCleanTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',');
  return [...new Set(list.map((tag) => cleanScheduleText(tag, 60, 'Thẻ tài liệu')).filter(Boolean))].slice(0, 12);
}

function practiceStatus(value, fallback = 'draft') {
  const status = cleanScheduleText(value || fallback, 24, 'Trạng thái', true);
  if (!PRACTICE_STATUSES.includes(status)) throw new EduMaxError('edumax/practice-status', 'Trạng thái kho luyện đề chưa hợp lệ.');
  return status;
}

function practiceExamType(value) {
  const type = cleanScheduleText(value || 'other', 32, 'Loại đề', true);
  if (!PRACTICE_EXAM_TYPES.includes(type)) throw new EduMaxError('edumax/practice-exam-type', 'Loại đề chưa hợp lệ.');
  return type;
}

function practiceYear(value) {
  const year = Number(value || new Date().getFullYear());
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new EduMaxError('edumax/practice-year', 'Năm đề chưa hợp lệ.');
  return year;
}

function practiceUnitId(input, existing, profile) {
  const unitId = cleanScheduleId(
    input.unitId != null ? input.unitId : (existing ? existing.unitId : (isAdminEmail(currentUser) ? '' : profile.unitId)),
    64,
    'Mã đơn vị',
  );
  if (!isAdminEmail(currentUser) && unitId !== profile.unitId) {
    throw new EduMaxError('edumax/practice-scope', 'Bạn chỉ quản lý kho luyện đề trong đơn vị của mình.');
  }
  if (existing && unitId !== existing.unitId) {
    throw new EduMaxError('edumax/practice-scope', 'Không chuyển bộ tài liệu/cấu trúc đề sang đơn vị khác.');
  }
  return unitId;
}

function assertPracticeMetadataWrite(existing, profile) {
  if (!existing || isAdminEmail(currentUser) || profile.role === 'admin') return;
  if (profile.role === 'unit' && existing.unitId === profile.unitId) return;
  if (profile.role === 'teacher' && existing.createdBy === profile.id && existing.unitId === profile.unitId) return;
  throw new EduMaxError('edumax/practice-scope', 'Bạn không có quyền sửa nội dung kho luyện đề này.');
}

async function loadPracticeCatalog() {
  return guard(async () => {
    const profile = requireApprovedUser();
    const collections = ['practiceSets', 'practiceExams', 'examBlueprints'];
    const loadCollection = async (name) => {
      const byId = new Map();
      const add = (rows) => (rows || []).forEach((row) => byId.set(row.id, row));
      if (isAdminEmail(currentUser) || profile.role === 'admin') {
        add(await queryData(collection(db, name)));
      } else {
        for (const status of ['approved', 'published']) {
          add(await queryData(query(collection(db, name), where('status', '==', status))).catch(() => []));
        }
        if (profile.role === 'unit') {
          add(await queryData(query(collection(db, name), where('unitId', '==', profile.unitId))).catch(() => []));
        } else if (profile.role === 'teacher') {
          add(await queryData(query(collection(db, name), where('createdBy', '==', profile.id))).catch(() => []));
        }
      }
      return [...byId.values()]
        .filter((row) => ['approved', 'published'].includes(row.status)
          || isAdminEmail(currentUser)
          || profile.role === 'admin'
          || (profile.role === 'unit' && row.unitId === profile.unitId)
          || (profile.role === 'teacher' && row.createdBy === profile.id))
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
          || String(a.title || a.name || '').localeCompare(String(b.title || b.name || ''), 'vi'));
    };
    const [sets, exams, blueprints] = await Promise.all(collections.map(loadCollection));
    return { sets, exams, blueprints, practiceSets: sets, practiceExams: exams, examBlueprints: blueprints };
  });
}

async function savePracticeSet(input = {}) {
  return guard(async () => {
    const profile = practiceStaffProfile();
    const id = cleanScheduleId(input.id || randomId('pset'), 64, 'Mã bộ tài liệu', true);
    const existing = input.id ? await getData(doc(db, 'practiceSets', id)).catch(() => null) : null;
    assertPracticeMetadataWrite(existing, profile);
    const data = {
      title: cleanScheduleText(input.title, 200, 'Tên bộ tài liệu', true),
      description: cleanScheduleText(input.description, 1000, 'Mô tả bộ tài liệu'),
      subjectId: cleanScheduleId(input.subjectId, 64, 'Mã môn', true),
      subjectName: cleanScheduleText(input.subjectName, 120, 'Tên môn', true),
      gradeLevel: cleanScheduleText(input.gradeLevel || 'Lớp 12', 40, 'Khối lớp', true),
      examType: practiceExamType(input.examType),
      year: practiceYear(input.year),
      tags: practiceCleanTags(input.tags),
      status: practiceStatus(input.status, existing ? existing.status : 'draft'),
      isFree: true,
      isPro: false,
      examCount: Math.max(0, Math.min(1000, Number(input.examCount != null ? input.examCount : (existing ? existing.examCount : 0)) || 0)),
      freeCount: Math.max(0, Math.min(1000, Number(input.freeCount != null ? input.freeCount : (existing ? existing.freeCount : 0)) || 0)),
      proCount: 0,
      order: Math.max(0, Math.min(9999, Number(input.order != null ? input.order : (existing ? existing.order : 0)) || 0)),
      unitId: practiceUnitId(input, existing, profile),
      ownerId: existing ? existing.ownerId : profile.id,
      createdBy: existing ? existing.createdBy : profile.id,
      createdAt: existing ? Timestamp.fromMillis(toMillis(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    await setDoc(doc(db, 'practiceSets', id), data);
    return { id, ...data, createdAt: toMillis(existing && existing.createdAt) || Date.now(), updatedAt: Date.now() };
  });
}

function cleanBlueprintSections(sections) {
  if (!Array.isArray(sections) || !sections.length || sections.length > 12) {
    throw new EduMaxError('edumax/practice-blueprint', 'Cấu trúc đề cần từ 1 đến 12 phần.');
  }
  const seen = new Set();
  return sections.map((section, index) => {
    const key = cleanScheduleId(section && section.key, 64, `Mã phần ${index + 1}`, true);
    if (seen.has(key)) throw new EduMaxError('edumax/practice-blueprint', 'Mã phần trong cấu trúc đề bị trùng.');
    seen.add(key);
    const type = cleanScheduleText(section && section.type, 24, `Dạng câu phần ${index + 1}`, true);
    if (!['D1', 'D2', 'D3', 'essay'].includes(type)) {
      throw new EduMaxError('edumax/practice-blueprint', 'Dạng câu chỉ gồm D1, D2, D3 hoặc essay.');
    }
    const count = Number(section && section.count);
    const pointsEach = Number(section && section.pointsEach);
    if (!Number.isInteger(count) || count < 1 || count > 100 || !(pointsEach > 0) || pointsEach > 10) {
      throw new EduMaxError('edumax/practice-blueprint', 'Số câu hoặc điểm mỗi câu trong cấu trúc đề chưa hợp lệ.');
    }
    return {
      key,
      label: cleanScheduleText(section && section.label, 120, `Tên phần ${index + 1}`, true),
      type,
      count,
      pointsEach,
      orientation: cleanScheduleId(section && section.orientation, 64, `Định hướng phần ${index + 1}`),
    };
  });
}

function cleanBlueprintOrientations(orientations) {
  const list = Array.isArray(orientations) ? orientations : [];
  if (list.length > 4) throw new EduMaxError('edumax/practice-blueprint', 'Cấu trúc đề tối đa 4 định hướng.');
  const seen = new Set();
  return list.map((item, index) => {
    const key = cleanScheduleId(item && item.key, 64, `Mã định hướng ${index + 1}`, true);
    if (seen.has(key)) throw new EduMaxError('edumax/practice-blueprint', 'Mã định hướng bị trùng.');
    seen.add(key);
    return { key, label: cleanScheduleText(item && item.label, 120, `Tên định hướng ${index + 1}`, true) };
  });
}

function blueprintTotalScore(sections, orientations) {
  if (!orientations.length) return sections.reduce((sum, section) => sum + section.count * section.pointsEach, 0);
  return Math.max(...orientations.map((orientation) => sections
    .filter((section) => !section.orientation || section.orientation === orientation.key)
    .reduce((sum, section) => sum + section.count * section.pointsEach, 0)));
}

async function saveExamBlueprint(input = {}) {
  return guard(async () => {
    const profile = practiceStaffProfile();
    const id = cleanScheduleId(input.id || randomId('bp'), 64, 'Mã cấu trúc đề', true);
    const existing = input.id ? await getData(doc(db, 'examBlueprints', id)).catch(() => null) : null;
    assertPracticeMetadataWrite(existing, profile);
    const sections = cleanBlueprintSections(input.sections);
    const orientations = cleanBlueprintOrientations(input.orientations);
    const orientationKeys = new Set(orientations.map((item) => item.key));
    if (sections.some((section) => section.orientation && !orientationKeys.has(section.orientation))) {
      throw new EduMaxError('edumax/practice-blueprint', 'Phần định hướng chưa có trong danh sách định hướng.');
    }
    const totalScore = Math.round(blueprintTotalScore(sections, orientations) * 100) / 100;
    if (Math.abs(totalScore - 10) > 0.001) {
      throw new EduMaxError('edumax/practice-blueprint', `Tổng điểm cấu trúc đề phải bằng 10, hiện là ${totalScore}.`);
    }
    const durationMin = Number(input.durationMin);
    if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) {
      throw new EduMaxError('edumax/practice-blueprint', 'Thời gian làm bài phải từ 1 đến 600 phút.');
    }
    const data = {
      name: cleanScheduleText(input.name || input.title, 200, 'Tên cấu trúc đề', true),
      subjectId: cleanScheduleId(input.subjectId, 64, 'Mã môn', true),
      subjectName: cleanScheduleText(input.subjectName, 120, 'Tên môn', true),
      year: practiceYear(input.year),
      durationMin,
      totalScore,
      sections,
      orientations,
      scoringText: cleanScheduleText(input.scoringText, 500, 'Mô tả thang điểm'),
      status: practiceStatus(input.status, existing ? existing.status : 'draft'),
      isFree: true,
      isPro: false,
      order: Math.max(0, Math.min(9999, Number(input.order != null ? input.order : (existing ? existing.order : 0)) || 0)),
      unitId: practiceUnitId(input, existing, profile),
      ownerId: existing ? existing.ownerId : profile.id,
      createdBy: existing ? existing.createdBy : profile.id,
      createdAt: existing ? Timestamp.fromMillis(toMillis(existing.createdAt) || Date.now()) : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: profile.id,
    };
    await setDoc(doc(db, 'examBlueprints', id), data);
    return { id, ...data, createdAt: toMillis(existing && existing.createdAt) || Date.now(), updatedAt: Date.now() };
  });
}

async function callPracticeApi(action, payload = {}) {
  return guard(async () => {
    requireApprovedUser();
    const cleanAction = cleanScheduleText(action, 64, 'Thao tác luyện đề', true);
    const token = await requireUser().getIdToken();
    let response;
    try {
      response = await fetch('/api/practice-exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: cleanAction, ...(payload || {}) }),
      });
    } catch (error) {
      throw new EduMaxError('edumax/practice-network', 'Không kết nối được máy chủ luyện đề. Hãy kiểm tra mạng rồi thử lại.', error);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) {
      throw new EduMaxError(
        data.code || 'edumax/practice-api',
        data.message || 'Máy chủ luyện đề chưa xử lý được yêu cầu. Hãy thử lại sau.',
      );
    }
    return data.result != null ? data.result : data;
  });
}

async function callExamCenterApi(action, payload = {}) {
  return guard(async () => {
    requireApprovedUser();
    const token = await requireUser().getIdToken();
    let response;
    try {
      response = await fetch('/api/exam-center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...(payload || {}) }),
      });
    } catch (error) {
      throw new EduMaxError('edumax/exam-center-network', 'Không kết nối được máy chủ Đề thi/Đợt thi.', error);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) {
      /* 26/12/2026 (sửa lưu đề): lỗi máy chủ phải nêu rõ HTTP status + bước
         (kiểu sửa 502 đợt xóa tài khoản) — trước đây chỉ có câu chung nên
         người bấm "Lưu lên máy chủ" không biết hỏng ở bước nào. */
      const http = ' (HTTP ' + response.status + ', bước ' + action + ')';
      const msg = data.message ? (data.message + http) : ('Máy chủ Đề thi/Đợt thi chưa xử lý được yêu cầu ở bước ' + action + http + '. Hãy thử lại sau.');
      throw new EduMaxError(data.code || 'edumax/exam-center-api', msg);
    }
    return data;
  });
}

/* ----- Bảng vàng người học (26/12/2026) -----
 * loadGoldBoard() là công khai: khách chưa đăng nhập vẫn xem được bảng
 * (tên che bớt). Chỉ gắn Bearer khi đã đăng nhập; token hết hạn thì gọi
 * không token để máy chủ trả bảng ở chế độ khách. Các action còn lại đi
 * qua callExamCenterApi (yêu cầu đăng nhập + hồ sơ đã duyệt như cũ). */
async function loadGoldBoard() {
  return guard(async () => {
    let token = '';
    try { if (currentUser) token = await currentUser.getIdToken(); } catch (_) { token = ''; }
    let response;
    try {
      response = await fetch('/api/exam-center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'goldBoard' }),
      });
    } catch (error) {
      throw new EduMaxError('edumax/gold-network', 'Không tải được Bảng vàng người học.', error);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new EduMaxError(data.code || 'edumax/gold-api', data.message || 'Máy chủ chưa tải được Bảng vàng người học.');
    return data;
  });
}
async function goldCheckin() { return callExamCenterApi('goldCheckin'); }
async function goldCompleteMaterial(materialId) { return callExamCenterApi('goldCompleteMaterial', { materialId }); }
async function goldMarkGoodQuestion(threadId, messageId) { return callExamCenterApi('goldMarkGoodQuestion', { threadId, messageId }); }
async function goldRedeemVoucher() { return callExamCenterApi('goldRedeemVoucher'); }
async function goldVipExams() { return callExamCenterApi('goldVipExams'); }
async function goldUseVoucher(examId) { return callExamCenterApi('goldUseVoucher', { examId }); }
async function goldSetVip(exam, vip) { return callExamCenterApi('goldSetVip', { exam, vip: vip === true }); }

/* ----- Xuất bản đề v2 lên máy chủ (Đợt 1, 26/12/2026) -----
 * v2PublishExam: gửi toàn bộ đề local lên server; server tách đáp án rồi
 * mới lưu (bản public vào exams/{id}, khóa đáp án vào examCenterKeys/{id}).
 * v2ListMyExams: đề của mình đã xuất bản (cần đăng nhập). v2ListPublishedExams:
 * công khai như loadGoldBoard — khách chưa đăng nhập cũng xem được danh sách
 * đề đã xuất bản (chỉ meta, không đáp án). v2ListMyAssignments (26/12/2026,
 * luồng gỡ Kỳ thi): buổi giao đề của người xem — học sinh chỉ thấy đề giao
 * cho mình, giáo viên thấy đề mình giao, quản trị thấy tất cả; cần đăng nhập.
 * v2CreateAssignment (26/12/2026, luồng sửa lưu đề): tạo buổi giao đề trên
 * máy chủ — wizard bước 4 gọi sau khi lưu local; server cần đề đã lưu lên
 * máy chủ (exams/{id}) nên đề chưa xuất bản thì server trả 404 rõ ràng. */
async function v2PublishExam(exam) { return callExamCenterApi('v2PublishExam', { exam }); }
async function v2ListMyExams() { return callExamCenterApi('v2ListMyExams'); }
async function v2ListMyAssignments() { return callExamCenterApi('v2ListMyAssignments'); }
async function v2CreateAssignment(payload) { return callExamCenterApi('v2CreateAssignment', payload || {}); }
async function v2ListPublishedExams() {
  return guard(async () => {
    let token = '';
    try { if (currentUser) token = await currentUser.getIdToken(); } catch (_) { token = ''; }
    let response;
    try {
      response = await fetch('/api/exam-center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'v2ListPublishedExams' }),
      });
    } catch (error) {
      throw new EduMaxError('edumax/exam-publish-network', 'Không tải được danh sách đề đã xuất bản.', error);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new EduMaxError(data.code || 'edumax/exam-publish-api', data.message || 'Máy chủ chưa tải được danh sách đề đã xuất bản.');
    return data;
  });
}

function practiceArgObject(first, second, key) {
  if (first && typeof first === 'object' && !Array.isArray(first)) return first;
  return { [key]: first, ...(second && typeof second === 'object' ? second : {}) };
}

async function startPracticeAttempt(examId, orientation = '') {
  const payload = practiceArgObject(examId, typeof orientation === 'object' ? orientation : { orientation }, 'examId');
  return callPracticeApi('start', payload);
}

async function resumePracticeAttempt(attemptId) {
  return callPracticeApi('resume', practiceArgObject(attemptId, null, 'attemptId'));
}

async function savePracticeAnswers(attemptId, answers = {}, options = {}) {
  const payload = attemptId && typeof attemptId === 'object'
    ? attemptId
    : { attemptId, answers, ...(options || {}) };
  return callPracticeApi('save', payload);
}

async function submitPracticeAttempt(attemptId, answers, options = {}) {
  const payload = attemptId && typeof attemptId === 'object'
    ? attemptId
    : { attemptId, ...(answers != null ? { answers } : {}), ...(options || {}) };
  return callPracticeApi('submit', payload);
}

async function importPracticeExam(payload = {}) {
  practiceStaffProfile();
  return callPracticeApi('importExam', payload);
}

async function deletePracticeExam(examId) {
  practiceStaffProfile();
  return callPracticeApi('deleteExam', practiceArgObject(examId, null, 'examId'));
}

function practiceQuestionDocId(uid, questionId) {
  return `${uid}_${questionId}`;
}

async function toggleSavedQuestion(questionId, examId = '') {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const cleanQuestionId = cleanScheduleId(questionId, 128, 'Mã câu hỏi', true);
    const cleanExamId = cleanScheduleId(examId, 64, 'Mã đề');
    const id = practiceQuestionDocId(profile.id, cleanQuestionId);
    const ref = doc(db, 'savedQuestions', id);
    const existing = await getData(ref).catch(() => null);
    if (existing) {
      await deleteDoc(ref);
      return { id, questionId: cleanQuestionId, examId: cleanExamId, saved: false };
    }
    const data = {
      uid: profile.id,
      questionId: cleanQuestionId,
      examId: cleanExamId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, data);
    return { id, ...data, createdAt: Date.now(), updatedAt: Date.now(), saved: true };
  });
}

async function loadSavedQuestionIds() {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const rows = await queryData(query(collection(db, 'savedQuestions'), where('uid', '==', profile.id)));
    return rows.map((row) => row.questionId).filter(Boolean);
  });
}

async function reportPracticeQuestion(questionId, examId, reason) {
  return guard(async () => {
    const profile = requireApprovedStudent();
    const payload = questionId && typeof questionId === 'object'
      ? questionId
      : { questionId, examId, reason };
    const cleanQuestionId = cleanScheduleId(payload.questionId, 128, 'Mã câu hỏi', true);
    const cleanExamId = cleanScheduleId(payload.examId, 64, 'Mã đề');
    const cleanReason = cleanScheduleText(payload.reason, 1000, 'Nội dung báo lỗi', true);
    const id = randomId('qreport');
    const data = {
      uid: profile.id,
      questionId: cleanQuestionId,
      examId: cleanExamId,
      reason: cleanReason,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'questionReports', id), data);
    return { id, ...data, createdAt: Date.now(), updatedAt: Date.now() };
  });
}

function practiceSection(key, label, type, count, pointsEach, orientation = '') {
  return { key, label, type, count, pointsEach, orientation };
}

function practiceDefaultBlueprints() {
  const year = new Date().getFullYear();
  const common = { year, status: 'published', unitId: '' };
  return [
    { ...common, id: 'bp-ngu-van', subjectId: 'ngu-van', subjectName: 'Ngữ văn', name: 'Cấu trúc Ngữ văn tốt nghiệp THPT', durationMin: 120, orientations: [], scoringText: 'Đọc hiểu 4 điểm · Viết 6 điểm · Tổng 10 điểm', sections: [practiceSection('doc-hieu', 'Đọc hiểu', 'essay', 1, 4), practiceSection('viet', 'Viết', 'essay', 1, 6)] },
    { ...common, id: 'bp-toan', subjectId: 'toan', subjectName: 'Toán', name: 'Cấu trúc Toán tốt nghiệp THPT', durationMin: 90, orientations: [], scoringText: '12 câu × 0,25 · 4 câu đúng/sai × tối đa 1 · 6 câu × 0,5 · Tổng 10 điểm', sections: [practiceSection('phan-1', 'Phần I', 'D1', 12, 0.25), practiceSection('phan-2', 'Phần II', 'D2', 4, 1), practiceSection('phan-3', 'Phần III', 'D3', 6, 0.5)] },
    ...[
      ['bp-vat-li', 'vat-li', 'Vật lí'],
      ['bp-hoa-hoc', 'hoa-hoc', 'Hóa học'],
      ['bp-sinh-hoc', 'sinh-hoc', 'Sinh học'],
    ].map(([id, subjectId, subjectName]) => ({ ...common, id, subjectId, subjectName, name: `Cấu trúc ${subjectName} tốt nghiệp THPT`, durationMin: 50, orientations: [], scoringText: '18 câu × 0,25 · 4 câu đúng/sai × tối đa 1 · 6 câu × 0,25 · Tổng 10 điểm', sections: [practiceSection('phan-1', 'Phần I', 'D1', 18, 0.25), practiceSection('phan-2', 'Phần II', 'D2', 4, 1), practiceSection('phan-3', 'Phần III', 'D3', 6, 0.25)] })),
    ...[
      ['bp-lich-su', 'lich-su', 'Lịch sử'],
      ['bp-dia-li', 'dia-li', 'Địa lí'],
      ['bp-gdktpl', 'gdktpl', 'Giáo dục kinh tế và pháp luật'],
    ].map(([id, subjectId, subjectName]) => ({ ...common, id, subjectId, subjectName, name: `Cấu trúc ${subjectName} tốt nghiệp THPT`, durationMin: 50, orientations: [], scoringText: '24 câu × 0,25 · 4 câu đúng/sai × tối đa 1 · Tổng 10 điểm', sections: [practiceSection('phan-1', 'Phần I', 'D1', 24, 0.25), practiceSection('phan-2', 'Phần II', 'D2', 4, 1)] })),
    { ...common, id: 'bp-tin-hoc', subjectId: 'tin-hoc', subjectName: 'Tin học', name: 'Cấu trúc Tin học tốt nghiệp THPT', durationMin: 50, orientations: [{ key: 'cs', label: 'KHMT' }, { key: 'ud', label: 'THUD' }], scoringText: '24 câu × 0,25 · 4 câu đúng/sai × tối đa 1 · Tổng 10 điểm', sections: [practiceSection('phan-1', 'Phần I', 'D1', 24, 0.25), practiceSection('phan-2-chung', 'P2 – Chung', 'D2', 2, 1), practiceSection('phan-2-khmt', 'KHMT', 'D2', 2, 1, 'cs'), practiceSection('phan-2-thud', 'THUD', 'D2', 2, 1, 'ud')] },
    { ...common, id: 'bp-cong-nghe', subjectId: 'cong-nghe', subjectName: 'Công nghệ', name: 'Cấu trúc Công nghệ tốt nghiệp THPT', durationMin: 50, orientations: [{ key: 'industry', label: 'Công nghiệp' }, { key: 'agriculture', label: 'Nông nghiệp' }], scoringText: '24 câu × 0,25 · 4 câu đúng/sai × tối đa 1 · Tổng 10 điểm', sections: [practiceSection('phan-1', 'Phần I', 'D1', 24, 0.25), practiceSection('phan-2-chung', 'P2 – Chung', 'D2', 2, 1), practiceSection('phan-2-cong-nghiep', 'Công nghiệp', 'D2', 2, 1, 'industry'), practiceSection('phan-2-nong-nghiep', 'Nông nghiệp', 'D2', 2, 1, 'agriculture')] },
    { ...common, id: 'bp-ngoai-ngu', subjectId: 'ngoai-ngu', subjectName: 'Ngoại ngữ', name: 'Cấu trúc Ngoại ngữ tốt nghiệp THPT', durationMin: 50, orientations: [], scoringText: '40 câu × 0,25 · Tổng 10 điểm (admin chỉnh theo cấu trúc Bộ công bố từng năm)', sections: [practiceSection('phan-1', 'Phần I', 'D1', 40, 0.25)] },
  ];
}

function sampleD1(subjectName, topic, index, sectionKey, points) {
  const correct = ['A', 'B', 'C', 'D'][index % 4];
  const options = ['Phương án mẫu 1', 'Phương án mẫu 2', 'Phương án mẫu 3', 'Phương án mẫu 4'];
  options[index % 4] = `Đáp án mẫu đúng ${index + 1}`;
  return {
    id: `${sectionKey}-d1-${index + 1}`,
    type: 'D1',
    section: sectionKey,
    sectionKey,
    orientation: '',
    stem: `[Đề mẫu EduMax] ${subjectName} – ${topic}, câu ${index + 1}: Chọn phương án đúng theo dữ kiện mẫu ${index + 1}.`,
    options,
    answer: correct,
    explanation: `Lời giải mẫu: phương án ${correct} đúng theo dữ kiện của câu mẫu ${index + 1}.`,
    points,
    cognitiveLevel: 'know',
    sourceLabel: 'Đề mẫu EduMax',
  };
}

function sampleD2(subjectName, topic, index, sectionKey, orientation = '') {
  const answer = [index % 2 === 0, true, index % 3 !== 0, false];
  return {
    id: `${sectionKey}-d2-${index + 1}`,
    type: 'D2',
    section: sectionKey,
    sectionKey,
    orientation,
    stem: `[Đề mẫu EduMax] ${subjectName} – ${topic}, câu đúng/sai ${index + 1}: Xét tính đúng/sai của các ý sau.`,
    statements: [
      `Ý a mẫu ${index + 1} về ${topic}.`,
      `Ý b mẫu ${index + 1} về ${topic}.`,
      `Ý c mẫu ${index + 1} về ${topic}.`,
      `Ý d mẫu ${index + 1} về ${topic}.`,
    ],
    answer,
    explanation: 'Lời giải mẫu: đối chiếu từng ý với dữ kiện đã cho trong câu mẫu.',
    points: 1,
    cognitiveLevel: 'understand',
    sourceLabel: 'Đề mẫu EduMax',
  };
}

function sampleD3(subjectName, topic, index, sectionKey, points) {
  const value = index + 2;
  return {
    id: `${sectionKey}-d3-${index + 1}`,
    type: 'D3',
    section: sectionKey,
    sectionKey,
    orientation: '',
    stem: `[Đề mẫu EduMax] ${subjectName} – ${topic}, câu trả lời ngắn ${index + 1}: Tính ${value} + ${index + 1}.`,
    answer: String(value + index + 1),
    accepted: [String(value + index + 1)],
    explanation: `Lời giải mẫu: ${value} + ${index + 1} = ${value + index + 1}.`,
    points,
    cognitiveLevel: 'apply',
    sourceLabel: 'Đề mẫu EduMax',
  };
}

function practiceSampleExams() {
  const year = new Date().getFullYear();
  const tinTopics = ['máy tính và xã hội tri thức', 'mạng máy tính', 'cơ sở dữ liệu', 'lập trình', 'an toàn thông tin', 'trí tuệ nhân tạo'];
  const toanTopics = ['hàm số', 'mũ và lôgarit', 'nguyên hàm', 'hình học không gian', 'xác suất', 'tọa độ trong không gian'];
  const vatLiTopics = ['dao động', 'sóng', 'điện xoay chiều', 'từ trường', 'vật lí nhiệt', 'vật lí hạt nhân'];
  return [
    {
      set: { id: 'set-mau-tin-hoc', title: 'Bộ đề mẫu Tin học', description: 'Đề mẫu EduMax để kiểm tra luồng luyện đề và định hướng KHMT/THUD.', subjectId: 'tin-hoc', subjectName: 'Tin học', gradeLevel: 'Lớp 12', examType: 'sample', year, tags: ['Lớp 12', 'Đề mẫu'], status: 'published', examCount: 1, freeCount: 1, unitId: '' },
      exam: { id: 'exam-mau-tin-hoc', setId: 'set-mau-tin-hoc', blueprintId: 'bp-tin-hoc', title: 'Đề mẫu EduMax – Tin học', description: 'Đề mẫu tự soạn, không phải đề chính thức.', subjectId: 'tin-hoc', subjectName: 'Tin học', gradeLevel: 'Lớp 12', examType: 'sample', year, examCode: 'MAU-TIN', durationMin: 50, status: 'published', isFree: true, isPro: false, sourceLabel: 'Đề mẫu EduMax', unitId: '' },
      questions: [
        ...Array.from({ length: 24 }, (_, i) => sampleD1('Tin học', tinTopics[i % tinTopics.length], i, 'phan-1', 0.25)),
        ...Array.from({ length: 2 }, (_, i) => sampleD2('Tin học', 'phần chung', i, 'phan-2-chung')),
        ...Array.from({ length: 2 }, (_, i) => sampleD2('Tin học', 'Khoa học máy tính', i, 'phan-2-khmt', 'cs')),
        ...Array.from({ length: 2 }, (_, i) => sampleD2('Tin học', 'Tin học ứng dụng', i, 'phan-2-thud', 'ud')),
      ],
    },
    {
      set: { id: 'set-mau-toan', title: 'Bộ đề mẫu Toán', description: 'Đề mẫu EduMax để kiểm tra D1, D2 và D3.', subjectId: 'toan', subjectName: 'Toán', gradeLevel: 'Lớp 12', examType: 'sample', year, tags: ['Lớp 12', 'Đề mẫu'], status: 'published', examCount: 1, freeCount: 1, unitId: '' },
      exam: { id: 'exam-mau-toan', setId: 'set-mau-toan', blueprintId: 'bp-toan', title: 'Đề mẫu EduMax – Toán', description: 'Đề mẫu tự soạn, không phải đề chính thức.', subjectId: 'toan', subjectName: 'Toán', gradeLevel: 'Lớp 12', examType: 'sample', year, examCode: 'MAU-TOAN', durationMin: 90, status: 'published', isFree: true, isPro: false, sourceLabel: 'Đề mẫu EduMax', unitId: '' },
      questions: [
        ...Array.from({ length: 12 }, (_, i) => sampleD1('Toán', toanTopics[i % toanTopics.length], i, 'phan-1', 0.25)),
        ...Array.from({ length: 4 }, (_, i) => sampleD2('Toán', toanTopics[i % toanTopics.length], i, 'phan-2')),
        ...Array.from({ length: 6 }, (_, i) => sampleD3('Toán', toanTopics[i % toanTopics.length], i, 'phan-3', 0.5)),
      ],
    },
    {
      set: { id: 'set-mau-vat-li', title: 'Bộ đề mẫu Vật lí', description: 'Đề mẫu EduMax để kiểm tra D1, D2 và D3.', subjectId: 'vat-li', subjectName: 'Vật lí', gradeLevel: 'Lớp 12', examType: 'sample', year, tags: ['Lớp 12', 'Đề mẫu'], status: 'published', examCount: 1, freeCount: 1, unitId: '' },
      exam: { id: 'exam-mau-vat-li', setId: 'set-mau-vat-li', blueprintId: 'bp-vat-li', title: 'Đề mẫu EduMax – Vật lí', description: 'Đề mẫu tự soạn, không phải đề chính thức.', subjectId: 'vat-li', subjectName: 'Vật lí', gradeLevel: 'Lớp 12', examType: 'sample', year, examCode: 'MAU-LI', durationMin: 50, status: 'published', isFree: true, isPro: false, sourceLabel: 'Đề mẫu EduMax', unitId: '' },
      questions: [
        ...Array.from({ length: 18 }, (_, i) => sampleD1('Vật lí', vatLiTopics[i % vatLiTopics.length], i, 'phan-1', 0.25)),
        ...Array.from({ length: 4 }, (_, i) => sampleD2('Vật lí', vatLiTopics[i % vatLiTopics.length], i, 'phan-2')),
        ...Array.from({ length: 6 }, (_, i) => sampleD3('Vật lí', vatLiTopics[i % vatLiTopics.length], i, 'phan-3', 0.25)),
      ],
    },
  ];
}

async function seedPracticeDefaults() {
  return guard(async () => {
    const profile = practiceStaffProfile();
    const seedUnitId = isAdminEmail(currentUser) || profile.role === 'admin' ? '' : profile.unitId;
    const result = { blueprintsCreated: 0, blueprintsSkipped: 0, setsCreated: 0, setsSkipped: 0, examsImported: 0, examsSkipped: 0 };
    for (const blueprint of practiceDefaultBlueprints()) {
      const existing = await getData(doc(db, 'examBlueprints', blueprint.id)).catch(() => null);
      if (existing) result.blueprintsSkipped += 1;
      else {
        await saveExamBlueprint({ ...blueprint, unitId: seedUnitId });
        result.blueprintsCreated += 1;
      }
    }
    for (const sample of practiceSampleExams()) {
      const existingSet = await getData(doc(db, 'practiceSets', sample.set.id)).catch(() => null);
      if (existingSet) result.setsSkipped += 1;
      else {
        await savePracticeSet({ ...sample.set, unitId: seedUnitId });
        result.setsCreated += 1;
      }
      const existingExam = await getData(doc(db, 'practiceExams', sample.exam.id)).catch(() => null);
      if (existingExam) result.examsSkipped += 1;
      else {
        await importPracticeExam({ exam: { ...sample.exam, unitId: seedUnitId, questionCount: sample.questions.length, totalScore: 10, order: 0 }, questions: sample.questions.map((question) => ({ ...question, id: `${sample.exam.id}-${question.id}` })) });
        result.examsImported += 1;
      }
    }
    return result;
  });
}



// ===========================================================================
// 12. ẢNH BÀI TỰ LUẬN — Firebase Storage
// ===========================================================================
// Đường dẫn: essay-photos/{classId}/{paperId}/{uid}/{questionId}/{fileName}
// Quyền xem/tải do storage.rules kiểm soát: chỉ học sinh đó, giáo viên của
// lớp (theo classes/{classId}.teacherIds) và admin. Link getDownloadURL có
// token riêng của file; thu hồi token làm link cũ hết hiệu lực.
const ESSAY_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

function essayPhotoPath({ classId, paperId, uid, questionId, fileName }) {
  const clean = (v) => String(v || 'unknown').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
  return `essay-photos/${clean(classId)}/${clean(paperId)}/${clean(uid)}/${clean(questionId)}/${clean(fileName)}`;
}

async function uploadEssayPhoto({ classId, paperId, questionId, blob, fileName }) {
  const me = requireSignedInUser();
  if (!blob) throw new EduMaxError('edumax/essay-photo', 'Chưa có ảnh để tải lên.');
  if (blob.size > ESSAY_PHOTO_MAX_BYTES) throw new EduMaxError('edumax/essay-photo-too-large', 'Ảnh vượt 5 MB sau khi nén. Hãy chụp lại với độ phân giải thấp hơn.');
  const name = fileName || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.webp`;
  const path = essayPhotoPath({ classId, paperId, uid: me.uid, questionId, fileName: name });
  const ref = storageRef(storage, path);
  await uploadBytes(ref, blob, { contentType: blob.type || 'image/webp', customMetadata: { uid: me.uid, classId: String(classId || ''), paperId: String(paperId || '') } });
  const url = await getDownloadURL(ref);
  return { path, url };
}

async function getEssayPhotoUrl(path) {
  requireSignedInUser();
  if (!path || typeof path !== 'string') throw new EduMaxError('edumax/essay-photo', 'Đường dẫn ảnh chưa hợp lệ.');
  if (/^https?:\/\//.test(path)) return path;
  return getDownloadURL(storageRef(storage, path));
}

async function deleteEssayPhoto(path) {
  requireSignedInUser();
  if (!path || /^https?:\/\//.test(path)) return false;
  await deleteObject(storageRef(storage, path));
  return true;
}

const EduMaxFirebase = {
  initEduMaxFirebase,
  subscribeAuth,
  getSession,
  loginWithEmail,
  loginWithUsername,
  loginWithGoogle,
  logout,
  registerStudent,
  ensureProfileForCurrentUser,
  syncEmailVerifiedFlag,
  changePassword,
  linkGoogleAccount,
  requestRealEmailChange,
  requestPasswordReset,
  loadMeta,
  loadAppConfig,
  loadCatalog,
  loadLibraryBundle,
  loadExam,
  loadExamKeys,
  loadSubmission,
  loadMyStats,
  loadMyStreak,
  loadMyClasses,
  loadClass,
  loadAnnouncementsForMe,
  markAnnouncementsRead,
  updateLabProgress,
  loadLeaderboard,
  loadMyResults,
  loadResult,
  loadUser,
  loadChildBundle,
  loadPendingStudents,
  loadUnitUsers,
  loadExamResults,
  loadGradingQueue,
  recordLoginActivity,
  loadLoginActivity,
  loadBankBundlesBySubject,
  saveDraft,
  loadDraft,
  clearDraft,
  computeScore,
  submitExam,
  reconcileResult,
  reconcilePendingScores,
  escapeHtml,
  setText,
  sanitizeUrl,
  formatDateVN,
  formatDateTimeVN,
  formatScore10,
  streakCalendar,
  shuffleArray,
  validateExamClient,
  buildExamFromRows,
  bootstrapDefaultConfig,
  saveProgram,
  saveUnit,
  saveContent,
  saveLibraryBundle,
  saveExam,
  saveBankBundle,
  generateAiQuestions,
  loadAiQuestionDrafts,
  updateAiQuestionDraft,
  rejectAiQuestionDraft,
  markAiQuestionDraftsUsed,
  saveClass,
  setClassStudents,
  addClassAssignment,
  approveStudent,
  adminSetUserRole,
  linkParent,
  publishAnnouncement,
  updateLeaderboard,
  gradeExamOfficial,
  buildWeeklyReport,
  writeAudit,
  parseAccountsCsv,
  parseAccountsFile,
  bulkCreateAccounts,
  reissueStudentAccounts,
  exportAccountsFile,
  exportRowsFile,
  generateTempPassword,
  readLegacyLocalDb,
  legacyUsersToBulkRows,
  migrateLegacyCatalog,
  canRefresh,
  markRefreshed,
  startAutoRefresh,
  friendlyError,
  EduMaxError,
  updateMyName,
  adminUpdateUser,
  adminDeleteUser,
  loadAllUsers,
  loadAllClasses,
  loadAccountLinkAudit,
  loadUnitClasses,
  removeClassAssignment,
  loadBankKeys,
  loadAudit,
  loadWrongQuestions,
  loadMyLinks,
  normalizeVietnameseText,
  tokenizeVietnamese,
  chunkKnowledgeText,
  extractKnowledgeFile,
  loadKnowledgeBase,
  loadKnowledgeBasesForClass,
  loadKnowledgeBasesForMe,
  saveKnowledgeBase,
  loadKnowledgeDocs,
  saveKnowledgeDoc,
  setKnowledgeDocStatus,
  searchKnowledgeChunks,
  askKnowledgeBase,
  createChatThread,
  loadChatThreads,
  loadChatThread,
  loadChatMessages,
  sendChatMessage,
  toggleChatReaction,
  recallChatMessage,
  setChatThreadStatus,
  validateTimetableEntries,
  expandTimetableOccurrences,
  examIndexToScheduleEvents,
  buildScheduleReminders,
  loadTimetable,
  saveTimetable,
  loadScheduleEventsForClass,
  loadScheduleEvent,
  saveScheduleEvent,
  deleteScheduleEvent,
  loadWorkScheduleForMe,
  loadMySchedule,
  validateFreeMaterialFields,
  loadFreeMaterialsForMe,
  loadFreeMaterial,
  saveFreeMaterial,
  saveFreeMaterialWithFile,
  downloadFreeMaterial,
  loadFreeMaterialBlob,
  setFreeMaterialStatus,
  deleteFreeMaterial,
  loadArenaIndex,
  loadArenaSet,
  loadArenaKeys,
  loadMyArenaPlay,
  saveHomework,
  loadHomeworks,
  submitHomework,
  startHomeworkAttempt,
  loadMyHomeworkDraft,
  saveHomeworkDraft,
  logHomeworkEvent,
  loadMyHomeworkSub,
  loadHomeworkKeys,
  loadHomeworkSubs,
  gradeHomeworkSub,
  createHomeworkPost,
  loadHomeworkPosts,
  saveArenaSet,
  submitArenaPlay,
  loadArenaLeaderboard,
  loadArenaResultsForStudent,
  watchMyLivePresence,
  watchLivePresence,
  submitLiveAttendance,
  verifyLiveAttendance,
  saveLiveRecording,
  convertAndUploadLiveDocument,
  watchLiveSession,
  setLivePresenceStatus,
  loadLivePresence,
  joinLiveSession,
  enterLiveLobby,
  loadLiveSessionSecret,
  updateLivePresentation,
  checkPresentationLink,
  loadPresentationLinks,
  savePresentationLink,
  deletePresentationLink,
  reorderPresentationLinks,
  setActivePresentationLink,
  loadActivePresentationLink,
  setLiveSessionLocked,
  updateLiveSessionStatus,
  createLiveSession,
  loadLiveSessionsForMe,
  loadLiveSession,
  loadPracticeCatalog,
  savePracticeSet,
  saveExamBlueprint,
  callPracticeApi,
  callExamCenterApi,
  loadGoldBoard,
  goldCheckin,
  goldCompleteMaterial,
  goldMarkGoodQuestion,
  goldRedeemVoucher,
  goldVipExams,
  goldUseVoucher,
  goldSetVip,
  v2PublishExam,
  v2ListMyExams,
  v2ListMyAssignments,
  v2CreateAssignment,
  v2ListPublishedExams,
  uploadEssayPhoto,
  getEssayPhotoUrl,
  deleteEssayPhoto,
  startPracticeAttempt,
  resumePracticeAttempt,
  savePracticeAnswers,
  submitPracticeAttempt,
  importPracticeExam,
  deletePracticeExam,
  toggleSavedQuestion,
  loadSavedQuestionIds,
  reportPracticeQuestion,
  seedPracticeDefaults,
};

if (typeof window !== 'undefined') window.EduMaxFirebase = EduMaxFirebase;

export {
  initEduMaxFirebase,
  subscribeAuth,
  getSession,
  loginWithEmail,
  loginWithUsername,
  loginWithGoogle,
  logout,
  registerStudent,
  ensureProfileForCurrentUser,
  syncEmailVerifiedFlag,
  changePassword,
  linkGoogleAccount,
  requestRealEmailChange,
  requestPasswordReset,
  loadMeta,
  loadAppConfig,
  loadCatalog,
  loadLibraryBundle,
  loadExam,
  loadExamKeys,
  loadSubmission,
  loadMyStats,
  loadMyStreak,
  loadMyClasses,
  loadClass,
  loadAnnouncementsForMe,
  markAnnouncementsRead,
  updateLabProgress,
  loadLeaderboard,
  loadMyResults,
  loadResult,
  loadUser,
  loadChildBundle,
  loadPendingStudents,
  loadUnitUsers,
  loadExamResults,
  loadGradingQueue,
  recordLoginActivity,
  loadLoginActivity,
  loadBankBundlesBySubject,
  saveDraft,
  loadDraft,
  clearDraft,
  computeScore,
  submitExam,
  reconcileResult,
  reconcilePendingScores,
  escapeHtml,
  setText,
  sanitizeUrl,
  formatDateVN,
  formatDateTimeVN,
  formatScore10,
  streakCalendar,
  shuffleArray,
  validateExamClient,
  buildExamFromRows,
  bootstrapDefaultConfig,
  saveProgram,
  saveUnit,
  saveContent,
  saveLibraryBundle,
  saveExam,
  saveBankBundle,
  generateAiQuestions,
  loadAiQuestionDrafts,
  updateAiQuestionDraft,
  rejectAiQuestionDraft,
  markAiQuestionDraftsUsed,
  saveClass,
  setClassStudents,
  addClassAssignment,
  approveStudent,
  adminSetUserRole,
  linkParent,
  publishAnnouncement,
  updateLeaderboard,
  gradeExamOfficial,
  buildWeeklyReport,
  writeAudit,
  parseAccountsCsv,
  parseAccountsFile,
  bulkCreateAccounts,
  reissueStudentAccounts,
  exportAccountsFile,
  exportRowsFile,
  generateTempPassword,
  readLegacyLocalDb,
  legacyUsersToBulkRows,
  migrateLegacyCatalog,
  canRefresh,
  markRefreshed,
  startAutoRefresh,
  friendlyError,
  EduMaxError,
  updateMyName,
  adminUpdateUser,
  adminDeleteUser,
  loadAllUsers,
  loadAllClasses,
  loadAccountLinkAudit,
  loadUnitClasses,
  removeClassAssignment,
  loadBankKeys,
  loadAudit,
  loadWrongQuestions,
  loadMyLinks,
  normalizeVietnameseText,
  tokenizeVietnamese,
  chunkKnowledgeText,
  extractKnowledgeFile,
  loadKnowledgeBase,
  loadKnowledgeBasesForClass,
  loadKnowledgeBasesForMe,
  saveKnowledgeBase,
  loadKnowledgeDocs,
  saveKnowledgeDoc,
  setKnowledgeDocStatus,
  searchKnowledgeChunks,
  askKnowledgeBase,
  createChatThread,
  loadChatThreads,
  loadChatThread,
  loadChatMessages,
  sendChatMessage,
  toggleChatReaction,
  recallChatMessage,
  setChatThreadStatus,
  validateTimetableEntries,
  expandTimetableOccurrences,
  examIndexToScheduleEvents,
  buildScheduleReminders,
  loadTimetable,
  saveTimetable,
  loadScheduleEventsForClass,
  loadScheduleEvent,
  saveScheduleEvent,
  deleteScheduleEvent,
  loadWorkScheduleForMe,
  loadMySchedule,
  validateFreeMaterialFields,
  loadFreeMaterialsForMe,
  loadFreeMaterial,
  saveFreeMaterial,
  saveFreeMaterialWithFile,
  downloadFreeMaterial,
  loadFreeMaterialBlob,
  setFreeMaterialStatus,
  deleteFreeMaterial,
  loadArenaIndex,
  loadArenaSet,
  loadArenaKeys,
  loadMyArenaPlay,
  saveHomework,
  loadHomeworks,
  submitHomework,
  startHomeworkAttempt,
  loadMyHomeworkDraft,
  saveHomeworkDraft,
  logHomeworkEvent,
  loadMyHomeworkSub,
  loadHomeworkKeys,
  loadHomeworkSubs,
  gradeHomeworkSub,
  createHomeworkPost,
  loadHomeworkPosts,
  saveArenaSet,
  submitArenaPlay,
  loadArenaLeaderboard,
  loadArenaResultsForStudent,
  watchMyLivePresence,
  watchLivePresence,
  submitLiveAttendance,
  verifyLiveAttendance,
  saveLiveRecording,
  convertAndUploadLiveDocument,
  watchLiveSession,
  setLivePresenceStatus,
  loadLivePresence,
  joinLiveSession,
  enterLiveLobby,
  loadLiveSessionSecret,
  updateLivePresentation,
  checkPresentationLink,
  loadPresentationLinks,
  savePresentationLink,
  deletePresentationLink,
  reorderPresentationLinks,
  setActivePresentationLink,
  loadActivePresentationLink,
  setLiveSessionLocked,
  updateLiveSessionStatus,
  createLiveSession,
  loadLiveSessionsForMe,
  loadLiveSession,
  loadPracticeCatalog,
  savePracticeSet,
  saveExamBlueprint,
  callPracticeApi,
  uploadEssayPhoto,
  getEssayPhotoUrl,
  deleteEssayPhoto,
  startPracticeAttempt,
  resumePracticeAttempt,
  savePracticeAnswers,
  submitPracticeAttempt,
  importPracticeExam,
  deletePracticeExam,
  toggleSavedQuestion,
  loadSavedQuestionIds,
  reportPracticeQuestion,
  seedPracticeDefaults,
};

export default EduMaxFirebase;
