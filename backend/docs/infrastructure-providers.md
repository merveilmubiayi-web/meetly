# Meetly provider architecture and rollout status

This document is the provider checklist for the target Meetly architecture. A package dependency, environment-variable name or mocked unit test is not proof that a provider is connected in production.

| Provider | Responsibility | Integration state |
|---|---|---|
| Render + NestJS | API runtime, builds, logs and compute | API exists and is deployed on the free service. |
| Neon PostgreSQL | Durable application data and Prisma migrations | Target provider. Current production `DATABASE_URL` exists, but its host has not been verified as Neon. Cutover is pending. |
| Upstash Redis | Shared cache and distributed HTTP rate limiting | Code supports Redis TCP/TLS through `REDIS_URL`; the current Render variable does not prove that its endpoint is Upstash. |
| LiveKit Cloud | Audio/video call rooms, media traffic and webhooks | Token and webhook code exists. LiveKit environment keys are not currently present on the Render service. |
| Cloudflare R2 | Durable object storage for avatars, images and attachments | Not integrated in the backend yet. |
| Cloudflare Stream | Video upload, encoding, storage and playback | Not integrated in the backend yet. |
| Expo Push Service | Push delivery to iOS/Android devices | `expo-notifications` is installed in the mobile app; server token registration, delivery and receipt processing still need implementation and device testing. |

## Connection contracts

### Neon PostgreSQL

- Runtime: `DATABASE_URL` should be the pooled Neon connection string.
- The protected migration workflow uses the direct (non-pooled) Neon connection as `DATABASE_URL` only for the migration job.
- GitHub production migration secret: `MEETLY_NEON_DIRECT_URL`.
- Do not switch production until the Neon project exists, the current database has been exported/imported or deliberately recreated, row counts and constraints have been checked, Prisma migration status is clean, and the API readiness endpoint succeeds against Neon.
- Keep legacy mobile Supabase Auth/Realtime/Edge Functions until the mobile client migration is implemented and tested. The existing Supabase project must not be deleted as part of this backend database cutover.

Neon's pooled endpoints are intended for application connections; direct endpoints are appropriate for migration tooling. This avoids adding a required `DIRECT_URL` environment variable to the running Render service. See the [Neon Prisma and connection guidance](https://neon.com/docs/guides/prisma).

### Upstash Redis

- Keep the existing `REDIS_URL` environment variable contract.
- Use the Upstash **TCP** connection URI with TLS (`rediss://`), not the REST URL/token pair, because the backend uses `ioredis`.
- Verify `PING`, public-profile cache get/set/delete, and distributed rate-limit increments after replacing the current endpoint.
- Keep PostgreSQL authoritative. Redis outages trigger the bounded process-local rate-limit fallback; that fallback is not distributed.

See [Upstash's ioredis TLS guidance](https://upstash.com/docs/redis/troubleshooting/econn_reset).

### LiveKit Cloud

- Required Render keys: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- Test token creation, participant join/leave, signed webhook verification, duplicate webhook idempotency, and real audio/video on two physical devices.
- Do not treat the existence of `livekit-server-sdk` as proof that a call has reached LiveKit Cloud.

### Cloudflare R2

- Use a private bucket for user media and attachments.
- Backend should issue short-lived, object-scoped presigned URLs; the mobile app uploads directly to R2, while PostgreSQL stores object keys and metadata.
- Never expose R2 secret keys in the mobile app. Restrict API credentials to the specific bucket and minimum required operations.
- Add MIME/size validation, ownership checks, object deletion and orphan cleanup before production use.

See [Cloudflare R2 S3 API and presigned URL guidance](https://developers.cloudflare.com/r2/api/s3/presigned-urls/).

### Cloudflare Stream

- Use Stream for video upload/encoding/playback rather than storing large video binaries in PostgreSQL.
- Issue short-lived direct creator upload URLs from the backend; store Stream UID and playback metadata in PostgreSQL.
- Verify Stream webhooks before updating video processing status; test upload completion, processing failure, playback access and deletion.
- Track stored minutes and viewed minutes separately from R2 object operations.

See [Cloudflare Stream upload guidance](https://developers.cloudflare.com/stream/uploading-videos/).

### Expo Push Service

- Register the Expo push token per device and authenticated user; allow token rotation and device revocation.
- Send batches of at most 100 notifications, process tickets and receipts, retry transient 429/5xx responses with exponential backoff, and remove tokens reported as `DeviceNotRegistered`.
- Enforce a server-side budget below Expo's documented 600 notifications/second/project limit. Do not assume the mobile package alone delivers server notifications.
- Test foreground, background, terminated-app and permission-denied cases on physical iOS and Android devices.

See [Expo sending guidance](https://docs.expo.dev/push-notifications/sending-notifications/) and [Expo rate limits](https://docs.expo.dev/push-notifications/faq/).

## Safe rollout order

1. Provision Neon and validate the data migration before changing Render's `DATABASE_URL`.
2. Provision Upstash and replace Render's `REDIS_URL` with its TLS TCP URI; verify health and rate-limit behavior.
3. Configure LiveKit Cloud credentials and run two-device call/webhook acceptance tests.
4. Implement R2 object upload/download/delete flows and access-control tests.
5. Implement Stream upload/playback/webhook flows and video lifecycle tests.
6. Implement Expo device registration, push sending, ticket/receipt handling and physical-device tests.

Do not upgrade paid plans or remove existing services to bypass an integration gate. Keep the currently working production configuration until the replacement provider passes its cutover checks.
