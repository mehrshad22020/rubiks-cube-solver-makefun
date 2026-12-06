# Rubik's Cube Solver — make.fun entry

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mehrshad22020/rubiks-cube-solver-makefun/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mehrshad22020/rubiks-cube-solver-makefun/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

Entry for the [make.fun Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): one program answers 10 scrambled cubes in a single run, as short as possible in the half-turn metric.

## How it works

A from-scratch implementation of Herbert Kociemba's two-phase algorithm:

- **Phase 1** reaches the subgroup `<U, D, R2, F2, L2, B2>` (corners and edges oriented, slice edges in the slice), guided by BFS pruning tables over the twist/flip/slice coordinates.
- **Phase 2** finishes inside that subgroup, guided by pruning tables over the corner/edge permutation coordinates plus slice permutation and parity.
- All move and pruning tables are **generated at startup** from the cubie model (`cube.ts`), so the repository ships no lookup tables and stays small.

To beat the house two-phase baseline (which stops at its first solution of at most 22 moves), each cube is solved four ways and the shortest solution kept:

1. the cube itself (10M node budget),
2. the **inverse cube** (5M nodes — its search tree is different, and its solution inverts back),
3. the cube rotated so the solver's U/D axis is the original **R/L** (5M nodes),
4. the cube rotated so the solver's U/D axis is the original **B/F** (5M nodes).

A quick first-solution fallback always answers, then the budgeted attempts only replace it with strictly shorter solutions.

## Determinism

The search budgets work by **fixed node counts, never the wall clock**, and the program reads nothing outside `/input` and its own source. Two runs on the same set write byte-identical outputs. The whole 10-cube set runs in well under the 60-second wall budget on one CPU.

## Layout

- `main.ts` — driver: reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`
- `solver.ts` — two-phase solver: coordinates, generated tables, search, attempt plan
- `cube.ts` — cubie model, facelet parsing, whole-cube rotations, inverse cube
- `LICENSE` — MIT

## Local check

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 (TypeScript types stripped natively; erasable syntax only), no dependencies, no network.
