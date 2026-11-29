import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';

const API_URL = 'http://localhost:3000';
const CLAVE_TOKEN = 'access_token';
const CLAVE_USUARIO = 'usuario';

export interface UsuarioSesion {
  id: string;
  nombreUsuario: string;
  rol: string;
}

export interface RespuestaLogin {
  access_token: string;
  usuario: UsuarioSesion;
}

interface PayloadJwt {
  exp?: number;
  sub?: string;
  nombreUsuario?: string;
  rol?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
  ) {}

  /** Llama al backend y, si es correcto, guarda el token y los datos del usuario. */
  login(nombreUsuario: string, contrasena: string): Observable<RespuestaLogin> {
    return this.http
      .post<RespuestaLogin>(`${API_URL}/auth/login`, { nombreUsuario, contrasena })
      .pipe(
        tap((respuesta) => {
          localStorage.setItem(CLAVE_TOKEN, respuesta.access_token);
          localStorage.setItem(CLAVE_USUARIO, JSON.stringify(respuesta.usuario));
        }),
      );
  }

  obtenerToken(): string | null {
    return localStorage.getItem(CLAVE_TOKEN);
  }

  /**
   * Hay sesión activa solo si existe un token y su `exp` no ha vencido.
   * Un token malformado o expirado se descarta para no reutilizarlo.
   */
  estaAutenticado(): boolean {
    const token = this.obtenerToken();

    if (!token) {
      return false;
    }

    if (this.tokenExpirado(token)) {
      this.limpiarSesion();
      return false;
    }

    return true;
  }

  get usuario(): UsuarioSesion | null {
    const guardado = localStorage.getItem(CLAVE_USUARIO);
    if (!guardado) {
      return null;
    }

    try {
      return JSON.parse(guardado) as UsuarioSesion;
    } catch {
      return null;
    }
  }

  get rol(): string {
    const rol = this.usuario?.rol ?? '';
    // El alias histórico 'ADMIN' equivale a ADMINISTRADOR.
    return rol === 'ADMIN' ? 'ADMINISTRADOR' : rol;
  }

  /** Borra la sesión local sin navegar (usado por el interceptor). */
  limpiarSesion(): void {
    localStorage.removeItem(CLAVE_TOKEN);
    localStorage.removeItem(CLAVE_USUARIO);
  }

  /** Redirige al login indicando que la sesión expiró. */
  redirigirPorSesionExpirada(): void {
    this.limpiarSesion();
    void this.router.navigate(['/login'], {
      queryParams: { sesionExpirada: '1' },
    });
  }

  cerrarSesion(): void {
    this.limpiarSesion();
    void this.router.navigate(['/login']);
  }

  /** Decodifica el `exp` del JWT sin validar la firma (el backend lo hace). */
  private tokenExpirado(token: string): boolean {
    const payload = this.decodificarPayload(token);

    if (!payload || typeof payload.exp !== 'number') {
      return false;
    }

    return payload.exp * 1000 <= Date.now();
  }

  private decodificarPayload(token: string): PayloadJwt | null {
    const partes = token.split('.');
    if (partes.length !== 3) {
      return null;
    }

    try {
      const base64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
      const relleno = base64.padEnd(
        base64.length + ((4 - (base64.length % 4)) % 4),
        '=',
      );
      const json = decodeURIComponent(
        atob(relleno)
          .split('')
          .map((caracter) => `%${caracter.charCodeAt(0).toString(16).padStart(2, '0')}`)
          .join(''),
      );

      return JSON.parse(json) as PayloadJwt;
    } catch {
      return null;
    }
  }
}
