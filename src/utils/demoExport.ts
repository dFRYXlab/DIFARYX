import { formatScientificTimestamp } from './scientificPresentation';

export type DemoExportFormat = 'pdf' | 'docx' | 'csv' | 'txt' | 'png' | 'md';

export type DemoExportSection = {
  heading: string;
  lines: Array<string | number | boolean | undefined | null>;
  /** Display layout only. Original section lines and scientific records retain their values. */
  table?: { headers: string[]; rows: string[][]; note?: string };
};

type DemoExportOptions = {
  filenameBase: string;
  title: string;
  sections: DemoExportSection[];
  csvRows?: Array<Record<string, string | number | boolean | undefined | null>>;
};

const mimeByFormat: Record<Exclude<DemoExportFormat, 'png'>, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown;charset=utf-8',
};

function cleanFilename(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 400);
}

export function buildTextReport(options: DemoExportOptions) {
  const body = options.sections
    .map((section) => {
      const lines = section.lines.filter((line) => line !== undefined && line !== null && String(line).trim() !== '');
      const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
      return [`## ${section.heading}`, '', ...(section.table ? [
        ...(section.table.note ? [section.table.note, ''] : []),
        `| ${section.table.headers.map(escape).join(' | ')} |`,
        `| ${section.table.headers.map(() => '---').join(' | ')} |`,
        ...section.table.rows.map(row => `| ${row.map(escape).join(' | ')} |`),
      ] : lines.flatMap(line => [String(line), '']))].join('\n');
    })
    .join('\n\n');

  return `# ${options.title}\n\nDIFARYX report export\n\nGenerated ${formatScientificTimestamp(new Date().toISOString())}\n\n${body}\n`;
}

function buildCsv(options: DemoExportOptions) {
  const rows = options.csvRows ?? options.sections.flatMap((section) => section.lines.map((line) => ({
    section: section.heading,
    value: line ?? '',
  })));
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const escapeCell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [headers.join(','), ...rows.map((row) => headers.map((header) => escapeCell(row[header])).join(','))].join('\n');
}

export async function exportDemoArtifact(format: DemoExportFormat, options: DemoExportOptions): Promise<void> {
  const filenameBase = cleanFilename(options.filenameBase || options.title || 'difaryx-export');

  if (format === 'png') {
    exportDemoPng(filenameBase, options.title, options.sections);
    return;
  }

  if (format === 'pdf') {
    await exportDemoPdf(filenameBase, options.title, options.sections);
    return;
  }

  if (format === 'docx') {
    await exportDemoDocx(filenameBase, options.title, options.sections);
    return;
  }

  const content = format === 'csv' ? buildCsv(options) : buildTextReport(options);
  const blob = new Blob([content], { type: mimeByFormat[format] });
  downloadBlob(blob, `${filenameBase}.${format}`);
}

