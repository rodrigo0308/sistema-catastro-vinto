import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { EmitirNotificacionDto } from './dto/emitir-notificacion.dto';
import { NotificacionesService } from './notificaciones.service';

interface SolicitudAutenticada {
  user?: { id: string; nombreUsuario: string; rol: string };
}

/**
 * Control de notificaciones previas a la exhumación. Emitir y marcar solo
 * corresponde a Administrador y Recaudador; la consulta y el PDF quedan
 * disponibles para cualquier funcionario autenticado.
 */
@Controller('notificaciones')
@UseGuards(AuthGuard('jwt'))
export class NotificacionesController {
  constructor(
    private readonly notificacionesService: NotificacionesService,
  ) {}

  @Post('emitir')
  @UseGuards(RolesGuard)
  @Roles('ADMINISTRADOR', 'RECAUDADOR')
  emitir(
    @Body() datos: EmitirNotificacionDto,
    @Req() solicitud: SolicitudAutenticada,
  ) {
    return this.notificacionesService.emitir(
      datos,
      solicitud.user?.id ?? '',
    );
  }

  @Get()
  listar(
    @Query('estado') estado?: string,
    @Query('numero') numero?: string,
    @Query('busqueda') busqueda?: string,
    @Query('nichoId') nichoId?: string,
  ) {
    return this.notificacionesService.listar({
      estado,
      numero,
      busqueda,
      nichoId,
    });
  }

  @Get(':id/pdf')
  async descargarPdf(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() respuesta: Response,
  ) {
    const { buffer, filename } =
      await this.notificacionesService.generarPdf(id);

    respuesta.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(buffer.length),
    });
    respuesta.send(buffer);
  }
}
