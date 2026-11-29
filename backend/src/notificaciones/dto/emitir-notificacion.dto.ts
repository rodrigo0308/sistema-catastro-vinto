import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Datos para emitir una notificación municipal previa a la exhumación. */
export class EmitirNotificacionDto {
  @IsUUID('4', { message: 'El nicho indicado no es válido' })
  nichoId!: string;

  @Type(() => Number)
  @IsInt({ message: 'El número de notificación debe ser 1 o 2' })
  @IsIn([1, 2], { message: 'El número de notificación debe ser 1 o 2' })
  numeroNotificacion!: number;

  /** Plazo para regularizar en Recaudaciones; por defecto 15 días. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  diasPlazo?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;

  /** Permite emitir la 2da notificación sin la 1ra, con justificación. */
  @IsOptional()
  @IsBoolean()
  permitir_excepcion?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  justificacion_excepcion?: string;
}
