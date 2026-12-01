/* 지원씨의 부자랜드 – 정적 사이트 (GitHub Pages) */
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d){ try { const v = JSON.parse(localStorage.getItem('bj_' + k)); return v ?? d; } catch { return d; } },
  set(k, v){ try { localStorage.setItem('bj_' + k, JSON.stringify(v)); } catch {} }
};
const kstDay = (offset = 0) => new Date(Date.now() + 9 * 3600e3 - offset * 864e5).toISOString().slice(0, 10);

let DATA = { articles: [] };
let L = null; // 진행 중인 학습 세션

/* ---------- 설정: 글자 크기 ---------- */
const FS_LEVELS = [['작게', 0.9], ['보통', 1], ['크게', 1.15], ['아주 크게', 1.3], ['최대', 1.5]];
const fsIndex = () => { const i = store.get('fs', 1); return Number.isInteger(i) && i >= 0 && i < FS_LEVELS.length ? i : 1; };
const applyFs = () => document.documentElement.style.setProperty('--fs', FS_LEVELS[fsIndex()][1]);
function openSettings(){
  if (document.querySelector('.sheet-bg')) return;
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet"><div class="sheet-h"><b>⚙️ 설정</b><button class="icon-btn" id="sx">✕</button></div>
    <div class="section-h" style="margin-top:4px">글자 크기</div>
    <div class="fsbtns">${FS_LEVELS.map(([l], i) => `<button data-i="${i}" class="${i === fsIndex() ? 'on' : ''}">${l}</button>`).join('')}</div>
    <input type="range" id="fsr" min="0" max="${FS_LEVELS.length - 1}" step="1" value="${fsIndex()}">
    <div class="fsprev">경제는 어렵지 않아요.<br><small>기준금리가 오르면 대출 이자가 늘어요.</small></div>
    <button class="cta ghost" id="fsreset">기본 크기로 되돌리기</button>
    <div class="section-h">🤖 AI 질문 설정 (무료 Gemini 키)</div>
    <input id="aiKey" type="password" class="bktext" style="margin:0 0 8px" autocomplete="off" placeholder="API 키 붙여넣기 (AIza…)">
    <div class="bk"><button class="mini-btn on" id="aiSave">키 저장</button><button class="mini-btn" id="aiDel">키 삭제</button></div>
    <div class="bkmsg" id="aiMsg">키는 이 기기에만 저장되고 백업에도 포함되지 않아요. aistudio.google.com 에서 무료로 발급할 수 있어요. 무료 이용 시 입력한 질문이 구글 서비스 개선에 쓰일 수 있으니 개인정보는 적지 마세요.</div>
    <div class="section-h">메모·오답·기록 백업</div>
    <div class="bk"><button class="mini-btn" id="bkSave">💾 파일로 저장</button><button class="mini-btn" id="bkCopy">📋 복사</button>
      <button class="mini-btn" id="bkLoad">📂 파일 불러오기</button><button class="mini-btn" id="bkPaste">📝 붙여넣기</button></div>
    <textarea id="bkText" class="bktext" rows="3" hidden placeholder="복사해 둔 백업 내용을 붙여넣고 ‘적용’을 누르세요"></textarea>
    <button class="mini-btn on" id="bkApply" hidden style="margin-top:6px">적용</button>
    <div id="bkMsg" class="bkmsg">불러오면 지금 기기의 기록과 합쳐져요 (메모·오답은 합치고 포인트는 큰 값 유지).</div>
    <input type="file" id="bkFile" accept=".json,application/json" hidden></div>`;
  document.body.appendChild(bg);
  const $ = s => bg.querySelector(s), msg = (t, ok = true) => { $('#bkMsg').textContent = t; $('#bkMsg').style.color = ok ? 'var(--ok)' : 'var(--bad)'; };
  const set = i => { store.set('fs', i); applyFs(); bg.querySelectorAll('.fsbtns button').forEach(b => b.classList.toggle('on', +b.dataset.i === i)); $('#fsr').value = i; };
  bg.onclick = e => { if (e.target === bg) bg.remove(); };
  $('#sx').onclick = () => bg.remove();
  bg.querySelectorAll('.fsbtns button').forEach(b => b.onclick = () => set(+b.dataset.i));
  $('#fsr').oninput = e => set(+e.target.value);
  $('#fsreset').onclick = () => set(1);
  const kmsg = (t, ok = true) => { $('#aiMsg').textContent = t; $('#aiMsg').style.color = ok ? 'var(--ok)' : 'var(--bad)'; };
  if (getKey()) $('#aiKey').placeholder = `저장됨 ✓ (…${getKey().slice(-4)}) 새 키로 바꾸려면 다시 입력`;
  $('#aiSave').onclick = () => {
    const k = $('#aiKey').value.replace(/[\s"'“”‘’]/g, ''); if (!k) return kmsg('키를 붙여넣어 주세요.', false);   // 공백·줄바꿈·따옴표는 자동 제거
    store.set('gkey', k); $('#aiKey').value = ''; $('#aiKey').placeholder = `저장됨 ✓ (…${k.slice(-4)})`;
    kmsg(/^[\w.\-]{20,}$/.test(k) ? '키를 저장했어요 ✓ 이제 개념 화면에서 질문해 보세요.' : '키가 너무 짧거나 이상한 글자가 있어요. 복사할 때 일부가 빠지지 않았는지 확인해 주세요.', /^AIza/.test(k));
  };
  $('#aiDel').onclick = () => { store.set('gkey', ''); $('#aiKey').placeholder = 'API 키 붙여넣기 (AIza…)'; kmsg('키를 삭제했어요.'); };
  const refresh = () => { const on = document.querySelector('.tabbar .on'); if (on) render(on.dataset.v); };
  const apply = text => { try { const r = mergeBackup(text); msg(`완료! 메모 ${r.notes}개 · 오답 ${r.wrongs}개가 됐어요 ✓`); refresh(); } catch (e) { msg(e.message, false); } };
  $('#bkSave').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buildBackup()], { type: 'application/json' }));
    a.download = `부자랜드-백업-${kstDay()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    msg('백업 파일을 저장했어요. 파일 앱·다운로드 폴더를 확인하세요 ✓');
  };
  $('#bkCopy').onclick = async () => { try { await navigator.clipboard.writeText(buildBackup()); msg('백업 내용을 복사했어요. 메모 앱 등에 붙여넣어 보관하세요 ✓'); } catch { msg('복사에 실패했어요. ‘파일로 저장’을 이용해 주세요.', false); } };
  $('#bkLoad').onclick = () => $('#bkFile').click();
  $('#bkFile').onchange = async e => { const f = e.target.files[0]; if (f) apply(await f.text()); e.target.value = ''; };
  $('#bkPaste').onclick = () => { $('#bkText').hidden = false; $('#bkApply').hidden = false; $('#bkText').focus(); };
  $('#bkApply').onclick = () => apply($('#bkText').value);
}
document.addEventListener('click', e => { if (e.target.closest('[data-gear]')) openSettings(); });
applyFs();

