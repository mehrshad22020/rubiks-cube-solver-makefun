// Cubie model for a 3x3x3 cube.
//
// A state is corners (permutation + orientation) and edges (permutation +
// orientation). Corner slots are URF UFL ULB UBR DFR DLF DBL DRB (0..7);
// edge slots are UR UF UL UB DR DF DL DB FR FL BL BR (0..11). Facelets are
// named in Kociemba order: faces U R F D L B, nine facelets each, read row
// by row as the face is seen from outside.
//
// The six quarter-turn tables below are the unique tables the facelet
// geometry determines: rotate the layer's facelets 90 degrees clockwise as
// seen from outside the face, then read the cubie state off the solved cube.
// A corner's orientation counts which of its three facelets sits on U/D; an
// edge's orientation says whether its U/D facelet (F/B for slice edges) is
// on U/D.

export const FACES = 'URFDLB';

const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

export interface FaceTurn {
  cp: number[]; co: number[]; ep: number[]; eo: number[];
}

/** Six face turns, in U R F D L B order. `cp[to]` is the piece that moves
 *  into slot `to`, `co[to]` the orientation added there; same for edges. */
export const TURNS: FaceTurn[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet index of face `face`, position `n` (1-based, row-major).
const at = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;

// For each cubie slot, the facelet indices of its stickers in the order the
// slot's colour name lists them.
const CORNER_STICKERS = [
  [at('U', 9), at('R', 1), at('F', 3)], [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)], [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)], [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)], [at('D', 9), at('R', 9), at('B', 7)],
];
const EDGE_STICKERS = [
  [at('U', 6), at('R', 2)], [at('U', 8), at('F', 2)], [at('U', 4), at('L', 2)], [at('U', 2), at('B', 2)],
  [at('D', 6), at('R', 8)], [at('D', 2), at('F', 8)], [at('D', 4), at('L', 8)], [at('D', 8), at('B', 8)],
  [at('F', 6), at('R', 4)], [at('F', 4), at('L', 6)], [at('B', 6), at('L', 4)], [at('B', 4), at('R', 6)],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export interface Cube { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

export function solved(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** Apply the face turn `t` to the state, in place (state = state * t). */
export function applyTurn(c: Cube, t: FaceTurn): void {
  const oldCp = c.cp.slice(), oldCo = c.co.slice();
  const oldEp = c.ep.slice(), oldEo = c.eo.slice();
  for (let to = 0; to < 8; to++) {
    const from = t.cp[to];
    c.cp[to] = oldCp[from];
    c.co[to] = (oldCo[from] + t.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = t.ep[to];
    c.ep[to] = oldEp[from];
    c.eo[to] = (oldEo[from] + t.eo[to]) % 2;
  }
}

/** One quarter turn of face `face` (0..5), in place. */
export function quarter(c: Cube, face: number): void {
  applyTurn(c, TURNS[face]);
}

/** Move number m = face*3 + power (0 quarter, 1 half, 2 counter-quarter). */
export function doMove(c: Cube, m: number): void {
  const face = (m / 3) | 0;
  for (let k = 0; k <= m % 3; k++) quarter(c, face);
}

export function doMoves(c: Cube, moves: number[]): void {
  for (const m of moves) doMove(c, m);
}

export function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

/** Facelet string of the state (Kociemba order). */
export function faceletsOf(c: Cube): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_STICKERS[i][(n + c.co[i]) % 3]] = CORNER_NAMES[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_STICKERS[i][(n + c.eo[i]) % 2]] = EDGE_NAMES[c.ep[i]][n];
  }
  return out.join('');
}

/** The cube a facelet string names, or null when it names no reachable cube. */
export function cubeFromFacelets(s: string): Cube | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solved();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    // Orientation: which sticker of this corner sits on U/D.
    let ori = 0;
    while (ori < 3 && s[CORNER_STICKERS[i][ori]] !== 'U' && s[CORNER_STICKERS[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_STICKERS[i][(ori + 1) % 3]];
    const col2 = s[CORNER_STICKERS[i][(ori + 2) % 3]];
    const j = CORNER_NAMES.findIndex((cc) => cc[0] === s[CORNER_STICKERS[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_STICKERS[i][0]];
    const b = s[EDGE_STICKERS[i][1]];
    let j = EDGE_NAMES.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_NAMES.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (faceletsOf(c) !== s) return null;
  return c;
}

/** Display name of move number m, e.g. U, U2, U'. */
export const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** Inverse of a move list: reverse order, invert each move. */
export function invertMoves(moves: number[]): number[] {
  return moves.slice().reverse().map((m) => (m % 3 === 1 ? m : ((m / 3) | 0) * 3 + (2 - (m % 3))));
}

/** The cube state that undoes c (applying c then its inverse solves it). */
export function invertCube(c: Cube): Cube {
  const inv = solved();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}

// ------------------------------------------------------- whole-cube rotations
// A rotation moves every facelet to another position and renames its colour
// to the face it now occupies, so the string stays in the fixed scheme
// (centres still read U R F D L B). Solving the rotated cube with a different
// G1 axis and mapping the moves back is how the solver tries another axis:
// rotating U->R makes the solver's U/D the original R/L.

type Vec = [number, number, number];

// (row, col) of a facelet on face `face`, seen from outside, as (x, y, z)
// with U up and F facing +z. Rows/cols are 0..2.
function xyz(face: number, r: number, col: number): Vec {
  switch (face) {
    case 0: return [col - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - col];
    case 2: return [col - 1, 1 - r, 1];
    case 3: return [col - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, col - 1];
    default: return [1 - col, 1 - r, -1];
  }
}
const NORMALS: Vec[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

// (row, col) on face `face` of the cubie at (x, y, z).
function rc(face: number, x: number, y: number, z: number): [number, number] {
  switch (face) {
    case 0: return [z + 1, x + 1];
    case 1: return [1 - y, 1 - z];
    case 2: return [1 - y, x + 1];
    case 3: return [1 - z, x + 1];
    case 4: return [1 - y, z + 1];
    default: return [1 - y, 1 - x];
  }
}
function faceOfNormal(nx: number, ny: number, nz: number): number {
  for (let f = 0; f < 6; f++) {
    if (NORMALS[f][0] === nx && NORMALS[f][1] === ny && NORMALS[f][2] === nz) return f;
  }
  throw new Error('bad normal');
}

type RotFn = (x: number, y: number, z: number) => Vec;
const ROTATIONS: Record<string, RotFn> = {
  id: (x, y, z) => [x, y, z],
  z: (x, y, z) => [y, -x, z], // U -> R: solver's U/D become the original R/L
  x: (x, y, z) => [x, z, -y], // U -> B: solver's U/D become the original B/F
};

export interface Rotation { perm: number[]; faceMap: number[]; relabel: number[]; }

/** perm[newPos] = oldPos; faceMap[newFace] = oldFace; relabel[oldFace] = newFace. */
export function makeRotation(name: string): Rotation {
  const rot = ROTATIONS[name];
  const perm = new Array<number>(54);
  const faceMap = new Array<number>(6);
  const relabel = new Array<number>(6);
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [x, y, z] = xyz(f, r, c);
        const [nx, ny, nz] = rot(x, y, z);
        const n = NORMALS[f];
        const [nnx, nny, nnz] = rot(n[0], n[1], n[2]);
        const nf = faceOfNormal(nnx, nny, nnz);
        const [nr, nc] = rc(nf, nx, ny, nz);
        perm[nf * 9 + nr * 3 + nc] = f * 9 + r * 3 + c;
      }
    }
  }
  for (let f = 0; f < 6; f++) {
    const np = perm.indexOf(f * 9 + 4);
    faceMap[(np / 9) | 0] = f;
    relabel[f] = (np / 9) | 0;
  }
  return { perm, faceMap, relabel };
}

/** Facelet string of the cube rotated by `rot`, colours renamed to the fixed scheme. */
export function rotateFacelets(s: string, rot: Rotation): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[rot.relabel[FACES.indexOf(s[rot.perm[i]])]];
  return out.join('');
}

/** Map a move found on the rotated cube back to a move on the original cube. */
export function mapMoveBack(m: number, faceMap: number[]): number {
  return faceMap[(m / 3) | 0] * 3 + (m % 3);
}
