/* vdb/codecs.js against encoders it shares nothing with: inflate against
   Node's zlib at every level and strategy (and every truncation and a
   flipped byte of each stream, which must throw), LZ4 and Blosc against the
   fixture writer's own encoders (vdb-fixture.js) in every shape a chunk can
   take, and half floats against the bit layout written out. The real
   OpenVDB's Blosc chunks are vdb-core.test.js's: every value of the
   fixtures read back. Then mutants of codecs.js's text (the repo's way:
   each must be caught, and its text must occur exactly once). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, constants } from 'node:zlib';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { lz4Encode, bloscEncode } from './vdb-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url)), CODECS = join(HERE, '..', 'codecs.js');
const C0 = await import(process.env.VDB_CODECS ?? CODECS);

function rng(seed){ let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let x = s; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
// Buffers of the kinds volumes hold: noise, runs, mostly zero, smooth floats.
function buffers(seed, count = 60, max = 6000){
  const r = rng(seed), out = [new Uint8Array(0), Uint8Array.of(7), new Uint8Array(4096)];
  for (let t = 0; t < count; t++){
    const n = Math.floor(r() * max), b = new Uint8Array(n), kind = t % 5;
    if (kind === 4){ const f = new Float32Array(b.buffer, 0, n >> 2); for (let i = 0; i < f.length; i++) f[i] = Math.sin(i / 17) * 3 + (r() < 0.1 ? r() : 0); }
    else for (let i = 0; i < n; i++) b[i] = kind === 0 ? r() * 256 : kind === 1 ? (i / 37 | 0) * 11 : kind === 2 ? (r() < 0.93 ? 0 : r() * 256) : (i % 3) * 80;
    out.push(b);
  }
  return out;
}

export function codecChecks(C){
  // inflate, against zlib.
  for (const b of buffers(1)){
    for (const level of [0, 1, 6, 9]) for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FILTERED, constants.Z_HUFFMAN_ONLY, constants.Z_RLE, constants.Z_FIXED]){
      const z = new Uint8Array(deflateSync(b, { level, strategy })), out = new Uint8Array(b.length);
      C.inflate(z, 0, z.length, out, 0, b.length);
      assert.deepEqual(out, b, `inflate: level ${level}, strategy ${strategy}, ${b.length} bytes`);
    }
  }
  // Several stored blocks in a row (zlib stores 64 KB at most a block, and
  // stores what doesn't shrink), then a compressed one after them.
  const big = new Uint8Array(200000), rb = rng(9);
  for (let i = 0; i < 150000; i++) big[i] = rb() * 256;
  for (let i = 150000; i < big.length; i++) big[i] = (i / 100 | 0) & 255;
  for (const level of [0, 1, 9]){
    const z = new Uint8Array(deflateSync(big, { level })), out = new Uint8Array(big.length);
    C.inflate(z, 0, z.length, out, 0, big.length);
    assert.deepEqual(out, big, `inflate: 200 KB at level ${level}`);
  }
  // Damage: every truncation and a flipped byte throw Damaged, never anything else.
  const r = rng(2);
  for (const b of buffers(3, 12, 2000)){
    if (!b.length) continue;
    const z = new Uint8Array(deflateSync(b));
    for (let cut = 0; cut < z.length; cut++) assert.throws(() => C.inflate(z, 0, cut, new Uint8Array(b.length), 0, b.length), C.Damaged, `inflate: cut at ${cut}`);
    // A flipped bit can leave a valid stream (a code length of a symbol never
    // used, a padding bit): then it must still give the original bytes, which
    // the Adler-32 sees to. Anything else must throw Damaged.
    for (let k = 0; k < 20; k++){
      const d = z.slice(), at = Math.floor(r() * d.length), out = new Uint8Array(b.length);
      d[at] ^= 1 << Math.floor(r() * 8);
      let threw = null;
      try { C.inflate(d, 0, d.length, out, 0, b.length); } catch (e){ threw = e; }
      if (threw) assert.ok(threw instanceof C.Damaged, `inflate: byte ${at} flipped threw ${threw}`);
      else assert.deepEqual(out, b, `inflate: byte ${at} flipped gave other bytes`);
    }
    assert.throws(() => C.inflate(z, 0, z.length, new Uint8Array(b.length + 1), 0, b.length + 1), C.Damaged, 'inflate: a size too large');
    if (b.length > 1) assert.throws(() => C.inflate(z, 0, z.length, new Uint8Array(b.length), 0, b.length - 1), C.Damaged, 'inflate: a size too small');
  }
  // LZ4: the fixture's encoder, and sequences by hand.
  for (const b of buffers(4)){
    const e = lz4Encode(b), out = new Uint8Array(b.length);
    C.lz4Block(e, 0, e.length, out, 0, b.length);
    assert.deepEqual(out, b, `lz4: ${b.length} bytes`);
  }
  // 300 literals (15 + 255 + 30), then a match of 600 at offset 1 (an overlapping run), then 2 literals.
  const lit = Uint8Array.from({ length: 300 }, (_, i) => i * 7);
  const hand = Uint8Array.from([0xff, 255, 30, ...lit, 1, 0, 255, 255, 71, 0x20, 9, 8]);
  const want = new Uint8Array(902); want.set(lit); want.fill(lit[299], 300, 900); want[900] = 9; want[901] = 8;
  const got = new Uint8Array(902); C.lz4Block(hand, 0, hand.length, got, 0, 902);
  assert.deepEqual(got, want, 'lz4: long literals, an overlapping match, a literal tail');
  for (const [what, bad] of [['an offset of 0', [0x10, 1, 0, 0]], ['an offset before the start', [0x10, 1, 2, 0]], ['literals past the end', [0x50, 1, 2]], ['a match past the size', [0x1f, 1, 1, 0, 200]]])
    assert.throws(() => C.lz4Block(Uint8Array.from(bad), 0, bad.length, new Uint8Array(8), 0, 8), C.Damaged, `lz4: ${what}`);
  // Blosc: every shape of chunk.
  const r2 = rng(5);
  for (const b of buffers(6, 40, 9000)){
    for (const opts of [{}, { shuffle: false }, { typesize: 2 }, { typesize: 8 }, { typesize: 12 }, { typesize: 1 }, { split: 'never', flag10: true }, { split: 'never', flag10: false, typesize: 1 },
                        { blocksize: 1000 }, { blocksize: 777, typesize: 4 }, { codec: 'zlib' }, { codec: 'zlib', blocksize: 1024 }, { memcpy: true }]){
      const e = bloscEncode(b, { typesize: 4, ...opts }), out = new Uint8Array(b.length);
      C.bloscDecode(e, 0, e.length, out, 0, b.length);
      assert.deepEqual(out, b, `blosc ${JSON.stringify(opts)}: ${b.length} bytes`);
    }
    if (b.length > 64){
      const e = bloscEncode(b, { typesize: 4 });
      for (let k = 0; k < 6; k++){
        const cut = 16 + Math.floor(r2() * (e.length - 16));
        assert.throws(() => C.bloscDecode(e, 0, cut, new Uint8Array(b.length), 0, b.length), C.Damaged, `blosc: cut at ${cut}`);
      }
      assert.throws(() => C.bloscDecode(e, 0, e.length, new Uint8Array(b.length + 4), 0, b.length + 4), C.Damaged, 'blosc: the wrong size');
    }
  }
  // Codecs it doesn't read say so.
  const z = bloscEncode(new Uint8Array(1000).fill(3), { typesize: 4 });
  for (const [code, name] of [[0, 'blosclz'], [2, 'snappy'], [4, 'zstd']]){
    const e = z.slice(); e[2] = (e[2] & 0x1f) | code << 5;
    assert.throws(() => C.bloscDecode(e, 0, e.length, new Uint8Array(1000), 0, 1000), new RegExp(name), `blosc: ${name}`);
  }
  // Half floats against the bit layout: sign, exponent rebiased 15 → 127, fraction moved up 13.
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (let h = 0; h < 65536; h++){
    const s = h >> 15, e = h >> 10 & 31, m = h & 1023;
    let want;
    if (e === 31) want = m ? NaN : (s ? -Infinity : Infinity);
    else if (e === 0) want = (s ? -1 : 1) * m / 1024 / 16384;                 // subnormal: m · 2^-24
    else { u[0] = (s << 31 | (e - 15 + 127) << 23 | m << 13) >>> 0; want = f[0]; }
    const got = C.halfToFloat(h);
    assert.ok(Object.is(got, want) || (Number.isNaN(got) && Number.isNaN(want)), `half ${h.toString(16)}: ${got}, not ${want}`);
  }
}

test('codecs: inflate against zlib, LZ4 and Blosc against encoders of their own, halves against their bits', () => codecChecks(C0));

/* ---- mutants ---------------------------------------------------------------------- */
const MUTANTS = [
  ['a length base off by one', 'const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13,', 'const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12,'],
  ['the distance extra bits', 'const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2,', 'const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 1, 2,'],
  ['code length order', 'const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6,', 'const CL_ORDER = [16, 17, 18, 0, 7, 8, 9, 6,'],
  ['fixed codes 280+ as 7 bits', 'l.fill(7, 256, 280); l.fill(8, 280, 288);', 'l.fill(7, 256, 288);'],
  ['repeat 16 adds 2', "v = lengths[i - 1]; rep = 3 + bits(2); }", "v = lengths[i - 1]; rep = 2 + bits(2); }"],
  ['repeat 18 from 10', 'else rep = 11 + bits(7);', 'else rep = 10 + bits(7);'],
  ['stored block not byte-aligned', 'bitbuf = 0; bitcnt = 0;                       // to a byte boundary', ';'],
  ['no Adler-32', "if ((((b << 16) | a) >>> 0) !== want) fail('zlib: the Adler-32 check fails');", ''],
  ['lz4 match length + 3', '    ml += 4;\n', '    ml += 3;\n'],
  ['lz4 offset big-endian', 'const off = src[s] | src[s + 1] << 8; s += 2;', 'const off = src[s] << 8 | src[s + 1]; s += 2;'],
  ['lz4 long literals stop early', "lit += b; } while (b === 255); }", "lit += b; } while (b === 254); }"],
  ['blosc shuffle undone the wrong way', 'dst[o + k * ts + j] = tmp[j * q + k];', 'dst[o + j * q + k] = tmp[k * ts + j];'],
  ['blosc never splits', 'const first = canSplit && !(flags & 0x10) ? ts : 1, other = first === 1 ? (canSplit ? ts : 0) : 1;', 'const first = 1, other = 0;'],
  ['blosc stored data ignored', 'if (flags & 2){', 'if (false){'],
  ['blosc leftover block full size', 'const last = i === nblocks - 1 && leftover, bsize = last ? leftover : blocksize;', 'const last = i === nblocks - 1 && leftover, bsize = blocksize;'],
  ['half subnormals scaled wrong', 'e === 0 ? s * f * 2 ** -24', 'e === 0 ? s * f * 2 ** -25'],
  ['half bias 16', ': s * (1 + f / 1024) * 2 ** (e - 15);', ': s * (1 + f / 1024) * 2 ** (e - 16);'],
];
test('codecs: every mutant of codecs.js is caught', { skip: !!process.env.VDB_CODECS }, async t => {
  const src = readFileSync(CODECS, 'utf8');
  for (const [k, [name, from, to]] of MUTANTS.entries()){
    assert.equal(src.split(from).length, 2, `mutant ${name}: its text must occur exactly once in codecs.js`);
    const file = join(HERE, '..', `mutant-codecs-${k}.js`);
    writeFileSync(file, src.replace(from, to));
    try {
      const M = await import(`${file}?${k}`);
      let caught = null;
      try { codecChecks(M); } catch (e){ caught = e; }
      assert.ok(caught, `mutant ${name} survived`);
      t.diagnostic(`mutant ${name}: ${String(caught.message).split('\n')[0].slice(0, 120)}`);
    } finally { rmSync(file, { force: true }); }
  }
});