/* ---------- AI에게 질문 (구글 Gemini · 내 기기에 저장한 무료 키 사용) ---------- */
// 구글이 모델을 자주 바꿔서(2.0은 종료, 2.5는 기존 사용자만) 최신 모델부터 시도하고, 모두 없으면 모델 목록을 조회해 고른다
const AI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
async function discoverModels(key){
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    const j = await r.json(); if (!r.ok) return [];
    const ver = n => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
    return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''))
      .filter(n => /^gemini-\d/.test(n) && /flash/.test(n) && !/image|tts|live|audio|embed|robotics|computer|transcribe|translate|omni|preview|exp|thinking/.test(n))
      .sort((x, y) => ver(y) - ver(x) || (/lite/.test(y) ? -1 : 1)).slice(0, 5);
  } catch { return []; }
}
const getKey = () => String(store.get('gkey', '') || '').replace(/[\s"'“”‘’]/g, '');
const qaAll = () => store.get('qa', {});
const qaOf = id => qaAll()[id] || [];
function qaAdd(id, item){ const all = qaAll(), arr = all[id] || []; arr.push(item); all[id] = arr.slice(-20); store.set('qa', all); }
const mdLite = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-*] /gm, '• ');
async function askAI(question, a, history, extra = ''){
  const key = getKey(); if (!key) throw new Error('NOKEY');
  const c = a.concept || {};
  const sys = `당신은 경제를 처음 배우는 한국 사회초년생을 돕는 친절한 경제 선생님입니다. 한국어 존댓말로, 모바일에서 읽기 좋게 간결하게(보통 6~10문장 이내) 답하세요. 어려운 용어는 쉬운 말로 풀고 숫자가 들어간 짧은 예시를 곁들이세요. 투자 권유나 특정 종목·지역·단지의 매수·매도·투자 추천은 하지 말고, 확실하지 않은 내용은 모른다고 말하세요.${({ stock: ' 지금은 증시 기사를 배우는 중이니 주식 용어와 지표 해석 중심으로 설명하세요.', realty: ' 지금은 부동산 기사를 배우는 중이니 정책·세금·대출·시세 용어 중심으로 설명하고, 제도는 자주 바뀌니 최신 공식 자료 확인을 권하세요.' })[catOfId(a.id)] || ''} 학습 중인 기사: "${a.title}". 오늘의 개념: ${c.term || '없음'} — ${c.explain || ''}` + (extra ? '\n\n' + extra : '');
  const contents = [...history.flatMap(h => [{ role: 'user', parts: [{ text: h.q }] }, { role: 'model', parts: [{ text: h.a }] }]), { role: 'user', parts: [{ text: question }] }];
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { temperature: 0.5, maxOutputTokens: 4096 } });
  const tried = new Set(); let quota = false;
  const tryModel = async model => {
    tried.add(model);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body });
    const j = await r.json().catch(() => ({})); const msg = j.error?.message || '';
    if (r.ok){
      const t = (j.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join('').trim();
      if (!t) throw new Error('답변이 비어 있어요. 질문을 조금 바꿔서 다시 물어봐 주세요.');
      store.set('gmodel', model); return t;
    }
    if (r.status === 404) return null;                       // 이 모델은 없음 → 다음 모델
    if (r.status === 429){ quota = true; return null; }      // 이 모델 한도 초과 → 다른 모델 시도
    if (r.status === 400 && /API key/i.test(msg)) throw new Error('API 키가 올바르지 않아요. ⚙️ 설정에서 다시 입력해 주세요.');
    if (r.status === 403) throw new Error('이 키로는 사용할 수 없어요(권한 오류). 키를 확인해 주세요.');
    throw new Error(`AI 응답 오류 (${r.status}${msg ? ': ' + msg.slice(0, 80) : ''}). 잠시 뒤 다시 시도해 주세요.`);
  };
  for (const m of [store.get('gmodel', ''), ...AI_MODELS].filter((m, i, a) => m && a.indexOf(m) === i)){
    const t = await tryModel(m); if (t) return t;
  }
  for (const m of await discoverModels(key)){   // 정해둔 모델이 모두 없을 때: 이 키로 쓸 수 있는 모델을 직접 조회
    if (tried.has(m)) continue;
    const t = await tryModel(m); if (t) return t;
  }
  if (quota) throw new Error('무료 사용량을 넘었거나 너무 빨리 눌렀어요. 잠시 뒤 다시 해보세요.');
  throw new Error('사용할 수 있는 AI 모델을 찾지 못했어요. 키가 Google AI Studio에서 만든 Gemini 키인지 확인해 주세요.');
}

/* ---------- 내 경제노트 ---------- */
const notesAll = () => store.get('notes', []);
/* 분야: 경제 / 증시 / 부동산 (기사 id 앞글자로 구분: s2026… = 증시, r2026… = 부동산, 그 외 = 경제) */
const CATS = { econ: { label: '경제', icon: '📰' }, stock: { label: '증시', icon: '📈' }, realty: { label: '부동산', icon: '🏢' } };
const catOfId = id => /^s\d/.test(id || '') ? 'stock' : /^r\d/.test(id || '') ? 'realty' : 'econ';
const noteCat = n => n.cat || (n.key?.startsWith('st:') ? catOfId(n.aid || n.key.slice(3)) : n.key?.startsWith('a:') ? catOfId(n.aid || n.key.slice(2)) : 'econ');
/* 이미 노트에 적어둔 개념인지 확인 → 같은 설명을 반복하지 않고 심화·다른 분야 예시로 안내 */
const normTerm = t => String(t || '').replace(/[\s·()\-_/]/g, '').toLowerCase();
const prevNotesFor = (term, aid) => { const k = normTerm(term); if (!k) return [];
  return notesAll().filter(n => n.aid !== aid && (n.text || '').trim() && n.term && n.term !== '증시' && n.term !== '부동산'
    && (normTerm(n.term) === k || (k.length >= 3 && (normTerm(n.term).includes(k) || k.includes(normTerm(n.term)) && normTerm(n.term).length >= 3)))).sort((x, y) => (y.ts || 0) - (x.ts || 0)); };
const deepAll = () => store.get('deep', {});
const ANGLES = ['한 단계 깊은 원리·숫자로 계산해 보기', '지금과 다른 분야(생활·회사·정부 정책)의 비슷한 사례 찾기', '반대 상황이면 어떻게 될지 생각해 보기', '흔한 오해 한 가지 바로잡기'];
function upsertNote(key, data){
  const n = notesAll(), i = n.findIndex(x => x.key === key), text = (data.text || '').trim();
  if (!text){ if (i >= 0) n.splice(i, 1); }
  else if (i >= 0) n[i] = { ...n[i], ...data, text, ts: Date.now() };
  else n.push({ key, ...data, text, ts: Date.now() });
  store.set('notes', n);
}
const fmtDate = ts => { const d = new Date(ts); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/* ---------- 오답노트 ---------- */
const wrongsAll = () => store.get('wrongs', []);
const qKey = q => (q.type === 'order' ? 'o:' : 'c:') + q.q;
function recordWrong(q, ctx){
  const w = wrongsAll(), k = qKey(q), i = w.findIndex(x => x.k === k);
  if (i >= 0){ w[i].n = (w[i].n || 1) + 1; w[i].ts = Date.now(); }
  else w.push({ k, q, term: ctx?.term || '', title: ctx?.title || '', n: 1, ts: Date.now() });
  store.set('wrongs', w);
}
const clearWrong = q => store.set('wrongs', wrongsAll().filter(x => x.k !== qKey(q)));

/* ---------- 백업 · 복원 ---------- */
const buildBackup = () => JSON.stringify({ app: 'buja-land', v: 1, exported: new Date().toISOString(), data: { notes: notesAll(), wrongs: wrongsAll(), profile: profile(), qa: qaAll() } });
function mergeBackup(text){
  let obj; try { obj = JSON.parse(text); } catch { throw new Error('백업 내용을 읽을 수 없어요. 복사한 내용이 맞는지 확인해 주세요.'); }
  const d = obj && obj.data; if (!d || obj.app !== 'buja-land') throw new Error('부자랜드 백업이 아니에요.');
  const nm = new Map(notesAll().map(n => [n.key, n]));
  for (const n of d.notes || []){ const c = nm.get(n.key); if (n && n.key && n.text && (!c || (n.ts || 0) > (c.ts || 0))) nm.set(n.key, n); }
  store.set('notes', [...nm.values()]);
  const wm = new Map(wrongsAll().map(w => [w.k, w]));
  for (const w of d.wrongs || []){ const c = wm.get(w.k); if (w && w.k && w.q && (!c || (w.ts || 0) > (c.ts || 0))) wm.set(w.k, w); }
  store.set('wrongs', [...wm.values()]);
  const qa = qaAll();
  for (const [id, arr] of Object.entries(d.qa || {})){
    const have = new Set((qa[id] || []).map(x => x.q + '|' + x.ts));
    qa[id] = [...(qa[id] || []), ...(arr || []).filter(x => x && x.q && x.a && !have.has(x.q + '|' + x.ts))].sort((x, y) => (x.ts || 0) - (y.ts || 0)).slice(-20);
  }
  store.set('qa', qa);
  const pr = profile(), q = d.profile || {};
  pr.points = Math.max(pr.points || 0, q.points || 0);
  pr.sentences = Math.max(pr.sentences || 0, q.sentences || 0);
  if ((q.last || '') > (pr.last || '')){ pr.last = q.last; pr.streak = q.streak || 0; } else pr.streak = Math.max(pr.streak || 0, (q.last === pr.last ? q.streak : 0) || 0);
  pr.done = { ...(q.done || {}), ...(pr.done || {}) };
  store.set('profile', pr);
  return { notes: nm.size, wrongs: wm.size };
}

/* ---------- 진행 기록 ---------- */
function profile(){ return store.get('profile', { points: 0, streak: 0, last: '', done: {}, sentences: 0 }); }
function level(p){
  if (p >= 500) return '💎 부자 마스터';
  if (p >= 200) return '💰 금고 지기';
  if (p >= 80) return '🪙 동전 수집가';
  return '🌱 부자 새싹';
}

/* ---------- 라우팅 ---------- */
function go(view, arg){
  history.pushState({ view, arg }, '', '#' + view + (arg ? '/' + arg : ''));
  render(view, arg);
  window.scrollTo(0, 0);
}
window.addEventListener('popstate', e => {
  const s = e.state; if (s) render(s.view, s.arg); else render('home');
});
function render(view = 'home', arg){
  ({ home, news, article, lesson, concepts, quizzes, videos, rewards, notes, stocks, stock, realty, realtyItem }[view] || home)(arg);
  addTab(view);
}
/* 하단 탭바 (엄지로 누르기 쉽게) */
const TABS = [['home', '🏠', '홈'], ['news', '📰', '경제'], ['stocks', '📈', '증시'], ['realty', '🏢', '부동산'], ['concepts', '💡', '개념'], ['notes', '📒', '노트']];
function addTab(view){
  document.querySelector('.tabbar')?.remove();
  if (!TABS.some(t => t[0] === view)) return;
  const el = document.createElement('nav'); el.className = 'tabbar';
  el.innerHTML = TABS.map(([v, e, l]) => `<button data-v="${v}" class="${v === view ? 'on' : ''}"><span>${e}</span>${l}</button>`).join('');
  document.body.appendChild(el);
  el.querySelectorAll('button').forEach(b => b.onclick = () => {
    if (b.dataset.v === view) return;
    history.replaceState({ view: b.dataset.v }, '', '#' + b.dataset.v);
    render(b.dataset.v); window.scrollTo(0, 0);
  });
}

/* ---------- 공통 조각 ---------- */
function topbar(title, back = true, right = ''){
  return `<div class="top">${back ? '<button class="icon-btn" data-back>‹</button>' : ''}<h1>${esc(title)}</h1>${right || '<button class="icon-btn" data-gear aria-label="설정">⚙️</button>'}</div>`;
}
function wire(){
  $app.querySelectorAll('[data-back]').forEach(b => b.onclick = () => history.back());
  $app.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go, b.dataset.arg));
}
const getA = id => DATA.articles.find(a => a.id === id);

