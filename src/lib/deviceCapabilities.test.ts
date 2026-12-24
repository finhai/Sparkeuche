import assert from 'node:assert/strict';
import test from 'node:test';
import { detectRealPhoneCameraDevice } from './deviceCapabilities';

test('desktop Chrome/Safari/Firefox never enables camera even on touch laptop or narrow viewport', () => {
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      coarsePointer: false,
      hoverNone: false,
      anyFinePointer: true,
    }),
    false
  );

  // Windows touch laptop: has touch points, but desktop UA + fine pointer
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      coarsePointer: false,
      hoverNone: false,
      anyFinePointer: true,
    }),
    false
  );

  // macOS desktop browser
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      maxTouchPoints: 0,
      coarsePointer: false,
      hoverNone: false,
      anyFinePointer: true,
    }),
    false
  );

  // Linux desktop browser
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      coarsePointer: false,
      hoverNone: false,
      anyFinePointer: true,
    }),
    false
  );
});

test('real mobile phones and iPads enable guided camera scanning', () => {
  // iPhone Safari
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      coarsePointer: true,
      hoverNone: true,
      anyFinePointer: false,
    }),
    true
  );

  // Android Chrome
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      coarsePointer: true,
      hoverNone: true,
      anyFinePointer: false,
    }),
    true
  );

  // iPadOS desktop-masked UA with multitouch + coarse pointer
  assert.equal(
    detectRealPhoneCameraDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      maxTouchPoints: 5,
      coarsePointer: true,
      hoverNone: true,
      anyFinePointer: false,
    }),
    true
  );
});

test('SSR / empty environment defaults safely to false', () => {
  assert.equal(detectRealPhoneCameraDevice({}), false);
});
