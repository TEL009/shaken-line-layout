// ===== 計算エンジン（UI非依存） =====
const INF = 1e12, EPS = 1e-6, MAX_NODES = 20000; // 差分制約ソルバーの定数・探索ノード安全弁

function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  arr.forEach((x, i) => {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    permutations(rest).forEach(p => out.push([x].concat(p)));
  });
  return out;
}

// 選択カテゴリから包絡車両＋個別車両を作る
function buildVehicles(cats, selectedIds, margin, minOverride) {
  const sel = cats.filter(c => selectedIds.includes(c.id));
  if (!sel.length) return { envelope: null, minVeh: null, list: [] };
  const mx = k => Math.max(...sel.map(c => c[k]));
  const mn = k => Math.min(...sel.map(c => c[k]));
  const roh = Math.max(...sel.map(c => Math.max(0, c.length - c.foh - c.wb)));
  const envelope = {
    id: 'ENV', name: '最大車両（MAX）',
    wb: mx('wb') + margin, foh: mx('foh') + margin, roh,
    load: mx('load'), width: mx('width'),
  };
  envelope.length = envelope.foh + envelope.wb + envelope.roh;
  const mo = minOverride || {};
  const autoMinWb = Math.min(...sel.map(c => num(c.minWb, c.wb)));
  const autoMinFoh = Math.min(...sel.map(c => num(c.minFoh, c.foh)));
  const minVeh = {
    id: 'MIN', name: '最小車両（MIN）',
    wb: num(mo.wb, autoMinWb), foh: num(mo.foh, autoMinFoh),
    autoWb: autoMinWb, autoFoh: autoMinFoh,
    roh: Math.min(...sel.map(c => Math.max(0, c.length - c.foh - c.wb))),
    load: mn('load'), width: mn('width'),
  };
  minVeh.length = minVeh.foh + minVeh.wb + minVeh.roh;
  const list = sel.map(c => ({
    id: c.id, name: c.name, wb: c.wb + margin, foh: c.foh + margin,
    roh: Math.max(0, c.length - c.foh - c.wb), load: c.load, width: c.width,
    length: c.length + 2 * margin,
  }));
  return { envelope, minVeh, list };
}
function num(v, d) { return (v === '' || v === null || v === undefined || isNaN(Number(v))) ? d : Number(v); }

// ある配置における各測定タイミングの車輪位置
function timingsFor(eqs, v, hlDist) {
  const out = [];
  for (const q of eqs) {
    const m = q.s + q.measure;
    if (q.id === 'SS') {
      // SS測定：前輪がSSの入口側端（q.s）に乗った状態。後輪（非測定輪）の干渉判定対象
      out.push({ key: 'SS', label: 'SS測定（入口端）', eq: 'SS', fw: q.s, rw: q.s - v.wb, nm: ['rw'] });
      // SS通過完了：前輪がSSの出口側端（q.e）。車両先端の奥壁クリアランス・水平範囲用（干渉判定の対象外）
      out.push({ key: 'SSX', label: 'SS通過完了', eq: 'SS', fw: q.e, rw: q.e - v.wb, nm: [], exitOnly: true });
    }
    if (q.id === 'BS') {
      out.push({ key: 'BSF', label: 'BS前輪', eq: 'BS', fw: m, rw: m - v.wb, nm: ['rw'] });
      out.push({ key: 'BSR', label: 'BS後輪', eq: 'BS', fw: m + v.wb, rw: m, nm: ['fw'] });
    }
    if (q.kind === 'lift' && q.centerCheck) {
      const c = q.s + q.length / 2;
      out.push({ key: 'LIFT', label: '検車時', eq: 'LIFT', fw: c + v.wb / 2, rw: c - v.wb / 2, nm: ['fw', 'rw'], center: c });
    }
    if (q.id === 'HL') {
      const tip = m - hlDist;
      out.push({ key: 'HL', label: 'HL測定', eq: 'HL', fw: tip - v.foh, rw: tip - v.foh - v.wb, nm: ['fw', 'rw'] });
    }
  }
  out.forEach(t => { t.tip = t.fw + v.foh; t.tail = t.rw - v.roh; });
  return out;
}

function exempt(q, rules, t) {
  if (q.kind === 'lift') return true;
  if (q.id === 'FF') return true; // FFは常時乗入・通過OK
  if (t && t.key === 'LIFT' && q.id === 'HL' && rules.liftHlSkip) return true; // 検車時はHL退避を許容
  if (q.id === 'SS' && rules.ssAllow) return true;
  return false;
}

// 干渉チェック：違反のリストを返す
// SS–BS 狭隙間（閾値未満）の内部を非測定輪の禁止域とする（オプション）
const isSsBsPair = (a, b) => (a.id === 'SS' && b.id === 'BS') || (a.id === 'BS' && b.id === 'SS');
function ssBsGapZones(eqs, rules) {
  if (!rules.ssBsNoWheel) return [];
  const so = eqs.slice().sort((a, b) => a.s - b.s), out = [];
  for (let i = 1; i < so.length; i++) if (isSsBsPair(so[i - 1], so[i]) && so[i].s - so[i - 1].e < rules.ssBsNoWheelGap) out.push([so[i - 1].e, so[i].s]);
  return out;
}

// 干渉チェック（単一定義）：stopOnFirst=true で最初の違反のみ
function conflicts(eqs, vehicles, rules, stopOnFirst) {
  const bad = [], gz = ssBsGapZones(eqs, rules), b = rules.buffer;
  // HL測定時のBS跨ぎ禁止（車両ごと）
  if (rules.hlNoStraddle) {
    const bs = eqs.find(q => q.id === 'BS'), hl = eqs.find(q => q.id === 'HL');
    if (bs && hl && bs.s < hl.s) for (const v of vehicles) {
      const t = timingsFor([hl], v, rules.hlDist).find(x => x.key === 'HL');
      if (t && t.rw < bs.e + b - 0.5) { bad.push({ v: v.id, timing: 'HL', wheel: 'rw', eq: 'BS', x: t.rw, straddle: true }); if (stopOnFirst) return bad; }
    }
  }
  const cont = rules.rangeMode !== 'discrete' && vehicles.length > 1;
  for (const p of eqs) {
    const perV = vehicles.map(v => ({ v, ts: timingsFor([p], v, rules.hlDist) }));
    if (!perV.length) continue;
    for (let ti = 0; ti < perV[0].ts.length; ti++) {
      const t0 = perV[0].ts[ti];
      for (const w of t0.nm) {
        // 連続レンジ：帯 [lo, hi]／離散：車両ごとの点
        const items = cont
          ? [{ vid: 'RANGE', lo: Math.min(...perV.map(o => o.ts[ti][w])), hi: Math.max(...perV.map(o => o.ts[ti][w])) }]
          : perV.map(o => ({ vid: o.v.id, lo: o.ts[ti][w], hi: o.ts[ti][w] }));
        for (const it of items) {
          for (const q of eqs) {
            if (q.id === t0.eq || exempt(q, rules, t0)) continue;
            if (it.hi > q.s - b + 0.5 && it.lo < q.e + b - 0.5) { bad.push({ v: it.vid, timing: t0.key, wheel: w, eq: q.id, x: it.lo, x2: it.hi, range: cont }); if (stopOnFirst) return bad; }
          }
          for (const [glo, ghi] of gz) if (it.hi > glo + 0.5 && it.lo < ghi - 0.5) { bad.push({ v: it.vid, timing: t0.key, wheel: w, eq: 'SS–BS隙間', x: it.lo, x2: it.hi, range: cont }); if (stopOnFirst) return bad; }
        }
      }
    }
  }
  return bad;
}
const anyConflict = (eqs, vehicles, rules) => conflicts(eqs, vehicles, rules, true).length > 0;

// 必要水平範囲（スパン）
function spanOf(eqs, vehicles, rules, opts) {
  let near = Infinity, far = -Infinity;
  const wall = rules.mode === 'piston' ? rules.wallClear : 0;
  for (const q of eqs) { near = Math.min(near, q.s); far = Math.max(far, q.e + wall); }
  // ピストン型でHLが最後尾：奥壁〜HL芯 ≧ hlWallDist（回り込みスペース）
  if (rules.mode === 'piston') {
    const hl = eqs.find(q => q.id === 'HL');
    if (hl && !(opts && opts.ignoreHlWall) && eqs.every(q => q === hl || q.e <= hl.e)) far = Math.max(far, hl.s + hl.length / 2 + rules.hlWallDist);
  }
  const ss = eqs.find(q => q.id === 'SS');
  for (const v of vehicles) {
    // SS乗り入れ開始時（前輪がSS入口側端）の後輪位置まで水平土間を確保（安全側）
    if (ss) near = Math.min(near, ss.s + (rules.ssLevelRef === 'center' ? ss.measure : 0) - v.wb - rules.levelMargin);
    for (const t of timingsFor(eqs, v, rules.hlDist)) {
      // SS／SS通過完了の入口側（near）は「水平土間の入口基準」の式で別途確保（上の ss 行）
      if (t.key !== 'SS' && t.key !== 'SSX') near = Math.min(near, t.rw - rules.levelMargin);
      far = Math.max(far, t.fw + rules.levelMargin);
      if (rules.mode === 'piston') far = Math.max(far, t.tip + rules.bodyClear);
    }
  }
  return { near, far, total: far - near };
}

