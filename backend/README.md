# Meetly 2.0 Backend

NestJS API workspace integrated into the Meetly repository. The Expo mobile application remains at the repository root.

## Requirements and local setup

- Node.js 20.11 or newer; CI uses Node 22.
- Copy `.env.example` to `.env` and configure a local PostgreSQL database.
- Install with `npm ci`, then run `npm run db:generate`, `npm run db:validate`, `npm run start:dev`.

The API listens on `http://localhost:4000` by default:
- `GET /api/v1/health` — API process liveness.
- `GET /api/v1/health/ready` — checks PostgreSQL and configured Redis.

## Implemented API scope

The current NestJS modules cover authentication and refresh-token sessions, profiles, relationships and blocks, posts/comments/reactions/bookmarks, stories, direct/group messaging with Socket.IO, calls, LiveKit token issuance and signed webhook processing. PostgreSQL via Prisma is the durable source of truth. Redis is used for public-profile caching and shared throttling, with bounded process-local fallback when Redis is unavailable.

The mobile app still contains legacy Supabase Auth, Realtime and Edge Function integrations. They must remain until each corresponding NestJS endpoint and mobile workflow has been migrated and verified. Do not remove existing identity or data paths prematurely.

The transitional `POST /api/v1/auth/sync-supabase` endpoint verifies the supplied Supabase access token against Supabase Auth, reuses the exact Supabase UUID as the Neon user ID, and issues a Meetly API session. It never accepts a client-supplied password and never overwrites an existing password hash. A new bridged account receives an unusable random password hash until a dedicated password-reset flow is available. The mobile client still needs to call this endpoint after a successful Supabase sign-in; this backend endpoint alone does not switch the app over.

Authenticated session management is also available through `GET /api/v1/auth/sessions` and `DELETE /api/v1/auth/sessions/:sessionId`; session queries and revocations are scoped to the authenticated user.

## Neon and Prisma migrations

Prisma is the sole schema and migration authority. The checked-in schema and ordered migrations describe identity, profile, social, feed, stories, messaging, calls, LiveKit webhook events and private media metadata.

- `DATABASE_URL`: pooled Neon connection used by the running API.
- `DATABASE_URL_UNPOOLED`: direct Neon connection used by Prisma migration tooling.
- CI applies the full migration chain only to a disposable PostgreSQL 16 service.
- The protected manual migration workflow requires both `MEETLY_NEON_POOLED_URL` and `MEETLY_NEON_DIRECT_URL` secrets and an explicit production confirmation.
- Never run `migrate reset` against shared data. Never apply production migrations as part of ordinary CI.

No production migration or database cutover is performed by this repository change.

## Provider status

- Upstash Redis: implemented through `REDIS_URL` (TLS `rediss://` in production).
- LiveKit Cloud: token issuance and signed webhook handling implemented; real credentials and device-to-device tests are still required.
- Tigris private object storage: signed direct uploads, persisted pending media assets, server-side HEAD verification of actual size and MIME type, and owner-scoped download URLs are implemented. Clients must call `POST /api/v1/media/upload-url`, upload with the returned method/headers, then call `POST /api/v1/media/confirm-upload` with `mediaAssetId`. Only verified `READY` assets can receive download URLs.
- Cloudflare Stream: target for large-scale video ingest/playback; integration remains pending.
- Expo Push Notifications: server-side delivery integration remains pending.
- Google OAuth: server-side flow remains pending.
- Supabase environment values are legacy compatibility placeholders only; do not use them for new features.

Place real credentials only in private Render/GitHub environment settings. Never commit secrets or place privileged provider credentials in the mobile bundle.

## Validation

```sh
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate:deploy # disposable/local PostgreSQL only
npm run typecheck
npm run lint
npm run build
npm test -- --runInBand
```

## Security

- Keep CORS origins explicit; do not use wildcard origins with credentials.
- Keep private media in private buckets and issue short-lived signed URLs. Tigris configuration uses `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3=https://t3.storage.dev`, `AWS_REGION=auto` and `AWS_S3_BUCKET=meetly-media`. Never put these credentials in the mobile app. The client must upload directly to the returned `uploadUrl` using the returned method and headers, then call `POST /api/v1/media/confirm-upload` with `mediaAssetId`. The backend verifies the stored object's real size and MIME type before setting its status to `READY`. Request a fresh owner-scoped download URL when needed. Signed URLs expire after five minutes.
- PostgreSQL remains authoritative; Redis is a cache/rate-limit accelerator, not durable message/session storage.
- Verify provider webhooks and make processing idempotent.
- Test authorization with separate accounts before any production rollout.
