import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientKey, createBurstGuard } from '../src/game/clientIp.js';

test('visitors are told apart, but one IPv6 customer counts once', () => {
  assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('2001:db8:1:2:aaaa::1'), clientKey('2001:0db8:0001:0002:bbbb:0:0:7'));
  assert.notEqual(clientKey('2001:db8:1:2::1'), clientKey('2001:db8:1:3::1'));
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey('::1'), '0:0:0:0::/64');
  assert.equal(clientKey(undefined), 'unknown');
  assert.equal(clientKey('not an address'), 'unknown');
});

test('a burst is stopped and the visitor may return later', () => {
  const allow = createBurstGuard(3, 1000);
  assert.deepEqual([1, 2, 3, 4].map(() => allow('a', 0)), [true, true, true, false]);
  assert.equal(allow('b', 0), true);
  assert.equal(allow('a', 1000), true);
});
