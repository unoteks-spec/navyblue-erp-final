import React, { useEffect, useMemo, useState } from 'react';
import { supabase, uploadModelImage } from '../api/orderService';
import { useIsAdmin } from '../utils/useIsAdmin';
import { Plus, Trash2, Save, X, Search, Loader2, Shirt, Pencil, Copy, UploadCloud, Image as ImageIcon, FileText, Download } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { pdfFooters, pdfFileName } from '../utils/pdfStandard';
import autoTable from 'jspdf-autotable';
import TechPackModal from '../components/TechPackModal';
import OrderTransferModal, { ACC_TYPES } from '../components/OrderTransferModal';
import { buildTechPack } from '../utils/techPack';

const NAVY = '#14213d';

const STAGES = [
  { key: 'tasarim', label: 'Tasarım', color: '#8a93a6' },
  { key: 'kalip', label: 'Kalıp', color: '#5b6578' },
  { key: 'numune', label: 'Numune', color: '#2b4a8b' },
  { key: 'revizyon', label: 'Revizyon', color: '#b8860b' },
  { key: 'onay', label: 'Onaylandı', color: '#1e3160' },
  { key: 'uretim', label: 'Üretime Geçti', color: '#34a853' },
  { key: 'iptal', label: 'İptal', color: '#ef4444' },
];
const stageOf = (k) => STAGES.find(s => s.key === k) || STAGES[0];

const SAMPLE_KINDS = ['Proto', 'Numune 1', 'Numune 2', 'Revizyon', 'Fit numune', 'PP numune', 'Satış numunesi'];
const SAMPLE_STATUS = [
  { key: 'bekliyor', label: 'Bekliyor', color: '#8a93a6' },
  { key: 'onay', label: 'Onay', color: '#34a853' },
  { key: 'revize', label: 'Revize İstendi', color: '#b8860b' },
  { key: 'red', label: 'Red', color: '#ef4444' },
];
const sampleStatusOf = (k) => SAMPLE_STATUS.find(s => s.key === k) || SAMPLE_STATUS[0];
const CURRENCIES = ['USD', 'EUR', 'TRY'];
const MATERIAL_TYPES = ['Kumaş', 'Garni', 'Düğme', 'Fermuar', 'Lastik', 'Etiket', 'Karton Etiket', 'Yıkama Talimatı', 'Patch', 'Baskı', 'Nakış', 'Poşet', 'Koli', 'Diğer'];
const PLACEMENT_KINDS = ['Baskı', 'Nakış', 'Patch', 'Etiket', 'Karton Etiket', 'Yıkama Talimatı'];
const emptyMaterial = () => ({ id: Math.random().toString(36).slice(2, 10), type: 'Kumaş', title: '', detail: '', position: '', size: '', note: '', images: [] });

