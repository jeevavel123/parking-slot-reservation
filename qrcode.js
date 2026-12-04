/**
 * Self-contained ISO/IEC 18004 QR Code SVG Generator (Versions 1-10, Byte Mode, EC Level L)
 * Zero external dependencies — works completely offline.
 */
(function (global) {
  'use strict';

  // GF(256) exp and log tables with primitive polynomial 0x11d
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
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

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecCount) {
    let poly = [1];
    for (let i = 0; i < ecCount; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version specs for EC Level L (Versions 1-10)
  // blocks: array of [count, dataCodewordsPerBlock, ecCodewordsPerBlock]
  const VERSIONS = [
    null,
    { size: 21, align: [],           blocks: [[1, 19, 7]] },
    { size: 25, align: [6, 18],      blocks: [[1, 34, 10]] },
    { size: 29, align: [6, 22],      blocks: [[1, 55, 15]] },
    { size: 33, align: [6, 26],      blocks: [[1, 80, 20]] },
    { size: 37, align: [6, 30],      blocks: [[1, 108, 26]] },
    { size: 41, align: [6, 34],      blocks: [[2, 68, 18]] },
    { size: 45, align: [6, 22, 38],  blocks: [[2, 78, 20]] },
    { size: 49, align: [6, 24, 42],  blocks: [[2, 97, 24]] },
    { size: 53, align: [6, 26, 46],  blocks: [[2, 116, 30]] },
    { size: 57, align: [6, 28, 50],  blocks: [[2, 68, 18], [2, 69, 18]] }
  ];

  function totalDataCodewords(vSpec) {
    return vSpec.blocks.reduce((sum, b) => sum + b[0] * b[1], 0);
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v < VERSIONS.length; v++) {
      const capBytes = totalDataCodewords(VERSIONS[v]);
      const ccBits = v <= 9 ? 8 : 16;
      const totalBitsNeeded = 4 + ccBits + byteLen * 8;
      if (totalBitsNeeded <= capBytes * 8) return v;
    }
    return VERSIONS.length - 1;
  }

  function encodeData(text) {
    const utf8 = new TextEncoder().encode(text);
    const version = chooseVersion(utf8.length);
    const vSpec = VERSIONS[version];
    const maxDataBytes = totalDataCodewords(vSpec);
    const ccBits = version <= 9 ? 8 : 16;
    const maxPayloadBytes = Math.floor((maxDataBytes * 8 - 4 - ccBits) / 8);
    const bytes = utf8.slice(0, Math.max(0, maxPayloadBytes));

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    };

    // Byte mode indicator (0100) + char count + payload bytes
    pushBits(0b0100, 4);
    pushBits(bytes.length, ccBits);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    // Terminator up to 4 bits
    const targetBits = maxDataBytes * 8;
    const termLen = Math.min(4, targetBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    // Pad codewords 0xEC, 0x11
    let padToggle = 0;
    while (bits.length < targetBits) {
      pushBits(padToggle === 0 ? 0xEC : 0x11, 8);
      padToggle ^= 1;
    }

    const dataCodewords = new Uint8Array(maxDataBytes);
    for (let i = 0; i < maxDataBytes; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
      dataCodewords[i] = b;
    }

    // Split into blocks & compute Reed-Solomon ECC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, dLen, ecLen] of vSpec.blocks) {
      for (let c = 0; c < count; c++) {
        const block = dataCodewords.slice(offset, offset + dLen);
        offset += dLen;
        dataBlocks.push(block);
        ecBlocks.push(rsEncode(block, ecLen));
      }
    }

    // Interleave data and EC codewords
    const finalBytes = [];
    const maxD = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) {
      for (const b of dataBlocks) if (i < b.length) finalBytes.push(b[i]);
    }
    const maxE = Math.max(...ecBlocks.map(b => b.length));
    for (let i = 0; i < maxE; i++) {
      for (const b of ecBlocks) if (i < b.length) finalBytes.push(b[i]);
    }

    return { version, vSpec, codewords: finalBytes };
  }

  function formatInfoBits(mask) {
    const data = (0b01 << 3) | mask; // EC Level L = 01
    let rem = data << 10;
    const poly = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= poly << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionInfoBits(version) {
    let rem = version << 12;
    const poly = 0x1F25;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= poly << (i - 12);
    }
    return (version << 12) | rem;
  }

  function buildMatrix(encoded) {
    const { version, vSpec, codewords } = encoded;
    const size = vSpec.size;
    const modules = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, val) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = val ? 1 : 0;
        isFunction[r][c] = 1;
      }
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const on =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
             (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, on);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const align = vSpec.align;
    for (let i = 0; i < align.length; i++) {
      for (let j = 0; j < align.length; j++) {
        const r = align[i];
        const c = align[j];
        if (isFunction[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFunc(r + dr, c + dc, on);
          }
        }
      }
    }

    // Dark module
    setFunc(size - 8, 8, 1);

    // Reserve format info cells
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        setFunc(8, i, 0);
        setFunc(i, 8, 0);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, 0);
      if (i < 7) setFunc(size - 1 - i, 8, 0);
    }

    // Version info (version >= 7)
    if (version >= 7) {
      const vBits = versionInfoBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Place data bits in zig-zag pattern
    const dataBits = [];
    for (const cw of codewords) {
      for (let b = 7; b >= 0; b--) dataBits.push((cw >>> b) & 1);
    }

    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (!isFunction[r][c]) {
            const bit = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
            modules[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Evaluate all 8 masks and pick lowest penalty
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    let bestMask = 0;
    let bestScore = Infinity;
    let bestGrid = null;

    for (let m = 0; m < 8; m++) {
      const grid = modules.map(row => new Int8Array(row));
      const fn = maskFns[m];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunction[r][c] && fn(r, c)) {
            grid[r][c] ^= 1;
          }
        }
      }
      applyFormatInfo(grid, size, m);
      const score = penaltyScore(grid, size);
      if (score < bestScore) {
        bestScore = score;
        bestMask = m;
        bestGrid = grid;
      }
    }

    return { size, grid: bestGrid, mask: bestMask };
  }

  function applyFormatInfo(grid, size, mask) {
    const fmt = formatInfoBits(mask);
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >>> i) & 1;
      if (i < 6) grid[8][i] = bit;
      else if (i < 8) grid[8][i + 1] = bit;
      else grid[8][size - 15 + i] = bit;

      if (i < 8) grid[size - 1 - i][8] = bit;
      else if (i < 9) grid[7][8] = bit;
      else grid[14 - i][8] = bit;
    }
  }

  function penaltyScore(grid, size) {
    let score = 0;
    for (let r = 0; r < size; r++) {
      let runColor = grid[r][0], runLen = 1;
      for (let c = 1; c < size; c++) {
        if (grid[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = grid[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c++) {
      let runColor = grid[0][c], runLen = 1;
      for (let r = 1; r < size; r++) {
        if (grid[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = grid[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = grid[r][c];
        if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    return score;
  }

  function generateSvg(text, pxSize = 152) {
    const encoded = encodeData(String(text || 'PARKEASE'));
    const { size, grid } = buildMatrix(encoded);
    const margin = 4;
    const total = size + margin * 2;
    let paths = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] === 1) {
          paths += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges" role="img" aria-label="Booking QR Code"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#0f172a"/></svg>`;
  }

  global.ParkEaseQR = {
    generateSvg
  };
})(window);
