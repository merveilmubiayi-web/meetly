import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  getHealth(): { status: string; service: string; version: string } {
    return {
      status: 'ok',
      service: 'meetly-api',
      version: '2.0.0',
    };
  }

  @Get('ready')
  getReadiness(): { status: string; checks: Record<string, string> } {
    // Database and Redis readiness checks are intentionally not reported
    // until their clients and connection lifecycle are implemented.
    return {
      status: 'starting',
      checks: {
        api: 'ok',
        database: 'not_configured',
        redis: 'not_configured',
      },
    };
  }
}