const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const titleCase = (s) => String(s || '').replace(/(^|[\s\-\/.(])(\S)/g, (m, a, b) => a + b.toLocaleUpperCase('tr-TR'));
const arr = (v) => (Array.isArray(v) ? v : []);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
const money = (n, cur) => (n === null || n === undefined || n === '' ? '-' : `${Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${cur || ''}`);
const uid = () => Math.random().toString(36).slice(2, 10);


// ───────────── PDF YARDIMCILARI ─────────────
const NAVY_RGB = [20, 33, 61];
const GRAY_TEXT = [31, 41, 55];
const GRAY_LIGHT = [138, 147, 166];
const LINE = [217, 223, 235];
const trClean = (str) => {
  if (str === null || str === undefined || str === '') return '-';
  return String(str)
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G').replace(/ü/g, 'u').replace(/Ü/g, 'U')
    .replace(/ş/g, 's').replace(/Ş/g, 'S').replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O').replace(/ç/g, 'c').replace(/Ç/g, 'C');
};
const sizeLabel = (s) => (['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'].includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s);

const loadImageForPdf = async (url) => {
  if (!url) return null;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const src = await new Promise((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob);
    });
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const sc = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve({ dataUrl: c.toDataURL('image/jpeg', 0.88), w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  } catch (e) { return null; }
};

const drawImageFit = (doc, img, x, y, w, h) => {
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.rect(x, y, w, h);
  if (!img) return;
  const ratio = Math.min((w - 2) / img.w, (h - 2) / img.h);
  const iw = img.w * ratio, ih = img.h * ratio;
  doc.addImage(img.dataUrl, 'JPEG', x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
};

const labelOf = (x) => (x.type === 'Diğer' && x.typeLabel ? x.typeLabel : x.type);
const sortByType = (list, order) => [...list].sort((a, b) => {
  const ia = order.indexOf(a.type), ib = order.indexOf(b.type);
  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
});

// Resimler: [{ url, caption }] (eski kayıtlarda düz url dizisi veya tek "image" olabilir)
const imgItems = (x) => {
  const raw = Array.isArray(x?.images) && x.images.length ? x.images : (x?.image ? [x.image] : []);
  return raw.map(i => (typeof i === 'string' ? { url: i, caption: '' } : { url: i.url, caption: i.caption || '' })).filter(i => i.url);
};
const imgsOf = (x) => imgItems(x).map(i => i.url);
const loadItems = async (x) => (await Promise.all(imgItems(x).map(async i => ({ img: await loadImageForPdf(i.url), caption: i.caption })))).filter(i => i.img);

// Çoklu resim seçici: her resmin kendi açıklaması var (ekranda)
const ImagePicker = ({ items, busy, onAdd, onRemove, onCaption }) => (
  <div className="space-y-2">
    {items.length === 0 && <div className="h-16 rounded-lg border border-[#e6eaf2] bg-[#f3f5fa] flex items-center justify-center"><ImageIcon size={16} className="text-[#aab2c3]" /></div>}
    {items.map((it, k) => (
      <div key={k} className="flex items-start gap-2">
        <div className="relative w-20 h-20 shrink-0 rounded-lg border border-[#e6eaf2] bg-white overflow-hidden">
          <img src={it.url} className="w-full h-full object-contain" alt="" />
          <button type="button" onClick={() => onRemove(k)} className="absolute top-0.5 right-0.5 bg-white/90 rounded-full p-0.5 text-red-500" aria-label="Resmi kaldır"><X size={11} /></button>
        </div>
        <textarea rows={3} value={it.caption} onChange={e => onCaption(k, e.target.value)} placeholder="Bu resmin açıklaması (örn. Düğme 1: 15 mm sedef, ön kapama)"
          className="flex-1 px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[11px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]" />
      </div>
    ))}
    <label className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3] cursor-pointer flex items-center justify-center gap-1 w-full">
      {busy ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} Resim Ekle
      <input type="file" accept="image/*" multiple className="hidden" onChange={e => { onAdd(e.target.files); e.target.value = ''; }} />
    </label>
  </div>
);

const buildCollectionPdf = async (m, chart, showCost) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const BOTTOM = 280;
  let y = 0;
  const ensure = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = 20; } };
  const band = (text) => {
    ensure(16);
    doc.setFillColor(...NAVY_RGB); doc.rect(14, y, 182, 7, 'F');
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text(trClean(text).toUpperCase(), 17, y + 4.8); y += 10;
  };
  const section = (title) => {
    ensure(14);
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...GRAY_LIGHT);
    doc.text(trClean(title).toUpperCase(), 14, y); y += 3;
  };


  const drawCards = (items, size) => {
    const cardW = 88, gap = 6, rowH = size + 6;
    for (let i = 0; i < items.length; i += 2) {
      ensure(rowH);
      [items[i], items[i + 1]].forEach((it, c) => {
        if (!it) return;
        const x = 14 + c * (cardW + gap);
        drawImageFit(doc, it.img, x, y, size, size);
        if (it.caption) {
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GRAY_TEXT);
          const w = doc.splitTextToSize(trClean(it.caption), cardW - size - 4);
          doc.text(w.slice(0, Math.floor(size / 4.2)), x + size + 3, y + 5);
        }
      });
      y += rowH;
    }
    y += 2;
  };

  // Kapak
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...GRAY_LIGHT);
  doc.text('ALFA SPOR GIYIM SAN. TIC. LTD. STI.', 14, 16);
  doc.setFontSize(20); doc.setTextColor(...NAVY_RGB);
  doc.text('Model Foyu', 14, 26);
  doc.setFontSize(9);
  doc.text(new Date().toLocaleDateString('tr-TR'), 196, 16, { align: 'right' });
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(14, 32, 196, 32);

  const fields = [
    ['MODEL', m.model_name], ['MUSTERI', m.customer], ['SEZON', m.season], ['KOLEKSIYON', m.collection], ['ASAMA', stageOf(m.stage).label],
  ];
  if (showCost) {
    fields.push(['HEDEF FIYAT', m.target_price != null ? `${m.target_price} ${m.currency || ''}` : '-']);
    fields.push(['MALIYET', m.est_cost != null ? `${m.est_cost} ${m.currency || ''}` : '-']);
  }
  let fy = 42;
  fields.forEach(([l, val]) => {
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 14, fy);
    doc.setFontSize(11); doc.setTextColor(...NAVY_RGB); doc.text(trClean(val).toUpperCase().substring(0, 28), 42, fy); fy += 9;
  });
  drawImageFit(doc, await loadImageForPdf(m.model_image), 142, 37, 54, 68);
  y = Math.max(fy, 105) + 6;

  if (m.notes) {
    section('Notlar');
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
    const wrapped = doc.splitTextToSize(trClean(m.notes), 182);
    ensure(wrapped.length * 5 + 4);
    doc.text(wrapped, 14, y + 2); y += wrapped.length * 5 + 8;
  }

  // Malzemeler (baskı/nakış/etiket dışındakiler tablo; onlar sayfa sayfa)
  const mats = sortByType(arr(m.materials), MATERIAL_TYPES);
  const plain = mats.filter(x => !PLACEMENT_KINDS.includes(x.type));
  const placed = mats.filter(x => PLACEMENT_KINDS.includes(x.type));
  if (plain.length) {
    ensure(30);
    section('Kumas / Garni / Aksesuar');

  const renderMaterials = async (list) => {
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      ensure(24);
      autoTable(doc, {
        startY: y,
        head: [['Tur', 'Ad', 'Detay', 'Not']],
        body: buf.map(x => [trClean(labelOf(x)).toUpperCase(), trClean(x.title), trClean(x.detail), trClean(x.note)]),
        theme: 'grid',
        styles: { font: 'Helvetica', fontSize: 9, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2.5, valign: 'middle' },
        headStyles: { fillColor: [243, 245, 250], textColor: GRAY_LIGHT, fontSize: 7.5, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold' } },
        margin: { left: 14, right: 14 },
      });
      y = doc.lastAutoTable.finalY + 6;
      buf = [];
    };
    for (const x of list) {
      const items = await loadItems(x);
      if (!items.length) { buf.push(x); continue; }   // resmi yoksa liste (tablo) halinde
      flush();
      const fields = [['AD', x.title], ['DETAY', x.detail], ['NOT', x.note]].filter(([, val]) => val);
      if (items.length === 1) {
        if (items[0].caption) fields.push(['ACIKLAMA', items[0].caption]);
        ensure(66);
        band(`${labelOf(x)}`);
        drawImageFit(doc, items[0].img, 14, y, 50, 50);
        let ty = y + 5;
        fields.forEach(([l, val]) => {
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 70, ty); ty += 4;
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
          const wrapped = doc.splitTextToSize(trClean(val), 124);
          doc.text(wrapped, 70, ty); ty += wrapped.length * 4.6 + 3;
        });
        y += Math.max(50, ty - y) + 6;
      } else {
        ensure(66);
        band(`${labelOf(x)}`);
        let ty = y + 2;
        fields.forEach(([l, val]) => {
          const wrapped = doc.splitTextToSize(trClean(val), 150);
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 14, ty);
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
          doc.text(wrapped, 40, ty); ty += wrapped.length * 4.6 + 3;
        });
        y = ty + 3;
        drawCards(items, 40);
        y += 2;
      }
    }
    flush();
  };
    await renderMaterials(plain);
  }

  if (placed.length) {
    doc.addPage(); y = 20;
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY_RGB);
    doc.text('Baski / Nakis / Etiket', 14, y); y += 8;
    for (const p of placed) {
      const items = await loadItems(p);
      ensure(items.length > 1 ? 80 : 78);
      band(`${labelOf(p)}  -  ${p.title || ''}`);
      const fields = [['DETAY', p.detail], ['POZISYON', p.position], ['OLCU', p.size], ['NOT', p.note]];
      if (items.length === 0) {
        let ty = y + 2;
        fields.filter(([, v]) => v).forEach(([l, val]) => {
          const wrapped = doc.splitTextToSize(trClean(val), 150);
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 14, ty);
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
          doc.text(wrapped, 40, ty); ty += wrapped.length * 4.6 + 3;
        });
        y = ty + 6;
      } else if (items.length === 1) {
        if (items[0]?.caption) fields.push(['ACIKLAMA', items[0].caption]);
        drawImageFit(doc, items[0]?.img || null, 14, y, 80, 62);
        let ty = y + 5;
        fields.filter(([, v]) => v).forEach(([l, val]) => {
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 100, ty); ty += 4;
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
          const wrapped = doc.splitTextToSize(trClean(val), 94);
          doc.text(wrapped, 100, ty); ty += wrapped.length * 4.6 + 3;
        });
        y += 62 + 8;
      } else {
        let ty = y + 2;
        fields.filter(([, v]) => v).forEach(([l, val]) => {
          const wrapped = doc.splitTextToSize(trClean(val), 150);
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 14, ty);
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
          doc.text(wrapped, 40, ty); ty += wrapped.length * 4.6 + 3;
        });
        y = ty + 3;
        drawCards(items, 44);
        y += 4;
      }
    }
  }

  // Ölçü tablosu
  if (chart) {
    doc.addPage(); y = 20;
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY_RGB);
    doc.text('Olcu Tablosu / Size Chart', 14, y); y += 6;
    doc.setFontSize(9); doc.setTextColor(...GRAY_LIGHT);
    doc.text(trClean(`${chart.customer || ''} - ${chart.model_name || ''}`).toUpperCase(), 14, y); y += 5;
    const sizes = arr(chart.selected_sizes);
    autoTable(doc, {
      startY: y,
      head: [['Olcu / Measurement', ...sizes.map(sizeLabel), 'Tol.']],
      body: arr(chart.measurements).map(x => [`${trClean(x.tr)} / ${trClean(x.en)}`, ...sizes.map(s => (x.values?.[s] === '' || x.values?.[s] == null ? '-' : x.values[s])), x.tol ? `+/- ${x.tol}` : '-']),
      theme: 'grid',
      styles: { font: 'Helvetica', fontSize: sizes.length > 9 ? 7 : 8.5, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2, halign: 'center' },
      headStyles: { fillColor: NAVY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });
  }

  // Numune geçmişi
  const samples = arr(m.samples);
  if (samples.length) {
    doc.addPage(); y = 20;
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY_RGB);
    doc.text('Numune Gecmisi', 14, y); y += 8;
    for (const s of samples) {
      const hasPhoto = !!s.photo;
      const wrapped = doc.splitTextToSize(trClean(s.comment || ''), hasPhoto ? 94 : 176);
      const blockH = Math.max(hasPhoto ? 62 : 0, wrapped.length * 4.6 + 6) + 12;
      ensure(blockH);
      band(`${s.kind || 'Numune'}  -  ${sampleStatusOf(s.status).label}  -  ${s.date ? new Date(s.date).toLocaleDateString('tr-TR') : ''}`);
      if (hasPhoto) drawImageFit(doc, await loadImageForPdf(s.photo), 14, y, 80, 62);
      doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
      if (s.comment) doc.text(wrapped, hasPhoto ? 100 : 14, y + 5);
      y += Math.max(hasPhoto ? 62 : 0, wrapped.length * 4.6 + 6) + 8;
    }
  }

  pdfFooters(doc, { left: `${m.customer || ''} / ${m.model_name || ''} / ${m.season || ''}` });
  return doc;
};

