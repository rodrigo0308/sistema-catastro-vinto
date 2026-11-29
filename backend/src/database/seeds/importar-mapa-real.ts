/**
 * Importación cartográfica real — Sprint 6
 *
 * Cruza el mapa de Google Earth (Datos/*.kml) con la planilla de bloques y
 * mausoleos (Datos/*.xlsx) y sincroniza PostGIS:
 *
 *  1. `predio_nicho`: un registro lógico por sección (Bloque 3 - Norte y Sud
 *     comparten huella física, igual que el Bloque 4, las plantas del Bloque 5
 *     y las dos secciones de M.A-72).
 *  2. `nichos`: grilla filas x columnas en estado Libre para todo predio con
 *     dimensiones completas. Los mausoleos sin medidas solo guardan polígono.
 *     La planilla histórica trae las medidas invertidas: la columna "Filas" es
 *     el ancho del frente y la columna "Columnas" el fondo, por lo que aquí se
 *     guardan como (filas = Excel.Columnas, columnas = Excel.Filas).
 *  3. Las grillas ya cargadas se transponen una sola vez cuando no caben en
 *     las dimensiones corregidas, conservando difuntos y contratos.
 *  4. Bloques 3 y 4 pasan a Norte/Sud y el Bloque 5 se normaliza en plantas
 *     (PB/PA) y secciones con metadatos para agruparlas en el geovisor.
 *  3. Migra los registros de prueba del polígono ficticio `Bloque 5-B` hacia
 *     las primeras posiciones de `Bloque 5 - PB Frente` y elimina ese predio.
 *  4. Retira los predios sintéticos de los seeds anteriores.
 *
 * Uso:  npm run seed:mapa-real
 *       (o) npx ts-node src/database/seeds/importar-mapa-real.ts
 *
 * Es idempotente: los predios se actualizan por `codigo_lote`, los nichos
 * faltantes se completan y la migración solo corre si `Bloque 5-B` existe.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { Client } from 'pg';

const DB = {
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5433),
  user: process.env.DB_USER ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'supersecretpassword',
  database: process.env.DB_NAME ?? 'catastro_vinto',
};

const DIRECTORIO_DATOS = resolve(__dirname, '..', '..', '..', '..', 'Datos');

/** Predio ficticio de los sprints anteriores cuyos datos deben conservarse. */
const PREDIO_PRUEBAS = 'Bloque 5-B';
/** Destino de los registros de prueba (6 filas x 8 columnas). */
const PREDIO_DESTINO_PRUEBAS = 'Bloque 5 - PB Frente';
const COLUMNAS_DESTINO_PRUEBAS = 8;

type TipoPredio = 'Bloque' | 'Mausoleo';
type NivelBloque5 = 'PB' | 'PA';

/**
 * Códigos de la planilla que cambian de nombre en la base: los Bloques 3 y 4
 * se identifican por orientación (Norte/Sud) y las caras del Bloque 5 adoptan
 * el nombre de la sección del plano.
 */
const RENOMBRES: Record<string, string> = {
  'Bloque 3 - Anverso': 'Bloque 3 - Norte',
  'Bloque 3 - Reverso': 'Bloque 3 - Sud',
  'Bloque 4 - Anverso': 'Bloque 4 - Norte',
  'Bloque 4 - Reverso': 'Bloque 4 - Sud',
  'Bloque 5 - PB Anverso': 'Bloque 5 - PB F-NORTE',
  'Bloque 5 - PB Reverso': 'Bloque 5 - PB C-SUD',
  'Bloque 5C - PA (Lado Sud)': 'Bloque 5 - PA C-SUD',
  'Bloque 5F - PA (Lado Norte)': 'Bloque 5 - PA F-NORTE',
};

/** Planta y sección de cada cara del Bloque 5, usadas por la ventana flotante. */
const SECCIONES_BLOQUE_5: Record<
  string,
  { nivel: NivelBloque5; seccion: string }
