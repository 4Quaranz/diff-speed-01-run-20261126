# Diff two texts faster — diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/4Quaranz/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/4Quaranz/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers every
case with makefun-diff's own patch, byte for byte, and does it in a fraction of
the house baseline's CPU time.

## How it works

- **Lines are interned to integer ids** (one shared map for both texts), so every
  comparison inside the search is an integer comparison instead of a string one.
- **The same greedy Myers search** the reference specifies — common prefix, then
  common suffix, then the search from the first lines, furthest point per
  diagonal, deletion winning ties, no edge diagonal pruned, every run of equal
  lines followed as far as it goes — run on those ids with the furthest points
  kept in flat `Int32Array`s instead of one heap object per path and per
  component.
- **The whole search's rows are recorded** in one packed `Int32Array`, and the
  script is walked back from both ends using those rows, so the answer is the
  first path to reach both ends, exactly as the reference finds it.
- **The patch is built the same way**: change runs with deletions before
  insertions, up to 3 kept lines before and after each run, runs at most 6 kept
  lines apart sharing a hunk, and a line with no trailing newline written with
  one and followed by `%`. Identical texts answer with the first line alone.
- Nothing is cached from one case to the next, and nothing reads a clock, the
  environment or `Math.random`, so two runs answer byte for byte alike.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

With `/input/cases.json` in place this writes `out/answers.json`: a JSON array
of the answers, one per case, in the cases' order. Each answer is
makefun-diff's patch of its case's `{ old, new }`, one JSON string.

## Files

- `solve.js` — the entry: an ES module with no dependencies, `run(input)`.
- `main.ts` — the program the harness runs: reads `/input/cases.json`, answers
  each case with `run`, writes `/output/answers.json`.
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?ref=scveefga&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