// 並び順1つに対して最短配置を探索
const bsLiftOff = rules => (rules.bsLiftOffset === null || rules.bsLiftOffset === undefined || isNaN(rules.bsLiftOffset)) ? rules.buffer : rules.bsLiftOffset;
// 並び（s昇順）に対する隣接ルールの検査（FF–BS、BS→リフト）
function adjOk(eqs, vehicles, rules) {
  const ff = eqs.find(q => q.id === 'FF'), bs = eqs.find(q => q.id === 'BS');
  if (ff && bs) {
    const dd = bs.s + bs.measure - ff.e;
    if (rules.ffMode === 'fixed' ? Math.abs(dd - rules.ffDist) > rules.ffTol + 0.5 : dd < rules.ffDist - 0.5) return false;
  }
  const so = eqs.slice().sort((a, b) => a.s - b.s);
  for (let i = 1; i < so.length; i++) {
    const a = so[i - 1], q = so[i];
    if (rules.ssBsNoWheel && isSsBsPair(a, q) && q.s - a.e > rules.ssBsNoWheelGap - 1 + 0.5) return false;
    if (a.id === 'BS' && q.kind === 'lift' && q.centerCheck && q.s + q.length / 2 - vehicles[0].wb / 2 < a.e + bsLiftOff(rules) - 0.5) return false;
  }
  return true;
}

// ドライブオン式リフト（検車時判定なし：MUS40UL等）の前後はドライブオン余裕を適用
const isDriveOn = q => q && q.kind === 'lift' && !q.centerCheck;
const pairGap = (a, b, rules) => isSsBsPair(a, b) ? rules.ssBsGap : ((isDriveOn(a) || isDriveOn(b)) ? Math.max(rules.minGap, rules.driveOnMargin || 0) : rules.minGap);
// order[i]..order[j]（i<j）の間に挟まる機器の長さ合計＋各区間の最小離隔合計
function chainMin(order, defs, i, j, rules) {
  let s = 0;
  for (let k = i + 1; k < j; k++) s += defs[order[k]].length;
  for (let k = i; k < j; k++) s += pairGap(defs[order[k]], defs[order[k + 1]], rules);
  return s;
}

// ===== 差分制約モデル =====
// 変数：x_0..x_{n-1}（機器始端）, x_N（near）, x_F（far）。制約は x_v - x_u <= w（有向辺 u->v, 重み w）
// 制約の単一ソース：ソルバー・検算・配置根拠が同じ定義を参照する
function buildOrderConstraints(order, defs, vehicles, rules) {
  const n = order.length, N = n, F = n + 1;
  const ds = order.map(id => defs[id]);
  const L = ds.map(q => q.length);
  const idx = id => order.indexOf(id);
  const hardEdges = [];
  // le(v, u, w): x_v - x_u <= w
  const le = (v, u, w, kind, reason, meta) => ({ u, v, w, kind, reason, meta });
  const H = (...a) => hardEdges.push(le(...a));
  // 1. 隣接の最小離隔
  for (let i = 0; i < n - 1; i++) {
    const gap = pairGap(ds[i], ds[i + 1], rules);
    H(i, i + 1, -(L[i] + gap), 'gap', `${order[i]}–${order[i + 1]} 最小離隔 ${gap}mm`, { a: i, b: i + 1, gap });
  }
  // 2. FF–BS 距離
  const fi = idx('FF'), bi = idx('BS');
  if (fi >= 0 && bi >= 0 && fi < bi) {
    const m = ds[bi].measure, Lf = L[fi];
    if (rules.ffMode === 'fixed') {
      H(fi, bi, -(rules.ffDist - rules.ffTol - m + Lf), 'ffbs', `BS芯〜FF前端 ${rules.ffDist}mm（固定・下限）`, {});
      H(bi, fi, rules.ffDist + rules.ffTol - m + Lf, 'ffbs', `BS芯〜FF前端 ${rules.ffDist}mm（固定・上限）`, {});
    } else {
      H(fi, bi, -(rules.ffDist - m + Lf), 'ffbs', `BS芯〜FF前端 ${rules.ffDist}mm以上`, {});
    }
  }
  // 3. BS→リフト（検車時判定あり）隣接
  for (let i = 0; i < n - 1; i++) {
    const a = ds[i], q = ds[i + 1];
    if (a.id === 'BS' && q.kind === 'lift' && q.centerCheck) {
      const off = bsLiftOff(rules), wbMax = vehicles[0].wb;
      H(i, i + 1, -(L[i] + off + wbMax / 2 - L[i + 1] / 2), 'bsLift', `BS前端〜検車時後輪芯 ${off}mm（最大WB ${wbMax}）`, {});
    }
  }
  // 4. SS–BS 狭隙間の上限
  if (rules.ssBsNoWheel) for (let i = 0; i < n - 1; i++) if (isSsBsPair(ds[i], ds[i + 1])) {
    H(i + 1, i, L[i] + rules.ssBsNoWheelGap - 1, 'ssbsCap', `SS–BS隙間 ${rules.ssBsNoWheelGap}mm未満`, {});
  }
  // 5. HL測定時のBS跨ぎ禁止
  const hi = idx('HL');
  if (rules.hlNoStraddle && bi >= 0 && hi >= 0 && bi < hi) {
    for (const v of vehicles) {
      const crw = ds[hi].measure - rules.hlDist - v.foh - v.wb;
      H(bi, hi, crw - L[bi] - rules.buffer, 'straddle', `HL測定時にBSを跨がない（${v.name}）`, { v: v.id });
    }
  }
  // 6. 必要水平範囲
  const wall = rules.mode === 'piston' ? rules.wallClear : 0;
  for (let i = 0; i < n; i++) {
    H(N, i, 0, 'near', `${order[i]} 始端 ≥ near`, {});
    H(i, F, -(L[i] + wall), 'far', `${order[i]} 終端${wall ? '＋奥壁離隔' : ''} ≤ far`, {});
  }
  if (rules.mode === 'piston' && order[n - 1] === 'HL') H(n - 1, F, -(L[n - 1] / 2 + rules.hlWallDist), 'hlWall', `奥壁〜HL芯 ${rules.hlWallDist}mm`, {});
  const si = idx('SS');
  const rel = ds.map(d0 => ({ ...d0, s: 0, e: d0.length }));
  const disjunctions = [], seen = new Set();
  const addDisj = (left, right, kind, reason, meta) => {
    const k = [left.u, left.v, Math.round(left.w * 100), right.u, right.v, Math.round(right.w * 100)].join(',');
    if (seen.has(k)) return; seen.add(k);
    disjunctions.push({ left, right, kind, reason, meta });
  };
  const cont = rules.rangeMode !== 'discrete';
  // 確定制約（水平範囲・車両先端）は車両ごと
  for (const v of vehicles) {
    if (si >= 0) H(N, si, (rules.ssLevelRef === 'center' ? ds[si].measure : 0) - (v.wb + rules.levelMargin), 'level', `${rules.ssLevelRef === 'center' ? 'SS中心' : 'SS乗り入れ開始'}時の後輪−土間余裕（${v.name}）`, { v: v.id });
    for (let p = 0; p < n; p++) {
      for (const t of timingsFor([rel[p]], v, rules.hlDist)) {
        if (t.key !== 'SS' && t.key !== 'SSX') H(N, p, t.rw - rules.levelMargin, 'level', `${t.label} 後輪−土間余裕（${v.name}）`, { v: v.id, t: t.key });
        H(p, F, -(t.fw + rules.levelMargin), 'level', `${t.label} 前輪＋土間余裕（${v.name}）`, { v: v.id, t: t.key });
        if (rules.mode === 'piston') H(p, F, -(t.tip + rules.bodyClear), 'tip', `${t.label} 車両先端＋車体離隔（${v.name}）`, { v: v.id, t: t.key });
      }
    }
  }
  // 選言：非測定輪の非干渉／SS–BS隙間落ち禁止
  // 連続レンジ：全車両の車輪位置の帯 [cMin, cMax] 全体を相手の禁止ゾーンの片側へ（中間WB・FOHも保証）
  // 離散：登録車両ごとに個別（クロス解を許容）
  const bands = []; // { p, t, w, cMin, cMax, vname }
  for (let p = 0; p < n; p++) {
    const perV = vehicles.map(v => ({ v, ts: timingsFor([rel[p]], v, rules.hlDist) }));
    perV[0].ts.forEach((t0, ti) => {
      for (const w of t0.nm) {
        const cs = perV.map(o => o.ts[ti][w]);
        if (cont) bands.push({ p, t: t0, w, cMin: Math.min(...cs), cMax: Math.max(...cs), vname: '全車レンジ' });
        else perV.forEach((o, k) => bands.push({ p, t: o.ts[ti], w, cMin: cs[k], cMax: cs[k], vname: o.v.name, vid: o.v.id }));
      }
    });
  }
  const b = rules.buffer;
  for (const B of bands) {
    const { p, t, w, cMin, cMax } = B, wn = w === 'fw' ? '前輪' : '後輪';
    for (let q = 0; q < n; q++) {
      if (q === p || exempt(ds[q], rules, t)) continue;
      addDisj(le(p, q, -b - cMax, 'wheel', ''), le(q, p, cMin - L[q] - b, 'wheel', ''), 'wheel',
        `${t.label}の${wn}が${order[q]}の禁止ゾーン外（${B.vname}）`, { v: B.vid, t: t.key, w, q: order[q] });
    }
    if (rules.ssBsNoWheel) for (let a = 0; a < n - 1; a++) if (isSsBsPair(ds[a], ds[a + 1])) {
      const q = a + 1;
      if ((p === a && cMax <= L[a]) || (p === q && cMin >= 0)) continue;
      addDisj(le(p, a, L[a] - cMax, 'ssbsWheel', ''), le(q, p, cMin, 'ssbsWheel', ''), 'ssbsWheel',
        `${t.label}の${wn}をSS–BS隙間に置かない（${B.vname}）`, { v: B.vid, t: t.key, w });
    }
  }
  return { n, N, F, hardEdges, disjunctions };
}

