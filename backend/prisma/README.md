# Database migrations

Prisma is the sole authority for the Meetly PostgreSQL schema and migration history.

- Edit `schema.prisma` and create a reviewed SQL migration for each schema change.
- Local development: `npm run db:migrate:dev -- --name <migration_name>` against a disposable development database only.
- CI runs `npm run db:migrate:deploy` against an ephemeral PostgreSQL 16 database and verifies the resulting migration state.
- Production migrations are separate, manual and protected by an explicit confirmation. They use `DATABASE_URL_UNPOOLED` (direct Neon connection); `DATABASE_URL` remains the pooled runtime connection.
- The eight existing migrations are already marked finished on the Neon production branch. This integration PR does not execute or modify any Neon migration.
- Never run `migrate reset` against shared or production data. Do not edit or delete migration history to make a deployment pass.
