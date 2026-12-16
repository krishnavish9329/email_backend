import { EmailProtocol, ProviderAuthType, SecurityProtocol } from '../../src/config/constants';
import { DEFAULT_PROVIDERS, seedProviders } from '../../src/modules/provider/provider.seed';

describe('seedProviders', () => {
  it('seeds Gmail idempotently without duplicates when run twice', async () => {
    const storedBySlug = new Map<string, unknown[]>();
    const mockPool = {
      query: jest.fn(async (_sql: string, params?: unknown[]) => {
        const slug = params?.[0] as string;
        if (!storedBySlug.has(slug)) {
          storedBySlug.set(slug, params ?? []);
        }
        return { rows: [], rowCount: 1 };
      }),
    };

    await seedProviders(mockPool as unknown as Parameters<typeof seedProviders>[0]);
    await seedProviders(mockPool as unknown as Parameters<typeof seedProviders>[0]);

    expect(mockPool.query).toHaveBeenCalledTimes(DEFAULT_PROVIDERS.length * 2);
    expect(storedBySlug.size).toBe(1);
    expect(storedBySlug.has('gmail')).toBe(true);

    const gmail = DEFAULT_PROVIDERS[0];
    expect(gmail.authType).toBe(ProviderAuthType.APP_PASSWORD);
    expect(gmail.supportedProtocols).toEqual([EmailProtocol.IMAP]);
    expect(gmail.imapHost).toBe('imap.gmail.com');
    expect(gmail.imapPort).toBe(993);
    expect(gmail.imapSecurity).toBe(SecurityProtocol.SSL);
    expect(gmail.smtpHost).toBe('smtp.gmail.com');
    expect(gmail.smtpPort).toBe(465);
    expect(gmail.smtpSecurity).toBe(SecurityProtocol.SSL);
    expect(gmail.pop3Host).toBe('pop.gmail.com');
    expect(gmail.pop3Port).toBe(995);
    expect(gmail.pop3Security).toBe(SecurityProtocol.SSL);
    expect(gmail.domains).toEqual(['gmail.com', 'googlemail.com']);
  });
});