// 差分制約の最短路行列（増分更新）
function dcInit(V) { const d = []; for (let i = 0; i < V; i++) { d.push(new Array(V).fill(INF)); d[i][i] = 0; } return d; }
function addEdge(d, u, v, w) {
  if (w >= d[u][v] - EPS) return true;
  if (w + d[v][u] < -EPS) return false;
  const V = d.length;
  for (let i = 0; i < V; i++) {
    const a = d[i][u]; if (a >= INF / 2) continue;
    for (let j = 0; j < V; j++) { const b = d[v][j]; if (b >= INF / 2) continue; const x = a + w + b; if (x < d[i][j]) d[i][j] = x; }
  }
  return true;
}
const isEntailed = (d, e) => d[e.u][e.v] <= e.w + EPS;
const canAdd = (d, e) => e.w + d[e.v][e.u] >= -EPS;
const cloneD = d => d.map(r => r.slice());
// 反復単位伝播：確定した選言は辺として追加。矛盾なら null
function propagate(d, disjs, chosen) {
  let list = disjs, changed = true;
  while (changed) {
    changed = false;
    const rest = [];
    for (const dj of list) {
      if (isEntailed(d, dj.left) || isEntailed(d, dj.right)) continue;
      const la = canAdd(d, dj.left), ra = canAdd(d, dj.right);
      if (!la && !ra) return null;
      if (la && !ra) { addEdge(d, dj.left.u, dj.left.v, dj.left.w); chosen.push({ e: dj.left, dj }); changed = true; continue; }
      if (!la && ra) { addEdge(d, dj.right.u, dj.right.v, dj.right.w); chosen.push({ e: dj.right, dj }); changed = true; continue; }
      rest.push(dj);
    }
    list = rest;
  }
  return list;
}

// 1つの並び順に対する厳密最小スパン解（差分制約＋選言の枝刈りDFS）
function solveOrder(order, defs, vehicles, rules) {
  const C = buildOrderConstraints(order, defs, vehicles, rules);
  const { n, N, F } = C;
  const d0 = dcInit(n + 2);
  for (const e of C.hardEdges) if (!addEdge(d0, e.u, e.v, e.w)) return null;
  let best = null, nodes = 0, truncated = false;
  const spanOfD = d => -d[F][N];
  const spanAfter = (d, e) => -Math.min(d[F][N], d[F][e.u] + e.w + d[e.v][N]);
  const dfs = (d, disjs, chosen) => {
    if (++nodes > MAX_NODES) { truncated = true; return; }
    const rem = propagate(d, disjs, chosen);
    if (rem === null) return;
    const span = spanOfD(d);
    if (best && span >= best.span - EPS) return;
    if (rem.length === 0) { best = { span, d, chosen }; return; }
    // 分岐対象：どちらを選んでもスパンが大きく伸びる（最も厳しい）選言
    let pick = 0, pickScore = -Infinity;
    rem.forEach((dj, i) => {
      const sl = spanAfter(d, dj.left), sr = spanAfter(d, dj.right);
      const score = Math.min(sl, sr) * 1e3 + Math.max(sl, sr) * 1e-3;
      if (score > pickScore) { pickScore = score; pick = i; }
    });
    const dj = rem[pick], others = rem.filter((_, i) => i !== pick);
    const br = [dj.left, dj.right].map(e => ({ e, s: spanAfter(d, e) })).sort((a, b) => a.s - b.s);
    for (const { e, s } of br) {
      if (truncated) return;
      if (best && s >= best.span - EPS) continue;
      const d2 = cloneD(d);
      if (!addEdge(d2, e.u, e.v, e.w)) continue;
      dfs(d2, others, chosen.concat([{ e, dj }]));
    }
  };
  dfs(cloneD(d0), C.disjunctions, []);
  if (!best) return null;
  // 同じ最小スパンの解の中から、SS–BS 隣接の間隔を最小（設定値ちょうど）にできる選言の組合せがあれば優先
  // （選言の左右の選び方が違うだけの同点解では、座標の締め込みで間隔を縮められないため再探索する）
  for (let a = 0; a < n - 1; a++) if (isSsBsPair(defs[order[a]], defs[order[a + 1]])) {
    const gapW = defs[order[a]].length + rules.ssBsGap;
    if (-best.d[a + 1][a] <= gapW + 0.5) continue; // すでに最小にできる
    const dA = cloneD(d0);
    if (!addEdge(dA, N, F, best.span) || !addEdge(dA, a, a + 1, gapW)) continue;
    const keep = best; best = null; const saveNodes = nodes;
    dfs(dA, C.disjunctions, []);
    if (!best || best.span > keep.span + 0.5) best = keep; // 見つからなければ元の解
    nodes = Math.max(nodes, saveNodes);
  }
  // ---- タイブレーク（最小スパン固定後） ----
  const S = best.span, d = cloneD(best.d);
  addEdge(d, N, F, S);
  const hi = order.indexOf('HL'), bi = order.indexOf('BS'), li = order.indexOf('LIFT');
  let hlSlid = false, liftSlid = false;
  // 1. ピストン型・HL最後尾：HL芯を「far − 奥壁〜HL芯」へ最も近い位置へ
  if (rules.mode === 'piston' && hi === n - 1) {
    const xLo = -d[hi][N], xHi = d[N][hi];
    const target = S - rules.hlWallDist - defs.HL.length / 2;
    const xGoal = Math.max(xLo, Math.min(xHi, target));
    addEdge(d, N, hi, xGoal); addEdge(d, hi, N, -xGoal);
    hlSlid = xHi - xLo > 0.5;
  }
  // 2. BSより奥の検車時判定ありリフトの位置（liftAlign）
  let liftAlignUsed = null;
  if (bi >= 0 && li > bi && defs.LIFT.centerCheck) {
    const align = (rules.liftAlign === 'bs' || !(hi > li)) ? 'bs' : rules.liftAlign;
    if (align === 'bs') {
      const minDelta = -d[li][bi];
      if (d[bi][li] - minDelta > 0.5) liftSlid = true;
      addEdge(d, bi, li, minDelta);
    } else {
      // BS・HL の座標を先に確定（座標ルールどおり）してから、リフトを目標位置へ
      const pin = i => { const xv = rules.mode === 'piston' ? d[N][i] : -d[i][N]; addEdge(d, N, i, xv); addEdge(d, i, N, -xv); return xv; };
      const xb = pin(bi), xh = pin(hi);
      const Ll = defs.LIFT.length;
      let target;
      if (align === 'center') target = ((xb + defs.BS.length) + xh) / 2 - Ll / 2;
      else { const v0 = vehicles[0]; target = xh + defs.HL.measure - rules.hlDist - v0.foh - v0.wb / 2 - Ll / 2; }
      const xLo = -d[li][N], xHi = d[N][li];
      const xg = Math.max(xLo, Math.min(xHi, target));
      addEdge(d, N, li, xg); addEdge(d, li, N, -xg);
      liftAlignUsed = align;
    }
  }
  // 3. SS–BS 隣接時の不要な開きを抑える
  for (let a = 0; a < n - 1; a++) if (isSsBsPair(defs[order[a]], defs[order[a + 1]])) addEdge(d, a, a + 1, -d[a + 1][a]);
  // 4. 座標復元（ピストン型：奥詰め寄り／通り抜け型：入口詰め寄り）
  const x = [];
  for (let i = 0; i < n + 2; i++) x.push(rules.mode === 'piston' ? d[N][i] : -d[i][N]);
  const x0 = x[N];
  const eqs = order.map((id, i) => ({ ...defs[id], s: x[i] - x0, e: x[i] - x0 + defs[id].length }));
  // タイトな制約（配置根拠用）
  const xs = x.map(v => v - x0);
  const tight = e => Math.abs((xs[e.v] - xs[e.u]) - e.w) <= 0.5;
  const tightHints = C.hardEdges.filter(tight).map(e => ({ kind: e.kind, reason: e.reason }))
    .concat(best.chosen.filter(c => tight(c.e)).map(c => ({ kind: c.dj.kind, reason: c.dj.reason })));
  return { eqs, span: { near: 0, far: S, total: S }, dir: 'exact', truncated, nodes, tightHints, hlSlid, liftSlid, liftAlign: liftAlignUsed };
}

