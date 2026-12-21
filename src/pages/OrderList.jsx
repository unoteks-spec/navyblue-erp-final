import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { 
  Search, Hash, CheckCircle, LayoutGrid, RefreshCcw, X, Calendar, Activity, Copy, Calculator, Scissors, Edit3, Trash2, Download, Loader2, Printer, Share2
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getAllOrders, deleteOrder, checkOrderDeletable, checkFabricFullyReceived, supabase } from "../api/orderService";
import { useIsAdmin } from '../utils/useIsAdmin';
import { SIZE_ORDER } from '../constants/sizes';

import CuttingOrderModal from '../components/orders/CuttingOrderModal';
import CuttingOrderPrint from '../components/orders/CuttingOrderPrint';
import CuttingResultModal from '../components/orders/CuttingResultModal';

const NAVY = '#14213d';

// ───────────── SİPARİŞ DETAYI PDF ÜRETİCİ ─────────────
const trClean = (str) => {
  if (str === null || str === undefined || str === '') return '-';
  return String(str)
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u').replace(/Ü/g, 'U')
    .replace(/ş/g, 's').replace(/Ş/g, 'S')
    .replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O')
    .replace(/ç/g, 'c').replace(/Ç/g, 'C');
};

// Resmi indirip JPEG'e çevirir (webp vb. formatlar jsPDF'te sorun çıkarmasın diye)
const loadImageForPdf = async (url) => {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const srcDataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const sc = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.round(img.naturalWidth * sc);
        canvas.height = Math.round(img.naturalHeight * sc);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.9), w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = () => resolve(null);
      img.src = srcDataUrl;
    });
  } catch (e) {
    console.warn('PDF için resim yüklenemedi:', e);
    return null;
  }
};

