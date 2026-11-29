import React, { useState, useEffect, useMemo } from 'react';
import { 
  Layers, CheckSquare, Square, Truck, FilePlus, AlertCircle, Package, Edit, Trash2
} from 'lucide-react';
import { 
  getOrdersWaitingForFabric, 
  createFabricPurchaseOrder, 
  getFabricOrders, 
  receiveFabricDelivery,
  updateFabricPurchaseOrder,
  deleteFabricPurchaseOrder
} from '../api/orderService';
import FabricPoPrint from '../components/orders/FabricPoPrint';
import { supabase } from '../api/orderService';

const NAVY = '#1d1d1f';

export default function FabricManagement() {
  const [activeTab, setActiveTab] = useState('pool');
  const [waitingOrders, setWaitingOrders] = useState([]);
  const [fabricOrders, setFabricOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedItems, setSelectedItems] = useState([]);
  const [orderedKeys, setOrderedKeys] = useState(new Set());

  const [filterKind, setFilterKind] = useState('');
  const [filterColor, setFilterColor] = useState('');
  const [summarySearch, setSummarySearch] = useState('');
  const [showArchivedFabric, setShowArchivedFabric] = useState(false);
  const [showArchivedPos, setShowArchivedPos] = useState(false);
  const [poCustomerFilter, setPoCustomerFilter] = useState('');
  const [showPoModal, setShowPoModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedPo, setSelectedPo] = useState(null);
  const [printPo, setPrintPo] = useState(null);
  const [selectedPoIds, setSelectedPoIds] = useState([]);
  const [printMultiPos, setPrintMultiPos] = useState(null);

  const [poForm, setPoForm] = useState({ supplierName: '', customQtyKg: '', unitPrice: '', priceCurrency: 'EUR' });
  const [receiveForm, setReceiveForm] = useState({ receivedKg: '', receivedRolls: '', batchNo: '', deliveryDate: new Date().toISOString().split('T')[0], receivedBy: '' });
  const [editForm, setEditForm] = useState({ supplierName: '', orderedQtyKg: '', fabricType: '', color: '', receivedQtyKg: '', receivedRolls: '', batchNo: '' });

  const loadData = async () => {
    setLoading(true);
    try {
      const [waiting, pos] = await Promise.all([
        getOrdersWaitingForFabric(),
        getFabricOrders()
      ]);
      setWaitingOrders(waiting || []);
      setFabricOrders(pos || []);

      const { data: orderedItems } = await supabase
        .from('fabric_order_items')
        .select('order_id, fab_key');
      
      const keys = new Set((orderedItems || []).map(i => `${i.order_id}_${i.fab_key}`));
      setOrderedKeys(keys);

    } catch (err) {
      console.error("Veri yükleme hatası:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  // ✅ PO'nun kumaş birimini bağlı ilk sipariş kaleminden çek (KG veya MT)
  const getPoUnit = (po) => {
    const items = po?.fabric_order_items || [];
    for (const item of items) {
      const ord = Array.isArray(item.orders) ? item.orders[0] : item.orders;
      const fab = ord?.fabrics?.[item.fab_key];
      if (fab?.unit) return fab.unit.toUpperCase();
    }
    return 'KG';
  };

  const flattenedFabricPool = useMemo(() => {
    const pool = [];
    if (!waitingOrders.length) return pool;

    waitingOrders.forEach(order => {
      const isArchived = order.is_archived || order.status === 'archived';
      if (isArchived) return;

      const plannedPcs = Object.values(order.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
      
      if (order.fabrics && Object.keys(order.fabrics).length > 0) {
        Object.entries(order.fabrics).forEach(([fabKey, fab]) => {
          if (!fab.kind) return;

          const compositeKey = `${order.id}_${fabKey}`;
          if (orderedKeys.has(compositeKey)) return;
          
          const extraMultiplier = 1 + (Number(order.extra_percent || 5) / 100);
          const neededQty = Math.ceil(plannedPcs * extraMultiplier * Number(fab.perPieceKg || 0));

          pool.push({
            uniqueKey: compositeKey,
            orderId: order.id,
            fabKey: fabKey,
            orderNo: order.order_no,
            customer: order.customer || '—',
            article: order.article,
            model: order.model,
            color: order.color,
            plannedPcs,
            fabricKind: fab.kind,
            fabricColor: fab.color || order.color,
            neededQty,
            unit: fab.unit || 'KG',
            gsm: fab.gsm || '—',
            width: fab.width || fab.widthCm || '—',
            content: fab.content || '%100 Pamuk',
          });
        });
      }
    });
    return pool;
  }, [waitingOrders, orderedKeys]);

  const allKinds = useMemo(() => [...new Set(flattenedFabricPool.map(i => i.fabricKind))].sort(), [flattenedFabricPool]);
  const allColors = useMemo(() => [...new Set(flattenedFabricPool.map(i => i.fabricColor))].sort(), [flattenedFabricPool]);

  const filteredPool = useMemo(() => {
    return flattenedFabricPool.filter(item => {
      if (filterKind && item.fabricKind !== filterKind) return false;
      if (filterColor && item.fabricColor !== filterColor) return false;
      return true;
    });
  }, [flattenedFabricPool, filterKind, filterColor]);

  const toggleSelect = (uniqueKey) => {
    if (selectedItems.includes(uniqueKey)) {
      setSelectedItems(selectedItems.filter(k => k !== uniqueKey));
    } else {
      const clickedItem = flattenedFabricPool.find(i => i.uniqueKey === uniqueKey);
      const firstSelectedItem = flattenedFabricPool.find(i => selectedItems.includes(i.uniqueKey));

      if (firstSelectedItem && (firstSelectedItem.fabricColor !== clickedItem.fabricColor)) {
        alert("🚨 Farklı renkteki kumaşları tek bir toplu siparişte birleştiremezsiniz! Lütfen sadece aynı renkleri seçin.");
        return;
      }
      if (firstSelectedItem && (firstSelectedItem.fabricKind !== clickedItem.fabricKind)) {
        alert(`🚨 Farklı kumaş türlerini tek bir toplu siparişte birleştiremezsiniz!\n\nSeçili: ${firstSelectedItem.fabricKind}\nTıklanan: ${clickedItem.fabricKind}\n\nLütfen sadece aynı kumaş türünü seçin.`);
        return;
      }
      setSelectedItems([...selectedItems, uniqueKey]);
    }
  };

  const autoTotalCalculatedQty = useMemo(() => {
    return flattenedFabricPool
      .filter(i => selectedItems.includes(i.uniqueKey))
      .reduce((sum, item) => sum + item.neededQty, 0);
  }, [selectedItems, flattenedFabricPool]);

  const selectedUnit = useMemo(() => {
    const first = flattenedFabricPool.find(i => selectedItems.includes(i.uniqueKey));
    return first?.unit || 'KG';
  }, [selectedItems, flattenedFabricPool]);

  const summaryRows = useMemo(() => {
    const rows = [];
    fabricOrders.forEach(po => {
      (po.fabric_order_items || []).forEach(item => {
        const rOrd = item.orders;
        const ord = Array.isArray(rOrd) ? rOrd[0] : (rOrd || {});
        const fab = (ord.fabrics || {})[item.fab_key] || {};

        const poOrdered = Number(po.ordered_qty_kg || 0);
        const poReceived = Number(po.received_qty_kg || 0);
        const itemAllocated = Number(item.allocated_qty_kg || 0);
        // ✅ Elle girilen toplam kg: PO'daki ordered_qty_kg
        // Oran hesabı: bu kalemin PO toplamına oranı
        const totalAllocated = (po.fabric_order_items || []).reduce((s, i) => s + Number(i.allocated_qty_kg || 0), 0);
        const ratio = totalAllocated > 0 ? itemAllocated / totalAllocated : 0;
        // Elle girilen miktarın bu kaleme düşen payı
        const itemOrderedKg = poOrdered * ratio;
        const itemReceived = poReceived * ratio;

        rows.push({
          id: item.id,
          poNo: po.fabric_po_no,
          customer: ord.customer || '—',
          article: ord.article || '—',
          orderNo: ord.order_no || '—',
          color: fab.color || ord.color || po.color || '—',
          fabricKind: fab.kind || po.fabric_type || '—',
          fabKey: item.fab_key,
          isMain: item.fab_key === 'main',
          isArchived: ord.is_archived === true || ord.status === 'archived',
          orderedKg: itemOrderedKg,
          receivedKg: itemReceived,
          remainingKg: Math.max(0, itemOrderedKg - itemReceived),
          status: po.status,
          supplier: po.supplier_name,
        });
      });
    });

    const byArticle = {};
    rows.forEach(r => {
      const key = `${r.customer}__${r.article}__${r.orderNo}`;
      if (!byArticle[key]) byArticle[key] = [];
      byArticle[key].push(r);
    });

    Object.values(byArticle).forEach(group => {
      group.sort((a, b) => {
        if (a.isMain && !b.isMain) return -1;
        if (!a.isMain && b.isMain) return 1;
        return (a.fabKey || '').localeCompare(b.fabKey || '');
      });
    });

    const sortedGroups = Object.entries(byArticle).sort(([keyA], [keyB]) => keyA.localeCompare(keyB));

    const flatRows = [];
    sortedGroups.forEach(([key, group]) => {
      group.forEach((row, idx) => {
        flatRows.push({ ...row, groupKey: key, isFirstInGroup: idx === 0, groupSize: group.length });
      });
    });

    return flatRows;
  }, [fabricOrders]);

  const filteredSummaryRows = useMemo(() => {
    let rows = summaryRows;
    if (!showArchivedFabric) {
      rows = rows.filter(r => !r.isArchived);
    }

    if (!summarySearch.trim()) return rows;
    const q = summarySearch.toLocaleLowerCase('tr-TR');

    const matchingGroupKeys = new Set(
      rows
        .filter(r =>
          (r.article || '').toLocaleLowerCase('tr-TR').includes(q) ||
          (r.customer || '').toLocaleLowerCase('tr-TR').includes(q) ||
          (r.color || '').toLocaleLowerCase('tr-TR').includes(q) ||
          (r.fabricKind || '').toLocaleLowerCase('tr-TR').includes(q) ||
          (r.orderNo || '').toLocaleLowerCase('tr-TR').includes(q)
        )
        .map(r => r.groupKey)
    );

    return rows.filter(r => matchingGroupKeys.has(r.groupKey));
  }, [summaryRows, summarySearch, showArchivedFabric]);

  const summaryTotals = useMemo(() => {
    return filteredSummaryRows.reduce((acc, r) => ({
      ordered: acc.ordered + r.orderedKg,
      received: acc.received + r.receivedKg,
      remaining: acc.remaining + r.remainingKg,
    }), { ordered: 0, received: 0, remaining: 0 });
  }, [filteredSummaryRows]);

  // ✅ PO'nun bağlı olduğu siparişlerden müşteri adlarını çek
  const getPoCustomers = (po) => {
    const items = po.fabric_order_items || [];
    const names = items.map(item => {
      const ord = Array.isArray(item.orders) ? item.orders[0] : item.orders;
      return ord?.customer;
    }).filter(Boolean);
    return [...new Set(names)];
  };

  // ✅ Geçilen Siparişler sekmesi için filtre (arşiv + müşteri)
  const filteredFabricOrders = useMemo(() => {
    let rows = showArchivedPos ? fabricOrders : fabricOrders.filter(po => {
      // PO'nun bağlı olduğu siparişlerden en az biri aktif ise göster
      const items = po.fabric_order_items || [];
      if (items.length === 0) return true; // bağlı sipariş yoksa göster
      const hasActive = items.some(item => {
        const ord = Array.isArray(item.orders) ? item.orders[0] : item.orders;
        return ord && !ord.is_archived && ord.status !== 'archived';
      });
      return hasActive;
    });

    if (poCustomerFilter) {
      rows = rows.filter(po => getPoCustomers(po).includes(poCustomerFilter));
    }

    return rows;
  }, [fabricOrders, showArchivedPos, poCustomerFilter]);

  // ✅ Geçilen Siparişler sekmesindeki tüm benzersiz müşteriler — süzme butonları için
  const allPoCustomers = useMemo(() => {
    const base = showArchivedPos ? fabricOrders : fabricOrders.filter(po => {
      const items = po.fabric_order_items || [];
      if (items.length === 0) return true;
      return items.some(item => {
        const ord = Array.isArray(item.orders) ? item.orders[0] : item.orders;
        return ord && !ord.is_archived && ord.status !== 'archived';
      });
    });
    const names = base.flatMap(po => getPoCustomers(po));
    return [...new Set(names)].sort((a, b) => a.localeCompare(b, 'tr-TR'));
  }, [fabricOrders, showArchivedPos]);

  const togglePoSelect = (poId) => {
    setSelectedPoIds(prev =>
      prev.includes(poId) ? prev.filter(id => id !== poId) : [...prev, poId]
    );
  };

  const handlePrintSelected = () => {
    const selected = filteredFabricOrders.filter(po => selectedPoIds.includes(po.id));
    if (selected.length === 0) return;

    const posWithItems = selected.map(po => {
      const itemsList = [];
      (po.fabric_order_items || []).forEach(item => {
        const rawOrder = item.orders;
        const dbOrder = Array.isArray(rawOrder) ? rawOrder[0] : (rawOrder || {});
        const dbFabrics = dbOrder.fabrics || {};

        if (dbFabrics && Object.keys(dbFabrics).length > 0) {
          Object.entries(dbFabrics).forEach(([key, fab]) => {
            if (!fab || !fab.kind) return;
            const isKindMatch = String(po.fabric_type).toLowerCase().includes(String(fab.kind).toLowerCase());
            const currentFabricColor = fab.color || dbOrder.color || po.color || '—';
            const isColorMatch = String(po.color).toLowerCase().trim() === String(currentFabricColor).toLowerCase().trim();
            if (isKindMatch && isColorMatch) {
              itemsList.push({
                customer: dbOrder.customer || '—',
                fabricKind: fab.kind || '—',
                gsm: fab.gsm || '—',
                width: fab.width || fab.widthCm || '—',
                content: fab.content || '%100 Pamuk',
                fabricColor: currentFabricColor,
                // ✅ Elle girilen miktar — allocated_qty_kg (neededKg değil)
                allocatedQtyKg: item.allocated_qty_kg
              });
            }
          });
        }

        if (itemsList.length === 0) {
          itemsList.push({
            customer: dbOrder.customer || '—',
            fabricKind: po.fabric_type || '—',
            gsm: '—',
            width: '—',
            content: '—',
            fabricColor: po.color || '—',
            allocatedQtyKg: item.allocated_qty_kg
          });
        }
      });

      // ✅ PO'nun toplam elle girilen miktarını ordered_qty_kg'dan al
      // Pool items toplamı değil, PO'nun kendisindeki kayıtlı toplam
      const totalOrderedKg = Number(po.ordered_qty_kg || 0);
      const itemCount = itemsList.length;

      // Her kaleme oransal dağıt (eğer birden fazla artikel varsa)
      const distributedItems = itemsList.map((item, idx) => {
        const share = itemCount > 1
          ? (idx === itemCount - 1
            ? totalOrderedKg - itemsList.slice(0, -1).reduce((s, i) => s + Number(i.allocatedQtyKg || 0), 0)
            : Number(item.allocatedQtyKg || 0))
          : totalOrderedKg;
        return { ...item, allocatedQtyKg: share };
      });

      return { ...po, _poolItems: distributedItems };
    });

    setPrintMultiPos(posWithItems);
  };

  const handleCreatePo = async (e) => {
    e.preventDefault();
    if (selectedItems.length === 0) return;
    
    const selectedPoolItems = flattenedFabricPool.filter(i => selectedItems.includes(i.uniqueKey));
    const sample = selectedPoolItems[0];
    const uniqueFabricKinds = [...new Set(selectedPoolItems.map(i => i.fabricKind))].join(' + ');

    const poData = {
      supplierName: poForm.supplierName,
      fabricType: uniqueFabricKinds,
      color: sample.fabricColor,
      orderedQtyKg: poForm.customQtyKg || autoTotalCalculatedQty,
      unitPrice: poForm.unitPrice || null,
      priceCurrency: poForm.priceCurrency || 'EUR',
    };

    const itemsForPo = selectedPoolItems.map(item => ({
      orderId: item.orderId,
      fabKey: item.fabKey,
      allocatedQty: item.neededQty,
    }));

    try {
      await createFabricPurchaseOrder(poData, itemsForPo);
      alert("Kumaş siparişi başarıyla oluşturuldu!");
      setShowPoModal(false);
      setSelectedItems([]);
      setPoForm({ supplierName: '', customQtyKg: '', unitPrice: '', priceCurrency: 'EUR' });
      loadData();
    } catch (err) {
      alert("Hata: " + err.message);
    }
  };

  const handleReceiveDelivery = async (e) => {
    e.preventDefault();
    if (!selectedPo) return;
    try {
      await receiveFabricDelivery(selectedPo.id, receiveForm.receivedKg, receiveForm.receivedRolls, {
        batchNo: receiveForm.batchNo,
        deliveryDate: receiveForm.deliveryDate,
        receivedBy: receiveForm.receivedBy,
      });
      alert("Kumaş girişi yapıldı! İlgili artikeller otomatik olarak KESİM aşamasına aktarıldı.");
      setShowReceiveModal(false);
      setReceiveForm({ receivedKg: '', receivedRolls: '', batchNo: '', deliveryDate: new Date().toISOString().split('T')[0], receivedBy: '' });
      setSelectedPo(null);
      loadData();
    } catch (err) {
      alert("Hata: " + err.message);
    }
  };

  const handleOpenEditModal = (po) => {
    setSelectedPo(po);
    setEditForm({
      supplierName: po.supplier_name,
      orderedQtyKg: po.ordered_qty_kg,
      fabricType: po.fabric_type,
      color: po.color,
      receivedQtyKg: po.received_qty_kg ?? '',
      receivedRolls: po.received_rolls ?? '',
      batchNo: po.batch_no ?? ''
    });
    setShowEditModal(true);
  };

  const handleUpdatePo = async (e) => {
    e.preventDefault();
    if (!selectedPo) return;
    try {
      await updateFabricPurchaseOrder(selectedPo.id, editForm);
      alert("Kumaş siparişi başarıyla güncellendi!");
      setShowEditModal(false);
      setSelectedPo(null);
      loadData();
    } catch (err) {
      alert("Güncelleme hatası: " + err.message);
    }
  };

  const handleDeletePo = async (poId, poNo) => {
    if (window.confirm(`⚠️ ${poNo} numaralı kumaş siparişini tamamen silmek istediğinize emin misiniz?\n\nBu siparişe bağlı kumaş kalemleri serbest kalacak ve tekrar havuza dönecektir.`)) {
      try {
        await deleteFabricPurchaseOrder(poId);
        alert("Kumaş siparişi iptal edildi ve kalemler havuza geri gönderildi.");
        loadData();
      } catch (err) {
        alert("Silme hatası: " + err.message);
      }
    }
  };

  const preparedPrintItems = useMemo(() => {
    if (!printPo || !printPo.fabric_order_items) return [];
    
    const itemsList = [];
    printPo.fabric_order_items.forEach(item => {
      const rawOrder = item.orders;
      const dbOrder = Array.isArray(rawOrder) ? rawOrder[0] : (rawOrder || {});
      const dbFabrics = dbOrder.fabrics || {};
      
      if (dbFabrics && typeof dbFabrics === 'object' && Object.keys(dbFabrics).length > 0) {
        Object.entries(dbFabrics).forEach(([key, fab]) => {
          if (!fab || !fab.kind) return;
          const isKindMatch = String(printPo.fabric_type).toLowerCase().includes(String(fab.kind).toLowerCase());
          const currentFabricColor = fab.color || dbOrder.color || printPo.color || '—';
          const isColorMatch = String(printPo.color).toLowerCase().trim() === String(currentFabricColor).toLowerCase().trim();
          if (isKindMatch && isColorMatch) {
            itemsList.push({
              customer: dbOrder.customer || '—',
              fabricKind: fab.kind || '—',
              gsm: fab.gsm || '—',
              width: fab.width || fab.widthCm || '—',
              content: fab.content || '%100 Pamuk',
              fabricColor: currentFabricColor,
              allocatedQtyKg: item.allocated_qty_kg
            });
          }
        });
      }
    });

    if (itemsList.length === 0 && printPo.fabric_order_items.length > 0) {
      printPo.fabric_order_items.forEach(item => {
        const rawOrder = item.orders;
        const dbOrder = Array.isArray(rawOrder) ? rawOrder[0] : (rawOrder || {});
        itemsList.push({
          customer: dbOrder.customer || '—',
          fabricKind: printPo.fabric_type || '—',
          gsm: '—',
          width: '190',
          content: '%100 Pamuk',
          fabricColor: printPo.color || '—',
          allocatedQtyKg: item.allocated_qty_kg
        });
      });
    }
    return itemsList;
  }, [printPo]);

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-8 pb-32">
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pt-4">
        <div>
          <p className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.3em]">Örme, Dokuma ve Aksesuar Takip Merkezi</p>
          <h1 className="text-2xl md:text-3xl font-black text-neutral-900 tracking-tighter leading-none mt-1">Kumaş ve Garni Yönetimi</h1>
        </div>

        <div className="flex bg-neutral-50 p-1 rounded-xl border border-neutral-200">
          <button onClick={() => setActiveTab('pool')}
            className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${activeTab === 'pool' ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-400 hover:text-neutral-700'}`}>
            Kumaş Bekleyenler ({flattenedFabricPool.length})
          </button>
          <button onClick={() => setActiveTab('pos')}
            className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${activeTab === 'pos' ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-400 hover:text-neutral-700'}`}>
            Geçilen Siparişler ({fabricOrders.length})
          </button>
          <button onClick={() => setActiveTab('summary')}
            className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${activeTab === 'summary' ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-400 hover:text-neutral-700'}`}>
            Genel Kumaş Tablosu
          </button>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-32 text-neutral-300 font-black animate-pulse uppercase tracking-[0.3em]">Kumaş Deposu Yükleniyor...</div>
      ) : activeTab === 'pool' ? (
        <div className="space-y-4">
          <div className="flex justify-between items-center border border-neutral-100 p-4 rounded-xl">
            <div className="flex items-center gap-2 text-neutral-500">
              <AlertCircle size={16} className="text-neutral-400"/>
              <p className="text-[11px] font-bold">Aynı kumaş türü ve renkteki satırları seçerek kumaşçıya tek bir toplu sipariş (PO) geçebilirsiniz.</p>
            </div>
            {selectedItems.length > 0 && (
              <button onClick={() => setShowPoModal(true)}
                className="text-white px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-opacity" style={{ background: NAVY }}>
                {selectedItems.length} Satır İçin Toplu Kumaş Siparişi Geç
              </button>
            )}
          </div>

          {/* KUMAŞ TÜRÜ FİLTRESİ */}
          {(allKinds.length > 0 || allColors.length > 0) && (
            <div className="border border-neutral-100 rounded-xl p-4 space-y-3">
              {allKinds.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest shrink-0">Kumaş Türü:</span>
                  <button onClick={() => setFilterKind('')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${!filterKind ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400'}`}
                    style={!filterKind ? { background: NAVY } : {}}>
                    Tümü
                  </button>
                  {allKinds.map(kind => (
                    <button key={kind} onClick={() => setFilterKind(filterKind === kind ? '' : kind)}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${filterKind === kind ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:border-neutral-400'}`}
                      style={filterKind === kind ? { background: NAVY } : {}}>
                      {kind}
                    </button>
                  ))}
                </div>
              )}
              {allColors.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest shrink-0">Renk:</span>
                  <button onClick={() => setFilterColor('')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${!filterColor ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400'}`}
                    style={!filterColor ? { background: NAVY } : {}}>
                    Tümü
                  </button>
                  {allColors.map(color => (
                    <button key={color} onClick={() => setFilterColor(filterColor === color ? '' : color)}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${filterColor === color ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:border-neutral-400'}`}
                      style={filterColor === color ? { background: NAVY } : {}}>
                      {color}
                    </button>
                  ))}
                </div>
              )}
              {(filterKind || filterColor) && (
                <div className="text-[9px] font-black text-neutral-400 uppercase">
                  {filteredPool.length} / {flattenedFabricPool.length} satır gösteriliyor
                  {selectedItems.length > 0 && <span className="ml-2" style={{ color: NAVY }}>· {selectedItems.length} satır seçili (filtre dışındakiler dahil)</span>}
                </div>
              )}
            </div>
          )}

          <div className="border border-neutral-100 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-neutral-50 text-[9px] font-black text-neutral-400 uppercase tracking-widest border-b border-neutral-100">
                  <tr>
                    <th className="py-4 px-6 w-12 text-center">Seç</th>
                    <th className="py-4 px-4">Sipariş No / Müşteri</th>
                    <th className="py-4 px-4">Artikel / Model</th>
                    <th className="py-4 px-4">Kumaş Kırılımı (Tür)</th>
                    <th className="py-4 px-4 text-left">Kumaş Rengi</th>
                    <th className="py-4 px-4 text-center">İş Adeti</th>
                    <th className="py-4 px-6 text-right">Hesaplanan İhtiyaç</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-50 font-bold text-neutral-700">
                  {flattenedFabricPool.length === 0 ? (
                    <tr><td colSpan="7" className="text-center py-20 text-neutral-300 uppercase tracking-widest font-black">Kumaş bekleyen yeni artikel bulunamadı.</td></tr>
                  ) : (
                    filteredPool.map(item => {
                      const isChecked = selectedItems.includes(item.uniqueKey);
                      return (
                        <tr key={item.uniqueKey} className={`hover:bg-neutral-50/60 transition-colors ${isChecked ? 'bg-neutral-50' : ''}`}>
                          <td className="py-4 text-center">
                            <button onClick={() => toggleSelect(item.uniqueKey)} className="text-neutral-400 transition-colors" style={isChecked ? { color: NAVY } : {}}>
                              {isChecked ? <CheckSquare size={20}/> : <Square size={20} />}
                            </button>
                          </td>
                          <td className="py-4 px-4">
                            <div className="font-black text-neutral-900 uppercase">{item.orderNo}</div>
                            <div className="text-[9px] text-neutral-400 uppercase mt-0.5">{item.customer}</div>
                          </td>
                          <td className="py-4 px-4">
                            <div className="font-bold uppercase text-neutral-800">{item.article}</div>
                            <div className="text-[10px] text-neutral-400 uppercase font-medium">{item.model}</div>
                          </td>
                          <td className="py-4 px-4 font-black uppercase text-[11px]" style={{ color: NAVY }}>{item.fabricKind}</td>
                          <td className="py-4 px-4 text-left">
                            <span className="px-2.5 py-1 bg-neutral-50 border border-neutral-100 rounded-lg text-[10px] uppercase font-black text-neutral-600 inline-block">{item.fabricColor}</span>
                          </td>
                          <td className="py-4 px-4 text-center text-neutral-500">{item.plannedPcs} Pcs</td>
                          <td className="py-4 px-6 text-right font-black text-sm" style={{ color: NAVY }}>
                            {item.neededQty} <span className="text-[10px] font-bold text-neutral-400">{item.unit}</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'pos' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {selectedPoIds.length > 0 && (
                <>
                  <span className="text-[10px] font-black text-neutral-500 uppercase">{selectedPoIds.length} PO seçildi</span>
                  <button
                    onClick={handlePrintSelected}
                    className="flex items-center gap-2 px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white hover:opacity-90 transition-all"
                    style={{ background: NAVY }}
                  >
                    Toplu PDF İndir
                  </button>
                  <button
                    onClick={() => setSelectedPoIds([])}
                    className="px-4 py-3 rounded-xl text-[10px] font-black uppercase text-neutral-500 border border-neutral-200 hover:bg-neutral-50 transition-all"
                  >
                    Temizle
                  </button>
                </>
              )}
            </div>
            <button
              onClick={() => setShowArchivedPos(!showArchivedPos)}
              className={`flex items-center gap-2 px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all shrink-0 ${
                showArchivedPos ? 'text-white border-transparent' : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-400'
              }`}
              style={showArchivedPos ? { background: NAVY } : {}}
            >
              {showArchivedPos ? '✓ Arşiv Dahil' : 'Sadece Aktif'}
            </button>
          </div>

          {/* MÜŞTERİ SÜZME BUTONLARI */}
          {allPoCustomers.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest shrink-0">Müşteri:</span>
              <button
                onClick={() => setPoCustomerFilter('')}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${
                  !poCustomerFilter ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400'
                }`}
                style={!poCustomerFilter ? { background: NAVY } : {}}
              >
                Tümü
              </button>
              {allPoCustomers.map(cust => (
                <button
                  key={cust}
                  onClick={() => setPoCustomerFilter(poCustomerFilter === cust ? '' : cust)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${
                    poCustomerFilter === cust ? 'text-white border-transparent' : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:border-neutral-400'
                  }`}
                  style={poCustomerFilter === cust ? { background: NAVY } : {}}
                >
                  {cust}
                </button>
              ))}
              {poCustomerFilter && (
                <span className="text-[9px] font-black text-neutral-400 uppercase ml-1">
                  {filteredFabricOrders.length} / {(showArchivedPos ? fabricOrders : fabricOrders.filter(po => {
                    const items = po.fabric_order_items || [];
                    if (items.length === 0) return true;
                    return items.some(item => {
                      const ord = Array.isArray(item.orders) ? item.orders[0] : item.orders;
                      return ord && !ord.is_archived && ord.status !== 'archived';
                    });
                  })).length} PO gösteriliyor
                </span>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4">
          {filteredFabricOrders.length === 0 ? (
            <div className="border p-20 text-center rounded-2xl text-neutral-300 font-black uppercase tracking-widest">Henüz geçilmiş bir kumaş satın alma siparişi yok.</div>
          ) : (
            filteredFabricOrders.map(po => (
              <div key={po.id} className={`border p-6 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 transition-all ${selectedPoIds.includes(po.id) ? 'border-neutral-400 bg-neutral-50/50' : 'border-neutral-100'}`}>
                <div className="space-y-3 flex-1">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedPoIds.includes(po.id)}
                      onChange={() => togglePoSelect(po.id)}
                      className="w-4 h-4 rounded cursor-pointer accent-neutral-800"
                    />
                    <span className="text-white text-[11px] font-black px-3 py-1 rounded-lg tracking-wider" style={{ background: NAVY }}>{po.fabric_po_no}</span>
                    <span className="text-base font-black text-neutral-900 uppercase tracking-tight">{po.supplier_name}</span>
                    {po.received_rolls > 0 && (
                      <span className="bg-neutral-50 text-neutral-600 text-[9px] font-black px-2.5 py-1 rounded-lg uppercase tracking-tight border border-neutral-100">📦 {po.received_rolls} Top Kumaş</span>
                    )}
                  </div>
                  
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4 bg-neutral-50 p-4 rounded-xl border border-neutral-100">
                    <div><span className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest">KUMAŞ / GARNİ</span><span className="text-xs font-black uppercase" style={{ color: NAVY }}>{po.fabric_type}</span></div>
                    <div><span className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest">RENK</span><span className="text-xs font-black text-neutral-700 uppercase">{po.color}</span></div>
                    <div><span className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest">SİPARİŞ EDİLEN</span><span className="text-xs font-black text-neutral-900">{po.ordered_qty_kg} {getPoUnit(po)}</span></div>
                    <div><span className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest">FİİLEN GELEN</span><span className="text-xs font-black text-neutral-700">{po.received_qty_kg || 0} / {po.ordered_qty_kg} {getPoUnit(po)}</span></div>
                    <div><span className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest">BİRİM FİYAT</span><span className="text-xs font-black text-neutral-900">{po.unit_price ? `${Number(po.unit_price).toFixed(2)} ${po.price_currency || 'EUR'}/${getPoUnit(po)}` : '—'}</span></div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <span className="text-[8px] font-black text-neutral-400 uppercase flex items-center gap-1"><Package size={10}/> Bağlı Artikeller:</span>
                    {po.fabric_order_items?.map(item => {
                      const rOrd = item.orders;
                      const singleOrd = Array.isArray(rOrd) ? rOrd[0] : (rOrd || {});
                      return (
                        <span key={item.id} className="bg-white border border-neutral-200 px-2 py-1 rounded-lg text-[9px] font-black text-neutral-700 uppercase">
                          {singleOrd?.order_no || '—'} <span className="font-bold" style={{ color: NAVY }}>({singleOrd?.article || 'Tanımsız'})</span>
                          {item.fab_key && item.fab_key !== 'main' && <span className="text-neutral-400"> · {item.fab_key}</span>}
                          {' '}- {item.allocated_qty_kg} Kg
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-row md:flex-col gap-2 w-full md:w-auto shrink-0">
                  {po.status !== 'completed' && (
                    <button onClick={() => { setSelectedPo(po); setShowReceiveModal(true); }}
                      className="flex-1 bg-neutral-900 hover:bg-neutral-700 text-white px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all">
                      <Truck size={14}/> İrsaliye Girişi
                    </button>
                  )}

                  <button onClick={() => handleOpenEditModal(po)}
                    className="flex-1 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border border-neutral-200 transition-all">
                    Düzenle
                  </button>
                  <button onClick={() => handleDeletePo(po.id, po.fabric_po_no)}
                    className="flex-1 bg-red-50 hover:bg-red-600 text-red-600 hover:text-white px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border border-red-200 transition-all">
                    İptal / Sil
                  </button>
                </div>
              </div>
            ))
          )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Arama + Arşiv Toggle */}
          <div className="flex flex-col md:flex-row gap-3">
            <div className="border border-neutral-100 rounded-xl p-3 relative flex-1">
              <Package size={15} className="absolute left-6 top-1/2 -translate-y-1/2 text-neutral-400"/>
              <input
                type="text"
                value={summarySearch}
                onChange={e => setSummarySearch(e.target.value)}
                placeholder="Artikel, müşteri, renk veya kumaş ara..."
                className="w-full pl-9 pr-4 py-2 bg-neutral-50 rounded-lg outline-none text-[11px] font-bold"
              />
            </div>
            <button
              onClick={() => setShowArchivedFabric(!showArchivedFabric)}
              className={`flex items-center gap-2 px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all shrink-0 ${
                showArchivedFabric ? 'text-white border-transparent' : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-400'
              }`}
              style={showArchivedFabric ? { background: NAVY } : {}}
            >
              {showArchivedFabric ? '✓ Arşiv Dahil' : 'Sadece Aktif'}
            </button>
          </div>

          <div className="border border-neutral-100 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-neutral-50 text-[9px] font-black text-neutral-400 uppercase tracking-widest border-b border-neutral-100">
                  <tr>
                    <th className="py-4 px-4">Müşteri / Artikel</th>
                    <th className="py-4 px-4">Renk</th>
                    <th className="py-4 px-4">Kumaş / Garni</th>
                    <th className="py-4 px-4">Tedarikçi</th>
                    <th className="py-4 px-4 text-right">Geçilen (KG)</th>
                    <th className="py-4 px-4 text-right text-neutral-700">Gelen (KG)</th>
                    <th className="py-4 px-4 text-right text-neutral-700">Kalan (KG)</th>
                    <th className="py-4 px-6 text-center">Durum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-50 font-bold text-neutral-700">
                  {filteredSummaryRows.length === 0 ? (
                    <tr><td colSpan="8" className="text-center py-20 text-neutral-300 uppercase tracking-widest font-black">
                      {summarySearch ? 'Eşleşen kayıt bulunamadı.' : 'Henüz kumaş siparişi geçilmemiş.'}
                    </td></tr>
                  ) : (
                    filteredSummaryRows.map(row => (
                      <tr key={row.id} className={`hover:bg-neutral-50/60 transition-colors ${row.isFirstInGroup ? 'border-t-2 border-t-neutral-200' : ''}`}>
                        <td className="py-3 px-4">
                          {row.isFirstInGroup ? (
                            <>
                              <div className="font-black uppercase text-neutral-900">{row.article}</div>
                              <div className="text-[9px] text-neutral-400 uppercase mt-0.5">{row.customer} · {row.orderNo}</div>
                            </>
                          ) : (
                            <div className="text-[9px] text-neutral-300 uppercase pl-3">└ devamı</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-1 bg-neutral-50 border border-neutral-100 rounded-lg text-[10px] uppercase font-black text-neutral-600">{row.color}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-black uppercase text-[11px]" style={{ color: NAVY }}>{row.fabricKind}</span>
                          {!row.isMain && (
                            <span className="ml-1.5 text-[8px] font-black text-neutral-400 bg-neutral-50 px-1.5 py-0.5 rounded uppercase border border-neutral-100">{row.fabKey}</span>
                          )}
                          {row.isMain && (
                            <span className="ml-1.5 text-[8px] font-black text-neutral-500 bg-neutral-50 px-1.5 py-0.5 rounded uppercase border border-neutral-200">ana</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-neutral-500 uppercase text-[10px]">{row.supplier}</td>
                        <td className="py-3 px-4 text-right">{row.orderedKg.toFixed(1)}</td>
                        <td className="py-3 px-4 text-right text-neutral-700 font-black">{row.receivedKg.toFixed(1)}</td>
                        <td className={`py-3 px-4 text-right font-black ${row.remainingKg > 0.1 ? 'text-neutral-700' : 'text-neutral-300'}`}>
                          {row.remainingKg.toFixed(1)}
                        </td>
                        <td className="py-3 px-6 text-center">
                          <span className={`px-2 py-1 rounded-lg text-[9px] font-black uppercase ${
                            row.status === 'completed' ? 'bg-neutral-100 text-neutral-800' : 'bg-neutral-100 text-neutral-800'
                          }`}>
                            {row.status === 'completed' ? 'Tamamlandı' : 'Bekliyor'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {filteredSummaryRows.length > 0 && (
                  <tfoot className="text-white font-black text-[11px] uppercase" style={{ background: NAVY }}>
                    <tr>
                      <td colSpan="4" className="py-5 px-4 tracking-widest text-white/70">Genel Toplam</td>
                      <td className="py-5 px-4 text-right">{summaryTotals.ordered.toFixed(1)} KG</td>
                      <td className="py-5 px-4 text-right text-neutral-300">{summaryTotals.received.toFixed(1)} KG</td>
                      <td className="py-5 px-4 text-right text-neutral-300">{summaryTotals.remaining.toFixed(1)} KG</td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: SİPARİŞ OLUŞTURMA */}
      {showPoModal && (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-neutral-900/60 backdrop-blur-sm p-4 text-neutral-900">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-6 text-white flex items-center gap-2" style={{ background: NAVY }}>
              <FilePlus size={16}/> <h2 className="text-sm font-black uppercase tracking-tight">Satın Alma Siparişi (PO) Hazırla</h2>
            </div>
            <div className="p-6 space-y-6">
              <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-100 text-xs space-y-2 font-bold text-neutral-600">
                <p>Kumaş Türü: <span className="font-black uppercase" style={{ color: NAVY }}>{[...new Set(flattenedFabricPool.filter(i => selectedItems.includes(i.uniqueKey)).map(i => i.fabricKind))].join(' + ')}</span></p>
                <p>Kumaş Rengi: <span className="text-neutral-900 font-black uppercase">{flattenedFabricPool.find(i => selectedItems.includes(i.uniqueKey))?.fabricColor}</span></p>
                <p>Otomatik Hesaplanan Toplam: <span className="text-neutral-700 font-black">{autoTotalCalculatedQty} {selectedUnit}</span></p>
              </div>
              <form onSubmit={handleCreatePo} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Kumaşçı / Tedarikçi Adı</label>
                  <input required type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none uppercase" placeholder="Örn: MONNALISA" value={poForm.supplierName} onChange={e => setPoForm({...poForm, supplierName: e.target.value})} />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Sipariş Miktarı (Opsiyonel)</label>
                  <input type="number" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black outline-none" style={{ color: NAVY }} placeholder={`Boş bırakılırsa ${autoTotalCalculatedQty} ${selectedUnit} yazılır`} value={poForm.customQtyKg} onChange={e => setPoForm({...poForm, customQtyKg: e.target.value})} />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Birim Fiyat (Opsiyonel)</label>
                  <div className="flex gap-2">
                    <input type="number" step="0.01" className="flex-1 h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black outline-none" style={{ color: NAVY }} placeholder="0.00" value={poForm.unitPrice} onChange={e => setPoForm({...poForm, unitPrice: e.target.value})} />
                    <select className="h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black outline-none" style={{ color: NAVY }} value={poForm.priceCurrency} onChange={e => setPoForm({...poForm, priceCurrency: e.target.value})}>
                      <option value="EUR">EUR</option>
                      <option value="USD">USD</option>
                      <option value="TL">TL</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setShowPoModal(false)} className="flex-1 h-12 bg-neutral-100 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-neutral-200 transition-colors">İptal</button>
                  <button type="submit" className="flex-1 h-12 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all hover:opacity-90" style={{ background: NAVY }}>Siparişi Onayla</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: İRSALİYE GİRİŞİ */}
      {showReceiveModal && (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-neutral-900/60 backdrop-blur-sm p-4 text-neutral-900">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-6 text-white flex items-center gap-2" style={{ background: NAVY }}>
              <Truck size={16}/> <h2 className="text-sm font-black uppercase tracking-tight">Fabrikaya Kumaş Girişi</h2>
            </div>
            <div className="p-6 space-y-6">
              <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-100 text-xs space-y-2 font-bold text-neutral-600">
                <p>PO No: <span className="text-neutral-900 font-black">{selectedPo?.fabric_po_no}</span></p>
                <p>Tedarikçi: <span className="text-neutral-900 font-black uppercase">{selectedPo?.supplier_name}</span></p>
                <p>Kumaş / Renk: <span className="font-black uppercase" style={{ color: NAVY }}>{selectedPo?.fabric_type} / {selectedPo?.color}</span></p>
                <p>Beklenen Miktar: <span className="text-neutral-700 font-black">{selectedPo?.ordered_qty_kg} {getPoUnit(selectedPo)}</span></p>
              </div>
              <form onSubmit={handleReceiveDelivery} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Gelen Net İrsaliye Miktarı ({getPoUnit(selectedPo)})</label>
                  <input required type="number" step="0.01" className="w-full h-11 px-4 bg-neutral-50 border border-neutral-200 rounded-lg text-sm font-black text-center text-neutral-700 outline-none" placeholder="0.00" value={receiveForm.receivedKg} onChange={e => setReceiveForm({...receiveForm, receivedKg: e.target.value})} />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Gelen Top / Rulo Sayısı</label>
                  <input required type="number" className="w-full h-11 px-4 bg-neutral-50 border border-neutral-200 rounded-lg text-sm font-black text-center outline-none" style={{ color: NAVY }} placeholder="Örn: 15" value={receiveForm.receivedRolls} onChange={e => setReceiveForm({...receiveForm, receivedRolls: e.target.value})} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Parti No</label>
                    <input type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none uppercase" placeholder="Örn: P-4521" value={receiveForm.batchNo} onChange={e => setReceiveForm({...receiveForm, batchNo: e.target.value})} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Geliş Tarihi</label>
                    <input type="date" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none" value={receiveForm.deliveryDate} onChange={e => setReceiveForm({...receiveForm, deliveryDate: e.target.value})} />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Teslim Alan Kişi</label>
                  <input type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none" placeholder="Ad Soyad" value={receiveForm.receivedBy} onChange={e => setReceiveForm({...receiveForm, receivedBy: e.target.value})} />
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => { setShowReceiveModal(false); setSelectedPo(null); }} className="flex-1 h-11 bg-neutral-100 rounded-xl font-black text-xs uppercase hover:bg-neutral-200 transition-colors">Vazgeç</button>
                  <button type="submit" className="flex-1 h-11 bg-neutral-900 text-white rounded-xl font-black text-xs uppercase hover:bg-neutral-700 transition-all">Depoya Kabul Et</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: SİPARİŞ DÜZENLEME */}
      {showEditModal && (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-neutral-900/60 backdrop-blur-sm p-4 text-neutral-900">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-6 text-white flex items-center gap-2" style={{ background: NAVY }}>
              <Edit size={16}/> <h2 className="text-sm font-black uppercase tracking-tight">Kumaş Siparişini Düzenle ({selectedPo?.fabric_po_no})</h2>
            </div>
            <div className="p-6">
              <form onSubmit={handleUpdatePo} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Kumaşçı / Tedarikçi</label>
                  <input required type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none" value={editForm.supplierName} onChange={e => setEditForm({...editForm, supplierName: e.target.value})} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Kumaş Türü</label>
                    <input required type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none" value={editForm.fabricType} onChange={e => setEditForm({...editForm, fabricType: e.target.value})} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Kumaş Rengi</label>
                    <input required type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none" value={editForm.color} onChange={e => setEditForm({...editForm, color: e.target.value})} />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Sipariş Miktarı ({getPoUnit(selectedPo)})</label>
                  <input required type="number" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black outline-none" style={{ color: NAVY }} value={editForm.orderedQtyKg} onChange={e => setEditForm({...editForm, orderedQtyKg: e.target.value})} />
                </div>
                <div className="border-t border-neutral-100 pt-4 mt-2">
                  <p className="text-[9px] font-black uppercase text-neutral-700 ml-1 tracking-widest mb-3">İrsaliye Düzeltme (Fiilen Gelen)</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Gelen Miktar ({getPoUnit(selectedPo)})</label>
                      <input type="number" step="0.01" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black text-neutral-700 outline-none" value={editForm.receivedQtyKg} onChange={e => setEditForm({...editForm, receivedQtyKg: e.target.value})} />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Gelen Top / Rulo</label>
                      <input type="number" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-black outline-none" style={{ color: NAVY }} value={editForm.receivedRolls} onChange={e => setEditForm({...editForm, receivedRolls: e.target.value})} />
                    </div>
                  </div>
                  <div className="space-y-1 mt-3">
                    <label className="text-[9px] font-black uppercase text-neutral-400 ml-1 tracking-widest">Parti No</label>
                    <input type="text" className="w-full h-11 px-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs font-bold outline-none uppercase" placeholder="Örn: P-4521" value={editForm.batchNo} onChange={e => setEditForm({...editForm, batchNo: e.target.value})} />
                  </div>
                  <p className="text-[9px] text-neutral-400 mt-2 ml-1">Bu alanlar toplam gelen miktarı doğrudan değiştirir. Yanlış girilen irsaliyeyi düzeltmek için kullanın.</p>
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => { setShowEditModal(false); setSelectedPo(null); }} className="flex-1 h-12 bg-neutral-100 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-neutral-200 transition-colors">Vazgeç</button>
                  <button type="submit" className="flex-1 h-12 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all hover:opacity-90" style={{ background: NAVY }}>Değişiklikleri Kaydet</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {printMultiPos && (
        <FabricPoPrint pos={printMultiPos} onClose={() => { setPrintMultiPos(null); setSelectedPoIds([]); }} />
      )}
    </div>
  );
}