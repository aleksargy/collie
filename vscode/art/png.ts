// Writes a picture as a PNG file, with nothing but what Node has.

import * as zlib from "node:zlib";

export type Rgba = [number, number, number, number];

/** `pixels` are rows of colours. */
export function png(pixels: Rgba[][]): Buffer {
  const height = pixels.length;
  const width = pixels[0]!.length;
  const raw = Buffer.alloc(height * (1 + width * 4));
  pixels.forEach((row, y) => row.forEach((colour, x) => raw.set(colour, y * (1 + width * 4) + 1 + x * 4)));
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8); // 8 bits each, with transparency
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** A Mac's file of icons: the same picture in several sizes, each as a PNG. */
export function icns(sizes: Record<string, Buffer>): Buffer {
  const parts = Object.entries(sizes).map(([type, data]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8);
  head.write("icns", 0, "latin1");
  head.writeUInt32BE(8 + parts.reduce((sum, p) => sum + p.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}
