import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Nicho } from '../../catastro/Entities/nicho.entity';
import { PredioNicho } from '../../catastro/Entities/predio_nicho.entity';
import { Usuario } from '../../usuarios/entities/usuario.entity';

export type EstadoNotificacion = 'EMITIDA' | 'REGULARIZADA' | 'VENCIDA';

/**
 * Notificación municipal (primera o segunda) previa a la exhumación de un
 * difunto por falta de pago o vencimiento del contrato.
 *
 * Guarda un snapshot del difunto, el titular y la ubicación porque el nicho
 * puede quedar libre después de la exhumación y el documento oficial debe
 * seguir siendo consultable y descargable.
 */
@Entity('notificaciones')
@Index('uq_notificacion_codigo', ['codigo_documento'], { unique: true })
@Index('idx_notificacion_nicho', ['nicho_id'])
export class Notificacion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'nicho_id', type: 'uuid', nullable: true })
  nicho_id!: string | null;

  @ManyToOne(() => Nicho, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'nicho_id' })
  nicho!: Nicho | null;

  @Column({ name: 'predio_id', type: 'uuid', nullable: true })
  predio_id!: string | null;

  @ManyToOne(() => PredioNicho, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'predio_id' })
  predio!: PredioNicho | null;

  /**
   * Referencia al contrato de uso del espacio. El sistema actual representa
   * el contrato con el propio nicho; la columna queda reservada para cuando
   * se incorpore una tabla de contratos independiente.
   */
  @Column({ name: 'contrato_id', type: 'uuid', nullable: true })
  contrato_id!: string | null;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuario_id!: string | null;

  /** Funcionario de Recaudaciones que emitió la notificación. */
  @ManyToOne(() => Usuario, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'usuario_id' })
  usuario!: Usuario | null;

  /** 1 = Primera Notificación; 2 = Segunda Notificación conminatoria. */
  @Column({ name: 'numero_notificacion', type: 'int' })
  numero_notificacion!: number;

  /** Correlativo único, por ejemplo NOT-1-0001-2026. */
  @Column({ name: 'codigo_documento', type: 'varchar', length: 40 })
  codigo_documento!: string;

  @Column({
    name: 'fecha_emision',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  fecha_emision!: Date;

  @Column({ name: 'fecha_limite_regularizacion', type: 'date' })
  fecha_limite_regularizacion!: string;

  @Column({
    name: 'monto_adeudado_bs',
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: {
      to: (valor: number | null) => valor,
      from: (valor: string | null) =>
        valor === null || valor === undefined ? null : Number(valor),
    },
  })
  monto_adeudado_bs!: number;

  @Column({
    name: 'monto_adeudado_ufv',
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: {
      to: (valor: number | null) => valor,
      from: (valor: string | null) =>
        valor === null || valor === undefined ? null : Number(valor),
    },
  })
  monto_adeudado_ufv!: number;

  @Column({ type: 'varchar', length: 20, default: 'EMITIDA' })
  estado!: EstadoNotificacion;

  @Column({ type: 'text', nullable: true })
  observaciones!: string | null;

  // Snapshot del registro funerario al momento de la emisión.
  @Column({ name: 'difunto_nombre', type: 'varchar', length: 255 })
  difunto_nombre!: string;

  @Column({
    name: 'difunto_cedula',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  difunto_cedula!: string | null;

  @Column({ name: 'titular', type: 'varchar', length: 255, nullable: true })
  titular!: string | null;

  @Column({
    name: 'telefono_titular',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  telefono_titular!: string | null;

  @Column({ name: 'bloque_codigo', type: 'varchar', length: 60 })
  bloque_codigo!: string;

  @Column({ type: 'int' })
  fila!: number;

  @Column({ type: 'int' })
  columna!: number;

  @Column({
    name: 'tipo_espacio',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  tipo_espacio!: string | null;

  /** Segunda notificación emitida sin la primera, con justificación escrita. */
  @Column({ name: 'excepcion_justificada', type: 'boolean', default: false })
  excepcion_justificada!: boolean;

  @CreateDateColumn({ name: 'creado_en' })
  creado_en!: Date;
}
