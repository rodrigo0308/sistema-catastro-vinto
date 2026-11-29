import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Nicho } from '../catastro/Entities/nicho.entity';
import { PredioNicho } from '../catastro/Entities/predio_nicho.entity';
import { TributarioService } from '../tributario/tributario.service';
import { EmitirNotificacionDto } from './dto/emitir-notificacion.dto';
import {
  EstadoNotificacion,
  Notificacion,
} from './entities/notificacion.entity';
import { generarNotificacionPdf } from './pdf/notificacion-pdf';

const DIAS_PLAZO_DEFECTO = 15;

/** Fecha local de hoy en formato ISO (YYYY-MM-DD). */
function fechaHoy(): string {
  return fechaIso(new Date());
}

function fechaIso(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

/** Suma días calendario a una fecha ISO. */
function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const resultado = new Date(anio, mes - 1, dia + dias);
  return fechaIso(resultado);
}

/** Une los datos del difunto evitando repetir apellidos ya incluidos. */
function nombreDifunto(nicho: Nicho): string {
  const limpiar = (valor?: string | null) =>
    (valor ?? '').replace(/\s+/g, ' ').trim();
  const sinTildes = (valor: string) =>
    valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const nombres = limpiar(nicho.nombres) || limpiar(nicho.nombre_difunto);
  const apellidos =
    [limpiar(nicho.apellido_paterno), limpiar(nicho.apellido_materno)]
      .filter(Boolean)
      .join(' ') || limpiar(nicho.apellido_difunto);

  if (!nombres) {
    return apellidos || 'Sin difunto registrado';
  }
  if (!apellidos) {
    return nombres;
  }

  const nombresPlano = sinTildes(nombres);
  const faltantes = apellidos
    .split(' ')
    .filter((apellido) => !nombresPlano.includes(sinTildes(apellido)));

  return [nombres, ...faltantes].join(' ').replace(/\s+/g, ' ').trim();
}

@Injectable()
export class NotificacionesService {
  constructor(
    @InjectRepository(Notificacion)
    private readonly notificacionRepo: Repository<Notificacion>,
    @InjectRepository(Nicho)
    private readonly nichoRepo: Repository<Nicho>,
    @InjectRepository(PredioNicho)
    private readonly predioRepo: Repository<PredioNicho>,
    private readonly tributarioService: TributarioService,
  ) {}

  /**
   * Emite la primera o segunda notificación de un nicho en mora. La segunda
   * exige la primera, salvo excepción justificada por escrito.
   */
  async emitir(datos: EmitirNotificacionDto, usuarioId: string) {
    const nicho = await this.nichoRepo.findOne({
      where: { id: datos.nichoId },
    });

    if (!nicho) {
      throw new NotFoundException(
        `No existe un nicho con el id ${datos.nichoId}`,
      );
    }

    if (nicho.estado === 'Libre') {
      throw new BadRequestException(
        'El nicho está libre: no tiene una deuda pendiente que notificar.',
      );
    }

    if (!this.estaEnMora(nicho)) {
      throw new BadRequestException(
        'El nicho no registra mora ni contrato vencido; no corresponde una notificación previa a la exhumación.',
      );
    }

    const numero = Number(datos.numeroNotificacion);
    const existente = await this.notificacionRepo.findOne({
      where: {
        nicho_id: nicho.id,
        numero_notificacion: numero,
        estado: 'EMITIDA',
      },
    });

    if (existente) {
      throw new ConflictException(
        `Este nicho ya tiene una ${this.nombreNotificacion(numero)} emitida (${existente.codigo_documento}).`,
      );
    }

    let excepcionJustificada = false;
    let observaciones = (datos.observaciones ?? '').trim() || null;

    if (numero === 2) {
      const primera = await this.notificacionRepo.findOne({
        where: { nicho_id: nicho.id, numero_notificacion: 1 },
        order: { fecha_emision: 'DESC' },
      });

      if (!primera) {
        const justificacion = (datos.justificacion_excepcion ?? '').trim();

        if (!datos.permitir_excepcion || justificacion.length < 10) {
          throw new BadRequestException(
            'No existe una Primera Notificación emitida. Para emitir la segunda debe registrar una excepción justificada (mínimo 10 caracteres).',
          );
        }

        excepcionJustificada = true;
        observaciones = [
          observaciones,
          `Excepción: segunda notificación emitida sin la primera. Justificación: ${justificacion}`,
        ]
          .filter(Boolean)
          .join('\n');
      }
    }

    const predio = await this.predioRepo.findOne({
      where: { id: nicho.predio_id },
    });

    const liquidacion = await this.tributarioService.calcularLiquidacion(
      this.costoBase(nicho),
      this.mesesMora(nicho),
    );

    const diasPlazo = this.limitar(
      Number(datos.diasPlazo) || DIAS_PLAZO_DEFECTO,
      1,
      90,
    );
    const hoy = fechaHoy();

    const notificacion = this.notificacionRepo.create({
      nicho_id: nicho.id,
      predio_id: nicho.predio_id,
      contrato_id: null,
      usuario_id: usuarioId || null,
      numero_notificacion: numero,
      codigo_documento: await this.siguienteCodigo(numero),
      fecha_emision: new Date(),
      fecha_limite_regularizacion: sumarDias(hoy, diasPlazo),
      monto_adeudado_bs: Number(liquidacion.total_pagar_bs),
      monto_adeudado_ufv: Number(liquidacion.total_pagar_ufv),
      estado: 'EMITIDA',
      observaciones,
      difunto_nombre: nombreDifunto(nicho),
      difunto_cedula: nicho.cedula_difunto ?? null,
      titular: nicho.solicitante ?? null,
      telefono_titular: nicho.telefono_solicitante ?? null,
      bloque_codigo: predio?.codigo_lote ?? 'S/N',
      fila: nicho.fila,
      columna: nicho.columna,
      tipo_espacio: nicho.tipo_espacio ?? 'Nicho',
      excepcion_justificada: excepcionJustificada,
    });

    const guardada = await this.notificacionRepo.save(notificacion);
    return {
      ...this.serializar(guardada),
      desglose: liquidacion,
    };
  }

