import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2, Save, Download, Loader2, UploadCloud, Image as ImageIcon } from 'lucide-react';
import { uploadModelImage } from '../api/orderService';
import { normalizeTechPack, DEFAULT_TESTS, DEFAULT_SAMPLES } from '../utils/techPack';

const NAVY = '#14213d';
const inputCls = 'w-full h-9 px-3 bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg text-[12px] font-bold outline-none focus:bg-white focus:border-[#aab2c3]';
const labelCls = 'text-[9px] font-black text-[#8a93a6] uppercase tracking-widest';
const chipCls = 'px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]';

const Section = ({ title, hint, children }) => (
  <div className="space-y-2">
    <div>
      <p className="text-[11px] font-black text-[#0b0f1a] uppercase tracking-wider">{title}</p>
      {hint && <p className="text-[10px] font-bold text-[#8a93a6]">{hint}</p>}
    </div>
    {children}
  </div>
);

const Field = ({ label, children }) => (
  <div className="space-y-1"><span className={labelCls}>{label}</span>{children}</div>
);

// Satır satır tablo düzenleyici
const Rows = ({ rows, cols, onChange, addLabel = 'Satır ekle' }) => {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="border border-[#e6eaf2] rounded-xl p-2 space-y-2 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
          <div className="grid grid-cols-2 sm:flex sm:flex-1 gap-2 min-w-0">
            {cols.map(c => (
              <input key={c.k} className={inputCls + (c.w ? ' sm:flex-none' : ' sm:flex-1 sm:min-w-0')} style={c.w ? { flexBasis: `${c.w * 0.25}rem` } : undefined}
                value={r[c.k] ?? ''} onChange={e => set(i, c.k, e.target.value)} placeholder={c.label} />
            ))}
          </div>
          <button onClick={() => onChange(rows.filter((_, j) => j !== i))} className="p-2 text-red-500 shrink-0" aria-label="Satırı sil"><Trash2 size={14} /></button>
        </div>
      ))}
      <button onClick={() => onChange([...rows, Object.fromEntries(cols.map(c => [c.k, '']))])} className={chipCls + ' flex items-center gap-1'}><Plus size={12} /> {addLabel}</button>
    </div>
  );
};

const Drawing = ({ label, value, onChange }) => {
  const [busy, setBusy] = useState(false);
  const up = async (file) => {
    if (!file) return;
    setBusy(true);
    try { onChange(await uploadModelImage(file)); } catch (e) { /* yoksay */ }
    setBusy(false);
  };
  return (
    <div className="space-y-1">
      <span className={labelCls}>{label}</span>
      <div className="flex items-center gap-3">
        <div className="w-24 h-24 rounded-xl border border-[#e6eaf2] bg-white flex items-center justify-center overflow-hidden shrink-0">
          {value ? <img src={value} className="w-full h-full object-contain" alt="" /> : <ImageIcon size={20} className="text-[#aab2c3]" />}
        </div>
        <div className="flex flex-col gap-2">
          <label className={chipCls + ' cursor-pointer flex items-center gap-1 justify-center'}>
            {busy ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />} {value ? 'Değiştir' : 'Yükle'}
            <input type="file" accept="image/*" className="hidden" onChange={e => { up(e.target.files[0]); e.target.value = ''; }} />
          </label>
          {value && <button onClick={() => onChange('')} className={chipCls}>Kaldır</button>}
        </div>
      </div>
    </div>
  );
};

