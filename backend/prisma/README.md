# Database migrations

- Edit `schema.prisma` and create a reviewed SQL migration for each schema change.
- Local development: `npm run db:migrate:dev -- --name <migration_name>` (requires a disposable development PostgreSQL database).
- CI/staging/production: `npm run db:migrate:deploy` only after a database has been explicitly provisioned and its backup/rollback plan reviewed.
- Never run `migrate reset` against shared or production data.
- The initial identity migration is committed but has not been applied to any database.