> = {
  'Bloque 5 - PB Frente': { nivel: 'PB', seccion: 'Frente' },
  'Bloque 5 - PB F-NORTE': { nivel: 'PB', seccion: 'F-NORTE' },
  'Bloque 5 - PB C-SUD': { nivel: 'PB', seccion: 'C-SUD' },
  'Bloque 5 - PA Sección 1': { nivel: 'PA', seccion: 'Sección 1' },
  'Bloque 5 - PA Sección 2': { nivel: 'PA', seccion: 'Sección 2' },
  'Bloque 5 - PA F-NORTE': { nivel: 'PA', seccion: 'F-NORTE' },
  'Bloque 5 - PA C-SUD': { nivel: 'PA', seccion: 'C-SUD' },
  'Bloque 5 - PA Sección 3': { nivel: 'PA', seccion: 'Sección 3' },
  'Bloque 5 - PA Sección 4': { nivel: 'PA', seccion: 'Sección 4' },
};

interface MetadatosPredio {
  grupo: string | null;
  nivel: NivelBloque5 | null;
  seccion: string | null;
}

function metadatosPredio(codigo: string, tipo: TipoPredio): MetadatosPredio {
  if (tipo !== 'Bloque' || !/^Bloque\s*5/i.test(codigo.trim())) {
    return { grupo: null, nivel: null, seccion: null };
  }

  const seccion = SECCIONES_BLOQUE_5[codigo];
  return {
    grupo: 'Bloque 5',
    nivel: seccion?.nivel ?? null,
    seccion: seccion?.seccion ?? null,
  };
}

interface RegistroExcel {
  codigo: string;
  tipo: TipoPredio;
  familia: string | null;
  filas: number;
  columnas: number;
  observaciones: string | null;
}

interface PoligonoKml {
  nombre: string;
  anillo: number[][];
  centroLat: number;
  centroLng: number;
}

interface PredioImportado extends RegistroExcel {
  anillo: number[][];
  origenKml: string;
  metadatos: MetadatosPredio;
}

// ---------------------------------------------------------------------------
// Lectura del KML
// ---------------------------------------------------------------------------

