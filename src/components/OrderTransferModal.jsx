import React, { useEffect, useMemo, useState } from 'react';
import { X, Plus, Trash2, Loader2, CheckCircle2 } from 'lucide-react';
import { supabase, saveOrder } from '../api/orderService';
import { SIZE_GROUPS } from '../constants/sizes';

const NAVY = '#14213d';
const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';
const chipCls = 'px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]';

const arr = (v) => (Array.isArray(v) ? v : []);
const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const sizeLabel = (s) => (['B', 'K', 'C', 'J', 'S', 'Y', 'U', 'N'].includes(s.charAt(0)) && s.length > 1 ? s.substring(1) : s);
const nextNo = async (customer) => {
  const year = new Date().getFullYear();
  let prefix = String(customer || 'SIP').trim().substring(0, 3).toLocaleUpperCase('tr-TR').replace(/\s/g, 'X');
  if (prefix.length < 3) prefix = prefix.padEnd(3, '0');
  const { data } = await supabase.from('orders').select('order_no').ilike('order_no', `${prefix}-${year}-%`).order('order_no', { ascending: false }).limit(1);
  let seq = 1;
  if (data && data.length) { const n = parseInt(String(data[0].order_no).split('-').pop()); if (!isNaN(n)) seq = n + 1; }
  return `${prefix}-${year}-${String(seq).padStart(3, '0')}`;
};
const uid = () => Math.random().toString(36).slice(2, 10);

// Aksesuar olarak Aksesuar sayfasına açılacak malzeme türleri
export const ACC_TYPES = ['Düğme', 'Fermuar', 'Lastik', 'Etiket', 'Karton Etiket', 'Poşet', 'Koli', 'Diğer'];
export const FABRIC_TYPES = ['Kumaş', 'Garni'];
const ACC_CATEGORIES = ['Düğme', 'Fermuar', 'Lastik', 'Ekstrafor', 'Etiket', 'Karton Etiket', 'Poşet', 'Koli', 'İplik', 'Diğer'];

const sizesOf = (m, charts) => {
  const ch = charts.find(c => String(c.id) === String(m.size_chart_id));
  const s = arr(ch?.selected_sizes);
  return s.length ? s : SIZE_GROUPS.STANDART;
};

const buildFabrics = (m, color) => {
  const mats = arr(m.materials);
  const mk = (x, isMain) => {
    const type = x.ftype || 'Örme';
    const num = (v) => String(v ?? '').trim().replace(',', '.');
    return {
      kind: x.title || '', color: color || '', content: x.fcontent || '', gsm: num(x.fgsm),
      ...(isMain ? { width: num(x.fwidth) } : {}),
      type, unit: type === 'Dokuma' ? 'Mt' : 'Kg', perPieceKg: num(x.fper),
    };
  };
  const out = {};
  const main = mats.find(x => x.type === 'Kumaş');
  if (main) out.main = mk(main, true);
  mats.filter(x => x.type === 'Garni').slice(0, 4).forEach((x, i) => { out[`g${i + 1}`] = mk(x, false); });
  return out;
};

