import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CatastroModule } from './catastro/catastro.module';
import { TributarioModule } from './tributario/tributario.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { ExhumacionesModule } from './exhumaciones/exhumaciones.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { AuditoriaModule } from './auditoria/auditoria.module';

@Module({
  imports: [
    // Lectura de .env (global: disponible en cualquier servicio vía ConfigService).
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),

    // Límite general: 100 peticiones por minuto por IP para toda la API.
    // Los endpoints sensibles (login) se endurecen con @Throttle().
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 100,
      },
    ]),

    // Conexión a PostgreSQL/PostGIS desde variables de entorno.
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.get<string>('DB_HOST') ?? 'localhost',
        port: Number(config.get<string>('DB_PORT') ?? 5433),
        username: config.get<string>('DB_USERNAME') ?? 'postgres',
        password: config.get<string>('DB_PASSWORD') ?? 'supersecretpassword',
        database: config.get<string>('DB_DATABASE') ?? 'catastro_vinto',
        autoLoadEntities: true,
        // Solo desarrollo: en producción el esquema se migra explícitamente.
        synchronize: (config.get<string>('DB_SYNCHRONIZE') ?? 'true') === 'true',
      }),
    }),

    AuthModule,
    UsuariosModule,
    CatastroModule,
    ExhumacionesModule,
    NotificacionesModule,
    TributarioModule,
    AuditoriaModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Guard global de rate limiting (HTTP 429 al superar el límite).
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
