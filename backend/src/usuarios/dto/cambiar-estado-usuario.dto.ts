import { IsBoolean } from 'class-validator';

/** Activación o suspensión lógica de una cuenta (no se borra el registro). */
export class CambiarEstadoUsuarioDto {
  @IsBoolean({ message: 'estaActivo debe ser verdadero o falso' })
  estaActivo!: boolean;
}
