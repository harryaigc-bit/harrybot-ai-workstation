/**
 * NestJS Application Entry Point
 *
 * Harrybot AI Workstation - Backend Server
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
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  await app.listen(Number(port), '127.0.0.1');

  console.error(`[Server] Harrybot AI Workstation server running on port ${port}`);
}

bootstrap().catch((err: unknown) => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
