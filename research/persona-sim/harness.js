#!/usr/bin/env node
// persona-sim harness v1.0 — агент покупателя (механизм постановки 30.11.2026) против клиента-типажа.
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


const ROOT=__dirname, PD=path.join(ROOT,'personas'), SD=path.join(ROOT,'state'), LD=path.join(ROOT,'logs');
[SD,LD].forEach(d=>fs.existsSync(d)||fs.mkdirSync(d,{recursive:true}));
const P0={...DEF,thrIn:.7};
const CI=Object.fromEntries(CATN.map((n,i)=>[n.toLowerCase(),i]));
const OCCSET={шашлык:['Говядина','Курица','Помидоры','Огурцы','Лук','Зелень','Кетчуп','Сок'],гости:['Колбаса копчёная','Сыр','Рыба охл.','Помидоры','Огурцы','Сок','Конфеты','Апельсины'],пироги:['Мука','Яйца','Масло сливочное','Сахар','Молоко','Яблоки']};
const SKUNAME=(c,s)=>CATN[c]+' · '+TIERS[SKU_TIER[s]]+' №'+(s+1);
const die=m=>{console.error('ОШИБКА: '+m);process.exit(1);};
const catIdx=name=>{const k=String(name).toLowerCase().trim();if(k in CI)return CI[k];const hit=CATN.findIndex(n=>n.toLowerCase().startsWith(k.slice(0,5)));if(hit<0)die('нет категории «'+name+'». Список: node harness.js cats');return hit;};
const load=id=>{const f=path.join(SD,id+'.json');if(!fs.existsSync(f))die('нет состояния '+id+' — сначала: node harness.js new '+id);return JSON.parse(fs.readFileSync(f,'utf8'));};
const save=(id,s)=>fs.writeFileSync(path.join(SD,id+'.json'),JSON.stringify(s));
const persona=id=>{const f=path.join(PD,id+'.json');if(!fs.existsSync(f))die('нет карточки '+f);return JSON.parse(fs.readFileSync(f,'utf8'));};
function truthP(T,c){const x=T.categories&&T.categories[CATN[c]];if(!x)return null;const p=Array(NSKU).fill(0);let s=0;Object.entries(x.fav||{}).forEach(([k,v])=>{p[+k-1]=v;s+=v;});if(s<1){const rest=(1-s)/NSKU;for(let i=0;i<NSKU;i++)p[i]+=rest;}return p;}
// ---------- разбор просьбы (правила словаря; языковой модели нет — Р-1415) ----------
function parse(text){
 const t=text.toLowerCase();const r={occ:null,n:null,cheap:false,add:[],without:[]};
 if(/шашлык|мангал/.test(t))r.occ='шашлык';else if(/гост/.test(t))r.occ='гости';else if(/пирог|выпечк|печь/.test(t))r.occ='пироги';
 const m=t.match(/на\s*(\d+)\s*(чел|гост|персон)?/);if(m)r.n=+m[1];
 if(/подешевле|дешевле|эконом|сэконом/.test(t))r.cheap=true;
 CATN.forEach((n,i)=>{const st=n.toLowerCase().split(/[ .]/)[0].slice(0,5);if(st.length<3)return;
  const re=new RegExp('без\\s+[^,.;]*'+st);if(re.test(t))r.without.push(i);
  else if(new RegExp('(добав|обязательно|законч|нужн|ещё|еще|купи)[^.;]*'+st).test(t)||new RegExp(st+'[^.;]*(законч|кончил|нужн)').test(t))r.add.push(i);});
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
function propose(id,text){
 const S=load(id);if(S.pending)die('предыдущее предложение ждёт реакции: node harness.js react '+id+' <файл>');
 const A=S.A,t=S.t,req=parse(text);const r=rng(9973*(t+1)+id.split('').reduce((a,c)=>a+c.charCodeAt(0),0));
 const occCats=req.occ?OCCSET[req.occ].map(n=>CI[n.toLowerCase()]):[];
 const cats=new Set([...occCats,...req.add,...Object.keys(A.cat).map(Number),...Object.keys(A.weekly).map(Number)]);
 const avail={};cats.forEach(c=>avail[c]=Array(NSKU).fill(1).map(()=>r()>P0.stockout?1:0));
 const lines=[],remind=[];
 cats.forEach(c=>{
  if(req.without.includes(c))return;
  let p=pNeed(A,c,t),why='цикл '+Math.round(p*100)+'%';
  if(occCats.includes(c)){p=1;why='повод «'+req.occ+'»';}
  if(req.add.includes(c)){p=1;why='просьба клиента';}
  if(p<P0.thrIn){if(p>=.25)remind.push(CATN[c]);return;}
  let s=proposeSku(A,c,avail[c],P0);
  if(req.cheap){const x=aCat(A,c);let b=-1,bv=-1e9;for(let k=0;k<NSKU;k++){if(!avail[c][k]||SKU_TIER[k]!==0)continue;const v=x.sc[k];if(v>bv){bv=v;b=k;}}if(b>=0&&x.sc[b]>-.2)s=b;}
  const x=A.cat[c];let m=0;if(x)x.sc.forEach(v=>{if(v>0)m+=v;});
  lines.push({cat:CATN[c],sku:s+1,name:SKUNAME(c,s),why,certainty:Math.round(m/(m+1.2)*100)+'%',unavailable:avail[c].map((a,k)=>a?null:k+1).filter(Boolean)});
 });
 S.pending={text,req,lines,remind,avail};save(id,S);
 console.log(JSON.stringify({iteration:t+1,request:text,parsed:{повод:req.occ,на:req.n,подешевле:req.cheap,добавить:req.add.map(c=>CATN[c]),исключить:req.without.map(c=>CATN[c])},basket:lines,remind_not_forgot:remind},null,1));
}
function react(id,file){
 const S=load(id);if(!S.pending)die('нет предложения: сначала propose');
 const R=JSON.parse(fs.readFileSync(file,'utf8'));const A=S.A,t=S.t,pd=S.pending,card=persona(id),T=card.truth||{};
 const w=pd.req.cheap?.3:1;let acc=0,repl=0,rem=0,remind=0,self=0,nov=0,evAcc=0,evN=0,cons=0,consN=0;
 const byCat=Object.fromEntries((R.lines||[]).map(l=>[l.cat,l]));
 pd.lines.forEach(L=>{
  const c=catIdx(L.cat);const d=byCat[L.cat]||{act:'accept'};const ps=L.sku-1;
  const tp=truthP(T,c);
  if(d.act==='remove'){rem++;return;}
  if(d.act==='replace'){const cs=(+d.sku||1)-1;repl++;learnBuy(A,c,cs,t,w);aCat(A,c).sc[ps]-=P0.skip*w;
   if(tp){consN++;if(tp[cs]>=.2||pd.req.cheap)cons++;}}
  else{acc++;learnBuy(A,c,ps,t,w);if(tp){consN++;if(tp[ps]>=.2||pd.req.cheap)cons++;}}
  if(tp&&!pd.req.cheap){evN++;if(tp[ps]>=.2)evAcc++;}
 });
 (R.add||[]).forEach(a=>{const c=catIdx(a.cat);const s=(+a.sku||1)-1;
  if(a.via==='new'){nov++;learnBuy(A,c,s,t,.6);}else{learnBuy(A,c,s,t,1);if(a.via==='remind')remind++;else self++;}});
 endOrder(A,P0);
 const hit=(acc+repl)?acc/(acc+repl):null;
 const rec={t:t+1,text:pd.text,parsed:pd.req,n:pd.lines.length,acc,repl,rem,remind,self,nov,hit,evalHit:evN?evAcc/evN:null,consistency:consN?cons/consN:null,comment:R.comment||''};
 S.hist.push(rec);const h=S.hist.map(x=>x.hit).filter(x=>x!==null).slice(-4);rec.roll=h.length?h.reduce((a,b)=>a+b,0)/h.length:null;
 if(S.reached===null&&h.length===4&&rec.roll>=.95)S.reached=rec.t;
 S.t++;S.pending=null;save(id,S);fs.appendFileSync(path.join(LD,id+'.jsonl'),JSON.stringify(rec)+'\n');
 console.log(JSON.stringify({iteration:rec.t,accepted:acc,replaced:repl,removed:rem,remind,added_self:self,novelties:nov,hit:rec.hit,rolling4:rec.roll,reached95:S.reached,stop:S.reached!==null||S.t>=30}));
}
function report(){
 const ids=fs.readdirSync(SD).filter(f=>f.endsWith('.json')).map(f=>f.replace('.json','')).sort();
 const rows=ids.map(id=>{const S=load(id);const card=persona(id);const H=S.hist;const avg=(k,a,b)=>{const v=H.slice(a,b).map(x=>x[k]).filter(x=>x!==null);return v.length?v.reduce((p,q)=>p+q,0)/v.length:null;};
  return {id,name:card.name,taps:S.taps,iterations:S.t,reached95:S.reached,hit_1_4:avg('hit',0,4),hit_last4:avg('hit',-4),evalHit_last4:avg('evalHit',-4),consistency:avg('consistency',0,999),edits_last4:avg('repl',-4)+avg('rem',-4)+avg('self',-4)+avg('remind',-4)};});
 fs.writeFileSync(path.join(ROOT,'report.json'),JSON.stringify(rows,null,1));
 const f=x=>x===null||x===undefined?'—':(typeof x==='number'&&x<=1.0001?Math.round(x*100)+'%':String(x));
 console.log('| id | типаж | касаний | итераций | 95% на | попадание 1–4 | последние 4 | по истине | согласованность роли | правок/заказ |\n|---|---|---|---|---|---|---|---|---|---|');
 rows.forEach(r=>console.log('| '+[r.id,r.name,r.taps,r.iterations,r.reached95||'нет',f(r.hit_1_4),f(r.hit_last4),f(r.evalHit_last4),f(r.consistency),r.edits_last4===null?'—':r.edits_last4.toFixed(1)].join(' | ')+' |'));
}
const [cmd,a1,a2]=process.argv.slice(2);
if(cmd==='cats')console.log(CATN.join('\n'));
else if(cmd==='catalog'){const c=catIdx(a1);console.log([...Array(NSKU).keys()].map(s=>(s+1)+'\t'+SKUNAME(c,s)).join('\n'));}
else if(cmd==='new'){save(a1,newState(a1));console.log('создан '+a1);}
else if(cmd==='propose')propose(a1,a2||'Собери обычную корзину на неделю');
else if(cmd==='react')react(a1,a2);
else if(cmd==='report')report();
else console.log('node harness.js cats | catalog <категория> | new <id> | propose <id> "<просьба>" | react <id> <reaction.json> | report');
