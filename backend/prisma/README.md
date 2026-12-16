# Database migrations

- Edit `schema.prisma` and create a reviewed SQL migration for each schema change.
- Local development: `npm run db:migrate:dev -- --name <migration_name>` (requires a disposable development PostgreSQL database).
- CI/staging/production: `npm run db:migrate:deploy` only after a database has been explicitly provisioned and its backup/rollback plan reviewed.
- Never run `migrate reset` against shared or production data.

## Current Neon rollout

- The eight committed migrations in `migrations/` have been applied to the dedicated Neon project branch `production` (`br-quiet-resonance-bh21u7zo`), database `neondb`.
- The Neon branch was initially empty; the migrations created the schema and migration history. No Supabase data was copied.
- The eight recorded checksums were verified against the exact SQL files in the repository.
- The Meetly API has **not** been switched to Neon. Keep the existing Render `DATABASE_URL` and legacy mobile Supabase integrations unchanged until data migration, row-count/constraint validation, Prisma migration status, and API readiness checks are completed.
- Use the protected `meetly-neon-migrate.yml` workflow for future pending migrations, with `MEETLY_NEON_DIRECT_URL` configured in the `meetly-production` GitHub environment and explicit manual confirmation.