function decodificarXml(texto: string): string {
  return texto
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Anillo exterior [lng, lat] de un placemark (descarta la altitud). */
function leerAnillo(xml: string): number[][] {
  const bloque = /<coordinates>([\s\S]*?)<\/coordinates>/i.exec(xml);
  if (!bloque) {
    return [];
  }

  const anillo: number[][] = [];
  for (const token of bloque[1].trim().split(/\s+/)) {
    const partes = token.split(',');
    if (partes.length < 2) {
      continue;
    }
    const lng = Number(partes[0]);
    const lat = Number(partes[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      continue;
    }
    anillo.push([lng, lat]);
  }

  const primero = anillo[0];
  const ultimo = anillo[anillo.length - 1];
  if (
    primero &&
    ultimo &&
    (primero[0] !== ultimo[0] || primero[1] !== ultimo[1])
  ) {
    anillo.push([...primero]);
  }

  return anillo;
}

function leerKml(ruta: string): PoligonoKml[] {
  const contenido = readFileSync(ruta, 'utf8');
  const placemarks = contenido.match(/<Placemark[\s\S]*?<\/Placemark>/gi) ?? [];
  const poligonos: PoligonoKml[] = [];

  for (const placemark of placemarks) {
    const nombre = /<name>([\s\S]*?)<\/name>/i.exec(placemark);
    const anillo = leerAnillo(placemark);
    if (!nombre || anillo.length < 4) {
      continue;
    }

    const latitudes = anillo.map(([, lat]) => lat);
    const longitudes = anillo.map(([lng]) => lng);

    poligonos.push({
      nombre: decodificarXml(nombre[1]).trim(),
      anillo,
      centroLat:
        latitudes.reduce((suma, valor) => suma + valor, 0) / latitudes.length,
      centroLng:
        longitudes.reduce((suma, valor) => suma + valor, 0) / longitudes.length,
    });
  }

  return poligonos;
}

/** KML más reciente de Datos/ (el mapa actualizado de Google Earth). */
function ubicarKml(): string {
  if (process.env.KML_PATH) {
    return resolve(process.env.KML_PATH);
  }

  const candidatos = readdirSync(DIRECTORIO_DATOS)
    .filter((archivo) => /\.kml$/i.test(archivo))
    .map((archivo) => join(DIRECTORIO_DATOS, archivo))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);

  if (candidatos.length === 0) {
    throw new Error(`No se encontró ningún archivo .kml en ${DIRECTORIO_DATOS}`);
  }

  return candidatos[0];
}

// ---------------------------------------------------------------------------
// Lectura del XLSX (ZIP + XML, sin dependencias externas)
// ---------------------------------------------------------------------------

/** Extrae las entradas de un archivo ZIP (xlsx es un contenedor ZIP). */
function leerZip(ruta: string): Map<string, Buffer> {
  const datos = readFileSync(ruta);
  let finDirectorio = -1;

  for (let i = datos.length - 22; i >= Math.max(0, datos.length - 65_558); i--) {
    if (datos.readUInt32LE(i) === 0x06054b50) {
      finDirectorio = i;
      break;
    }
  }

  if (finDirectorio < 0) {
    throw new Error(`${basename(ruta)} no es un archivo ZIP/XLSX válido.`);
  }

  const entradas = datos.readUInt16LE(finDirectorio + 10);
  let puntero = datos.readUInt32LE(finDirectorio + 16);
  const archivos = new Map<string, Buffer>();

  for (let i = 0; i < entradas; i++) {
    if (datos.readUInt32LE(puntero) !== 0x02014b50) {
      break;
    }

    const metodo = datos.readUInt16LE(puntero + 10);
    const comprimido = datos.readUInt32LE(puntero + 20);
    const largoNombre = datos.readUInt16LE(puntero + 28);
    const largoExtra = datos.readUInt16LE(puntero + 30);
    const largoComentario = datos.readUInt16LE(puntero + 32);
    const offsetLocal = datos.readUInt32LE(puntero + 42);
    const nombre = datos.toString(
      'utf8',
      puntero + 46,
      puntero + 46 + largoNombre,
    );

    const largoNombreLocal = datos.readUInt16LE(offsetLocal + 26);
    const largoExtraLocal = datos.readUInt16LE(offsetLocal + 28);
    const inicio = offsetLocal + 30 + largoNombreLocal + largoExtraLocal;
    const crudo = datos.subarray(inicio, inicio + comprimido);
    archivos.set(
      nombre,
      metodo === 0 ? Buffer.from(crudo) : inflateRawSync(crudo),
    );

    puntero += 46 + largoNombre + largoExtra + largoComentario;
  }

  return archivos;
}

function indexarColumnas(referencia: string): number {
  const letras = /^([A-Z]+)/i.exec(referencia)?.[1] ?? 'A';
  let indice = 0;
  for (const letra of letras.toUpperCase()) {
    indice = indice * 26 + (letra.charCodeAt(0) - 64);
  }
  return indice - 1;
}

/** Matriz de celdas (texto) de la primera hoja del libro. */
function leerPrimeraHoja(ruta: string): string[][] {
  const zip = leerZip(ruta);
  const hoja =
    zip.get('xl/worksheets/sheet1.xml') ??
    [...zip.entries()].find(([nombre]) =>
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(nombre),
    )?.[1];

  if (!hoja) {
    throw new Error(`${basename(ruta)} no contiene hojas de cálculo.`);
  }

  const compartidosXml = zip.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const compartidos = (
    compartidosXml.match(/<si>[\s\S]*?<\/si>/gi) ?? []
  ).map((cadena) =>
    decodificarXml(
      (cadena.match(/<t[^>]*>([\s\S]*?)<\/t>/gi) ?? [])
        .map((texto) => texto.replace(/<[^>]+>/g, ''))
        .join(''),
    ),
  );

  const filas: string[][] = [];
  const xmlHoja = hoja.toString('utf8');

  for (const fila of xmlHoja.match(/<row[^>]*>[\s\S]*?<\/row>/gi) ?? []) {
    const celdas: string[] = [];

    for (const celda of fila.match(/<c[^>]*>[\s\S]*?<\/c>/gi) ?? []) {
      const referencia = /r="([A-Z]+\d+)"/i.exec(celda)?.[1];
      if (!referencia) {
        continue;
      }

      const tipo = /t="([^"]+)"/i.exec(celda)?.[1];
      const valor = /<v>([\s\S]*?)<\/v>/i.exec(celda)?.[1];
      const enLinea = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/i.exec(celda)?.[1];

      let texto = '';
      if (tipo === 's' && valor !== undefined) {
        texto = compartidos[Number(valor)] ?? '';
      } else if (enLinea !== undefined) {
        texto = decodificarXml(enLinea);
      } else if (valor !== undefined) {
        texto = decodificarXml(valor);
      }

      celdas[indexarColumnas(referencia)] = texto.trim();
    }

    filas.push(celdas);
  }

  return filas;
}

