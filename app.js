'use strict';
// 데일리브루잉 운영: 화면 틀 미리보기. 숫자는 모두 예시입니다.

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

// shortcut: 예시 숫자입니다. Supabase를 연결하면 loadToday()가 실제 표를 읽게 바꿉니다.
const SAMPLE = {
  asOf: '10:30',
  asOfDate: '2026-12-10',
  period: {month: 12, to: 10, days: 31},
  tanks: [
    {id: 'FT01', beer: '레드라거', state: '발효 12일', fill: .82},
    {id: 'FT02', beer: '레드라거', state: '숙성 26일', fill: .8},
    {id: 'FT03', beer: '생활밀맥', state: '12/12 포장', fill: .78, ready: true},
    {id: 'FT04', beer: '페일에일', state: '발효 5일', fill: .75},
    {id: 'FT05', beer: '', state: '비어 있음', fill: 0},
    {id: 'FT06', beer: 'NEIPA', state: '발효 8일', fill: .7},
    {id: 'FT07', beer: '', state: '세척', fill: 0},
    {id: 'FT08', beer: '레드라거', state: '발효 3일', fill: .84},
    {id: 'FT09', beer: '사이드퀘스트', state: '발효 2일', fill: .42},
    {id: 'FT10', beer: '', state: '비어 있음', fill: 0},
    {id: 'BBT01', beer: '레드라거', state: '캔 포장 대기', fill: .9, ready: true},
    {id: 'BBT02', beer: '생활밀맥', state: '케그 포장 중', fill: .55},
    {id: 'BBT03', beer: '', state: '비어 있음', fill: 0},
    {id: 'BBT04', beer: '레드라거', state: '케그 포장 중', fill: .35},
  ],
  kpi: {
    keg: {v: 1436, prev: 1352},
    cu: {v: 24000, goal: 60000},
    can: {days: 41, item: '키소맥 500ml'},
    expiry: {v: 3, detail: '레드라거 캔 2, 페일에일 케그 1'},
  },
  todos: [
    {id: 't1', tag: '자료', level: 'red', title: '편의점 출고가 이카운트에 늦게 들어오고 있습니다', detail: '예시 문구입니다. 마지막 입력 날짜를 확인합니다.'},
    {id: 't2', tag: '마감', level: 'amber', title: '편의점 월 마감자료', detail: '예시 문구입니다. 센터별 수량과 금액을 맞춥니다.'},
    {id: 't3', tag: '재고', level: 'amber', title: '마이너스 재고 확인', detail: '예시 문구입니다. 창고이동·입고 입력을 확인합니다.'},
    {id: 't4', tag: '유통', level: 'amber', title: '유통기한 30일 안 남은 로트 3개', detail: '먼저 내보낼 거래처를 정해 주세요.'},
    {id: 't5', tag: '생산', level: '', title: 'FT03 생활밀맥 숙성 끝 12/12', detail: '캔 포장 일정을 확인합니다.'},
    {id: 't6', tag: '마감', level: '', title: '도매사 매출원장 받기', detail: '예시 문구입니다. 아직 안 온 곳을 확인합니다.'},
  ],
  kegMonthly: [3980, 3820, 4150, 4420, 4610, 4890, 5120, 4980, 4510, 4400, 4290, 1436],
};

const loadToday = () => wait(450).then(() => SAMPLE);

