import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  gt,
  inArray,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { likeTerm, type Page } from '../common/db-helpers.js';
import { ProblemException } from '../common/problem.js';
import type { Actor } from '../common/request-context.js';
import { DATABASE, type Database } from '../db/database.module.js';
import {
  emailDeliveries,
  notifications,
  type NotificationRow,
  type NotificationStatus,
} from '../db/schema.js';
import { DispatcherService } from './dispatcher.service.js';

export interface ListNotificationsQuery {
  q?: string;
  status?: NotificationStatus;
  referenceId?: string;
  limit: number;
  offset: number;
}

/**
 * RF-05 for the admin: list notices and their deliveries, write a manual notice, edit it
 * while pending, annul it (logical) and resend a failed or uncertain one.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly dispatcher: DispatcherService,
  ) {}

  async list(query: ListNotificationsQuery): Promise<Page<NotificationRow>> {
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(notifications.status, query.status));
    if (query.referenceId)
      filters.push(eq(notifications.referenceId, query.referenceId));
    if (query.q) {
      const term = likeTerm(query.q);
      filters.push(
        or(
          ilike(notifications.recipient, term),
          ilike(notifications.subject, term),
        )!,
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(notifications)
        .where(where)
        .orderBy(desc(notifications.createdAt))
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ total: count() }).from(notifications).where(where),
    ]);
    return { items, total, limit: query.limit, offset: query.offset };
  }

  async get(id: string) {
    const [row] = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, id));
    if (!row) throw new ProblemException(404, 'El aviso no existe');
    const deliveries = await this.db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.notificationId, id))
      .orderBy(emailDeliveries.attempt);
    return { ...row, deliveries };
  }

  async create(
    dto: {
      recipient: string;
      recipientName?: string;
      subject: string;
      body: string;
    },
    actor: Actor,
  ): Promise<NotificationRow> {
    const [row] = await this.db
      .insert(notifications)
      .values({
        referenceType: 'manual',
        notificationType: 'manual',
        recipient: dto.recipient,
        recipientName: dto.recipientName,
        subject: dto.subject,
        body: dto.body,
        createdBy: actor.id,
      })
      .returning();
    void this.dispatcher.dispatch([row.id]).catch(() => undefined);
    return row;
  }

  async update(
    id: string,
    dto: { recipient: string; subject: string; body: string; version: number },
  ): Promise<NotificationRow> {
    const before = await this.get(id);
    if (before.status !== 'pending' && before.status !== 'failed') {
      throw new ProblemException(
        422,
        'Solo se puede editar un aviso pendiente o fallido',
      );
    }
    const [after] = await this.db
      .update(notifications)
      .set({
        recipient: dto.recipient,
        subject: dto.subject,
        body: dto.body,
        version: before.version + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.version, dto.version),
          notBeingSent(this.db, id),
        ),
      )
      .returning();
    if (!after) {
      await this.assertNotBeingSent(id);
      throw new ProblemException(
        409,
        'Otra persona modificó este aviso',
        `La versión actual es ${before.version}.`,
      );
    }
    return after;
  }

  /** 409 while the dispatcher is handing the notice to the provider (H10). */
  private async assertNotBeingSent(id: string): Promise<void> {
    const [busy] = await this.db
      .select({ id: emailDeliveries.id })
      .from(emailDeliveries)
      .where(inFlight(id));
    if (busy) {
      throw new ProblemException(
        409,
        'El aviso se está enviando en este momento',
        'Espera unos segundos y revisa su estado: si ya salió, no se puede anular.',
      );
    }
  }

  /** DELETE = annulment: the notice stays with its reason and is never sent. */
  async annul(id: string, reason: string): Promise<void> {
    const [row] = await this.db
      .update(notifications)
      .set({
        status: 'cancelled',
        cancellationReason: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notifications.id, id),
          inArray(notifications.status, ['pending', 'failed', 'uncertain']),
          notBeingSent(this.db, id),
        ),
      )
      .returning();
    if (!row) {
      await this.get(id);
      await this.assertNotBeingSent(id);
      throw new ProblemException(
        422,
        'Solo se puede anular un aviso pendiente, fallido o incierto',
      );
    }
  }

  /**
   * Manual resend of a failed, uncertain or sent notice: back to pending with a fresh set of
   * attempts. For an uncertain one the admin confirms first that it did not arrive.
   */
  async resend(id: string): Promise<NotificationRow> {
    const [row] = await this.db
      .update(notifications)
      .set({
        status: 'pending',
        attempts: 0,
        nextAttemptAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notifications.id, id),
          inArray(notifications.status, ['failed', 'uncertain', 'sent']),
        ),
      )
      .returning();
    if (!row) {
      await this.get(id);
      throw new ProblemException(
        422,
        'Este aviso no se puede reenviar en su estado actual',
      );
    }
    await this.dispatcher.dispatch([row.id]);
    return (await this.get(id)) as NotificationRow;
  }
}

/**
 * A delivery still pending is the dispatcher's reservation of the notice. One older than
 * 5 minutes is a send cut short (process restarted) and does not block the notice forever.
 */
function inFlight(notificationId: string): SQL {
  return and(
    eq(emailDeliveries.notificationId, notificationId),
    eq(emailDeliveries.status, 'pending'),
    gt(emailDeliveries.startedAt, sql`now() - interval '5 minutes'`),
  )!;
}

function notBeingSent(db: Database, notificationId: string): SQL {
  return notExists(
    db
      .select({ id: emailDeliveries.id })
      .from(emailDeliveries)
      .where(inFlight(notificationId)),
  );
}