function aNumeroEntero(valor: string | undefined): number {
  if (valor === undefined || valor.trim() === '') {
    return 0;
  }
  const numero = Number(String(valor).replace(',', '.'));
  return Number.isFinite(numero) ? Math.trunc(numero) : 0;
}

/** Texto de la planilla que no aporta dato (guion, vacío). */
function textoUtil(valor: string | undefined): string | null {
  const texto = (valor ?? '').replace(/\s+/g, ' ').trim();
  if (!texto || /^[-—–]+$/.test(texto)) {
    return null;
  }
  return texto;
}

/** Ubica la planilla de 86 registros (la que tiene la columna de códigos). */
function ubicarExcel(): { ruta: string; filas: string[][] } {
  const candidatos = process.env.XLSX_PATH
    ? [resolve(process.env.XLSX_PATH)]
    : readdirSync(DIRECTORIO_DATOS)
        .filter((archivo) => /\.xlsx$/i.test(archivo))
        .map((archivo) => join(DIRECTORIO_DATOS, archivo));

  for (const ruta of candidatos) {
    const filas = leerPrimeraHoja(ruta);
    const encabezado = (filas[0] ?? []).join(' ').toLowerCase();
    if (encabezado.includes('código') && encabezado.includes('filas')) {
      return { ruta, filas };
    }
  }

  throw new Error('No se encontró la planilla con columnas Código y Filas.');
}

function leerRegistros(ruta: string, filas: string[][]): RegistroExcel[] {
  const registros: RegistroExcel[] = [];

  for (const fila of filas.slice(1)) {
    const codigo = textoUtil(fila[1]);
    if (!codigo) {
      continue;
    }

    const tipoTexto = (fila[2] ?? '').toLowerCase();
    registros.push({
      codigo: RENOMBRES[codigo] ?? codigo,
      tipo: tipoTexto.startsWith('mausoleo') ? 'Mausoleo' : 'Bloque',
      familia: textoUtil(fila[3]),
      // La planilla rotula las medidas al revés: "Filas" es el ancho del
      // frente (columnas de la grilla) y "Columnas" el fondo (filas).
      filas: aNumeroEntero(fila[5]),
      columnas: aNumeroEntero(fila[4]),
      observaciones: textoUtil(fila[6]),
    });
  }

  if (registros.length === 0) {
    throw new Error(`La planilla ${basename(ruta)} no tiene registros.`);
  }

  return registros;
}

// ---------------------------------------------------------------------------
// Cruce KML <-> Excel
// ---------------------------------------------------------------------------

/** Clave de mausoleo: "M.A-66 A" y "M.A-66A" comparten la misma clave. */
function claveMausoleo(texto: string): string {
  const partes = /^(M\.[AN])-\s*(\d+)\s*([A-Z])?/i.exec(texto.trim());
  if (!partes) {
    return texto.trim().toUpperCase();
  }
  const letra = partes[3] ? partes[3].toUpperCase() : '';
  return `${partes[1].toUpperCase()}-${partes[2].padStart(2, '0')}${letra}`;
}

/** Código sin tildes, espacios ni signos, para comparar secciones. */
function normalizarCodigo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Secciones que comparten la huella física del Bloque 5 norte. */
const SECCIONES_BLOQUE_5_NORTE = new Set([
  'BLOQUE5PBFRENTE',
  'BLOQUE5PBFNORTE',
  'BLOQUE5PAFNORTE',
  'BLOQUE5PASECCION1',
  'BLOQUE5PASECCION2',
]);

/** Secciones que comparten la huella física del Bloque 5 sur. */
const SECCIONES_BLOQUE_5_SUR = new Set([
  'BLOQUE5PBCSUD',
  'BLOQUE5PACSUD',
  'BLOQUE5PASECCION3',
  'BLOQUE5PASECCION4',
]);

interface CruceResultado {
  predios: PredioImportado[];
  sinGeometria: RegistroExcel[];
  kmlSinPlanilla: PoligonoKml[];
  kmlDuplicados: PoligonoKml[];
  perimetro: string | null;
}

