import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { EjecutarExhumacionDto } from './dto/ejecutar-exhumacion.dto';
import { ExhumacionesService } from './exhumaciones.service';

interface SolicitudAutenticada {
  user?: { id: string; nombreUsuario: string; rol: string };
}

/** Bandeja de exhumaciones: cualquier funcionario autenticado puede consultar. */
@Controller('exhumaciones')
@UseGuards(AuthGuard('jwt'))
export class ExhumacionesController {
  constructor(private readonly exhumacionesService: ExhumacionesService) {}

  @Get()
  listar(
    @Query('estado') estado?: string,
    @Query('busqueda') busqueda?: string,
  ) {
    return this.exhumacionesService.listar(estado, busqueda);
  }

  /** Confirmación física en campo: Panteonero o Administrador. */
  @Patch(':id/ejecutar')
  @UseGuards(RolesGuard)
  @Roles('ADMINISTRADOR', 'PANTEONERO')
  ejecutar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: EjecutarExhumacionDto,
    @Req() solicitud: SolicitudAutenticada,
  ) {
    return this.exhumacionesService.ejecutar(
      id,
      datos,
      solicitud.user?.id ?? '',
    );
  }
}
