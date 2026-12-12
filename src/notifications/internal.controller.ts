import { Body, Controller, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { eq } from 'drizzle-orm';
import type { Response } from 'express';
import { Internal } from '../common/request-context.js';
import { DATABASE, type Database } from '../db/database.module.js';
import { notifications } from '../db/schema.js';
import { DispatcherService } from './dispatcher.service.js';
import { renderNotice } from './templates.js';

export const NOTICE_TYPES = [
  'maintenance.ticket.created_urgent',
  'maintenance.ticket.assigned',
  'maintenance.ticket.closure_decided',
  'maintenance.preventive.due_soon',
  'maintenance.preventive.overdue',
] as const;

/** Contract of architecture 6.2 (snake_case, as Maintenance sends it). */
class NoticeRequestDto {
  @IsString()
  @Length(1, 100)
  request_id!: string;

  @IsIn(NOTICE_TYPES)
  notification_type!: (typeof NOTICE_TYPES)[number];

  @IsDateString()
  occurred_at!: string;

  @IsIn(['ticket', 'preventive_execution'])
  reference_type!: string;

  @IsUUID()
  reference_id!: string;

  @IsOptional()
  @IsUUID()
  asset_id?: string;

  @IsUUID()
  recipient_user_id!: string;

  @IsEmail()
  recipient_email!: string;

  @IsString()
  @Length(0, 120)
  recipient_name!: string;

  @IsObject()
  @Type(() => Object)
  data!: Record<string, unknown>;
}

/**
 * POST /internal/v1/notifications, called only by Maintenance with the service key.
 * Idempotent by request_id: 202 when the notice is new, 200 with the existing one when the
 * same request arrives again (a retry after a timeout), so no e-mail is sent twice.
 */
@Controller('internal/v1/notifications')
export class InternalNotificationsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly dispatcher: DispatcherService,
  ) {}

  @Post()
  @Internal()
  @HttpCode(202)
  async receive(
    @Body() dto: NoticeRequestDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { subject, body } = renderNotice(
      dto.notification_type,
      dto.recipient_name,
      dto.data,
    );
    const [created] = await this.db
      .insert(notifications)
      .values({
        requestId: dto.request_id,
        referenceType: dto.reference_type,
        referenceId: dto.reference_id,
        notificationType: dto.notification_type,
        recipientUserId: dto.recipient_user_id,
        recipientName: dto.recipient_name,
        recipient: dto.recipient_email,
        subject: subject.slice(0, 200),
        body,
      })
      .onConflictDoNothing({ target: notifications.requestId })
      .returning();
    if (created) {
      // Try right away; the loop retries whatever fails.
      void this.dispatcher.dispatch([created.id]).catch(() => undefined);
      return { id: created.id, status: created.status };
    }
    const [existing] = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.requestId, dto.request_id));
    res.status(200);
    return { id: existing.id, status: existing.status };
  }
}