export default function TechPackModal({ title, value, onClose, onSave, onPdf, saving, pdfBusy, error }) {
  const [tp, setTp] = useState(() => normalizeTechPack(value));
  useEffect(() => { setTp(normalizeTechPack(value)); }, [value]);
  const set = (k, v) => setTp(t => ({ ...t, [k]: v }));
  const tests = tp.tests || DEFAULT_TESTS;
  const samples = tp.samples || DEFAULT_SAMPLES;

  return (
    <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 pb-8 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-3xl my-6 border border-[#e6eaf2]">
        <div className="flex items-center justify-between p-5 border-b border-[#e6eaf2]">
          <div className="min-w-0">
            <p className="text-[9px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Tech Pack</p>
            <h2 className="font-black text-[#0b0f1a] uppercase tracking-tighter text-lg truncate">{title}</h2>
          </div>
          <button onClick={onClose} className="text-[#8a93a6] hover:text-[#0b0f1a]"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-7">
          {error && <div className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}
          <p className="text-[10px] font-bold text-[#8a93a6] bg-[#f3f5fa] border border-[#d9dfeb] rounded-lg p-2.5">
            Müşteri, model, resim, kumaş, aksesuar, yerleşimler, ölçü tablosu ve beden dağılımı kayıttan otomatik gelir. Aşağıdakiler yalnızca ek bilgilerdir; boş bırakılan bölümler PDF'te boş/varsayılan çıkar.
          </p>

          <Section title="Stil bilgileri">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Sezon"><input className={inputCls} value={tp.season} onChange={e => set('season', e.target.value)} placeholder="Sonbahar/Kış 2027" /></Field>
              <Field label="Grup / kalıp"><input className={inputCls} value={tp.group} onChange={e => set('group', e.target.value)} placeholder="Unisex, oversize" /></Field>
              <Field label="Numune bedeni"><input className={inputCls} value={tp.sample_size} onChange={e => set('sample_size', e.target.value)} placeholder="M" /></Field>
              <Field label="Süsleme"><input className={inputCls} value={tp.decoration} onChange={e => set('decoration', e.target.value)} placeholder="Ön göğüs nakış, arka baskı" /></Field>
              <Field label="Üretici iletişim"><input className={inputCls} value={tp.contact} onChange={e => set('contact', e.target.value)} placeholder="Sorumlu, telefon" /></Field>
            </div>
          </Section>

          <Section title="Renkler" hint="Boş bırakırsanız kayıttaki renk kullanılır.">
            <Rows rows={arr(tp.colors)} onChange={v => set('colors', v)} addLabel="Renk ekle" cols={[{ k: 'name', label: 'Renk adı' }, { k: 'pantone', label: 'Pantone (örn. 19-4052 TCX)' }]} />
          </Section>

          <Section title="Teknik çizim" hint="Ön ve arka teknik çizim görselleri. Yüklemezseniz model resmi kullanılır.">
            <div className="flex gap-6 flex-wrap">
              <Drawing label="Ön çizim" value={tp.draw_front} onChange={v => set('draw_front', v)} />
              <Drawing label="Arka çizim" value={tp.draw_back} onChange={v => set('draw_back', v)} />
            </div>
            <Rows rows={arr(tp.callouts)} onChange={v => set('callouts', v)} addLabel="Bölge ekle" cols={[{ k: 'code', label: 'Kod (A)', w: 20 }, { k: 'area', label: 'Bölge (Yaka)', w: 32 }, { k: 'desc', label: 'Açıklama' }]} />
          </Section>

          <Section title="Dikiş ve konstrüksiyon" hint="Üretim sırasıyla işlemler.">
            <Rows rows={arr(tp.sewing)} onChange={v => set('sewing', v)} addLabel="İşlem ekle"
              cols={[{ k: 'code', label: 'Kod', w: 16 }, { k: 'op', label: 'İşlem' }, { k: 'machine', label: 'Makine / dikiş' }, { k: 'iso', label: 'ISO', w: 16 }, { k: 'stitch', label: 'Dikiş/cm', w: 20 }, { k: 'seam', label: 'Pay cm', w: 20 }, { k: 'note', label: 'Not' }]} />
            <textarea rows={2} className={inputCls + ' !h-auto py-2'} value={tp.general_sewing_note} onChange={e => set('general_sewing_note', e.target.value)} placeholder="Genel dikiş notu (iğne numarası, iplik ucu, kabul edilmeyen hatalar...)" />
          </Section>

          <Section title="Etiket ve paketleme">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Ana etiket"><input className={inputCls} value={tp.label_main} onChange={e => set('label_main', e.target.value)} placeholder="Dokuma damask 50×20 mm, ense içi" /></Field>
              <Field label="Yıkama / bakım etiketi"><input className={inputCls} value={tp.label_care} onChange={e => set('label_care', e.target.value)} placeholder="Baskılı saten 30×70 mm, sol yan dikiş" /></Field>
              <Field label="Karton etiket"><input className={inputCls} value={tp.label_hangtag} onChange={e => set('label_hangtag', e.target.value)} /></Field>
              <Field label="Barkod etiketi"><input className={inputCls} value={tp.label_barcode} onChange={e => set('label_barcode', e.target.value)} /></Field>
              <Field label="Katlama"><input className={inputCls} value={tp.pack_fold} onChange={e => set('pack_fold', e.target.value)} placeholder="30×38 cm, nakış üstte" /></Field>
              <Field label="Kolide adet"><input className={inputCls} value={tp.pack_per_box} onChange={e => set('pack_per_box', e.target.value)} placeholder="24" /></Field>
              <Field label="Asorti"><input className={inputCls} value={tp.pack_assort} onChange={e => set('pack_assort', e.target.value)} placeholder="S3 M6 L6 XL6 XXL3" /></Field>
              <Field label="Koli notu"><input className={inputCls} value={tp.pack_box_note} onChange={e => set('pack_box_note', e.target.value)} placeholder="Stil, renk, adet, koli no, kg yazılır" /></Field>
            </div>
          </Section>

          <Section title="Kalite testleri" hint="Hazır liste gelir; istediğiniz satırı düzenleyin, silin veya ekleyin.">
            <Rows rows={tests} onChange={v => set('tests', v)} addLabel="Test ekle" cols={[{ k: 'test', label: 'Test' }, { k: 'standard', label: 'Standart' }, { k: 'limit', label: 'Kabul sınırı' }]} />
          </Section>

          <Section title="Numune takibi">
            <Rows rows={samples} onChange={v => set('samples', v)} addLabel="Numune ekle" cols={[{ k: 'name', label: 'Numune' }, { k: 'size', label: 'Beden / adet', w: 28 }, { k: 'date', label: 'Hedef tarih', w: 28 }, { k: 'decision', label: 'Karar' }]} />
          </Section>

          <Section title="Revizyon">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Rev. no"><input className={inputCls} value={tp.rev} onChange={e => set('rev', e.target.value)} /></Field>
              <Field label="Değişiklik"><input className={inputCls} value={tp.rev_note} onChange={e => set('rev_note', e.target.value)} /></Field>
              <Field label="Hazırlayan"><input className={inputCls} value={tp.prepared_by} onChange={e => set('prepared_by', e.target.value)} /></Field>
            </div>
          </Section>
        </div>

        <div className="flex justify-end gap-2 p-5 border-t border-[#e6eaf2] flex-wrap">
          <button onClick={onClose} className={chipCls}>Kapat</button>
          <button onClick={() => onSave(tp)} disabled={saving} className={chipCls + ' flex items-center gap-1.5 disabled:opacity-50'}>
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Kaydet
          </button>
          <button onClick={() => onPdf(tp)} disabled={pdfBusy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" style={{ background: NAVY }}>
            {pdfBusy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Tech Pack PDF
          </button>
        </div>
      </div>
    </div>
  );
}

function arr(v) { return Array.isArray(v) ? v : []; }
