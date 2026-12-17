import { describe, it, expect } from 'vitest';
import { isPrivateIp } from '../src/services/snapshot.js';

describe('isPrivateIp (web-page capture egress guard)', () => {
  const blocked = ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.16.0.1', '192.168.1.1', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:ac10:1', '::ffff:a00:1', '::ffff:c0a8:101', '0:0:0:0:0:ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', 'fd00::1', 'fe80::1%en0', 'ff02::1', '::7f00:1', '::127.0.0.1', 'not-an-ip', '1::2::3'];
  const allowed = ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:808:808', '64:ff9b::808:808', '2002:808:808::1'];
  it.each(blocked)('blocks %s', (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(allowed)('allows %s', (ip) => expect(isPrivateIp(ip)).toBe(false));
});