function cruzar(
  registros: RegistroExcel[],
  poligonos: PoligonoKml[],
): CruceResultado {
  const perimetro = poligonos.find(
    (poligono) => normalizarCodigo(poligono.nombre) === 'CEMENTERIODEVINTO',
  );

  const bloques = poligonos.filter((poligono) =>
    /^BLOQUE\s*-?\s*\d/i.test(poligono.nombre.trim()),
  );

  const bloque5 = bloques
    .filter((poligono) => /^BLOQUE\s*-?\s*5/i.test(poligono.nombre.trim()))
    .sort((a, b) => b.centroLat - a.centroLat);

  const geometriaBloque = (numero: number, codigo: string): PoligonoKml | null => {
    if (numero === 5) {
      const clave = normalizarCodigo(codigo);
      if (SECCIONES_BLOQUE_5_NORTE.has(clave)) {
        return bloque5[0] ?? null;
      }
      if (SECCIONES_BLOQUE_5_SUR.has(clave)) {
        return bloque5[1] ?? null;
      }
      return bloque5[0] ?? null;
    }

    return (
      bloques.find((poligono) =>
        new RegExp(`^BLOQUE\\s*-?\\s*${numero}(\\D|$)`, 'i').test(
          poligono.nombre.trim(),
        ),
      ) ?? null
    );
  };

  const mausoleosKml = poligonos.filter((poligono) =>
    /^M\.[AN]-/i.test(poligono.nombre.trim()),
  );

  const kmlDuplicados: PoligonoKml[] = [];
  const porClave = new Map<string, PoligonoKml>();
  for (const poligono of mausoleosKml) {
    const clave = claveMausoleo(poligono.nombre);
    if (porClave.has(clave)) {
      kmlDuplicados.push(poligono);
      continue;
    }
    porClave.set(clave, poligono);
  }

  const predios: PredioImportado[] = [];
  const sinGeometria: RegistroExcel[] = [];
  const usados = new Set<string>();

  for (const registro of registros) {
    let geometria: PoligonoKml | null = null;

    if (registro.tipo === 'Mausoleo') {
      const clave = claveMausoleo(registro.codigo);
      geometria = porClave.get(clave) ?? null;
      if (geometria) {
        usados.add(geometria.nombre);
      }
    } else {
      const numero = Number(/^BLOQUE\s*-?\s*(\d+)/i.exec(registro.codigo)?.[1]);
      if (Number.isFinite(numero)) {
        geometria = geometriaBloque(numero, registro.codigo);
        if (geometria) {
          usados.add(geometria.nombre);
        }
      }
    }

    if (!geometria) {
      sinGeometria.push(registro);
      continue;
    }

    predios.push({
      ...registro,
      anillo: geometria.anillo,
      origenKml: geometria.nombre,
      metadatos: metadatosPredio(registro.codigo, registro.tipo),
    });
  }

  // Mausoleos dibujados en el mapa que la planilla todavía no registra: se
  // conserva el polígono para no dejar huecos, pero sin inventar grilla.
  for (const poligono of mausoleosKml) {
    if (usados.has(poligono.nombre)) {
      continue;
    }
    if (kmlDuplicados.includes(poligono)) {
      continue;
    }

    predios.push({
      codigo: poligono.nombre.replace(/\s+/g, ' ').trim(),
      tipo: 'Mausoleo',
      familia: null,
      filas: 0,
      columnas: 0,
      observaciones: 'Polígono del KML sin registro en la planilla',
      anillo: poligono.anillo,
      origenKml: poligono.nombre,
      metadatos: { grupo: null, nivel: null, seccion: null },
    });
  }

  return {
    predios,
    sinGeometria,
    kmlSinPlanilla: mausoleosKml.filter(
      (poligono) => !usados.has(poligono.nombre) && !kmlDuplicados.includes(poligono),
    ),
    kmlDuplicados,
    perimetro: perimetro?.nombre ?? null,
  };
}

// ---------------------------------------------------------------------------
// Sincronización en PostGIS
// ---------------------------------------------------------------------------

function anilloGeoJson(anillo: number[][]): string {
  return JSON.stringify({ type: 'Polygon', coordinates: [anillo] });
}

/** Añade las columnas de catálogo si la base es anterior a este sprint. */
async function asegurarColumnas(client: Client): Promise<void> {
  await client.query(`
    ALTER TABLE predio_nicho
      ADD COLUMN IF NOT EXISTS tipo_espacio varchar(20) NOT NULL DEFAULT 'Bloque',
      ADD COLUMN IF NOT EXISTS familia_titular varchar(255),
      ADD COLUMN IF NOT EXISTS grupo varchar(50),
      ADD COLUMN IF NOT EXISTS nivel varchar(8),
      ADD COLUMN IF NOT EXISTS seccion varchar(60)
  `);
}

