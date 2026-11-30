#!/usr/bin/env node
// persona-sim harness v1.2 — агент покупателя (механизм постановки 30.11.2026) против клиента-типажа.
// Агент видит ТОЛЬКО: ответы знакомства (onboarding), просьбы и реакции. Истина типажа (truth) читается только для оценки.
const fs=require('fs'),path=require('path');
// ======= Модель регулярного покупателя гипермаркета и агент (механизм постановки v1.0, обобщённый на категории) =======
const CATN=['Молоко','Кефир','Творог','Сметана','Йогурт','Сыр','Масло сливочное','Яйца','Хлеб белый','Хлеб чёрный','Батон','Курица','Говядина','Фарш','Колбаса варёная','Колбаса копчёная','Сосиски','Рыба охл.','Рыба мор.','Картофель','Огурцы','Помидоры','Лук','Морковь','Капуста','Зелень','Бананы','Яблоки','Апельсины','Мандарины','Гречка','Рис','Макароны','Мука','Сахар','Соль','Масло растит.','Майонез','Кетчуп','Чай','Кофе','Сок','Вода','Печенье','Шоколад','Конфеты','Мороженое','Пельмени','Овощи мор.','Консервы','Детское пюре','Корм кошкам','Туалетная бумага','Бумажные полотенца','Средство для посуды','Порошок','Шампунь','Зубная паста','Губки','Пакеты для мусора'];
const TIERS=['эконом','средний','премиум'];
function rng(seed){let a=seed>>>0;return ()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
const shuffle=(r,a)=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
const NSKU=12;
const SKU_TIER=[0,0,0,0,1,1,1,1,1,2,2,2]; // у каждой категории 12 товаров: 4 эконом, 5 средний, 3 премиум
// Параметры по умолчанию (меняются в модели)
const DEF={nCust:30,nOrd:52,active:35,mix:{strict:.45,fav:.35,vari:.20},explore:.12,stockout:.05,
 cls:{w:12,b:10,m:8,r:5},questions:'q2t5',receipts:0,decay:.95,skip:.35,thrIn:.7,tierW:.6,popW:.05};
// ---------- Покупатель ----------
function makeCustomer(r,P){
 const cats=shuffle(r,[...Array(CATN.length).keys()]).slice(0,P.active);
 const tierPref=shuffle(r,[[.6,.3,.1],[.2,.6,.2],[.1,.3,.6],[.3,.5,.2]])[0];
 const C={tierPref,cats:{}};
 let i=0;
 const classes=[...Array(P.cls.w).fill('w'),...Array(P.cls.b).fill('b'),...Array(P.cls.m).fill('m'),...Array(P.cls.r).fill('r')];
 cats.forEach(c=>{
  const cl=classes[i++]||'r';const T={w:1,b:2,m:4,r:10}[cl];
  const x=r();const loy=x<P.mix.strict?'strict':x<P.mix.strict+P.mix.fav?'fav':'vari';
  // любимые товары — с уклоном в предпочитаемый ценовой уровень
  const order=[...Array(NSKU).keys()].map(s=>[s,Math.log(r()+1e-9)/(tierPref[SKU_TIER[s]]+.05)]).sort((a,b)=>b[1]-a[1]).map(a=>a[0]);
  const base=loy==='strict'?[.92]:loy==='fav'?[.55,.30,.15]:[.30,.25,.20,.15,.10];
  const p=Array(NSKU).fill(0);let rest=1-base.reduce((a,b)=>a+b,0);
  base.forEach((v,k)=>p[order[k]]=v);
  if(rest>1e-9){const others=order.slice(base.length);others.forEach(s=>p[s]=rest/others.length);}
  C.cats[c]={cl,T,loy,p,last:-Math.floor(r()*T)-1,next:0};
  C.cats[c].next=C.cats[c].last+T;
 });
 return C;
}
function needs(C,t,r){ // какие привычные категории нужны в заказе t
 const out=[];
 for(const [c,x] of Object.entries(C.cats)){
  if(x.cl==='w'){if(r()<.9)out.push(+c);continue;}
  if(t>=x.next){out.push(+c);}
 }
 return out;
}
function bought(C,c,t,r){const x=C.cats[c];x.last=t;const j=x.T>=4?Math.round((r()-.5)*x.T*.5):(x.T===2&&r()<.25?(r()<.5?-1:1):0);x.next=t+Math.max(1,x.T+j);}
function pickSku(r,p,avail){let tot=0;const w=p.map((v,s)=>avail[s]?v:0);w.forEach(v=>tot+=v);if(tot<=0)return avail.findIndex(a=>a);let x=r()*tot;for(let s=0;s<w.length;s++){if((x-=w[s])<=0)return s;}return w.length-1;}
const acceptable=(p,s)=>p[s]>=.2;
// ---------- Агент ----------
function makeAgent(){return {cat:{},tier:[0,0,0],tierQ:null,weekly:{},t:0};}
function aCat(A,c){if(!A.cat[c])A.cat[c]={sc:Array(NSKU).fill(0),last:null,gaps:[],n:0,first:null};return A.cat[c];}
function learnBuy(A,c,s,t,w){const x=aCat(A,c);x.sc[s]+=w;A.tier[SKU_TIER[s]]+=w;if(x.last!==null&&t>x.last)x.gaps.push(t-x.last);if(x.first===null)x.first=t;if(x.last===null||t>x.last){x.last=t;x.n++;}}
function pNeed(A,c,t){
 const x=A.cat[c];const flagged=A.weekly[c];
 if(!x||x.n===0)return flagged?.85:0;
 if(x.gaps.length===0)return flagged?.85:.3;
 // устойчивая частота: доля заказов с категорией с первой покупки; ровность интервалов
 const span=Math.max(1,t-x.first);const rate=x.n/span;
 const gs=x.gaps.slice(-5);const g=gs.reduce((a,b)=>a+b,0)/gs.length;
 const sd=Math.sqrt(gs.reduce((a,b)=>a+(b-g)*(b-g),0)/gs.length);const cv=g?sd/g:0;
 if(g<=1.3&&rate>=.6)return .88;
 if(rate<.15&&!flagged)return .2;              // разовые пробы и редкое — не предлагать, а напоминать
 const since=t-x.last;
 let p=since>=g-.25?.85:since>=.75*g?.55:.1;
 if(x.gaps.length<2||cv>.6)p=Math.min(p,.45); // мало истории или неровно — гипотеза, не предложение
 return p;
}
function tierScore(A,P){const tot=A.tier[0]+A.tier[1]+A.tier[2];const q=A.tierQ||[1/3,1/3,1/3];const n=tot;const w=n/(n+3);return [0,1,2].map(k=>(1-w)*q[k]+w*(tot?A.tier[k]/tot:1/3));}
function proposeSku(A,c,avail,P){
 const x=aCat(A,c);const ts=tierScore(A,P);let best=-1,bv=-1e9;
 for(let s=0;s<NSKU;s++){if(!avail[s])continue;const v=x.sc[s]+P.tierW*ts[SKU_TIER[s]]+P.popW*(NSKU-s)/NSKU;if(v>bv){bv=v;best=s;}}
 return best;
}
function endOrder(A,P){for(const x of Object.values(A.cat))for(let s=0;s<NSKU;s++)x.sc[s]*=P.decay;for(let k=0;k<3;k++)A.tier[k]*=P.decay;}
// ---------- Знакомство: вопросы и импорт чеков ----------
function onboarding(A,C,r,P){
 let taps=0;
 if(P.questions!=='none'){
  // Q1: «Что берёте почти каждый раз?» — список из 25 частых категорий; клиент отмечает свои еженедельные (вспоминает 85%)
  Object.entries(C.cats).forEach(([c,x])=>{if(x.cl==='w'&&+c<25&&r()<.85)A.weekly[c]=1;});
  // Q2: «Цена или качество?»
  A.tierQ=C.tierPref.map(v=>v);taps+=2;
 }
 if(P.questions==='q2t5'){
  // 5 касаний «что из этого берёте обычно» — по 5 еженедельным категориям: клиент выбирает любимый товар
  Object.entries(C.cats).filter(([c,x])=>x.cl==='w').slice(0,5).forEach(([c,x])=>{const s=x.p.indexOf(Math.max(...x.p));learnBuy(A,+c,s,-1,1.0);A.weekly[c]=1;taps++;});
 }
 return taps;
}
function importReceipts(A,C,r,P,k){ // k прошлых чеков из «агента-закупщика»: прошлое клиента до t=0
 for(let t=-k;t<0;t++){const need=needs(C,t,r);need.forEach(c=>{const avail=Array(NSKU).fill(1).map(()=>r()>P.stockout?1:0);const s=pickSku(r,C.cats[c].p,avail);learnBuy(A,c,s,t,.8);bought(C,c,t,r);});endOrder(A,P);}
}
// ---------- Один клиент, N заказов ----------
function runCustomer(seed,P){
 const r=rng(seed);const C=makeCustomer(r,P);const A=makeAgent();
 if(P.receipts>0)importReceipts(A,C,r,P,P.receipts);
 const taps=onboarding(A,C,r,P);
 const M=[];
 for(let t=0;t<P.nOrd;t++){
  const N=needs(C,t,r);const Nset=new Set(N);
  const avail={};const allCats=new Set([...N,...Object.keys(A.cat).map(Number),...Object.keys(A.weekly).map(Number)]);
  allCats.forEach(c=>avail[c]=Array(NSKU).fill(1).map(()=>r()>P.stockout?1:0));
  const Pp=[...allCats].filter(c=>pNeed(A,c,t)>=P.thrIn);const Pset=new Set(Pp);
  const Rset=new Set([...allCats].filter(c=>{const p=pNeed(A,c,t);return p>=.25&&p<P.thrIn;}));const tr=(P.trace&&t<P.trace)?[]:null;
  let inter=0,acc=0,exact=0,repl=0,remind=0,cls={w:[0,0],b:[0,0],m:[0,0],r:[0,0]};
  N.forEach(c=>{
   const x=C.cats[c];const cs=pickSku(r,x.p,avail[c]);
   if(Pset.has(c)){
    inter++;const ps=proposeSku(A,c,avail[c],P);const ok=ps>=0&&acceptable(x.p,ps);
    cls[x.cl][1]++;if(ok){acc++;cls[x.cl][0]++;}if(ps===cs)exact++;
    if(ok)learnBuy(A,c,ps,t,1);else{repl++;learnBuy(A,c,cs,t,1);if(ps>=0)aCat(A,c).sc[ps]-=P.skip;}
    if(tr)tr.push([c,ok?'принято':'заменено',ps,ok?ps:cs]);
   } else {learnBuy(A,c,cs,t,1);if(Rset.has(c))remind++;if(tr)tr.push([c,Rset.has(c)?'«не забыли?» — отметил':'добавил сам',null,cs]);}
   bought(C,c,t,r);
  });
  const extra=Pp.filter(c=>!Nset.has(c)).length;if(tr)Pp.filter(c=>!Nset.has(c)).forEach(c=>tr.push([c,'убрал — не нужно',null,null]));
  // новинки: клиент добавляет то, чего агент знать не мог
  const nExp=Math.round(P.explore*N.length+ (r()-.5));
  for(let k=0;k<nExp;k++){const c=Math.floor(r()*CATN.length);const s=Math.floor(r()*NSKU);learnBuy(A,c,s,t,.6);}
  const missing=N.length-inter-remind;
  M.push({n:N.length,inter,acc,exact,repl,missing,extra,exp:nExp,cls,
   prefHit:inter?acc/inter:null,recall:N.length?inter/N.length:1,prec:Pp.length?inter/Pp.length:1,
   basketOk:(acc)/(N.length+nExp),edits:repl+missing+extra+nExp,remind,trace:tr,nExpT:nExp});
  endOrder(A,P);
 }
 // потолок «точно тот же товар»: ожидаемая доля самого частого выбора клиента
 const ceilExact=Object.values(C.cats).reduce((s,x)=>s+Math.max(...x.p),0)/Object.keys(C.cats).length;
 return {M,taps,ceilExact};
}
function runAll(P){
 const R=[];for(let i=0;i<P.nCust;i++)R.push(runCustomer(5000+i*17,P));
 const avg=(f)=>[...Array(P.nOrd).keys()].map(t=>{let s=0,n=0;R.forEach(x=>{const v=f(x.M[t]);if(v!==null&&!isNaN(v)){s+=v;n++;}});return n?s/n:null;});
 const clsHit=k=>[...Array(P.nOrd).keys()].map(t=>{let a=0,n=0;R.forEach(x=>{a+=x.M[t].cls[k][0];n+=x.M[t].cls[k][1];});return n?a/n:null;});
 // доля клиентов, у которых в заказе t попадание в предпочтение ≥ 95%
 const share95=[...Array(P.nOrd).keys()].map(t=>R.filter(x=>x.M[t].prefHit!==null&&x.M[t].prefHit>=.95).length/R.length);
 return {R,remind:avg(m=>m.remind),prefHit:avg(m=>m.prefHit),exact:avg(m=>m.inter?m.exact/m.inter:null),recall:avg(m=>m.recall),prec:avg(m=>m.prec),basketOk:avg(m=>m.basketOk),edits:avg(m=>m.edits),size:avg(m=>m.n+m.exp),
  w:clsHit('w'),b:clsHit('b'),m:clsHit('m'),r:clsHit('r'),share95,taps:R[0].taps,ceilExact:R.reduce((s,x)=>s+x.ceilExact,0)/R.length};
}


const ROOT=__dirname, PD=path.join(ROOT,'personas'), SD=path.join(ROOT,'state-v1.2'), LD=path.join(ROOT,'logs-v1.2');
const HORIZON=24; // фиксированный горизонт: без ранней остановки (проверка смены привычек)
[SD,LD].forEach(d=>fs.existsSync(d)||fs.mkdirSync(d,{recursive:true}));
const P0={...DEF,thrIn:.7};
// Я1: ожидаемый интервал — от типа категории (заказов), уточняется покупками клиента
const PRIOR_GAP=(()=>{const m={};const w=['Молоко','Кефир','Йогурт','Яйца','Хлеб белый','Хлеб чёрный','Батон','Курица','Огурцы','Помидоры','Зелень','Бананы','Яблоки','Творог','Сосиски','Корм кошкам','Детское пюре','Вода'];
 const b=['Сметана','Сыр','Масло сливочное','Говядина','Фарш','Колбаса варёная','Колбаса копчёная','Рыба охл.','Картофель','Лук','Морковь','Капуста','Апельсины','Мандарины','Печенье','Шоколад','Конфеты','Пельмени','Сок','Мороженое','Овощи мор.','Рыба мор.'];
 CATN.forEach(n=>m[n]=w.includes(n)?1:b.includes(n)?2:4);return m;})();
function gapEst(x,c){const pr=PRIOR_GAP[CATN[c]]||4;const gs=x.gaps.slice(-5);
 if(gs.length>=3){const q=[...gs].sort((a,b)=>a-b);return q[Math.floor(q.length/2)];} // есть история — медиана последних интервалов
 const k0=1.5;return (k0*pr+gs.reduce((a,b)=>a+b,0))/(k0+gs.length);}            // новая категория — опора на тип категории
function pNeed12(A,c,t){
 const x=A.cat[c];let p;
 if(A.ban&&A.ban[c])return 0;
 if(!x||x.n===0)return A.weekly[c]?.85:0;
 const g=gapEst(x,c);const since=t-x.last;
 if(x.gaps.length===0){p=A.weekly[c]?.85:(x.self>=2?.8:.35);}
 else{const r=since/g;p=r>=.95?.88:r>=.7?.6:r>=.45?.3:.08;
  const rate=x.n/Math.max(1,t-x.first);if(rate<.12&&!A.weekly[c]&&x.gaps.length<2)p=Math.min(p,.3);}
 if(x.self>=2&&x.gaps.length<3&&p<.75&&since>=g*.7)p=.78; // новая категория, добавленная клиентом дважды → в корзину (пока своей истории нет)
 if(x.deferTo&&t<x.deferTo)p=Math.min(p,.3);     // «не на этой неделе» — сдвиг, в напоминалку
 if(x.rem)p*=Math.pow(.6,x.rem);                  // удаления подряд снижают «нужно сейчас»: корзина → напоминалка, но не исчезает
 return p;
}
const CI=Object.fromEntries(CATN.map((n,i)=>[n.toLowerCase(),i]));
const OCCSET={шашлык:['Говядина','Курица','Помидоры','Огурцы','Лук','Зелень','Кетчуп','Сок'],гости:['Колбаса копчёная','Сыр','Рыба охл.','Помидоры','Огурцы','Сок','Конфеты','Апельсины'],пироги:['Мука','Яйца','Масло сливочное','Сахар','Молоко','Яблоки']};
const SKUNAME=(c,s)=>CATN[c]+' · '+TIERS[SKU_TIER[s]]+' №'+(s+1);
const die=m=>{console.error('ОШИБКА: '+m);process.exit(1);};
const catIdx=name=>{const k=String(name).toLowerCase().trim();if(k in CI)return CI[k];const hit=CATN.findIndex(n=>n.toLowerCase().startsWith(k.slice(0,5)));if(hit<0)die('нет категории «'+name+'». Список: node harness.js cats');return hit;};
const load=id=>{const f=path.join(SD,id+'.json');if(!fs.existsSync(f))die('нет состояния '+id+' — сначала: node harness.js new '+id);return JSON.parse(fs.readFileSync(f,'utf8'));};
const save=(id,s)=>fs.writeFileSync(path.join(SD,id+'.json'),JSON.stringify(s));
const persona=id=>{const f=path.join(PD,id+'.json');if(!fs.existsSync(f))die('нет карточки '+f);return JSON.parse(fs.readFileSync(f,'utf8'));};
function truthAt(T,t){if(T.drift&&T.drift.from&&t+1>=T.drift.from){return {...T,categories:{...T.categories,...(T.drift.categories||{})}};}return T;}
function truthP(T,c){const x=T.categories&&T.categories[CATN[c]];if(!x)return null;const p=Array(NSKU).fill(0);let s=0;Object.entries(x.fav||{}).forEach(([k,v])=>{p[+k-1]=v;s+=v;});if(s<1){const rest=(1-s)/NSKU;for(let i=0;i<NSKU;i++)p[i]+=rest;}return p;}
// ---------- разбор просьбы (правила словаря; языковой модели нет — Р-1415) ----------
// ---------- разбор просьб v1.2 ----------
const norm=t=>t.toLowerCase().replace(/ё/g,'е');
const SHORT={'Чай':['чай','чая','чаю','чаем','чайку','чаек'],'Сок':['сок','сока','соку','соки','соков','сочок'],'Лук':['лук','лука','луку','лучок'],'Рис':['рис','риса','рису'],'Сыр':['сыр','сыра','сыру','сыры','сыров','сырок','сырку'],'Соль':['соль','соли'],'Лук ':[]};
const SYN={'Хлеб белый':['белый хлеб','хлеб белый','булк','белого'],'Хлеб чёрный':['черный хлеб','хлеб черный','черного хлеба','бородин','ржан'],'Батон':['батон'],
 'Масло сливочное':['сливочн'],'Масло растит.':['подсолн','растительн'],'Рыба охл.':['охлажденн','свеж рыб'],'Рыба мор.':['мороженая рыба','мороженую рыбу','морожен рыб'],
 'Колбаса варёная':['варен','докторск'],'Колбаса копчёная':['копчен','сервелат'],'Овощи мор.':['замороженные овощи','мороженые овощи','овощная смесь'],
 'Детское пюре':['пюре','детское питание'],'Корм кошкам':['корм'],'Туалетная бумага':['туалетн'],'Бумажные полотенца':['полотенц'],
 'Средство для посуды':['для посуды','фейри'],'Порошок':['порош','для стирки'],'Зубная паста':['зубн','пасту зубн'],'Пакеты для мусора':['мусор'],
 'Картофель':['картош','картоф','картох'],'Зелень':['зелен','укроп','петрушк'],'Мороженое':['мороженое','мороженого','пломбир','эскимо'],'Курица':['куриц','курин','окорочк'],
 'Яйца':['яйц','яиц','яичк'],'Молоко':['молок'],'Конфеты':['конфет'],'Печенье':['печень','печенек','печеньк'],'Шоколад':['шоколад'],'Сосиски':['сосис'],'Пельмени':['пельм'],'Фарш':['фарш'],'Говядина':['говяд'],'Бананы':['банан'],'Яблоки':['яблок'],'Апельсины':['апельсин'],'Мандарины':['мандарин'],'Помидоры':['помидор','томат'],'Огурцы':['огур'],'Морковь':['морков'],'Капуста':['капуст'],'Кефир':['кефир'],'Творог':['творог','творож'],'Сметана':['сметан'],'Йогурт':['йогурт'],'Гречка':['гречк','гречн'],'Макароны':['макарон','спагетти'],'Мука':['мук'],'Сахар':['сахар'],'Майонез':['майонез'],'Кетчуп':['кетчуп'],'Кофе':['кофе','кофей'],'Вода':['вод','водич'],'Консервы':['консерв','тушенк'],'Шампунь':['шампун'],'Губки':['губк'],'Колбаса ':[]};
const AUTO=n=>{const w=norm(n).split(/[ .]/)[0];return w.length<=4?w:w.slice(0,w.length-2);};
const KEYS=CATN.map((n,i)=>({i,short:SHORT[n]||null,stems:SHORT[n]?[]:(SYN[n]||(n.includes(' ')?[]:[AUTO(n)]))}));
const GROUPNEG={мяс:['Курица','Говядина','Фарш','Колбаса варёная','Колбаса копчёная','Сосиски','Пельмени'],рыб:['Рыба охл.','Рыба мор.'],сладк:['Шоколад','Конфеты','Печенье','Мороженое'],молочн:['Молоко','Кефир','Творог','Сметана','Йогурт']};
const GEN={'хлеб':'Хлеб белый','масло':'Масло сливочное','колбас':'Колбаса варёная','рыб':'Рыба охл.'};
const NEGB=['без','убери','уберите','пропусти','пропускаем','исключи','вычеркни','вычеркнуто','кроме'];
const NEGV=/^(надо|нужно|нужен|нужна|нужны|бери|берите|покупай|берем|бери|возьми|идет|идут|едим|ем|надаело|надоел|надоело|надоела)$/;
function tokensOf(t){return norm(t).split(/[^а-яa-z0-9]+/).filter(Boolean);}
function mentionAt(toks,low){ // [{i:категория, at:индекс токена}]
 const out=[];const seen=new Set();
 KEYS.forEach(({i,short,stems})=>{let at=-1;
  if(short)at=toks.findIndex(tk=>short.includes(tk));
  else for(const st of stems){if(st.includes(' ')){const k=low.indexOf(st);if(k>=0){at=tokensOf(low.slice(0,k)).length;break;}}
   else if(st.length>=3){const k=toks.findIndex(tk=>tk.startsWith(st)&&tk.length<=st.length+6);if(k>=0){at=k;break;}}}
  if(at>=0&&!seen.has(i)){seen.add(i);out.push({i,at});}});
 // общее слово группы без уточнения → категория по умолчанию
 Object.entries(GEN).forEach(([w,def])=>{const k=toks.findIndex(tk=>tk.startsWith(w));if(k<0)return;const fam=CATN.map((n,j)=>[n,j]).filter(([n])=>norm(n).startsWith(w));if(fam.some(([,j])=>seen.has(j)))return;const j=CATN.indexOf(def);seen.add(j);out.push({i:j,at:k});});
 return out;
}
const SITUATIONAL=/гост|праздник|день рожд|юбилей|приед|разово|в этот раз|на этот раз|только сейчас/;
const VARIETY=/не одно и то же|что-нибудь нов|разнообраз|другое для разнообразия|попробовать нов/;
const BAN=/не ем|не едим|вегетариан|не употребля/;
function parse(text){
 const low=norm(text);const r={occ:null,n:null,cheap:false,add:[],without:[],situational:SITUATIONAL.test(low),variety:VARIETY.test(low),ban:[]};
 if(/шашлык|мангал/.test(low))r.occ='шашлык';else if(/гост|партнер/.test(low))r.occ='гости';else if(/пирог|выпечк|испеч/.test(low))r.occ='пироги';
 const m=low.match(/на\s*(\d+)\s*(чел|гост|персон)?/);if(m)r.n=+m[1];
 if(/подешевле|дешевле|эконом|сэконом|по акци|где скидк/.test(low))r.cheap=true;
 const banned=BAN.test(low);
 low.split(/[;.!?\n]/).forEach(sentence=>{
  const parts=sentence.split(/,/);let lastNeg=false;
  parts.forEach(part=>{const toks=tokensOf(part);const ms=mentionAt(toks,part);
   const negAt=k=>{for(let d=1;d<=3;d++){const a=toks[k-d];if(!a)break;if(NEGB.includes(a))return true;if(a==='не'&&toks[k-d+1]&&NEGV.test(toks[k-d+1]))return true;}
    for(let d=1;d<=3;d++){const a=toks[k+d];if(!a)break;if(a==='не'&&toks[k+d+1]&&NEGV.test(toks[k+d+1]))return true;if(/^(надоел|надоело|надоела|надаело|отменяем)$/.test(a))return true;}
    return lastNeg&&toks[k+1]==='тоже';};
   let partNeg=false;
   ms.forEach(({i,at})=>{const neg=negAt(at);if(neg){r.without.push(i);partNeg=true;if(banned)r.ban.push(i);}else r.add.push(i);});
   // групповой запрет: «без мяса», «без сладкого», «без рыбы»
   toks.forEach((tk,k)=>{Object.entries(GROUPNEG).forEach(([g,list])=>{if(tk.startsWith(g)&&(negAt(k)||banned)){list.forEach(n=>{const j=CATN.indexOf(n);r.without.push(j);if(banned)r.ban.push(j);});partNeg=true;}});});
   lastNeg=partNeg;});
 });
 r.without=[...new Set(r.without)];r.add=[...new Set(r.add)].filter(i=>!r.without.includes(i));r.ban=[...new Set(r.ban)];
 return r;
}
function newState(id){
 const card=persona(id);const A=makeAgent();
 const onb=card.onboarding||{};
 (onb.weekly||[]).forEach(n=>{A.weekly[catIdx(n)]=1;});
 if(onb.tier){const k=TIERS.indexOf(onb.tier);if(k>=0){A.tierQ=[.15,.15,.15];A.tierQ[k]=.7;}}
 Object.entries(onb.taps||{}).forEach(([n,s])=>{const c=catIdx(n);learnBuy(A,c,+s-1,-1,1);A.weekly[c]=1;});
 return {id,A,t:0,hist:[],pending:null,reached:null,taps:(onb.weekly?1:0)+(onb.tier?1:0)+Object.keys(onb.taps||{}).length};
}
function slotsOf(A,c){const x=A.cat[c];if(!x||!x.multi)return 1;const last=x.multi.slice(-3);return last.filter(k=>k>=2).length>=2?2:1;}
function propose(id,text){
 const S=load(id);if(S.pending)die('предыдущее предложение ждёт реакции: node harness.js react '+id+' <файл>');
 const A=S.A,t=S.t,req=parse(text);const r=rng(9973*(t+1)+id.split('').reduce((a,c)=>a+c.charCodeAt(0),0));
 A.ban=A.ban||{};req.ban.forEach(c=>A.ban[c]=1);
 A.occ=A.occ||{};
 // Я2: повод — черновик продавца, отфильтрованный запретами и опытом клиента
 let occCats=[],occRem=[];
 if(req.occ){const st=A.occ[req.occ]||{};const draft=new Set([...OCCSET[req.occ].map(n=>CI[n.toLowerCase()]),...Object.keys(st).map(Number).filter(c=>st[c].self>0)]);
  draft.forEach(c=>{if(A.ban[c])return;const q=st[c]||{prop:0,kept:0,self:0};const p=(q.kept+q.self+1.2)/(q.prop+q.self+2);if(p>=.5)occCats.push(c);else if(p>=.25)occRem.push(c);});}
 const cats=new Set([...occCats,...req.add,...Object.keys(A.cat).map(Number),...Object.keys(A.weekly).map(Number)]);
 const avail={};cats.forEach(c=>avail[c]=Array(NSKU).fill(1).map(()=>r()>P0.stockout?1:0));
 const lines=[],remind=[...occRem.map(c=>CATN[c])];const variety=req.variety;
 cats.forEach(c=>{
  if(req.without.includes(c)||A.ban[c])return;
  let p=pNeed12(A,c,t),why='цикл '+Math.round(p*100)+'%';
  if(occCats.includes(c)){p=1;why='повод «'+req.occ+'»';}
  if(req.add.includes(c)){p=1;why='просьба клиента';}
  if(p<P0.thrIn){if(p>=.25&&!remind.includes(CATN[c]))remind.push(CATN[c]);return;}
  const x=aCat(A,c);const ts=tierScore(A,P0);
  const sc=k=>x.sc[k]+P0.tierW*ts[SKU_TIER[k]]+P0.popW*(NSKU-k)/NSKU;
  const order=[...Array(NSKU).keys()].filter(k=>avail[c][k]).sort((a,b)=>sc(b)-sc(a));
  const slots=(()=>{if(!x.multi)return 1;const last=x.multi.slice(-3);return last.filter(k=>k>=2).length>=2?2:1;})();
  let picks=order.slice(0,slots);let note='';
  // Я7: чередование — клиент просит разнообразия или сам берёт разное
  const recent=(x.hist||[]).slice(-4);const rotate=variety||(recent.length>=4&&new Set(recent).size>=3);
  if(rotate&&order.length>2){const lastS=recent[recent.length-1];const alt=order.slice(0,4).filter(k=>k!==lastS);if(alt.length){picks=[alt[0],...picks.slice(1).filter(k=>k!==alt[0])].slice(0,slots);note=' · чередование';}}
  // Я5: «сойдёт» дважды — показать другое из лучших
  if((x.meh||0)>=2&&order.length>1){picks=[order[1],...picks.filter(k=>k!==order[1])].slice(0,slots);note=' · пробую другое: прошлое было «сойдёт»';x.meh=0;}
  if(req.cheap){const e=order.filter(k=>SKU_TIER[k]===0&&x.sc[k]>-.2);if(e.length)picks=[e[0],...picks.slice(1)].slice(0,slots);}
  const favK=x.sc.indexOf(Math.max(...x.sc));const favOut=x.sc[favK]>.5&&!avail[c][favK];
  let m=0;x.sc.forEach(v=>{if(v>0)m+=v;});const cert=m/(m+1.2);
  picks.forEach((k,j)=>{const line={line:lines.length+1,cat:CATN[c],sku:k+1,name:SKUNAME(c,k),why:why+note+(j?' · второй товар в категории':''),certainty:Math.round(cert*100)+'%',favourite_out_of_stock:favOut?SKUNAME(c,favK):null,unavailable:avail[c].map((a,q)=>a?null:q+1).filter(Boolean)};
   // Я3: уверенность ниже 50% — 2–3 варианта на выбор (одно касание вместо замены)
   if(cert<.5&&j===0)line.options=order.slice(0,3).map(q=>({sku:q+1,name:SKUNAME(c,q)}));
   lines.push(line);});
 });
 S.pending={text,req,lines,remind,avail,occCats,favOut:Object.fromEntries(lines.filter(l=>l.favourite_out_of_stock).map(l=>[l.cat,1]))};save(id,S);
 console.log(JSON.stringify({iteration:t+1,request:text,parsed:{повод:req.occ,на:req.n,подешевле:req.cheap,ситуация:req.situational,разнообразие:req.variety,добавить:req.add.map(c=>CATN[c]),исключить:req.without.map(c=>CATN[c]),запрет_навсегда:req.ban.map(c=>CATN[c])},basket:lines,remind_not_forgot:remind},null,1));
}
function react(id,file){
 const S=load(id);if(!S.pending)die('нет предложения: сначала propose');
 const R=JSON.parse(fs.readFileSync(file,'utf8'));const A=S.A,t=S.t,pd=S.pending,card=persona(id),T=truthAt(card.truth||{},t);
 // Я6: ситуативность — только из просьбы; «подешевле» — черта клиента, не ситуация; свободный comment на вес не влияет
 const situ=pd.req.situational;const w=situ?.3:1;
 const LINEREASON=/разово|в этот раз|гост|ситуац/;
 let acc=0,chosen=0,meh=0,repl=0,replForced=0,rem=0,remind=0,self=0,nov=0,evAcc=0,evN=0,evTop=0,cons=0,consN=0,confHit=0;
 const byLine={};(R.lines||[]).forEach(l=>{if(l.line)byLine[l.line]=l;});
 const byCat={};(R.lines||[]).filter(l=>!l.line).forEach(l=>{byCat[l.cat]=l;});
 const boughtBy={};const markBuy=(c,s)=>{(boughtBy[c]=boughtBy[c]||new Set()).add(s);};
 const removedCats=new Set(),keptCats=new Set();const tierMoves=[];
 A.occ=A.occ||{};const occ=pd.req.occ?(A.occ[pd.req.occ]=A.occ[pd.req.occ]||{}):null;
 pd.lines.forEach(L=>{
  const c=catIdx(L.cat);const d=byLine[L.line]||byCat[L.cat]||{act:'accept'};const ps=L.sku-1;const tp=truthP(T,c);
  const lw=w*(LINEREASON.test(String(d.reason||''))?.3:1);const x=aCat(A,c);
  const fromOcc=occ&&pd.occCats&&pd.occCats.includes(c);if(fromOcc){occ[c]=occ[c]||{prop:0,kept:0,self:0};occ[c].prop++;}
  if(d.act==='remove'){rem++;removedCats.add(c);return;}
  keptCats.add(c);if(fromOcc)occ[c].kept++;
  if(d.act==='choose'){const cs=(+d.sku||L.sku)-1;chosen++;learnBuy(A,c,cs,t,1.2*lw);markBuy(c,cs);(x.hist=x.hist||[]).push(cs);if(tp){consN++;if(tp[cs]>=.2)cons++;if(!situ){evN++;if(tp[cs]>=.2)evAcc++;if(tp[cs]===Math.max(...tp))evTop++;}}return;}
  // Я6: явное «не нравится» побеждает флаг нехватки
  const why=String(d.reason||'');const forced=d.act==='replace'&&!/не нрав/.test(why)&&(/нет на полке|не было|закончил/.test(why)||pd.favOut[L.cat]);
  if(d.act==='replace'){const cs=(+d.sku||1)-1;repl++;
   if(forced){replForced++;learnBuy(A,c,cs,t,.3*lw);x.sc[ps]-=.1*lw;}
   else{learnBuy(A,c,cs,t,lw);x.sc[ps]-=P0.skip*lw;if(SKU_TIER[cs]!==SKU_TIER[ps])tierMoves.push([c,Math.sign(SKU_TIER[cs]-SKU_TIER[ps])]);}
   markBuy(c,cs);(x.hist=x.hist||[]).push(cs);if(tp){consN++;if(tp[cs]>=.2||forced)cons++;}}
  else{const g=String(d.grade||'');const weak=/сойд|ладно|нормально/.test(g);acc++;if(weak){meh++;x.meh=(x.meh||0)+1;}
   learnBuy(A,c,ps,t,(weak?.4:1)*lw);markBuy(c,ps);(x.hist=x.hist||[]).push(ps);if(tp){consN++;if(tp[ps]>=.2)cons++;}if(parseInt(L.certainty)>=50)confHit++;}
  if(tp&&!situ){evN++;if(tp[ps]>=.2)evAcc++;if(tp[ps]===Math.max(...tp))evTop++;}
 });
 (R.add||[]).forEach(a=>{const c=catIdx(a.cat);const s=(+a.sku||1)-1;const x=aCat(A,c);
  if(a.via==='new'){nov++;learnBuy(A,c,s,t,.6);return;}
  learnBuy(A,c,s,t,w);markBuy(c,s);(x.hist=x.hist||[]).push(s);x.self=(x.self||0)+1;if(a.via==='remind')remind++;else self++;
  if(occ){occ[c]=occ[c]||{prop:0,kept:0,self:0};occ[c].self++;}});
 // Я1: покупка — сброс удалений; удаление в ожидаемый срок — «не на этой неделе» (сдвиг), три подряд — «не нужно»
 Object.keys(boughtBy).forEach(c=>{const x=aCat(A,+c);x.rem=0;x.deferTo=null;(x.multi=x.multi||[]).push(boughtBy[c].size);});
 removedCats.forEach(c=>{if(keptCats.has(c))return;const x=aCat(A,c);const g=gapEst(x,c);
  if(situ)return;x.rem=(x.rem||0)+1;x.deferTo=t+Math.max(1,Math.round(g/2));
  // удаление в срок = наблюдение «интервал не меньше прошедшего»: цикл удлиняется, разовая покупка не вернёт еженедельный режим
  if(x.last!==null&&x.last!==undefined){const since=t-x.last+1;if(since>=g*.7)x.gaps.push(Math.max(since,Math.round(g*1.5)));}});
 // Я4: смена привычек — замены по вкусу в одну сторону по цене в ≥3 категориях или два заказа подряд → ускоренное забывание
 const dir=tierMoves.reduce((a,[,d])=>a+d,0);A.drift=A.drift||[];A.drift.push(Math.sign(dir)*(Math.abs(dir)>=2?1:0));
 const last2=A.drift.slice(-2);let driftFired=false;
 if(Math.abs(dir)>=3||(last2.length===2&&last2[0]!==0&&last2[0]===last2[1])){driftFired=true;for(let k=0;k<3;k++)A.tier[k]*=.3;
  tierMoves.forEach(([c])=>{const x=aCat(A,c);const keep=boughtBy[c]||new Set();for(let q=0;q<NSKU;q++)if(x.sc[q]>0&&!keep.has(q))x.sc[q]*=.2;});}
 endOrder(A,P0);
 const kept=acc+chosen+repl;const all=acc+chosen+repl+rem+self+remind;
 const rec={t:t+1,text:pd.text,parsed:pd.req,situational:situ,n:pd.lines.length,acc,chosen,meh,repl,replForced,rem,remind,self,nov,driftFired,
  hit:kept?(acc+chosen)/kept:null,hitTaste:(kept-replForced)?(acc+chosen)/(kept-replForced):null,basket:all?(acc+chosen)/all:null,
  confident:kept?confHit/kept:null,evalHit:evN?evAcc/evN:null,evalTop:evN?evTop/evN:null,consistency:consN?cons/consN:null,comment:R.comment||''};
 S.hist.push(rec);
 const roll=k=>{const h=S.hist.map(x=>x[k]).filter(x=>x!==null).slice(-4);return h.length===4?h.reduce((a,b)=>a+b,0)/4:null;};
 rec.rollHit=roll('hit');rec.rollBasket=roll('basket');
 S.reached=S.reached||{};if(!S.reached.hit&&rec.rollHit>=.95)S.reached.hit=rec.t;if(!S.reached.basket&&rec.rollBasket>=.95)S.reached.basket=rec.t;if(!S.reached.basket90&&rec.rollBasket>=.9)S.reached.basket90=rec.t;
 S.t++;S.pending=null;save(id,S);fs.appendFileSync(path.join(LD,id+'.jsonl'),JSON.stringify(rec)+'\n');
 console.log(JSON.stringify({iteration:rec.t,accepted:acc,chosen,meh,replaced:repl,forced:replForced,removed:rem,remind,added_self:self,novelties:nov,situational:situ,drift_detected:driftFired,hit:rec.hit,basket:rec.basket,stop:S.t>=HORIZON}));
}
function report(){
 const ids=fs.readdirSync(SD).filter(f=>f.endsWith('.json')).map(f=>f.replace('.json','')).sort();
 const f=x=>x===null||x===undefined||isNaN(x)?'—':Math.round(x*100)+'%';
 const rows=ids.map(id=>{const S=load(id);const card=persona(id);const H=S.hist;
  const avg=(k,a,b)=>{const v=H.slice(a,b).map(x=>x[k]).filter(x=>x!==null&&x!==undefined);return v.length?v.reduce((p,q)=>p+q,0)/v.length:null;};
  const sum=(k,a,b)=>H.slice(a,b).reduce((p,x)=>p+(x[k]||0),0);
  const dr=card.truth&&card.truth.drift&&card.truth.drift.from;
  return {id,name:card.name,orders:S.t,reached_hit:S.reached&&S.reached.hit||null,reached_basket90:S.reached&&S.reached.basket90||null,reached_basket:S.reached&&S.reached.basket||null,
   hit_1_4:avg('hit',0,4),hit_13_24:avg('hit',12,24),taste_13_24:avg('hitTaste',12,24),basket_1_4:avg('basket',0,4),basket_5_12:avg('basket',4,12),basket_13_24:avg('basket',12,24),
   confident_13_24:avg('confident',12,24),evalTop_13_24:avg('evalTop',12,24),consistency:avg('consistency',0,99),
   edits_13_24:(sum('repl',12,24)+sum('rem',12,24)+sum('self',12,24)+sum('remind',12,24))/Math.max(1,Math.min(12,H.length-12)),
   drift_from:dr||null,basket_before_drift:dr?avg('basket',dr-5,dr-1):null,basket_after_drift_1_4:dr?avg('basket',dr-1,dr+3):null,basket_after_drift_5_8:dr?avg('basket',dr+3,dr+7):null};});
 fs.writeFileSync(path.join(ROOT,'report-v1.2.json'),JSON.stringify(rows,null,1));
 console.log('| id | типаж | заказов | 95% товар | 90% корзина | 95% корзина | товар 1–4 | товар 13–24 | без вынужд. замен | корзина 1–4 | 5–12 | 13–24 | уверенно 13–24 | любимый по истине | роль | правок/заказ |\n|'+'---|'.repeat(16));
 rows.forEach(r=>console.log('| '+[r.id,r.name,r.orders,r.reached_hit||'нет',r.reached_basket90||'нет',r.reached_basket||'нет',f(r.hit_1_4),f(r.hit_13_24),f(r.taste_13_24),f(r.basket_1_4),f(r.basket_5_12),f(r.basket_13_24),f(r.confident_13_24),f(r.evalTop_13_24),f(r.consistency),r.edits_13_24.toFixed(1)].join(' | ')+' |'));
 const d=rows.filter(r=>r.drift_from);if(d.length){console.log('\nСмена привычек:\n| id | с заказа | корзина до | после, 1–4 | после, 5–8 |\n|---|---|---|---|---|');d.forEach(r=>console.log('| '+[r.id,r.drift_from,f(r.basket_before_drift),f(r.basket_after_drift_1_4),f(r.basket_after_drift_5_8)].join(' | ')+' |'));}
}
const [cmd,a1,a2]=process.argv.slice(2);
if(cmd==='parse'){console.log(JSON.stringify(parse(a1||''),(k,v)=>Array.isArray(v)&&typeof v[0]==='number'?v.map(i=>CATN[i]):v));process.exit(0);}
if(cmd==='cats')console.log(CATN.join('\n'));
else if(cmd==='catalog'){const c=catIdx(a1);console.log([...Array(NSKU).keys()].map(s=>(s+1)+'\t'+SKUNAME(c,s)).join('\n'));}
else if(cmd==='new'){save(a1,newState(a1));console.log('создан '+a1);}
else if(cmd==='propose')propose(a1,a2||'Собери обычную корзину на неделю');
else if(cmd==='react')react(a1,a2);
else if(cmd==='report')report();
else console.log('node harness.js cats | catalog <категория> | parse "<просьба>" | new <id> | propose <id> "<просьба>" | react <id> <reaction.json> | report');
