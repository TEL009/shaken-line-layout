// ===== 大型モード（10t・後進抜け＋前方シャッター頭抜け対応）計算エンジン =====
// 乗用〜4t用エンジン（engine.js）とは独立。座標は入口=0、奥壁/前方シャッター=D。
// 現バージョンは全機種とも機械芯（センター）基準。物理長は HEAVY_EQ_NOMINAL に後から入れられる構造。
const HEAVY_DEFAULT_CFG = {
  D: 18500,             // 建屋有効奥行き（入口=0, 奥壁/前方シャッター=D）
  maxExt: 5000,         // 入口側 水平土間の最大許容延長
  wbMax: 8500,          // 最大ホイールベース
  fohMax: 2500,         // 最大フロントオーバーハング
  fohWbCap: 9500,       // 届出上限 FOH+WB（未入力時は wbMax + fohMax）
  hasFF: true,          // 10tフリーローラー有無
  pitLen: 0,            // 点検ピット長（0=ピットなし/LM4130等、標準例: 7600 / 9000 / 10000）
  axle12: 0,            // 前2軸車の1–2軸間（0=考慮なし、参考例: 1860）
  foh2Axle: 1370,       // 2軸目チェック時の参考FOH（厳密確認時は fohMax を入力）
  headOutMax: 0,        // 奥側 前方シャッターによる頭抜け許容寸法（0=奥壁で逃げなし）
  dFFBS: 1300,          // FF芯〜BS芯（目安 1000〜1300）
  pitFrontMargin: 900,  // BS芯〜ピット入口端
  pitRearMargin: 1100,  // ピット出口端〜SS芯
  bsSsExtra: 1850,      // ピットなし時の BS芯〜SS芯 = wbMax + 1850
  bsHlExtra: 2040,      // BS芯〜HL芯 下限 = fohWbCap + 2040
  ssHlMin: 1190,        // SS芯〜HL芯 最小離隔
  ssHlComfort: 5100,    // 余裕型(B)の SS芯〜HL芯 標準値
  hlWallMin: 1300,      // HL芯〜奥壁 最小値（余裕型初期値: 1300〜2500）
  ssFrontMargin: 1800,  // 1軸目SS測定時の FOH_max 以外の奥側余裕
  frontMargin2: 500,    // 2軸目SS測定チェック時の奥側余裕
  slabMargin: 400,      // BS芯〜水平土間先端 = wbMax + slabMargin（実測レンジ -100〜+400）
  ffEntryMin: 1000,     // FF芯（なし時はBS芯）〜入口最小距離の警告しきい値
};
// 物理寸法（奥行き方向の長さ・幅）は未確定。null の間は図面上「芯のみ（記号）」で描く。
const HEAVY_EQ_NOMINAL = { FF: { length: null, width: null }, BS: { length: null, width: null }, SS: { length: null, width: null }, HL: { length: null, width: null } };

function heavyNum(cfg) {
  const c = { ...HEAVY_DEFAULT_CFG };
  Object.keys(HEAVY_DEFAULT_CFG).forEach(k => {
    const v = cfg[k];
    if (typeof HEAVY_DEFAULT_CFG[k] === 'boolean') c[k] = v === undefined ? HEAVY_DEFAULT_CFG[k] : !!v;
    else if (k === 'fohWbCap') c[k] = (v === '' || v === null || v === undefined || Number(v) <= 0) ? 0 : Number(v);
    else c[k] = (v === '' || v === null || v === undefined || isNaN(Number(v))) ? HEAVY_DEFAULT_CFG[k] : Number(v);
  });
  return c;
}

