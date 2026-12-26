// Tạo cặp khóa VAPID cho Web Push (chạy một lần, không ghi vào code).
//   node scripts/gen-vapid.mjs
// Đặt 3 dòng in ra vào biến môi trường của máy chủ (Railway → Variables).
// Không commit các giá trị này, không ghi vào code.
import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
console.log('VAPID_PUBLIC_KEY=' + JSON.stringify(publicKey.export({ format: 'jwk' })));
console.log('VAPID_PRIVATE_KEY=' + JSON.stringify(privateKey.export({ format: 'jwk' })));
console.log('VAPID_SUBJECT=mailto:admin@edumax.id.vn');