/* ---------- 홈: 경제 / 증시 / 부동산을 바로 보여줌 ---------- */
const HOME_TABS = [['news', '📰 경제'], ['stocks', '📈 증시'], ['realty', '🏢 부동산']];
function home(){
  const p = profile();
  const today = kstDay();
  const doneToday = Object.values(p.done).filter(d => d === today).length;
  const tab = HOME_TABS.some(t => t[0] === store.get('hometab', 'news')) ? store.get('hometab', 'news') : 'news';
  const item = { news: 'article', stocks: 'stock', realty: 'realtyItem' }[tab];
  const rows = tab === 'news' ? (DATA.articles || []) : (DATA[tab] || []).filter(a => a.kind !== 'warn');
  const card = a => `<div class="news" role="button" tabindex="0" data-go="${item}" data-arg="${esc(a.id)}">
      ${p.done[a.id] ? '<span class="done-badge">✔ 학습 완료</span>' : ''}
      <span class="tag ${a.kind === 'warn' ? 'warn' : ''}">${esc(tab === 'news' ? (a.sample ? '샘플' : a.rank ? '🔥 조회수 ' + a.rank + '위' : '오늘의 이슈') : a.kindLabel || '')}</span>${tab !== 'news' && a.summary ? '<span class="tag lesson">📝 요약·퀴즈</span>' : ''}
      <div class="src">${esc(a.source || '')} ${a.pubDate ? '· ' + esc(a.pubDate.slice(5, 10).replace('-', '/')) : ''}</div>
      <h3>${esc(a.title)}</h3>${a.question && tab === 'news' ? `<div class="q">${esc(a.question)}</div>` : ''}</div>`;
  $app.innerHTML = `
  <div class="wrap">
    <div class="hero slim">
      <button class="gear" data-gear aria-label="설정">⚙️</button><div class="bunny">🐰</div>
      <h2>지원씨의 부자랜드</h2>
      <div class="stats">
        <div class="stat">🔥 연속 학습<b>${p.streak}일</b></div>
        <div class="stat">🪙 부자 포인트<b>${p.points}</b></div>
        <div class="stat">✅ 오늘 완료<b>${doneToday}편</b></div>
      </div>
    </div>
    <div class="seg homeseg">${HOME_TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="date">${esc(DATA.updated ? DATA.updated.slice(0, 10) + ' 업데이트' : '')}${tab === 'news' && DATA.sortedBy === 'views' ? ' · 🔥 조회수 순' : ' · 최신순'}</div>
    ${rows.slice(0, 6).map(card).join('') || '<div class="empty">아직 기사가 없어요. 다음 자동 업데이트(매일 아침) 후 나타나요</div>'}
    ${rows.length > 6 || tab !== 'news' ? `<button class="cta ghost" data-go="${tab}" style="margin-bottom:12px">${HOME_TABS.find(t => t[0] === tab)[1]} 전체 보기 →</button>` : ''}
    <div class="menu">
      <div role="button" tabindex="0" data-go="concepts"><span class="em">💡</span><b>오늘의 개념</b><small>개념 정리 + 미니퀴즈</small></div>
      <div role="button" tabindex="0" data-go="quizzes"><span class="em">🎯</span><b>퀴즈</b><small>풀고 보상 받기</small></div>
      <div role="button" tabindex="0" data-go="videos"><span class="em">▶️</span><b>관련 영상</b><small>유튜브로 더 알아보기</small></div>
      <div role="button" tabindex="0" data-go="rewards"><span class="em">🏆</span><b>내 보상</b><small>${level(p.points)}</small></div>
      <div role="button" tabindex="0" class="wide" data-go="notes"><span class="em">📒</span><b>경제·증시·부동산 노트 · 오답노트</b><small>메모 ${notesAll().length}개 · 오답 ${wrongsAll().length}개 · 백업</small></div>
    </div>
  </div>`;
  wire();
  $app.querySelectorAll('.homeseg button').forEach(b => b.onclick = () => { store.set('hometab', b.dataset.t); home(); });
}

/* ---------- 뉴스 목록 ---------- */
function news(){
  const p = profile();
  const list = DATA.articles.map(a => `
    <div class="news" role="button" tabindex="0" data-go="article" data-arg="${esc(a.id)}">
      ${p.done[a.id] ? '<span class="done-badge">✔ 학습 완료</span>' : ''}
      <span class="tag">${esc(a.sample ? '샘플' : a.rank ? '🔥 조회수 ' + a.rank + '위' : '오늘의 이슈')}</span>
      <div class="src">${esc(a.source || '')} ${a.pubDate ? '· ' + esc(a.pubDate.slice(5, 10).replace('-', '/')) : ''}</div>
      <h3>${esc(a.title)}</h3>
      ${a.question ? `<div class="q">${esc(a.question)}</div>` : ''}
    </div>`).join('');
  $app.innerHTML = topbar('데일리 경제뉴스') + `<div class="wrap">
    <div class="date">${esc(DATA.updated ? DATA.updated.slice(0, 10) + ' 업데이트' : '')}${DATA.sortedBy === 'views' ? ' · 🔥 조회수 순' : DATA.sortedBy === 'latest' ? ' · 최신순' : ''}${DATA.sampleOnly ? ' · 샘플 데이터 (자동 수집 전)' : ''}</div>
    ${list || '<div class="empty">아직 기사가 없어요</div>'}</div>`;
  wire();
  $app.querySelectorAll('.news').forEach(b => b.onclick = () => go('article', b.dataset.arg));
}

