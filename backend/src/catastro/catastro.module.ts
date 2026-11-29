import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatastroService } from './catastro.service';
import { CatastroController } from './catastro.controller';
import { PublicoController } from './publico.controller';
import { PredioNicho } from './Entities/predio_nicho.entity';
import { Nicho } from './Entities/nicho.entity';
import { ExhumacionesModule } from '../exhumaciones/exhumaciones.module';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PredioNicho, Nicho]),
    ExhumacionesModule,
    NotificacionesModule,
  ],
  controllers: [CatastroController, PublicoController],
  providers: [CatastroService],
})
export class CatastroModule {}
