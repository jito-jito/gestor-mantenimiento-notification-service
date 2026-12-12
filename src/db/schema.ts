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
 * Maintenance (logical reference, no cross-schema foreign key). email_deliveries follows the ERD.
 */
export const notifications = notificationsSchema.table(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    referenceType: varchar('reference_type', { length: 40 }).notNull(),
    referenceId: uuid('reference_id').notNull(),
    notificationType: varchar('notification_type', { length: 40 }).notNull(),
    recipient: varchar('recipient', { length: 254 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    status: notificationStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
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
  ],
);
