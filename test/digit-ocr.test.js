import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGlyph, resizeToGlyphGrid } from '../src/domain/digit-ocr.js';

const RAW_TEMPLATES = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
};

function grid(rows) {
  return rows.map((row) => row.split('').map((c) => c === '1'));
}

test('classifies an exact template match with full confidence', () => {
  for (const [char, rows] of Object.entries(RAW_TEMPLATES)) {
    const result = classifyGlyph(grid(rows));
    assert.equal(result.char, char);
    assert.equal(result.confidence, 1);
  }
});

test('upscaling a glyph (simulating a larger font crop) still classifies correctly', () => {
  // Scale the '8' template 3x in both directions before classifying.
  const rows = RAW_TEMPLATES['8'];
  const scaled = [];
  for (const row of rows) {
    const scaledRow = row.split('').flatMap((c) => Array(3).fill(c));
    for (let i = 0; i < 3; i += 1) scaled.push(scaledRow);
  }
  const bigGrid = scaled.map((row) => row.map((c) => c === '1'));
  const result = classifyGlyph(bigGrid);
  assert.equal(result.char, '8');
  assert.ok(result.confidence > 0.9);
});

test('an empty crop resizes to an all-false grid without throwing', () => {
  const resized = resizeToGlyphGrid([]);
  assert.equal(resized.length, 7);
  assert.equal(resized[0].length, 5);
  assert.ok(resized.every((row) => row.every((cell) => cell === false)));
});
