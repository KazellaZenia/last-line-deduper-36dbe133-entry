// Last-Line Deduper: keep each distinct line once, at its last occurrence.
//
// One backward pass over the raw bytes. Walking from the end, the first
// time a line is met is its last occurrence, so kept lines are discovered
// in reverse output order and compacted in place against the tail of the
// buffer; the answer is the tail slice. Lines are hashed (FNV-1a over
// every byte, accumulated while scanning for the line start) into an
// open-addressing table holding the kept copy's offset and length, and
// every table hit is verified byte for byte, so hash collisions and
// lines differing in any single byte stay distinct. No decoding: the
// comparison and the output are byte-exact for any UTF-8 content.
//
// Revision note (finisher repair): the table grows at 72% load and
// rehashes from the kept copies themselves, so no second pass over the
// input and no per-line string allocation ever happens; short kept
// lines copy byte-wise, long ones use copyWithin, and a line already
// sitting at the compaction frontier is not copied at all.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const name = readdirSync(inDir).find((entry) => entry.endsWith(".in")) as string;
const buf = readFileSync(inDir + "/" + name);
const a = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
const n = a.length;

if (n === 0) {
  writeFileSync((process.env.MAKEFUN_OUTPUT_DIR || "/output") + "/" + name.slice(0, -3) + ".out", buf);
} else {
  // Table sized from the file: about one slot per four input bytes,
  // doubled if distinct lines ever fill it past 72%.
  let cap = 1024;
  while (cap * 4 < n) cap <<= 1;
  let mask = cap - 1;
  let growAt = (cap * 0.72) | 0;
  let starts = new Int32Array(cap); // kept copy offset + 1; 0 = empty
  let lens = new Int32Array(cap);
  let distinct = 0;

  let w = n; // kept lines occupy a[w..n]
  let end = a[n - 1] === 10 ? n - 1 : n; // current line is a[s..end]
  let h = 2166136261 | 0; // FNV-1a offset basis

  for (let i = end - 1; i >= -1; i--) {
    const b = i >= 0 ? a[i] : 10;
    if (b !== 10) {
      h = Math.imul(h ^ b, 16777619);
      continue;
    }
    const s = i + 1;
    const len = end - s;
    let slot = (h ^ (h >>> 16)) & mask;
    for (;;) {
      const st1 = starts[slot];
      if (st1 === 0) {
        // First meeting from the end = last occurrence: keep this copy.
        const d = w - len - 1;
        if (d !== s) {
          if (len > 32) a.copyWithin(d, s, end);
          else for (let j = len - 1; j >= 0; j--) a[d + j] = a[s + j];
          a[d + len] = 10;
        }
        starts[slot] = d + 1;
        lens[slot] = len;
        w = d;
        if (++distinct === growAt) {
          // Grow: rehash kept copies (hash recomputed backward, same
          // FNV-1a order as the scan) into a table twice the size.
          const oldStarts = starts;
          const oldLens = lens;
          cap <<= 1;
          mask = cap - 1;
          growAt = (cap * 0.72) | 0;
          starts = new Int32Array(cap);
          lens = new Int32Array(cap);
          for (let q = 0; q < oldStarts.length; q++) {
            if (oldStarts[q] === 0) continue;
            const st = oldStarts[q] - 1;
            const ln = oldLens[q];
            let hh = 2166136261 | 0;
            for (let j = st + ln - 1; j >= st; j--) hh = Math.imul(hh ^ a[j], 16777619);
            let sl = (hh ^ (hh >>> 16)) & mask;
            while (starts[sl] !== 0) sl = (sl + 1) & mask;
            starts[sl] = st + 1;
            lens[sl] = ln;
          }
        }
        break;
      }
      const st = st1 - 1;
      if (lens[slot] === len) {
        let eq = 1;
        for (let j = 0; j < len; j++) {
          if (a[st + j] !== a[s + j]) { eq = 0; break; }
        }
        if (eq) break; // an identical line was already kept further down
      }
      slot = (slot + 1) & mask;
    }
    end = i;
    h = 2166136261 | 0;
  }

  const out = buf.subarray(w);
  writeFileSync(
    (process.env.MAKEFUN_OUTPUT_DIR || "/output") + "/" + name.slice(0, -3) + ".out",
    a[n - 1] === 10 ? out : Buffer.concat([out, Buffer.from("\n")]),
  );
}