const emptyForm = () => ({
  id: null, season: '', collection: '', customer: '', model_name: '', model_image: '',
  stage: 'tasarim', target_price: '', est_cost: '', currency: 'USD', size_chart_id: '', notes: '',
  samples: [], production_file_id: '', materials: [],
});
const emptySample = (n) => ({ id: uid(), no: n, date: new Date().toISOString().slice(0, 10), kind: n === 1 ? 'Proto' : 'Numune 1', status: 'bekliyor', comment: '', photo: '' });

export default function Collections({ onOpenProduction }) {
  const isAdmin = useIsAdmin();
  const [items, setItems] = useState([]);
  const [charts, setCharts] = useState([]);
  const [customersList, setCustomersList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [pdfBusy, setPdfBusy] = useState('');
  const [sel, setSel] = useState(() => new Set());
  const [transfer, setTransfer] = useState(null);
  const [tpFor, setTpFor] = useState(null);
  const [tpSaving, setTpSaving] = useState(false);
  const [tpBusy, setTpBusy] = useState(false);
  const [tpError, setTpError] = useState('');
  const [pdfCost, setPdfCost] = useState(false);
  const [activeMat, setActiveMat] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [detailId, setDetailId] = useState(null);

  const [search, setSearch] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [collFilter, setCollFilter] = useState('');
  const [custFilter, setCustFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');

  const load = async () => {
    setLoading(true);
    const [m, c, cu] = await Promise.all([
      supabase.from('collection_models').select('*').order('updated_at', { ascending: false }),
      supabase.from('size_charts').select('id, customer, model_name, selected_sizes, measurements'),
      supabase.from('customers').select('name'),
    ]);
    if (m.error) setError('Koleksiyon modelleri yüklenemedi: ' + m.error.message + ' (production_collection_tables.sql çalıştırıldı mı?)');
    else setError('');
    setItems(m.data || []);
    setCharts(c.data || []);
    setCustomersList((cu.data || []).map(x => x.name).filter(Boolean));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const uniq = (key) => [...new Set(items.map(i => i[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR'));
  const seasons = useMemo(() => uniq('season'), [items]);
  const collections = useMemo(() => [...new Set(items.filter(i => !seasonFilter || i.season === seasonFilter).map(i => i.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')), [items, seasonFilter]);
  const customers = useMemo(() => uniq('customer'), [items]);

  const filtered = useMemo(() => {
    const q = lc(search.trim());
    return items.filter(i => {
      if (seasonFilter && i.season !== seasonFilter) return false;
      if (collFilter && i.collection !== collFilter) return false;
      if (custFilter && lc(i.customer) !== lc(custFilter)) return false;
      if (stageFilter && i.stage !== stageFilter) return false;
      if (q && ![i.model_name, i.customer, i.season, i.collection, i.notes].map(lc).join(' ').includes(q)) return false;
      return true;
    });
  }, [items, search, seasonFilter, collFilter, custFilter, stageFilter]);

  const stageCounts = useMemo(() => {
    const c = {}; items.forEach(i => { c[i.stage] = (c[i.stage] || 0) + 1; }); return c;
  }, [items]);

  const chipCls = (active) => `px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`;
  const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const areaCls = 'w-full px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';

  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const openNew = () => { setActiveMat(null); setForm({ ...emptyForm(), season: seasonFilter, collection: collFilter, customer: custFilter }); setError(''); };
  const openEdit = (m) => {
    setActiveMat(null);
    setForm({
      id: m.id, season: m.season || '', collection: m.collection || '', customer: m.customer || '', model_name: m.model_name || '',
      model_image: m.model_image || '', stage: m.stage || 'tasarim', target_price: m.target_price ?? '', est_cost: m.est_cost ?? '',
      currency: m.currency || 'USD', size_chart_id: m.size_chart_id || '', notes: m.notes || '',
      samples: arr(m.samples), production_file_id: m.production_file_id || '', materials: arr(m.materials),
    });
    setError('');
  };

  // Modeli kopyala: yeni kayıt olarak açılır (kaydedene kadar veritabanına yazılmaz)
  const openCopy = (m) => {
    setActiveMat(null);
    setForm({
      id: null, season: m.season || '', collection: m.collection || '', customer: m.customer || '',
      model_name: (m.model_name || '') + ' (Kopya)',
      model_image: m.model_image || '', stage: 'tasarim', target_price: m.target_price ?? '', est_cost: m.est_cost ?? '',
      currency: m.currency || 'USD', size_chart_id: m.size_chart_id || '', notes: m.notes || '',
      samples: [], production_file_id: '', materials: JSON.parse(JSON.stringify(arr(m.materials))),
    });
    setError('');
  };

  const upload = async (file, onDone, key) => {
    if (!file) return;
    setUploading(key);
    try { onDone(await uploadModelImage(file)); } catch (e) { setError('Resim yüklenemedi.'); }
    setUploading('');
  };

  const addSample = () => setForm(f => ({ ...f, samples: [...f.samples, emptySample(f.samples.length + 1)] }));
  const setSm = (i, k, v) => setForm(f => ({ ...f, samples: f.samples.map((s, idx) => idx === i ? { ...s, [k]: v } : s) }));
  // Türe tıklamak o türün bölümünü gösterir (veri silinmez); bölüm yoksa oluşturulur.
  const selectMatType = (t) => {
    if (!form.materials.some(x => x.type === t)) setForm(f => ({ ...f, materials: [...f.materials, { ...emptyMaterial(), type: t }] }));
    setActiveMat(t);
  };
  const addGarni = () => setForm(f => (f.materials.filter(x => x.type === 'Garni').length >= 4 ? f : { ...f, materials: [...f.materials, { ...emptyMaterial(), type: 'Garni' }] }));
  const addOtherMat = () => setForm(f => ({ ...f, materials: [...f.materials, { ...emptyMaterial(), type: 'Diğer' }] }));
  const removeMat = (i) => {
    const x = form.materials[i];
    const filled = x.title || x.detail || x.note || x.position || imgItems(x).length;
    if (filled && !window.confirm(`${x.type} bölümü, açıklamaları ve resimleri silinsin mi?`)) return;
    setForm(f => ({ ...f, materials: f.materials.filter((_, idx) => idx !== i) }));
    if (activeMat === x.type) setActiveMat(null);
  };
  const matFilled = (t) => form.materials.some(x => x.type === t && (x.title || x.detail || x.note || x.position || imgItems(x).length));
  const addMat = () => setForm(f => ({ ...f, materials: [...f.materials, emptyMaterial()] }));
  const setMat = (i, k, v) => setForm(f => ({ ...f, materials: f.materials.map((x, idx) => idx === i ? { ...x, [k]: v } : x) }));
  const delMat = (i) => setForm(f => ({ ...f, materials: f.materials.filter((_, idx) => idx !== i) }));
  const addMatImages = async (i, fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading('m' + i);
    for (const f of files) {
      try {
        const url = await uploadModelImage(f);
        setForm(fm => ({ ...fm, materials: fm.materials.map((x, idx) => idx === i ? { ...x, images: [...imgItems(x), { url, caption: '' }], image: '' } : x) }));
      } catch (e) { setError('Resim yüklenemedi.'); }
    }
    setUploading('');
  };
  const delMatImage = (i, k) => setForm(fm => ({ ...fm, materials: fm.materials.map((x, idx) => idx === i ? { ...x, images: imgItems(x).filter((_, j) => j !== k), image: '' } : x) }));
  const capMatImage = (i, k, val) => setForm(fm => ({ ...fm, materials: fm.materials.map((x, idx) => idx === i ? { ...x, images: imgItems(x).map((it, j) => j === k ? { ...it, caption: val } : it), image: '' } : x) }));
  const delSm = (i) => setForm(f => ({ ...f, samples: f.samples.filter((_, idx) => idx !== i) }));

  const formCharts = useMemo(() => {
    if (!form) return [];
    return charts.filter(c => !form.customer || lc(c.customer) === lc(form.customer));
  }, [charts, form]);

  const allCustomers = useMemo(() => [...new Set([...customersList, ...customers])].sort((a, b) => a.localeCompare(b, 'tr-TR')), [customersList, customers]);

  const persist = async (close) => {
    if (!form.model_name.trim()) { setError('Model adı gerekli.'); return; }
    setSaving(true); setError('');
    const num = (v) => (v === '' || v === null ? null : Number(v));
    const payload = {
      season: form.season.trim() || null, collection: form.collection.trim() || null,
      customer: titleCase(form.customer.trim()) || null, model_name: form.model_name.trim(),
      model_image: form.model_image || null, stage: form.stage,
      target_price: num(form.target_price), est_cost: num(form.est_cost), currency: form.currency,
      size_chart_id: form.size_chart_id ? String(form.size_chart_id) : null,
      notes: form.notes.trim() || null, samples: form.samples,
      materials: form.materials.filter(x => x.title || x.detail || imgsOf(x).length || x.note || x.position || x.fcontent || x.fgsm || x.fwidth || x.fper || x.acc_per_piece || x.acc_per_box || x.supplier),
      updated_at: new Date().toISOString(),
    };
    let res;
    if (form.id) {
      res = await supabase.from('collection_models').update(payload).eq('id', form.id);
    } else {
      res = await supabase.from('collection_models').insert([payload]).select('id').single();
      if (!res.error && res.data?.id) setForm(f => ({ ...f, id: res.data.id }));
    }
    setSaving(false);
    if (res.error) { setError('Kaydedilemedi: ' + res.error.message); return; }
    if (close) setForm(null);
    else { setSavedMsg('Kaydedildi'); setTimeout(() => setSavedMsg(''), 2000); }
    load();
  };
  const save = () => persist(true);

  const remove = async (m) => {
    if (!window.confirm(`${m.model_name} modeli silinsin mi?`)) return;
    const { error: e } = await supabase.from('collection_models').delete().eq('id', m.id);
    if (e) setError('Silinemedi: ' + e.message);
    load();
  };

  const setStage = async (m, stage) => {
    await supabase.from('collection_models').update({ stage, updated_at: new Date().toISOString() }).eq('id', m.id);
    load();
  };

  // Onaylı modeli üretim dosyası taslağına dönüştür
  // ── Tech Pack ──
  const techPackData = (m, tp) => {
    const chart = charts.find(c => String(c.id) === String(m.size_chart_id)) || null;
    const szs = chart ? arr(chart.selected_sizes) : [];
    const samples = arr(m.samples).map(x => ({ name: x.kind || `Numune ${x.no}`, size: '', date: x.date || '', decision: [x.status, x.comment].filter(Boolean).join(' - ') }));
    return {
      title: m.model_name, code: m.collection || '', customer: m.customer, season: m.season, sizes: szs.map(sizeLabel),
      images: { front: m.model_image }, colors: [],
      tp: { ...tp, samples: tp?.samples || (samples.length ? samples : null) },
      bom: arr(m.materials).map(x => ({ material: [x.type, x.title].filter(Boolean).join(' - '), spec: x.detail || '', usage: x.note || '', qty: '', supplier: '' })),
      placements: [], sewing_text: [], packing_text: [],
      notes: String(m.notes || '').split('\n').map(t => t.trim()).filter(Boolean),
      chart, sizeLabel,
      dist: null,
    };
  };
  const saveTp = async (tp) => {
    setTpSaving(true); setTpError('');
    const { error: e } = await supabase.from('collection_models').update({ tech_pack: tp }).eq('id', tpFor.id);
    setTpSaving(false);
    if (e) { setTpError('Kaydedilemedi: ' + e.message + ' (tech_pack_columns.sql çalıştırıldı mı?)'); return false; }
    setItems(list => list.map(x => (x.id === tpFor.id ? { ...x, tech_pack: tp } : x)));
    return true;
  };
  const pdfTp = async (tp) => {
    setTpBusy(true); setTpError('');
    try {
      await saveTp(tp);
      const doc = await buildTechPack(techPackData(tpFor, tp));
      doc.save(pdfFileName('Tech Pack', tpFor.customer, tpFor.model_name));
    } catch (e) { setTpError('PDF oluşturulamadı: ' + (e?.message || e)); }
    setTpBusy(false);
  };

  const toggleSel = (id) => setSel(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const startTransfer = async (list) => {
    setError('');
    // silinmiş siparişlere ait eski bağlantıları temizle; hâlâ siparişi olanlar için uyar
    const live = [];
    for (const m of list) {
      if (!m.order_no) continue;
      const { data } = await supabase.from('orders').select('id').eq('order_no', m.order_no).ilike('model', m.model_name || '').limit(1);
      if (data && data.length) live.push(m.model_name);
      else {
        await supabase.from('collection_models').update({ order_no: null }).eq('id', m.id);
        if (m.production_file_id) {
          const { data: pf } = await supabase.from('production_files').select('id').eq('id', m.production_file_id).limit(1);
          if (!pf || !pf.length) await supabase.from('collection_models').update({ production_file_id: null }).eq('id', m.id);
        }
      }
    }
    if (live.length && !window.confirm(`${live.join(', ')} için sipariş zaten var. Yine de yeni sipariş açılsın mı?`)) return;
    setTransfer(list.map(m => ({ ...m, order_no: null })));
    load();
  };

  const productionDraft = (m) => ({
    customer: m.customer, article: null, color: null, model: m.model_name, model_image: m.model_image,
    size_chart_id: m.size_chart_id, collection_id: String(m.id), general_notes: m.notes, status: 'taslak',
    placements: arr(m.materials).filter(x => PLACEMENT_KINDS.includes(x.type)).map(x => ({ type: x.type, title: x.title, position: x.position, size: x.size, note: [x.detail, x.note].filter(Boolean).join(' - '), images: imgItems(x) })),
    materials: arr(m.materials).filter(x => !PLACEMENT_KINDS.includes(x.type)),
  });

  const toProduction = async (m) => {
    if (m.production_file_id) { setInfo('Bu model için üretim dosyası zaten oluşturulmuş. Üretim Dosyası sayfasından açabilirsiniz.'); return; }
    if (!window.confirm(`${m.model_name} için üretim dosyası taslağı oluşturulsun mu?\nResim, ölçü tablosu, malzemeler, baskı/nakış yerleşimleri ve notlar taşınır; talimatları Üretim Dosyası sayfasında tamamlarsınız.`)) return;
    const { data, error: e } = await supabase.from('production_files').insert([productionDraft(m)]).select('id').single();
    if (e) { setError('Üretim dosyası oluşturulamadı: ' + e.message); return; }
    await supabase.from('collection_models').update({ production_file_id: String(data.id), stage: m.stage === 'onay' ? 'uretim' : m.stage, updated_at: new Date().toISOString() }).eq('id', m.id);
    setInfo('Üretim dosyası taslağı oluşturuldu. Üretim Dosyası sayfasında düzenleyip siparişe bağlayabilirsiniz.');
    load();
  };

  const makePdf = async (m, mode) => {
    setPdfBusy(m.id + mode);
    try {
      const chart = m.size_chart_id ? charts.find(c => String(c.id) === String(m.size_chart_id)) : null;
      const doc = await buildCollectionPdf(m, chart, pdfCost);
      const name = pdfFileName('Model Foyu', m.customer, m.model_name);
      if (mode === 'print') { doc.autoPrint(); window.open(doc.output('bloburl'), '_blank'); }
      else if (mode === 'share') {
        const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e?.name !== 'AbortError') doc.save(name); }
        } else doc.save(name);
      } else doc.save(name);
    } catch (e) { setError('PDF oluşturulamadı: ' + (e?.message || e)); }
    setPdfBusy('');
  };
  const canShare = useMemo(() => {
    try { return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] }); } catch { return false; }
  }, []);

  const lastSample = (m) => { const s = arr(m.samples); return s.length ? s[s.length - 1] : null; };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32 overflow-x-hidden md:overflow-x-visible">
      <div className="flex items-center justify-between pt-4 gap-3 flex-wrap">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Numune / Model Geliştirme</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Koleksiyon</h1>
        </div>
        <button onClick={openNew} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
          <Plus size={14} /> Yeni Model
        </button>
      </div>

      {error && !form && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}
      {info && <div className="text-[11px] font-bold text-[#1e3160] bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl p-3 flex justify-between gap-3"><span>{info}</span><button onClick={() => setInfo('')}><X size={14} /></button></div>}

      <div className="grid grid-cols-3 md:grid-cols-7 gap-2">
        {STAGES.map(s => (
          <button key={s.key} onClick={() => setStageFilter(stageFilter === s.key ? '' : s.key)}
            className={`border rounded-xl p-3 text-left transition-all ${stageFilter === s.key ? 'border-[#14213d]' : 'border-[#e6eaf2] hover:border-[#aab2c3]'}`}>
            <span className="block text-[8px] font-black uppercase tracking-widest" style={{ color: s.color }}>{s.label}</span>
            <span className="text-xl font-black text-[#0b0f1a]">{stageCounts[s.key] || 0}</span>
          </button>
        ))}
      </div>

      <div className="border border-[#d9dfeb] rounded-xl p-3 relative">
        <Search size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-[#8a93a6]" />
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Model, müşteri, sezon, koleksiyon veya not ara..."
          className="w-full pl-9 pr-4 py-2 bg-[#f3f5fa] rounded-lg outline-none text-[11px] font-bold" />
      </div>

      <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
        {seasons.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className={labelCls + ' w-16 shrink-0'}>Sezon</span>
            <button onClick={() => { setSeasonFilter(''); setCollFilter(''); }} className={chipCls(!seasonFilter)} style={!seasonFilter ? { background: NAVY } : {}}>Tümü</button>
            {seasons.map(s => <button key={s} onClick={() => { setSeasonFilter(seasonFilter === s ? '' : s); setCollFilter(''); }} className={chipCls(seasonFilter === s)} style={seasonFilter === s ? { background: NAVY } : {}}>{s}</button>)}
          </div>
        )}
        {collections.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className={labelCls + ' w-16 shrink-0'}>Koleksiyon</span>
            <button onClick={() => setCollFilter('')} className={chipCls(!collFilter)} style={!collFilter ? { background: NAVY } : {}}>Tümü</button>
            {collections.map(s => <button key={s} onClick={() => setCollFilter(collFilter === s ? '' : s)} className={chipCls(collFilter === s)} style={collFilter === s ? { background: NAVY } : {}}>{s}</button>)}
          </div>
        )}
        {customers.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className={labelCls + ' w-16 shrink-0'}>Müşteri</span>
            <button onClick={() => setCustFilter('')} className={chipCls(!custFilter)} style={!custFilter ? { background: NAVY } : {}}>Tümü</button>
            {customers.map(s => <button key={s} onClick={() => setCustFilter(custFilter === s ? '' : s)} className={chipCls(custFilter === s)} style={custFilter === s ? { background: NAVY } : {}}>{s}</button>)}
          </div>
        )}
        {seasons.length === 0 && collections.length === 0 && customers.length === 0 && <div className="text-[10px] font-bold text-[#8a93a6] uppercase tracking-widest">Filtreler model eklendikçe oluşur</div>}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className={labelCls}>PDF'te fiyat / maliyet</span>
        <button onClick={() => setPdfCost(false)} className={chipCls(!pdfCost)} style={!pdfCost ? { background: NAVY } : {}}>Gizli</button>
        <button onClick={() => setPdfCost(true)} className={chipCls(pdfCost)} style={pdfCost ? { background: NAVY } : {}}>Göster</button>
      </div>

      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black animate-pulse uppercase tracking-[0.3em] flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={16} /> Yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#8a93a6] text-[11px] font-bold uppercase tracking-widest border border-dashed border-[#d9dfeb] rounded-2xl">
          <Shirt className="mx-auto mb-3" size={22} /> Model yok
        </div>
      ) : (
        <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => setSel(new Set(filtered.filter(x => x.stage === 'onay' && !x.order_no).map(x => x.id)))} className={chipCls(false)}>Onaylıları seç</button>
          {sel.size > 0 && (
            <>
              <button onClick={() => startTransfer(items.filter(x => sel.has(x.id)))} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>{sel.size} modeli siparişe aktar</button>
              <button onClick={() => setSel(new Set())} className={chipCls(false)}>Seçimi temizle</button>
            </>
          )}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {filtered.map(m => {
            const st = stageOf(m.stage);
            const ls = lastSample(m);
            const lss = ls ? sampleStatusOf(ls.status) : null;
            return (
              <div key={m.id} className={`min-w-0 bg-white border rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-4 ${sel.has(m.id) ? 'border-[#14213d]' : 'border-[#e6eaf2]'}`}>
                {m.stage !== 'iptal' && (
                  <input type="checkbox" checked={sel.has(m.id)} onChange={() => toggleSel(m.id)} className="w-5 h-5 shrink-0 accent-[#14213d] cursor-pointer self-start md:self-center" aria-label="Siparişe aktarmak için seç" />
                )}
                <div onClick={() => setDetailId(m.id)} className="flex items-start md:items-center gap-3 flex-1 min-w-0 cursor-pointer hover:opacity-80">
                <div className="w-24 h-24 md:w-16 md:h-20 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {m.model_image ? <img src={m.model_image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={18} className="text-[#aab2c3]" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-[#0b0f1a] uppercase tracking-tighter text-base">{m.model_name}</span>
                    <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: st.color }}>{st.label}</span>
                    {m.order_no && <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest border border-[#d9dfeb] text-[#1e3160] bg-[#f3f5fa]">Sipariş: {m.order_no}</span>}
                  </div>
                  <div className="text-[9px] font-black text-[#8a93a6] uppercase tracking-wider mt-1">
                    {[m.customer, m.season, m.collection].filter(Boolean).join(' / ') || '-'}
                  </div>
                  <div className="text-[9px] font-bold text-[#8a93a6] mt-0.5 flex flex-wrap gap-x-3">
                    <span>Hedef: {money(m.target_price, m.currency)}</span>
                    <span>Maliyet: {money(m.est_cost, m.currency)}</span>
                    <span>{arr(m.samples).length} numune turu</span>
                  </div>
                  {arr(m.materials).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {MATERIAL_TYPES.filter(t => arr(m.materials).some(x => x.type === t)).map(t => (
                        <span key={t} className="px-2 py-0.5 rounded-md border border-[#d9dfeb] bg-[#f3f5fa] text-[8px] font-black uppercase tracking-widest text-[#374151]">{t} {arr(m.materials).filter(x => x.type === t).length}</span>
                      ))}
                    </div>
                  )}
                  {ls && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#374151] flex items-start gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white shrink-0" style={{ background: lss.color }}>{ls.kind}: {lss.label}</span>
                      <span className="text-[#8a93a6]">{fmtDate(ls.date)}</span>
                      {ls.comment && <span className="truncate max-w-md">{ls.comment}</span>}
                    </div>
                  )}
                </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button onClick={() => makePdf(m, 'save')} disabled={!!pdfBusy} className={chipCls(false) + ' flex items-center gap-1.5 disabled:opacity-50'}>
                    {pdfBusy === m.id + 'save' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
                  </button>
                  <button onClick={() => makePdf(m, 'print')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Yazdır</button>
                  {canShare && <button onClick={() => makePdf(m, 'share')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Paylaş</button>}
                  {(m.stage === 'onay' || m.stage === 'uretim') && (
                    <button onClick={() => toProduction(m)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
                      <FileText size={13} /> {m.production_file_id ? 'Dosya Var' : 'Üretim Dosyası'}
                    </button>
                  )}
                  <button onClick={() => { setTpError(''); setTpFor(m); }} className={chipCls(false)}>Tech Pack</button>
                  {(m.stage === 'onay' || m.stage === 'uretim') && <button onClick={() => startTransfer([m])} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>{m.order_no ? 'Tekrar Aktar' : 'Siparişe Aktar'}</button>}
                  {m.stage !== 'onay' && m.stage !== 'uretim' && m.stage !== 'iptal' && <button onClick={() => setStage(m, 'onay')} className={chipCls(false)}>Onaylandı</button>}
                  <button onClick={() => openCopy(m)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Kopyala" title="Kopyala"><Copy size={14} /></button>
                  <button onClick={() => openEdit(m)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Düzenle"><Pencil size={14} /></button>
                  {isAdmin && <button onClick={() => remove(m)} className="p-2 rounded-lg border border-[#d9dfeb] text-red-500 hover:bg-red-50" aria-label="Sil"><Trash2 size={14} /></button>}
                </div>
              </div>
            );
          })}
        </div>
        </div>
      )}

      {detailId && (() => {
        const det = items.find(x => x.id === detailId);
        if (!det) return null;
        const dst = stageOf(det.stage);
        const chart = charts.find(c => String(c.id) === String(det.size_chart_id));
        const mats = sortByType(arr(det.materials), MATERIAL_TYPES);
        const sams = arr(det.samples);
        const fields = [
          ['Model', det.model_name], ['Müşteri', det.customer], ['Sezon', det.season], ['Koleksiyon', det.collection],
          ['Hedef Fiyat', money(det.target_price, det.currency)], ['Maliyet', money(det.est_cost, det.currency)],
          ['Ölçü Tablosu', chart ? (chart.model_name || chart.customer || 'Var') : '-'],
          ['Üretim Dosyası', det.production_file_id ? 'Oluşturuldu' : '-'],
        ];
        return (
          <div className="fixed inset-0 z-90 flex items-center justify-center p-0 md:p-6 bg-[#14213d]/60 backdrop-blur-sm" onClick={() => setDetailId(null)}>
            <div className="relative bg-white w-full max-w-3xl h-full md:h-auto md:max-h-[92vh] rounded-none md:rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-[#e6eaf2] flex justify-between items-center shrink-0">
                <span className="text-[10px] font-black text-[#8a93a6] uppercase tracking-widest">Model Detayı</span>
                <button onClick={() => setDetailId(null)} className="p-2 bg-[#f3f5fa] text-[#5b6578] rounded-xl hover:bg-red-50 hover:text-red-500"><X size={18} /></button>
              </div>

              <div className="flex-1 overflow-y-auto">
                <div className="p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row gap-5">
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: dst.color }}>{dst.label}</span>
                      </div>
                      {fields.map(([k, v]) => (
                        <div key={k} className="flex items-baseline gap-2 min-w-0">
                          <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest w-28 shrink-0">{k}</span>
                          <span className="text-sm font-black text-[#1e3160] uppercase min-w-0 wrap-break-word">{v || '-'}</span>
                        </div>
                      ))}
                    </div>
                    <div className="order-first sm:order-last mx-auto sm:mx-0 w-44 h-56 sm:w-40 sm:h-52 bg-white rounded-xl border border-[#e6eaf2] overflow-hidden shrink-0 flex items-center justify-center">
                      {det.model_image ? <img src={det.model_image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={28} className="text-[#d9dfeb]" />}
                    </div>
                  </div>

                  {det.notes && (
                    <div className="border border-[#e6eaf2] rounded-xl p-4">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest mb-1">Notlar</p>
                      <p className="text-xs font-bold text-[#1f2937] whitespace-pre-wrap wrap-break-word">{det.notes}</p>
                    </div>
                  )}

                  {sams.length > 0 && (
                    <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-2">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Numune Geçmişi</p>
                      {sams.map((sm, i) => {
                        const ss = sampleStatusOf(sm.status);
                        return (
                          <div key={sm.id || i} className="flex items-start gap-3">
                            <div className="w-12 h-12 rounded-lg border border-[#e6eaf2] bg-white overflow-hidden shrink-0 flex items-center justify-center">
                              {sm.photo ? <img src={sm.photo} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={14} className="text-[#d9dfeb]" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-black text-[#0b0f1a] uppercase">{sm.kind}</span>
                                <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: ss.color }}>{ss.label}</span>
                                <span className="text-[10px] font-bold text-[#8a93a6]">{fmtDate(sm.date)}</span>
                              </div>
                              {sm.comment && <p className="text-[11px] font-bold text-[#374151] mt-0.5 whitespace-pre-wrap wrap-break-word">{sm.comment}</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {mats.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Malzeme / Baskı / Nakış</p>
                      {mats.map((x, i) => {
                        const imgs = imgItems(x);
                        const lines = [['Ad', x.title], ['Detay', x.detail], ['Konum', x.position], ['Ebat', x.size], ['Not', x.note]].filter(r => r[1]);
                        return (
                          <div key={x.id || i} className="border border-[#e6eaf2] rounded-xl p-4">
                            <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>{labelOf(x)}</span>
                            <div className="mt-2 space-y-0.5">
                              {lines.map(([k, v]) => (
                                <div key={k} className="flex items-baseline gap-2 min-w-0">
                                  <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest w-14 shrink-0">{k}</span>
                                  <span className="text-xs font-bold text-[#1f2937] min-w-0 wrap-break-word">{v}</span>
                                </div>
                              ))}
                            </div>
                            {imgs.length > 0 && (
                              <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                                {imgs.map((im, k) => (
                                  <div key={k} className="min-w-0">
                                    <div className="aspect-square rounded-lg border border-[#e6eaf2] bg-white overflow-hidden flex items-center justify-center">
                                      <img src={im.url} className="w-full h-full object-contain" alt="" />
                                    </div>
                                    {im.caption && <p className="text-[10px] font-bold text-[#374151] mt-1 wrap-break-word">{im.caption}</p>}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-[#e6eaf2] shrink-0 flex flex-wrap gap-2 justify-end">
                <button onClick={() => { setDetailId(null); openEdit(det); }} className={chipCls(false) + ' flex items-center gap-1.5'}><Pencil size={13} /> Düzenle</button>
                <button onClick={() => { setDetailId(null); openCopy(det); }} className={chipCls(false) + ' flex items-center gap-1.5'}><Copy size={13} /> Kopyala</button>
                <button onClick={() => makePdf(det, 'print')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Yazdır</button>
                {canShare && <button onClick={() => makePdf(det, 'share')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Paylaş</button>}
                <button onClick={() => makePdf(det, 'save')} disabled={!!pdfBusy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                  {pdfBusy === det.id + 'save' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF İndir
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {form && (
        <div className="fixed inset-0 z-100 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl my-6 border border-[#e6eaf2]">
            <div className="flex items-center justify-between p-5 border-b border-[#e6eaf2]">
              <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg">{form.id ? 'Modeli Düzenle' : 'Yeni Koleksiyon Modeli'}</h2>
              <button onClick={() => setForm(null)} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
            </div>

            <div className="p-5 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-4">
                <div className="space-y-2">
                  <div className="w-full h-32 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden">
                    {form.model_image ? <img src={form.model_image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={20} className="text-[#aab2c3]" />}
                  </div>
                  <label className={chipCls(false) + ' cursor-pointer flex items-center justify-center gap-1 w-full'}>
                    {uploading === 'main' ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} Resim
                    <input type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files[0], u => setF('model_image', u), 'main')} />
                  </label>
                </div>
                <div className="space-y-3">
                  <div className="space-y-1"><span className={labelCls}>Model Adı / Kodu</span><input className={inputCls} value={form.model_name} onChange={e => setF('model_name', e.target.value)} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className={labelCls}>Sezon</span>
                      <input className={inputCls} list="cm-seasons" value={form.season} onChange={e => setF('season', e.target.value)} placeholder="örn. SS27" />
                      <datalist id="cm-seasons">{seasons.map(s => <option key={s} value={s} />)}</datalist>
                    </div>
                    <div className="space-y-1">
                      <span className={labelCls}>Koleksiyon</span>
                      <input className={inputCls} list="cm-colls" value={form.collection} onChange={e => setF('collection', e.target.value)} placeholder="örn. Yaz Kapsül" />
                      <datalist id="cm-colls">{uniq('collection').map(s => <option key={s} value={s} />)}</datalist>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <span className={labelCls}>Müşteri</span>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {allCustomers.map(c => <button key={c} onClick={() => setF('customer', lc(form.customer) === lc(c) ? '' : titleCase(c))} className={chipCls(lc(form.customer) === lc(c))} style={lc(form.customer) === lc(c) ? { background: NAVY } : {}}>{c}</button>)}
                </div>
                <input className={inputCls} value={form.customer} onChange={e => setF('customer', e.target.value)} onBlur={e => setF('customer', titleCase(e.target.value))} placeholder="Listede yoksa yazın" />
              </div>

              <div className="space-y-2">
                <span className={labelCls}>Aşama</span>
                <div className="flex gap-1.5 flex-wrap">{STAGES.map(s => <button key={s.key} onClick={() => setF('stage', s.key)} className={chipCls(form.stage === s.key)} style={form.stage === s.key ? { background: s.color } : {}}>{s.label}</button>)}</div>
              </div>

              <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
                <span className={labelCls}>Fiyat / Maliyet Notları</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="space-y-1"><span className={labelCls}>Hedef / teklif fiyatı</span><input type="number" step="any" min="0" className={inputCls} value={form.target_price} onChange={e => setF('target_price', e.target.value)} /></div>
                  <div className="space-y-1"><span className={labelCls}>Tahmini maliyet</span><input type="number" step="any" min="0" className={inputCls} value={form.est_cost} onChange={e => setF('est_cost', e.target.value)} /></div>
                  <div className="space-y-1 col-span-2 sm:col-span-1"><span className={labelCls}>Para birimi</span>
                    <div className="flex flex-wrap gap-1.5">{CURRENCIES.map(c => <button key={c} onClick={() => setF('currency', c)} className={chipCls(form.currency === c)} style={form.currency === c ? { background: NAVY } : {}}>{c}</button>)}</div>
                  </div>
                </div>
                {Number(form.target_price) > 0 && Number(form.est_cost) > 0 && (
                  <div className="text-[11px] font-black text-[#1f2937]">Tahmini marj: {money(Number(form.target_price) - Number(form.est_cost), form.currency)} (%{(((Number(form.target_price) - Number(form.est_cost)) / Number(form.target_price)) * 100).toFixed(1)})</div>
                )}
              </div>

              {/* MALZEMELER */}
              <div className="space-y-3">
                <span className={labelCls}>Kumaş / Garni / Aksesuar / Etiket / Baskı - Nakış</span>
                <div className="text-[10px] font-bold text-[#8a93a6]">Bir türe tıkla, altında açıklama ve resimlerini ekle, Kaydet'e bas. Sonra başka türe geçebilirsin; önceki türün bilgileri silinmez (● işaretli türlerde bilgi var).</div>
                <div className="flex gap-1.5 flex-wrap">
                  {MATERIAL_TYPES.map(t => {
                    const active = activeMat === t;
                    const has = matFilled(t);
                    return (
                      <button key={t} onClick={() => selectMatType(t)} className={chipCls(active)} style={active ? { background: NAVY } : (has ? { borderColor: NAVY } : {})}>
                        {has && <span className={active ? 'text-white' : 'text-[#14213d]'}>● </span>}{t}
                      </button>
                    );
                  })}
                </div>
                {!activeMat && <div className="text-[10px] font-bold text-[#8a93a6] border border-dashed border-[#d9dfeb] rounded-xl p-4 text-center uppercase tracking-widest">Bir tür seçin</div>}
                {form.materials.map((x, i) => {
                  if (x.type !== activeMat) return null;
                  const isPl = PLACEMENT_KINDS.includes(x.type);
                  return (
                    <div key={x.id || i} className="border border-[#14213d] rounded-xl p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-[#0b0f1a] uppercase tracking-widest">{labelOf(x)}{x.type === 'Garni' && form.materials.filter(y => y.type === 'Garni').length > 1 ? ` ${form.materials.filter(y => y.type === 'Garni').indexOf(x) + 1}` : ''}</span>
                        <div className="flex items-center gap-2">
                          {savedMsg && <span className="text-[10px] font-black text-[#34a853] uppercase tracking-widest">{savedMsg}</span>}
                          <button onClick={() => persist(false)} disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Kaydet
                          </button>
                          <button onClick={() => removeMat(i)} className="text-red-500 p-1" aria-label="Bölümü sil"><Trash2 size={14} /></button>
                        </div>
                      </div>
                      {x.type === 'Garni' && form.materials.filter(y => y.type === 'Garni').indexOf(x) === form.materials.filter(y => y.type === 'Garni').length - 1 && form.materials.filter(y => y.type === 'Garni').length < 4 && (
                        <button onClick={addGarni} className="self-start px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]">+ Yeni Garni (en çok 4)</button>
                      )}
                      {x.type === 'Diğer' && (
                        <div className="flex gap-2">
                          <input className={inputCls} value={x.typeLabel || ''} onChange={e => setMat(i, 'typeLabel', e.target.value)} placeholder="Bu kalemin adı (örn. Poşet etiketi, Askı, Kordon, Hangtag)" />
                          <button onClick={addOtherMat} className="px-3 shrink-0 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]">+ Yeni Diğer</button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input className={inputCls} value={x.title} onChange={e => setMat(i, 'title', e.target.value)} placeholder={isPl ? 'Başlık (örn. Ön göğüs logo)' : 'Ad (örn. 4 delikli düğme)'} />
                        <input className={inputCls} value={x.detail} onChange={e => setMat(i, 'detail', e.target.value)} placeholder="Detay (renk, ölçü, içerik, kod)" />
                        {isPl && <input className={inputCls} value={x.position} onChange={e => setMat(i, 'position', e.target.value)} placeholder="Pozisyon (örn. Sol göğüs, omuzdan 12 cm aşağı)" />}
                        {isPl && <input className={inputCls} value={x.size} onChange={e => setMat(i, 'size', e.target.value)} placeholder="Ölçü (örn. 8 x 5 cm)" />}
                        <input className={inputCls + (isPl ? ' sm:col-span-2' : '')} value={x.note} onChange={e => setMat(i, 'note', e.target.value)} placeholder="Not" />
                      </div>
                      {(x.type === 'Kumaş' || x.type === 'Garni') && (
                        <div className="rounded-xl bg-[#f3f5fa] border border-[#d9dfeb] p-3 space-y-2">
                          <p className={labelCls}>Kumaş bilgisi (siparişe aktarılır)</p>
                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                            <div className="space-y-1"><span className={labelCls}>Tip</span>
                              <select className={inputCls} value={x.ftype || 'Örme'} onChange={e => setMat(i, 'ftype', e.target.value)}><option>Örme</option><option>Dokuma</option></select></div>
                            <div className="space-y-1 sm:col-span-2 min-w-0"><span className={labelCls}>İçerik</span><input className={inputCls} value={x.fcontent || ''} onChange={e => setMat(i, 'fcontent', e.target.value)} placeholder="%100 Pamuk" /></div>
                            <div className="space-y-1"><span className={labelCls}>GSM</span><input className={inputCls} value={x.fgsm || ''} onChange={e => setMat(i, 'fgsm', e.target.value)} /></div>
                            {x.type === 'Kumaş' && <div className="space-y-1"><span className={labelCls}>En (cm)</span><input className={inputCls} value={x.fwidth || ''} onChange={e => setMat(i, 'fwidth', e.target.value)} /></div>}
                            <div className="space-y-1"><span className={labelCls}>Birim gider ({(x.ftype || 'Örme') === 'Dokuma' ? 'Mt' : 'Kg'})</span><input className={inputCls} inputMode="decimal" value={x.fper || ''} onChange={e => setMat(i, 'fper', e.target.value)} placeholder="0,35" /></div>
                          </div>
                          <p className="text-[9px] font-bold text-[#8a93a6]">Ad alanı kumaşın cinsi olarak (örn. Şardonlu Üç İplik) siparişe yazılır.</p>
                        </div>
                      )}
                      {ACC_TYPES.includes(x.type) && (
                        <div className="rounded-xl bg-[#f3f5fa] border border-[#d9dfeb] p-3 space-y-2">
                          <p className={labelCls}>Aksesuar sipariş bilgisi (Aksesuar sayfasına otomatik açılır)</p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="space-y-1"><span className={labelCls}>{x.type === 'Koli' ? 'Koliye adet' : 'Ürün başına'}</span><input className={inputCls} inputMode="decimal" value={(x.type === 'Koli' ? x.acc_per_box : x.acc_per_piece) || ''} onChange={e => setMat(i, x.type === 'Koli' ? 'acc_per_box' : 'acc_per_piece', e.target.value)} placeholder={x.type === 'Koli' ? '12' : '1'} /></div>
                            <div className="space-y-1"><span className={labelCls}>Birim</span><input className={inputCls} value={x.acc_unit || ''} onChange={e => setMat(i, 'acc_unit', e.target.value)} placeholder="adet / mt" /></div>
                            <div className="space-y-1 col-span-2"><span className={labelCls}>Tedarikçi</span><input className={inputCls} value={x.supplier || ''} onChange={e => setMat(i, 'supplier', e.target.value)} /></div>
                          </div>
                        </div>
                      )}
                      <ImagePicker items={imgItems(x)} busy={uploading === 'm' + i} onAdd={(fl) => addMatImages(i, fl)} onRemove={(k) => delMatImage(i, k)} onCaption={(k, v) => capMatImage(i, k, v)} />
                    </div>
                  );
                })}
              </div>

              {/* NUMUNE GEÇMİŞİ */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Numune Geçmişi ve Müşteri Yorumları</span>
                  <button onClick={addSample} className={chipCls(false) + ' flex items-center gap-1'}><Plus size={12} /> Numune Turu Ekle</button>
                </div>
                {form.samples.length === 0 && <div className="text-[10px] font-bold text-[#8a93a6] border border-dashed border-[#d9dfeb] rounded-xl p-4 text-center uppercase tracking-widest">Henüz numune turu yok</div>}
                {form.samples.map((s, i) => (
                  <div key={s.id || i} className="border border-[#e6eaf2] rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex gap-1.5 flex-wrap">{SAMPLE_KINDS.map(k => <button key={k} onClick={() => setSm(i, 'kind', k)} className={chipCls(s.kind === k)} style={s.kind === k ? { background: NAVY } : {}}>{k}</button>)}</div>
                      <button onClick={() => delSm(i)} className="text-red-500 p-1" aria-label="Sil"><Trash2 size={14} /></button>
                    </div>
                    <div className="flex gap-1.5 flex-wrap items-center">
                      <span className={labelCls + ' mr-1'}>Müşteri</span>
                      {SAMPLE_STATUS.map(x => <button key={x.key} onClick={() => setSm(i, 'status', x.key)} className={chipCls(s.status === x.key)} style={s.status === x.key ? { background: x.color } : {}}>{x.label}</button>)}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-3">
                      <div className="space-y-2">
                        <div className="w-full h-20 rounded-lg border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden">
                          {s.photo ? <img src={s.photo} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={16} className="text-[#aab2c3]" />}
                        </div>
                        <label className={chipCls(false) + ' cursor-pointer flex items-center justify-center gap-1 w-full'}>
                          {uploading === 's' + i ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} Foto
                          <input type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files[0], u => setSm(i, 'photo', u), 's' + i)} />
                        </label>
                      </div>
                      <div className="space-y-2">
                        <input type="date" className={inputCls} value={s.date} onChange={e => setSm(i, 'date', e.target.value)} />
                        <textarea rows={3} className={areaCls} value={s.comment} onChange={e => setSm(i, 'comment', e.target.value)} placeholder="Müşteri yorumu / revizyon notu (örn. omuz 1 cm daralsın, renk bir ton açık olsun)" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <span className={labelCls}>Ölçü Tablosu</span>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  <button onClick={() => setF('size_chart_id', '')} className={chipCls(!form.size_chart_id)} style={!form.size_chart_id ? { background: NAVY } : {}}>Yok</button>
                  {formCharts.map(c => {
                    const on = String(form.size_chart_id) === String(c.id);
                    return <button key={c.id} onClick={() => setF('size_chart_id', String(c.id))} className={chipCls(on)} style={on ? { background: NAVY } : {}}>{c.model_name}{c.customer ? ` (${c.customer})` : ''}</button>;
                  })}
                  {formCharts.length === 0 && <span className="text-[10px] font-bold text-[#c3cad9] uppercase">Ölçü tablosu yok (Ölçü sayfasından ekleyin)</span>}
                </div>
              </div>

              <div className="space-y-1">
                <span className={labelCls}>Notlar</span>
                <textarea rows={3} className={areaCls} value={form.notes} onChange={e => setF('notes', e.target.value)} />
              </div>
            </div>

            {error && <div className="mx-5 mb-3 text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}
            <div className="p-5 border-t border-[#e6eaf2] flex justify-end gap-2">
              <button onClick={() => setForm(null)} className="px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border border-[#d9dfeb] text-[#1f2937]">Vazgeç</button>
              <button onClick={save} disabled={saving} className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Kaydet
              </button>
            </div>
          </div>
        </div>
      )}

      {transfer && (
          <OrderTransferModal models={transfer} charts={charts} makeDraft={productionDraft} onClose={() => setTransfer(null)} onDone={(msg) => { setInfo(msg); setSel(new Set()); load(); }} />
      )}

      {tpFor && (
        <TechPackModal
          title={[tpFor.customer, tpFor.model_name].filter(Boolean).join(' / ')}
          value={tpFor.tech_pack}
          onClose={() => setTpFor(null)}
          onSave={async (tp) => { if (await saveTp(tp)) setTpFor(null); }}
          onPdf={pdfTp}
          saving={tpSaving}
          pdfBusy={tpBusy}
          error={tpError}
        />
      )}
    </div>
  );
}