/* ---------- 증시·부동산 탭 (같은 화면 구조, 설정만 다름) ---------- */
const SEC = {
  stocks: {
    title: '증시', item: 'stock', noteTerm: '증시', noteLabel: '증시노트', tabs: [['all', '전체'], ['market', '📊 시황'], ['earn', '🏢 실적·공시'], ['etc', '📰 이슈'], ['warn', '⚠️ 주의']],
    tips: ['숫자와 <b>공시</b>가 있는 기사인지 확인', '"급등·추천·테마" 제목은 <b>⚠️ 주의</b>로 따로 모았어요', '같은 일을 <b>두 신문</b>에서 비교해 보기'],
    check: ['근거가 <b>공시·실적 숫자</b>인가요? (DART에서 확인)', '다른 신문도 같은 내용인가요?', '주가가 이미 움직인 뒤의 기사는 아닌가요?'],
    warn: '⚠️ 자극적인 제목일 수 있어요. 공시·실적 숫자를 먼저 확인하고, 이미 오른 뒤의 기사인지 살펴보세요.',
    links: [['📑 DART 전자공시', 'https://dart.fss.or.kr', '기업 공식 공시 — 기사보다 먼저'], ['📊 네이버 증권', 'https://finance.naver.com/sise/', '코스피·코스닥 지수와 시세'], ['🏛️ KRX KIND', 'https://kind.krx.co.kr', '거래소 공시·상장 정보']],
    mainLink: ['📑 DART 전자공시 열기', 'https://dart.fss.or.kr'], disclaimer: '참고용 정보이며 종목 추천이 아니에요. 투자 판단과 책임은 본인에게 있어요.',
  },
  realty: {
    title: '부동산', item: 'realtyItem', noteTerm: '부동산', noteLabel: '부동산노트', tabs: [['all', '전체'], ['policy', '🏛️ 정책·세금'], ['market', '📈 시장·시세'], ['sale', '🏗️ 청약·공급'], ['warn', '⚠️ 주의']],
    tips: ['<b>수도권(서울·경기·인천)</b> 기사를 먼저 보여주고, 지방만 다루는 기사는 뺐어요', '<b>정책·세금</b> 기사는 시행 시점과 적용 대상까지 확인', '"폭등·영끌·막차" 제목은 <b>⚠️ 주의</b>로 따로 모았어요', '<b>호가</b>(부르는 값)와 <b>실거래가</b>(거래된 값)를 구분'],
    check: ['<b>실거래가·공식 통계</b>로 확인했나요?', '정책은 <b>시행 시점과 대상</b>이 나와 있나요?', '거래량이 적을 때의 <b>신고가</b> 같은 일부 사례는 아닌가요?'],
    warn: '⚠️ 불안·조급함을 자극하는 제목일 수 있어요. 실거래가와 공식 통계를 먼저 확인해 보세요.',
    links: [['🏢 실거래가 공개시스템', 'https://rt.molit.go.kr', '국토교통부 — 실제 거래된 가격'], ['📈 한국부동산원 R-ONE', 'https://www.reb.or.kr/r-one/main.do', '주간 가격 동향 등 공식 통계'], ['📝 청약홈', 'https://www.applyhome.co.kr', '청약 일정·자격·결과 확인']],
    mainLink: ['🏢 실거래가 공개시스템 열기', 'https://rt.molit.go.kr'], disclaimer: '참고용 정보이며 매매·투자 권유가 아니에요. 큰 거래는 전문가와 상의하세요.',
  },
};
const secTab = { stocks: 'all', realty: 'all' };
function section(key){
  const C = SEC[key], all = DATA[key] || [], tab = secTab[key];
  const list = all.filter(a => tab === 'all' ? a.kind !== 'warn' : a.kind === tab);
  const cnt = k => all.filter(a => k === 'all' ? a.kind !== 'warn' : a.kind === k).length;
  $app.innerHTML = topbar(C.title) + `<div class="wrap">
    <div class="tipcard"><b>💡 ${C.title} 기사 읽는 법</b><ol>${C.tips.map(t => `<li>${t}</li>`).join('')}</ol></div>
    <div class="seg stseg">${C.tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}${cnt(k) ? ' ' + cnt(k) : ''}</button>`).join('')}</div>
    <div class="date">${esc(DATA.updated ? DATA.updated.slice(0, 10) + ' 업데이트' : '')} · 최신순</div>
    ${list.map(a => `<div class="news stk" role="button" tabindex="0" data-id="${esc(a.id)}">
      ${profile().done[a.id] ? '<span class="done-badge">✔ 학습 완료</span>' : ''}
      <span class="tag ${a.kind === 'warn' ? 'warn' : ''}">${esc(a.kindLabel || '')}</span>${a.metro ? '<span class="tag metro">📍 수도권</span>' : ''}${a.summary ? '<span class="tag lesson">📝 요약·퀴즈</span>' : ''}
      <div class="src">${esc(a.source || '')} ${a.pubDate ? '· ' + esc(a.pubDate.slice(5, 10).replace('-', '/')) : ''}</div>
      <h3>${esc(a.title)}</h3></div>`).join('') || '<div class="empty">' + (all.length ? '이 분류의 기사가 아직 없어요' : `${C.title} 기사가 아직 없어요. 다음 자동 업데이트(매일 아침) 후 나타나요`) + '</div>'}
    <div class="section-h">🔎 사실 확인 바로가기</div>
    ${C.links.map(([t, u, d]) => `<a class="linkbtn stlink" target="_blank" rel="noopener" href="${u}"><b>${t}</b><small>${d}</small></a>`).join('')}
    <div class="note" style="margin-top:12px">${C.disclaimer}</div>
  </div>`;
  wire();
  $app.querySelectorAll('.stseg button').forEach(b => b.onclick = () => { secTab[key] = b.dataset.t; section(key); });
  $app.querySelectorAll('.stk').forEach(b => b.onclick = () => go(C.item, b.dataset.id));
}
function sectionItem(key, id){
  const C = SEC[key], a = (DATA[key] || []).find(x => x.id === id); if (!a) return section(key);
  const nkey = 'st:' + a.id, cur = notesAll().find(n => n.key === nkey);
  $app.innerHTML = topbar(C.title + ' 기사') + `<div class="wrap article">
    <div class="meta">${esc(a.source || '')} ${a.pubDate ? '· ' + esc(a.pubDate.slice(0, 10)) : ''} · ${esc(a.kindLabel || '')}</div>
    <h2>${esc(a.title)}</h2>
    ${a.kind === 'warn' ? `<div class="warnbox">${C.warn}</div>` : ''}
    <div class="body">${esc(a.lead || '도입부를 가져오지 못했어요. 아래 버튼으로 원문을 확인해 주세요.')}
      ${a.link ? `<a class="linkbtn" style="margin-top:12px" target="_blank" rel="noopener" href="${esc(a.link)}">📄 원문 전체 보기 (${esc(a.source || '언론사')})</a>` : ''}
      <div class="note">저작권 보호를 위해 기사 도입부만 보여드려요.</div>
    </div>
    ${a.summary?.length ? `<div class="tipcard sum"><b>📝 이슈 요약</b><ul>${a.summary.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    <div class="tipcard"><b>✅ 읽고 나서 체크</b>
      <ol>${C.check.map(t => `<li>${t}</li>`).join('')}</ol>
      <a class="linkbtn" style="margin-top:8px" target="_blank" rel="noopener" href="${C.mainLink[1]}">${C.mainLink[0]}</a></div>
    <div class="note-card"><b>📒 내 ${C.noteLabel}</b>
      <textarea id="stta" class="stta" placeholder="이 기사에서 알게 된 점, 더 확인할 것을 적어보세요" rows="4">${esc(cur?.text || '')}</textarea><div class="saved" id="stsv"></div></div>
  </div>${a.summary?.length ? '<div class="bottom"><button class="cta" id="stgo">요약·퀴즈로 학습 시작 →</button></div>' : ''}`;
  wire();
  if (a.summary?.length) document.getElementById('stgo').onclick = () => startLesson(a);
  const ta = document.getElementById('stta'), sv = document.getElementById('stsv'); let t;
  ta.oninput = () => { clearTimeout(t); t = setTimeout(() => { upsertNote(nkey, { aid: a.id, cat: catOfId(a.id), term: C.noteTerm, title: a.title, text: ta.value }); sv.textContent = ta.value.trim() ? '저장됨 ✓' : ''; }, 500); };
}
const stocks = () => section('stocks'), stock = id => sectionItem('stocks', id);
const realty = () => section('realty'), realtyItem = id => sectionItem('realty', id);

/* ---------- 기사 본문 ---------- */
function article(id){
  const a = getA(id); if (!a) return news();
  $app.innerHTML = topbar('기사 읽기') + `<div class="wrap article">
    <div class="meta">${esc(a.source || '')} ${a.pubDate ? '· ' + esc(a.pubDate.slice(0, 10)) : ''}</div>
    <h2>${esc(a.title)}</h2>
    <div class="body">${esc(a.lead || '도입부를 가져오지 못했어요. 아래 버튼으로 원문을 확인해 주세요.').split('\n').map(t => `<p style="margin:0 0 10px">${t}</p>`).join('')}
      ${a.link && a.link !== '#' ? `<a class="linkbtn" style="margin-top:12px" target="_blank" rel="noopener" href="${esc(a.link)}">📄 원문 전체 보기 (${esc(a.source || '언론사')})</a>` : ''}
      <div class="note">저작권 보호를 위해 기사 도입부만 보여드리고, 전체 본문은 언론사 원문에서 확인해요.</div>
    </div>
  </div>
  <div class="bottom"><button class="cta" id="start">요약으로 학습 시작 →</button></div>`;
  wire();
  document.getElementById('start').onclick = () => startLesson(a);
}

