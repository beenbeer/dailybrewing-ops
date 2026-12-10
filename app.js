'use strict';
// 데일리브루잉 운영. 숫자는 Supabase 자료(로그인해야 읽힘)로 계산합니다.

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => Number(n).toLocaleString('ko-KR');
const wait = ms => new Promise(r => setTimeout(r, reduce.matches ? 0 : ms));

const ROUTES = {
  today: {name: '오늘'},
  stock: {name: '재고', q: '어디에 몇 개 있나?'},
  make: {name: '생산', q: '언제 무엇을 만드나?'},
  sales: {name: '판매', q: '얼마나 팔렸나?'},
  export: {name: '수출', q: '무엇을 어디로 보냈나?'},
  close: {name: '정산', q: '이번 달 마감을 다 했나?'},
  data: {name: '자료', q: '자료가 제대로 들어왔나?'},
  settings: {name: '설정', q: '누가 무엇을 보나?'},
};

/* 오늘: 이카운트 출고·온라인 표로 계산(날짜 도구·loadSet은 sales.js). 재고·탱크·유통기한은 그 자료를 연결한 뒤 */
const isKeg = r => r.pack.includes('케그'); // 20L 케그 + 20L 일회용 케그. 반품은 수량이 마이너스라 빼짐

// 그 자료의 마지막 날이 든 달 1일~마지막 날, 그리고 지난달 같은 기간(다 찬 달이면 그 전달 전체)
// partToday: 오늘 줄이 아침에 받은 일부(온라인 10:10)라 지난달 하루 전체와 견주지 않고 어제까지 셈.
// 이카운트 출고는 그날 출고를 아침에 미리 입력해 오늘 줄도 거의 다 차 있음(12/10 목 291개 = 평소 목요일)
function mtd(rows, val, partToday) {
  let to = lastDay(rows, false);
  if (partToday && to === iso(new Date())) to = addDays(to, -1);
  const from = monthStart(to), [pf, pt] = cmpDates(from, to, 'prev');
  let v = 0, prev = 0;
  for (const r of rows) {
    if (r._d >= from && r._d <= to) v += val(r);
    else if (r._d >= pf && r._d <= pt) prev += val(r);
  }
  return {from, to, v, prev, delta: prev ? (v / prev - 1) * 100 : null};
}
const spanLabel = p => p.to === monthEnd(p.to) ? `${+p.to.slice(5, 7)}월` : `${+p.to.slice(5, 7)}월 1~${+p.to.slice(8)}일`;
const vsText = p => p.to === monthEnd(p.to) ? '그 전달보다' : '지난달 같은 기간보다';
const pctText = p => `${p.delta >= 0 ? '+' : ''}${p.delta.toFixed(1)}%`;

// 자료를 보고 찾은 확인할 것: 올리기 실패, 출고 자료가 멈춤, 지난달엔 있던 거래처 묶음이 이번 달엔 없음
function findTodos(ship, loads) {
  const out = [], seen = new Set(), last = lastDay(ship, false), ms = monthStart(last), pm = addMonths(ms, -1);
  for (const l of loads) { // 최근 것부터: 종류마다 마지막 기록만 봄
    if (seen.has(l.kind)) continue;
    seen.add(l.kind);
    if (!l.ok) out.push({tag: '자료', level: 'red', title: `${l.kind} 올리기 실패`, detail: l.note || '회사 PC의 올리기 기록을 확인합니다.'});
  }
  if (ship.length && (new Date() - parseD(last)) / 864e5 > 4) out.push({tag: '자료', level: 'amber',
    title: `이카운트 출고가 ${dayLabel(last)}까지만 있습니다`, detail: '회사 PC의 매일 받기(평일 10:30)와 올리기(11:00)가 돌았는지 확인합니다.'});
  const now = new Set(), before = new Set();
  for (const r of ship) if (r._d >= ms) now.add(r.grp); else if (r._d >= pm) before.add(r.grp);
  const missing = [...before].filter(g => !now.has(g));
  if (missing.length && +last.slice(8) >= 5) out.push({tag: '출고', level: 'amber',
    title: `이번 달 출고가 아직 없는 곳: ${missing.join(', ')}`, detail: '지난달에는 있었습니다. 이카운트에 아직 입력하지 않았는지 확인합니다.'});
  return out.map((t, i) => ({id: 't' + i, ...t}));
}

