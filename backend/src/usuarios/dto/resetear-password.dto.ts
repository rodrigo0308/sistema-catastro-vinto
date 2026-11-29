import { IsString, MaxLength, MinLength } from 'class-validator';

/** Nueva contraseña asignada por el administrador. */
export class ResetearPasswordDto {
  @IsString({ message: 'La contraseña debe ser texto' })
  @MinLength(6, { message: 'La contraseña debe tener al menos 6 caracteres' })
  @MaxLength(72, { message: 'La contraseña no debe superar 72 caracteres' })
  contrasena!: string;
}
