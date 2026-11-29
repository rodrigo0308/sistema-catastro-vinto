import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Filtros de consulta de la bitácora de auditoría. */
export class ConsultarAuditoriaDto {
  @IsOptional()
  @IsString()
  fechaDesde?: string;

  @IsOptional()
  @IsString()
  fechaHasta?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  usuario?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  modulo?: string;

  @IsOptional()
  @IsIn(['POST', 'PATCH', 'PUT', 'DELETE'])
  metodo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  limite?: string;
}