/* ---------- 학습 세션 ---------- */
function buildSteps(a, onlyQuiz = false, onlyConcept = false){
  const s = [], full = !onlyQuiz && !onlyConcept;
  let n = 0; const num = () => full ? `${++n}. ` : '';
  if (!onlyQuiz && a.concept) s.push({ t: 'concept', label: num() + '오늘의 개념' });
  if (full && a.summary?.length) s.push({ t: 'summary', label: num() + '이슈 요약' });
  if (!onlyConcept && (a.quiz || []).length){ const k = num(); (a.quiz || []).forEach((q, i) => s.push({ t: 'quiz', q, i, label: `${k}확인 퀴즈` })); }
  if (full) s.push({ t: 'videos', label: num() + '유튜브 추천 (쇼츠·영상)' });
  s.push({ t: 'done', label: '학습 완료' });
  return s;
}
function startLesson(a, mode){
  L = { a, steps: buildSteps(a, mode === 'quiz' || mode === 'wrong', mode === 'concept'), i: 0, correct: 0, asked: 0, t0: Date.now(), mode: mode || 'full' };
  go('lesson', a.id);
}
function lesson(){
  document.querySelector('.tabbar')?.remove();
  if (!L) return news();
  const st = L.steps[L.i];
  const total = L.steps.length;
  const head = `<div class="top"><button class="icon-btn" id="prev">‹</button><h1 style="font-size:calc(15px*var(--fs,1))">${esc(st.label)}</h1>
     <span class="pill">${L.i + 1} / ${total}</span><button class="icon-btn" data-gear aria-label="설정">⚙️</button><button class="icon-btn" id="x">✕</button></div>
     <div class="progress"><i style="width:${((L.i + 1) / total) * 100}%"></i></div>`;
  $app.innerHTML = head + `<div class="wrap" id="body"></div>`;
  document.getElementById('prev').onclick = () => { if (L.i > 0) { L.i--; lesson(); } else history.back(); };
  document.getElementById('x').onclick = () => { L = null; go('home'); };
  ({ summary: stepSummary, concept: stepConcept, quiz: stepQuiz, videos: stepVideos, done: stepDone }[st.t])(st);
}
const nextStep = () => { L.i++; lesson(); window.scrollTo(0, 0); };
const bottomBtn = (txt, fn, id = 'nx') => {
  const d = document.createElement('div'); d.className = 'bottom';
  d.innerHTML = `<button class="cta" id="${id}">${txt}</button>`; $app.appendChild(d);
  d.querySelector('button').onclick = fn; return d;
};

function stepSummary(){
  const a = L.a, body = document.getElementById('body');
  const items = a.summary;
  body.innerHTML = `<div class="chip">“${esc(a.question || '오늘 무슨 일이 있었던 걸까?')}”</div>` +
    items.map((t, i) => `<div class="sum-item ${i === items.length - 1 ? 'last' : ''}" style="animation-delay:${i * 0.45}s"><b>${i + 1}.</b>${esc(t)}</div>`).join('');
  bottomBtn('다음', nextStep);
}

function stepConcept(){
  const c = L.a.concept, body = document.getElementById('body'), prev = prevNotesFor(c.term, L.a.id);
  body.innerHTML = `
    <div class="concept">${c.level ? `<div class="lvl">${'★'.repeat(c.level)}${'☆'.repeat(3 - c.level)} 난이도 ${['기초', '중급', '심화'][c.level - 1] || ''}</div>` : ''}<h3>${esc(c.term)}</h3>${esc(c.explain)}
      ${c.example ? `<div class="ex">💬 예를 들면: ${esc(c.example)}</div>` : ''}
      ${c.lens ? `<div class="ex lens">📰 뉴스 읽는 법: ${esc(c.lens)}</div>` : ''}</div>
    ${prev.length ? `<div class="deep"><div class="deep-h">🔁 이미 노트에 적어둔 개념이에요 <small>${prev.length + 1}번째 만남 · 지난 노트 ${esc(fmtDate(prev[0].ts))}</small></div>
      <div class="deep-prev">내 지난 노트: “${esc((prev[0].text || '').trim().replace(/\s+/g, ' ').slice(0, 110))}${(prev[0].text || '').trim().length > 110 ? '…' : ''}”</div>
      <div id="deepbody">${deepAll()[L.a.id] ? mdLite(deepAll()[L.a.id]) : `<p>이번에는 같은 설명을 반복하지 않고 <b>한 단계 더 깊게</b>, <b>다른 분야 예시</b>와 함께 볼게요.</p><ul class="angles">${ANGLES.map(x => `<li>${x}</li>`).join('')}</ul>`}</div>
      <div class="deep-bar"><button class="mini-btn on" id="deepbtn">${deepAll()[L.a.id] ? '🔄 다시 만들기' : '🔬 심화 설명 만들기'}</button><button class="mini-btn" id="deepsave" ${deepAll()[L.a.id] ? '' : 'style="display:none"'}>📒 노트에 저장</button><span id="deephint"></span></div></div>` : ''}
    ${c.note?.length ? `<div class="section-h">✏️ 노트에 적어보세요</div><div class="note-card">${c.note.map((n, i) => `${'①②③④⑤'[i] || '•'} ${esc(n)}`).join('<br>')}</div>` : ''}
    <div class="memo"><div class="section-h" style="margin-top:0">📒 내 ${CATS[catOfId(L.a.id)].label}노트</div>
      <textarea id="memo" rows="4" maxlength="1000" placeholder="오늘 배운 걸 내 말로 적어보세요"></textarea>
      <div class="memo-bar">${c.note?.length ? '<button class="mini-btn" id="fill">✏️ 추천 노트 가져오기</button>' : '<span></span>'}<span id="saved"></span></div></div>
    <div class="ai"><div class="section-h" style="margin-top:0">🤖 궁금한 것 물어보기</div>
      <div class="aichips"><button data-q="이 개념을 더 쉽게 설명해줘">더 쉽게</button><button data-q="실생활 예시를 하나 더 들어줘">예시 더</button><button data-q="이 뉴스에서 이 개념이 어떻게 연결되는지 알려줘">뉴스와 연결</button></div>
      <div id="aithread"></div>
      <textarea id="aiq" rows="2" maxlength="300" placeholder="궁금한 걸 적어보세요 (예: 금리가 오르면 왜 주가가 떨어져요?)"></textarea>
      <div class="aibar"><span id="aihint">${getKey() ? '' : '🔑 ⚙️ 설정에서 무료 Gemini 키를 먼저 넣어주세요'}</span><button class="mini-btn on" id="aisend">질문하기</button></div></div>
    ${L.a.miniQuiz ? `<div class="mini"><span class="lbl">미니 퀴즈</span><div id="mq"></div></div>` : ''}`;
  if (L.a.miniQuiz) renderQuiz(document.getElementById('mq'), L.a.miniQuiz, { count: false, inline: true });
  /* 메모: 자동 저장 */
  const key = 'a:' + L.a.id, ta = document.getElementById('memo'), saved = document.getElementById('saved');
  ta.value = notesAll().find(x => x.key === key)?.text || '';
  let tm;
  const save = () => { upsertNote(key, { aid: L.a.id, cat: catOfId(L.a.id), term: c.term, title: L.a.title, text: ta.value }); saved.textContent = ta.value.trim() ? '저장됨 ✓' : ''; };
  ta.oninput = () => { saved.textContent = '입력 중…'; clearTimeout(tm); tm = setTimeout(save, 500); };
  ta.onblur = save;
  const fill = document.getElementById('fill');
  if (fill) fill.onclick = () => {
    const add = c.note.map((n, i) => `${'①②③④⑤'[i] || '•'} ${n}`).join('\n');
    ta.value = ta.value.trim() ? ta.value.trim() + '\n' + add : add; save(); ta.focus();
  };
  /* AI 질문 */
  const th = document.getElementById('aithread'), aiq = document.getElementById('aiq'), aisend = document.getElementById('aisend'), aihint = document.getElementById('aihint');
  const drawThread = () => {
    th.innerHTML = qaOf(L.a.id).map((h, i) => `<div class="qbub">${esc(h.q)}</div><div class="abub">${mdLite(h.a)}<div class="abtn"><button class="mini-btn" data-sv="${i}">📒 노트에 저장</button></div></div>`).join('');
    th.querySelectorAll('[data-sv]').forEach(b => b.onclick = () => {
      const h = qaOf(L.a.id)[+b.dataset.sv];
      ta.value = (ta.value.trim() ? ta.value.trim() + '\n\n' : '') + `Q. ${h.q}\nA. ${h.a}`.slice(0, 800); save(); b.textContent = '저장됨 ✓';
    });
  };
  drawThread();
  const ask = async question => {
    question = (question || aiq.value).trim(); if (!question) return;
    if (!getKey()){ openSettings(); return; }
    aisend.disabled = true; aihint.style.color = ''; aihint.textContent = '🤔 생각하는 중…';
    try {
      const ans = await askAI(question, L.a, qaOf(L.a.id).slice(-4));
      qaAdd(L.a.id, { q: question, a: ans, ts: Date.now() }); aiq.value = ''; aihint.textContent = ''; drawThread();
      th.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) {
      aihint.style.color = 'var(--bad)';
      aihint.textContent = e.message === 'NOKEY' ? '🔑 ⚙️ 설정에서 키를 먼저 넣어주세요' : (e instanceof TypeError ? '인터넷 연결을 확인해 주세요.' : e.message);
    } finally { aisend.disabled = false; }
  };
  aisend.onclick = () => ask();
  document.querySelectorAll('.aichips button').forEach(b => b.onclick = () => ask(b.dataset.q));
  /* 심화 설명: 지난 노트 내용을 알려주고 반복 없이 한 단계 깊게 + 다른 분야 예시 */
  const deepbtn = document.getElementById('deepbtn');
  if (deepbtn){
    const dbody = document.getElementById('deepbody'), dhint = document.getElementById('deephint'), dsave = document.getElementById('deepsave');
    deepbtn.onclick = async () => {
      if (!getKey()){ openSettings(); return; }
      deepbtn.disabled = true; dhint.style.color = ''; dhint.textContent = '🤔 만드는 중…';
      const round = prev.length + 1, here = CATS[catOfId(L.a.id)].label;
      const extra = `[심화 학습 요청] 학생은 이 개념(${c.term})을 이미 ${prev.length}번 배우고 노트에 적었습니다. 이번이 ${round}번째 만남입니다.\n`
        + `학생이 지난번에 노트에 적은 내용: ${prev.slice(0, 2).map(n => '“' + (n.text || '').trim().replace(/\s+/g, ' ').slice(0, 200) + '”').join(' / ')}\n`
        + `기본 정의와 지난번 설명을 반복하지 말고(이미 안다고 가정), 아래 순서로 ${round >= 3 ? '실전 적용·반론까지 한 단계 더 어렵게' : '한 단계 더 깊게'} 설명하세요. 12문장 이내, 소제목은 **굵게**:\n`
        + `1) **더 깊은 원리** — 왜 그렇게 되는지 또는 숫자로 계산하는 짧은 예\n2) **다른 분야 사례** — 지금 분야(${here})가 아닌 생활·회사·정부 정책 등 2가지\n3) **흔한 오해** — 한 가지와 바로잡기\n4) **오늘 기사 적용** — 기사(“${L.a.title}”)에서 이 개념을 어떻게 읽어야 하는지\n특정 종목·지역·단지의 매수·매도 추천은 하지 마세요.`;
      try {
        const ans = await askAI(`${c.term}을(를) 이미 아는 사람을 위해 심화해서 다시 설명해줘`, L.a, [], extra);
        const all = deepAll(); all[L.a.id] = ans; store.set('deep', all);
        dbody.innerHTML = mdLite(ans); dhint.textContent = ''; deepbtn.textContent = '🔄 다시 만들기'; dsave.style.display = '';
      } catch (e) {
        dhint.style.color = 'var(--bad)';
        dhint.textContent = e.message === 'NOKEY' ? '🔑 ⚙️ 설정에서 키를 먼저 넣어주세요' : (e instanceof TypeError ? '인터넷 연결을 확인해 주세요.' : e.message);
      } finally { deepbtn.disabled = false; }
    };
    dsave.onclick = () => {
      const t = deepAll()[L.a.id]; if (!t) return;
      if (!ta.value.includes(t.slice(0, 30))) ta.value = (ta.value.trim() ? ta.value.trim() + '\n\n' : '') + `🔬 심화(${prev.length + 1}번째)\n${t}`.slice(0, 900);
      save(); dsave.textContent = '저장됨 ✓';
    };
  }
  bottomBtn('다음', () => { save(); nextStep(); });
}

