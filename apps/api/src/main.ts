import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadConfig } from './config/env';

async function bootstrap() {
  const config = loadConfig(); // fail fast on bad configuration
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app, config);
  app.enableShutdownHooks();
  await app.listen(config.PORT);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
