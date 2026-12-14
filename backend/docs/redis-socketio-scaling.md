# Socket.IO Redis adapter rollout plan

## Current state

- Meetly runs two Socket.IO namespaces: `/messaging` and `/calls`.
- Both gateways authenticate the access JWT and verify the active PostgreSQL session before joining the per-user room.
- Messaging authorizes conversation membership before joining a conversation room and checks direct-conversation blocks.
- The API currently runs as one Render instance. Its default Socket.IO adapter is therefore sufficient today.
- Redis is already available to the API, but it is currently configured for cache and distributed HTTP throttling.

## Render ingress and client IP

The API runs behind Render's Cloudflare and load-balancer ingress. Rate-limit tracking must use the ingress-provided `CF-Connecting-IP` value, not the caller-controlled leftmost value in `X-Forwarded-For`. The API validates the header as an IP address and groups IPv6 addresses by /64. If the trusted header is missing or invalid, it falls back to the socket/request address; this is safe but may group traffic behind the proxy into one bucket. See Render's guidance on real client IP handling and Express's proxy trust warnings.

## Mobile-client transport audit

The current React Native app does not declare `socket.io-client` in its root dependencies. The inspected messaging and incoming-call flows use Supabase Realtime channels (`supabase.channel(...)`) and PostgreSQL change subscriptions; calls media uses LiveKit. Therefore, the backend Socket.IO gateways are not currently the app's primary realtime transport. Adding a Redis adapter to those gateways alone would not distribute the mobile app's existing Supabase Realtime traffic.

Before implementing an adapter rollout, decide whether Meetly will:
- keep Supabase Realtime as the client messaging/presence transport (in which case this Socket.IO Redis adapter is unnecessary for those client events), or
- deliberately migrate selected client events to the existing NestJS Socket.IO gateways, including client authentication, reconnect handling, event contracts, and feature-by-feature acceptance tests.

Do not migrate clients or duplicate realtime delivery in this infrastructure PR.

## Target architecture when API instances are increased

Use the official `@socket.io/redis-adapter` with the existing `ioredis` dependency:

1. Create two dedicated Redis connections from the API's Redis URL: one publisher and one subscriber (`duplicate()`).
2. Connect both before accepting traffic.
3. Attach `createAdapter(pubClient, subClient)` to the Socket.IO server through a NestJS `IoAdapter`.
4. Use a dedicated channel prefix such as `meetly:socket.io`; never reuse application cache keys for Pub/Sub.
5. Close both clients during application shutdown.
6. If the adapter is explicitly enabled for a multi-instance deployment and Redis cannot connect, fail startup rather than silently serving a partially distributed realtime system.

Do not enable this adapter on the current single-instance free deployment. It adds two Redis connections without providing a practical cross-instance benefit yet.

## Load-balancing requirement

The Redis adapter forwards broadcasts between Socket.IO servers; it does not share the underlying Engine.IO session. If HTTP long-polling remains enabled, the load balancer must provide sticky sessions. Before horizontal scaling, either verify sticky-session support end to end or deliberately configure WebSocket-only transport on both server and clients and test reconnect behavior.

## Compatibility and reliability

- Use the standard Redis adapter with current `ioredis`. The sharded adapter requires a newer `ioredis` baseline than the currently declared `^5.4.2`; do not upgrade dependencies just to use sharded Pub/Sub without a separate compatibility review.
- Redis Pub/Sub is transient and is not a durable message queue. PostgreSQL remains authoritative for messages, calls, membership, and sessions.
- The adapter does not provide Socket.IO connection-state recovery. Clients must recover state from the existing API after reconnecting.
- Redis adapter traffic is trusted infrastructure traffic and is not signed or encrypted by the adapter. Keep Redis private, protect credentials, and do not publish secrets or unnecessary personal data in socket payloads.

## Socket event abuse controls

The NestJS HTTP `ThrottlerGuard` does not automatically limit individual Socket.IO events. If mobile clients are ever migrated to these gateways, add a separate Redis-backed per-user/per-event budget for high-frequency events (typing, join attempts, call signaling), plus payload-size validation and connection limits. Keep message-send authorization and membership checks in the existing services; never rely on room membership alone as an authorization boundary.

## Required tests before enabling

1. Start two independent Socket.IO server instances connected to the same Redis and verify a message emitted on node A reaches a room member on node B exactly once.
2. Verify `user:<id>` and `conversation:<id>` room isolation across nodes.
3. Verify unauthenticated, expired, revoked, or mismatched JWT sessions cannot join rooms on either node.
4. Verify a blocked direct-conversation participant cannot join after a block is created.
5. Verify Redis disconnect behavior, reconnection, shutdown cleanup, and the selected startup-failure policy.
6. Test real load-balancer behavior with the selected transport before increasing Render instances.

## Rollout gate

Keep the current in-memory Socket.IO adapter until Meetly is deployed with more than one API instance and the tests above pass. The Redis adapter is a broadcast transport only; it must not replace PostgreSQL persistence or the existing gateway authorization checks.
