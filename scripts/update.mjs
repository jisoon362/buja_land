// 매일 실행(전부 무료): RSS 수집 → Gemini 무료 키로 요약·개념·퀴즈 생성 → 키가 없거나 실패하면 내장 개념은행(concepts.json) 사용
// 영상은 API 없이 유튜브 검색 링크로 연결. Node 20+. 선택 환경변수: GEMINI_API_KEY
import { writeFileSync, readFileSync } from 'node:fs';
const BANK = JSON.parse(readFileSync(new URL('./concepts.json', import.meta.url), 'utf8'));
const TODAY = new Date().toISOString().slice(0, 10);
// 최근 며칠간 쓴 키워드는 피해서 매일 다른 개념이 나오게 한다 (오늘 기록은 재실행 시 새로 쓰므로 무시)
let HISTORY = {};
try { HISTORY = JSON.parse(readFileSync('data/news.json', 'utf8')).history || {}; } catch {}
for (const k of Object.keys(HISTORY)) if (HISTORY[k] >= TODAY || (Date.parse(TODAY) - Date.parse(HISTORY[k])) / 864e5 > 14) delete HISTORY[k];
const USED_TODAY = new Set();
const recentTerms = () => Object.keys(HISTORY);

const FEEDS = [
  { source: '한국경제', url: 'https://www.hankyung.com/feed/economy' },
  { source: '매일경제', url: 'https://www.mk.co.kr/rss/30100041/' },
  { source: '구글뉴스 경제', url: 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ko&gl=KR&ceid=KR:ko' },
];
const COUNT = Number(process.env.ARTICLE_COUNT || 6);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 모델 이름은 구글이 자주 바꾼다(2.0 종료, 2.5는 기존 사용자만) → 최신 순으로 시도하고, 성공한 모델을 기억한다
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'].filter((m, i, a) => m && a.indexOf(m) === i);
let GOOD_MODEL = '';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; BujaBujaBot/1.0)' };

const ENT = { middot: '·', hellip: '…', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', bull: '•', times: '×', rarr: '→', larr: '←' };
const dec1 = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? m).replace(/&amp;/g, '&');
const dec = s => dec1(dec1(s));   // 이중으로 이스케이프된 경우(&amp;hellip;)까지 풀기
// 엔티티로 이스케이프된 HTML(구글뉴스 등)도 태그를 먼저 풀고 제거한다
const unesc = s => dec(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, t) => (x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '';

async function getText(url){
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.text();
}

async function readFeed({ source, url }){
  try {
    const xml = await getText(url);
    return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].slice(0, 12).map(m => {
      const it = m[0];
      return { source, title: unesc(tag(it, 'title')).replace(/\s-\s[^-]+$/, ''), link: unesc(tag(it, 'link')),
        pubDate: new Date(unesc(tag(it, 'pubDate')) || Date.now()).toISOString(), desc: url.includes('news.google.com') ? '' : unesc(tag(it, 'description')) };
    }).filter(a => a.title && a.link);
  } catch (e) { console.warn('피드 실패', source, e.message); return []; }
}

