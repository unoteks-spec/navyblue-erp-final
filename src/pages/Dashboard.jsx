import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getDashboardStats } from '../api/orderService';
import { supabase } from '../api/supabaseClient';
import {
  RefreshCcw, AlertTriangle, Clock, Package, Layers, CheckCircle2, Scissors,
  Boxes, Shirt, FileText, ChevronRight,
} from 'lucide-react';

const NAVY = '#14213d';

// ───────── Yardımcılar ─────────
const arr = (v) => (Array.isArray(v) ? v : []);
const qtyOf = (o) => Object.values(o?.qty_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);

// Tarihi yerel gün başına çevirir (saat farkı yüzünden 1 gün kaymasın)
const dayStart = (d) => {
  if (!d) return null;
  const s = String(d).slice(0, 10).split('-').map(Number);
  if (s.length === 3 && s.every(n => !Number.isNaN(n))) return new Date(s[0], s[1] - 1, s[2]);
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : new Date(x.getFullYear(), x.getMonth(), x.getDate());
};
const daysUntil = (d, today) => {
  const t = dayStart(d);
  return t ? Math.round((t - today) / 86400000) : null;
};
const fmtDate = (d) => {
  const t = dayStart(d);
  return t ? t.toLocaleDateString('tr-TR') : '-';
};

// ───────── Küçük bileşenler ─────────
const DayBadge = ({ days }) => {
  if (days === null || days === undefined) return null;
  const late = days < 0;
  const urgent = days >= 0 && days <= 3;
  const cls = late ? 'bg-red-600 text-white' : urgent ? 'text-white' : 'bg-[#f3f5fa] text-[#1f2937]';
  return (
    <span className={`shrink-0 text-center px-2.5 py-1 rounded-lg font-black text-[10px] uppercase ${cls}`} style={urgent ? { background: NAVY } : undefined}>
      {late ? `${Math.abs(days)}g geç` : days === 0 ? 'Bugün' : `${days} gün`}
    </span>
  );
};

const Empty = ({ text }) => (
  <div className="py-10 text-center">
    <CheckCircle2 size={26} className="mx-auto text-[#d9dfeb] mb-2" />
    <p className="text-[10px] font-black text-[#c3cad9] uppercase tracking-widest">{text}</p>
  </div>
);

