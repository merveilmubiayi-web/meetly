# Meetly 2.0 — Supabase provisioning

## Project target

- Supabase project ref: `fddmnaorteqzcksmnrgb`
- Project URL: `https://fddmnaorteqzcksmnrgb.supabase.co`
- Region: `eu-west-2`
- PostgreSQL: `17`
- The project was verified active and initially empty on 2026-12-14.

Do not point the existing Expo client at this project yet. The legacy client still depends on the original Supabase project for Auth, profiles, Realtime and Edge Functions. The migration plan requires those integrations to remain available until their replacements are tested.

## Database migrations — Prisma is the source of truth

The new NestJS backend connects to Supabase PostgreSQL directly through Prisma. Its versioned migrations are in `backend/prisma/migrations`. Apply them with:

```sh
cd backend
npm run db:generate
npm run db:validate
npm run db:migrate:deploy
npx prisma migrate status
```

Do not paste the SQL files into the Supabase SQL editor or apply them individually through the Supabase migration API. Prisma must create and maintain its own `_prisma_migrations` history. Applying the DDL outside Prisma would leave that history out of sync and can make the next `prisma migrate deploy` attempt to create already-existing tables.

### Production migration workflow

The manual GitHub Actions workflow `.github/workflows/meetly-supabase-migrate.yml` runs the commands above only after an explicit production confirmation.

Before running it:

1. Merge the reviewed Meetly 2.0 PR stack in order so the workflow and every migration file are present on the default branch.
2. In GitHub, open **Settings → Environments**, create or select `meetly-production`.
3. Add an environment secret named `MEETLY_DATABASE_URL`. Use the PostgreSQL connection string from Supabase **Connect**. Do not put the password in chat or commit it to Git.
4. Prefer the direct PostgreSQL connection for migrations when the runner can reach it. If the network is IPv4-only, use the Supavisor **session** pooler (port 5432), not transaction mode (port 6543). URL-encode special characters in the database password and require SSL.
5. Run **Actions → Meetly 2.0 — apply Supabase PostgreSQL migrations → Run workflow**, select `yes` only after verifying the target project.

The workflow is manual; it is not part of normal deploys. It does not reset the database, drop tables, or seed production data.

## Authentication architecture — do not mix the two systems

### Meetly 2.0 backend

The current NestJS backend implements its own authentication against PostgreSQL:
- email/password registration and login;
- bcrypt password hashing;
- short-lived access JWTs;
- opaque refresh tokens stored as SHA-256 hashes;
- session rotation and logout/revocation.

This is not Supabase Auth. The backend does not need a Supabase API key to connect to PostgreSQL; it needs the private PostgreSQL connection string and a strong server-only `JWT_SECRET`.

Before public release, the backend auth scope still needs explicit decisions and implementation for email verification, password recovery, Google OAuth and abuse/rate-limit policy. Do not claim these are configured just because the Supabase project is active.

### Existing Expo application

The current mobile app still uses the legacy Supabase Auth client and the old Supabase project. Keep its existing `src/lib/supabase.js` configuration unchanged until the mobile migration is implemented and tested. The new project URL and publishable key must not be substituted into the old app while its existing `profiles`, Realtime and Edge Function dependencies are still there.

## API keys

The new project already has an active `sb_publishable` key (the one supplied for this project). It is a public client key and may be used in a mobile/web client only when that client is actually migrated to this project and its data access is protected by the intended RLS policies.

A Supabase `sb_secret` key is not required by the current Prisma/NestJS database connection. Do not create or expose one just to make Prisma connect. If a future server-side Supabase Admin API or Edge Function needs it, create a dedicated secret key and store it only as a server-side environment secret. Never place it in Expo, a `NEXT_PUBLIC_` variable, Git, or a mobile bundle.

## Runtime secrets

For the NestJS backend, provision these in the backend hosting service's secret environment, not in Git:
- `DATABASE_URL`: private PostgreSQL connection string for this Supabase project;
- `JWT_SECRET`: unique random value of at least 32 characters;
- `REDIS_URL`: only when the Redis service is provisioned;
- LiveKit credentials: only when the LiveKit integration is enabled.

The current Render workspace does not yet contain a Meetly backend service. Do not create a paid service or deploy it as part of this database setup without explicit approval.
