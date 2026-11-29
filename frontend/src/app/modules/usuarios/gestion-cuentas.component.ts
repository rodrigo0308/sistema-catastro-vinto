import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../auth/auth.service';

const API_URL = 'http://localhost:3000';

type Rol = 'ADMINISTRADOR' | 'RECAUDADOR' | 'CATASTRO' | 'PANTEONERO';

interface Cuenta {
  id: string;
  nombreUsuario: string;
  nombreCompleto: string | null;
  rol: string;
  estaActivo: boolean;
  fechaCreacion: string;
}

interface FormularioCuenta {
  nombreUsuario: string;
  nombreCompleto: string;
  rol: Rol;
  contrasena: string;
  estaActivo: boolean;
}

/** Roles que el administrador puede asignar a un encargado. */
const ROLES: Array<{ valor: Rol; etiqueta: string; detalle: string }> = [
  {
    valor: 'ADMINISTRADOR',
    etiqueta: 'Administrador',
    detalle: 'Acceso total y gestión de cuentas',
  },
  {
    valor: 'RECAUDADOR',
    etiqueta: 'Recaudador',
    detalle: 'Cobros, contratos y caja',
  },
  {
    valor: 'CATASTRO',
    etiqueta: 'Catastro',
    detalle: 'Geovisor, bloques y registro de difuntos',
  },
  {
    valor: 'PANTEONERO',
    etiqueta: 'Panteonero',
    detalle: 'Campo y confirmación de exhumaciones',
  },
];

/**
 * Gestión de cuentas y usuarios del sistema.
 * El backend exige JWT con rol ADMINISTRADOR en todos estos endpoints.
 */
@Component({
  selector: 'app-gestion-cuentas',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gestion-cuentas.component.html',
  styleUrl: './gestion-cuentas.component.css',
})
export class GestionCuentasComponent implements OnInit {
  cuentas: Cuenta[] = [];
  cargando = false;
  error = '';
  mensajeExito = '';
  busqueda = '';

  readonly roles = ROLES;

  // Modal de alta / edición
  modalAbierto = false;
  editandoId: string | null = null;
  formulario: FormularioCuenta = this.formularioVacio();
  guardando = false;
  errorFormulario = '';

  // Modal de reseteo de contraseña
  modalPasswordAbierto = false;
  cuentaPassword: Cuenta | null = null;
  nuevaPassword = '';
  confirmarPassword = '';
  errorPassword = '';
  guardandoPassword = false;

  // Confirmación de suspensión / activación
  cuentaEstado: Cuenta | null = null;
  cambiandoEstado = false;

  constructor(
    private readonly http: HttpClient,
    private readonly authService: AuthService,
  ) {}

  ngOnInit(): void {
    this.cargar();
  }

  private formularioVacio(): FormularioCuenta {
    return {
      nombreUsuario: '',
      nombreCompleto: '',
      rol: 'RECAUDADOR',
      contrasena: '',
      estaActivo: true,
    };
  }

  cargar(): void {
    this.cargando = true;
    this.error = '';

    this.http.get<Cuenta[]>(`${API_URL}/usuarios`).subscribe({
      next: (cuentas) => {
        this.cuentas = cuentas ?? [];
        this.cargando = false;
      },
      error: (err) => {
        console.error('Error al cargar las cuentas:', err);
        this.error =
          err?.status === 403
            ? 'Solo el administrador puede gestionar las cuentas del sistema.'
            : 'No se pudieron cargar las cuentas. Verifique la conexión con el servidor.';
        this.cargando = false;
      },
    });
  }

  /** Buscador por nombre de usuario o nombre completo. */
  get cuentasFiltradas(): Cuenta[] {
    const termino = (this.busqueda ?? '').trim().toLowerCase();

    if (!termino) {
      return this.cuentas;
    }

    return this.cuentas.filter((cuenta) =>
      [cuenta.nombreUsuario, cuenta.nombreCompleto, cuenta.rol]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(termino),
    );
  }

  get totalActivas(): number {
    return this.cuentas.filter((cuenta) => cuenta.estaActivo).length;
  }

  get totalInactivas(): number {
    return this.cuentas.filter((cuenta) => !cuenta.estaActivo).length;
  }

  etiquetaRol(rol: string): string {
    return (
      this.roles.find((opcion) => opcion.valor === rol)?.etiqueta ?? rol
    );
  }

  detalleRol(rol: string): string {
    return this.roles.find((opcion) => opcion.valor === rol)?.detalle ?? '';
  }

