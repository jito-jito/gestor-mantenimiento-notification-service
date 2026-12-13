import { Logger } from '@nestjs/common';

export interface MailMessage {
  to: string;
  subject: string;
  body: string;
  /** Same key on every attempt of one notice (for providers that deduplicate). */
  idempotencyKey: string;
}

/**
 * The e-mail provider. send() resolves with the provider's message id, rejects with
 * MailTimeoutError when the outcome is unknown, or with any other error when it failed.
 */
export interface MailProvider {
  readonly name: string;
  send(message: MailMessage): Promise<string>;
}

export const MAIL_PROVIDER = Symbol('MAIL_PROVIDER');

export class MailTimeoutError extends Error {
  constructor() {
    super('mail provider timeout');
  }
}

/**
 * MAIL_PROVIDER=log (default): writes the e-mail to the service log and reports it as sent.
 * For local development and tests only; production requires "resend" (docker-compose.prod.yml). MAIL_PROVIDER=resend sends real e-mail (see below).
 */
export class LogMailProvider implements MailProvider {
  readonly name = 'log';
  private readonly logger = new Logger('Mail');

  send(message: MailMessage): Promise<string> {
    this.logger.log(`E-mail to ${message.to}: ${message.subject}`);
    return Promise.resolve(`log-${message.idempotencyKey}`);
  }
}

/** Scriptable provider for tests: queue outcomes ('sent' | 'fail' | 'timeout'). */
export class FakeMailProvider implements MailProvider {
  readonly name = 'fake';
  readonly sent: MailMessage[] = [];
  outcomes: Array<'sent' | 'fail' | 'timeout'> = [];
  /** Runs while the e-mail is "in the provider's hands", to test what happens meanwhile. */
  duringSend?: (message: MailMessage) => Promise<void>;

  async send(message: MailMessage): Promise<string> {
    if (this.duringSend) await this.duringSend(message);
    const outcome = this.outcomes.shift() ?? 'sent';
    if (outcome === 'timeout') return Promise.reject(new MailTimeoutError());
    if (outcome === 'fail')
      return Promise.reject(new Error('550 mailbox unavailable'));
    this.sent.push(message);
    return Promise.resolve(`fake-${this.sent.length}`);
  }
}

/**
 * MAIL_PROVIDER=resend: real e-mail through the Resend HTTP API (Amazon SES is not available
 * in the AWS Academy Learner Lab). RESEND_API_KEY comes from SSM Parameter Store, never from
 * the repo; MAIL_FROM must use the domain verified in Resend. The notice id goes as
 * Idempotency-Key, so a retry after an unknown outcome does not send the e-mail twice.
 */
export class ResendMailProvider implements MailProvider {
  readonly name = 'resend';

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly timeoutMs = 10_000,
  ) {}

  async send(message: MailMessage): Promise<string> {
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.body,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // No answer: the e-mail may or may not have left, so the notice is "uncertain".
      if (
        error instanceof Error &&
        ['TimeoutError', 'AbortError'].includes(error.name)
      ) {
        throw new MailTimeoutError();
      }
      throw error;
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      if (response.status >= 500) throw new MailTimeoutError();
      throw new Error(`Resend ${response.status}: ${detail}`);
    }
    const json = (await response.json()) as { id: string };
    return json.id;
  }
}

/**
 * Picks the provider at startup. Without MAIL_PROVIDER it is "log" (development and tests).
 * A provider that is asked for but cannot work stops the service instead of falling back to
 * "log": otherwise notices would show as sent while no e-mail leaves (H01).
 */
export function mailProviderFromEnv(): MailProvider {
  const name = process.env.MAIL_PROVIDER ?? 'log';
  let provider: MailProvider;
  if (name === 'resend') {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.MAIL_FROM;
    if (!key || !from) {
      throw new Error(
        'MAIL_PROVIDER=resend needs RESEND_API_KEY and MAIL_FROM; the service does not start without them',
      );
    }
    provider = new ResendMailProvider(key, from);
  } else if (name === 'log') {
    provider = new LogMailProvider();
  } else {
    throw new Error(
      `MAIL_PROVIDER=${name} is not available (use "resend" or "log")`,
    );
  }
  new Logger('Mail').log(
    provider.name === 'log'
      ? 'Mail provider: log (no e-mail leaves; notices are marked sent)'
      : `Mail provider: ${provider.name}`,
  );
  return provider;
}
