import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

@Entity('predio_nicho')
export class PredioNicho {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ unique: true, length: 50 })
    codigo_lote!: string;

  // Semáforo de estados: Libre, Ocupado, Mora
    @Column({ default: 'Libre' })
    estado!: string; 

  // Configuración de la Geometría Espacial (PostGIS)
    @Index({ spatial: true }) // Esto genera el índice GIST automáticamente
    @Column({
    type: 'geometry',
    spatialFeatureType: 'Polygon',
    srid: 4326, // Estándar de coordenadas
    })
    poligono!: string; 

  // Catálogo del predio: bloque perpetuo municipal o mausoleo familiar.
    @Column({ name: 'tipo_espacio', default: 'Bloque', length: 20 })
    tipo_espacio!: 'Bloque' | 'Mausoleo';

  // Familia titular o sector interno (planta/cara del bloque).
    @Column({ name: 'familia_titular', type: 'varchar', length: 255, nullable: true })
    familia_titular!: string | null;

  // Agrupación lógica del Bloque 5: grupo "Bloque 5", planta (PB/PA) y sección.
    @Column({ type: 'varchar', length: 50, nullable: true })
    grupo!: string | null;

    @Column({ type: 'varchar', length: 8, nullable: true })
    nivel!: 'PB' | 'PA' | null;

    @Column({ type: 'varchar', length: 60, nullable: true })
    seccion!: string | null;

    @CreateDateColumn()
    fecha_registro!: Date;
}