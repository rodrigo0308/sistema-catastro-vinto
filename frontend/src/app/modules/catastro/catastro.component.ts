import { Component, AfterViewInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import {
  Observable,
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  forkJoin,
  merge,
  of,
  switchMap,
  takeUntil,
} from 'rxjs';
import * as L from 'leaflet';

const API_URL = 'http://localhost:3000';

/** Perímetro general del cementerio extraído de Datos/cementerio_vinto.geojson. */
const PERIMETRO_URL = 'assets/cementerio_perimetro.geojson';

/** Paleta de la máscara exterior: oscurece todo lo que queda fuera del cementerio. */
const MASCARA_COLOR = '#0f172a';

/** Suma años a una fecha ISO conservando el mismo día y mes. */
function sumarAniosFecha(fecha: string, anios: number): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec((fecha ?? '').trim());
  const plazo = Math.trunc(Number(anios));

  if (!partes || !Number.isFinite(plazo) || plazo < 1) {
    return null;
  }

  const anio = Number(partes[1]) + plazo;
  const mes = Number(partes[2]);
  const dia = Number(partes[3]);
  const ultimoDia = new Date(anio, mes, 0).getDate();
  const diaDestino = Math.min(dia, ultimoDia);

  return `${anio}-${String(mes).padStart(2, '0')}-${String(
    diaDestino,
  ).padStart(2, '0')}`;
}

/** DD/MM/YYYY para mostrar en pantalla. */
function formatearFechaCorta(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return `${dia}/${mes}/${anio}`;
}

type EstadoNicho = 'Libre' | 'Pendiente de Pago' | 'Ocupado' | 'Mora';

interface Nicho {
  id: string;
  predio_id: string;
  fila: number;
  columna: number;
  nombre_difunto: string | null;
  apellido_difunto: string | null;
  cedula_difunto?: string | null;
  solicitante: string | null;
  resolucion: string | null;
  estado: EstadoNicho;
  tipo_espacio: 'Nicho' | 'Mausoleo' | 'Camposanto' | null;
  plazo_anios: number | null;
  es_perpetuo: boolean;
  anio_vencimiento: number | null;
  fecha_defuncion?: string | null;
  fecha_vencimiento?: string | null;
  monto_contrato_bs: number | null;
  apellido_paterno?: string | null;
  apellido_materno?: string | null;
  nombres?: string | null;
  anio_defuncion?: number | null;
  telefono_solicitante?: string | null;
  sector_camposanto?: string | null;
  observaciones?: string | null;
}

/** Datos editables de una celda desde el geovisor. */
interface FormularioNicho {
  apellido_paterno: string;
  apellido_materno: string;
  nombres: string;
  cedula_difunto: string;
  fecha_defuncion: string;
  solicitante: string;
  telefono_solicitante: string;
  resolucion: string;
  tipo_espacio: 'Nicho' | 'Mausoleo' | 'Camposanto';
  estado: EstadoNicho;
  es_perpetuo: boolean;
  plazo_anios: number | null;
  monto_contrato_bs: number | null;
  sector_camposanto: string;
  observaciones: string;
}

/** Datos del bloque/mausoleo dibujado sobre el mapa. */
interface FormularioBloque {
  codigo_lote: string;
  filas: number;
  columnas: number;
  tipo: 'Mausoleo' | 'Perpetuo';
  familia_titular: string;
}

/** Notificación municipal emitida para el nicho seleccionado. */
interface NotificacionNicho {
  id: string;
  numero_notificacion: number;
  codigo_documento: string;
  fecha_emision: string;
  fecha_limite_regularizacion: string;
  monto_adeudado_bs: number;
  monto_adeudado_ufv: number;
  estado: 'EMITIDA' | 'REGULARIZADA' | 'VENCIDA';
  observaciones: string | null;
  excepcion_justificada: boolean;
}

interface PanelBloque {
  bloque: {
    id: string;
    codigo_lote: string;
    tipo_espacio?: 'Bloque' | 'Mausoleo' | null;
    familia_titular?: string | null;
    grupo?: string | null;
    nivel?: 'PB' | 'PA' | null;
    seccion?: string | null;
  };
  filas: number[];
  columnas: number[];
  nichos: Nicho[];
}

/** Sección del Bloque 5 dibujada a escala en la ventana flotante por pisos. */
interface SeccionBloque5 {
  id: string;
  codigo: string;
  nivel: 'PB' | 'PA';
  seccion: string;
  filas: number;
  columnas: number;
  /** Área del esquema CSS (frente, norte, sud, s1..s4). */
  area: string;
  tono: 'celeste' | 'ambar';
    /** Celdas de la miniatura proporcional (filas x columnas). */
  celdas: number[];
}

/**
 * Bloque 3 y Bloque 4 comparten huella poligonal: cada uno se dibuja como dos
 * caras (Norte y Sud) sobre el mismo terreno y el panel alterna entre ellas.
 */
interface CaraBloque {
  id: string;
  codigo: string;
  lado: 'Norte' | 'Sud';
  filas: number;
  columnas: number;
}

interface GrupoCaras {
  grupo: string;
  caras: CaraBloque[];
}

interface ResultadoBusqueda extends Nicho {
  codigo_lote: string;
  centro: { lat: number; lng: number };
  bounds: { minLat: number; minLng: number; maxLat: number; maxLng: number };
}

interface FilaMatriz {
  fila: number;
  celdas: Array<Nicho | null>;
}

@Component({
  selector: 'app-catastro',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './catastro.component.html',
  styleUrl: './catastro.component.css',
})
export class CatastroComponent implements AfterViewInit, OnDestroy {
  private map!: L.Map;
  private capaBloques?: L.GeoJSON;

  /**
   * Identidad visual de la cartografía: todos los bloques perpetuos comparten
   * el azul institucional y cada mausoleo familiar recibe un tono propio y
   * determinista para distinguirse de sus vecinos sobre el satélite.
   */
  private readonly AZUL_BLOQUE = '#2563EB';
  private readonly AZUL_BLOQUE_BORDE = '#1D4ED8';
  private readonly COLOR_SELECCION = '#FACC15';

  /** Paleta armónica de 14 tonos, todos legibles sobre imagen satelital. */
  private readonly PALETA_MAUSOLEOS = [
    '#F97316',
    '#10B981',
    '#8B5CF6',
    '#EF4444',
    '#14B8A6',
    '#F59E0B',
    '#6366F1',
    '#EC4899',
    '#84CC16',
    '#06B6D4',
    '#D946EF',
    '#F43F5E',
    '#0EA5E9',
    '#A855F7',
  ];

  private predioSeleccionado = '';

  // Buscador reactivo: lo que se escribe y lo que dispara el botón "Buscar"
  private readonly termino$ = new Subject<string>();
  private readonly busquedaManual$ = new Subject<string>();
  private readonly destruir$ = new Subject<void>();

  // Panel tipo Excel
  panelAbierto = false;
  panel: PanelBloque | null = null;
  matriz: FilaMatriz[] = [];
  cargandoPanel = false;
  errorPanel = '';
  celdaSeleccionada: Nicho | null = null;
  nichoResaltado: { fila: number; columna: number } | null = null;

  // Confirmación de pago en caja para celdas Pendiente de Pago o en Mora
  comprobanteCaja = '';
  confirmandoPago = false;
  errorConfirmacion = '';

  // Modal de edición de cualquier registro (nichos, mausoleos, camposantos)
  modalEdicionAbierto = false;
  formularioNicho: FormularioNicho = this.formularioNichoVacio();
  guardandoEdicion = false;
  errorEdicion = '';

  // Dibujo de un nuevo bloque/mausoleo sobre el mapa
  modoDibujo = false;
  puntosDibujo: L.LatLng[] = [];
  modalBloqueAbierto = false;
  formularioBloque: FormularioBloque = this.formularioBloqueVacio();
  guardandoBloque = false;
  errorBloque = '';
  private capaDibujo?: L.LayerGroup;

  // Ventana flotante del Bloque 5: esquema por plantas (PB / PA) y secciones
  ventanaBloque5Abierta = false;
  pisoActivo: 'PB' | 'PA' = 'PB';
  seccionesBloque5: SeccionBloque5[] = [];
  seccionActiva: SeccionBloque5 | null = null;
  panelSeccion: PanelBloque | null = null;
  matrizSeccion: FilaMatriz[] = [];
  cargandoSeccion = false;
  errorSeccion = '';
  celdaSeccion: Nicho | null = null;

