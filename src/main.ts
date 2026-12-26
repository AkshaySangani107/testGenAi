import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import * as express from 'express';
import type { Server } from 'http';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance() as express.Express;
  expressApp.set('trust proxy', 1);
  app.enableCors();
  app.useGlobalPipes(new ValidationPipe());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ limit: '10mb', extended: true }));

  const port = Number(process.env.PORT) || 3000;
  const server = (await app.listen(port)) as Server;

  // Increase timeouts to handle long-running LLM tasks and prevent ECONNRESET on keep-alive
  server.setTimeout(300000);
  server.keepAliveTimeout = 300000;
  server.headersTimeout = 301000;

  Logger.log(`TestGenAI backend running on port ${port}`, 'Bootstrap');
}

void bootstrap();
