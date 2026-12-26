import { crc32, deflateRawSync } from 'node:zlib';
export function zip(files) {
  const a = [], c = []; let off = 0;
  for (const [n, d0] of Object.entries(files)) {
    const d = Buffer.from(d0), z = deflateRawSync(d), nm = Buffer.from(n), h = Buffer.alloc(30), e = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(d), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(nm.length, 26);
    e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); e.writeUInt16LE(20, 6); e.writeUInt16LE(8, 10); e.writeUInt32LE(crc32(d), 16); e.writeUInt32LE(z.length, 20); e.writeUInt32LE(d.length, 24); e.writeUInt16LE(nm.length, 28); e.writeUInt32LE(off, 42);
    a.push(h, nm, z); c.push(e, nm); off += 30 + nm.length + z.length;
  }
  const cd = Buffer.concat(c), e = Buffer.alloc(22), n = Object.keys(files).length; e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(n, 8); e.writeUInt16LE(n, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...a, cd, e]);
}
