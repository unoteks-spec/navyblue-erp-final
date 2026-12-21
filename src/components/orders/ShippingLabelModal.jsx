import React, { useState } from 'react';
import { X, FileDown, Loader2, Package } from 'lucide-react';
import jsPDF from 'jspdf';
import { pdfFileName } from '../../utils/pdfStandard';

export default function ShippingLabelModal({ boxes, consignee, onClose, hideWeights = false }) {
  const [isGenerating, setIsGenerating] = useState(false);

  const generateLabels = () => {
    const allLabels = [];
    boxes.forEach(box => {
      const rangeParts = String(box.range).split('-').map(Number);
      const start = rangeParts[0];
      const end = rangeParts[1] || start;
      if (!isNaN(start)) {
        for (let i = start; i <= end; i++) {
          allLabels.push({ boxNo: i, ...box, _copy: 1 });
          allLabels.push({ boxNo: i, ...box, _copy: 2 });
        }
      }
    });
    return allLabels;
  };

  const labels = generateLabels();

  // 200mm x 100mm landscape
  const W = 200, H = 100;
  const rightW = 32;   // sağ sütun genişliği
  const leftW = W - rightW;
  const topH = 28;     // üst bant yüksekliği
  const botH = 14;     // alt bant yüksekliği
  const midH = H - topH - botH;  // 58mm

  const trToLatin = (str) => {
    if (!str) return str;
    return str
      .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
  };

  const drawLabel = (pdf, label) => {
    const groups = label.articleGroups || [];
    const gc = groups.length || 1;

    pdf.setDrawColor(0, 0, 0);

    // Dış çerçeve
    pdf.setLineWidth(0.5);
    pdf.rect(0, 0, W, H);

    // ─── ÜST BANT ───────────────────────────────
    // Alt yatay çizgi
    pdf.setLineWidth(0.5);
    pdf.line(0, topH, W, topH);
    // Sağ sütun dikey
    pdf.line(leftW, 0, leftW, H);

    // Consignee başlık
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    pdf.text('CONSIGNEE / ALICI', 3, 7);

    // Consignee isim
    const name = trToLatin((consignee.name || '---').toUpperCase());
    const addr = trToLatin((consignee.address || '').toUpperCase());
    // Müşteri adı büyük: tek satıra sığacak en büyük punto (adres varsa biraz daha küçük tavan)
    const maxNameFS = addr ? 24 : 30;
    let nameFS = maxNameFS;
    pdf.setFontSize(nameFS);
    while (nameFS > 14 && pdf.getTextWidth(name) > leftW - 6) {
      nameFS -= 1;
      pdf.setFontSize(nameFS);
    }
    const nameLines = pdf.splitTextToSize(name, leftW - 6).slice(0, 1);
    const nameY = 9 + nameFS * 0.3528;
    pdf.text(nameLines, 3, nameY);

    // Consignee adres (küçük)
    if (addr) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      const addrLines = pdf.splitTextToSize(addr, leftW - 6);
      pdf.text(addrLines.slice(0, 2), 3, nameY + 4.5);
    }

    // BOX NO (sağ üst)
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text('BOX NO', leftW + rightW / 2, 6, { align: 'center' });
    pdf.setFontSize(28);
    pdf.text(String(label.boxNo), leftW + rightW / 2, topH - 7, { align: 'center' });
    if (label.dimensions) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.text(label.dimensions, leftW + rightW / 2, topH - 1.5, { align: 'center' });
    }

    // ─── ORTA ALAN ───────────────────────────────
    // Sağ sütun: TOTAL PCS büyük alan, MADE IN TURKEY alt bantla eşit yükseklik
    const botYr = H - botH;
    // MADE IN TURKEY için çizgi — alt band başlangıcında
    pdf.setLineWidth(0.4);
    pdf.line(leftW, botYr, W, botYr);

    // TOTAL PCS — topH'dan botYr'ye kadar tüm alanın ortası
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text('TOTAL PCS', leftW + rightW / 2, topH + 7, { align: 'center' });
    pdf.setFontSize(32);
    const totalMidY = topH + (botYr - topH) / 2 + 6;
    pdf.text(String(label.totalPcs), leftW + rightW / 2, totalMidY, { align: 'center' });

    // MADE IN TURKEY — alt bantta ortalı
    pdf.setFont('helvetica', 'bolditalic');
    pdf.setFontSize(9);
    pdf.text('MADE IN TURKEY', leftW + rightW / 2, botYr + botH / 2 + 3, { align: 'center' });

    // Artikel grupları
    const colW = leftW / gc;
    groups.forEach((grp, gi) => {
      const cx = gi * colW;

      // Dikey ayırıcı
      if (gi > 0) {
        pdf.setLineWidth(0.3);
        pdf.line(cx, topH, cx, topH + midH);
      }

      let cy = topH + 4;

      // Article + Color yan yana
      const artFS = gc === 1 ? 13 : gc === 2 ? 12 : gc <= 4 ? 10 : 9;
      const colFS = gc === 1 ? 10 : gc === 2 ? 9 : 8;
      const halfW = (colW - 6) / 2;

      // Article sol
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6);
      pdf.text('ARTICLE', cx + 3, cy);
      // Color sağ
      pdf.text('COLOR', cx + 3 + halfW, cy);
      cy += 3.5;

      pdf.setFontSize(artFS);
      pdf.text(trToLatin((grp.article || '---').toUpperCase()), cx + 3, cy);
      pdf.setFont('helvetica', 'bolditalic');
      pdf.setFontSize(colFS);
      const colorLines = pdf.splitTextToSize(grp.color || '---', halfW - 2);
      pdf.text(colorLines.slice(0, 2), cx + 3 + halfW, cy);
      cy += Math.max(artFS * 0.42, colorLines.slice(0,2).length * colFS * 0.42) + 3;

      // Content başlık
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6);
      pdf.text('CONTENT', cx + 3, cy);
      cy += 3.5;

      // Items — font boyutunu item sayısına göre dinamik ayarla
      const itemCount = grp.items.length;
      const availH = topH + midH - cy - 12; // toplam çizgisi için 12mm bırak
      const lineH = itemCount > 0 ? Math.min(5.5, availH / itemCount) : 5.5;
      const itemFS = Math.max(7, Math.min(11, lineH * 1.8));
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(itemFS);
      const maxItemY = topH + midH - 11;
      grp.items.forEach(item => {
        if (cy >= maxItemY) return;
        pdf.text(`${(item.detail || '').toUpperCase()}:`, cx + 3, cy);
        pdf.text(`${item.qty} Pcs`, cx + 3 + halfW, cy);
        cy += lineH;
      });

      // Grup toplam çizgisi
      const totLineY = topH + midH - 8;
      pdf.setLineWidth(0.3);
      pdf.line(cx + 2, totLineY, cx + colW - 2, totLineY);

      // Grup toplamı
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.text('TOTAL', cx + 3, topH + midH - 3);
      const totFS = gc <= 2 ? 17 : 13;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(totFS);
      pdf.text(`${grp.qty} PCS`, cx + colW - 3, topH + midH - 2, { align: 'right' });
    });

    // ─── ALT BANT ───────────────────────────────
    const botY = H - botH;
    pdf.setLineWidth(0.5);
    pdf.line(0, botY, leftW, botY);

    // Ağırlık alanı sadece ağırlıklı çeki listesinde
    const senderX = hideWeights ? 3 : 45;
    if (!hideWeights) {
      pdf.setLineWidth(0.3);
      pdf.line(42, botY, 42, H);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.text(`NET: ${label.net} KG`, 3, botY + 5);
      pdf.text(`GRS: ${label.gross} KG`, 3, botY + 10);
    }

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text('ALFA SPOR GIYIM SAN. TIC. LTD. STI.', senderX, botY + 6);
    pdf.text('BORNOVA, IZMIR, TURKEY', senderX, botY + 11);
  };

  const downloadPDF = async () => {
    if (labels.length === 0) return;
    setIsGenerating(true);
    try {
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [W, H] });
      labels.forEach((label, i) => {
        if (i > 0) pdf.addPage([W, H], 'landscape');
        drawLabel(pdf, label);
      });
      pdf.save(pdfFileName('Koli Etiketleri'));
    } catch (e) {
      console.error(e);
      alert('PDF hatası: ' + e.message);
    } finally {
      setIsGenerating(false);
    }
  };

  // Önizleme
  const PreviewLabel = ({ label }) => {
    const groups = label.articleGroups || [];
    const gc = groups.length || 1;
    return (
      <div style={{ width: '100%', aspectRatio: '200/100', border: '2px solid #000', fontFamily: 'Arial, sans-serif', display: 'grid', gridTemplateColumns: `1fr ${rightW / W * 100}%`, backgroundColor: '#fff', color: '#000', overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateRows: `${topH}px 1fr ${botH}px`, borderRight: '2px solid #000' }}>
          <div style={{ padding: '4px 6px', borderBottom: '2px solid #000', overflow: 'hidden' }}>
            <div style={{ fontSize: 7, fontWeight: 700, marginBottom: 2 }}>CONSIGNEE / ALICI</div>
            <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.05, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{(consignee.name || '---').toUpperCase()}</div>
            <div style={{ fontSize: 8, lineHeight: 1.2, overflow: 'hidden' }}>{(consignee.address || '').toUpperCase()}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${gc}, 1fr)`, overflow: 'hidden' }}>
            {groups.map((grp, gi) => (
              <div key={gi} style={{ borderRight: gi < gc - 1 ? '1.5px solid #000' : 'none', padding: '3px 5px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 6, fontWeight: 700, color: '#555' }}>ARTICLE</div>
                <div style={{ fontSize: gc <= 2 ? 12 : 9, fontWeight: 900, lineHeight: 1 }}>{(grp.article||'').toUpperCase()}</div>
                <div style={{ fontSize: 6, fontWeight: 700, color: '#555', marginTop: 1 }}>COLOR</div>
                <div style={{ fontSize: gc <= 2 ? 10 : 8, fontWeight: 900, fontStyle: 'italic' }}>{grp.color}</div>
                <div style={{ fontSize: 6, fontWeight: 700, color: '#555', marginTop: 2 }}>CONTENT</div>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  {grp.items.map((item, ii) => (
                    <div key={ii} style={{ display: 'flex', justifyContent: 'space-between', fontSize: gc <= 2 ? 8 : 7, fontWeight: 700, borderBottom: '1px dashed #ddd' }}>
                      <span>{(item.detail||'').toUpperCase()}:</span><span>{item.qty} Pcs</span>
                    </div>
                  ))}
                </div>
                <div style={{ borderTop: '1.5px solid #000', paddingTop: 1, display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 6, fontWeight: 700 }}>TOTAL</span>
                  <span style={{ fontSize: gc <= 2 ? 12 : 9, fontWeight: 900 }}>{grp.qty} PCS</span>
                </div>
              </div>
            ))}
          </div>
          <div style={{ borderTop: '2px solid #000', display: 'flex', alignItems: 'center', padding: '0 6px', gap: 10, fontSize: 8 }}>
            {!hideWeights && <span style={{ fontWeight: 900 }}>NET: {label.net} KG</span>}
            {!hideWeights && <span style={{ fontWeight: 900 }}>GRS: {label.gross} KG</span>}
            <span style={{ fontSize: 7 }}>ALFA SPOR GIYIM — BORNOVA, IZMIR</span>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateRows: '1fr 1fr 1fr' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderBottom: '1.5px solid #000' }}>
            <div style={{ fontSize: 6, fontWeight: 700 }}>BOX NO</div>
            <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1 }}>{label.boxNo}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderBottom: '1.5px solid #000' }}>
            <div style={{ fontSize: 6, fontWeight: 700 }}>TOTAL PCS</div>
            <div style={{ fontSize: 20, fontWeight: 900, lineHeight: 1 }}>{label.totalPcs}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontSize: 7, fontWeight: 900, fontStyle: 'italic', textAlign: 'center' }}>MADE IN TURKEY</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-9999 bg-[#14213d]/95 overflow-y-auto p-4 md:p-8 no-print">
      <div className="max-w-4xl mx-auto">
        <div className="bg-white p-5 rounded-2xl shadow-xl mb-6 flex justify-between items-center sticky top-0 z-50 border border-[#e6eaf2]">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-[#14213d] text-white rounded-xl flex items-center justify-center"><Package size={20}/></div>
            <div>
              <h2 className="text-lg font-black text-[#0b0f1a] uppercase tracking-tighter leading-none">Koli Etiketleri</h2>
              <p className="text-[9px] font-bold text-[#8a93a6] uppercase tracking-widest mt-0.5">200×100mm · {labels.length / 2} koli × 2 kopya</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={downloadPDF} disabled={isGenerating}
              className="bg-[#14213d] text-white px-6 py-2.5 rounded-xl font-black text-xs uppercase shadow-lg hover:bg-[#2a437f] transition-all flex items-center gap-2 disabled:bg-[#8a93a6]">
              {isGenerating ? <Loader2 className="animate-spin" size={14}/> : <FileDown size={14}/>}
              {isGenerating ? 'Hazırlanıyor...' : 'PDF İndir'}
            </button>
            <button onClick={onClose} className="p-2.5 bg-[#f3f5fa] text-[#8a93a6] rounded-xl hover:text-red-500 transition-colors"><X size={18}/></button>
          </div>
        </div>
        <div className="space-y-2 pb-24">
          {labels.map((label, idx) => (
            <div key={idx}>
              <div className="shadow overflow-hidden"><PreviewLabel label={label}/></div>
              <div className={`text-center text-[9px] font-black uppercase tracking-widest py-1 ${label._copy === 2 ? 'bg-[#d9dfeb] text-[#5b6578] mb-6' : 'bg-[#f3f5fa] text-[#8a93a6]'}`}>
                Kopya {label._copy} / 2
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
