import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUrl, ScanError } from '../lib/fetchPage.js';

test('adds https when no protocol is given', () => {
  assert.equal(normalizeUrl('example.com').toString(), 'https://example.com/');
});

test('keeps an explicit http protocol', () => {
  assert.equal(normalizeUrl('http://localhost:3000').toString(), 'http://localhost:3000/');
});

test('drops the fragment', () => {
  assert.equal(normalizeUrl('https://example.com/page#section').hash, '');
});

test('rejects empty input', () => {
  assert.throws(() => normalizeUrl('   '), ScanError);
});

test('rejects non-http protocols', () => {
  assert.throws(() => normalizeUrl('ftp://example.com'), ScanError);
  assert.throws(() => normalizeUrl('javascript:alert(1)'), ScanError);
});

test('rejects URLs with embedded credentials', () => {
  assert.throws(() => normalizeUrl('https://user:pass@example.com'), ScanError);
});

test('blocks the obvious metadata endpoint', () => {
  assert.throws(() => normalizeUrl('http://169.254.169.254/latest/meta-data'), ScanError);
});