function calcToday(ship, online, loads) {
  const keg = mtd(ship.filter(isKeg), r => r.qty);
  const byMonth = {};
  for (const r of ship) if (isKeg(r) && r._d <= keg.to) byMonth[r._month] = (byMonth[r._month] || 0) + r.qty;
  const first = Object.keys(byMonth).sort()[0], cur = keg.to.slice(0, 7);
  const months = !first ? [] : bucketList([first + '-01', addMonths(monthStart(keg.to), -11)].sort()[1], keg.to, 'month')
    .map(k => ({k, v: byMonth[k] || 0}));
  const done = months.filter(m => m.k < cur);
  return {
    keg, months, last: lastDay(ship, false),
    cvs: mtd(ship.filter(r => r.grp === '편의점'), r => r.qty),
    web: mtd(online, r => r.amount, true),
    avg: done.length ? Math.round(done.reduce((a, m) => a + m.v, 0) / done.length) : null,
    proj: Math.round(keg.v / +keg.to.slice(8) * +monthEnd(keg.to).slice(8)),
    todos: findTodos(ship, loads),
  };
}
addEventListener('DOMContentLoaded', () => { // 자체 점검: 2020년 가짜 줄로 계산이 맞는지(sales.js 날짜 도구를 읽은 뒤)
  const R = (d, pack, grp, qty) => ({_d: d, _month: d.slice(0, 7), pack, grp, qty, amount: qty * 1000});
  const c = calcToday([R('2020-10-15', '20L 케그', '도매사', 10), R('2020-11-02', '20L 케그', '도매사', 8), R('2020-11-20', '20L 케그', '도매사', 2),
    R('2020-12-03', '20L 일회용 케그', '도매사', 6), R('2020-12-04', '20L 케그', '도매사', -1), R('2020-11-30', '500ml 캔', '편의점', 24)], [], []);
  console.assert(c.keg.v === 5 && c.keg.delta === -37.5 && c.cvs.to === '2020-11-30' && c.cvs.v === 24 && c.cvs.delta === null &&
    c.months.map(m => m.v).join() === '10,10,5' && c.avg === 10 && c.proj === 39 && c.todos.length === 1 && c.todos[0].tag === '자료', 'calcToday', c);
});

let today = null, todos = [], introPlayed = false, current = null;
const view = $('#view'), rail = $('#rail'), pill = $('#railPill');

/* 숫자 굴리기 (M29) */
const DIGITS = [...'0123456789'].map(x => `<span>${x}</span>`).join('');
function roll(el, intro) {
  const text = el.dataset.text;
  if (!intro) { el.textContent = text; return; }
  let i = 0;
  el.innerHTML = `<span class="sr">${esc(text)}</span>` + [...text].map(ch => /\d/.test(ch)
    ? `<span class="d" aria-hidden="true"><span class="strip" style="--n:${ch};--i:${i++}">${DIGITS}</span></span>`
    : `<span aria-hidden="true">${esc(ch)}</span>`).join('');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
}
const rollNum = text => `<span class="num roll" data-text="${esc(text)}">${esc(text)}</span>`;

/* 오늘 */
const salesLink = o => esc('#sales?' + new URLSearchParams(o));
const vsHtml = p => p.delta == null ? '비교할 지난 자료가 없습니다' : `<span class="${p.delta >= 0 ? 'up' : 'down'}">${pctText(p)}</span> ${vsText(p)}`;

