import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Confirmación de la exhumación física realizada en el cementerio. */
export class EjecutarExhumacionDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de ejecución debe tener formato YYYY-MM-DD.',
  })
  fecha_ejecucion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  numero_acta?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  observaciones?: string;
}