// 문장이 끝나지 않은 채 잘린 도입부는 마지막 완전한 문장까지만 남긴다 (끝맺음이 전혀 없으면 그대로 둠)
const cleanLead = t => {
  t = String(t || '').trim();
  if (!t || /[.!?。…]['"”’)\]]?$/.test(t)) return t;
  const cut = Math.max(t.lastIndexOf('. '), t.lastIndexOf('? '), t.lastIndexOf('! '), t.lastIndexOf('다. '));
  return cut > 20 ? t.slice(0, cut + 1).trim() : t;
};
// 기사 페이지의 og:description(도입부)만 가져온다 — 본문 전체는 저장하지 않음
async function leadOf(a){
  if (a.link.includes('news.google.com')) return ''; // 구글뉴스 링크는 중간 이동 페이지라 도입부를 못 가져옴
  try {
    const html = await getText(a.link);
    const og = (html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) || [])[1];
    return cleanLead(unesc(og || a.desc || ''));
  } catch { return cleanLead(a.desc || ''); }
}

const ECON = /경제|금리|환율|주가|증시|코스피|코스닥|물가|부동산|대출|수출|반도체|기업|투자|예산|세금|관세|무역|성장|은행|채권|달러|원화|상장|IPO|AI/;
// ── 경제 기사만 남기기: 경제 키워드 점수(제목 3점·도입부 1점) 2점 이상 + 비경제 키워드가 제목에 없을 것 ──
const ECON_KW = /경제|금리|환율|주가|증시|코스피|코스닥|물가|부동산|대출|수출|수입|반도체|투자|예산|세금|세제|관세|무역|성장률|은행|채권|국채|달러|원화|상장|IPO|공모|실적|영업이익|매출|시총|시가총액|GDP|인플레|한국은행|금융|펀드|ETF|연금|재정|적자|흑자|유가|원자재|증권|자산|가계부채|주택|전세|월세|분양|고용|실업|임금|내수|배당|인수|합병|구조조정|기업|산업|공급망|기준금리|삼성전자|SK하이닉스|엔비디아|테슬라|비트코인|가상자산/g;
const NOT_KW = /연예|배우|가수|아이돌|드라마|예능|건강!톡|건강톡|맛집|먹방|관광객|여행|야구|축구|골프|농구|배구|올림픽|월드컵|날씨|살인|체포|열애|결혼|이혼|운세|사건사고|다이어트|화재|교통사고|마운드|투수|타자|홈런|감독|리그|우승|득점|골키퍼|선수단/;
const econScore = t => (String(t || '').match(ECON_KW) || []).length;
const isEcon = a => !NOT_KW.test(a.title) && (econScore(a.title) * 3 + econScore(a.desc || a.lead || '')) >= 2;

async function gemini(article){
  const avoid = [...recentTerms(), ...USED_TODAY].join(', ');
  const key = process.env.GEMINI_API_KEY; if (!key) return null;
  const prompt = `당신은 사회초년생에게 경제를 가르치는 친절한 선생님입니다. 아래 한국 경제기사 정보로 학습 콘텐츠를 JSON으로만 만드세요(설명·코드블록 금지).
제목: ${article.title}
도입부: ${article.lead}
${article.hint ? '※ ' + article.hint + '\n' : ''}

스키마:
{"question":"이 이슈를 한 줄 질문으로(예: 왜 ~했을까?)",
 "summary":["쉬운 말 '~해요'체 요약 4~5개, 마지막은 핵심 질문/시사점"],
 "concept":{"term":"오늘의 경제개념 1개(기초 용어보다 이 기사를 읽는 데 꼭 필요한 중급·심화 개념 위주)","level":2,"explain":"4~5문장, 원리와 한계까지","example":"숫자가 들어간 일상 예시 1문장","lens":"이 개념으로 뉴스를 읽는 법 1문장","note":["노트에 적을 핵심 3~4줄(공식·인과관계 포함)"]},
 "miniQuiz":{"q":"짧은 계산 또는 적용 문제","choices":["","","",""],"answer":0,"explain":""},
 "quiz":[{"q":"숫자 계산 또는 사례 적용 문제","choices":["","","",""],"answer":0,"explain":""},{"q":"원인·결과를 묻는 사례형 문제","choices":["","","",""],"answer":0,"explain":""},
         {"type":"order","q":"과정을 순서대로 나열하세요(순서가 있는 개념일 때만, 아니면 객관식으로 대체)","items":["1단계","2단계","3단계"],"explain":""}],
 "searchQuery":"유튜브에서 이 주제를 찾을 검색어"}
정답 위치는 골고루 섞고, 오답은 그럴듯하게 만드세요. 퀴즈는 단순 암기가 아니라 약간 어려운 사례·계산·인과 문제로 내세요. 최근에 쓴 개념은 피하세요: ${avoid}. 기사에 없는 사실은 지어내지 말고 개념 중심으로 쓰세요. answer는 0부터 시작하는 정답 인덱스입니다.`;
  try {
    const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.4 } });
    let j = null, lastErr = '';
    for (const m of [GOOD_MODEL, ...MODELS].filter((x, i, a) => x && a.indexOf(x) === i)){
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body });
      const jj = await r.json().catch(() => ({}));
      if (r.ok){ j = jj; if (GOOD_MODEL !== m){ GOOD_MODEL = m; console.log('Gemini 모델 사용:', m); } break; }
      lastErr = `${m} ${r.status} ${JSON.stringify(jj.error || jj).slice(0, 120)}`;
      if (r.status !== 404 && r.status !== 429) break;       // 모델 없음/한도 초과만 다음 모델로, 그 외(키 오류 등)는 중단
    }
    if (!j) throw new Error(lastErr || '모델 응답 없음');
    const t = (j.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('');
    const out = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (!out.summary?.length || !out.concept || !out.quiz?.length) throw new Error('응답 형식 불량');
    USED_TODAY.add(out.concept.term); HISTORY[out.concept.term] = TODAY;
    return out;
  } catch (e) { console.warn('Gemini 실패 → 내장 개념은행 사용:', e.message); return null; }
}

