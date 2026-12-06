// Kociemba's two-phase algorithm, implemented here from the algorithm's
// description (coordinates, move tables, pruning tables, iterative-deepening
// search). No solver code was copied: every table is generated at startup
// from the cubie model in cube.ts, and the search driver below is my own.
//
// Phase 1 reaches the subgroup G1 = <U, D, R2, F2, L2, B2> (corners and edges
// oriented, slice edges in the slice). Phase 2 finishes inside G1.
//
// Coordinates (all read off the cubie state):
//   twist    corner orientation, 3^7 = 2187
//   flip     edge orientation, 2^11 = 2048
//   frtobr   the 4 slice edges (FR FL BL BR) among the 12 edge slots:
//            C(12,4)*4! = 11880, coord = comb*24 + perm. comb 494 means the
//            slice edges sit in the slice.
//   urftodlf 6 corners (URF..DLF) among the 8 corner slots: C(8,6)*6! = 20160
//   urtoul   3 edges (UR UF UL) among 12: C(12,3)*3! = 1320
//   ubtodf   3 edges (UB DR DF) among 12: 1320
//   urtodf   6 edges (UR..DF) among the 8 non-slice slots (only meaningful
//            in G1): C(8,6)*6! = 20160; built at a phase-1 leaf by merging
//            urtoul + ubtodf
//   parity   corner permutation parity (one bit, flips on every quarter turn)
//
// Pruning tables (BFS distances, Uint8):
//   sliceTwist  (twist, slice) -> depth, 2187*495
//   sliceFlip   (flip, slice) -> depth, 2048*495
//   sliceURFtoDLFParity / sliceURtoDFParity
//            (coord, slicePerm, parity) -> depth, 20160*24*2, where
//            slicePerm = frtobr % 24 once the slice is in place.
// The search counts nodes, never the clock, so it is deterministic: the same
// input always yields the same bytes. Budgets are fixed node counts.

import { TURNS, cubeFromFacelets, faceletsOf, invertCube, invertMoves, makeRotation, mapMoveBack, rotateFacelets } from './cube.ts';
import type { Cube } from './cube.ts';

// ---------------------------------------------------------------- combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];

/** Binomial coefficients C(n, k) for n <= 12, computed once. */
const CNK: number[][] = Array.from({ length: 13 }, (_, n) =>
  Array.from({ length: 13 }, (_, k) => {
    if (k < 0 || k > n) return 0;
    let kk = k > n - k ? n - k : k;
    let s = 1;
    for (let i = 0; i < kk; i++) s = (s * (n - i)) / (i + 1);
    return Math.round(s);
  }),
);
const choose = (n: number, k: number): number => (k < 0 || k > n ? 0 : CNK[n][k]);

/** A coordinate tracking k distinguished pieces among n slots.
 *  coord = comb * k! + perm, comb in [0, C(n,k)), perm in [0, k!).
 *  comb is the lexicographic combination index sum_j C(pos_j, j+1) over the
 *  pieces' slots in increasing order; perm is the Lehmer code of the pieces
 *  in that slot order. */
interface SubCoord { pieces: number[]; wanted: Uint8Array; n: number; k: number; size: number; }
function subCoord(pieces: number[], n: number): SubCoord {
  const wanted = new Uint8Array(n);
  for (const p of pieces) wanted[p] = 1;
  return { pieces, wanted, n, k: pieces.length, size: choose(n, pieces.length) * FACT[pieces.length] };
}

// Scratch arrays so coordinate read/write never allocates.
const S_POS = new Array<number>(12);
const S_SEQ = new Array<number>(12);
const S_REM = new Array<number>(12);

