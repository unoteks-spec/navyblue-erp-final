import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../api/orderService';
import { useIsAdmin } from '../utils/useIsAdmin';
import { Plus, Trash2, Save, X, MapPin, Building2, Loader2 } from 'lucide-react';

const NAVY = '#14213d';

const emptyForm = () => ({
  id: null,
  name: '',
  invoice_address: '',
  delivery_addresses: [{ label: '', address: '' }],
  contact: '',
  notes: '',
});

export default function Customers() {
  const isAdmin = useIsAdmin();
  const [customers, setCustomers] = useState([]);
  const [orderCustomerNames, setOrderCustomerNames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    const [{ data: cust, error: e1 }, { data: ords }] = await Promise.all([
      supabase.from('customers').select('*').order('name', { ascending: true }),
      supabase.from('orders').select('customer'),
    ]);
    if (e1) setError('Müşteriler yüklenemedi: ' + e1.message);
    setCustomers(cust || []);
    setOrderCustomerNames([...new Set((ords || []).map(o => o.customer).filter(Boolean))]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Büyük/küçük harf ve Türkçe karakter farkını yok sayan eşleştirme
  const norm = (s) => String(s || '')
    .replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i')
    .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

  // Siparişi olup henüz kaydı olmayan müşteriler
  const missing = useMemo(() => {
    const known = new Set(customers.map(c => norm(c.name)));
    return orderCustomerNames.filter(n => !known.has(norm(n))).sort((a, b) => a.localeCompare(b, 'tr-TR'));
  }, [customers, orderCustomerNames]);

  const openEdit = (c) => setForm({
    id: c.id,
    name: c.name || '',
    invoice_address: c.invoice_address || '',
    delivery_addresses: (Array.isArray(c.delivery_addresses) && c.delivery_addresses.length)
      ? c.delivery_addresses : [{ label: '', address: '' }],
    contact: c.contact || '',
    notes: c.notes || '',
  });

  const setAddr = (i, field, val) => setForm(f => ({
    ...f,
    delivery_addresses: f.delivery_addresses.map((a, idx) => idx === i ? { ...a, [field]: val } : a),
  }));

  const handleSave = async () => {
    if (!form.name.trim()) { alert('Müşteri adı zorunlu.'); return; }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      invoice_address: form.invoice_address.trim() || null,
      delivery_addresses: form.delivery_addresses.filter(a => a.address.trim()).map(a => ({ label: a.label.trim(), address: a.address.trim() })),
      contact: form.contact.trim() || null,
      notes: form.notes.trim() || null,
    };
    const { error: err } = form.id
      ? await supabase.from('customers').update(payload).eq('id', form.id)
      : await supabase.from('customers').insert([payload]);
    setSaving(false);
    if (err) { alert('Kayıt hatası: ' + err.message); return; }
    setForm(null);
    load();
  };

  const handleDelete = async (c) => {
    if (!window.confirm(`${c.name} müşteri kaydını silmek istediğinizden emin misiniz? (Siparişler silinmez)`)) return;
    await supabase.from('customers').delete().eq('id', c.id);
    load();
  };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32">
      <div className="flex items-center justify-between pt-4">
        <div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Navy Blue ERP</p>
          <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Müşteriler</h1>
        </div>
        <button onClick={() => setForm(emptyForm())}
          className="flex items-center gap-2 px-6 py-3 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-opacity"
          style={{ background: NAVY }}>
          <Plus size={16}/> Yeni Müşteri
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-100 rounded-xl text-red-500 text-xs font-bold">
          {error} — <span className="font-black">customers</span> tablosu oluşturuldu mu? (SQL dosyasına bakın)
        </div>
      )}

      {missing.length > 0 && (
        <div className="border border-[#d9dfeb] rounded-2xl p-5 space-y-3">
          <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Siparişi var, kaydı yok</p>
          <div className="flex flex-wrap gap-2">
            {missing.map(n => (
              <button key={n} onClick={() => setForm({ ...emptyForm(), name: n })}
                className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#14213d] transition-all flex items-center gap-1.5">
                <Plus size={12}/> {n}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-20 text-[#c3cad9] font-black text-[10px] uppercase animate-pulse">Yükleniyor...</div>
      ) : customers.length === 0 ? (
        <div className="text-center py-20 border border-dashed border-[#d9dfeb] rounded-2xl text-[#c3cad9] font-black text-[10px] uppercase">
          Henüz müşteri kaydı yok
        </div>
      ) : (
        <div className="grid gap-4">
          {customers.map(c => {
            const dels = Array.isArray(c.delivery_addresses) ? c.delivery_addresses : [];
            return (
              <div key={c.id} className="bg-white border border-[#e6eaf2] rounded-2xl p-5 flex flex-col md:flex-row justify-between gap-4">
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 text-white" style={{ background: NAVY }}><Building2 size={18}/></div>
                  <div className="min-w-0 space-y-2">
                    <div className="font-black text-[#0b0f1a] uppercase tracking-tight">{c.name}</div>
                    <div>
                      <span className="text-[8px] font-black text-[#8a93a6] uppercase tracking-widest">Fatura Adresi</span>
                      <p className="text-xs font-bold text-[#374151] whitespace-pre-line">{c.invoice_address || <span className="text-[#c3cad9]">—</span>}</p>
                    </div>
                    <div>
                      <span className="text-[8px] font-black text-[#8a93a6] uppercase tracking-widest">Yükleme / Teslimat Adresi</span>
                      {dels.length === 0 ? <p className="text-xs font-bold text-[#c3cad9]">—</p> : dels.map((a, i) => (
                        <p key={i} className="text-xs font-bold text-[#374151] whitespace-pre-line flex gap-1.5">
                          <MapPin size={12} className="mt-0.5 shrink-0 text-[#8a93a6]"/>
                          <span>{a.label && <span className="font-black text-[#0b0f1a]">{a.label}: </span>}{a.address}</span>
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0 md:self-center">
                  <button onClick={() => openEdit(c)} className="px-4 py-2.5 bg-[#f3f5fa] text-[#1f2937] rounded-xl font-black text-[10px] uppercase border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-all">Düzenle</button>
                  {isAdmin && <button onClick={() => handleDelete(c)} className="px-4 py-2.5 bg-red-50 text-red-600 rounded-xl font-black text-[10px] uppercase border border-red-100 hover:bg-red-600 hover:text-white transition-all"><Trash2 size={14}/></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-[100] bg-[#14213d]/60 backdrop-blur-sm flex items-start justify-center p-4 pb-8 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl my-6 overflow-hidden">
            <div className="p-6 text-white flex items-center justify-between" style={{ background: NAVY }}>
              <h2 className="text-sm font-black uppercase tracking-tight">{form.id ? 'Müşteriyi Düzenle' : 'Yeni Müşteri'}</h2>
              <button onClick={() => setForm(null)} className="text-white/70 hover:text-white"><X size={20}/></button>
            </div>
            <div className="p-6 space-y-5">
              <div className="space-y-1">
                <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Müşteri Adı (siparişlerdeki ile aynı yazılmalı)</label>
                <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                  className="w-full h-11 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-bold outline-none uppercase" />
              </div>
              <div className="space-y-1">
                <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Fatura Adresi</label>
                <textarea value={form.invoice_address} onChange={e => setForm({ ...form, invoice_address: e.target.value })} rows={3}
                  className="w-full px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-bold outline-none resize-none" />
              </div>
              <div className="space-y-2">
                <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Yükleme / Teslimat Adresleri (ilki varsayılan)</label>
                {form.delivery_addresses.map((a, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <input value={a.label} onChange={e => setAddr(i, 'label', e.target.value)} placeholder="Etiket (örn. Depo)"
                      className="w-36 h-11 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-xs font-bold outline-none shrink-0" />
                    <textarea value={a.address} onChange={e => setAddr(i, 'address', e.target.value)} rows={2} placeholder="Adres..."
                      className="flex-1 px-3 py-2 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-bold outline-none resize-none" />
                    {form.delivery_addresses.length > 1 && (
                      <button onClick={() => setForm({ ...form, delivery_addresses: form.delivery_addresses.filter((_, idx) => idx !== i) })}
                        className="p-2.5 text-[#c3cad9] hover:text-red-500 transition-colors"><Trash2 size={16}/></button>
                    )}
                  </div>
                ))}
                <button onClick={() => setForm({ ...form, delivery_addresses: [...form.delivery_addresses, { label: '', address: '' }] })}
                  className="flex items-center gap-2 px-4 py-2 bg-[#f3f5fa] rounded-xl text-[10px] font-black uppercase border border-[#d9dfeb] hover:bg-[#f3f5fa] transition-all">
                  <Plus size={14}/> Adres Ekle
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">İletişim</label>
                  <input value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })}
                    className="w-full h-11 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-bold outline-none" />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-[#8a93a6] uppercase tracking-widest">Not</label>
                  <input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })}
                    className="w-full h-11 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-xl text-sm font-bold outline-none" />
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setForm(null)} className="flex-1 py-3 bg-[#f3f5fa] rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-[#d9dfeb] transition-colors">İptal</button>
                <button onClick={handleSave} disabled={saving}
                  className="flex-1 py-3 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ background: NAVY }}>
                  {saving ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>} {saving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}