function stepQuiz(st){
  const body = document.getElementById('body'), a = L.a;
  const state = { done: false, ok: null };
  body.innerHTML = `<div class="qtags"><span>${st.i + 1}번</span><span>${st.q.type === 'order' ? '순서 퀴즈' : '기본 퀴즈'}</span></div><div id="qz"></div>
    <details class="ai qai"><summary>🤖 이 문제, AI에게 물어보기</summary>
      <div class="aichips"><button data-q="이 문제를 풀 수 있게 힌트만 알려줘">💡 힌트</button><button data-q="왜 그런 답이 되는지 쉽게 설명해줘">🔍 왜 그런지</button><button data-q="비슷한 실생활 예시를 들어줘">🧩 예시</button></div>
      <div id="qaithread"></div>
      <textarea id="qaiq" rows="2" maxlength="300" placeholder="이 문제에서 헷갈리는 점을 적어보세요"></textarea>
      <div class="aibar"><span id="qaihint">${getKey() ? '' : '🔑 ⚙️ 설정에서 무료 Gemini 키를 먼저 넣어주세요'}</span><button class="mini-btn on" id="qaisend">질문하기</button></div></details>
    <div class="qpad"></div>`;
  renderQuiz(document.getElementById('qz'), st.q, { count: true, onDone: ok => { state.done = true; state.ok = ok; } });

  /* AI 질문: 지금 푸는 문제를 함께 알려주고, 답하기 전에는 정답을 바로 말하지 않게 한다 */
  const q = st.q, th = document.getElementById('qaithread'), aiq = document.getElementById('qaiq'), aisend = document.getElementById('qaisend'), aihint = document.getElementById('qaihint');
  const answerText = q.type === 'order' ? q.items.join(' → ') : q.choices?.[q.answer];
  const extra = () => `[학생이 지금 풀고 있는 퀴즈 ${st.i + 1}번]\n문제: ${q.q}\n` + (q.type === 'order' ? `순서를 맞혀야 하는 항목: ${q.items.join(' / ')}\n` : `보기: ${(q.choices || []).map((c, k) => `${k + 1}) ${c}`).join('  ')}\n`)
    + (state.done ? `학생은 이미 답을 골랐습니다(${state.ok ? '정답' : '오답'}). 정답: ${answerText}\n해설: ${q.explain || ''}\n왜 그런지 쉽게 풀어서 설명해도 됩니다.`
      : '학생이 아직 답을 고르지 않았습니다. 정답을 직접 말하지 말고, 힌트와 관련 개념 설명으로 스스로 풀 수 있게 도와주세요.');
  const noteKey = 'a:' + a.id;
  const drawThread = () => {
    th.innerHTML = qaOf(a.id).slice(-6).map((h, i, arr) => `<div class="qbub">${esc(h.q)}</div><div class="abub">${mdLite(h.a)}<div class="abtn"><button class="mini-btn" data-ts="${h.ts}">📒 노트에 저장</button></div></div>`).join('');
    th.querySelectorAll('[data-ts]').forEach(b => b.onclick = () => {
      const h = qaOf(a.id).find(x => String(x.ts) === b.dataset.ts); if (!h) return;
      const cur = notesAll().find(n => n.key === noteKey);
      upsertNote(noteKey, { aid: a.id, cat: catOfId(a.id), term: a.concept?.term || '', title: a.title, text: ((cur?.text || '').trim() ? cur.text.trim() + '\n\n' : '') + `Q. ${h.q}\nA. ${h.a}`.slice(0, 800) });
      b.textContent = '저장됨 ✓';
    });
  };
  drawThread();
  const ask = async question => {
    question = (question || aiq.value).trim(); if (!question) return;
    if (!getKey()){ openSettings(); return; }
    aisend.disabled = true; aihint.style.color = ''; aihint.textContent = '🤔 생각하는 중…';
    try {
      const ans = await askAI(question, a, qaOf(a.id).slice(-4), extra());
      qaAdd(a.id, { q: `(퀴즈 ${st.i + 1}번) ${question}`, a: ans, ts: Date.now() }); aiq.value = ''; aihint.textContent = ''; drawThread();
      th.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) {
      aihint.style.color = 'var(--bad)';
      aihint.textContent = e.message === 'NOKEY' ? '🔑 ⚙️ 설정에서 키를 먼저 넣어주세요' : (e instanceof TypeError ? '인터넷 연결을 확인해 주세요.' : e.message);
    } finally { aisend.disabled = false; }
  };
  aisend.onclick = () => ask();
  body.querySelectorAll('.qai .aichips button').forEach(b => b.onclick = () => { ask(b.dataset.q); });
}