/** Aplica los cambios de nombre de los Bloques 3, 4 y de las caras del 5. */
async function renombrarPredios(
  client: Client,
): Promise<{ renombrados: string[]; omitidos: string[] }> {
  const renombrados: string[] = [];
  const omitidos: string[] = [];

  for (const [anterior, nuevo] of Object.entries(RENOMBRES)) {
    const { rowCount } = await client.query(
      'UPDATE predio_nicho SET codigo_lote = $2 WHERE codigo_lote = $1',
      [anterior, nuevo],
    );

    if ((rowCount ?? 0) > 0) {
      renombrados.push(`${anterior} -> ${nuevo}`);
      continue;
    }

    const { rows } = await client.query(
      'SELECT 1 FROM predio_nicho WHERE codigo_lote = $1',
      [anterior],
    );
    if (rows.length > 0) {
      omitidos.push(`${anterior} -> ${nuevo}`);
    }
  }

  return { renombrados, omitidos };
}

/**
 * Transpone una sola vez la grilla ya cargada cuando sus dimensiones no caben
 * en las medidas corregidas. Se hace en dos pasos (fila negativa y luego
 * intercambio) para no chocar con la restricción única (predio, fila, columna).
 * Conserva los difuntos y contratos porque el nicho no cambia de id.
 */
async function transponerGrilla(
  client: Client,
  predioId: string,
  filas: number,
  columnas: number,
): Promise<number> {
  if (filas <= 0 || columnas <= 0) {
    return 0;
  }

  const { rows } = await client.query<{
    max_fila: number | null;
    max_columna: number | null;
  }>(
    'SELECT max(fila) AS max_fila, max(columna) AS max_columna FROM nichos WHERE predio_id = $1',
    [predioId],
  );
  const maxFila = Number(rows[0]?.max_fila ?? 0);
  const maxColumna = Number(rows[0]?.max_columna ?? 0);

  if (maxFila <= filas && maxColumna <= columnas) {
    return 0;
  }

  await client.query('UPDATE nichos SET fila = -fila WHERE predio_id = $1', [
    predioId,
  ]);
  const { rowCount } = await client.query(
    'UPDATE nichos SET fila = columna, columna = -fila WHERE predio_id = $1',
    [predioId],
  );

  return rowCount ?? 0;
}