// 機械センター（芯）：図面寸法・数値出力用。干渉判定・HL受光部（s＋measure）は物理端のまま
const eqCenter = q => q.s + q.length / 2;

// 芯々チェーン寸法：境界座標を先に整数化してから差分（合計が必ず端点間に一致）
function centerChain(eqs, D, near, far, style) {
  const pts = [Math.min(0, near), Math.max(D, far), 0, D];
  if (style === 'edge') eqs.forEach(q => { pts.push(q.s, q.e); }); else eqs.forEach(q => pts.push(eqCenter(q)));
  const rb = Array.from(new Set(pts.map(Math.round))).sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < rb.length - 1; i++) segs.push({ a: rb[i], b: rb[i + 1], len: rb[i + 1] - rb[i] });
  return { bounds: rb, segs, sum: segs.reduce((s, x) => s + x.len, 0) };
}

// 芯座標の丸めスナップ：基準（ピストン型＝奥壁 D、通り抜け型＝入口 0）から snap mm 単位へ。
// 各機器で切り下げ／切り上げを総当たりし、干渉なし・隣接ルール維持・延長を増やさない（増分＜snap）組合せを採用。
// FF–BS 固定時は FF を BS と同じ量だけ一体移動。
function snapCenters(eqs, order, vehicles, rules, cfg, extOld) {
  const g = Number(cfg.centerSnap), D = cfg.D, piston = cfg.mode === 'piston';
  const fixedFF = rules.ffMode === 'fixed' && eqs.some(q => q.id === 'FF') && eqs.some(q => q.id === 'BS');
  const toGrid = c => piston ? D - c : c, fromGrid = u => piston ? D - u : u;
  const free = eqs.map((q, i) => i).filter(i => !(fixedFF && eqs[i].id === 'FF'));
  const opts = free.map(i => {
    const u = toGrid(eqCenter(eqs[i])), lo = Math.floor(u / g + 1e-9) * g, hi = Math.ceil(u / g - 1e-9) * g;
    // 切り下げ／切り上げに加え、1グリッド外側も候補（境界にぴったり張り付いた制約を逃がすため）
    return Array.from(new Set([lo, hi, lo - g, hi + g])).map(uu => fromGrid(uu) - eqCenter(eqs[i])).sort((a, b) => Math.abs(a) - Math.abs(b));
  });
  let best = null;
  const total = opts.reduce((p, o) => p * o.length, 1);
  for (let k = 0; k < total; k++) {
    let rem = k; const delta = new Array(eqs.length).fill(0);
    free.forEach((i, j) => { const o = opts[j]; delta[i] = o[rem % o.length]; rem = Math.floor(rem / o.length); });
    if (fixedFF) { const fi = eqs.findIndex(q => q.id === 'FF'), bi = eqs.findIndex(q => q.id === 'BS'); delta[fi] = delta[bi]; }
    const move = delta.reduce((s, x) => s + Math.abs(x), 0);
    if (best && move >= best.move + 4 * g) continue; // 明らかに大きな移動は評価しない
    const t = eqs.map((q, i) => ({ ...q, s: q.s + delta[i], e: q.e + delta[i] }));
    if (t.some(q => q.s < -0.5 || q.e > D + 0.5)) continue;
    // 隣接最小離隔（並び順の維持）
    let gapOk = true;
    for (let i = 0; i < t.length - 1; i++) if (t[i + 1].s - t[i].e < pairGap(t[i], t[i + 1], rules) - 0.5) gapOk = false;
    if (!gapOk || !adjOk(t, vehicles, rules)) continue;
    const sp = spanOf(t, vehicles, rules);
    if (piston && sp.far > D + 0.5) continue;
    const ext = Math.max(0, -sp.near) + Math.max(0, sp.far - D);
    if (ext > extOld + g - 1e-6) continue;
    if (best && !(ext < best.ext - 0.5 || (Math.abs(ext - best.ext) <= 0.5 && (sp.total < best.span.total - 0.5 || (Math.abs(sp.total - best.span.total) <= 0.5 && move < best.move))))) continue;
    if (anyConflict(t, vehicles, rules)) continue;
    best = { eqs: t, span: sp, ext, move };
  }
  return best ? { ok: true, eqs: best.eqs, span: best.span } : { ok: false };
}

