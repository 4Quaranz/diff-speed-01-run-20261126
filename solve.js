// A faster drop-in for makefun-diff 1.0.0, written from its header rule alone.
//
// run(input) returns make.fun's own patch of input { old, new }, two texts, as one
// JSON string: exactly what makefun-diff 1.0.0's diffPatch returns for the same input.
//
// The rule, as the reference states it: a text is cut after every "\n" (the only
// separator; a "\r" stays part of its line) and a last line with no "\n" is a line
// too. The common prefix of lines is kept, then the common suffix of what is left.
// Between them Myers's greedy search runs from the first lines: for d = 0, 1, 2, ...
// edits and each diagonal k = x - y from -d to d in steps of 2, the furthest point
// a path of d edits reaches on k is one old line past the furthest (d-1)-point on
// diagonal k - 1 (a deletion) or one new line past the furthest (d-1)-point on
// diagonal k + 1 (an insertion), whichever lies further into the old text, and the
// deletion when both reach one point; a move past the end of either text is no
// candidate, no edge diagonal is pruned, and from that point the path follows every
// run of lines equal in both as far as it goes. The first path to reach both ends
// is the script. The patch is a line "makefun-diff/1 old=N new=M hunks=H deleted=D
// inserted=I", then each hunk's line "@ os ol ns nl" and one line per line it
// covers ("=" kept, "-" deleted, "+" inserted; each run of changes lists its
// deletions before its insertions, up to 3 kept lines before and after it, and two
// runs at most 6 kept lines apart share a hunk). A line that ends its text with no
// newline is written with one and followed by a line "%". Identical texts are the
// first line alone.
//
// Speed comes from doing the same search on interned line ids (one integer per
// line, so every comparison in the search is an integer comparison) with the
// search's rows kept in one packed Int32Array — each row is the furthest points
// themselves, so the walk back reads them at no extra cost — instead of one heap
// object per path and per component. Nothing is cached from one case to the next and nothing here reads
// a clock, the environment or Math.random, so two runs answer byte for byte alike.

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/**
 * A text's lines, each with its "\n" (the last one without, when the text does not
 * end in one), interned through one shared map so the same line in both texts
 * gets the same id and equality of lines is equality of ids.
 */
function tokenize(text, lines, ids, intern) {
  let start = 0;
  for (;;) {
    const cut = text.indexOf('\n', start);
    if (cut === -1) break;
    const line = text.slice(start, cut + 1);
    lines.push(line);
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
    }
    ids.push(id);
    start = cut + 1;
  }
  if (start < text.length) {
    const line = text.slice(start);
    lines.push(line);
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
    }
    ids.push(id);
  }
}