async function guardarPredio(
  client: Client,
  predio: PredioImportado,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO predio_nicho (codigo_lote, estado, poligono, tipo_espacio, familia_titular, grupo, nivel, seccion)
     VALUES ($1, 'Libre', ST_SetSRID(ST_GeomFromGeoJSON($2), 4326), $3, $4, $5, $6, $7)
     ON CONFLICT (codigo_lote) DO UPDATE
       SET poligono = EXCLUDED.poligono,
           tipo_espacio = EXCLUDED.tipo_espacio,
           familia_titular = EXCLUDED.familia_titular,
           grupo = EXCLUDED.grupo,
           nivel = EXCLUDED.nivel,
           seccion = EXCLUDED.seccion
     RETURNING id`,
    [
      predio.codigo,
      anilloGeoJson(predio.anillo),
      predio.tipo,
      predio.familia,
      predio.metadatos.grupo,
      predio.metadatos.nivel,
      predio.metadatos.seccion,
    ],
  );

  return rows[0].id;
}

/** Completa la grilla filas x columnas sin tocar los nichos ya ocupados. */
async function generarNichos(
  client: Client,
  predioId: string,
  filas: number,
  columnas: number,
  tipo: TipoPredio,
): Promise<number> {
  if (filas <= 0 || columnas <= 0) {
    return 0;
  }

  const { rowCount } = await client.query(
    `INSERT INTO nichos (predio_id, fila, columna, estado, tipo_espacio, es_perpetuo)
     SELECT $1, f, c, 'Libre', $2, true
       FROM generate_series(1, $3) AS f
       CROSS JOIN generate_series(1, $4) AS c
     ON CONFLICT (predio_id, fila, columna) DO NOTHING`,
    [predioId, tipo === 'Mausoleo' ? 'Mausoleo' : 'Nicho', filas, columnas],
  );

  return rowCount ?? 0;
}

/**
 * Mueve los difuntos/contratos del polígono ficticio a las primeras celdas
 * del bloque real y elimina el predio de prueba.
 */
async function migrarPredioDePruebas(
  client: Client,
  predioDestinoId: string,
): Promise<{ movidos: number; origen: string | null }> {
  const { rows: origenes } = await client.query<{ id: string; codigo_lote: string }>(
    `SELECT id, codigo_lote
       FROM predio_nicho
      WHERE lower(regexp_replace(codigo_lote, '[^a-zA-Z0-9]', '', 'g')) = 'bloque5b'
      LIMIT 1`,
  );

  const origen = origenes[0];
  if (!origen || origen.id === predioDestinoId) {
    return { movidos: 0, origen: null };
  }

  const { rows: conteo } = await client.query<{ total: string }>(
    'SELECT count(*)::text AS total FROM nichos WHERE predio_id = $1',
    [origen.id],
  );
  const total = Number(conteo[0]?.total ?? 0);

  if (total === 0) {
    await client.query('DELETE FROM predio_nicho WHERE id = $1', [origen.id]);
    return { movidos: 0, origen: origen.codigo_lote };
  }

  const filasNecesarias = Math.ceil(total / COLUMNAS_DESTINO_PRUEBAS);

  // Libera solo las celdas vacías del destino que recibirán la migración.
  await client.query(
    `DELETE FROM nichos
      WHERE predio_id = $1
        AND fila <= $2
        AND estado = 'Libre'
        AND nombre_difunto IS NULL
        AND apellido_difunto IS NULL
        AND nombres IS NULL
        AND apellido_paterno IS NULL
        AND solicitante IS NULL`,
    [predioDestinoId, filasNecesarias],
  );

  const { rowCount } = await client.query(
    `WITH origen AS (
       SELECT id, row_number() OVER (ORDER BY fila, columna) AS posicion
         FROM nichos
        WHERE predio_id = $1
     )
     UPDATE nichos n
        SET predio_id = $2,
            fila = ((origen.posicion - 1) / $3)::int + 1,
            columna = ((origen.posicion - 1) % $3)::int + 1
       FROM origen
      WHERE n.id = origen.id`,
    [origen.id, predioDestinoId, COLUMNAS_DESTINO_PRUEBAS],
  );

  await client.query('DELETE FROM predio_nicho WHERE id = $1', [origen.id]);

  return { movidos: rowCount ?? 0, origen: origen.codigo_lote };
}

/** Retira los predios sintéticos de los seeds anteriores (sin nichos). */
async function limpiarPrediosObsoletos(
  client: Client,
  codigosVigentes: string[],
): Promise<{ eliminados: string[]; conservados: string[] }> {
  const { rows } = await client.query<{ codigo_lote: string; nichos: string }>(
    `SELECT p.codigo_lote, count(n.id)::text AS nichos
       FROM predio_nicho p
       LEFT JOIN nichos n ON n.predio_id = p.id
      WHERE p.codigo_lote <> ALL($1::text[])
      GROUP BY p.codigo_lote`,
    [codigosVigentes],
  );

  const eliminados: string[] = [];
  const conservados: string[] = [];

  for (const fila of rows) {
    if (Number(fila.nichos) > 0) {
      conservados.push(fila.codigo_lote);
      continue;
    }
    await client.query('DELETE FROM predio_nicho WHERE codigo_lote = $1', [
      fila.codigo_lote,
    ]);
    eliminados.push(fila.codigo_lote);
  }

  return { eliminados, conservados };
}

// ---------------------------------------------------------------------------
// Ejecución
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const rutaKml = ubicarKml();
  const { ruta: rutaExcel, filas } = ubicarExcel();

  console.log(`KML:   ${rutaKml}`);
  console.log(`Excel: ${rutaExcel}`);

  const poligonos = leerKml(rutaKml);
  const registros = leerRegistros(rutaExcel, filas);
  const cruce = cruzar(registros, poligonos);

  console.log(`Placemarks en el KML: ${poligonos.length}`);
  console.log(`Registros en el Excel: ${registros.length}`);

  const client = new Client(DB);
  await client.connect();

  let prediosGuardados = 0;
  let nichosGenerados = 0;
  let nichosTranspuestos = 0;
  const sinDimensiones: string[] = [];
  const transpuestos: string[] = [];

  try {
    await client.query('BEGIN');
    await asegurarColumnas(client);

    const renombres = await renombrarPredios(client);

    const ids = new Map<string, string>();
    for (const predio of cruce.predios) {
      const id = await guardarPredio(client, predio);
      ids.set(predio.codigo, id);
      prediosGuardados += 1;

      const movidos = await transponerGrilla(
        client,
        id,
        predio.filas,
        predio.columnas,
      );
      if (movidos > 0) {
        nichosTranspuestos += movidos;
        transpuestos.push(predio.codigo);
      }

      nichosGenerados += await generarNichos(
        client,
        id,
        predio.filas,
        predio.columnas,
        predio.tipo,
      );

      if (predio.filas <= 0 || predio.columnas <= 0) {
        sinDimensiones.push(predio.codigo);
      }
    }

    const destino = ids.get(PREDIO_DESTINO_PRUEBAS);
    if (!destino) {
      throw new Error(
        `No se creó el predio destino "${PREDIO_DESTINO_PRUEBAS}".`,
      );
    }

    const migracion = await migrarPredioDePruebas(client, destino);
    const limpieza = await limpiarPrediosObsoletos(
      client,
      cruce.predios.map((predio) => predio.codigo),
    );

    await client.query('COMMIT');

    // ------------------------- Reporte final -------------------------
    const { rows: resumen } = await client.query<{
      predios: string;
      bloques: string;
      mausoleos: string;
      nichos: string;
    }>(
      `SELECT count(*)::text AS predios,
              count(*) FILTER (WHERE tipo_espacio = 'Bloque')::text AS bloques,
              count(*) FILTER (WHERE tipo_espacio = 'Mausoleo')::text AS mausoleos,
              (SELECT count(*)::text FROM nichos) AS nichos
         FROM predio_nicho`,
    );

    const total = resumen[0];
    console.log('\n================ REPORTE DE CARGA ================');
    console.log(`Perímetro KML:            ${cruce.perimetro ?? 'no encontrado'}`);
    console.log(`Predios en la base:       ${total.predios}`);
    console.log(`  Bloques (perpetuos):    ${total.bloques}`);
    console.log(`  Mausoleos:              ${total.mausoleos}`);
    console.log(`Nichos totales:           ${total.nichos}`);
    console.log(`Nichos generados ahora:   ${nichosGenerados}`);
    console.log(
      `Grillas transpuestas:     ${nichosTranspuestos} nichos (${transpuestos.length} predios)`,
    );
    console.log(
      `Renombrados:              ${renombres.renombrados.length} predios`,
    );
    console.log(
      `Renombres omitidos:       ${
        renombres.omitidos.length ? renombres.omitidos.join(', ') : 'ninguno'
      }`,
    );
    console.log(
      `Migración ${PREDIO_PRUEBAS}:  ${migracion.movidos} registros -> ${PREDIO_DESTINO_PRUEBAS}`,
    );
    console.log(
      `Predios obsoletos:        ${limpieza.eliminados.length} eliminados`,
    );
    if (limpieza.conservados.length > 0) {
      console.log(
        `Predios conservados con datos: ${limpieza.conservados.join(', ')}`,
      );
    }

    console.log('\nMausoleos sin medidas (solo polígono):');
    console.log(sinDimensiones.length ? `  ${sinDimensiones.join(', ')}` : '  ninguno');

    console.log('\nPolígonos del KML sin coincidencia en el Excel:');
    console.log(
      cruce.kmlSinPlanilla.length
        ? cruce.kmlSinPlanilla.map((poligono) => `  - ${poligono.nombre}`).join('\n')
        : '  ninguno',
    );

    console.log('\nNombres duplicados en el KML (segundo polígono omitido):');
    console.log(
      cruce.kmlDuplicados.length
        ? cruce.kmlDuplicados.map((poligono) => `  - ${poligono.nombre}`).join('\n')
        : '  ninguno',
    );

    console.log('\nRegistros del Excel sin polígono en el KML:');
    console.log(
      cruce.sinGeometria.length
        ? cruce.sinGeometria
            .map((registro) => `  - ${registro.codigo}`)
            .join('\n')
        : '  ninguno',
    );

    if (cruce.sinGeometria.length > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('Error al importar el mapa real:', error);
  process.exit(1);
});
