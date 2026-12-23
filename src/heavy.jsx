// ===== 大型モード（10t）UI =====
const HEAVY_STORE_KEY = 'shaken-line-heavy-v1';
const LINE_KEY = 'shaken-line-kind';

function LineSwitch({ line, setLine, compact }) {
  return (
    <div className={`inline-flex shrink-0 rounded-full border border-gray-300 overflow-hidden ${compact ? 'text-[11px]' : 'text-xs'}`}>
      {[['std', '乗用〜4t'], ['heavy', '大型10t']].map(([k, lb]) => (
        <button key={k} onClick={() => setLine(k)} className={`px-2.5 sm:px-3 py-1.5 font-semibold whitespace-nowrap ${line === k ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{lb}</button>
      ))}
    </div>
  );
}

function Root() {
  const [line, setLineS] = useState(() => { try { return localStorage.getItem(LINE_KEY) || 'std'; } catch (e) { return 'std'; } });
  const setLine = k => { setLineS(k); try { localStorage.setItem(LINE_KEY, k); } catch (e) { } window.scrollTo(0, 0); };
  return line === 'heavy' ? <HeavyApp line={line} setLine={setLine} /> : <App line={line} setLine={setLine} />;
}

// ---------- 大型：平面図（機械芯基準） ----------
function HeavySVG({ p, c, timing, vertical }) {
  const V = !!vertical;
  const D = c.D, LW = 4200, cy = LW / 2;            // 車線帯（幅は記号的）
  const veh = (() => {
    if (timing === 'bs') return { fa: p.cBS, ra: p.cBS - c.wbMax, tip: p.cBS + c.fohMax, mw: 'fa', lb: 'BS測定（前軸）' };
    if (timing === 'ss1') return { fa: p.cSS, ra: p.cSS - c.wbMax, tip: p.tip1, mw: 'fa', lb: '1軸目SS測定' };
    if (timing === 'ss2' && c.axle12 > 0) return { fa: p.cSS + c.axle12, a2: p.cSS, ra: p.cSS + c.axle12 - c.wbMax, tip: p.tip2, mw: 'a2', lb: '2軸目SS測定' };
    return null;
  })();
  const reqTip1 = p.tip1 + c.ssFrontMargin;
  const reqTip2 = p.tip2 !== null ? p.tip2 + c.frontMargin2 : null;
  const xL = Math.min(0, p.slabStart, -c.maxExt, veh ? veh.ra - 600 : 0);
  const xR = Math.max(D + c.headOutMax, veh ? veh.tip : 0, D) ;
  const vw = (xR - xL) * 1.08, x0 = xL - (xR - xL) * 0.04, x1 = x0 + vw;
  const fs = Math.max(220, vw / 62);
  const yTop = -fs * 4.2, yBot = LW + fs * 7.5;
  const eqs = [['FF', p.cFF], ['BS', p.cBS], ['SS', p.cSS], ['HL', p.cHL]].filter(e => e[1] !== null);
  const chain = heavyChain(p, D);
  const sym = 520;                                    // 機器記号の幅（物理長未確定のため記号）
  const extEnd = Math.max(p.slabStart, -c.maxExt);
  return (
    <VCtx.Provider value={V}>
      <svg viewBox={V ? `${yTop - fs * 5} ${-x1} ${yBot - yTop + fs * 8} ${vw}` : `${x0} ${yTop} ${vw} ${yBot - yTop}`} className="w-full h-auto bg-white block" style={{ fontFamily: 'system-ui, sans-serif' }}>
        <defs>
          <pattern id="hvHatch" width={fs * 0.9} height={fs * 0.9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2={fs * 0.9} stroke="#f59e0b" strokeWidth={fs * 0.08} /></pattern>
          <pattern id="hvHatchR" width={fs * 0.9} height={fs * 0.9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2={fs * 0.9} stroke="#dc2626" strokeWidth={fs * 0.1} /></pattern>
        </defs>
        <g transform={V ? 'rotate(-90)' : undefined}>
          {/* 許容延長枠 */}
          {c.maxExt > 0 && <rect x={-c.maxExt} y={0} width={c.maxExt} height={LW} fill="none" stroke="#d1d5db" strokeDasharray={`${fs * 0.5} ${fs * 0.3}`} strokeWidth={fs * 0.05} />}
          {/* 水平土間延長 */}
          {p.ext > 0 && <rect x={extEnd} y={0} width={-extEnd} height={LW} fill="url(#hvHatch)" opacity="0.6" />}
          {p.ext > c.maxExt && <rect x={p.slabStart} y={0} width={-c.maxExt - p.slabStart} height={LW} fill="url(#hvHatchR)" opacity="0.6" />}
          {/* 頭抜け（前方シャッター） */}
          {c.headOutMax > 0 && <rect x={D} y={0} width={c.headOutMax} height={LW} fill="#eff6ff" stroke="#93c5fd" strokeDasharray={`${fs * 0.5} ${fs * 0.3}`} strokeWidth={fs * 0.05} />}
          {c.headOutMax > 0 && <T x={D + c.headOutMax / 2} y={LW + fs * 1.1} va="start" fontSize={fs * 0.75} textAnchor="middle" fill="#3b82f6">頭抜け {c.headOutMax.toLocaleString()}</T>}
          {/* 建屋 */}
          <rect x={0} y={0} width={D} height={LW} fill="#f9fafb" />
          <line x1={0} y1={0} x2={D} y2={0} stroke="#111827" strokeWidth={fs * 0.12} />
          <line x1={0} y1={LW} x2={D} y2={LW} stroke="#111827" strokeWidth={fs * 0.12} />
          <line x1={0} y1={0} x2={0} y2={fs * 0.9} stroke="#111827" strokeWidth={fs * 0.12} />
          <line x1={0} y1={LW - fs * 0.9} x2={0} y2={LW} stroke="#111827" strokeWidth={fs * 0.12} />
          <line x1={D} y1={0} x2={D} y2={LW} stroke={c.headOutMax > 0 ? '#3b82f6' : '#111827'} strokeWidth={fs * 0.12} strokeDasharray={c.headOutMax > 0 ? `${fs * 0.6} ${fs * 0.3}` : undefined} />
          <T x={fs * 0.4} y={fs * 1.3} vx={fs * 1.0} va="start" fontSize={fs * 0.8} fill="#6b7280">{V ? '↑ 入口' : '入口 →'}</T>
          <T x={D - fs * 0.4} y={fs * 1.3} vx={D - fs * 1.0} va="start" fontSize={fs * 0.8} fill="#6b7280" textAnchor="end">{c.headOutMax > 0 ? '前方シャッター' : '奥壁'}</T>
          <line x1={x0} y1={cy} x2={x1} y2={cy} stroke="#9ca3af" strokeWidth={fs * 0.04} strokeDasharray={`${fs * 1.2} ${fs * 0.3} ${fs * 0.2} ${fs * 0.3}`} />
          {/* ピット */}
          {p.pitS !== null && <>
            <rect x={p.pitS} y={cy - 550} width={p.pitE - p.pitS} height={1100} fill="#e5e7eb" stroke="#6b7280" strokeWidth={fs * 0.06} />
            <T x={(p.pitS + p.pitE) / 2} y={cy + fs * 0.3} vy={cy} va="middle" fontSize={fs * 0.8} textAnchor="middle" fill="#4b5563">ピット {Math.round(p.pitE - p.pitS).toLocaleString()}</T>
          </>}
          {/* 機器（芯＋記号） */}
          {eqs.map(([id, x]) => { const st = EQ_STYLE[id]; return (
            <g key={id}>
              <line x1={x} y1={-fs * 0.6} x2={x} y2={LW + fs * 0.6} stroke={st.stroke} strokeWidth={fs * 0.05} strokeDasharray={`${fs * 0.8} ${fs * 0.25} ${fs * 0.15} ${fs * 0.25}`} />
              <rect x={x - sym / 2} y={cy - 1500} width={sym} height={3000} fill={st.fill} stroke={st.stroke} strokeWidth={fs * 0.07} strokeDasharray={`${fs * 0.3} ${fs * 0.15}`} opacity="0.9" />
              <T x={x} y={-fs * 0.9} vy={cy - 1500 - fs * 0.3} va="end" fontSize={fs * 0.95} fontWeight="700" textAnchor="middle" fill={st.stroke}>{id}</T>
            </g>); })}
          {/* 車両 */}
          {veh && (() => {
            const bw = 2490, by = cy - bw / 2, tail = veh.ra;
            const wh = (x, k) => { const m = veh.mw === k; const col = m ? '#ea580c' : '#374151'; return (
              <g key={k}>
                <rect x={x - 500} y={by - 120} width={1000} height={420} rx={80} fill={col} />
                <rect x={x - 500} y={by + bw - 300} width={1000} height={420} rx={80} fill={col} />
              </g>); };
            return (
              <g>
                <rect x={tail} y={by} width={veh.tip - tail} height={bw} fill="#38bdf8" fillOpacity="0.12" stroke="#0284c7" strokeWidth={fs * 0.06} />
                <line x1={tail} y1={by} x2={tail} y2={by + bw} stroke="#0284c7" strokeWidth={fs * 0.06} strokeDasharray={`${fs * 0.3} ${fs * 0.2}`} />
                {wh(veh.fa, 'fa')}{veh.a2 !== undefined && wh(veh.a2, 'a2')}{wh(veh.ra, 'ra')}
                <line x1={veh.tip} y1={by - fs * 0.4} x2={veh.tip} y2={by + bw + fs * 0.4} stroke="#0284c7" strokeWidth={fs * 0.1} />
                <T x={(tail + veh.tip) / 2} y={cy + fs * 0.35} vy={cy + bw / 2 - fs * 0.2} va="end" fontSize={fs * 0.8} fontWeight="700" textAnchor="middle" fill="#0369a1">{veh.lb}</T>
                {timing === 'bs' && <line x1={p.slabStart} y1={-fs * 0.3} x2={p.slabStart} y2={LW + fs * 0.3} stroke="#b45309" strokeWidth={fs * 0.08} />}
                {timing === 'bs' && <T x={p.slabStart} y={-fs * 0.5} vy={-fs * 0.3} va="end" fontSize={fs * 0.7} textAnchor="middle" fill="#b45309">土間先端（後軸−{c.slabMargin}）</T>}
                {timing === 'ss1' && <line x1={reqTip1} y1={-fs * 0.3} x2={reqTip1} y2={LW + fs * 0.3} stroke={reqTip1 > D + c.headOutMax + 0.5 ? '#dc2626' : '#16a34a'} strokeWidth={fs * 0.08} strokeDasharray={`${fs * 0.4} ${fs * 0.2}`} />}
                {timing === 'ss2' && reqTip2 !== null && <line x1={reqTip2} y1={-fs * 0.3} x2={reqTip2} y2={LW + fs * 0.3} stroke={reqTip2 > D + c.headOutMax + 0.5 ? '#dc2626' : '#16a34a'} strokeWidth={fs * 0.08} strokeDasharray={`${fs * 0.4} ${fs * 0.2}`} />}
              </g>
            );
          })()}
          {/* 寸法：上＝有効奥行き・土間延長 */}
          <Dim x1={0} x2={D} y={-fs * 2.6} fs={fs * 0.85} label={`有効奥行き ${D.toLocaleString()}`} ext1={0} ext2={0} />
          {p.ext > 0 && <Dim x1={p.slabStart} x2={0} y={-fs * 2.6} fs={fs * 0.8} color={p.ext > c.maxExt ? '#dc2626' : '#b45309'} label={`土間延長 +${Math.round(p.ext).toLocaleString()}`} />}
          {/* 寸法：下＝芯々チェーン */}
          {chain.map((s, i) => <Dim key={i} x1={s.ax} x2={s.bx} y={LW + fs * 2.6} fs={fs * 0.72} label={s.len.toLocaleString()} ext1={LW} ext2={LW} />)}
          <T x={0} y={LW + fs * 3.7} vx={-fs * 0.6} vy={LW + fs * 2.0} va="start" fontSize={fs * 0.55} fill="#9ca3af">主寸法：芯々（機械センター基準）</T>
          <Dim x1={p.cBS} x2={p.cHL} y={LW + fs * 5.4} fs={fs * 0.72} color="#6b7280" label={`BS芯〜HL芯 ${Math.round(p.dBsHl).toLocaleString()}`} />
        </g>
      </svg>
    </VCtx.Provider>
  );
}

// ---------- 大型：アプリ ----------
function HeavyApp({ line, setLine }) {
  const [cfg, setCfg] = useState(() => { try { const s = JSON.parse(localStorage.getItem(HEAVY_STORE_KEY) || 'null'); return s ? { ...HEAVY_DEFAULT_CFG, ...s } : HEAVY_DEFAULT_CFG; } catch (e) { return HEAVY_DEFAULT_CFG; } });
  const set = (k, v) => setCfg(o => ({ ...o, [k]: v }));
  useEffect(() => { try { localStorage.setItem(HEAVY_STORE_KEY, JSON.stringify(cfg)); } catch (e) { } }, [cfg]);
  const c = useMemo(() => heavyNum(cfg), [cfg]);
  const plans = useMemo(() => solveHeavyLayout(c), [c]);
  const basis = useMemo(() => heavyBasis(c), [c]);
  const [selIdx, setSelIdx] = useState(0);
  const [timing, setTiming] = useState('');
  const [orient, setOrient] = useState('auto');
  const [tab, setTab] = useState('result');
  const vp = useViewport();
  const isDesk = vp.w >= 768, isLand = vp.w > vp.h && vp.h < 560;
  const vertical = orient === 'v' || (orient === 'auto' && vp.w < 640 && vp.h > vp.w);
  const p = plans[selIdx] || plans[0];
  const go = t => { setTab(t); window.scrollTo(0, 0); };
  const f0 = v => v === null || v === undefined ? '—' : Math.round(v).toLocaleString();
  const valid = c.D > 0 && c.wbMax > 0;

  const settingsPanel = (
    <>
      <Section title="① 建屋">
        <NumField label="有効奥行き（入口〜奥壁／前方シャッター）" value={cfg.D} onChange={v => set('D', v)} step={50} stepper={100} />
        <SliderField label="入口側 水平土間の最大許容延長" value={Number(cfg.maxExt) || 0} onChange={v => set('maxExt', v)} min={0} max={10000} step={100} />
      </Section>
      <Section title="② 対象車両（最大）">
        <div className="grid grid-cols-2 gap-2">
          <NumField label="最大WB" value={cfg.wbMax} onChange={v => set('wbMax', v)} step={50} />
          <NumField label="最大FOH" value={cfg.fohMax} onChange={v => set('fohMax', v)} step={50} />
        </div>
        <label className="block">
          <div className="flex justify-between text-xs text-gray-600 mb-1"><span>届出上限 FOH＋WB</span><span className="text-gray-400">空欄＝WB＋FOH</span></div>
          <div className="flex items-center gap-1">
            <input type="number" step={50} placeholder={`${(c.wbMax + c.fohMax).toLocaleString()}`} className="w-full rounded border border-gray-300 px-2 py-1.5 text-base md:text-sm text-right tabular-nums" value={cfg.fohWbCap} onChange={e => set('fohWbCap', e.target.value === '' ? '' : Number(e.target.value))} />
            <span className="text-xs text-gray-400 w-7">mm</span>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">計算に使う値：{basis.sFB.toLocaleString()} mm（WB＋FOH {(c.wbMax + c.fohMax).toLocaleString()} と小さい方）</p>
        </label>
      </Section>
      <Section title="③ 機器・ピット">
        <Toggle checked={!!cfg.hasFF} onChange={v => set('hasFF', v)} label="10tフリーローラー（FF）を設置" sub={`BSの入口側・FF芯〜BS芯 ${c.dFFBS.toLocaleString()}mm`} />
        <div>
          <div className="text-xs text-gray-600 mb-1">点検ピット長</div>
          <Seg value={[0, 7600, 9000, 10000].includes(Number(cfg.pitLen)) ? Number(cfg.pitLen) : -1} onChange={v => v >= 0 && set('pitLen', v)} options={[{ v: 0, label: 'なし' }, { v: 7600, label: '7,600' }, { v: 9000, label: '9,000' }, { v: 10000, label: '10,000' }]} />
          <div className="mt-2"><NumField label="ピット長（任意値）" value={cfg.pitLen} onChange={v => set('pitLen', v)} step={100} hint="0＝ピットなし／LM4130等" /></div>
          <p className="text-[11px] text-gray-500 mt-1">BS芯〜SS芯：{basis.bsSsByPit ? `ピット基準 ${c.pitFrontMargin}＋${c.pitLen.toLocaleString()}＋${c.pitRearMargin}` : `WB基準 ${c.wbMax.toLocaleString()}＋${c.bsSsExtra.toLocaleString()}`} ＝ <b>{basis.dBsSs.toLocaleString()}</b> mm</p>
        </div>
      </Section>
      <Section title="④ 前2軸車・前方シャッター">
        <div>
          <div className="text-xs text-gray-600 mb-1">前2軸車の1–2軸間</div>
          <Seg value={[0, 1860].includes(Number(cfg.axle12)) ? Number(cfg.axle12) : -1} onChange={v => v >= 0 && set('axle12', v)} options={[{ v: 0, label: '考慮しない' }, { v: 1860, label: '1,860（参考）' }]} />
        </div>
        {Number(cfg.axle12) > 0 && <div className="grid grid-cols-2 gap-2">
          <NumField label="1–2軸間" value={cfg.axle12} onChange={v => set('axle12', v)} step={10} />
          <NumField label="2軸目チェックFOH" value={cfg.foh2Axle} onChange={v => set('foh2Axle', v)} step={10} hint="厳密は最大FOH" />
        </div>}
        <NumField label="前方シャッターの頭抜け許容" value={cfg.headOutMax} onChange={v => set('headOutMax', v)} step={100} stepper={100} hint="0＝奥壁で逃げなし" />
      </Section>
      <div className="px-4 pt-4 pb-1 text-[11px] font-bold tracking-wider text-gray-400">詳細設定（タップで開く）</div>
      <Fold title="設計定数（機器間・余裕）" summary={`FF–BS ${c.dFFBS}／HL壁 ${c.hlWallMin}`}>
        <div className="grid grid-cols-2 gap-2">
          <NumField label="FF芯〜BS芯" value={cfg.dFFBS} onChange={v => set('dFFBS', v)} hint="1000〜1300" />
          <NumField label="HL芯〜奥壁 最小" value={cfg.hlWallMin} onChange={v => set('hlWallMin', v)} hint="1300〜2500" />
          <NumField label="BS芯〜ピット入口端" value={cfg.pitFrontMargin} onChange={v => set('pitFrontMargin', v)} />
          <NumField label="ピット出口端〜SS芯" value={cfg.pitRearMargin} onChange={v => set('pitRearMargin', v)} />
          <NumField label="BS〜SS（ピットなし）WB＋" value={cfg.bsSsExtra} onChange={v => set('bsSsExtra', v)} />
          <NumField label="BS〜HL 下限 届出上限＋" value={cfg.bsHlExtra} onChange={v => set('bsHlExtra', v)} />
          <NumField label="SS芯〜HL芯 最小" value={cfg.ssHlMin} onChange={v => set('ssHlMin', v)} />
          <NumField label="余裕型 SS芯〜HL芯" value={cfg.ssHlComfort} onChange={v => set('ssHlComfort', v)} />
          <NumField label="1軸目SS 奥側余裕" value={cfg.ssFrontMargin} onChange={v => set('ssFrontMargin', v)} hint="FOH以外" />
          <NumField label="2軸目SS 奥側余裕" value={cfg.frontMargin2} onChange={v => set('frontMargin2', v)} />
          <NumField label="土間先端 BS芯−(WB＋)" value={cfg.slabMargin} onChange={v => set('slabMargin', v)} hint="-100〜+400" />
          <NumField label="FF芯〜入口 警告" value={cfg.ffEntryMin} onChange={v => set('ffEntryMin', v)} />
        </div>
        <button onClick={() => setCfg(HEAVY_DEFAULT_CFG)} className="w-full rounded border border-gray-300 py-2 text-xs text-gray-600 hover:bg-gray-50">大型モードの設定を初期値に戻す</button>
      </Fold>
    </>
  );

  const rows = [
    ['FF芯（入口から）', q => f0(q.cFF)], ['BS芯', q => f0(q.cBS)], ['SS芯', q => f0(q.cSS)], ['HL芯', q => f0(q.cHL)],
    ['FF芯〜BS芯', q => f0(q.dFFBS)], ['BS芯〜SS芯', q => f0(q.dBsSs)], ['SS芯〜HL芯', q => f0(q.dSsHl)], ['BS芯〜HL芯', q => f0(q.dBsHl)],
    ['HL芯〜奥壁', q => f0(q.hlWall)], ['SS芯〜奥壁', q => f0(q.ssWall)],
    ['水平土間延長', q => q.ext > 0 ? `+${f0(q.ext)}` : '0'],
    ['1軸目SS 奥側余白', q => f0(q.wallClear1)],
  ].concat(c.axle12 > 0 ? [['2軸目SS 奥側余白', q => f0(q.wallClear2)], ['必要な頭抜け（2軸目）', q => f0(q.neededHeadOut2)]] : []);

  const timings = [['', '配置のみ'], ['bs', 'BS測定'], ['ss1', 'SS 1軸目']].concat(c.axle12 > 0 ? [['ss2', 'SS 2軸目']] : []);

  const results = !valid ? <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-gray-500">有効奥行きと最大WBを入力してください。</div> : (
    <>
      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">大型モード：10t各機種の物理奥行きが未確定のため、配置・寸法はすべて<b>機械芯（センター）基準</b>です。図の機器枠は位置を示す記号です。</div>
      {/* 案の選択 */}
      <div className="grid grid-cols-2 gap-2">
        {plans.map((q, i) => (
          <button key={q.mode} onClick={() => setSelIdx(i)} className={`text-left rounded-xl border bg-white overflow-hidden ${selIdx === i ? 'border-gray-900 ring-2 ring-gray-900' : 'border-gray-200'}`}>
            <div className={`h-1.5 ${q.ok ? (q.warnings.length ? 'bg-amber-400' : 'bg-emerald-500') : 'bg-red-500'}`} />
            <div className="px-3 py-2">
              <div className="text-[11px] font-bold text-gray-500">{i === 0 ? 'A型' : 'B型'}</div>
              <div className="text-xs font-semibold text-gray-800 leading-snug">{q.label}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-base font-bold tabular-nums">{q.ext > 0 ? `+${fmtM(q.ext, 2)}` : '±0'}<span className="text-[11px] font-normal text-gray-500">m 延長</span></span>
                <span className={`text-[11px] font-bold ${q.ok ? (q.warnings.length ? 'text-amber-600' : 'text-emerald-600') : 'text-red-600'}`}>{q.ok ? (q.warnings.length ? '警告' : 'OK') : 'NG'}</span>
              </div>
            </div>
          </button>
        ))}
      </div>
      {/* 詳細 */}
      <div className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${p.ok ? 'border-gray-200' : 'border-red-200'}`}>
        <div className="px-4 pt-3">
          <div className={`text-xl sm:text-2xl font-bold ${!p.ok ? 'text-red-700' : p.ext > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {!p.ok ? '✕ 条件を満たしません' : p.ext > 0 ? `土間延長 +${fmtM(p.ext, 2)} m で成立` : '✓ 延長なしで成立'}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 tabular-nums">{p.label}・必要全長 {fmtM(p.total, 2)} m（建屋 {fmtM(c.D, 2)} m ＋ 延長）</div>
        </div>
        <div className="px-4 pt-2 flex flex-wrap items-center gap-1 text-sm">
          <span className="text-xs text-gray-400 mr-0.5">入口</span>
          {['FF', 'BS'].concat(p.pitS !== null ? ['PIT'] : []).concat(['SS', 'HL']).filter(id => id !== 'FF' || p.cFF !== null).map((id, i) => (
            <React.Fragment key={id}>{i > 0 && <span className="text-gray-300">→</span>}
              <span className={`rounded border px-2 py-0.5 font-semibold ${id === 'PIT' ? 'bg-gray-100 text-gray-600 border-gray-300' : EQ_STYLE[id].chip}`}>{id === 'PIT' ? 'ピット' : id}</span></React.Fragment>
          ))}
          <span className="text-xs text-gray-400 ml-0.5">{c.headOutMax > 0 ? '前方シャッター' : '奥壁'}</span>
        </div>
        {p.warnings.length > 0 ? (
          <ul className="px-4 pt-2 text-xs space-y-0.5">{p.warnings.map((w, i) => <li key={i} className={`flex gap-1.5 ${/超過|入口が/.test(w) || /HL芯〜奥壁/.test(w) ? 'text-red-700' : 'text-amber-700'}`}><span>⚠</span><span>{w}</span></li>)}</ul>
        ) : <div className="px-4 pt-2 text-xs text-emerald-700">警告はありません。</div>}
        <div className="px-4 pt-3 space-y-2">
          <div className="-mx-4 px-4 overflow-x-auto"><div className="flex gap-1 w-max">
            {timings.map(([k, lb]) => <button key={k} onClick={() => setTiming(k)} className={`text-xs rounded-full border px-3 py-1.5 min-h-[34px] whitespace-nowrap ${timing === k ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-700 border-gray-300'}`}>{lb}</button>)}
          </div></div>
          <div className="flex items-center gap-2">
            {timing && <span className="text-[11px] text-gray-500">{timing === 'bs' ? '前軸がBS芯。後軸−土間余裕が水平土間の先端' : timing === 'ss1' ? `1軸目がSS芯。先端＋${c.ssFrontMargin}（点線）が奥壁／頭抜け内か` : `2軸目がSS芯。先端＋${c.frontMargin2}（点線）が奥壁／頭抜け内か`}</span>}
            <div className="ml-auto shrink-0 flex rounded-full border border-gray-300 overflow-hidden text-xs whitespace-nowrap">
              {[['auto', '自動'], ['h', '横'], ['v', '縦']].map(([k, lb]) => <button key={k} onClick={() => setOrient(k)} className={`px-2.5 py-1.5 min-h-[32px] ${orient === k ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{lb}</button>)}
            </div>
          </div>
        </div>
        <div className={`pt-2 ${vertical ? '' : 'overflow-x-auto overscroll-x-contain'}`}>
          <div className={vertical ? 'mx-auto max-w-[520px] px-1' : 'min-w-[680px] lg:min-w-0 px-2'}><HeavySVG p={p} c={c} timing={timing} vertical={vertical} /></div>
        </div>
        <div className="mt-3">
          <Acc title="決まり方（根拠）" sub="どの条件で位置が決まったか">
            <div>BS芯〜SS芯 ＝ {basis.dBsSs.toLocaleString()}（{basis.bsSsByPit ? `ピット ${c.pitFrontMargin}＋${c.pitLen.toLocaleString()}＋${c.pitRearMargin}` : `最大WB ${c.wbMax.toLocaleString()}＋${c.bsSsExtra.toLocaleString()}`}）</div>
            <div>BS芯〜HL芯 下限 ＝ {basis.dBsHlMin.toLocaleString()}（{basis.bsHlBySs ? `BS〜SS＋SS〜HL最小 ${c.ssHlMin.toLocaleString()}` : `届出上限 ${basis.sFB.toLocaleString()}＋${c.bsHlExtra.toLocaleString()}`}）</div>
            <div>SS芯〜奥壁 必要 ＝ {basis.dSsWallReq.toLocaleString()}（最大FOH {c.fohMax.toLocaleString()}＋{c.ssFrontMargin.toLocaleString()}{c.headOutMax > 0 ? `−頭抜け ${c.headOutMax.toLocaleString()}` : ''}）</div>
            {p.mode === 'compact'
              ? <div className="text-gray-700">A型：BSを奥へ最大限詰め、BS芯〜奥壁＝{basis.aBySs ? 'BS〜SS＋SS〜奥壁必要' : 'BS〜HL下限＋HL〜奥壁最小'}（{Math.round(c.D - p.cBS).toLocaleString()}）で決定。SS・HLはBSから下限距離で配置。</div>
              : <div className="text-gray-700">B型：HL芯を奥壁−{c.hlWallMin.toLocaleString()}に固定し、SS〜HL＝{Math.round(p.dSsHl).toLocaleString()}（標準 {c.ssHlComfort.toLocaleString()}）を確保してSS・BSを入口側へ配置。</div>}
          </Acc>
          <Acc title="芯々寸法・墨出し" sub="入口基準／奥壁基準">
            <div className="grid grid-cols-[1fr_auto] gap-x-3 tabular-nums">{heavyChain(p, c.D).map((s, i) => <React.Fragment key={i}><span>{s.a} 〜 {s.b}</span><span className="text-right font-semibold">{s.len.toLocaleString()}</span></React.Fragment>)}</div>
            <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 tabular-nums">
              <span className="text-gray-400">機器</span><span className="text-gray-400">入口から</span><span className="text-gray-400">奥壁から</span>
              {[['FF', p.cFF], ['BS', p.cBS], ['SS', p.cSS], ['HL', p.cHL]].filter(e => e[1] !== null).map(([n, x]) => <React.Fragment key={n}><span>{n}芯</span><span className="font-semibold">{f0(x)}</span><span>D − {f0(c.D - x)}</span></React.Fragment>)}
              {p.pitS !== null && <><span>ピット</span><span className="font-semibold">{f0(p.pitS)}〜{f0(p.pitE)}</span><span /></>}
            </div>
          </Acc>
        </div>
      </div>
      {/* A/B比較 */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        <div className="px-4 py-3 text-sm font-semibold border-b border-gray-100">A型・B型の比較（mm・機械芯）</div>
        <table className="w-full text-xs tabular-nums">
          <thead className="bg-gray-50 text-gray-500"><tr><th className="px-3 py-2 text-left font-normal">項目</th><th className="px-3 py-2 text-right font-normal">A型 コンパクト</th><th className="px-3 py-2 text-right font-normal">B型 余裕</th></tr></thead>
          <tbody>
            {rows.map(([lb, fn]) => <tr key={lb} className="border-t border-gray-100"><td className="px-3 py-1.5 text-gray-600">{lb}</td>{plans.map((q, i) => <td key={i} className={`px-3 py-1.5 text-right ${selIdx === i ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>{fn(q)}</td>)}</tr>)}
            <tr className="border-t border-gray-200"><td className="px-3 py-1.5 text-gray-600">判定</td>{plans.map((q, i) => <td key={i} className={`px-3 py-1.5 text-right font-bold ${q.ok ? (q.warnings.length ? 'text-amber-600' : 'text-emerald-600') : 'text-red-600'}`}>{q.ok ? (q.warnings.length ? `警告${q.warnings.length}` : 'OK') : 'NG'}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <details className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600 leading-relaxed">
        <summary className="cursor-pointer text-sm font-semibold text-gray-700">大型モードの計算ロジック</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1">
          <li>並び順は入口から FF → BS → （ピット）→ SS → HL。後進で抜ける前提。座標は入口＝0、奥壁（前方シャッター）＝D、すべて機械芯。</li>
          <li>BS芯〜SS芯 ＝ max(最大WB＋{c.bsSsExtra}, ピットありは BS芯〜ピット入口端＋ピット長＋ピット出口端〜SS芯)。</li>
          <li>BS芯〜HL芯 下限 ＝ max(届出上限FOH＋WB＋{c.bsHlExtra}, BS〜SS＋SS〜HL最小 {c.ssHlMin})。届出上限が空欄・WB＋FOH超の場合は WB＋FOH。</li>
          <li>SS芯〜奥壁 必要 ＝ max(0, 最大FOH＋{c.ssFrontMargin}−頭抜け許容)。</li>
          <li>A型（コンパクト詰め型）：BS芯〜奥壁 ＝ max(BS〜HL下限＋HL壁最小, BS〜SS＋SS〜奥壁必要) でBSを最も奥へ。</li>
          <li>B型（ピット・余裕型）：HL芯＝D−HL壁最小に固定し、SS〜HL＝max({c.ssHlComfort}, BS〜HL下限−BS〜SS) でSS・BSを決定。</li>
          <li>水平土間先端 ＝ BS芯−(最大WB＋{c.slabMargin})。入口より外に出た分が土間延長。FF芯＝BS芯−{c.dFFBS}。</li>
          <li>成立（OK）：土間延長 ≦ 許容、FF芯（なし時BS芯）〜入口 ≧ {c.ffEntryMin}、HL芯〜奥壁 ≧ {c.hlWallMin}。SS測定時の奥側余白（1軸目・2軸目）は警告として表示。</li>
          <li>前2軸車：2軸目がSS芯の時の先端 ＝ SS芯＋1–2軸間＋2軸目チェックFOH。先端＋{c.frontMargin2} が奥壁を超える分を必要な頭抜けとして表示。</li>
        </ul>
      </details>
    </>
  );

  return (
    <div className="min-h-screen bg-gray-100 text-gray-800">
      <header className={`print:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200 px-3 sm:px-5 ${isLand ? 'py-1.5' : 'py-2.5'} flex items-center gap-2 sm:gap-3`}>
        <div className={`${isLand ? 'h-7 w-7' : 'h-8 w-8'} shrink-0 rounded-lg bg-gray-800 text-white grid place-items-center text-sm font-bold`}>車</div>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm sm:text-base font-bold leading-tight truncate">車検ライン 機器配置シミュレーター</h1>
          {!isLand && <p className="text-[11px] text-gray-500 truncate">大型（10t）・後進抜け／{fmtM(c.D, 1)}m・WB{c.wbMax.toLocaleString()}{c.pitLen > 0 ? `・ピット${c.pitLen.toLocaleString()}` : ''}</p>}
        </div>
        <LineSwitch line={line} setLine={setLine} compact={!isDesk} />
        {isDesk && <button onClick={() => window.print()} className="shrink-0 text-xs rounded-full border border-gray-300 px-3 py-1.5 hover:bg-gray-50">印刷</button>}
      </header>
      <div className="md:flex">
        <aside className={`${tab === 'settings' ? 'block' : 'hidden'} md:block ${isLand ? 'md:w-64' : 'md:w-72 lg:w-80'} md:shrink-0 bg-white border-r border-gray-200 md:sticky md:overflow-y-auto print:hidden`}
          style={isDesk ? { top: isLand ? 41 : 57, height: `calc(100vh - ${isLand ? 41 : 57}px)` } : undefined}>
          {settingsPanel}
          <div className="h-24 md:h-6" />
        </aside>
        <main className={`${tab !== 'settings' ? 'block' : 'hidden'} md:block flex-1 min-w-0 p-3 sm:p-4 lg:p-6 space-y-3 ${isDesk ? '' : 'pb-24'}`}>
          {results}
        </main>
      </div>
      {!isDesk && (
        <nav className="print:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-gray-200 grid grid-cols-2" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          {[['settings', '条件', '⚙'], ['result', '結果・図面', '▦']].map(([k, lb, ic]) => (
            <button key={k} onClick={() => go(k)} className={`py-2 flex flex-col items-center gap-0.5 text-[11px] font-semibold ${tab === k ? 'text-gray-900' : 'text-gray-400'}`}>
              <span className="text-lg leading-none">{ic}</span><span>{lb}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

window.__runHeavySelfTest = () => {
  const r = __heavySelfTestImpl();
  try { console.table(r.results.map(x => ({ 結果: x.pass ? 'Pass' : 'FAIL', テスト: x.name, 内容: x.info }))); } catch (e) { }
  console.log(`大型モード自動検算：${r.passed}/${r.total}`);
  return r;
};
