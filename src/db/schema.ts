import {
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/** Notification Service owns the `notifications` schema. No other service reads these tables directly. */
export const notificationsSchema = pgSchema('notifications');

export const notificationStatus = notificationsSchema.enum(
  'notification_status',
  ['pending', 'sent', 'failed', 'uncertain', 'cancelled'],
);

/**
 * RF-05 notices. reference_type/reference_id point to a ticket or a preventive execution in
 * Maintenance (logical reference, no cross-schema foreign key); a notice written by an admin
 * has reference_type "manual". request_id is Maintenance's idempotency key: one notice per key.
 */
export const notifications = notificationsSchema.table(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: varchar('request_id', { length: 100 }).unique(),
    referenceType: varchar('reference_type', { length: 40 }).notNull(),
    referenceId: uuid('reference_id'),
    notificationType: varchar('notification_type', { length: 80 }).notNull(),
    recipientUserId: uuid('recipient_user_id'),
    recipientName: varchar('recipient_name', { length: 120 }),
    recipient: varchar('recipient', { length: 254 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    status: notificationStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    createdBy: varchar('created_by', { length: 100 })
      .notNull()
      .default('maintenance-service'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('notifications_status_created_idx').on(table.status, table.createdAt),
    index('notifications_reference_idx').on(
      table.referenceType,
      table.referenceId,
    ),
    index('notifications_due_idx').on(table.status, table.nextAttemptAt),
  ],
);

export const deliveryStatus = notificationsSchema.enum('delivery_status', [
  'pending',
  'sent',
  'failed',
  'uncertain',
]);

/**
 * One row per attempt to hand a notice to the e-mail provider (architecture 6.5). The call to
 * the provider never runs inside a database transaction. "uncertain" = timeout: the provider
 * may or may not have sent it, so it is not retried automatically.
 */
export const emailDeliveries = notificationsSchema.table(
  'email_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id),
    attempt: integer('attempt').notNull(),
    status: deliveryStatus('status').notNull().default('pending'),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerMessageId: varchar('provider_message_id', { length: 200 }),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('email_deliveries_notification_idx').on(table.notificationId),
  ],
);

export type DeliveryRow = typeof emailDeliveries.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type NotificationStatus = (typeof notificationStatus.enumValues)[number];