  // Caras Norte / Sud de los Bloques 3 y 4 (comparten el mismo polígono)
  gruposCaras: GrupoCaras[] = [];
  grupoCarasSeleccionado: GrupoCaras | null = null;
  caraActiva: 'Norte' | 'Sud' = 'Norte';

  // Vista del panel: grilla tipo Excel o listado detallado de difuntos
  vistaPanel: 'GRILLA' | 'DIFUNTOS' = 'GRILLA';
  vistaSeccion: 'GRILLA' | 'DIFUNTOS' = 'GRILLA';
  busquedaDifuntos = '';
  busquedaDifuntosSeccion = '';

  // Orden de exhumación desde el detalle de un nicho ocupado
  modalExhumacionAbierto = false;
  motivoExhumacion = '';
  actaExhumacion = '';
  exhumando = false;
  errorExhumacion = '';

  // Notificaciones municipales (1ra y 2da) del nicho seleccionado
  notificacionesNicho: NotificacionNicho[] = [];
  cargandoNotificaciones = false;
  emitiendoNotificacion: number | null = null;
  errorNotificacion = '';
  justificacionExhumacion = '';

  /** Ubicación de cada sección dentro del esquema de su planta. */
  private readonly AREAS_BLOQUE_5: Record<string, string> = {
    'PB|Frente': 'frente',
    'PB|F-NORTE': 'norte',
    'PB|C-SUD': 'sud',
    'PA|Sección 1': 's1',
    'PA|Sección 2': 's2',
    'PA|F-NORTE': 'norte',
    'PA|C-SUD': 'sud',
    'PA|Sección 3': 's3',
    'PA|Sección 4': 's4',
  };

  // Arrastre de la ventana flotante dentro del contenedor del mapa
  arrastrando = false;
  panelPosicion: { left: number; top: number } | null = null;
  private arrastreOffset = { x: 0, y: 0 };
  private contenedorArrastre: HTMLElement | null = null;
  private panelArrastre: HTMLElement | null = null;

