import React, { useEffect, useMemo, useState } from 'react';
import { supabase, uploadModelImage } from '../api/orderService';
import { useIsAdmin } from '../utils/useIsAdmin';
import { Plus, Trash2, Save, X, Search, Loader2, Boxes, FileSpreadsheet, FileText, Pencil, ImageIcon, UploadCloud } from 'lucide-react';
import ExcelJS from 'exceljs';
import { setupSheet, addTitleBlock, styleHeaderRow, styleBodyRow, finishSheet, saveWorkbook } from '../utils/excelStandard';
import { jsPDF } from 'jspdf';
import { pdfHeader, pdfFooters, pdfFileName, pdfTable, PDFX } from '../utils/pdfStandard';
import autoTable from 'jspdf-autotable';

const NAVY = '#14213d';

const CATEGORIES = ['Düğme', 'Fermuar', 'Lastik', 'Ekstrafor', 'Etiket', 'Karton Etiket', 'Poşet', 'Koli', 'İplik', 'Diğer'];
const UNITS = ['adet', 'metre', 'kg', 'paket'];
const STATUSES = [
  { key: 'ihtiyac', label: 'İhtiyaç', color: '#8a93a6' },
  { key: 'siparis', label: 'Sipariş Verildi', color: '#2b4a8b' },
  { key: 'geldi', label: 'Geldi', color: '#34a853' },
];
const statusOf = (k) => STATUSES.find(s => s.key === k) || STATUSES[0];

const trClean = (str) => String(str || '')
  .replace(/ş/g, 's').replace(/Ş/g, 'S').replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
  .replace(/ı/g, 'i').replace(/İ/g, 'I').replace(/ö/g, 'o').replace(/Ö/g, 'O')
  .replace(/ü/g, 'u').replace(/Ü/g, 'U').replace(/ç/g, 'c').replace(/Ç/g, 'C');

