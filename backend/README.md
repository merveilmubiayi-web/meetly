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
- `GET /api/v1/health/ready` — current dependency readiness. The readiness endpoint checks PostgreSQL and returns HTTP 503 when it is unavailable. Redis remains explicitly not configured until its client and check are implemented.

## PostgreSQL schema

The initial Prisma schema defines the identity foundation (`User` and `UserSession`). It is not a production-ready auth implementation yet. Generate and validate it with `npm run db:generate` and `npm run db:validate`. Apply migrations only after a real development database is provisioned and the migration has been reviewed. Never use production credentials in local development or CI.

## Current scope
This is the Sprint 1 backend foundation only. It includes secure HTTP defaults, request DTO validation defaults, explicit CORS origins and configuration validation. It does not yet implement authentication, persistence, Redis, messaging, media, calls, LiveKit, push delivery or production deployment.

## Security notes
- Never commit `.env` or provider credentials.
- Keep CORS origins explicit; do not use wildcard origins with credentials.
- Readiness must not be marked healthy until all required dependencies are checked.
- Add authentication and authorization guards before exposing private business routes.