/**
 * The runs of the edit script of a into b, [{ kind, count }] in order: the
 * header's rule, found by the greedy search and walked back from the end.
 * a and b are the lines left after the common prefix and suffix were taken off.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];

  // The search's rows, packed: row d starts at d * (d + 1) / 2 and holds d + 1
  // points, diagonal k = -d + 2j at slot j. The row is the furthest points
  // themselves, so writing a row stores it for the walk back at no extra cost,
  // and the two candidates on the row before are the slots beside the slot
  // being built: the deletion's is slot j - 1, the insertion's slot j.
  let traceCap = 1 << 20;
  let trace = new Int32Array(traceCap);
  const rowStart = (d) => (d * (d + 1)) >> 1;
  const ensureTrace = (d) => {
    const need = rowStart(d) + d + 1;
    if (need <= traceCap) return;
    let next = traceCap;
    while (next < need) next *= 2;
    const grown = new Int32Array(next);
    grown.set(trace);
    trace = grown;
    traceCap = next;
  };

  // Depth 0: the common run from the first lines, with no edit yet.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  if (x >= n && y >= m) return [];
  trace[0] = x;

  let D = -1;
  let kD = 0;
  outer: for (let d = 1; ; d++) {
    ensureTrace(d);
    const base = rowStart(d);
    const basePrev = rowStart(d - 1);
    // The candidates for slot j: xd the furthest point on diagonal k - 1, xi
    // the one on diagonal k + 1, both on the row before. The insertion's slot
    // of this j is the deletion's slot of the next, so each is read once; the
    // last slot's insertion has no diagonal on the row before, so it is -1.
    let xd = -1;
    let xi = trace[basePrev];
    for (let j = 0; j <= d; j++) {
      const k = -d + (j << 1);
      // A deletion is a candidate while an old line is left to delete; an
      // insertion while the new line it takes exists. The deletion wins ties.
      const canDel = xd >= 0 && xd < n;
      const canIns = xi >= 0 && xi - k <= m;
      let xx;
      if (canDel && canIns) {
        const byDel = xd + 1;
        xx = byDel >= xi ? byDel : xi;
      } else if (canDel) {
        xx = xd + 1;
      } else if (canIns) {
        xx = xi;
      } else {
        xx = -1;
      }
      if (xx >= 0) {
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        if (xx >= n && yy >= m) {
          trace[base + j] = xx;
          D = d;
          kD = k;
          break outer;
        }
      }
      trace[base + j] = xx;
      xd = xi;
      xi = j < d - 1 ? trace[basePrev + j + 1] : -1;
    }
  }

  // Walk back from both ends at depth D, diagonal kD: at each depth the kept run
  // is the snake the search ran there, and the edit is the one the search chose
  // by the same rule, read from the row before.
  const rev = [];
  x = n;
  y = m;
  let k = kD;
  for (let d = D; d >= 1; d--) {
    const base = rowStart(d - 1);
    // Diagonal k - 1 exists at depth d - 1 except at the left edge, k = -d, and
    // diagonal k + 1 except at the right edge, k = d.
    const vkm1 = k === -d ? -1 : trace[base + ((k - 1 + (d - 1)) >> 1)];
    const vkp1 = k === d ? -1 : trace[base + ((k + 1 + (d - 1)) >> 1)];
    const canDel = vkm1 >= 0 && vkm1 < n;
    const canIns = vkp1 >= 0 && vkp1 - k <= m;
    const byDel = canDel ? vkm1 + 1 : -1;
    const byIns = canIns ? vkp1 : -1;
    let xPre;
    let isDel;
    if (byDel >= byIns) {
      isDel = true;
      xPre = byDel;
    } else {
      isDel = false;
      xPre = byIns;
    }
    const keep = x - xPre;
    if (keep > 0) rev.push([KEEP, keep]);
    rev.push([isDel ? DELETE : INSERT, 1]);
    if (isDel) {
      x = xPre - 1;
      y = xPre - k;
      k -= 1;
    } else {
      x = xPre;
      y = xPre - k - 1;
      k += 1;
    }
  }
  if (x > 0) rev.push([KEEP, x]);

  // Forward order, with runs of one kind grown together.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const [kind, count] = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new (the header's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  // Identical texts are the first line alone; count their lines without building them.
  if (oldText === newText) {
    let cuts = 0;
    let at = -1;
    for (;;) {
      at = oldText.indexOf('\n', at + 1);
      if (at === -1) break;
      cuts++;
    }
    const lines = oldText.length === 0 ? 0 : (oldText.endsWith('\n') ? cuts : cuts + 1);
    return `makefun-diff/1 old=${lines} new=${lines} hunks=0 deleted=0 inserted=0\n`;
  }

  const intern = new Map();
  const aLines = [];
  const bLines = [];
  const aIds = [];
  const bIds = [];
  tokenize(oldText, aLines, aIds, intern);
  tokenize(newText, bLines, bIds, intern);
  const A = Int32Array.from(aIds);
  const B = Int32Array.from(bIds);
  const n = A.length;
  const m = B.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const r of editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix))) runs.push(r);
  if (suffix > 0) runs.push([KEEP, suffix]);
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last[0] === r[0]) last[1] += r[1];
    else merged.push([r[0], r[1]]);
  }

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of merged) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}
