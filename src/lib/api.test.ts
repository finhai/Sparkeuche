import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, buildApiError, parseRetryAfterHeader } from './api';

test('parseRetryAfterHeader parses positive integers and ignores empty/invalid values', () => {
  assert.equal(parseRetryAfterHeader('45'), 45);
  assert.equal(parseRetryAfterHeader(' 120 '), 120);
  assert.equal(parseRetryAfterHeader('0'), undefined);
  assert.equal(parseRetryAfterHeader('-5'), undefined);
  assert.equal(parseRetryAfterHeader(''), undefined);
  assert.equal(parseRetryAfterHeader(null), undefined);
});

test('buildApiError preserves detail, stores retryAfterSeconds, and appends wait hint when missing', () => {
  const errWithGenericDetail = buildApiError(
    503,
    { detail: 'Die KI-Warteschlange ist aktuell voll.' },
    '25'
  );
  assert.ok(errWithGenericDetail instanceof ApiError);
  assert.equal(errWithGenericDetail.status, 503);
  assert.equal(errWithGenericDetail.retryAfterSeconds, 25);
  assert.match(errWithGenericDetail.message, /25 Sekunden/);

  const errWithExistingSeconds = buildApiError(
    429,
    { detail: 'Zu viele Anfragen. Bitte in 42 Sekunden erneut versuchen.' },
    '42'
  );
  assert.equal(errWithExistingSeconds.retryAfterSeconds, 42);
  assert.equal(
    errWithExistingSeconds.message,
    'Zu viele Anfragen. Bitte in 42 Sekunden erneut versuchen.'
  );

  const errNoJson = buildApiError(503, null, '15');
  assert.equal(errNoJson.retryAfterSeconds, 15);
  assert.match(errNoJson.message, /HTTP 503/);
  assert.match(errNoJson.message, /15 Sekunden/);
});
