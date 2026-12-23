import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../api/orderService';
import { useIsAdmin } from '../utils/useIsAdmin';
import { COMPANY, BANKS } from '../constants/company';
import { Plus, Trash2, Save, X, Search, Loader2, Receipt, Pencil, Download, Printer, Share2, FileSpreadsheet, Copy } from 'lucide-react';
import * as ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { pdfHeader, pdfFooters, pdfFileName, pdfTable, trAscii, PDFX } from '../utils/pdfStandard';
import { setupSheet, addTitleBlock, styleHeaderRow, styleBodyRow, styleTotalRow, finishSheet, saveWorkbook, XL } from '../utils/excelStandard';

const NAVY = '#14213d';
const CURRENCIES = ['USD', 'EUR', 'TRY'];
const STATUSES = [
  { key: 'taslak', label: 'Taslak', color: '#8a93a6' },
  { key: 'gonderildi', label: 'Gönderildi', color: '#2b4a8b' },
  { key: 'onaylandi', label: 'Onaylandı', color: '#34a853' },
];
const statusOf = (k) => STATUSES.find(s => s.key === k) || STATUSES[0];

const titleCase = (s) => String(s || '').replace(/(^|[\s\-\/.(])(\S)/g, (m, a, b) => a + b.toLocaleUpperCase('tr-TR'));
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const orderTotal = (o) => Object.values(o?.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = (n) => Number(n || 0).toLocaleString('en-US');
const dmy = (d) => {
  if (!d) return '-';
  const s = String(d).slice(0, 10).split('-');
  return s.length === 3 ? `${s[2]}.${s[1]}.${s[0]}` : String(d);
};
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const lineAmount = (l) => num(l.qty) * num(l.unit_price);
const totalOf = (lines) => arr(lines).reduce((a, l) => a + lineAmount(l), 0);
const newId = () => (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
const emptyLine = () => ({ id: newId(), order_id: null, article: '', description: '', color: '', qty: '', unit_price: '' });

const emptyForm = () => ({
  id: null,
  proforma_no: '',
  proforma_date: todayIso(),
  customer: '',
  customer_address: '',
  currency: 'USD',
  lines: [],
  payment_terms: '',
  delivery_terms: '',
  delivery_date: '',
  validity: '',
  advance_pct: '',
  notes: '',
  status: 'taslak',
});

const bankFor = (currency) => BANKS.find(b => b.currency === currency) || null;

// ───────────────────────── PDF ─────────────────────────
const pctNum = (v) => num(String(v ?? '').replace(/[^0-9.,]/g, ''));
const advanceOf = (p) => {
  const pct = pctNum(p.advance_pct);
  const total = totalOf(p.lines);
  return pct > 0 ? { pct, advance: total * pct / 100, balance: total - total * pct / 100 } : null;
};

const buildProformaPdf = (p) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const lines = arr(p.lines);
  const total = totalOf(lines);
  const cur = p.currency || 'USD';
  const adv = advanceOf(p);

  let y = pdfHeader(doc, { title: 'Proforma Invoice', right: dmy(p.proforma_date), rightSub: `No: ${p.proforma_no}` });

  // Alıcı
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...PDFX.GRAY);
  doc.text('BUYER', 14, y);
  y += 5;
  doc.setFontSize(10.5); doc.setTextColor(...PDFX.NAVY);
  doc.text(trAscii(p.customer || '-').toUpperCase(), 14, y);
  y += 5;
  doc.setFont('Helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...PDFX.TEXT);
  String(p.customer_address || '').split('\n').filter(Boolean).forEach(r => {
    const w = doc.splitTextToSize(trAscii(r), 120);
    doc.text(w, 14, y); y += w.length * 4.4;
  });
  y += 6;

  // Kalemler
  autoTable(doc, {
    startY: y,
    head: [['Article', 'Description', 'Color', 'Qty (pcs)', `Unit Price (${cur})`, `Amount (${cur})`]],
    body: lines.map(l => [
      trAscii(l.article), trAscii(l.description), trAscii(l.color),
      qtyFmt(num(l.qty)), money(num(l.unit_price)), money(lineAmount(l)),
    ]),
    ...pdfTable,
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } },
  });
  y = doc.lastAutoTable.finalY + 4;

  // Toplamlar (sağa yaslı)
  const totRows = [['TOTAL' + (p.delivery_terms ? ` (${trAscii(p.delivery_terms)})` : ''), `${cur} ${money(total)}`, true]];
  if (adv) {
    totRows.push([`ADVANCE PAYMENT ${adv.pct}%`, `${cur} ${money(adv.advance)}`, false]);
    totRows.push(['BALANCE', `${cur} ${money(adv.balance)}`, false]);
  }
  totRows.forEach(([k, v, strong]) => {
    if (y > 270) { doc.addPage(); y = 20; }
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(strong ? 10 : 9);
    doc.setTextColor(...(strong ? PDFX.NAVY : PDFX.TEXT));
    doc.text(k, 150, y, { align: 'right' });
    doc.text(v, 196, y, { align: 'right' });
    y += 6;
  });
  y += 6;

  // Koşullar + banka + satıcı: tek basit liste
  const bank = bankFor(cur);
  const rows = [
    ['Payment', p.payment_terms],
    ['Delivery', [p.delivery_terms, p.delivery_date].filter(Boolean).join(' - ')],
    ['Validity', p.validity],
    ['Exporter', COMPANY.name],
    ['Address', `${COMPANY.address}, ${COMPANY.city}, ${COMPANY.country}`],
    ['Tax Office / No', `${COMPANY.taxOffice} / ${COMPANY.taxNo}`],
    ['Phone', COMPANY.phone],
    ['E-mail', COMPANY.email],
    ['Bank', bank?.bank],
    [bank ? `IBAN (${bank.currency})` : '', bank?.iban],
    ['SWIFT', bank?.swift],
    ['Notes', p.notes],
  ].filter(r => r[1]);
  autoTable(doc, {
    startY: y,
    body: rows.map(([k, v]) => [k.toUpperCase(), trAscii(v)]),
    theme: 'plain',
    styles: { font: 'Helvetica', fontSize: 9, textColor: PDFX.TEXT, cellPadding: { top: 1.3, bottom: 1.3, left: 0, right: 2 } },
    columnStyles: { 0: { cellWidth: 38, fontStyle: 'bold', textColor: PDFX.GRAY, fontSize: 7.5 }, 1: { fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  });

  pdfFooters(doc, { left: `Proforma ${p.proforma_no}`, pageWord: 'Page' });
  return doc;
};

// ───────────────────────── EXCEL ─────────────────────────
const exportProformaExcel = async (p) => {
  const lines = arr(p.lines);
  const cur = p.currency || 'USD';
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Proforma');
  setupSheet(ws, { landscape: false });
  const colCount = 7;
  [6, 18, 34, 18, 12, 16, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  addTitleBlock(ws, { title: 'PROFORMA INVOICE', colCount, info: [] });
  const top = [
    ['Proforma No', p.proforma_no, `Date: ${dmy(p.proforma_date)}`],
    ['Buyer', p.customer || '', ''],
    ['Currency', cur, ''],
  ];
  top.forEach(([k, v, right], i) => {
    const rn = 3 + i;
    ws.mergeCells(rn, 1, rn, 2);
    ws.mergeCells(rn, 3, rn, 5);
    ws.getCell(rn, 1).value = k;
    ws.getCell(rn, 1).font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.GRAY } };
    ws.getCell(rn, 3).value = v;
    ws.getCell(rn, 3).font = { name: XL.FONT, size: 10, bold: true, color: { argb: XL.TEXT } };
    ws.getCell(rn, 3).alignment = { horizontal: 'left', vertical: 'middle' };
    if (right) {
      ws.mergeCells(rn, 6, rn, colCount);
      ws.getCell(rn, 6).value = right;
      ws.getCell(rn, 6).font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.TEXT } };
      ws.getCell(rn, 6).alignment = { horizontal: 'right', vertical: 'middle' };
    }
    ws.getRow(rn).height = XL.ROW_H;
  });
  ws.getRow(6).height = 8;
  const next = 7;

  const head = ['#', 'Article', 'Description', 'Color', 'Qty (pcs)', `Unit Price (${cur})`, `Amount (${cur})`];
  const hr = ws.getRow(next);
  head.forEach((v, i) => { hr.getCell(i + 1).value = v; });
  styleHeaderRow(hr, { leftCols: 4 });

  lines.forEach((l, idx) => {
    const r = ws.addRow([idx + 1, l.article || '', l.description || '', l.color || '', num(l.qty), num(l.unit_price), lineAmount(l)]);
    styleBodyRow(r, idx, { leftCols: 4 });
    r.getCell(5).numFmt = '#,##0';
    r.getCell(6).numFmt = '#,##0.00';
    r.getCell(7).numFmt = '#,##0.00';
  });
  const tr = ws.addRow(['', '', '', 'TOTAL', lines.reduce((a, l) => a + num(l.qty), 0), '', totalOf(lines)]);
  styleTotalRow(tr, { leftCols: 0 });
  tr.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
  tr.getCell(5).numFmt = '#,##0';
  tr.getCell(7).numFmt = '#,##0.00';

  const adv = advanceOf(p);
  if (adv) {
    [[`ADVANCE PAYMENT ${adv.pct}%`, adv.advance], ['BALANCE', adv.balance]].forEach(([k, v]) => {
      const r = ws.addRow(['', '', '', k, '', '', v]);
      r.getCell(4).font = { name: XL.FONT, size: 10, bold: true, color: { argb: XL.TEXT } };
      r.getCell(4).alignment = { horizontal: 'right' };
      r.getCell(7).font = { name: XL.FONT, size: 10, bold: true, color: { argb: XL.TEXT } };
      r.getCell(7).numFmt = '#,##0.00';
    });
  }
  // Koşullar, banka, notlar
  const info = (label, value) => {
    if (!value) return;
    const r = ws.addRow([label, '', value]);
    ws.mergeCells(r.number, 1, r.number, 2);
    ws.mergeCells(r.number, 3, r.number, colCount);
    r.getCell(1).font = { name: XL.FONT, size: 9, bold: true, color: { argb: XL.GRAY } };
    r.getCell(3).font = { name: XL.FONT, size: 10, bold: true, color: { argb: XL.TEXT } };
    r.getCell(3).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  };
  ws.addRow([]);
  info('VALIDITY', p.validity);
  info('PAYMENT TERMS', p.payment_terms);
  info('DELIVERY TERMS', p.delivery_terms);
  info('DELIVERY DATE', p.delivery_date);
  ws.addRow([]);
  info('SELLER', `${COMPANY.name} - ${COMPANY.address}, ${COMPANY.city}, ${COMPANY.country} - Tax Office: ${COMPANY.taxOffice} / Tax No: ${COMPANY.taxNo}`);
  info('BUYER ADDRESS', String(p.customer_address || '').replace(/\n+/g, ', '));
  ws.addRow([]);
  const bank = bankFor(cur);
  (bank ? [bank] : BANKS).forEach(b => {
    info('BANK', b.bank);
    info('ACCOUNT HOLDER', b.holder);
    info(`IBAN (${b.currency})`, b.iban);
    info('SWIFT', b.swift);
  });
  if (p.notes) { ws.addRow([]); info('NOTES', p.notes); }

  finishSheet(ws, { headerRow: next, colCount, freeze: false });
  await saveWorkbook(wb, 'Proforma', p.proforma_no, p.customer);
};

