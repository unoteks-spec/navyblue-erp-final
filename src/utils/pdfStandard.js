// Tüm PDF çıktıları için ortak görünüm standardı (Alfa Spor Giyim)
// Kullanım: pdfHeader → içerik → pdfFooters → doc.save(pdfFileName(...))

export const PDFX = {
  NAVY: [20, 33, 61],
  TEXT: [31, 41, 55],
  GRAY: [138, 147, 166],
  LINE: [217, 223, 235],
  ZEBRA: [243, 245, 250],
  WHITE: [255, 255, 255],
  COMPANY: 'ALFA SPOR GIYIM SAN. TIC. LTD. STI.',
};

export const trAscii = (str) => {
  if (str === null || str === undefined || str === '') return '';
  return String(str)
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G').replace(/ü/g, 'u').replace(/Ü/g, 'U')
    .replace(/ş/g, 's').replace(/Ş/g, 'S').replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O').replace(/ç/g, 'c').replace(/Ç/g, 'C');
};

// Üst başlık: firma adı, büyük başlık, sağda tarih (+ altında ek satır), alt çizgi.
// Dönüş: içeriğin başlayabileceği Y (mm)
export function pdfHeader(doc, { title, right, rightSub, sub, titleSize = 20 }) {
  const today = right === undefined ? new Date().toLocaleDateString('tr-TR') : right;
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...PDFX.GRAY);
  doc.text(PDFX.COMPANY, 14, 16);

  doc.setFontSize(titleSize); doc.setTextColor(...PDFX.NAVY);
  doc.text(trAscii(title), 14, 26);

  if (today) {
    doc.setFontSize(9); doc.setTextColor(...PDFX.NAVY);
    doc.text(String(today), 196, 16, { align: 'right' });
  }
  if (rightSub) {
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...PDFX.TEXT);
    doc.text(trAscii(rightSub), 196, 22, { align: 'right' });
  }
  let ruleY = 32;
  if (sub) {
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...PDFX.TEXT);
    doc.text(trAscii(sub), 14, 33);
    ruleY = 37;
  }
  doc.setDrawColor(...PDFX.LINE); doc.setLineWidth(0.3);
  doc.line(14, ruleY, 196, ruleY);
  return ruleY + 8;
}

// Her sayfanın altına: solda açıklama (yoksa firma adı), sağda "Sayfa x/y"
export function pdfFooters(doc, { left, pageWord = 'Sayfa' } = {}) {
  const pages = doc.getNumberOfPages();
  const H = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...PDFX.GRAY);
    doc.text(trAscii(left) || 'Alfa Spor Giyim', 14, H - 8);
    doc.text(`${pageWord} ${i}/${pages}`, 196, H - 8, { align: 'right' });
  }
}

// Standart tablo biçimi (jspdf-autotable seçeneklerine yayılır)
export const pdfTable = {
  theme: 'grid',
  styles: { font: 'Helvetica', fontSize: 9, textColor: PDFX.TEXT, lineColor: PDFX.LINE, lineWidth: 0.2, cellPadding: 2.5 },
  headStyles: { fillColor: PDFX.NAVY, textColor: PDFX.WHITE, fontSize: 8, fontStyle: 'bold' },
  alternateRowStyles: { fillColor: PDFX.ZEBRA },
  margin: { left: 14, right: 14 },
};

// Standart dosya adı: Alfa_<Konu>_<Parca>_<YYYY-MM-DD>.pdf
export function pdfFileName(topic, ...parts) {
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const clean = (s) => trAscii(s).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return ['Alfa', clean(topic), ...parts.map(clean).filter(Boolean), date].join('_') + '.pdf';
}
