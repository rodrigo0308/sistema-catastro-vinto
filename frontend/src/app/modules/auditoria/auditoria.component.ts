import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';

const API_URL = 'http://localhost:3000';

export interface RegistroAuditoria {
  id: string;
  usuarioId: string | null;
  nombreUsuario: string | null;
  rol: string | null;
  metodo: string;
  ruta: string;
  entidad: string | null;
  registroId: string | null;
  detalle: Record<string, unknown> | null;
  ip: string | null;
  fechaHora: string;
}

interface RespuestaAuditoria {
  registros: RegistroAuditoria[];
  total: number;
}

/**
 * Bitácora de auditoría municipal: consulta de las operaciones de escritura
 * registradas automáticamente por el backend. Solo el ADMINISTRADOR accede.
 */
@Component({
  selector: 'app-auditoria',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auditoria.component.html',
})
export class AuditoriaComponent implements OnInit {
  registros: RegistroAuditoria[] = [];
  total = 0;
  cargando = false;
  error = '';

  fechaDesde = '';
  fechaHasta = '';
  usuario = '';
  modulo = '';
  metodo = '';

  readonly modulos = [
    'catastro',
    'pagos',
    'recaudacion',
    'notificaciones',
    'exhumaciones',
    'tributario',
    'usuarios',
  ];

  readonly metodos = ['POST', 'PATCH', 'PUT', 'DELETE'];

  constructor(private readonly http: HttpClient) {}

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this.error = '';

    let params = new HttpParams();
    if (this.fechaDesde) {
      params = params.set('fechaDesde', this.fechaDesde);
    }
    if (this.fechaHasta) {
      params = params.set('fechaHasta', this.fechaHasta);
    }
    if (this.usuario.trim()) {
      params = params.set('usuario', this.usuario.trim());
    }
    if (this.modulo) {
      params = params.set('modulo', this.modulo);
    }
    if (this.metodo) {
      params = params.set('metodo', this.metodo);
    }

    this.http.get<RespuestaAuditoria>(`${API_URL}/auditoria`, { params }).subscribe({
      next: (respuesta) => {
        this.registros = respuesta?.registros ?? [];
        this.total = Number(respuesta?.total) || this.registros.length;
        this.cargando = false;
      },
      error: (err) => {
        console.error('Error al cargar la bitácora:', err);
        this.error =
          err?.status === 403
            ? 'Solo el administrador puede consultar la bitácora de auditoría.'
            : 'No se pudo cargar la bitácora. Verifique la conexión con el servidor.';
        this.cargando = false;
      },
    });
  }

  limpiarFiltros(): void {
    this.fechaDesde = '';
    this.fechaHasta = '';
    this.usuario = '';
    this.modulo = '';
    this.metodo = '';
    this.cargar();
  }

  formatearFecha(fecha: string): string {
    if (!fecha) {
      return '—';
    }
    const valor = new Date(fecha);
    return Number.isNaN(valor.getTime())
      ? '—'
      : valor.toLocaleString('es-BO', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
  }

  /** Resumen legible del detalle JSON sin exponer objetos enormes. */
  resumenDetalle(detalle: Record<string, unknown> | null): string {
    if (!detalle) {
      return '—';
    }

    const parametros = (detalle['parametros'] ?? null) as Record<string, unknown> | null;
    if (!parametros || Object.keys(parametros).length === 0) {
      return 'Sin datos adicionales';
    }

    return Object.entries(parametros)
      .map(([clave, valor]) => `${clave}: ${this.valorCorto(valor)}`)
      .join(' · ');
  }

  private valorCorto(valor: unknown): string {
    if (valor === null || valor === undefined) {
      return '—';
    }
    const texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    return texto.length > 48 ? `${texto.slice(0, 48)}…` : texto;
  }
}
