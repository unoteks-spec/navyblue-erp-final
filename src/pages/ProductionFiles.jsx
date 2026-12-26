import React, { useEffect, useMemo, useState } from 'react';
import { supabase, uploadModelImage } from '../api/orderService';
import { useIsAdmin } from '../utils/useIsAdmin';
import { SIZE_ORDER } from '../constants/sizes';
import { Plus, Trash2, Save, X, Search, Loader2, FileText, Pencil, Download, UploadCloud, Image as ImageIcon } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { pdfFooters, pdfFileName } from '../utils/pdfStandard';
import autoTable from 'jspdf-autotable';
import TechPackModal from '../components/TechPackModal';
import { buildTechPack } from '../utils/techPack';

const NAVY = '#14213d';
const NAVY_RGB = [20, 33, 61];
const GRAY_TEXT = [31, 41, 55];
const GRAY_LIGHT = [138, 147, 166];
const LINE = [217, 223, 235];

const PLACEMENT_TYPES = ['Baskı', 'Nakış', 'Patch', 'Etiket', 'Karton Etiket', 'Yıkama Talimatı', 'Aplike', 'Diğer'];
const STATUSES = [
  { key: 'taslak', label: 'Taslak', color: '#8a93a6' },
  { key: 'hazir', label: 'Hazır', color: '#2b4a8b' },
  { key: 'gonderildi', label: 'Fasona Gönderildi', color: '#34a853' },
];
const statusOf = (k) => STATUSES.find(s => s.key === k) || STATUSES[0];

