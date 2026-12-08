const express = require('express');
const multer = require('multer');
const admin = require('firebase-admin');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
const allowedExts = new Set(['pptx', 'ppt', 'docx', 'doc', 'xlsx', 'xls', 'odp', 'odt', 'ods']);
const allowedOrigins = String(process.env.ALLOWED_ORIGINS || 'https://edumax.id.vn,https://www.edumax.id.vn,https://edumax-ebon.vercel.app')
  .split(',').map((x) => x.trim()).filter(Boolean);
const adminEmails = String(process.env.ADMIN_EMAILS || 'binhdo1104.gv@gmail.com')
  .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

if (!admin.apps.length) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

app.get('/health', (_req, res) => res.json({ ok: true, service: 'edumax-doc-converter' }));

async function requireTeacher(req, res, next) {
  try {
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Thiếu mã đăng nhập EduMax.' });
    const decoded = await admin.auth().verifyIdToken(token);
    if (decoded.email_verified && adminEmails.includes(String(decoded.email || '').toLowerCase())) {
      req.user = decoded;
      return next();
    }
    const snap = await admin.firestore().collection('users').doc(decoded.uid).get();
    const profile = snap.exists ? snap.data() : null;
    if (!profile || profile.status !== 'approved' || !['teacher', 'unit', 'admin'].includes(profile.role)) {
      return res.status(403).json({ error: 'Chỉ giáo viên, đơn vị hoặc quản trị mới chuyển đổi tài liệu.' });
    }
    req.user = decoded;
    return next();
  } catch (_) {
    return res.status(401).json({ error: 'Phiên đăng nhập EduMax không hợp lệ.' });
  }
}

app.post('/convert', requireTeacher, upload.single('file'), async (req, res) => {
  let dir = '';
  try {
    if (!req.file) return res.status(400).json({ error: 'Chưa nhận được file tài liệu.' });
    const original = path.basename(req.file.originalname || 'tai-lieu');
    const ext = (original.split('.').pop() || '').toLowerCase();
    if (!allowedExts.has(ext)) return res.status(400).json({ error: 'Định dạng file chưa được hỗ trợ chuyển đổi.' });

    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edumax-convert-'));
    const input = path.join(dir, `input.${ext}`);
    await fs.writeFile(input, req.file.buffer);
    await execFileAsync('soffice', [
      '--headless', '--nologo', '--nofirststartwizard',
      '--convert-to', 'pdf', '--outdir', dir, input,
    ], { timeout: 120000, maxBuffer: 1024 * 1024 });
    const pdf = await fs.readFile(path.join(dir, 'input.pdf'));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="tai-lieu.pdf"');
    return res.send(pdf);
  } catch (error) {
    console.error('convert failed', error && error.message);
    return res.status(500).json({ error: 'Không chuyển đổi được tài liệu. Hãy kiểm tra file hoặc thử lại.' });
  } finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => console.log(`edumax-doc-converter listening on ${port}`));
