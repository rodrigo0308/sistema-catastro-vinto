import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AuditoriaService } from './auditoria.service';

interface PeticionAuditable {
  method?: string;
  originalUrl?: string;
  url?: string;
  ip?: string;
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, unknown>;
  user?: { id?: string; nombreUsuario?: string; rol?: string };
}

/**
 * Registra automáticamente en `audit_logs` toda petición de escritura
 * exitosa sobre los módulos sensibles. Los datos sensibles se eliminan del
 * detalle antes de persistirlo.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  /** Rutas cuyas escrituras deben quedar auditadas. */
  private static readonly RUTAS_SENSIBLES = [
    '/pagos',
    '/recaudacion',
    '/notificaciones',
    '/exhumaciones',
    '/tributario',
    '/usuarios',
    '/catastro',
  ];

  private static readonly METODOS_ESCRITURA = ['POST', 'PATCH', 'PUT', 'DELETE'];

  /** Claves que nunca se guardan en la bitácora. */
  private static readonly CLAVES_SENSIBLES =
    /^(contrasena|contraseña|password|passwordhash|token|accesstoken|access_token|secret|authorization|jwt)$/i;

  constructor(private readonly auditoriaService: AuditoriaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const peticion = context.switchToHttp().getRequest<PeticionAuditable>();
    const metodo = (peticion.method ?? '').toUpperCase();
    const ruta = (peticion.originalUrl ?? peticion.url ?? '').split('?')[0];

    if (
      !AuditInterceptor.METODOS_ESCRITURA.includes(metodo) ||
      !this.esRutaSensible(ruta)
    ) {
      return next.handle();
    }

    const usuario = peticion.user;

    return next.handle().pipe(
      tap((respuesta) => {
        const segmentos = ruta.split('/').filter(Boolean);

        void this.auditoriaService.registrar({
          usuarioId: usuario?.id ?? null,
          nombreUsuario: usuario?.nombreUsuario ?? null,
          rol: usuario?.rol ?? null,
          metodo,
          ruta,
          entidad: segmentos[1] ?? segmentos[0] ?? null,
          registroId: this.obtenerRegistroId(respuesta, peticion),
          detalle: {
            modulo: segmentos[0] ?? null,
            parametros: this.limpiar(peticion.body),
            resultado: this.resumenRespuesta(respuesta),
          },
          ip: this.obtenerIp(peticion),
        });
      }),
    );
  }

  private esRutaSensible(ruta: string): boolean {
    return AuditInterceptor.RUTAS_SENSIBLES.some(
      (prefijo) => ruta === prefijo || ruta.startsWith(`${prefijo}/`),
    );
  }

  private obtenerRegistroId(
    respuesta: unknown,
    peticion: PeticionAuditable,
  ): string | null {
    const candidatos = [
      (respuesta as { id?: unknown } | null)?.id,
      (respuesta as { data?: { id?: unknown } } | null)?.data?.id,
      peticion.params?.['id'],
    ];

    for (const candidato of candidatos) {
      if (typeof candidato === 'string' && candidato.length > 0) {
        return candidato;
      }
      if (typeof candidato === 'number') {
        return String(candidato);
      }
    }

    return null;
  }

  /** Resumen mínimo de la respuesta, sin volcar objetos completos. */
  private resumenRespuesta(respuesta: unknown): Record<string, unknown> | null {
    if (!respuesta || typeof respuesta !== 'object') {
      return null;
    }

    const origen = respuesta as Record<string, unknown>;
    const claves = [
      'id',
      'estado',
      'codigo_documento',
      'numero_comprobante',
      'numero_notificacion',
      'codigo_lote',
      'mensaje',
    ];

    const resumen: Record<string, unknown> = {};
    for (const clave of claves) {
      const valor = origen[clave];
      if (typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') {
        resumen[clave] = valor;
      }
    }

    return Object.keys(resumen).length > 0 ? resumen : null;
  }

  /** Copia el objeto eliminando credenciales y recortando la profundidad. */
  private limpiar(valor: unknown, profundidad = 0): unknown {
    if (valor === null || valor === undefined) {
      return null;
    }

    if (profundidad > 4) {
      return '[omitido]';
    }

    if (Array.isArray(valor)) {
      return valor
        .slice(0, 50)
        .map((elemento) => this.limpiar(elemento, profundidad + 1));
    }

    if (valor instanceof Date) {
      return valor.toISOString();
    }

    if (typeof valor === 'object') {
      const resultado: Record<string, unknown> = {};

      for (const [clave, contenido] of Object.entries(
        valor as Record<string, unknown>,
      )) {
        if (AuditInterceptor.CLAVES_SENSIBLES.test(clave)) {
          continue;
        }
        resultado[clave] = this.limpiar(contenido, profundidad + 1);
      }

      return resultado;
    }

    if (typeof valor === 'string') {
      return valor.length > 500 ? `${valor.slice(0, 500)}…` : valor;
    }

    return valor;
  }

  private obtenerIp(peticion: PeticionAuditable): string | null {
    const reenviada = peticion.headers?.['x-forwarded-for'];
    if (typeof reenviada === 'string' && reenviada.length > 0) {
      return reenviada.split(',')[0].trim();
    }

    return peticion.ip ?? null;
  }
}