/* 퀴즈 렌더러: choice(객관식) / order(순서 나열) */
function renderQuiz(el, q, opt){
  let locked = false, fb = null;
  const finish = ok => {
    if (locked) return; locked = true;
    if (opt.count) { L.asked++; if (ok) L.correct++; }
    if (opt.onDone) opt.onDone(ok);
    if (!ok) recordWrong(q, L.mode === 'wrong' ? null : { term: L.a.concept?.term, title: L.a.title });
    else if (L.mode === 'wrong') clearWrong(q);
    fb = document.createElement('div');
    fb.className = 'feedback ' + (ok ? 'ok' : 'no');
    fb.innerHTML = `<h4>${ok ? '✅ 정답이에요!' : '❌ 아쉬워요, 다시 확인해요'}</h4><p>${esc(q.explain || '')}</p>
      <button class="cta">${opt.inline ? '확인' : '다음'}</button>`;
    $app.appendChild(fb);
    fb.querySelector('button').onclick = () => { fb.remove(); if (!opt.inline) nextStep(); };
  };
  if (q.type === 'order'){
    const order = []; const shuffled = q.items.map((t, i) => ({ t, i })).sort(() => Math.random() - 0.5);
    el.innerHTML = `<div class="qtext">${esc(q.q)}</div><div class="seq" id="seq"><span style="color:#6b7a99;font-size:calc(13px*var(--fs,1))">아래 보기를 순서대로 눌러주세요</span></div><div id="pool"></div>
      <button class="cta ghost" id="reset" style="margin-top:6px">다시 고르기</button><button class="cta" id="ck" style="margin-top:10px" disabled>정답 확인</button>`;
    const pool = el.querySelector('#pool'), seq = el.querySelector('#seq'), ck = el.querySelector('#ck');
    const draw = () => {
      pool.innerHTML = shuffled.map((o, k) => `<div class="choice ${order.includes(k) ? 'picked' : ''}" role="button" tabindex="0" data-k="${k}" ${order.includes(k) ? 'disabled' : ''}><span class="n">${order.includes(k) ? order.indexOf(k) + 1 : '·'}</span>${esc(o.t)}</div>`).join('');
      seq.innerHTML = order.length ? order.map((k, n) => `<span class="chipx">${n + 1}. ${esc(shuffled[k].t.slice(0, 14))}…</span>`).join('') : '<span style="color:#6b7a99;font-size:calc(13px*var(--fs,1))">아래 보기를 순서대로 눌러주세요</span>';
      ck.disabled = order.length !== shuffled.length;
      pool.querySelectorAll('.choice').forEach(b => b.onclick = () => { if (locked || b.hasAttribute('disabled')) return; order.push(+b.dataset.k); draw(); });
    };
    el.querySelector('#reset').onclick = () => { if (!locked) { order.length = 0; draw(); } };
    ck.onclick = () => { const ok = order.every((k, n) => shuffled[k].i === n); finish(ok); };
    draw();
    return;
  }
  const ord = q.choices.map((_, i) => i).sort(() => Math.random() - 0.5);   // 보기 위치를 매번 섞음 (data-i는 원래 번호)
  el.innerHTML = `<div class="qtext">${esc(q.q)}</div>` +
    ord.map((oi, pos) => `<div class="choice" role="button" tabindex="0" data-i="${oi}"><span class="n">${pos + 1}</span>${esc(q.choices[oi])}</div>`).join('');
  el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
    if (locked) return;
    const i = +b.dataset.i, ok = i === q.answer;
    el.querySelectorAll('.choice').forEach(x => { x.setAttribute('disabled', ''); if (+x.dataset.i === q.answer) x.classList.add('right'); });
    if (!ok) b.classList.add('wrong');
    finish(ok);
  });
}

function stepVideos(){
  const a = L.a, body = document.getElementById('body');
  body.innerHTML = `<div class="chip">▶️ 이 기사와 함께 보면 좋은 쇼츠·영상</div>${videoHtml(a)}`;
  bottomBtn('학습 마치기', nextStep);
}
function videoHtml(a){
  const qs = (a.searchQueries?.length ? a.searchQueries : [a.searchQuery || a.title]).slice(0, 3);
  const meta = v => `<p>${esc(v.title)}<small>${esc(v.channel || '')}${v.viewsText ? ' · ' + esc(v.viewsText) : ''}${v.published ? ' · 게시 ' + esc(v.published) : ''}${v.duration ? ' · ⏱ ' + esc(v.duration) : ''}</small></p>`;
  const shorts = (a.shorts || []).map(v => `<div class="vid short"><div class="ratio"><iframe loading="lazy" src="https://www.youtube-nocookie.com/embed/${esc(v.id)}" allowfullscreen title="${esc(v.title)}"></iframe></div>${meta(v)}</div>`).join('');
  const vids = (a.videos || []).map(v => `<div class="vid"><div class="ratio"><iframe loading="lazy" src="https://www.youtube-nocookie.com/embed/${esc(v.id)}" allowfullscreen title="${esc(v.title)}"></iframe></div>${meta(v)}</div>`).join('');
  const q0 = qs[0] || a.title;
  return (shorts ? `<div class="vsec">⚡ 쇼츠 <small>(짧게 복습 · 조회수 순)</small></div><div class="shorts">${shorts}</div>` : '')
    + (vids ? `<div class="vsec">🎬 영상 <small>(자세히 보기 · 조회수 순)</small></div>${vids}` : '')
    + `<a class="linkbtn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q0 + ' 쇼츠')}">⚡ 유튜브에서 “${esc(q0).slice(0, 20)}” 쇼츠 더 보기</a>`
    + qs.map(q => `<a class="linkbtn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}">▶️ 유튜브에서 “${esc(q).slice(0, 26)}” 보기</a>`).join('');
}

function stepDone(){
  if (L.mode === 'wrong'){
    const left = wrongsAll().length;
    $app.querySelector('.progress')?.remove();
    document.getElementById('body').innerHTML = `<div class="done"><div class="big">🐰</div><div class="good">${L.asked && L.correct === L.asked ? 'Perfect!' : 'Nice try!'}</div>
      <h2>오답 복습 완료!</h2><div class="tiles"><div class="tile">정복한 오답<b>${L.correct}개</b></div><div class="tile">다시 틀림<b>${L.asked - L.correct}개</b></div><div class="tile">남은 오답<b>${left}개</b></div></div></div>`;
    bottomBtn('오답노트로', () => { L = null; history.replaceState({ view: 'notes' }, '', '#notes'); render('notes', 'wrong'); });
    return;
  }
  const a = L.a, p = profile(), today = kstDay();
  const secs = Math.max(1, Math.round((Date.now() - L.t0) / 1000));
  const text = [...(a.summary || []), a.concept?.explain || ''].join(' ');
  const sentences = (text.match(/[.!?요다]\s|[.!?]$/g) || []).length || (a.summary || []).length;
  const rate = L.asked ? Math.round(L.correct / L.asked * 100) : 100;
  const gain = 10 + L.correct * 10 + (L.asked && L.correct === L.asked ? 20 : 0);
  const first = !p.done[a.id];
  if (first){
    p.points += gain; p.sentences += sentences; p.done[a.id] = today;
    if (p.last !== today){ p.streak = p.last === kstDay(1) ? p.streak + 1 : 1; p.last = today; }
    store.set('profile', p);
  }
  const mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, '0');
  const msg = rate === 100 ? 'Perfect!' : rate >= 60 ? 'Good!' : 'Nice try!';
  $app.querySelector('.progress')?.remove();
  document.getElementById('body').innerHTML = `<div class="done">
    <div class="big">🐰</div><div class="good">${msg}</div>
    <h2>학습 완료!</h2><div style="color:#6b7a99">오늘의 이슈를 완료했어요</div>
    <div class="tiles"><div class="tile">읽은 문장<b>${sentences}줄</b></div><div class="tile">학습 시간<b>${mm}:${ss}</b></div><div class="tile">정답률<b>${rate}%</b></div></div>
    <div class="reward">${first ? `🪙 부자 포인트 +${gain}` : '이미 보상을 받은 기사예요 (복습 완료 👍)'}<br><small>누적 ${p.points}P · ${level(p.points)} · 🔥 ${p.streak}일 연속</small></div>
    <button class="cta ghost" id="ag" style="margin-bottom:10px">오늘 학습한 지식 다시 보기</button>
  </div>`;
  document.getElementById('ag').onclick = () => { L.i = 0; L.steps = buildSteps(a, false, false).filter(s => s.t !== 'done'); L.steps.push({ t: 'done', label: '학습 완료' }); lesson(); };
  bottomBtn('홈으로', () => { L = null; go('home'); });
}

