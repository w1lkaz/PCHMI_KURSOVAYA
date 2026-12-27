"use strict";
const state = {
  supported: PerformanceObserver.supportedEntryTypes || [],
  paint: {}, lcp: null, cls: 0, clsWindow: {start:null,last:null,sum:0},
  longTasks: [], events: [], latency: {input:[],click:[],hover:[],pointer:[]},
  animation: [], gestures: [], scroll: {}, memory: [],
  baseline: null, manual: {coverage:null,paint:null,layout:null,doubleTap:null},
  errors: []
};
const now = () => performance.now();
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const observe = (type, callback, extra={}) => {
  if (!state.supported.includes(type)) return;
  try { new PerformanceObserver(list => callback(list.getEntries()))
       .observe({type,buffered:true,...extra}); }
  catch(e){state.errors.push(type+': '+ e.message);}
};
observe('paint',es=>es.forEach(e=>state.paint[e.name]=e.startTime));
observe('largest-contentful-paint',es=>es.forEach(e=>state.lcp=e.startTime));
observe('layout-shift',es=>es.forEach(e=>{
  if(e.hadRecentInput) return;
  let w=state.clsWindow;
  if(w.start===null || e.startTime-w.last>1000 || e.startTime-w.start>5000)
    state.clsWindow=w={start:e.startTime,last:e.startTime,sum:0};
  w.last=e.startTime; w.sum+=e.value; state.cls=Math.max(state.cls,w.sum);
}));
observe('longtask',es=>es.forEach(e=>state.longTasks.push({start:e.startTime,duration:e.duration})));
observe('event',es=>es.forEach(e=>{
  if(e.interactionId) state.events.push({id:e.interactionId,name:e.name,start:e.startTime,duration:e.duration});
}),{durationThreshold:16});
function p75(a){if(!a.length)return null;let s=[...a].sort((x,y)=>x-y);return s[Math.ceil(s.length*.75)-1];}
function labINP(){let a=new Map();state.events.forEach(e=>a.set(e.id,Math.max(a.get(e.id)||0,e.duration)));return p75([...a.values()]);}
function baseline(){
  if(state.baseline || state.paint['first-contentful-paint']==null)return;
  const fcp=state.paint['first-contentful-paint'];let t=fcp;
  for(const e of [...state.longTasks].sort((a,b)=>a.start-b.start)){
    if(e.start+e.duration<=t)continue;
    if(e.start-t>=5000)break;
    t=Math.max(t,e.start+e.duration);
  }
  if(now()-t<5000)return;
  const tasks=state.longTasks.filter(e=>e.start<t && e.start+e.duration>fcp);
  const tbt=tasks.reduce((a,e)=>a+Math.max(0,Math.min(e.start+e.duration,t)-Math.max(e.start,fcp)-50),0);
  state.baseline={fp:state.paint['first-paint']??null,fcp,lcp:state.lcp,cls:state.cls,tti:t,tbt,longCount:tasks.length,longDuration:tasks.reduce((a,e)=>a+e.duration,0)};
}
function sampleMemory(){
  if(performance.memory)state.memory.push({time:now(),usedBytes:performance.memory.usedJSHeapSize});
}
sampleMemory();setInterval(sampleMemory,5000);
function busy(ms){let end=now()+ms;while(now()<end){}}
function frames(box,mode){
  return new Promise(resolve=>{
    const start=now(), intervals=[];let last=null, did=false, chunk=0;
    const frame=t=>{
      if(last!==null)intervals.push(t-last);
      last=t;let elapsed=now()-start;
      box.scrollTop=(Math.sin(elapsed/450)+1)/2*(box.scrollHeight-box.clientHeight);
      if(mode==='block' && !did && elapsed>=1000){did=true;busy(300);}
      if(mode==='chunk' && elapsed>=1000 && chunk<30){busy(10);chunk++;}
      if(elapsed<4000)requestAnimationFrame(frame);
      else {
        const total=intervals.reduce((a,x)=>a+x,0);
        resolve({start,end:now(),count:intervals.length,total,intervals,
          fps:1000*intervals.length/total,
          jank:100*intervals.filter(x=>x>16.7).length/intervals.length,
          slow:intervals.filter(x=>x>16.7).length,max:Math.max(...intervals)});
      }
    };requestAnimationFrame(frame);
  });
}
function auditDOM(){
 const items=[...document.querySelectorAll('*')];
 let maxDepth=0;
 for(const e of items){let depth=1,p=e;while(p.parentElement){depth++;p=p.parentElement;}maxDepth=Math.max(maxDepth,depth);}
 return {count:items.length,depth:maxDepth};
}
// Поддерживает селекторы этого прототипа: классы, id, атрибуты,
// простые псевдоклассы/псевдоэлементы и комбинаторы.
function specificity(sel){
 let s=sel.replace(/\[[^\]]+\]/g,' @ATTR '),a=(s.match(/#[\w-]+/g)||[]).length;
 s=s.replace(/#[\w-]+/g,' ');
 let b=(s.match(/\.[\w-]+|@ATTR|(?<!:):[\w-]+(?!(?:[\w-]|:))/g)||[]).length;
 let c=(s.match(/::[\w-]+/g)||[]).length;
 s=s.replace(/\.[\w-]+|@ATTR|::?[\w-]+/g,' ');
 c+=(s.match(/(?:^|[\s>+~])([a-zA-Z][\w-]*)/g)||[]).length;
 return [a,b,c];
}
function auditCSS(){
  let selectors=[];
  function walk(rules){for(const r of rules){if(r.selectorText)for(const sel of r.selectorText.split(','))selectors.push(sel.trim());else if(r.cssRules)walk(r.cssRules);}}
  for(const sheet of document.styleSheets){try{walk(sheet.cssRules);}catch{}}
  let best={selector:'',score:[0,0,0]};
  for(const selector of selectors){let score=specificity(selector); if(score[0]>best.score[0]||score[0]===best.score[0]&&(score[1]>best.score[1]||score[1]===best.score[1]&&score[2]>best.score[2]))best={selector,score};}
  return best;
}
const fmt=(x,d=2)=>x===null||x===undefined?'—':Number(x).toFixed(d);
const el=id=>document.getElementById(id);
let bundle=null, running=false, ready=false;
function metricRows(){
 let b=state.baseline||{}, mem=state.memory, css=auditCSS(), dom=auditDOM();
 let anim=state.animation.length?100*state.animation.filter(x=>x.pass).length/state.animation.length:null;
 let gestes=state.gestures.filter(x=>x.device==='touch');
 let accuracy=gestes.length?100*gestes.filter(x=>x.correct).length/gestes.length:null;
 let viewport=document.querySelector('meta[name="viewport"]')?.content||'';
 let zoomCSS=getComputedStyle(el('lab-anim250')).touchAction==='manipulation' && /width=device-width/.test(viewport)&&/initial-scale\s*=\s*1/.test(viewport);
 let rows=[];
 function add(name,value,threshold,status,tool,rec){rows.push({name,value,threshold,status,tool,rec});}
 function upper(name,v,limit,unit,tool,rec){add(name,v==null?'—':fmt(v)+unit,'≤ '+limit+unit,v==null?'Не измерено':v<=limit?'Good':v<=limit*1.5?'Needs work':'Poor',tool,rec);}
 add('FP',b.fp==null?'—':fmt(b.fp)+' мс','Справочно',b.fp==null?'Не измерено':'Справочно','PerformanceObserver','Сократить блокирующие ресурсы');
 upper('FCP',b.fcp,1800,' мс','paint','Сократить CSS на старте');
 upper('LCP',b.lcp,2500,' мс','largest-contentful-paint','Оптимизировать крупное изображение');
 upper('TTI (эвристика)',b.tti,3900,' мс','longtask','Перенести длинные задачи');
 upper('TBT загрузки',b.tbt,200,' мс','longtask','Делить вычисления');
 upper('CLS',b.cls,0.1,'','layout-shift','Резервировать размеры');
 if(state.supported.includes('event') && labINP()!=null) {
   upper('INP, лабораторный p75',labINP(),200,' мс','event (interactionId)','Сократить обработчики');
 } else {
   const proxy=p75([...state.latency.input,...state.latency.click,...state.latency.pointer]);
   add('INP: оценка p75 (rAF)',proxy==null?'—':fmt(proxy)+' мс','≤ 200 мс (ориентир)','Приближённо','событие → rAF; Event Timing недоступен','Проверить INP в современном Chrome');
 }
 for(const [key,label] of [['normal','Без нагрузки'],['block','Задача 300 мс'],['chunk','Работа частями']]){
  let s=state.scroll[key];
  add('FPS: '+label,s?fmt(s.fps)+' кадр/с':'—','цель 60, мин. 30',!s?'Не измерено':s.fps>=59?'Good':s.fps>=30?'Needs work':'Poor','rAF','Сохранять свободный главный поток');
  add('Scroll jank: '+label,s?fmt(s.jank)+' %':'—','≈0 %',!s?'Не измерено':s.jank<=0.1?'Good':s.jank<=5?'Needs work':'Poor','rAF','Снизить пропуски кадров');
 }
 let durations=state.longTasks.reduce((a,e)=>a+e.duration,0);
 add('Long tasks, загрузка',b.longCount==null?'—':b.longCount+' / '+fmt(b.longDuration)+' мс','Минимум',b.longCount==null?'Не измерено':b.longCount===0?'Good':'Needs work','longtask','Не загружать главный поток при старте');
 add('Long tasks, все проверки',state.longTasks.length+' / '+fmt(durations)+' мс','Минимум',state.longTasks.length?'Needs work':'Good','longtask','Делить искусственную нагрузку');
 upper('Input latency p75',p75(state.latency.input),100,' мс','input → rAF','Обновлять только нужные поля');
 upper('Click response p75',p75(state.latency.click),100,' мс','click → rAF','Короткие обработчики');
 upper('Hover response p75',p75(state.latency.hover),50,' мс','pointerover → rAF','Лёгкие hover-эффекты');
 upper('Pointer response p75',p75(state.latency.pointer),100,' мс','pointerdown → rAF','Не блокировать обработку жеста');
 add('Animation duration consistency',anim==null?'—':fmt(anim)+' %','100 %',anim==null?'Не измерено':anim===100?'Good':'Needs work','computed style + animationend','Единые токены времени');
 add('Gesture accuracy (touch)',accuracy==null?'—':fmt(accuracy)+' %','≈100 %',accuracy==null?'Не измерено':accuracy===100?'Good':'Needs work','Pointer Events','Проверить жесты на телефоне');
 add('Double-tap zoom',state.manual.doubleTap===null?(zoomCSS?'CSS настроен; тест не выполнен':'CSS не настроен'):state.manual.doubleTap?'Зум не наблюдался':'Зум наблюдался','Обязательно',state.manual.doubleTap===null?'Не измерено':state.manual.doubleTap&&zoomCSS?'Good':'Poor','touch-action + viewport + ручной тест','Сохранять pinch-to-zoom');
 upper('DOM size',dom.count,1500,'','querySelectorAll','Убрать лишние обёртки');
 upper('DOM depth',dom.depth,32,'','parentElement','Упростить вложенность');
 add('CSS specificity max',css.score.join('-')+' ('+css.selector+')','≤ 0-1-0',css.score[0]||css.score[1]>1||css.score[1]===1&&css.score[2]>0?'Poor':'Good','CSSOM','Заменить сложные селекторы классами');
 add('Размер JS/CSS',bundle?bundle.js+' / '+bundle.css+' байт':'—','Справочно',bundle?'Справочно':'Не измерено','Размер UTF-8','Удалять только лишний код');
 let c=state.manual.coverage;
 upper('Unused CSS rate',c?c.unused/c.total*100:null,20,' %','DevTools Coverage','Проверить другие состояния');
 add('Memory footprint',mem.length?fmt(mem[0].usedBytes/1048576)+' → '+fmt(mem[mem.length-1].usedBytes/1048576)+' МиБ; '+mem.length+' отсч.':'API недоступен','Без устойчивого роста',mem.length<3?'Не измерено':'Справочно','performance.memory, каждые 5 с','Сравнить на длинной серии');
 add('Paint count',state.manual.paint==null?'—':state.manual.paint,'Минимум',state.manual.paint==null?'Не измерено':'Справочно','DevTools Performance','Обновлять только изменившиеся области');
 add('Layout count',state.manual.layout==null?'—':state.manual.layout,'Минимум',state.manual.layout==null?'Не измерено':'Справочно','DevTools Performance','Разнести чтение и запись геометрии');
 return rows;
}
function refresh(){
 baseline(); if(!ready)return;
 const current=metricRows(), tb=el('lab-results'); tb.textContent='';
 for(const r of current){let tr=document.createElement('tr');
  for(const v of [r.name,r.value,r.threshold,r.status]){let td=document.createElement('td');td.textContent=v;tr.append(td);}
  tb.append(tr);
 }
 el('lab-progress').textContent=state.baseline?'Базовое измерение завершено.': 'Ожидание пяти секунд без длинных задач…';
 el('lab-run').disabled=!state.baseline||running;
 el('lab-raw').textContent=JSON.stringify({baseline:state.baseline,scroll:state.scroll,events:state.events.length,latency:state.latency,animation:state.animation,gestures:state.gestures,memory:state.memory,dom:auditDOM(),css:auditCSS(),bundle,manual:state.manual},(k,v)=>k==='intervals'?undefined:v,2);
}
document.addEventListener('DOMContentLoaded',async()=>{
 ready=true;
 let panel=el('lab-panel'), box=el('lab-scroll');
 // Элементы прокрутки создаются до окончания базовой загрузки.
 for(let i=0;i<22;i++){let item=document.createElement('div');item.className='lab-scroll-row';item.textContent=['Кружки — партия 50 шт.','Пиалы — партия 100 шт.','Чайные пары — партия 50 комплектов'][i%3];box.append(item);}
 const record=(kind,e)=>{if(!e.isTrusted)return;const stamp=now();requestAnimationFrame(()=>state.latency[kind].push(now()-stamp));};
 el('lab-input').addEventListener('input',e=>{el('lab-input-result').textContent='Введено: '+e.target.value;record('input',e);});
 panel.addEventListener('click',e=>{if(e.target.matches('button'))record('click',e);});
 panel.addEventListener('pointerover',e=>{if(e.target.matches('button'))record('hover',e);});
 panel.addEventListener('pointerdown',e=>record('pointer',e));
 const animation=(ms)=>new Promise(resolve=>{
  let e=el('lab-card');e.classList.remove('lab-animate');void e.offsetWidth;e.style.setProperty('--duration',ms+'ms');e.classList.add('lab-animate');
  let computed=parseFloat(getComputedStyle(e).animationDuration)*1000;
  const finish=ev=>{let observed=ev.elapsedTime*1000;state.animation.push({token:ms,computed,observed,pass:Math.abs(computed-ms)<1&&Math.abs(observed-ms)<1});e.classList.remove('lab-animate');refresh();resolve();};
  e.addEventListener('animationend',finish,{once:true});
 });
 for(let token of [150,250,400])el('lab-anim'+token).addEventListener('click',()=>animation(token));
 el('lab-run').addEventListener('click',async()=>{
  if(running||!state.baseline)return;running=true;refresh();
  for(let mode of ['normal','block','chunk']){el('lab-mode').textContent='Прокрутка: '+mode;state.scroll[mode]=await frames(box,mode);await sleep(200);}
  for(let ms of [150,250,400])await animation(ms);
  running=false;el('lab-mode').textContent='Проверки прокрутки и анимации завершены';refresh();
 });
 let start=null;
 el('lab-touch').addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY,t:now(),device:e.pointerType};e.target.setPointerCapture(e.pointerId);});
 el('lab-touch').addEventListener('pointercancel',()=>start=null);
 el('lab-touch').addEventListener('pointerup',e=>{
  if(!start)return;let dx=e.clientX-start.x,dy=e.clientY-start.y,duration=now()-start.t;
  const found=Math.hypot(dx,dy)<15?'tap':Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)&&duration<600?'swipe':'drag';
  const expected=el('lab-gesture').value;
  state.gestures.push({device:start.device,expected,found,correct:expected===found,duration});
  el('lab-gesture-result').textContent='Распознан: '+found+'; устройство: '+start.device;start=null;refresh();
 });
 el('lab-save-manual').addEventListener('click',()=>{
  let total=Number(el('lab-css-total').value),unused=Number(el('lab-css-unused').value);
  if(el('lab-css-total').value&&el('lab-css-unused').value&&total>0&&unused>=0&&unused<=total)state.manual.coverage={total,unused};
  for(const key of ['paint','layout'])if(el('lab-'+key).value!==''&&Number(el('lab-'+key).value)>=0)state.manual[key]=Number(el('lab-'+key).value);
  state.manual.doubleTap=el('lab-zoom').value===''?null:el('lab-zoom').value==='yes';
  refresh();
 });
 el('lab-refresh').addEventListener('click',refresh);
 el('lab-json').addEventListener('click',()=>{
  refresh();const payload={metadata:{date:new Date().toISOString(),userAgent:navigator.userAgent,viewport:[innerWidth,innerHeight],source:'Измерения текущей сессии'},state,dom:auditDOM(),css:auditCSS(),bundle,metrics:metricRows()};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));let a=document.createElement('a');a.href=url;a.download='metrics_lab7.json';a.click();URL.revokeObjectURL(url);
 });
 try{
  let files=await Promise.all(['lab7.html','metrics.js'].map(async name=>[name,await (await fetch(name)).text()]));
  let enc=new TextEncoder(),html=files[0][1];let inlineCSS=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].reduce((s,m)=>s+enc.encode(m[1]).length,0);
  let inlineJS=[...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)].reduce((s,m)=>s+enc.encode(m[1]).length,0);
  bundle={js:enc.encode(files[1][1]).length+inlineJS,css:inlineCSS};
 }catch(e){state.errors.push('Размер ресурсов: '+e.message);}
 refresh();setTimeout(function check(){if(!state.baseline){refresh();setTimeout(check,250);}},250);
});