function calcToday(d) {
  const p = d.period, k = d.kpi, m = d.kegMonthly, cur = p.month - 1;
  const past = m.slice(0, cur);
  const end = new Date(d.asOfDate);
  end.setDate(end.getDate() + k.can.days);
  return {
    elapsed: p.to / p.days,
    kegDelta: (k.keg.v / k.keg.prev - 1) * 100,
    cuRate: k.cu.v / k.cu.goal,
    canEnd: `${end.getMonth() + 1}월 ${end.getDate()}일`,
    cur,
    avg: Math.round(past.reduce((a, b) => a + b, 0) / past.length),
    proj: Math.round(m[cur] / p.to * p.days),
  };
}
{ // 자체 점검: 예시 숫자로 계산이 맞는지
  const c = calcToday(SAMPLE);
  console.assert(c.avg === 4470 && c.proj === 4452 && c.kegDelta.toFixed(1) === '6.2' && c.canEnd === '1월 20일', 'calcToday', c);
}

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
function viewToday(d) {
  const c = calcToday(d), k = d.kpi, p = d.period;
  const now = new Date();
  const words = [`${now.getMonth() + 1}월`, `${now.getDate()}일`, `${'일월화수목금토'[now.getDay()]}요일`];
  const inUse = d.tanks.filter(t => t.fill > 0).length;
  const tank = (t, i) => `<a class="tank${t.ready ? ' ready' : ''}${t.fill ? '' : ' idle'}${t.id.startsWith('BBT') ? ' bbt' : ''}" href="#make" style="--fill:${t.fill};--i:${i}" aria-label="${esc(`${t.id} ${t.beer || ''} ${t.state}`)}">
      <div class="tank-body">${t.fill ? '<div class="tank-beer"></div>' : ''}</div>
      <b>${t.id}</b><span>${esc(t.beer || '–')}</span><em>${esc(t.state)}</em></a>`;
  const ft = d.tanks.filter(t => t.id.startsWith('FT')), bbt = d.tanks.filter(t => t.id.startsWith('BBT'));
  const onPace = c.cuRate >= c.elapsed;

  return `
  <section class="hello rise" style="--i:0">
    <div>
      <h1 class="reveal">${words.map((w, i) => `<span class="w"><span style="--w:${i}">${w}</span></span>`).join(' ')}</h1>
      <p>확인할 것 <b id="helloCount">${todos.length}</b>건, 탱크 ${d.tanks.length}개 중 ${inUse}개 사용 중</p>
    </div>
    <button class="btn btn-ghost" type="button" data-act="copy">보고 문구 복사</button>
  </section>

  <div class="grid">
    <section class="panel panel-dark span-12 rise" style="--i:1" aria-labelledby="tankTitle">
      <div class="tanks-head"><h2 id="tankTitle">증평 탱크 <small>발효 FT 10개, 숙성 BBT 4개</small></h2><a href="#make">생산 일정 보기</a></div>
      <div class="tanks">${ft.map(tank).join('')}<span class="tank-sep" aria-hidden="true"></span>${bbt.map((t, i) => tank(t, i + ft.length)).join('')}</div>
    </section>

    <a class="panel kpi span-3 rise" style="--i:2" href="#sales">
      <h2>이번 달 케그 출고 <small>${p.month}월 1~${p.to}일</small></h2>
      <div class="kpi-num">${rollNum(fmt(k.keg.v))}<span class="unit">KEG</span></div>
      <p><span class="${c.kegDelta >= 0 ? 'up' : 'down'}">${c.kegDelta >= 0 ? '+' : ''}${c.kegDelta.toFixed(1)}%</span> 전월 같은 기간보다</p>
    </a>
    <a class="panel panel-gray kpi span-3 rise" style="--i:3" href="#sales">
      <h2>CU 납품 <small>이번 달 목표 대비</small></h2>
      <div class="kpi-num">${rollNum(String(Math.round(c.cuRate * 100)))}<span class="unit">%</span></div>
      <div class="meter" style="--v:${Math.min(c.cuRate, 1)};--t:${c.elapsed}" aria-hidden="true"><i></i><b></b></div>
      <p><span class="${onPace ? 'up' : 'down'}">${onPace ? '속도 맞음' : '속도 늦음'}</span> 기간은 ${Math.round(c.elapsed * 100)}% 지남, ${fmt(k.cu.v)} / ${fmt(k.cu.goal)}캔</p>
    </a>
    <a class="panel panel-gray kpi span-3 rise" style="--i:4" href="#stock">
      <h2>캔 재고가 버티는 날 <small>${esc(k.can.item)}</small></h2>
      <div class="kpi-num">${rollNum(String(k.can.days))}<span class="unit">일</span></div>
      <p>평소 출고 속도면 ${c.canEnd}쯤 바닥납니다</p>
    </a>
    <a class="panel panel-gray kpi span-3 rise" style="--i:5" href="#stock">
      <h2>유통기한 30일 안 <small>로트</small></h2>
      <div class="kpi-num">${rollNum(String(k.expiry.v))}<span class="unit">개</span></div>
      <p>${esc(k.expiry.detail)}</p>
    </a>

    <section class="panel span-7 rise" style="--i:6" aria-labelledby="todoTitle">
      <h2 id="todoTitle">확인할 것 <span class="badge" id="todoBadge">${todos.length}</span><small>급한 순서, 처리하면 목록에서 빠집니다</small></h2>
      <ul class="todo-list" id="todoList">${todoItems()}</ul>
    </section>

    <section class="panel panel-gray chart-panel span-5 rise" style="--i:7" aria-labelledby="chartTitle">
      <h2 id="chartTitle">월별 케그 출고 <small>${now.getFullYear()}년</small></h2>
      ${chart(d, c)}
    </section>
  </div>`;
}