// API 없이: 기사와 가장 잘 맞는 개념을 고르되, 오늘 이미 쓴 개념·최근 며칠간 쓴 개념은 피한다
function pickConcept(a, pool = BANK){
  const text = a.title + ' ' + a.lead;
  const score = c => c.keys.reduce((n, k) => n + (a.title.includes(k) ? 3 : 0) + (text.includes(k) ? (k.length >= 3 ? 2 : 1) : 0), 0);
  const hash = [...a.title].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rank = list => list.map((c, i) => ({ c, s: score(c), t: (hash + i * 7919) % 997 })).sort((x, y) => y.s - x.s || x.t - y.t);
  const open = pool.filter(c => !USED_TODAY.has(c.term));
  const related = rank(open).filter(x => x.s > 0);
  // 1순위: 기사와 관련 있고 최근에 안 쓴 개념 → 2순위: 관련 있지만 최근에 쓴 것 중 가장 오래전에 쓴 개념 → 3순위: 안 쓴 개념 중 아무거나
  const relFresh = related.filter(x => !HISTORY[x.c.term]);
  const relOld = related.filter(x => HISTORY[x.c.term]).sort((x, y) => HISTORY[x.c.term].localeCompare(HISTORY[y.c.term]) || y.s - x.s);
  const anyFresh = rank(open.filter(c => !HISTORY[c.term]));
  const best = (relFresh[0] || relOld[0] || anyFresh[0] || rank(open.length ? open : pool)[0]).c;
  USED_TODAY.add(best.term); HISTORY[best.term] = TODAY;
  return best;
}
function fromBank(a, pool){
  const c = pickConcept(a, pool);
  const sents = (a.lead.match(/[^.!?。]+[.!?。]?/g) || []).map(x => x.trim()).filter(x => x.length > 8).slice(0, 3);
  const lv = ['기초', '중급', '심화'][(c.level || 2) - 1];
  // 어려운 순서 문제가 있으면 우선, 나머지는 섞어 3문항
  const order = c.quiz.filter(q => q.type === 'order'), rest = c.quiz.filter(q => q.type !== 'order');
  const quiz = [...order, ...rest].slice(0, 3);
  return { question: a.title.replace(/[.?!]$/, '') + ' — 무슨 일일까?',
    summary: [...sents, `📌 오늘의 키워드는 “${c.term}” (${lv})예요.`, c.lens],
    concept: { term: c.term, level: c.level || 2, explain: c.explain, example: c.example, lens: c.lens, note: c.note },
    miniQuiz: c.miniQuiz, quiz, searchQuery: c.term + ' 쉽게 설명' };
}


// ── 네이버 뉴스 경제 섹션 (공식 RSS가 없어 페이지에서 직접 읽음, 실패하면 건너뜀) ──
const meta = (html, p) => unesc((html.match(new RegExp(`<meta[^>]+property=["']${p}["'][^>]+content=["']([^"']*)["']`, 'i')) || [])[1] || '');
async function naverEconomy(){
  try {
    const html = await getText('https://news.naver.com/section/101');
    const links = [...new Set(html.match(/https:\/\/n\.news\.naver\.com\/mnews\/article\/\d+\/\d+/g) || [])].slice(0, 8);
    const out = [];
    for (const link of links){
      try {
        const page = await getText(link);
        const title = meta(page, 'og:title'); if (!title) continue;
        out.push({ source: (meta(page, 'og:article:author') || '네이버뉴스').split('|')[0].trim(), title, link,
          pubDate: new Date(meta(page, 'article:published_time') || Date.now()).toISOString(), desc: meta(page, 'og:description') });
      } catch {}
    }
    return out;
  } catch (e) { console.warn('네이버 실패', e.message); return []; }
}

