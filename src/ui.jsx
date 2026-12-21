const { useState, useMemo, useDeferredValue, useEffect, useRef } = React;

const DEFAULT_MASTER = {
  SS: { name: 'サイドスリップテスター', model: 'IM-2213', width: 2490, length: 570, measure: 285, cap: '', note: '踏板有効長 500mm／測定点＝踏板中心' },
  BS: { name: 'ブレーキ・スピード複合テスター', model: 'IM-2538', width: 2580, length: 650, measure: 325, cap: '', note: '本体幅2400（カバー込2580）／本体長590／ローラー軸間375' },
  HL: { name: 'ヘッドライトテスター', model: 'IM-2704', width: 740, length: 665, measure: 0, hlDist: 1000, cap: '', note: '測定点＝受光部（入口側の面）。受光部→車両先端 1000mm' },
  FF: { name: 'フルフラットフリーローラー', model: 'IM-2488', width: 2890, length: 1780, measure: 890, cap: '', note: '測定有効長 1400mm／許容WB 1,800〜3,200mm（参考条件）' },
};
const DEFAULT_LIFTS = [
  { id: 'NONE', name: 'なし', model: '', width: 0, length: 0, note: 'SS・BS・HL等のみでライン構成' },
  { id: 'MUS40UL', name: 'マルチパワーリフト', model: 'MUS40UL', width: 2255, length: 4500, note: 'ピット寸法', centerCheck: false },
  { id: 'LM7600', name: 'ライジングパワーリフト', model: 'LM7600', width: 2172, length: 1480, note: 'ピット寸法', centerCheck: true },
  { id: 'LM8334', name: '門型2柱リフト', model: 'LM8334', width: 3688, length: 1200, note: 'ベース奥行', centerCheck: true },
];
const DEFAULT_CATS = [
  { id: 'c1', name: '軽〜一般乗用車', length: 4700, foh: 950, wb: 2750, load: 1000, width: 1850, minWb: 2300, minFoh: 700 },
  { id: 'c2', name: '大型乗用・EV（シーマ・アリア級）', length: 5120, foh: 950, wb: 3050, load: 1200, width: 1900, minWb: 3050, minFoh: 950 },
  { id: 'c3', name: '1BOX・商用バン', length: 5200, foh: 1100, wb: 3100, load: 1200, width: 1900, minWb: 3100, minFoh: 1100 },
  { id: 'c4', name: '4tダンプ（標準）', length: 5500, foh: 1100, wb: 2800, load: 2000, width: 2200, minWb: 2800, minFoh: 1100 },
  { id: 'c5', name: '4tトラック・ロング（完成検査場）', length: 6180, foh: 1100, wb: 4000, load: 2000, width: 2200, minWb: 4000, minFoh: 1100 },
];
const DEFAULT_CFG = {
  D: 13000, W: 4500, mode: 'piston', maxExt: 3500,
  selectedCats: ['c1', 'c2', 'c3'], margin: 0, buffer: 100,
  ssAllow: false, perCat: true,
  liftId: 'NONE', ffOn: false,
  levelMargin: 300, wallClear: 300, minGap: 300, ssBsGap: 100, minGapV2: true, minWbOv: 2350, minFohOv: '', minPreset: 'kei', bodyClear: 300, shutterHard: false, hlPass: 'warn', okOnly: true, rangeMode: 'continuous', liftAlign: 'bs', liftAlignV2: true, dimStyle: 'center', centerSnap: 0, datumRef: 'auto', driveOnMargin: 400, ssLevelRef: 'entry', hlWallV2: true, ffDist: 1610, hlWallDist: 800, calcMode: 'verify', aisle: 600, liftHlSkip: true, hlNoStraddle: false, bsLiftOffset: '', ssBsNoWheel: false, ssBsNoWheelGap: 600, ffMode: 'fixed', ffTol: 0,
};
const STORE_KEY = 'shaken-line-layout-v1';

const EQ_STYLE = {
  SS: { fill: '#dbeafe', stroke: '#2563eb', chip: 'bg-blue-50 text-blue-700 border-blue-200' },
  BS: { fill: '#fee2e2', stroke: '#dc2626', chip: 'bg-red-50 text-red-700 border-red-200' },
  HL: { fill: '#fef3c7', stroke: '#d97706', chip: 'bg-amber-50 text-amber-700 border-amber-200' },
  FF: { fill: '#dcfce7', stroke: '#16a34a', chip: 'bg-green-50 text-green-700 border-green-200' },
  LIFT: { fill: '#ede9fe', stroke: '#7c3aed', chip: 'bg-violet-50 text-violet-700 border-violet-200' },
};
const TIER_STYLE = ['bg-emerald-600 text-white', 'bg-emerald-100 text-emerald-800', 'bg-amber-100 text-amber-800', 'bg-orange-100 text-orange-800', 'bg-red-100 text-red-700', 'bg-red-600 text-white'];
function TierBadge({ r }) {
  if (r.boxTier === undefined) return null;
  return <span className={`text-xs font-bold rounded px-2 py-0.5 ${TIER_STYLE[r.boxTier]}`}>{TIER_LABELS[r.boxTier]}</span>;
}
const TIMINGS = [
  { key: 'SS', label: 'SS測定（入口端）', need: 'SS' },
  { key: 'SSX', label: 'SS通過完了', need: 'SS' },
  { key: 'BSF', label: 'BS前輪', need: 'BS' },
  { key: 'BSR', label: 'BS後輪', need: 'BS' },
  { key: 'HL', label: 'HL測定', need: 'HL' },
  { key: 'LIFT', label: '検車時', need: 'LIFT' },
];

const fmtM = (mm, d = 2) => (mm / 1000).toFixed(d);
const eqLabel = (id, defs) => id === 'LIFT' ? (defs.LIFT ? defs.LIFT.model : 'リフト') : id;

function loadStore() {
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); return s || null; } catch (e) { return null; }
}