function viewToday(d) {
  const now = new Date(), {keg, cvs, web} = d;
  const words = [`${now.getMonth() + 1}월`, `${now.getDate()}일`, `${'일월화수목금토'[now.getDay()]}요일`];
  const cvsLate = cvs.to.slice(0, 7) < keg.to.slice(0, 7); // 편의점은 몰아서 입력해 이번 달 줄이 아직 없을 때가 많음

  return `
  <section class="hello rise" style="--i:0">
    <div>
      <h1 class="reveal">${words.map((w, i) => `<span class="w"><span style="--w:${i}">${w}</span></span>`).join(' ')}</h1>
      <p>확인할 것 <b id="helloCount">${todos.length}</b>건, 이카운트 출고는 ${dayLabel(d.last)}까지 들어왔습니다</p>
    </div>
    <button class="btn btn-ghost" type="button" data-act="copy">보고 문구 복사</button>
  </section>

  <div class="grid">
    <a class="panel kpi span-3 rise" style="--i:1" href="${salesLink({d: 'ship', from: keg.from, to: keg.to, by: 'pack', m: 'qty'})}">
      <h2>케그 출고 <small>${spanLabel(keg)}</small></h2>
      <div class="kpi-num">${rollNum(fmt(keg.v))}<span class="unit">KEG</span></div>
      <p>${vsHtml(keg)}</p>
    </a>
    <a class="panel panel-gray kpi span-3 rise" style="--i:2" href="${salesLink({d: 'ship', from: cvs.from, to: cvs.to, by: 'center', m: 'qty', f: JSON.stringify({grp: '편의점'})})}">
      <h2>편의점(CU) 출고 <small>${spanLabel(cvs)}</small></h2>
      <div class="kpi-num">${rollNum(fmt(cvs.v))}<span class="unit">캔</span></div>
      <p>${cvsLate ? `${+keg.to.slice(5, 7)}월 줄은 아직 이카운트에 없습니다. ` : ''}${vsHtml(cvs)}</p>
    </a>
    <a class="panel panel-gray kpi span-3 rise" style="--i:3" href="${salesLink({d: 'online', from: web.from, to: web.to})}">
      <h2>온라인 판매 <small>${spanLabel(web)}, 네이버·쿠팡</small></h2>
      <div class="kpi-num">${rollNum(wonShort(web.v))}<span class="unit">원</span></div>
      <p>${vsHtml(web)}</p>
    </a>
    <section class="panel kpi soon span-3 rise" style="--i:4">
      <h2>재고·탱크 <small>준비 중</small></h2>
      <p>캔 재고가 버티는 날, 유통기한 30일 안 로트, 탱크 상태는 재고·생산 자료를 연결한 뒤 여기에 나옵니다.</p>
    </section>

    <section class="panel span-7 rise" style="--i:5" aria-labelledby="todoTitle">
      <h2 id="todoTitle">확인할 것 <span class="badge" id="todoBadge">${todos.length}</span><small>자료에서 찾은 것</small></h2>
      <ul class="todo-list" id="todoList">${todoItems()}</ul>
    </section>

    <section class="panel panel-gray chart-panel span-5 rise" style="--i:6" aria-labelledby="chartTitle">
      <h2 id="chartTitle">월별 케그 출고 <small>최근 ${d.months.length}개월</small></h2>
      ${chart(d)}
    </section>
  </div>`;
}

function todoItems() {
  if (!todos.length) return '<li class="todo-empty">지금 확인할 것이 없습니다.</li>';
  return todos.map(t => `<li class="todo" data-id="${t.id}">
      <span class="todo-tag ${t.level}">${esc(t.tag)}</span>
      <div class="todo-text"><b>${esc(t.title)}</b><span>${esc(t.detail)}</span></div>
      <button class="todo-done" type="button" aria-label="${esc('처리함: ' + t.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ring" cx="12" cy="12" r="10"/><path class="ck" d="M7.5 12.5l3 3 6-6.5"/></svg></button>
    </li>`).join('');
}

function drawTodos() {
  $('#todoList').innerHTML = todoItems();
  $('#helloCount').textContent = todos.length;
  const b = $('#todoBadge');
  b.textContent = todos.length;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
}

function chart(d) {
  const m = d.months, n = m.length, to = d.keg.to, full = to === monthEnd(to);
  if (!n) return '<p class="todo-empty">케그 출고 자료가 없습니다.</p>';
  const max = Math.max(1, ...m.map(x => x.v), d.proj) * 1.12;
  const ml = k => `${+k.slice(5)}월`;
  const label = `월별 케그 출고. ${m.map(x => `${ml(x.k)} ${fmt(x.v)}`).join(', ')}${d.avg != null ? `, 평균 ${fmt(d.avg)}` : ''}${full ? '' : `, 이 속도면 이번 달 ${fmt(d.proj)}`}`;
  const bars = m.map((x, i) => {
    const cur = i === n - 1 && !full, cls = cur ? ' now' : i === n - 2 ? ' last' : '';
    const tip = cur ? `${ml(x.k)} 1~${+to.slice(8)}일 ${fmt(x.v)} KEG, 이 속도면 ${fmt(d.proj)}` : `${x.k.slice(0, 4)}년 ${ml(x.k)} ${fmt(x.v)} KEG`;
    return `<div class="bar${cls}" style="--h:${Math.max(0, x.v) / max};--i:${i}${cur ? `;--p:${d.proj / max}` : ''}" title="${tip}">${cur ? '<em class="proj"></em>' : ''}<i></i><span>${+x.k.slice(5)}</span></div>`;
  }).join('');
  return `<div class="bars" style="--n:${n}" role="img" aria-label="${esc(label)}">
      ${d.avg != null ? `<div class="avg" style="bottom:calc(24px + (100% - 24px) * ${d.avg / max})"><span>평균 ${fmt(d.avg)}</span></div>` : ''}${bars}</div>
    <p class="chart-key"><span><i class="k-last"></i>지난달</span><span><i class="k-now"></i>이번 달</span><span><i class="k-proj"></i>이 속도면 월말</span></p>`;
}

