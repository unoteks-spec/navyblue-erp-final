import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, 
  Trash2, 
  Building2, 
  User, 
  FileSpreadsheet, 
  Tag, 
  Box, 
  ListFilter, 
  Package,
  Save,
  Search
} from 'lucide-react';
import { supabase } from '../api/orderService';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import ShippingLabelModal from '../components/orders/ShippingLabelModal';
import { SIZE_ORDER } from '../constants/sizes';

const NAVY = '#14213d';
const WEIGHTED_ENABLED = false;

// Beden sıralama: XXS, XS, S, M, L, XL... ve sayısal bedenler (3M, 6M, 12Y, 36, 38...) doğru sırada
const LETTER_ORDER = ['XXXS', '3XS', 'XXS', '2XS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL'];
const SIZE_PREFIXES = ['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'];
const stripPrefix = (s) => (SIZE_PREFIXES.includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s);

const sizeRank = (raw) => {
  const sz = String(raw || '').toUpperCase().trim();
  // 1) Standart harf bedenleri: tam eşleşme
  const li = LETTER_ORDER.indexOf(sz);
  if (li !== -1) return [0, li, 0, sz];
  // 2) Sabit bedenler listesi (prefix'li / prefix'siz eşleşme)
  let idx = SIZE_ORDER.indexOf(sz);
  if (idx === -1) {
    for (const p of SIZE_PREFIXES) {
      idx = SIZE_ORDER.indexOf(p + sz);
      if (idx !== -1) break;
    }
  }
  if (idx === -1) idx = SIZE_ORDER.findIndex(k => stripPrefix(k) === sz);
  if (idx !== -1) return [1, idx, 0, sz];
  // 3) Sayısal bedenler: sayıya göre (3M, 12Y, 38 ...)
  const num = parseFloat(sz);
  if (!isNaN(num)) return [2, num, 0, sz];
  return [3, 0, 0, sz];
};

const compareSizes = (a, b) => {
  const ra = sizeRank(a), rb = sizeRank(b);
  for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
  return ra[3].localeCompare(rb[3], 'tr-TR', { numeric: true });
};

// Müşteri adı eşleştirme: büyük/küçük harf, Türkçe karakter (İ/ı/I), boşluk ve noktalama farkını yok sayar
const normName = (s) => String(s || '')
  .replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i')
  .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]/g, '');

// Koli aralığı gösterimi: "1-1" -> "1", "1-4" -> "1-4"
const formatRange = (range) => {
  const parts = String(range || '').split('-').map(x => x.trim());
  if (parts.length === 2 && parts[0] !== '' && parts[0] === parts[1]) return parts[0];
  return String(range || '');
};

// Taslak: sayfa değiştirilse / yenilense bile girilen çeki listesi kaybolmasın
const DRAFT_KEY = 'navyblue_packing_draft_v1';
const loadDraft = () => {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || {}; } catch { return {}; }
};

