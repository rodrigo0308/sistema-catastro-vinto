import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Nicho } from '../catastro/Entities/nicho.entity';
import { PredioNicho } from '../catastro/Entities/predio_nicho.entity';
import { Usuario } from '../usuarios/entities/usuario.entity';
import { Notificacion } from '../notificaciones/entities/notificacion.entity';
import { Exhumacion } from './entities/exhumacion.entity';
import { ExhumacionesController } from './exhumaciones.controller';
import { ExhumacionesService } from './exhumaciones.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Exhumacion,
      Nicho,
      PredioNicho,
      Usuario,
      Notificacion,
    ]),
  ],
  controllers: [ExhumacionesController],
  providers: [ExhumacionesService],
  exports: [ExhumacionesService],
})
export class ExhumacionesModule {}
