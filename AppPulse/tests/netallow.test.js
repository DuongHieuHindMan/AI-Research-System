// The internal-network layer before the Gmail step: allow-list parsing and the TCP-peer rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipMatches, networkAllowed, parseAllowList, PRIVATE_RANGES } from '../src/lib/netallow.js';

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

test('empty LAN_ALLOWED_IPS means the private ranges', () => {
  const { rules, usingDefault, invalid } = parseAllowList('');
  assert.equal(usingDefault, true);
  assert.deepEqual(rules.map(r => r.entry), PRIVATE_RANGES);
  assert.deepEqual(invalid, []);
  for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.20']) assert.ok(ipMatches(ip, rules), ip);
  for (const ip of ['172.32.0.1', '8.8.8.8', '113.161.1.1', '192.169.0.1']) assert.ok(!ipMatches(ip, rules), ip);
});

test('CIDR ranges and single addresses, comma or space separated', () => {
  const { rules, invalid } = parseAllowList('192.168.1.0/24, 10.0.0.5  fe80::1 bad 300.1.1.1 1.2.3.4/33');
  assert.deepEqual(invalid, ['bad', '300.1.1.1', '1.2.3.4/33']);
  assert.ok(ipMatches('192.168.1.200', rules));
  assert.ok(!ipMatches('192.168.2.1', rules));
  assert.ok(ipMatches('10.0.0.5', rules));
  assert.ok(!ipMatches('10.0.0.6', rules));
  assert.ok(ipMatches('FE80::1', rules));
});

test('a list of only invalid entries closes the LAN instead of opening it', () => {
  const { rules, usingDefault } = parseAllowList('nonsense');
  assert.equal(usingDefault, false);
  assert.equal(rules.length, 0);
  assert.ok(!networkAllowed(req('192.168.1.20'), rules));
});

test('the TCP peer decides; headers cannot get a direct outside caller in', () => {
  const { rules } = parseAllowList('192.168.1.0/24');
  assert.ok(networkAllowed(req('192.168.1.20'), rules));
  assert.ok(networkAllowed(req('::ffff:192.168.1.20'), rules));
  assert.ok(!networkAllowed(req('192.168.5.9'), rules));
  // An outside machine claiming to come through Cloudflare or from the LAN is still judged by its own address.
  assert.ok(!networkAllowed(req('203.0.113.7', { 'cf-connecting-ip': '192.168.1.20', 'x-forwarded-for': '192.168.1.20' }), rules));
  // This machine, and a proxy running on it (Cloudflare Tunnel), go on to their own sign-in.
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.ok(networkAllowed(req(ip), rules), ip);
});
