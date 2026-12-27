'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const v = id => $(id).value;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = n => Number(n).toLocaleString('ru-RU') + ' ₽';
  const key = 'ceramic9-db-v1';
  const sessionKey = 'ceramic9-session-v1';
  const roles = { client:'Клиент', manager:'Менеджер', admin:'Администратор' };
  const extras = {'Фаянс':0,'Фарфор':50,'Шамот':100};
  const img = n => 'layouts/images/'+n+'img.jpg';
  const initial = () => ({
    products: [
      {id:1,name:'Пиалы и миски',category:'Пиалы и миски',price:460,material:'Все материалы',description:'Керамические пиалы и миски ручной работы.',photo:img(2)},
      {id:2,name:'Кружки',category:'Кружки',price:450,material:'Все материалы',description:'Кружки для кофе и чая. Возможен индивидуальный декор.',photo:img(3)},
      {id:3,name:'Чайные пары',category:'Чайные пары',price:850,material:'Все материалы',description:'Чашки с блюдцами для чайных наборов.',photo:img(6)},
      {id:4,name:'Тарелки',category:'Тарелки',price:600,material:'Все материалы',description:'Тарелки по индивидуальному заказу.',photo:img(5)}
    ],
    orders: [
      {id:1,owner:'client',product:'Кружки',material:'Фарфор',quantity:50,total:25000,days:20,status:'Новая',name:'Демо-клиент',email:'demo@example.com',comment:'Без декора',custom:false,messages:[]},
      {id:2,owner:'client',product:'Тарелки',material:'Фарфор',quantity:100,total:0,days:20,status:'Новая',name:'Демо-клиент',email:'demo@example.com',comment:'Изготовление по образцу',custom:true,attachment:{name:'Образец изделия (демо)',src:img(5),type:'image/jpeg'},messages:[]}
    ],
    users:Object.keys(roles).map(login=>({login,password:'1234',role:login,name:roles[login]+' (демо)'})),
    settings:{minQty:50,note:'Срок изготовления — 15–30 рабочих дней. Доставка согласовывается при оформлении.'}, nextProduct:5,nextOrder:3
  });
  function load(k, fallback) { try {const raw=localStorage.getItem(k);return raw===null?fallback:JSON.parse(raw);}catch{return fallback;} }
  function status(id, message, error=false){$(id).textContent=message;$(id).classList.toggle('error',error);}
  let db=load(key,initial());
  let session=load(sessionKey,'client'), calc=null, selectedOrder=null, editedProduct=null;
  const current=()=>db.users.find(u=>u.login===session);
  const role=()=>current()?.role;
  function persist(next,id){try{localStorage.setItem(key,JSON.stringify(next));db=next;return true;}catch(e){status(id,'Не удалось сохранить данные в браузере: '+e.message,true);return false;}}
  const clone=()=>JSON.parse(JSON.stringify(db));
  const emit=(event,detail={})=>document.dispatchEvent(new CustomEvent('project-event',{detail:{event,...detail}}));
  const action=(a,id,label,secondary=false)=>'<button type="button" '+(secondary?'class="secondary" ':'')+'data-action="'+a+'" data-id="'+Number(id)+'">'+esc(label)+'</button>';
  const materialFits=(p,m)=>!m||p.material==='Все материалы'||p.material===m;
  const table=(heads,rows)=>'<div class="table-wrap"><table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  function catalog(log=false) {
    const q=v('query').trim().toLowerCase(), m=v('filterMaterial'), cat=v('filterProduct');
    const results=db.products.filter(p=>(!q||(p.name+' '+p.description+' '+p.category).toLowerCase().includes(q))&&materialFits(p,m)&&(!cat||p.category===cat));
    $('cards').innerHTML=results.map(p=>'<article class="card"><img src="'+esc(p.photo)+'" alt="'+esc(p.name)+'"><h3>'+esc(p.name)+'</h3><p>'+esc(p.material)+'</p><strong>От '+money(p.price)+'</strong><div class="button-row">'+action('details',p.id,'Подробнее',true)+action('choose',p.id,'Рассчитать')+'</div></article>').join('');
    $('searchStatus').textContent='Найдено изделий: '+results.length;
    if(log)emit('search',{material:m,category:cat,count:results.length});
  }
  function productOptions(){
    const old=v('product');$('product').innerHTML=db.products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('');
    if(db.products.some(p=>String(p.id)===old))$('product').value=old;
    $('qty').min=$('customQty').min=db.settings.minQty;
    $('qty').value=Math.max(Number(v('qty'))||0,db.settings.minQty);
    $('customQty').value=Math.max(Number(v('customQty'))||0,db.settings.minQty);
    $('termsText').textContent='Минимальная партия — '+db.settings.minQty+' шт. '+db.settings.note;
    $('portfolioCards').innerHTML=[{name:'Декор и глазурь',photo:img(1)},{name:'Коллекция посуды',photo:img(4)},{name:'Тарелки',photo:img(5)}].map(p=>'<article class="card"><img src="'+p.photo+'" alt="'+p.name+'"><h3>'+p.name+'</h3></article>').join('');
  }
  function invalidate(){calc=null;$('price').textContent='';$('orderSummary').textContent='Сначала рассчитайте стоимость партии.';}
  function switchSession(login){
    try{localStorage.setItem(sessionKey,JSON.stringify(login));}catch{status('accountStatus','Браузер не сохраняет сеанс.',true);}
    session=login;selectedOrder=editedProduct=null;invalidate();$('managerDetail').hidden=true;$('productEditor').hidden=true;
    refresh();emit('login',{role:role()||'guest'});
  }
  function messages(o){return o.messages.length?o.messages.map(m=>'<div class="message"><strong>'+esc(roles[m.role])+':</strong> '+esc(m.text)+'</div>').join(''):'<p class="muted">Сообщений пока нет.</p>';}
  function orderInfo(o){return '<p><strong>Заявка № '+o.id+' — '+esc(o.product)+'</strong></p><p>'+esc(o.material)+', '+o.quantity+' шт. · '+esc(o.status)+'</p><p>Стоимость: '+(o.total?money(o.total):'уточняется')+' · Срок: '+o.days+' раб. дн.</p><p>Комментарий: '+esc(o.comment)+'</p>';}
  function myOrders(){
    if(role()!=='client'){$('ordersInfo').textContent='Войдите как клиент, чтобы увидеть заявки.';$('myOrderList').innerHTML='';return;}
    const list=db.orders.filter(o=>o.owner===session).slice().reverse();$('ordersInfo').textContent='Ваши заявки: '+list.length;
    $('myOrderList').innerHTML=list.map(o=>'<article class="order-card">'+orderInfo(o)+action('view',o.id,'Посмотреть статус',true)+'<h3>Переписка</h3>'+messages(o)+'<form class="askForm" data-id="'+o.id+'"><label>Вопрос менеджеру<textarea required placeholder="Введите вопрос"></textarea></label><button>Отправить вопрос</button></form></article>').join('')||'<p>Список пока пуст.</p>';
  }
  function managerList(){
    const s=v('managerFilterStatus'), q=v('managerQuery').trim().toLowerCase();
    const list=db.orders.filter(o=>(!s||s===o.status)&&(!q||String(o.id)===q||o.product.toLowerCase().includes(q)));
    $('managerList').innerHTML=list.length?table(['№','Изделие','Кол-во','Статус','Действие'],list.map(o=>[o.id,esc(o.product),o.quantity,esc(o.status),action('manage',o.id,'Открыть')])):'<p>Нет подходящих заявок.</p>';
  }
  function managerDetail(o){
    selectedOrder=o.id;$('managerDetail').hidden=false;
    $('managerOrderInfo').innerHTML=orderInfo(o)+'<p>'+esc(o.name)+' · '+esc(o.email)+'</p>'+(o.attachment?'<p>'+esc(o.attachment.name)+' '+action('attachment',o.id,'Посмотреть эскиз',true)+'</p><div id="attachmentPreview" hidden></div>':'')+'<h3>Переписка</h3>'+messages(o);
    $('managerPrice').value=o.total;$('managerDays').value=o.days;$('managerStatus').value=o.status;$('managerMessage').value='';status('managerResult','');
  }
  function adminList(){
    $('adminCatalog').innerHTML=table(['Изделие','Материал','Цена','Действия'],db.products.map(p=>[esc(p.name),esc(p.material),money(p.price),action('edit',p.id,'Изменить')+' '+action('delete',p.id,'Удалить',true)]));
    $('userList').innerHTML=table(['Имя','Логин','Роль'],db.users.map(u=>[esc(u.name),esc(u.login),esc(roles[u.role])]));
    $('minQty').value=db.settings.minQty;$('termsNote').value=db.settings.note;
  }
  function refresh(){
    const r=role();$('sessionLabel').textContent=current()?roles[r]+': '+current().name:'Гость';$('logout').hidden=!current();
    $('clientView').hidden=r==='manager'||r==='admin';$('clientNav').hidden=$('clientView').hidden;
    $('managerView').hidden=r!=='manager';$('adminView').hidden=r!=='admin';
    if(!$('clientView').hidden){catalog();productOptions();myOrders();}
    if(r==='manager')managerList();
    if(r==='admin')adminList();
  }
  function requireClient(id){if(role()!=='client'){status(id,'Для отправки заявки войдите как клиент.',true);return false;}return true;}
  function readFile(file,allowPdf=false){
    return new Promise((resolve,reject)=>{
      if(!file)return resolve(null);
      if(file.size>700*1024)return reject(new Error('Размер файла превышает 700 КБ.'));
      const types=['image/jpeg','image/png','image/webp'];if(allowPdf)types.push('application/pdf');
      if(!types.includes(file.type))return reject(new Error('Недопустимый формат файла.'));
      const reader=new FileReader();reader.onload=()=>resolve({name:file.name,src:reader.result,type:file.type});reader.onerror=()=>reject(new Error('Не удалось прочитать файл.'));reader.readAsDataURL(file);
    });
  }
  function editProduct(p=null){
    editedProduct=p?.id||null;$('productEditor').hidden=false;$('productForm').reset();
    $('editorHeading').textContent=p?'Редактирование изделия':'Новое изделие';
    $('adminProductName').value=p?.name||'';$('adminCategory').value=p?.category||'Пиалы и миски';$('adminPrice').value=p?.price||'';$('adminMaterial').value=p?.material||'Фаянс';$('adminDescription').value=p?.description||'';
    $('photoName').textContent=p?.photo?'Текущее фото сохранится, если не выбрать новое.':'Добавьте фотографию изделия.';status('productResult','');$('productEditor').scrollIntoView();
  }
  $('loginForm').addEventListener('submit',e=>{e.preventDefault();const user=db.users.find(u=>u.login===v('login').trim()&&u.password===v('password'));if(!user)return status('accountStatus','Неверный логин или пароль.',true);switchSession(user.login);$('password').value='';status('accountStatus','Вход выполнен.');});
  document.querySelectorAll('.demoLogin').forEach(b=>b.addEventListener('click',()=>{switchSession(b.dataset.login);status('accountStatus','Выбрана демонстрационная роль.');}));
  $('logout').addEventListener('click',()=>{switchSession(null);status('accountStatus','Вы вышли из системы.');});
  $('searchForm').addEventListener('submit',e=>{e.preventDefault();catalog(true);});
  $('resetSearch').addEventListener('click',()=>{$('searchForm').reset();catalog();$('productDetails').innerHTML='';$('picked').textContent='';});
  $('calcForm').addEventListener('input',invalidate);
  $('calcForm').addEventListener('submit',e=>{
    e.preventDefault();const p=db.products.find(p=>p.id===Number(v('product'))), m=v('material'), q=Number(v('qty'));
    if(!p||!materialFits(p,m))return status('price','Выберите доступное изделие и материал.',true);
    if(!Number.isInteger(q)||q<db.settings.minQty||q>500)return status('price','Проверьте тираж.',true);
    calc={product:p.name,material:m,quantity:q,total:(p.price+extras[m]+Number(v('decor')))*q,days:20};
    const result=money(calc.total)+'; срок — '+calc.days+' рабочих дней.';status('price',result);$('orderSummary').textContent=p.name+', '+m+', '+q+' шт. — '+result;emit('calculation',calc);
  });
  $('orderForm').addEventListener('submit',e=>{
    e.preventDefault();if(!requireClient('confirmation'))return;if(!calc)return status('confirmation','Сначала рассчитайте стоимость.',true);
    const next=clone(), order={id:next.nextOrder++,owner:session,...calc,status:'Новая',name:v('client').trim(),email:v('email'),comment:v('comment'),custom:false,messages:[]};
    next.orders.push(order);if(!persist(next,'confirmation'))return;
    status('confirmation','Заявка № '+order.id+' отправлена. Статус: Новая.');$('orderForm').reset();invalidate();myOrders();emit('order',{id:order.id,product:order.product,material:order.material,quantity:order.quantity,total:order.total});
  });
  $('customForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!requireClient('customStatus'))return;const owner=session;
    const data={product:v('customProduct').trim(),material:v('customMaterial'),quantity:Number(v('customQty')),name:v('customName').trim(),email:v('customEmail'),comment:v('customComment')};
    try{const attachment=await readFile($('customSketch').files[0],true);if(session!==owner||role()!=='client')return;if(!attachment)throw Error('Добавьте эскиз.');if(data.quantity<db.settings.minQty||data.quantity>500)throw Error('Проверьте тираж.');
      const next=clone(), order={id:next.nextOrder++,owner,...data,total:0,days:20,status:'Новая',custom:true,attachment,messages:[]};
      next.orders.push(order);if(!persist(next,'customStatus'))return;
      status('customStatus','Индивидуальная заявка № '+order.id+' отправлена.');$('customForm').reset();productOptions();myOrders();emit('custom_order',{id:order.id,product:order.product,quantity:order.quantity,attachment:true});
    }catch(err){status('customStatus',err.message,true);}
  });
  $('myOrderList').addEventListener('submit',e=>{
    const f=e.target.closest('.askForm');if(!f)return;e.preventDefault();if(role()!=='client')return;
    const next=clone(),o=next.orders.find(o=>o.id===Number(f.dataset.id)&&o.owner===session);if(!o)return;
    const txt=f.querySelector('textarea').value.trim();if(!txt)return;
    o.messages.push({role:'client',text:txt});if(!persist(next,'ordersInfo'))return;
    myOrders();emit('customer_message',{id:o.id,product:o.product,status:o.status,quantity:o.quantity});status('ordersInfo','Вопрос по заявке № '+o.id+' отправлен.');
  });
  $('managerFilter').addEventListener('submit',e=>{e.preventDefault();if(role()==='manager'){managerList();emit('manager_filter',{status:v('managerFilterStatus')});}});
  $('managerForm').addEventListener('submit',e=>{
    e.preventDefault();if(role()!=='manager')return;
    const next=clone(),o=next.orders.find(o=>o.id===selectedOrder);if(!o)return;
    const txt=v('managerMessage').trim();o.total=Number(v('managerPrice'));o.days=Number(v('managerDays'));o.status=v('managerStatus');
    if(txt)o.messages.push({role:'manager',text:txt});
    else o.messages.push({role:'manager',text:'Статус заказа: '+o.status+'.'});
    if(!persist(next,'managerResult'))return;
    managerList();managerDetail(o);status('managerResult','Изменения сохранены. Клиенту доступен обновлённый статус.');emit('manager_save',{id:o.id,product:o.product,quantity:o.quantity,price:o.total,days:o.days,status:o.status,messageSent:!!txt});
  });
  $('addProduct').addEventListener('click',()=>{if(role()==='admin')editProduct();});
  $('productForm').addEventListener('submit',async e=>{
    e.preventDefault();if(role()!=='admin')return;const editor=editedProduct,owner=session;
    const data={name:v('adminProductName').trim(),category:v('adminCategory'),price:Number(v('adminPrice')),material:v('adminMaterial'),description:v('adminDescription').trim()};
    try{const photo=await readFile($('adminPhoto').files[0]);if(role()!=='admin'||session!==owner||editedProduct!==editor)return;
      const next=clone(),old=next.products.find(p=>p.id===editor);if(!photo&&!old)throw Error('Добавьте фото нового изделия.');
      const p={id:old?.id||next.nextProduct++,...data,photo:photo?.src||old.photo};
      if(old)next.products[next.products.indexOf(old)]=p;else next.products.push(p);
      if(!persist(next,'productResult'))return;adminList();editProduct(p);status('productResult','Изделие опубликовано в каталоге.');emit('product_save',{name:p.name,category:p.category,price:p.price,created:!old,photo:!!p.photo});
    }catch(err){status('productResult',err.message,true);}
  });
  $('termsForm').addEventListener('submit',e=>{e.preventDefault();if(role()!=='admin')return;const next=clone();next.settings={minQty:Number(v('minQty')),note:v('termsNote').trim()};if(!persist(next,'termsResult'))return;adminList();status('termsResult','Условия обновлены на сайте.');emit('terms_save',{minQty:next.settings.minQty});});
  $('userForm').addEventListener('submit',e=>{
    e.preventDefault();if(role()!=='admin')return;const login=v('newLogin').trim();if(db.users.some(u=>u.login===login))return status('userResult','Такой логин уже существует.',true);
    const next=clone(),r=v('newRole');next.users.push({login,role:r,name:v('newUserName').trim(),password:v('newPassword')});if(!persist(next,'userResult'))return;adminList();$('userForm').reset();status('userResult','Учётная запись создана.');emit('user_create',{role:r});
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-action]');if(!b)return;const id=Number(b.dataset.id),a=b.dataset.action;
    if(a==='details'||a==='choose'){
      const p=db.products.find(p=>p.id===id);if(!p||$('clientView').hidden)return;emit('select',{id,name:p.name});
      if(a==='details'){$('productDetails').innerHTML='<article class="product-preview"><img class="preview-image" src="'+esc(p.photo)+'" alt="'+esc(p.name)+'"><h3>'+esc(p.name)+'</h3><p>'+esc(p.description)+'</p><p>От '+money(p.price)+'</p>'+action('choose',p.id,'Перейти к калькулятору')+'</article>';}
      else{$('product').value=String(id);if(v('filterMaterial')&&materialFits(p,v('filterMaterial')))$('material').value=v('filterMaterial');else if(p.material!=='Все материалы')$('material').value=p.material;invalidate();$('picked').textContent='Выбрано: '+p.name;$('calc').scrollIntoView();}
    }else if(a==='view'&&role()==='client'){
      const o=db.orders.find(o=>o.id===id&&o.owner===session);if(o){status('ordersInfo','Заявка № '+id+': '+o.status);emit('view_order',{id,status:o.status,product:o.product,quantity:o.quantity});}
    }else if(a==='manage'&&role()==='manager'){
      const o=db.orders.find(o=>o.id===id);if(o){managerDetail(o);$('managerDetail').scrollIntoView();emit('manager_open',{id});}
    }else if(a==='attachment'&&role()==='manager'){
      const o=db.orders.find(o=>o.id===id);if(!o?.attachment)return;const p=$('attachmentPreview');p.hidden=false;
      p.innerHTML=o.attachment.type.startsWith('image/')?'<img class="preview-image" src="'+esc(o.attachment.src)+'" alt="Эскиз">':'<a class="button" download="'+esc(o.attachment.name)+'" href="'+esc(o.attachment.src)+'">Скачать PDF</a>';emit('attachment_view',{id});
    }else if(a==='edit'&&role()==='admin')editProduct(db.products.find(p=>p.id===id));
    else if(a==='delete'&&role()==='admin'&&confirm('Удалить изделие из каталога?')){
      const next=clone();next.products=next.products.filter(p=>p.id!==id);if(persist(next,'termsResult')){adminList();$('productEditor').hidden=true;}
    }
  });
  $('resetData').addEventListener('click',()=>{if(confirm('Удалить все изменения, заявки и результаты тестов в этом браузере?')){[key,sessionKey,'ceramic9-runs-v1','ceramic9-surveys-v1'].forEach(k=>localStorage.removeItem(k));location.reload();}});
  refresh();
})();
