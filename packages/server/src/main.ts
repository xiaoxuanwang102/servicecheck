import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { CONFIG_DEFAULTS } from './config/env.validation';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Public deployment terminates HTTPS at one trusted reverse proxy. This makes request.ip use the
  // real client address for abuse controls without trusting an arbitrary forwarded chain.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

  // A 50,000-character Chinese knowledge snapshot can exceed Express' default
  // 100 KB JSON limit after UTF-8 encoding. Keep this bounded and separate from
  // the 2 MB multipart file limit enforced by the upload controller.
  app.useBodyParser('json', { limit: '256kb' });

  // Public ServiceCheck is same-origin behind one reverse proxy. Do not reflect arbitrary origins
  // in production; split-port local development keeps credentialed CORS for localhost.
  if (!(process.env.NODE_ENV === 'production' && process.env.SERVICECHECK_MODE === 'true')) {
    app.enableCors({ origin: true, credentials: true });
  }

  // Global prefix — matches chanl-platform for seamless cloud migration
  app.setGlobalPrefix('api/v1', {
    exclude: ['health', 'health/live', 'health/ready'],
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Swagger
  const config = new DocumentBuilder()
    .setTitle('chanl-eval API')
    .setDescription('AI agent testing and evaluation engine')
    .setVersion('0.1.0')
    .addApiKey({ type: 'apiKey', name: 'X-API-Key', in: 'header' }, 'api-key')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  // Graceful shutdown
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const port = configService.get<string>('PORT') ?? CONFIG_DEFAULTS.PORT;
  await app.listen(port);
  logger.log(`chanl-eval server running on port ${port}`);
  logger.log(`Swagger docs at http://localhost:${port}/api/docs`);
  if (configService.get<string>('CHANL_EVAL_REQUIRE_API_KEY') !== 'true') {
    logger.warn(
      'X-API-Key not required (set CHANL_EVAL_REQUIRE_API_KEY=true to enforce in shared or production environments)',
    );
  }
}

bootstrap();
