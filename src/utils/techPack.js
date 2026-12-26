// Teknik dosya (Tech Pack) PDF üreticisi — Üretim Dosyası ve Koleksiyon ortak kullanır.
// Türkçe karakterler için public/fonts/LiberationSans-*.ttf yüklenir; yüklenemezse ASCII'ye düşer.
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PDFX, trAscii } from './pdfStandard';

const NAVY = PDFX.NAVY, TEXT = PDFX.TEXT, GRAY = PDFX.GRAY, LINE = PDFX.LINE, ZEBRA = PDFX.ZEBRA;
const arr = (v) => (Array.isArray(v) ? v : []);
const s = (v) => (v === null || v === undefined ? '' : String(v));

// ───────── Varsayılan içerikler (tech_pack alanı boşsa kullanılır) ─────────
export const DEFAULT_TESTS = [
  { test: 'Gramaj', standard: 'EN 12127', limit: 'Belirtilen gramaj ±%5' },
  { test: 'Yıkamada boyut değişimi', standard: 'ISO 6330 / ISO 5077', limit: 'En fazla ±%5' },
  { test: 'Dönme (may dönmesi)', standard: 'ISO 16322-2', limit: 'En fazla %5' },
  { test: 'Yıkama haslığı', standard: 'ISO 105-C06', limit: 'En az 4' },
  { test: 'Sürtme haslığı', standard: 'ISO 105-X12', limit: 'Kuru 4, yaş 3' },
  { test: 'Ter haslığı', standard: 'ISO 105-E04', limit: 'En az 4' },
  { test: 'Boncuklanma', standard: 'ISO 12945-2', limit: 'En az 3-4' },
  { test: 'Patlama mukavemeti', standard: 'ISO 13938-2', limit: 'En az 250 kPa' },
  { test: 'Azo boyar madde', standard: 'EN ISO 14362-1', limit: '30 mg/kg altı' },
  { test: 'Baskı dayanımı', standard: '5 yıkama, 30 °C', limit: 'Çatlama, soyulma yok' },
];
export const DEFAULT_SAMPLES = [
  { name: 'Prototip', size: '', date: '', decision: '' },
  { name: 'Fit numunesi', size: '', date: '', decision: '' },
  { name: 'Beden seti', size: '', date: '', decision: '' },
  { name: 'Üretim öncesi (PP)', size: '', date: '', decision: '' },
  { name: 'Sevkiyat (TOP)', size: '', date: '', decision: '' },
];
export const AQL_ROWS = [
  ['Kritik', '0', 'Kırık iğne, küf, yanlış elyaf bilgisi'],
  ['Majör', '2,5', 'Delik, leke, ton farkı, tolerans dışı ölçü'],
  ['Minör', '4,0', 'Uzun iplik ucu, hafif ütü izi'],
];

export const emptyTechPack = () => ({
  season: '', group: '', sample_size: '', decoration: '', rev: '00', rev_note: 'İlk yayın', prepared_by: '', contact: '',
  colors: [],            // { name, pantone }
  draw_front: '', draw_back: '',
  callouts: [],          // { code, area, desc }
  sewing: [],            // { code, op, machine, iso, stitch, seam, note }
  general_sewing_note: '',
  label_main: '', label_care: '', label_hangtag: '', label_barcode: '',
  pack_fold: '', pack_per_box: '', pack_assort: '', pack_box_note: '',
  tests: null,           // null → varsayılan liste
  samples: null,         // null → varsayılan liste
});

export const normalizeTechPack = (tp) => ({ ...emptyTechPack(), ...(tp || {}) });

// ───────── Yardımcılar ─────────
let fontCache = null;
const b64 = (buf) => {
  let bin = ''; const bytes = new Uint8Array(buf); const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
};
const loadFonts = async () => {
  if (fontCache) return fontCache;
  try {
    const [r, b] = await Promise.all([
      fetch('/fonts/LiberationSans-Regular.ttf').then(x => { if (!x.ok) throw new Error('font'); return x.arrayBuffer(); }),
      fetch('/fonts/LiberationSans-Bold.ttf').then(x => { if (!x.ok) throw new Error('font'); return x.arrayBuffer(); }),
    ]);
    fontCache = { regular: b64(r), bold: b64(b) };
  } catch (e) { fontCache = { regular: null, bold: null }; }
  return fontCache;
};

