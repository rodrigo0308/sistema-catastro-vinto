import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Polígono GeoJSON (SRID 4326) dibujado sobre el mapa satelital. */
export class PoligonoGeoJsonDto {
  @IsIn(['Polygon'])
  type!: 'Polygon';

  @IsArray()
  @ArrayMinSize(1)
  coordinates!: number[][][];
}

/**
 * Alta de un mausoleo familiar o bloque perpetuo. El servicio inserta el
 * predio y genera, en una sola transacción, su grilla de filas x columnas de
 * nichos en estado Libre.
 */
export class CrearPredioDto {
  @IsString()
  @IsNotEmpty({ message: 'Indique el código o nombre del predio' })
  @MaxLength(50)
  codigo_lote!: string;

  @IsIn(['Mausoleo', 'Perpetuo'], {
    message: 'El tipo debe ser Mausoleo o Perpetuo',
  })
  tipo!: 'Mausoleo' | 'Perpetuo';

  @IsOptional()
  @IsString()
  @MaxLength(255)
  familia_titular?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  filas!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  columnas!: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => PoligonoGeoJsonDto)
  poligono?: PoligonoGeoJsonDto;

  /** Compatibilidad con el dibujo anterior, que enviaba solo el anillo. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(3)
  coordenadas?: number[][];

  @IsOptional()
  @IsIn(['Libre', 'Ocupado', 'Mora'])
  estado?: 'Libre' | 'Ocupado' | 'Mora';
}
