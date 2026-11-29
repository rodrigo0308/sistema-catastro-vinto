import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Nicho } from '../catastro/Entities/nicho.entity';
import { PredioNicho } from '../catastro/Entities/predio_nicho.entity';
import { TributarioModule } from '../tributario/tributario.module';
import { Usuario } from '../usuarios/entities/usuario.entity';
import { Notificacion } from './entities/notificacion.entity';
import { NotificacionesController } from './notificaciones.controller';
import { NotificacionesService } from './notificaciones.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notificacion, Nicho, PredioNicho, Usuario]),
    TributarioModule,
  ],
  controllers: [NotificacionesController],
  providers: [NotificacionesService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
