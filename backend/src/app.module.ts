import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { SentryGlobalFilter } from '@sentry/nestjs';
import { SentryModule } from '@sentry/nestjs/setup';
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
import { MediaModule } from './media/media.module';
import { TranslationsModule } from './translations/translations.module';
import { LedgerModule } from './ledger/ledger.module';
import { AdsModule } from './ads/ads.module';
import { RewardsModule } from './rewards/rewards.module';
import { MissionsModule } from './missions/missions.module';
import { RetentionModule } from './retention/retention.module';
import { PaymentsModule } from './payments/payments.module';
import { InsightsModule } from './insights/insights.module';
import { AccountModule } from './account/account.module';

@Module({
  imports: [
    SentryModule.forRoot(),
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
        DEEPL_AUTH_KEY: Joi.string().allow('').default(''),
        DEEPL_API_BASE_URL: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
        SUPABASE_URL: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
        SUPABASE_ANON_KEY: Joi.string().allow('').default(''),
        SUPABASE_SERVICE_ROLE_KEY: Joi.string().allow('').default(''),
        RETENTION_MESSAGES_MODE: Joi.string().valid('off', 'dry-run', 'delete').default('off'),
        RETENTION_POSTS_MODE: Joi.string().valid('off', 'dry-run', 'delete').default('off'),
        JWT_SECRET: Joi.when('NODE_ENV', {
          is: 'production',
          then: Joi.string().min(32).required(),
          otherwise: Joi.string().min(32).default('meetly-development-only-secret-change-before-deploy'),
        }),
        LIVEKIT_URL: Joi.string().uri().allow('').default(''),
        LIVEKIT_API_KEY: Joi.string().allow('').default(''),
        LIVEKIT_API_SECRET: Joi.string().allow('').default(''),
        AWS_ACCESS_KEY_ID: Joi.string().allow('').default(''),
        AWS_SECRET_ACCESS_KEY: Joi.string().allow('').default(''),
        AWS_ENDPOINT_URL_S3: Joi.string().uri({ scheme: ['https'] }).allow('').default('https://t3.storage.dev'),
        AWS_REGION: Joi.string().default('auto'),
        AWS_S3_BUCKET: Joi.string().default('meetly-media'),
        SENTRY_DSN: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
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
    MediaModule,
    TranslationsModule,
    LedgerModule,
    AdsModule,
    RewardsModule,
    MissionsModule,
    RetentionModule,
    PaymentsModule,
    InsightsModule,
    AccountModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: SentryGlobalFilter }],
})
export class AppModule {}
