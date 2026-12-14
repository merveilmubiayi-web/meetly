# Meetly 2.0 Backend

Independent NestJS API workspace. It does not replace or modify the existing Expo app.

## Requirements

- Node.js 20.11 or newer
- npm 10 or newer

## Local setup

1. Copy `.env.example` to `.env`.
2. Install dependencies with `npm install`.
3. Run `npm run start:dev`.

The API listens on `http://localhost:4000` by default:

- `GET /api/v1/health` — API process health.
- `GET /api/v1/health/ready` — checks PostgreSQL and, when configured, Redis.

## Current backend scope

The NestJS API contains modules for authentication and refresh-token sessions, profiles, relationships, posts, stories, messaging, calls and LiveKit webhooks. PostgreSQL via Prisma remains the durable source of truth. Redis is used for public-profile caching and, after the Sprint 1 Redis PR, shared HTTP throttling; if Redis is unavailable, the throttler falls back to bounded process-local storage and is no longer globally distributed.

The mobile client still uses some legacy Supabase Auth/Realtime/Edge Function flows. Do not remove those until the corresponding mobile migration is complete.

## Neon database configuration

- `DATABASE_URL` is the pooled Neon connection string used by the running API.
- The protected migration workflow supplies the direct Neon connection as `DATABASE_URL` only for the migration job, so the application build does not need a second database URL.

The schema and migrations are provider-neutral PostgreSQL. The Neon production cutover remains a separate, explicitly reviewed operation; never apply migrations until the target Neon database and secrets are confirmed.

## Other providers

- Upstash Redis connects through `REDIS_URL` using TLS (`rediss://`).
- LiveKit token issuance and signed webhook processing are implemented, but production credentials must be configured before calls can be validated end to end.
- Cloudflare R2, Cloudflare Stream and server-side Expo Push delivery are tracked as target integrations and are not yet complete in this backend.

## Validation

```sh
npm ci
npm run db:generate
npm run db:validate
npm run typecheck
npm run lint
npm run build
npm test -- --runInBand
```

## Security

- Never commit `.env` or provider credentials.
- Keep CORS origins explicit; do not use wildcard origins with credentials.
- Keep private media in private buckets and issue short-lived signed URLs.
- Treat PostgreSQL as the durable source of truth; Redis is a cache/rate-limit accelerator, not a message or session database.
- Verify provider webhooks and make webhook processing idempotent.