const generateOrderDetailPdf = async ({ order, stageLabel, orderQty, cutQty, sizes, cutBySize, labelFn, mode = 'save', printWindow = null, preloadedImage = null }) => {
  const NAVY_RGB = [20, 33, 61];
  const GRAY_TEXT = [31, 41, 55];
  const GRAY_LIGHT = [138, 147, 166];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // ── ÜST BAŞLIK ──
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...GRAY_LIGHT);
  doc.text('ALFA SPOR GIYIM SAN. TIC. LTD. STI.', 14, 16);

  doc.setFontSize(20);
  doc.setTextColor(20, 33, 61);
  doc.text('Siparis Detayi', 14, 26);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...NAVY_RGB);
  doc.text(new Date().toLocaleDateString('tr-TR'), 196, 16, { align: 'right' });
  if (order.order_no) {
    doc.setFont('Helvetica', 'normal');
    doc.setTextColor(...GRAY_TEXT);
    doc.text(`#${trClean(order.order_no)}`, 196, 22, { align: 'right' });
  }

  doc.setDrawColor(217, 223, 235);
  doc.setLineWidth(0.3);
  doc.line(14, 32, 196, 32);

  // ── BİLGİLER (sol) + MODEL RESMİ (sağ) ──
  const fields = [
    ['ARTIKEL', order.article],
    ['RENK', order.color],
    ['MODEL', order.model],
    ['MUSTERI', order.customer],
    ['TERMIN', order.due ? new Date(order.due).toLocaleDateString('tr-TR') : '-'],
    ['KESIM TARIHI', order.cutting_date ? new Date(order.cutting_date).toLocaleDateString('tr-TR') : '-'],
    ['KONUM', stageLabel],
  ];
  let y = 42;
  fields.forEach(([label, value]) => {
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRAY_LIGHT);
    doc.text(label, 14, y);
    doc.setFontSize(11);
    doc.setTextColor(20, 33, 61);
    doc.text(trClean(value).toUpperCase(), 40, y);
    y += 9;
  });

  // Resim: 40x50 kutuya oranı bozmadan sığdır
  const BOX_W = 40, BOX_H = 50, BOX_X = 156, BOX_Y = 37;
  doc.setDrawColor(217, 223, 235);
  doc.setLineWidth(0.3);
  doc.rect(BOX_X, BOX_Y, BOX_W, BOX_H);
  if (order.model_image) {
    const img = preloadedImage || await loadImageForPdf(order.model_image);
    if (img) {
      const ratio = Math.min((BOX_W - 2) / img.w, (BOX_H - 2) / img.h);
      const w = img.w * ratio;
      const h = img.h * ratio;
      doc.addImage(img.dataUrl, 'JPEG', BOX_X + (BOX_W - w) / 2, BOX_Y + (BOX_H - h) / 2, w, h);
    }
  }

  let cursorY = Math.max(y, BOX_Y + BOX_H) + 6;

  // ── ANA KUMAŞ ──
  const main = order.fabrics?.main;
  if (main?.kind) {
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRAY_LIGHT);
    doc.text('ANA KUMAS', 14, cursorY);
    cursorY += 3;
    autoTable(doc, {
      startY: cursorY,
      head: [['Cinsi', 'Renk', 'Icerik', 'GSM', 'En']],
      body: [[
        trClean(main.kind).toUpperCase(),
        trClean(main.color).toUpperCase(),
        trClean(main.content).toUpperCase(),
        main.gsm ? `${main.gsm} gr` : '-',
        main.width ? `${main.width} cm` : '-',
      ]],
      theme: 'grid',
      styles: { font: 'Helvetica', fontSize: 9, textColor: GRAY_TEXT, lineColor: [217, 223, 235], lineWidth: 0.2, cellPadding: 2.5 },
      headStyles: { fillColor: [243, 245, 250], textColor: GRAY_LIGHT, fontSize: 7.5, fontStyle: 'bold' },
      margin: { left: 14, right: 14 },
    });
    cursorY = doc.lastAutoTable.finalY + 8;
  }

  // ── SİPARİŞ + KESİM TOPLAMI ──
  const boxW = 88;
  doc.setDrawColor(217, 223, 235);
  doc.rect(14, cursorY, boxW, 18);
  doc.rect(14 + boxW + 6, cursorY, boxW, 18);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GRAY_LIGHT);
  doc.text('SIPARIS TOPLAMI', 18, cursorY + 6);
  doc.text('KESIM TOPLAMI', 18 + boxW + 6, cursorY + 6);
  doc.setFontSize(16);
  doc.setTextColor(20, 33, 61);
  doc.text(`${orderQty} Pcs`, 18, cursorY + 14);
  doc.setTextColor(20, 33, 61);
  doc.text(`${cutQty} Pcs`, 18 + boxW + 6, cursorY + 14);
  cursorY += 26;

  // ── BEDEN DENGE MATRİSİ ──
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GRAY_LIGHT);
  doc.text('BEDEN DENGE MATRISI', 14, cursorY);
  cursorY += 3;

  const diffRow = sizes.map(s => {
    const d = Number(cutBySize[s] || 0) - Number(order.qty_by_size?.[s] || 0);
    return d > 0 ? `+${d}` : `${d}`;
  });

  autoTable(doc, {
    startY: cursorY,
    head: [['Beden', ...sizes.map(s => labelFn(s))]],
    body: [
      ['Siparis', ...sizes.map(s => Number(order.qty_by_size?.[s] || 0))],
      ['Kesilen', ...sizes.map(s => Number(cutBySize[s] || 0))],
      ['Fark', ...diffRow],
    ],
    theme: 'grid',
    styles: { font: 'Helvetica', fontSize: sizes.length > 12 ? 7 : 9, textColor: GRAY_TEXT, lineColor: [217, 223, 235], lineWidth: 0.2, cellPadding: 2, halign: 'center' },
    headStyles: { fillColor: NAVY_RGB, textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', textColor: GRAY_LIGHT } },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === 2 && data.column.index > 0) {
        const v = Number(String(data.cell.raw).replace('+', ''));
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = v === 0 ? [195, 202, 217] : v > 0 ? [20, 33, 61] : [239, 68, 68];
      }
      if (data.section === 'body' && data.row.index === 1 && data.column.index > 0) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = NAVY_RGB;
      }
    },
    margin: { left: 14, right: 14 },
  });

  const fileName = `${trClean(order.customer)}_${trClean(order.article)}_${trClean(order.color)}_siparis-detayi.pdf`
    .replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (mode === 'share') {
    const blob = doc.output('blob');
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
      } catch (e) {
        if (e && e.name !== 'AbortError') doc.save(fileName);  // paylaşım başarısızsa indir
      }
    } else {
      doc.save(fileName);
    }
  } else if (mode === 'print') {
    doc.autoPrint();
    const url = doc.output('bloburl');
    if (printWindow && !printWindow.closed) printWindow.location.href = url;
    else window.open(url, '_blank');
  } else {
    doc.save(fileName);
  }
};