function subGet(state: number[], c: SubCoord): number {
  let np = 0;
  for (let p = 0; p < c.n; p++) {
    const piece = state[p];
    if (piece >= 0 && c.wanted[piece]) { S_POS[np] = p; S_SEQ[np] = piece; np++; }
  }
  let comb = 0;
  for (let j = 0; j < c.k; j++) comb += CNK[S_POS[j]][j + 1];
  for (let j = 0; j < c.k; j++) S_REM[j] = c.pieces[j];
  let perm = 0;
  let remLen = c.k;
  for (let j = 0; j < c.k; j++) {
    let idx = 0;
    while (S_REM[idx] !== S_SEQ[j]) idx++;
    perm = perm * (c.k - j) + idx;
    for (let q = idx; q < remLen - 1; q++) S_REM[q] = S_REM[q + 1];
    remLen--;
  }
  return comb * FACT[c.k] + perm;
}

/** Place the k pieces per coord; the rest get the remaining pieces ascending. */
function subSet(state: number[], c: SubCoord, coord: number): void {
  const perm = coord % FACT[c.k];
  let comb = (coord / FACT[c.k]) | 0;
  for (let j = c.k - 1; j >= 0; j--) {
    let p = c.n - 1;
    while (CNK[p][j + 1] > comb) p--;
    S_POS[j] = p;
    comb -= CNK[p][j + 1];
  }
  for (let j = 0; j < c.k; j++) S_REM[j] = c.pieces[j];
  let r = perm;
  let remLen = c.k;
  for (let j = 0; j < c.k; j++) {
    const f = FACT[c.k - 1 - j];
    const idx = (r / f) | 0;
    r -= idx * f;
    S_SEQ[j] = S_REM[idx];
    for (let q = idx; q < remLen - 1; q++) S_REM[q] = S_REM[q + 1];
    remLen--;
  }
  for (let p = 0; p < c.n; p++) state[p] = -1;
  for (let j = 0; j < c.k; j++) state[S_POS[j]] = S_SEQ[j];
  let oi = 0;
  for (let p = 0; p < c.n; p++) {
    if (state[p] === -1) { while (oi < c.n && c.wanted[oi]) oi++; state[p] = oi++; }
  }
}

/** Place only the k pieces; every other slot gets -1 (merge-table building). */
function subSetPartial(state: number[], c: SubCoord, coord: number): void {
  const perm = coord % FACT[c.k];
  let comb = (coord / FACT[c.k]) | 0;
  for (let j = c.k - 1; j >= 0; j--) {
    let p = c.n - 1;
    while (CNK[p][j + 1] > comb) p--;
    S_POS[j] = p;
    comb -= CNK[p][j + 1];
  }
  for (let j = 0; j < c.k; j++) S_REM[j] = c.pieces[j];
  let r = perm;
  let remLen = c.k;
  for (let p = 0; p < c.n; p++) state[p] = -1;
  for (let j = 0; j < c.k; j++) {
    const f = FACT[c.k - 1 - j];
    const idx = (r / f) | 0;
    r -= idx * f;
    state[S_POS[j]] = S_REM[idx];
    for (let q = idx; q < remLen - 1; q++) S_REM[q] = S_REM[q + 1];
    remLen--;
  }
}

function twistGet(co: number[]): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co: number[], t: number): void {
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function flipGet(eo: number[]): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo: number[], f: number): void {
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = (2 - (s % 2)) % 2;
}
function cornerParity(cp: number[]): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- coordinate sizes

const FRtoBR = subCoord([8, 9, 10, 11], 12); // 11880
const URFtoDLF = subCoord([0, 1, 2, 3, 4, 5], 8); // 20160
const URtoDF = subCoord([0, 1, 2, 3, 4, 5], 12); // 20160 once in G1
const URtoUL = subCoord([0, 1, 2], 12); // 1320
const UBtoDF = subCoord([3, 4, 5], 12); // 1320
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880;
const N_SLICE = 495; // combinations of the 4 slice edges among 12 slots
const N_SLICEPERM = 24; // permutations of the 4 slice edges
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;

// ---------------------------------------------------------------- tables

// Phase-2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IS_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IS_MOVES2[m] = 1;

