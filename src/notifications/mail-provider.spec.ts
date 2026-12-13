import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LogMailProvider,
  MailTimeoutError,
  mailProviderFromEnv,
  ResendMailProvider,
} from './mail-provider.js';

const message = {
  to: 'tecnico@planta.cl',
  subject: 'Incidencia urgente',
  body: 'Hay una incidencia urgente asignada a ti.',
  idempotencyKey: 'notice-1',
};

describe('ResendMailProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sends the e-mail with the notice id as Idempotency-Key', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: 'resend-123' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const provider = new ResendMailProvider(
      'test-key',
      'Gestor <avisos@example.test>',
    );

    await expect(provider.send(message)).resolves.toBe('resend-123');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://api.resend.com/emails');
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('notice-1');
    expect(headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'Gestor <avisos@example.test>',
      to: ['tecnico@planta.cl'],
      subject: 'Incidencia urgente',
      text: 'Hay una incidencia urgente asignada a ti.',
    });
  });

  it('fails the attempt when Resend rejects the e-mail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('{"message":"invalid from"}', { status: 422 }),
      ),
    );
    const provider = new ResendMailProvider('k', 'x@example.test');
    await expect(provider.send(message)).rejects.toThrow('Resend 422');
  });

  it('marks the outcome as unknown on a timeout or a 5xx', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      }),
    );
    const provider = new ResendMailProvider('k', 'x@example.test');
    await expect(provider.send(message)).rejects.toBeInstanceOf(
      MailTimeoutError,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    await expect(provider.send(message)).rejects.toBeInstanceOf(
      MailTimeoutError,
    );
  });

  it('does not start when Resend is asked for without its key (no silent "log")', () => {
    vi.stubEnv('MAIL_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('MAIL_FROM', 'x@example.test');
    expect(() => mailProviderFromEnv()).toThrow(/RESEND_API_KEY/);
  });

  it('does not start with an unknown provider', () => {
    vi.stubEnv('MAIL_PROVIDER', 'ses');
    expect(() => mailProviderFromEnv()).toThrow(/not available/);
  });

  it('uses the log provider only when no provider is set', () => {
    vi.stubEnv('MAIL_PROVIDER', undefined);
    expect(mailProviderFromEnv()).toBeInstanceOf(LogMailProvider);
  });

  it('uses Resend when it is configured', () => {
    vi.stubEnv('MAIL_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('MAIL_FROM', 'x@example.test');
    expect(mailProviderFromEnv()).toBeInstanceOf(ResendMailProvider);
  });
});
