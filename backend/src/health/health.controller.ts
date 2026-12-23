import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DatabaseService } from '../database/database.service';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  getHealth(): { status: string; service: string; version: string } {
    return {
      status: 'ok',
      service: 'meetly-api',
      version: '2.0.0',
    };
  }

  @Get('ready')
  async getReadiness(): Promise<{ status: string; checks: Record<string, string> }> {
    const databaseReady = await this.database.checkConnection();

    if (!databaseReady) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        checks: {
          api: 'ok',
          database: 'unavailable',
        },
      });
    }

    return {
      status: 'ok',
      checks: {
        api: 'ok',
        database: 'ok',
      },
    };
  }
}
