import React from 'react';
import { Pipette, Scale, Boxes } from 'lucide-react';

const NAVY = '#1d1d1f';

export default function FabricRequirement({ order }) {
  const extraPercent = Number(order.extra_percent) || 0;
  
  const baseTotal = Object.values(order.qty_by_size || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const totalPieces = Math.ceil(baseTotal * (1 + extraPercent / 100));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-2">
        <h3 className="text-sm font-black text-[#86868b] uppercase tracking-widest flex items-center gap-2">
          <Boxes size={16} /> Satın Alma Hesaplaması
        </h3>
        <span className="text-[10px] bg-[#f5f5f7] px-2 py-1 rounded-lg font-bold border border-[#d2d2d7]" style={{ color: NAVY }}>
          +{extraPercent}% Kesim Fazlası Dahil
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {Object.entries(order.fabrics || {}).map(([key, fabric]) => {
          if (!fabric.kind || !fabric.perPieceKg) return null;
          
          const requirement = (totalPieces * Number(fabric.perPieceKg)).toFixed(2);

          return (
            <div key={key} className="bg-[#f5f5f7] p-4 rounded-xl border border-[#e8e8ed] flex justify-between items-center group hover:bg-white hover:border-[#d2d2d7] transition-all">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center"
                  style={key === 'main' ? { background: NAVY, color: '#fff' } : { background: '#d2d2d7', color: '#6e6e73' }}>
                  <Pipette size={18} />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#86868b] uppercase tracking-tight">
                    {key === 'main' ? 'ANA KUMAŞ' : `GARNİ ${key.replace('g', '')}`}
                  </div>
                  <div className="text-sm font-black text-[#424245]">{fabric.kind}</div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] font-bold text-[#86868b] uppercase">Gereken Miktar</div>
                <div className="text-lg font-black tracking-tight" style={{ color: NAVY }}>
                  {requirement} <span className="text-xs">KG</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}