// ── 유튜브 영상: API 키 없이 검색 결과 페이지에서 영상 ID 추출 (실패하면 빈 목록 → 검색 링크만 표시) ──
const koNum = t => {  // "조회수 1.2만회" / "조회수 3,456회" → 숫자
  const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*(억|만|천)?/); if (!m) return 0;
  return Math.round(parseFloat(m[1]) * ({ 억: 1e8, 만: 1e4, 천: 1e3 }[m[2]] || 1));
};
const durSec = d => String(d || '').split(':').reduce((a, x) => a * 60 + (+x || 0), 0);
let lastYt = 0; const YT_K = process.env.YT_FAST ? 0.01 : 1;   // 시험용 가속 스위치
async function ytFetch(url){
  for (let k = 1; k <= 3; k++){
    const wait = 1300 * YT_K * k - (Date.now() - lastYt); if (wait > 0) await sleep(wait);   // 요청 간격을 둬서 차단 방지
    lastYt = Date.now();
    try {
      const r = await fetch(url, { headers: { ...UA, 'accept-language': 'ko-KR,ko;q=0.9' }, signal: AbortSignal.timeout(15000) });
      if (r.ok) return await r.text();
    } catch {}
    await sleep(2500 * YT_K * k);   // 실패하면 점점 더 기다렸다가 재시도
  }
  throw new Error('fetch failed');
}
async function ytParse(q, sp){
  const html = await ytFetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=ko&gl=KR${sp ? '&sp=' + encodeURIComponent(sp) : ''}`);
  const seenId = new Set(); const found = [];
  const starts = [...html.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"/g)];
  starts.forEach((m, k) => {
    if (seenId.has(m[1])) return; seenId.add(m[1]);
    const seg = html.slice(m.index, starts[k + 1]?.index ?? m.index + 9000);   // 이 영상 블록만 잘라서 읽음
    const title = (seg.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
    const channel = (seg.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
    const pt = (seg.match(/"publishedTimeText":\{"simpleText":"((?:[^"\\]|\\.)*)"/) || [])[1] || '';   // 게시일("3일 전" 형태)
    const dur = (seg.match(/"lengthText":\{.{0,500}?"simpleText":"([\d:]+)"/s) || [])[1] || '';
    const vt = (seg.match(/"viewCountText":\{"simpleText":"((?:[^"\\]|\\.)*)"/) || [])[1] || '';
    if (title) found.push({ id: m[1], title: JSON.parse(`"${title}"`), channel: channel ? JSON.parse(`"${channel}"`) : '',
      views: /시청 중/.test(vt) ? 0 : koNum(JSON.parse(`"${vt}"`)), viewsText: vt ? JSON.parse(`"${vt}"`) : '', published: pt ? JSON.parse(`"${pt}"`) : '', duration: dur });
  });
  return found;
}
// 전날 수집한 영상·쇼츠(제목 기준): 오늘 검색이 막혔을 때 비어 보이지 않게 재사용
let PREV_MEDIA = null;
const prevMedia = title => {
  if (!PREV_MEDIA){ PREV_MEDIA = new Map(); try { const d = JSON.parse(readFileSync('data/news.json', 'utf8'));
    for (const a of [...(d.articles || []), ...(d.stocks || []), ...(d.realty || [])]) if (a.videos?.length || a.shorts?.length) PREV_MEDIA.set(a.title, { videos: a.videos || [], shorts: a.shorts || [] }); } catch {} }
  return PREV_MEDIA.get(title);
};
async function mediaFor(q, title){
  let videos = await youtubeSearch(q), shorts = await youtubeShorts(q);
  const prev = prevMedia(title);
  if (prev){ if (!videos.length) videos = prev.videos; if (!shorts.length) shorts = prev.shorts; }
  return { videos, shorts };
}
// 긴 영상: 관련도 상위 12개 후보 중 쇼츠 길이(60초 이하)를 뺀 뒤 조회수 많은 순 3개
async function youtubeSearch(q){
  try { return (await ytParse(q)).filter(v => !v.duration || durSec(v.duration) > 60).slice(0, 12).sort((x, y) => y.views - x.views).slice(0, 3); }
  catch (e) { console.warn('유튜브 실패', e.message); return []; }
}
// 쇼츠: '4분 미만' 필터로 검색해 60초 이하 영상을 조회수 순 3개(없으면 3분 이하 중 쇼츠 표시가 있는 것)
async function youtubeShorts(q){
  try {
    const all = await ytParse(`${q} 쇼츠`, 'EgIYAQ==');
    let pick = all.filter(v => v.duration && durSec(v.duration) <= 60);
    if (pick.length < 2) pick = pick.concat(all.filter(v => v.duration && durSec(v.duration) > 60 && durSec(v.duration) <= 180 && /쇼츠|shorts/i.test(v.title) && !pick.includes(v)));
    pick = pick.slice(0, 12).sort((x, y) => y.views - x.views).slice(0, 3);
    if (pick.length < 3){   // 부족하면 '#shorts' 검색 결과 화면의 쇼츠 칸(/shorts/ 주소)에서 보충
      const have = new Set(pick.map(v => v.id));
      for (const v of (await ytShortsShelf(q)).filter(v => !have.has(v.id)).sort((x, y) => y.views - x.views)){ pick.push(v); if (pick.length >= 3) break; }
    }
    return pick;
  } catch (e) { console.warn('쇼츠 실패', e.message); return []; }
}
// 검색 결과 안의 쇼츠 칸은 videoRenderer가 아니라 /shorts/영상ID 주소로 들어 있다 — 제목·조회수는 그 근처 글자에서 읽는다
async function ytShortsShelf(q){
  try {
    const html = await ytFetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q + ' #shorts')}&hl=ko&gl=KR`);
    const out = []; const seen = new Set();
    // 같은 칸 안의 글자만 쓰기 위해, 이 영상 주소와 가장 가까운 제목·조회수 문구를 고른다(이웃 영상 것과 섞이지 않게)
    const near = (re, at) => { let best = null, bd = 1e9; for (const m of html.matchAll(re)){ const d = Math.abs(m.index - at); if (d < bd && d < 1200){ bd = d; best = m; } } return best; };
    const T1 = /"primaryText":\{"content":"((?:[^"\\]|\\.)*)"/g, T2 = /"accessibilityText":"((?:[^"\\]|\\.)*?)(?:,\s*조회수|\s-\s)/g;
    const V1 = /"secondaryText":\{"content":"((?:[^"\\]|\\.)*)"/g;
    for (const m of html.matchAll(/\/shorts\/([\w-]{11})/g)){
      if (seen.has(m[1])) continue; seen.add(m[1]);
      const tm = near(T1, m.index) || near(T2, m.index), vm = near(V1, m.index);
      const title = tm?.[1]; let vt = vm?.[1] ? JSON.parse(`"${vm[1]}"`) : '';
      const [viewsText, ...rest] = vt.split(' · ');
      out.push({ id: m[1], title: title ? JSON.parse(`"${title}"`) : `${q} 쇼츠`, channel: '', views: viewsText ? koNum(viewsText) : 0, viewsText: viewsText || '', published: rest.join(' · '), duration: '쇼츠' });
    }
    console.log(`  쇼츠 칸 보충: "${q.slice(0, 16)}" → ${out.length}개`);
    return out.slice(0, 8);
  } catch { return []; }
}

