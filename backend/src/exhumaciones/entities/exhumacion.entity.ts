import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Nicho } from '../../catastro/Entities/nicho.entity';
import { PredioNicho } from '../../catastro/Entities/predio_nicho.entity';
import { Usuario } from '../../usuarios/entities/usuario.entity';

export type EstadoExhumacion = 'PENDIENTE' | 'EJECUTADA';

/**
 * Trámite de exhumación de un difunto.
 *
 * Guarda un snapshot completo (difunto, bloque, fila, columna y condiciones del
 * contrato) porque al liberar el nicho se limpian sus datos: la exhumación es
 * el registro histórico que conserva la trazabilidad.
 */
@Entity('exhumaciones')
export class Exhumacion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // Vínculos vivos con el nicho, el predio y los funcionarios responsables.
  // Se anulan (SET NULL) si el registro original desaparece, sin perder el
  // snapshot histórico del trámite.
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

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuario_id!: string | null;

  /** Funcionario que registró la orden de exhumación. */
  @ManyToOne(() => Usuario, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'usuario_id' })
  usuario!: Usuario | null;

  @Column({ name: 'usuario_ejecucion_id', type: 'uuid', nullable: true })
  usuario_ejecucion_id!: string | null;

  /** Panteonero o administrador que confirmó la exhumación en campo. */
  @ManyToOne(() => Usuario, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'usuario_ejecucion_id' })
  usuario_ejecucion!: Usuario | null;

  // Snapshot del difunto y de la ubicación de origen.
  @Column({ name: 'difunto_nombre', type: 'varchar', length: 255 })
  difunto_nombre!: string;

  @Column({
    name: 'difunto_cedula',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  difunto_cedula!: string | null;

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

  // Snapshot del contrato que se finaliza con la exhumación.
  @Column({
    name: 'contrato_estado',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  contrato_estado!: string | null;

  @Column({
    name: 'monto_contrato_bs',
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: {
      to: (valor: number | null) => valor,
      from: (valor: string | null) =>
        valor === null || valor === undefined ? null : Number(valor),
    },
  })
  monto_contrato_bs!: number | null;

  // Trámite y ejecución.
  @Column({ name: 'fecha_solicitud', type: 'date' })
  fecha_solicitud!: string;

  @Column({ name: 'fecha_ejecucion', type: 'date', nullable: true })
  fecha_ejecucion!: string | null;

  @Column({ type: 'text' })
  motivo!: string;

  @Column({
    name: 'numero_acta',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  numero_acta!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'PENDIENTE' })
  estado!: EstadoExhumacion;

  @Column({
    name: 'observaciones_ejecucion',
    type: 'text',
    nullable: true,
  })
  observaciones_ejecucion!: string | null;

  /** Códigos de las notificaciones previas (1ra y 2da), como constancia. */
  @Column({ name: 'notificaciones_codigos', type: 'text', nullable: true })
  notificaciones_codigos!: string | null;

  /** Justificación registrada si se exhuma sin las dos notificaciones. */
  @Column({
    name: 'justificacion_notificaciones',
    type: 'text',
    nullable: true,
  })
  justificacion_notificaciones!: string | null;

  @CreateDateColumn({ name: 'creado_en' })
  creado_en!: Date;
}
