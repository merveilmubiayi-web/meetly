import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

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
    const redisConfigured = this.redis.isConfigured();
    const redisReady = redisConfigured ? await this.redis.checkConnection() : false;
    if (!databaseReady || (redisConfigured && !redisReady)) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        checks: {
          api: 'ok',
          database: databaseReady ? 'ok' : 'unavailable',
          redis: !redisConfigured ? 'not_configured' : redisReady ? 'ok' : 'unavailable',
        },
      });
    }

    return {
      status: 'ok',
      checks: {
        api: 'ok',
        database: 'ok',
        redis: !redisConfigured ? 'not_configured' : 'ok',
      },
    };
  }
}