function todoItems() {
  if (!todos.length) return '<li class="todo-empty">오늘 확인할 것을 모두 처리했습니다.</li>';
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

function chart(d, c) {
  const m = d.kegMonthly, cur = c.cur;
  const max = Math.max(...m, c.proj) * 1.12;
  const label = `월별 케그 출고. 지난달 ${fmt(m[cur - 1])}, 평균 ${fmt(c.avg)}, 이번 달 1~${d.period.to}일 ${fmt(m[cur])}, 이 속도면 ${fmt(c.proj)}`;
  const bars = m.map((v, i) => {
    const cls = i === cur ? ' now' : i === cur - 1 ? ' last' : '';
    const tip = i === cur ? `${i + 1}월 1~${d.period.to}일 ${fmt(v)} KEG, 이 속도면 ${fmt(c.proj)}` : `${i + 1}월 ${fmt(v)} KEG`;
    return `<div class="bar${cls}" style="--h:${v / max};--i:${i}${i === cur ? `;--p:${c.proj / max}` : ''}" title="${tip}">${i === cur ? '<em class="proj"></em>' : ''}<i></i><span>${i + 1}</span></div>`;
  }).join('');
  return `<div class="bars" role="img" aria-label="${label}">
      <div class="avg" style="bottom:calc(24px + (100% - 24px) * ${c.avg / max})"><span>평균 ${fmt(c.avg)}</span></div>${bars}</div>
    <p class="chart-key"><span><i class="k-last"></i>지난달</span><span><i class="k-now"></i>이번 달</span><span><i class="k-proj"></i>이 속도면 월말</span></p>`;
}

const skeleton = () => `<div class="sk sk-line"></div><div class="grid">
  <div class="sk sk-tanks span-12"></div>${'<div class="sk sk-kpi span-3"></div>'.repeat(4)}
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
    today = await loadToday();
    todos = today.todos.slice();
    setLive('ok', `${today.asOf} 자료`);
    view.removeAttribute('aria-busy');
    if (current !== 'today') return;
  }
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
  $('.chip-sample').hidden = key === 'sales'; // 판매 화면은 실제 자료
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
  const c = calcToday(today), k = today.kpi, p = today.period;
  const text = [
    `[데일리브루잉 운영] ${p.month}월 ${p.to}일 (예시 숫자)`,
    `- 케그 출고 1~${p.to}일 ${fmt(k.keg.v)} KEG, 전월 같은 기간보다 ${c.kegDelta >= 0 ? '+' : ''}${c.kegDelta.toFixed(1)}%`,
    `- CU 납품 ${fmt(k.cu.v)} / ${fmt(k.cu.goal)}캔 (${Math.round(c.cuRate * 100)}%, 기간 ${Math.round(c.elapsed * 100)}% 지남)`,
    `- ${k.can.item} 재고 ${k.can.days}일분 (${c.canEnd}쯤 바닥)`,
    `- 유통기한 30일 안 로트 ${k.expiry.v}개`,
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
