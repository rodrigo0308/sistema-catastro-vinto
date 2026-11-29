import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { ConsultarAuditoriaDto } from './dto/consultar-auditoria.dto';

export interface DatosAuditoria {
  usuarioId?: string | null;
  nombreUsuario?: string | null;
  rol?: string | null;
  metodo: string;
  ruta: string;
  entidad?: string | null;
  registroId?: string | null;
  detalle?: Record<string, unknown> | null;
  ip?: string | null;
}

export interface ResultadoAuditoria {
  registros: AuditLog[];
  total: number;
}

@Injectable()
export class AuditoriaService {
  private readonly logger = new Logger(AuditoriaService.name);

  constructor(
    @InjectRepository(AuditLog)
    private readonly repositorio: Repository<AuditLog>,
  ) {}

  /** Guarda un evento. Nunca debe romper la petición original del usuario. */
  async registrar(datos: DatosAuditoria): Promise<void> {
    try {
      const registro = this.repositorio.create({
        usuarioId: datos.usuarioId ?? null,
        nombreUsuario: datos.nombreUsuario ?? null,
        rol: datos.rol ?? null,
        metodo: datos.metodo,
        ruta: datos.ruta,
        entidad: datos.entidad ?? null,
        registroId: datos.registroId ?? null,
        detalle: datos.detalle ?? null,
        ip: datos.ip ?? null,
      });

      await this.repositorio.save(registro);
    } catch (error) {
      this.logger.warn(
        `No se pudo registrar el evento de auditoría: ${(error as Error).message}`,
      );
    }
  }

  /** Consulta paginada con filtros por fecha, usuario y módulo. */
  async listar(filtros: ConsultarAuditoriaDto): Promise<ResultadoAuditoria> {
    const consulta = this.repositorio.createQueryBuilder('a');

    if (filtros.fechaDesde) {
      const desde = this.fechaValida(filtros.fechaDesde, false);
      if (desde) {
        consulta.andWhere('a.fechaHora >= :desde', { desde });
      }
    }

    if (filtros.fechaHasta) {
      const hasta = this.fechaValida(filtros.fechaHasta, true);
      if (hasta) {
        consulta.andWhere('a.fechaHora <= :hasta', { hasta });
      }
    }

    if (filtros.usuario?.trim()) {
      consulta.andWhere(
        '(a.nombreUsuario ILIKE :usuario OR a.usuarioId::text ILIKE :usuario)',
        { usuario: `%${filtros.usuario.trim()}%` },
      );
    }

    if (filtros.modulo?.trim()) {
      consulta.andWhere('(a.entidad ILIKE :modulo OR a.ruta ILIKE :moduloRuta)', {
        modulo: `%${filtros.modulo.trim()}%`,
        moduloRuta: `%/${filtros.modulo.trim().replace(/^\/+/, '')}%`,
      });
    }

    if (filtros.metodo) {
      consulta.andWhere('a.metodo = :metodo', { metodo: filtros.metodo });
    }

    const limiteSolicitado = Number(filtros.limite ?? 100);
    const limite = Number.isFinite(limiteSolicitado)
      ? Math.min(Math.max(Math.trunc(limiteSolicitado), 1), 500)
      : 100;

    const [registros, total] = await consulta
      .orderBy('a.fechaHora', 'DESC')
      .take(limite)
      .getManyAndCount();

    return { registros, total };
  }

  /**
   * Acepta `YYYY-MM-DD` (día completo) o un ISO completo.
   * Si `finDelDia` es true y solo llega la fecha, incluye todo ese día.
   */
  private fechaValida(valor: string, finDelDia: boolean): Date | null {
    const texto = valor.trim();
    const soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(texto);
    const fecha = new Date(soloFecha ? `${texto}T00:00:00.000Z` : texto);

    if (Number.isNaN(fecha.getTime())) {
      return null;
    }

    if (soloFecha && finDelDia) {
      fecha.setUTCHours(23, 59, 59, 999);
    }

    return fecha;
  }
}
