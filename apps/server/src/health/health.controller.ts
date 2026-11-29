/**
 * Health Check Controller
 *
 * M01 Engineering Shell — provides a simple health endpoint
 * to verify the server is running and responsive.
 *
 * GET /health → { status: 'ok', timestamp, uptime, version }
 */

import { Controller, Get } from '@nestjs/common';

interface HealthResponse {
  status: 'ok';
  timestamp: string;
  uptime: number;
  version: string;
}

@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env['npm_package_version'] ?? '0.0.0',
    };
  }
}
