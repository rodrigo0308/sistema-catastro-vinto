/**
 * Roles disponibles en el sistema de catastro y recaudación.
 * Se usan tanto en los DTOs (validación) como en el decorador @Roles y el RolesGuard.
 */
export const ROLES = [
  'ADMINISTRADOR',
  'RECAUDADOR',
  'CATASTRO',
  'PANTEONERO',
] as const;

export type Rol = (typeof ROLES)[number];

/** Rol con acceso total: gestiona cuentas, catastro y cobros. */
export const ROL_ADMINISTRADOR: Rol = 'ADMINISTRADOR';

/** Rol asignado cuando no se especifica uno al crear un funcionario. */
export const ROL_POR_DEFECTO: Rol = 'RECAUDADOR';

/** Copia mutable (string[]) para usarla en validaciones de class-validator. */
export const ROLES_LISTA: string[] = [...ROLES];

/**
 * Alias histórico del rol administrador: los funcionarios creados antes del
 * Sprint 6 quedaron guardados como 'ADMIN'. Se aceptan al validar y se
 * normalizan a ADMINISTRADOR al autenticar, sin migrar la base de datos.
 */
export const ROLES_ADMIN_LEGADO = ['ADMIN'];

/** Nombres legibles para mostrar en la gestión de cuentas. */
export const ETIQUETAS_ROL: Record<Rol, string> = {
  ADMINISTRADOR: 'Administrador',
  RECAUDADOR: 'Recaudador',
  CATASTRO: 'Catastro',
  PANTEONERO: 'Panteonero',
};

/** Devuelve el rol canónico o null si el valor no corresponde a un rol válido. */
export function normalizarRol(rol?: string | null): Rol | null {
  const valor = (rol ?? '').trim().toUpperCase();

  if (valor === 'ADMIN' || valor === 'ADMINISTRADOR') {
    return 'ADMINISTRADOR';
  }

  return (ROLES as readonly string[]).includes(valor) ? (valor as Rol) : null;
}

/** Indica si el rol (incluido el alias ADMIN) corresponde al administrador. */
export function esRolAdministrador(rol?: string | null): boolean {
  return normalizarRol(rol) === 'ADMINISTRADOR';
}
