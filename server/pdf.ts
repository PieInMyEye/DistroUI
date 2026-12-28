/**
 * Lightweight pure-TypeScript PDF and SVG document generators for synthetic preview files.
 * Produces standards-compliant single-page PDFs (valid xref table) so browser PDF viewers
 * render crisp, readable document previews without external native libraries.
 */

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLine(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export interface PdfSpec {
  title: string;
  subtitle: string;
  metaLines: string[];
  bodyLines: string[];
  footer: string;
}

export function generateSimplePdf(spec: PdfSpec): Buffer {
  const commands: string[] = [];

  // Subtle top accent bar
  commands.push('0.00 0.40 0.80 rg');
  commands.push('54 748 487 4 re f');

  // Header label
  commands.push('BT');
  commands.push('0.43 0.43 0.45 rg');
  commands.push('/F1 9 Tf');
  commands.push('54 726 Td');
  commands.push(`(${escapePdfText(spec.subtitle.toUpperCase())}) Tj`);
  commands.push('ET');

  // Title
  commands.push('BT');
  commands.push('0.11 0.11 0.12 rg');
  commands.push('/F2 17 Tf');
  commands.push('54 700 Td');
  const titleLines = wrapLine(spec.title, 54).slice(0, 2);
  titleLines.forEach((line, i) => {
    if (i > 0) commands.push('0 -21 Td');
    commands.push(`(${escapePdfText(line)}) Tj`);
  });
  commands.push('ET');

  let cursorY = 700 - titleLines.length * 21 - 12;

  // Divider line
  commands.push('0.88 0.88 0.88 RG 0.75 w');
  commands.push(`54 ${cursorY} m 541 ${cursorY} l S`);
  cursorY -= 22;

  // Metadata block
  commands.push('BT');
  commands.push('/F1 10 Tf');
  commands.push(`54 ${cursorY} Td`);
  for (const meta of spec.metaLines) {
    commands.push('0.26 0.26 0.27 rg');
    for (const wrapped of wrapLine(meta, 82)) {
      commands.push(`(${escapePdfText(wrapped)}) Tj`);
      commands.push('0 -15 Td');
      cursorY -= 15;
    }
  }
  commands.push('ET');

  cursorY -= 10;
  commands.push('0.88 0.88 0.88 RG 0.75 w');
  commands.push(`54 ${cursorY} m 541 ${cursorY} l S`);
  cursorY -= 24;

  // Body lines
  commands.push('BT');
  commands.push('0.15 0.15 0.16 rg');
  commands.push('/F1 10.5 Tf');
  commands.push(`54 ${cursorY} Td`);
  for (const raw of spec.bodyLines) {
    if (!raw.trim()) {
      commands.push('0 -12 Td');
      cursorY -= 12;
      continue;
    }
    for (const wrapped of wrapLine(raw, 80)) {
      if (cursorY < 80) break;
      commands.push(`(${escapePdfText(wrapped)}) Tj`);
      commands.push('0 -15.5 Td');
      cursorY -= 15.5;
    }
  }
  commands.push('ET');

  // Footer
  commands.push('0.88 0.88 0.88 RG 0.5 w');
  commands.push('54 58 m 541 58 l S');
  commands.push('BT');
  commands.push('0.45 0.45 0.47 rg');
  commands.push('/F1 8.5 Tf');
  commands.push('54 44 Td');
  commands.push(`(${escapePdfText(spec.footer)}) Tj`);
  commands.push('ET');

  const content = commands.join('\n') + '\n';
  const contentLen = Buffer.byteLength(content, 'latin1');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${contentLen} >>\nstream\n${content}endstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(body, 'latin1');
}

export interface LetterPageLine {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  words: { text: string; x: number; y: number; w: number; h: number }[];
}

export function renderPageSvg(opts: {
  widthPt: number;
  heightPt: number;
  letterNo: string;
  sheet: string;
  dateAd: string;
  lines: LetterPageLine[];
}): string {
  const { widthPt, heightPt, letterNo, sheet, dateAd, lines } = opts;
  const textEls = lines
    .map((line, i) => {
      const fontSize = i === 0 ? 18 : i === 1 ? 13 : 11.5;
      const weight = i <= 1 ? '700' : '400';
      const fill = i === 0 ? '#111827' : i === 1 ? '#0066cc' : '#1f2937';
      return `<text x="${line.x.toFixed(1)}" y="${(line.y + line.h * 0.82).toFixed(1)}" font-family="Helvetica, Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${escapeXml(line.text)}</text>`;
    })
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPt} ${heightPt}" width="${widthPt}" height="${heightPt}">
  <rect width="${widthPt}" height="${heightPt}" fill="#ffffff" />
  <rect x="48" y="36" width="${widthPt - 96}" height="4" fill="#0066cc" rx="1" />
  <text x="48" y="58" font-family="Helvetica, Arial, sans-serif" font-size="9.5" fill="#6b7280">${escapeXml(sheet)} · ${escapeXml(letterNo)} · ${escapeXml(dateAd)}</text>
  <line x1="48" y1="68" x2="${widthPt - 48}" y2="68" stroke="#e5e7eb" stroke-width="1" />
  ${textEls}
  <line x1="48" y1="${heightPt - 54}" x2="${widthPt - 48}" y2="${heightPt - 54}" stroke="#e5e7eb" stroke-width="1" />
  <text x="48" y="${heightPt - 36}" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#9ca3af">DistroBGC Correspondence Archive · Page 1</text>
</svg>`;
}