function analyze(cfg) {
  const { master, lifts, cats } = cfg;
  const MINP = { kei: 2350, twin: 1800 };
  const preset = cfg.minPreset || 'auto';
  const minWbOv = preset === 'custom' ? cfg.minWbOv : (MINP[preset] !== undefined ? MINP[preset] : '');
  const vs = buildVehicles(cats, cfg.selectedCats, cfg.margin, { wb: minWbOv, foh: cfg.minFohOv });
  if (preset === 'none') vs.minVeh = null;
  if (!vs.envelope) return { error: '対象車両カテゴリを1つ以上選択してください。' };
  const vehicles = [vs.envelope].concat(vs.minVeh ? [vs.minVeh] : []).concat(cfg.perCat ? vs.list : []);
  const rules = {
    buffer: cfg.buffer, ssAllow: cfg.ssAllow, hlDist: master.HL.hlDist,
    levelMargin: cfg.levelMargin, wallClear: cfg.wallClear, bodyClear: cfg.bodyClear || 0, minGap: cfg.minGap, ssBsGap: cfg.ssBsGap || 0, liftHlSkip: cfg.liftHlSkip !== false, hlNoStraddle: !!cfg.hlNoStraddle, ssBsNoWheel: !!cfg.ssBsNoWheel, ssBsNoWheelGap: Number(cfg.ssBsNoWheelGap) || 600, bsLiftOffset: (cfg.bsLiftOffset === '' || cfg.bsLiftOffset === undefined || cfg.bsLiftOffset === null) ? null : Number(cfg.bsLiftOffset), hlWallDist: cfg.hlWallDist === undefined || cfg.hlWallDist === '' ? 800 : Number(cfg.hlWallDist), ffDist: cfg.ffDist === undefined || cfg.ffDist === '' ? 1610 : Number(cfg.ffDist), ffMode: cfg.ffMode === 'min' ? 'min' : 'fixed', rangeMode: cfg.rangeMode === 'discrete' ? 'discrete' : 'continuous', liftAlign: ['center', 'hlSync'].includes(cfg.liftAlign) ? cfg.liftAlign : 'bs', ssLevelRef: cfg.ssLevelRef === 'center' ? 'center' : 'entry', driveOnMargin: cfg.driveOnMargin === undefined || cfg.driveOnMargin === '' ? 400 : Number(cfg.driveOnMargin), ffTol: Math.max(0, Number(cfg.ffTol) || 0), mode: cfg.mode,
  };
  const defs = {};
  ['SS', 'BS', 'HL'].forEach(k => defs[k] = { ...master[k], id: k, kind: 'eq' });
  if (cfg.ffOn) defs.FF = { ...master.FF, id: 'FF', kind: 'eq' };
  const lift = lifts.find(l => l.id === cfg.liftId);
  if (lift && lift.id !== 'NONE') defs.LIFT = { ...lift, id: 'LIFT', kind: 'lift', measure: lift.length / 2, centerCheck: lift.centerCheck !== undefined ? !!lift.centerCheck : lift.model !== 'MUS40UL' };
  const ids = Object.keys(defs);
  const royal = (defs.FF ? ['FF', 'SS', 'BS'] : ['SS', 'BS']).concat(defs.LIFT ? ['LIFT'] : []).concat(['HL']);
  const maxWidth = Math.max(...ids.map(k => defs[k].width));
  const widthOk = maxWidth <= cfg.W;
  const orders = permutations(ids).filter(o => {
    if (!defs.FF) return true;
    const fi = o.indexOf('FF'), bi = o.indexOf('BS');
    if (fi > bi) return false;
    // 固定モード：間に挟まる機器＋最小離隔が「BS芯〜FF前端 − BS測定点」に収まらない順列は除外
    if (rules.ffMode === 'fixed' && chainMin(o, defs, fi, bi, rules) > rules.ffDist + rules.ffTol - defs.BS.measure + 1e-6) return false;
    return true;
  });
  const results = orders.map(order => {
    const r = solveOrder(order, defs, vehicles, rules);
    if (!r) return { order, feasible: false };
    // 配置を建屋座標へ：機器は必ず建屋内 [0, D] に収める（ハード制約）
    const eqLo = Math.min(...r.eqs.map(q => q.s)), eqHi = Math.max(...r.eqs.map(q => q.e));
    const sMin = -eqLo, sMax = cfg.D - eqHi;
    const sp = r.span;
    const extAt = s => ({ L: Math.max(0, -(sp.near + s)), R: Math.max(0, sp.far + s - cfg.D) });
    let shift, fitNg = null;
    if (sMin > sMax + 0.5) {
      fitNg = `機器が建屋の有効奥行きを超過：機器列 ${Math.round(eqHi - eqLo).toLocaleString()}mm ＞ 有効奥行き ${cfg.D.toLocaleString()}mm（${Math.round(eqHi - eqLo - cfg.D).toLocaleString()}mm不足）`;
      shift = sMin;
    } else if (cfg.mode === 'piston') {
      // 奥壁は動かせない：奥側の必要範囲（車両先端＋離隔、機器＋奥壁離隔）を D 以内に
      const sFar = cfg.D - sp.far;
      if (sFar < sMin - 0.5) {
        fitNg = `機器を建屋内に収めると奥壁側が不足：必要範囲（機器始端〜車両先端＋離隔）${Math.round(sp.far + sMin).toLocaleString()}mm ＞ 有効奥行き ${cfg.D.toLocaleString()}mm（${Math.round(sMin - sFar).toLocaleString()}mm不足）`;
        shift = sMin;
      } else shift = Math.min(sFar, sMax);
    } else {
      const clamp = s => Math.max(sMin, Math.min(sMax, s));
      const cands = [clamp(-sp.near), clamp(cfg.D - sp.far), sMin, sMax];
      shift = cands[0];
      let bestE = Infinity;
      for (const s of cands) { const x = extAt(s); if (x.L + x.R < bestE - 0.5) { bestE = x.L + x.R; shift = s; } }
    }
    let eqs = r.eqs.map(q => ({ ...q, s: q.s + shift, e: q.e + shift }));
    let near = sp.near + shift, far = sp.far + shift;
    let total = sp.total;
    const ex = extAt(shift);
    let extL = ex.L, extR = ex.R;
    // 芯座標の丸めスナップ（任意）
    let snap = null;
    if (!fitNg && Number(cfg.centerSnap) > 0) {
      snap = snapCenters(eqs, order, vehicles, rules, cfg, extL + extR);
      if (snap.ok) { eqs = snap.eqs; near = snap.span.near; far = snap.span.far; total = snap.span.total; extL = Math.max(0, -near); extR = Math.max(0, far - cfg.D); }
    }
    const ext = extL + extR;
    const area = ext / 1000 * cfg.W / 1000;
    const extOk = ext <= cfg.maxExt;
    const fitOk = !fitNg && eqs.every(q => q.s >= -0.5 && q.e <= cfg.D + 0.5);
    const body = bodyCheck(eqs, order, vehicles, rules, cfg);
    const bodyOver = Math.max(0, -body.minFront) + Math.max(0, -body.minRear);
    const boxTier = boxTierOf(fitOk, ext, body, rules, cfg.maxExt);
    const hlNg = body.hlFlag && cfg.hlPass === 'ng';
    return {
      order, feasible: true, dir: r.dir, snapApplied: !!(snap && snap.ok), snapFailed: !!(snap && !snap.ok), truncated: r.truncated, nodes: r.nodes, tightHints: r.tightHints, hlSlid: r.hlSlid, liftSlid: r.liftSlid, liftAlign: r.liftAlign, bodyOver, boxTier, eqs, near, far, total, ext, extL, extR, area, body, fitOk, fitNg,
      extOk, widthOk, ok: fitOk && extOk && widthOk && body.ng.length === 0,
      warn: body.warns.length > 0,
      key: order.join('-'),
    };
  }).filter(r => r.feasible);
  results.sort((a, b) =>
    a.boxTier - b.boxTier ||
    a.ext - b.ext ||
    a.bodyOver - b.bodyOver ||
    (a.ok ? 0 : 1) - (b.ok ? 0 : 1) ||
    a.total - b.total
  );
  return { results, royal: royal.join('-'), vehicles, envelope: vs.envelope, minVeh: vs.minVeh, defs, rules, maxWidth, widthOk };
}

// 車体（先端・後端）の壁／シャッター離隔とHL通過のチェック（建屋座標）
// 箱収容ティア：0完全収容 1車体内収容 2車体はみ出し 3土間延長 4延長超過 5収容不可
const TIER_LABELS = ['完全収容', '車体内収容', '車体はみ出し', '土間延長', '延長超過', '収容不可'];
function boxTierOf(fitOk, ext, body, rules, maxExt) {
  if (!fitOk) return 5;
  if (ext > 0.5) return ext <= maxExt + 0.5 ? 3 : 4;
  if (body.minFront >= rules.bodyClear - 0.5 && body.minRear >= rules.bodyClear - 0.5) return 0;
  if (body.minFront >= -0.5 && body.minRear >= -0.5) return 1;
  return 2;
}

function bodyCheck(eqs, order, vehicles, rules, cfg) {
  const c = rules.bodyClear, D = cfg.D;
  let minFront = Infinity, minRear = Infinity, fWorst = null, rWorst = null;
  const hl = eqs.find(q => q.id === 'HL');
  let hlOverlap = [];
  for (const v of vehicles) {
    for (const t of timingsFor(eqs, v, rules.hlDist)) {
      const fc = D - t.tip, rc = t.tail;
      if (fc < minFront) { minFront = fc; fWorst = { v: v.name, timing: t.label }; }
      if (rc < minRear) { minRear = rc; rWorst = { v: v.name, timing: t.label }; }
      if (hl && t.key !== 'HL' && t.tail < hl.e && t.tip > hl.s) hlOverlap.push(t.label);
    }
    // SS乗り入れ開始時（前輪＝SS入口端）は SS測定（入口端）タイミングとして上のループに含まれる（二重判定しない）
  }
  hlOverlap = Array.from(new Set(hlOverlap));
  const ng = [], warns = [];
  const shutterNg = !!cfg.shutterHard;
  const frontName = cfg.mode === 'piston' ? '奥壁' : '出口シャッター';
  if (minFront < c - 0.5) {
    const msg = `${frontName}と車両先端の離隔 ${Math.round(minFront)}mm（${fWorst.v}・${fWorst.timing}）`;
    (cfg.mode === 'piston' || shutterNg ? ng : warns).push(msg);
  }
  if (minRear < c - 0.5) {
    const msg = minRear < 0
      ? `車両後端が入口シャッターから ${Math.round(-minRear)}mm はみ出し（${rWorst.v}・${rWorst.timing}）`
      : `入口シャッターと車両後端の離隔 ${Math.round(minRear)}mm（${rWorst.v}・${rWorst.timing}）`;
    (shutterNg ? ng : warns).push(msg);
  }
  const hlPassLine = hl && (cfg.mode === 'through' || order[order.length - 1] !== 'HL');
  const hlFlag = !!hl && cfg.hlPass !== 'ignore' && (hlPassLine || hlOverlap.length > 0);
  if (hlFlag) {
    const why = [];
    if (hlPassLine) why.push(cfg.mode === 'through' ? '通り抜け時にHL位置を通過' : 'HLより奥の機器へ進む際にHL位置を通過');
    if (hlOverlap.length) why.push(`${hlOverlap.map(l => l.endsWith('時') ? l : l + '時').join('・')}に車体がHL上に掛かる`);
    const msg = `HL要確認：${why.join('／')}（受光部・支柱のレール退避スペースを確認）`;
    (cfg.hlPass === 'ng' ? ng : warns).push(msg);
  }
  return { minFront, minRear, ng, warns, hlFlag, hlOverlap };
}

function pickPatterns(an, list) {
  const R = list || an.results;
  const byKey = k => R.find(r => r.key === k);
  const picks = [];
  const add = (r, tag, tone) => {
    if (!r) return;
    const ex = picks.find(p => p.r.key === r.key);
    if (ex) { ex.tags.push(tag); return; }
    picks.push({ r, tags: [tag], tone });
  };
  const last = r => r.order[r.order.length - 1];
  add(byKey(an.royal), '王道配置案', 'royal');
  add(R[0], an.reverse ? '最小延長・省スペース案' : (R[0] && R[0].boxTier <= 2 ? '箱内最適案' : '最小延長案'), 'best');
  // 箱内（延長0）の案があれば、変則枠もまずその中から選ぶ
  const inBox = R.filter(r => r.boxTier !== undefined && r.boxTier <= 2);
  const findV = f => (inBox.length ? inBox.find(f) : null) || R.find(f);
  add(findV(r => last(r) === 'SS'), 'SS最後尾・変則案', 'alt');
  add(findV(r => r.order[0] === 'HL'), 'HL先頭・変則案', 'alt');
  add(findV(r => r.order[0] !== 'HL' && last(r) !== 'HL'), 'HL中間・変則案', 'alt');
  for (const r of R) { if (picks.length >= 6) break; if (!picks.find(p => p.r.key === r.key)) add(r, '次点案', 'other'); }
  // 表示はランキング順位（an.results の順）で並べる
  const rank = r => an.results.indexOf(r);
  return picks.slice(0, 6).sort((a, b) => rank(a.r) - rank(b.r));
}