// ───────────────────────── SAYFA ─────────────────────────
export default function Proforma() {
  const isAdmin = useIsAdmin();
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare;

  const load = async () => {
    setLoading(true);
    const [p, o, c] = await Promise.all([
      supabase.from('proformas').select('*').order('created_at', { ascending: false }),
      supabase.from('orders').select('id, article, model, color, customer, order_no, qty_by_size, is_archived'),
      supabase.from('customers').select('name, invoice_address'),
    ]);
    if (p.error) setError('Proformalar yüklenemedi: ' + p.error.message + ' (proformas_table.sql çalıştırıldı mı?)');
    else setError('');
    setItems(p.data || []);
    setOrders(o.data || []);
    setCustomers(c.data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const customerNames = useMemo(() => {
    const map = new Map();
    [...customers.map(c => c.name), ...orders.map(o => o.customer)].filter(Boolean).forEach(n => {
      const key = lc(n.trim());
      if (!map.has(key)) map.set(key, titleCase(n.trim()));
    });
    return [...map.values()].sort((a, b) => a.localeCompare(b, 'tr'));
  }, [customers, orders]);

  const filtered = useMemo(() => {
    const q = lc(search.trim());
    return items.filter(p => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (!q) return true;
      const hay = lc([p.proforma_no, p.customer, p.notes, ...arr(p.lines).flatMap(l => [l.article, l.description, l.color])].join(' '));
      return hay.includes(q);
    });
  }, [items, search, statusFilter]);

  const nextNo = () => {
    const year = new Date().getFullYear();
    const prefix = `PF-${year}-`;
    const max = items.reduce((m, p) => {
      if (!String(p.proforma_no || '').startsWith(prefix)) return m;
      const n = parseInt(String(p.proforma_no).slice(prefix.length), 10);
      return Number.isFinite(n) && n > m ? n : m;
    }, 0);
    return `${prefix}${String(max + 1).padStart(3, '0')}`;
  };

  const chipCls = (active) => `px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`;
  const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const areaCls = 'w-full px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
  const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';

  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setLine = (i, k, v) => setForm(f => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  const removeLine = (i) => setForm(f => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }));

  const openNew = () => { setForm({ ...emptyForm(), proforma_no: nextNo() }); setError(''); setOrderSearch(''); };
  const openEdit = (p) => {
    setForm({
      ...emptyForm(), ...p,
      proforma_date: String(p.proforma_date || todayIso()).slice(0, 10),
      lines: arr(p.lines).map(l => ({ ...l, id: l.id || newId() })),
      customer: p.customer || '', customer_address: p.customer_address || '',
      payment_terms: p.payment_terms || '', delivery_terms: p.delivery_terms || '',
      delivery_date: p.delivery_date || '', validity: p.validity || '', advance_pct: p.advance_pct || '', notes: p.notes || '',
    });
    setError(''); setOrderSearch('');
  };
  const openCopy = (p) => {
    setForm({
      ...emptyForm(), ...p, id: null, proforma_no: nextNo(), proforma_date: todayIso(), status: 'taslak',
      lines: arr(p.lines).map(l => ({ ...l, id: newId() })),
      customer: p.customer || '', customer_address: p.customer_address || '',
      payment_terms: p.payment_terms || '', delivery_terms: p.delivery_terms || '',
      delivery_date: p.delivery_date || '', validity: p.validity || '', advance_pct: p.advance_pct || '', notes: p.notes || '',
    });
    setError(''); setOrderSearch('');
  };

  const pickCustomer = (name) => {
    const c = customers.find(x => lc(x.name) === lc(name));
    setForm(f => ({ ...f, customer: titleCase(name), customer_address: lc(f.customer) === lc(name) ? f.customer_address : (c?.invoice_address || '') }));
  };

  const customerOrders = useMemo(() => {
    if (!form?.customer) return [];
    const q = lc(orderSearch.trim());
    return orders
      .filter(o => lc(o.customer) === lc(form.customer) && (showArchived || !o.is_archived))
      .filter(o => !q || lc([o.article, o.model, o.color, o.order_no].join(' ')).includes(q));
  }, [orders, form?.customer, showArchived, orderSearch]);

  const addOrderLine = (o) => {
    setForm(f => {
      if (f.lines.some(l => l.order_id === o.id)) return f;
      return {
        ...f,
        lines: [...f.lines, { id: newId(), order_id: o.id, article: o.article || '', description: [o.model, o.order_no && `(${o.order_no})`].filter(Boolean).join(' '), color: o.color || '', qty: orderTotal(o) || '', unit_price: '' }],
      };
    });
  };
  const addManualLine = () => setForm(f => ({ ...f, lines: [...f.lines, emptyLine()] }));

  const save = async () => {
    if (!form.customer.trim()) { setError('Müşteri seçin veya yazın.'); return; }
    if (!form.lines.length) { setError('En az bir satır ekleyin.'); return; }
    if (!form.proforma_no.trim()) { setError('Proforma numarası boş olamaz.'); return; }
    setSaving(true); setError('');
    const lines = form.lines.map(l => ({ ...l, qty: num(l.qty), unit_price: num(l.unit_price) }));
    const payload = {
      proforma_no: form.proforma_no.trim(),
      proforma_date: form.proforma_date || todayIso(),
      customer: titleCase(form.customer.trim()),
      customer_address: form.customer_address || null,
      currency: form.currency,
      lines,
      payment_terms: form.payment_terms || null,
      delivery_terms: form.delivery_terms || null,
      delivery_date: form.delivery_date || null,
      validity: form.validity || null,
      advance_pct: pctNum(form.advance_pct) || null,
      notes: form.notes || null,
      status: form.status,
      total: totalOf(lines),
      updated_at: new Date().toISOString(),
    };
    const res = form.id
      ? await supabase.from('proformas').update(payload).eq('id', form.id)
      : await supabase.from('proformas').insert([payload]);
    setSaving(false);
    if (res.error) {
      setError(res.error.message.includes('duplicate') ? 'Bu proforma numarası zaten kullanılıyor.' : 'Kaydedilemedi: ' + res.error.message);
      return;
    }
    setForm(null);
    load();
  };

  const remove = async (p) => {
    if (!window.confirm(`${p.proforma_no} silinsin mi?`)) return;
    const { error: e } = await supabase.from('proformas').delete().eq('id', p.id);
    if (e) setError('Silinemedi: ' + e.message); else load();
  };

  const setStatus = async (p, status) => {
    const { error: e } = await supabase.from('proformas').update({ status, updated_at: new Date().toISOString() }).eq('id', p.id);
    if (e) setError('Durum güncellenemedi: ' + e.message); else load();
  };

  const makePdf = async (p, mode) => {
    setPdfBusy(p.id + mode);
    try {
      const doc = buildProformaPdf(p);
      const name = pdfFileName('Proforma', p.proforma_no, p.customer);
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

  const makeExcel = async (p) => {
    setPdfBusy(p.id + 'xls');
    try { await exportProformaExcel(p); } catch (e) { setError('Excel oluşturulamadı: ' + (e?.message || e)); }
    setPdfBusy('');
  };

  const formTotal = form ? totalOf(form.lines) : 0;
  const noBank = form && !bankFor(form.currency);

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32 overflow-x-hidden md:overflow-x-visible">
      <div className="flex items-center justify-between pt-4 gap-3 flex-wrap">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Yeni Sipariş / Müşteri Teklifi</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Proforma Fatura</h1>
        </div>
        <button onClick={openNew} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
          <Plus size={14} /> Yeni Proforma
        </button>
      </div>

      {error && !form && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}

      <div className="border border-[#d9dfeb] rounded-xl p-3 relative">
        <Search size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-[#8a93a6]" />
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Proforma no, müşteri, artikel veya not ara..."
          className="w-full pl-9 pr-4 py-2 bg-[#f3f5fa] rounded-lg outline-none text-[11px] font-bold" />
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => setStatusFilter('')} className={chipCls(!statusFilter)} style={!statusFilter ? { background: NAVY } : {}}>Tümü ({items.length})</button>
        {STATUSES.map(s => (
          <button key={s.key} onClick={() => setStatusFilter(statusFilter === s.key ? '' : s.key)} className={chipCls(statusFilter === s.key)} style={statusFilter === s.key ? { background: NAVY } : {}}>
            {s.label} ({items.filter(p => p.status === s.key).length})
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black animate-pulse uppercase tracking-[0.3em] flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={16} /> Yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#8a93a6] text-[11px] font-bold uppercase tracking-widest border border-dashed border-[#d9dfeb] rounded-2xl">
          <Receipt className="mx-auto mb-3" size={22} /> Proforma yok
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {filtered.map(p => {
            const st = statusOf(p.status);
            const lines = arr(p.lines);
            const totalQty = lines.reduce((a, l) => a + num(l.qty), 0);
            return (
              <div key={p.id} className="min-w-0 bg-white border border-[#e6eaf2] rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-4">
                <div onClick={() => openEdit(p)} className="flex-1 min-w-0 cursor-pointer hover:opacity-80">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-[#0b0f1a] text-sm uppercase tracking-tight">{p.proforma_no}</span>
                    <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: st.color }}>{st.label}</span>
                    <span className="text-[10px] font-bold text-[#8a93a6]">{dmy(p.proforma_date)}</span>
                  </div>
                  <p className="text-[11px] font-black text-[#1e3160] uppercase mt-1 wrap-break-word">{p.customer}</p>
                  <p className="text-[10px] font-bold text-[#8a93a6] mt-0.5 wrap-break-word">
                    {lines.length} kalem · {qtyFmt(totalQty)} adet · {lines.slice(0, 3).map(l => l.article).filter(Boolean).join(', ')}{lines.length > 3 ? '…' : ''}
                  </p>
                </div>
                <div className="text-left md:text-right shrink-0">
                  <p className="text-lg font-black" style={{ color: NAVY }}>{p.currency} {money(p.total ?? totalOf(lines))}</p>
                  <select value={p.status} onChange={e => setStatus(p, e.target.value)} className="mt-1 text-[10px] font-black uppercase tracking-widest bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg px-2 py-1 outline-none">
                    {STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button onClick={() => makePdf(p, 'save')} disabled={!!pdfBusy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                    {pdfBusy === p.id + 'save' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
                  </button>
                  <button onClick={() => makePdf(p, 'print')} disabled={!!pdfBusy} className={chipCls(false) + ' flex items-center gap-1.5 disabled:opacity-50'}><Printer size={13} /> Yazdır</button>
                  {canShare && <button onClick={() => makePdf(p, 'share')} disabled={!!pdfBusy} className={chipCls(false) + ' flex items-center gap-1.5 disabled:opacity-50'}><Share2 size={13} /> Paylaş</button>}
                  <button onClick={() => makeExcel(p)} disabled={!!pdfBusy} className={chipCls(false) + ' flex items-center gap-1.5 disabled:opacity-50'}><FileSpreadsheet size={13} /> Excel</button>
                  <button onClick={() => openCopy(p)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Kopyala" title="Kopyala"><Copy size={14} /></button>
                  <button onClick={() => openEdit(p)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Düzenle"><Pencil size={14} /></button>
                  {isAdmin && <button onClick={() => remove(p)} className="p-2 rounded-lg border border-[#d9dfeb] text-red-500 hover:bg-red-50" aria-label="Sil"><Trash2 size={14} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FORM */}
      {form && (
        <div className="fixed inset-0 z-100 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 pb-8 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl my-6 border border-[#e6eaf2]">
            <div className="flex items-center justify-between p-5 border-b border-[#e6eaf2]">
              <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg">{form.id ? 'Proformayı Düzenle' : 'Yeni Proforma'}</h2>
              <button onClick={() => setForm(null)} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
            </div>

            <div className="p-5 space-y-6">
              {error && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1"><span className={labelCls}>Proforma No</span><input className={inputCls} value={form.proforma_no} onChange={e => setF('proforma_no', e.target.value)} /></div>
                <div className="space-y-1"><span className={labelCls}>Tarih</span><input type="date" className={inputCls} value={form.proforma_date} onChange={e => setF('proforma_date', e.target.value)} /></div>
                <div className="space-y-1"><span className={labelCls}>Para Birimi</span>
                  <div className="flex gap-1.5 flex-wrap">
                    {CURRENCIES.map(c => <button key={c} onClick={() => setF('currency', c)} className={chipCls(form.currency === c)} style={form.currency === c ? { background: NAVY } : {}}>{c}</button>)}
                  </div>
                </div>
              </div>
              {noBank && <div className="text-[10px] font-bold text-[#8a93a6] bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg p-2.5">{form.currency} için tanımlı banka hesabı yok; faturada mevcut hesaplar gösterilir. Hesap eklemek için src/constants/company.js dosyasına bakın.</div>}

              {/* MÜŞTERİ */}
              <div className="space-y-2">
                <span className={labelCls}>Müşteri</span>
                <div className="flex gap-1.5 flex-wrap">
                  {customerNames.map(n => <button key={n} onClick={() => pickCustomer(n)} className={chipCls(lc(form.customer) === lc(n))} style={lc(form.customer) === lc(n) ? { background: NAVY } : {}}>{n}</button>)}
                </div>
                <input className={inputCls} value={form.customer} onChange={e => setF('customer', e.target.value)} onBlur={e => setF('customer', titleCase(e.target.value))} placeholder="Müşteri adı (listede yoksa buraya yazın)" />
                <textarea className={areaCls} rows={3} value={form.customer_address} onChange={e => setF('customer_address', e.target.value)} placeholder="Fatura adresi (Müşteriler sayfasından otomatik gelir)" />
              </div>

              {/* SİPARİŞLERDEN SATIR EKLE */}
              {form.customer && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className={labelCls}>Siparişten satır ekle</span>
                    <button onClick={() => setShowArchived(v => !v)} className={chipCls(showArchived)} style={showArchived ? { background: NAVY } : {}}>Arşivdekiler</button>
                  </div>
                  <input className={inputCls} value={orderSearch} onChange={e => setOrderSearch(e.target.value)} placeholder="Artikel, model, renk veya sipariş no ara..." />
                  <div className="max-h-44 overflow-y-auto border border-[#e6eaf2] rounded-xl divide-y divide-[#f3f5fa]">
                    {customerOrders.length === 0 && <div className="p-3 text-[10px] font-bold text-[#8a93a6] uppercase tracking-widest text-center">Bu müşteri için sipariş yok</div>}
                    {customerOrders.map(o => {
                      const added = form.lines.some(l => l.order_id === o.id);
                      return (
                        <button key={o.id} disabled={added} onClick={() => addOrderLine(o)} className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 ${added ? 'opacity-40' : 'hover:bg-[#f3f5fa]'}`}>
                          <span className="min-w-0">
                            <span className="block text-[11px] font-black text-[#0b0f1a] uppercase truncate">{o.article} <span className="text-[#8a93a6]">{o.model}</span></span>
                            <span className="block text-[9px] font-bold text-[#8a93a6] uppercase truncate">{o.color} · {o.order_no}</span>
                          </span>
                          <span className="shrink-0 text-[10px] font-black text-[#1e3160]">{added ? 'Eklendi' : `+ ${qtyFmt(orderTotal(o))} adet`}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SATIRLAR */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Kalemler</span>
                  <button onClick={addManualLine} className={chipCls(false) + ' flex items-center gap-1'}><Plus size={12} /> Manuel satır</button>
                </div>
                {form.lines.length === 0 && <div className="text-[10px] font-bold text-[#8a93a6] border border-dashed border-[#d9dfeb] rounded-xl p-4 text-center uppercase tracking-widest">Siparişten ekleyin veya manuel satır açın</div>}
                {form.lines.map((l, i) => (
                  <div key={l.id} className="border border-[#e6eaf2] rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black text-[#8a93a6] uppercase tracking-widest">Kalem {i + 1}</span>
                      <button onClick={() => removeLine(i)} className="text-red-500 p-1" aria-label="Satırı kaldır"><Trash2 size={14} /></button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input className={inputCls} value={l.article} onChange={e => setLine(i, 'article', e.target.value)} placeholder="Artikel" />
                      <input className={inputCls} value={l.description} onChange={e => setLine(i, 'description', e.target.value)} placeholder="Açıklama (İngilizce)" />
                      <input className={inputCls} value={l.color} onChange={e => setLine(i, 'color', e.target.value)} placeholder="Renk" />
                    </div>
                    <div className="grid grid-cols-3 gap-2 items-end">
                      <div className="space-y-1"><span className={labelCls}>Adet</span><input inputMode="decimal" className={inputCls} value={l.qty} onChange={e => setLine(i, 'qty', e.target.value)} /></div>
                      <div className="space-y-1"><span className={labelCls}>Birim fiyat ({form.currency})</span><input inputMode="decimal" className={inputCls} value={l.unit_price} onChange={e => setLine(i, 'unit_price', e.target.value)} placeholder="0.00" /></div>
                      <div className="space-y-1"><span className={labelCls}>Tutar</span><div className="h-9 flex items-center px-1 text-[13px] font-black" style={{ color: NAVY }}>{money(lineAmount(l))}</div></div>
                    </div>
                  </div>
                ))}
                {form.lines.length > 0 && (
                  <div className="flex items-center justify-between border-t border-[#e6eaf2] pt-3">
                    <span className={labelCls}>Toplam · {qtyFmt(form.lines.reduce((a, l) => a + num(l.qty), 0))} adet</span>
                    <span className="text-xl font-black" style={{ color: NAVY }}>{form.currency} {money(formTotal)}</span>
                  </div>
                )}
              </div>

              {/* KOŞULLAR */}
              <div className="space-y-2">
                <span className={labelCls}>Koşullar (faturaya yazılır, İngilizce yazın)</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input className={inputCls} value={form.payment_terms} onChange={e => setF('payment_terms', e.target.value)} placeholder="Ödeme (örn. 30% advance, balance before shipment)" />
                  <input className={inputCls} value={form.delivery_terms} onChange={e => setF('delivery_terms', e.target.value)} placeholder="Teslim şekli (örn. FOB Izmir)" />
                  <input className={inputCls} value={form.delivery_date} onChange={e => setF('delivery_date', e.target.value)} placeholder="Teslim tarihi (örn. 15 March 2027)" />
                  <input className={inputCls} value={form.validity} onChange={e => setF('validity', e.target.value)} placeholder="Geçerlilik (örn. 15 days)" />
                  <input inputMode="decimal" className={inputCls} value={form.advance_pct} onChange={e => setF('advance_pct', e.target.value)} placeholder="Avans % (örn. 30) - boşsa yazılmaz" />
                </div>
                <textarea className={areaCls} rows={2} value={form.notes} onChange={e => setF('notes', e.target.value)} placeholder="Notlar (isteğe bağlı)" />
              </div>

              <div className="space-y-2">
                <span className={labelCls}>Durum</span>
                <div className="flex gap-1.5 flex-wrap">
                  {STATUSES.map(s => <button key={s.key} onClick={() => setF('status', s.key)} className={chipCls(form.status === s.key)} style={form.status === s.key ? { background: NAVY } : {}}>{s.label}</button>)}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 p-5 border-t border-[#e6eaf2]">
              <button onClick={() => setForm(null)} className={chipCls(false)}>İptal</button>
              <button onClick={save} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Kaydet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}