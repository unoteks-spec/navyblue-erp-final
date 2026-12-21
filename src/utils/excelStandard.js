// Tüm Excel çıktıları için ortak görünüm standardı (Alfa Spor Giyim)
// Kullanım: setupSheet → addTitleBlock → tablo → styleHeaderRow / styleBodyRow / styleTotalRow → finishSheet → saveWorkbook
import { saveAs } from 'file-saver';

export const XL = {
  NAVY: 'FF14213D',
  WHITE: 'FFFFFFFF',
  INK: 'FF0B0F1A',
  TEXT: 'FF1F2937',
  GRAY: 'FF8A93A6',
  ZEBRA: 'FFF3F5FA',
  LINE: 'FFC3CAD9',
  FONT: 'Arial',
  COMPANY: 'ALFA SPOR GIYIM SAN. TIC. LTD. STI.',
  ROW_H: 18,
};

const thin = { style: 'thin', color: { argb: XL.LINE } };
export const gridBorder = { top: thin, bottom: thin, left: thin, right: thin };
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

// A4, kenar boşlukları, altbilgi (sayfa no + tarih), her sayfada tablo başlığı tekrarı
export function setupSheet(ws, { landscape = true } = {}) {
  ws.pageSetup = {
    ...(ws.pageSetup || {}),
    paperSize: 9,
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  ws.headerFooter = {
    oddFooter: '&L&"Arial,Regular"&8Alfa Spor Giyim&C&"Arial,Regular"&8Sayfa &P / &N&R&"Arial,Regular"&8&D',
  };
}

// Üst blok: 1. satır firma adı, 2. satır lacivert başlık şeridi.
// info: [[solEtiket, solDeger, sagMetin], ...] her biri ayrı satır. Dönüş: bir sonraki boş satır numarası
export function addTitleBlock(ws, { title, colCount, info = [] }) {
  ws.mergeCells(1, 1, 1, colCount);
  const firm = ws.getCell(1, 1);
  firm.value = XL.COMPANY;
  firm.font = { name: XL.FONT, size: 8, bold: true, color: { argb: XL.GRAY } };
  firm.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = XL.ROW_H;

  ws.mergeCells(2, 1, 2, colCount);
  const t = ws.getCell(2, 1);
  t.value = title;
  t.font = { name: XL.FONT, size: 14, bold: true, color: { argb: XL.WHITE } };
  t.fill = solid(XL.NAVY);
  t.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 28;

  let r = 3;
  info.forEach(([label, value, right]) => {
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 1).font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.GRAY } };
    if (value !== undefined && value !== null && value !== '') {
      ws.getCell(r, 2).value = value;
      ws.getCell(r, 2).font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.TEXT } };
      ws.getCell(r, 2).alignment = { horizontal: 'left', vertical: 'middle' };
    }
    if (right) {
      const c = ws.getCell(r, colCount);
      c.value = right;
      c.font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.TEXT } };
      c.alignment = { horizontal: 'right', vertical: 'middle' };
    }
    ws.getRow(r).height = XL.ROW_H;
    r += 1;
  });
  ws.getRow(r).height = 8; // araya küçük boşluk
  return r + 1;
}

// Tablo başlık satırı: lacivert zemin, beyaz kalın yazı
export function styleHeaderRow(row, { leftCols = 0, height = 22 } = {}) {
  row.height = height;
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.WHITE } };
    cell.fill = solid(XL.NAVY);
    cell.border = gridBorder;
    cell.alignment = { horizontal: col <= leftCols ? 'left' : 'center', vertical: 'middle', wrapText: true };
  });
}

// Veri satırı: ince çerçeve, dönüşümlü açık zemin
export function styleBodyRow(row, idx = 0, { leftCols = 0, size = 10, wrap = true, height } = {}) {
  if (height) row.height = height;
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: XL.FONT, size, color: { argb: XL.TEXT }, bold: cell.font?.bold };
    cell.border = gridBorder;
    if (idx % 2 === 1) cell.fill = solid(XL.ZEBRA);
    cell.alignment = { horizontal: col <= leftCols ? 'left' : 'center', vertical: 'middle', wrapText: wrap };
  });
}

// Toplam satırı: açık zemin, kalın lacivert yazı, üstte kalın çizgi
export function styleTotalRow(row, { leftCols = 0, size = 10, height = 22 } = {}) {
  row.height = height;
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: XL.FONT, size, bold: true, color: { argb: XL.NAVY } };
    cell.fill = solid(XL.ZEBRA);
    cell.border = { ...gridBorder, top: { style: 'medium', color: { argb: XL.NAVY } } };
    cell.alignment = { horizontal: col <= leftCols ? 'left' : 'center', vertical: 'middle' };
  });
}

// Tablo başlığı sabit kalsın, her yazdırılan sayfada tekrarlansın, filtre eklensin
export function finishSheet(ws, { headerRow, colCount, filter = false, freeze = true }) {
  ws.views = freeze ? [{ state: 'frozen', ySplit: headerRow, showGridLines: false }] : [{ showGridLines: false }];
  ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
  if (filter) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: colCount } };
  // Tüm dolu hücrelerde yazı tipini Arial yap (özel stil verilmemiş hücreler dahil)
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (!cell.font || cell.font.name !== XL.FONT) cell.font = { ...(cell.font || {}), name: XL.FONT, size: cell.font?.size || 10 };
    });
  });
}

const ascii = (s) => String(s || '')
  .replace(/ğ/g, 'g').replace(/Ğ/g, 'G').replace(/ü/g, 'u').replace(/Ü/g, 'U')
  .replace(/ş/g, 's').replace(/Ş/g, 'S').replace(/ı/g, 'i').replace(/İ/g, 'I')
  .replace(/ö/g, 'o').replace(/Ö/g, 'O').replace(/ç/g, 'c').replace(/Ç/g, 'C')
  .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// Standart dosya adı: Alfa_<Konu>_<Parca>_<YYYY-MM-DD>.xlsx
export function excelFileName(topic, ...parts) {
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return ['Alfa', ascii(topic), ...parts.map(ascii).filter(Boolean), date].join('_') + '.xlsx';
}

export async function saveWorkbook(wb, topic, ...parts) {
  const buffer = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), excelFileName(topic, ...parts));
}