/* ---------- 오늘의 개념 모아보기 ---------- */
function concepts(){
  const list = DATA.articles.filter(a => a.concept).map(a => `
    <div class="news" role="button" tabindex="0" data-arg="${esc(a.id)}"><span class="tag">💡 오늘의 개념</span><h3>${esc(a.concept.term)}</h3>
    <div class="src">${esc(a.title)}</div></div>`).join('');
  $app.innerHTML = topbar('오늘의 경제개념') + `<div class="wrap">${list || '<div class="empty">개념이 아직 없어요</div>'}</div>`;
  wire();
  $app.querySelectorAll('.news').forEach(b => b.onclick = () => startLesson(getA(b.dataset.arg), 'concept'));
}
/* ---------- 퀴즈 모아보기 ---------- */
function quizzes(){
  const list = DATA.articles.filter(a => a.quiz?.length).map(a => `
    <div class="news" role="button" tabindex="0" data-arg="${esc(a.id)}"><span class="tag">🎯 퀴즈 ${a.quiz.length}문제</span><h3>${esc(a.title)}</h3></div>`).join('');
  $app.innerHTML = topbar('퀴즈') + `<div class="wrap">${list || '<div class="empty">퀴즈가 아직 없어요</div>'}</div>`;
  wire();
  $app.querySelectorAll('.news').forEach(b => b.onclick = () => startLesson(getA(b.dataset.arg), 'quiz'));
}
/* ---------- 관련 영상 모아보기 ---------- */
function videos(){
  $app.innerHTML = topbar('관련 영상') + `<div class="wrap">` +
    (DATA.articles.map(a => `<div class="section-h">📰 ${esc(a.title)}</div>${videoHtml(a)}`).join('') || '<div class="empty">영상이 아직 없어요</div>') + `</div>`;
  wire();
}
/* ---------- 내 노트 모아보기 (메모 | 오답노트) ---------- */
let noteTab = 'econ';
function notes(startTab){
  if (startTab === 'wrong' || CATS[startTab]) noteTab = startTab; else if (noteTab === 'wrong') noteTab = 'econ';
  let tab = noteTab, filter = '', editing = null;
  const catNotes = c => notesAll().filter(n => noteCat(n) === c);
  const seg = () => `<div class="seg nseg">${Object.entries(CATS).map(([k, v]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${v.icon} ${v.label}노트 ${catNotes(k).length}</button>`).join('')}<button data-tab="wrong" class="${tab === 'wrong' ? 'on' : ''}">❌ 오답 ${wrongsAll().length}</button></div>`;
  const wireSeg = () => $app.querySelectorAll('.seg button').forEach(b => b.onclick = () => { tab = noteTab = b.dataset.tab; editing = null; draw(); window.scrollTo(0, 0); });
  const gear = '<button class="icon-btn" data-gear aria-label="설정">⚙️</button>';
  const drawWrong = () => {
    const list = wrongsAll().sort((a, b) => b.ts - a.ts);
    const ans = w => w.q.type === 'order' ? w.q.items.map((t, i) => `${i + 1}. ${esc(t)}`).join('<br>') : esc(w.q.choices[w.q.answer]);
    $app.innerHTML = `<div class="top"><h1>오답노트</h1>${gear}</div><div class="wrap">${seg()}
      ${list.length ? `<button class="cta" id="redo">🔁 오답 ${list.length}개 다시 풀기</button><div class="date" style="margin-top:10px">다시 풀어서 맞히면 오답노트에서 사라져요</div>` : ''}
      ${list.map(w => `<div class="ncard wcard"><span class="tag">${esc(w.term || '퀴즈')}</span><span class="ndate">틀린 횟수 ${w.n || 1}회</span>
        <div class="wq">${esc(w.q.q)}</div><div class="wans">✅ 정답<br>${ans(w)}</div>${w.q.explain ? `<div class="wexp">💡 ${esc(w.q.explain)}</div>` : ''}
        <div class="nbtns"><button class="mini-btn" data-del="${esc(w.k)}">삭제</button></div></div>`).join('') || '<div class="empty">오답이 없어요 🎉<br>퀴즈에서 틀린 문제가 여기에 모여요</div>'}
    </div>`;
    addTab('notes'); wireSeg();
    const redo = document.getElementById('redo');
    if (redo) redo.onclick = () => startLesson({ id: 'wrong-review', title: '오답노트 복습', summary: [], quiz: wrongsAll().map(w => w.q) }, 'wrong');
    $app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (confirm('이 오답을 삭제할까요?')){ store.set('wrongs', wrongsAll().filter(x => x.k !== b.dataset.del)); draw(); } });
  };
  const drawMemo = () => {
    const list = catNotes(tab).filter(n => !filter || (n.text + (n.term || '') + (n.title || '')).includes(filter)).sort((a, b) => b.ts - a.ts);
    const card = n => editing === n.key ? `
      <div class="ncard"><textarea class="ned" rows="5" maxlength="1000" data-k="${esc(n.key)}">${esc(n.text)}</textarea>
        <div class="nbtns"><button class="mini-btn" data-act="cancel">취소</button><button class="mini-btn on" data-act="save" data-k="${esc(n.key)}">저장</button></div></div>` : `
      <div class="ncard"><span class="tag">${esc(n.term || '자유 메모')}</span><span class="ndate">${fmtDate(n.ts)}</span>
        ${n.title ? `<div class="src">📰 ${esc(n.title)}</div>` : ''}
        <div class="ntext">${esc(n.text)}</div>
        <div class="nbtns"><button class="mini-btn" data-act="edit" data-k="${esc(n.key)}">수정</button><button class="mini-btn" data-act="del" data-k="${esc(n.key)}">삭제</button></div></div>`;
    const newBox = editing === 'new' ? `<div class="ncard"><textarea class="ned" id="newta" rows="5" maxlength="1000" placeholder="자유롭게 ${CATS[tab].label} 메모를 적어보세요"></textarea>
        <div class="nbtns"><button class="mini-btn" data-act="cancel">취소</button><button class="mini-btn on" data-act="savenew">저장</button></div></div>` : '';
    $app.innerHTML = `<div class="top"><h1>내 ${CATS[tab].label}노트</h1>${gear}<button class="pill" id="addn">+ 새 메모</button></div>
      <div class="wrap">${seg()}<input class="nsearch" id="ns" type="search" placeholder="🔍 메모 검색" value="${esc(filter)}">${newBox}
      ${list.map(card).join('') || (editing ? '' : `<div class="empty">아직 ${CATS[tab].label} 메모가 없어요<br>학습 중 개념 화면에서 적거나 + 새 메모를 눌러보세요</div>`)}
      ${catNotes(tab).length ? `<button class="cta ghost" id="copyall" style="margin-top:6px">📋 ${CATS[tab].label}노트 전체 복사</button>` : ''}
      <button class="cta ghost" data-gear style="margin-top:10px">💾 메모·오답 백업 / 복원</button></div>`;
    addTab('notes'); wireSeg();
    document.getElementById('addn').onclick = () => { editing = 'new'; draw(); document.getElementById('newta')?.focus(); };
    const ns = document.getElementById('ns');
    ns.oninput = () => { filter = ns.value.trim(); const pos = ns.selectionStart; draw(); const e = document.getElementById('ns'); e.focus(); e.setSelectionRange(pos, pos); };
    const ca = document.getElementById('copyall');
    if (ca) ca.onclick = async () => {
      const txt = catNotes(tab).sort((a, b) => b.ts - a.ts).map(n => `■ ${n.term || '자유 메모'} (${fmtDate(n.ts)})\n${n.text}`).join('\n\n');
      try { await navigator.clipboard.writeText(txt); ca.textContent = '복사됐어요 ✓'; } catch { ca.textContent = '복사 실패 — 직접 선택해 주세요'; }
    };
    $app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const act = b.dataset.act, k = b.dataset.k;
      if (act === 'edit'){ editing = k; draw(); }
      else if (act === 'cancel'){ editing = null; draw(); }
      else if (act === 'del'){ if (confirm('이 메모를 삭제할까요?')){ upsertNote(k, { text: '' }); draw(); } }
      else if (act === 'save'){ upsertNote(k, { text: $app.querySelector(`textarea[data-k="${CSS.escape(k)}"]`).value }); editing = null; draw(); }
      else if (act === 'savenew'){ const t = document.getElementById('newta').value; if (t.trim()) upsertNote('f:' + Date.now(), { cat: tab, text: t }); editing = null; draw(); }
    });
  };
  const draw = () => tab === 'wrong' ? drawWrong() : drawMemo();
  draw();
}
/* ---------- 내 보상 ---------- */
function rewards(){
  const p = profile();
  const next = [80, 200, 500].find(n => n > p.points);
  $app.innerHTML = topbar('내 보상') + `<div class="wrap"><div class="done" style="padding-top:0">
    <div class="big" style="font-size:calc(72px*var(--fs,1))">🏆</div><h2>${level(p.points)}</h2>
    <div class="tiles"><div class="tile">부자 포인트<b>${p.points}</b></div><div class="tile">연속 학습<b>${p.streak}일</b></div><div class="tile">완료한 기사<b>${Object.keys(p.done).length}편</b></div></div>
    <div class="reward">${next ? `다음 레벨까지 ${next - p.points}P 남았어요` : '최고 레벨 달성! 🎉'}</div>
    <div style="color:#6b7a99;font-size:calc(13px*var(--fs,1));line-height:1.7">학습 완료 +10P · 정답 1개당 +10P · 전부 맞히면 +20P 보너스</div>
  </div></div>`;
  wire();
}

/* ---------- 시작 ---------- */
fetch('data/news.json?v=' + Date.now()).then(r => r.json()).catch(() => ({ articles: [] })).then(d => {
  DATA = d;
  const [v, arg] = location.hash.slice(1).split('/');
  history.replaceState({ view: 'home' }, '', location.pathname);
  render('home');
  if (v && v !== 'lesson' && v !== 'home') go(v, arg);
});

/* 텍스트 선택(드래그·길게 누르기) 허용: 선택 중에는 카드 클릭으로 화면이 넘어가지 않게 막고, div 버튼은 키보드로도 누를 수 있게 */
document.addEventListener('click', e => {
  const sel = window.getSelection && window.getSelection().toString().trim();
  if (sel && e.target.closest && e.target.closest('[role="button"]')){ e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"]')){ e.preventDefault(); e.target.click(); }
});
