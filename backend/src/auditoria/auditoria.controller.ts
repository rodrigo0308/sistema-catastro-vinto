import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuditoriaService } from './auditoria.service';
import { ConsultarAuditoriaDto } from './dto/consultar-auditoria.dto';

/**
 * Consulta de la bitácora de auditoría: exclusiva del ADMINISTRADOR,
 * para fiscalización municipal de las operaciones críticas.
 */
@Controller('auditoria')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('ADMINISTRADOR')
export class AuditoriaController {
  constructor(private readonly auditoriaService: AuditoriaService) {}

  @Get()
  listar(@Query() filtros: ConsultarAuditoriaDto) {
    return this.auditoriaService.listar(filtros);
  }
}
