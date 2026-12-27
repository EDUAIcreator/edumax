// Quét chữ tiếng Việt viết cứng còn sót trong mã giao diện.
// Dùng: node scripts/i18n-scan.mjs [file...] [--allow path]
// Mặc định quét public/js/*.js + *.mjs. Allowlist JSON: [{file, text, reason}]
// (file khớp hậu tố đường dẫn, text khớp đúng chuỗi). Trả exit 1 nếu còn sót
// ngoài allowlist. Bỏ qua comment (tokenizer của i18n-extract.mjs).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { scanLiterals, sentencesOf, VI_RE } from './i18n-extract.mjs';

const args = process.argv.slice(2);
const allowIdx = args.indexOf('--allow');
const allowPath = allowIdx >= 0 ? args[allowIdx + 1] : 'scripts/i18n-allowlist.json';
const files = args.filter((a, i) => !a.startsWith('--') && !(allowIdx >= 0 && i === allowIdx + 1));
const targets = files.length ? files : readdirSync('public/js').filter(f => /\.m?js$/.test(f)).map(f => 'public/js/' + f);

let allow = [];
if (existsSync(allowPath)) { try { allow = JSON.parse(readFileSync(allowPath, 'utf8')); } catch { allow = []; } }
const allowed = (file, text) => allow.some(a => file.endsWith(a.file) && a.text === text);

let total = 0;
for (const f of targets) {
  const src = readFileSync(f, 'utf8');
  const lits = scanLiterals(src);
  const left = [];
  for (const lit of lits) {
    for (const s of sentencesOf(lit)) {
      if (!allowed(f, s.text)) left.push({ line: lit.line, text: s.text });
    }
  }
  if (left.length) {
    console.log(`${f}: còn ${left.length} chuỗi tiếng Việt`);
    for (const l of left.slice(0, 40)) console.log(`  L${l.line}: ${JSON.stringify(l.text.slice(0, 80))}`);
    if (left.length > 40) console.log(`  ... và ${left.length - 40} chuỗi nữa`);
  }
  total += left.length;
}
console.log(total === 0 ? 'SẠCH: không còn chữ tiếng Việt viết cứng.' : `TỔNG CÒN SÓT: ${total} chuỗi.`);
process.exit(total === 0 ? 0 : 1);
