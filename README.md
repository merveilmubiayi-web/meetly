# Meetly

Meetly is a mobile social and communication application. The existing Expo client is preserved while the Meetly 2.0 API is developed as a separate NestJS service.

## Target infrastructure

- **API:** NestJS 11 / Node.js 20.11+ on Render.
- **Primary database:** Neon PostgreSQL, accessed through Prisma. Use the pooled Neon URL as `DATABASE_URL` at runtime and the direct Neon URL as `DIRECT_URL` for Prisma migrations.
- **Redis:** Upstash Redis over TLS (`rediss://`) through `REDIS_URL`, for public-profile caching and distributed HTTP rate limiting.
- **Calls:** LiveKit Cloud for audio/video media; NestJS issues room tokens and verifies LiveKit webhooks.
- **Object/file storage:** Cloudflare R2 for images, attachments and other durable objects, using private buckets and short-lived signed uploads/downloads.
- **Video hosting:** Cloudflare Stream for uploaded and on-demand video; do not store large video files in PostgreSQL or R2 when Stream is the intended delivery service.
- **Push notifications:** Expo Push Service, with device-token registration, batching, receipts, retries and server-side throttling.

The Neon and Upstash provider cutovers are not considered complete until their real connection endpoints are configured and production readiness is verified. Do not put provider credentials in Git.

## Existing mobile compatibility

The Expo client still contains its legacy Supabase Auth, Realtime and Edge Functions integrations. Keep these intact until the mobile migration to the NestJS API and replacement realtime/push flows have been implemented and tested. The current mobile app uses Supabase Realtime for some messaging and call events; the backend Socket.IO gateways are not a drop-in replacement without a deliberate client migration.

## Development

### Mobile application

```sh
npm install
npm start
npm run lint
```

The root package is the Expo application.

### Backend API

```sh
cd backend
npm install
cp .env.example .env
npm run db:generate
npm run db:validate
npm run typecheck
npm run lint
npm run build
npm test -- --runInBand
```

The backend requires Node.js 20.11 or newer. CI currently runs on Node.js 22.

## Database and migrations

Prisma owns the PostgreSQL schema and migration history in `backend/prisma/migrations`.

- `DATABASE_URL`: pooled Neon PostgreSQL connection for the running API.
- `DIRECT_URL`: direct Neon PostgreSQL connection for Prisma CLI migrations.

Apply production migrations only through the protected manual GitHub Actions workflow:

**Actions → Meetly 2.0 — apply Neon PostgreSQL migrations**

The workflow requires `MEETLY_NEON_DATABASE_URL` and `MEETLY_NEON_DIRECT_URL` secrets in the `meetly-production` environment, plus an explicit confirmation input. The workflow is prepared for Neon; do not run it until the Neon project is provisioned, the data migration/cutover is reviewed, and both secrets are configured.

The legacy mobile Supabase project remains separate until its client migration is complete. Do not delete it or run Prisma migrations against it as part of the Neon cutover.

## CI and production

The backend workflow validates locked dependencies, production dependency security, Prisma generation/schema, TypeScript, ESLint, build and unit tests. Render deploys the `backend/` directory from `main`.

Passing CI does not prove live provider credentials, mobile-device push delivery, Cloudflare media upload/playback or LiveKit call quality. Those require provider configuration and end-to-end tests.

## Provider rollout checklist

See [backend/docs/infrastructure-providers.md](backend/docs/infrastructure-providers.md) for the service responsibilities, current integration state and safe cutover order.
