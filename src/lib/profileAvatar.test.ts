import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AVATAR_COLOR_OPTIONS,
  getAvatarInitials,
  getAvatarSwatch,
  isValidUsername,
  normalizeAvatarColor,
} from './profileAvatar.ts';

test('normalizeAvatarColor accepts valid keys and falls back to rose', () => {
  for (const opt of AVATAR_COLOR_OPTIONS) {
    assert.equal(normalizeAvatarColor(opt.key), opt.key);
  }
  assert.equal(normalizeAvatarColor('  SKY '), 'sky');
  assert.equal(normalizeAvatarColor('unknown'), 'rose');
  assert.equal(normalizeAvatarColor(null), 'rose');
  assert.equal(getAvatarSwatch('emerald').label, 'Salbei');
});

test('getAvatarInitials extracts clean two-letter initials from usernames', () => {
  assert.equal(getAvatarInitials('kochtiger'), 'KO');
  assert.equal(getAvatarInitials('anna.mueller'), 'AM');
  assert.equal(getAvatarInitials('@max_k'), 'MK');
  assert.equal(getAvatarInitials(''), 'SK');
});

test('isValidUsername enforces 2-32 lowercase safe chars', () => {
  assert.equal(isValidUsername('kochtiger'), true);
  assert.equal(isValidUsername('a.b_c-1'), true);
  assert.equal(isValidUsername('a'), false);
  assert.equal(isValidUsername('bad name'), false);
  assert.equal(isValidUsername('user@mail'), false);
  assert.equal(isValidUsername('x'.repeat(33)), false);
});
