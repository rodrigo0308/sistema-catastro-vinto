import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Nicho } from '../catastro/Entities/nicho.entity';
import { PredioNicho } from '../catastro/Entities/predio_nicho.entity';
import { Notificacion } from '../notificaciones/entities/notificacion.entity';
import { CrearExhumacionDto } from './dto/crear-exhumacion.dto';
import { EjecutarExhumacionDto } from './dto/ejecutar-exhumacion.dto';
import { Exhumacion } from './entities/exhumacion.entity';

/** Fecha local de hoy en formato ISO (YYYY-MM-DD). */
function fechaHoy(): string {
  const hoy = new Date();
  const mes = String(hoy.getMonth() + 1).padStart(2, '0');
  const dia = String(hoy.getDate()).padStart(2, '0');
  return `${hoy.getFullYear()}-${mes}-${dia}`;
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
export class ExhumacionesService {
  constructor(
    @InjectRepository(Exhumacion)
    private readonly exhumacionRepo: Repository<Exhumacion>,
    @InjectRepository(Notificacion)
    private readonly notificacionRepo: Repository<Notificacion>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Registra la orden de exhumación PENDIENTE y, en la misma transacción,
   * finaliza el contrato del nicho conservando el snapshot en la exhumación y
   * libera el espacio para que vuelva a estar disponible en el mapa.
   */
  async crearDesdeNicho(
    nichoId: string,
    datos: CrearExhumacionDto,
    usuarioId: string,
  ) {
    const motivo = (datos.motivo ?? '').trim();

    if (motivo.length < 5) {
      throw new BadRequestException(
        'Indique el motivo de la exhumación (mínimo 5 caracteres).',
      );
    }

    const resultado = await this.dataSource.transaction(async (manager) => {
      const nicho = await manager.getRepository(Nicho).findOne({
        where: { id: nichoId },
      });

      if (!nicho) {
        throw new NotFoundException(`No existe un nicho con el id ${nichoId}`);
      }

      if (nicho.estado === 'Libre') {
        throw new BadRequestException(
          'El nicho ya está libre: no tiene un contrato activo que exhumar.',
        );
      }

      const pendiente = await manager.getRepository(Exhumacion).findOne({
        where: { nicho_id: nichoId, estado: 'PENDIENTE' },
      });

      if (pendiente) {
        throw new ConflictException(
          'Este nicho ya tiene una exhumación pendiente de ejecución.',
        );
      }

      const predio = await manager.getRepository(PredioNicho).findOne({
        where: { id: nicho.predio_id },
      });

      // Constancia de las notificaciones previas. Si el nicho está en mora y
      // no cuenta con ambas, la exhumación exige una justificación escrita
      // (en el campo específico o en el motivo/acta).
      const notificaciones = await manager.getRepository(Notificacion).find({
        where: { nicho_id: nichoId },
        order: { numero_notificacion: 'ASC' },
      });
      const codigos = notificaciones.map(
        (notificacion) => notificacion.codigo_documento,
      );
      const justificacion = (
        datos.justificacion_sin_notificaciones ?? ''
      ).trim();

      if (
        (nicho.estado === 'Mora' || this.contratoVencido(nicho)) &&
        codigos.length < 2 &&
        justificacion.length < 10 &&
        motivo.length < 20
      ) {
        throw new BadRequestException(
          'El nicho está en mora y no cuenta con la 1ra y 2da notificación emitidas. Amplíe el motivo o registre una justificación (mínimo 10 caracteres) para continuar.',
        );
      }

      const exhumacion = manager.getRepository(Exhumacion).create({
        nicho_id: nicho.id,
        predio_id: nicho.predio_id,
        usuario_id: usuarioId,
        difunto_nombre: nombreDifunto(nicho),
        difunto_cedula: nicho.cedula_difunto ?? null,
        bloque_codigo: predio?.codigo_lote ?? 'S/N',
        fila: nicho.fila,
        columna: nicho.columna,
        tipo_espacio: nicho.tipo_espacio ?? 'Nicho',
        contrato_estado: nicho.estado,
        monto_contrato_bs: nicho.monto_contrato_bs ?? null,
        fecha_solicitud: datos.fecha_solicitud ?? fechaHoy(),
        motivo,
        numero_acta: (datos.numero_acta ?? '').trim() || null,
        estado: 'PENDIENTE',
        fecha_ejecucion: null,
        notificaciones_codigos: codigos.length > 0 ? codigos.join(', ') : null,
        justificacion_notificaciones: justificacion || null,
      });

      const guardada = await manager.getRepository(Exhumacion).save(exhumacion);

      // El contrato queda finalizado: se conserva la constancia en el nicho y
      // se limpian sus datos personales para dejarlo disponible.
      const constancia = `Exhumación solicitada el ${guardada.fecha_solicitud} — Acta: ${
        guardada.numero_acta ?? 'S/N'
      }`;
      nicho.observaciones = nicho.observaciones
        ? `${nicho.observaciones}\n${constancia}`
        : constancia;

      nicho.estado = 'Libre';
      nicho.cedula_difunto = null;
      nicho.apellido_paterno = null;
      nicho.apellido_materno = null;
      nicho.nombres = null;
      nicho.apellido_difunto = null;
      nicho.nombre_difunto = null;
      nicho.fecha_defuncion = null;
      nicho.anio_defuncion = null;
      nicho.fecha_vencimiento = null;
      nicho.anio_vencimiento = null;
      nicho.plazo_anios = null;
      nicho.es_perpetuo = false;
      nicho.monto_contrato_bs = null;
      nicho.solicitante = null;
      nicho.telefono_solicitante = null;
      nicho.resolucion = null;

      await manager.getRepository(Nicho).save(nicho);

      return guardada;
    });

    return {
      ...this.serializar(resultado),
      nicho_estado: 'Libre',
    };
  }

  /** Bandeja de exhumaciones con filtro por estado y búsqueda libre. */
  async listar(estado?: string, busqueda?: string) {
    const consulta = this.exhumacionRepo
      .createQueryBuilder('exhumacion')
      .leftJoinAndSelect('exhumacion.usuario', 'usuario')
      .leftJoinAndSelect('exhumacion.usuario_ejecucion', 'usuario_ejecucion')
      .orderBy('exhumacion.fecha_solicitud', 'DESC')
      .addOrderBy('exhumacion.creado_en', 'DESC');

    const estadoFiltro = (estado ?? '').trim().toUpperCase();
    if (estadoFiltro === 'PENDIENTE' || estadoFiltro === 'EJECUTADA') {
      consulta.andWhere('exhumacion.estado = :estado', {
        estado: estadoFiltro,
      });
    }

    const termino = (busqueda ?? '').trim();
    if (termino.length > 0) {
      consulta.andWhere(
        "(exhumacion.difunto_nombre ILIKE :termino OR exhumacion.bloque_codigo ILIKE :termino OR COALESCE(exhumacion.numero_acta, '') ILIKE :termino OR exhumacion.motivo ILIKE :termino OR COALESCE(exhumacion.difunto_cedula, '') ILIKE :termino)",
        { termino: `%${termino}%` },
      );
    }

    const filas = await consulta.getMany();
    return filas.map((fila) => this.serializar(fila));
  }

  /** Confirma en campo la exhumación física de un trámite pendiente. */
  async ejecutar(
    id: string,
    datos: EjecutarExhumacionDto,
    usuarioId: string,
  ) {
    const exhumacion = await this.exhumacionRepo.findOne({ where: { id } });

    if (!exhumacion) {
      throw new NotFoundException(`No existe una exhumación con el id ${id}`);
    }

    if (exhumacion.estado === 'EJECUTADA') {
      throw new ConflictException('Esta exhumación ya fue marcada como ejecutada.');
    }

    exhumacion.estado = 'EJECUTADA';
    exhumacion.fecha_ejecucion = datos.fecha_ejecucion ?? fechaHoy();
    exhumacion.numero_acta =
      (datos.numero_acta ?? '').trim() || exhumacion.numero_acta;
    exhumacion.observaciones_ejecucion =
      (datos.observaciones ?? '').trim() || null;
    exhumacion.usuario_ejecucion_id = usuarioId;

    const guardada = await this.exhumacionRepo.save(exhumacion);
    return this.serializar(guardada);
  }

  /** Contrato temporal cuya fecha o año de vencimiento ya pasó. */
  private contratoVencido(nicho: Nicho): boolean {
    const anioActual = new Date().getFullYear();

    if (nicho.fecha_vencimiento) {
      return nicho.fecha_vencimiento < fechaHoy();
    }

    return !!nicho.anio_vencimiento && nicho.anio_vencimiento < anioActual;
  }

  /** Forma plana para el frontend, con los nombres de los responsables. */
  private serializar(exhumacion: Exhumacion) {
    return {
      id: exhumacion.id,
      nicho_id: exhumacion.nicho_id,
      predio_id: exhumacion.predio_id,
      difunto_nombre: exhumacion.difunto_nombre,
      difunto_cedula: exhumacion.difunto_cedula,
      bloque_codigo: exhumacion.bloque_codigo,
      fila: exhumacion.fila,
      columna: exhumacion.columna,
      tipo_espacio: exhumacion.tipo_espacio,
      contrato_estado: exhumacion.contrato_estado,
      monto_contrato_bs: exhumacion.monto_contrato_bs,
      fecha_solicitud: exhumacion.fecha_solicitud,
      fecha_ejecucion: exhumacion.fecha_ejecucion,
      motivo: exhumacion.motivo,
      numero_acta: exhumacion.numero_acta,
      notificaciones_codigos: exhumacion.notificaciones_codigos,
      justificacion_notificaciones:
        exhumacion.justificacion_notificaciones,
      estado: exhumacion.estado,
      observaciones_ejecucion: exhumacion.observaciones_ejecucion,
      responsable_solicitud: exhumacion.usuario?.nombreUsuario ?? null,
      responsable_ejecucion:
        exhumacion.usuario_ejecucion?.nombreUsuario ?? null,
    };
  }
}