export default function OrderTransferModal({ models, charts, makeDraft, onClose, onDone }) {
  const [groups, setGroups] = useState(() => Object.fromEntries(models.map(m => [m.id, [{ key: uid(), article: m.model_name || '', color: '', due: '', extra: 5, qty: {}, group: '' }]])));
  const [groupPick, setGroupPick] = useState({}); // müşteri -> '' (yeni) veya mevcut sipariş no
  const [existing, setExisting] = useState({}); // müşteri -> [order_no]
  const [preview, setPreview] = useState({}); // müşteri -> otomatik numara
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [log, setLog] = useState([]);

  const customers = useMemo(() => [...new Set(models.map(m => lc(m.customer)))], [models]);
  const custName = (k) => models.find(m => lc(m.customer) === k)?.customer || k;
  useEffect(() => {
    customers.forEach(async (k) => {
      const name = custName(k);
      if (!name) return;
      let { data, error: qe } = await supabase.from('orders').select('order_no').ilike('customer', name).order('created_at', { ascending: false });
      let nos;
      if (qe) {
        ({ data } = await supabase.from('orders').select('order_no').ilike('customer', name));
        nos = [...new Set((data || []).map(r => r.order_no).filter(Boolean))].sort().reverse();
      } else nos = [...new Set((data || []).map(r => r.order_no).filter(Boolean))];
      setExisting(e => ({ ...e, [k]: nos }));
      // varsayılan: müşterinin son grubu
      setGroupPick(g => (k in g ? g : { ...g, [k]: nos[0] || '' }));
      const nx = await nextNo(name);
      setPreview(p => ({ ...p, [k]: nx }));
    });
    // eslint-disable-next-line
  }, []);

  const setLine = (mid, key, patch) => setGroups(g => ({ ...g, [mid]: g[mid].map(l => (l.key === key ? { ...l, ...patch } : l)) }));
  const setQty = (mid, key, size, v) => setGroups(g => ({ ...g, [mid]: g[mid].map(l => (l.key === key ? { ...l, qty: { ...l.qty, [size]: v } } : l)) }));
  const addLine = (m) => setGroups(g => {
    const last = g[m.id][g[m.id].length - 1];
    return { ...g, [m.id]: [...g[m.id], { key: uid(), article: last?.article || m.model_name || '', color: '', due: last?.due || '', extra: last?.extra ?? 5, qty: {}, group: last?.group || '' }] };
  });
  const removeLine = (mid, key) => setGroups(g => ({ ...g, [mid]: g[mid].filter(l => l.key !== key) }));
  const lineTotal = (l) => Object.values(l.qty).reduce((a, v) => a + Number(v || 0), 0);
  const grand = useMemo(() => models.reduce((a, m) => a + groups[m.id].reduce((b, l) => b + lineTotal(l), 0), 0), [models, groups]);

  const validate = () => {
    for (const m of models) {
      if (!String(m.customer || '').trim()) return `"${m.model_name}" için müşteri girilmemiş. Önce modeli düzenleyip müşteri seçin.`;
      const lines = groups[m.id].filter(l => lineTotal(l) > 0);
      if (!lines.length) return `"${m.model_name}" için hiç adet girilmedi. İstemiyorsanız modelin işaretini kaldırın.`;
      for (const l of lines) {
        if (!l.color.trim()) return `"${m.model_name}" için renk yazılmamış.`;
        if (!l.article.trim()) return `"${m.model_name}" için artikel yazılmamış.`;
      }
    }
    return '';
  };

  const run = async () => {
    const v = validate();
    if (v) { setError(v); return; }
    setBusy(true); setError(''); setLog([]);
    const noByCustomer = {};
    const lines = [];
    try {
      for (const m of models) {
        const ckey = lc(m.customer);
        const created = [];
        for (const l of groups[m.id].filter(x => lineTotal(x) > 0)) {
          const qtyBySize = Object.fromEntries(Object.entries(l.qty).filter(([, q]) => Number(q) > 0).map(([k, q]) => [k, Number(q)]));
          const forced = noByCustomer[ckey] || groupPick[ckey] || null;
          const saved = await saveOrder({
            customer: m.customer, article: l.article, model: m.model_name, color: l.color, due: l.due || null,
            extraPercent: Number(l.extra || 5), qtyBySize, fabrics: buildFabrics(m, l.color), postProcesses: '', modelImage: m.model_image || null,
          }, null, forced);
          noByCustomer[ckey] = saved.order_no;
          created.push({ order: saved, line: l });
        }

        // Üretim dosyaları: ilk sipariş mevcut taslağa bağlanır, diğerleri taslağın kopyası olur
        let draftId = m.production_file_id || null;
        let base = null;
        if (draftId) {
          const { data } = await supabase.from('production_files').select('*').eq('id', draftId).maybeSingle();
          base = data || null;
          if (!base) draftId = null;
        }
        for (let i = 0; i < created.length; i++) {
          const { order, line } = created[i];
          const patch = { order_id: String(order.id), customer: m.customer, article: line.article, color: line.color, model: m.model_name, updated_at: new Date().toISOString() };
          if (i === 0 && draftId) {
            await supabase.from('production_files').update(patch).eq('id', draftId);
          } else {
            const src = base ? (({ id, created_at, updated_at, ...rest }) => rest)(base) : makeDraft(m);
            const { data, error: e } = await supabase.from('production_files').insert([{ ...src, ...patch }]).select('id').single();
            if (e) throw e;
            if (!draftId) draftId = String(data.id);
          }
        }

        // Aksesuarlar: model başına tek kalem, tüm renk siparişlerine bağlı
        const accs = arr(m.materials).filter(x => ACC_TYPES.includes(x.type) && (x.title || x.detail));
        const orderIds = created.map(c => String(c.order.id));
        for (const x of accs) {
          const isBox = x.type === 'Koli' && parseFloat(String(x.acc_per_box).replace(',', '.')) > 0;
          const category = ACC_CATEGORIES.includes(x.type) ? x.type : 'Diğer';
          const nameParts = [x.type === 'Diğer' ? x.typeLabel : '', x.title, x.detail].filter(Boolean);
          const { error: e } = await supabase.from('accessories').insert([{
            category, name: nameParts.join(' - ') || null, unit: x.acc_unit || 'adet',
            order_id: orderIds[0], order_ids: orderIds,
            calc_mode: isBox ? 'per_box' : 'per_piece',
            per_piece: isBox ? null : (parseFloat(String(x.acc_per_piece).replace(',', '.')) > 0 ? parseFloat(String(x.acc_per_piece).replace(',', '.')) : 1),
            per_box: isBox ? parseFloat(String(x.acc_per_box).replace(',', '.')) : null,
            waste_pct: 0, manual_qty: null, supplier: x.supplier || null,
            ordered_qty: 0, received_qty: 0, eta: null, status: 'ihtiyac', notes: `${m.model_name} koleksiyon modelinden aktarıldı`,
            image: imgFirst(x) || null,
            updated_at: new Date().toISOString(),
          }]);
          if (e) throw e;
        }

        await supabase.from('collection_models').update({
          production_file_id: draftId ? String(draftId) : null, stage: 'uretim', order_no: noByCustomer[ckey], updated_at: new Date().toISOString(),
        }).eq('id', m.id);

        lines.push(`${m.model_name}: ${created.length} sipariş, ${accs.length} aksesuar kalemi`);
      }
      setLog(lines);
      onDone(`Aktarım tamamlandı. ${Object.values(noByCustomer).filter((v, i, a) => a.indexOf(v) === i).join(', ')} numaralı sipariş grubuna ${models.length} model eklendi.`);
    } catch (e) {
      setError('Aktarım sırasında hata: ' + (e?.message || e) + (lines.length ? ' (Önceki modeller oluşturuldu: ' + lines.join('; ') + ')' : ''));
    }
    setBusy(false);
  };

  const done = log.length > 0;

  return (
    <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 pb-8 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-4xl my-6 border border-[#e6eaf2]">
        <div className="flex items-center justify-between p-5 border-b border-[#e6eaf2]">
          <div>
            <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Koleksiyon → Üretim</p>
            <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg">Siparişe Aktar ({models.length} model)</h2>
          </div>
          <button onClick={onClose} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-6">
          {error && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}
          {done && (
            <div className="text-[11px] font-bold text-[#1f2937] bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[#34a853] font-black uppercase tracking-widest"><CheckCircle2 size={14} /> Tamamlandı</div>
              {log.map(l => <div key={l}>{l}</div>)}
              <div className="text-[#8a93a6]">Sipariş Listesi, Üretim Dosyası ve Aksesuar sayfalarında görünür. Kumaş siparişi için Kumaş sayfasına geçebilirsiniz.</div>
            </div>
          )}

          {!done && (
            <p className="text-[10px] font-bold text-[#8a93a6] bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg p-2.5">
              Her renk ayrı satırdır. Model, resim, kumaş (birim gider), üretim dosyası ve aksesuarlar koleksiyon modelinden otomatik gelir; burada sadece artikel, renk, termin ve beden bazlı adetleri girersiniz.
            </p>
          )}

          {!done && customers.map(k => (
            <div key={k} className="border border-[#e6eaf2] rounded-xl p-3 space-y-2">
              <span className={labelCls}>{custName(k)} — sipariş grubu</span>
              <div className="flex gap-2">
              <select className={inputCls} value={groupPick[k] || ''} onChange={e => setGroupPick(g => ({ ...g, [k]: e.target.value }))}>
                <option value="">Yeni grup (otomatik: {preview[k] || '...'})</option>
                {(existing[k] || []).map((no, ix) => <option key={no} value={no}>{ix === 0 ? 'Son grup: ' : 'Mevcut grup: '}{no}</option>)}
              </select>
              <button onClick={() => setGroupPick(g => ({ ...g, [k]: '' }))} className={chipCls + ' shrink-0 whitespace-nowrap' + (!groupPick[k] ? ' !bg-[#14213d] !text-white !border-transparent' : '')}>+ Yeni grup</button>
              </div>
            </div>
          ))}

          {!done && models.map(m => {
            const chartSizes = sizesOf(m, charts);
            return (
              <div key={m.id} className="border border-[#e6eaf2] rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-14 rounded-lg border border-[#e6eaf2] bg-white overflow-hidden shrink-0">
                    {m.model_image && <img src={m.model_image} className="w-full h-full object-contain" alt="" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-[#0b0f1a] uppercase tracking-tighter truncate">{m.model_name}</p>
                    <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-wider truncate">{[m.customer, m.season, m.collection].filter(Boolean).join(' / ')}</p>
                  </div>
                  <button onClick={() => addLine(m)} className={chipCls + ' flex items-center gap-1 shrink-0'}><Plus size={12} /> Renk ekle</button>
                </div>

                {groups[m.id].map(l => (
                  <div key={l.key} className="border border-[#14213d]/20 rounded-xl p-3 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                      <div className="space-y-1"><span className={labelCls}>Artikel</span><input className={inputCls} value={l.article} onChange={e => setLine(m.id, l.key, { article: e.target.value })} /></div>
                      <div className="space-y-1"><span className={labelCls}>Renk</span><input className={inputCls} value={l.color} onChange={e => setLine(m.id, l.key, { color: e.target.value })} placeholder="Lacivert" /></div>
                      <div className="space-y-1"><span className={labelCls}>Termin</span><input type="date" className={inputCls} value={l.due} onChange={e => setLine(m.id, l.key, { due: e.target.value })} /></div>
                      <div className="space-y-1"><span className={labelCls}>Fazla %</span><input type="number" className={inputCls} value={l.extra} onChange={e => setLine(m.id, l.key, { extra: e.target.value })} /></div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={labelCls}>Beden grubu:</span>
                      <button onClick={() => setLine(m.id, l.key, { group: '' })} className={chipCls + (!l.group ? ' !bg-[#14213d] !text-white !border-transparent' : '')}>Modelin tablosu</button>
                      {Object.keys(SIZE_GROUPS).map(g => (
                        <button key={g} onClick={() => setLine(m.id, l.key, { group: g })} className={chipCls + (l.group === g ? ' !bg-[#14213d] !text-white !border-transparent' : '')}>{g}</button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(l.group ? SIZE_GROUPS[l.group] : chartSizes).map(sz => (
                        <div key={sz} className="w-16">
                          <span className="block text-center text-[9px] font-black text-[#8a93a6] uppercase">{sizeLabel(sz)}</span>
                          <input type="number" min="0" inputMode="numeric" className={inputCls + ' !px-1 text-center'} value={l.qty[sz] ?? ''} onChange={e => setQty(m.id, l.key, sz, e.target.value)} />
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black" style={{ color: NAVY }}>Toplam: {lineTotal(l).toLocaleString('tr-TR')} adet</span>
                      {groups[m.id].length > 1 && <button onClick={() => removeLine(m.id, l.key)} className="text-red-500 p-1" aria-label="Satırı sil"><Trash2 size={14} /></button>}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 p-5 border-t border-[#e6eaf2] flex-wrap">
          <span className="text-[11px] font-black text-[#0b0f1a]">{!done && `Genel toplam: ${grand.toLocaleString('tr-TR')} adet`}</span>
          <div className="flex gap-2">
            <button onClick={onClose} className={chipCls}>{done ? 'Kapat' : 'Vazgeç'}</button>
            {!done && (
              <button onClick={run} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
                {busy ? <Loader2 size={13} className="animate-spin" /> : null} Siparişleri oluştur
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function imgFirst(x) {
  const raw = Array.isArray(x?.images) && x.images.length ? x.images : (x?.image ? [x.image] : []);
  const f = raw[0];
  return typeof f === 'string' ? f : f?.url || '';
}
