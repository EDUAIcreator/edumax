// Tạo bài nhạc thử bằng mã (không tải nhạc từ bất kỳ trang nào):
// chuỗi khung MP3 Layer III hợp lệ, phần dữ liệu chính bằng 0 nên giải mã
// thành im lặng — chỉ để kiểm tra kỹ thuật phát/tua/dừng, không phải nhạc
// thật. Ghi rõ là bài thử trong tên bài khi đăng lên app.
// Cách dùng: node scripts/make-sample-music.mjs [đường ra, mặc định tests/fixtures/sample-test.mp3]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(process.argv[2] || new URL('../tests/fixtures/sample-test.mp3', import.meta.url).pathname);
// Khung MP3 MPEG-1 Layer III, 128 kbps, 44,1 kHz, không CRC:
// độ dài khung = 144 * 128000 / 44100 = 417 byte; 115 khung ≈ 3 giây.
const FRAME = 417, N = 115;
const buf = Buffer.alloc(FRAME * N);
for (let i = 0; i < N; i++) {
  buf[i * FRAME] = 0xFF; buf[i * FRAME + 1] = 0xFB;
  buf[i * FRAME + 2] = 0x90; buf[i * FRAME + 3] = 0x00;
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, buf);
console.log(`Đã tạo ${out} (${buf.length} byte, ~3 giây, MP3 im lặng để thử).`);
