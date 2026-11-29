import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Bitácora de auditoría municipal.
 * Registra automáticamente las operaciones de escritura exitosas sobre los
 * módulos sensibles, sin almacenar contraseñas ni tokens.
 */
@Entity('audit_logs')
@Index(['fechaHora'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId: string | null;

  @Column({ name: 'nombre_usuario', type: 'varchar', length: 120, nullable: true })
  nombreUsuario: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  rol: string | null;

  @Column({ type: 'varchar', length: 10 })
  metodo: string;

  @Column({ type: 'varchar', length: 255 })
  ruta: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  entidad: string | null;

  @Column({ name: 'registro_id', type: 'varchar', length: 120, nullable: true })
  registroId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  detalle: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  ip: string | null;

  @CreateDateColumn({ name: 'fecha_hora', type: 'timestamptz' })
  fechaHora: Date;
}
