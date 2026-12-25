import { afterEach, describe, expect, it } from 'vitest';

import { getIpAddress } from './get-ip-address';

const req = (headers: Record<string, string>) => new Request('https://sign.example.com/', { headers });

afterEach(() => {
  delete process.env.NEXT_PRIVATE_TRUSTED_PROXY_COUNT;
  delete process.env.NEXT_PRIVATE_TRUST_CF_CONNECTING_IP;
});

describe('getIpAddress', () => {
  it('takes the address the load balancer saw (the last entry), not what the visitor wrote first', () => {
    expect(getIpAddress(req({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' }))).toBe('198.51.100.7');
  });

  it('skips the trusted proxies in front of the load balancer, counted from the right', () => {
    process.env.NEXT_PRIVATE_TRUSTED_PROXY_COUNT = '1';

    expect(getIpAddress(req({ 'x-forwarded-for': '198.51.100.7, 203.0.113.50' }))).toBe('198.51.100.7');
    // A forged first entry stays behind the real one.
    expect(getIpAddress(req({ 'x-forwarded-for': '192.0.2.1, 198.51.100.7, 203.0.113.50' }))).toBe('198.51.100.7');
  });

  it('uses the first entry when the list is shorter than the trusted proxies', () => {
    process.env.NEXT_PRIVATE_TRUSTED_PROXY_COUNT = '3';

    expect(getIpAddress(req({ 'x-forwarded-for': '198.51.100.7' }))).toBe('198.51.100.7');
  });

  it('ignores a malformed proxy count', () => {
    process.env.NEXT_PRIVATE_TRUSTED_PROXY_COUNT = 'many';

    expect(getIpAddress(req({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' }))).toBe('198.51.100.7');
  });

  it('reads CF-Connecting-IP only when it is trusted', () => {
    const headers = { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.9, 192.0.2.44' };

    expect(getIpAddress(req(headers))).toBe('192.0.2.44');

    process.env.NEXT_PRIVATE_TRUST_CF_CONNECTING_IP = 'true';

    expect(getIpAddress(req(headers))).toBe('198.51.100.7');
  });

  it('falls back to X-Real-IP, and never reads the other client-controlled headers', () => {
    expect(getIpAddress(req({ 'x-real-ip': '198.51.100.7' }))).toBe('198.51.100.7');
    expect(() => getIpAddress(req({ 'x-client-ip': '198.51.100.7', 'true-client-ip': '198.51.100.8' }))).toThrow(
      'No IP address found',
    );
  });

  it('throws when no header names an address', () => {
    expect(() => getIpAddress(req({}))).toThrow('No IP address found');
  });
});
