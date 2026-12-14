import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchProxiedPhoto, validatePhotoProxyUrl } from './photoProxy';

test('validatePhotoProxyUrl allows HTTPS product image hosts and rejects SSRF / non-allowlisted targets', () => {
  assert.equal(
    validatePhotoProxyUrl('https://images.openfoodfacts.org/images/products/123/front.jpg')?.hostname,
    'images.openfoodfacts.org'
  );
  assert.equal(
    validatePhotoProxyUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Bacon.jpg/320px-Bacon.jpg')?.hostname,
    'upload.wikimedia.org'
  );

  // Reject HTTP, loopback, metadata, credentials, non-standard ports, and arbitrary domains
  assert.equal(validatePhotoProxyUrl('http://images.openfoodfacts.org/a.jpg'), null);
  assert.equal(validatePhotoProxyUrl('https://localhost/image.jpg'), null);
  assert.equal(validatePhotoProxyUrl('https://127.0.0.1/image.jpg'), null);
  assert.equal(validatePhotoProxyUrl('https://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validatePhotoProxyUrl('https://user:pass@images.openfoodfacts.org/a.jpg'), null);
  assert.equal(validatePhotoProxyUrl('https://images.openfoodfacts.org:8443/a.jpg'), null);
  assert.equal(validatePhotoProxyUrl('https://evil.example.com/bacon.jpg'), null);
});

test('fetchProxiedPhoto blocks redirects to disallowed hosts and rejects SVG / HTML responses', async () => {
  const redirectEvilFetch = (async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://evil.example.com/payload.jpg' },
    })) as unknown as typeof fetch;

  const redirectRes = await fetchProxiedPhoto(
    'https://images.openfoodfacts.org/images/products/test.jpg',
    redirectEvilFetch
  );
  assert.equal(redirectRes.ok, false);
  assert.equal(redirectRes.status, 403);

  const svgFetch = (async () =>
    new Response('<svg></svg>', {
      status: 200,
      headers: { 'content-type': 'image/svg+xml' },
    })) as unknown as typeof fetch;

  const svgRes = await fetchProxiedPhoto(
    'https://images.openfoodfacts.org/images/products/test.svg',
    svgFetch
  );
  assert.equal(svgRes.ok, false);
  assert.equal(svgRes.status, 415);

  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const okFetch = (async () =>
    new Response(jpgBytes, {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    })) as unknown as typeof fetch;

  const okRes = await fetchProxiedPhoto(
    'https://images.openfoodfacts.org/images/products/valid_bacon_123.jpg',
    okFetch
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.contentType, 'image/jpeg');
  assert.deepEqual(Array.from(okRes.body || []), Array.from(jpgBytes));
});