const Panel = ({ title, icon: Icon, right, children, action }) => (
  <div className="border border-[#e6eaf2] rounded-2xl overflow-hidden bg-white">
    <div className="px-5 py-4 border-b border-[#e6eaf2] flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon size={13} className="text-[#8a93a6] shrink-0" />}
        <h2 className="text-[11px] font-black text-[#0b0f1a] uppercase tracking-widest truncate">{title}</h2>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {right && <span className="text-[10px] font-black text-[#8a93a6] uppercase">{right}</span>}
        {action}
      </div>
    </div>
    <div>{children}</div>
  </div>
);

const GroupLabel = ({ text, tone }) => (
  <div className={`px-5 py-2 text-[9px] font-black uppercase tracking-widest border-b border-[#f3f5fa] ${tone === 'red' ? 'bg-red-50/60 text-red-600' : 'bg-[#f3f5fa] text-[#5b6578]'}`}>{text}</div>
);

const Row = ({ title, sub, meta, right, danger }) => (
  <div className={`px-5 py-3.5 flex items-center justify-between gap-3 border-b border-[#f3f5fa] last:border-b-0 ${danger ? 'bg-red-50/30' : ''}`}>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 min-w-0">
        {danger && <AlertTriangle size={11} className="text-red-500 shrink-0" />}
        <span className="font-black text-[#0b0f1a] text-sm uppercase truncate">{title}</span>
        {meta && <span className="text-[8px] font-bold text-[#8a93a6] uppercase shrink-0">{meta}</span>}
      </div>
      {sub && <p className="text-[9px] text-[#8a93a6] font-bold uppercase mt-0.5 break-words">{sub}</p>}
    </div>
    <div className="flex items-center gap-3 shrink-0">{right}</div>
  </div>
);

export default function Dashboard({ onNavigate }) {
  const [stats, setStats] = useState(null);
  const [extra, setExtra] = useState({ accessories: [], models: [], files: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('terminler');
  const [now, setNow] = useState(new Date());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getDashboardStats();
      setStats(data);
      setError('');
    } catch (e) {
      console.error('Dashboard veri hatası:', e);
      setError('Panel verileri yüklenemedi. Bağlantınızı kontrol edip yenileyin.');
    }
    // Ek veriler: tablo yoksa ya da izin yoksa ilgili bölüm boş kalır, panel çalışmaya devam eder
    const [acc, mod, fil] = await Promise.allSettled([
      supabase.from('accessories').select('id, category, name, unit, supplier, eta, status, ordered_qty, received_qty'),
      supabase.from('collection_models').select('id, model_name, customer, season, collection, stage, samples, updated_at'),
      supabase.from('production_files').select('id, order_id, customer, article, color, model, fason_name, due, status'),
    ]);
    const ok = (r) => (r.status === 'fulfilled' && !r.value.error ? r.value.data || [] : []);
    setExtra({ accessories: ok(acc), models: ok(mod), files: ok(fil) });
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => setNow(new Date()), 60000);
    window.addEventListener('focus', load);
    return () => { clearInterval(interval); window.removeEventListener('focus', load); };
  }, [load]);

  const today = useMemo(() => new Date(now.getFullYear(), now.getMonth(), now.getDate()), [now]);

  // ───────── Türetilmiş veriler ─────────
  const d = useMemo(() => {
    const deadlines = (stats?.deadlines || []).map(o => ({ ...o, daysLeft: daysUntil(o.due, today) })).filter(o => o.daysLeft !== null);
    const late = deadlines.filter(o => o.daysLeft < 0);
    const week = deadlines.filter(o => o.daysLeft >= 0 && o.daysLeft <= 7);
    const next = deadlines.filter(o => o.daysLeft > 7 && o.daysLeft <= 14);
    const readyToCut = (stats?.deadlines || []).filter(o => o.fabric_ordered && o.current_stage === 'kesimhanede');
    const waitingFabric = (stats?.deadlines || []).filter(o => !o.fabric_ordered);

    const acc = extra.accessories
      .filter(a => a.status !== 'geldi')
      .map(a => ({ ...a, daysLeft: daysUntil(a.eta, today) }))
      .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
    const accLate = acc.filter(a => a.daysLeft !== null && a.daysLeft < 0);

    const models = extra.models
      .filter(m => m.stage !== 'uretim' && m.stage !== 'iptal')
      .map(m => {
        const s = arr(m.samples);
        const last = s.length ? s[s.length - 1] : null;
        return { ...m, last, waitDays: last?.date ? -daysUntil(last.date, today) : null };
      })
      .filter(m => m.last && (m.last.status === 'bekliyor' || m.last.status === 'revize'))
      .sort((a, b) => (b.waitDays ?? -1) - (a.waitDays ?? -1));

    const orderMap = {};
    (stats?.deadlines || []).forEach(o => { orderMap[String(o.id)] = o; });
    const withDue = (f) => {
      const due = f.due || orderMap[String(f.order_id)]?.due || null;
      return { ...f, dueRes: due, daysLeft: daysUntil(due, today) };
    };
    const atFason = extra.files.filter(f => f.status === 'gonderildi').map(withDue).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
    const toSend = extra.files.filter(f => f.status === 'hazir').map(withDue).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));

    const efficiency = stats?.totalPlanned > 0 ? Math.round((stats.totalActualCut / stats.totalPlanned) * 100) : 0;
    return { late, week, next, readyToCut, waitingFabric, acc, accLate, models, atFason, toSend, efficiency };
  }, [stats, extra, today]);

  if (loading && !stats && !error) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#14213d] border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">Yükleniyor</p>
        </div>
      </div>
    );
  }

  const TABS = [
    { key: 'terminler', label: 'Terminler', count: d.late.length + d.week.length + d.next.length, alert: d.late.length > 0 },
    { key: 'kesim', label: 'Kesim', count: d.readyToCut.length },
    { key: 'kumas', label: 'Kumaş', count: d.waitingFabric.length + (stats?.fabrics?.length || 0) },
    { key: 'aksesuar', label: 'Aksesuar', count: d.acc.length, alert: d.accLate.length > 0 },
    { key: 'numune', label: 'Numune', count: d.models.length },
    { key: 'fason', label: 'Fason', count: d.atFason.length + d.toSend.length },
  ];

  const TILES = [
    { label: 'Aktif Sipariş', value: stats?.orderCount || 0, sub: 'Üretim hattında', tab: 'terminler' },
    { label: 'Geciken Termin', value: d.late.length, sub: 'Sipariş', tab: 'terminler', danger: d.late.length > 0 },
    { label: 'Bu Hafta', value: d.week.length, sub: 'Yüklenecek sipariş', tab: 'terminler' },
    { label: 'Kesim Verimi', value: `%${d.efficiency}`, sub: `${(stats?.totalActualCut || 0).toLocaleString('tr-TR')} / ${(stats?.totalPlanned || 0).toLocaleString('tr-TR')} adet`, tab: 'kesim', bar: d.efficiency },
    { label: 'Kesime Hazır', value: d.readyToCut.length, sub: 'Artikel', tab: 'kesim' },
    { label: 'Aksesuar', value: d.acc.length, sub: d.accLate.length ? `${d.accLate.length} gecikmiş` : 'Bekleyen kalem', tab: 'aksesuar', danger: d.accLate.length > 0 },
    { label: 'Numune', value: d.models.length, sub: 'Onay / revize bekleyen', tab: 'numune' },
    { label: 'Fasonda', value: d.atFason.length, sub: 'Üretim dosyası', tab: 'fason' },
  ];

  const open = (page, label) => onNavigate ? (
    <button onClick={() => onNavigate(page)} className="flex items-center gap-0.5 text-[9px] font-black uppercase tracking-widest hover:opacity-70" style={{ color: NAVY }}>
      {label} <ChevronRight size={12} />
    </button>
  ) : null;

  const orderRow = (o, withDays = true) => (
    <Row
      key={o.id}
      danger={o.daysLeft !== undefined && o.daysLeft < 0}
      title={o.article}
      meta={o.customer}
      sub={`${o.model || ''} · ${o.color || ''}`}
      right={<>
        <div className="text-right">
          <p className="text-sm font-black text-[#0b0f1a]">{qtyOf(o).toLocaleString('tr-TR')}</p>
          <p className="text-[8px] text-[#8a93a6] font-bold uppercase">adet</p>
        </div>
        {withDays && <DayBadge days={o.daysLeft ?? daysUntil(o.due, today)} />}
      </>}
    />
  );

  return (
    <div className="min-h-screen bg-white">
      <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6 pb-32">

        {/* BAŞLIK */}
        <div className="flex items-center justify-between pt-4">
          <div>
            <p className="text-[10px] font-black text-[#8a93a6] uppercase tracking-[0.3em]">
              {now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <h1 className="text-2xl md:text-3xl font-black text-[#0b0f1a] tracking-tighter leading-none mt-1">Üretim Paneli</h1>
          </div>
          <button onClick={load} className="p-2.5 bg-white border border-[#d9dfeb] rounded-xl hover:bg-[#f3f5fa] transition-colors" aria-label="Yenile">
            <RefreshCcw size={16} className={loading ? 'animate-spin' : 'text-[#8a93a6]'} style={loading ? { color: NAVY } : {}} />
          </button>
        </div>

        {error && (
          <div className="flex items-center justify-between gap-3 text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">
            <span>{error}</span>
            <button onClick={load} className="text-[10px] font-black uppercase tracking-widest underline shrink-0">Tekrar dene</button>
          </div>
        )}

        {/* ÖZET SAYILAR */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {TILES.map(t => (
            <button
              key={t.label}
              onClick={() => setTab(t.tab)}
              className={`text-left border rounded-2xl p-4 transition-all bg-white hover:border-[#aab2c3] ${tab === t.tab ? 'border-[#14213d]' : 'border-[#e6eaf2]'}`}
            >
              <p className="text-[9px] font-black uppercase tracking-widest text-[#8a93a6] mb-2">{t.label}</p>
              <p className={`text-3xl font-black leading-none ${t.danger ? 'text-red-600' : ''}`} style={t.danger ? undefined : { color: NAVY }}>{t.value}</p>
              <p className="text-[9px] text-[#8a93a6] mt-2 font-bold uppercase truncate">{t.sub}</p>
              {t.bar !== undefined && (
                <div className="mt-2 h-1 bg-[#f3f5fa] rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, t.bar)}%`, background: NAVY }} />
                </div>
              )}
            </button>
          ))}
        </div>

        {/* SEKMELER */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`shrink-0 flex items-center gap-2 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${tab === t.key ? 'text-white border-transparent' : 'bg-[#f3f5fa] text-[#374151] border-[#d9dfeb] hover:border-[#aab2c3]'}`}
              style={tab === t.key ? { background: NAVY } : {}}
            >
              {t.label}
              <span className={`px-1.5 py-0.5 rounded-md text-[9px] ${tab === t.key ? 'bg-white/20' : t.alert ? 'bg-red-600 text-white' : 'bg-white text-[#5b6578]'}`}>{t.count}</span>
            </button>
          ))}
        </div>

        {/* TERMİNLER */}
        {tab === 'terminler' && (
          <Panel title="Termin Takibi" icon={Clock} right="14 gün içi" action={open('list', 'İş emirleri')}>
            {d.late.length + d.week.length + d.next.length === 0 ? <Empty text="Kritik termin yok" /> : (
              <div className="max-h-[32rem] overflow-y-auto">
                {d.late.length > 0 && <><GroupLabel tone="red" text={`Geciken · ${d.late.length}`} />{d.late.map(o => orderRow(o))}</>}
                {d.week.length > 0 && <><GroupLabel text={`Bu hafta · ${d.week.length}`} />{d.week.map(o => orderRow(o))}</>}
                {d.next.length > 0 && <><GroupLabel text={`8-14 gün içinde · ${d.next.length}`} />{d.next.map(o => orderRow(o))}</>}
              </div>
            )}
          </Panel>
        )}

        {/* KESİM */}
        {tab === 'kesim' && (
          <Panel title="Kesime Hazır" icon={Scissors} right={`${d.readyToCut.length} artikel`} action={open('list', 'İş emirleri')}>
            {d.readyToCut.length === 0 ? <Empty text="Kesim bekleyen yok" /> : (
              <div className="max-h-[32rem] overflow-y-auto">{d.readyToCut.map(o => orderRow({ ...o, daysLeft: daysUntil(o.due, today) }))}</div>
            )}
          </Panel>
        )}

        {/* KUMAŞ */}
        {tab === 'kumas' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel title="Kumaş Bekleyen" icon={Layers} right={`${d.waitingFabric.length} artikel`} action={open('fabric', 'Kumaş')}>
              {d.waitingFabric.length === 0 ? <Empty text="Tüm kumaşlar sipariş edildi" /> : (
                <div className="max-h-[28rem] overflow-y-auto">
                  {d.waitingFabric.map(o => {
                    const days = daysUntil(o.due, today);
                    return (
                      <Row key={o.id} title={o.article} sub={`${o.customer || ''} · ${o.color || ''}`}
                        right={<>
                          <span className="text-sm font-black text-[#0b0f1a]">{qtyOf(o).toLocaleString('tr-TR')}</span>
                          {days !== null && days <= 14 && <DayBadge days={days} />}
                        </>} />
                    );
                  })}
                </div>
              )}
            </Panel>
            <Panel title="Net Kumaş Eksiği" icon={Package} right={`${stats?.fabrics?.length || 0} kalem`} action={open('fabric', 'Kumaş')}>
              {!stats?.fabrics?.length ? <Empty text="Kumaş eksiği yok" /> : (
                <div className="max-h-[28rem] overflow-y-auto">
                  {stats.fabrics.map((f, i) => (
                    <Row key={i} title={f.kind} meta={f.color}
                      sub={[f.poNo, f.supplier].filter(Boolean).join(' · ')}
                      right={
                        <div className="text-right">
                          <p className="text-sm font-black" style={{ color: NAVY }}>{Number(f.netEksik || 0).toFixed(1)}</p>
                          <p className="text-[8px] text-[#8a93a6] font-bold uppercase">{f.unit || 'KG'} eksik</p>
                          <p className="text-[8px] text-[#c3cad9] font-bold uppercase">{f.received}/{f.ordered} geldi</p>
                        </div>
                      } />
                  ))}
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* AKSESUAR */}
        {tab === 'aksesuar' && (
          <Panel title="Bekleyen Aksesuarlar" icon={Boxes} right={`${d.acc.length} kalem${d.accLate.length ? ` · ${d.accLate.length} gecikmiş` : ''}`} action={open('accessories', 'Aksesuar')}>
            {d.acc.length === 0 ? <Empty text="Bekleyen aksesuar yok" /> : (
              <div className="max-h-[32rem] overflow-y-auto">
                {d.acc.map(a => (
                  <Row key={a.id} danger={a.daysLeft !== null && a.daysLeft < 0}
                    title={`${a.category}${a.name ? ' · ' + a.name : ''}`}
                    sub={[a.supplier, a.status === 'ihtiyac' ? 'Henüz sipariş verilmedi' : 'Sipariş verildi', a.eta ? `Termin ${fmtDate(a.eta)}` : ''].filter(Boolean).join(' · ')}
                    right={a.daysLeft !== null ? <DayBadge days={a.daysLeft} /> : <span className="text-[9px] font-black text-[#c3cad9] uppercase">Tarih yok</span>} />
                ))}
              </div>
            )}
          </Panel>
        )}

        {/* NUMUNE */}
        {tab === 'numune' && (
          <Panel title="Onay / Revize Bekleyen Modeller" icon={Shirt} right={`${d.models.length} model`} action={open('collections', 'Koleksiyon')}>
            {d.models.length === 0 ? <Empty text="Bekleyen numune yok" /> : (
              <div className="max-h-[32rem] overflow-y-auto">
                {d.models.map(m => (
                  <Row key={m.id} title={m.model_name} meta={m.customer}
                    sub={[m.season, m.collection, `${m.last.kind}: ${m.last.status === 'revize' ? 'Revize istendi' : 'Onay bekliyor'}`].filter(Boolean).join(' · ')}
                    right={m.waitDays !== null && m.waitDays >= 0
                      ? <span className={`shrink-0 px-2.5 py-1 rounded-lg font-black text-[10px] uppercase ${m.waitDays > 14 ? 'bg-red-50 text-red-600' : 'bg-[#f3f5fa] text-[#1f2937]'}`}>{m.waitDays} gündür</span>
                      : null} />
                ))}
              </div>
            )}
          </Panel>
        )}

        {/* FASON */}
        {tab === 'fason' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel title="Fasonda" icon={FileText} right={`${d.atFason.length} dosya`} action={open('prodfile', 'Üretim')}>
              {d.atFason.length === 0 ? <Empty text="Fasonda dosya yok" /> : (
                <div className="max-h-[28rem] overflow-y-auto">
                  {d.atFason.map(f => (
                    <Row key={f.id} danger={f.daysLeft !== null && f.daysLeft < 0}
                      title={f.article || f.model || '—'} meta={f.customer}
                      sub={`${f.fason_name || 'Fason belirtilmemiş'}${f.color ? ' · ' + f.color : ''}`}
                      right={f.daysLeft !== null ? <DayBadge days={f.daysLeft} /> : null} />
                  ))}
                </div>
              )}
            </Panel>
            <Panel title="Gönderilmeyi Bekleyen" icon={FileText} right={`${d.toSend.length} dosya`} action={open('prodfile', 'Üretim')}>
              {d.toSend.length === 0 ? <Empty text="Hazır dosya yok" /> : (
                <div className="max-h-[28rem] overflow-y-auto">
                  {d.toSend.map(f => (
                    <Row key={f.id} title={f.article || f.model || '—'} meta={f.customer}
                      sub={`${f.fason_name || 'Fason belirtilmemiş'}${f.color ? ' · ' + f.color : ''}`}
                      right={f.daysLeft !== null ? <DayBadge days={f.daysLeft} /> : null} />
                  ))}
                </div>
              )}
            </Panel>
          </div>
        )}

      </div>
    </div>
  );
}