const skeleton = () => `<div class="sk sk-line"></div><div class="grid">
  ${'<div class="sk sk-kpi span-3"></div>'.repeat(4)}
  <div class="sk sk-big span-7"></div><div class="sk sk-big span-5"></div></div>`;

const viewEmpty = (key, r) => `<section class="panel empty">
  <h1>${r.name}</h1><p class="q">${r.q}</p><p>업무틀을 받은 뒤 이 화면을 만듭니다.</p>
  <a class="btn btn-dark" href="#today">오늘로 가기</a>
  ${key === 'settings' ? '<button class="btn btn-ghost" type="button" data-act="logout">나가기</button>' : ''}</section>`;

/* 화면 바꾸기 */
function setLive(state, text) {
  $('#live').className = 'live ' + state;
  $('#liveText').textContent = text;
}

async function render(key) {
  view.classList.remove('swap', 'intro');
  if (key === 'sales') { // sales.js
    renderSales();
    void view.offsetWidth;
    view.classList.add('swap');
    return;
  }
  if (key !== 'today') {
    view.innerHTML = viewEmpty(key, ROUTES[key]);
    void view.offsetWidth;
    view.classList.add('swap');
    return;
  }
  if (!today) {
    view.innerHTML = skeleton();
    view.setAttribute('aria-busy', 'true');
    setLive('wait', '자료 불러오는 중');
    try {
      const [ship, online, loads] = await Promise.all([loadSet('ship'), loadSet('online'), loadLoads()]);
      today = calcToday(ship, online, loads);
    } catch (err) {
      view.removeAttribute('aria-busy');
      setLive('stale', '자료를 못 불러옴');
      if (current === 'today') view.innerHTML = `<section class="panel empty"><h1>자료를 불러오지 못했습니다</h1>
        <p>인터넷 연결을 확인한 뒤 다시 불러와 주세요. (${esc(err.message || err)})</p>
        <button class="btn btn-dark" type="button" data-act="reload">다시 불러오기</button></section>`;
      return;
    }
    todos = today.todos.slice();
    view.removeAttribute('aria-busy');
    if (current !== 'today') return;
  }
  setLive('ok', `이카운트 출고 ${dayLabel(today.last)}까지`);
  const intro = !introPlayed && !reduce.matches;
  introPlayed = true;
  view.innerHTML = viewToday(today);
  view.classList.toggle('intro', intro);
  view.querySelectorAll('.roll').forEach(el => roll(el, intro));
  if (intro) setTimeout(() => view.classList.remove('intro'), 2300);
}

function movePill(animate) {
  const a = rail.querySelector('[aria-current="page"]');
  if (!a) return;
  pill.classList.toggle('no-anim', !animate);
  pill.style.width = a.offsetWidth + 'px';
  pill.style.height = a.offsetHeight + 'px';
  pill.style.transform = `translate(${a.offsetLeft}px,${a.offsetTop}px)`;
}

