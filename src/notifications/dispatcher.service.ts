import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { DATABASE, type Database } from '../db/database.module.js';
import {
  emailDeliveries,
  notifications,
  type DeliveryRow,
  type NotificationRow,
} from '../db/schema.js';
import {
  MAIL_PROVIDER,
  MailTimeoutError,
  type MailProvider,
} from './mail-provider.js';

/** Minutes to wait after attempt 1 and 2; the 3rd failure leaves the notice failed. */
const BACKOFF_MINUTES = [1, 5];
export const MAX_ATTEMPTS = 3;

/**
 * Sends pending notices to the e-mail provider (architecture 6.5): claims them with
 * FOR UPDATE SKIP LOCKED, records each attempt in email_deliveries and retries a finite
 * number of times. A timeout leaves the notice "uncertain" until an admin resends it.
 */
@Injectable()
export class DispatcherService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(DispatcherService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.DISPATCH_LOOP === 'false') return;
    this.timer = setInterval(
      () => void this.dispatch().catch((e) => this.logger.error(String(e))),
      15_000,
    );
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async dispatch(onlyIds?: string[]): Promise<number> {
    const claimed = await this.db.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.status, 'pending'),
            lte(notifications.nextAttemptAt, new Date()),
            onlyIds?.length ? inArray(notifications.id, onlyIds) : undefined,
          ),
        )
        .orderBy(notifications.nextAttemptAt)
        .limit(20)
        .for('update', { skipLocked: true });
      if (!due.length) return [];
      await tx
        .update(notifications)
        .set({ nextAttemptAt: sql`now() + interval '5 minutes'` })
        .where(
          inArray(
            notifications.id,
            due.map((d) => d.id),
          ),
        );
      // The delivery row is the reservation (H10): written with the claim, so while it is
      // pending the notice cannot be annulled or edited (NotificationsService checks it).
      const deliveries = await tx
        .insert(emailDeliveries)
        .values(
          due.map((d) => ({
            notificationId: d.id,
            attempt: d.attempts + 1,
            provider: this.mail.name,
          })),
        )
        .returning();
      return due.map((notice) => ({
        notice,
        delivery: deliveries.find((x) => x.notificationId === notice.id)!,
      }));
    });
    for (const { notice, delivery } of claimed) {
      await this.deliver(notice, delivery);
    }
    return claimed.length;
  }

  private async deliver(
    notice: NotificationRow,
    delivery: DeliveryRow,
  ): Promise<void> {
    const attempt = delivery.attempt;
    try {
      const messageId = await this.mail.send({
        to: notice.recipient,
        subject: notice.subject,
        body: notice.body,
        idempotencyKey: notice.id,
      });
      await this.finish(delivery.id, 'sent', { providerMessageId: messageId });
      const [updated] = await this.db
        .update(notifications)
        .set({
          status: 'sent',
          attempts: attempt,
          sentAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(stillPending(notice.id))
        .returning({ id: notifications.id });
      if (!updated) {
        // Annulled in the instant between the claim and the send: the e-mail is out and cannot
        // be recalled. The annulment stays; the delivery row records that it was sent.
        this.logger.warn(
          `Notice ${notice.id} was annulled while being sent; the provider had already accepted it`,
        );
      }
    } catch (error) {
      const uncertain = error instanceof MailTimeoutError;
      await this.finish(delivery.id, uncertain ? 'uncertain' : 'failed', {
        error: String(error),
      });
      const exhausted = attempt >= MAX_ATTEMPTS;
      const wait =
        BACKOFF_MINUTES[Math.min(attempt - 1, BACKOFF_MINUTES.length - 1)];
      await this.db
        .update(notifications)
        .set({
          status: uncertain ? 'uncertain' : exhausted ? 'failed' : 'pending',
          attempts: attempt,
          lastError: String(error).slice(0, 500),
          nextAttemptAt: sql`now() + make_interval(mins => ${wait})`,
          updatedAt: new Date(),
        })
        .where(stillPending(notice.id));
      if (uncertain || exhausted) {
        this.logger.error(
          `ALERT notice ${notice.id} ${uncertain ? 'uncertain' : 'failed'}: ${String(error)}`,
        );
      }
    }
  }

  private finish(
    id: string,
    status: 'sent' | 'failed' | 'uncertain',
    extra: { providerMessageId?: string; error?: string },
  ) {
    return this.db
      .update(emailDeliveries)
      .set({ status, finishedAt: new Date(), ...extra })
      .where(eq(emailDeliveries.id, id));
  }
}

/** A notice the dispatcher claimed and nobody annulled since: only then is its result saved. */
function stillPending(id: string) {
  return and(eq(notifications.id, id), eq(notifications.status, 'pending'));
}