export default function OrderList({ onEditOrder }) {
  const isAdmin = useIsAdmin();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [preparingOrder, setPreparingOrder] = useState(null);
  const [printCuttingOrder, setPrintCuttingOrder] = useState(null);
  const [cuttingResultOrder, setCuttingResultOrder] = useState(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const imageCache = useRef({});
  // Paylaş menüsü (telefon): dosya paylaşımı destekleniyorsa göster
  const canShareFiles = useMemo(() => {
    try {
      return typeof navigator !== 'undefined' && !!navigator.canShare &&
        navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] });
    } catch { return false; }
  }, []);

  // Detay modalı açılınca model resmini önceden indir: paylaşım tıklama anında hızlı çalışsın
  useEffect(() => {
    const url = selectedOrderDetail?.model_image;
    if (!url || imageCache.current[url]) return;
    loadImageForPdf(url).then(img => { if (img) imageCache.current[url] = img; });
  }, [selectedOrderDetail]);

  const getDisplayLabel = (s) => {
    const prefixes = ['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'];
    return prefixes.includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s;
  };

  useEffect(() => {
    if (selectedOrderDetail) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [selectedOrderDetail]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const ordersData = await getAllOrders();
      setOrders(ordersData || []);
    } catch (error) {
      console.error("Siparişler yüklenirken hata oluştu:", error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleOpenCuttingResult = async (order) => {
    try {
      const { ready, missing } = await checkFabricFullyReceived(order.id);
      if (!ready) {
        const missingLabels = missing.map(k => k === 'main' ? 'Ana Kumaş' : `Garni (${k})`).join(', ');
        const proceed = window.confirm(
          `⚠️ Bu siparişin kumaşı henüz tam gelmemiş!\n\nEksik: ${missingLabels}\n\nKumaş gelmeden kesim sonucu girmek riskli olabilir.\n\nYine de devam etmek istiyor musunuz?`
        );
        if (!proceed) return;
      }
      setCuttingResultOrder(order);
    } catch (err) {
      console.error("Kumaş kontrolü hatası:", err.message);
      setCuttingResultOrder(order);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    try {
      const { deletable, linkedPos } = await checkOrderDeletable(orderId);
      if (!deletable) {
        const poList = linkedPos.map(p => `• ${p.poNo} (${p.status === 'completed' ? 'tamamlandı' : 'bekliyor'})`).join('\n');
        alert(`⚠️ Bu sipariş silinemiyor!\n\nAşağıdaki kumaş siparişine/siparişlerine bağlı:\n${poList}\n\nÖnce bu PO'yu Kumaş Yönetimi sayfasından silin ya da kumaş kalemini çıkarın, sonra siparişi silebilirsiniz.`);
        return;
      }
    } catch (err) {
      console.error("Kontrol hatası:", err.message);
      alert("Sipariş kontrolü yapılırken bir hata oluştu, lütfen tekrar deneyin.");
      return;
    }

    if (!window.confirm('Bu iş emrini silmek istediğinizden emin misiniz?')) return;
    try {
      await deleteOrder(orderId);
      setOrders(prev => prev.filter(o => o.id !== orderId));
      alert('Sipariş başarıyla silindi.');
    } catch (err) {
      console.error("Silme hatası:", err.message);
      alert("Sipariş silinirken bir hata oluştu.");
      loadData();
    }
  };

  const handleCloneOrder = async (originalOrder) => {
    try {
      // ✅ Join'den gelen sanal alanları (fabric_order_items vb.) insert'ten çıkar
      const { id, created_at, updated_at, fabric_order_items, ...clonedData } = originalOrder;
      const finalData = {
        ...clonedData,
        order_no: originalOrder.order_no,
        article: `${originalOrder.article}-KOPYA`,
        status: 'draft',
        is_archived: false,
        fabric_ordered: false,
        cutting_qty: {},
        shipped_qty: {},
        tracking: {},
        current_stage: 'kesim_bekliyor',
        current_waybill_no: null,
        is_waybill_issued: false,
        waybill_tracking_active: false,
        current_workshop_name: null
      };
      const { error } = await supabase.from('orders').insert([finalData]);
      if (error) throw error;
      alert('Sipariş başarıyla kopyalandı! Listeden düzenleyebilirsiniz.');
      loadData();
    } catch (err) {
      console.error("Klonlama hatası:", err.message);
      alert("Kopyalama sırasında bir sorun oluştu.");
    }
  };

  const calculateProgress = (order) => {
    const allFabKeys = Object.entries(order.fabrics || {})
      .filter(([key, fab]) => fab && fab.kind && fab.kind.trim() !== '')
      .map(([key]) => key);

    const totalFabrics = allFabKeys.length;
    if (totalFabrics === 0) return { percent: 0, label: 'Kumaş Tanımsız' };

    const orderItems = order.fabric_order_items || [];
    const orderedFabKeys = new Set(orderItems.map(i => i.fab_key || 'main'));
    
    const receivedFabKeys = new Set(
      orderItems
        .filter(i => {
          const fo = Array.isArray(i.fabric_orders) ? i.fabric_orders[0] : i.fabric_orders;
          return fo && Number(fo.received_qty_kg || 0) > 0;
        })
        .map(i => i.fab_key || 'main')
    );

    const orderedCount  = allFabKeys.filter(k => orderedFabKeys.has(k)).length;
    const receivedCount = allFabKeys.filter(k => receivedFabKeys.has(k)).length;

    if (receivedCount === totalFabrics) return { percent: 100, label: 'Tümü Geldi' };
    if (receivedCount > 0) return { percent: 75, label: `${receivedCount}/${totalFabrics} Kumaş Geldi` };
    if (orderedCount === totalFabrics) return { percent: 50, label: 'Tümü Sipariş Edildi' };
    if (orderedCount > 0) return { percent: 25, label: `${orderedCount}/${totalFabrics} Sipariş Edildi` };
    return { percent: 0, label: 'Kumaş Bekleniyor' };
  };

  const handleDownloadDetailPdf = async (od, sizes, cutBySize, orderQty, cutQty, mode = 'save') => {
    setPdfLoading(true);
    // Yazdır için pencereyi tıklama anında aç (popup engelleyici takılmasın)
    const printWindow = mode === 'print' ? window.open('', '_blank') : null;
    try {
      await generateOrderDetailPdf({
        order: od,
        stageLabel: getStageLabel(od.current_stage),
        orderQty,
        cutQty,
        sizes,
        cutBySize,
        labelFn: getDisplayLabel,
        mode,
        printWindow,
        preloadedImage: imageCache.current[od.model_image] || null,
      });
    } catch (err) {
      console.error('PDF hatası:', err);
      if (printWindow) printWindow.close();
      alert('PDF oluşturulurken bir hata oluştu.');
    } finally {
      setPdfLoading(false);
    }
  };

  const getStageLabel = (key) => {
    const stageMap = {
      'kesimhanede': 'KESİMHANE',
      'baski': 'BASKI / NAKIŞ',
      'nakis': 'NAKIŞ',
      'dikim': 'DİKİM HATTI',
      'ilik_dugme': 'İLİK-DÜĞME',
      'yikama_boyama': 'YIKAMA-BOYAMA',
      'utu_ambalaj': 'ÜTÜ-PAKET',
      'yuklendi': 'YÜKLENDİ'
    };
    return stageMap[key] || 'KESİM BEKLİYOR';
  };

  // ✅ Aktif siparişlerden benzersiz müşteri listesi — süzme butonları için
  const allCustomers = useMemo(() => {
    const active = orders.filter(o => !(o.status === 'archived' || o.is_archived === true));
    return [...new Set(active.map(o => o.customer).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'tr-TR')
    );
  }, [orders]);

  const filteredOrders = orders
    .filter(o => {
      const isArchived = o.status === 'archived' || o.is_archived === true;
      if (isArchived) return false;
      const matchesSearch = (
        o.order_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.customer?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.article?.toLowerCase().includes(searchTerm.toLowerCase())
      );
      const matchesCustomer = !customerFilter || o.customer === customerFilter;
      return matchesSearch && matchesCustomer;
    })
    .sort((a, b) => (a.due ? new Date(a.due) : new Date('9999-12-31')) - (b.due ? new Date(b.due) : new Date('9999-12-31')));

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32 overflow-x-hidden md:overflow-x-visible">

      {/* 1. ÜST BAR */}
      <div className="flex items-center justify-between pt-4">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Navy Blue ERP</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">İş Emirleri</h1>
        </div>
        <button onClick={loadData} className="p-2.5 bg-white border border-[#d9dfeb] rounded-xl hover:bg-[#f3f5fa] transition-colors">
          <RefreshCcw size={16} className={loading ? 'animate-spin' : 'text-[#8a93a6]'} style={loading ? { color: NAVY } : {}} />
        </button>
      </div>

      {/* 2. ARAMA */}
      <div className="border border-[#d9dfeb] rounded-xl">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8a93a6]" size={16} />
          <input
            type="text"
            placeholder="Grup, Müşteri veya Artikel Ara..."
            className="w-full pl-11 pr-4 py-3 bg-transparent border-transparent rounded-xl outline-none text-[12px] font-medium"
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* 2b. MÜŞTERİ SÜZME BUTONLARI */}
      {allCustomers.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest shrink-0">Müşteri:</span>
          <button
            onClick={() => setCustomerFilter('')}
            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${
              !customerFilter ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#5b6578] border-[#d9dfeb] hover:border-[#aab2c3]'
            }`}
            style={!customerFilter ? { background: NAVY } : {}}
          >
            Tümü
          </button>
          {allCustomers.map(cust => (
            <button
              key={cust}
              onClick={() => setCustomerFilter(customerFilter === cust ? '' : cust)}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${
                customerFilter === cust ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'
              }`}
              style={customerFilter === cust ? { background: NAVY } : {}}
            >
              {cust}
            </button>
          ))}
        </div>
      )}

      {/* 3. ANA LİSTE */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {filteredOrders.length === 0 ? (
          <div className="py-20 text-center border border-dashed border-[#d9dfeb] rounded-2xl text-[#c3cad9] font-black uppercase tracking-widest text-xs">
            {customerFilter ? `${customerFilter} için sipariş bulunamadı` : 'Görüntülenecek aktif iş emri bulunamadı'}
          </div>
        ) : filteredOrders.map(order => {
          const stats = calculateProgress(order);
          const totalCut = Object.values(order.cutting_qty || {}).reduce((a, b) => a + Number(b || 0), 0);
          const isCut = order.status === 'cut_completed' || totalCut > 0;

          return (
            <div key={order.id} className="min-w-0 bg-white p-5 md:p-6 rounded-2xl border border-[#e6eaf2] transition-all group relative hover:shadow-md hover:border-[#d9dfeb]">
              <div className="absolute -top-3 right-1 sm:-right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-all z-30">
                <button onClick={(e) => { e.stopPropagation(); handleCloneOrder(order); }} className="w-10 h-10 bg-white text-[#5b6578] hover:text-[#0b0f1a] rounded-xl shadow-lg border border-[#e6eaf2] flex items-center justify-center hover:scale-110" title="Kopyala"><Copy size={16} /></button>
                <button onClick={(e) => { e.stopPropagation(); onEditOrder(order); }} className="w-10 h-10 bg-white rounded-xl shadow-lg border border-[#e6eaf2] flex items-center justify-center hover:scale-110" style={{ color: NAVY }} title="Düzenle"><Edit3 size={16} /></button>
                {isAdmin && <button onClick={(e) => { e.stopPropagation(); handleDeleteOrder(order.id); }} className="w-10 h-10 bg-white text-red-500 hover:text-red-700 rounded-xl shadow-lg border border-[#e6eaf2] flex items-center justify-center hover:scale-110" title="Sil"><Trash2 size={16} /></button>}
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div onClick={() => setSelectedOrderDetail(order)} className="flex items-start gap-4 flex-1 cursor-pointer hover:opacity-80">
                  <div className={`w-24 h-24 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center overflow-hidden shrink-0 ${order.model_image ? 'bg-white border border-[#e6eaf2]' : 'text-white'}`} style={order.model_image ? undefined : { background: isCut ? '#14213d' : NAVY }}>
                    {order.model_image ? <img src={order.model_image} className="w-full h-full object-contain" alt="" /> : <Hash size={20} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-2">
                      <span className="font-black text-[#0b0f1a] tracking-tighter text-lg md:text-xl uppercase leading-none">{order.article}</span>
                      <span className="text-[8px] font-bold text-[#8a93a6] uppercase shrink-0">{order.customer}</span>
                      <div className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black uppercase shrink-0 ${new Date(order.due) < new Date() ? 'bg-red-50 text-red-500' : 'bg-[#f3f5fa] text-[#5b6578]'}`}>
                        <Calendar size={10} />
                        {order.due ? new Date(order.due).toLocaleDateString('tr-TR') : 'BELİRSİZ'}
                      </div>
                    </div>
                    <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] text-[#8a93a6] font-bold uppercase">
                      <span style={{ color: NAVY }}>{order.order_no}</span>
                      <span className="text-[#d9dfeb]">/</span>
                      <span className="truncate max-w-full">{order.model}</span>
                      <span className="text-[#8a93a6] min-w-0 wrap-break-word">{order.color}</span>
                    </div>
                  </div>
                </div>

                <div className="flex-1 w-full lg:max-w-60">
                  <div className="flex justify-between items-end mb-1.5">
                    <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">{stats.label || 'Kumaş Durumu'}</span>
                    <span className={`text-[10px] font-black ${stats.percent === 100 ? 'text-[#1f2937]' : stats.percent >= 50 ? 'text-[#374151]' : stats.percent > 0 ? 'text-[#5b6578]' : 'text-[#c3cad9]'}`}>%{stats.percent}</span>
                  </div>
                  <div className="h-1 w-full bg-[#f3f5fa] rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-1000 ${
                      stats.percent === 100 ? 'bg-[#14213d]' : stats.percent > 0 ? '' : 'bg-[#d9dfeb]'
                    }`} style={{ width: `${stats.percent}%`, background: stats.percent > 0 && stats.percent < 100 ? NAVY : undefined }} />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 lg:w-62 lg:justify-end">
                  <button onClick={() => setPreparingOrder(order)} className="w-28 text-center text-white px-4 py-2.5 rounded-xl font-black text-[9px] uppercase hover:opacity-90 transition-opacity" style={{ background: NAVY }}>Kesim Emri</button>
                  <button onClick={() => handleOpenCuttingResult(order)} className={`w-32 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-[9px] uppercase border tracking-tighter transition-all ${isCut ? 'bg-[#34a853] text-white border-[#34a853] hover:bg-[#2e8b57]' : 'bg-[#2b4a8b] text-white border-[#2b4a8b] hover:bg-[#2b4a8b]'}`}>
                    {isCut ? <CheckCircle size={14} /> : <Scissors size={14} />} {isCut ? 'Kesildi' : 'Sonuç Gir'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* MODAL: DETAY KARTI */}
      {selectedOrderDetail && (() => {
        const od = selectedOrderDetail;
        const orderQty = Object.values(od.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
        const cutQty = Object.values(od.cutting_qty || {}).reduce((a, b) => a + Number(b || 0), 0);
        const qtyKeys = Object.keys(od.qty_by_size || {});
        const getDisplayLabelLocal = (s) => {
          const prefixes = ['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'];
          return prefixes.includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s;
        };
        const labelToKey = {};
        qtyKeys.forEach(k => { labelToKey[getDisplayLabelLocal(k)] = k; });
        const normalizedCutQty = {};
        Object.entries(od.cutting_qty || {}).forEach(([k, v]) => {
          let normKey = qtyKeys.includes(k) ? k : (labelToKey[k] || k);
          normalizedCutQty[normKey] = (Number(normalizedCutQty[normKey] || 0) + Number(v || 0));
        });

        const sortedSizesModal = Object.keys({ ...(od.qty_by_size || {}), ...normalizedCutQty })
          .filter(s => Number(od.qty_by_size?.[s] || 0) > 0 || Number(normalizedCutQty[s] || 0) > 0)
          .sort((a, b) => {
            const iA = SIZE_ORDER.indexOf(a), iB = SIZE_ORDER.indexOf(b);
            return (iA === -1 ? 99 : iA) - (iB === -1 ? 99 : iB);
          });
        return (
        <div className="fixed inset-0 z-100 flex items-center justify-center p-0 md:p-6 bg-[#14213d]/60 backdrop-blur-sm" onClick={() => setSelectedOrderDetail(null)}>
          <div className="relative bg-white w-full max-w-3xl h-full md:h-auto md:max-h-[92vh] rounded-none md:rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>

            {/* HEADER */}
            <div className="p-5 border-b border-[#e6eaf2] flex justify-between items-center shrink-0">
              <span className="text-[10px] font-black text-[#8a93a6] uppercase tracking-widest">Sipariş Detayı</span>
              <button onClick={() => setSelectedOrderDetail(null)} className="p-2 bg-[#f3f5fa] text-[#5b6578] rounded-xl hover:bg-red-50 hover:text-red-500 transition-colors"><X size={18}/></button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar">
              <div className="p-6 space-y-5">

                {/* 1. BİLGİLER + MODEL RESMİ */}
                <div className="flex flex-col sm:flex-row gap-5">
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="space-y-2">
                      {[
                        { label: 'Artikel', value: od.article },
                        { label: 'Renk',    value: od.color },
                        { label: 'Model',   value: od.model },
                        { label: 'Müşteri', value: od.customer },
                        { label: 'Termin',  value: od.due ? new Date(od.due).toLocaleDateString('tr-TR') : '-' },
                        { label: 'Kesim Tarihi', value: od.cutting_date ? new Date(od.cutting_date).toLocaleDateString('tr-TR') : '-' },
                        { label: 'Konum',   value: getStageLabel(od.current_stage) },
                      ].map(f => (
                        <div key={f.label} className="flex items-baseline gap-2 min-w-0">
                          <span className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest w-28 shrink-0">{f.label}</span>
                          <span className="text-sm font-black text-[#1e3160] uppercase min-w-0 wrap-break-word">{f.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="order-first sm:order-last mx-auto sm:mx-0 w-44 h-56 sm:w-32 sm:h-40 bg-white rounded-xl border border-[#e6eaf2] overflow-hidden shrink-0 flex items-center justify-center">
                    {od.model_image
                      ? <img src={od.model_image} className="w-full h-full object-contain" alt="model"/>
                      : <Hash size={28} className="text-[#d9dfeb]"/>}
                  </div>
                </div>

                {/* 2. ANA KUMAŞ */}
                {od.fabrics?.main?.kind && (
                  <div className="border border-[#e6eaf2] rounded-xl p-4">
                    <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest mb-3">Ana Kumaş</p>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                      {[
                        { label: 'Cinsi',   value: od.fabrics.main.kind },
                        { label: 'Renk',    value: od.fabrics.main.color },
                        { label: 'İçerik',  value: od.fabrics.main.content },
                        { label: 'GSM',     value: od.fabrics.main.gsm ? `${od.fabrics.main.gsm} gr` : null },
                        { label: 'Kumaş Eni', value: od.fabrics.main.width ? `${od.fabrics.main.width} cm` : null },
                      ].filter(f => f.value).map(f => (
                        <div key={f.label} className="bg-[#f3f5fa] rounded-lg px-3 py-2">
                          <p className="text-[8px] font-black text-[#8a93a6] uppercase tracking-widest mb-0.5">{f.label}</p>
                          <p className="text-xs font-black text-[#1e3160]">{f.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. SİPARİŞ + KESİM TOPLAMI */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="border border-[#e6eaf2] rounded-xl p-4 flex items-center gap-3">
                    <div className="w-10 h-10 bg-[#f3f5fa] rounded-lg flex items-center justify-center shrink-0" style={{ color: NAVY }}><Calculator size={20}/></div>
                    <div>
                      <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Sipariş Toplamı</p>
                      <p className="text-2xl font-black text-[#0b0f1a] leading-none mt-0.5">{orderQty} <span className="text-xs text-[#8a93a6]">Pcs</span></p>
                    </div>
                  </div>
                  <div className="border border-[#d9dfeb] rounded-xl p-4 flex items-center gap-3">
                    <div className="w-10 h-10 bg-[#f3f5fa] text-[#1f2937] rounded-lg flex items-center justify-center shrink-0"><Scissors size={20}/></div>
                    <div>
                      <p className="text-[9px] font-black text-[#5b6578] uppercase tracking-widest">Kesim Toplamı</p>
                      <p className="text-2xl font-black text-[#0b0f1a] leading-none mt-0.5">{cutQty} <span className="text-xs text-[#8a93a6]">Pcs</span></p>
                    </div>
                  </div>
                </div>

                {/* 4. BEDEN DENGE MATRİSİ */}
                <div className="border border-[#e6eaf2] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: NAVY }}>
                    <CheckCircle size={12} className="text-white/70"/>
                    <span className="text-[9px] font-black text-white/90 uppercase tracking-widest">Beden Denge Matrisi</span>
                  </div>
                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full text-center border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#f3f5fa] text-[9px] font-black text-[#8a93a6] uppercase">
                          <td className="py-2 px-3 text-left sticky left-0 bg-[#f3f5fa] w-20">Beden</td>
                          {sortedSizesModal.map(s => (
                            <td key={s} className="py-2 px-2 border-l border-[#e6eaf2] font-black text-[#374151]">{getDisplayLabel(s)}</td>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          { label: 'Sipariş', key: 'qty_by_size',  cls: 'text-[#1f2937]' },
                          { label: 'Kesilen',  key: 'cutting_qty', cls: 'font-black', style: { color: NAVY } },
                        ].map(row => (
                          <tr key={row.label} className="border-t border-[#e6eaf2] hover:bg-[#f3f5fa]">
                            <td className="py-2.5 px-3 text-left font-black text-[9px] text-[#8a93a6] uppercase sticky left-0 bg-white">{row.label}</td>
                            {sortedSizesModal.map(s => (
                              <td key={s} className={`py-2.5 px-2 border-l border-[#e6eaf2] ${row.cls}`} style={row.style}>
                                {row.key === 'cutting_qty' ? (normalizedCutQty[s] || 0) : (od[row.key]?.[s] || 0)}
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr className="border-t border-[#d9dfeb] bg-[#f3f5fa]">
                          <td className="py-2.5 px-3 text-left font-black text-[9px] text-[#8a93a6] uppercase sticky left-0 bg-[#f3f5fa]">Fark</td>
                          {sortedSizesModal.map(s => {
                            const diff = Number(normalizedCutQty[s] || 0) - Number(od.qty_by_size?.[s] || 0);
                            return (
                              <td key={s} className={`py-2.5 px-2 border-l border-[#e6eaf2] font-black text-[11px] ${diff === 0 ? 'text-[#c3cad9]' : diff > 0 ? 'text-[#5b6578]' : 'text-red-500'}`}>
                                {diff > 0 ? `+${diff}` : diff}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>
            </div>

            {/* YAZDIR / PDF İNDİR */}
            <div className="p-4 border-t border-[#e6eaf2] shrink-0">
              <div className="flex gap-3">
                <button
                  onClick={() => handleDownloadDetailPdf(od, sortedSizesModal, normalizedCutQty, orderQty, cutQty, 'print')}
                  disabled={pdfLoading}
                  className="flex-1 py-3 bg-[#f3f5fa] rounded-xl font-black text-[10px] uppercase tracking-widest border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ color: NAVY }}
                >
                  {pdfLoading ? <Loader2 size={14} className="animate-spin"/> : <Printer size={14}/>} Yazdır
                </button>
                {canShareFiles && (
                  <button
                    onClick={() => handleDownloadDetailPdf(od, sortedSizesModal, normalizedCutQty, orderQty, cutQty, 'share')}
                    disabled={pdfLoading}
                    className="flex-1 py-3 bg-[#f3f5fa] rounded-xl font-black text-[10px] uppercase tracking-widest border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                    style={{ color: NAVY }}
                  >
                    {pdfLoading ? <Loader2 size={14} className="animate-spin"/> : <Share2 size={14}/>} Paylaş
                  </button>
                )}
                <button
                  onClick={() => handleDownloadDetailPdf(od, sortedSizesModal, normalizedCutQty, orderQty, cutQty, 'save')}
                  disabled={pdfLoading}
                  className="flex-1 py-3 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ background: NAVY }}
                >
                  {pdfLoading ? <Loader2 size={14} className="animate-spin"/> : <Download size={14}/>} PDF İndir
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* DİĞER MODALLAR */}
      {preparingOrder && <CuttingOrderModal order={preparingOrder} onClose={() => setPreparingOrder(null)} onConfirm={(upd) => { setPreparingOrder(null); setPrintCuttingOrder(upd); loadData(); }} />}
      {printCuttingOrder && <CuttingOrderPrint order={printCuttingOrder} onClose={() => setPrintCuttingOrder(null)} />}
      {cuttingResultOrder && <CuttingResultModal order={cuttingResultOrder} onClose={() => setCuttingResultOrder(null)} onSuccess={loadData} />}
    </div>
  );
}