  /**
   * Bandeja de notificaciones emitidas. Antes de listar marca como VENCIDAS
   * las que superaron su plazo límite, para reflejar la morosidad actual.
   */
  async listar(filtros: {
    estado?: string;
    numero?: string;
    busqueda?: string;
    nichoId?: string;
  }) {
    await this.actualizarVencidas();

    const consulta = this.notificacionRepo
      .createQueryBuilder('notificacion')
      .leftJoinAndSelect('notificacion.usuario', 'usuario')
      .leftJoinAndSelect('notificacion.nicho', 'nicho')
      .orderBy('notificacion.fecha_emision', 'DESC');

    const estado = (filtros.estado ?? '').trim().toUpperCase();
    if (estado === 'EMITIDA' || estado === 'REGULARIZADA' || estado === 'VENCIDA') {
      consulta.andWhere('notificacion.estado = :estado', { estado });
    }

    const numero = Number(filtros.numero);
    if (numero === 1 || numero === 2) {
      consulta.andWhere('notificacion.numero_notificacion = :numero', {
        numero,
      });
    }

    const nichoId = (filtros.nichoId ?? '').trim();
    if (nichoId) {
      consulta.andWhere('notificacion.nicho_id = :nichoId', { nichoId });
    }

    const termino = (filtros.busqueda ?? '').trim();
    if (termino) {
      consulta.andWhere(
        `(notificacion.codigo_documento ILIKE :termino
          OR notificacion.difunto_nombre ILIKE :termino
          OR COALESCE(notificacion.titular, '') ILIKE :termino
          OR notificacion.bloque_codigo ILIKE :termino)`,
        { termino: `%${termino}%` },
      );
    }

    const filas = await consulta.getMany();
    return filas.map((fila) => this.serializar(fila));
  }

  /** Historial de notificaciones de un nicho, de la primera a la última. */
  async historialDeNicho(nichoId: string) {
    const filas = await this.notificacionRepo.find({
      where: { nicho_id: nichoId },
      order: { numero_notificacion: 'ASC', fecha_emision: 'DESC' },
    });
    return filas.map((fila) => this.serializar(fila));
  }

  /**
   * Al confirmarse el pago de regularización en caja, todas las notificaciones
   * EMITIDAS del nicho quedan REGULARIZADAS.
   */
  async marcarRegularizadas(nichoId: string): Promise<number> {
    const resultado = await this.notificacionRepo
      .createQueryBuilder()
      .update(Notificacion)
      .set({ estado: 'REGULARIZADA' })
      .where('nicho_id = :nichoId', { nichoId })
      .andWhere('estado = :estado', { estado: 'EMITIDA' })
      .execute();

    return resultado.affected ?? 0;
  }

  /** Genera el PDF oficial de la notificación para su descarga. */
  async generarPdf(id: string) {
    const notificacion = await this.notificacionRepo.findOne({
      where: { id },
    });

    if (!notificacion) {
      throw new NotFoundException(
        `No existe una notificación con el id ${id}`,
      );
    }

    const buffer = await generarNotificacionPdf(notificacion);
    return {
      buffer,
      filename: `notificacion-${notificacion.codigo_documento}.pdf`,
    };
  }

