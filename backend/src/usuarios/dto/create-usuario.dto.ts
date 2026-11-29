import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  ROLES,
  ROLES_ADMIN_LEGADO,
  ROLES_LISTA,
} from '../../common/roles';
import type { Rol } from '../../common/roles';

export class CreateUsuarioDto {
  @IsString({ message: 'El nombre de usuario debe ser texto' })
  @MinLength(3, { message: 'El nombre de usuario debe tener al menos 3 caracteres' })
  @MaxLength(50, { message: 'El nombre de usuario no debe superar 50 caracteres' })
  nombreUsuario!: string;

  @IsOptional()
  @IsString({ message: 'El nombre completo debe ser texto' })
  @MaxLength(150, { message: 'El nombre completo no debe superar 150 caracteres' })
  nombreCompleto?: string;

  @IsString({ message: 'La contraseña debe ser texto' })
  @MinLength(6, { message: 'La contraseña debe tener al menos 6 caracteres' })
  contrasena!: string;

  @IsIn([...ROLES_LISTA, ...ROLES_ADMIN_LEGADO], {
    message: `El rol debe ser uno de: ${ROLES.join(', ')}`,
  })
  rol!: Rol;

  @IsOptional()
  @IsBoolean({ message: 'estaActivo debe ser verdadero o falso' })
  estaActivo?: boolean;
}
