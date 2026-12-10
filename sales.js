'use strict';
// 출고·판매 분석: 이카운트 출고, OKPOS 매장 판매, 네이버·쿠팡 온라인을
// 기간·비교·측정값·조건·보기 기준을 골라 한 화면에서 봅니다. app.js 다음에 읽습니다.

const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac']; // dataviz 검증 통과(판 바탕 #efefea·#fbfbf8)
const OTHER = '#b9b9b2', REST = '나머지'; // 상위 5개 밖은 회색 '나머지'로 묶음

const SETS = {
  ship: {
    name: '출고', src: '이카운트', table: 'ship_daily', date: 'day', monthly: false,
    cols: 'id,day,grp,channel,customer,center,beer,pack,item,warehouse,kind,qty,liters,amount',
    dims: {grp: '거래처 묶음', customer: '거래처', beer: '맥주', pack: '포장', center: '편의점 센터', item: '품목',
      warehouse: '창고', kind: '구분', channel: '채널', _month: '월'},
    measures: {amount: '금액', liters: '리터', qty: '수량', customers: '거래처 수'},
    by: ['grp'],
    drill: {grp: 'customer', customer: 'beer', beer: 'pack', pack: 'item', center: 'beer', channel: 'customer',
      warehouse: 'grp', kind: 'customer', item: 'customer', _month: 'grp'},
    empty: {beer: '미분류', center: '(센터 없음)', pack: '미분류', item: '(품목 없음)', warehouse: '(창고 없음)', channel: '기타'},
    note: '금액은 공급가액(부가세 뺀 금액), 수량은 포장 단위(케그 1개, 캔 1개)입니다.',
  },
  store: {
    name: '매장 판매', src: 'OKPOS', table: 'store_monthly', date: 'month', monthly: true,
    cols: 'id,month,shop_code,shop_name,store_type,category,menu,beer,qty,liters,amount',
    dims: {store_type: '매장 구분', shop_name: '매장', beer: '맥주', category: '분류', menu: '메뉴', _month: '월'},
    measures: {amount: '금액', qty: '잔 수', liters: '우리 맥주 리터', shops: '매장 수'},
    by: ['store_type'],
    drill: {store_type: 'shop_name', shop_name: 'beer', beer: 'menu', category: 'beer', menu: 'shop_name', _month: 'store_type'},
    empty: {beer: '다른 맥주', category: '기타', menu: '(메뉴 없음)'},
    note: 'OKPOS는 달마다 합계로 받습니다. 금액은 할인 뒤 판매 금액, 리터는 우리 맥주만(잔 400ml, 소맥 350ml)입니다.',
  },
  online: {
    name: '온라인', src: '네이버·쿠팡', table: 'online_daily', date: 'day', monthly: false,
    cols: 'id,day,channel,product,qty,amount',
    dims: {channel: '채널', product: '상품', _month: '월'},
    measures: {amount: '금액', qty: '수량'},
    by: ['channel'],
    drill: {channel: 'product', product: 'channel', _month: 'channel'},
    empty: {product: '(상품 없음)'},
    note: 'G마켓·옥션은 아직 연결하지 않았습니다. 이카운트 출고의 온라인 묶음과 더하지 않습니다.',
  },
};
const STORE_TYPES = ['직영점', '가맹점', '맥주직판점'];
const RANGES = [['m0', '이번 달'], ['m1', '지난달'], ['3m', '최근 3개월'], ['6m', '최근 6개월'], ['y0', '올해'], ['all', '전체']];
const CMPS = [['prev', '지난 기간'], ['yoy', '작년 같은 기간'], ['none', '비교 안 함']];
const GRAINS = [['day', '일'], ['week', '주'], ['month', '월']];
const ROW_LIMIT = 100;

