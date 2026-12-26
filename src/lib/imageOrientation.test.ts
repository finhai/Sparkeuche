import test from 'node:test';
import assert from 'node:assert/strict';
import { getCameraFrameClass } from './imageOrientation.ts';

test('getCameraFrameClass maps landscape streams to full-width matching aspect classes', () => {
  assert.equal(getCameraFrameClass(1920, 1080), 'w-full aspect-video max-h-[46svh]');
  assert.equal(getCameraFrameClass(1500, 1000), 'w-full aspect-[3/2] max-h-[46svh]');
  assert.equal(getCameraFrameClass(1440, 1080), 'w-full aspect-[4/3] max-h-[46svh]');
});

test('getCameraFrameClass maps portrait and tall receipt shots to height-bounded classes without letterboxing', () => {
  assert.equal(getCameraFrameClass(1000, 1000), 'h-[38svh] aspect-square max-w-full');
  assert.equal(getCameraFrameClass(1080, 1440), 'h-[44svh] aspect-[3/4] max-w-full');
  assert.equal(getCameraFrameClass(900, 2000), 'h-[46svh] aspect-[9/16] max-w-full');
});

test('getCameraFrameClass falls back safely on invalid dimensions', () => {
  assert.equal(getCameraFrameClass(0, 0), 'w-full aspect-[4/3] max-h-[46svh]');
  assert.equal(getCameraFrameClass(Number.NaN, 1000), 'w-full aspect-[4/3] max-h-[46svh]');
});