export async function buildDemoDocxBlob(title: string, sections: DemoExportSection[]): Promise<Blob> {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    HeadingLevel,
    BorderStyle,
    AlignmentType,
    Table, TableRow, TableCell, WidthType,
  } = await import('docx');

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  children.push(
    new Paragraph({
      children: [
        new TextRun({ text: 'DIFARYX', bold: true, size: 28, color: '1E40AF', font: 'Calibri' }),
      ],
      alignment: AlignmentType.LEFT,
      spacing: { after: 40 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Scientific Workflow Intelligence', size: 18, color: '64748B', font: 'Calibri' }),
      ],
      alignment: AlignmentType.LEFT,
      spacing: { after: 160 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: title, bold: true, size: 30, color: '0F172A', font: 'Calibri' }),
      ],
      heading: HeadingLevel.TITLE,
      spacing: { after: 60 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Generated ${formatScientificTimestamp(new Date().toISOString())}`, size: 18, color: '475569', font: 'Calibri' }),
      ],
      spacing: { after: 180 },
    }),
  );

  sections.forEach((section) => {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: section.heading, bold: true, size: 22, color: '1E40AF', font: 'Calibri' }),
        ],
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 200, after: 80 },
      }),
    );

    if (section.table) {
      const table = section.table;
      if (table.note) children.push(new Paragraph({ children: [new TextRun({ text: table.note, size: 20, font: 'Calibri' })], spacing: { after: 120 }, keepNext: true }));
      const widths = table.headers.map((_, index) => Math.floor(9638 * (index === 0 ? 0.4 : 0.6 / (table.headers.length - 1))));
      children.push(new Table({
        width: { size: 9638, type: WidthType.DXA }, columnWidths: widths,
        rows: [table.headers, ...table.rows].map((row, index) => new TableRow({ tableHeader: index === 0, cantSplit: true,
          children: row.map((cell, column) => new TableCell({ width: { size: widths[column], type: WidthType.DXA },
            margins: { top: 90, bottom: 90, left: 100, right: 100 },
            shading: index === 0 ? { fill: 'EFF6FF' } : undefined,
            children: [new Paragraph({ children: [new TextRun({ text: cell, bold: index === 0, size: 20, font: 'Calibri' })] })],
          })),
        })),
      }));
      return;
    }

    const validLines = section.lines.filter(
      (line) => line !== undefined && line !== null && String(line).trim() !== '',
    );

    if (validLines.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '—', size: 20, color: '94A3B8', font: 'Calibri' })],
          spacing: { after: 60 },
        }),
      );
    } else {
      validLines.forEach((line) => {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: String(line), size: 22, font: 'Calibri' })],
            spacing: { after: 80 }, widowControl: true,
          }),
        );
      });
    }
  });

  children.push(
    new Paragraph({
      spacing: { before: 280 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' } },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: 'Generated by DIFARYX — Scientific Workflow Intelligence',
          italics: true,
          size: 16,
          color: '94A3B8',
          font: 'Calibri',
        }),
      ],
      alignment: AlignmentType.CENTER,
      spacing: { before: 120 },
    }),
  );

  const doc = new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
  });

  return await Packer.toBlob(doc);
}

async function exportDemoDocx(filenameBase: string, title: string, sections: DemoExportSection[]): Promise<void> {
  const blob = await buildDemoDocxBlob(title, sections);
  downloadBlob(blob, `${filenameBase}.docx`);
}

async function exportDemoPdf(filenameBase: string, title: string, sections: DemoExportSection[]): Promise<void> {
  const pdf = await buildDemoPdf(title, sections);
  pdf.save(`${filenameBase}.pdf`);
}

export async function buildDemoPdf(title: string, sections: DemoExportSection[]) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const response = await fetch(`${import.meta.env.BASE_URL ?? '/'}fonts/Inter-variable.ttf`);
  if (!response.ok) throw new Error('The report font could not be loaded. Retry the export.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let font = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) font += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  pdf.addFileToVFS('Inter.ttf', btoa(font));
  pdf.addFont('Inter.ttf', 'Inter', 'normal');
  pdf.addFont('Inter.ttf', 'Inter', 'bold');
  const margin = 18;
  const pageWidth = 210;
  const pageHeight = 297;
  const contentWidth = pageWidth - margin * 2;
  const bottom = pageHeight - margin;
  let y = margin;

  const addPageIfNeeded = (height: number) => {
    if (y + height <= bottom) return;
    pdf.addPage();
    y = margin;
  };

  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, pageWidth, 24, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('Inter', 'bold');
  pdf.setFontSize(15);
  pdf.text('DIFARYX', margin, 15);
  pdf.setFont('Inter', 'normal');
  pdf.setFontSize(8);
  pdf.text('Scientific Workflow Intelligence', pageWidth - margin, 15, { align: 'right' });

  y = 38;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('Inter', 'bold');
  pdf.setFontSize(17);
  const titleLines = pdf.splitTextToSize(title, contentWidth);
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 7;
  pdf.setTextColor(100, 116, 139);
  pdf.setFont('Inter', 'normal');
  pdf.setFontSize(8);
  pdf.text(`Generated ${formatScientificTimestamp(new Date().toISOString())}`, margin, y);
  y += 11;

  sections.forEach((section) => {
    pdf.setFont('Inter', 'normal'); pdf.setFontSize(10);
    const lines = section.lines
      .filter((line) => line !== undefined && line !== null && String(line).trim() !== '')
      .flatMap((line) => pdf.splitTextToSize(String(line), contentWidth - 4));
    addPageIfNeeded(18);

    pdf.setFillColor(239, 246, 255);
    pdf.rect(margin, y - 4.5, contentWidth, 7, 'F');
    pdf.setTextColor(30, 64, 175);
    pdf.setFont('Inter', 'bold');
    pdf.setFontSize(10);
    pdf.text(section.heading, margin + 3, y);
    y += 7;

    pdf.setTextColor(51, 65, 85);
    pdf.setFont('Inter', 'normal');
    pdf.setFontSize(10);
    if (section.table) {
      const table = section.table;
      const widths = table.headers.map((_, index) => contentWidth * (index === 0 ? 0.4 : 0.6 / (table.headers.length - 1)));
      if (table.note) {
        const noteLines = pdf.splitTextToSize(table.note, contentWidth - 4);
        noteLines.forEach((line: string) => { addPageIfNeeded(5); pdf.text(line, margin + 2, y); y += 5; });
        y += 3;
      }
      const drawRow = (row: string[], header: boolean) => {
        pdf.setFont('Inter', header ? 'bold' : 'normal'); pdf.setFontSize(9);
        const cells = row.map((cell, index) => pdf.splitTextToSize(cell, widths[index] - 4) as string[]);
        const height = Math.max(...cells.map(cell => cell.length)) * 4.5 + 4;
        if (y + height > bottom) { pdf.addPage(); y = margin; if (!header) drawRow(table.headers, true); }
        pdf.setFont('Inter', header ? 'bold' : 'normal');
        if (header) { pdf.setFillColor(239, 246, 255); pdf.rect(margin, y - 3, contentWidth, height, 'F'); }
        let x = margin;
        cells.forEach((cell, index) => { pdf.text(cell, x + 2, y + 1); x += widths[index]; });
        y += height; pdf.setDrawColor(203, 213, 225); pdf.line(margin, y - 3, margin + contentWidth, y - 3);
      };
      drawRow(table.headers, true); table.rows.forEach(row => drawRow(row, false));
      y += 6;
      return;
    }
    lines.forEach((line) => {
      addPageIfNeeded(5);
      pdf.text(line, margin + 2, y);
      y += 5;
    });
    y += 6;
  });

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    pdf.setTextColor(148, 163, 184);
    pdf.setFont('Inter', 'normal');
    pdf.setFontSize(7);
    pdf.text('DIFARYX - Local report export', margin, pageHeight - 7);
    pdf.text(`${page} / ${pageCount}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  return pdf;
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;

  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    const metrics = context.measureText(testLine);
    if (metrics.width > maxWidth && line) {
      context.fillText(line, x, currentY);
      line = word;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    context.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

export function exportDemoPng(filenameBase: string, title: string, sections: DemoExportSection[]) {
  const width = 1500;
  const padding = 72;
  const contentWidth = width - padding * 2 - 20; // 20px extra left indent for body text
  const lineHeight = 26;

  // Pre-calculate required height
  let estimatedHeight = 180; // header space
  sections.forEach((section) => {
    estimatedHeight += 34; // heading
    section.lines.forEach((line) => {
      const text = String(line ?? '');
      if (!text.trim()) return;
      const words = text.split(/\s+/);
      let lineCount = 1;
      let currentLine = '';
      for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        // Approximate: 16px Arial ~9px per char average
        if (testLine.length * 9 > contentWidth && currentLine) {
          lineCount++;
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      estimatedHeight += lineCount * lineHeight;
    });
    estimatedHeight += 24; // section gap
  });
  estimatedHeight += 60; // bottom padding

  const height = Math.max(estimatedHeight, 500);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');

  if (!context) {
    const fallback = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f8fafc"/><text x="48" y="72" font-family="Arial" font-size="32" fill="#0f172a">${title}</text></svg>`;
    downloadBlob(new Blob([fallback], { type: 'image/svg+xml' }), `${cleanFilename(filenameBase)}.svg`);
    return;
  }

  // Background
  context.fillStyle = '#f8fafc';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#cbd5e1';
  context.lineWidth = 2;
  context.roundRect(40, 36, width - 80, height - 72, 18);
  context.fill();
  context.stroke();

  // Header
  context.fillStyle = '#1d4ed8';
  context.font = '700 24px Arial';
  context.fillText('DIFARYX', padding, 86);
  context.fillStyle = '#0f172a';
  context.font = '700 34px Arial';
  context.fillText(title, padding, 132);

  // Sections with word-wrapping
  let y = 184;
  sections.forEach((section) => {
    context.fillStyle = '#0f172a';
    context.font = '700 20px Arial';
    context.fillText(section.heading, padding, y);
    y += 34;
    context.fillStyle = '#475569';
    context.font = '16px Arial';
    section.lines.forEach((line) => {
      const text = String(line ?? '').trim();
      if (!text) return;
      y = wrapText(context, text, padding + 20, y, contentWidth, lineHeight);
    });
    y += 24;
  });

  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${cleanFilename(filenameBase)}.png`);
  }, 'image/png');
}