function route(first) {
  let key = location.hash.slice(1).split('?')[0]; // ? 뒤는 화면 안의 조건(판매 화면)
  if (!ROUTES[key]) key = 'today';
  current = key;
  rail.querySelectorAll('a').forEach(a => a.dataset.route === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  movePill(!first);
  document.title = `${ROUTES[key].name} | 데일리브루잉 운영`;
  if (!first) { scrollTo(0, 0); view.focus({preventScroll: true}); }
  render(key);
}

/* 토스트 (M22) · 되돌리기 (M23) */
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { hideToast(); action.run(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 4000 : 2000);
}
function hideToast() { $('#toast').classList.remove('show'); }

async function copyReport() {
  const {keg, cvs, web} = today, now = new Date();
  const vs = p => p.delta == null ? '' : ` (${vsText(p)} ${pctText(p)})`;
  const text = [
    `[데일리브루잉 운영] ${now.getMonth() + 1}월 ${now.getDate()}일`,
    `- 케그 출고 ${spanLabel(keg)} ${fmt(keg.v)} KEG${vs(keg)}`,
    `- 편의점(CU) 출고 ${spanLabel(cvs)} ${fmt(cvs.v)}캔${vs(cvs)}`,
    `- 온라인(네이버·쿠팡) ${spanLabel(web)} ${fmt(web.v)}원${vs(web)}`,
    `확인할 것 ${todos.length}건`,
    ...todos.map(t => `  · ${t.title}`),
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    toast('보고 문구를 복사했습니다.');
  } catch {
    toast('복사하지 못했습니다. 브라우저가 클립보드를 막았습니다.');
  }
}

view.addEventListener('click', e => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'copy') return copyReport();
  if (act === 'logout') return logout();
  if (act === 'reload') { today = null; return render('today'); }
  const b = e.target.closest('.todo-done');
  if (!b || b.disabled) return;
  const li = b.closest('.todo'), id = li.dataset.id;
  b.classList.add('done');
  b.disabled = true;
  wait(650).then(() => { li.classList.add('leaving'); return wait(220); }).then(() => {
    const idx = todos.findIndex(t => t.id === id);
    if (idx < 0) return;
    const [t] = todos.splice(idx, 1);
    drawTodos();
    toast('처리한 것으로 옮겼습니다.', {label: '되돌리기', run: () => { todos.splice(idx, 0, t); drawTodos(); toast('되돌렸습니다.'); }});
  });
});

/* 로그인 (Supabase, 아이디 방식) */
// 공개(publishable) 키는 브라우저에 두는 값입니다. 자료는 표마다 건 RLS가 지킵니다.
const SUPABASE_URL = 'https://ejbbezrihywxqglhpmpv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_CCsLeLyfEIT-YvNf_4x1fQ_JZwuvYxo';
const LOGIN_DOMAIN = 'dbw.local'; // 화면에는 아이디만 넣고, 뒤에 이 주소를 붙여 로그인합니다
const sb = window.supabase ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const toEmail = id => id.includes('@') ? id : `${id}@${LOGIN_DOMAIN}`;

function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  route(true);
}
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#loginForm').elements.id.focus();
}
async function logout() {
  await sb?.auth.signOut();
  introPlayed = false;
  history.replaceState(null, '', location.pathname);
  showLogin();
}

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.currentTarget, btn = $('#loginBtn'), err = $('#loginErr');
  const id = f.elements.id.value.trim(), pw = f.elements.pw.value;
  const fail = (msg, field) => {
    err.textContent = msg;
    f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
    field.focus();
  };
  if (!id || !pw) return fail('아이디와 비밀번호를 넣어 주세요.', id ? f.elements.pw : f.elements.id);
  if (!sb) return fail('로그인 도구를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.', f.elements.id);
  err.textContent = '';
  btn.disabled = true;
  btn.innerHTML = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr">들어가는 중</span>';
  const {error} = await sb.auth.signInWithPassword({email: toEmail(id), password: pw});
  btn.disabled = false;
  btn.textContent = '들어가기';
  if (error) {
    f.elements.pw.value = '';
    return fail(error.status === 400 ? '아이디나 비밀번호가 맞지 않습니다.' : '연결하지 못했습니다. 잠시 뒤 다시 해 주세요.', f.elements.pw);
  }
  f.reset();
  showApp();
});
// 로그인 유지가 끊기면(다른 창에서 나가기, 기간 만료) 로그인 화면으로
sb?.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && !$('#app').hidden) showLogin(); });

addEventListener('hashchange', () => { if (!$('#app').hidden) route(false); });
addEventListener('resize', () => movePill(false));
addEventListener('scroll', () => $('#top').classList.toggle('scrolled', scrollY > 4), {passive: true});

// 뒤에 붙는 화면 스크립트(sales.js)까지 다 읽은 뒤 시작
addEventListener('DOMContentLoaded', () => {
  if (sb) sb.auth.getSession().then(({data}) => data.session ? showApp() : showLogin(), showLogin);
  else showLogin();
});
