import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import * as Joi from 'joi';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';
import { ProfilesModule } from './profiles/profiles.module';
import { RelationshipsModule } from './relationships/relationships.module';
import { PostsModule } from './posts/posts.module';
import { StoriesModule } from './stories/stories.module';
import { MessagingModule } from './messaging/messaging.module';
import { CallsModule } from './calls/calls.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validationSchema: Joi.object({
        NODE_ENV: Joi.string()
          .valid('development', 'test', 'staging', 'production')
          .default('development'),
        PORT: Joi.number().port().default(4000),
        HOST: Joi.string().default('0.0.0.0'),
        CORS_ORIGINS: Joi.string().allow('').default(''),
        REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).allow(''),
        SUPABASE_URL: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
        SUPABASE_ANON_KEY: Joi.string().allow('').default(''),
        JWT_SECRET: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string().min(32).required(),
          otherwise: Joi.string().min(32).default('meetly-development-only-secret-change-before-deploy'),
        }),
        LIVEKIT_URL: Joi.string().uri().allow('').default(''),
        LIVEKIT_API_KEY: Joi.string().allow('').default(''),
        LIVEKIT_API_SECRET: Joi.string().allow('').default(''),
        LOG_LEVEL: Joi.string()
          .valid('error', 'warn', 'log', 'debug', 'verbose')
          .default('log'),
      }),
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    AuthModule,
    RedisModule,
    HealthModule,
    ProfilesModule,
    RelationshipsModule,
    PostsModule,
    StoriesModule,
    MessagingModule,
    CallsModule,
  ],
})
export class AppModule {}
