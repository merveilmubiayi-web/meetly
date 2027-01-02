import './instrument';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { json, raw, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { verifiedSubject } from './auth/throttle';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });

  app.use(helmet());
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  // Les fichiers (jusqu'à 105 Mo) ne sont lus qu'après vérification du jeton :
  // sinon un anonyme peut saturer la mémoire du serveur.
  app.use('/api/v1/media/upload', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'PUT' && !verifiedSubject(req.headers.authorization, process.env.JWT_SECRET)) {
      res.status(401).json({ message: 'Authentication required' });
      return;
    }
    next();
  }, raw({ type: [
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/quicktime', 'video/webm', 'audio/mp4', 'audio/webm', 'application/pdf',
    'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ], limit: '105mb' }));

  // LiveKit signs the exact request bytes. Parse its webhook MIME as a Buffer
  // before the normal JSON parser can transform the payload.
  app.use(raw({ type: 'application/webhook+json', limit: '1mb' }));
  app.use(json({ limit: '1mb' }));

  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '0.0.0.0';
  await app.listen(port, host);
}

void bootstrap();
