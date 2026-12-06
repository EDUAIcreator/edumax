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

async function loadProfile(uid) {
  return getData(doc(db, 'users', uid));
}

async function refreshSessionProfile() {
  currentProfile = currentUser ? await loadProfile(currentUser.uid) : null;
  return currentProfile;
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
  return loginWithEmail(usernameToEmail(username), password);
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
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid), {
    ...profileFields,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'usernames', profileFields.username), {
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

async function fetchCatalogParts() {
  const [programs, units, news, honors] = await Promise.all([
    queryData(collection(db, 'programs')),
    queryData(collection(db, 'units')),
    getData(doc(db, 'content', 'news')),
    getData(doc(db, 'content', 'honors')),
  ]);
  return {
    programs: sortBy(programs.filter((p) => p.active !== false), 'order'),
    units: sortBy(units.filter((u) => u.active !== false), 'name'),
    news: news ? news.items || [] : [],
    honors: honors ? honors.items || [] : [],
  };
}

async function fetchExamsIndex() {
  const data = await getData(doc(db, 'catalog', 'examsIndex'));
  return data ? data.items || [] : [];
}

async function loadCatalog({ force = false } = {}) {
  return guard(async () => {
    const meta = await loadMeta();
    if (!meta) throw new EduMaxError('edumax/not-bootstrapped', 'Hệ thống chưa được khởi tạo cấu hình.');
    const cached = readCatalogCache();
    const catalogFresh = cached && cached.catalogVersion === meta.catalogVersion;
    const examsFresh = cached && cached.examsVersion === meta.examsVersion;
    if (!force && catalogFresh && examsFresh) return { meta, ...cached.data };
    const data = {
      programs: catalogFresh ? cached.data.programs : [],
      units: catalogFresh ? cached.data.units : [],
      news: catalogFresh ? cached.data.news : [],
      honors: catalogFresh ? cached.data.honors : [],
      examsIndex: examsFresh ? cached.data.examsIndex : [],
    };
    if (!catalogFresh || force) Object.assign(data, await fetchCatalogParts());
    if ((!examsFresh || force) && currentUser) data.examsIndex = await fetchExamsIndex();
    writeCatalogCache({
      catalogVersion: meta.catalogVersion,
      examsVersion: meta.examsVersion,
      savedAt: Date.now(),
      data,
    });
    markRefreshed('catalog');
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

async function submitExam({ exam, answers, startedAtMs, classId = '' }) {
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
    if (question.type === 'essay') entry.rubric = question.rubric || '';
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
      status: input.status || 'draft',
      supervision: input.supervision || 'M1',
      rulesText: input.rulesText || '',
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
    requireStaff();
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

async function linkParent({ parentUid, childIds, classIds, unitId }) {
  return guard(async () => {
    requireStaff();
    await setDoc(doc(db, 'links', parentUid), {
      childIds: childIds.slice(0, 6),
      classIds: (classIds || []).slice(0, 6),
      unitId,
      updatedAt: serverTimestamp(),
      updatedBy: requireUser().uid,
    });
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

async function gradeExamOfficial(examId, essayScoresByResultId = {}) {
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
        batch.update(doc(db, 'results', result.id), {
          officialScore,
          gradedBy: requireUser().uid,
          gradedAt: serverTimestamp(),
        });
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

async function bulkCreateAccounts(rows, { onProgress, onChunk, chunkSize = 20 } = {}) {
  return guard(async () => {
    requireStaff();
    const secondary = await getSecondaryAuth();
    const results = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const result = { ...row, status: 'pending', tempPassword: '', error: '' };
      try {
        if (!row.name || !row.username) throw new EduMaxError('edumax/invalid-row', 'Thiếu họ tên hoặc tên đăng nhập.');
        if (row.role !== 'admin' && !row.unitId) throw new EduMaxError('edumax/invalid-row', 'Thiếu đơn vị/trường.');
        const existingUsername = await getData(doc(db, 'usernames', row.username));
        if (existingUsername) {
          result.status = 'exists';
          result.error = 'Tên đăng nhập đã tồn tại, bỏ qua.';
          results.push(result);
          if (onProgress) onProgress({ done: index + 1, total: rows.length, result });
          continue;
        }
        const email = row.email || usernameToEmail(row.username);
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
          if (row.classId && row.role === 'student') {
            batch.update(doc(db, 'classes', row.classId), {
              studentIds: arrayUnion(cred.user.uid),
              updatedAt: serverTimestamp(),
              updatedBy: requireUser().uid,
            });
          }
          await batch.commit();
        } catch (batchError) {
          await deleteUser(cred.user).catch(() => {});
          throw batchError;
        }
        result.status = 'created';
        result.email = email;
        result.tempPassword = tempPassword;
        result.uid = cred.user.uid;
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
    requireStaff();
    const data = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) data.name = String(patch.name).trim();
    if (patch.role !== undefined) data.role = patch.role;
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.unitId !== undefined) data.unitId = patch.unitId;
    await updateDoc(doc(db, 'users', uid), data);
    return { uid };
  });
}

async function loadAllUsers() {
  return guard(async () => queryData(collection(db, 'users')));
}

async function loadAllClasses() {
  return guard(async () => queryData(collection(db, 'classes')));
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
  loadAllUsers,
  loadAllClasses,
  loadUnitClasses,
  removeClassAssignment,
  loadBankKeys,
  loadAudit,
  loadWrongQuestions,
  loadMyLinks,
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
  loadAllUsers,
  loadAllClasses,
  loadUnitClasses,
  removeClassAssignment,
  loadBankKeys,
  loadAudit,
  loadWrongQuestions,
  loadMyLinks,
};

export default EduMaxFirebase;