const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const orderTotal = (o) => Object.values(o?.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
const fmt = (n) => (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');

// Bedene göre değişen ölçü (fermuar boyu vb.): ölçüye göre gruplayıp adet hesaplar
const SIZE_ORDER = ['XXS', '2XS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
const sizeRank = (k) => {
  const lbl = String(k).replace(/^[BKCJSYUN](?=.)/, '').toUpperCase();
  const i = SIZE_ORDER.indexOf(lbl);
  if (i >= 0) return [0, i];
  const n = parseFloat(lbl);
  return Number.isFinite(n) ? [1, n] : [2, 0];
};
const sizeCmp = (a, b) => { const x = sizeRank(a), y = sizeRank(b); return x[0] - y[0] || x[1] - y[1] || String(a).localeCompare(String(b), 'tr'); };
const sizeTotals = (ords) => {
  const t = {};
  ords.forEach(o => Object.entries(o?.qty_by_size || {}).forEach(([k, v]) => { const n = Number(v || 0); if (n > 0) t[k] = (t[k] || 0) + n; }));
  return Object.fromEntries(Object.entries(t).sort((x, y) => sizeCmp(x[0], y[0])));
};
const sizeLabel = (k) => (['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'].includes(String(k).charAt(0)) && String(k).length > 1 ? String(k).substring(1) : String(k));
// Aynı model (kapşonlu, dik yaka vb.) farklı renk/artikel olsa da tek grup sayılır
const modelKeyOf = (o) => String(o?.model || o?.article || o?.id || '').trim().toLowerCase();
const modelLabelOf = (o) => String(o?.model || o?.article || '-').trim();
const specKey = (mk, size) => `${mk}:${size}`;
const modelGroupsOf = (ords) => {
  const m = new Map();
  ords.forEach(o => {
    const mk = modelKeyOf(o);
    if (!m.has(mk)) m.set(mk, { mk, label: modelLabelOf(o), ords: [] });
    m.get(mk).ords.push(o);
  });
  return [...m.values()].map(x => ({ ...x, totals: sizeTotals(x.ords) }));
};
const sizeGroups = (ords, specs, perPiece, waste) => {
  const stock = (specs || {}).__stock || {};
  const w = 1 + Number(waste || 0) / 100;
  const pp = Number(perPiece) > 0 ? Number(perPiece) : 1;
  const g = {};
  modelGroupsOf(ords).forEach(mg => {
    Object.entries(mg.totals).forEach(([size, qty]) => {
      const spec = String((specs || {})[specKey(mg.mk, size)] ?? '').trim() || '(ölçü girilmedi)';
      if (!g[spec]) g[spec] = { spec, sizes: [], qty: 0, stock: 0, gross: 0, need: 0 };
      if (!g[spec].sizes.includes(size)) g[spec].sizes.push(size);
      g[spec].qty += qty;
    });
  });
  Object.values(g).forEach(x => {
    x.sizes.sort(sizeCmp);
    x.gross = Math.ceil(x.qty * pp * w);
    x.stock = Math.max(0, Number(stock[x.spec] || 0));
    x.need = Math.max(0, x.gross - x.stock);
  });
  return Object.values(g);
};

const loadImageForPdf = async (url) => {
  if (!url) return null;
  try {
    const blob = await (await fetch(url)).blob();
    const src = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const sc = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
        c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve({ dataUrl: c.toDataURL('image/jpeg', 0.85), w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  } catch (e) { return null; }
};

const idsOf = (it) => (Array.isArray(it.order_ids) && it.order_ids.length ? it.order_ids : (it.order_id ? [it.order_id] : [])).map(String);

const emptyForm = () => ({
  id: null, category: 'Düğme', name: '', unit: 'adet',
  linked: true, order_ids: [], mode: 'per_piece', per_piece: '', per_box: '', waste_pct: '', manual_qty: '', size_specs: {}, image: '',
  supplier: '', ordered_qty: '', received_qty: '', eta: '', status: 'ihtiyac', notes: '',
});

export default function Accessories() {
  const isAdmin = useIsAdmin();
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadImg = async (file) => {
    if (!file) return;
    setUploading(true);
    try { setF('image', await uploadModelImage(file)); } catch (e) { setError('Resim yüklenemedi.'); }
    setUploading(false);
  };
  const [formCustomer, setFormCustomer] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');

  const load = async () => {
    setLoading(true);
    const [{ data: acc, error: e1 }, { data: ords }] = await Promise.all([
      supabase.from('accessories').select('*').order('created_at', { ascending: false }),
      supabase.from('orders').select('id, article, color, customer, order_no, qty_by_size, is_archived').eq('is_archived', false),
    ]);
    if (e1) setError('Aksesuarlar yüklenemedi: ' + e1.message + ' (accessories_table.sql çalıştırıldı mı?)');
    else setError('');
    setItems(acc || []);
    setOrders(ords || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const orderMap = useMemo(() => {
    const m = {};
    orders.forEach(o => { m[String(o.id)] = o; });
    return m;
  }, [orders]);

  // Her kalem için hesaplanan değerler
  const calcRequired = (total, mode, perPiece, perBox, waste) => {
    const w = 1 + Number(waste || 0) / 100;
    if (mode === 'per_box') return Number(perBox) > 0 ? Math.ceil((total / Number(perBox)) * w) : 0;
    return Math.ceil(total * Number(perPiece || 0) * w);
  };

  const rows = useMemo(() => items.map(it => {
    const ids = idsOf(it);
    const ords = ids.map(id => orderMap[id]).filter(Boolean);
    const ord = ords[0] || null;
    const totalPieces = ords.reduce((a, o) => a + orderTotal(o), 0);
    let required = 0;
    const groups = ids.length && it.calc_mode === 'by_size' ? sizeGroups(ords, it.size_specs, it.per_piece, it.waste_pct) : [];
    if (ids.length && it.calc_mode === 'by_size') {
      required = groups.reduce((a, g) => a + g.need, 0);
    } else if (ids.length) {
      required = calcRequired(totalPieces, it.calc_mode, it.per_piece, it.per_box, it.waste_pct);
    } else {
      required = Number(it.manual_qty || 0);
    }
    const ordered = Number(it.ordered_qty || 0);
    const received = Number(it.received_qty || 0);
    const remaining = Math.max(0, required - received);
    const late = it.status !== 'geldi' && it.eta && new Date(it.eta) < new Date(new Date().toDateString());
    return { ...it, ids, ords, ord, totalPieces, groups, required, ordered, received, remaining, late };
  }), [items, orderMap]);

  const suppliers = useMemo(() => [...new Set(items.map(i => i.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')), [items]);
  const usedCats = useMemo(() => [...new Set(items.map(i => i.category).filter(Boolean))], [items]);

  const filtered = useMemo(() => {
    const q = lc(search.trim());
    return rows.filter(r => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (catFilter && r.category !== catFilter) return false;
      if (supplierFilter && r.supplier !== supplierFilter) return false;
      if (q) {
        const hay = [r.category, r.name, r.supplier, r.notes, ...r.ords.flatMap(o => [o.article, o.color, o.customer, o.order_no])].map(lc).join(' ');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, statusFilter, catFilter, supplierFilter]);

  const counts = useMemo(() => {
    const c = { ihtiyac: 0, siparis: 0, geldi: 0, late: 0 };
    rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; if (r.late) c.late++; });
    return c;
  }, [rows]);

  const chipCls = (active) => `px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`;
  const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';

  // ── FORM ──
  const openNew = () => { setFormCustomer(''); setForm(emptyForm()); };
  const openEdit = (r) => {
    setFormCustomer(r.ords.length && r.ords.every(o => o.customer === r.ords[0].customer) ? r.ords[0].customer : '');
    setForm({
      id: r.id, category: r.category || 'Diğer', name: r.name || '', unit: r.unit || 'adet',
      linked: r.ids.length > 0, order_ids: r.ids, mode: r.calc_mode || 'per_piece',
      per_piece: r.per_piece ?? '', per_box: r.per_box ?? '', waste_pct: r.waste_pct ?? '', manual_qty: r.manual_qty ?? '', size_specs: r.size_specs || {}, image: r.image || '',
      supplier: r.supplier || '', ordered_qty: r.ordered_qty ?? '', received_qty: r.received_qty ?? '',
      eta: r.eta || '', status: r.status || 'ihtiyac', notes: r.notes || '',
    });
  };
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const formCustomers = useMemo(() => [...new Set(orders.map(o => o.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')), [orders]);
  const formOrders = useMemo(() => orders.filter(o => !formCustomer || o.customer === formCustomer), [orders, formCustomer]);

  const formTotalPieces = useMemo(() => (form ? form.order_ids.reduce((a, id) => a + orderTotal(orderMap[String(id)]), 0) : 0), [form, orderMap]);
  const formSelOrders = useMemo(() => (form ? form.order_ids.map(id => orderMap[String(id)]).filter(Boolean) : []), [form, orderMap]);
  const formModelGroups = useMemo(() => modelGroupsOf(formSelOrders), [formSelOrders]);
  const formGroups_ = useMemo(() => (form ? sizeGroups(formSelOrders, form.size_specs, form.per_piece, form.waste_pct) : []), [form, formSelOrders]);
  const setStock = (spec, v) => setForm(f => ({ ...f, size_specs: { ...(f.size_specs || {}), __stock: { ...((f.size_specs || {}).__stock || {}), [spec]: v } } }));
  const setSpec = (key, v) => setForm(f => ({ ...f, size_specs: { ...(f.size_specs || {}), [key]: v } }));
  const formRequired = useMemo(() => {
    if (!form) return 0;
    if (form.linked && form.mode === 'by_size') return formGroups_.reduce((a, g) => a + g.need, 0);
    if (form.linked) return calcRequired(formTotalPieces, form.mode, form.per_piece, form.per_box, form.waste_pct);
    return Number(form.manual_qty || 0);
  }, [form, formTotalPieces, formGroups_]);

  const toggleOrder = (id) => setForm(f => ({ ...f, order_ids: f.order_ids.includes(String(id)) ? f.order_ids.filter(x => x !== String(id)) : [...f.order_ids, String(id)] }));
  const setOrders_ = (ids) => setForm(f => ({ ...f, order_ids: [...new Set(ids.map(String))] }));
  // Gruptaki (aynı sipariş kodu) hepsi seçiliyse çıkar, değilse ekle
  const toggleGroup = (ids) => setForm(f => {
    const all = ids.every(id => f.order_ids.includes(String(id)));
    return { ...f, order_ids: all ? f.order_ids.filter(x => !ids.map(String).includes(x)) : [...new Set([...f.order_ids, ...ids.map(String)])] };
  });
  const formGroups = useMemo(() => {
    const m = {};
    formOrders.forEach(o => { const k = o.order_no || ''; if (k) (m[k] = m[k] || []).push(o.id); });
    return Object.entries(m);
  }, [formOrders]);

  const save = async () => {
    if (!form.category.trim()) { setError('Aksesuar türü seçin.'); return; }
    if (form.linked && form.order_ids.length === 0) { setError('Siparişe bağlı kalem için en az bir sipariş seçin (veya "Genel" seçin).'); return; }
    setSaving(true);
    setError('');
    let status = form.status;
    if (Number(form.ordered_qty || 0) > 0 && status === 'ihtiyac') status = 'siparis';
    const payload = {
      category: form.category.trim(),
      name: form.name.trim() || null,
      unit: form.unit || 'adet',
      order_id: form.linked ? String(form.order_ids[0]) : null,
      order_ids: form.linked ? form.order_ids.map(String) : [],
      calc_mode: form.mode,
      per_piece: form.linked && (form.mode === 'per_piece' || form.mode === 'by_size') ? Number(form.per_piece || 0) : null,
      size_specs: form.linked && form.mode === 'by_size' ? form.size_specs : null,
      image: form.image || null,
      per_box: form.linked && form.mode === 'per_box' ? Number(form.per_box || 0) : null,
      waste_pct: form.linked ? Number(form.waste_pct || 0) : 0,
      manual_qty: form.linked ? null : Number(form.manual_qty || 0),
      supplier: form.supplier.trim() || null,
      ordered_qty: Number(form.ordered_qty || 0),
      received_qty: Number(form.received_qty || 0),
      eta: form.eta || null,
      status,
      notes: form.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const res = form.id
      ? await supabase.from('accessories').update(payload).eq('id', form.id)
      : await supabase.from('accessories').insert(payload);
    setSaving(false);
    if (res.error) { setError('Kaydedilemedi: ' + res.error.message); return; }
    setForm(null);
    load();
  };

  const remove = async (r) => {
    if (!window.confirm(`${r.category}${r.name ? ' - ' + r.name : ''} kalemi silinsin mi?`)) return;
    const { error: e } = await supabase.from('accessories').delete().eq('id', r.id);
    if (e) setError('Silinemedi: ' + e.message);
    load();
  };

  const quickStatus = async (r, status) => {
    const patch = { status, updated_at: new Date().toISOString() };
    if (status === 'geldi') patch.received_qty = r.required;
    if (status === 'siparis' && !Number(r.ordered_qty)) patch.ordered_qty = r.required;
    const { error: e } = await supabase.from('accessories').update(patch).eq('id', r.id);
    if (e) setError('Güncellenemedi: ' + e.message);
    load();
  };

  const orderLabel = (r) => {
    if (!r.ids.length) return 'Genel';
    if (!r.ords.length) return 'Sipariş bulunamadı';
    if (r.ords.length === 1) return `${r.ord.article || ''}${r.ord.color ? ' / ' + r.ord.color : ''}`;
    const arts = [...new Set(r.ords.map(o => o.article).filter(Boolean))];
    return `${r.ords.length} sipariş · ${arts.length} artikel`;
  };
  const metaLabel = (r) => {
    if (!r.ords.length) return '';
    const custs = [...new Set(r.ords.map(o => o.customer).filter(Boolean))].join(', ');
    const nos = [...new Set(r.ords.map(o => o.order_no).filter(Boolean))].join(', ');
    return [custs, nos].filter(Boolean).join(' / ');
  };
  const calcLabel = (r) => {
    if (!r.ids.length) return '';
    if (r.calc_mode === 'by_size') return ` · ${fmt(r.totalPieces)} ürün · bedene göre${Number(r.waste_pct) ? ` +%${r.waste_pct} fire` : ''}`;
    const base = r.calc_mode === 'per_box' ? `${fmt(r.per_box)} adet/${r.unit === 'adet' ? 'birim' : r.unit}` : `${fmt(r.per_piece)} ${r.unit}/ürün`;
    return ` · ${fmt(r.totalPieces)} ürün · ${base}${Number(r.waste_pct) ? ` +%${r.waste_pct} fire` : ''}`;
  };

  // ── EXCEL ──
  const exportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Aksesuar');
    setupSheet(ws);
    const head = ['Tür', 'Açıklama', 'Müşteri', 'Artikel / Renk', 'Sipariş No', 'Birim', 'Gerekli', 'Sipariş Verilen', 'Gelen', 'Kalan', 'Tedarikçi', 'Termin', 'Durum', 'Not'];
    const colCount = head.length;
    [14, 22, 18, 26, 14, 8, 10, 14, 10, 10, 20, 12, 16, 24].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    const nextRow = addTitleBlock(ws, {
      title: 'AKSESUAR TAKİP LİSTESİ',
      colCount,
      info: [['Tarih:', new Date().toLocaleDateString('tr-TR')], ['Kayıt:', `${filtered.length} kalem`]],
    });
    const hr = ws.getRow(nextRow);
    head.forEach((v, i) => { hr.getCell(i + 1).value = v; });
    styleHeaderRow(hr, { leftCols: 2 });

    filtered.forEach((r, idx) => {
      const row = ws.addRow([r.category, [r.name, ...r.groups.map(g => `${g.spec}: ${g.need}`)].filter(Boolean).join(' | '), [...new Set(r.ords.map(o => o.customer).filter(Boolean))].join(', '), orderLabel(r), [...new Set(r.ords.map(o => o.order_no).filter(Boolean))].join(', '), r.unit, r.required, r.ordered, r.received, r.remaining, r.supplier || '', r.eta ? new Date(r.eta) : '', statusOf(r.status).label, r.notes || '']);
      styleBodyRow(row, idx, { leftCols: 4 });
      row.getCell(12).numFmt = 'dd.mm.yyyy';
    });

    finishSheet(ws, { headerRow: nextRow, colCount, filter: true });
    await saveWorkbook(wb, 'Aksesuar Takip');
  };

  // ── TEDARİKÇİ SİPARİŞ FORMU (PDF) ──
  const exportSupplierPdf = async () => {
    // Geldi olmayan, tedarikçisi olan kalemler (mevcut filtreye göre)
    const list = filtered.filter(r => r.status !== 'geldi' && r.supplier);
    if (!list.length) { setError('Sipariş formu için tedarikçisi olan ve henüz gelmemiş kalem yok.'); return; }
    const groups = {};
    list.forEach(r => { (groups[r.supplier] = groups[r.supplier] || []).push(r); });
    const imgMap = {};
    await Promise.all(list.filter(r => r.image).map(async r => { imgMap[r.id] = await loadImageForPdf(r.image); }));
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const today = new Date().toLocaleDateString('tr-TR');
    Object.entries(groups).forEach(([sup, arr], gi) => {
      if (gi > 0) doc.addPage();
      pdfHeader(doc, { title: 'Aksesuar Siparis Formu', right: today });
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PDFX.GRAY);
      doc.text('TEDARIKCI FIRMA', 14, 42);
      doc.setFontSize(13); doc.setTextColor(...PDFX.NAVY);
      doc.text(trClean(sup).toUpperCase(), 14, 49);

      const rowImgs = arr.flatMap(r => (r.groups.length > 0 ? r.groups.filter(g => g.need > 0) : [0]).map(() => imgMap[r.id] || null));
      autoTable(doc, {
        startY: 54,
        head: [['Resim', 'Kalem', 'Aciklama', 'Model / Artikel', 'Birim', 'Miktar', 'Termin']],
        body: arr.flatMap(r => (r.groups.length > 0
          ? r.groups.filter(g => g.need > 0).map(g => [
              '',
              trClean(r.category).toUpperCase(),
              trClean([r.name, g.spec].filter(Boolean).join(' - ')),
              trClean(orderLabel(r)),
              trClean(r.unit),
              fmt(g.need),
              r.eta ? fmtDate(r.eta) : '-',
            ])
          : [[
              '',
              trClean(r.category).toUpperCase(),
              trClean(r.name),
              trClean(orderLabel(r)),
              trClean(r.unit),
              fmt(r.ordered > 0 ? r.ordered : r.required),
              r.eta ? fmtDate(r.eta) : '-',
            ]])),
        ...pdfTable,
        columnStyles: { 0: { cellWidth: 20 }, 5: { halign: 'right', fontStyle: 'bold' } },
        didParseCell: (d) => { if (d.section === 'body' && d.column.index === 0 && rowImgs[d.row.index]) d.cell.styles.minCellHeight = 18; },
        didDrawCell: (d) => {
          if (d.section !== 'body' || d.column.index !== 0) return;
          const im = rowImgs[d.row.index];
          if (!im) return;
          const w = d.cell.width - 2, h = d.cell.height - 2;
          const ratio = Math.min(w / im.w, h / im.h);
          const iw = im.w * ratio, ih = im.h * ratio;
          doc.addImage(im.dataUrl, 'JPEG', d.cell.x + 1 + (w - iw) / 2, d.cell.y + 1 + (h - ih) / 2, iw, ih);
        },
      });
      const y = (doc.lastAutoTable?.finalY || 60) + 10;
      doc.setFont('Helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(138, 147, 166);
      doc.text('Termin tarihlerine uyulmasini rica ederiz.', 14, y);
    });
    pdfFooters(doc);
    doc.save(pdfFileName('Aksesuar Siparis Formu'));
  };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32">
      <div className="flex items-center justify-between pt-4 gap-3 flex-wrap">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Sarf Malzeme</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Aksesuar Takibi</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={exportExcel} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border border-[#d9dfeb] text-[#1f2937] hover:bg-[#f3f5fa]">
            <FileSpreadsheet size={14} /> Excel
          </button>
          <button onClick={exportSupplierPdf} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border border-[#d9dfeb] text-[#1f2937] hover:bg-[#f3f5fa]">
            <FileText size={14} /> Tedarikçi Formu
          </button>
          <button onClick={openNew} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
            <Plus size={14} /> Yeni Kalem
          </button>
        </div>
      </div>

      {error && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}

      {/* ÖZET */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {STATUSES.map(s => (
          <button key={s.key} onClick={() => setStatusFilter(statusFilter === s.key ? '' : s.key)}
            className={`border rounded-xl p-4 text-left transition-all ${statusFilter === s.key ? 'border-[#14213d]' : 'border-[#e6eaf2] hover:border-[#aab2c3]'}`}>
            <span className="block text-[8px] font-black uppercase tracking-widest" style={{ color: s.color }}>{s.label}</span>
            <span className="text-2xl font-black text-[#0b0f1a]">{counts[s.key] || 0}</span>
          </button>
        ))}
        <div className="border border-[#e6eaf2] rounded-xl p-4">
          <span className="block text-[8px] font-black uppercase tracking-widest text-red-600">Termini Geçen</span>
          <span className="text-2xl font-black text-[#0b0f1a]">{counts.late}</span>
        </div>
      </div>

      {/* ARAMA + FİLTRE */}
      <div className="border border-[#d9dfeb] rounded-xl p-3 relative">
        <Search size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-[#8a93a6]" />
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Tür, açıklama, tedarikçi, artikel, müşteri veya sipariş no ara..."
          className="w-full pl-9 pr-4 py-2 bg-[#f3f5fa] rounded-lg outline-none text-[11px] font-bold" />
      </div>

      <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={labelCls + ' w-16 shrink-0'}>Tür</span>
          <button onClick={() => setCatFilter('')} className={chipCls(!catFilter)} style={!catFilter ? { background: NAVY } : {}}>Tümü</button>
          {usedCats.map(c => (
            <button key={c} onClick={() => setCatFilter(catFilter === c ? '' : c)} className={chipCls(catFilter === c)} style={catFilter === c ? { background: NAVY } : {}}>{c}</button>
          ))}
        </div>
        {suppliers.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className={labelCls + ' w-16 shrink-0'}>Tedarikçi</span>
            <button onClick={() => setSupplierFilter('')} className={chipCls(!supplierFilter)} style={!supplierFilter ? { background: NAVY } : {}}>Tümü</button>
            {suppliers.map(s => (
              <button key={s} onClick={() => setSupplierFilter(supplierFilter === s ? '' : s)} className={chipCls(supplierFilter === s)} style={supplierFilter === s ? { background: NAVY } : {}}>{s}</button>
            ))}
          </div>
        )}
      </div>

      {/* LİSTE */}
      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black animate-pulse uppercase tracking-[0.3em] flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={16} /> Yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#8a93a6] text-[11px] font-bold uppercase tracking-widest border border-dashed border-[#d9dfeb] rounded-2xl">
          <Boxes className="mx-auto mb-3" size={22} /> Kalem yok
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(r => {
            const st = statusOf(r.status);
            return (
              <div key={r.id} className="bg-white border border-[#e6eaf2] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center gap-4">
                {r.image && <img src={r.image} alt="" className="w-16 h-16 rounded-lg border border-[#e6eaf2] bg-white object-contain shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-[#0b0f1a] uppercase tracking-tighter text-base">{r.category}</span>
                    {r.name && <span className="text-[12px] font-bold text-[#374151]">{r.name}</span>}
                    <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: st.color }}>{st.label}</span>
                    {r.late && <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest bg-red-600 text-white">Termin geçti</span>}
                  </div>
                  <div className="text-[9px] font-black text-[#8a93a6] uppercase tracking-wider mt-1">
                    {orderLabel(r)}{metaLabel(r) ? ` / ${metaLabel(r)}` : ''}
                  </div>
                  <div className="text-[9px] font-bold text-[#8a93a6] mt-0.5">
                    {r.supplier || 'Tedarikçi yok'} · Termin: {fmtDate(r.eta)}{calcLabel(r)}
                  </div>
                  {r.groups.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {r.groups.map(g => (
                        <span key={g.spec} className="px-2 py-1 rounded-lg bg-[#f3f5fa] border border-[#e6eaf2] text-[10px] font-black text-[#1f2937]">
                          {g.spec}: {fmt(g.need)} <span className="text-[#8a93a6] font-bold">({g.sizes.map(sizeLabel).join(', ')}{g.stock > 0 ? ` · stok ${fmt(g.stock)}` : ''})</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {[['GEREKLİ', r.required], ['SİPARİŞ', r.ordered], ['GELEN', r.received], ['KALAN', r.remaining]].map(([l, v]) => (
                    <div key={l} className="border border-[#e6eaf2] px-3 py-2 rounded-xl text-center min-w-18">
                      <span className="block text-[7px] font-black text-[#8a93a6] uppercase tracking-widest">{l}</span>
                      <span className="text-sm font-black text-[#1f2937]">{fmt(v)} <span className="text-[8px] font-bold text-[#8a93a6]">{r.unit}</span></span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {r.status === 'ihtiyac' && <button onClick={() => quickStatus(r, 'siparis')} className={chipCls(false)}>Sipariş verildi</button>}
                  {r.status === 'siparis' && <button onClick={() => quickStatus(r, 'geldi')} className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: '#34a853' }}>Geldi</button>}
                  <button onClick={() => openEdit(r)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Düzenle"><Pencil size={14} /></button>
                  {isAdmin && <button onClick={() => remove(r)} className="p-2 rounded-lg border border-[#d9dfeb] text-red-500 hover:bg-red-50" aria-label="Sil"><Trash2 size={14} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FORM MODAL */}
      {form && (
        <div className="fixed inset-0 z-100 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl my-6 border border-[#e6eaf2]">
            <div className="flex items-center justify-between p-5 border-b border-[#e6eaf2]">
              <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg">{form.id ? 'Kalemi Düzenle' : 'Yeni Kalem'}</h2>
              <button onClick={() => setForm(null)} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
            </div>

            <div className="p-5 space-y-5">
              <div className="space-y-2">
                <span className={labelCls}>Aksesuar Türü</span>
                <div className="flex flex-wrap gap-2">
                  {CATEGORIES.map(c => (
                    <button key={c} onClick={() => setF('category', c)} className={chipCls(form.category === c)} style={form.category === c ? { background: NAVY } : {}}>{c}</button>
                  ))}
                </div>
                <input className={inputCls} value={CATEGORIES.includes(form.category) ? '' : form.category} onChange={e => setF('category', e.target.value)} placeholder="Listede yoksa kendi türünü yaz..." />
              </div>

              <div className="flex items-center gap-3">
                <div className="w-24 h-24 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {form.image ? <img src={form.image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={20} className="text-[#aab2c3]" />}
                </div>
                <div className="flex flex-col gap-2">
                  <label className={chipCls(false) + ' cursor-pointer flex items-center justify-center gap-1'}>
                    {uploading ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} {form.image ? 'Resmi değiştir' : 'Resim ekle'}
                    <input type="file" accept="image/*" className="hidden" onChange={e => uploadImg(e.target.files[0])} />
                  </label>
                  {form.image && <button onClick={() => setF('image', '')} className={chipCls(false)}>Resmi kaldır</button>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className={labelCls}>Açıklama / Ölçü / Renk</span>
                  <input className={inputCls} value={form.name} onChange={e => setF('name', e.target.value)} placeholder="örn. 15 mm, beyaz, 20 cm" />
                </div>
                <div className="space-y-1">
                  <span className={labelCls}>Birim</span>
                  <div className="flex gap-2 flex-wrap">
                    {UNITS.map(u => <button key={u} onClick={() => setF('unit', u)} className={chipCls(form.unit === u)} style={form.unit === u ? { background: NAVY } : {}}>{u}</button>)}
                  </div>
                </div>
              </div>

              <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
                <div className="flex gap-2">
                  <button onClick={() => setF('linked', true)} className={chipCls(form.linked)} style={form.linked ? { background: NAVY } : {}}>Siparişe bağlı</button>
                  <button onClick={() => setF('linked', false)} className={chipCls(!form.linked)} style={!form.linked ? { background: NAVY } : {}}>Genel (miktarı elle)</button>
                </div>

                {form.linked ? (
                  <>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={labelCls + ' w-16 shrink-0'}>Müşteri</span>
                      <button onClick={() => setFormCustomer('')} className={chipCls(!formCustomer)} style={!formCustomer ? { background: NAVY } : {}}>Tümü</button>
                      {formCustomers.map(c => (
                        <button key={c} onClick={() => setFormCustomer(c)} className={chipCls(formCustomer === c)} style={formCustomer === c ? { background: NAVY } : {}}>{c}</button>
                      ))}
                    </div>
                    {formGroups.length > 0 && (
                      <div className="flex items-start gap-2 flex-wrap">
                        <span className={labelCls + ' w-16 shrink-0 pt-2'}>Sipariş Kodu</span>
                        <div className="flex flex-wrap gap-1.5 flex-1">
                          {formGroups.map(([code, ids]) => {
                            const on = ids.every(id => form.order_ids.includes(String(id)));
                            return <button key={code} onClick={() => toggleGroup(ids)} className={chipCls(on)} style={on ? { background: NAVY } : {}}>{code} ({ids.length})</button>;
                          })}
                        </div>
                      </div>
                    )}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={labelCls + ' w-16 shrink-0'}>Hızlı</span>
                      <button onClick={() => setOrders_([...form.order_ids, ...formOrders.map(o => o.id)])} className={chipCls(false)}>Listedekilerin hepsini seç</button>
                      <button onClick={() => setOrders_([])} className={chipCls(false)}>Seçimi temizle</button>
                      <span className="text-[10px] font-black text-[#0b0f1a] uppercase tracking-widest">{form.order_ids.length} sipariş seçili · {fmt(formTotalPieces)} ürün</span>
                    </div>
                    <div className="flex items-start gap-2 flex-wrap">
                      <span className={labelCls + ' w-16 shrink-0 pt-2'}>Artikel</span>
                      <div className="flex flex-wrap gap-1.5 flex-1 max-h-40 overflow-y-auto">
                        {formOrders.map(o => {
                          const on = form.order_ids.includes(String(o.id));
                          return (
                            <button key={o.id} onClick={() => toggleOrder(o.id)} className={chipCls(on)} style={on ? { background: NAVY } : {}}>
                              {o.article} — {o.color}{!formCustomer && o.customer ? ` (${o.customer})` : ''}
                            </button>
                          );
                        })}
                        {formOrders.length === 0 && <span className="text-[10px] font-bold text-[#c3cad9] uppercase">Aktif sipariş yok</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={labelCls + ' w-16 shrink-0'}>Hesap</span>
                      <button onClick={() => setF('mode', 'per_piece')} className={chipCls(form.mode === 'per_piece')} style={form.mode === 'per_piece' ? { background: NAVY } : {}}>Ürün başına miktar</button>
                      <button onClick={() => setF('mode', 'per_box')} className={chipCls(form.mode === 'per_box')} style={form.mode === 'per_box' ? { background: NAVY } : {}}>Birimde kaç ürün (koli vb.)</button>
                      <button onClick={() => setF('mode', 'by_size')} className={chipCls(form.mode === 'by_size')} style={form.mode === 'by_size' ? { background: NAVY } : {}}>Bedene göre (boy/ölçü değişir)</button>
                    </div>
                    {form.mode === 'by_size' && (
                      <div className="space-y-2">
                        <span className={labelCls}>Her beden için fermuar ölçüsünü yazın (aynı modelin renkleri birlikte sayılır, aynı ölçüler toplanır)</span>
                        {formSelOrders.length === 0 && <div className="text-[10px] font-bold text-[#8a93a6] uppercase tracking-widest">Önce yukarıdan sipariş seçin</div>}
                        {formModelGroups.map(mg => (
                          <div key={mg.mk} className="space-y-2">
                            {formModelGroups.length > 1 && (
                              <div className="text-[10px] font-black text-[#1e3160] uppercase tracking-wider border-b border-[#e6eaf2] pb-1">
                                {mg.label} <span className="text-[#8a93a6] font-bold">({mg.ords.length} sipariş)</span>
                              </div>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {Object.entries(mg.totals).map(([size, qty]) => {
                                const k = specKey(mg.mk, size);
                                return (
                                  <div key={k} className="flex items-center gap-2 border border-[#e6eaf2] rounded-lg p-2">
                                    <span className="w-12 shrink-0 text-[11px] font-black text-[#0b0f1a] uppercase">{sizeLabel(size)}</span>
                                    <span className="w-14 shrink-0 text-[10px] font-bold text-[#8a93a6]">{fmt(qty)} adet</span>
                                    <input className={inputCls} value={(form.size_specs || {})[k] ?? ''} onChange={e => setSpec(k, e.target.value)} placeholder="ölçü (55 cm)" />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        {formGroups_.length > 0 && (
                          <div className="space-y-2 pt-1">
                            <span className={labelCls}>Ölçü bazında toplam (stoğu buraya yazın)</span>
                            {formGroups_.map(g => (
                              <div key={g.spec} className="flex items-center gap-2 flex-wrap border border-[#e6eaf2] rounded-lg p-2">
                                <span className="text-[11px] font-black text-[#0b0f1a] min-w-22.5">{g.spec}</span>
                                <span className="text-[10px] font-bold text-[#8a93a6] flex-1 min-w-30">{g.sizes.map(sizeLabel).join(', ')} · gerekli {fmt(g.gross)}</span>
                                <input type="number" min="0" className={inputCls + ' w-24! shrink-0'} value={((form.size_specs || {}).__stock || {})[g.spec] ?? ''} onChange={e => setStock(g.spec, e.target.value)} placeholder="stok" disabled={g.spec.startsWith('(')} />
                                <span className="text-[12px] font-black text-[#0b0f1a] w-24 text-right">Sipariş: {fmt(g.need)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      {form.mode === 'by_size' ? (
                        <div className="space-y-1">
                          <span className={labelCls}>Ürün başına adet</span>
                          <input type="number" step="any" min="0" className={inputCls} value={form.per_piece} onChange={e => setF('per_piece', e.target.value)} placeholder="boşsa 1" />
                        </div>
                      ) : form.mode === 'per_piece' ? (
                        <div className="space-y-1">
                          <span className={labelCls}>Ürün başına miktar</span>
                          <input type="number" step="any" min="0" className={inputCls} value={form.per_piece} onChange={e => setF('per_piece', e.target.value)} placeholder="örn. 4 düğme, 1 etiket" />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <span className={labelCls}>1 birimde kaç ürün</span>
                          <input type="number" step="any" min="0" className={inputCls} value={form.per_box} onChange={e => setF('per_box', e.target.value)} placeholder="örn. 50 (1 koliye 50 adet)" />
                        </div>
                      )}
                      <div className="space-y-1">
                        <span className={labelCls}>Fire %</span>
                        <input type="number" step="any" min="0" className={inputCls} value={form.waste_pct} onChange={e => setF('waste_pct', e.target.value)} placeholder="örn. 3" />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-1">
                    <span className={labelCls}>Gereken miktar</span>
                    <input type="number" step="any" min="0" className={inputCls} value={form.manual_qty} onChange={e => setF('manual_qty', e.target.value)} placeholder="örn. 500" />
                  </div>
                )}
                <div className="text-[11px] font-black text-[#0b0f1a]">Gerekli toplam: {fmt(formRequired)} {form.unit}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className={labelCls}>Tedarikçi</span>
                  <input className={inputCls} list="acc-suppliers" value={form.supplier} onChange={e => setF('supplier', e.target.value)} placeholder="Tedarikçi adı" />
                  <datalist id="acc-suppliers">{suppliers.map(s => <option key={s} value={s} />)}</datalist>
                </div>
                <div className="space-y-1">
                  <span className={labelCls}>Termin Tarihi</span>
                  <input type="date" className={inputCls} value={form.eta} onChange={e => setF('eta', e.target.value)} />
                </div>
                <div className="space-y-1">
                  <span className={labelCls}>Sipariş verilen miktar</span>
                  <input type="number" step="any" min="0" className={inputCls} value={form.ordered_qty} onChange={e => setF('ordered_qty', e.target.value)} />
                </div>
                <div className="space-y-1">
                  <span className={labelCls}>Gelen miktar</span>
                  <input type="number" step="any" min="0" className={inputCls} value={form.received_qty} onChange={e => setF('received_qty', e.target.value)} />
                </div>
              </div>

              <div className="space-y-1">
                <span className={labelCls}>Durum</span>
                <div className="flex gap-2 flex-wrap">
                  {STATUSES.map(s => <button key={s.key} onClick={() => setF('status', s.key)} className={chipCls(form.status === s.key)} style={form.status === s.key ? { background: s.color } : {}}>{s.label}</button>)}
                </div>
              </div>

              <div className="space-y-1">
                <span className={labelCls}>Not</span>
                <textarea rows={2} className="w-full px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]" value={form.notes} onChange={e => setF('notes', e.target.value)} />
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
    </div>
  );
}