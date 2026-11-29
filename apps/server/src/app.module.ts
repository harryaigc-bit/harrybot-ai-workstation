/**
 * Root Application Module
 *
 * M01 Engineering Shell — minimal NestJS module with only HealthController.
 * No business modules, no database, no middleware.
 */

import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';

@Module({
  controllers: [HealthController],
})
export class AppModule {}
