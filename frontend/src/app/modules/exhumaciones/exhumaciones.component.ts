import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../auth/auth.service';

const API_URL = 'http://localhost:3000';

type EstadoExhumacion = 'PENDIENTE' | 'EJECUTADA';
type FiltroEstado = 'TODAS' | 'PENDIENTE' | 'EJECUTADA';

export interface Exhumacion {
  id: string;
  nicho_id: string | null;
  predio_id: string | null;
  difunto_nombre: string;
  difunto_cedula: string | null;
  bloque_codigo: string;
  fila: number;
  columna: number;
  tipo_espacio: string | null;
  contrato_estado: string | null;
  monto_contrato_bs: number | null;
  fecha_solicitud: string;
  fecha_ejecucion: string | null;
  motivo: string;
  numero_acta: string | null;
  estado: EstadoExhumacion;
  observaciones_ejecucion: string | null;
  responsable_solicitud: string | null;
  responsable_ejecucion: string | null;
}

/** Fecha local de hoy en formato ISO (YYYY-MM-DD). */
function fechaHoy(): string {
  const hoy = new Date();
  const mes = String(hoy.getMonth() + 1).padStart(2, '0');
  const dia = String(hoy.getDate()).padStart(2, '0');
  return `${hoy.getFullYear()}-${mes}-${dia}`;
}

/**
 * Bandeja de exhumaciones: trámites pendientes de ejecución en campo y
 * exhumaciones ya ejecutadas, con datos del difunto y ubicación de origen.
 */
@Component({
  selector: 'app-exhumaciones',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './exhumaciones.component.html',
  styleUrl: './exhumaciones.component.css',
})
export class ExhumacionesComponent implements OnInit {
  exhumaciones: Exhumacion[] = [];
  cargando = false;
  error = '';
  mensajeExito = '';

  filtroEstado: FiltroEstado = 'TODAS';
  busqueda = '';

  // Confirmación de ejecución en campo
  modalEjecucionAbierto = false;
  exhumacionSeleccionada: Exhumacion | null = null;
  fechaEjecucion = fechaHoy();
  numeroActaEjecucion = '';
  observacionesEjecucion = '';
  ejecutando = false;
  errorEjecucion = '';

  constructor(
    private readonly http: HttpClient,
    private readonly authService: AuthService,
  ) {}

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this.error = '';

    this.http.get<Exhumacion[]>(`${API_URL}/exhumaciones`).subscribe({
      next: (exhumaciones) => {
        this.exhumaciones = exhumaciones ?? [];
        this.cargando = false;
      },
      error: (err) => {
        console.error('Error al cargar las exhumaciones:', err);
        this.error =
          'No se pudieron cargar las exhumaciones. Verifique la conexión con el servidor.';
        this.cargando = false;
      },
    });
  }

  get totalPendientes(): number {
    return this.exhumaciones.filter((fila) => fila.estado === 'PENDIENTE')
      .length;
  }

  get totalEjecutadas(): number {
    return this.exhumaciones.filter((fila) => fila.estado === 'EJECUTADA')
      .length;
  }

  /** Filtro por estado + búsqueda libre por difunto, bloque, acta o motivo. */
  get exhumacionesFiltradas(): Exhumacion[] {
    const termino = (this.busqueda ?? '').trim().toLowerCase();

    return this.exhumaciones.filter((fila) => {
      if (this.filtroEstado !== 'TODAS' && fila.estado !== this.filtroEstado) {
        return false;
      }

      if (!termino) {
        return true;
      }

      return [
        fila.difunto_nombre,
        fila.difunto_cedula,
        fila.bloque_codigo,
        fila.numero_acta,
        fila.motivo,
        fila.responsable_solicitud,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(termino);
    });
  }

  cambiarFiltro(filtro: FiltroEstado): void {
    this.filtroEstado = filtro;
  }

  limpiarBusqueda(): void {
    this.busqueda = '';
    this.filtroEstado = 'TODAS';
  }

  /** Solo Administrador y Panteonero pueden confirmar la exhumación física. */
  get puedeEjecutar(): boolean {
    const rol = this.authService.usuario?.rol ?? '';
    return rol === 'ADMINISTRADOR' || rol === 'ADMIN' || rol === 'PANTEONERO';
  }

  ubicacion(fila: Exhumacion): string {
    const tipo = fila.tipo_espacio || 'Nicho';
    return `${tipo} · Bloque ${fila.bloque_codigo} — Fila ${fila.fila}, Columna ${fila.columna}`;
  }

  formatearFecha(fecha: string | null): string {
    if (!fecha) {
      return '—';
    }

    const [anio, mes, dia] = fecha.slice(0, 10).split('-');
    if (!anio || !mes || !dia) {
      return fecha;
    }
    return `${dia}/${mes}/${anio}`;
  }

  formatearMonto(monto: number | null): string {
    return monto === null || monto === undefined
      ? '—'
      : `Bs. ${Number(monto).toFixed(2)}`;
  }

  abrirEjecucion(fila: Exhumacion): void {
    this.exhumacionSeleccionada = fila;
    this.fechaEjecucion = fechaHoy();
    this.numeroActaEjecucion = fila.numero_acta ?? '';
    this.observacionesEjecucion = '';
    this.errorEjecucion = '';
    this.modalEjecucionAbierto = true;
  }

  cerrarEjecucion(): void {
    this.modalEjecucionAbierto = false;
    this.exhumacionSeleccionada = null;
    this.ejecutando = false;
    this.errorEjecucion = '';
  }

  confirmarEjecucion(): void {
    const fila = this.exhumacionSeleccionada;
    if (!fila) {
      return;
    }

    if (!this.fechaEjecucion) {
      this.errorEjecucion = 'Indique la fecha de ejecución en campo.';
      return;
    }

    this.ejecutando = true;
    this.errorEjecucion = '';

    this.http
      .patch(`${API_URL}/exhumaciones/${fila.id}/ejecutar`, {
        fecha_ejecucion: this.fechaEjecucion,
        numero_acta: this.numeroActaEjecucion.trim() || undefined,
        observaciones: this.observacionesEjecucion.trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.ejecutando = false;
          this.modalEjecucionAbierto = false;
          this.mensajeExito = `Exhumación de ${fila.difunto_nombre} marcada como ejecutada.`;
          this.exhumacionSeleccionada = null;
          this.cargar();
        },
        error: (err) => {
          console.error('Error al ejecutar la exhumación:', err);
          this.ejecutando = false;
          this.errorEjecucion =
            err?.error?.message ??
            'No se pudo marcar la exhumación como ejecutada.';
        },
      });
  }
}
