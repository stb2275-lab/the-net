// Word and PDF output for packages and statements. Black text, plain headings, no decoration.
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType } from 'docx';
import PDFDocument from 'pdfkit';

export type Block = { t: 'title'; text: string } | { t: 'h'; text: string } | { t: 'p'; text: string } | { t: 'table'; rows: string[][] };

const black = '000000';
export async function toDocx(blocks: Block[]): Promise<Buffer> {
  const border = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
  const children = blocks.flatMap(b => {
    if (b.t === 'title') return [new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 240 }, children: [new TextRun({ text: b.text, bold: true, size: 36, color: black, font: 'Calibri' })] })];
    if (b.t === 'h') return [new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 }, children: [new TextRun({ text: b.text, bold: true, size: 26, color: black, font: 'Calibri' })] })];
    if (b.t === 'p') return b.text.split(/\n{2,}/).map(par => new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: par, size: 22, color: black, font: 'Calibri' })] }));
    return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: b.rows.map((r, i) => new TableRow({ children: r.map(c => new TableCell({
      borders: { top: border, bottom: border, left: border, right: border },
      children: [new Paragraph({ children: [new TextRun({ text: c, bold: i === 0, size: 20, color: black, font: 'Calibri' })] })] })) })) }), new Paragraph({ text: '' })];
  });
  return Packer.toBuffer(new Document({ sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children }] }));
}

export function toPdf(blocks: Block[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 72 });
    const parts: Buffer[] = [];
    doc.on('data', d => parts.push(d)); doc.on('end', () => resolve(Buffer.concat(parts))); doc.on('error', reject);
    doc.fillColor('#000000');
    for (const b of blocks) {
      if (b.t === 'title') doc.font('Helvetica-Bold').fontSize(18).text(b.text).moveDown(0.8);
      else if (b.t === 'h') doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).text(b.text).moveDown(0.3);
      else if (b.t === 'p') doc.font('Helvetica').fontSize(11).text(b.text, { lineGap: 2 }).moveDown(0.5);
      else {
        const cols = Math.max(...b.rows.map(r => r.length)); const w = (doc.page.width - 144) / cols;
        for (const [i, r] of b.rows.entries()) {
          const y = doc.y; let h = 0;
          doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
          r.forEach((c, j) => { h = Math.max(h, doc.heightOfString(c, { width: w - 8 })); });
          if (y + h + 8 > doc.page.height - 72) { doc.addPage(); }
          const y0 = doc.y;
          r.forEach((c, j) => { doc.text(c, 72 + j * w + 4, y0 + 4, { width: w - 8 }); doc.rect(72 + j * w, y0, w, h + 8).strokeColor('#999999').stroke(); });
          doc.x = 72; doc.y = y0 + h + 8;
        }
        doc.moveDown(0.6);
      }
    }
    doc.end();
  });
}
