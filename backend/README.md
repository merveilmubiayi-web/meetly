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
- `GET /api/v1/health/ready` — current dependency readiness. Database and Redis are deliberately reported as not configured until their clients and checks are implemented.

## Current scope
This is the Sprint 1 backend foundation only. It includes secure HTTP defaults, request DTO validation defaults, explicit CORS origins and configuration validation. It does not yet implement authentication, persistence, Redis, messaging, media, calls, LiveKit, push delivery or production deployment.

## Security notes
- Never commit `.env` or provider credentials.
- Keep CORS origins explicit; do not use wildcard origins with credentials.
- Readiness must not be marked healthy until all required dependencies are checked.
- Add authentication and authorization guards before exposing private business routes.
