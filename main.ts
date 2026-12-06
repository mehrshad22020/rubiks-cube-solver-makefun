// Rubik's Cube solver entry for make.fun's rubiks-cube-solver-01-run-20261206.
//
// Reads every /input/<id>/cube.txt (54-letter facelet string, Kociemba order),
// writes /output/<id>/solution.txt with the shortest solution found.
//
// Deterministic by construction: the search budgets work by fixed node counts,
// never by the wall clock, and reads nothing outside /input and this program's
// own source. Two runs on the same set write byte-identical outputs.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moveName } from './cube.ts';
import { solveEntry } from './solver.ts';

const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(IN_DIR).sort()) {
  const facelets = readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim();
  const moves = solveEntry(facelets);
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
