import {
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
import { UsuariosService } from './usuarios.service';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { CambiarEstadoUsuarioDto } from './dto/cambiar-estado-usuario.dto';
import { ResetearPasswordDto } from './dto/resetear-password.dto';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

interface SolicitudAutenticada {
  user?: { id: string; nombreUsuario: string; rol: string };
}

/**
 * Gestión de cuentas y usuarios: SOLO el rol ADMINISTRADOR puede listar,
 * crear, editar, resetear contraseñas y suspender cuentas.
 * Las cuentas no se eliminan físicamente: se activan o desactivan.
 */
@Controller('usuarios')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('ADMINISTRADOR')
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Post()
  create(@Body() createUsuarioDto: CreateUsuarioDto) {
    return this.usuariosService.create(createUsuarioDto);
  }

  @Get()
  findAll(@Query('busqueda') busqueda?: string) {
    return this.usuariosService.findAll(busqueda);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.usuariosService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() updateUsuarioDto: UpdateUsuarioDto,
  ) {
    return this.usuariosService.update(id, updateUsuarioDto);
  }

  @Patch(':id/estado')
  cambiarEstado(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: CambiarEstadoUsuarioDto,
    @Req() solicitud: SolicitudAutenticada,
  ) {
    return this.usuariosService.cambiarEstado(
      id,
      datos.estaActivo,
      solicitud.user?.id ?? '',
    );
  }

  @Patch(':id/password')
  resetearContrasena(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() datos: ResetearPasswordDto,
  ) {
    return this.usuariosService.resetearContrasena(id, datos.contrasena);
  }
}
