import PDFDocument from 'pdfkit';
import { Notificacion } from '../entities/notificacion.entity';

const AZUL = '#1e3a8a';
const GRIS = '#4b5563';
const TEXTO = '#111827';

/** Fecha larga en español a partir de una fecha ISO o Date. */
function fechaLarga(valor?: string | Date | null): string {
  if (!valor) {
    return '—';
  }

  const fecha =
    typeof valor === 'string' ? new Date(`${valor}T12:00:00`) : valor;
  if (Number.isNaN(fecha.getTime())) {
    return String(valor);
  }

  return fecha.toLocaleDateString('es-BO', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

/** Fecha y hora de emisión para la referencia del documento. */
function fechaHora(valor: Date): string {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return '—';
  }

  return fecha.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatearMonto(valor: number | string | null | undefined): string {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(2) : '0.00';
}

/**
 * Genera el PDF oficial de Notificación Municipal (GAMV), con encabezado
 * institucional, datos del difunto y su familiar titular, ubicación exacta,
 * liquidación en Bs. y UFV, plazo para regularizar y bloque de firmas/sello.
 */
export function generarNotificacionPdf(n: Notificacion): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 52,
    info: {
      Title: `${n.codigo_documento} — Notificación Municipal GAMV`,
      Author: 'Gobierno Autónomo Municipal de Vinto',
      Subject:
        'Primera / Segunda Notificación previa a la exhumación de un difunto',
    },
  });

  const partes: Buffer[] = [];
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });

  const izquierda = 52;
  const derecha = doc.page.width - 52;
  const anchoTexto = derecha - izquierda;

  // ---------- Encabezado institucional ----------
  doc.rect(0, 0, doc.page.width, 96).fill(AZUL);
  doc
    .fillColor('#ffffff')
    .font('Helvetica-Bold')
    .fontSize(13.5)
    .text('GOBIERNO AUTÓNOMO MUNICIPAL DE VINTO', izquierda, 26, {
      width: anchoTexto,
    });
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .text('Unidad de Recaudaciones — Cementerio Municipal', izquierda, 47);
  doc
    .fontSize(8.5)
    .text('Sistema de Catastro y Recaudación — Gestión 2026', izquierda, 63);

  let y = 116;
  const titulo =
    Number(n.numero_notificacion) === 2
      ? 'SEGUNDA NOTIFICACIÓN CONMINATORIA PREVIA A EXHUMACIÓN'
      : 'PRIMERA NOTIFICACIÓN MUNICIPAL PREVIA A EXHUMACIÓN';

  doc
    .fillColor(TEXTO)
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .text(titulo, izquierda, y, { width: anchoTexto, align: 'center' });

  y += 22;
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(GRIS)
    .text(`Ref.: ${n.codigo_documento}`, izquierda, y)
    .text(`Vinto, ${fechaHora(n.fecha_emision)}`, izquierda, y, {
      width: anchoTexto,
      align: 'right',
    });

  y += 10;
  doc
    .moveTo(izquierda, y)
    .lineTo(derecha, y)
    .lineWidth(0.7)
    .strokeColor(AZUL)
    .stroke();

  // ---------- Destinatario ----------
  y += 18;
  doc
    .fillColor(TEXTO)
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .text(`Sr(a). ${n.titular || 'Titular / Familiar responsable'}`, izquierda, y);
  y += 15;
  doc.font('Helvetica').fontSize(9.5).text('Presente.-', izquierda, y);

  // ---------- Cuerpo de la notificación ----------
  y += 20;
  const cuerpo =
    Number(n.numero_notificacion) === 2
      ? `En calidad de SEGUNDA Y ÚLTIMA NOTIFICACIÓN CONMINATORIA, y habiendo transcurrido el plazo otorgado en la Primera Notificación, se comunica a usted que el registro funerario del difunto ${n.difunto_nombre}, ubicado en ${n.bloque_codigo} — Fila ${n.fila}, Columna ${n.columna}, mantiene una deuda pendiente con el Cementerio Municipal de Vinto. Se le intima a regularizar la obligación descrita en el plazo máximo de quince (15) días calendario; en caso de no hacerlo, la Unidad de Recaudaciones dispondrá la exhumación del difunto y la reutilización del espacio conforme a la normativa municipal vigente.`
      : `De conformidad con la normativa municipal vigente en materia de administración de cementerios, se notifica a usted que el registro funerario del difunto ${n.difunto_nombre}, ubicado en ${n.bloque_codigo} — Fila ${n.fila}, Columna ${n.columna}, presenta una deuda pendiente por concepto de uso y mantenimiento del espacio. Se le concede un plazo de quince (15) días calendario, computables desde la recepción de la presente, para apersonarse a la Unidad de Recaudaciones del GAM Vinto y regularizar la obligación.`;

  doc
    .font('Helvetica')
    .fontSize(9.8)
    .fillColor(TEXTO)
    .text(cuerpo, izquierda, y, { width: anchoTexto, align: 'justify' });

  y = doc.y + 16;

  // ---------- Datos del registro ----------
  const seccion = (texto: string) => {
    doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(10).text(texto, izquierda, y);
    y += 14;
  };

  const campo = (etiqueta: string, valor: string) => {
    doc
      .fillColor(GRIS)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(etiqueta, izquierda, y, { width: 130 });
    doc
      .fillColor(TEXTO)
      .font('Helvetica')
      .fontSize(9)
      .text(valor || '—', izquierda + 138, y, { width: anchoTexto - 138 });
    y = Math.max(doc.y, y + 13) + 4;

    doc
      .moveTo(izquierda, y - 2)
      .lineTo(derecha, y - 2)
      .lineWidth(0.2)
      .strokeColor('#e5e7eb')
      .stroke();
  };

  seccion('DATOS DEL REGISTRO FUNERARIO');
  campo('Difunto', n.difunto_nombre);
  campo('Cédula de identidad', n.difunto_cedula || 'Sin registro');
  campo('Familiar / Titular', n.titular || 'Sin registro');
  campo('Teléfono de contacto', n.telefono_titular || 'Sin registro');
  campo(
    'Ubicación exacta',
    `${n.bloque_codigo} — Fila ${n.fila}, Columna ${n.columna}`,
  );
  campo('Tipo de espacio', n.tipo_espacio || 'Nicho');

  y += 6;
  seccion('LIQUIDACIÓN DE LA DEUDA');

  doc
    .fillColor(TEXTO)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('MONTO ADEUDADO', izquierda, y, { width: anchoTexto - 120 })
    .text(`${formatearMonto(n.monto_adeudado_bs)} Bs.`, izquierda, y, {
      width: anchoTexto,
      align: 'right',
    });
  y += 16;
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor(GRIS)
    .text('EQUIVALENTE EN UFV', izquierda, y, { width: anchoTexto - 120 })
    .text(`${formatearMonto(n.monto_adeudado_ufv)} UFV`, izquierda, y, {
      width: anchoTexto,
      align: 'right',
    });
  y += 20;

  doc
    .fillColor(TEXTO)
    .font('Helvetica')
    .fontSize(9.8)
    .text(
      `Plazo límite para regularizar: ${fechaLarga(n.fecha_limite_regularizacion)}. El pago debe efectuarse en la Unidad de Recaudaciones del GAM Vinto, presentando la presente notificación y su cédula de identidad.`,
      izquierda,
      y,
      { width: anchoTexto, align: 'justify' },
    );

  y = doc.y + 14;
  if (n.observaciones) {
    doc
      .fillColor(GRIS)
      .font('Helvetica-Oblique')
      .fontSize(8.8)
      .text(`Observaciones: ${n.observaciones}`, izquierda, y, {
        width: anchoTexto,
      });
    y = doc.y + 12;
  }

  // ---------- Firmas y sello ----------
  const yFirmas = Math.max(y + 34, 640);
  doc
    .moveTo(izquierda, yFirmas)
    .lineTo(izquierda + 150, yFirmas)
    .moveTo(derecha - 150, yFirmas)
    .lineTo(derecha, yFirmas)
    .lineWidth(0.5)
    .strokeColor('#6b7280')
    .stroke();

  doc
    .fillColor(TEXTO)
    .font('Helvetica')
    .fontSize(8.5)
    .text('Funcionario de Recaudaciones', izquierda, yFirmas + 5, {
      width: 150,
      align: 'center',
    })
    .text('GAM Vinto', izquierda, yFirmas + 17, { width: 150, align: 'center' })
    .text('Encargado del Cementerio Municipal', derecha - 150, yFirmas + 5, {
      width: 150,
      align: 'center',
    })
    .text('Sello y firma', derecha - 150, yFirmas + 17, {
      width: 150,
      align: 'center',
    });

  doc
    .fontSize(7.3)
    .fillColor('#9ca3af')
    .text(
      `Documento oficial generado automáticamente por el Sistema de Catastro y Recaudación — GAM Vinto. Código: ${n.codigo_documento}.`,
      izquierda,
      doc.page.height - 46,
      { width: anchoTexto, align: 'center' },
    );

  doc.end();
  return listo;
}
