# Meetly production observability and scaling readiness

Audit date: 2027-01-02
Repository: `merveilmubiayi-web/meetly`
Production API service: Render service `meetly` (`https://meetly-rbqt.onrender.com`)

## Current verified state

- The backend exposes `GET /api/v1/health` and `GET /api/v1/health/ready`.
- The readiness endpoint checks PostgreSQL through `DatabaseService.checkConnection()` and returns HTTP 503 when the database is unavailable.
- Render's service health-check path is currently empty. The correct application-level path is `/api/v1/health/ready` (the NestJS global prefix is `api/v1`).
- The Render service currently runs one instance on the Free plan, in Frankfurt. Autoscaling is not available on that plan.
- The Render service currently has no `SENTRY_DSN` environment variable.
- The Expo app is SDK 57 and already uses React Navigation 7, but `expo-observe` and `@sentry/react-native` are not currently installed.
- The backend does not currently declare a Sentry SDK dependency.
- The app's inspected messaging/incoming-call flows use Supabase Realtime and LiveKit for media. The NestJS Socket.IO gateways are not the current mobile app's primary realtime transport.

## Important scaling finding — do not enable multiple API instances yet

The existing `backend/docs/redis-socketio-scaling.md` is the rollout authority for Socket.IO. It explicitly keeps the in-memory Socket.IO adapter while the service is single-instance and requires a Redis adapter plus load-balancer/transport tests before multi-instance deployment.

Do not add a Redis Socket.IO adapter or migrate client realtime traffic as part of basic monitoring. Redis is already used for cache and distributed HTTP throttling, but that alone does not make Socket.IO broadcasts cross-instance.

Before horizontal scaling, verify:
1. PostgreSQL/Neon pooled connection capacity and Prisma pool sizing at the planned instance count.
2. Redis connection and throughput limits, including rate-limit behavior during Redis outages.
3. The current mobile realtime architecture and whether Supabase Realtime remains authoritative for messages/presence.
4. Render ingress behavior for WebSockets, sticky sessions if polling is enabled, and reconnect behavior.
5. LiveKit room/participant capacity and regional placement.
6. Load-test results for API latency, errors, memory, CPU, DB pool saturation and realtime delivery.

## Monitoring implementation sequence

### A. Mobile
- Add `expo-observe` using `npx expo install expo-observe` (must be resolved against this app's SDK 57-compatible package version).
- Wrap the app root with `ObserveRoot` and mark the app interactive only after auth initialization and the existing Meetly splash have finished.
- Enable the React Navigation integration only after wiring its supported navigation container/provider without changing navigation behavior.
- Keep route parameters that may contain identifiers, tokens, or private values filtered; never log message bodies, credentials, tokens, or personal content.
- Produce a development/production native build. Expo Go is not sufficient for native Observe collection.

### B. Backend
- Add the official Sentry NestJS/Node SDK using the repository's package manager and update `backend/package-lock.json` with a real npm lockfile operation.
- Initialize error reporting before the NestJS application bootstrap.
- Read the DSN only from a Render environment variable; never commit it to Git.
- Add request tracing and useful operational context while scrubbing authorization headers, cookies, message contents, and other sensitive payloads.
- Add a deliberate exception filter/integration only if required by the chosen current Sentry NestJS SDK version; avoid duplicate error capture.

### C. Render
- Configure the existing service's health-check path to `/api/v1/health/ready`.
- Keep the current single instance until the realtime and database scaling gates above pass.
- Autoscaling requires a Pro Render workspace or higher; compute is billed separately. No plan or instance upgrade is authorized by this change.
- Set conservative minimum/maximum instance counts and CPU/memory targets only after load tests and cost review.

## Secrets and account setup required later

- Mobile Sentry DSN and backend Sentry DSN should be configured in their respective build/runtime environments, not source files.
- A Sentry auth token used for source-map uploads belongs in GitHub Actions secrets, not in chat or the repository.
- Do not send passwords, API secrets, service-role keys, or auth tokens in chat.

## Acceptance gates

- [ ] Mobile Observe reports startup, time-to-interactive, navigation, JS errors and native crashes from a real development/release build.
- [ ] Source maps are uploaded for the exact build/update so JS stacks are actionable.
- [ ] Backend exceptions appear in Sentry with sensitive headers/payloads scrubbed.
- [ ] Render health checks use `/api/v1/health/ready` and failed readiness prevents traffic routing to an unhealthy deployment.
- [ ] Alerts are configured for sustained API errors, elevated latency, failed health checks, DB saturation, Redis failures and LiveKit service issues.
- [ ] A load test proves the safe instance range before autoscaling is enabled.
- [ ] A multi-instance realtime test passes before any Socket.IO gateway is relied on across instances.

## Operational note

The readiness endpoint is a health probe, not a full monitoring dashboard. It does not by itself measure user growth, active users, video throughput, LiveKit room capacity, database saturation, or application error rates.
