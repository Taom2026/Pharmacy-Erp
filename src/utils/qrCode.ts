// Pure, zero-dependency ISO/IEC 18004 QR Code encoder (Byte Mode, ECC Level L, Versions 1..6).
// Supports up to 134 UTF-8 bytes — ideal for compact invoice lookup references such as
// "TOM-INV:RCP-2026-00001" with zero external packages and 100% offline execution.

export interface QrMatrix {
  version: number;
  size: number; // modules per side (21..41)
  modules: boolean[][]; // true = dark
}

// Capacity & RS parameters for ECC Level L (Byte Mode)
// [version, dataCodewords, eccCodewords, alignmentCenters]
const QR_SPECS: ReadonlyArray<{
  version: number;
  size: number;
  dataCodewords: number;
  eccCodewords: number;
  align: number[];
}> = [
  { version: 1, size: 21, dataCodewords: 19, eccCodewords: 7, align: [] },
  { version: 2, size: 25, dataCodewords: 34, eccCodewords: 10, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, eccCodewords: 15, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, eccCodewords: 20, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, eccCodewords: 26, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, eccCodewords: 18 * 2, align: [6, 34] },
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const ecc = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ ecc[0];
    for (let j = 0; j < eccLen - 1; j++) {
      ecc[j] = ecc[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    ecc[eccLen - 1] = gfMul(gen[eccLen], factor);
  }
  return ecc;
}

function computeFormatBits(mask: number): number {
  // ECC Level L = 01
  const data = (0b01 << 3) | (mask & 0x7);
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function buildDataCodewords(bytes: Uint8Array, dataCap: number): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1..9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const maxBits = dataCap * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(dataCap);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[idx++] = b;
  }
  let toggle = true;
  while (idx < dataCap) {
    out[idx++] = toggle ? 0xec : 0x11;
    toggle = !toggle;
  }
  return out;
}

function buildCodewordStream(versionIdx: number, bytes: Uint8Array): Uint8Array {
  const spec = QR_SPECS[versionIdx];
  const data = buildDataCodewords(bytes, spec.dataCodewords);

  // Version 6 (ECC L) uses 2 blocks of 68 data + 18 ecc each; Versions 1..5 use 1 block.
  if (spec.version === 6) {
    const b1 = data.slice(0, 68);
    const b2 = data.slice(68, 136);
    const e1 = rsComputeEcc(b1, 18);
    const e2 = rsComputeEcc(b2, 18);
    const stream = new Uint8Array(136 + 36);
    let pos = 0;
    for (let i = 0; i < 68; i++) {
      stream[pos++] = b1[i];
      stream[pos++] = b2[i];
    }
    for (let i = 0; i < 18; i++) {
      stream[pos++] = e1[i];
      stream[pos++] = e2[i];
    }
    return stream;
  }

  const ecc = rsComputeEcc(data, spec.eccCodewords);
  const stream = new Uint8Array(data.length + ecc.length);
  stream.set(data, 0);
  stream.set(ecc, data.length);
  return stream;
}

export function encodeQrMatrix(text: string): QrMatrix {
  const utf8 = new TextEncoder().encode(text);
  // 2 bytes header overhead (4 mode + 8 length + 4 terminator = 16 bits)
  const specIdx = QR_SPECS.findIndex((s) => utf8.length + 2 <= s.dataCodewords);
  if (specIdx < 0) {
    throw new Error(`QR payload too long (${utf8.length} bytes; max 134 bytes).`);
  }
  const spec = QR_SPECS[specIdx];
  const n = spec.size;
  const modules: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setModule = (r: number, c: number, dark: boolean, reserve = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    if (reserve) reserved[r][c] = true;
  };

  // Finder patterns (7x7 + 1px white separator)
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inBox &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(top + dr, left + dc, dark, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(r + dr, c + dc, dark, true);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = true;
    reserved[n - 1 - i][8] = true;
  }
  setModule(n - 8, 8, true, true);

  // Place data + ECC bits in standard zig-zag order
  const stream = buildCodewordStream(specIdx, utf8);
  let bitIdx = 0;
  const totalBits = stream.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      const r = upward ? n - 1 - vert : vert;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (reserved[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((stream[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
        }
        bitIdx++;
        // Mask 0: (r + c) % 2 === 0 (clean, deterministic; also evaluated below for simplicity)
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  // Choose lowest-penalty mask among 0..7 for crisp real-world scanning
  let bestMask = 0;
  let bestScore = Infinity;
  const applyMaskToCopy = (mask: number): boolean[][] => {
    const m = modules.map((row) => row.slice());
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (reserved[r][c]) continue;
        let flip = false;
        switch (mask) {
          case 0: flip = (r + c) % 2 === 0; break;
          case 1: flip = r % 2 === 0; break;
          case 2: flip = c % 3 === 0; break;
          case 3: flip = (r + c) % 3 === 0; break;
          case 4: flip = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: flip = ((r * c) % 2) + ((r * c) % 3) === 0; break;
          case 6: flip = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
          case 7: flip = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        }
        if (flip) m[r][c] = !m[r][c];
      }
    }
    // Write format info
    const fmt = computeFormatBits(mask);
    const fmtBit = (i: number) => ((fmt >> i) & 1) === 1;
    // Around top-left
    const tlCoords: [number, number][] = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    for (let i = 0; i < 15; i++) {
      const [r, c] = tlCoords[i];
      m[r][c] = fmtBit(14 - i);
    }
    // Bottom-left & top-right
    for (let i = 0; i < 7; i++) m[n - 1 - i][8] = fmtBit(14 - i);
    for (let i = 0; i < 8; i++) m[8][n - 8 + i] = fmtBit(7 - i);
    return m;
  };

  let bestModules = modules;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMaskToCopy(mask);
    let score = 0;
    // Run penalty
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (candidate[r][c] === candidate[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (candidate[r][c] === candidate[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // 2x2 block penalty
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = candidate[r][c];
        if (candidate[r][c + 1] === v && candidate[r + 1][c] === v && candidate[r + 1][c + 1] === v) {
          score += 3;
        }
      }
    }
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }
  void bestMask;

  return { version: spec.version, size: n, modules: bestModules };
}