  // Buscador
  terminoBusqueda = '';
  resultados: ResultadoBusqueda[] = [];
  buscando = false;
  errorBusqueda = '';
  busquedaRealizada = false;

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly auth: AuthService,
  ) {
    // Búsqueda instantánea: 250 ms después de la última tecla y solo si el
    // término cambió. switchMap descarta respuestas obsoletas de consultas
    // anteriores. El botón "Buscar" consulta de inmediato (sin espera).
    merge(
      this.termino$.pipe(debounceTime(250), distinctUntilChanged()),
      this.busquedaManual$,
    )
      .pipe(
        switchMap((termino) => this.consultarDifuntos(termino)),
        takeUntil(this.destruir$),
      )
      .subscribe((data) => {
        if (!data) {
          return;
        }
        this.resultados = data;
        this.buscando = false;
        this.busquedaRealizada = true;
      });
  }

  ngAfterViewInit(): void {
    this.iniciarMapa();
    this.cargarCementerio();
    this.abrirDesdeQueryParams();
  }

  ngOnDestroy(): void {
    this.destruir$.next();
    this.destruir$.complete();
  }

  private iniciarMapa(): void {
    // Inicializamos el mapa centrado en el cementerio con restricciones de zoom
    this.map = L.map('mapa-catastro', {
      minZoom: 17, // Mantiene el cementerio siempre a la vista
      maxZoom: 20, // Permite acercarse lo suficiente como para leer los bloques
    }).setView([-17.408, -66.3055], 19);

    // Paneles: la máscara va sobre el satélite y bajo los bloques; el borde
    // del perímetro va por encima de los bloques para que siempre se lea.
    this.map.createPane('mascara-exterior');
    this.map.getPane('mascara-exterior')!.style.zIndex = '350';
    this.map.createPane('perimetro-borde');
    this.map.getPane('perimetro-borde')!.style.zIndex = '420';

    // Capa Satelital de Alta Resolución (ESRI). En Vinto solo existen baldosas
    // reales hasta el zoom 18, así que maxNativeZoom las escala hasta el 21
    // en lugar de mostrar cuadros grises al acercarse.
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxNativeZoom: 18,
        maxZoom: 21,
        attribution:
          'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
      },
    ).addTo(this.map);

    // Un clic en el mapa agrega un vértice en modo dibujo; si no, oculta el panel
    this.map.on('click', (evento: L.LeafletMouseEvent) => {
      if (this.modoDibujo) {
        this.agregarVertice(evento.latlng);
        return;
      }
      this.cerrarPanel();
    });
  }

  /**
   * Dibuja el perímetro del cementerio, la máscara exterior y los bloques.
   * Después encuadra el mapa con un fitBounds estricto sobre los bloques y
   * limita la navegación al entorno del cementerio (maxBounds).
   */
  private cargarCementerio(): void {
    forkJoin({
      perimetro: this.http.get<any>(PERIMETRO_URL),
      mapa: this.http.get<any>(`${API_URL}/catastro/mapa`),
    }).subscribe({
      next: ({ perimetro, mapa }) => {
        const anilloPerimetro = this.dibujarPerimetroYMascara(perimetro);
        this.dibujarBloques(mapa);

        // Encuadre estricto sobre los bloques del cementerio
        const bounds = this.capaBloques?.getBounds();
        if (bounds?.isValid()) {
          this.map.fitBounds(bounds, { padding: [15, 15], maxZoom: 20 });

          // Evita que el usuario se aleje navegando por el resto de la ciudad
          this.map.setMaxBounds(bounds.pad(0.75));
        } else if (anilloPerimetro?.isValid()) {
          this.map.fitBounds(anilloPerimetro, { padding: [15, 15], maxZoom: 20 });
          this.map.setMaxBounds(anilloPerimetro.pad(0.75));
        }

        // Si se llegó desde el registro, deja el bloque registrado a la vista
        if (this.predioSeleccionado) {
          this.enfocarBloque(this.predioSeleccionado);
        }
      },
      error: (err) =>
        console.error('Error al cargar el cementerio:', err),
    });
  }

  /**
   * Borde amarillo/blanco del perímetro general y polígono mundial con hueco
   * en dicho perímetro para oscurecer todo lo que queda fuera del cementerio.
   * Devuelve los límites del perímetro para usarlos como encuadre de respaldo.
   */
  private dibujarPerimetroYMascara(geojson: any): L.LatLngBounds {
    const feature = geojson?.features?.[0];
    const anillo: number[][] = feature?.geometry?.coordinates?.[0] ?? [];
    const hueco = anillo.map(([lng, lat]) => L.latLng(lat, lng));
    const limites = L.latLngBounds(hueco);

    if (hueco.length < 3) {
      return limites;
    }

    // Máscara mundial con hueco: solo el cementerio queda iluminado
    const mundo = [
      L.latLng(85, -180),
      L.latLng(85, 180),
      L.latLng(-85, 180),
      L.latLng(-85, -180),
    ];

    L.polygon([mundo, hueco], {
      pane: 'mascara-exterior',
      color: MASCARA_COLOR,
      weight: 0,
      fillColor: MASCARA_COLOR,
      fillOpacity: 0.35,
      interactive: false,
    }).addTo(this.map);

    // Contorno técnico: halo oscuro + línea blanca discontinua, sin relleno
    L.polygon(hueco, {
      pane: 'perimetro-borde',
      color: MASCARA_COLOR,
      weight: 5,
      opacity: 0.5,
      fill: false,
      interactive: false,
    }).addTo(this.map);

    L.polygon(hueco, {
      pane: 'perimetro-borde',
      color: '#ffffff',
      weight: 2.5,
      opacity: 1,
      dashArray: '8, 6',
      fill: false,
      interactive: false,
    }).addTo(this.map);

    return limites;
  }

  /**
   * Abre el bloque y resalta el nicho indicado por queryParams, para que al
   * volver del registro de difuntos se vea el nicho recién pintado.
   */
  private abrirDesdeQueryParams(): void {
    this.route.queryParamMap
      .pipe(takeUntil(this.destruir$))
      .subscribe((params) => {
        const predioId = params.get('predioId');
        if (!predioId) {
          return;
        }

        const fila = Number(params.get('fila'));
        const columna = Number(params.get('columna'));
        const resaltado =
          fila > 0 && columna > 0 ? { fila, columna } : undefined;

        this.abrirBloque(predioId, resaltado);
        this.enfocarBloque(predioId);
      });
  }

  /** Centra el mapa en el bloque indicado si ya está dibujado. */
  private enfocarBloque(predioId: string): void {
    const capas = this.capaBloques?.getLayers() ?? [];
    const capa = capas.find(
      (layer) => (layer as any)?.feature?.properties?.id === predioId,
    ) as L.Polygon | undefined;
    const bounds = capa?.getBounds();

    if (bounds?.isValid()) {
      this.map.flyToBounds(bounds, {
        padding: [40, 40],
        maxZoom: 20,
        duration: 0.8,
      });
    }
  }

  private esMausoleo(properties: any): boolean {
    return (properties?.tipo_espacio ?? '').toLowerCase() === 'mausoleo';
  }

  /** Color estable por código: un mausoleo conserva siempre el mismo tono. */
  private colorMausoleo(codigo: string): string {
    let hash = 0;
    for (const caracter of (codigo ?? '').toUpperCase()) {
      hash = (hash * 31 + caracter.charCodeAt(0)) % 1_000_000;
    }
    return this.PALETA_MAUSOLEOS[hash % this.PALETA_MAUSOLEOS.length];
  }

  /** Estilo base: azul único para bloques, tono propio para cada mausoleo. */
  private estiloPredio(properties: any): L.PathOptions {
    if (this.esMausoleo(properties)) {
      const color = this.colorMausoleo(properties?.codigo_lote ?? '');
      return { color, weight: 2, fillColor: color, fillOpacity: 0.45 };
    }

    return {
      color: this.AZUL_BLOQUE_BORDE,
      weight: 2,
      fillColor: this.AZUL_BLOQUE,
      fillOpacity: 0.32,
    };
  }

  /** Selección: conserva el color de la capa y suma borde amarillo grueso. */
  private estiloPredioSeleccionado(properties: any): L.PathOptions {
    return {
      ...this.estiloPredio(properties),
      color: this.COLOR_SELECCION,
      weight: 3.5,
      fillOpacity: 0.6,
    };
  }

  /**
   * Pinta los bloques en azul institucional y los mausoleos en colores
   * variados, resaltándolos en amarillo al pasar el mouse o al seleccionarlos.
   */
  private dibujarBloques(geojsonData: any): void {
    this.capaBloques?.remove();
    this.prepararSeccionesBloque5(geojsonData);
    this.prepararGruposCaras(geojsonData);

    this.capaBloques = L.geoJSON(geojsonData, {
      style: (feature) => this.estiloPredio(feature?.properties),
      onEachFeature: (feature, layer) => {
        const properties = feature.properties ?? {};
        const capa = layer as L.Path;
        const familia = properties.familia_titular
          ? `<br><small>${properties.familia_titular}</small>`
          : '';
        // Las caras compartidas se anuncian por bloque, no por polígono suelto.
        const grupoCaras = this.grupoCarasDe(properties);
        const titulo = grupoCaras
          ? `${grupoCaras.grupo} (Norte / Sud)`
          : (properties.codigo_lote ?? 'Bloque');
        const ayuda = this.esSeccionBloque5(properties)
          ? 'Haz clic para ver las plantas del Bloque 5'
          : grupoCaras
            ? 'Haz clic para elegir Lado Norte o Sud'
            : 'Haz clic para ver los nichos';

        layer.bindTooltip(
          `<b>${titulo}</b>${grupoCaras ? '' : familia}<br><small>${ayuda}</small>`,
          { sticky: true },
        );

        layer.on('mouseover', () => {
          capa.setStyle(this.estiloPredioSeleccionado(properties));
        });

        layer.on('mouseout', () => {
          capa.setStyle(
            this.predioSeleccionado === properties.id
              ? this.estiloPredioSeleccionado(properties)
              : this.estiloPredio(properties),
          );
        });

        layer.on('click', (evento: L.LeafletMouseEvent) => {
          // Evita que el clic llegue al mapa y cierre el panel recién abierto
          L.DomEvent.stopPropagation(evento);
          // El predio elegido se dibuja por encima del resto de las capas
          capa.bringToFront();

          // El Bloque 5 se explora por plantas y secciones, no como una sola
          // grilla: al tocar cualquiera de sus caras se abre la ventana por pisos.
          if (this.esSeccionBloque5(properties)) {
            this.abrirVentanaBloque5();
            return;
          }

          // Bloque 3 y Bloque 4 dibujan Norte y Sud sobre la misma huella: se
          // abre el selector de cara en lugar de la grilla del polígono tocado.
          const grupoCaras = this.grupoCarasDe(properties);
          if (grupoCaras) {
            this.abrirGrupoCaras(grupoCaras);
            return;
          }

          this.abrirBloque(properties.id);
        });
      },
    }).addTo(this.map);
  }

  /** Reaplica el resaltado amarillo solo al predio actualmente seleccionado. */
  private actualizarResaltadoBloques(): void {
    this.capaBloques?.eachLayer((layer) => {
      const properties = (layer as any)?.feature?.properties ?? {};
      (layer as L.Path).setStyle(
        properties.id && properties.id === this.predioSeleccionado
          ? this.estiloPredioSeleccionado(properties)
          : this.estiloPredio(properties),
      );
    });
  }

  /** Consulta los nichos de un bloque y abre la cuadrícula tipo Excel. */
  abrirBloque(
    predioId: string,
    resaltado?: { fila: number; columna: number },
  ): void {
    this.predioSeleccionado = predioId;
    // Si el predio pertenece a un bloque de caras, el panel muestra el selector
    // y queda marcada la cara correspondiente (Norte o Sud).
    this.grupoCarasSeleccionado = this.grupoPorPredioId(predioId);
    const cara = this.grupoCarasSeleccionado?.caras.find(
      (opcion) => opcion.id === predioId,
    );
    if (cara) {
      this.caraActiva = cara.lado;
    }
    this.actualizarResaltadoBloques();
    this.panelAbierto = true;
    this.cargandoPanel = true;
    this.errorPanel = '';
    this.celdaSeleccionada = null;
    this.nichoResaltado = resaltado ?? null;

    this.http
      .get<PanelBloque>(`${API_URL}/catastro/bloque/${predioId}/nichos`)
      .subscribe({
        next: (data) => {
          this.panel = data;
          this.matriz = data.filas.map((fila) => ({
            fila,
            celdas: data.columnas.map(
              (columna) =>
                data.nichos.find(
                  (nicho) =>
                    nicho.fila === fila && nicho.columna === columna,
                ) ?? null,
            ),
          }));

          if (resaltado) {
            this.celdaSeleccionada =
              data.nichos.find(
                (nicho) =>
                  nicho.fila === resaltado.fila &&
                  nicho.columna === resaltado.columna,
              ) ?? null;
          }

          this.cargandoPanel = false;
        },
        error: (err) => {
          console.error('Error al obtener los nichos del bloque:', err);
          this.errorPanel =
            'No se pudieron cargar los nichos de este bloque. Verifique la conexión con el servidor.';
          this.cargandoPanel = false;
        },
      });
  }

  /** Oculta limpiamente la ventana flotante y sus resaltados. */
  cerrarPanel(): void {
    this.predioSeleccionado = '';
    this.grupoCarasSeleccionado = null;
    this.actualizarResaltadoBloques();
    this.panelAbierto = false;
    this.panel = null;
    this.matriz = [];
    this.celdaSeleccionada = null;
    this.nichoResaltado = null;
    this.errorPanel = '';
    this.cargandoPanel = false;
  }

  // ---------- Bloques 3 y 4: caras Norte / Sud sobre la misma huella ----------

  /**
   * Agrupa las caras Norte y Sud de los Bloques 3 y 4 a partir del GeoJSON.
   * Cada cara conserva su id para consultar su propia grilla.
   */
  private prepararGruposCaras(geojsonData: any): void {
    const features: any[] = geojsonData?.features ?? [];
    const grupos = new Map<string, CaraBloque[]>();

    for (const feature of features) {
      const properties = feature?.properties ?? {};
      const partes = /^(Bloque\s*[34])\s*-\s*(Norte|Sud)$/i.exec(
        String(properties.codigo_lote ?? '').trim(),
      );

      if (!partes || this.esMausoleo(properties)) {
        continue;
      }

      const grupo = partes[1].replace(/\s+/g, ' ');
      const ladoLetra = partes[2].toLowerCase();
      const lado: 'Norte' | 'Sud' = ladoLetra === 'sud' ? 'Sud' : 'Norte';
      const caras = grupos.get(grupo) ?? [];

      caras.push({
        id: properties.id,
        codigo: properties.codigo_lote,
        lado,
        filas: Number(properties.filas) || 0,
        columnas: Number(properties.columnas) || 0,
      });
      grupos.set(grupo, caras);
    }

    this.gruposCaras = [...grupos.entries()]
      .map(([grupo, caras]) => ({
        grupo,
        caras: caras.sort((a, b) => (a.lado === b.lado ? 0 : a.lado === 'Norte' ? -1 : 1)),
      }))
      .sort((a, b) => a.grupo.localeCompare(b.grupo));

    if (
      this.grupoCarasSeleccionado &&
      !this.gruposCaras.some(
        (grupo) => grupo.grupo === this.grupoCarasSeleccionado?.grupo,
      )
    ) {
      this.grupoCarasSeleccionado = null;
    }
  }

  /** Grupo (Bloque 3 o 4) al que pertenece el polígono tocado. */
  private grupoCarasDe(properties: any): GrupoCaras | null {
    const partes = /^(Bloque\s*[34])\s*-\s*(Norte|Sud)$/i.exec(
      String(properties?.codigo_lote ?? '').trim(),
    );

    if (!partes) {
      return null;
    }

    const grupo = partes[1].replace(/\s+/g, ' ');
    return this.gruposCaras.find((opcion) => opcion.grupo === grupo) ?? null;
  }

  private grupoPorPredioId(predioId: string): GrupoCaras | null {
    return (
      this.gruposCaras.find((grupo) =>
        grupo.caras.some((cara) => cara.id === predioId),
      ) ?? null
    );
  }

  /** Abre el bloque de caras siempre en el Lado Norte. */
  private abrirGrupoCaras(grupo: GrupoCaras): void {
    const norte =
      grupo.caras.find((cara) => cara.lado === 'Norte') ?? grupo.caras[0];
    this.caraActiva = norte.lado;
    this.abrirBloque(norte.id);
  }

  // ---------- Lista de difuntos y órdenes de exhumación ----------

  /** Difuntos (nichos no libres) del bloque abierto, ya filtrados. */
  get difuntosPanel(): Nicho[] {
    return this.filtrarDifuntos(this.panel?.nichos ?? [], this.busquedaDifuntos);
  }

  /** Difuntos de la sección del Bloque 5 abierta, ya filtrados. */
  get difuntosSeccion(): Nicho[] {
    return this.filtrarDifuntos(
      this.panelSeccion?.nichos ?? [],
      this.busquedaDifuntosSeccion,
    );
  }

  private filtrarDifuntos(nichos: Nicho[], busqueda: string): Nicho[] {
    const termino = (busqueda ?? '').trim().toLowerCase();

    return nichos
      .filter((nicho) => nicho.estado !== 'Libre')
      .filter((nicho) => {
        if (!termino) {
          return true;
        }

        const texto = [
          nicho.nombre_difunto,
          nicho.apellido_difunto,
          nicho.apellido_paterno,
          nicho.apellido_materno,
          nicho.nombres,
          nicho.cedula_difunto,
          nicho.solicitante,
          nicho.telefono_solicitante,
          `F${nicho.fila}-C${nicho.columna}`,
          `fila ${nicho.fila} columna ${nicho.columna}`,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        return texto.includes(termino);
      })
      .sort((a, b) => a.fila - b.fila || a.columna - b.columna);
  }

  cambiarVistaPanel(vista: 'GRILLA' | 'DIFUNTOS'): void {
    this.vistaPanel = vista;
  }

  cambiarVistaSeccion(vista: 'GRILLA' | 'DIFUNTOS'): void {
    this.vistaSeccion = vista;
  }

  /** Código corto del nicho dentro del bloque (Nicho F-C). */
  etiquetaNicho(nicho: Nicho): string {
    return `F${nicho.fila}-C${nicho.columna}`;
  }

  /** Abre el registro del difunto desde la lista, para verlo o editarlo. */
  abrirEdicionDifunto(nicho: Nicho): void {
    this.seleccionarCelda(nicho);
    this.abrirEdicion(nicho);
  }

  /** Abre el modal de confirmación de la orden de exhumación. */
  abrirExhumacion(nicho: Nicho): void {
    if (nicho.estado === 'Libre') {
      return;
    }

    this.seleccionarCelda(nicho);
    this.motivoExhumacion = '';
    this.actaExhumacion = '';
    this.justificacionExhumacion = '';
    this.errorExhumacion = '';
    this.exhumando = false;
    this.modalExhumacionAbierto = true;
    this.cargarNotificaciones(nicho);
  }

  cerrarExhumacion(): void {
    this.modalExhumacionAbierto = false;
    this.exhumando = false;
    this.errorExhumacion = '';
  }

  /**
   * Registra la orden (el backend finaliza el contrato y libera el nicho en una
   * transacción) y refresca la grilla para que la celda quede en Libre.
   */
  confirmarExhumacion(): void {
    const nicho = this.celdaSeleccionada;

    if (!nicho) {
      return;
    }

    const motivo = this.motivoExhumacion.trim();
    if (motivo.length < 5) {
      this.errorExhumacion =
        'Indique el motivo de la exhumación (mínimo 5 caracteres).';
      return;
    }

    if (
      this.faltanNotificacionesExhumacion &&
      this.justificacionExhumacion.trim().length < 10 &&
      motivo.length < 20
    ) {
      this.errorExhumacion =
        'El nicho no cuenta con la 1ra y 2da notificación. Amplíe el motivo o registre una justificación (mínimo 10 caracteres).';
      return;
    }

    this.exhumando = true;
    this.errorExhumacion = '';

    this.http
      .post(`${API_URL}/catastro/nichos/${nicho.id}/exhumar`, {
        motivo,
        numero_acta: this.actaExhumacion.trim() || undefined,
        justificacion_sin_notificaciones:
          this.justificacionExhumacion.trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.exhumando = false;
          this.modalExhumacionAbierto = false;
          this.refrescarNicho(nicho);
        },
        error: (err) => {
          console.error('Error al registrar la exhumación:', err);
          this.exhumando = false;
          this.errorExhumacion =
            err?.error?.message ??
            'No se pudo registrar la exhumación. Verifique la conexión con el servidor.';
        },
      });
  }

  // ---------- Notificaciones municipales previas a la exhumación ----------

  /** Rol normalizado del funcionario autenticado. */
  private rolActual(): string {
    const rol = (this.auth.usuario?.rol ?? '').toUpperCase();
    return rol === 'ADMIN' ? 'ADMINISTRADOR' : rol;
  }

  /** Emitir notificaciones: Administrador y Recaudador. */
  get puedeGestionarNotificaciones(): boolean {
    const rol = this.rolActual();
    return rol === 'ADMINISTRADOR' || rol === 'RECAUDADOR';
  }

  /** Dibujar predios: Administrador y Catastro. */
  get puedeCrearBloque(): boolean {
    const rol = this.rolActual();
    return rol === 'ADMINISTRADOR' || rol === 'CATASTRO';
  }

  /** Notificación más reciente de ese número (1ra o 2da). */
  notificacionDe(numero: number): NotificacionNicho | null {
    return (
      this.notificacionesNicho
        .filter((notif) => notif.numero_notificacion === numero)
        .sort((a, b) =>
          a.fecha_emision < b.fecha_emision ? 1 : a.fecha_emision > b.fecha_emision ? -1 : 0,
        )[0] ?? null
    );
  }

  /** Badge del estado de notificación del nicho. */
  estadoNotificaciones(nicho: Nicho | null): string {
    if (!nicho || nicho.estado === 'Libre') {
      return 'Sin notificar';
    }
    if (this.notificacionDe(2)) {
      return '2da Notificación emitida';
    }
    if (this.notificacionDe(1)) {
      return '1ra Notificación emitida';
    }
    return 'Sin notificar';
  }

  /** Clase visual del badge de notificaciones. */
  claseNotificaciones(nicho: Nicho | null): string {
    if (this.notificacionDe(2)) {
      return 'notif-segunda';
    }
    if (this.notificacionDe(1)) {
      return 'notif-primera';
    }
    return 'notif-sin';
  }

  /** El nicho no tiene ambas notificaciones emitidas. */
  get faltanNotificacionesExhumacion(): boolean {
    return !this.notificacionDe(1) || !this.notificacionDe(2);
  }

  /** Historial de notificaciones del nicho seleccionado. */
  cargarNotificaciones(nicho: Nicho | null): void {
    if (!nicho?.id) {
      this.notificacionesNicho = [];
      return;
    }

    this.cargandoNotificaciones = true;
    this.errorNotificacion = '';

    this.http
      .get<NotificacionNicho[]>(`${API_URL}/notificaciones`, {
        params: { nichoId: nicho.id },
      })
      .subscribe({
        next: (datos) => {
          this.notificacionesNicho = datos ?? [];
          this.cargandoNotificaciones = false;
        },
        error: (err) => {
          console.error('Error al cargar las notificaciones:', err);
          this.notificacionesNicho = [];
          this.errorNotificacion =
            'No se pudo cargar el historial de notificaciones.';
          this.cargandoNotificaciones = false;
        },
      });
  }

  /** Emite la 1ra o 2da notificación con la liquidación actualizada. */
  emitirNotificacion(nicho: Nicho | null, numero: 1 | 2): void {
    if (!nicho || this.emitiendoNotificacion !== null) {
      return;
    }

    this.emitiendoNotificacion = numero;
    this.errorNotificacion = '';

    this.http
      .post(`${API_URL}/notificaciones/emitir`, {
        nichoId: nicho.id,
        numeroNotificacion: numero,
        diasPlazo: 15,
      })
      .subscribe({
        next: () => {
          this.emitiendoNotificacion = null;
          this.cargarNotificaciones(nicho);
        },
        error: (err) => {
          console.error('Error al emitir la notificación:', err);
          this.emitiendoNotificacion = null;
          this.errorNotificacion =
            err?.error?.message ??
            'No se pudo emitir la notificación. Verifique el estado del nicho.';
        },
      });
  }

  /** Descarga el PDF oficial de la notificación municipal. */
  descargarNotificacionPdf(notificacion: NotificacionNicho | null): void {
    if (!notificacion) {
      return;
    }

    this.http
      .get(`${API_URL}/notificaciones/${notificacion.id}/pdf`, {
        responseType: 'blob',
      })
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const enlace = document.createElement('a');
          enlace.href = url;
          enlace.download = `notificacion-${notificacion.codigo_documento}.pdf`;
          enlace.click();
          URL.revokeObjectURL(url);
        },
        error: (err) => {
          console.error('Error al descargar la notificación:', err);
          this.errorNotificacion =
            'No se pudo descargar el PDF de la notificación.';
        },
      });
  }

  /** Fecha legible para el historial y el PDF. */
  fechaNotificacion(valor: string | null | undefined): string {
    if (!valor) {
      return '—';
    }

    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(valor)
      ? new Date(`${valor}T12:00:00`)
      : new Date(valor);

    return Number.isNaN(fecha.getTime())
      ? String(valor)
      : fecha.toLocaleDateString('es-BO');
  }

  /** Alterna entre Lado Norte y Lado Sud recargando la grilla de esa cara. */
  cambiarCara(lado: 'Norte' | 'Sud'): void {
    const grupo = this.grupoCarasSeleccionado;

    if (!grupo || this.caraActiva === lado) {
      return;
    }

    const cara = grupo.caras.find((opcion) => opcion.lado === lado);
    if (!cara) {
      return;
    }

    this.caraActiva = lado;
    this.abrirBloque(cara.id);
  }

  // ---------- Ventana flotante del Bloque 5 (plantas y secciones) ----------

  /** Indica si el predio es una cara del grupo lógico Bloque 5. */
  private esSeccionBloque5(properties: any): boolean {
    return properties?.grupo === 'Bloque 5' && !this.esMausoleo(properties);
  }

  /** Secciones que se dibujan en la planta activa. */
  get seccionesPiso(): SeccionBloque5[] {
    return this.seccionesBloque5.filter(
      (seccion) => seccion.nivel === this.pisoActivo,
    );
  }

  /** Celdas de la miniatura proporcional de una sección. */
  private celdasMiniatura(filas: number, columnas: number): number[] {
    const total = Math.max(0, Math.trunc(filas * columnas));
    return Array.from({ length: total }, (_, indice) => indice);
  }

  /**
   * Arma el esquema por plantas con las caras del Bloque 5 que entrega el
   * GeoJSON (grupo, nivel, sección y dimensiones de la grilla).
   */
  private prepararSeccionesBloque5(geojsonData: any): void {
    const features: any[] = geojsonData?.features ?? [];

    this.seccionesBloque5 = features
      .filter((feature) => this.esSeccionBloque5(feature?.properties))
      .map((feature): SeccionBloque5 => {
        const properties = feature.properties;
        const nivel: 'PB' | 'PA' = properties.nivel === 'PA' ? 'PA' : 'PB';
        const seccion: string = properties.seccion ?? properties.codigo_lote;
        const filas = Number(properties.filas) || 0;
        const columnas = Number(properties.columnas) || 0;

        return {
          id: properties.id,
          codigo: properties.codigo_lote,
          nivel,
          seccion,
          filas,
          columnas,
          area: this.AREAS_BLOQUE_5[`${nivel}|${seccion}`] ?? 'frente',
          tono:
            seccion === 'F-NORTE' || seccion === 'C-SUD' ? 'ambar' : 'celeste',
          celdas: this.celdasMiniatura(filas, columnas),
        };
      })
      .sort((a, b) => a.codigo.localeCompare(b.codigo));

    const vigente = this.seccionActiva;
    if (vigente && !this.seccionesBloque5.some((s) => s.id === vigente.id)) {
      this.seccionActiva = null;
      this.panelSeccion = null;
      this.matrizSeccion = [];
      this.celdaSeccion = null;
    }
  }

  /** Abre la ventana por pisos del Bloque 5, siempre en Planta Baja. */
  abrirVentanaBloque5(): void {
    this.cerrarPanel();
    this.ventanaBloque5Abierta = true;
    this.pisoActivo = 'PB';
    this.seccionActiva = null;
    this.panelSeccion = null;
    this.matrizSeccion = [];
    this.celdaSeccion = null;
    this.cargandoSeccion = false;
    this.errorSeccion = '';
  }

  cerrarVentanaBloque5(): void {
    this.ventanaBloque5Abierta = false;
    this.seccionActiva = null;
    this.panelSeccion = null;
    this.matrizSeccion = [];
    this.celdaSeccion = null;
    this.celdaSeleccionada = null;
    this.nichoResaltado = null;
    this.cargandoSeccion = false;
    this.errorSeccion = '';
  }

  /** Cambia entre Planta Baja y Planta Alta sin cerrar la ventana. */
  cambiarPiso(piso: 'PB' | 'PA'): void {
    if (this.pisoActivo === piso) {
      return;
    }

    this.pisoActivo = piso;
    this.seccionActiva = null;
    this.panelSeccion = null;
    this.matrizSeccion = [];
    this.celdaSeccion = null;
    this.celdaSeleccionada = null;
    this.nichoResaltado = null;
    this.errorSeccion = '';
  }

  /** Despliega debajo del esquema la grilla de la sección elegida. */
  seleccionarSeccion(seccion: SeccionBloque5): void {
    this.seccionActiva = seccion;
    this.cargarSeccion(seccion);
  }

  /** Trae los nichos de una sección y arma su matriz filas x columnas. */
  private cargarSeccion(
    seccion: SeccionBloque5,
    resaltado?: { fila: number; columna: number },
  ): void {
    this.cargandoSeccion = true;
    this.errorSeccion = '';
    this.celdaSeccion = null;
    this.celdaSeleccionada = null;
    this.nichoResaltado = resaltado ?? null;

    this.http
      .get<PanelBloque>(`${API_URL}/catastro/bloque/${seccion.id}/nichos`)
      .subscribe({
        next: (data) => {
          this.panelSeccion = data;
          this.matrizSeccion = data.filas.map((fila) => ({
            fila,
            celdas: data.columnas.map(
              (columna) =>
                data.nichos.find(
                  (nicho) =>
                    nicho.fila === fila && nicho.columna === columna,
                ) ?? null,
            ),
          }));

          if (resaltado) {
            this.celdaSeccion =
              data.nichos.find(
                (nicho) =>
                  nicho.fila === resaltado.fila &&
                  nicho.columna === resaltado.columna,
              ) ?? null;
            this.celdaSeleccionada = this.celdaSeccion;
          }

          this.cargandoSeccion = false;
        },
        error: (err) => {
          console.error('Error al obtener los nichos de la sección:', err);
          this.errorSeccion =
            'No se pudieron cargar los nichos de esta sección. Verifique la conexión con el servidor.';
          this.cargandoSeccion = false;
        },
      });
  }

  /** Selecciona una celda dentro de la grilla de la sección abierta. */
  seleccionarCeldaSeccion(nicho: Nicho | null): void {
    this.seleccionarCelda(nicho);
    this.celdaSeccion = nicho;
  }

  /**
   * Recarga la vista de origen del nicho: la ventana por pisos si el nicho
   * pertenece a la sección abierta, o el panel flotante del bloque si no.
   */
  private refrescarNicho(nicho: Nicho): void {
    const resaltado = { fila: nicho.fila, columna: nicho.columna };
    const seccion = this.seccionActiva;

    if (this.ventanaBloque5Abierta && seccion && seccion.id === nicho.predio_id) {
      this.cargarSeccion(seccion, resaltado);
      return;
    }

    this.abrirBloque(nicho.predio_id, resaltado);
  }

  /** Inicia el arrastre de la ventana flotante desde su barra de título. */
  iniciarArrastre(evento: PointerEvent): void {
    if (evento.button !== 0) {
      return;
    }

    const cabecera = evento.currentTarget as HTMLElement;
    if ((evento.target as HTMLElement)?.closest('button')) {
      return;
    }

    const panel = cabecera.closest('.panel-nichos') as HTMLElement | null;
    const contenedor = cabecera.closest('.map-container') as HTMLElement | null;
    if (!panel || !contenedor) {
      return;
    }

    // El arrastre no debe llegar al mapa de Leaflet
    evento.preventDefault();
    evento.stopPropagation();

    const panelRect = panel.getBoundingClientRect();
    const contenedorRect = contenedor.getBoundingClientRect();

    this.panelPosicion = {
      left: panelRect.left - contenedorRect.left,
      top: panelRect.top - contenedorRect.top,
    };
    this.arrastreOffset = {
      x: evento.clientX - panelRect.left,
      y: evento.clientY - panelRect.top,
    };
    this.contenedorArrastre = contenedor;
    this.panelArrastre = panel;
    this.arrastrando = true;
    cabecera.setPointerCapture?.(evento.pointerId);
  }

  /** Mueve la ventana flotante, manteniéndola dentro del contenedor. */
  moverArrastre(evento: PointerEvent): void {
    if (
      !this.arrastrando ||
      !this.panelPosicion ||
      !this.contenedorArrastre ||
      !this.panelArrastre
    ) {
      return;
    }

    evento.preventDefault();
    evento.stopPropagation();

    const contenedorRect = this.contenedorArrastre.getBoundingClientRect();
    const panelRect = this.panelArrastre.getBoundingClientRect();
    const maxLeft = Math.max(0, contenedorRect.width - panelRect.width);
    const maxTop = Math.max(0, contenedorRect.height - panelRect.height);

    const left = Math.min(
      Math.max(
        0,
        evento.clientX - contenedorRect.left - this.arrastreOffset.x,
      ),
      maxLeft,
    );
    const top = Math.min(
      Math.max(
        0,
        evento.clientY - contenedorRect.top - this.arrastreOffset.y,
      ),
      maxTop,
    );

    this.panelPosicion = { left, top };
  }

  /** Suelta el puntero y deja la ventana en su nueva posición. */
  terminarArrastre(evento: PointerEvent): void {
    if (!this.arrastrando) {
      return;
    }

    evento.stopPropagation();
    (evento.currentTarget as HTMLElement).releasePointerCapture?.(
      evento.pointerId,
    );

    this.arrastrando = false;
    this.contenedorArrastre = null;
    this.panelArrastre = null;
  }

  seleccionarCelda(nicho: Nicho | null): void {
    this.celdaSeleccionada = nicho;
    this.comprobanteCaja = '';
    this.confirmandoPago = false;
    this.errorConfirmacion = '';
    this.cargarNotificaciones(nicho);
  }

  /**
   * Confirma el pago en caja de una celda Pendiente de Pago o en Mora: pasa a
   * Ocupado / Vigente y opcionalmente deja constancia del comprobante.
   */
  confirmarPagoEnCaja(nicho: Nicho): void {
    this.confirmandoPago = true;
    this.errorConfirmacion = '';
    const comprobante = this.comprobanteCaja.trim();

    this.http
      .patch(`${API_URL}/catastro/nichos/${nicho.id}/confirmar-pago`, {
        comprobante_caja: comprobante || undefined,
      })
      .subscribe({
        next: () => {
          this.confirmandoPago = false;
          this.comprobanteCaja = '';
          this.refrescarNicho(nicho);
        },
        error: (err) => {
          console.error('Error al confirmar el pago en caja:', err);
          this.confirmandoPago = false;
          this.errorConfirmacion =
            err?.error?.message ??
            'No se pudo confirmar el pago. Verifique la conexión con el servidor.';
        },
      });
  }

  /** Lleva al formulario de registro con el bloque y la celda elegidos. */
  irARegistro(nicho: Nicho): void {
    const bloque = this.panel?.bloque ?? this.panelSeccion?.bloque;
    if (!bloque) {
      return;
    }

    this.router.navigate(['/dashboard/registro'], {
      queryParams: {
        predioId: bloque.id,
        bloque: bloque.codigo_lote,
        fila: nicho.fila,
        columna: nicho.columna,
      },
    });
  }

  /** Navega al Módulo Tributario con los datos de la celda ocupada o en mora. */
  pagarMantenimiento(nicho: Nicho): void {
    const bloque = this.panel?.bloque ?? this.panelSeccion?.bloque;
    const codigo = bloque?.codigo_lote ?? 'Bloque';

    this.router.navigate(['/dashboard/recaudacion'], {
      queryParams: {
        modo: 'mantenimiento',
        difunto: this.nombreDifunto(nicho),
        solicitante: nicho.solicitante ?? '',
        ubicacion: `Bloque ${codigo} - Fila ${nicho.fila}, Columna ${nicho.columna}`,
        tipoEspacio: nicho.tipo_espacio ?? 'Nicho',
        esPerpetuo: nicho.es_perpetuo ? 'true' : 'false',
        estado: nicho.estado,
        nichoId: nicho.id,
      },
    });
  }

  /**
   * Nombre completo del difunto para ticket, PDF y queryParams. Evita repetir
   * los apellidos cuando `nombres` ya los incluye ("FERMINA VELIZ MAMANI").
   */
  nombreDifunto(nicho: Nicho | null): string {
    if (!nicho) {
      return '';
    }

    const limpiar = (valor?: string | null) =>
      (valor ?? '').replace(/\s+/g, ' ').trim();
    const sinTildes = (valor: string) =>
      valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    const nombres = limpiar(nicho.nombre_difunto) || limpiar(nicho.nombres);
    const apellidos =
      [limpiar(nicho.apellido_paterno), limpiar(nicho.apellido_materno)]
        .filter(Boolean)
        .join(' ') || limpiar(nicho.apellido_difunto);

    if (!nombres) {
      return apellidos || 'Sin registro';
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

  /** Régimen del espacio: perpetuo, plazo en años y fecha de vencimiento. */
  regimenNicho(nicho: Nicho | null): string {
    if (!nicho) {
      return 'Sin registro';
    }

    if (nicho.es_perpetuo) {
      return 'Perpetuo — sin vencimiento';
    }

    const plazo = Number(nicho.plazo_anios);
    const vencimiento = Number(nicho.anio_vencimiento);
    const partes: string[] = [];

    if (Number.isFinite(plazo) && plazo > 0) {
      partes.push(`${Math.trunc(plazo)} años`);
    }
    if (nicho.fecha_vencimiento) {
      partes.push(`vence el ${formatearFechaCorta(nicho.fecha_vencimiento)}`);
    } else if (Number.isFinite(vencimiento) && vencimiento > 0) {
      partes.push(`vence el año ${Math.trunc(vencimiento)}`);
    }

    return partes.length > 0 ? partes.join(' — ') : 'Sin plazo definido';
  }

  /** Fecha de entierro para mostrar: DD/MM/YYYY o el año histórico. */
  fechaNicho(nicho: Nicho | null): string {
    if (!nicho) {
      return '';
    }
    if (nicho.fecha_defuncion) {
      return formatearFechaCorta(nicho.fecha_defuncion);
    }
    return nicho.anio_defuncion ? String(nicho.anio_defuncion) : '';
  }

  /** El mantenimiento anual solo corresponde a mausoleos y perpetuos. */
  esMausoleoOPerpetuo(nicho: Nicho | null): boolean {
    return (
      !!nicho && (nicho.tipo_espacio === 'Mausoleo' || nicho.es_perpetuo === true)
    );
  }

  /** Subtítulo aclaratorio del tipo de espacio en el modal de edición. */
  descripcionTipoEspacio(tipo: string | null): string {
    if (tipo === 'Mausoleo') {
      return 'Mausoleo Familiar: terreno adquirido con construcción privada (sujeto a mantenimiento anual).';
    }
    if (tipo === 'Camposanto') {
      return 'Camposanto: sepultura individual en suelo natural.';
    }
    return 'Nicho en Bloque Municipal: compartimento en pabellón municipal.';
  }

  /** Vencimiento ISO calculado en la edición (mismo día y mes + plazo). */
  get fechaVencimientoEdicion(): string | null {
    if (this.formularioNicho.es_perpetuo) {
      return null;
    }

    return sumarAniosFecha(
      this.formularioNicho.fecha_defuncion,
      Number(this.formularioNicho.plazo_anios),
    );
  }

  /** Texto de pantalla del vencimiento en la edición. */
  get fechaVencimientoEdicionTexto(): string {
    if (this.formularioNicho.es_perpetuo) {
      return 'Sin vencimiento (Perpetuo)';
    }

    const fecha = this.fechaVencimientoEdicion;
    return fecha
      ? formatearFechaCorta(fecha)
      : 'Indique la fecha de defunción y el plazo';
  }

  esResaltado(nicho: Nicho | null): boolean {
    return (
      !!nicho &&
      !!this.nichoResaltado &&
      nicho.fila === this.nichoResaltado.fila &&
      nicho.columna === this.nichoResaltado.columna
    );
  }

  claseEstado(nicho: Nicho | null): string {
    if (!nicho) {
      return 'celda-vacia';
    }
    return `celda-${nicho.estado.toLowerCase().replace(/\s+/g, '-')}`;
  }

  letraEstado(nicho: Nicho | null): string {
    if (!nicho) {
      return '';
    }
    return nicho.estado.charAt(0).toUpperCase();
  }

  /** Texto del tooltip nativo al pasar el mouse sobre una celda. */
  descripcionNicho(nicho: Nicho | null): string {
    if (!nicho) {
      return 'Sin nicho registrado en esta posición';
    }

    const difunto =
      [nicho.nombre_difunto, nicho.apellido_difunto]
        .filter(Boolean)
        .join(' ')
        .trim() || 'Sin difunto registrado';

    const partes = [
      `Fila ${nicho.fila}, Columna ${nicho.columna} - ${nicho.estado}`,
      `Difunto: ${difunto}`,
    ];

    if (nicho.solicitante) {
      partes.push(`Solicitante: ${nicho.solicitante}`);
    }
    if (nicho.resolucion) {
      partes.push(`Resolución: ${nicho.resolucion}`);
    }

    return partes.join('\n');
  }

  /** Se dispara con cada tecla: alimenta el buscador reactivo. */
  onTerminoChange(termino: string): void {
    this.terminoBusqueda = termino ?? '';

    // Con menos de 2 letras la lista se limpia al instante, sin esperar.
    if (this.terminoBusqueda.trim().length < 2) {
      this.resultados = [];
      this.errorBusqueda = '';
      this.busquedaRealizada = false;
      this.buscando = false;
    }

    this.termino$.next(this.terminoBusqueda);
  }

  /** Botón "Buscar": consulta de inmediato, sin esperar el debounce. */
  buscar(): void {
    const termino = this.terminoBusqueda.trim();
    this.errorBusqueda = '';
    this.busquedaRealizada = false;

    if (termino.length < 2) {
      this.resultados = [];
      this.errorBusqueda = 'Ingrese al menos 2 letras del apellido o nombre.';
      return;
    }

    this.busquedaManual$.next(termino);
  }

  /** Consulta /catastro/buscar y normaliza el estado de carga y de error. */
  private consultarDifuntos(
    terminoCrudo: string,
  ): Observable<ResultadoBusqueda[] | null> {
    const termino = (terminoCrudo ?? '').trim();
    this.errorBusqueda = '';

    if (termino.length < 2) {
      this.resultados = [];
      this.buscando = false;
      this.busquedaRealizada = false;
      return of(null);
    }

    this.buscando = true;

    return this.http
      .get<ResultadoBusqueda[]>(`${API_URL}/catastro/buscar`, {
        params: { apellido: termino },
      })
      .pipe(
        catchError((err) => {
          console.error('Error en la búsqueda de difuntos:', err);
          this.resultados = [];
          this.buscando = false;
          this.errorBusqueda =
            'No se pudo realizar la búsqueda. Verifique la conexión con el servidor.';
          return of(null);
        }),
      );
  }

  /** Zoom al bloque del resultado, abre su cuadrícula y resalta el nicho. */
  seleccionarResultado(resultado: ResultadoBusqueda): void {
    this.resultados = [];
    this.busquedaRealizada = false;
    this.terminoBusqueda =
      resultado.apellido_difunto ?? resultado.nombre_difunto ?? '';

    const bounds = L.latLngBounds(
      [resultado.bounds.minLat, resultado.bounds.minLng],
      [resultado.bounds.maxLat, resultado.bounds.maxLng],
    );

    this.map.flyToBounds(bounds, {
      padding: [40, 40],
      maxZoom: 20,
      duration: 0.8,
    });

    this.abrirBloque(resultado.predio_id, {
      fila: resultado.fila,
      columna: resultado.columna,
    });
  }

  limpiarBusqueda(): void {
    this.terminoBusqueda = '';
    this.resultados = [];
    this.errorBusqueda = '';
    this.busquedaRealizada = false;
    this.buscando = false;
    this.termino$.next('');
  }

  etiquetaResultado(resultado: ResultadoBusqueda): string {
    return `${resultado.codigo_lote} - Fila ${resultado.fila}, Columna ${resultado.columna}`;
  }

  /** Formulario vacío para el modal de edición. */
  private formularioNichoVacio(): FormularioNicho {
    return {
      apellido_paterno: '',
      apellido_materno: '',
      nombres: '',
      cedula_difunto: '',
      fecha_defuncion: '',
      solicitante: '',
      telefono_solicitante: '',
      resolucion: '',
      tipo_espacio: 'Nicho',
      estado: 'Ocupado',
      es_perpetuo: false,
      plazo_anios: null,
      monto_contrato_bs: null,
      sector_camposanto: '',
      observaciones: '',
    };
  }

  private formularioBloqueVacio(): FormularioBloque {
    return {
      codigo_lote: '',
      filas: 1,
      columnas: 1,
      tipo: 'Mausoleo',
      familia_titular: '',
    };
  }

  private aNumero(valor: unknown): number | null {
    if (valor === null || valor === undefined || valor === ('' as unknown)) {
      return null;
    }
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : null;
  }

  // ---------- Edición de un registro desde el geovisor ----------

  abrirEdicion(nicho: Nicho): void {
    this.formularioNicho = {
      apellido_paterno: nicho.apellido_paterno ?? '',
      apellido_materno: nicho.apellido_materno ?? '',
      nombres: nicho.nombres ?? nicho.nombre_difunto ?? '',
      cedula_difunto: nicho.cedula_difunto ?? '',
      fecha_defuncion: nicho.fecha_defuncion ?? '',
      solicitante: nicho.solicitante ?? '',
      telefono_solicitante: nicho.telefono_solicitante ?? '',
      resolucion: nicho.resolucion ?? '',
      tipo_espacio: nicho.tipo_espacio ?? 'Nicho',
      estado: nicho.estado,
      es_perpetuo: nicho.es_perpetuo === true,
      plazo_anios: nicho.plazo_anios ?? null,
      monto_contrato_bs: nicho.monto_contrato_bs ?? null,
      sector_camposanto: nicho.sector_camposanto ?? '',
      observaciones: nicho.observaciones ?? '',
    };
    this.errorEdicion = '';
    this.guardandoEdicion = false;
    this.modalEdicionAbierto = true;
  }

  cerrarEdicion(): void {
    this.modalEdicionAbierto = false;
    this.guardandoEdicion = false;
    this.errorEdicion = '';
  }

  /** Guarda los cambios con PATCH /catastro/nichos/:id y refresca la grilla. */
  guardarEdicion(): void {
    const celda = this.celdaSeleccionada;
    if (!celda) {
      return;
    }

    const formulario = this.formularioNicho;

    if (!formulario.apellido_paterno.trim() && !formulario.nombres.trim()) {
      this.errorEdicion =
        'Ingrese al menos el apellido o los nombres del difunto.';
      return;
    }

    if (formulario.es_perpetuo && !formulario.resolucion.trim()) {
      this.errorEdicion =
        'La N° de Resolución Administrativa (RA.) es obligatoria para concesiones perpetuas.';
      return;
    }

    this.guardandoEdicion = true;
    this.errorEdicion = '';

    this.http
      .patch(`${API_URL}/catastro/nichos/${celda.id}`, {
        apellido_paterno: formulario.apellido_paterno.trim(),
        apellido_materno: formulario.apellido_materno.trim(),
        nombres: formulario.nombres.trim(),
        cedula_difunto: formulario.cedula_difunto.trim(),
        fecha_defuncion: formulario.fecha_defuncion || null,
        solicitante: formulario.solicitante.trim(),
        telefono_solicitante: formulario.telefono_solicitante.trim(),
        resolucion: formulario.es_perpetuo
          ? formulario.resolucion.trim()
          : null,
        tipo_espacio: formulario.tipo_espacio,
        estado: formulario.estado,
        es_perpetuo: formulario.es_perpetuo,
        plazo_anios: formulario.es_perpetuo
          ? null
          : this.aNumero(formulario.plazo_anios),
        monto_contrato_bs: this.aNumero(formulario.monto_contrato_bs),
        sector_camposanto: formulario.sector_camposanto.trim(),
        observaciones: formulario.observaciones.trim(),
      })
      .subscribe({
        next: () => {
          this.guardandoEdicion = false;
          this.modalEdicionAbierto = false;
          this.refrescarNicho(celda);
        },
        error: (err) => {
          console.error('Error al actualizar el registro:', err);
          this.guardandoEdicion = false;
          this.errorEdicion =
            err?.error?.message ??
            'No se pudo guardar el registro. Verifique los datos ingresados.';
        },
      });
  }

  // ---------- Dibujo de un nuevo bloque / mausoleo ----------

  /** Activa el modo de dibujo por clics sobre el mapa satelital. */
  activarDibujo(): void {
    if (!this.puedeCrearBloque) {
      return;
    }

    this.modalEdicionAbierto = false;
    this.cerrarPanel();

    this.modoDibujo = true;
    this.puntosDibujo = [];
    this.errorBloque = '';

    this.capaDibujo?.remove();
    this.capaDibujo = L.layerGroup().addTo(this.map);

    this.map.doubleClickZoom.disable();
    this.map.getContainer().style.cursor = 'crosshair';
  }

  private agregarVertice(latlng: L.LatLng): void {
    this.puntosDibujo.push(latlng);
    this.dibujarPreliminar();
  }

  /** Marcadores temporales, línea y polígono preliminar del dibujo. */
  private dibujarPreliminar(): void {
    if (!this.capaDibujo) {
      return;
    }

    this.capaDibujo.clearLayers();

    this.puntosDibujo.forEach((punto, indice) => {
      L.circleMarker(punto, {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#f97316',
        fillOpacity: 1,
      })
        .bindTooltip(`Vértice ${indice + 1}`, { direction: 'top' })
        .addTo(this.capaDibujo!);
    });

    if (this.puntosDibujo.length >= 2) {
      L.polyline(this.puntosDibujo, {
        color: '#f97316',
        weight: 3,
        dashArray: '6, 4',
      }).addTo(this.capaDibujo);
    }

    if (this.puntosDibujo.length >= 3) {
      L.polygon(this.puntosDibujo, {
        color: '#f97316',
        weight: 2,
        fillColor: '#fb923c',
        fillOpacity: 0.25,
      }).addTo(this.capaDibujo);
    }
  }

  finalizarPoligono(): void {
    if (this.puntosDibujo.length < 3) {
      this.errorBloque = 'Marque al menos 3 vértices sobre el mapa.';
      return;
    }

    this.formularioBloque = this.formularioBloqueVacio();
    this.errorBloque = '';
    this.modalBloqueAbierto = true;
  }

  cancelarDibujo(): void {
    this.modoDibujo = false;
    this.puntosDibujo = [];
    this.modalBloqueAbierto = false;
    this.guardandoBloque = false;
    this.errorBloque = '';
    this.capaDibujo?.clearLayers();
    this.capaDibujo?.remove();
    this.capaDibujo = undefined;

    if (this.map) {
      this.map.doubleClickZoom.enable();
      this.map.getContainer().style.cursor = '';
    }
  }

  /** Crea el bloque en el backend y recarga las capas GeoJSON del mapa. */
  guardarBloque(): void {
    const formulario = this.formularioBloque;
    const codigo = formulario.codigo_lote.trim();

    if (!codigo) {
      this.errorBloque = 'Ingrese el nombre o código del mausoleo/bloque.';
      return;
    }

    const filas = Math.trunc(Number(formulario.filas));
    const columnas = Math.trunc(Number(formulario.columnas));

    if (!Number.isFinite(filas) || filas < 1 || !Number.isFinite(columnas) || columnas < 1) {
      this.errorBloque = 'Indique al menos 1 fila y 1 columna.';
      return;
    }

    this.guardandoBloque = true;
    this.errorBloque = '';

    this.http
      .post<{ predio?: { id: string }; bloque?: { id: string } }>(
        `${API_URL}/catastro/predios`,
        {
          codigo_lote: codigo,
          tipo: formulario.tipo,
          familia_titular: formulario.familia_titular.trim() || undefined,
          filas,
          columnas,
          estado: 'Libre',
          poligono: {
            type: 'Polygon',
            coordinates: [
              this.puntosDibujo.map((punto) => [punto.lng, punto.lat]),
            ],
          },
        },
      )
      .subscribe({
        next: (respuesta) => {
          const predioId = respuesta?.predio?.id ?? respuesta?.bloque?.id;
          this.guardandoBloque = false;
          this.cancelarDibujo();
          this.recargarCapas(() => {
            if (!predioId) {
              return;
            }
            this.enfocarBloque(predioId);
            this.abrirBloque(predioId);
          });
        },
        error: (err) => {
          console.error('Error al crear el bloque:', err);
          this.guardandoBloque = false;
          this.errorBloque =
            err?.error?.message ??
            'No se pudo crear el bloque. Verifique el código y el polígono dibujado.';
        },
      });
  }

  /** Vuelve a pedir el GeoJSON de bloques y lo redibuja en el mapa. */
  private recargarCapas(alTerminar?: () => void): void {
    this.http.get<any>(`${API_URL}/catastro/mapa`).subscribe({
      next: (mapa) => {
        this.dibujarBloques(mapa);
        alTerminar?.();
      },
      error: (err) => {
        console.error('Error al recargar los bloques del mapa:', err);
      },
    });
  }
}