// ===== 配置の一言解説（現在の条件と計算結果から自動生成） =====
function explainPlan(r, an, cfg, royalR) {
  const out = [], o = r.order, n = o.length, defs = an.defs, rules = an.rules;
  const fmt = x => Math.round(x).toLocaleString();
  const lab = id => id === 'LIFT' ? (defs.LIFT ? defs.LIFT.model : 'リフト') : id;
  const hlLast = o[n - 1] === 'HL';
  const env = an.envelope;
  if (hlLast) {
    const bi = o.indexOf('BS'), li = o.indexOf('LIFT');
    const lift = defs.LIFT;
    if (lift && isDriveOn(lift) && bi >= 0 && li === bi + 1 && li === n - 2) {
      const need = lift.length + 2 * rules.driveOnMargin;
      if (need > env.length) out.push(`BS〜HL間は車長（${fmt(env.length)}mm）よりリフト長＋前後余裕（${fmt(need)}mm）が大きいため、リフト基準でBS側を後方（入口側）へ調整。`);
    }
    if (!out.length) {
      const before = o.slice(0, n - 1).filter(id => id === 'BS' || id === 'SS').reverse().map(lab).join(' → ');
      out.push(cfg.mode === 'piston'
        ? `HLを奥壁基準（HL芯〜奥壁 ${fmt(rules.hlWallDist)}mm）に固定し、最大車両の車長から ${before || '手前の機器'} へ順に配置。水平土間は ${fmt(r.total)}mm。`
        : `HLを出口側（最後尾）に置き、最大車両の車長から ${before || '手前の機器'} へ順に配置。水平土間は ${fmt(r.total)}mm。`);
    }
  } else {
    const pos = o[0] === 'HL' ? '手前' : '中央';
    if (royalR && r.total < royalR.total - 0.5) out.push(`王道では水平土間／奥行きが不足（王道比 −${fmt(royalR.total - r.total)}mm 短縮）するため、HLを${pos}側へ動かした効率優先案。受光部・レールの退避確認が必要。`);
    else out.push(`HLを${pos}側に置いた変則案${royalR ? `（王道比 ${r.total >= royalR.total ? '+' : '−'}${fmt(Math.abs(r.total - royalR.total))}mm）` : ''}。受光部・レールの退避確認が必要。`);
  }
  const fi = o.indexOf('FF'), si = o.indexOf('SS'), bi = o.indexOf('BS');
  if (fi >= 0 && fi < si && si < bi) out.push(`FF–BS固定区間（BS芯〜FF前端 ${fmt(rules.ffDist)}mm）内にSSを収め、直列配置より短縮。`);
  if (si >= 0 && bi >= 0 && si > bi) out.push('SSをBSより奥へ置くことで入口側の水平土間を短縮（標準の検査工程とは逆順）。');
  return out.slice(0, 3);
}

// ===== 逆算モード：延長0で収まる必要最小の建屋寸法 =====
function reverseAnalyze(cfg) {
  const BIG = 200000;
  const an = analyze({ ...cfg, D: BIG, W: 1e6, maxExt: 0, centerSnap: 0 });
  if (an.error) return an;
  const aisle = Number(cfg.aisle) || 0;
  const vehW = Math.max(...an.vehicles.map(v => v.width || 0));
  const baseW = Math.max(an.maxWidth, vehW);
  const minW = Math.ceil((baseW + 2 * aisle) / 10) * 10;
  const bc = an.rules.bodyClear;
  const results = an.results.map(r => {
    // 元座標（D=BIG）で車体端・機器端を求める
    let minTail = Infinity, maxTip = -Infinity;
    const ss0 = r.eqs.find(q => q.id === 'SS');
    an.vehicles.forEach(v => {
      timingsFor(r.eqs, v, an.rules.hlDist).forEach(t => { minTail = Math.min(minTail, t.tail); maxTip = Math.max(maxTip, t.tip); });
      // SS乗り入れ開始時の後端は SS測定（入口端）タイミングに含まれる
    });
    const eqLo0 = Math.min(...r.eqs.map(q => q.s)), eqHi0 = Math.max(...r.eqs.map(q => q.e));
    const bodyLo = Math.min(r.near, minTail - bc), bodyHi = cfg.mode === 'piston' ? r.far : Math.max(r.far, maxTip + bc);
    const levelD = Math.ceil(r.total / 10) * 10;
    const dBody = Math.ceil((bodyHi - bodyLo) / 10) * 10;
    const dEq = Math.ceil((cfg.mode === 'piston' ? r.far - eqLo0 : eqHi0 - eqLo0) / 10) * 10;
    const hard = !!cfg.shutterHard;
    const Do = hard ? Math.max(dBody, levelD) : levelD;
    // ピストン型：奥壁基準（far=D）。通り抜け型：入口（水平範囲または車体後端）を0に
    const off = cfg.mode === 'piston' ? Do - BIG : -(hard ? bodyLo : r.near);
    const eqs = r.eqs.map(q => ({ ...q, s: q.s + off, e: q.e + off }));
    const near = r.near + off, far = r.far + off;
    const cfgO = { ...cfg, D: Do, W: minW, maxExt: 0 };
    const body = bodyCheck(eqs, r.order, an.vehicles, an.rules, cfgO);
    return {
      ...r, eqs, near, far, D: Do, W: minW, dBody, dEq, levelD,
      ext: 0, extL: 0, extR: 0, area: 0, body, fitOk: true, fitNg: null, extOk: true, widthOk: true,
      ok: body.ng.length === 0, warn: body.warns.length > 0,
      bodyOver: Math.max(0, -body.minFront) + Math.max(0, -body.minRear), boxTier: boxTierOf(true, 0, body, an.rules, 0),
    };
  });
  results.sort((a, b) => (a.ok ? 0 : 1) - (b.ok ? 0 : 1) || a.D - b.D);
  return { ...an, results, reverse: true, minW, baseW, aisle, widthOk: true, hard: !!cfg.shutterHard };
}

if (typeof module !== 'undefined') module.exports = { analyze, reverseAnalyze, pickPatterns, conflicts, timingsFor };
if (typeof module !== 'undefined') Object.assign(module.exports, { explainPlan, centerChain, eqCenter, snapCenters, solveOrder, buildOrderConstraints, spanOf, adjOk, anyConflict });

