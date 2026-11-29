import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('usuarios')
export class Usuario {
@PrimaryGeneratedColumn('uuid')
    id!: string;

@Column({ unique: true })
    nombreUsuario!: string;

  /** Nombre y apellidos del funcionario (dato de contacto, opcional). */
  @Column({
    name: 'nombre_completo',
    type: 'varchar',
    length: 150,
    nullable: true,
  })
  nombreCompleto!: string | null;

@Column()
  contrasena!: string; // Aquí guardaremos la contraseña encriptada

// ADMINISTRADOR, RECAUDADOR, CATASTRO o PANTEONERO (los registros antiguos
  // conservan el alias 'ADMIN', que se normaliza al iniciar sesión).
  @Column({ default: 'RECAUDADOR' })
  rol!: string;

// Una cuenta inactiva no puede iniciar sesión, pero se conserva su historial.
  @Column({ default: true })
    estaActivo!: boolean;

@CreateDateColumn()
    fechaCreacion!: Date;
}