  /** Correlativo por tipo de notificación y gestión: NOT-1-0001-2026. */
  private async siguienteCodigo(numero: number): Promise<string> {
    const anio = new Date().getFullYear();
    const fila = await this.notificacionRepo
      .createQueryBuilder('notificacion')
      .select('COUNT(*)', 'total')
      .where('notificacion.numero_notificacion = :numero', { numero })
      .andWhere('EXTRACT(YEAR FROM notificacion.fecha_emision) = :anio', {
        anio,
      })
      .getRawOne<{ total: string }>();

    const secuencia = Number(fila?.total ?? 0) + 1;
    return `NOT-${numero}-${String(secuencia).padStart(4, '0')}-${anio}`;
  }

  /** Marca VENCIDA toda notificación emitida cuyo plazo ya expiró. */
  private async actualizarVencidas(): Promise<void> {
    await this.notificacionRepo
      .createQueryBuilder()
      .update(Notificacion)
      .set({ estado: 'VENCIDA' })
      .where('estado = :emitida', { emitida: 'EMITIDA' })
      .andWhere('fecha_limite_regularizacion < :hoy', { hoy: fechaHoy() })
      .execute();
  }

  /** El nicho tiene mora o un contrato vencido/pendiente de pago. */
  private estaEnMora(nicho: Nicho): boolean {
    const hoy = fechaHoy();
    const anioActual = new Date().getFullYear();

    if (nicho.estado === 'Mora' || nicho.estado === 'Pendiente de Pago') {
      return true;
    }

    if (nicho.fecha_vencimiento) {
      return nicho.fecha_vencimiento < hoy;
    }

    return !!nicho.anio_vencimiento && nicho.anio_vencimiento < anioActual;
  }

  /** Meses de retraso estimados para el motor tributario (1 a 120). */
  private mesesMora(nicho: Nicho): number {
    const hoy = new Date();
    const anioActual = hoy.getFullYear();
    const mesActual = hoy.getMonth();

    if (nicho.fecha_vencimiento) {
      const [anio, mes] = nicho.fecha_vencimiento.split('-').map(Number);
      if (Number.isFinite(anio) && Number.isFinite(mes)) {
        const meses = (anioActual - anio) * 12 + (mesActual - (mes - 1));
        return this.limitar(meses, 1, 120);
      }
    }

    if (nicho.anio_vencimiento) {
      return this.limitar((anioActual - nicho.anio_vencimiento) * 12, 1, 120);
    }

    return nicho.estado === 'Mora' ? 12 : 1;
  }

  /** Costo base de la liquidación: monto del contrato o tarifa referencial. */
  private costoBase(nicho: Nicho): number {
    const monto = Number(nicho.monto_contrato_bs);
    if (Number.isFinite(monto) && monto > 0) {
      return monto;
    }

    if (nicho.es_perpetuo) {
      return 25;
    }

    return nicho.tipo_espacio === 'Mausoleo' ? 60 : 320;
  }

  private limitar(valor: number, minimo: number, maximo: number): number {
    const numero = Math.trunc(Number(valor));
    return Math.min(Math.max(Number.isFinite(numero) ? numero : minimo, minimo), maximo);
  }

  private nombreNotificacion(numero: number): string {
    return numero === 2 ? 'Segunda Notificación' : 'Primera Notificación';
  }

  /** Forma plana para el frontend, con el estado actual del nicho. */
  private serializar(notificacion: Notificacion) {
    return {
      id: notificacion.id,
      nicho_id: notificacion.nicho_id,
      predio_id: notificacion.predio_id,
      contrato_id: notificacion.contrato_id,
      numero_notificacion: notificacion.numero_notificacion,
      codigo_documento: notificacion.codigo_documento,
      fecha_emision: notificacion.fecha_emision,
      fecha_limite_regularizacion:
        notificacion.fecha_limite_regularizacion,
      monto_adeudado_bs: notificacion.monto_adeudado_bs,
      monto_adeudado_ufv: notificacion.monto_adeudado_ufv,
      estado: notificacion.estado as EstadoNotificacion,
      observaciones: notificacion.observaciones,
      difunto_nombre: notificacion.difunto_nombre,
      difunto_cedula: notificacion.difunto_cedula,
      titular: notificacion.titular,
      telefono_titular: notificacion.telefono_titular,
      bloque_codigo: notificacion.bloque_codigo,
      fila: notificacion.fila,
      columna: notificacion.columna,
      tipo_espacio: notificacion.tipo_espacio,
      excepcion_justificada: notificacion.excepcion_justificada,
      emitida_por: notificacion.usuario?.nombreUsuario ?? null,
      nicho_estado: notificacion.nicho?.estado ?? null,
    };
  }
}