/* ---------- 날짜 ---------- */
const pad2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return iso(d); };
const monthStart = s => s.slice(0, 8) + '01';
const monthEnd = s => { const d = parseD(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
function addMonths(s, n) {
  const d = parseD(s), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return iso(d);
}
const monthsSpan = (a, b) => (parseD(b).getFullYear() - parseD(a).getFullYear()) * 12 + parseD(b).getMonth() - parseD(a).getMonth() + 1;
const dayLabel = s => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;

// 기간 버튼은 마지막 자료 날 기준(빈 날과 비교하지 않음). 월 자료(OKPOS)는 다 찬 달까지만:
// 이번 달 줄은 어제까지 합계라 지난달 전체와 견주면 안 맞음
function lastDay(rows, monthly) {
  const last = rows.reduce((a, r) => r._d > a ? r._d : a, ''), today = iso(new Date());
  if (!last) return today;
  if (!monthly) return last < today ? last : today;
  return monthEnd(last) < today ? monthEnd(last) : monthEnd(addMonths(monthStart(last), -1));
}
console.assert(lastDay([{_d: '2020-05-01'}], true) === '2020-05-31' && lastDay([{_d: '2999-01-01'}], true) === '2998-12-31', 'lastDay'); // 다 찬 달 / 아직 안 찬 달
function rangeDates(k, rows, monthly) {
  const t = lastDay(rows, monthly), ms = monthStart(t);
  if (k === 'm0') return [ms, t];
  if (k === 'm1') { const f = addMonths(ms, -1); return [f, monthEnd(f)]; }
  if (k === '3m') return [addMonths(ms, -2), t];
  if (k === '6m') return [addMonths(ms, -5), t];
  if (k === 'y0') return [t.slice(0, 4) + '-01-01', t];
  return [rows.reduce((a, r) => r._d < a ? r._d : a, rows[0]?._d || ms), t];
}

// 비교 기간: 1일에 시작하면 같은 달 수만큼 앞으로(이번 달 1~10일 → 지난달 1~10일), 아니면 같은 일수만큼 앞으로
function cmpDates(from, to, how) {
  const shift = n => { const t = addMonths(to, n); return [addMonths(from, n), to === monthEnd(to) ? monthEnd(t) : t]; };
  if (how === 'yoy') return shift(-12);
  if (from.endsWith('-01')) return shift(-monthsSpan(from, to));
  const len = Math.round((parseD(to) - parseD(from)) / 864e5) + 1;
  return [addDays(from, -len), addDays(from, -1)];
}
{ // 자체 점검
  const a = cmpDates('2026-12-01', '2026-12-10', 'prev'), b = cmpDates('2026-11-01', '2026-11-30', 'prev'),
    c = cmpDates('2026-10-01', '2026-12-10', 'yoy'), e = cmpDates('2026-12-05', '2026-12-10', 'prev');
  console.assert(a.join() === '2026-11-01,2026-11-10' && b.join() === '2026-10-01,2026-10-31' &&
    c.join() === '2025-10-01,2025-12-10' && e.join() === '2026-11-29,2026-12-04', 'cmpDates', a, b, c, e);
}

const autoGrain = (from, to) => { const n = (parseD(to) - parseD(from)) / 864e5; return n <= 35 ? 'day' : n <= 130 ? 'week' : 'month'; };
function bucketOf(d, t) {
  if (t === 'month') return d.slice(0, 7);
  if (t === 'week') { const x = parseD(d); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return iso(x); }
  return d;
}
function bucketList(from, to, t) {
  const out = [];
  if (t === 'month') for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) out.push(m.slice(0, 7));
  else for (let d = bucketOf(from, t); d <= to; d = addDays(d, t === 'week' ? 7 : 1)) out.push(d);
  return out;
}
function bucketSpan(k, t) {
  if (t === 'month') { const f = k + '-01'; return [f, monthEnd(f)]; }
  return t === 'week' ? [k, addDays(k, 6)] : [k, k];
}
const bucketLabel = (k, t) => t === 'month' ? `${+k.slice(5, 7)}월` : t === 'week' ? `${dayLabel(k)}~` : dayLabel(k);

/* ---------- 자료 ---------- */
const salesCache = {};
let salesLoads = null;

function prepRows(key, rows) {
  const ds = SETS[key];
  for (const r of rows) {
    r._d = r[ds.date];
    r._month = r._d.slice(0, 7);
    for (const [k, label] of Object.entries(ds.empty)) if (!r[k]) r[k] = label;
    if (r.warehouse) r.warehouse = r.warehouse.replace(/^.*_/, '');
  }
  return rows;
}

async function loadSet(key) {
  if (salesCache[key]) return salesCache[key];
  const ds = SETS[key];
  const head = await sb.from(ds.table).select('id', {count: 'exact', head: true});
  if (head.error) throw head.error;
  // shortcut: 표 전체를 1,000줄씩 받아 브라우저에서 묶음. 수십만 줄이 되면 기간을 걸어 받도록 바꿈.
  const pages = await Promise.all([...Array(Math.ceil((head.count || 0) / 1000))].map((_, i) =>
    sb.from(ds.table).select(ds.cols).order('id').range(i * 1000, i * 1000 + 999)));
  const bad = pages.find(p => p.error);
  if (bad) throw bad.error;
  return salesCache[key] = prepRows(key, pages.flatMap(p => p.data));
}

async function loadLoads() {
  if (salesLoads) return salesLoads;
  const {data, error} = await sb.from('data_loads').select('kind,loaded_at,ok,note').order('loaded_at', {ascending: false}).limit(30);
  return salesLoads = error ? [] : data;
}

/* ---------- 묶기 ---------- */
const newAcc = () => ({amount: 0, qty: 0, liters: 0, customers: new Set(), shops: new Set()});
function addAcc(a, r) {
  a.amount += +r.amount || 0; a.qty += +r.qty || 0; a.liters += +r.liters || 0;
  if (r.customer) a.customers.add(r.customer);
  if (r.shop_code) a.shops.add(r.shop_code);
}
const valOf = (a, m) => !a ? 0 : m === 'customers' ? a.customers.size : m === 'shops' ? a.shops.size : a[m];
const isCount = m => m === 'customers' || m === 'shops';
function sumRows(rows) { const a = newAcc(); rows.forEach(r => addAcc(a, r)); return a; }
function groupBy(rows, by) {
  const g = new Map();
  for (const r of rows) {
    const key = by.map(k => r[k]).join('\u0001');
    let a = g.get(key);
    if (!a) g.set(key, a = newAcc());
    addAcc(a, r);
  }
  return g;
}
const keyParts = key => key === '' ? [] : key.split('\u0001');

/* ---------- 모양 ---------- */
const wonShort = v => { const a = Math.abs(v); return a >= 1e8 ? `${(v / 1e8).toFixed(a >= 1e10 ? 0 : 1)}억` : a >= 1e4 ? `${fmt(Math.round(v / 1e4))}만` : fmt(Math.round(v)); };
function fmtVal(v, m, short) {
  if (m === 'amount') return short ? wonShort(v) + '원' : fmt(Math.round(v)) + '원';
  if (m === 'liters') return fmt(Math.round(v)) + 'L';
  if (isCount(m)) return fmt(v) + '곳';
  return fmt(Math.round(v * 10) / 10);
}
function deltaHtml(v, pv, on) {
  if (!on) return '';
  if (!pv) return v ? '<span class="dl">비교 자료 없음</span>' : '';
  const p = (v / pv - 1) * 100;
  return `<span class="dl ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}%</span>`;
}

/* ---------- 상태 ---------- */
let A = null;
const salesDefault = (d, keep = {}) => ({d, range: keep.range ?? '3m', from: keep.from, to: keep.to, by: [...SETS[d].by],
  f: {}, m: 'amount', cmp: keep.cmp ?? 'prev', t: null, _fdim: '', _all: false});

function readSalesState() {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const d = SETS[q.get('d')] ? q.get('d') : 'ship', ds = SETS[d], s = salesDefault(d);
  if (q.get('from') && q.get('to')) { s.from = q.get('from'); s.to = q.get('to'); s.range = ''; }
  else if (RANGES.some(([k]) => k === q.get('range'))) s.range = q.get('range');
  if (q.has('by')) s.by = q.get('by').split(',').filter(k => ds.dims[k]);
  try { s.f = JSON.parse(q.get('f') || '{}'); } catch { s.f = {}; }
  s.f = Object.fromEntries(Object.entries(s.f).filter(([k, v]) => ds.dims[k] && typeof v === 'string'));
  if (ds.measures[q.get('m')]) s.m = q.get('m');
  if (CMPS.some(([k]) => k === q.get('cmp'))) s.cmp = q.get('cmp');
  if (GRAINS.some(([k]) => k === q.get('t'))) s.t = q.get('t');
  return s;
}
function writeSalesState() {
  const q = new URLSearchParams({d: A.d});
  if (A.range) q.set('range', A.range); else { q.set('from', A.from); q.set('to', A.to); }
  q.set('by', A.by.join(','));
  if (Object.keys(A.f).length) q.set('f', JSON.stringify(A.f));
  q.set('m', A.m); q.set('cmp', A.cmp); q.set('t', A.t);
  history.replaceState(null, '', '#sales?' + q);
}

/* ---------- 그리기 ---------- */
const seg = (act, items, on, label) => `<div class="seg" role="group" aria-label="${label}">${items.map(([k, t]) =>
  `<button type="button" data-a="${act}" data-v="${k}" aria-pressed="${k === on}">${t}</button>`).join('')}</div>`;

async function renderSales() {
  A = readSalesState();
  const ds = SETS[A.d];
  if (!sb) { view.innerHTML = salesMessage('로그인 도구를 불러오지 못했습니다.', '인터넷 연결을 확인한 뒤 새로고침해 주세요.'); return; }
  if (!salesCache[A.d]) {
    view.innerHTML = `<div class="sk sk-line"></div><div class="sk sk-ctl"></div><div class="grid">${'<div class="sk sk-kpi span-3"></div>'.repeat(4)}<div class="sk sk-big span-12"></div></div>`;
    view.setAttribute('aria-busy', 'true');
    try { await Promise.all([loadSet(A.d), loadLoads()]); }
    catch (e) {
      view.removeAttribute('aria-busy');
      view.innerHTML = salesMessage(`${ds.name} 자료를 불러오지 못했습니다.`, `${e.message || e}`, true);
      return;
    } finally { view.removeAttribute('aria-busy'); }
    if (current !== 'sales') return;
  }
  drawSales();
}

const salesMessage = (title, body, retry) => `<section class="panel empty"><h1>${esc(title)}</h1><p>${esc(body)}</p>
  ${retry ? '<button class="btn btn-dark" type="button" data-a="retry">다시 불러오기</button>' : ''}</section>`;

function drawSales() {
  const ds = SETS[A.d], all = salesCache[A.d];
  const load = (salesLoads || []).find(l => l.ok && l.kind.startsWith(ds.name));
  const loadText = load ? `${new Date(load.loaded_at).toLocaleString('ko-KR', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'})} 올림` : '';
  setLive('ok', `${ds.src} ${loadText || '자료'}`);
  const dl = d => ds.monthly ? `${+d.slice(5, 7)}월` : dayLabel(d);
  const first = all.reduce((a, r) => r._d < a ? r._d : a, all[0]?._d || ''), last = all.reduce((a, r) => r._d > a ? r._d : a, '');
  const head = `<section class="sales-head">
      <div><h1>출고·판매</h1><p>${esc(ds.src)} 자료${all.length ? `, ${dl(first)} ~ ${dl(last)}` : ''}${loadText ? `, ${loadText}` : ''}${
        A.range && all.length && lastDay(all, ds.monthly) < iso(new Date()) ? `. 기간 버튼은 ${ds.monthly ? '다 찬 달' : '마지막 자료 날'}(${dl(lastDay(all, ds.monthly))})까지 봅니다` : ''}</p></div>
      ${seg('d', Object.entries(SETS).map(([k, s]) => [k, s.name]), A.d, '자료')}
    </section>`;
  if (!all.length) {
    view.innerHTML = `<div class="sales">${head + salesMessage('아직 올라온 자료가 없습니다.', '회사 PC에서 2_자료_올리기.bat을 실행하면 채워집니다.')}</div>`;
    return;
  }
  if (A.range) [A.from, A.to] = rangeDates(A.range, all, ds.monthly);
  if (A.from > A.to) [A.from, A.to] = [A.to, A.from];
  A.t = ds.monthly ? 'month' : A.t || autoGrain(A.from, A.to);
  writeSalesState();

  const inRange = (rows, f, t) => { const s = ds.monthly ? monthStart(f) : f; return rows.filter(r => r._d >= s && r._d <= t); };
  const filt = (rows, skip) => rows.filter(r => Object.entries(A.f).every(([k, v]) => k === skip || String(r[k]) === v));
  const base = filt(all);
  const cur = inRange(base, A.from, A.to);
  const cmpOn = A.cmp !== 'none';
  const [cf, ct] = cmpOn ? cmpDates(A.from, A.to, A.cmp) : [];
  const prev = cmpOn ? inRange(base, cf, ct) : [];
  const tot = sumRows(cur), ptot = sumRows(prev);

  // 기간·비교·조건
  const dims = Object.entries(ds.dims);
  const fdimOpts = dims.filter(([k]) => k !== '_month' && !(k in A.f));
  let valueSelect = '';
  if (A._fdim) {
    const g = [...groupBy(inRange(filt(all), A.from, A.to), [A._fdim])].sort((a, b) => b[1].amount - a[1].amount);
    valueSelect = `<label class="sel"><span class="sr">값</span><select data-a="fval"><option value="">${esc(ds.dims[A._fdim])} 고르기</option>
      ${g.map(([k, a]) => `<option value="${esc(k)}">${esc(k)} (${wonShort(a.amount)})</option>`).join('')}</select></label>`;
  }
  const controls = `<section class="panel ctl">
      <div class="ctl-row">
        ${seg('range', RANGES, A.range, '기간')}
        <span class="dates"><input type="date" data-a="from" value="${A.from}" aria-label="시작일"> ~ <input type="date" data-a="to" value="${A.to}" aria-label="종료일"></span>
      </div>
      <div class="ctl-row">
        <span class="ctl-label">비교</span>${seg('cmp', CMPS, A.cmp, '비교')}
        ${cmpOn ? `<span class="ctl-note">${dayLabel(cf)} ~ ${dayLabel(ct)}${A.cmp === 'yoy' ? ` (${cf.slice(0, 4)}년)` : ''}</span>` : ''}
      </div>
      <div class="ctl-row">
        <span class="ctl-label">조건</span>
        ${Object.entries(A.f).map(([k, v]) => `<span class="fchip">${esc(ds.dims[k])}: <b>${esc(v)}</b><button type="button" data-a="unf" data-v="${k}" aria-label="${esc(ds.dims[k])} 조건 빼기">×</button></span>`).join('')}
        ${fdimOpts.length ? `<label class="sel"><span class="sr">조건 추가</span><select data-a="fdim"><option value="">+ 조건 추가</option>
          ${fdimOpts.map(([k, l]) => `<option value="${k}"${k === A._fdim ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
        ${valueSelect}
        ${Object.keys(A.f).length ? '<button type="button" class="linkbtn" data-a="clear">조건 모두 빼기</button>' : ''}
      </div>
    </section>`;

  // 숫자판: 누르면 그 측정값으로 봄
  const kpis = `<div class="kpis">${Object.entries(ds.measures).map(([m, label]) => {
    const v = valOf(tot, m);
    const sub = m === 'liters' && A.d === 'ship' ? `케그 환산 ${fmt(Math.round(v / 20))}개` : m === 'amount' ? fmtVal(v, m) : '';
    return `<button type="button" class="panel kpi2${m === A.m ? ' on' : ''}" data-a="m" data-v="${m}" aria-pressed="${m === A.m}">
      <span class="k-label">${esc(label)}</span><span class="k-num num">${fmtVal(v, m, true)}</span>
      <span class="k-sub">${deltaHtml(v, valOf(ptot, m), cmpOn)}${sub ? `<span>${sub}</span>` : ''}</span></button>`;
  }).join('')}</div>`;

  // 매장 구분 3개 (매장 판매일 때)
  let types = '';
  if (A.d === 'store') {
    const tb = inRange(filt(all, 'store_type'), A.from, A.to), g = groupBy(tb, ['store_type']);
    types = `<div class="types">${STORE_TYPES.map(t => {
      const a = g.get(t), shops = valOf(a, 'shops'), on = A.f.store_type === t;
      return `<button type="button" class="panel type${on ? ' on' : ''}" data-a="stype" data-v="${t}" aria-pressed="${on}">
        <span class="k-label">${t}</span><span class="k-num num">${fmtVal(valOf(a, A.m), A.m, true)}</span>
        <span class="k-sub">매장 ${fmt(shops)}곳${shops && !isCount(A.m) ? `, 매장당 ${fmtVal(valOf(a, A.m) / shops, A.m, true)}` : ''}</span></button>`;
    }).join('')}</div>`;
  }

  view.innerHTML = `<div class="sales">${head + controls + kpis + types + drawChart(ds, base, cur) + drawTable(ds, cur, prev, ptot, cmpOn)}
    <p class="sales-note">${esc(ds.note)}</p></div>`;
}

function drawChart(ds, base, cur) {
  const m = A.m, by0 = A.by[0];
  const stack = by0 && by0 !== '_month' && !isCount(m);
  // 색은 순위가 아니라 값에 붙임: 조건 안 전체 기간 상위 5개(기간을 바꿔도 색이 그대로)
  const top = stack ? [...groupBy(base, [by0])].sort((a, b) => valOf(b[1], m) - valOf(a[1], m)).slice(0, SERIES.length).map(([k]) => k) : [];
  const colorOf = k => SERIES[top.indexOf(k)] || OTHER;
  const keys = bucketList(A.from, A.to, A.t);
  const idx = new Map(keys.map((k, i) => [k, i]));
  const cols = keys.map(() => new Map());
  const accs = keys.map(() => newAcc());
  for (const r of cur) {
    const i = idx.get(bucketOf(r._d, A.t));
    if (i === undefined) continue;
    addAcc(accs[i], r);
    if (stack) { const s = top.includes(r[by0]) ? r[by0] : REST; cols[i].set(s, (cols[i].get(s) || 0) + (+r[m] || 0)); }
  }
  const totals = accs.map(a => valOf(a, m));
  const max = Math.max(...totals, 0);
  const order = [...top, REST];
  const nowKey = bucketOf(iso(new Date()), A.t);
  const step = Math.ceil(keys.length / 12);
  A._chart = keys.map((k, i) => ({k, total: totals[i], parts: stack ? order.filter(s => cols[i].get(s)).map(s => [s, cols[i].get(s)]) : []}));
  const bars = keys.map((k, i) => {
    const t = totals[i];
    const segs = stack ? order.filter(s => cols[i].get(s)).map(s => `<i style="flex-grow:${cols[i].get(s)};background:${colorOf(s)}"></i>`).join('')
      : '<i style="flex-grow:1"></i>';
    const part = k === nowKey || bucketSpan(k, A.t)[0] < A.from || bucketSpan(k, A.t)[1] > A.to; // 기간이 잘린 막대는 흐리게
    return `<button type="button" class="cb${part ? ' now' : ''}" data-a="bucket" data-i="${i}" aria-label="${bucketLabel(k, A.t)} ${fmtVal(t, m)}">
      <span class="cb-col" style="--h:${max ? t / max : 0}">${t ? segs : ''}</span><span class="cb-x">${i % step ? '' : bucketLabel(k, A.t)}</span></button>`;
  }).join('');
  const present = stack ? order.filter(s => A._chart.some(c => c.parts.some(p => p[0] === s))) : [];
  const legend = present.length ? `<p class="legend">${present.map(s => `<span><i style="background:${colorOf(s)}"></i>${esc(s)}</span>`).join('')}</p>` : '';
  return `<section class="panel panel-gray chart2" aria-labelledby="chartTitle2">
      <div class="panel-head"><h2 id="chartTitle2">${esc(SETS[A.d].measures[m])} 추이 <small>${stack ? `${esc(SETS[A.d].dims[by0])}별로 쌓음, ` : ''}막대를 누르면 그 기간만 봅니다</small></h2>
        ${ds.monthly ? '' : seg('t', GRAINS, A.t, '단위')}</div>
      ${legend}
      <div class="cbars" style="--n:${keys.length}">
        <span class="grid-l" style="bottom:calc(22px + (100% - 22px) * 1)"><em>${max ? fmtVal(max, m, true) : ''}</em></span>
        <span class="grid-l" style="bottom:calc(22px + (100% - 22px) * .5)"><em>${max ? fmtVal(max / 2, m, true) : ''}</em></span>
        ${bars}
        <div class="tip" id="tip" hidden></div>
      </div>
    </section>`;
}

function drawTable(ds, cur, prev, ptot, cmpOn) {
  const m = A.m, by = A.by, tot = sumRows(cur);
  const cmpHas = cmpOn && valOf(ptot, m) !== 0;
  const g = groupBy(cur, by), pg = cmpOn ? groupBy(prev, by) : new Map();
  const total = valOf(tot, m);
  const rows = [...g].map(([k, a]) => ({k, v: valOf(a, m), pv: valOf(pg.get(k), m), a})).sort((x, y) => y.v - x.v || (x.k < y.k ? -1 : 1));
  A._rows = rows;
  const shown = A._all ? rows : rows.slice(0, ROW_LIMIT);
  const share = !isCount(m) && total;
  const bychips = Object.entries(ds.dims).map(([k, l]) => {
    const n = by.indexOf(k);
    return `<button type="button" class="bychip${n >= 0 ? ' on' : ''}" data-a="by" data-v="${k}" aria-pressed="${n >= 0}">${n >= 0 ? `<b>${n + 1}</b>` : ''}${esc(l)}</button>`;
  }).join('');
  const body = shown.map((r, i) => {
    const parts = keyParts(r.k);
    return `<tr>${by.length ? parts.map((p, j) => j === 0
      ? `<th scope="row"><button type="button" class="rowgo" data-a="drill" data-i="${i}" title="이 값으로 조건을 걸고 한 단계 안으로">${esc(p)}</button></th>`
      : `<td>${esc(p)}</td>`).join('') : '<th scope="row">합계</th>'}
      <td class="n num">${fmtVal(r.v, m)}</td>
      ${share ? `<td class="n num">${(r.v / total * 100).toFixed(1)}%<span class="bar-in" style="--w:${r.v / total}"></span></td>` : ''}
      ${cmpOn ? `<td class="n num muted">${r.pv ? fmtVal(r.pv, m) : '–'}</td><td class="n">${!cmpHas ? '' : r.pv ? deltaHtml(r.v, r.pv, true) : r.v ? '<span class="dl">새로</span>' : ''}</td>` : ''}</tr>`;
  }).join('');
  return `<section class="panel tablep" aria-labelledby="tableTitle">
      <div class="panel-head"><h2 id="tableTitle">묶어 보기 <small>누른 순서대로 묶습니다. 첫 칸을 누르면 그 값으로 조건을 걸고 안으로 들어갑니다</small></h2>
        <button type="button" class="btn btn-ghost btn-sm" data-a="csv">엑셀로 받기</button></div>
      <div class="bychips" role="group" aria-label="보기 기준">${bychips}</div>
      <div class="tscroll"><table class="xt">
        <thead><tr>${by.length ? by.map(k => `<th scope="col">${esc(ds.dims[k])}</th>`).join('') : '<th scope="col">구분</th>'}
          <th scope="col" class="n">${esc(ds.measures[m])}</th>${share ? '<th scope="col" class="n">비중</th>' : ''}
          ${cmpOn ? '<th scope="col" class="n">비교 기간</th><th scope="col" class="n">증감</th>' : ''}</tr></thead>
        <tbody>${body || `<tr><td colspan="9" class="empty-row">이 기간·조건에는 자료가 없습니다.</td></tr>`}</tbody>
      </table></div>
      ${rows.length > ROW_LIMIT ? `<button type="button" class="linkbtn more" data-a="all">${A._all ? `위 ${ROW_LIMIT}줄만 보기` : `전체 ${fmt(rows.length)}줄 보기`}</button>` : ''}
    </section>`;
}

function salesCsv() {
  const ds = SETS[A.d], cmpOn = A.cmp !== 'none';
  const head = [...(A.by.length ? A.by.map(k => ds.dims[k]) : ['구분']), ds.measures[A.m], ...(cmpOn ? ['비교 기간', '증감%'] : [])];
  const lines = A._rows.map(r => [...(A.by.length ? keyParts(r.k) : ['합계']), Math.round(r.v * 100) / 100,
    ...(cmpOn ? [Math.round(r.pv * 100) / 100, r.pv ? ((r.v / r.pv - 1) * 100).toFixed(1) : ''] : [])]);
  const csv = [head, ...lines].map(row => row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], {type: 'text/csv'}));
  a.download = `${ds.name}_${A.from}_${A.to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- 누르기 ---------- */
function salesAct(act, v, el) {
  const ds = SETS[A.d];
  if (act === 'd') { if (v === A.d) return; A = salesDefault(v, A); return renderSalesKeep(); }
  if (act === 'range') { A.range = v; A.t = null; }
  else if (act === 'cmp') A.cmp = v;
  else if (act === 'm') A.m = v;
  else if (act === 't') A.t = v;
  else if (act === 'by') A.by = A.by.includes(v) ? A.by.filter(k => k !== v) : [...A.by, v];
  else if (act === 'unf') delete A.f[v];
  else if (act === 'clear') A.f = {};
  else if (act === 'all') A._all = !A._all;
  else if (act === 'csv') return salesCsv();
  else if (act === 'retry') { delete salesCache[A.d]; salesLoads = null; return renderSales(); }
  else if (act === 'stype') { if (A.f.store_type === v) delete A.f.store_type; else A.f.store_type = v; }
  else if (act === 'bucket') {
    const c = A._chart[+el.dataset.i];
    [A.from, A.to] = bucketSpan(c.k, A.t); A.range = ''; A.t = null;
  } else if (act === 'drill') {
    const r = A._rows[+el.dataset.i], parts = keyParts(r.k);
    A.by.forEach((k, j) => {
      if (k === '_month') { const f = parts[j] + '-01'; [A.from, A.to] = [f, monthEnd(f)]; A.range = ''; A.t = null; }
      else A.f[k] = parts[j];
    });
    const last = A.by[A.by.length - 1], next = ds.drill[last];
    A.by = next && !(next in A.f) ? [next] : Object.keys(ds.dims).filter(k => k !== '_month' && !(k in A.f)).slice(0, 1);
  } else return;
  A._all = act === 'all' ? A._all : false;
  drawSales();
}
// 자료(출고·매장·온라인)를 바꿀 때 기간·비교는 그대로 두고 다시 불러옴
function renderSalesKeep() {
  const s = A;
  history.replaceState(null, '', '#sales?' + new URLSearchParams({d: s.d, ...(s.range ? {range: s.range} : {from: s.from, to: s.to}), cmp: s.cmp}));
  renderSales();
}

view.addEventListener('click', e => {
  if (current !== 'sales') return;
  const el = e.target.closest('[data-a]');
  if (el && el.tagName !== 'SELECT' && el.tagName !== 'INPUT') salesAct(el.dataset.a, el.dataset.v, el);
});
view.addEventListener('change', e => {
  if (current !== 'sales' || !A) return;
  const el = e.target, act = el.dataset.a;
  if (act === 'from' || act === 'to') { if (!el.value) return; A[act] = el.value; A.range = ''; A.t = null; }
  else if (act === 'fdim') A._fdim = el.value;
  else if (act === 'fval') { if (el.value) { A.f[A._fdim] = el.value; A._fdim = ''; } }
  else return;
  drawSales();
});

/* 막대 위 풍선: 마우스·키보드 초점 */
function showTip(el) {
  const tip = $('#tip'), c = A?._chart?.[+el.dataset.i];
  if (!tip || !c) return;
  const m = A.m;
  tip.innerHTML = `<b>${bucketLabel(c.k, A.t)}</b> ${fmtVal(c.total, m)}` +
    c.parts.slice().reverse().map(([s, v]) => `<span>${esc(s)} ${fmtVal(v, m, true)}</span>`).join('');
  tip.hidden = false;
  const box = el.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect();
  const x = Math.min(Math.max(r.left - box.left + r.width / 2, tip.offsetWidth / 2), box.width - tip.offsetWidth / 2);
  tip.style.left = x + 'px';
}
view.addEventListener('mouseover', e => { const el = e.target.closest('.cb'); if (el && current === 'sales') showTip(el); });
view.addEventListener('focusin', e => { const el = e.target.closest('.cb'); if (el && current === 'sales') showTip(el); });
view.addEventListener('mouseleave', () => { const t = $('#tip'); if (t) t.hidden = true; }, true);
