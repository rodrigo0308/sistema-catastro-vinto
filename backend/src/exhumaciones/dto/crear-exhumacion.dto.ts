import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Orden de exhumación emitida desde el detalle de un nicho ocupado. */
export class CrearExhumacionDto {
  @IsString({ message: 'El motivo debe ser texto' })
  @MinLength(5, { message: 'Indique el motivo de la exhumación (mínimo 5 caracteres)' })
  @MaxLength(1000)
  motivo!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  numero_acta?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de solicitud debe tener formato YYYY-MM-DD.',
  })
  fecha_solicitud?: string;

  /**
   * Justificación obligatoria cuando el nicho en mora no cuenta con la 1ra y
   * la 2da notificación emitidas antes de la exhumación.
   */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  justificacion_sin_notificaciones?: string;
}
