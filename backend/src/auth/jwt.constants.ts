/**
 * Configuración del token JWT.
 * En producción el secreto DEBE definirse en la variable de entorno JWT_SECRET.
 */
export const JWT_SECRET_POR_DEFECTO = 'ClaveSuperSeguraVinto2026';

export const JWT_EXPIRACION = '8h';

/**
 * Resuelve el secreto JWT en tiempo de ejecución (no al importar el módulo),
 * para que @nestjs/config ya haya cargado el archivo .env.
 */
export function obtenerJwtSecret(): string {
  return process.env.JWT_SECRET ?? JWT_SECRET_POR_DEFECTO;
}
