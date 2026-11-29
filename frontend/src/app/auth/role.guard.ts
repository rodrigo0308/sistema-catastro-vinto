import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Exige que el usuario autenticado tenga uno de los roles declarados en
 * `data.roles`. Se usa en rutas administrativas para bloquear el acceso
 * directo por URL. Debe combinarse con `authGuard`.
 */
export const roleGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const rolesPermitidos = (route.data?.['roles'] as string[] | undefined) ?? [];

  if (rolesPermitidos.length === 0) {
    return true;
  }

  if (rolesPermitidos.includes(authService.rol)) {
    return true;
  }

  // Sin sesión: al login. Con sesión pero sin permiso: al módulo de catastro.
  if (!authService.estaAutenticado()) {
    return router.createUrlTree(['/login']);
  }

  return router.createUrlTree(['/dashboard/catastro']);
};
