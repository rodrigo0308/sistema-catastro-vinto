import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CatastroModule } from './catastro/catastro.module';
import { TributarioModule } from './tributario/tributario.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { ExhumacionesModule } from './exhumaciones/exhumaciones.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';

@Module({
  imports: [
    // Configuración de conexión a PostgreSQL/PostGIS
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: 'localhost',
      port: 5433, // El puerto que mapeamos en Docker
      username: 'postgres',
      password: 'supersecretpassword', // La contraseña del docker-compose
      database: 'catastro_vinto',
      autoLoadEntities: true,
      synchronize: true, // Útil para desarrollo (crea las tablas automáticamente)
    }),
    AuthModule,
    UsuariosModule,
    CatastroModule,
    ExhumacionesModule,
    NotificacionesModule,
    TributarioModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}