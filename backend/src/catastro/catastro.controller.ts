import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CatastroService } from './catastro.service';
import { RegistrarDifuntoDto } from './dto/registrar-difunto.dto';
import { ActualizarNichoDto } from './dto/actualizar-nicho.dto';
import { CrearCamposantoDto } from './dto/crear-camposanto.dto';
import { CrearBloqueDto } from './dto/crear-bloque.dto';
import { ConfirmarPagoDto } from './dto/confirmar-pago.dto';
import { CrearPredioDto } from './dto/crear-predio.dto';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CrearExhumacionDto } from '../exhumaciones/dto/crear-exhumacion.dto';
import { ExhumacionesService } from '../exhumaciones/exhumaciones.service';

interface SolicitudAutenticada {
  user?: { id: string; nombreUsuario: string; rol: string };
}

/**
 * Geovisor de catastro. Todos los endpoints requieren JWT válido.
 */
@Controller('catastro')
@UseGuards(AuthGuard('jwt'))
export class CatastroController {
  constructor(
    private readonly catastroService: CatastroService,
    private readonly exhumacionesService: ExhumacionesService,
  ) {}

  // Criterios de Aceptación 1 y 2: Endpoint protegido que retorna el GeoJSON
  @Get('mapa')
  obtenerMapa() {
    return this.catastroService.obtenerMapaGeoJson();
  }

  // Bloques/mausoleos para el selector del registro de difuntos
  @Get('bloques')
  obtenerBloques() {
    return this.catastroService.obtenerBloques();
  }

  // Registro formal de un difunto en una celda libre (o nueva) del bloque
  @Post('nichos/registrar')
  registrarDifunto(@Body() datos: RegistrarDifuntoDto) {
    return this.catastroService.registrarDifunto(datos);
  }

  // Nichos (filas/columnas) de un bloque para la cuadrícula tipo Excel
  @Get('bloque/:id/nichos')
  obtenerNichosDeBloque(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.catastroService.obtenerNichosDeBloque(id);
  }

  // Confirmación de pago en caja: el contrato emitido pasa a Ocupado
  @Patch('nichos/:id/confirmar-pago')
  confirmarPago(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: ConfirmarPagoDto,
  ) {
    return this.catastroService.confirmarPago(id, datos);
  }

  // Edición administrativa de nichos, mausoleos, perpetuos y camposantos
  @Patch('nichos/:id')
  actualizarNicho(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: ActualizarNichoDto,
  ) {
    return this.catastroService.actualizarNicho(id, datos);
  }

  /**
   * Orden de exhumación desde el geovisor: registra el trámite y libera el
   * nicho en la misma transacción.
   */
  @Post('nichos/:id/exhumar')
  exhumar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: CrearExhumacionDto,
    @Req() solicitud: SolicitudAutenticada,
  ) {
    return this.exhumacionesService.crearDesdeNicho(
      id,
      datos,
      solicitud.user?.id ?? '',
    );
  }

  // Alertas de vencimiento, mora y control de contratos
  @Get('alertas')
  obtenerAlertas() {
    return this.catastroService.obtenerAlertas();
  }

  // Gestión especializada de sepulturas en tierra
  @Get('camposantos')
  obtenerCamposantos() {
    return this.catastroService.obtenerCamposantos();
  }

  @Post('camposantos')
  crearCamposanto(@Body() datos: CrearCamposantoDto) {
    return this.catastroService.crearCamposanto(datos);
  }

  // Creación dinámica de bloques/mausoleos dibujados sobre el mapa
  @Post('bloques')
  @UseGuards(RolesGuard)
  @Roles('ADMINISTRADOR', 'CATASTRO')
  crearBloque(@Body() datos: CrearBloqueDto) {
    return this.catastroService.crearBloque(datos);
  }

  /**
   * Alta de mausoleos familiares o bloques perpetuos con polígono GeoJSON.
   * Solo Administrador y Catastro; genera la grilla completa de nichos.
   */
  @Post('predios')
  @UseGuards(RolesGuard)
  @Roles('ADMINISTRADOR', 'CATASTRO')
  crearPredio(@Body() datos: CrearPredioDto) {
    return this.catastroService.crearPredio(datos);
  }

  // Buscador de difuntos por apellido o nombre
  @Get('buscar')
  buscarPorApellido(@Query('apellido') apellido?: string) {
    if (!apellido || apellido.trim().length < 2) {
      throw new BadRequestException(
        'Debe indicar al menos 2 caracteres en el parámetro "apellido"',
      );
    }

    return this.catastroService.buscarPorApellido(apellido);
  }
}