const trClean = (str) => {
  if (str === null || str === undefined || str === '') return '-';
  return String(str)
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G').replace(/ü/g, 'u').replace(/Ü/g, 'U')
    .replace(/ş/g, 's').replace(/Ş/g, 'S').replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O').replace(/ç/g, 'c').replace(/Ç/g, 'C');
};
const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const label = (s) => (['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'].includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
const orderTotal = (o) => Object.values(o?.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
const arr = (v) => (Array.isArray(v) ? v : []);

// Kesim adetlerini sipariş beden anahtarlarına eşler
const normalizeCut = (o) => {
  const qtyKeys = Object.keys(o?.qty_by_size || {});
  const labelToKey = {};
  qtyKeys.forEach(k => { labelToKey[label(k)] = k; });
  const out = {};
  Object.entries(o?.cutting_qty || {}).forEach(([k, v]) => {
    const nk = qtyKeys.includes(k) ? k : (labelToKey[k] || k);
    out[nk] = Number(out[nk] || 0) + Number(v || 0);
  });
  return out;
};

// Resmi indirip JPEG'e çevirir (webp vb. için)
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

const emptyForm = () => ({
  id: null, order_id: '', customer: '', article: '', color: '', model: '', model_image: '',
  fason_name: '', due: '', placements: [], sewingText: '', packingText: '', general_notes: '',
  size_chart_id: '', collection_id: '', status: 'taslak', materials: [],
});
const MATERIAL_TYPES = ['Kumaş', 'Garni', 'Düğme', 'Fermuar', 'Lastik', 'Poşet', 'Koli', 'Diğer'];
const emptyMaterial = () => ({ id: Math.random().toString(36).slice(2, 10), type: 'Kumaş', title: '', detail: '', note: '', images: [] });
const emptyPlacement = () => ({ type: 'Baskı', title: '', position: '', size: '', note: '', images: [] });

export default function ProductionFiles() {
  const isAdmin = useIsAdmin();
  const [files, setFiles] = useState([]);
  const [orders, setOrders] = useState([]);
  const [charts, setCharts] = useState([]);
  const [collChart, setCollChart] = useState({});
  const [accessories, setAccessories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [pdfBusy, setPdfBusy] = useState('');
  const [manual, setManual] = useState(false);
  const [activeMat, setActiveMat] = useState(null);
  const [activePl, setActivePl] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [fabSupp, setFabSupp] = useState({});
  const [tpFor, setTpFor] = useState(null);
  const [tpSaving, setTpSaving] = useState(false);
  const [tpBusy, setTpBusy] = useState(false);
  const [tpError, setTpError] = useState('');

  const [search, setSearch] = useState('');
  const [custFilter, setCustFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [pickCustomer, setPickCustomer] = useState('');
  const [pickSearch, setPickSearch] = useState('');

  const load = async () => {
    setLoading(true);
    const [f, o, c, a, cm, fo] = await Promise.all([
      supabase.from('production_files').select('*').order('updated_at', { ascending: false }),
      supabase.from('orders').select('id, article, color, model, customer, order_no, due, model_image, qty_by_size, cutting_qty, fabrics, is_archived'),
      supabase.from('size_charts').select('id, customer, model_name, garment_type, selected_sizes, measurements, model_image'),
      supabase.from('accessories').select('category, name, unit, order_id, order_ids, per_piece, per_box, calc_mode, waste_pct, manual_qty'),
      supabase.from('collection_models').select('id, size_chart_id'),
      supabase.from('fabric_orders').select('supplier_name, fabric_order_items(order_id, fab_key)'),
    ]);
    if (f.error) setError('Üretim dosyaları yüklenemedi: ' + f.error.message + ' (production_collection_tables.sql çalıştırıldı mı?)');
    else setError('');
    setFiles(f.data || []);
    setOrders(o.data || []);
    setCharts(c.data || []);
    setAccessories(a.data || []);
    const cmap = {}; (cm.data || []).forEach(x => { if (x.size_chart_id) cmap[String(x.id)] = String(x.size_chart_id); });
    setCollChart(cmap);
    const fmap = {};
    (fo.data || []).forEach(po => arr(po.fabric_order_items).forEach(it => { if (po.supplier_name) fmap[`${it.order_id}_${it.fab_key}`] = po.supplier_name; }));
    setFabSupp(fmap);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const orderMap = useMemo(() => { const m = {}; orders.forEach(o => { m[String(o.id)] = o; }); return m; }, [orders]);
  const chartMap = useMemo(() => { const m = {}; charts.forEach(c => { m[String(c.id)] = c; }); return m; }, [charts]);

  const customers = useMemo(() => [...new Set(files.map(f => f.customer || orderMap[String(f.order_id)]?.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')), [files, orderMap]);

  const view = (f) => {
    const o = f.order_id ? orderMap[String(f.order_id)] : null;
    const chartId = f.size_chart_id || (f.collection_id ? collChart[String(f.collection_id)] : '') || '';
    return {
      ...f,
      size_chart_id: chartId,
      o,
      customer: o?.customer || f.customer,
      article: o?.article || f.article,
      color: o?.color || f.color,
      model: o?.model || f.model,
      image: f.model_image || o?.model_image || chartMap[String(chartId)]?.model_image || '',
    };
  };

  const filtered = useMemo(() => {
    const q = lc(search.trim());
    return files.map(view).filter(v => {
      if (custFilter && v.customer !== custFilter) return false;
      if (statusFilter && v.status !== statusFilter) return false;
      if (q && ![v.customer, v.article, v.color, v.model, v.fason_name, v.o?.order_no].map(lc).join(' ').includes(q)) return false;
      return true;
    });
  }, [files, orderMap, chartMap, search, custFilter, statusFilter]);

  const chipCls = (active) => `px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`;
  const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const areaCls = 'w-full px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';

  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const openNew = () => { setActiveMat(null); setActivePl(null); setForm(emptyForm()); setManual(false); setPickCustomer(''); setPickSearch(''); setError(''); };
  const openEdit = (f) => {
    setActiveMat(null); setActivePl(null);
    setForm({
      id: f.id, order_id: f.order_id || '', customer: f.customer || '', article: f.article || '', color: f.color || '', model: f.model || '',
      model_image: f.model_image || '', fason_name: f.fason_name || '', due: f.due || '',
      placements: arr(f.placements).map(p => ({ ...emptyPlacement(), ...p, images: imgItems(p) })),
      sewingText: arr(f.sewing_steps).join('\n'), packingText: arr(f.packing_steps).join('\n'),
      general_notes: f.general_notes || '', size_chart_id: f.size_chart_id || (f.collection_id ? collChart[String(f.collection_id)] : '') || '', collection_id: f.collection_id || '', status: f.status || 'taslak',
      materials: arr(f.materials).map(x => ({ ...x, images: imgItems(x) })),
    });
    setManual(!f.order_id);
    setPickCustomer(orderMap[String(f.order_id)]?.customer || '');
    setPickSearch(''); setError('');
  };

  const pickOrders = useMemo(() => {
    const q = lc(pickSearch.trim());
    return orders.filter(o => !o.is_archived || String(o.id) === String(form?.order_id)).filter(o => {
      if (pickCustomer && o.customer !== pickCustomer) return false;
      if (q && ![o.article, o.color, o.model, o.order_no, o.customer].map(lc).join(' ').includes(q)) return false;
      return true;
    });
  }, [orders, pickCustomer, pickSearch, form?.order_id]);
  const orderCustomers = useMemo(() => [...new Set(orders.filter(o => !o.is_archived).map(o => o.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')), [orders]);

  const selOrder = form?.order_id ? orderMap[String(form.order_id)] : null;

  // Seçili sipariş/model için uygun ölçü tabloları
  const suggestedCharts = useMemo(() => {
    if (!form) return [];
    const cust = selOrder?.customer || form.customer;
    const names = [selOrder?.article, selOrder?.model, form.article, form.model].map(lc).filter(Boolean);
    return charts.filter(c => (!cust || lc(c.customer) === lc(cust)))
      .sort((a, b) => {
        const sa = names.some(n => lc(a.model_name).includes(n) || n.includes(lc(a.model_name))) ? 0 : 1;
        const sb = names.some(n => lc(b.model_name).includes(n) || n.includes(lc(b.model_name))) ? 0 : 1;
        return sa - sb;
      });
  }, [charts, form, selOrder]);

  const upload = async (file, onDone, key) => {
    if (!file) return;
    setUploading(key);
    try { onDone(await uploadModelImage(file)); } catch (e) { setError('Resim yüklenemedi.'); }
    setUploading('');
  };

  const addPlacement = () => setForm(f => ({ ...f, placements: [...f.placements, emptyPlacement()] }));
  const setPl = (i, k, v) => setForm(f => ({ ...f, placements: f.placements.map((p, idx) => idx === i ? { ...p, [k]: v } : p) }));
  const delPl = (i) => setForm(f => ({ ...f, placements: f.placements.filter((_, idx) => idx !== i) }));

  // Türe tıklamak o türün bölümünü gösterir (veri silinmez); bölüm yoksa oluşturulur.
  const selectType = (listKey, t) => {
    if (!form[listKey].some(x => x.type === t)) setForm(f => ({ ...f, [listKey]: [...f[listKey], { ...(listKey === 'materials' ? emptyMaterial() : emptyPlacement()), type: t }] }));
    (listKey === 'materials' ? setActiveMat : setActivePl)(t);
  };
  const addOther = (listKey) => setForm(f => ({ ...f, [listKey]: [...f[listKey], { ...(listKey === 'materials' ? emptyMaterial() : emptyPlacement()), type: 'Diğer' }] }));
  const removeItem = (listKey, i) => {
    const x = form[listKey][i];
    const filled = x.title || x.detail || x.note || x.position || x.size || imgItems(x).length;
    if (filled && !window.confirm(`${x.type} bölümü, açıklamaları ve resimleri silinsin mi?`)) return;
    setForm(f => ({ ...f, [listKey]: f[listKey].filter((_, idx) => idx !== i) }));
    if (listKey === 'materials' && activeMat === x.type) setActiveMat(null);
    if (listKey === 'placements' && activePl === x.type) setActivePl(null);
  };
  const hasContent = (listKey, t) => form[listKey].some(x => x.type === t && (x.title || x.detail || x.note || x.position || x.size || imgItems(x).length));
  const addMat = () => setForm(f => ({ ...f, materials: [...f.materials, emptyMaterial()] }));
  const setMat = (i, k, v) => setForm(f => ({ ...f, materials: f.materials.map((x, idx) => idx === i ? { ...x, [k]: v } : x) }));
  const delMat = (i) => setForm(f => ({ ...f, materials: f.materials.filter((_, idx) => idx !== i) }));

  const addImages = async (listKey, i, fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading(listKey[0] + i);
    for (const f of files) {
      try {
        const url = await uploadModelImage(f);
        setForm(fm => ({ ...fm, [listKey]: fm[listKey].map((x, idx) => idx === i ? { ...x, images: [...imgItems(x), { url, caption: '' }], image: '' } : x) }));
      } catch (e) { setError('Resim yüklenemedi.'); }
    }
    setUploading('');
  };
  const delImage = (listKey, i, k) => setForm(fm => ({ ...fm, [listKey]: fm[listKey].map((x, idx) => idx === i ? { ...x, images: imgItems(x).filter((_, j) => j !== k), image: '' } : x) }));
  const capImage = (listKey, i, k, val) => setForm(fm => ({ ...fm, [listKey]: fm[listKey].map((x, idx) => idx === i ? { ...x, images: imgItems(x).map((it, j) => j === k ? { ...it, caption: val } : it), image: '' } : x) }));

  const lines = (t) => String(t || '').split('\n').map(s => s.trim()).filter(Boolean);

  const persist = async (close) => {
    if (!form.order_id && !(form.customer.trim() && (form.article.trim() || form.model.trim()))) {
      setError('Bir sipariş seçin veya müşteri ile artikel/model bilgisini elle girin.'); return;
    }
    setSaving(true); setError('');
    const payload = {
      order_id: form.order_id ? String(form.order_id) : null,
      customer: form.customer.trim() || null, article: form.article.trim() || null,
      color: form.color.trim() || null, model: form.model.trim() || null,
      model_image: form.model_image || null,
      fason_name: form.fason_name.trim() || null, due: form.due || null,
      placements: form.placements.filter(p => p.title || p.position || imgsOf(p).length || p.note),
      materials: form.materials.filter(x => x.title || x.detail || x.note || imgsOf(x).length),
      sewing_steps: lines(form.sewingText), packing_steps: lines(form.packingText),
      general_notes: form.general_notes.trim() || null,
      size_chart_id: form.size_chart_id ? String(form.size_chart_id) : null,
      collection_id: form.collection_id || null,
      status: form.status, updated_at: new Date().toISOString(),
    };
    let res;
    if (form.id) {
      res = await supabase.from('production_files').update(payload).eq('id', form.id);
    } else {
      res = await supabase.from('production_files').insert([payload]).select('id').single();
      if (!res.error && res.data?.id) setForm(f => ({ ...f, id: res.data.id }));
    }
    setSaving(false);
    if (res.error) { setError('Kaydedilemedi: ' + res.error.message); return; }
    if (close) setForm(null);
    else { setSavedMsg('Kaydedildi'); setTimeout(() => setSavedMsg(''), 2000); }
    load();
  };
  const save = () => persist(true);

  const remove = async (v) => {
    if (!window.confirm(`${v.customer || ''} ${v.article || v.model || ''} üretim dosyası silinsin mi?`)) return;
    const { error: e } = await supabase.from('production_files').delete().eq('id', v.id);
    if (e) setError('Silinemedi: ' + e.message);
    load();
  };

  const setStatus = async (v, status) => {
    await supabase.from('production_files').update({ status, updated_at: new Date().toISOString() }).eq('id', v.id);
    load();
  };

  // ───────────── PDF ─────────────
  const buildPdf = async (v, opts = {}) => {
    const o = v.o;
    const showFabric = opts.fabric !== false, showAcc = opts.acc !== false, showChart = opts.chart !== false;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const PAGE_H = 297, BOTTOM = 280;
    let y = 0;
    const newPage = () => { doc.addPage(); y = 20; };
    const ensure = (h) => { if (y + h > BOTTOM) newPage(); };
    const section = (title) => {
      ensure(14);
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...GRAY_LIGHT);
      doc.text(trClean(title).toUpperCase(), 14, y); y += 3;
    };

    // Üst başlık
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...GRAY_LIGHT);
    doc.text('ALFA SPOR GIYIM SAN. TIC. LTD. STI.', 14, 16);
    doc.setFontSize(20); doc.setTextColor(...NAVY_RGB);
    doc.text('Uretim Dosyasi', 14, 26);
    doc.setFontSize(9);
    doc.text(new Date().toLocaleDateString('tr-TR'), 196, 16, { align: 'right' });
    if (o?.order_no) { doc.setFont('Helvetica', 'normal'); doc.setTextColor(...GRAY_TEXT); doc.text(`#${trClean(o.order_no)}`, 196, 22, { align: 'right' }); }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(14, 32, 196, 32);

    const fields = [
      ['MUSTERI', v.customer], ['ARTIKEL', v.article], ['RENK', v.color], ['MODEL', v.model],
      ['FASON', v.fason_name], ['TERMIN', fmtDate(v.due || o?.due)],
    ];
    let fy = 42;
    fields.forEach(([l, val]) => {
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 14, fy);
      doc.setFontSize(11); doc.setTextColor(...NAVY_RGB);
      doc.text(trClean(val).toUpperCase().substring(0, 28), 40, fy); fy += 9;
    });
    const img = await loadImageForPdf(v.image);
    drawImageFit(doc, img, 142, 37, 54, 68);
    y = Math.max(fy, 37 + 68) + 6;

    // Kumaş
    const main = o?.fabrics?.main;
    if (showFabric && main?.kind) {
      section('Ana Kumas');
      autoTable(doc, {
        startY: y,
        head: [['Cinsi', 'Renk', 'Icerik', 'GSM', 'En']],
        body: [[trClean(main.kind).toUpperCase(), trClean(main.color).toUpperCase(), trClean(main.content).toUpperCase(), main.gsm ? `${main.gsm} gr` : '-', main.width ? `${main.width} cm` : '-']],
        theme: 'grid',
        styles: { font: 'Helvetica', fontSize: 9, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2.5 },
        headStyles: { fillColor: [243, 245, 250], textColor: GRAY_LIGHT, fontSize: 7.5, fontStyle: 'bold' },
        margin: { left: 14, right: 14 },
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    // Adetler
    if (o) {
      const sizes = SIZE_ORDER.filter(s => Number(o.qty_by_size?.[s] || 0) > 0 || Number(normalizeCut(o)[s] || 0) > 0);
      const cut = normalizeCut(o);
      const cutTotal = sizes.reduce((a, s) => a + Number(cut[s] || 0), 0);
      section('Adet / Beden Dagilimi');
      autoTable(doc, {
        startY: y,
        head: [['Beden', ...sizes.map(label), 'Toplam']],
        body: [
          ['Siparis', ...sizes.map(s => Number(o.qty_by_size?.[s] || 0)), orderTotal(o)],
          ['Kesilen', ...sizes.map(s => Number(cut[s] || 0) || '-'), cutTotal || '-'],
        ],
        theme: 'grid',
        styles: { font: 'Helvetica', fontSize: sizes.length > 12 ? 7 : 9, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2, halign: 'center' },
        headStyles: { fillColor: NAVY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 0: { halign: 'left', fontStyle: 'bold', textColor: GRAY_LIGHT } },
        margin: { left: 14, right: 14 },
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    // Aksesuarlar (siparişe bağlı olanlar)
    if (showAcc && o) {
      const mine = accessories.filter(a => {
        const ids = (Array.isArray(a.order_ids) && a.order_ids.length ? a.order_ids : (a.order_id ? [a.order_id] : [])).map(String);
        return ids.includes(String(o.id));
      });
      if (mine.length) {
        const total = orderTotal(o);
        section('Aksesuarlar');
        autoTable(doc, {
          startY: y,
          head: [['Kalem', 'Aciklama', 'Miktar / Urun']],
          body: mine.map(a => [
            trClean(a.category).toUpperCase(), trClean(a.name),
            a.calc_mode === 'per_box' ? `1 ${trClean(a.unit)} / ${a.per_box} urun` : `${a.per_piece || 0} ${trClean(a.unit)}`,
          ]),
          theme: 'grid',
          styles: { font: 'Helvetica', fontSize: 9, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2.5 },
          headStyles: { fillColor: [243, 245, 250], textColor: GRAY_LIGHT, fontSize: 7.5, fontStyle: 'bold' },
          margin: { left: 14, right: 14 },
        });
        y = doc.lastAutoTable.finalY + 8;
      }
    }

    // Malzemeler (kumaş / garni / aksesuar / etiket)
    const band = (text) => {
      ensure(16);
      doc.setFillColor(...NAVY_RGB); doc.rect(14, y, 182, 7, 'F');
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
      doc.text(trClean(text).toUpperCase(), 17, y + 4.8); y += 10;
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
    const mats = sortByType(arr(v.materials), MATERIAL_TYPES);
    if (mats.length) {
      ensure(30);
      section('Malzemeler / Garniler / Aksesuarlar');
      await renderMaterials(mats);
    }

    // Baskı / nakış yerleşimleri
    const pls = sortByType(arr(v.placements), PLACEMENT_TYPES);
    if (pls.length) {
      doc.addPage(); y = 20;
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY_RGB);
      doc.text('Baski / Nakis / Etiket Yerlesimleri', 14, y); y += 8;
      for (const p of pls) {
        const items = await loadItems(p);
        ensure(items.length > 1 ? 80 : 78);
        band(`${labelOf(p)}  -  ${p.title || ''}`);
        const fields = [['POZISYON', p.position], ['OLCU', p.size], ['NOT', p.note]];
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
          fields.filter(([, val]) => val).forEach(([l, val]) => {
            doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRAY_LIGHT); doc.text(l, 100, ty); ty += 4;
            doc.setFont('Helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAY_TEXT);
            const wrapped = doc.splitTextToSize(trClean(val), 94);
            doc.text(wrapped, 100, ty); ty += wrapped.length * 4.6 + 3;
          });
          y += 62 + 8;
        } else {
          let ty = y + 2;
          fields.filter(([, val]) => val).forEach(([l, val]) => {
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

    // Talimatlar
    const sewing = arr(v.sewing_steps), packing = arr(v.packing_steps);
    if (sewing.length || packing.length || v.general_notes) {
      doc.addPage(); y = 20;
      const list = (title, items) => {
        if (!items.length) return;
        ensure(16);
        doc.setFillColor(...NAVY_RGB); doc.rect(14, y, 182, 7, 'F');
        doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
        doc.text(trClean(title).toUpperCase(), 17, y + 4.8); y += 12;
        items.forEach((t, i) => {
          const wrapped = doc.splitTextToSize(trClean(t), 172);
          ensure(wrapped.length * 5 + 3);
          doc.setFont('Helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...NAVY_RGB); doc.text(`${i + 1}.`, 14, y);
          doc.setFont('Helvetica', 'normal'); doc.setTextColor(...GRAY_TEXT); doc.text(wrapped, 22, y);
          y += wrapped.length * 5 + 2.5;
        });
        y += 6;
      };
      list('Dikim Talimati', sewing);
      list('Paketleme Talimati', packing);
      if (v.general_notes) list('Genel Notlar', lines(v.general_notes));
    }

    // Ölçü tablosu
    const chart = showChart && v.size_chart_id ? chartMap[String(v.size_chart_id)] : null;
    if (chart) {
      doc.addPage(); y = 20;
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY_RGB);
      doc.text('Olcu Tablosu / Size Chart', 14, y); y += 6;
      doc.setFontSize(9); doc.setTextColor(...GRAY_LIGHT);
      doc.text(trClean(`${chart.customer || ''} - ${chart.model_name || ''}`).toUpperCase(), 14, y); y += 5;
      const sizes = arr(chart.selected_sizes);
      const rows = arr(chart.measurements);
      autoTable(doc, {
        startY: y,
        head: [['Olcu / Measurement', ...sizes.map(label), 'Tol.']],
        body: rows.map(m => [`${trClean(m.tr)} / ${trClean(m.en)}`, ...sizes.map(s => (m.values?.[s] === '' || m.values?.[s] == null ? '-' : m.values[s])), m.tol ? `+/- ${m.tol}` : '-']),
        theme: 'grid',
        styles: { font: 'Helvetica', fontSize: sizes.length > 9 ? 7 : 8.5, textColor: GRAY_TEXT, lineColor: LINE, lineWidth: 0.2, cellPadding: 2, halign: 'center' },
        headStyles: { fillColor: NAVY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
        margin: { left: 14, right: 14 },
      });
    }

    // Alt bilgi
    pdfFooters(doc, { left: `${v.customer || ''} / ${v.article || v.model || ''} / ${v.color || ''}` });
    return doc;
  };

  // ── Tech Pack ──
  const techPackData = (v, tp) => {
    const o = v.o;
    const sizes = o ? SIZE_ORDER.filter(z => Number(o.qty_by_size?.[z] || 0) > 0) : [];
    const chart = v.size_chart_id ? chartMap[String(v.size_chart_id)] : null;
    const fabrics = Object.entries(o?.fabrics || {}).filter(([, f]) => f && f.kind).map(([k, f]) => ({ ...f, _supplier: fabSupp[`${o.id}_${k}`] || '' }));
    const main = o?.fabrics?.main;
    const bom = [
      ...fabrics.map(f => ({
        material: f.kind, spec: [f.content, f.gsm ? `${f.gsm} g/m²` : '', f.width ? `en ${f.width} cm` : '', f.color].filter(Boolean).join(', '),
        usage: f.kind === main?.kind && f.color === main?.color ? 'Ana kumaş' : (f.type || 'Kumaş'), qty: f.perPieceKg ? `${f.perPieceKg} ${f.unit || 'kg'}` : '', supplier: f._supplier,
      })),
      ...accessories.filter(a => {
        const ids = (Array.isArray(a.order_ids) && a.order_ids.length ? a.order_ids : (a.order_id ? [a.order_id] : [])).map(String);
        return o && ids.includes(String(o.id));
      }).map(a => ({
        material: a.category, spec: a.name, usage: '',
        qty: a.calc_mode === 'per_box' ? `1 ${a.unit} / ${a.per_box} ürün` : (a.per_piece ? `${a.per_piece} ${a.unit}` : ''), supplier: '',
      })),
      ...arr(v.materials).map(m => ({ material: [m.type, m.title].filter(Boolean).join(' - '), spec: m.detail || '', usage: m.note || '', qty: '', supplier: '' })),
    ];
    return {
      title: v.model || v.article, code: v.article, customer: v.customer, sizes: sizes.map(label),
      fabric: main?.kind ? [main.kind, main.gsm ? `${main.gsm} g/m²` : '', main.content].filter(Boolean).join(', ') : '',
      fason: v.fason_name, images: { front: v.image }, colors: v.color ? [{ name: v.color }] : [], tp,
      bom,
      placements: arr(v.placements).map(p => ({ type: labelOf(p), title: p.title, position: p.position, size: p.size, note: p.note, image: imgItems(p)[0]?.url || '' })),
      sewing_text: arr(v.sewing_steps), packing_text: arr(v.packing_steps), notes: lines(v.general_notes),
      chart, sizeLabel: label,
      dist: o && sizes.length ? { sizes: sizes.map(label), rows: [{ name: v.color || '-', values: sizes.map(z => Number(o.qty_by_size?.[z] || 0)) }] } : null,
    };
  };
  const saveTp = async (tp) => {
    setTpSaving(true); setTpError('');
    const { error: e } = await supabase.from('production_files').update({ tech_pack: tp }).eq('id', tpFor.id);
    setTpSaving(false);
    if (e) { setTpError('Kaydedilemedi: ' + e.message + ' (tech_pack_columns.sql çalıştırıldı mı?)'); return false; }
    setFiles(fs => fs.map(f => (f.id === tpFor.id ? { ...f, tech_pack: tp } : f)));
    return true;
  };
  const pdfTp = async (tp) => {
    setTpBusy(true); setTpError('');
    try {
      await saveTp(tp);
      const doc = await buildTechPack(techPackData(tpFor, tp));
      doc.save(pdfFileName('Tech Pack', tpFor.customer, tpFor.article || tpFor.model, tpFor.color));
    } catch (e) { setTpError('PDF oluşturulamadı: ' + (e?.message || e)); }
    setTpBusy(false);
  };

  const fileNameOf = (v) => pdfFileName('Uretim Dosyasi', v.customer, v.article || v.model, v.color);

  const makePdf = async (v, mode) => {
    setPdfBusy(v.id + mode);
    try {
      const doc = await buildPdf(v);
      const name = fileNameOf(v);
      if (mode === 'share') {
        const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e?.name !== 'AbortError') doc.save(name); }
        } else doc.save(name);
      } else if (mode === 'print') {
        doc.autoPrint(); window.open(doc.output('bloburl'), '_blank');
      } else doc.save(name);
    } catch (e) { setError('PDF oluşturulamadı: ' + (e?.message || e)); }
    setPdfBusy('');
  };

  const canShare = useMemo(() => {
    try { return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] }); } catch { return false; }
  }, []);

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32">
      <div className="flex items-center justify-between pt-4 gap-3 flex-wrap">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Fason / Atölye</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Üretim Dosyası</h1>
        </div>
        <button onClick={openNew} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
          <Plus size={14} /> Yeni Dosya
        </button>
      </div>

      {error && !form && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}

      <div className="border border-[#d9dfeb] rounded-xl p-3 relative">
        <Search size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-[#8a93a6]" />
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Müşteri, artikel, renk, model veya fason ara..."
          className="w-full pl-9 pr-4 py-2 bg-[#f3f5fa] rounded-lg outline-none text-[11px] font-bold" />
      </div>

      <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={labelCls + ' w-16 shrink-0'}>Müşteri</span>
          <button onClick={() => setCustFilter('')} className={chipCls(!custFilter)} style={!custFilter ? { background: NAVY } : {}}>Tümü</button>
          {customers.map(c => <button key={c} onClick={() => setCustFilter(custFilter === c ? '' : c)} className={chipCls(custFilter === c)} style={custFilter === c ? { background: NAVY } : {}}>{c}</button>)}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className={labelCls + ' w-16 shrink-0'}>Durum</span>
          <button onClick={() => setStatusFilter('')} className={chipCls(!statusFilter)} style={!statusFilter ? { background: NAVY } : {}}>Tümü</button>
          {STATUSES.map(s => <button key={s.key} onClick={() => setStatusFilter(statusFilter === s.key ? '' : s.key)} className={chipCls(statusFilter === s.key)} style={statusFilter === s.key ? { background: s.color } : {}}>{s.label}</button>)}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black animate-pulse uppercase tracking-[0.3em] flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={16} /> Yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#8a93a6] text-[11px] font-bold uppercase tracking-widest border border-dashed border-[#d9dfeb] rounded-2xl">
          <FileText className="mx-auto mb-3" size={22} /> Üretim dosyası yok
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(v => {
            const st = statusOf(v.status);
            return (
              <div key={v.id} className="bg-white border border-[#e6eaf2] rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-4">
                <div onClick={() => setDetailId(v.id)} className="flex items-start md:items-center gap-3 flex-1 min-w-0 cursor-pointer hover:opacity-80">
                <div className="w-24 h-24 md:w-16 md:h-20 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {v.image ? <img src={v.image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={18} className="text-[#aab2c3]" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-[#0b0f1a] uppercase tracking-tighter text-base">{v.article || v.model || '—'}</span>
                    {v.color && <span className="text-[12px] font-bold text-[#374151]">{v.color}</span>}
                    <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: st.color }}>{st.label}</span>
                  </div>
                  <div className="text-[9px] font-black text-[#8a93a6] uppercase tracking-wider mt-1">
                    {v.customer || '-'}{v.o?.order_no ? ` / ${v.o.order_no}` : ''}{v.o ? ` / ${orderTotal(v.o).toLocaleString('tr-TR')} adet` : ''}
                  </div>
                  <div className="text-[9px] font-bold text-[#8a93a6] mt-0.5">
                    Fason: {v.fason_name || '-'} · Termin: {fmtDate(v.due || v.o?.due)} · {arr(v.placements).length} yerleşim · {arr(v.sewing_steps).length} dikim / {arr(v.packing_steps).length} paketleme adımı
                  </div>
                </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button onClick={() => makePdf(v, 'save')} disabled={!!pdfBusy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                    {pdfBusy === v.id + 'save' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
                  </button>
                  <button onClick={() => makePdf(v, 'print')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Yazdır</button>
                  {canShare && <button onClick={() => makePdf(v, 'share')} disabled={!!pdfBusy} className={chipCls(false) + ' disabled:opacity-50'}>Paylaş</button>}
                  <button onClick={() => { setTpError(''); setTpFor(v); }} className={chipCls(false)}>Tech Pack</button>
                  {v.status !== 'gonderildi' && <button onClick={() => setStatus(v, 'gonderildi')} className={chipCls(false)}>Gönderildi</button>}
                  <button onClick={() => openEdit(files.find(f => f.id === v.id))} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Düzenle"><Pencil size={14} /></button>
                  {isAdmin && <button onClick={() => remove(v)} className="p-2 rounded-lg border border-[#d9dfeb] text-red-500 hover:bg-red-50" aria-label="Sil"><Trash2 size={14} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailId && (() => {
        const det = files.map(view).find(x => x.id === detailId);
        if (!det) return null;
        const dst = statusOf(det.status);
        const chart = chartMap[String(det.size_chart_id)];
        const mats = sortByType(arr(det.materials), MATERIAL_TYPES);
        const pls = sortByType(arr(det.placements), PLACEMENT_TYPES);
        const sewing = arr(det.sewing_steps).filter(Boolean);
        const packing = arr(det.packing_steps).filter(Boolean);
        const fields = [
          ['Müşteri', det.customer], ['Artikel', det.article], ['Renk', det.color], ['Model', det.model],
          ['Sipariş No', det.o?.order_no], ['Sipariş Adedi', det.o ? orderTotal(det.o).toLocaleString('tr-TR') : ''],
          ['Fason', det.fason_name], ['Termin', fmtDate(det.due || det.o?.due)],
          ['Ölçü Tablosu', chart ? (chart.model_name || chart.customer || 'Var') : ''],
        ];
        const ItemCard = ({ x, withKind }) => {
          const imgs = imgItems(x);
          const lines = [['Ad', x.title], ['Detay', x.detail], ['Konum', x.position], ['Ebat', x.size], ['Not', x.note]].filter(r => r[1]);
          return (
            <div className="border border-[#e6eaf2] rounded-xl p-4">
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
        };
        const Steps = ({ title, list }) => list.length > 0 && (
          <div className="border border-[#e6eaf2] rounded-xl p-4">
            <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest mb-2">{title}</p>
            <ol className="space-y-1.5">
              {list.map((t, i) => (
                <li key={i} className="flex gap-2 text-xs font-bold text-[#1f2937]">
                  <span className="text-[#8a93a6] shrink-0 w-5">{i + 1}.</span><span className="min-w-0 wrap-break-word">{typeof t === 'string' ? t : (t.text || '')}</span>
                </li>
              ))}
            </ol>
          </div>
        );
        return (
          <div className="fixed inset-0 z-90 flex items-center justify-center p-0 md:p-6 bg-[#14213d]/60 backdrop-blur-sm" onClick={() => setDetailId(null)}>
            <div className="relative bg-white w-full max-w-3xl h-full md:h-auto md:max-h-[92vh] rounded-none md:rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-[#e6eaf2] flex justify-between items-center shrink-0">
                <span className="text-[10px] font-black text-[#8a93a6] uppercase tracking-widest">Üretim Dosyası Detayı</span>
                <button onClick={() => setDetailId(null)} className="p-2 bg-[#f3f5fa] text-[#5b6578] rounded-xl hover:bg-red-50 hover:text-red-500"><X size={18} /></button>
              </div>

              <div className="flex-1 overflow-y-auto">
                <div className="p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row gap-5">
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="mb-1">
                        <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: dst.color }}>{dst.label}</span>
                      </div>
                      {fields.filter(f => f[1]).map(([k, v]) => (
                        <div key={k} className="flex items-baseline gap-2 min-w-0">
                          <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest w-28 shrink-0">{k}</span>
                          <span className="text-sm font-black text-[#1e3160] uppercase min-w-0 wrap-break-word">{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="order-first sm:order-last mx-auto sm:mx-0 w-44 h-56 sm:w-40 sm:h-52 bg-white rounded-xl border border-[#e6eaf2] overflow-hidden shrink-0 flex items-center justify-center">
                      {det.image ? <img src={det.image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={28} className="text-[#d9dfeb]" />}
                    </div>
                  </div>

                  {det.general_notes && (
                    <div className="border border-[#e6eaf2] rounded-xl p-4">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest mb-1">Genel Notlar</p>
                      <p className="text-xs font-bold text-[#1f2937] whitespace-pre-wrap wrap-break-word">{det.general_notes}</p>
                    </div>
                  )}

                  {mats.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Malzemeler</p>
                      {mats.map((x, i) => <ItemCard key={x.id || i} x={x} />)}
                    </div>
                  )}

                  {pls.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Baskı / Nakış / Yerleşimler</p>
                      {pls.map((x, i) => <ItemCard key={x.id || i} x={x} />)}
                    </div>
                  )}

                  <Steps title="Dikim Talimatı" list={sewing} />
                  <Steps title="Paketleme Talimatı" list={packing} />
                </div>
              </div>

              <div className="p-4 border-t border-[#e6eaf2] shrink-0 flex flex-wrap gap-2 justify-end">
                <button onClick={() => { setDetailId(null); openEdit(files.find(f => f.id === det.id)); }} className={chipCls(false) + ' flex items-center gap-1.5'}><Pencil size={13} /> Düzenle</button>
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
              <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg">{form.id ? 'Üretim Dosyasını Düzenle' : 'Yeni Üretim Dosyası'}</h2>
              <button onClick={() => setForm(null)} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
            </div>

            <div className="p-5 space-y-6">
              {/* 1. SİPARİŞ */}
              <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
                <div className="flex gap-2">
                  <button onClick={() => setManual(false)} className={chipCls(!manual)} style={!manual ? { background: NAVY } : {}}>Siparişten al</button>
                  <button onClick={() => { setManual(true); setF('order_id', ''); }} className={chipCls(manual)} style={manual ? { background: NAVY } : {}}>Elle gir (siparişsiz)</button>
                </div>
                {!manual ? (
                  <>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={labelCls + ' w-16 shrink-0'}>Müşteri</span>
                      <button onClick={() => setPickCustomer('')} className={chipCls(!pickCustomer)} style={!pickCustomer ? { background: NAVY } : {}}>Tümü</button>
                      {orderCustomers.map(c => <button key={c} onClick={() => setPickCustomer(c)} className={chipCls(pickCustomer === c)} style={pickCustomer === c ? { background: NAVY } : {}}>{c}</button>)}
                    </div>
                    <input className={inputCls} value={pickSearch} onChange={e => setPickSearch(e.target.value)} placeholder="Artikel, renk, model veya sipariş no ara..." />
                    <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                      {pickOrders.map(o => {
                        const on = String(form.order_id) === String(o.id);
                        return <button key={o.id} onClick={() => setF('order_id', String(o.id))} className={chipCls(on)} style={on ? { background: NAVY } : {}}>{o.article} — {o.color}{!pickCustomer && o.customer ? ` (${o.customer})` : ''}</button>;
                      })}
                      {pickOrders.length === 0 && <span className="text-[10px] font-bold text-[#c3cad9] uppercase">Sipariş bulunamadı</span>}
                    </div>
                    {selOrder && (
                      <div className="text-[11px] font-bold text-[#374151] bg-[#f3f5fa] rounded-lg p-3">
                        {selOrder.customer} · {selOrder.article} · {selOrder.color} · Model: {selOrder.model || '-'} · {orderTotal(selOrder).toLocaleString('tr-TR')} adet · Termin: {fmtDate(selOrder.due)}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {[['customer', 'Müşteri'], ['article', 'Artikel'], ['color', 'Renk'], ['model', 'Model adı']].map(([k, l]) => (
                      <div key={k} className="space-y-1"><span className={labelCls}>{l}</span><input className={inputCls} value={form[k]} onChange={e => setF(k, e.target.value)} /></div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. RESİM + FASON */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <span className={labelCls}>Model Resmi {selOrder?.model_image && !form.model_image ? '(siparişten geliyor)' : ''}</span>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-24 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden">
                      {(form.model_image || selOrder?.model_image) ? <img src={form.model_image || selOrder.model_image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={18} className="text-[#aab2c3]" />}
                    </div>
                    <label className={chipCls(false) + ' cursor-pointer flex items-center gap-1.5'}>
                      {uploading === 'main' ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />} Resim Yükle
                      <input type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files[0], u => setF('model_image', u), 'main')} />
                    </label>
                    {form.model_image && <button onClick={() => setF('model_image', '')} className="text-[10px] font-black text-red-500 uppercase">Kaldır</button>}
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <span className={labelCls}>Fason / Atölye</span>
                    <input className={inputCls} list="fason-list" value={form.fason_name} onChange={e => setF('fason_name', e.target.value)} placeholder="Atölye adı" />
                    <datalist id="fason-list">{[...new Set(files.map(f => f.fason_name).filter(Boolean))].map(n => <option key={n} value={n} />)}</datalist>
                  </div>
                  <div className="space-y-1"><span className={labelCls}>Termin (boşsa siparişin termini)</span><input type="date" className={inputCls} value={form.due} onChange={e => setF('due', e.target.value)} /></div>
                </div>
              </div>

              {/* MALZEMELER */}
              <div className="space-y-3">
                <span className={labelCls}>Malzemeler (kumaş, garni, düğme, fermuar, lastik, poşet, koli)</span>
                <div className="text-[10px] font-bold text-[#8a93a6]">Bir türe tıkla, altında açıklama ve resimlerini ekle, Kaydet'e bas. Sonra başka türe geçebilirsin; önceki türün bilgileri silinmez (● işaretli türlerde bilgi var). Siparişteki ana kumaş ve aksesuarlar zaten otomatik gelir.</div>
                <div className="flex gap-1.5 flex-wrap">
                  {MATERIAL_TYPES.map(t => {
                    const active = activeMat === t, has = hasContent('materials', t);
                    return (
                      <button key={t} onClick={() => selectType('materials', t)} className={chipCls(active)} style={active ? { background: NAVY } : (has ? { borderColor: NAVY } : {})}>
                        {has && <span className={active ? 'text-white' : 'text-[#14213d]'}>● </span>}{t}
                      </button>
                    );
                  })}
                </div>
                {!activeMat && <div className="text-[10px] font-bold text-[#8a93a6] border border-dashed border-[#d9dfeb] rounded-xl p-4 text-center uppercase tracking-widest">Bir tür seçin</div>}
                {form.materials.map((x, i) => x.type !== activeMat ? null : (
                  <div key={x.id || i} className="border border-[#14213d] rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-[#0b0f1a] uppercase tracking-widest">{labelOf(x)}</span>
                      <div className="flex items-center gap-2">
                        {savedMsg && <span className="text-[10px] font-black text-[#34a853] uppercase tracking-widest">{savedMsg}</span>}
                        <button onClick={() => persist(false)} disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Kaydet
                        </button>
                        <button onClick={() => removeItem('materials', i)} className="text-red-500 p-1" aria-label="Bölümü sil"><Trash2 size={14} /></button>
                      </div>
                    </div>
                    {x.type === 'Diğer' && (
                      <div className="flex gap-2">
                        <input className={inputCls} value={x.typeLabel || ''} onChange={e => setMat(i, 'typeLabel', e.target.value)} placeholder="Bu kalemin adı (örn. Poşet etiketi, Askı, Kordon)" />
                        <button onClick={() => addOther('materials')} className="px-3 shrink-0 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]">+ Yeni Diğer</button>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input className={inputCls} value={x.title} onChange={e => setMat(i, 'title', e.target.value)} placeholder="Ad (örn. 4 delikli düğme)" />
                      <input className={inputCls} value={x.detail} onChange={e => setMat(i, 'detail', e.target.value)} placeholder="Detay (renk, ölçü, kod)" />
                      <input className={inputCls + ' sm:col-span-2'} value={x.note} onChange={e => setMat(i, 'note', e.target.value)} placeholder="Not" />
                    </div>
                    <ImagePicker items={imgItems(x)} busy={uploading === 'm' + i} onAdd={(fl) => addImages('materials', i, fl)} onRemove={(k) => delImage('materials', i, k)} onCaption={(k, v) => capImage('materials', i, k, v)} />
                  </div>
                ))}
              </div>

              {/* 3. YERLEŞİMLER */}
              <div className="space-y-3">
                <span className={labelCls}>Baskı / Nakış / Etiket / Patch Yerleşimleri</span>
                <div className="text-[10px] font-bold text-[#8a93a6]">Bir türe tıkla, altında açıklama ve resimlerini ekle, Kaydet'e bas. Başka türe geçince önceki bilgiler silinmez (● işaretli).</div>
                <div className="flex gap-1.5 flex-wrap">
                  {PLACEMENT_TYPES.map(t => {
                    const active = activePl === t, has = hasContent('placements', t);
                    return (
                      <button key={t} onClick={() => selectType('placements', t)} className={chipCls(active)} style={active ? { background: NAVY } : (has ? { borderColor: NAVY } : {})}>
                        {has && <span className={active ? 'text-white' : 'text-[#14213d]'}>● </span>}{t}
                      </button>
                    );
                  })}
                </div>
                {!activePl && <div className="text-[10px] font-bold text-[#8a93a6] border border-dashed border-[#d9dfeb] rounded-xl p-4 text-center uppercase tracking-widest">Bir tür seçin</div>}
                {form.placements.map((p, i) => p.type !== activePl ? null : (
                  <div key={i} className="border border-[#14213d] rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-[#0b0f1a] uppercase tracking-widest">{labelOf(p)}</span>
                      <div className="flex items-center gap-2">
                        {savedMsg && <span className="text-[10px] font-black text-[#34a853] uppercase tracking-widest">{savedMsg}</span>}
                        <button onClick={() => persist(false)} disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Kaydet
                        </button>
                        <button onClick={() => removeItem('placements', i)} className="text-red-500 p-1" aria-label="Bölümü sil"><Trash2 size={14} /></button>
                      </div>
                    </div>
                    {p.type === 'Diğer' && (
                      <div className="flex gap-2">
                        <input className={inputCls} value={p.typeLabel || ''} onChange={e => setPl(i, 'typeLabel', e.target.value)} placeholder="Bu kalemin adı (örn. Transfer, Aplike, Fitil)" />
                        <button onClick={() => addOther('placements')} className="px-3 shrink-0 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]">+ Yeni Diğer</button>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input className={inputCls} value={p.title} onChange={e => setPl(i, 'title', e.target.value)} placeholder="Başlık (örn. Ön göğüs logo)" />
                      <input className={inputCls} value={p.size} onChange={e => setPl(i, 'size', e.target.value)} placeholder="Ölçü (örn. 8 x 5 cm)" />
                      <input className={inputCls + ' sm:col-span-2'} value={p.position} onChange={e => setPl(i, 'position', e.target.value)} placeholder="Pozisyon (örn. Sol göğüs, omuz dikişinden 12 cm aşağı)" />
                      <input className={inputCls + ' sm:col-span-2'} value={p.note} onChange={e => setPl(i, 'note', e.target.value)} placeholder="Not (örn. renk kodu, iplik, baskı tipi)" />
                    </div>
                    <ImagePicker items={imgItems(p)} busy={uploading === 'p' + i} onAdd={(fl) => addImages('placements', i, fl)} onRemove={(k) => delImage('placements', i, k)} onCaption={(k, v) => capImage('placements', i, k, v)} />
                  </div>
                ))}
              </div>

              {/* 4. TALİMATLAR */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <span className={labelCls}>Dikim Talimatı (her satır bir adım)</span>
                  <textarea rows={7} className={areaCls} value={form.sewingText} onChange={e => setF('sewingText', e.target.value)} placeholder={'Omuzlar 4 iplik overlok\nYaka lastiği 1 cm çift iğne\n...'} />
                </div>
                <div className="space-y-1">
                  <span className={labelCls}>Paketleme Talimatı (her satır bir adım)</span>
                  <textarea rows={7} className={areaCls} value={form.packingText} onChange={e => setF('packingText', e.target.value)} placeholder={'Ütü sonrası katla\nHer ürün tek poşet\n1 koli = 50 adet\n...'} />
                </div>
              </div>
              <div className="space-y-1">
                <span className={labelCls}>Genel Notlar (her satır ayrı madde)</span>
                <textarea rows={3} className={areaCls} value={form.general_notes} onChange={e => setF('general_notes', e.target.value)} />
              </div>

              {/* 5. ÖLÇÜ TABLOSU */}
              <div className="space-y-2">
                <span className={labelCls}>Ölçü Tablosu</span>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  <button onClick={() => setF('size_chart_id', '')} className={chipCls(!form.size_chart_id)} style={!form.size_chart_id ? { background: NAVY } : {}}>Yok</button>
                  {suggestedCharts.map(c => {
                    const on = String(form.size_chart_id) === String(c.id);
                    return <button key={c.id} onClick={() => setF('size_chart_id', String(c.id))} className={chipCls(on)} style={on ? { background: NAVY } : {}}>{c.model_name}{c.customer ? ` (${c.customer})` : ''}</button>;
                  })}
                  {suggestedCharts.length === 0 && <span className="text-[10px] font-bold text-[#c3cad9] uppercase">Bu müşteri için ölçü tablosu yok (Ölçü sayfasından ekleyin)</span>}
                </div>
              </div>

              {/* DURUM */}
              <div className="space-y-1">
                <span className={labelCls}>Durum</span>
                <div className="flex gap-2 flex-wrap">{STATUSES.map(s => <button key={s.key} onClick={() => setF('status', s.key)} className={chipCls(form.status === s.key)} style={form.status === s.key ? { background: s.color } : {}}>{s.label}</button>)}</div>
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

      {tpFor && (
        <TechPackModal
          title={[tpFor.customer, tpFor.article || tpFor.model, tpFor.color].filter(Boolean).join(' / ')}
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