// ── 네이버 '많이 본 뉴스'(조회수 순) 경제 랭킹 — 구조가 달라 실패하면 건너뛰고 최신순으로 대체 ──
const RANK_URLS = [
  'https://news.naver.com/main/ranking/popularDay.naver?sectionId=101',
  'https://news.naver.com/main/ranking/popularDay.naver?mid=etc&sid1=111',
  'https://news.naver.com/section/101',
];
async function naverRanking(){
  for (const url of RANK_URLS){
    try {
      const html = await getText(url);
      const links = []; const seenL = new Set();
      for (const m of html.matchAll(/(?:https:\/\/n\.news\.naver\.com)?\/(?:mnews\/)?article\/(\d{3})\/(\d{6,})/g)){
        const link = `https://n.news.naver.com/article/${m[1]}/${m[2]}`;
        if (!seenL.has(link)){ seenL.add(link); links.push(link); }
      }
      if (links.length < 3) continue;
      const out = [];
      for (const link of links.slice(0, COUNT + 12)){
        try {
          const page = await getText(link);
          const title = meta(page, 'og:title'); if (!title) continue;
          out.push({ source: (meta(page, 'og:article:author') || '네이버뉴스').split('|')[0].trim(), title, link, rank: out.length + 1,
            pubDate: new Date(meta(page, 'article:published_time') || Date.now()).toISOString(), desc: meta(page, 'og:description') });
        } catch {}
      }
      if (out.length >= 3){ console.log('네이버 랭킹 사용:', url, `(후보 ${out.length}건, 경제 기사만 선별)`); return out; }
    } catch (e) { console.warn('네이버 랭킹 실패', url, e.message); }
  }
  return [];
}

const ranked = await naverRanking();
const feeds = [...(await Promise.all(FEEDS.map(readFeed))).flat(), ...(await naverEconomy())];
ranked.filter(isEcon).sort((x, y) => x.rank - y.rank).forEach((a, i) => { a.rank = i + 1; }); // 경제 기사끼리 조회수 순위를 1위부터 다시 매김
const seen = new Set(); const picks = [];
const PREF = /매일경제|한국경제|서울경제|머니투데이|이데일리|파이낸셜뉴스|아시아경제|헤럴드경제|아주경제|조선비즈/; // 대표 경제지는 먼저, 부족하면 다른 언론사 경제 기사로 채움
const isPref = x => (PREF.test(x.source) ? 0 : 1);
const isG = x => (x.link.includes('news.google.com') ? 1 : 0);
for (const a of [...ranked, ...feeds].filter(isEcon).sort((x, y) => isPref(x) - isPref(y) || (x.rank ? x.rank : 999) - (y.rank ? y.rank : 999) || isG(x) - isG(y) || (ECON.test(y.title) ? 1 : 0) - (ECON.test(x.title) ? 1 : 0) || +new Date(y.pubDate) - +new Date(x.pubDate))){
  const k = a.title.slice(0, 18); if (seen.has(k)) continue; seen.add(k); picks.push(a); if (picks.length >= COUNT) break;
}
if (!picks.length){ console.error('수집된 기사가 없어 기존 데이터를 유지합니다.'); process.exit(0); }