// ---------- 小物UI ----------
function Section({ title, children, right }) {
  return (
    <div className="border-b border-gray-200 px-4 py-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-bold tracking-wider text-gray-500">{title}</h3>{right}
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}
function Fold({ title, summary, children }) {
  return (
    <details className="group border-b border-gray-200">
      <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer select-none px-4 py-3.5 flex items-center gap-2">
        <span className="text-xs font-bold tracking-wider text-gray-500">{title}</span>
        {summary && <span className="ml-auto text-[11px] text-gray-400 truncate">{summary}</span>}
        <span className={`${summary ? '' : 'ml-auto '}text-gray-400 text-xs transition-transform group-open:rotate-180`}>▼</span>
      </summary>
      <div className="px-4 pb-4 space-y-3">{children}</div>
    </details>
  );
}
function NumField({ label, value, onChange, step = 10, min, max, unit = 'mm', hint, stepper }) {
  const bump = d => onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, (Number(value) || 0) + d)));
  return (
    <label className="block">
      <div className="flex justify-between text-xs text-gray-600 mb-1"><span>{label}</span>{hint && <span className="text-gray-400">{hint}</span>}</div>
      <div className="flex items-center gap-1">
        {stepper && <button type="button" onClick={e => { e.preventDefault(); bump(-stepper); }} className="shrink-0 h-9 w-9 rounded-lg border border-gray-300 text-gray-600 text-lg leading-none active:bg-gray-100">−</button>}
        <input type="number" className="w-full rounded border border-gray-300 px-2 py-1.5 text-base md:text-sm text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-200"
          value={value} step={step} min={min} max={max}
          onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
        {stepper && <button type="button" onClick={e => { e.preventDefault(); bump(stepper); }} className="shrink-0 h-9 w-9 rounded-lg border border-gray-300 text-gray-600 text-lg leading-none active:bg-gray-100">＋</button>}
        <span className="text-xs text-gray-400 w-7">{unit}</span>
      </div>
    </label>
  );
}
function useViewport() {
  const get = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(get);
  useEffect(() => { const f = () => setVp(get()); window.addEventListener('resize', f); window.addEventListener('orientationchange', f); return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); }; }, []);
  return vp;
}
function SliderField({ label, value, onChange, min, max, step, unit = 'mm' }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-gray-600 mb-1">
        <span>{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" className="w-20 rounded border border-gray-300 px-1.5 py-0.5 text-base md:text-xs text-right tabular-nums" value={value} step={step} min={min} max={max}
            onChange={e => onChange(Math.max(min, Math.min(max, Number(e.target.value) || 0)))} />{unit}
        </span>
      </div>
      <input type="range" className="w-full accent-gray-700" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}
function Toggle({ checked, onChange, label, sub }) {
  return (
    <label className="flex items-start gap-2 cursor-pointer select-none">
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-gray-800" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="text-sm text-gray-700 leading-snug">{label}{sub && <span className="block text-xs text-gray-400">{sub}</span>}</span>
    </label>
  );
}
function Seg({ value, onChange, options }) {
  return (
    <div className="grid rounded-md border border-gray-300 overflow-hidden text-sm" style={{ gridTemplateColumns: `repeat(${options.length},1fr)` }}>
      {options.map(o => (
        <button key={o.v} onClick={() => onChange(o.v)}
          className={`px-2 py-2 md:py-1.5 ${value === o.v ? 'bg-gray-800 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{o.label}</button>
      ))}
    </div>
  );
}

// ---------- 平面図 ----------
function Dim({ x1, x2, y, label, fs, color = '#374151', ext1, ext2 }) {
  const t = fs * 0.35;
  return (
    <g>
      {ext1 !== undefined && <line x1={x1} y1={ext1} x2={x1} y2={y + t} stroke={color} strokeWidth="0.5" vectorEffect="non-scaling-stroke" strokeDasharray="2 2" />}
      {ext2 !== undefined && <line x1={x2} y1={ext2} x2={x2} y2={y + t} stroke={color} strokeWidth="0.5" vectorEffect="non-scaling-stroke" strokeDasharray="2 2" />}
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <line x1={x1} y1={y - t} x2={x1} y2={y + t} stroke={color} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <line x1={x2} y1={y - t} x2={x2} y2={y + t} stroke={color} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {label && <text x={(x1 + x2) / 2} y={y - fs * 0.3} fontSize={fs} textAnchor="middle" fill={color}>{label}</text>}
    </g>
  );
}

// 縦置き表示（スマホ縦向き）：図面全体を -90°回転し、文字だけ正立させる
const VCtx = React.createContext(false);
function T({ x, y, vx, vy, va = 'end', textAnchor, children, ...rest }) {
  const V = React.useContext(VCtx);
  if (!V) return <text x={x} y={y} textAnchor={textAnchor} {...rest}>{children}</text>;
  const X = vx !== undefined ? vx : x, Y = vy !== undefined ? vy : y;
  return <text x={X} y={Y} transform={`rotate(90 ${X} ${Y})`} textAnchor={va} dominantBaseline="middle" {...rest}>{children}</text>;
}

function isExempt(q, rules) {
  return q.kind === 'lift' || q.id === 'FF' || (q.id === 'SS' && rules.ssAllow);
}

function PlanSVG({ an, r, cfg, timing, veh, uid, vertical }) {
  const V = !!vertical;
  const { rules, defs } = an;
  const W = cfg.W, D = cfg.D;
  const cy = W / 2;
  // 表示範囲（全タイミング・全車両で固定）
  let lo = Math.min(0, r.near), hi = Math.max(D, r.far);
  lo = Math.min(lo, -cfg.maxExt); if (cfg.mode !== 'piston') hi = Math.max(hi, D + cfg.maxExt);
  an.vehicles.forEach(v => timingsFor(r.eqs, v, rules.hlDist).forEach(t => { lo = Math.min(lo, t.tail); hi = Math.max(hi, t.tip); }));
  const pad = 500;
  const x0 = lo - pad, x1 = hi + pad;
  const vw = x1 - x0;
  const fs = vw / 70;
  const maxEqW = Math.max(W, ...r.eqs.map(q => q.width));
  const eqMaxW = Math.max(...r.eqs.map(q => q.width));
  const yTop = Math.min(0, cy - eqMaxW / 2 - fs * 3.8) - fs * 4.2;
  const yEqBot = Math.max(W, cy + maxEqW / 2);
  const yBot = yEqBot + fs * 7.6;
  const sw = (n) => ({ strokeWidth: n, vectorEffect: 'non-scaling-stroke' });

  // 延長エリア
  const extNeed = r.ext;
  const extAreas = [r.extL > 0 ? [-r.extL, 0] : null, r.extR > 0 ? [D, D + r.extR] : null].filter(Boolean);
  const extMaxes = cfg.mode === 'piston' ? [[-cfg.maxExt, 0]] : [[-cfg.maxExt, 0], [D, D + cfg.maxExt]];

  // チェーン寸法
  const dimStyle = cfg.dimStyle === 'edge' ? 'edge' : 'center';
  const chain = centerChain(r.eqs, D, r.near, r.far, dimStyle);
  const hlLastP = cfg.mode === 'piston' && (() => { const h = r.eqs.find(q => q.id === 'HL'); return h && r.eqs.every(q => q === h || q.e <= h.e); })();

  // 測定タイミング
  let tm = null, bad = [];
  if (timing && veh) {
    tm = timingsFor(r.eqs, veh, rules.hlDist).find(t => t.key === timing);
    if (tm) bad = conflicts(r.eqs, [veh], rules).filter(b => b.timing === timing);
  }
  const wheelBad = w => bad.some(b => b.wheel === w);
  const vehW = veh ? veh.width : 1900;
  const track = vehW - 260;
  const tireL = veh && veh.wb >= 3500 ? 900 : 700;

  return (
    <VCtx.Provider value={V}>
    <svg viewBox={V ? `${yTop - fs * 6} ${-x1} ${yBot - yTop + fs * 9} ${vw}` : `${x0} ${yTop} ${vw} ${yBot - yTop}`} className="w-full h-auto bg-white block" style={{ fontFamily: 'system-ui, sans-serif' }}>
      <defs>
        <pattern id={`hatch-${uid}`} patternUnits="userSpaceOnUse" width={fs * 0.9} height={fs * 0.9} patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={fs * 0.9} stroke="#f59e0b" strokeWidth={fs * 0.12} />
        </pattern>
        <pattern id={`ground-${uid}`} patternUnits="userSpaceOnUse" width={fs * 1.4} height={fs * 1.4} patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={fs * 1.4} stroke="#e5e7eb" strokeWidth={fs * 0.08} />
        </pattern>
      </defs>
      <g transform={V ? 'rotate(-90)' : undefined}>

      {/* 延長許容範囲（外構） */}
      {cfg.maxExt > 0 && extMaxes.map((m, i) => (
        <g key={'em' + i}>
          <rect x={m[0]} y={0} width={m[1] - m[0]} height={W} fill={`url(#ground-${uid})`} stroke="#9ca3af" {...sw(1)} strokeDasharray="6 4" />
          <T x={(m[0] + m[1]) / 2} y={W + fs * 1.1} va="start" fontSize={fs * 0.8} textAnchor="middle" fill="#9ca3af">延長許容 {fmtM(cfg.maxExt, 1)}m{cfg.mode !== 'piston' ? '（両側合計）' : ''}</T>
        </g>
      ))}
      {extAreas.map((a, i) => (
        <g key={'ea' + i}>
          <rect x={a[0]} y={0} width={a[1] - a[0]} height={W} fill={`url(#hatch-${uid})`} stroke="#d97706" {...sw(1.5)} />
          <rect x={a[0]} y={0} width={a[1] - a[0]} height={W} fill="#fde68a" opacity="0.25" />
        </g>
      ))}

      {/* 建屋 */}
      <rect x={0} y={0} width={D} height={W} fill="#f9fafb" stroke="#111827" {...sw(2)} />
      {cfg.mode === 'piston'
        ? <line x1={D} y1={0} x2={D} y2={W} stroke="#111827" strokeWidth={fs * 0.35} />
        : <line x1={D} y1={W * 0.1} x2={D} y2={W * 0.9} stroke="#f9fafb" {...sw(3)} />}
      <line x1={0} y1={W * 0.1} x2={0} y2={W * 0.9} stroke="#f9fafb" {...sw(3)} />
      <line x1={x0 + pad * 0.3} y1={cy} x2={x1 - pad * 0.3} y2={cy} stroke="#9ca3af" {...sw(0.8)} strokeDasharray="10 4 2 4" />
      <T x={fs * 0.4} y={fs * 1.2} vx={fs * 1.0} va="start" fontSize={fs * 0.85} fill="#6b7280">{V ? '↑ 入口' : '入口 →'}</T>
      <T x={D - fs * 0.6} y={fs * 1.2} vx={D - fs * 1.0} va="start" fontSize={fs * 0.85} fill="#6b7280" textAnchor="end">{cfg.mode === 'piston' ? '奥壁' : (V ? '↑ 出口' : '出口 →')}</T>

      {/* バッファゾーン */}
      {r.eqs.map(q => {
        const ex = isExempt(q, rules);
        return (
          <rect key={'z' + q.id} x={q.s - rules.buffer} y={cy - q.width / 2 - fs * 0.25} width={q.e - q.s + 2 * rules.buffer} height={q.width + fs * 0.5}
            fill={ex ? 'none' : EQ_STYLE[q.id].stroke} fillOpacity={ex ? 0 : 0.08} stroke={EQ_STYLE[q.id].stroke} {...sw(1)} strokeDasharray="4 3" opacity={ex ? 0.5 : 0.9} />
        );
      })}

      {/* 機器 */}
      {r.eqs.map(q => {
        const st = EQ_STYLE[q.id];
        const over = q.width > W || q.s < -0.5 || q.e > D + 0.5;
        return (
          <g key={q.id}>
            {q.id === 'HL' && <line x1={q.s} y1={0} x2={q.s} y2={W} stroke={st.stroke} {...sw(0.8)} strokeDasharray="2 3" opacity="0.6" />}
            <line x1={eqCenter(q)} y1={cy - q.width / 2 - fs * 0.35} x2={eqCenter(q)} y2={cy + q.width / 2 + fs * 0.35} stroke={st.stroke} {...sw(1)} strokeDasharray="8 3 2 3" opacity="0.75" />
            <line x1={eqCenter(q) - fs * 0.3} y1={cy - q.width / 2 - fs * 0.35} x2={eqCenter(q) + fs * 0.3} y2={cy - q.width / 2 - fs * 0.35} stroke={st.stroke} {...sw(1.2)} />
            <rect x={q.s} y={cy - q.width / 2} width={q.length} height={q.width} fill={st.fill} stroke={over ? '#dc2626' : st.stroke} {...sw(over ? 2.5 : 1.5)} />
            {q.id === 'HL' && <line x1={q.s} y1={cy - q.width / 2} x2={q.s} y2={cy + q.width / 2} stroke={st.stroke} {...sw(3)} />}
            <T x={q.s + q.length / 2} y={cy - q.width / 2 - fs * 0.45} vy={cy} va="middle" fontSize={fs * 0.95} fontWeight="700" textAnchor="middle" fill={st.stroke}>{eqLabel(q.id, defs)}</T>
            {isExempt(q, rules) && <T x={q.s + q.length / 2} y={cy + q.width / 2 + fs * 0.95} vy={cy + q.width / 2 + fs * 0.4} va="start" fontSize={fs * 0.7} textAnchor="middle" fill={st.stroke}>乗入可</T>}
          </g>
        );
      })}

      {/* 連続レンジ：非測定輪の位置帯（MIN〜MAXの全車両） */}
      {tm && rules.rangeMode !== 'discrete' && an.vehicles.length > 1 && (() => {
        const p = r.eqs.find(q => q.id === tm.eq); if (!p) return null;
        const per = an.vehicles.map(v => timingsFor([p], v, rules.hlDist).find(t => t.key === tm.key)).filter(Boolean);
        const bandBad = conflicts(r.eqs, an.vehicles, rules).filter(x => x.timing === tm.key);
        return tm.nm.map(w => {
          const lo = Math.min(...per.map(t => t[w])), hi = Math.max(...per.map(t => t[w]));
          const isBad = bandBad.some(x => x.wheel === w);
          const col = isBad ? '#dc2626' : '#16a34a';
          return (
            <g key={'band' + w}>
              <rect x={lo - 120} y={cy - vehW / 2 - fs * 0.3} width={hi - lo + 240} height={vehW + fs * 0.6} fill={col} opacity="0.12" stroke={col} {...sw(1)} strokeDasharray="5 3" />
              <T x={(lo + hi) / 2} y={cy + vehW / 2 + fs * 0.75} vy={cy + vehW / 2 + fs * 0.4} va="start" fontSize={fs * 0.62} textAnchor="middle" fill={col}>{w === 'fw' ? '前輪' : '後輪'}の全車レンジ {Math.round(hi - lo).toLocaleString()}</T>
            </g>
          );
        });
      })()}

      {/* 測定タイミングの車両 */}
      {tm && (
        <g>
          <rect x={tm.tail} y={cy - vehW / 2} width={tm.tip - tm.tail} height={vehW} rx={fs * 0.6} fill="#3b82f6" fillOpacity="0.12" stroke="#2563eb" {...sw(1.5)} />
          <path d={`M ${tm.tip - fs * 1.4} ${cy - fs * 0.6} L ${tm.tip - fs * 0.4} ${cy} L ${tm.tip - fs * 1.4} ${cy + fs * 0.6}`} fill="none" stroke="#2563eb" {...sw(1.5)} />
          {['fw', 'rw'].map(w => {
            const x = tm[w];
            const measured = tm.exitOnly ? w === 'fw' : !tm.nm.includes(w);
            const refOnly = tm.exitOnly && w === 'rw';
            const col = refOnly ? '#9ca3af' : measured ? '#ea580c' : (wheelBad(w) ? '#dc2626' : '#16a34a');
            return (
              <g key={w}>
                {[-1, 1].map(sg => <rect key={sg} x={x - tireL / 2} y={cy + sg * track / 2 - 130} width={tireL} height={260} rx="60" fill={col} />)}
                <line x1={x} y1={cy - vehW / 2 - fs * 0.4} x2={x} y2={yEqBot + fs * 0.2} stroke={col} {...sw(1.2)} strokeDasharray="3 2" />
                <T x={x} y={cy - vehW / 2 - fs * 0.7} vy={cy - vehW / 2 - fs * 0.3} va="end" fontSize={fs * 0.8} textAnchor="middle" fill={col} fontWeight="700">
                  {w === 'fw' ? '前輪' : '後輪'}{refOnly ? '(参考)' : measured ? (tm.exitOnly ? '(SS通過)' : '(測定)') : (wheelBad(w) ? '✕干渉' : '○')}
                </T>
              </g>
            );
          })}
          {tm.key === 'LIFT' && (
            <g>
              <line x1={tm.center} y1={cy - vehW / 2 - fs * 0.2} x2={tm.center} y2={cy + vehW / 2 + fs * 0.2} stroke="#7c3aed" {...sw(1.5)} strokeDasharray="8 3 2 3" />
              <T x={tm.center} y={cy + fs * 0.3} vy={cy + vehW / 2 - fs * 0.2} va="end" fontSize={fs * 0.75} textAnchor="middle" fill="#7c3aed" fontWeight="700">リフト中心</T>
            </g>
          )}
          {tm.key === 'HL' && (() => {
            const hl = r.eqs.find(q => q.id === 'HL');
            const face = hl.s + hl.measure;
            return <Dim x1={tm.tip} x2={face} y={cy + vehW / 2 + fs * 1.4} fs={fs * 0.75} color="#d97706" label={`${rules.hlDist}`} />;
          })()}
          {(() => {
            const yC = Math.min(-fs * 0.9, cy - Math.max(vehW, eqMaxW) / 2 - fs * 2.9); // 機器名ラベル・FF寸法・建屋線より上へ逃がす
            const fc = D - tm.tip, rc = tm.tail;
            const fCol = fc < rules.bodyClear ? '#dc2626' : '#0f766e';
            const rCol = rc < rules.bodyClear ? (cfg.shutterHard ? '#dc2626' : '#d97706') : '#0f766e';
            return (
              <g>
                {fc > 0 && <Dim x1={tm.tip} x2={D} y={yC} fs={fs * 0.7} color={fCol} label={`${Math.round(fc)}`} />}
                {fc <= 0 && <T x={tm.tip} y={yC} va="end" fontSize={fs * 0.7} fill={fCol} textAnchor="end">先端 {Math.round(-fc)} 超過</T>}
                {rc > 0 && <Dim x1={0} x2={tm.tail} y={yC} fs={fs * 0.7} color={rCol} label={`${Math.round(rc)}`} />}
                {rc <= 0 && <T x={tm.tail} y={yC} va="end" fontSize={fs * 0.7} fill={rCol}>後端 {Math.round(-rc)} はみ出し</T>}
              </g>
            );
          })()}
          <Dim x1={tm.rw} x2={tm.fw} y={cy + Math.max(vehW / 2 + fs * 1.4, eqMaxW / 2 + fs * 1.9) + (tm.key === 'HL' ? fs * 1.5 : 0)} fs={fs * 0.75} color="#2563eb" label={`WB ${veh.wb}`} />
        </g>
      )}

      {/* SS–BS 離隔の明示 */}
      {r.eqs.slice(1).map((q, i) => {
        const p = r.eqs[i];
        const pair = (p.id === 'SS' && q.id === 'BS') || (p.id === 'BS' && q.id === 'SS');
        if (!pair) return null;
        const g = Math.round(q.s - p.e);
        const yC = cy + Math.max(p.width, q.width) / 2 + fs * 0.9;
        const xm = (p.e + q.s) / 2;
        return (
          <g key={'gap' + i}>
            <rect x={p.e} y={cy - Math.min(p.width, q.width) / 2} width={Math.max(g, 1)} height={Math.min(p.width, q.width)} fill="#0ea5e9" opacity="0.35" />
            <line x1={p.e} y1={cy} x2={p.e} y2={yC + fs * 0.3} stroke="#0284c7" {...sw(0.8)} />
            <line x1={q.s} y1={cy} x2={q.s} y2={yC + fs * 0.3} stroke="#0284c7" {...sw(0.8)} />
            <line x1={p.e - fs * 1.2} y1={yC} x2={q.s + fs * 1.2} y2={yC} stroke="#0284c7" {...sw(1)} />
            <path d={`M ${p.e - fs * 0.6} ${yC - fs * 0.25} L ${p.e} ${yC} L ${p.e - fs * 0.6} ${yC + fs * 0.25} M ${q.s + fs * 0.6} ${yC - fs * 0.25} L ${q.s} ${yC} L ${q.s + fs * 0.6} ${yC + fs * 0.25}`} fill="none" stroke="#0284c7" {...sw(1)} />
            <T x={q.s + fs * 1.4} y={yC + fs * 0.3} vx={(p.e + q.s) / 2} vy={yC + fs * 0.4} va="start" fontSize={fs * 0.8} fontWeight="700" fill="#0284c7">{g}{V ? '' : '（SS–BS離隔）'}</T>
          </g>
        );
      })}

      {/* BS芯〜FF前端 */}
      {(() => {
        const ff = r.eqs.find(q => q.id === 'FF'), bs = r.eqs.find(q => q.id === 'BS');
        if (!ff || !bs) return null;
        const bc = bs.s + bs.measure, d = Math.round(bc - ff.e);
        const yF = cy - Math.max(ff.width, bs.width) / 2 - fs * 1.7;
        return (
          <g>
            <line x1={bc} y1={cy - bs.width / 2} x2={bc} y2={cy + bs.width / 2} stroke="#dc2626" {...sw(1)} strokeDasharray="6 2 2 2" />
            <Dim x1={ff.e} x2={bc} y={yF} fs={fs * 0.75} color="#15803d" label={`BS芯〜FF前端 ${d.toLocaleString()}（芯々 ${Math.round(bc - eqCenter(ff)).toLocaleString()}）`} ext1={cy - ff.width / 2} ext2={cy - bs.width / 2} />
          </g>
        );
      })()}

      {/* 奥壁〜HL芯（ピストン型・HL最後尾） */}
      {(() => {
        if (cfg.mode !== 'piston' || cfg.dimStyle !== 'edge') return null; // 芯々表示ではチェーン寸法の最後尾に含まれる
        const hl = r.eqs.find(q => q.id === 'HL');
        if (!hl || !r.eqs.every(q => q === hl || q.e <= hl.e)) return null;
        const hc = hl.s + hl.length / 2, d = Math.round(D - hc);
        // 測定タイミング表示中は WB寸法線・チェーン寸法と重ならないよう建屋内の右上（「奥壁」表記の下）へ
        const yH = tm ? fs * 2.6 : Math.max(cy + hl.width / 2 + fs * 1.6, W - fs * 1.1); // 測定タイミング表示中はWB寸法線と重ならないよう建屋下へ
        const col = d < (cfg.hlWallDist || 0) ? '#dc2626' : '#b45309';
        return (
          <g>
            <Dim x1={hc} x2={D} y={yH} fs={fs * 0.72} color={col} ext1={cy} />
            <T x={D - fs * 0.35} y={yH - fs * 0.35} va="end" fontSize={fs * 0.72} textAnchor="end" fill={col}>HL芯〜奥壁 {d.toLocaleString()}</T>
          </g>
        );
      })()}

      {/* 寸法線 */}
      <Dim x1={0} x2={D} y={yTop + fs * 1.6} fs={fs * 0.9} label={`有効奥行き ${D.toLocaleString()}`} ext1={0} ext2={0} />
      {chain.segs.map((sg, i) => {
        if (sg.len < 1) return null;
        const isHlWall = dimStyle === 'center' && hlLastP && i === chain.segs.length - 1;
        const col = isHlWall ? '#b45309' : (dimStyle === 'center' ? '#374151' : '#6b7280');
        const lab = isHlWall ? `HL芯〜奥壁 ${sg.len.toLocaleString()}` : (sg.len >= fs * 2.6 ? sg.len.toLocaleString() : '');
        return <Dim key={'c' + i} x1={sg.a} x2={sg.b} y={yEqBot + fs * 1.9} fs={fs * 0.65} color={col} label={lab} />;
      })}
      <T x={Math.min(0, r.near)} y={yEqBot + fs * 1.9 + fs * 0.85} vx={Math.min(0, r.near) - fs * 1.2} vy={yEqBot + fs * 1.2} va="start" fontSize={fs * 0.55} fill="#9ca3af">{dimStyle === 'center' ? '主寸法：芯々（CAD基準）' : '主寸法：縁間（施工・ピット確認）'}</T>
      <Dim x1={r.near} x2={r.far} y={yEqBot + fs * 4.0} fs={fs * 0.85} color="#111827" label={`必要水平範囲 ${Math.round(r.total).toLocaleString()}`} ext1={yEqBot} ext2={yEqBot} />
      {extAreas.map((a, i) => <Dim key={'ed' + i} x1={a[0]} x2={a[1]} y={yEqBot + fs * 6.3} fs={fs * 0.85} color="#b45309" label={`土間延長 +${Math.round(a[1] - a[0]).toLocaleString()}`} />)}
      </g>
    </svg>
    </VCtx.Provider>
  );
}

// ---------- 配置案：選択チップ ----------
const TIER_BAR = ['bg-emerald-600', 'bg-emerald-400', 'bg-amber-400', 'bg-orange-400', 'bg-red-400', 'bg-red-600'];
function shortTag(t) {
  return t.replace('・変則案', '').replace('最小延長・省スペース案', '最小延長').replace('案', '').replace('現場定石（王道）', '現場定石').replace('（参考・NG）', '（NG）');
}
function PlanPicker({ picks, selKey, onSelect, an, isOk }) {
  return (
    <div className="-mx-3 sm:mx-0 overflow-x-auto overscroll-x-contain snap-x snap-mandatory">
      <div className="flex gap-2 px-3 sm:px-0 pb-1">
        {picks.map(p => {
          const r = p.r, sel = p.r.key === selKey, ok = isOk(r), rank = an.results.indexOf(r) + 1;
          return (
            <button key={r.key} onClick={() => onSelect(r.key)}
              className={`snap-start shrink-0 w-[150px] text-left rounded-xl border bg-white overflow-hidden transition ${sel ? 'border-gray-900 ring-2 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
              <div className={`h-1.5 ${an.reverse ? 'bg-gray-800' : TIER_BAR[r.boxTier] || 'bg-gray-300'}`} />
              <div className="px-2.5 py-2 space-y-1.5">
                <div className="flex items-center gap-1 text-[11px]">
                  <span className="text-gray-400 tabular-nums">#{rank}</span>
                  <span className="font-semibold text-gray-700 truncate">{shortTag(an.reverse && p.tags[0] === '最小延長・省スペース案' ? '最小建屋' : p.tags[0])}</span>
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {r.order.map(id => <span key={id} className={`rounded border px-1 text-[10px] font-bold leading-4 ${EQ_STYLE[id].chip}`}>{id === 'LIFT' ? 'LIFT' : id}</span>)}
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-base font-bold tabular-nums">{fmtM(an.reverse ? r.D : r.total)}<span className="text-[11px] font-normal text-gray-500">m</span></span>
                  <span className={`text-[11px] font-bold ${!ok ? 'text-red-600' : an.reverse || r.ext <= 0.5 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {!ok ? 'NG' : an.reverse ? '最小箱' : r.ext > 0.5 ? `延長+${fmtM(r.ext, 1)}` : '収まる'}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 必要奥行きと建屋の比較バー
function DepthBar({ r, cfg, ok }) {
  const D = cfg.D, tot = r.total, ext = Math.max(0, r.ext);
  const scale = Math.max(D + ext, tot, 1);
  const inside = Math.min(tot, D);
  return (
    <div className="space-y-1">
      <div className="relative h-3 rounded-full bg-gray-100 overflow-hidden">
        <div className="absolute inset-y-0 left-0 bg-gray-300" style={{ width: `${D / scale * 100}%` }} />
        <div className={`absolute inset-y-0 ${ext > 0.5 ? 'left-0' : 'right-auto'} ${ok ? 'bg-sky-600' : 'bg-red-500'}`} style={{ left: ext > 0.5 ? 0 : `${(D - inside) / scale * 100}%`, width: `${Math.min(tot, scale) / scale * 100}%`, opacity: 0.85 }} />
        {ext > 0.5 && <div className="absolute inset-y-0 bg-amber-400" style={{ left: 0, width: `${ext / scale * 100}%` }} />}
      </div>
      <div className="flex justify-between text-[11px] text-gray-500 tabular-nums">
        <span><span className="inline-block w-2 h-2 rounded-sm bg-sky-600 align-middle mr-1" />必要 {fmtM(tot)}m</span>
        {ext > 0.5 && <span className="text-amber-700"><span className="inline-block w-2 h-2 rounded-sm bg-amber-400 align-middle mr-1" />はみ出し {fmtM(ext, 1)}m</span>}
        <span><span className="inline-block w-2 h-2 rounded-sm bg-gray-300 align-middle mr-1" />建屋 {fmtM(D)}m</span>
      </div>
    </div>
  );
}

function Acc({ title, sub, children, open }) {
  return (
    <details className="group border-t border-gray-100" open={open}>
      <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer select-none px-4 py-3 flex items-center gap-2 text-sm">
        <span className="font-semibold text-gray-700">{title}</span>
        {sub && <span className="ml-auto text-xs text-gray-400 truncate">{sub}</span>}
        <span className={`${sub ? '' : 'ml-auto '}text-gray-400 text-xs transition-transform group-open:rotate-180`}>▼</span>
      </summary>
      <div className="px-4 pb-4 text-xs text-gray-600 space-y-2 leading-relaxed">{children}</div>
    </details>
  );
}

// ---------- 配置案：詳細 ----------
function PlanDetail({ pick, an, cfg, rank, loadIssues, onApply, royalR, orient, setOrient, autoVertical }) {
  const loadNg = loadIssues.length > 0;
  const r = pick.r;
  const [timing, setTiming] = useState('');
  const [vehId, setVehId] = useState('ENV');
  const [datum, setDatum] = useState(cfg.datumRef === 'entry' || (cfg.datumRef !== 'wall' && cfg.mode === 'through') ? 'entry' : 'wall');
  const veh = an.vehicles.find(v => v.id === vehId) || an.vehicles[0];
  const allBad = useMemo(() => conflicts(r.eqs, an.vehicles, an.rules), [r, an]);
  const vertical = orient === 'v' || (orient !== 'h' && autoVertical);
  const scRef = useRef(null);
  useEffect(() => {
    const el = scRef.current; if (!el || vertical || el.scrollWidth <= el.clientWidth + 2) return;
    const svg = el.querySelector('svg'); if (!svg) return;
    const vb = svg.viewBox.baseVal;
    const lo = Math.min(...r.eqs.map(q => q.s)), hi = Math.max(...r.eqs.map(q => q.e));
    el.scrollLeft = Math.max(0, ((lo + hi) / 2 - vb.x) / vb.width * el.scrollWidth - el.clientWidth / 2);
  }, [r, vertical]);
  const ok = r.ok && !loadNg;
  const warn = ok && r.warn;
  const toneCls = { royal: 'bg-gray-800 text-white', best: 'bg-emerald-600 text-white', alt: 'bg-amber-500 text-white', other: 'bg-gray-200 text-gray-700' }[pick.tone];
  const gaps = r.eqs.slice(1).map((q, i) => Math.round(q.s - r.eqs[i].e));
  const ngReasons = [];
  if (!r.fitOk) ngReasons.push(r.fitNg || '機器が建屋の有効奥行きを超過');
  if (!r.extOk) ngReasons.push(`許容土間延長を超過：必要延長 ${Math.round(r.ext).toLocaleString()}mm ＞ 許容 ${cfg.maxExt.toLocaleString()}mm（${Math.round(r.ext - cfg.maxExt).toLocaleString()}mm超過）`);
  if (!r.widthOk) {
    const wid = Object.keys(an.defs).find(k => an.defs[k].width === an.maxWidth);
    ngReasons.push(`機器幅が有効幅を超過：${eqLabel(wid, an.defs)} 幅 ${an.maxWidth.toLocaleString()}mm ＞ 有効幅 ${cfg.W.toLocaleString()}mm（${(an.maxWidth - cfg.W).toLocaleString()}mm不足）`);
  }
  loadIssues.forEach(li => ngReasons.push(`輪荷重超過：必要 ${li.need.toLocaleString()}kg ＞ ${li.k} 許容 ${li.cap.toLocaleString()}kg（${(li.need - li.cap).toLocaleString()}kg超過）`));
  r.body.ng.forEach(m => ngReasons.push(m));
  const expl = explainPlan(r, an, cfg, royalR);
  const timings = TIMINGS.filter(t => r.eqs.some(q => q.id === t.need && (t.key !== 'LIFT' || q.centerCheck)));
  const shortT = { SS: 'SS入口', SSX: 'SS通過', BSF: 'BS前輪', BSR: 'BS後輪', HL: 'HL', LIFT: '検車' };

  // 結論（ひと目で分かる見出し）
  let head, headCls, sub;
  if (an.reverse) { head = `必要最小の箱 ${fmtM(r.D, 2)} × ${fmtM(r.W, 2)} m`; headCls = 'text-gray-900'; sub = `延長0で機器と測定車両の車輪が建屋内に収まる最小寸法`; }
  else if (!ok) { head = '✕ この並びは成立しません'; headCls = 'text-red-700'; sub = ngReasons[0] || ''; }
  else if (r.ext > 0.5) { head = `土間延長 +${fmtM(r.ext, 1)} m が必要`; headCls = 'text-amber-700'; sub = `必要奥行き ${fmtM(r.total)} m（建屋 ${fmtM(cfg.D)} m）・工事目安 約${r.area.toFixed(1)}㎡`; }
  else { head = `✓ 建屋に収まります`; headCls = 'text-emerald-700'; sub = `必要奥行き ${fmtM(r.total)} m・余裕 ${fmtM(cfg.D - r.total)} m`; }

  const chips = [];
  if (r.body.hlFlag) chips.push(['HL要確認', 'bg-amber-50 text-amber-700 ring-amber-200']);
  if (r.body.minRear < cfg.bodyClear - 0.5) chips.push([r.body.minRear < 0 ? `後端はみ出し ${Math.round(-r.body.minRear).toLocaleString()}` : `後端離隔 ${Math.round(r.body.minRear)}`, cfg.shutterHard ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-700 ring-amber-200']);
  if (r.body.minFront < cfg.bodyClear - 0.5) chips.push([`先端離隔 ${Math.round(r.body.minFront)}`, cfg.mode === 'piston' || cfg.shutterHard ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-700 ring-amber-200']);
  if (r.snapFailed) chips.push(['丸め不可（厳密値）', 'bg-gray-50 text-gray-600 ring-gray-200']);

  return (
    <div className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${ok ? 'border-gray-200' : 'border-red-200'}`}>
      {/* 見出し */}
      <div className="px-4 pt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-gray-400 tabular-nums">#{rank}</span>
        {!an.reverse && <TierBadge r={r} />}
        {pick.tags.map(t => <span key={t} className={`text-xs font-semibold rounded px-2 py-0.5 ${toneCls}`}>{an.reverse && t === '最小延長・省スペース案' ? '最小建屋案' : t}</span>)}
        <span className={`ml-auto text-xs font-bold rounded-full px-3 py-1 ring-1 ${!ok ? 'bg-red-50 text-red-700 ring-red-200' : warn ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200'}`}>{!ok ? 'NG' : warn ? '警告あり' : 'OK'}</span>
      </div>
      <div className="px-4 pt-2">
        <div className={`text-xl sm:text-2xl font-bold ${headCls}`}>{head}</div>
        <div className="text-xs text-gray-500 mt-0.5 tabular-nums">{sub}</div>
      </div>
      {!an.reverse && <div className="px-4 pt-3"><DepthBar r={r} cfg={cfg} ok={ok} /></div>}
      <div className="px-4 pt-3 flex flex-wrap items-center gap-1 text-sm">
        <span className="text-xs text-gray-400 mr-0.5">入口</span>
        {r.order.map((id, i) => (
          <React.Fragment key={id}>
            {i > 0 && <span className="text-gray-300">→</span>}
            <span className={`rounded border px-2 py-0.5 font-semibold ${EQ_STYLE[id].chip}`}>{eqLabel(id, an.defs)}</span>
          </React.Fragment>
        ))}
        <span className="text-xs text-gray-400 ml-0.5">{cfg.mode === 'piston' ? '奥壁' : '出口'}</span>
      </div>
      {chips.length > 0 && <div className="px-4 pt-2 flex flex-wrap gap-1.5">{chips.map(([t, c]) => <span key={t} className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ring-1 tabular-nums ${c}`}>{t}</span>)}</div>}
      {expl.length > 0 && <div className="px-4 pt-2 text-xs text-gray-600 leading-relaxed">{expl[0]}</div>}

      {ok ? (
        <>
          {/* 図面ツールバー */}
          <div className="px-4 pt-3 space-y-2">
            <div className="-mx-4 px-4 overflow-x-auto">
              <div className="flex gap-1 w-max">
                <button onClick={() => setTiming('')} className={`text-xs rounded-full border px-3 py-1.5 min-h-[34px] ${!timing ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-600 border-gray-300'}`}>配置のみ</button>
                {timings.map(t => {
                  const tBad = allBad.filter(b => b.timing === t.key).length;
                  return (
                    <button key={t.key} onClick={() => setTiming(timing === t.key ? '' : t.key)} title={t.label}
                      className={`text-xs rounded-full border px-3 py-1.5 min-h-[34px] flex items-center gap-1.5 whitespace-nowrap ${timing === t.key ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-700 border-gray-300'}`}>
                      <span className={`inline-block h-1.5 w-1.5 rounded-full ${tBad ? 'bg-red-500' : 'bg-emerald-500'}`} />{shortT[t.key] || t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex rounded-full border border-gray-300 overflow-hidden text-xs">
                {[['ENV', '最大車両']].concat(an.minVeh ? [['MIN', '最小車両']] : []).map(([id, lb]) => (
                  <button key={id} onClick={() => setVehId(id)} className={`px-3 py-1.5 min-h-[32px] ${vehId === id ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{lb}</button>
                ))}
              </div>
              {an.vehicles.length > 2 && (
                <select className="text-base md:text-xs border border-gray-300 rounded-full px-2 py-1 min-h-[32px] max-w-[9.5rem]" value={['ENV', 'MIN'].includes(vehId) ? '' : vehId} onChange={e => setVehId(e.target.value || 'ENV')}>
                  <option value="">個別車種…</option>
                  {an.vehicles.filter(v => !['ENV', 'MIN'].includes(v.id)).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              )}
              <div className="ml-auto flex rounded-full border border-gray-300 overflow-hidden text-xs" title="図面の向き">
                {[['auto', '自動'], ['h', '横'], ['v', '縦']].map(([k, lb]) => (
                  <button key={k} onClick={() => setOrient(k)} className={`px-2.5 py-1.5 min-h-[32px] ${orient === k ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{lb}</button>
                ))}
              </div>
            </div>
            {timing && <div className="text-[11px] text-gray-500">{(TIMINGS.find(t => t.key === timing) || {}).label}：<span className="text-orange-600 font-semibold">橙＝測定輪</span>・<span className="text-emerald-600 font-semibold">緑＝非干渉</span>・<span className="text-red-600 font-semibold">赤＝干渉</span>（表示車両 {veh.name}）</div>}
          </div>
          {/* 図面 */}
          <div ref={scRef} className={`pt-2 ${vertical ? '' : 'overflow-x-auto overscroll-x-contain'}`}>
            <div className={vertical ? 'mx-auto max-w-[520px] px-1' : 'min-w-[680px] lg:min-w-0 px-2'}><PlanSVG an={an} r={r} cfg={cfg} timing={timing} veh={veh} uid={r.key} vertical={vertical} /></div>
          </div>
          {!vertical && <div className="lg:hidden px-4 text-[11px] text-gray-400">← 図面は横にスクロールできます →</div>}
        </>
      ) : (
        <div className="px-4 pt-3">
          <ul className="text-xs text-red-700 space-y-1 list-disc pl-5 tabular-nums">{ngReasons.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </div>
      )}

      <div className="mt-3">
        {an.reverse && (
          <Acc title="必要最小の箱の内訳" open>
            <div className="grid grid-cols-2 gap-2">
              <Metric label="必要最小の箱（延長0）" value={`${fmtM(r.D, 2)} × ${fmtM(r.W, 2)} m`} />
              <Metric label={cfg.mode === 'through' ? '車体全体（前後端）まで' : '車体（後端）までシャッター内'} value={`${fmtM(r.dBody)} m`} />
              <Metric label="機器本体のみ（参考）" value={`${fmtM(r.dEq)} m`} />
              <Metric label={cfg.mode === 'through' ? '↑の場合の前後合計の水平土間' : '↑の場合の入口側土間'} value={`+${fmtM(Math.max(0, r.levelD - r.dEq), 1)} m`} accent="text-amber-600" />
            </div>
            {onApply && <button onClick={() => onApply(r)} className="w-full sm:w-auto rounded-lg bg-gray-800 text-white text-sm px-4 py-2.5">この寸法（{r.D.toLocaleString()} × {r.W.toLocaleString()}）で検証モードへ</button>}
          </Acc>
        )}
        {ok && (
          <Acc title="寸法・墨出し" sub="芯々寸法・縁間・墨出し位置">
            <div className="text-gray-700">
              <div className="font-semibold mb-0.5">芯々寸法（入口から）</div>
              {(() => {
                const ch = centerChain(r.eqs, cfg.D, Math.max(0, r.near), Math.min(cfg.D, r.far), 'center');
                const nm = x => { if (x === 0) return '入口'; if (x === Math.round(cfg.D)) return cfg.mode === 'piston' ? '奥壁' : '出口'; const q = r.eqs.find(q => Math.round(eqCenter(q)) === x); return q ? `${eqLabel(q.id, an.defs)}芯` : ''; };
                return <div className="grid grid-cols-[1fr_auto] gap-x-3 tabular-nums">{ch.segs.map((sg, i) => <React.Fragment key={i}><span>{nm(sg.a)} 〜 {nm(sg.b)}</span><span className="text-right font-semibold">{sg.len.toLocaleString()}</span></React.Fragment>)}</div>;
              })()}
            </div>
            <div className="text-gray-500">縁間（参考）：{gaps.map((g, i) => <span key={i} className={`tabular-nums ${['SS-BS', 'BS-SS'].includes(r.order[i] + '-' + r.order[i + 1]) ? 'text-sky-700' : ''}`}>{i > 0 && '・'}{eqLabel(r.order[i], an.defs)}–{eqLabel(r.order[i + 1], an.defs)} {g.toLocaleString()}</span>)} mm</div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="font-semibold text-gray-700">墨出し</span>
                <span className="inline-flex rounded-full border border-gray-300 overflow-hidden">
                  {[['wall', cfg.mode === 'piston' ? '奥壁基準' : '出口基準'], ['entry', '入口基準']].map(([k, lb]) => (
                    <button key={k} onClick={() => setDatum(k)} className={`px-2.5 py-1 ${datum === k ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{lb}</button>
                  ))}
                </span>
                {r.snapApplied && <span className="text-emerald-700">芯 {cfg.centerSnap}mm丸め済</span>}
              </div>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 tabular-nums">
                {(datum === 'wall' ? r.eqs.slice().reverse() : r.eqs).map(q => { const c = Math.round(eqCenter(q)); return <React.Fragment key={q.id}><span>{eqLabel(q.id, an.defs)}芯</span><span className="font-semibold">{datum === 'wall' ? `D − ${(Math.round(cfg.D) - c).toLocaleString()}` : c.toLocaleString()} mm</span></React.Fragment>; })}
              </div>
            </div>
          </Acc>
        )}
        <Acc title="判定の詳細" sub={ok ? (warn ? '警告あり' : '問題なし') : 'NG'}>
          {expl.length > 1 && <div className="text-gray-700">{expl.slice(1).map((t, i) => <div key={i}>{t}</div>)}</div>}
          {!an.reverse && <div className="grid grid-cols-2 gap-2">
            <Metric label="必要奥行き合計" value={`${fmtM(r.total)} m`} />
            <Metric label="必要水平土間延長" value={r.ext > 0 ? `+${fmtM(r.ext, 1)} m` : '±0.0 m'} accent={r.ext > 0 ? (r.extOk ? 'text-amber-600' : 'text-red-600') : 'text-emerald-600'} />
            <Metric label="土間工事 目安面積" value={r.ext > 0 ? `約 ${r.area.toFixed(1)} ㎡` : '—'} />
            <Metric label="建屋内の余裕" value={r.ext > 0 ? '—' : `${fmtM(cfg.D - r.total)} m`} />
          </div>}
          <div className="tabular-nums">先端↔{cfg.mode === 'piston' ? '奥壁' : '出口'} 最小 {Math.round(r.body.minFront).toLocaleString()} mm ／ 後端↔入口シャッター（SS入口端含む） 最小 {r.body.minRear < 0 ? `−${Math.round(-r.body.minRear).toLocaleString()}（はみ出し）` : Math.round(r.body.minRear).toLocaleString()} mm（基準 {cfg.bodyClear} mm）</div>
          {ok && ngReasons.length === 0 && r.body.warns.length === 0 && <div className="text-emerald-700">警告はありません。</div>}
          {r.body.warns.length > 0 && <ul className="list-disc pl-5 text-amber-700">{r.body.warns.map((m, i) => <li key={i}>{m}</li>)}</ul>}
          {ok && ngReasons.length > 0 && <ul className="list-disc pl-5 text-red-700">{ngReasons.map((m, i) => <li key={i}>{m}</li>)}</ul>}
          <div className={allBad.length ? 'text-red-600' : 'text-emerald-700'}>{allBad.length === 0 ? (an.rules.rangeMode !== 'discrete' ? `非測定輪の干渉なし（全車レンジ WB ${Math.min(...an.vehicles.map(v => v.wb)).toLocaleString()}〜${Math.max(...an.vehicles.map(v => v.wb)).toLocaleString()}・中間車両も保証）` : `非測定輪の干渉なし（判定車両 ${an.vehicles.length}台）`) : `干渉 ${allBad.length}件`}</div>
          <div className="text-gray-400">配置探索：{r.dir === 'exact' ? '厳密探索（差分制約）' : (r.dir && r.dir.startsWith('rev') ? '奥側から詰め' : '入口側から詰め')}{r.hlSlid ? '＋HL奥寄せ' : ''}{r.liftAlign === 'center' ? '＋リフトBS〜HL中央' : r.liftAlign === 'hlSync' ? '＋リフトHL測定位置一致' : r.liftSlid ? '＋リフトBS寄せ' : ''}{r.truncated ? '（探索上限で打切り・準最適の可能性）' : ''}</div>
        </Acc>
      </div>
    </div>
  );
}

function Metric({ label, value, accent = 'text-gray-900' }) {
  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className={`text-base font-bold tabular-nums ${accent}`}>{value}</div>
    </div>
  );
}

// ---------- マスタ編集 ----------
function MasterEditor({ master, setMaster, lifts, setLifts, cats, setCats, onReset }) {
  const upd = (k, f, v) => setMaster({ ...master, [k]: { ...master[k], [f]: v } });
  const updL = (i, f, v) => setLifts(lifts.map((l, j) => j === i ? { ...l, [f]: v } : l));
  const updC = (i, f, v) => setCats(cats.map((c, j) => j === i ? { ...c, [f]: v } : c));
  const inp = (val, on, w = 'w-16') => <input type="number" className={`${w} rounded border border-gray-300 px-1 py-0.5 text-xs text-right tabular-nums`} value={val} onChange={e => on(e.target.value === '' ? '' : Number(e.target.value))} />;
  return (
    <div className="space-y-4 text-xs">
      <div>
        <div className="font-semibold text-gray-600 mb-1">検査機器（mm）</div>
        <table className="w-full">
          <thead><tr className="text-gray-400"><th className="text-left font-normal">機器</th><th className="font-normal">幅</th><th className="font-normal">長さ</th><th className="font-normal">測定点</th><th className="font-normal">許容輪重kg</th></tr></thead>
          <tbody>
            {Object.keys(master).map(k => (
              <tr key={k} className="align-top">
                <td className="py-1 pr-1"><div className="font-semibold">{k}</div><div className="text-gray-400">{master[k].model}</div></td>
                <td className="py-1">{inp(master[k].width, v => upd(k, 'width', v))}</td>
                <td className="py-1">{inp(master[k].length, v => upd(k, 'length', v))}</td>
                <td className="py-1">{inp(master[k].measure, v => upd(k, 'measure', v), 'w-14')}</td>
                <td className="py-1">{inp(master[k].cap, v => upd(k, 'cap', v), 'w-14')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-2 mt-1"><span className="text-gray-500">HL 受光部→車両先端</span>{inp(master.HL.hlDist, v => upd('HL', 'hlDist', v))}<span>mm</span></div>
        <p className="text-gray-400 mt-1">測定点＝機器の入口側端からの距離（SS:踏板中心／BS:ローラー中心／HL:受光部）。許容輪重は空欄で判定なし。</p>
      </div>
      <div>
        <div className="font-semibold text-gray-600 mb-1">検車装置（mm）</div>
        <p className="text-gray-400 mb-1">「検車時判定」ON：リフト中心から前後にWB/2ずつ振り分けた前後輪が他機器の禁止ゾーンに入らないか判定（LM8334・LM7600）。ドライブオン式（MUS40UL）はOFF。</p>
        {lifts.map((l, i) => l.id === 'NONE' ? null : (
          <div key={l.id} className="flex flex-wrap items-center gap-1 py-0.5"><span className="w-20 truncate">{l.model}</span>幅{inp(l.width, v => updL(i, 'width', v))}長{inp(l.length, v => updL(i, 'length', v))}
            <label className="flex items-center gap-1 ml-1"><input type="checkbox" className="accent-gray-800" checked={l.centerCheck !== undefined ? !!l.centerCheck : l.model !== 'MUS40UL'} onChange={e => updL(i, 'centerCheck', e.target.checked)} />検車時判定</label></div>
        ))}
      </div>
      <div>
        <div className="font-semibold text-gray-600 mb-1">車両カテゴリ（mm／kg）</div>
        {cats.map((c, i) => (
          <div key={c.id} className="py-1 border-b border-gray-100">
            <div className="text-gray-700">{c.name}</div>
            <div className="flex flex-wrap gap-x-2 gap-y-1 mt-0.5">
              <span>全長{inp(c.length, v => updC(i, 'length', v), 'w-14')}</span>
              <span>FOH{inp(c.foh, v => updC(i, 'foh', v), 'w-12')}</span>
              <span>WB{inp(c.wb, v => updC(i, 'wb', v), 'w-14')}</span>
              <span>輪重{inp(c.load, v => updC(i, 'load', v), 'w-12')}</span>
              <span>全幅{inp(c.width, v => updC(i, 'width', v), 'w-12')}</span>
              <span className="text-sky-700">最小WB{inp(c.minWb, v => updC(i, 'minWb', v), 'w-14')}</span>
              <span className="text-sky-700">最小FOH{inp(c.minFoh, v => updC(i, 'minFoh', v), 'w-12')}</span>
            </div>
          </div>
        ))}
        <p className="text-gray-400 mt-1">全幅は平面図の車両シルエット描画用。最小WB・最小FOHは最小車両（MIN）の自動抽出に使用。</p>
      </div>
      <button onClick={onReset} className="w-full rounded border border-gray-300 py-1.5 text-gray-600 hover:bg-gray-50">マスタ・設定を初期値に戻す</button>
    </div>
  );
}

// ---------- アプリ ----------
function App() {
  const stored = loadStore();
  const [cfg, setCfg] = useState(() => {
    if (!stored) return DEFAULT_CFG;
    const sc = stored.cfg || {};
    const c = { ...DEFAULT_CFG, ...sc };
    // 初期値変更の移行（保存データ側に移行済みフラグがない場合のみ）
    if (!sc.minGapV2) c.minGap = DEFAULT_CFG.minGap;           // 0→300
    if (!sc.hlWallV2) c.hlWallDist = DEFAULT_CFG.hlWallDist;   // 900→800
    if (!sc.liftAlignV2) c.liftAlign = DEFAULT_CFG.liftAlign;  // 中央寄せ→BS寄せ
    c.minGapV2 = c.hlWallV2 = c.liftAlignV2 = true;
    return c;
  });
  const [master, setMaster] = useState(stored && stored.master ? stored.master : DEFAULT_MASTER);
  const [lifts, setLifts] = useState(stored && stored.lifts ? stored.lifts : DEFAULT_LIFTS);
  const [cats, setCats] = useState(stored && stored.cats ? stored.cats.map(c => ({ ...(DEFAULT_CATS.find(d => d.id === c.id) || {}), ...c })) : DEFAULT_CATS);
  const [mobileTab, setMobileTab] = useState('result');
  const [pinned, setPinned] = useState([]);
  const [selKey, setSelKey] = useState('');
  const [orient, setOrient] = useState('auto');
  const set = (k, v) => setCfg(c => ({ ...c, [k]: v }));

  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify({ cfg, master, lifts, cats })); } catch (e) { } }, [cfg, master, lifts, cats]);

  const input = useMemo(() => {
    const num = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' && v ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, (a === 'cap' || typeof b !== 'number') ? b : Number(b) || 0])) : v]));
    return { ...cfg, master: num(master), lifts, cats };
  }, [cfg, master, lifts, cats]);
  const deferred = useDeferredValue(input);
  const an = useMemo(() => deferred.calcMode === 'reverse' ? reverseAnalyze(deferred) : analyze(deferred), [deferred]);
  const isRev = !!an.reverse;
  const cardCfg = r => isRev ? { ...cfg, D: r.D, W: r.W, maxExt: 0 } : cfg;
  const applyToVerify = r => { setCfg(c => ({ ...c, calcMode: 'verify', D: r.D, W: r.W })); setPinned(ps => ps.includes(r.key) ? ps : ps.concat([r.key])); setSelKey(r.key); setMobileTab('result'); };
  const stale = deferred !== input;
  const env = an.envelope;
  const loadIssues = env ? Object.keys(master).filter(k => master[k].cap !== '' && Number(master[k].cap) > 0 && Number(master[k].cap) < env.load && (k !== 'FF' || cfg.ffOn)).map(k => ({ k, cap: Number(master[k].cap), need: env.load })) : [];
  const isOk = r => r.ok && !loadIssues.length;
  const okList = an.error ? [] : an.results.filter(isOk);
  const okOnly = cfg.okOnly !== false;
  const basePicks = an.error ? [] : (okOnly && okList.length ? pickPatterns(an, okList) : pickPatterns(an));
  let picks = basePicks.concat(an.error ? [] : pinned.map(k => an.results.find(r => r.key === k)).filter(r => r && !basePicks.some(p => p.r.key === r.key)).map(r => ({ r, tags: ['指定案'], tone: 'other' })));
  basePicks.forEach(p => { if (pinned.includes(p.r.key) && !p.tags.includes('指定案')) p.tags.push('指定案'); });
  const togglePin = k => setPinned(ps => ps.includes(k) ? ps.filter(x => x !== k) : ps.concat([k]));
  const royalR = an.error ? null : an.results.find(r => r.key === an.royal);
  const royalTag = r => !isOk(r) ? '現場定石（参考・NG）' : (r.ext > 0.5 ? `現場定石（＋${fmtM(r.ext, 1)}m延長）` : '現場定石（王道）');
  // 現場定石（王道）は参照枠として常に1枚（成立案のみ表示ONでも）
  if (royalR) {
    const ex = picks.find(p => p.r.key === royalR.key);
    if (ex) ex.tags = ex.tags.map(t => t === '王道配置案' ? royalTag(royalR) : t);
    else picks.push({ r: royalR, tags: [royalTag(royalR)], tone: 'royal' });
    picks.sort((a, b) => an.results.indexOf(a.r) - an.results.indexOf(b.r));
  }
  const tableRows = an.error ? [] : (okOnly ? okList : an.results);
  const toggleCat = id => set('selectedCats', cfg.selectedCats.includes(id) ? cfg.selectedCats.filter(x => x !== id) : cfg.selectedCats.concat([id]));
  const reset = () => { setCfg(DEFAULT_CFG); setMaster(DEFAULT_MASTER); setLifts(DEFAULT_LIFTS); setCats(DEFAULT_CATS); };

  const settingsPanel = (
    <>
          <Section title="① 計算モード・建屋">
            <Seg value={cfg.calcMode} onChange={v => set('calcMode', v)} options={[{ v: 'verify', label: '検証（寸法→判定）' }, { v: 'reverse', label: '逆算（条件→箱）' }]} />
            <p className="text-[11px] text-gray-400 -mt-1">{cfg.calcMode === 'reverse' ? '機器と対象車両から、延長0で収まる必要最小の建屋寸法を算出' : '建屋寸法を入力し、収まるか・土間延長を判定'}</p>
            {cfg.calcMode === 'reverse' ? (
              <NumField label="左右の通路・メンテ余裕（片側）" value={cfg.aisle} onChange={v => set('aisle', v)} step={50} hint="目安 500〜600" />
            ) : (<>
              <NumField label="有効奥行き" value={cfg.D} onChange={v => set('D', v)} step={50} stepper={100} hint="実績 12925" />
              <NumField label="有効幅" value={cfg.W} onChange={v => set('W', v)} step={50} stepper={100} />
            </>)}
            <div><div className="text-xs text-gray-600 mb-1">搬入形式</div>
              <Seg value={cfg.mode} onChange={v => set('mode', v)} options={[{ v: 'piston', label: 'ピストン型' }, { v: 'through', label: '通り抜け型' }]} />
              <p className="text-[11px] text-gray-400 mt-1">{cfg.mode === 'piston' ? '機器は建屋内・奥壁基準。不足分は入口側へ土間延長' : '機器は建屋内。不足分は入口側／出口側へ最小になるよう土間延長'}</p>
            </div>
            {cfg.calcMode !== 'reverse' && <SliderField label="水平土間の最大許容延長" value={cfg.maxExt} onChange={v => set('maxExt', v)} min={0} max={5000} step={50} />}
          </Section>
          <Section title="② 検査機器">
            <label className="block"><div className="text-xs text-gray-600 mb-1">検車装置</div>
              <select className="w-full rounded border border-gray-300 px-2 py-2 text-base md:text-sm" value={cfg.liftId} onChange={e => set('liftId', e.target.value)}>
                {lifts.map(l => <option key={l.id} value={l.id}>{l.id === 'NONE' ? 'なし' : `${l.name}（${l.model}）${l.width}×${l.length}`}</option>)}
              </select>
            </label>
            <Toggle checked={cfg.ffOn} onChange={v => set('ffOn', v)} label="フルフラットフリーローラー（FF）を設置" sub={`IM-2488 ${master.FF.width}×${master.FF.length}／BSの後方（入口側）に配置`} />
          </Section>
          <Section title="③ 対象車両">
            <div className="space-y-2">
              {cats.map(c => (
                <Toggle key={c.id} checked={cfg.selectedCats.includes(c.id)} onChange={() => toggleCat(c.id)} label={c.name} sub={`全長${c.length} / FOH${c.foh} / WB${c.wb} / ${c.load}kg`} />
              ))}
            </div>
            {env && <div className="text-xs text-gray-500 tabular-nums">最大車両：WB <b className="text-gray-800">{env.wb.toLocaleString()}</b> / FOH <b className="text-gray-800">{env.foh.toLocaleString()}</b> / 全長 {env.length.toLocaleString()} / {env.load.toLocaleString()}kg</div>}
            {!an.error && (
              <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-xs space-y-2">
                <div className="font-semibold text-sky-800">最小ホイールベース（干渉チェック下限）</div>
                <div className="space-y-1">
                  {[['kei', '一般的な軽自動車', '2,350'], ['twin', '超小型車／スズキ・ツイン級', '1,800'], ['auto', '選択カテゴリから自動抽出', an.minVeh && cfg.minPreset === 'auto' ? an.minVeh.wb.toLocaleString() : ''], ['custom', 'カスタム入力', ''], ['none', 'チェックなし（最大車両のみで判定）', '']].map(([v, lb, val]) => (
                    <label key={v} className="flex items-center gap-2 cursor-pointer py-0.5">
                      <input type="radio" name="minPreset" className="h-4 w-4 accent-sky-700" checked={cfg.minPreset === v} onChange={() => set('minPreset', v)} />
                      <span className="text-gray-700">{lb}</span>{val && <span className="ml-auto tabular-nums text-sky-700">{val} mm</span>}
                    </label>
                  ))}
                </div>
                {cfg.minPreset === 'custom' && (
                  <label className="flex items-center gap-2"><span className="text-gray-600 w-16 shrink-0 whitespace-nowrap">最小WB</span>
                    <input type="number" step={10} className="w-full rounded border border-sky-300 bg-white px-1.5 py-1 text-base md:text-xs text-right tabular-nums" value={cfg.minWbOv} onChange={e => set('minWbOv', e.target.value === '' ? '' : Number(e.target.value))} /><span>mm</span></label>
                )}
                {cfg.minPreset !== 'none' && an.minVeh && (
                  <>
                    <label className="flex items-center gap-2"><span className="text-gray-600 w-16 shrink-0 whitespace-nowrap">最小FOH</span>
                      <input type="number" step={10} placeholder={`自動 ${an.minVeh.autoFoh}`} className="w-full rounded border border-sky-300 bg-white px-1.5 py-1 text-base md:text-xs text-right tabular-nums" value={cfg.minFohOv} onChange={e => set('minFohOv', e.target.value === '' ? '' : Number(e.target.value))} /><span>mm</span></label>
                    <div className="text-sky-700 font-semibold">適用中：最小WB {an.minVeh.wb.toLocaleString()} / FOH {an.minVeh.foh.toLocaleString()} mm</div>
                    <div className="text-gray-500">最大・最小の両方で干渉なしのときのみOK。FOH空欄は選択カテゴリから自動。</div>
                  </>
                )}
                {cfg.minPreset === 'none' && <div className="text-amber-700">最小車両での干渉判定を行いません。</div>}
              </div>
            )}
          </Section>

          <div className="px-4 pt-4 pb-1 text-[11px] font-bold tracking-wider text-gray-400">詳細設定（タップで開く）</div>
          <Fold title="機器の離隔・寸法" summary={`SS–BS ${cfg.ssBsGap}／その他 ${cfg.minGap}${cfg.ffOn ? `／FF ${cfg.ffDist}` : ''}`}>
            <NumField label="SS–BS 連続配置時の最小離隔" value={cfg.ssBsGap} onChange={v => set('ssBsGap', v)} step={10} hint="ローラー接触防止・特例優先" />
            {(() => { const half = master.SS.length / 2 + master.BS.length / 2; return (
              <div className="-mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                <span>（＝SS芯〜BS芯 最小 {Math.round(half + Number(cfg.ssBsGap || 0)).toLocaleString()} mm）</span>
                {[710, 800, 1000].map(c => <button key={c} onClick={() => set('ssBsGap', Math.round(c - half))} className={`rounded border px-2 py-1 ${Math.round(half + Number(cfg.ssBsGap || 0)) === c ? 'bg-gray-800 text-white border-gray-800' : 'border-gray-300 hover:bg-gray-50'}`}>芯々{c.toLocaleString()}</button>)}
              </div>); })()}
            <NumField label="その他の機器間 最小離隔" value={cfg.minGap} onChange={v => set('minGap', v)} step={10} hint="リフト・FF等／ピット・施工余裕" />
            <p className="text-[11px] text-gray-400 -mt-1">SS–BSが隣り合う場合はSS–BSの値のみを適用（その他の値より小さくても可）。その他の機器間の目安は 250〜500mm。</p>
            {(() => { const l = lifts.find(x => x.id === cfg.liftId); const cc = l && l.id !== 'NONE' && (l.centerCheck !== undefined ? !!l.centerCheck : l.model !== 'MUS40UL'); return cc ? (
              <label className="block">
                <div className="flex justify-between text-xs text-gray-600 mb-1"><span>BS→リフト時：BS前端〜後輪芯の最小距離</span><span className="text-gray-400">目安 100〜150</span></div>
                <div className="flex items-center gap-1">
                  <input type="number" step={10} placeholder={`空欄＝バッファ ${cfg.buffer}`} className="w-full rounded border border-gray-300 px-2 py-1.5 text-base md:text-sm text-right tabular-nums" value={cfg.bsLiftOffset} onChange={e => set('bsLiftOffset', e.target.value === '' ? '' : Number(e.target.value))} />
                  <span className="text-xs text-gray-400 w-7">mm</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">（＝BS芯〜リフト芯 最小 {env ? Math.round(master.BS.length / 2 + (cfg.bsLiftOffset === '' || cfg.bsLiftOffset === undefined ? Number(cfg.buffer) : Number(cfg.bsLiftOffset)) + env.wb / 2).toLocaleString() : '—'} mm・最大WB {env ? env.wb.toLocaleString() : '—'}）</p>
                <p className="text-[11px] text-gray-400 mt-1">BSの直後にリフトを置く並びで、最大車両の検車時後輪芯をBS前端＋この距離以上に（他の並びは自由）。</p>
              </label>) : null; })()}
            {(() => { const l = lifts.find(x => x.id === cfg.liftId); const cc = l && l.id !== 'NONE' && (l.centerCheck !== undefined ? !!l.centerCheck : l.model !== 'MUS40UL'); return cc ? (
              <div><div className="text-xs text-gray-600 mb-1">リフト配置の寄せ方</div>
                <Seg value={cfg.liftAlign || 'bs'} onChange={v => set('liftAlign', v)} options={[{ v: 'bs', label: 'BS寄せ（初期）' }, { v: 'center', label: 'BS〜HL中央' }, { v: 'hlSync', label: 'HL測定位置一致' }]} />
                <p className="text-[11px] text-gray-400 mt-1">{{ bs: 'BS前端＋上の距離まで最大車両の検車時後輪芯を寄せる（初期値）', center: 'BS終端とHL始端の中点にリフト中心を合わせる（実CADに近い）', hlSync: '検車時の車両先端（リフト中心＋WB/2＋FOH）をHL受光部−測定距離に合わせる' }[cfg.liftAlign || 'bs']}。必要奥行きは変えない範囲で調整（範囲外は端に寄せる）。</p>
              </div>) : null; })()}
            {(() => { const l = lifts.find(x => x.id === cfg.liftId); const dOn = l && l.id !== 'NONE' && !(l.centerCheck !== undefined ? !!l.centerCheck : l.model !== 'MUS40UL'); return dOn ? (
              <div>
                <NumField label="ドライブオン式リフトの前後余裕" value={cfg.driveOnMargin} onChange={v => set('driveOnMargin', v)} step={50} hint="目安 300〜500" />
                <p className="text-[11px] text-gray-400 mt-1">リフト前後（BS–リフト・リフト–HL等）の最小離隔に「その他の機器間」の代わりに適用。リフトが車長より長いときは自動でBS側が入口側へ押し出される。</p>
              </div>) : null; })()}
            {cfg.mode === 'piston' && <NumField label="奥壁〜HL芯（HL最後尾・回り込み）" value={cfg.hlWallDist} onChange={v => set('hlWallDist', v)} step={50} hint="目安 800〜1,250" />}
            {cfg.ffOn && <>
              <NumField label="BS芯〜FF前端の距離" value={cfg.ffDist} onChange={v => set('ffDist', v)} hint="仕様図 AOA425-01" />
              <p className="text-[11px] text-gray-500 -mt-1">（＝FF芯〜BS芯 {Math.round(Number(cfg.ffDist || 0) + master.FF.length / 2).toLocaleString()} mm）</p>
              <div className="flex flex-wrap gap-1.5 -mt-1">
                {[[1610, '1,610：仕様図AOA425-01'], [1580, '1,580：CAD実績（680+900）']].map(([v, lb]) => (
                  <button key={v} onClick={() => set('ffDist', v)} className={`text-xs rounded border px-2.5 py-1.5 ${Number(cfg.ffDist) === v ? 'bg-gray-800 text-white border-gray-800' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>{lb}</button>
                ))}
              </div>
              <Seg value={cfg.ffMode || 'fixed'} onChange={v => set('ffMode', v)} options={[{ v: 'fixed', label: `固定（${Number(cfg.ffDist || 0).toLocaleString()}mmちょうど）` }, { v: 'min', label: '以上（下限のみ）' }]} />
              {(cfg.ffMode || 'fixed') === 'fixed' && <NumField label="固定時の許容誤差（±）" value={cfg.ffTol} onChange={v => set('ffTol', v)} step={5} hint="初期 0" />}
            </>}
          </Fold>
          <Fold title="図面・寸法表示" summary={`${(cfg.dimStyle || 'center') === 'center' ? '芯々' : '縁間'}・丸め${Number(cfg.centerSnap) ? cfg.centerSnap + 'mm' : 'なし'}`}>
            <div><div className="text-xs text-gray-600 mb-1">主寸法線</div>
              <Seg value={cfg.dimStyle || 'center'} onChange={v => set('dimStyle', v)} options={[{ v: 'center', label: '芯々（CAD標準）' }, { v: 'edge', label: '縁間' }]} />
            </div>
            <div><div className="text-xs text-gray-600 mb-1">芯座標の丸め（{cfg.mode === 'piston' ? '奥壁基準' : '入口基準'}）</div>
              <Seg value={Number(cfg.centerSnap) || 0} onChange={v => set('centerSnap', v)} options={[{ v: 0, label: 'なし' }, { v: 5, label: '5mm' }, { v: 10, label: '10mm' }, { v: 50, label: '50mm' }]} />
              <p className="text-[11px] text-gray-400 mt-1">干渉なし・隣接ルール維持・延長を増やさない範囲で各機器芯を丸め（FF固定時はBSと一体移動）。丸められない案は厳密値のまま注記。逆算モードは厳密値。</p>
            </div>
          </Fold>
          <Fold title="車両マージン・離隔バッファ" summary={`マージン${cfg.margin ? '+' + cfg.margin : '0'}／バッファ${cfg.buffer}`}>
            <div><div className="text-xs text-gray-600 mb-1">将来・他社車マージン（WB・FOHに加算）</div>
              <Seg value={cfg.margin} onChange={v => set('margin', v)} options={[0, 100, 200, 300].map(v => ({ v, label: v ? `+${v}` : '0' }))} />
            </div>
            <SliderField label="非測定輪・離隔バッファ" value={cfg.buffer} onChange={v => set('buffer', v)} min={0} max={300} step={10} />
            {env && (
              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-xs">
                <div className="font-semibold text-gray-600 mb-1">計算用『最大検査車両』</div>
                <div className="grid grid-cols-2 gap-y-0.5 tabular-nums">
                  <span className="text-gray-500">WB</span><span className="text-right font-semibold">{env.wb.toLocaleString()} mm</span>
                  <span className="text-gray-500">FOH</span><span className="text-right font-semibold">{env.foh.toLocaleString()} mm</span>
                  <span className="text-gray-500">全長（包絡）</span><span className="text-right font-semibold">{env.length.toLocaleString()} mm</span>
                  <span className="text-gray-500">必要輪荷重</span><span className="text-right font-semibold">{env.load.toLocaleString()} kg</span>
                </div>
              </div>
            )}
          </Fold>
          <Fold title="ローカルルール（特例）" summary={cfg.ssAllow ? 'SS踏み許容' : 'SS踏み禁止'}>
            <Toggle checked={cfg.ssAllow} onChange={v => set('ssAllow', v)} label="測定中に非測定輪がSSに乗ることを許容する" sub="OFF＝禁止（初期値）" />
          </Fold>
          <Fold title="詳細設定" summary={`車体離隔 ${cfg.bodyClear}／土間余裕 ${cfg.levelMargin}`}>
            <Toggle checked={cfg.perCat} onChange={v => set('perCat', v)} label="選択カテゴリ全車種でも個別に干渉判定" sub="包絡車両だけでは短WB車の車輪が機器に乗るケースを見落とすため推奨" />
            <Toggle checked={cfg.shutterHard} onChange={v => set('shutterHard', v)} label="シャッター内に車体全体を収める（離隔不足はNG）" sub="OFF時は警告表示のみ（シャッター開放で測定する運用）" />
            <div><div className="text-xs text-gray-600 mb-1">HL位置を車両が通過する案の扱い</div>
              <Seg value={cfg.hlPass} onChange={v => set('hlPass', v)} options={[{ v: 'warn', label: '要確認' }, { v: 'ng', label: 'NG' }, { v: 'ignore', label: '退避OK' }]} />
              <p className="text-[11px] text-gray-400 mt-1">HL先頭・中間、通り抜け型、測定中に車体がHL上に掛かる案が対象。「退避OK」はレール退避スペース確保済みとして判定しない。</p>
            </div>
            <p className="text-xs text-gray-500">※FFは常時通過・乗入可（干渉判定の対象外）</p>
            <Toggle checked={!!cfg.hlNoStraddle} onChange={v => set('hlNoStraddle', v)} label="HL測定時にBSを跨がない（全車両の後輪をBSより前へ出す）" sub="比較用。BSがHLより入口側の並びのみ。OFF＝従来どおりコンパクト配置を許容" />
            <div><div className="text-xs text-gray-600 mb-1">水平土間の入口基準（SS）</div>
              <Seg value={cfg.ssLevelRef || 'entry'} onChange={v => set('ssLevelRef', v)} options={[{ v: 'entry', label: 'SS乗り入れ開始（厳密）' }, { v: 'center', label: 'SS中心（実務CAD）' }]} />
              <p className="text-[11px] text-gray-400 mt-1">{(cfg.ssLevelRef || 'entry') === 'entry' ? '前輪がSS入口端に乗った時点の後輪−土間余裕まで水平。後端シャッター判定にもこの時点を含める。' : '前輪がSS中心の時点の後輪−土間余裕まで水平（SS芯〜土間先端＝WB＋余裕＋…の実CAD基準に相当）。後端シャッター判定はSS中心基準。'}</p>
            </div>
            <div><div className="text-xs text-gray-600 mb-1">車両範囲の判定</div>
              <Seg value={cfg.rangeMode || 'continuous'} onChange={v => set('rangeMode', v)} options={[{ v: 'continuous', label: '連続レンジ保証（推奨）' }, { v: 'discrete', label: '登録車両のみ' }]} />
              <p className="text-[11px] text-gray-400 mt-1">{(cfg.rangeMode || 'continuous') === 'continuous' ? 'MIN〜MAXの中間の車両（WB・FOH）も全車非干渉。各測定時の非測定輪の位置帯ごと相手機器の片側へ逃がす。' : '登録車両ごとに個別判定（中間WBの車両が機器に乗る死角が残る可能性あり）。'}</p>
            </div>
            <Toggle checked={!!cfg.ssBsNoWheel} onChange={v => set('ssBsNoWheel', v)} label="非測定輪をSS–BSの狭い隙間に落とす配置を避ける" sub="ON：SS–BSが隣り合う場合、隙間を閾値未満に保ち、どの測定時も非測定輪を隙間に置かない（素直な前出し案を優先）" />
            {cfg.ssBsNoWheel && <NumField label="SS–BS「狭い隙間」の閾値" value={cfg.ssBsNoWheelGap} onChange={v => set('ssBsNoWheelGap', v)} step={50} hint="目安 600" />}
            <Toggle checked={cfg.liftHlSkip !== false} onChange={v => set('liftHlSkip', v)} label="検車時（リフトアップ時）にHLの退避を許容（HLとの干渉判定を除外）" sub="LM7600・LM8334の検車時のみ。機器間の最小離隔は維持" />
            <div className="grid grid-cols-2 gap-2">
              <NumField label="土間 前後余裕" value={cfg.levelMargin} onChange={v => set('levelMargin', v)} hint="輪心から" />
              <NumField label="機器↔奥壁 離隔" value={cfg.wallClear} onChange={v => set('wallClear', v)} hint="ピストン型" />
              <NumField label="車体↔壁・シャッター" value={cfg.bodyClear} onChange={v => set('bodyClear', v)} hint="300〜500" />
            </div>
          </Fold>
          <Fold title="実機寸法マスタ（編集）" summary="機器・リフト・車両">
            <MasterEditor master={master} setMaster={setMaster} lifts={lifts} setLifts={setLifts} cats={cats} setCats={setCats} onReset={reset} />
          </Fold>
    </>
  );
  const okCount = an.error ? 0 : okList.length;
  const vp = useViewport();
  const isDesk = vp.w >= 768;                       // サイドバー常時表示
  const isLand = vp.w > vp.h && vp.h < 560;         // 横長スマホ（横向き）
  const autoVertical = vp.w < 640 && vp.h > vp.w;   // 縦長スマホ → 図面を縦置き
  const sel = picks.find(p => p.r.key === selKey) || picks[0];
  const go = tab => { setMobileTab(tab); window.scrollTo(0, 0); };
  const showPlan = k => { if (!basePicks.some(p => p.r.key === k) && !(royalR && royalR.key === k) && !pinned.includes(k)) setPinned(ps => ps.concat([k])); setSelKey(k); go('result'); };
  const summaryLine = `${isRev ? '逆算' : `${fmtM(cfg.D, 1)}×${fmtM(cfg.W, 1)}m`}・${cfg.mode === 'piston' ? 'ピストン' : '通り抜け'}・${cfg.liftId === 'NONE' ? '検車なし' : (lifts.find(l => l.id === cfg.liftId) || {}).model || cfg.liftId}${cfg.ffOn ? '・FF' : ''}・${cfg.selectedCats.length}車種`;

  const statusBar = !an.error && an.results.length > 0 && (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
      <span>並び順 <b className="tabular-nums text-gray-900">{an.results.length}</b> 通りを探索</span>
      <span className={okList.length ? 'text-emerald-700' : 'text-red-600'}>成立 <b className="tabular-nums">{okList.length}</b> 通り</span>
      <span>最短 <b className="tabular-nums text-gray-900">{fmtM(Math.min(...an.results.map(r => r.total)))} m</b></span>
      {!an.widthOk && <span className="text-red-600">最大機器幅 {an.maxWidth.toLocaleString()}mm が有効幅超過</span>}
      {loadIssues.length > 0 && <span className="text-red-600">輪荷重 {env.load}kg が {loadIssues.map(l => l.k).join('・')} の許容超過</span>}
      <label className="ml-auto flex items-center gap-1.5 cursor-pointer select-none"><input type="checkbox" className="h-4 w-4 accent-gray-800" checked={okOnly} onChange={e => set('okOnly', e.target.checked)} />成立案のみ</label>
    </div>
  );

  const revCard = isRev && an.results.length > 0 && (() => {
    const b = an.results[0];
    return (
      <div className="rounded-2xl border-2 border-gray-800 bg-white px-4 sm:px-6 py-4 space-y-3">
        <div className="text-xs font-bold text-gray-500">必要最小の箱（建屋）寸法 ── 土間延長 0・機器と車輪が建屋内{an.hard ? '・車体全体もシャッター内' : ''}</div>
        <div className="text-2xl sm:text-3xl font-bold tabular-nums">奥行き {(Math.ceil(b.D / 100) / 10).toFixed(1)} m <span className="text-gray-400 font-normal">×</span> 幅 {(Math.ceil(b.W / 100) / 10).toFixed(1)} m</div>
        <div className="text-xs text-gray-500 tabular-nums">（{b.D.toLocaleString()} × {b.W.toLocaleString()} mm）並び順：{b.order.map(id => eqLabel(id, an.defs)).join(' → ')}{!b.ok && <span className="text-red-600 ml-2">※成立条件を満たす案がありません</span>}</div>
        <div className="grid sm:grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2"><div className="text-gray-500">{cfg.mode === 'through' ? '車体全体（前後端）までシャッター内' : '車体（後端）までシャッター内'}{an.hard ? '（＝採用値）' : ''}</div><div className="text-base font-bold tabular-nums">奥行き {fmtM(b.dBody, 2)} m</div></div>
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2"><div className="text-amber-700">機器本体のみ建屋内（参考・シャッター開放）</div><div className="text-base font-bold tabular-nums">奥行き {fmtM(b.dEq, 2)} m <span className="text-xs font-normal text-amber-700">＋{cfg.mode === 'through' ? '前後合計の水平土間' : '入口側水平土間'} {fmtM(Math.max(0, b.levelD - b.dEq), 2)} m</span></div></div>
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2"><div className="text-gray-500">推奨最小幅の内訳</div><div className="text-base font-bold tabular-nums">{an.baseW.toLocaleString()} ＋ {an.aisle}×2 = {an.minW.toLocaleString()} mm</div></div>
        </div>
        <button onClick={() => applyToVerify(b)} className="w-full sm:w-auto rounded-lg bg-gray-800 text-white text-sm px-4 py-2.5">この寸法で検証モードへ</button>
      </div>
    );
  })();

  const rankingTable = !an.error && an.results.length > 0 && (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="px-4 py-3 flex items-center gap-2 border-b border-gray-100">
        <span className="text-sm font-semibold">全順列ランキング</span>
        <span className="text-xs text-gray-400">（{okOnly ? `成立 ${okList.length} / ` : ''}{an.results.length}通り）</span>
        <span className="ml-auto text-[11px] text-gray-400">行をタップで図面表示</span>
      </div>
      <ul className="divide-y divide-gray-100">
        {tableRows.map(r => { const i = an.results.indexOf(r); const okk = r.ok && !loadIssues.length; const cur = sel && sel.r.key === r.key; return (
          <li key={r.key}>
            <button onClick={() => showPlan(r.key)} className={`w-full text-left px-4 py-2.5 flex items-center gap-3 ${cur ? 'bg-gray-100' : 'hover:bg-gray-50'}`}>
              <span className="w-6 text-xs text-gray-400 tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap gap-0.5">{r.order.map(id => <span key={id} className={`rounded border px-1 text-[10px] font-bold leading-4 ${EQ_STYLE[id].chip}`}>{eqLabel(id, an.defs)}</span>)}{r.key === an.royal && <span className="text-[10px] text-gray-500 ml-1">現場定石</span>}</span>
                <span className="block mt-0.5 text-[11px] text-gray-500 tabular-nums">{isRev ? `機器のみ ${fmtM(r.dEq)}m・車体込み ${fmtM(r.dBody)}m` : (r.ext > 0 ? `延長 +${fmtM(r.ext, 1)}m・約${r.area.toFixed(1)}㎡` : '延長なし')}{!isRev && <span className="ml-1.5"><TierBadge r={r} /></span>}</span>
              </span>
              <span className="text-right shrink-0">
                <span className="block text-sm font-bold tabular-nums">{fmtM(isRev ? r.D : r.total)}<span className="text-[11px] font-normal text-gray-500">m</span></span>
                <span className={`block text-[11px] font-bold ${!okk ? 'text-red-600' : r.warn ? 'text-amber-600' : 'text-emerald-600'}`}>{!okk ? 'NG' : r.warn ? '警告' : 'OK'}{r.body.hlFlag ? '・HL' : ''}</span>
              </span>
              <span className="text-gray-300">›</span>
            </button>
          </li>
        ); })}
      </ul>
    </div>
  );

  const results = an.error ? (
    <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-500">{an.error}</div>
  ) : an.results.length === 0 ? (
    <div className="rounded-2xl border border-red-200 bg-white p-6 space-y-2">
      <div className="text-base font-bold text-red-700">条件を満たす並び順がありません（制約が矛盾しています）</div>
      <p className="text-sm text-gray-600">選択中の機器構成では、どの並び順も制約を同時に満たせません。「機器の離隔・寸法」などを見直してください。</p>
      <ul className="text-xs text-gray-500 list-disc pl-5 space-y-0.5">
        <li>SS–BS 連続配置時の最小離隔と「SS–BSの狭い隙間」の閾値（閾値は最小離隔より大きくする）</li>
        <li>BS芯〜FF前端の距離（FFの長さ＋最小離隔＋BS測定点より大きくする）／固定・下限の切替</li>
        <li>BS→リフト時の後輪芯距離、HL測定時のBS跨ぎ禁止 などの詳細設定</li>
      </ul>
    </div>
  ) : (
    <>
      {revCard}
      {statusBar}
      {okOnly && okList.length === 0 && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">成立する案がありません。条件を見直してください（下はNG理由）。</div>}
      <PlanPicker picks={picks} selKey={sel && sel.r.key} onSelect={setSelKey} an={an} isOk={isOk} />
      {sel && <PlanDetail key={sel.r.key} pick={sel} an={an} cfg={cardCfg(sel.r)} rank={an.results.indexOf(sel.r) + 1} loadIssues={loadIssues} onApply={applyToVerify} royalR={royalR} orient={orient} setOrient={setOrient} autoVertical={autoVertical} />}
      {sel && pinned.includes(sel.r.key) && <button onClick={() => { togglePin(sel.r.key); setSelKey(''); }} className="text-xs text-gray-500 underline">この指定案を候補から外す</button>}
    </>
  );

  const logicNotes = (
              <details className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600 leading-relaxed">
                <summary className="cursor-pointer text-sm font-semibold text-gray-700">計算ロジックと前提</summary>
                <ul className="list-disc pl-5 mt-2 space-y-1">
                  <li>計算エンジン：並び順ごとに、機器始端・near・far を変数とする差分制約（x_v − x_u ≦ w）を1か所（buildOrderConstraints）で定義し、ソルバー・干渉検算・配置根拠が同じ定義を参照する。離隔・FF–BS寸法・BS→リフト・SS–BS隙間・HL跨ぎ禁止・水平範囲・奥壁〜HL芯・車両先端は確定制約、非測定輪の禁止ゾーン回避（左右どちらに逃げるか）は選言制約として扱う。Floyd–Warshall型の最短路行列を増分更新し、選言を単位伝播で確定させながら枝刈りDFSで全組合せを厳密に探索して、必要水平範囲が最小の配置を求める（10mm刻みの走査・候補数の打切りなし。探索ノード数は安全弁 20,000 で上限）。最小値を固定したうえで、HL奥寄せ → リフトのBS寄せ → SS–BSの開き抑制の順に座標を決める。</li>
                  <li>測定タイミング：SS＝前輪が踏板中心／BS前輪・後輪＝各輪がローラー中心／HL＝車両先端が受光部から{master.HL.hlDist}mm（前輪＝先端−FOH、後輪＝前輪−WB）。HLは車両前方に正対する前提。</li>
                  <li>隣り合う機器の間は「その他の機器間 最小離隔」（初期300mm：ピット・施工余裕）以上を確保。SS–BSが隣り合う場合は「SS–BS 連続配置時の最小離隔」（初期100mm）を特例として優先適用。FF–BSはBS芯〜FF前端の寸法を優先。</li>
                  <li>SSとBSが連続する配置（SS→BS／BS→SS）は、BSローラー上面がFL面より出ているため、両機器の間に{cfg.ssBsGap}mm以上の間隔を必ず確保（平面図に水色で明示）。</li>
                  <li>干渉判定は「最大車両（MAX：WB・FOHの最大値＋マージン）」と「最小車両（MIN：最小WB・最小FOH）」の両方で実施し、両方とも干渉しない配置のみ採用（OK）。詳細設定ONで選択カテゴリ各車種でも判定。</li>
                  <li>ランキング（検証モード）：箱収容ティア（完全収容＞車体内収容＞車体はみ出し＞土間延長＞延長超過＞収容不可）を最優先に、土間延長→車体はみ出し量→判定→必要奥行きの順で並べる。カードもこの順位順に表示。</li>
                  <li>寸法の基準：内部の干渉判定は機器の縁＋バッファ、HL測定は受光部（機器入口側の面）基準で厳密に計算し、図面の主寸法線・数値出力・墨出し一覧は機械センター（芯々）で表示（主寸法線は縁間表示にも切替可）。芯々チェーン寸法は境界座標を先に整数化してから差分を取るため、合計は有効奥行きに必ず一致。</li>
                  <li>現場定石（王道）：FFありは FF→SS→BS→（リフト）→HL、FFなしは SS→BS→（リフト）→HL。ランキングは効率順（箱収容ティア優先）のまま、カードには現場定石を参照枠として常に1枚表示（延長・NGでもラベルで理由を表示）。各カードに条件・計算結果から自動生成した「なぜこの配置か」を表示。</li>
                  <li>ドライブオン式リフト（検車時判定なし：MUS40UL等）の前後は、その他の機器間の代わりに「ドライブオン式リフトの前後余裕」（初期400mm）を最小離隔として適用。</li>
                  <li>リフト位置（BS＜リフト＜HL・検車時判定あり）：最小の必要奥行きを固定したうえで、BS寄せ（初期）／BS〜HL中央／HL測定位置一致 から選択。</li>
                  <li>水平土間の入口基準：SS乗り入れ開始（初期・厳密）またはSS中心（実務CAD基準）を選択。</li>
                  <li>車両範囲（初期：連続レンジ保証）：各測定タイミング・各非測定輪について全判定車両の車輪位置の最小〜最大を帯として扱い、帯全体が相手機器の禁止ゾーン（およびSS–BS隙間）の片側に収まることを要求。MIN〜MAXの中間WB・FOHの車両も非干渉となる。「登録車両のみ」では車両ごとに個別判定（従来方式）。</li>
                  <li>車体チェック（補足）：後端↔入口シャッターは各測定タイミング（SS測定（入口端）、SS通過完了、BS・HL・検車時）の車両後端で算出。SS乗り入れ開始時はSS測定（入口端）と同位置のため一本化して判定。逆算モードで「シャッター内に車体全体を収める」ONの場合は、車体全体が収まる寸法を必要最小の箱として採用。</li>
                  <li>車体チェック：各タイミング・各判定車両の車両先端（前輪＋FOH）と後端（後輪−ROH）を算出し、奥壁／シャッターラインとの離隔が設定値（初期300mm）未満なら、奥壁はNG、シャッターは警告（設定でNG化）。ピストン型は先端＋離隔が奥壁に収まるよう配置。</li>
                  <li>HL要確認：HLより奥の機器へ進む案（HL先頭・中間）、通り抜け型、他の測定中に車体がHL上に掛かる案にフラグ。</li>
                  <li>検車時（LM8334・LM7600）：リフト中心＝始端＋長さ/2、前輪＝中心＋WB/2、後輪＝中心−WB/2。最大・最小車両とも前後輪が他機器（SS・BS・HL・FF）の禁止ゾーンに入らないこと。MUS40ULは車両全体がリフト上で完結するため対象外。「検車時にHLの退避を許容」ON（初期値）の場合、検車時のHLとの干渉は判定しない。</li>
                  <li>FF（IM-2488・仕様図AOA425-01）：BSより入口側に配置する並び順のみ探索。BS芯〜FF前端を固定値（初期1,610mm、許容誤差±0）に維持（切替で『以上（下限のみ）』も可）。固定時は、間に挟んで1,610mmを維持できない機器（リフト等）の順列は探索前に除外し、FF〜BSの間に収まる機器（SS等）だけを挟める。FFは検車装置と同様に常時乗入・通過可（干渉判定の対象外）。</li>
                  <li>立入禁止ゾーン＝［機器始端−バッファ, 機器終端＋バッファ］。HL測定時は前後輪とも非測定輪。検車装置・FFは常に乗入可、SSはローカルルールON時のみ乗入可。</li>
                  <li>逆算モード：建屋寸法の制約を外して全順列を探索し、各順列の必要水平範囲（10mm単位切上げ）を延長0の必要奥行きとする。最小幅＝最大機器幅（または車両全幅）＋片側通路余裕×2。表示の m 値は0.1m単位で切上げ。</li>
                  <li>検査機器（SS・BS・HL・FF・検車装置）は必ず建屋内（0〜有効奥行き）に配置。土間延長エリアにはみ出せるのは測定中の車両（タイヤ・車体）のみ。機器列が収まらない案は「建屋内収容不可（NG）」。</li>
                  <li>HL奥寄せ（ピストン型・HL最後尾）：最小の必要奥行きを固定したまま、HL芯を「奥壁−奥壁〜HL芯」に最も近い位置へ確定（制約上動かせる範囲内）。</li>
                  <li>BS→リフト（検車時判定あり）が隣接する並びでは、最大車両の検車時後輪芯をBS前端＋設定距離（空欄時はバッファ）以上に確保。</li>
                  <li>「非測定輪をSS–BSの狭い隙間に落とす配置を避ける」ON：SS–BSが隣り合う並びでは隙間を閾値（初期600mm）未満に保ち、全測定タイミング・全車両で非測定輪の芯を隙間内に置かない。</li>
                  <li>検車装置のBS寄せ：BSより奥にある検車時判定ありのリフトは、必要奥行きを悪化させず干渉も起きない範囲で入口側（BS側）へ寄せる。</li>
                  <li>「HL測定時にBSを跨がない」ON：BSがHLより入口側の並びで、HL測定時の全車両の後輪をBS前端＋バッファより前（奥側）に出す。</li>
                  <li>ピストン型でHLが最後尾の案は、奥壁〜HL芯を設定値（初期900mm、目安800〜1,000mm：回り込みスペース）以上確保。他の条件の方が厳しい場合はさらに手前へ配置。</li>
                  <li>SS：SS測定＝前輪がSS入口端（入口側の端）に一致した状態で、非測定輪（後輪）の干渉判定を実施。SS通過完了＝前輪がSS出口端（奥側の端）に一致した状態で、車両先端の奥壁クリアランスと奥側の水平範囲を評価（干渉判定の対象外）。入口側の水平土間は「水平土間の入口基準」（SS入口端またはSS芯）の式で確保し、SS測定・SS通過完了の後輪位置では上書きしない。後端シャッター判定はSS測定（入口端）時を含む（SS乗り入れ開始と同位置のため一本化）。</li>
                  <li>SS測定時の水平土間は、前輪がSS入口側端に乗った瞬間（SS乗り入れ開始時）の後輪位置−土間前後余裕まで確保（非測定輪の干渉判定はSS中心基準のまま）。</li>
                  <li>必要水平範囲＝全機器と、全タイミング・全判定車両の輪心±土間前後余裕を包含する範囲（ピストン型は車両先端＋奥壁クリアランスも含む）。有効奥行きを超えた分を土間延長とし、延長×有効幅を工事目安面積とする。</li>
                  <li>本ツールは一次検討用の概算です。最終寸法はCAD図面・メーカー据付要領で確認してください。</li>
                </ul>
              </details>
  );

  return (
    <div className="min-h-screen bg-gray-100 text-gray-800">
      <header className={`print:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200 px-3 sm:px-5 ${isLand ? 'py-1.5' : 'py-2.5'} flex items-center gap-3`}>
        <div className={`${isLand ? 'h-7 w-7' : 'h-8 w-8'} shrink-0 rounded-lg bg-gray-800 text-white grid place-items-center text-sm font-bold`}>車</div>
        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold leading-tight truncate">車検ライン 機器配置シミュレーター</h1>
          {!isLand && <p className="text-[11px] text-gray-500 truncate">{isDesk ? '有効寸法と対象車両から全順列を探索し、配置案と水平土間延長を比較' : summaryLine}</p>}
        </div>
        {!isDesk && mobileTab === 'result' && <button onClick={() => go('settings')} className="ml-auto shrink-0 text-xs rounded-full border border-gray-300 px-3 py-1.5">条件を変更</button>}
        {isDesk && <button onClick={() => window.print()} className="ml-auto shrink-0 text-xs rounded-full border border-gray-300 px-3 py-1.5 hover:bg-gray-50">印刷</button>}
      </header>
      <div className="md:flex">
        <aside className={`${mobileTab === 'settings' ? 'block' : 'hidden'} md:block ${isLand ? 'md:w-64' : 'md:w-72 lg:w-80'} md:shrink-0 bg-white border-r border-gray-200 md:sticky md:overflow-y-auto print:hidden`}
          style={isDesk ? { top: isLand ? 41 : 57, height: `calc(100vh - ${isLand ? 41 : 57}px)` } : undefined}>
          {settingsPanel}
          <div className="h-24 md:h-6" />
        </aside>
        <main className={`${mobileTab !== 'settings' ? 'block' : 'hidden'} md:block flex-1 min-w-0 p-3 sm:p-4 lg:p-6 space-y-3 transition-opacity ${stale ? 'opacity-60' : ''} ${isDesk ? '' : 'pb-24'}`}>
          {(isDesk || mobileTab === 'result') && results}
          {(isDesk || mobileTab === 'list') && rankingTable}
          {(isDesk || mobileTab === 'list') && logicNotes}
        </main>
      </div>
      {!isDesk && (
        <nav className="print:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-gray-200 grid grid-cols-3" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          {[['settings', '条件', '⚙'], ['result', '結果・図面', '▦'], ['list', '全案一覧', '☰']].map(([k, lb, ic]) => (
            <button key={k} onClick={() => go(k)} className={`py-2 flex flex-col items-center gap-0.5 text-[11px] font-semibold ${mobileTab === k ? 'text-gray-900' : 'text-gray-400'}`}>
              <span className="text-lg leading-none">{ic}</span>
              <span className="flex items-center gap-1">{lb}{k === 'result' && !an.error && <span className={`rounded-full px-1.5 text-[10px] ${okCount ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{okCount}</span>}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}


(() => { const el = document.getElementById('root'); el.setAttribute('data-ok', '1'); ReactDOM.createRoot(el).render(<App />); })();

// 自動検算テスト：ブラウザのコンソールで window.__runSelfTest() を実行
window.__runSelfTest = () => {
  const r = __selfTestImpl({ master: DEFAULT_MASTER, lifts: DEFAULT_LIFTS, cats: DEFAULT_CATS, cfg: DEFAULT_CFG });
  try { console.table(r.results.map(x => ({ 結果: x.pass ? 'Pass' : 'FAIL', テスト: x.name, 内容: x.info }))); } catch (e) { }
  console.log(`自動検算：${r.passed}/${r.total} ${r.allPass ? '全Pass' : 'FAILあり'}`);
  return r;
};
