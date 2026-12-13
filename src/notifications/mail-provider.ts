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
 * For local development and tests. MAIL_PROVIDER=resend sends real e-mail (see below).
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

  send(message: MailMessage): Promise<string> {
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

export function mailProviderFromEnv(): MailProvider {
  const name = process.env.MAIL_PROVIDER ?? 'log';
  const logger = new Logger('Mail');
  if (name === 'resend') {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.MAIL_FROM;
    if (key && from) return new ResendMailProvider(key, from);
    logger.warn(
      'MAIL_PROVIDER=resend needs RESEND_API_KEY and MAIL_FROM; using "log"',
    );
  } else if (name !== 'log') {
    logger.warn(`MAIL_PROVIDER=${name} is not available; using "log"`);
  }
  return new LogMailProvider();
}
