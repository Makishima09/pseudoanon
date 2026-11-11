/*
 * El icono de la aplicación (`build/icon.ico`), hecho a partir de
 * `apps/web/public/favicon.svg`: el instalador, el acceso directo, la ventana y
 * el icono junto al reloj usan este. Sin dependencias: el favicon son
 * rectángulos con las esquinas redondeadas, y aquí se pintan a cada tamaño con
 * suavizado y se guardan en un .ico (BMP de 32 bits hasta 128 px y PNG en
 * 256 px, como piden Windows y NSIS).
 *
 * Uso, si cambia el favicon: `node apps/desktop/scripts/icons.mjs`. El
 * resultado va al repositorio.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const svgPath = new URL("../../web/public/favicon.svg", import.meta.url);
const outPath = new URL("../build/icon.ico", import.meta.url);
const SIZES = [16, 24, 32, 48, 64, 128, 256];
/** Muestras por lado de cada píxel: el suavizado de los bordes. */
const SAMPLES = 8;

const svg = readFileSync(svgPath, "utf8");
const viewBox = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
if (viewBox === null) throw new Error("El favicon no tiene un viewBox «0 0 ancho alto».");
const [boxW, boxH] = [Number(viewBox[1]), Number(viewBox[2])];

const attr = (tag, name, fallback) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m === null ? fallback : m[1];
};
const rects = [...svg.matchAll(/<rect\b[^>]*>/g)].map(([tag]) => {
  const fill = attr(tag, "fill", "#000000");
  if (!/^#[0-9a-f]{6}$/i.test(fill)) throw new Error(`Color no admitido: ${fill}`);
  return {
    x: Number(attr(tag, "x", "0")),
    y: Number(attr(tag, "y", "0")),
    w: Number(attr(tag, "width", "0")),
    h: Number(attr(tag, "height", "0")),
    r: Number(attr(tag, "rx", "0")),
    rgb: [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)),
  };
});
if (rects.length === 0 || svg.replace(/<rect\b[^>]*>/g, "").match(/<(?!\/?svg\b)[a-z]/i))
  throw new Error("El favicon tiene algo más que rectángulos: este script no sabe pintarlo.");

const inside = (rect, px, py) => {
  if (px < rect.x || px > rect.x + rect.w || py < rect.y || py > rect.y + rect.h) return false;
  const r = Math.min(rect.r, rect.w / 2, rect.h / 2);
  const cx = Math.min(Math.max(px, rect.x + r), rect.x + rect.w - r);
  const cy = Math.min(Math.max(py, rect.y + r), rect.y + rect.h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};

/** RGBA de arriba abajo, sin premultiplicar. */
const render = (size) => {
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = ((x + (sx + 0.5) / SAMPLES) / size) * boxW;
          const py = ((y + (sy + 0.5) / SAMPLES) / size) * boxH;
          // El último rectángulo que tapa el punto es el que se ve.
          const top = rects.findLast((rect) => inside(rect, px, py));
          if (top === undefined) continue;
          r += top.rgb[0];
          g += top.rgb[1];
          b += top.rgb[2];
          a += 1;
        }
      }
      const i = (y * size + x) * 4;
      if (a > 0) {
        out[i] = Math.round(r / a);
        out[i + 1] = Math.round(g / a);
        out[i + 2] = Math.round(b / a);
      }
      out[i + 3] = Math.round((a / (SAMPLES * SAMPLES)) * 255);
    }
  }
  return out;
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const png = (size, rgba) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
};

/** Un BMP de icono: cabecera, BGRA de abajo arriba y la máscara AND (vacía: manda el alfa). */
const bmp = (size, rgba) => {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = ((size - 1 - y) * size + x) * 4;
      pixels.set([rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]], to);
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([header, pixels, mask]);
};

const images = SIZES.map((size) => {
  const rgba = render(size);
  return { size, data: size >= 256 ? png(size, rgba) : bmp(size, rgba) };
});
const dir = Buffer.alloc(6 + 16 * images.length);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(images.length, 4);
let offset = dir.length;
images.forEach(({ size, data }, i) => {
  const e = 6 + 16 * i;
  dir.writeUInt8(size >= 256 ? 0 : size, e);
  dir.writeUInt8(size >= 256 ? 0 : size, e + 1);
  dir.writeUInt16LE(1, e + 4);
  dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(data.length, e + 8);
  dir.writeUInt32LE(offset, e + 12);
  offset += data.length;
});
writeFileSync(outPath, Buffer.concat([dir, ...images.map((i) => i.data)]));
console.log(`Icono: ${outPath.pathname} (${SIZES.join(", ")} px)`);
