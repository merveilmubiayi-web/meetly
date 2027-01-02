import * as Sentry from '@sentry/nestjs';

const dsn = process.env.SENTRY_DSN;
if (dsn) Sentry.init({ dsn, environment: process.env.NODE_ENV || 'production', tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1, sendDefaultPii: false, beforeSend(event) { if (event.user) delete event.user; if (event.extra) delete event.extra; if (event.request) { delete event.request.data; delete event.request.cookies; delete event.request.headers; delete event.request.query_string; } return event; } });
