/**
 * Dependency-free digit OCR via 5x7 dot-matrix template matching. Only
 * recognizes '0'-'9' and '.' — exactly what a price-axis label needs.
 *
 * This is a coarse approximation, not a general OCR engine: real chart
 * fonts are anti-aliased and won't match a dot-matrix template pixel for
 * pixel. Matching is done at low resolution (resize the glyph crop down to
 * 5x7) specifically so font-shape differences wash out and only the gross
 * stroke pattern matters. Callers must treat the result's `confidence` as
 * approximate and let a human confirm low-confidence reads — never persist
 * an OCR guess as unquestioned ground truth (see project rule: no invented
 * data presented as fact).
 */

const GLYPH_ROWS = 7;
const GLYPH_COLS = 5;

export const TEMPLATES = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
};

function parseTemplate(rows) {
  return rows.map((row) => row.split('').map((c) => c === '1'));
}

/** Crop a boolean grid to the bounding box of its "on" cells (or return it
 * unchanged if none are set). Matching shapes independent of how much blank
 * margin surrounds them is what lets a narrow glyph like '1' — whose ink
 * only occupies its middle columns — compare fairly against a segmented
 * crop that isn't padded the same way the template happens to be. */
function tightCrop(grid) {
  let minRow = null;
  let maxRow = null;
  let minCol = null;
  let maxCol = null;
  for (let y = 0; y < grid.length; y += 1) {
    for (let x = 0; x < grid[y].length; x += 1) {
      if (grid[y][x]) {
        if (minRow === null) minRow = y;
        maxRow = y;
        minCol = minCol === null ? x : Math.min(minCol, x);
        maxCol = maxCol === null ? x : Math.max(maxCol, x);
      }
    }
  }
  if (minRow === null) return grid;
  return grid.slice(minRow, maxRow + 1).map((row) => row.slice(minCol, maxCol + 1));
}

/** Resize an arbitrary-size boolean grid to GLYPH_ROWS x GLYPH_COLS via
 * majority sampling per target cell. */
export function resizeToGlyphGrid(grid) {
  const srcRows = grid.length;
  const srcCols = grid[0]?.length ?? 0;
  if (srcRows === 0 || srcCols === 0) {
    return Array.from({ length: GLYPH_ROWS }, () => Array(GLYPH_COLS).fill(false));
  }
  const out = [];
  for (let ty = 0; ty < GLYPH_ROWS; ty += 1) {
    const rowStart = Math.floor((ty * srcRows) / GLYPH_ROWS);
    const rowEnd = Math.max(rowStart + 1, Math.floor(((ty + 1) * srcRows) / GLYPH_ROWS));
    const row = [];
    for (let tx = 0; tx < GLYPH_COLS; tx += 1) {
      const colStart = Math.floor((tx * srcCols) / GLYPH_COLS);
      const colEnd = Math.max(colStart + 1, Math.floor(((tx + 1) * srcCols) / GLYPH_COLS));
      let on = 0;
      let total = 0;
      for (let y = rowStart; y < rowEnd; y += 1) {
        for (let x = colStart; x < colEnd; x += 1) {
          total += 1;
          if (grid[y][x]) on += 1;
        }
      }
      row.push(total > 0 && on / total >= 0.5);
    }
    out.push(row);
  }
  return out;
}

function agreementFraction(a, b) {
  let matches = 0;
  for (let y = 0; y < GLYPH_ROWS; y += 1) {
    for (let x = 0; x < GLYPH_COLS; x += 1) {
      if (a[y][x] === b[y][x]) matches += 1;
    }
  }
  return matches / (GLYPH_ROWS * GLYPH_COLS);
}

// Templates are normalized the same way an input crop is (tight-crop to ink,
// then resize to the comparison grid) so a narrow glyph's blank margins
// don't have to line up with the template's own margins for a match.
const NORMALIZED_TEMPLATES = Object.fromEntries(
  Object.entries(TEMPLATES).map(([char, rows]) => [char, resizeToGlyphGrid(tightCrop(parseTemplate(rows)))])
);

/** Classify one glyph crop (arbitrary-size boolean grid, true = ink pixel).
 * Returns { char, confidence } for the best-matching template. */
export function classifyGlyph(binaryGrid) {
  const resized = resizeToGlyphGrid(tightCrop(binaryGrid));
  let best = null;
  for (const [char, template] of Object.entries(NORMALIZED_TEMPLATES)) {
    const confidence = agreementFraction(resized, template);
    if (!best || confidence > best.confidence) best = { char, confidence };
  }
  return best;
}
