import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

const API_URL = 'http://localhost:3000';
const CLAVE_TOKEN = 'access_token';
const CLAVE_USUARIO = 'usuario';

/** Evita repetir el aviso de sesión expirada si llegan varios 401 a la vez. */
let sesionExpiradaNotificada = false;

/**
 * Adjunta el token JWT a las peticiones dirigidas a nuestra API.
 * Se excluyen recursos externos (por ejemplo las teselas satelitales de ESRI)
 * para no filtrar el token a terceros ni provocar preflight CORS.
 *
 * Además centraliza el manejo de errores de seguridad:
 *  - 401: limpia la sesión local y redirige al login con aviso de expiración.
 *  - 429: informa que se superó el límite de peticiones (rate limiting).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const esApi = req.url.startsWith(API_URL);
  const token = localStorage.getItem(CLAVE_TOKEN);

  const peticion =
    token && esApi
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : req;

  return next(peticion).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && esApi && !req.url.includes('/auth/login')) {
        if (!sesionExpiradaNotificada) {
          sesionExpiradaNotificada = true;
          localStorage.removeItem(CLAVE_TOKEN);
          localStorage.removeItem(CLAVE_USUARIO);
          void router.navigate(['/login'], {
            queryParams: { sesionExpirada: '1' },
          });
          setTimeout(() => {
            sesionExpiradaNotificada = false;
          }, 3000);
        }
      }

      if (error.status === 429) {
        alert(
          'Ha realizado demasiadas solicitudes en poco tiempo. Por seguridad, espere un minuto e intente nuevamente.',
        );
      }

      return throwError(() => error);
    }),
  );
};
