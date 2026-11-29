/**
 * NestJS Application Entry Point
 *
 * Hairuibo AI Workstation - Backend Server
 * Milestone 01: Engineering Shell
 *
 * Starts the NestJS application on the configured port.
 * Default port: 3000 (can be overridden via PORT env var).
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // Enable CORS for development
  app.enableCors({
    origin: ['http://localhost:5173'], // Renderer dev server
    methods: 'GET',
  });

  const port = process.env['PORT'] ?? '3000';
  await app.listen(port);

  console.error(`[Server] Hairuibo AI Workstation server running on port ${port}`);
}

bootstrap().catch((err: unknown) => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