function solveHeavyLayout(cfg) {
  const sFB = Math.min(cfg.fohWbCap || (cfg.wbMax + cfg.fohMax), cfg.wbMax + cfg.fohMax);
  const pitTotal = cfg.pitLen > 0
    ? cfg.pitLen + cfg.pitFrontMargin + cfg.pitRearMargin
    : 0;
  const dBsSs = Math.max(cfg.wbMax + cfg.bsSsExtra, pitTotal);
  const dBsHlMin = Math.max(sFB + cfg.bsHlExtra, dBsSs + cfg.ssHlMin);
  const dSsWallReq = Math.max(0, (cfg.fohMax + cfg.ssFrontMargin) - cfg.headOutMax);

  const finalize = (label, mode, cBS, cSS, cHL) => {
    const cFF = cfg.hasFF ? cBS - cfg.dFFBS : null;
    const pitS = cfg.pitLen > 0 ? cBS + cfg.pitFrontMargin : null;
    const pitE = pitS !== null ? pitS + cfg.pitLen : null;
    const slabStart = cBS - (cfg.wbMax + cfg.slabMargin); // マイナスで入口外へ延長
    const ext = Math.max(0, -slabStart);
    const total = cfg.D + ext;

    // 1軸目・2軸目の前方クリアランス（頭抜け許容込み）
    const tip1 = cSS + cfg.fohMax;
    const wallClear1 = (cfg.D + cfg.headOutMax) - tip1;
    const tip2 = cfg.axle12 > 0 ? cSS + cfg.axle12 + cfg.foh2Axle : null;
    const wallClear2 = tip2 !== null ? (cfg.D + cfg.headOutMax) - tip2 : null;
    const neededHeadOut2 = tip2 !== null ? Math.max(0, (tip2 + cfg.frontMargin2) - cfg.D) : 0;

    // 警告判定
    const warnings = [];
    if (ext > cfg.maxExt) warnings.push(`水平土間が許容値(${cfg.maxExt})を ${Math.round(ext - cfg.maxExt)}mm 超過`);
    if (cFF !== null && cFF < cfg.ffEntryMin) warnings.push(`FF芯〜入口が ${Math.round(cFF)}mm（目安 ${cfg.ffEntryMin}mm 以上）`);
    if (cFF === null && cBS < cfg.ffEntryMin) warnings.push(`BS芯〜入口が ${Math.round(cBS)}mm`);
    if (cfg.D - cHL < cfg.hlWallMin) warnings.push(`HL芯〜奥壁が ${Math.round(cfg.D - cHL)}mm（最小目安 ${cfg.hlWallMin}mm）`);
    if (wallClear1 < cfg.ssFrontMargin) warnings.push(`1軸目SS測定時の奥側余白が ${Math.round(wallClear1)}mm（推奨 ${cfg.ssFrontMargin}mm）`);
    if (wallClear2 !== null && wallClear2 < cfg.frontMargin2) {
      warnings.push(`2軸目SS測定時に奥壁まで ${Math.round(wallClear2)}mm（前方シャッター頭抜け ${Math.round(neededHeadOut2)}mm 以上を推奨）`);
    }

    return {
      label, mode,
      cFF, cBS, pitS, pitE, cSS, cHL,
      dFFBS: cFF !== null ? cBS - cFF : null,
      dBsSs: cSS - cBS,
      dSsHl: cHL - cSS,
      dBsHl: cHL - cBS,
      hlWall: cfg.D - cHL,
      ssWall: cfg.D - cSS,
      ext, total, slabStart, tip1, tip2,
      wallClear1, wallClear2, neededHeadOut2,
      ok: ext <= cfg.maxExt && (cFF ?? cBS) >= cfg.ffEntryMin && cfg.D - cHL >= cfg.hlWallMin,
      warnings,
    };
  };

  // A型：コンパクト詰め型（建屋・土間延長の最小解）
  const dBsWallReq = Math.max(dBsHlMin + cfg.hlWallMin, dBsSs + dSsWallReq);
  const cBS_A = cfg.D - dBsWallReq;
  const planA = finalize(
    'コンパクト詰め型（小松・翔運輸基準）', 'compact',
    cBS_A, cBS_A + dBsSs, cBS_A + dBsHlMin
  );

  // B型：ピット・余裕型（普通大型基準：HLを奥壁基準固定、SS〜HL=5,100確保）
  const cHL_B = cfg.D - cfg.hlWallMin;
  const dSsHl_B = Math.max(cfg.ssHlComfort, dBsHlMin - dBsSs);
  const cSS_B = cHL_B - dSsHl_B;
  const cBS_B = cSS_B - dBsSs;
  const planB = finalize(
    'ピット・余裕型（普通大型基準）', 'comfort',
    cBS_B, cSS_B, cHL_B
  );

  return [planA, planB];
}

// 中間値（表示・根拠説明用）。solveHeavyLayout と同じ式。
function heavyBasis(cfg) {
  const sFB = Math.min(cfg.fohWbCap || (cfg.wbMax + cfg.fohMax), cfg.wbMax + cfg.fohMax);
  const pitTotal = cfg.pitLen > 0 ? cfg.pitLen + cfg.pitFrontMargin + cfg.pitRearMargin : 0;
  const dBsSs = Math.max(cfg.wbMax + cfg.bsSsExtra, pitTotal);
  const dBsHlMin = Math.max(sFB + cfg.bsHlExtra, dBsSs + cfg.ssHlMin);
  const dSsWallReq = Math.max(0, (cfg.fohMax + cfg.ssFrontMargin) - cfg.headOutMax);
  return { sFB, pitTotal, dBsSs, dBsHlMin, dSsWallReq, bsSsByPit: pitTotal > cfg.wbMax + cfg.bsSsExtra, bsHlBySs: dBsSs + cfg.ssHlMin > sFB + cfg.bsHlExtra, aBySs: dBsSs + dSsWallReq > dBsHlMin + cfg.hlWallMin };
}