export default function PackingList() {
  const [draft0] = useState(loadDraft);
  const [orders, setOrders] = useState([]);
  const [consignee, setConsignee] = useState(draft0.consignee || { name: '', address: '' });
  const [customers, setCustomers] = useState([]);
  const [unitWeights, setUnitWeights] = useState({});
  const [boxTare, setBoxTare] = useState(0.5); 
  const [defaultDims, setDefaultDims] = useState(draft0.defaultDims || '60x40x40');
  const [activeRefOrderId, setActiveRefOrderId] = useState(''); 
  const [showLabels, setShowLabels] = useState(false);
  const [invoiceNo, setInvoiceNo] = useState(draft0.invoiceNo || '');
  const [poNo, setPoNo] = useState(draft0.poNo || '');
  // null = henüz seçilmedi | 'weighted' = model ağırlıklı | 'unweighted' = ağırlıksız (toplu net/gross elle)
  // Şimdilik sadece ağırlıksız tip aktif. Ağırlıklı tipi açmak için WEIGHTED_ENABLED = true yapmak yeterli.
  const [listMode, setListMode] = useState(WEIGHTED_ENABLED ? null : 'unweighted');
  const weighted = listMode === 'weighted';

  // Müşteri / artikel butonlu süzme — satırlardaki sipariş listesini daraltır
  const [custFilter, setCustFilter] = useState(draft0.custFilter || '');
  const [orderSearch, setOrderSearch] = useState('');
  const [artFilters, setArtFilters] = useState(draft0.artFilters || []);
  const [boxes, setBoxes] = useState(draft0.boxes && draft0.boxes.length ? draft0.boxes : [
    { 
      id: Date.now(), 
      orderId: '', 
      range: '1', 
      type: 'SINGLE', 
      size: '', 
      lotRatio: '', 
      lotSizes: 'S-M-L-XL', 
      qtyPerBox: '', 
      dimensions: '60x40x40' 
    }
  ]);

  // ✅ DÜZELTİLDİ: Akıllı label fonksiyonu — prefix varsa sil, yoksa aynen bırak
  // ✅ Kullanıcı "3M" yazınca "B3M" olarak eşleştir
  const normalizeSize = (input, orderSizes) => {
    if (!input) return input;
    const upper = input.toUpperCase().trim();
    // Direkt eşleşme var mı?
    if (orderSizes.includes(upper)) return upper;
    // Prefix ekleyerek ara
    const prefixes = ['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'];
    for (const p of prefixes) {
      const candidate = p + upper;
      if (orderSizes.includes(candidate)) return candidate;
    }
    // Bulunamazsa olduğu gibi döndür
    return upper;
  };

  const getDisplayLabel = (s) => {
    const prefixes = ['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'];
    return prefixes.includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s;
  };

  const today = new Date().toLocaleDateString('en-GB');

  useEffect(() => {
    const fetchOrders = async () => {
      const { data } = await supabase
        .from('orders')
        .select('*')
        .is('is_archived', false)
        .neq('status', 'archived')
        .order('order_no', { ascending: false });
      setOrders(data || []);
    };
    
    // Müşteri adresleri veritabanındaki 'customers' tablosundan gelir (Müşteriler sayfası)
    supabase.from('customers').select('*').then(({ data }) => setCustomers(data || []));

    fetchOrders();
  }, []);

  const orderCustomers = useMemo(
    () => [...new Set(orders.map(o => o.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')),
    [orders]
  );
  const custOrders = useMemo(
    () => (custFilter ? orders.filter(o => o.customer === custFilter) : orders),
    [orders, custFilter]
  );
  const orderArticles = useMemo(
    () => (custFilter ? [...new Set(custOrders.map(o => o.article).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr-TR')) : []),
    [custOrders, custFilter]
  );
  const visibleOrders = useMemo(
    () => {
      let list = artFilters.length ? custOrders.filter(o => artFilters.includes(o.article)) : custOrders;
      const q = orderSearch.trim().toLocaleLowerCase('tr-TR');
      if (q) list = list.filter(o => [o.article, o.color, o.model, o.order_no, o.customer].some(v => String(v || '').toLocaleLowerCase('tr-TR').includes(q)));
      return list;
    },
    [custOrders, artFilters, orderSearch]
  );
  const chipCls = (active) => `px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`;

  // Alıcı alanındaki müşteri butonu: siparişleri süzer, alıcı adı + teslimat adresini otomatik doldurur
  const [deliveryOptions, setDeliveryOptions] = useState(draft0.deliveryOptions || []);
  const [noRecord, setNoRecord] = useState('');  // '' | 'none' | 'noDelivery' | 'invoiceFallback' | 'error'

  // Her değişiklikte taslağı kaydet
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ boxes, consignee, invoiceNo, poNo, defaultDims, custFilter, artFilters, deliveryOptions }));
    } catch (e) { /* depolama dolu / kapalı: sessizce geç */ }
  }, [boxes, consignee, invoiceNo, poNo, defaultDims, custFilter, artFilters, deliveryOptions]);

  const handleNewList = () => {
    if (!window.confirm('Mevcut çeki listesi temizlenecek. Yeni liste başlatılsın mı?')) return;
    localStorage.removeItem(DRAFT_KEY);
    setBoxes([{ id: Date.now(), orderId: '', range: '1', type: 'SINGLE', size: '', lotRatio: '', lotSizes: 'S-M-L-XL', qtyPerBox: '', dimensions: defaultDims }]);
    setConsignee({ name: '', address: '' });
    setInvoiceNo(''); setPoNo('');
    setCustFilter(''); setArtFilters([]); setDeliveryOptions([]); setNoRecord('');
  };
  const pickConsigneeCustomer = async (c) => {
    if (!c || custFilter === c) {
      setCustFilter('');
      setArtFilters([]);
      setDeliveryOptions([]);
      setNoRecord('');
      return;
    }
    setCustFilter(c);
    setArtFilters([]);

    // Müşteri kayıtlarını her seçimde taze çek (Müşteriler sayfasında yeni eklenen/değişen adres hemen gelsin)
    let list = customers;
    const { data, error } = await supabase.from('customers').select('*');
    if (error) {
      console.error('Müşteri kayıtları okunamadı:', error);
      setNoRecord('error:' + error.message);
      setDeliveryOptions([]);
      setConsignee({ name: c, address: '' });
      return;
    } else {
      list = data || [];
      setCustomers(list);
    }

    const rec = list.find(x => normName(x.name) === normName(c));
    const dels = Array.isArray(rec?.delivery_addresses) ? rec.delivery_addresses.filter(a => a && a.address) : [];
    setDeliveryOptions(dels);
    // Teslimat adresi yoksa fatura adresi yedek olarak kullanılır
    const invoice = (rec?.invoice_address || '').trim();
    if (!rec) setNoRecord('none');
    else if (dels.length === 0 && invoice) setNoRecord('invoiceFallback');
    else if (dels.length === 0) setNoRecord('noDelivery');
    else setNoRecord('');
    setConsignee({ name: rec?.name || c, address: dels[0]?.address || invoice || '' });
  };

  const activeOrder = useMemo(() => orders.find(o => o.id === activeRefOrderId), [activeRefOrderId, orders]);

  // ✅ DÜZELTİLDİ: SIZE_ORDER prefix'li key'lerle eşleşiyor
  const activeOrderSizes = useMemo(() => {
    if (!activeOrder) return [];
    return Object.entries(activeOrder.qty_by_size || {})
      .filter(([size, qty]) => Number(qty) > 0)
      .map(([size]) => size)
      .sort((a, b) => {
        const indexA = SIZE_ORDER.indexOf(a);
        const indexB = SIZE_ORDER.indexOf(b);
        return (indexA === -1 ? 99 : indexA) - (indexB === -1 ? 99 : indexB);
      });
  }, [activeOrder]);

  const getBoxData = (box, index, allBoxes) => {
    const orderWeights = unitWeights[box.orderId] || {};
    let calcNet = 0;
    let calcQty = 0;

    if (box.type === 'LOT' && box.lotRatio) {
      const ratios = box.lotRatio.split('-').map(Number);
      const sizes = box.lotSizes.split('-').map(s => s.trim().toUpperCase());
      const ratioSum = ratios.reduce((a, b) => a + (isNaN(b) ? 0 : b), 0);
      calcQty = ratioSum * Number(box.qtyPerBox || 0);
      ratios.forEach((r, i) => {
        const sz = normalizeSize(sizes[i], Object.keys(orderWeights));
        const uw = Number(orderWeights[sz] || 0);
        calcNet += (r * uw * Number(box.qtyPerBox || 0));
      });
    } else {
      calcQty = Number(box.qtyPerBox || 0);
      const normalizedSize = normalizeSize(box.size, Object.keys(orderWeights));
      const uw = Number(orderWeights[normalizedSize] || 0);
      calcNet = calcQty * uw;
    }

    const isShared = allBoxes.slice(0, index).some(prev => prev.range === box.range && box.range !== "");
    const calcGross = isShared ? calcNet : (Number(calcNet) + Number(boxTare));

    return { net: Number(calcNet).toFixed(2), gross: Number(calcGross).toFixed(2), totalPcs: calcQty };
  };

  // ✅ Artikel + Renk bazında size breakdown — aynı renk farklı artikellerde birleşmesin
  const sizeTotalsByColor = useMemo(() => {
    const byArticleColor = {}; // { "artikel__renk": { article, color, sizes: { size: qty } } }
    boxes.forEach((b) => {
      const ord = orders.find(o => o.id === b.orderId);
      const article = ord?.article || 'BİLİNMEYEN';
      const color = ord?.color || 'DİĞER';
      const key = `${article}__${color}`;
      const rangeParts = b.range.split('-').map(Number);
      const start = rangeParts[0];
      const end = rangeParts[1] || start;
      if (isNaN(start)) return;
      const boxCount = (end - start + 1) || 1;
      if (!byArticleColor[key]) byArticleColor[key] = { article, color, sizes: {} };

      if (b.type === 'LOT' && b.lotRatio) {
        const ratios = b.lotRatio.split('-').map(Number);
        const sizes = b.lotSizes.split('-').map(s => s.trim().toUpperCase());
        ratios.forEach((r, i) => {
          const sz = sizes[i];
          if (!sz) return;
          const qty = r * Number(b.qtyPerBox || 0) * boxCount;
          byArticleColor[key].sizes[sz] = (byArticleColor[key].sizes[sz] || 0) + qty;
        });
      } else if (b.size) {
        const sz = b.size.toUpperCase().trim();
        const qty = Number(b.qtyPerBox || 0) * boxCount;
        byArticleColor[key].sizes[sz] = (byArticleColor[key].sizes[sz] || 0) + qty;
      }
    });
    return byArticleColor;
  }, [boxes, orders]);

  // Geriye dönük uyumluluk için toplam
  const sizeTotals = useMemo(() => {
    const breakdown = {};
    Object.values(sizeTotalsByColor).forEach(group => {
      Object.entries(group.sizes).forEach(([sz, qty]) => {
        breakdown[sz] = (breakdown[sz] || 0) + qty;
      });
    });
    return breakdown;
  }, [sizeTotalsByColor]);

  const totals = useMemo(() => {
    const uniqueBoxNumbers = new Set();
    let tQty = 0; 
    let tNet = 0; 

    boxes.forEach((b, idx) => {
      const { net, totalPcs } = getBoxData(b, idx, boxes);
      const rangeParts = b.range.split('-').map(Number);
      const start = rangeParts[0];
      const end = rangeParts[1] || start;
      if (!isNaN(start)) {
        const boxCountInRow = (end - start + 1) || 1;
        for (let i = start; i <= end; i++) { uniqueBoxNumbers.add(i); }
        tQty += (totalPcs * boxCountInRow);
        tNet += (Number(net) * boxCountInRow);
      }
    });

    const tGross = Number(tNet) + (uniqueBoxNumbers.size * Number(boxTare));
    return { 
      totalQty: tQty, 
      totalNet: Number(tNet).toFixed(2), 
      totalGross: Number(tGross).toFixed(2), 
      totalBoxes: uniqueBoxNumbers.size 
    };
  }, [boxes, boxTare, unitWeights]);

  const mergedLabelsData = useMemo(() => {
    // range bazında grupla
    const grouped = {};
    boxes.forEach((b, idx) => {
      if (!b.range) return;
      const boxCalc = getBoxData(b, idx, boxes);
      const ord = orders.find(o => o.id === b.orderId);
      const articleKey = `${ord?.article || ''}__${ord?.color || ''}`;

      if (!grouped[b.range]) {
        grouped[b.range] = {
          range: b.range,
          dimensions: b.dimensions,
          net: 0,
          gross: 0,
          totalPcs: 0,
          // artikel+renk bazında gruplu içerik
          articleGroups: {}
        };
      }

      grouped[b.range].net += Number(boxCalc.net);
      grouped[b.range].gross += Number(boxCalc.gross);
      grouped[b.range].totalPcs += boxCalc.totalPcs;

      if (!grouped[b.range].articleGroups[articleKey]) {
        grouped[b.range].articleGroups[articleKey] = {
          article: ord?.article || '---',
          color:   ord?.color   || '---',
          qty: 0,
          items: []
        };
      }

      grouped[b.range].articleGroups[articleKey].qty += boxCalc.totalPcs;

      if (b.type === 'LOT') {
        grouped[b.range].articleGroups[articleKey].items.push({
          detail: `${b.lotSizes} (${b.lotRatio})`,
          qty: `${b.qtyPerBox} Lot`
        });
      } else {
        grouped[b.range].articleGroups[articleKey].items.push({
          detail: b.size,
          qty: b.qtyPerBox
        });
      }
    });

    return Object.values(grouped).map(g => ({
      ...g,
      net: g.net.toFixed(2),
      gross: g.gross.toFixed(2),
      articleGroups: Object.values(g.articleGroups)
    }));
  }, [boxes, orders, unitWeights]);

  const exportToExcel = async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Packing List');
    
    // Yazdırma: A4, yatay, normal kenar boşlukları (Excel "Normal"), sayfaya genişlik olarak sığdır
    worksheet.pageSetup = {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    };
    const L = weighted ? 'I' : 'G';   // son sütun
    const P = weighted ? 'H' : 'F';   // sağ blok başlangıç sütunu
    worksheet.columns = weighted
      ? [{ width: 20 }, { width: 42 }, { width: 10 }, { width: 24 }, { width: 8 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }]
      : [{ width: 20 }, { width: 42 }, { width: 10 }, { width: 24 }, { width: 8 }, { width: 14 }, { width: 14 }];

    worksheet.mergeCells(`A1:${L}2`);
    const mainTitle = worksheet.getCell('A1');
    mainTitle.value = 'PACKING LIST';
    mainTitle.font = { size: 18, bold: true, color: { argb: 'FF000000' } };
    mainTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    mainTitle.alignment = { horizontal: 'center', vertical: 'middle' };

    worksheet.mergeCells(`${P}3:${L}3`);
    const dateCell = worksheet.getCell(`${P}3`);
    dateCell.value = `DATE: ${today}`;
    dateCell.alignment = { horizontal: 'right' };
    dateCell.font = { bold: true };

    worksheet.mergeCells(`${P}4:${L}4`);
    const originCell = worksheet.getCell(`${P}4`);
    originCell.value = 'MADE IN TURKEY';
    originCell.alignment = { horizontal: 'right' };
    originCell.font = { bold: true, italic: true };

    worksheet.addRow(['EXPORTER', 'ALFA SPOR GİYİM SAN. TİC. LTD. ŞTİ.']).font = { bold: true };
    worksheet.addRow(['ADDRESS', 'Meriç Mh. 5746/3 Sk. N.21 Mtk Sit. 35090 Bornova İzmir Turkey']);
    worksheet.addRow(['CONSIGNEE', consignee.name || '---']).font = { bold: true };
    const deliveryRow = worksheet.addRow(['DELIVERY ADDRESS', consignee.address || '---']);
    const lastColNum = weighted ? 9 : 7;
    worksheet.mergeCells(deliveryRow.number, 2, deliveryRow.number, lastColNum);
    // Adres her zaman tek satır: satır sonları virgüle çevrilir, uzunsa hücreye sığacak şekilde küçülür
    deliveryRow.getCell(2).value = String(consignee.address || '---').replace(/\s*[\r\n]+\s*/g, ', ');
    deliveryRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: false, shrinkToFit: true };
    deliveryRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    deliveryRow.height = 18;
    worksheet.addRow([]);

    // Invoice / PO No — Made in Turkey'in altına (H5:I5, H6:I6)
    worksheet.mergeCells(`${P}5:${L}5`);
    const invCell = worksheet.getCell(`${P}5`);
    invCell.value = invoiceNo ? `INV: ${invoiceNo}` : '';
    invCell.alignment = { horizontal: 'right' };
    invCell.font = { bold: true };

    worksheet.mergeCells(`${P}6:${L}6`);
    const poCell = worksheet.getCell(`${P}6`);
    poCell.value = poNo ? `PO: ${poNo}` : '';
    poCell.alignment = { horizontal: 'right' };
    poCell.font = { bold: true };

    const header = worksheet.addRow(weighted
      ? ["Box No", "Description", "Type", "Details", "Qty", "Net (KG)", "Gross (KG)", "HS Code", "Dimensions"]
      : ["Box No", "Description", "Type", "Details", "Qty", "HS Code", "Dimensions"]);
    header.height = 24;
    header.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cell.font = { bold: true, color: { argb: 'FF8A93A6' }, size: 9 };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF14213D' } } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    // Aynı range'in ilk satırını takip et
    const seenRanges = new Set();
    boxes.forEach((b, idx) => {
      const ord = orders.find(o => o.id === b.orderId);
      const { net, gross, totalPcs } = getBoxData(b, idx, boxes);
      const isFirstInRange = !seenRanges.has(b.range);
      if (b.range) seenRanges.add(b.range);
      const baseCells = [
        isFirstInRange ? formatRange(b.range) : '',
        ord ? `${ord.model} / ${ord.article} / ${ord.color}` : '-',
        b.type,
        b.type === 'LOT' ? `${b.lotSizes} (${b.lotRatio}) x ${b.qtyPerBox} Lot` : b.size,
        totalPcs,
      ];
      const dimCell = isFirstInRange ? b.dimensions : '';  // Ebat sadece ilk satırda
      const row = worksheet.addRow(weighted
        ? [...baseCells, Number(net), Number(gross), '', dimCell]   // HS Code boş
        : [...baseCells, '', dimCell]);
      row.eachCell((c, colNumber) => {
        c.border = { bottom: { style: 'thin', color: { argb: 'FFD9DFEB' } } };
        c.alignment = { horizontal: colNumber === 2 ? 'left' : 'center', vertical: 'middle' };
      });
    });

    worksheet.addRow([]);
    const footerRow = worksheet.addRow(weighted
      ? ['GRAND TOTALS', `${totals.totalBoxes} BOXES`, '', '', totals.totalQty, Number(totals.totalNet), Number(totals.totalGross), '', '']
      : ['GRAND TOTALS', `${totals.totalBoxes} BOXES`, '', '', totals.totalQty, '', '']);
    footerRow.height = 26;
    footerRow.font = { bold: true, color: { argb: 'FF14213D' } };
    footerRow.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F5FA' } };
      c.border = { top: { style: 'medium', color: { argb: 'FF14213D' } }, bottom: { style: 'thin', color: { argb: 'FFD9DFEB' } } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    worksheet.addRow([]);
    const sizeHeaderRow = worksheet.addRow(['SIZE BREAKDOWN GRAND TOTALS']);
    sizeHeaderRow.font = { bold: true, size: 11 };

    // ✅ Artikel + Renk bazında yaz — aynı renk farklı artikellerde ayrı gösterilir
    Object.values(sizeTotalsByColor).forEach(group => {
      const groupRow = worksheet.addRow([`${group.article} — ${group.color}`]);
      groupRow.font = { bold: true, size: 10, color: { argb: 'FF14213D' } };

      const activeSizeKeys = Object.keys(group.sizes).sort(compareSizes);

      activeSizeKeys.forEach(sz => {
        const szRow = worksheet.addRow([`  ${getDisplayLabel(sz)}`, `${group.sizes[sz]} PCS`]);
        szRow.getCell(1).font = { bold: true };
        szRow.getCell(1).alignment = { horizontal: 'left' };
      });

      worksheet.addRow([]);
    });

    // Ağırlıksız çeki listesi: toplu NET / GROSS alanı, sayfanın en altında sağda, elle doldurulmak üzere boş
    if (!weighted) {
      const lastCol = 7;
      const manualBox = { style: 'medium', color: { argb: 'FF000000' } };
      worksheet.addRow([]);
      ['TOTAL NET WEIGHT (KG)', 'TOTAL GROSS WEIGHT (KG)'].forEach((label) => {
        const r = worksheet.addRow([]);
        r.height = 24;
        worksheet.mergeCells(r.number, lastCol - 4, r.number, lastCol - 2);
        const lc = r.getCell(lastCol - 4);
        lc.value = label;
        lc.font = { bold: true, size: 11 };
        lc.alignment = { horizontal: 'right', vertical: 'middle' };
        // Kutu: birleştirme YOK — iki hücreye ayrı ayrı 4 kenar çerçeve (birleşik hücrede kenar kayboluyordu)
        r.getCell(lastCol - 1).border = { top: manualBox, bottom: manualBox, left: manualBox };
        r.getCell(lastCol).border = { top: manualBox, bottom: manualBox, right: manualBox };
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    // Dosya adı: Monnalisa_Packing_List_29-11-2026.xlsx
    const safeCustomerName = consignee.name.trim()
      ? consignee.name.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9şŞçÇğĞüÜöÖıİ_-]/g, '')
      : 'Musteri';
    const safeDate = today.replace(/\//g, '-');
    saveAs(new Blob([buffer]), `${safeCustomerName}_Packing_List_${safeDate}.xlsx`);
  };

  const addRow = () => setBoxes([...boxes, { id: Date.now(), orderId: '', range: '', type: 'SINGLE', size: '', lotRatio: '', lotSizes: 'S-M-L-XL', qtyPerBox: '', dimensions: defaultDims }]);
  const updateRow = (id, field, value) => setBoxes(boxes.map(b => b.id === id ? { ...b, [field]: value } : b));
  const removeRow = (id) => setBoxes(boxes.filter(b => b.id !== id));

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-8 pb-32 bg-white no-print">

      {/* BAŞLIK */}
      <div className="pt-4 flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Navy Blue ERP</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Çeki Listesi</h1>
        </div>
        <button onClick={handleNewList}
          className="px-5 py-2.5 bg-[#f3f5fa] text-[#374151] rounded-xl font-black text-[10px] uppercase tracking-widest border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-all">
          Yeni Liste
        </button>
        {WEIGHTED_ENABLED && listMode && (
          <div className="flex gap-1 p-1.5 bg-[#f3f5fa] rounded-xl border border-[#e6eaf2]">
            {[['weighted', 'Ağırlıklı'], ['unweighted', 'Ağırlıksız']].map(([k, label]) => (
              <button key={k} onClick={() => setListMode(k)}
                className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${listMode === k ? 'bg-white shadow-sm' : 'text-[#8a93a6] hover:text-[#374151]'}`}
                style={listMode === k ? { color: NAVY } : {}}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ÇEKİ LİSTESİ TİPİ SEÇİMİ — hazırlamaya başlamadan önce */}
      {WEIGHTED_ENABLED && !listMode && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <button onClick={() => setListMode('weighted')}
            className="text-left p-10 border border-[#d9dfeb] rounded-2xl hover:border-[#14213d] hover:shadow-md transition-all group">
            <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Tip 1</p>
            <h2 className="text-2xl font-black text-[#0b0f1a] tracking-tighter mt-2">Ağırlıklı Çeki Listesi</h2>
            <p className="text-xs font-bold text-[#5b6578] mt-3 leading-relaxed">
              Her modelin beden bazlı birim ağırlıkları girilir. Net ve gross ağırlık koli koli otomatik hesaplanır, Excel'de her satırda ve genel toplamda görünür.
            </p>
          </button>
          <button onClick={() => setListMode('unweighted')}
            className="text-left p-10 border border-[#d9dfeb] rounded-2xl hover:border-[#14213d] hover:shadow-md transition-all group">
            <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Tip 2</p>
            <h2 className="text-2xl font-black text-[#0b0f1a] tracking-tighter mt-2">Ağırlıksız Çeki Listesi</h2>
            <p className="text-xs font-bold text-[#5b6578] mt-3 leading-relaxed">
              Ağırlık girilmez. Excel çeki listesinin en altında toplu Net ve Gross Weight alanı boş gelir, elle doldurulur. Koli etiketlerinde de ağırlık alanı boş bırakılır.
            </p>
          </button>
        </div>
      )}

      {listMode && (<>

      {/* ÜST MÜŞTERİ KARTI */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-10 p-10 border border-[#e6eaf2] rounded-2xl relative">
        <div className="space-y-4">
          <div className="flex items-center gap-3" style={{ color: NAVY }}>
            <Building2 size={20}/> 
            <span className="text-xs font-black uppercase tracking-widest">Exporter / Gönderen</span>
          </div>
          <div className="pl-8 space-y-2">
            <p className="font-black text-[#0b0f1a] text-lg uppercase italic">ALFA SPOR GİYİM SAN. TİC. LTD. ŞTİ.</p>
            <p className="text-xs text-[#5b6578] font-bold leading-relaxed max-w-sm">Meriç Mh. 5746/3 Sk. N.21 Mtk Sit. 35090 Bornova İzmir Turkey</p>
          </div>
        </div>
        <div className="space-y-4 text-right">
          <div className="flex items-center justify-end gap-4" style={{ color: NAVY }}>
            <User size={20}/> 
            <span className="text-xs font-black uppercase tracking-widest">Consignee / Alıcı</span>
          </div>
          {orderCustomers.length > 0 && (
            <div className="pr-8 flex flex-wrap gap-2 justify-end">
              {orderCustomers.map(c => (
                <button key={c} onClick={() => pickConsigneeCustomer(c)}
                  className={chipCls(custFilter === c)} style={custFilter === c ? { background: NAVY } : {}}>{c}</button>
              ))}
            </div>
          )}
          <div className="pr-8 space-y-3">
            <div className="flex gap-2 justify-end items-center">
              <input type="text" placeholder="Buyer Name..." className="w-full text-right font-black text-[#0b0f1a] text-lg border-b-2 border-[#e6eaf2] outline-none" value={consignee.name} onChange={(e) => setConsignee({...consignee, name: e.target.value})} />
            </div>
            <textarea placeholder="Address..." className="w-full text-right text-xs font-bold text-[#5b6578] border-none outline-none resize-none h-16" value={consignee.address} onChange={(e) => setConsignee({...consignee, address: e.target.value})} />
            {deliveryOptions.length > 1 && (
              <div className="flex flex-wrap gap-2 justify-end">
                {deliveryOptions.map((d, i) => (
                  <button key={i} onClick={() => setConsignee({ ...consignee, address: d.address })}
                    className={chipCls(consignee.address === d.address)} style={consignee.address === d.address ? { background: NAVY } : {}}>
                    {d.label || `Adres ${i + 1}`}
                  </button>
                ))}
              </div>
            )}
            {noRecord && custFilter && (
              <p className="text-[9px] font-bold text-[#8a93a6] uppercase tracking-widest">
                {noRecord === 'none' && `${custFilter} için Müşteriler sayfasında kayıt bulunamadı (isim aynı mı?) — kayıt ekleyin.`}
                {noRecord === 'noDelivery' && `${custFilter} kaydında teslimat adresi boş — Müşteriler sayfasında "Yükleme / Teslimat Adresleri" alanını doldurun.`}
                {noRecord === 'invoiceFallback' && `${custFilter} için teslimat adresi yok, fatura adresi kullanıldı.`}
                {noRecord.startsWith('error:') && `Müşteri kayıtları okunamadı: ${noRecord.slice(6)}`}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* KÜÇÜK BİLGİ ALANI (ağırlıksız tip) */}
      {!weighted && (
        <div className="border border-[#e6eaf2] rounded-2xl p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Default Dims</label>
              <input type="text" value={defaultDims} onChange={(e) => setDefaultDims(e.target.value)}
                className="w-full h-10 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-black outline-none focus:bg-white" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Invoice No <span className="opacity-60">(opsiyonel)</span></label>
              <input type="text" value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} placeholder="INV-2026-001"
                className="w-full h-10 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-black outline-none focus:bg-white" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">PO No <span className="opacity-60">(opsiyonel)</span></label>
              <input type="text" value={poNo} onChange={e => setPoNo(e.target.value)} placeholder="PO-2026-123"
                className="w-full h-10 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-black outline-none focus:bg-white" />
            </div>
          </div>
        </div>
      )}

      {/* AĞIRLIKLI TİP: eski geniş panel */}
      {weighted && (
      <div className="p-10 rounded-2xl text-white space-y-8" style={{ background: NAVY }}>
        <div className={`grid grid-cols-1 ${weighted ? 'md:grid-cols-3' : 'md:grid-cols-1'} gap-8`}>
          {weighted && (<>
          <div className="space-y-3">
            <label className="text-[10px] font-black uppercase opacity-70 tracking-widest">1. Select Model</label>
            <select className="w-full bg-white/10 border border-white/20 rounded-2xl p-4 text-sm font-black outline-none focus:bg-white focus:text-[#0b0f1a]" value={activeRefOrderId} onChange={(e) => setActiveRefOrderId(e.target.value)}>
              <option value="" className="text-[#0b0f1a]">Choose Order...</option>
              {orders.map(o => <option key={o.id} value={o.id} className="text-[#0b0f1a]">{o.article} - {o.color}</option>)}
            </select>
          </div>
          <div className="space-y-3">
            <label className="text-[10px] font-black uppercase opacity-70 tracking-widest text-center block">2. Box Tare (KG)</label>
            <input type="number" step="0.01" className="w-full bg-white/10 border border-white/20 rounded-2xl p-4 text-sm font-black text-center outline-none focus:bg-white focus:text-[#0b0f1a]" value={boxTare} onChange={(e) => setBoxTare(e.target.value)} />
          </div>
          </>)}
          <div className="space-y-3">
            <label className="text-[10px] font-black uppercase opacity-70 tracking-widest text-center block">{weighted ? '3. Default Dims' : 'Default Dims'}</label>
            <input type="text" className="w-full bg-white/10 border border-white/20 rounded-2xl p-4 text-sm font-black text-center outline-none focus:bg-white focus:text-[#0b0f1a]" value={defaultDims} onChange={(e) => setDefaultDims(e.target.value)} />
          </div>
        </div>

        {/* Invoice / PO */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-white/10">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase opacity-70 tracking-widest">Invoice No <span className="opacity-50">(opsiyonel)</span></label>
            <input type="text" value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)}
              placeholder="INV-2026-001"
              className="w-full bg-white/10 border border-white/20 rounded-2xl p-3 text-sm font-black outline-none focus:bg-white focus:text-[#0b0f1a]"/>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase opacity-70 tracking-widest">PO No <span className="opacity-50">(opsiyonel)</span></label>
            <input type="text" value={poNo} onChange={e => setPoNo(e.target.value)}
              placeholder="PO-2026-123"
              className="w-full bg-white/10 border border-white/20 rounded-2xl p-3 text-sm font-black outline-none focus:bg-white focus:text-[#0b0f1a]"/>
          </div>
        </div>

        {weighted && activeOrder && (
          <div className="pt-8 border-t border-white/10 flex flex-wrap gap-4">
            {activeOrderSizes.map(sz => (
              <div key={sz} className="flex-1 min-w-20 text-center">
                {/* ✅ DÜZELTİLDİ: prefix kaldırılarak temiz beden etiketi gösteriliyor */}
                <span className="text-[9px] font-black uppercase block opacity-60 mb-2">{getDisplayLabel(sz)}</span>
                <input type="number" step="0.001" className="w-full bg-white text-[#0b0f1a] rounded-2xl p-3 text-xs font-black text-center outline-none"
                  value={unitWeights[activeRefOrderId]?.[sz] || ''} 
                  onChange={(e) => setUnitWeights({...unitWeights, [activeRefOrderId]: {...unitWeights[activeRefOrderId], [sz]: e.target.value}})} 
                />
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      <div className="border border-[#d9dfeb] rounded-xl p-3 relative no-print">
          <Search size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-[#8a93a6]"/>
          <input type="text" value={orderSearch} onChange={e => setOrderSearch(e.target.value)}
            placeholder="Artikel, renk, model veya sipariş no ara..."
            className="w-full pl-9 pr-4 py-2 bg-[#f3f5fa] rounded-lg outline-none text-[11px] font-bold"/>
        </div>

      {/* MÜŞTERİ / ARTİKEL SÜZME */}
      {custFilter && (
      <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
        {custFilter && orderArticles.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest w-16 shrink-0">Artikel</span>
            <button onClick={() => setArtFilters([])} className={chipCls(artFilters.length === 0)} style={artFilters.length === 0 ? { background: NAVY } : {}}>Tümü</button>
            {orderArticles.map(a => (
              <button key={a} onClick={() => setArtFilters(prev => prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a])}
                className={chipCls(artFilters.includes(a))} style={artFilters.includes(a) ? { background: NAVY } : {}}>{a}</button>
            ))}
          </div>
        )}
        {custFilter && (
          <p className="text-[9px] font-bold text-[#8a93a6] uppercase tracking-widest">
            Satırlardaki sipariş listesi sadece {custFilter}{artFilters.length ? ` / ${artFilters.join(', ')}` : ''} siparişlerini gösterir.
          </p>
        )}
      </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#e6eaf2] bg-white">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#f3f5fa] text-[9px] font-black text-[#8a93a6] uppercase tracking-widest border-b border-[#e6eaf2]">
            <tr>
              <th className="py-6 px-8">Model / Article</th>
              <th className="py-6 px-4 text-center">Type</th>
              <th className="py-6 px-4 text-center">Box No</th>
              <th className="py-6 px-4">Size / Lot Ratio</th>
              <th className="py-6 px-4 text-center">Qty / Lot</th>
              {weighted && <th className="py-6 px-4 text-center">Net</th>}
              {weighted && <th className="py-6 px-4 text-center">Gross</th>}
              <th className="py-6 px-8"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e6eaf2] text-[11px] font-bold">
            {boxes.map((box, index) => {
              const { net, gross, totalPcs } = getBoxData(box, index, boxes);
              return (
                <tr key={box.id} className="hover:bg-[#f3f5fa]/50 transition-colors">
                  <td className="py-4 px-8">
                    {box.orderId ? (
                      (() => {
                        const o = orders.find(x => x.id === box.orderId);
                        return (
                          <button onClick={() => updateRow(box.id, 'orderId', '')} title="Değiştir"
                            className="flex items-center gap-2 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
                            {o ? `${o.article} — ${o.color}` : '—'} <span className="opacity-60">×</span>
                          </button>
                        );
                      })()
                    ) : (custFilter || orderSearch.trim()) ? (
                      <div className="flex flex-wrap gap-1.5 max-w-md">
                        {visibleOrders.map(o => (
                          <button key={o.id} onClick={() => updateRow(box.id, 'orderId', o.id)} className={chipCls(false)}>
                            {o.article} — {o.color}{!custFilter && o.customer ? ` (${o.customer})` : ''}
                          </button>
                        ))}
                        {visibleOrders.length === 0 && <span className="text-[10px] font-bold text-[#c3cad9] uppercase">Sipariş yok</span>}
                      </div>
                    ) : (
                      <span className="text-[10px] font-bold text-[#c3cad9] uppercase tracking-widest">Müşteri seçin veya arayın</span>
                    )}
                  </td>
                  <td className="text-center">
                    <select value={box.type} onChange={(e) => updateRow(box.id, 'type', e.target.value)} className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase ${box.type === 'LOT' ? 'bg-[#d9dfeb] text-[#1e3160]' : 'bg-[#d9dfeb] text-[#1e3160]'}`}>
                      <option value="SINGLE">Single</option>
                      <option value="LOT">Lot</option>
                    </select>
                  </td>
                  <td className="text-center"><input value={box.range} onChange={(e) => updateRow(box.id, 'range', e.target.value)} className="w-20 bg-transparent text-center font-black outline-none border-b border-transparent focus:border-[#aab2c3]" /></td>
                  <td className="py-4 px-4">
                    {box.type === 'LOT' ? (
                      <div className="flex gap-2">
                        <input value={box.lotSizes} onChange={(e) => updateRow(box.id, 'lotSizes', e.target.value)} className="w-24 bg-[#f3f5fa] border p-2 rounded-lg text-[10px]" />
                        <input value={box.lotRatio} onChange={(e) => updateRow(box.id, 'lotRatio', e.target.value)} className="w-24 bg-[#f3f5fa] text-[#1e3160] p-2 rounded-lg text-[10px] font-black" />
                      </div>
                    ) : (
                      <input value={box.size} onChange={(e) => updateRow(box.id, 'size', e.target.value.toUpperCase())} className="w-20 bg-transparent font-black outline-none border-b border-transparent focus:border-[#aab2c3]" />
                    )}
                  </td>
                  <td className="text-center"><input type="number" value={box.qtyPerBox} onChange={(e) => updateRow(box.id, 'qtyPerBox', e.target.value)} className="w-14 bg-transparent text-center font-black outline-none" /></td>
                  {weighted && <td className="text-center text-[#5b6578]">{net}</td>}
                  {weighted && <td className="text-center font-black">{gross}</td>}
                  <td className="px-8 text-right">
                    <button onClick={() => removeRow(box.id)} className="p-2 text-[#c3cad9] hover:text-red-500 transition-all"><Trash2 size={18}/></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="text-white font-black text-[12px] uppercase" style={{ background: NAVY }}>
            <tr>
              <td className="py-8 px-8 tracking-widest text-white/70">Totals</td>
              <td className="text-center border-l border-white/10">{totals.totalBoxes} Boxes</td>
              <td colSpan="2"></td>
              <td className="text-center border-l border-white/10">{totals.totalQty} Pcs</td>
              {weighted && <td className="text-center border-l border-white/10">{totals.totalNet} Kg</td>}
              {weighted && <td className="text-center border-l border-white/10 font-black">{totals.totalGross} Kg</td>}
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-col md:flex-row justify-between items-center gap-6 pt-6">
        <button onClick={addRow} className="bg-[#f3f5fa] px-12 py-4 rounded-xl font-black text-xs uppercase border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-all" style={{ color: NAVY }}>+ Add Row</button>
        <div className="flex gap-4">
          <button onClick={exportToExcel} className="flex items-center gap-3 bg-[#f3f5fa] text-[#1f2937] px-10 py-4 rounded-xl font-black text-xs uppercase border border-[#d9dfeb] hover:bg-[#2a437f] hover:text-white transition-all"><FileSpreadsheet size={20}/> Export Excel</button>
          <button onClick={() => setShowLabels(true)} className="flex items-center gap-3 text-white px-10 py-4 rounded-xl font-black text-xs uppercase hover:opacity-90 transition-all" style={{ background: NAVY }}><Tag size={20}/> PDF İndir (Argox)</button>
        </div>
      </div>

      </>)}

      {showLabels && (
        <ShippingLabelModal 
          boxes={mergedLabelsData} 
          consignee={consignee} 
          hideWeights={!weighted}
          onClose={() => setShowLabels(false)} 
        />
      )}
    </div>
  );
}