  formatearFecha(fecha: string): string {
    if (!fecha) {
      return '—';
    }
    const valor = new Date(fecha);
    return Number.isNaN(valor.getTime())
      ? '—'
      : valor.toLocaleDateString('es-BO', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
  }

  esCuentaPropia(cuenta: Cuenta): boolean {
    return this.authService.usuario?.id === cuenta.id;
  }

  nuevaCuenta(): void {
    this.editandoId = null;
    this.formulario = this.formularioVacio();
    this.errorFormulario = '';
    this.modalAbierto = true;
  }

  editar(cuenta: Cuenta): void {
    this.editandoId = cuenta.id;
    this.formulario = {
      nombreUsuario: cuenta.nombreUsuario,
      nombreCompleto: cuenta.nombreCompleto ?? '',
      rol: (cuenta.rol === 'ADMIN' ? 'ADMINISTRADOR' : cuenta.rol) as Rol,
      contrasena: '',
      estaActivo: cuenta.estaActivo,
    };
    this.errorFormulario = '';
    this.modalAbierto = true;
  }

  cerrarModal(): void {
    this.modalAbierto = false;
    this.guardando = false;
    this.errorFormulario = '';
  }

  guardar(): void {
    const formulario = this.formulario;
    const nombreUsuario = formulario.nombreUsuario.trim();

    if (nombreUsuario.length < 3) {
      this.errorFormulario =
        'El nombre de usuario debe tener al menos 3 caracteres.';
      return;
    }

    if (!this.editandoId && formulario.contrasena.length < 6) {
      this.errorFormulario =
        'La contraseña inicial debe tener al menos 6 caracteres.';
      return;
    }

    if (formulario.contrasena && formulario.contrasena.length < 6) {
      this.errorFormulario =
        'La nueva contraseña debe tener al menos 6 caracteres.';
      return;
    }

    this.guardando = true;
    this.errorFormulario = '';

    const cuerpo: Record<string, unknown> = {
      nombreUsuario,
      nombreCompleto: formulario.nombreCompleto.trim(),
      rol: formulario.rol,
      estaActivo: formulario.estaActivo,
    };

    if (formulario.contrasena) {
      cuerpo['contrasena'] = formulario.contrasena;
    }

    const peticion = this.editandoId
      ? this.http.patch(`${API_URL}/usuarios/${this.editandoId}`, cuerpo)
      : this.http.post(`${API_URL}/usuarios`, cuerpo);

    peticion.subscribe({
      next: () => {
        this.guardando = false;
        this.modalAbierto = false;
        this.mensajeExito = this.editandoId
          ? 'Cuenta actualizada correctamente.'
          : 'Nueva cuenta creada correctamente.';
        this.editandoId = null;
        this.cargar();
      },
      error: (err) => {
        console.error('Error al guardar la cuenta:', err);
        this.guardando = false;
        this.errorFormulario =
          err?.error?.message ??
          'No se pudo guardar la cuenta. Verifique los datos ingresados.';
      },
    });
  }

  abrirResetPassword(cuenta: Cuenta): void {
    this.cuentaPassword = cuenta;
    this.nuevaPassword = '';
    this.confirmarPassword = '';
    this.errorPassword = '';
    this.modalPasswordAbierto = true;
  }

  cerrarResetPassword(): void {
    this.modalPasswordAbierto = false;
    this.cuentaPassword = null;
    this.nuevaPassword = '';
    this.confirmarPassword = '';
    this.errorPassword = '';
    this.guardandoPassword = false;
  }

  guardarPassword(): void {
    if (!this.cuentaPassword) {
      return;
    }

    if (this.nuevaPassword.length < 6) {
      this.errorPassword = 'La contraseña debe tener al menos 6 caracteres.';
      return;
    }

    if (this.nuevaPassword !== this.confirmarPassword) {
      this.errorPassword = 'Las contraseñas no coinciden.';
      return;
    }

    this.guardandoPassword = true;
    this.errorPassword = '';

    this.http
      .patch(`${API_URL}/usuarios/${this.cuentaPassword.id}/password`, {
        contrasena: this.nuevaPassword,
      })
      .subscribe({
        next: () => {
          this.guardandoPassword = false;
          this.modalPasswordAbierto = false;
          this.mensajeExito = `Contraseña de "${this.cuentaPassword?.nombreUsuario}" actualizada.`;
          this.cuentaPassword = null;
        },
        error: (err) => {
          console.error('Error al resetear la contraseña:', err);
          this.guardandoPassword = false;
          this.errorPassword =
            err?.error?.message ??
            'No se pudo actualizar la contraseña. Intente nuevamente.';
        },
      });
  }

  solicitarCambioEstado(cuenta: Cuenta): void {
    this.cuentaEstado = cuenta;
    this.error = '';
  }

  cancelarCambioEstado(): void {
    this.cuentaEstado = null;
    this.cambiandoEstado = false;
  }

  confirmarCambioEstado(): void {
    const cuenta = this.cuentaEstado;
    if (!cuenta) {
      return;
    }

    this.cambiandoEstado = true;

    this.http
      .patch(`${API_URL}/usuarios/${cuenta.id}/estado`, {
        estaActivo: !cuenta.estaActivo,
      })
      .subscribe({
        next: () => {
          this.cambiandoEstado = false;
          this.mensajeExito = cuenta.estaActivo
            ? `Cuenta "${cuenta.nombreUsuario}" suspendida.`
            : `Cuenta "${cuenta.nombreUsuario}" reactivada.`;
          this.cuentaEstado = null;
          this.cargar();
        },
        error: (err) => {
          console.error('Error al cambiar el estado de la cuenta:', err);
          this.cambiandoEstado = false;
          this.error =
            err?.error?.message ??
            'No se pudo cambiar el estado de la cuenta.';
          this.cuentaEstado = null;
        },
      });
  }
}