// 芯々チェーン（入口0・各機器芯・奥壁D）。境界を整数化してから差分 → 合計が必ず D に一致
function heavyChain(p, D) {
  const pts = [{ x: 0, n: '入口' }];
  [['FF', p.cFF], ['BS', p.cBS], ['SS', p.cSS], ['HL', p.cHL]].forEach(([n, x]) => { if (x !== null && x !== undefined) pts.push({ x, n: n + '芯' }); });
  pts.push({ x: D, n: '奥壁' });
  const r = pts.map(q => ({ ...q, xi: Math.round(q.x) })).sort((a, b) => a.xi - b.xi);
  const segs = r.slice(1).map((q, i) => ({ a: r[i].n, b: q.n, len: q.xi - r[i].xi, ax: r[i].xi, bx: q.xi }));
  return segs;
}

function __heavySelfTestImpl() {
  const T = []; const t = (name, pass, info) => T.push({ name, pass: !!pass, info: info || '' });
  const eq = (a, b) => Math.abs(a - b) < 0.5;
  const d = heavyNum(HEAVY_DEFAULT_CFG);
  const [A, B] = solveHeavyLayout(d);
  t('H1 初期値A：BS芯=3,850 / SS芯=14,200 / HL芯=15,390', eq(A.cBS, 3850) && eq(A.cSS, 14200) && eq(A.cHL, 15390), `${A.cBS}/${A.cSS}/${A.cHL}`);
  t('H2 初期値A：FF芯=2,550・土間延長=5,050（許容5,000超過でNG）', eq(A.cFF, 2550) && eq(A.ext, 5050) && !A.ok, `FF ${A.cFF} ext ${A.ext}`);
  t('H3 初期値B：HL芯=D−1,300・SS〜HL=5,100・BS〜SS=10,350', eq(B.cHL, 17200) && eq(B.dSsHl, 5100) && eq(B.dBsSs, 10350), `${B.cHL}/${B.dSsHl}/${B.dBsSs}`);
  t('H4 初期値B：FF芯〜入口 450 → 警告・NG', eq(B.cFF, 450) && !B.ok && B.warnings.some(w => w.includes('FF芯〜入口')), `${B.cFF}`);
  const p = heavyNum({ ...HEAVY_DEFAULT_CFG, pitLen: 10000 });
  const [Ap] = solveHeavyLayout(p);
  t('H5 ピット10,000：BS〜SS=900+10,000+1,100=12,000・ピット範囲', eq(Ap.dBsSs, 12000) && eq(Ap.pitS, Ap.cBS + 900) && eq(Ap.pitE, Ap.cSS - 1100), `${Ap.dBsSs}`);
  const h = heavyNum({ ...HEAVY_DEFAULT_CFG, headOutMax: 4300 });
  const [Ah] = solveHeavyLayout(h);
  t('H6 頭抜け4,300：SS奥側制約が消え、A型はBS〜HL+HL壁で決まる', eq(Ah.cBS, 18500 - (11540 + 1300)), `${Ah.cBS}`);
  const x = heavyNum({ ...HEAVY_DEFAULT_CFG, axle12: 1860 });
  const [Ax] = solveHeavyLayout(x);
  t('H7 前2軸1,860：2軸目先端=SS芯+1,860+1,370・必要頭抜け', eq(Ax.tip2, Ax.cSS + 3230) && eq(Ax.neededHeadOut2, Math.max(0, Ax.tip2 + 500 - 18500)), `tip2 ${Ax.tip2} need ${Ax.neededHeadOut2}`);
  t('H8 芯々チェーン合計＝有効奥行き', [A, B, Ap].every(q => heavyChain(q, d.D).reduce((s, g) => s + g.len, 0) === d.D));
  const n = heavyNum({ ...HEAVY_DEFAULT_CFG, fohWbCap: '' });
  t('H9 届出上限 空欄＝wbMax+fohMax', eq(heavyBasis(n).sFB, 11000));
  const passed = T.filter(x => x.pass).length;
  return { results: T, passed, total: T.length, allPass: passed === T.length };
}

if (typeof module !== 'undefined') module.exports = { HEAVY_DEFAULT_CFG, solveHeavyLayout, heavyNum, heavyBasis, heavyChain, __heavySelfTestImpl };