export const loadImageForPdf = async (url) => {
  if (!url) return null;
  if (typeof url === 'object' && url.dataUrl) return url;
  try {
    const blob = await (await fetch(url)).blob();
    const src = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const sc = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve({ dataUrl: c.toDataURL('image/jpeg', 0.85), w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  } catch (e) { return null; }
};

const fit = (doc, img, x, y, w, h) => {
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.rect(x, y, w, h);
  if (!img) return;
  const ratio = Math.min((w - 2) / img.w, (h - 2) / img.h);
  const iw = img.w * ratio, ih = img.h * ratio;
  doc.addImage(img.dataUrl, 'JPEG', x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
};

/*
  data = {
    title, code, customer, season, group, sizes[] (etiket), sample_size, fabric, decoration, fason,
    images: { front, back, draw_front, draw_back },        // URL
    colors: [{ name, pantone }],
    tp: techPack nesnesi,
    bom: [{ no?, material, spec, usage, qty, supplier }],   // otomatik + elle
    placements: [{ type, title, position, size, note, image }],
    sewing_text: [], packing_text: [], notes: [],
    chart: { customer, model_name, selected_sizes, measurements:[{tr,en,tol,values}] } | null,
    dist: { sizes: [label], rows: [{ name, values: [] }] } | null,
  }
*/
export async function buildTechPack(data) {
  const tp = normalizeTechPack(data.tp);
  const fonts = await loadFonts();
  const ok = !!fonts.regular;
  const T = (v) => (ok ? s(v) : trAscii(s(v)));
  const F = ok ? 'LS' : 'Helvetica';

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  if (ok) {
    doc.addFileToVFS('LiberationSans-Regular.ttf', fonts.regular);
    doc.addFileToVFS('LiberationSans-Bold.ttf', fonts.bold);
    doc.addFont('LiberationSans-Regular.ttf', 'LS', 'normal');
    doc.addFont('LiberationSans-Bold.ttf', 'LS', 'bold');
  }
  const font = (style = 'normal', size = 9, color = TEXT) => { doc.setFont(F, style); doc.setFontSize(size); doc.setTextColor(...color); };

  const imgs = {};
  await Promise.all(Object.entries(data.images || {}).map(async ([k, u]) => { imgs[k] = await loadImageForPdf(u); }));
  if (tp.draw_front && !imgs.draw_front) imgs.draw_front = await loadImageForPdf(tp.draw_front);
  if (tp.draw_back && !imgs.draw_back) imgs.draw_back = await loadImageForPdf(tp.draw_back);
  const placementImgs = await Promise.all(arr(data.placements).map(p => loadImageForPdf(p.image)));

  const brand = 'ALFA SPOR GİYİM';
  const styleLine = [data.code, data.title].filter(Boolean).join(' · ');
  const dateStr = new Date().toLocaleDateString('tr-TR');
  const pages = [];
  let y = 0;

  const newPage = (title) => {
    doc.addPage();
    pages.push(title);
    drawTop(title);
  };
  const drawTop = (title) => {
    font('bold', 15, NAVY); doc.text(T(title), 14, 18);
    font('normal', 8.5, GRAY); doc.text(T(styleLine), 196, 14, { align: 'right' });
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(14, 22, 196, 22);
    y = 30;
  };
  const ensure = (h, title) => { if (y + h > 280) newPage(title || 'devam'); };
  const label = (t, x, yy) => { font('bold', 7.5, GRAY); doc.text(T(t).toUpperCase(), x, yy); };
  const tbl = (opts) => autoTable(doc, {
    theme: 'grid',
    styles: { font: F, fontSize: 8.5, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2 },
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', font: F },
    alternateRowStyles: { fillColor: ZEBRA },
    margin: { left: 14, right: 14, top: 28 },
    ...opts,
  });
  const after = (gap = 8) => { y = doc.lastAutoTable.finalY + gap; };
  const para = (text, x, w, size = 9.5) => {
    font('normal', size, TEXT);
    const lines = doc.splitTextToSize(T(text), w);
    doc.text(lines, x, y); y += lines.length * (size * 0.45) + 2;
  };

  // ═════════ 1. KAPAK ═════════
  pages.push('Kapak ve stil özeti');
  font('bold', 8.5, GRAY); doc.text(T(`${brand} · Teknik dosya (tech pack)`), 14, 16);
  font('bold', 22, NAVY);
  const titleLines = doc.splitTextToSize(T(data.title || data.code || 'Model'), 120);
  doc.text(titleLines, 14, 28);
  let cy = 28 + titleLines.length * 9;
  font('normal', 9, GRAY); doc.text(T(`Rev. ${tp.rev || '00'} · ${dateStr}`), 14, cy); cy += 8;
  doc.setDrawColor(...LINE); doc.line(14, cy - 3, 120, cy - 3);

  // Ön / arka görsel
  fit(doc, imgs.front, 126, 36, 70, 82);
  font('bold', 7.5, GRAY); doc.text('ÖN', 126, 122);
  if (imgs.back) { fit(doc, imgs.back, 126, 126, 70, 56); doc.text('ARKA', 126, 186); }

  const infoY = Math.max(40, cy + 4);
  label('Stil bilgileri', 14, infoY);
  const info = [
    ['Müşteri', data.customer], ['Artikel / kod', data.code], ['Sezon', tp.season || data.season], ['Grup / kalıp', tp.group || data.group],
    ['Bedenler', arr(data.sizes).join(', ') + (tp.sample_size ? ` (numune bedeni ${tp.sample_size})` : '')],
    ['Ana kumaş', data.fabric], ['Süsleme', tp.decoration || data.decoration], ['Üretici / iletişim', [data.fason, tp.contact].filter(Boolean).join(' / ')],
  ].filter(r => s(r[1]).trim());
  tbl({
    startY: infoY + 3, body: info.map(r => [T(r[0]), T(r[1])]), theme: 'plain',
    styles: { font: F, fontSize: 9.5, textColor: TEXT, cellPadding: { top: 1.8, bottom: 1.8, left: 0, right: 3 } },
    alternateRowStyles: {},
    columnStyles: { 0: { cellWidth: 36, fontStyle: 'bold', textColor: GRAY, fontSize: 8 }, 1: { cellWidth: 70 } },
    margin: { left: 14, right: 90 },
  });
  y = Math.max(doc.lastAutoTable.finalY + 8, 130);

  // Renkler
  const colors = arr(tp.colors).length ? arr(tp.colors) : arr(data.colors);
  if (colors.length) {
    label('Renkler', 14, y); y += 4;
    colors.forEach((c, i) => {
      const x = 14 + (i % 3) * 37, yy = y + Math.floor(i / 3) * 12;
      doc.setDrawColor(...LINE); doc.rect(x, yy, 7, 7);
      font('bold', 9, NAVY); doc.text(T(c.name || '-'), x + 10, yy + 3);
      font('normal', 7.5, GRAY); if (c.pantone) doc.text(T(c.pantone), x + 10, yy + 7);
    });
    y += Math.ceil(colors.length / 3) * 12 + 6;
  }

  // İçindekiler
  const toc = ['Kapak ve stil özeti', 'Teknik çizim', 'Dikiş ve konstrüksiyon', 'Malzeme listesi (BOM)', 'Baskı, nakış ve yerleşimler', 'Ölçü tablosu', 'Etiket ve paketleme', 'Kalite, numune ve onay'];
  y = Math.max(y, 195);
  label('İçindekiler', 14, y); y += 6;
  toc.forEach((t, i) => { font('normal', 9.5, TEXT); doc.text(T(`${i + 1}  ${t}`), 14, y); y += 5.6; });
  if (arr(data.notes).length) {
    y += 4; label('Genel notlar', 14, y); y += 5;
    arr(data.notes).forEach(n => para('• ' + n, 14, 182, 9));
  }

  // ═════════ 2. TEKNİK ÇİZİM ═════════
  newPage('Teknik çizim');
  fit(doc, imgs.draw_front || imgs.front, 14, y, 88, 108); font('bold', 7.5, GRAY); doc.text('ÖN', 14, y + 112);
  fit(doc, imgs.draw_back || imgs.back, 108, y, 88, 108); doc.text('ARKA', 108, y + 112);
  y += 118;
  if (arr(tp.callouts).length) {
    tbl({ startY: y, head: [['Kod', 'Bölge', 'Açıklama']], body: arr(tp.callouts).map(c => [T(c.code), T(c.area), T(c.desc)]), columnStyles: { 0: { cellWidth: 14, halign: 'center', fontStyle: 'bold' }, 1: { cellWidth: 34 } } });
    after();
  } else { font('normal', 8.5, GRAY); doc.text(T('Çizim ölçekli değildir; üretimde ölçü tablosu geçerlidir.'), 14, y); }

  // ═════════ 3. DİKİŞ VE KONSTRÜKSİYON ═════════
  newPage('Dikiş ve konstrüksiyon');
  if (arr(tp.sewing).length) {
    tbl({
      startY: y,
      head: [['Kod', 'İşlem (üretim sırasıyla)', 'Makine / dikiş', 'ISO 4915', 'Dikiş/cm', 'Pay (cm)', 'Not']],
      body: arr(tp.sewing).map(r => [T(r.code), T(r.op), T(r.machine), T(r.iso), T(r.stitch), T(r.seam), T(r.note)]),
      styles: { font: F, fontSize: 8, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.8 },
      columnStyles: { 0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' } },
    });
    after();
  }
  if (arr(data.sewing_text).length) {
    label('Dikim talimatı', 14, y); y += 5;
    arr(data.sewing_text).forEach((t, i) => { ensure(12, 'Dikiş ve konstrüksiyon'); para(`${i + 1}. ${t}`, 14, 182); });
    y += 3;
  }
  if (tp.general_sewing_note) { ensure(14, 'Dikiş ve konstrüksiyon'); label('Genel', 14, y); y += 5; para(tp.general_sewing_note, 14, 182); }
  if (!arr(tp.sewing).length && !arr(data.sewing_text).length && !tp.general_sewing_note) { font('normal', 9, GRAY); doc.text(T('Dikiş bilgisi girilmedi.'), 14, y); }

  // ═════════ 4. BOM ═════════
  newPage('Malzeme listesi (BOM)');
  const bom = arr(data.bom);
  if (bom.length) {
    tbl({
      startY: y,
      head: [['No', 'Malzeme', 'Özellik', 'Kullanım yeri', 'Birim tüketim', 'Tedarikçi / kod']],
      body: bom.map((b, i) => [String(i + 1), T(b.material), T(b.spec), T(b.usage), T(b.qty), T(b.supplier)]),
      columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 30, fontStyle: 'bold' } },
    });
    after();
  } else { font('normal', 9, GRAY); doc.text(T('Malzeme girilmedi.'), 14, y); y += 8; }
  font('normal', 8, GRAY);
  doc.text(T('Tüketimler fire dahil tahminidir; pastal sonrası kesinleşir. Renk onayı fiziksel Pantone kartelası ve lab-dip ile verilir.'), 14, y);

  // ═════════ 5. BASKI / NAKIŞ ═════════
  newPage('Baskı, nakış ve yerleşimler');
  const pls = arr(data.placements);
  if (!pls.length) { font('normal', 9, GRAY); doc.text(T('Yerleşim bilgisi girilmedi.'), 14, y); }
  pls.forEach((p, i) => {
    ensure(64, 'Baskı, nakış ve yerleşimler');
    doc.setFillColor(...NAVY); doc.rect(14, y, 182, 7, 'F');
    font('bold', 9, [255, 255, 255]); doc.text(T(`${p.type || ''}${p.title ? '  -  ' + p.title : ''}`).toUpperCase(), 17, y + 4.8);
    y += 10;
    const hasImg = !!placementImgs[i];
    if (hasImg) fit(doc, placementImgs[i], 14, y, 72, 52);
    let ty = y + 4; const x = hasImg ? 92 : 14, w = hasImg ? 104 : 182;
    [['Pozisyon', p.position], ['Ölçü', p.size], ['Not', p.note]].filter(r => s(r[1]).trim()).forEach(([l, v]) => {
      label(l, x, ty); ty += 4; font('normal', 9.5, TEXT);
      const ls = doc.splitTextToSize(T(v), w); doc.text(ls, x, ty); ty += ls.length * 4.4 + 3;
    });
    y += Math.max(hasImg ? 52 : 0, ty - y) + 6;
  });

  // ═════════ 6. ÖLÇÜ TABLOSU ═════════
  newPage('Ölçü tablosu');
  const ch = data.chart;
  if (ch && arr(ch.measurements).length) {
    const szs = arr(ch.selected_sizes);
    const labelOf = data.sizeLabel || ((x) => x);
    font('normal', 8.5, GRAY); doc.text(T(`${ch.customer || ''} - ${ch.model_name || ''}`), 14, y); y += 4;
    tbl({
      startY: y,
      head: [['No', 'Ölçü noktası', 'Tol. ±', ...szs.map(labelOf)]],
      body: arr(ch.measurements).map((m, i) => [String(i + 1), T([m.tr, m.en].filter(Boolean).join(' / ')), m.tol ? T(m.tol) : '-', ...szs.map(z => (m.values?.[z] === '' || m.values?.[z] == null ? '-' : T(m.values[z])))]),
      styles: { font: F, fontSize: szs.length > 8 ? 7.5 : 8.5, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2, halign: 'center' },
      columnStyles: { 0: { cellWidth: 9 }, 1: { halign: 'left', fontStyle: 'bold' }, 2: { cellWidth: 14 } },
    });
    after();
    font('normal', 8, GRAY);
    doc.text(T('Tüm değerler cm cinsindendir; yıkanmış, ütülenmiş, 24 saat dinlenmiş bitmiş ürün içindir. Numune ölçüsünü imalatçı doldurur.'), 14, y);
  } else { font('normal', 9, GRAY); doc.text(T('Bu model için ölçü tablosu seçilmedi.'), 14, y); }

  // ═════════ 7. ETİKET VE PAKETLEME ═════════
  newPage('Etiket ve paketleme');
  const labelRows = [['Ana etiket', tp.label_main], ['Yıkama / bakım etiketi', tp.label_care], ['Karton etiket', tp.label_hangtag], ['Barkod etiketi', tp.label_barcode]].filter(r => s(r[1]).trim());
  if (labelRows.length) {
    label('Etiketler', 14, y); y += 3;
    tbl({ startY: y, body: labelRows.map(r => [T(r[0]), T(r[1])]), columnStyles: { 0: { cellWidth: 44, fontStyle: 'bold', textColor: GRAY } }, theme: 'grid' });
    after();
  }
  const packRows = [['Katlama', tp.pack_fold], ['Koli', tp.pack_per_box ? `${tp.pack_per_box} adet / koli` : ''], ['Asorti', tp.pack_assort], ['Koli notu', tp.pack_box_note]].filter(r => s(r[1]).trim());
  if (packRows.length || arr(data.packing_text).length) {
    ensure(30, 'Etiket ve paketleme');
    label('Katlama ve paketleme', 14, y); y += 3;
    if (packRows.length) { tbl({ startY: y, body: packRows.map(r => [T(r[0]), T(r[1])]), columnStyles: { 0: { cellWidth: 44, fontStyle: 'bold', textColor: GRAY } } }); after(); }
    arr(data.packing_text).forEach((t, i) => { ensure(10, 'Etiket ve paketleme'); para(`${i + 1}. ${t}`, 14, 182); });
    y += 4;
  }
  if (data.dist && arr(data.dist.rows).length) {
    ensure(40, 'Etiket ve paketleme');
    label('Sipariş dağılımı (adet)', 14, y); y += 3;
    const sz = data.dist.sizes;
    tbl({
      startY: y,
      head: [['Renk', ...sz, 'Toplam']],
      body: [
        ...data.dist.rows.map(r => [T(r.name), ...r.values.map(v => (v ? String(v) : '-')), String(r.values.reduce((a, b) => a + Number(b || 0), 0))]),
        ['Toplam', ...sz.map((_, i) => String(data.dist.rows.reduce((a, r) => a + Number(r.values[i] || 0), 0))), String(data.dist.rows.reduce((a, r) => a + r.values.reduce((x, b) => x + Number(b || 0), 0), 0))],
      ],
      styles: { font: F, fontSize: 8.5, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2, halign: 'center' },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
    });
    after();
  }

  // ═════════ 8. KALİTE, NUMUNE, ONAY ═════════
  newPage('Kalite, numune ve onay');
  const tests = tp.tests && tp.tests.length ? tp.tests : DEFAULT_TESTS;
  label('Kumaş ve ürün testleri', 14, y); y += 3;
  tbl({ startY: y, head: [['Test', 'Standart', 'Kabul sınırı']], body: tests.map(t => [T(t.test), T(t.standard), T(t.limit)]), styles: { font: F, fontSize: 8, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.4 } });
  after();
  const samples = tp.samples && tp.samples.length ? tp.samples : DEFAULT_SAMPLES;
  ensure(60, 'Kalite, numune ve onay');
  label('Numune takibi', 14, y); y += 3;
  tbl({ startY: y, head: [['Numune', 'Beden / adet', 'Hedef tarih', 'Karar ve tarih']], body: samples.map(r => [T(r.name), T(r.size), T(r.date), T(r.decision)]), bodyStyles: { minCellHeight: 6 }, styles: { font: F, fontSize: 8, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.4 } });
  after();
  ensure(40, 'Kalite, numune ve onay');
  label('Son kontrol: ISO 2859-1, genel seviye II', 14, y); y += 3;
  tbl({ startY: y, head: [['Hata sınıfı', 'AQL', 'Örnek']], body: AQL_ROWS.map(r => r.map(T)), columnStyles: { 1: { halign: 'center', cellWidth: 20 } }, styles: { font: F, fontSize: 8, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.4 } });
  after();
  ensure(30, 'Kalite, numune ve onay');
  label('Revizyon geçmişi', 14, y); y += 3;
  tbl({ startY: y, head: [['Rev.', 'Tarih', 'Değişiklik', 'Yapan']], body: [[T(tp.rev || '00'), dateStr, T(tp.rev_note || '-'), T(tp.prepared_by || '')]] });
  after(6);
  ensure(30, 'Kalite, numune ve onay');
  ['Tasarım / marka', 'Kalıp ve numune', 'İmalatçı'].forEach((t, i) => {
    const x = 14 + i * 62;
    doc.setDrawColor(...LINE); doc.rect(x, y, 58, 22);
    font('bold', 8.5, NAVY); doc.text(T(t), x + 3, y + 5);
    font('normal', 7.5, GRAY); doc.text(T('Ad, imza, tarih'), x + 3, y + 19);
  });

  // ───── Üst/alt bilgi: sayfa numaraları ─────
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    font('normal', 8, GRAY);
    doc.text(T(`${brand} · Rev. ${tp.rev || '00'} · ${dateStr}`), 14, 290);
    doc.text(T(`Sayfa ${i}/${total}`), 196, 290, { align: 'right' });
  }
  return doc;
}
