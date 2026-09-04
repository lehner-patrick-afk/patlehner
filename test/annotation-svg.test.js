import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnnotatedSvg } from '../src/annotation-svg.js';

const imageBuffer = Buffer.from([1, 2, 3, 4]);

test('embeds the source image as a data URI', () => {
  const svg = buildAnnotatedSvg({
    width: 800,
    height: 450,
    imageBuffer,
    mimeType: 'image/png',
    annotations: [],
  });
  assert.match(svg, /<svg[^>]*width="800"[^>]*height="450"/);
  assert.match(svg, new RegExp(`data:image/png;base64,${imageBuffer.toString('base64')}`));
});

test('renders a normalized rect annotation scaled to pixel dimensions', () => {
  const svg = buildAnnotatedSvg({
    width: 1000,
    height: 500,
    imageBuffer,
    mimeType: 'image/png',
    annotations: [
      { shapeType: 'rect', geometry: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, color: '#ff0000', label: 'Zone' },
    ],
  });
  assert.match(svg, /<rect x="100\.0" y="100\.0" width="300\.0" height="200\.0"/);
  assert.match(svg, /Zone/);
});

test('escapes XML special characters in labels', () => {
  const svg = buildAnnotatedSvg({
    width: 100,
    height: 100,
    imageBuffer,
    mimeType: 'image/png',
    annotations: [{ shapeType: 'text', geometry: { x: 0.5, y: 0.5 }, color: '#000', label: '<script>&"\'' }],
  });
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /&lt;script&gt;&amp;&quot;&apos;/);
});

test('rejects an unknown shape type', () => {
  assert.throws(() =>
    buildAnnotatedSvg({
      width: 10,
      height: 10,
      imageBuffer,
      mimeType: 'image/png',
      annotations: [{ shapeType: 'blob', geometry: {}, color: '#000' }],
    })
  );
});