// ===== 自動検算テスト（コンソールから window.__runSelfTest() で実行） =====
function __selfTestImpl(base) {
  const out = [];
  const ck = (name, pass, info) => out.push({ name, pass: !!pass, info: info || '' });
  const mk = o => ({ ...base.cfg, master: base.master, lifts: base.lifts, cats: base.cats, ...o });
  const ddOf = r => { const f = r.eqs.find(q => q.id === 'FF'), b = r.eqs.find(q => q.id === 'BS'); return b.s + b.measure - f.e; };
  const C4 = ['c1', 'c2', 'c3', 'c5'];
  const invariant = (an, label) => {
    let bad = 0;
    for (const r of an.results) {
      if (conflicts(r.eqs, an.vehicles, an.rules).length) bad++;
      else if (!adjOk(r.eqs, an.vehicles, an.rules)) bad++;
      else if (Math.abs(spanOf(r.eqs, an.vehicles, an.rules).total - r.total) > 0.5) bad++;
    }
    ck(`1. 全解不変条件：${label}`, bad === 0 && an.results.length > 0, `${an.results.length}案中 違反${bad}`);
  };
  try {
    // 1. 全解不変条件（代表ケース）
    const cases = [
      ['既定', {}], ['LM7600＋FF', { liftId: 'LM7600', ffOn: true }], ['LM8334・通り抜け', { liftId: 'LM8334', mode: 'through' }],
      ['MUS40UL＋FF・4車種', { liftId: 'MUS40UL', ffOn: true, selectedCats: C4 }], ['HL跨ぎ禁止', { liftId: 'LM7600', hlNoStraddle: true, selectedCats: C4 }],
      ['SS–BS隙間制御', { liftId: 'LM7600', ssBsNoWheel: true, selectedCats: C4 }], ['FF下限モード', { ffOn: true, ffMode: 'min', liftId: 'LM7600' }],
    ];
    for (const [label, o] of cases) for (const rm of ['continuous', 'discrete']) invariant(analyze(mk({ ...o, rangeMode: rm })), `${label}（${rm === 'continuous' ? '連続' : '離散'}）`);
    // 2. FF固定＋LM7600除外
    { const an = analyze(mk({ ffOn: true, ffMode: 'fixed', ffDist: 1610, ffTol: 0, liftId: 'LM7600' }));
      const between = an.results.filter(r => { const f = r.order.indexOf('FF'), l = r.order.indexOf('LIFT'), b = r.order.indexOf('BS'); return f < l && l < b; }).length;
      const off = an.results.filter(r => Math.abs(ddOf(r) - 1610) > 0.5).length;
      ck('2. FF固定：FF→LM7600→BSを含む順列なし／全解 BS芯〜FF前端=1610', between === 0 && off === 0 && an.results.length > 0, `挟み順列${between}・寸法外${off}・${an.results.length}案`); }
    // 3. FF→SS→BS→LM7600→HL
    { const an = analyze(mk({ D: 13000, selectedCats: C4, ffOn: true, ffMode: 'fixed', ffDist: 1610, ffTol: 0, liftId: 'LM7600', hlWallDist: 1000, rangeMode: 'discrete' }));
      const r = an.results.find(x => x.key === 'FF-SS-BS-LIFT-HL');
      ck('3. （離散）FF→SS→BS→LM7600→HL：延長0・12,403mm以下・FF寸法1610', r && r.ext === 0 && r.total <= 12404 && Math.abs(ddOf(r) - 1610) <= 0.5, r ? `total ${Math.round(r.total)}・ext ${Math.round(r.ext)}・FF ${Math.round(ddOf(r))}` : 'なし'); }
    // 4. SS→BS→LM7600→HL（FFなし）
    { const an = analyze(mk({ D: 13000, selectedCats: C4, ffOn: false, liftId: 'LM7600', hlWallDist: 1000, rangeMode: 'discrete', liftAlign: 'bs' }));
      const r = an.results.find(x => x.key === 'SS-BS-LIFT-HL');
      let info = 'なし', pass = false;
      if (r) {
        const bs = r.eqs.find(q => q.id === 'BS'), lf = r.eqs.find(q => q.id === 'LIFT'), hl = r.eqs.find(q => q.id === 'HL');
        const rw = timingsFor(r.eqs, an.vehicles[0], an.rules.hlDist).find(t => t.key === 'LIFT').rw;
        const gBL = lf.s - bs.e, gLH = hl.s - lf.e;
        pass = r.total <= 12404 && Math.abs(rw - (bs.e + 100)) <= 50 && gBL <= gLH;
        info = `total ${Math.round(r.total)}・検車時後輪芯 BS前端+${Math.round(rw - bs.e)}・BS–LM ${Math.round(gBL)} / LM–HL ${Math.round(gLH)}`;
      }
      ck('4. （離散・BS寄せ）SS→BS→LM7600→HL：12,403mm以下・リフトがBS寄り', pass, info); }
    // 8. 連続レンジ保証：中間WBの死角がないこと
    { const an = analyze(mk({ rangeMode: 'continuous', selectedCats: C4, minPreset: 'kei', liftId: 'LM7600', ssBsGap: 200, hlWallDist: 900 }));
      const r = an.results.find(x => x.key === 'SS-BS-LIFT-HL');
      let pass = false, info = 'なし';
      if (r) {
        const bs = r.eqs.find(q => q.id === 'BS'), hl = r.eqs.find(q => q.id === 'HL'), ss = r.eqs.find(q => q.id === 'SS');
        const c5 = an.vehicles.find(v => v.id === 'c5');
        const t5 = c5 && timingsFor([hl], c5, an.rules.hlDist).find(t => t.key === 'HL');
        const inGap = t5 && t5.rw > ss.e && t5.rw < bs.s;
        // 中間車両（WB 2,350〜4,000 を25mm刻み × FOH 700/950/1,100）を個別に検算
        let viol = 0;
        for (let wb = 2350; wb <= 4000; wb += 25) for (const foh of [700, 950, 1100]) {
          if (conflicts(r.eqs, [{ id: 'syn', name: 'syn', wb, foh, roh: 1000, width: 1900 }], { ...an.rules, rangeMode: 'discrete' }).length) viol++;
        }
        const gapBH = hl.s - bs.e;
        pass = !inGap && viol === 0 && gapBH >= 6200 - 0.5 && r.total >= 13152 - 0.5;
        info = `total ${Math.round(r.total)}・BS前端〜HL始端 ${Math.round(gapBH)}・4tロングの隙間落ち ${inGap ? 'あり' : 'なし'}・中間車両の干渉 ${viol}件`;
      }
      ck('8. 連続レンジ：SS→BS→LM7600→HL のHL測定時に中間WBもBS非干渉', pass, info); }
    // 11. 既定（BS寄せ）：WB 4,000 / FOH 1,100 / BS–HL 6,200 条件
    { const an = analyze(mk({ rangeMode: 'continuous', selectedCats: C4, minPreset: 'kei', liftId: 'LM7600', ssBsGap: 200, hlWallDist: 900 }));
      const r = an.results.find(x => x.key === 'SS-BS-LIFT-HL');
      let pass = false, info = 'なし';
      if (r) {
        const bs = r.eqs.find(q => q.id === 'BS'), lf = r.eqs.find(q => q.id === 'LIFT'), hl = r.eqs.find(q => q.id === 'HL');
        const tip = timingsFor([lf], an.vehicles[0], an.rules.hlDist).find(t => t.key === 'LIFT').tip;
        const gBL = lf.s - bs.e, gLH = hl.s - lf.e, tipToHl = hl.s + hl.measure - tip;
        pass = an.rules.liftAlign === 'bs' && Math.abs(gBL - 1360) <= 1 && Math.abs(gLH - 3360) <= 1 && Math.abs(tipToHl - 1000) <= 1;
        info = `既定=${an.rules.liftAlign}・BS–LM ${Math.round(gBL)}・LM–HL ${Math.round(gLH)}・検車時先端〜HL受光部 ${Math.round(tipToHl)}`;
      }
      ck('11. 既定のBS寄せ：BS–LM7600=1,360・LM7600–HL=3,360・検車時先端〜HL受光部=1,000', pass, info); }
    // 17. ドライブオン式リフトの前後余裕
    { const an = analyze(mk({ liftId: 'MUS40UL', driveOnMargin: 400 }));
      let bad = 0;
      for (const r of an.results) for (let i = 0; i < r.eqs.length - 1; i++) {
        const a = r.eqs[i], q = r.eqs[i + 1];
        if ((a.id === 'LIFT' || q.id === 'LIFT') && q.s - a.e < 400 - 0.5) bad++;
      }
      const royal = an.results.find(x => x.key === an.royal);
      ck('17. ドライブオン式（MUS40UL）：リフト前後の間隔≧400mm', bad === 0 && an.results.length > 0 && an.royal === 'SS-BS-LIFT-HL', `${an.results.length}案中 不足${bad}・王道 ${an.royal}${royal ? '・' + Math.round(royal.total) + 'mm' : ''}`); }
    // 15. SS測定＝入口端・SS通過完了＝出口端
    { const an = analyze(mk({})), r = an.results[0], ss = r.eqs.find(q => q.id === 'SS');
      const ts = timingsFor([ss], an.vehicles[0], an.rules.hlDist);
      const t = ts.find(x => x.key === 'SS'), tx = ts.find(x => x.key === 'SSX');
      ck('15. SS測定の前輪＝SS入口端（q.s）・SS通過完了の前輪＝SS出口端（q.e）', t && tx && Math.abs(t.fw - ss.s) <= 1e-6 && Math.abs(tx.fw - ss.e) <= 1e-6 && Math.abs(t.rw - (ss.s - an.vehicles[0].wb)) <= 1e-6 && tx.exitOnly && tx.nm.length === 0,
        t && tx ? `SS測定 fw ${Math.round(t.fw)}＝入口端 ${Math.round(ss.s)}・SS通過完了 fw ${Math.round(tx.fw)}＝出口端 ${Math.round(ss.e)}` : 'タイミングなし'); }
    // 16. D=10m・LM7600：全解でSS測定（入口端）時のMIN後輪がBSに掛からない／SS芯基準の水平土間が入口端の後輪で上書きされない
    { const an = analyze(mk({ D: 10000, liftId: 'LM7600', selectedCats: C4, minPreset: 'kei' }));
      const mn = an.vehicles.find(v => v.id === 'MIN'), b = an.rules.buffer;
      let hit = 0;
      for (const r of an.results) {
        const ss = r.eqs.find(q => q.id === 'SS'), bs = r.eqs.find(q => q.id === 'BS');
        const rw = timingsFor([ss], mn, an.rules.hlDist).find(x => x.key === 'SS').rw;
        if (rw > bs.s - b + 0.5 && rw < bs.e + b - 0.5) hit++;
      }
      const e1 = analyze(mk({ ssLevelRef: 'entry' })), c1 = analyze(mk({ ssLevelRef: 'center' }));
      const re = e1.results.find(x => x.key === 'SS-BS-HL'), rc = c1.results.find(x => x.key === 'SS-BS-HL');
      const diff = re && rc ? Math.round(re.total - rc.total) : null;
      ck('16. SS測定（入口端）の後輪がBSに掛からない・SS芯基準の水平土間（入口端基準より 285mm 短い）', hit === 0 && an.results.length > 0 && diff === 285, `${an.results.length}案中 BS掛かり${hit}・SS→BS→HL 入口端基準 ${re ? Math.round(re.total) : '-'} / SS芯基準 ${rc ? Math.round(rc.total) : '-'}（差 ${diff}）`); }
    // 12. 芯々チェーン寸法の合計（丸め誤差0）
    { let bad = 0, cnt = 0;
      for (const o of [{}, { liftId: 'LM7600', ffOn: true, selectedCats: C4 }, { liftId: 'MUS40UL', D: 9000 }, { mode: 'through', liftId: 'LM8334', D: 9000 }]) {
        const an = analyze(mk(o)), D = mk(o).D;
        for (const r of an.results) {
          cnt++;
          const ch = centerChain(r.eqs, D, r.near, r.far, 'center');
          const expect = Math.round(Math.max(D, r.far)) - Math.round(Math.min(0, r.near));
          if (ch.sum !== expect || (r.ext === 0 && r.near >= -0.5 && r.far <= D + 0.5 && ch.sum !== D)) bad++;
        }
      }
      ck('12. 芯々チェーン寸法：区間合計＝D（延長0）／端点間（延長時）で丸め誤差0', bad === 0 && cnt > 0, `${cnt}案中 不一致${bad}`); }
    // 13. HL測定タイミングは受光部（s＋measure）基準のまま
    { const an = analyze(mk({})), r = an.results[0], hl = r.eqs.find(q => q.id === 'HL');
      const t = timingsFor([hl], an.vehicles[0], an.rules.hlDist).find(x => x.key === 'HL');
      const okFace = Math.abs(t.tip - (hl.s + hl.measure - an.rules.hlDist)) <= 1e-6 && Math.abs(t.tip - (eqCenter(hl) - an.rules.hlDist)) > 300;
      ck('13. HL測定：車両先端＝受光部（s＋measure）−1,000（芯基準にズレていない）', okFace && hl.measure === 0, `先端 ${Math.round(t.tip)}・受光部 ${Math.round(hl.s + hl.measure)}・芯 ${Math.round(eqCenter(hl))}`); }
    // 14. 芯座標スナップ（10mm）
    { let bad = 0, cnt = 0, snapped = 0, fb = 0;
      for (const o of [{ liftId: 'LM7600', ffOn: true, ffMode: 'fixed', selectedCats: C4 }, { liftId: 'LM7600' }, { mode: 'through', liftId: 'MUS40UL', ffOn: true }, {}]) {
        const an = analyze(mk({ ...o, centerSnap: 10 }));
        for (const r of an.results) {
          cnt++; if (r.snapApplied) snapped++; if (r.snapFailed) fb++;
          if (conflicts(r.eqs, an.vehicles, an.rules).length || !adjOk(r.eqs, an.vehicles, an.rules)) bad++;
          if (r.eqs.some(q => q.id === 'FF') && an.rules.ffMode === 'fixed' && Math.abs(ddOf(r) - an.rules.ffDist) > 0.5) bad++;
          if (r.snapApplied) { const D = mk(o).D; if (r.eqs.some(q => { const u = (mk(o).mode === 'piston' ? D - eqCenter(q) : eqCenter(q)); return Math.abs(u / 10 - Math.round(u / 10)) > 1e-6 && !(q.id === 'FF'); })) bad++; }
        }
      }
      ck('14. 芯スナップ10mm：全解で干渉なし・隣接ルール維持・FF固定寸法維持', bad === 0 && cnt > 0, `${cnt}案（丸め適用${snapped}・厳密値フォールバック${fb}）違反${bad}`); }
    // 9. 王道配置の自動切替
    { const a1 = analyze(mk({ ffOn: true, liftId: 'LM7600' })), a0 = analyze(mk({ ffOn: false, liftId: 'LM7600' }));
      ck('9. 王道配置：FFありは FF→SS→BS→…、FFなしは SS→BS→…', a1.royal === 'FF-SS-BS-LIFT-HL' && a0.royal === 'SS-BS-LIFT-HL', `FFあり ${a1.royal}／FFなし ${a0.royal}`); }
    // 10. 実図面条件：FF→SS→BS→LM7600→HL（連続レンジ・HL奥壁800・リフト中央寄せ）
    { const an = analyze(mk({ D: 13000, hlWallDist: 800, ffOn: true, ffDist: 1610, ffMode: 'fixed', ffTol: 0, ssBsGap: 100, liftId: 'LM7600', rangeMode: 'continuous', selectedCats: C4, minPreset: 'kei', liftAlign: 'center' }));
      const r = an.results.find(x => x.key === 'FF-SS-BS-LIFT-HL');
      let pass = false, info = 'なし';
      if (r) {
        const bs = r.eqs.find(q => q.id === 'BS'), lf = r.eqs.find(q => q.id === 'LIFT'), hl = r.eqs.find(q => q.id === 'HL');
        const mid = (bs.e + hl.s) / 2, lc = lf.s + lf.length / 2;
        pass = r.ext === 0 && Math.abs(r.total - 12953) <= 1 && Math.abs(lc - mid) <= 1;
        info = `ext ${Math.round(r.ext)}・total ${Math.round(r.total)}・リフト中心−BS〜HL中点 ${Math.round(lc - mid)}mm（BS–LM ${Math.round(lf.s - bs.e)} / LM–HL ${Math.round(hl.s - lf.e)}）`;
      }
      ck('10. 実図面条件：FF→SS→BS→LM7600→HL が D=13m で延長0・約12,953mm・リフト中央寄せ', pass, info); }
    // 5b. D=10m（既定の奥壁〜HL芯 800）
    { const an = analyze(mk({ D: 10000, liftId: 'NONE', ffOn: false, selectedCats: ['c1', 'c2', 'c3'], minPreset: 'kei' }));
      const r0 = an.results[0];
      ck('5b. D=10m（既定値）：BS→SS→HL が #1・7,901mm以下', r0 && r0.key === 'BS-SS-HL' && r0.total <= 7901, r0 ? `#1 ${r0.key}・total ${Math.round(r0.total)}・奥壁〜HL芯 ${an.rules.hlWallDist}` : 'なし'); }
    // 5. D=10m リフトなし
    { const an = analyze(mk({ D: 10000, liftId: 'NONE', ffOn: false, selectedCats: ['c1', 'c2', 'c3'], minPreset: 'kei', hlWallDist: 900 }));
      const r0 = an.results[0], iA = an.results.findIndex(x => x.key === 'BS-SS-HL'), iB = an.results.findIndex(x => x.key === 'SS-HL-BS');
      ck('5. D=10m：BS→SS→HL が #1（完全収容・延長0・7,901mm以下）', r0 && r0.key === 'BS-SS-HL' && r0.boxTier === 0 && r0.ext === 0 && r0.total <= 7901 && (iB < 0 || iA < iB), r0 ? `#1 ${r0.key}・tier ${r0.boxTier}・total ${Math.round(r0.total)}・SS→HL→BSは#${iB + 1}` : 'なし'); }
    // 6. 全件NG安全性
    { let threw = false, an = null; try { an = analyze(mk({ ssBsNoWheel: true, ssBsGap: 100, ssBsNoWheelGap: 100 })); } catch (e) { threw = true; }
      const adj = an ? an.results.filter(r => r.order.some((id, i) => i > 0 && isSsBsPair({ id }, { id: r.order[i - 1] }))).length : -1;
      ck('6a. SS–BS隙間100mm上限（矛盾）：例外なし・SS–BS隣接の順列は全除外', !threw && adj === 0, threw ? '例外' : `残り${an.results.length}案（SS–BSが隣接しない並びのみ）`);
      let threw2 = false, an2 = null; try { an2 = analyze(mk({ ffOn: true, ffMode: 'fixed', ffDist: 100 })); } catch (e) { threw2 = true; }
      ck('6b. 全順列が矛盾（FF固定100mm）：例外なし・results.length===0', !threw2 && an2 && an2.results.length === 0, threw2 ? '例外' : `${an2.results.length}案`); }
    // 7. 逆算＋shutterHard
    { const ra = reverseAnalyze(mk({ calcMode: 'reverse', shutterHard: true, liftId: 'LM7600', ffOn: true, selectedCats: C4, aisle: 600 }));
      const bc = ra.rules.bodyClear, okR = ra.results.filter(r => r.ok);
      const bad = okR.filter(r => !(r.ext === 0 && r.body.minFront >= bc - 0.5 && r.body.minRear >= bc - 0.5)).length;
      ck('7. 逆算＋シャッター内収容：全成立案 延長0・前後端離隔≧車体離隔', okR.length > 0 && bad === 0, `${okR.length}案中 違反${bad}`); }
  } catch (err) { ck('例外', false, String(err && err.stack || err)); }
  const passed = out.filter(o => o.pass).length;
  return { passed, total: out.length, allPass: passed === out.length, results: out };
}
if (typeof module !== 'undefined') module.exports.__selfTestImpl = __selfTestImpl;