const articles = [];
for (const [i, a] of picks.entries()){
  const lead = await leadOf(a);
  if (process.env.GEMINI_API_KEY && i) await sleep(7000);
  const ai = (await gemini({ title: a.title, lead })) || fromBank({ title: a.title, lead });
  const base = { id: `${new Date().toISOString().slice(0, 10)}-${i + 1}`, title: a.title, source: a.source, link: a.link, pubDate: a.pubDate, lead, rank: a.rank || null,
    question: ai?.question || '', summary: ai?.summary?.length ? ai.summary : [lead || a.title],
    concept: ai?.concept || null, miniQuiz: ai?.miniQuiz || null, quiz: ai?.quiz || [], searchQuery: ai?.searchQuery || a.title };
  Object.assign(base, await mediaFor(base.searchQuery, base.title));
  base.searchQueries = [base.searchQuery, a.title + ' 해설'];
  articles.push(base);
  console.log('✔', base.title);
}

// ── 증시·부동산 탭: 섹션 기사를 모아 종류별로 분류하고, 주의 기사를 뺀 기사에 요약·개념·퀴즈·영상을 붙인다 ──
const NOT_SECTION = /연예|배우|가수|아이돌|드라마|예능|맛집|야구|축구|골프|농구|배구|운세|사건사고|화재|교통사고|부고|인사|부음/;
const SECTIONS = {
  stocks: {
    name: '증시', icon: '📈', idp: 's', lessons: Number(process.env.STOCK_LESSONS || 20), naver: '258',
    feeds: [{ source: '한국경제', url: 'https://www.hankyung.com/feed/finance' }, { source: '매일경제', url: 'https://www.mk.co.kr/rss/50200011/' }],
    kw: /증시|코스피|코스닥|주가|주식|종목|상장|공모|IPO|배당|시총|시가총액|외국인|기관|개인|순매수|순매도|공매도|ETF|증권|실적|영업이익|목표주가|리포트|나스닥|다우|S&P|뉴욕증시|환율|금리|반도체|2차전지|바이오|테마/,
    core: /증시|주가|코스피|코스닥|종목|상장|공모|실적/,
    kind: t =>
      /급등|상한가|테마주|추천|대박|폭등|줍줍|수혜주|올라탈|지금\s*사|\d+배\s*(?:뛴|올)/.test(t) && !/증시|코스피|코스닥|지수/.test(t.slice(0, 12)) ? ['warn', '⚠️ 주의 기사']
      : /마감|장중|개장|출발|시황|코스피|코스닥|마켓|뉴욕증시|나스닥|다우|S&P/.test(t) ? ['market', '📊 시황']
      : /실적|영업이익|영업익|매출|분기|공시|잠정|흑자|적자|배당|자사주|유상증자|무상증자|상장|IPO|공모/.test(t) ? ['earn', '🏢 실적·공시']
      : /목표주가|목표가|리포트|투자의견|커버리지|애널리스트/.test(t) ? ['report', '📑 리포트(참고)']
      : ['etc', '📰 업종·이슈'],
    rank: { market: 0, earn: 1, etc: 2, report: 3 },
    pool: /자사주|PER|PBR|배당|공매도|ETF|코스피|시가총액|영업이익률|기업공개|IPO|반도체|AI 투자|가상자산|신용등급/,
    hint: '증시 기사입니다. 주식 초보자가 기사를 읽는 힘(시황·실적·공시·지표 해석)을 기르는 데 초점을 두고, 특정 종목의 매수·매도·목표가를 권유하는 표현은 절대 쓰지 마세요. 개념은 PER·PBR·배당·공매도·ETF·시가총액·영업이익·수급 등 증시 용어 중에서 고르세요.',
  },
  realty: {
    name: '부동산', icon: '🏢', idp: 'r', metro: true, lessons: Number(process.env.REALTY_LESSONS || 14), naver: '260',
    feeds: [{ source: '한국경제', url: 'https://www.hankyung.com/feed/realestate' }, { source: '매일경제', url: 'https://www.mk.co.kr/rss/50300009/' }],
    kw: /부동산|아파트|집값|분양|청약|전세|월세|매매|재건축|재개발|주택|주담대|공급|입주|미분양|임대|토지|상가|오피스텔|종부세|양도세|취득세|보유세|공시가|정비사업|LTV|DSR|실거래|호가|신고가|갭투자|국토부|국토교통부|임차|보증금|리츠|건설사|시행사|PF|대출/,
    core: /부동산|아파트|집값|분양|청약|전세|월세|재건축|재개발|주택|주담대|입주|미분양|공시가|국토/,
    kind: t =>
      /폭등|폭락|영끌|패닉|난리|역대급|줍줍|지금\s*(?:안\s*)?사|대박|로또|벼락|\d+억\s*(?:뛴|올|껑충)|불패|막차/.test(t) ? ['warn', '⚠️ 주의 기사']
      : /정부|국토부|국토교통부|대책|규제|세제|세금|종부세|양도세|취득세|보유세|공시가격|DSR|LTV|스트레스|금융위|법안|개정|시행|완화|강화|대출/.test(t) ? ['policy', '🏛️ 정책·세금']
      : /분양|청약|입주|경쟁률|당첨|모집|미분양|공급|착공|인허가|재건축|재개발|정비|리모델링|이주|조합|분담금/.test(t) ? ['sale', '🏗️ 청약·공급·정비']
      : /집값|매매|전세|월세|실거래|거래량|상승|하락|시세|호가|신고가|가격|주간|아파트값|전셋값/.test(t) ? ['market', '📈 시장·시세']
      : ['etc', '📰 이슈'],
    rank: { policy: 0, sale: 1, market: 2, etc: 3 },
    pool: /청약|전세|주담대|재건축|취득세|미분양|실거래|갭투자|DSR|공시가격|기준금리/,
    hint: '부동산 기사입니다. 부동산 초보자가 정책·세금·시세·청약·대출 기사를 읽는 힘을 기르는 데 초점을 두되, 예시와 설명은 수도권(서울·경기·인천) 상황을 중심으로 하고, 특정 지역·단지의 매수·매도·투자를 권유하는 표현은 절대 쓰지 마세요. 개념은 청약, 전세·전세가율, 주담대 금리, 재건축·재개발, 취득세·양도세, 미분양·공급, 실거래가·호가, 갭투자, DSR·LTV 등 부동산 용어 중에서 고르세요.',
  },
};
async function naverSection(cfg){
  const out = [];
  for (const url of [`https://news.naver.com/breakingnews/section/101/${cfg.naver}`, 'https://news.naver.com/section/101']){
    try {
      const html = await getText(url);
      const links = [...new Set([...html.matchAll(/https:\/\/n\.news\.naver\.com\/(?:mnews\/)?article\/(\d{3})\/(\d{6,})/g)].map(m => `https://n.news.naver.com/article/${m[1]}/${m[2]}`))].slice(0, 18);
      for (const link of links){
        try {
          const page = await getText(link); const title = meta(page, 'og:title'); if (!title) continue;
          out.push({ source: (meta(page, 'og:article:author') || '네이버뉴스').split('|')[0].trim(), title, link,
            pubDate: new Date(meta(page, 'article:published_time') || Date.now()).toISOString(), desc: meta(page, 'og:description') });
        } catch {}
      }
      if (out.length >= 5) break;
    } catch (e) { console.warn(`${cfg.name} 네이버 실패`, url, e.message); }
  }
  return out;
}
// 부동산은 수도권(서울·경기·인천) 위주: 수도권 기사 → 전국·정책 기사 → 기타 순으로 보여주고, 지방만 다루는 기사는 뺀다
const METRO_RE = /서울|수도권|경기도|인천|강남|서초|송파|강동|마포|용산|성동|광진|동작|영등포|양천|노원|도봉|성북|은평|종로|관악|구로|금천|동대문|중랑|강북|서대문|과천|성남|분당|판교|하남|광명|안양|수원|용인|화성|고양|일산|파주|김포|구리|남양주|의왕|군포|부천|시흥|안산|평택|오산|동탄|위례|광교|검단|송도|3기\s*신도시|GTX|한강벨트|노도강|금관구|마용성|강남3구|올림픽파크포레온|청라|영종|운정|다산|별내|마곡|상암|가락|문정|장지|한남|원베일리|잠실|반포|압구정|여의도|목동|상계|둔촌|은마|개포|대치/;
const REGION_RE = /부산|대구|광주|대전|울산|세종|제주|충북|충남|충청|전북|전남|전라|경북|경남|경상|강원|창원|청주|천안|포항|전주|여수|순천|구미|춘천|원주|지방|비\s*수도권|지역\s*미분양/;
const NATIONAL_RE = /전국|정부|국토부|국토교통부|금융위|한국은행|기준금리|대출|DSR|LTV|스트레스|세제|종부세|양도세|취득세|보유세|공시가|청약제도|주택\s*공급|공급\s*대책|규제|부동산원|KB|주담대|전세사기|임대차/;
const metroRank = a => {
  const t = a.title, all = t + ' ' + (a.desc || '');
  const metro = METRO_RE.test(t) || (METRO_RE.test(all) && !REGION_RE.test(t)), region = REGION_RE.test(t) && !/수도권으로|서울\s*·|서울과|서울보다/.test(t);
  if (metro && !(region && !/서울|수도권|경기도|인천/.test(t))) return 0;   // 수도권 기사
  if (region) return 9;                                                    // 지방만 다루는 기사 → 제외
  if (NATIONAL_RE.test(t)) return 1;                                       // 전국·정책 기사
  return 2;
};
async function collectSection(cfg){
  const all = [...(await Promise.all(cfg.feeds.map(readFeed))).flat(), ...(await naverSection(cfg))];
  const okTxt = a => !NOT_SECTION.test(a.title) && (cfg.kw.test(a.title) || (cfg.kw.test(a.desc || '') && cfg.core.test(a.title + (a.desc || ''))));
  const seenS = new Set(); const pool = [];
  const mr = a => cfg.metro ? metroRank(a) : 0;
  for (const a of all.filter(okTxt).filter(a => mr(a) < 9).sort((x, y) => mr(x) - mr(y) || isPref(x) - isPref(y) || +new Date(y.pubDate) - +new Date(x.pubDate))){
    const k = a.title.replace(/\s/g, '').slice(0, 16); if (seenS.has(k) || a.link.includes('news.google.com')) continue; seenS.add(k); pool.push(a);
    if (pool.length >= 14) break;
  }
  const items = [];
  for (const [i, a] of pool.entries()){
    const lead = await leadOf(a); const [k, label] = cfg.kind(a.title);
    items.push({ id: `${cfg.idp}${TODAY}-${i + 1}`, title: a.title, source: a.source, link: a.link, pubDate: a.pubDate, lead, kind: k, kindLabel: label, ...(cfg.metro && mr(a) === 0 ? { metro: true } : {}) });
  }
  return items;
}
async function sectionLessons(cfg, list){
  const poolC = BANK.filter(c => cfg.pool.test(c.term));
  const targets = list.filter(x => x.kind !== 'warn' && !x.summary).sort((x, y) => (cfg.rank[x.kind] ?? 9) - (cfg.rank[y.kind] ?? 9)).slice(0, cfg.lessons);
  for (const x of targets){
    if (process.env.GEMINI_API_KEY) await sleep(7000);
    const art = { title: x.title, lead: x.lead || x.title, hint: cfg.hint };
    const ai = (await gemini(art)) || fromBank(art, poolC.length >= 3 ? poolC : BANK);
    Object.assign(x, { question: ai.question || '', summary: ai.summary?.length ? ai.summary : [x.lead || x.title], concept: ai.concept || null,
      miniQuiz: ai.miniQuiz || null, quiz: ai.quiz || [], searchQuery: ai.searchQuery || x.title });
    Object.assign(x, await mediaFor(x.searchQuery, x.title)); x.searchQueries = [x.searchQuery, x.title + ' 해설'];
    console.log(cfg.icon, x.title);
  }
}
const sections = {};
for (const [key, cfg] of Object.entries(SECTIONS)){
  let list = [];
  try { list = await collectSection(cfg); } catch (e) { console.warn(`${cfg.name} 수집 실패`, e.message); }
  if (!list.length){ try { list = JSON.parse(readFileSync('data/news.json', 'utf8'))[key] || []; console.warn(`${cfg.name} 기사를 못 가져와 이전 목록을 유지합니다.`); } catch {} }
  try { await sectionLessons(cfg, list); } catch (e) { console.warn(`${cfg.name} 학습 생성 실패`, e.message); }
  console.log(`${cfg.name} 기사: ${list.length}건`);
  sections[key] = list;
}

writeFileSync('data/news.json', JSON.stringify({ updated: new Date().toISOString(), sortedBy: ranked.length ? 'views' : 'latest', history: HISTORY, ...sections, articles }, null, 1));
console.log(`저장 완료: ${articles.length}건`);
