import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';

/** Orígenes del frontend permitidos, configurables con CORS_ORIGINS. */
function origenesPermitidos(): string[] {
  const configurados = process.env.CORS_ORIGINS ?? 'http://localhost:4200';

  return configurados
    .split(',')
    .map((origen) => origen.trim())
    .filter((origen) => origen.length > 0);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Cabeceras HTTP de seguridad (XSS, sniffing, clickjacking, etc.).
  // Se desactiva la política CSP por defecto porque el backend solo sirve JSON/PDF.
  app.use(helmet({ contentSecurityPolicy: false }));

  // CORS restringido exclusivamente a los orígenes declarados en el entorno.
  app.enableCors({
    origin: origenesPermitidos(),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 86400,
  });

  // Validación global de DTOs: descarta campos no declarados, rechaza
  // propiedades desconocidas y transforma tipos.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.listen(Number(process.env.PORT ?? 3000));
  Logger.log(
    `API escuchando en el puerto ${process.env.PORT ?? 3000} — CORS: ${origenesPermitidos().join(', ')}`,
    'Bootstrap',
  );
}
bootstrap();
