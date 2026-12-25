// Copies the low zoom levels out of a Protomaps planet build (OpenStreetMap data, ODbL).
// usage: node scripts/fetch-map.mjs <build url> <max zoom> <output file>
import fs from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { PMTiles, zxyToTileId } from 'pmtiles';

const [url, zoom, out] = [process.argv[2], Number(process.argv[3]), process.argv[4]];
const src = new PMTiles(url);
const h = await src.getHeader();
if (!h.clustered) throw new Error('The build must be clustered');
const limit = zxyToTileId(zoom + 1, 0, 0);

const entries = [];
async function walk(offset, length) {
  for (const e of await src.cache.getDirectory(src.source, offset, length, h)) {
    if (e.tileId >= limit) return;
    if (e.runLength === 0) await walk(h.leafDirectoryOffset + e.offset, e.length);
    else entries.push({ ...e, runLength: Math.min(e.runLength, limit - e.tileId) });
  }
}
await walk(h.rootDirectoryOffset, h.rootDirectoryLength);
const size = entries.reduce((m, e) => Math.max(m, e.offset + e.length), 0);

function pack(list) {
  const bytes = [];
  const put = (n) => { while (n >= 128) { bytes.push((n % 128) | 128); n = Math.floor(n / 128); } bytes.push(n); };
  put(list.length);
  list.forEach((e, i) => put(e.tileId - (i ? list[i - 1].tileId : 0)));
  list.forEach((e) => put(e.runLength));
  list.forEach((e) => put(e.length));
  list.forEach((e, i) => put(i && e.offset === list[i - 1].offset + list[i - 1].length ? 0 : e.offset + 1));
  return gzipSync(Uint8Array.from(bytes));
}
const leaves = [];
const root = [];
let at = 0;
for (let i = 0; i < entries.length; i += 4096) {
  const part = entries.slice(i, i + 4096);
  const buf = pack(part);
  root.push({ tileId: part[0].tileId, runLength: 0, offset: at, length: buf.length });
  leaves.push(buf);
  at += buf.length;
}
const rootBuf = pack(root);
const meta = gzipSync(JSON.stringify(await src.getMetadata()));
const metaAt = 127 + rootBuf.length;
const leafAt = metaAt + meta.length;
const dataAt = leafAt + at;
if (metaAt > 16384) throw new Error('Root directory too large');

const head = Buffer.from(await (await fetch(url, { headers: { Range: 'bytes=0-126' } })).arrayBuffer());
const u64 = (n, o) => head.writeBigUInt64LE(BigInt(n), o);
u64(127, 8); u64(rootBuf.length, 16); u64(metaAt, 24); u64(meta.length, 32);
u64(leafAt, 40); u64(at, 48); u64(dataAt, 56); u64(size, 64);
u64(entries.reduce((n, e) => n + e.runLength, 0), 72); u64(entries.length, 80);
u64(new Set(entries.map((e) => e.offset)).size, 88);
head[97] = 2; // internal compression: gzip
head[101] = zoom;

const file = await fs.open(`${out}.part`, 'w');
await file.write(Buffer.concat([head, rootBuf, meta, ...leaves]), 0, dataAt, 0);
const STEP = 16 * 1024 * 1024;
const starts = Array.from({ length: Math.ceil(size / STEP) }, (_, i) => i * STEP);
let done = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let s; (s = starts.shift()) !== undefined;) {
    const end = Math.min(s + STEP, size) - 1;
    for (let tries = 1; ; tries++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${h.tileDataOffset + s}-${h.tileDataOffset + end}` } });
        const b = Buffer.from(await r.arrayBuffer());
        if (r.status !== 206 || b.length !== end - s + 1) throw new Error(`HTTP ${r.status}, ${b.length} bytes`);
        await file.write(b, 0, b.length, dataAt + s);
        break;
      } catch (e) { if (tries === 4) throw e; }
    }
    done += end - s + 1;
    console.log(`${Math.round(done / 1e6)} / ${Math.round(size / 1e6)} MB`);
  }
}));
await file.close();
await fs.rename(`${out}.part`, out);
console.log('done', out);
