'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const runKey='ceramic9-runs-v1', surveyKey='ceramic9-surveys-v1';
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'[]');}catch{return [];}};
  let runs=read(runKey), surveys=read(surveyKey), active=null, start=0;
  const tasks={
    G1:'Найдите кружки в каталоге. Рассчитайте 50 фарфоровых кружек без декора и отправьте заявку.',
    G2:'Оформите 100 тарелок по эскизу. После уточнения менеджером войдите снова и отправьте вопрос по заявке.',
    G3:'Найдите новую заявку на 50 кружек. Установите 25 000 руб., 20 рабочих дней и статус «Согласовано».',
    G4:'Откройте заявку на тарелки и её эскиз. Установите «Требует уточнения» и отправьте клиенту вопрос.',
    G5:'Измените базовую цену кружек на 500 руб., тарелок на 650 руб., минимальную партию на 100 шт. Опубликуйте изменения.',
    G6:'Добавьте пиалу с фото, ценой и описанием. Создайте новую запись менеджера.',
    U1:'Найдите кружки в каталоге и откройте карточку.',U2:'Рассчитайте 50 фарфоровых кружек без декора.',U3:'Найдите кружки, рассчитайте стоимость 50 фарфоровых кружек и отправьте заявку.'
  };
  const elapsed=()=>Math.round(performance.now()-start);
  function record(event,detail={}){if(active)active.events.push({time_ms:elapsed(),event,...detail});}
  function render(){
    const e=$('journalTable');e.replaceChildren();if(!runs.length)return;
    const box=document.createElement('div');box.className='table-wrap';const table=document.createElement('table');
    for(const row of [['№','Сценарий','Результат','Время, с','Ошибки','Клики'],...runs.map(r=>[r.id,r.scenario,r.outcome,(r.duration_ms/1000).toFixed(2),r.errors,r.clicks])]){
      const tr=table.insertRow();for(const val of row)tr.insertCell().textContent=val;
    }box.append(table);e.append(box);
  }
  const task=()=>$('taskText').textContent=tasks[$('testScenario').value];
  $('testScenario').onchange=task;task();render();
  $('testStart').onclick=()=>{
    if(active){$('testStatus').textContent='Сначала завершите текущую запись.';return;}
    start=performance.now();active={id:(runs.at(-1)?.id||0)+1,scenario:$('testScenario').value,started_at:new Date().toISOString(),events:[]};
    $('testScenario').disabled=true;record('start');$('testStatus').textContent='Запись начата: '+active.scenario;
  };
  document.addEventListener('project-event',e=>{const {event,...detail}=e.detail;record(event,detail);});
  document.addEventListener('click',e=>{if(!e.target.closest('#testing'))record('click');},true);
  document.addEventListener('invalid',e=>{if(e.target.id)record('invalid',{field:e.target.id});},true);
  document.querySelectorAll('nav a').forEach(a=>a.addEventListener('click',()=>record('navigation',{target:a.hash})));
  function success(r){
    const has=(name,test=()=>true)=>r.events.some(e=>e.event===name&&test(e));
    const mugs=e=>/круж/iu.test(e.product||e.name||'')&&e.material==='Фарфор'&&e.quantity===50&&e.total===25000;
    const found=has('search',e=>e.count>0)&&has('select',e=>/круж/iu.test(e.name));
    const quote=has('calculation',mugs);
    const order=has('order',mugs);
    switch(r.scenario){
      case 'G1':return found&&quote&&order;
      case 'U1':return found;case 'U2':return quote;case 'U3':return found&&quote&&order;
      case 'G2':return r.events.some(e=>e.event==='custom_order'&&/тарел/iu.test(e.product)&&e.quantity===100&&e.attachment&&has('view_order',x=>x.id===e.id&&x.status==='Требует уточнения')&&has('customer_message',x=>x.id===e.id&&x.status==='Требует уточнения'));
      case 'G3':return has('manager_filter',e=>e.status==='Новая')&&has('manager_save',e=>/круж/iu.test(e.product)&&e.quantity===50&&e.price===25000&&e.days===20&&e.status==='Согласовано');
      case 'G4':return r.events.some(e=>e.event==='manager_save'&&/тарел/iu.test(e.product)&&e.status==='Требует уточнения'&&e.messageSent&&has('attachment_view',x=>x.id===e.id));
      case 'G5':return has('product_save',e=>e.category==='Кружки'&&e.price===500)&&has('product_save',e=>e.category==='Тарелки'&&e.price===650)&&has('terms_save',e=>e.minQty===100);
      case 'G6':return has('product_save',e=>e.created&&e.photo&&/пиал/iu.test(e.name))&&has('user_create',e=>e.role==='manager');
      default:return false;
    }
  }
  function finish(aborted){
    if(!active){$('testStatus').textContent='Нет активной записи.';return;}
    active.outcome=aborted?'Бросил':success(active)?'Успех':'Неуспех';
    active.duration_ms=elapsed();active.errors=active.events.filter(e=>e.event==='invalid').length;active.clicks=active.events.filter(e=>e.event==='click').length;record('finish',{outcome:active.outcome});
    runs.push(active);let note='';try{localStorage.setItem(runKey,JSON.stringify(runs));}catch{note=' Не удалось сохранить в браузере — скачайте JSON.';}
    $('testStatus').textContent=active.scenario+': '+active.outcome+', '+(active.duration_ms/1000).toFixed(2)+' с.'+note;
    active=null;$('testScenario').disabled=false;render();
  }
  $('testFinish').onclick=()=>finish(false);$('testAbort').onclick=()=>finish(true);
  window.exportJournal=()=>({source:'Журнал учебного сайта; технические записи не являются результатами опроса',runs:JSON.parse(JSON.stringify(runs)),surveys:JSON.parse(JSON.stringify(surveys))});
  $('testExport').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(window.exportJournal(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='journal.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const sus=['Я хотел бы пользоваться этой системой часто.','Система излишне сложная.','Системой легко пользоваться.','Мне нужна помощь специалиста.','Функции хорошо согласованы друг с другом.','В системе слишком много несогласованностей.','Большинство людей быстро научатся пользоваться системой.','Система слишком громоздкая в использовании.','Я чувствую себя уверенно при работе с системой.','Мне нужно было многое изучить перед использованием системы.'];
  function question(container,id,title,max){const label=document.createElement('label');label.className='question';label.textContent=title;const s=document.createElement('select');s.id=id;s.required=true;s.innerHTML='<option value="">—</option>'+Array.from({length:max},(_,i)=>'<option>'+(i+1)+'</option>').join('');label.append(s);$(container).append(label);}
  sus.forEach((t,i)=>question('susQuestions','sus'+i,(i+1)+'. '+t,5));
  const other=[['seq','Насколько легко было выполнить задание? (1–7)',7],['umux1','Функции системы отвечают моим требованиям (1–7)',7],['umux2','Системой легко пользоваться (1–7)',7],['csat','Удовлетворённость (1–5)',5]];
  other.forEach(([id,t,n])=>question('otherQuestions',id,t,n));
  $('surveyForm').onsubmit=e=>{
    e.preventDefault();const a=sus.map((_,i)=>Number($('sus'+i).value));const score=a.reduce((s,x,i)=>s+(i%2?5-x:x-1),0)*2.5;
    const item={date:new Date().toISOString(),run_id:runs.at(-1)?.id||null,sus_answers:a,sus:score,...Object.fromEntries(other.map(([id])=>[id,Number($(id).value)]))};
    surveys.push(item);let note='';try{localStorage.setItem(surveyKey,JSON.stringify(surveys));}catch{note=' Не удалось сохранить в браузере — скачайте JSON.';}
    $('surveyResult').textContent=' Анкета записана. SUS: '+score+' из 100.'+note;$('surveyForm').reset();
  };
})();
