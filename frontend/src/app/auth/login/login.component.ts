import { Component } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, CommonModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent {
  loginForm: FormGroup;
  cargando = false;
  error = '';

  constructor(
    private readonly fb: FormBuilder,
    private readonly authService: AuthService,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
  ) {
    // Inicializamos el formulario con validaciones obligatorias
    this.loginForm = this.fb.group({
      nombreUsuario: ['', Validators.required],
      contrasena: ['', Validators.required]
    });

    // Aviso enviado por el interceptor cuando el token expira o es inválido.
    if (this.route.snapshot.queryParamMap.get('sesionExpirada') === '1') {
      this.error = 'Su sesión expiró por inactividad. Inicie sesión nuevamente.';
    }
  }

  iniciarSesion(): void {
    if (this.loginForm.invalid) {
      this.error = 'Por favor, complete todos los campos.';
      return;
    }

    this.error = '';
    this.cargando = true;

    const { nombreUsuario, contrasena } = this.loginForm.value;

    this.authService.login(nombreUsuario, contrasena).subscribe({
      next: () => {
        this.cargando = false;
        this.router.navigate(['/dashboard/catastro']);
      },
      error: (err) => {
        this.cargando = false;

        if (err?.status === 429) {
          // El interceptor ya muestra la alerta de rate limiting.
          this.error =
            'Demasiados intentos de acceso. Espere un minuto antes de volver a intentarlo.';
          return;
        }

        this.error =
          err?.status === 401
            ? 'Acceso Denegado'
            : 'No se pudo conectar con el servidor. Verifique que el backend esté encendido.';
        alert(this.error);
      }
    });
  }
}
