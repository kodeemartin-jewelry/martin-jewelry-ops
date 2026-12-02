// Generates small fictional sample files for the seed: ring "photos" (PNG) and an appraisal PDF.
// Pure Node, no image libraries.
import { deflateSync } from "node:zlib";

function crc32(buf: Buffer): number {
  let c: number, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** A soft studio-style background with a gold ring and a pale stone. */
export function ringPhotoPng(variant: 0 | 1 | 2 = 0, size = 480): Buffer {
  const bg = [[176, 156, 128], [196, 188, 172], [150, 160, 172]][variant];
  const cx = size / 2 + (variant === 1 ? 20 : 0), cy = size / 2 + 30;
  const rOuter = size * 0.22, rInner = size * 0.17;
  const sx = cx + (variant === 1 ? 40 : 0), sy = cy - rOuter - 4, sr = size * 0.07;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const v = 1 - (Math.hypot(x - size / 2, y - size / 3) / size) * 0.6;
      let r = bg[0] * v + 40, g = bg[1] * v + 36, b = bg[2] * v + 30;
      const d = Math.hypot((x - cx) * 1, (y - cy) * 1.35);
      if (d < rOuter && d > rInner) {
        const shine = 0.75 + 0.25 * Math.sin((x + y) / 18);
        r = 222 * shine; g = 176 * shine; b = 72 * shine;
      }
      const ds = Math.abs(x - sx) + Math.abs(y - sy);
      if (ds < sr) {
        const sp = 0.85 + 0.15 * Math.cos((x - y) / 4);
        r = 238 * sp; g = 242 * sp; b = 250 * sp;
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = Math.min(255, r); raw[o + 1] = Math.min(255, g); raw[o + 2] = Math.min(255, b);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A one-page fictional appraisal PDF. */
export function appraisalPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const text = ["BT", "/F1 20 Tf", "72 720 Td", `(${esc(lines[0] ?? "Appraisal")}) Tj`, "/F1 11 Tf",
    ...lines.slice(1).flatMap((l) => ["0 -22 Td", `(${esc(l)}) Tj`]), "ET"].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
