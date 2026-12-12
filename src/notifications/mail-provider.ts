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
 * For the course environment; a real provider (Amazon SES or SMTP) implements the same
 * interface and is selected with MAIL_PROVIDER.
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

export function mailProviderFromEnv(): MailProvider {
  const name = process.env.MAIL_PROVIDER ?? 'log';
  if (name !== 'log') {
    new Logger('Mail').warn(
      `MAIL_PROVIDER=${name} is not available; using "log"`,
    );
  }
  return new LogMailProvider();
}
