import React, { useEffect, useMemo, useState } from 'react';
import { supabase, uploadModelImage } from '../api/orderService';
import { Plus, Trash2, Save, X, Search, Loader2, Shirt, Pencil, UploadCloud, Image as ImageIcon, FileText } from 'lucide-react';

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

const lc = (s) => String(s || '').toLocaleLowerCase('tr-TR');
const arr = (v) => (Array.isArray(v) ? v : []);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
const money = (n, cur) => (n === null || n === undefined || n === '' ? '-' : `${Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${cur || ''}`);
const uid = () => Math.random().toString(36).slice(2, 10);

const emptyForm = () => ({
  id: null, season: '', collection: '', customer: '', model_name: '', model_image: '',
  stage: 'tasarim', target_price: '', est_cost: '', currency: 'USD', size_chart_id: '', notes: '',
  samples: [], production_file_id: '',
});
const emptySample = (n) => ({ id: uid(), no: n, date: new Date().toISOString().slice(0, 10), kind: n === 1 ? 'Proto' : 'Numune 1', status: 'bekliyor', comment: '', photo: '' });

export default function Collections({ onOpenProduction }) {
  const [items, setItems] = useState([]);
  const [charts, setCharts] = useState([]);
  const [customersList, setCustomersList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');

  const [search, setSearch] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [collFilter, setCollFilter] = useState('');
  const [custFilter, setCustFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');

  const load = async () => {
    setLoading(true);
    const [m, c, cu] = await Promise.all([
      supabase.from('collection_models').select('*').order('updated_at', { ascending: false }),
      supabase.from('size_charts').select('id, customer, model_name'),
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
      if (custFilter && i.customer !== custFilter) return false;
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
  const openNew = () => { setForm({ ...emptyForm(), season: seasonFilter, collection: collFilter, customer: custFilter }); setError(''); };
  const openEdit = (m) => {
    setForm({
      id: m.id, season: m.season || '', collection: m.collection || '', customer: m.customer || '', model_name: m.model_name || '',
      model_image: m.model_image || '', stage: m.stage || 'tasarim', target_price: m.target_price ?? '', est_cost: m.est_cost ?? '',
      currency: m.currency || 'USD', size_chart_id: m.size_chart_id || '', notes: m.notes || '',
      samples: arr(m.samples), production_file_id: m.production_file_id || '',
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
  const delSm = (i) => setForm(f => ({ ...f, samples: f.samples.filter((_, idx) => idx !== i) }));

  const formCharts = useMemo(() => {
    if (!form) return [];
    return charts.filter(c => !form.customer || lc(c.customer) === lc(form.customer));
  }, [charts, form]);

  const allCustomers = useMemo(() => [...new Set([...customersList, ...customers])].sort((a, b) => a.localeCompare(b, 'tr-TR')), [customersList, customers]);

  const save = async () => {
    if (!form.model_name.trim()) { setError('Model adı gerekli.'); return; }
    setSaving(true); setError('');
    const num = (v) => (v === '' || v === null ? null : Number(v));
    // Son numunenin onayı varsa ve aşama henüz ilerlemediyse bilgi amaçlı bırakıyoruz; aşama elle seçilir.
    const payload = {
      season: form.season.trim() || null, collection: form.collection.trim() || null,
      customer: form.customer.trim() || null, model_name: form.model_name.trim(),
      model_image: form.model_image || null, stage: form.stage,
      target_price: num(form.target_price), est_cost: num(form.est_cost), currency: form.currency,
      size_chart_id: form.size_chart_id ? String(form.size_chart_id) : null,
      notes: form.notes.trim() || null, samples: form.samples,
      updated_at: new Date().toISOString(),
    };
    const res = form.id
      ? await supabase.from('collection_models').update(payload).eq('id', form.id)
      : await supabase.from('collection_models').insert([payload]);
    setSaving(false);
    if (res.error) { setError('Kaydedilemedi: ' + res.error.message); return; }
    setForm(null); load();
  };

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
  const toProduction = async (m) => {
    if (m.production_file_id) { setInfo('Bu model için üretim dosyası zaten oluşturulmuş. Üretim Dosyası sayfasından açabilirsiniz.'); return; }
    if (!window.confirm(`${m.model_name} için üretim dosyası taslağı oluşturulsun mu?\nResim, ölçü tablosu ve notlar taşınır; baskı/nakış ve talimatları Üretim Dosyası sayfasında tamamlarsınız.`)) return;
    const { data, error: e } = await supabase.from('production_files').insert([{
      customer: m.customer, article: null, color: null, model: m.model_name, model_image: m.model_image,
      size_chart_id: m.size_chart_id, collection_id: String(m.id), general_notes: m.notes, status: 'taslak',
    }]).select('id').single();
    if (e) { setError('Üretim dosyası oluşturulamadı: ' + e.message); return; }
    await supabase.from('collection_models').update({ production_file_id: String(data.id), stage: m.stage === 'onay' ? 'uretim' : m.stage, updated_at: new Date().toISOString() }).eq('id', m.id);
    setInfo('Üretim dosyası taslağı oluşturuldu. Üretim Dosyası sayfasında düzenleyip siparişe bağlayabilirsiniz.');
    load();
  };

  const lastSample = (m) => { const s = arr(m.samples); return s.length ? s[s.length - 1] : null; };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32">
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

      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black animate-pulse uppercase tracking-[0.3em] flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={16} /> Yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#8a93a6] text-[11px] font-bold uppercase tracking-widest border border-dashed border-[#d9dfeb] rounded-2xl">
          <Shirt className="mx-auto mb-3" size={22} /> Model yok
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(m => {
            const st = stageOf(m.stage);
            const ls = lastSample(m);
            const lss = ls ? sampleStatusOf(ls.status) : null;
            return (
              <div key={m.id} className="bg-white border border-[#e6eaf2] rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-4">
                <div className="w-16 h-20 rounded-xl border border-[#e6eaf2] bg-[#f3f5fa] flex items-center justify-center overflow-hidden shrink-0">
                  {m.model_image ? <img src={m.model_image} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={18} className="text-[#aab2c3]" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-[#0b0f1a] uppercase tracking-tighter text-base">{m.model_name}</span>
                    <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white" style={{ background: st.color }}>{st.label}</span>
                  </div>
                  <div className="text-[9px] font-black text-[#8a93a6] uppercase tracking-wider mt-1">
                    {[m.customer, m.season, m.collection].filter(Boolean).join(' / ') || '-'}
                  </div>
                  <div className="text-[9px] font-bold text-[#8a93a6] mt-0.5 flex flex-wrap gap-x-3">
                    <span>Hedef: {money(m.target_price, m.currency)}</span>
                    <span>Maliyet: {money(m.est_cost, m.currency)}</span>
                    <span>{arr(m.samples).length} numune turu</span>
                  </div>
                  {ls && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#374151] flex items-start gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest text-white shrink-0" style={{ background: lss.color }}>{ls.kind}: {lss.label}</span>
                      <span className="text-[#8a93a6]">{fmtDate(ls.date)}</span>
                      {ls.comment && <span className="truncate max-w-md">{ls.comment}</span>}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {(m.stage === 'onay' || m.stage === 'uretim') && (
                    <button onClick={() => toProduction(m)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white" style={{ background: NAVY }}>
                      <FileText size={13} /> {m.production_file_id ? 'Dosya Var' : 'Üretim Dosyası'}
                    </button>
                  )}
                  {m.stage !== 'onay' && m.stage !== 'uretim' && m.stage !== 'iptal' && <button onClick={() => setStage(m, 'onay')} className={chipCls(false)}>Onaylandı</button>}
                  <button onClick={() => openEdit(m)} className="p-2 rounded-lg border border-[#d9dfeb] text-[#374151] hover:bg-[#f3f5fa]" aria-label="Düzenle"><Pencil size={14} /></button>
                  <button onClick={() => remove(m)} className="p-2 rounded-lg border border-[#d9dfeb] text-red-500 hover:bg-red-50" aria-label="Sil"><Trash2 size={14} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
                  <div className="w-full h-32 rounded-xl border border-[#e6eaf2] bg-[#f3f5fa] flex items-center justify-center overflow-hidden">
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
                  {allCustomers.map(c => <button key={c} onClick={() => setF('customer', form.customer === c ? '' : c)} className={chipCls(form.customer === c)} style={form.customer === c ? { background: NAVY } : {}}>{c}</button>)}
                </div>
                <input className={inputCls} value={form.customer} onChange={e => setF('customer', e.target.value)} placeholder="Listede yoksa yazın" />
              </div>

              <div className="space-y-2">
                <span className={labelCls}>Aşama</span>
                <div className="flex gap-1.5 flex-wrap">{STAGES.map(s => <button key={s.key} onClick={() => setF('stage', s.key)} className={chipCls(form.stage === s.key)} style={form.stage === s.key ? { background: s.color } : {}}>{s.label}</button>)}</div>
              </div>

              <div className="border border-[#e6eaf2] rounded-xl p-4 space-y-3">
                <span className={labelCls}>Fiyat / Maliyet Notları</span>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><span className={labelCls}>Hedef / teklif fiyatı</span><input type="number" step="any" min="0" className={inputCls} value={form.target_price} onChange={e => setF('target_price', e.target.value)} /></div>
                  <div className="space-y-1"><span className={labelCls}>Tahmini maliyet</span><input type="number" step="any" min="0" className={inputCls} value={form.est_cost} onChange={e => setF('est_cost', e.target.value)} /></div>
                  <div className="space-y-1"><span className={labelCls}>Para birimi</span>
                    <div className="flex gap-1.5">{CURRENCIES.map(c => <button key={c} onClick={() => setF('currency', c)} className={chipCls(form.currency === c)} style={form.currency === c ? { background: NAVY } : {}}>{c}</button>)}</div>
                  </div>
                </div>
                {Number(form.target_price) > 0 && Number(form.est_cost) > 0 && (
                  <div className="text-[11px] font-black text-[#1f2937]">Tahmini marj: {money(Number(form.target_price) - Number(form.est_cost), form.currency)} (%{(((Number(form.target_price) - Number(form.est_cost)) / Number(form.target_price)) * 100).toFixed(1)})</div>
                )}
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
                        <div className="w-full h-20 rounded-lg border border-[#e6eaf2] bg-[#f3f5fa] flex items-center justify-center overflow-hidden">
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
    </div>
  );
}