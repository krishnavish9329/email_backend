import { ErrorCode } from '../../src/common/errors/error-codes';
import {
  DnsLookupFn,
  isRestrictedIp,
  validatePublicHost,
} from '../../src/common/validators/host.validator';

describe('host.validator', () => {
  const publicDnsLookup: DnsLookupFn = jest.fn(async () => [
    { address: '142.250.185.109', family: 4 },
  ]);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('isRestrictedIp', () => {
    it.each([
      '127.0.0.1',
      '127.255.255.254',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
    ])('identifies %s as restricted', (ip) => {
      expect(isRestrictedIp(ip)).toBe(true);
    });

    it.each(['8.8.8.8', '142.250.185.109', '1.1.1.1', '2607:f8b0:4005:80b::2005'])(
      'identifies %s as public',
      (ip) => {
        expect(isRestrictedIp(ip)).toBe(false);
      },
    );
  });

  describe('validatePublicHost', () => {
    it('accepts valid public hostnames resolving to public IPs', async () => {
      const result = await validatePublicHost('IMAP.GMAIL.COM', publicDnsLookup);
      expect(result).toBe('imap.gmail.com');
      expect(publicDnsLookup).toHaveBeenCalledWith('imap.gmail.com', { all: true });
    });

    it.each([
      'localhost',
      'sub.localhost',
      'mail.local',
      'metadata.google.internal',
      'db.internal',
    ])('blocks restricted hostname %s', async (host) => {
      await expect(validatePublicHost(host, publicDnsLookup)).rejects.toMatchObject({
        code: ErrorCode.INVALID_HOST,
        statusCode: 400,
      });
      expect(publicDnsLookup).not.toHaveBeenCalled();
    });

    it.each([
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.5',
      '192.168.0.10',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
    ])('blocks restricted IP literal %s', async (ip) => {
      await expect(validatePublicHost(ip, publicDnsLookup)).rejects.toMatchObject({
        code: ErrorCode.INVALID_HOST,
        statusCode: 400,
      });
    });

    it.each(['', 'http://imap.gmail.com', 'imap.gmail.com:993', 'imap.gmail.com/path'])(
      'rejects malformed host "%s"',
      async (badHost) => {
        await expect(validatePublicHost(badHost, publicDnsLookup)).rejects.toMatchObject({
          code: ErrorCode.INVALID_HOST,
          statusCode: 400,
        });
      },
    );

    it('blocks hostnames that resolve via DNS to private or metadata IPs (SSRF)', async () => {
      const ssrfDnsLookup: DnsLookupFn = jest.fn(async () => [
        { address: '142.250.185.109', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ]);

      await expect(validatePublicHost('rebind.example.com', ssrfDnsLookup)).rejects.toMatchObject({
        code: ErrorCode.INVALID_HOST,
        statusCode: 400,
      });
    });

    it('rejects hostnames that fail DNS resolution', async () => {
      const failingDns: DnsLookupFn = jest.fn(async () => {
        throw new Error('ENOTFOUND');
      });

      await expect(
        validatePublicHost('nonexistent.example.invalid', failingDns),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_HOST,
        statusCode: 400,
      });
    });
  });
});