/** Moves allowed after a move of face `last` (face 6 = start). No face twice
 *  running; opposite faces only in the order U D, R L, F B, so a commuting
 *  pair is tried once. */
const NEXT1: Int8Array[] = [];
const NEXT2: Int8Array[] = [];
for (let last = 0; last < 7; last++) {
  const out1: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out1.push(face * 3 + p);
    }
  }
  NEXT1.push(Int8Array.from(out1));
  NEXT2.push(Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));
}

interface Tables {
  twist: Int32Array; flip: Int32Array; frtobr: Int32Array; urftodlf: Int32Array;
  urtodf: Int32Array; urtoul: Int32Array; ubtodf: Int32Array;
  sliceMove: Int16Array; slicePermMove: Int16Array; merge: Int32Array;
  sliceTwist: Uint8Array; sliceFlip: Uint8Array;
  sliceURFtoDLFParity: Uint8Array; sliceURtoDFParity: Uint8Array;
}
let T: Tables | null = null;

function freshCube(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Scratch buffers so applying a face turn never allocates while building tables.
const B_CP = new Array<number>(8);
const B_CO = new Array<number>(8);
const B_EP = new Array<number>(12);
const B_EO = new Array<number>(12);
function applyFace(st: Cube, face: number): void {
  const m = TURNS[face];
  for (let i = 0; i < 8; i++) { B_CP[i] = st.cp[i]; B_CO[i] = st.co[i]; }
  for (let i = 0; i < 12; i++) { B_EP[i] = st.ep[i]; B_EO[i] = st.eo[i]; }
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; st.cp[to] = B_CP[from]; st.co[to] = (B_CO[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; st.ep[to] = B_EP[from]; st.eo[to] = (B_EO[from] + m.eo[to]) % 2; }
}

/** Move table: table[coord*18 + move] = coord after the move. Built by
 *  setting each coordinate value on a cube, turning each face three times
 *  (recording after each quarter turn), and reading the coordinate back. */
function buildMoveTable(size: number, setFn: (st: Cube, v: number) => void, getFn: (st: Cube) => number): Int32Array {
  const table = new Int32Array(size * 18);
  const st = freshCube();
  for (let i = 0; i < size; i++) {
    setFn(st, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyFace(st, f);
        table[i * 18 + f * 3 + p] = getFn(st);
      }
      applyFace(st, f); // fourth turn restores the set state
    }
  }
  return table;
}

export function initTables(): void {
  if (T !== null) return;
  const twist = buildMoveTable(N_TWIST, (st, v) => twistSet(st.co, v), (st) => twistGet(st.co));
  const flip = buildMoveTable(N_FLIP, (st, v) => flipSet(st.eo, v), (st) => flipGet(st.eo));
  const frtobr = buildMoveTable(N_FRTOBR, (st, v) => subSet(st.ep, FRtoBR, v), (st) => subGet(st.ep, FRtoBR));
  const urftodlf = buildMoveTable(N_URFTODLF, (st, v) => subSet(st.cp, URFtoDLF, v), (st) => subGet(st.cp, URFtoDLF));
  const urtodf = buildMoveTable(N_URTODF, (st, v) => subSet(st.ep, URtoDF, v), (st) => subGet(st.ep, URtoDF));
  const urtoul = buildMoveTable(N_URTOUL, (st, v) => subSet(st.ep, URtoUL, v), (st) => subGet(st.ep, URtoUL));
  const ubtodf = buildMoveTable(N_UBTODF, (st, v) => subSet(st.ep, UBtoDF, v), (st) => subGet(st.ep, UBtoDF));

  // sliceMove[slice*18+m]: the slice combination (frtobr / 24) after the move.
  const sliceMove = new Int16Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = (frtobr[(s * 24) * 18 + m] / 24) | 0;
  }
  // slicePermMove[perm*18+m]: the slice-edge permutation (0..23) after a
  // phase-2 move, from a state with the slice in place (combination 494).
  const slicePermMove = new Int16Array(N_SLICEPERM * 18);
  for (let s = 0; s < N_SLICEPERM; s++) {
    for (let m = 0; m < 18; m++) slicePermMove[s * 18 + m] = frtobr[(494 * 24 + s) * 18 + m] % 24;
  }
  // merge[urtoul*336 + ubtodf] = urtodf, defined when both coordinates are
  // < 336, i.e. all six edges sit in the eight non-slice slots: the G1 case.
  // Each coordinate's placement is built once, then pairs are combined.
  const merge = new Int32Array(336 * 336);
  const placeX: number[][] = [];
  const placeY: number[][] = [];
  for (let x = 0; x < 336; x++) {
    const ep = new Array<number>(12);
    subSetPartial(ep, URtoUL, x);
    placeX.push(ep);
  }
  for (let y = 0; y < 336; y++) {
    const ep = new Array<number>(12);
    subSetPartial(ep, UBtoDF, y);
    placeY.push(ep);
  }
  const combined = new Array<number>(12);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      let ok = true;
      for (let i = 0; i < 12; i++) combined[i] = placeY[y][i];
      for (let i = 0; i < 8; i++) {
        if (placeX[x][i] !== -1) {
          if (combined[i] !== -1) { ok = false; break; }
          combined[i] = placeX[x][i];
        }
      }
      merge[x * 336 + y] = ok ? subGet(combined, URtoDF) : -1;
    }
  }

  // Pruning tables by BFS. The phase-1 target is (twist/flip 0, slice 494):
  // in this coordinate's convention the slice-in-place combination is 494,
  // not 0, so the BFS starts at index N_SLICE - 1. Starting at 0 would make
  // the distance to G1 never 0 and the search hang.
  const sliceTwist = (() => {
    const size = N_SLICE * N_TWIST;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    table[N_SLICE - 1] = 0;
    queue[0] = N_SLICE - 1;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const i = queue[head++];
      const d = table[i];
      const slice = i % N_SLICE;
      const baseT = ((i / N_SLICE) | 0) * 18;
      const baseS = slice * 18;
      for (let m = 0; m < 18; m++) {
        const j = twist[baseT + m] * N_SLICE + sliceMove[baseS + m];
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    return table;
  })();
  const sliceFlip = (() => {
    const size = N_SLICE * N_FLIP;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    table[N_SLICE - 1] = 0;
    queue[0] = N_SLICE - 1;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const i = queue[head++];
      const d = table[i];
      const slice = i % N_SLICE;
      const baseF = ((i / N_SLICE) | 0) * 18;
      const baseS = slice * 18;
      for (let m = 0; m < 18; m++) {
        const j = flip[baseF + m] * N_SLICE + sliceMove[baseS + m];
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    return table;
  })();
  const sliceURFtoDLFParity = (() => {
    const size = N_SLICEPERM * N_URFTODLF * 2;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    table[0] = 0;
    queue[0] = 0;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const i = queue[head++];
      const d = table[i];
      const parity = i % 2;
      const slice = ((i / 2) | 0) % N_SLICEPERM;
      const baseC = (((i / 2) / N_SLICEPERM) | 0) * 18;
      const baseS = slice * 18;
      for (let k = 0; k < MOVES2.length; k++) {
        const m = MOVES2[k];
        const j = (urftodlf[baseC + m] * N_SLICEPERM + slicePermMove[baseS + m]) * 2 + (parity ^ (m % 3 === 1 ? 0 : 1));
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    return table;
  })();
  const sliceURtoDFParity = (() => {
    const size = N_SLICEPERM * N_URTODF * 2;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    table[0] = 0;
    queue[0] = 0;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const i = queue[head++];
      const d = table[i];
      const parity = i % 2;
      const slice = ((i / 2) | 0) % N_SLICEPERM;
      const baseC = (((i / 2) / N_SLICEPERM) | 0) * 18;
      const baseS = slice * 18;
      for (let k = 0; k < MOVES2.length; k++) {
        const m = MOVES2[k];
        const j = (urtodf[baseC + m] * N_SLICEPERM + slicePermMove[baseS + m]) * 2 + (parity ^ (m % 3 === 1 ? 0 : 1));
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    return table;
  })();
  T = { twist, flip, frtobr, urftodlf, urtodf, urtoul, ubtodf, sliceMove, slicePermMove, merge, sliceTwist, sliceFlip, sliceURFtoDLFParity, sliceURtoDFParity };
}

// ---------------------------------------------------------------- the search

/** Debug probe (used by local tests): initial coordinates + phase distances of a cube. */
export function probeCube(cube: Cube): { flip: number; twist: number; frtobr: number; urftodlf: number; urtoul: number; ubtodf: number; parity: number; slice: number; dist1: number; dist2: number; urtodf: number } {
  if (T === null) initTables();
  const t = T as Tables;
  const flip = flipGet(cube.eo);
  const twist = twistGet(cube.co);
  const frtobr = subGet(cube.ep, FRtoBR);
  const urftodlf = subGet(cube.cp, URFtoDLF);
  const urtoul = subGet(cube.ep, URtoUL);
  const ubtodf = subGet(cube.ep, UBtoDF);
  const parity = cornerParity(cube.cp);
  const slice = (frtobr / N_SLICEPERM) | 0;
  const dist1 = Math.max(t.sliceFlip[N_SLICE * flip + slice], t.sliceTwist[N_SLICE * twist + slice]);
  const urtodf = t.merge[urtoul * 336 + ubtodf];
  const dist2 = urtodf < 0 ? -1 : Math.max(
    t.sliceURtoDFParity[(N_SLICEPERM * urtodf + (frtobr % N_SLICEPERM)) * 2 + parity],
    t.sliceURFtoDLFParity[(N_SLICEPERM * urftodlf + (frtobr % N_SLICEPERM)) * 2 + parity],
  );
  return { flip, twist, frtobr, urftodlf, urtoul, ubtodf, parity, slice, dist1, dist2, urtodf };
}

export interface SolveResult { moves: number[] | null; nodes: number; }

/**
 * Shortest solution of the cube found within `nodeBudget` nodes and
 * `maxLength` moves. With `first` it stops at the first solution (the quick
 * fallback). The search is iterative deepening on the phase-1 depth; every
 * phase-1 leaf in G1 is tried in phase 2 at increasing depth while the total
 * stays under the best length found. Deterministic: node-counted budget,
 * fixed move order.
 */
export function solveCube(cube: Cube, opts: { maxLength?: number; nodes?: number; first?: boolean } = {}): SolveResult {
  if (T === null) initTables();
  const t = T as Tables;
  const maxLength = opts.maxLength ?? 22;
  const nodeBudget = opts.nodes ?? Infinity;
  const firstOnly = opts.first ?? false;

  const flip0 = flipGet(cube.eo);
  const twist0 = twistGet(cube.co);
  const frtobr0 = subGet(cube.ep, FRtoBR);
  const urftodlf0 = subGet(cube.cp, URFtoDLF);
  const urtoul0 = subGet(cube.ep, URtoUL);
  const ubtodf0 = subGet(cube.ep, UBtoDF);
  const parity0 = cornerParity(cube.cp);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const twistT = t.twist;
  const flipT = t.flip;
  const frtobrT = t.frtobr;
  const urftodlfT = t.urftodlf;
  const urtodfT = t.urtodf;
  const urtoulT = t.urtoul;
  const ubtodfT = t.ubtodf;
  const slicePermT = t.slicePermMove;
  const sliceTwistT = t.sliceTwist;
  const sliceFlipT = t.sliceFlip;
  const pURF = t.sliceURFtoDLFParity;
  const pUR = t.sliceURtoDFParity;

  const dist1 = (flip: number, twist: number, slice: number): number => {
    const a = sliceFlipT[N_SLICE * flip + slice];
    const b = sliceTwistT[N_SLICE * twist + slice];
    return a > b ? a : b;
  };
  const dist2 = (urtodf: number, urftodlf: number, slice: number, parity: number): number => {
    const a = pUR[(N_SLICEPERM * urtodf + slice) * 2 + parity];
    const b = pURF[(N_SLICEPERM * urftodlf + slice) * 2 + parity];
    return a > b ? a : b;
  };

  function phase2(depth: number, togo: number, urtodf: number, urftodlf: number, slice: number, parity: number, last: number): boolean {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, slice, parity) === 0;
    if (dist2(urtodf, urftodlf, slice, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urtodfT[urtodf * 18 + m], urftodlfT[urftodlf * 18 + m], slicePermT[slice * 18 + m], parity ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = urftodlfT[urftodlf * 18 + m];
      frtobr = frtobrT[frtobr * 18 + m];
      parity = parity ^ (m % 3 === 1 ? 0 : 1);
      urtoul = urtoulT[urtoul * 18 + m];
      ubtodf = ubtodfT[ubtodf * 18 + m];
    }
    const urtodf = t.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return; // unreachable in G1; defensive
    const slice = frtobr % N_SLICEPERM;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, slice, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, slice, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, frtobr: number, parity: number, last: number): void {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      // Slice extraction is frtobr / 24 (the coordinate is comb*24 + perm);
      // dividing by 495 would read slice 23 for the solved cube and hang.
      if (dist1(flip, twist, (frtobr / N_SLICEPERM) | 0) === 0 && (depth === 0 || !IS_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, (frtobr / N_SLICEPERM) | 0) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[flip * 18 + m], twistT[twist * 18 + m], frtobrT[frtobr * 18 + m], parity ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, frtobr0, parity0, 6);
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// ---------------------------------------------------------------- entry plan

const ID_BUDGET = 10_000_000;
const VARIANT_BUDGET = 5_000_000;
const ROT_Z = makeRotation('z');
const ROT_X = makeRotation('x');

/**
 * Solve one facelet string. First a quick first-solution fallback (always
 * answers), then budgeted improvement attempts on four views of the same cube
 * — the cube itself, its inverse, and two whole-cube rotations (different G1
 * axes) — keeping the shortest solution found. Fixed node budgets throughout,
 * so the result is deterministic and the wall time is bounded by work, not by
 * the clock. A 14-move (or shorter) solution already scores the maximum, so
 * the attempts stop there.
 */
export function solveEntry(facelets: string): number[] {
  initTables();
  const cube = cubeFromFacelets(facelets);
  if (cube === null) throw new Error('cube.txt names no cube');
  const first = solveCube(cube, { maxLength: 22, first: true });
  if (first.moves === null) throw new Error('no solution within 22 moves');
  let best = first.moves;
  let bestLen = best.length;

  const attempts: { facelets: string; kind: string }[] = [
    { facelets, kind: 'id' },
    { facelets: faceletsOf(invertCube(cube)), kind: 'inv' },
    { facelets: rotateFacelets(facelets, ROT_Z), kind: 'z' },
    { facelets: rotateFacelets(facelets, ROT_X), kind: 'x' },
  ];
  for (let a = 0; a < attempts.length; a++) {
    if (bestLen <= 14) break;
    const budget = a === 0 ? ID_BUDGET : VARIANT_BUDGET;
    const c = cubeFromFacelets(attempts[a].facelets);
    if (c === null) continue;
    const r = solveCube(c, { maxLength: bestLen - 1, nodes: budget });
    if (r.moves !== null && r.moves.length < bestLen) {
      const kind = attempts[a].kind;
      if (kind === 'inv') best = invertMoves(r.moves);
      else if (kind === 'z') best = r.moves.map((m) => mapMoveBack(m, ROT_Z.faceMap));
      else if (kind === 'x') best = r.moves.map((m) => mapMoveBack(m, ROT_X.faceMap));
      else best = r.moves;
      bestLen = best.length;
    }
  }
  return best;
}
