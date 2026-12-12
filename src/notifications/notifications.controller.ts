import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { ReasonDto, trim } from '../common/dto.js';
import { type Actor, CurrentActor, Roles } from '../common/request-context.js';
import { notificationStatus, type NotificationStatus } from '../db/schema.js';
import { NotificationsService } from './notifications.service.js';

class ListQuery {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  q?: string;

  @IsOptional()
  @IsIn(notificationStatus.enumValues)
  status?: NotificationStatus;

  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 50;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset: number = 0;
}

class CreateNotificationDto {
  @Transform(trim)
  @IsEmail()
  recipient!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 120)
  recipientName?: string;

  @Transform(trim)
  @IsString()
  @Length(3, 200)
  subject!: string;

  @Transform(trim)
  @IsString()
  @Length(3, 5000)
  body!: string;
}

class UpdateNotificationDto {
  @Transform(trim)
  @IsEmail()
  recipient!: string;

  @Transform(trim)
  @IsString()
  @Length(3, 200)
  subject!: string;

  @Transform(trim)
  @IsString()
  @Length(3, 5000)
  body!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

/** RF-05: managing notices (create, edit, annul, resend) is ADMIN only (section 4.3). */
@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly notices: NotificationsService) {}

  @Get()
  @Roles('ADMIN')
  list(@Query() query: ListQuery) {
    return this.notices.list(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.notices.get(id);
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() dto: CreateNotificationDto, @CurrentActor() actor: Actor) {
    return this.notices.create(dto, actor);
  }

  @Put(':id')
  @Roles('ADMIN')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationDto,
  ) {
    return this.notices.update(id, dto);
  }

  @Post(':id/resend')
  @Roles('ADMIN')
  @HttpCode(200)
  resend(@Param('id', ParseUUIDPipe) id: string) {
    return this.notices.resend(id);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  async annul(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ): Promise<void> {
    await this.notices.annul(id, dto.reason);
  }
}
