import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Anti fuerza bruta: máximo 5 intentos de login por minuto por IP.
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  iniciarSesion(@Body() datosLogin: LoginDto) {
    return this.authService.login(datosLogin.nombreUsuario, datosLogin.contrasena);
  }
}
