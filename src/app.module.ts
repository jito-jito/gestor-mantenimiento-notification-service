import {
  MiddlewareConsumer,
  Module,
  NestModule,
  ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ProblemFilter } from './common/problem.js';
import { RequestIdMiddleware, RolesGuard } from './common/request-context.js';
import { DatabaseModule } from './db/database.module.js';
import { HealthController } from './health/health.controller.js';
import { DispatcherService } from './notifications/dispatcher.service.js';
import {
  MAIL_PROVIDER,
  mailProviderFromEnv,
} from './notifications/mail-provider.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { InternalNotificationsController } from './notifications/internal.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [
    HealthController,
    InternalNotificationsController,
    NotificationsController,
  ],
  providers: [
    DispatcherService,
    NotificationsService,
    { provide: MAIL_PROVIDER, useFactory: mailProviderFromEnv },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: ProblemFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
