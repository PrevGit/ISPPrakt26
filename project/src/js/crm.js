/* Кабинет. Публичный сайт и рабочие разделы используют один документ и одну базу. */
(() => {
  'use strict';
  const db = window.KSP;
  const $ = sel => document.querySelector(sel);
  const app = $('#app'), landing = $('#landing');
  const pages = {requests:'Заявки',clients:'Клиенты',services:'Услуги',reports:'Отчёты',data:'Данные'};
  const roles = {admin:'Администратор',manager:'Менеджер',engineer:'Инженер',viewer:'Наблюдатель'};
  const states = {new:'Новая',work:'В работе',done:'Выполнена',cancelled:'Отменена'};
  const priorities = {high:'Высокий',normal:'Обычный',low:'Низкий'};
  const actions = {work:'Взять в работу',done:'Завершить',cancelled:'Отменить заявку',new:'Вернуть в новые'};
  const createLabel = {requests:'Новая заявка',clients:'Новый клиент',services:'Новая услуга'};
  const editLabel = {requests:'Изменение заявки',clients:'Изменение клиента',services:'Изменение услуги'};
  const paths = {
    requests:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M9 12h6 M9 16h4',
    clients:'M16 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a3.5 3.5 0 0 1 0 7 M18 14q4 1 4 6',
    services:'M4 3h6v6H4z M14 3h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
    reports:'M3 3v18h18 M8 16v-5 M13 16V5 M18 16V8',
    data:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0 M4 6v12a8 3 0 0 0 16 0V6 M4 12a8 3 0 0 0 16 0',
    back:'M20 12H4 M10 6l-6 6 6 6', right:'m9 6 6 6-6 6', plus:'M5 12h14 M12 5v14',
    close:'M6 6l12 12 M18 6 6 18', search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0 M16 16l5 5',
    save:'M12 3v12 M6 9l6 6 6-6 M4 15v5h16v-5', edit:'m4 15 12-12 5 5-12 12-6 1z M13 6l5 5',
    trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
    print:'M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z M17 11h1',
    link:'M5 19 19 5 M6 5h13v13', user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0',
    refresh:'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',upload:'M12 15V3 M6 9l6-6 6 6 M4 15v5h16v-5'
  };
  const icon = key => '<svg aria-hidden="true" class="i" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>';
  const esc = val => String(val ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const options = (map,cur) => Object.entries(map).map(([v,label])=>
    '<option value="'+esc(v)+'" '+(String(cur)===v?'selected':'')+'>'+esc(label)+'</option>').join('');
  const choices = list => Object.fromEntries([...list].sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(x=>[x.id,x.name]));
  const date = (iso,time=false) => new Date(iso).toLocaleDateString('ru-RU',time?
    {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}:undefined);
  const day = iso => {
    const d = new Date(iso);
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const status = s => '<span class="badge '+s+'">'+states[s]+'</span>';
  const priority = p => '<span class="priority '+p+'"><i></i>'+priorities[p]+'</span>';
  const button = (id,title,style='',ic='') => '<button type="button" class="btn '+style+'" id="'+id+'">'+(ic?icon(ic):'')+title+'</button>';
  const link = (tab,id,title) => '<a class="textLink" href="#/'+tab+'/'+esc(id)+'">'+esc(title)+'</a>';
  const pick = (id,label,map,val) => '<select id="'+id+'" aria-label="'+label+'">'+options(map,val)+'</select>';
  const title = (name,buttons='',sub='') => '<div class="pageHead"><div><h1>'+esc(name)+'</h1>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</div><div class="actions">'+buttons+'</div></div>';
  const initFilters = tab => ({q:'',sort:tab==='requests'?'newest':'name',service:'',priority:'',state:'all'});
  const filters = Object.fromEntries(['requests','clients','services'].map(t=>[t,initFilters(t)]));
  let role='admin', page, id, data, fault, timer;
  let from='',to='',reportService='';
  let clients,services;
  const canManage = () => ['admin','manager'].includes(role);
  const canEdit = item => (page==='services'?role==='admin':canManage()) &&
    (!item || page!=='requests' || ['new','work'].includes(item.status));
  function notify(message){
    clearTimeout(timer);
    const el=$('#notice');
    if(!el)return;
    el.textContent=message;
    el.hidden=false;
    timer=setTimeout(()=>el.hidden=true,3500);
  }
  function shell(){
    const nav=Object.entries(pages).map(([key,label])=>'<a href="#/'+key+'" '+(page===key?'aria-current="page"':'')+'>'+icon(key)+label+'</a>').join('');
    app.innerHTML='<aside><a class="brand" href="#home"><img src="img/Vector.svg" alt="">КСП-Автоматика</a>'+
      '<span class="navLabel">Рабочее место</span><nav aria-label="Кабинет">'+nav+'</nav>'+
      '<div class="asideFoot"><a href="#home">'+icon('back')+'На сайт</a></div></aside>'+
      '<div class="workspace"><header class="top"><a href="#home" class="mobileBack">'+icon('back')+'На сайт</a>'+
      '<div class="crumbs">Кабинет '+icon('right')+' <b>'+pages[page]+'</b></div>'+
      '<label class="role">'+icon('user')+'<span>Роль</span>'+pick('role','Роль пользователя',roles,role)+'</label></header>'+
      '<main id="view"></main><footer><span>© КСП-Автоматика</span><a href="#home">К сайту '+icon('link')+'</a></footer></div>'+
      '<dialog id="editor" aria-labelledby="modalHeading"></dialog><div id="notice" role="status" hidden></div>';
    $('#role').onchange=e=>{role=e.target.value;render()};
  }
  function render(){
    const inApp=location.hash.startsWith('#/');
    landing.hidden=inApp;
    app.hidden=!inApp;
    document.body.classList.toggle('inCabinet',inApp);
    if(!inApp){
      app.replaceChildren();
      document.title='КСП-Автоматика — промышленная автоматизация';
      window.dispatchEvent(new Event('ksp-landing'));
      document.getElementById(location.hash.slice(1)||'home')?.scrollIntoView({behavior:'instant'});
      return;
    }
    landing.querySelectorAll('dialog[open]').forEach(d=>d.close());
    const [tab,record]=location.hash.slice(2).split('/');
    page=Object.hasOwn(pages,tab)?tab:'requests';
    id=record||'';
    document.title=pages[page]+' · КСП-Автоматика';
    shell();
    fault=null;
    try{data=db.read()}catch(e){data=null;fault=e}
    if(!data){
      $('#view').innerHTML=title('Ошибка хранилища')+'<div class="alert">'+esc(fault.message)+'</div>'+
        (role==='admin'&&fault.code==='CORRUPT'?storagePanel():'<p>Проверьте доступ к локальному хранилищу браузера. Восстановление базы доступно администратору.</p>')+
        button('retry','Проверить снова','','refresh');
      $('#retry').onclick=render;
      bindStorage();
      return;
    }
    clients=new Map(data.clients.map(x=>[x.id,x]));
    services=new Map(data.services.map(x=>[x.id,x]));
    if(page==='reports') reports();
    else if(page==='data') storage();
    else if(id) detail(data[page].find(x=>x.id===id));
    else list();
  }
  function go(hash,message){
    if(location.hash===hash){render();notify(message);return}
    window.addEventListener('hashchange',()=>notify(message),{once:true});
    location.hash=hash;
  }
  window.addEventListener('hashchange',()=>{render();if(!app.hidden)window.scrollTo(0,0)});
  window.addEventListener('storage',e=>{
    if(e.key!==db.key&&e.key!==null)return;
    if($('#editor')?.open || $('#consult')?.open)return;
    render();
  });


  // Реестры. Поиск учитывает поля связанных записей.
  function list(){
    const f=filters[page], isReq=page==='requests', isClient=page==='clients';
    if(!services.has(f.service))f.service='';
    const sorters=isReq?{newest:'Сначала новые',oldest:'Сначала старые',priority:'По приоритету'}:
      {name:'По названию А–Я',reverse:'По названию Я–А',count:'По числу заявок'};
    const placeholder=isReq?'Номер, тема, клиент, инженер…':isClient?'Организация, имя, телефон, почта…':'Название или описание…';
    const tabs=isReq?'<div class="tabs">'+Object.entries({all:'Все',new:'Новые',work:'В работе',done:'Выполненные',cancelled:'Отменённые'}).map(([k,v])=>
      '<button data-status="'+k+'" aria-pressed="'+(f.state===k)+'">'+v+' <span>'+data.requests.filter(r=>k==='all'||r.status===k).length+'</span></button>').join('')+'</div>':'';
    $('#view').innerHTML=title(pages[page],canEdit()?button('create',createLabel[page],'primary','plus'):'')+
      '<section class="panel registry">'+tabs+'<div class="filters"><label class="search">'+icon('search')+
      '<input type="search" aria-label="Поиск" id="query" placeholder="'+placeholder+'" value="'+esc(f.q)+'"></label>'+
      (isReq?pick('serviceFilter','Услуга',{'':'Все услуги',...choices(data.services)},f.service)+
      pick('priorityFilter','Приоритет',{'':'Все приоритеты',...priorities},f.priority):'')+
      pick('sort','Сортировка',sorters,f.sort)+'</div><div id="results"></div></section>';
    if($('#create'))$('#create').onclick=()=>editor();
    $('#query').oninput=e=>{f.q=e.target.value;results()};
    for(const [key,field] of Object.entries({serviceFilter:'service',priorityFilter:'priority',sort:'sort'})){
      if($('#'+key))$('#'+key).onchange=e=>{f[field]=e.target.value;results()};
    }
    app.querySelectorAll('[data-status]').forEach(btn=>btn.onclick=()=>{
      f.state=btn.dataset.status;
      app.querySelectorAll('[data-status]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
      results();
    });
    results();
  }
  const related = (tab,key) => data.requests.filter(r=>(tab==='clients'?r.clientId:r.serviceId)===key);
  function results(){
    const f=filters[page],isReq=page==='requests',isClient=page==='clients';
    const headers=isReq?['Заявка','Клиент','Статус','Приоритет','Исполнитель','Создана']:
      isClient?['Организация','Контактное лицо','Телефон','Электронная почта','Заявок']:['Услуга','Описание','Заявок'];
    const normalize=s=>s.toLowerCase().replaceAll('ё','е').trim();
    const q=normalize(f.q);
    const rows=data[page].filter(x=>{
      if(isReq && ((f.service&&x.serviceId!==f.service)||(f.priority&&x.priority!==f.priority)||
        (f.state!=='all'&&x.status!==f.state)))return false;
      const fields=isReq?['№'+x.number,x.subject,x.details,x.assignee,clients.get(x.clientId).name,services.get(x.serviceId).name]:
        [x.name,x.description,x.contact,x.phone,x.email];
      return normalize(fields.join(' ')).includes(q);
    });
    const rank={high:0,normal:1,low:2};
    rows.sort((a,b)=>{
      if(f.sort==='oldest')return a.number-b.number;
      if(f.sort==='newest')return b.number-a.number;
      if(f.sort==='priority')return rank[a.priority]-rank[b.priority]||b.number-a.number;
      const diff=a.name.localeCompare(b.name,'ru');
      if(f.sort==='count')return related(page,b.id).length-related(page,a.id).length||diff;
      return f.sort==='reverse'?-diff:diff;
    });
    const body=rows.map(x=>{
      const cells=isReq?[link(page,x.id,'№'+x.number+' · '+x.subject)+'<small>'+esc(services.get(x.serviceId).name)+'</small>',
        esc(clients.get(x.clientId).name),status(x.status),priority(x.priority),esc(x.assignee||'Не назначен'),date(x.createdAt)]:
        [link(page,x.id,x.name),...(isClient?[esc(x.contact),esc(x.phone),esc(x.email)]:[esc(x.description)]),related(page,x.id).length];
      return '<tr data-id="'+esc(x.id)+'">'+cells.map((v,i)=>'<td data-label="'+headers[i]+'">'+v+'</td>').join('')+'</tr>';
    }).join('');
    const clear=f.q||f.priority||f.service||f.state!=='all'||f.sort!==initFilters(page).sort;
    $('#results').innerHTML='<div class="resultInfo"><span>Показано '+rows.length+' из '+data[page].length+'</span>'+
      '<button id="clearFilters" '+(!clear?'hidden':'')+'>Сбросить фильтры</button></div>'+
      (body?'<table class="'+page+'"><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+body+'</tbody></table>':'<div class="empty">'+icon('search')+
      '<h2>'+(clear?'Ничего не найдено':'Список пуст')+'</h2><p>'+(clear?'Измените запрос или сбросьте фильтры.':'Здесь появятся добавленные записи.')+'</p></div>');
    $('#clearFilters').onclick=()=>{filters[page]=initFilters(page);list()};
    app.querySelectorAll('tr[data-id]').forEach(row=>row.onclick=e=>{
      if(!e.target.closest('a') && !window.getSelection().toString())location.hash='#/'+page+'/'+row.dataset.id;
    });
  }
  function detail(item){
    const req=page==='requests',isClient=page==='clients';
    const back='<a class="back" href="#/'+page+'">'+icon('back')+pages[page]+'</a>';
    if(!item){$('#view').innerHTML=back+title('Запись не найдена')+'<p>Запись удалена или ссылка устарела.</p>';return}
    const tools=(canEdit(item)?button('edit','Изменить','','edit'):'')+(role==='admin'?button('delete','Удалить','danger','trash'):'');
    const kv=(k,v)=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>';
    let content='';
    if(req){
      const client=clients.get(item.clientId),service=services.get(item.serviceId);
      const next=[];
      if(item.status==='new'&&item.assignee&&role!=='viewer')next.push('work');
      if(item.status==='work'&&role!=='viewer')next.push('done');
      if(['new','work'].includes(item.status)&&canManage())next.push('cancelled');
      if(item.status==='cancelled'&&role==='admin')next.push('new');
      const tip=!item.assignee&&item.status==='new'&&role!=='viewer'?
        '<p class="hint">'+(canManage()?'Чтобы начать работу, нажмите «Изменить» и назначьте инженера.':'Заявка ожидает назначения инженера менеджером.')+'</p>':'';
      const moves=next.map(s=>'<button class="btn '+(s==='cancelled'?'danger':'primary')+'" data-move="'+s+'">'+actions[s]+'</button>').join('');
      content='<div class="detailGrid"><div><section class="panel block"><div class="line">'+status(item.status)+priority(item.priority)+'</div>'+
        '<h2 class="subject">'+esc(item.subject)+'</h2><p class="pre">'+esc(item.details)+'</p>'+
        '<dl>'+kv('Услуга',link('services',service.id,service.name))+kv('Инженер',esc(item.assignee||'Не назначен'))+'</dl>'+
        tip+(moves?'<div class="actions">'+moves+'</div>':'')+'</section>'+
        '<section class="panel block"><h2>История заявки</h2><ol id="history">'+[...item.history].reverse().map(h=>
          '<li><span>'+date(h.at,true)+' · '+esc(h.actor)+'</span><p class="pre">'+esc(h.text)+'</p></li>').join('')+'</ol></section></div>'+
        '<div><section class="panel block"><h2>Клиент</h2><dl class="vertical">'+kv('Организация',link('clients',client.id,client.name))+
        kv('Контактное лицо',esc(client.contact))+kv('Телефон',esc(client.phone))+kv('Электронная почта',esc(client.email))+
        '</dl></section><section class="panel block"><h2>Сроки</h2><dl class="vertical">'+kv('Создана',date(item.createdAt,true))+
        kv('Обновлена',date(item.updatedAt,true))+'</dl></section></div></div>';
    }else{
      const items=related(page,item.id).sort((a,b)=>b.number-a.number);
      content='<section class="panel block">'+(isClient?'<dl>'+kv('Контактное лицо',esc(item.contact))+kv('Телефон',esc(item.phone))+
        kv('Электронная почта',esc(item.email))+'</dl>':'<p class="pre">'+esc(item.description)+'</p>')+'</section>'+
        '<section class="panel block"><h2>Связанные заявки · '+items.length+'</h2>'+
        (items.map(r=>'<div class="linked">'+link('requests',r.id,'№'+r.number+' · '+r.subject)+status(r.status)+'</div>').join('')||
        '<p>Заявок пока нет.</p>')+'</section>';
    }
    $('#view').innerHTML=back+title(req?'Заявка №'+item.number:item.name,tools)+content;
    if($('#edit'))$('#edit').onclick=()=>editor(item);
    if($('#delete'))$('#delete').onclick=()=>confirmBox('Удалить запись?','Будет удалена запись «'+(req?'Заявка №'+item.number:item.name)+'». Отменить удаление нельзя.','Удалить',()=>{
      db.remove(role,page,item.id,data.revision);
      go('#/'+page,'Запись удалена');
    });
    app.querySelectorAll('[data-move]').forEach(btn=>btn.onclick=()=>move(item,btn.dataset.move));
  }

  // Формы используют один модальный диалог с нативной навигацией с клавиатуры.
  function modal(heading,body,ok,commit,danger=false){
    const dialog=$('#editor');
    dialog.innerHTML='<form><header><h2 id="modalHeading">'+esc(heading)+'</h2>'+
      '<button data-close type="button" aria-label="Закрыть">'+icon('close')+'</button></header>'+
      '<div class="formBody">'+body+'<div id="formError" role="alert" hidden></div></div>'+
      '<div class="modalActions"><button type="button" class="btn" data-close>Закрыть</button>'+
      '<button type="submit" class="btn '+(danger?'destructive':'primary')+'">'+esc(ok)+'</button></div></form>';
    dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
    dialog.querySelector('form').onsubmit=e=>{
      e.preventDefault();
      try{
        commit(Object.fromEntries(new FormData(e.target)));
        dialog.close();
      }catch(err){
        const msg=$('#formError');
        msg.hidden=false;
        msg.textContent=err.message;
        msg.scrollIntoView({block:'nearest'});
      }
    };
    dialog.onclose=()=>{
      if(dialog.isConnected && !dialog.open){
        try{if(db.read().revision!==data?.revision)render()}catch{}
      }
    };
    dialog.showModal();
  }
  function confirmBox(heading,question,ok,commit){
    modal(heading,'<p>'+esc(question)+'</p>',ok,commit,true);
  }
  function editor(item){
    const v=item||{};
    const input=(key,label,min,max,type='text',hint='')=>'<label>'+label+'<input type="'+type+'" name="'+key+
      '" required minlength="'+min+'" maxlength="'+max+'" placeholder="'+hint+'" value="'+esc(v[key])+'"></label>';
    const area=(key,label,max)=>'<label>'+label+'<textarea rows="4" name="'+key+'" required minlength="5" maxlength="'+max+'">'+esc(v[key])+'</textarea></label>';
    const select=(key,label,values,def='')=>'<label>'+label+'<select name="'+key+'" '+(key==='assignee'?'':'required')+'>'+
      options(values,v[key]??def)+'</select></label>';
    let body;
    if(page==='clients'){
      body=input('name','Организация',2,100)+input('contact','Контактное лицо',2,80)+
        input('phone','Телефон',11,32,'tel','+7 (000) 000-00-00')+input('email','Электронная почта',5,120,'email','mail@example.com');
    }else if(page==='services'){
      body=input('name','Название услуги',2,80)+area('description','Описание услуги',300);
    }else{
      if(!clients.size||!services.size){
        const target=!clients.size?'clients':'services';
        modal('Не хватает данных','<p>Для заявки нужны клиент и услуга. Сначала заполните раздел «'+pages[target]+'».</p>',pages[target],()=>location.hash='#/'+target);
        return;
      }
      body=select('clientId','Клиент',{'':'Выберите организацию',...choices(data.clients)})+
        select('serviceId','Услуга',{'':'Выберите услугу',...choices(data.services)})+
        input('subject','Тема',3,120)+area('details','Описание задачи',2000)+
        '<div class="pair">'+select('priority','Приоритет',priorities,'normal')+
        select('assignee','Инженер',{'':'Не назначен',...Object.fromEntries(db.engineers.map(n=>[n,n]))})+'</div>';
    }
    modal(item?editLabel[page]:createLabel[page],body,'Сохранить',fields=>{
      if(item)fields.id=item.id;
      const saved=db.save(role,page,fields,data.revision);
      go('#/'+page+'/'+saved.id,'Изменения сохранены');
    });
  }
  function move(item,target){
    const required=target==='done'||target==='cancelled';
    const label=target==='done'?'Результат работ':target==='cancelled'?'Причина отмены':'Комментарий (необязательно)';
    modal(actions[target]+' · №'+item.number,
      '<p>'+esc(item.subject)+'</p><label>'+label+'<textarea rows="4" name="comment" maxlength="1000" '+
      (required?'required minlength="3"':'')+'></textarea></label>',actions[target],fields=>{
        db.move(role,item.id,target,fields.comment,data.revision);
        render();
        notify('Статус изменён');
      },target==='cancelled');
  }

  function download(name,type,content){
    const url=URL.createObjectURL(new Blob([content],{type}));
    const anchor=document.createElement('a');
    anchor.download=name;
    anchor.href=url;
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function reports(){
    if(!services.has(reportService))reportService='';
    $('#view').innerHTML=title('Отчёты',button('print','Печать','','print')+button('csv','Скачать CSV','primary','save'),
      'Период учитывает дату создания заявки. Статус берётся на момент просмотра.')+
      '<div class="panel period"><label>С даты<input id="from" type="date" value="'+from+'"></label>'+
      '<label>По дату включительно<input id="to" type="date" value="'+to+'"></label><label>Услуга'+
      pick('reportService','Услуга',{'':'Все услуги',...choices(data.services)},reportService)+'</label>'+
      button('clearPeriod','Сбросить')+'</div><div id="summary"></div>';
    $('#clearPeriod').onclick=()=>{from=to=reportService='';reports()};
    $('#print').onclick=()=>window.print();
    for(const key of ['from','to','reportService'])$('#'+key).onchange=summarize;
    summarize();
  }
  function summarize(){
    from=$('#from').value;
    to=$('#to').value;
    reportService=$('#reportService').value;
    const invalid=from&&to&&to<from;
    $('#csv').disabled=$('#print').disabled=!!invalid;
    const el=$('#summary');
    if(invalid){el.innerHTML='<p class="alert" role="alert">Конец периода не может быть раньше начала.</p>';return}
    const rows=data.requests.filter(r=>(!from||day(r.createdAt)>=from)&&(!to||day(r.createdAt)<=to)&&(!reportService||r.serviceId===reportService));
    const total=rows.length;
    const counts=Object.fromEntries(Object.keys(states).map(k=>[k,rows.filter(r=>r.status===k).length]));
    const fraction=total?Math.round(counts.done/total*100)+'%':'—';
    const metrics=[['Всего заявок',total],['Открыто',counts.new+counts.work],['Выполнено',counts.done],['Доля выполненных',fraction]];
    const bars=(label,stats)=>'<section class="panel block"><h2>'+label+'</h2>'+stats.map(([name,count])=>
      '<div class="bar"><span>'+esc(name)+'</span><b>'+count+'</b><div><i style="width:'+(total?count/total*100:0)+'%"></i></div></div>').join('')+'</section>';
    el.innerHTML='<div class="metrics">'+metrics.map(([k,v],i)=>'<div class="panel"><span>'+k+'</span><strong '+(!i?'id="total"':'')+'>'+v+'</strong></div>').join('')+'</div>'+
      (total?'<div class="chartGrid">'+bars('По статусам',Object.entries(states).map(([k,v])=>[v,counts[k]]))+
      bars('По услугам',data.services.filter(s=>!reportService||reportService===s.id).map(s=>[s.name,rows.filter(r=>r.serviceId===s.id).length]).sort((a,b)=>b[1]-a[1]))+
      '</div><section class="panel block"><h2>Загрузка инженеров</h2><table><thead><tr><th>Исполнитель</th><th>Новые</th><th>В работе</th><th>Выполнено</th><th>Отменено</th></tr></thead><tbody>'+
      [...db.engineers,''].map(n=>'<tr><td>'+esc(n||'Не назначен')+'</td>'+Object.keys(states).map(k=>'<td>'+rows.filter(r=>r.assignee===n&&r.status===k).length+'</td>').join('')+'</tr>').join('')+
      '</tbody></table></section>':'<div class="panel empty">За выбранный период заявок нет.</div>')+
      '<p class="help">Открытые заявки включают новые и взятые в работу. Доля выполненных рассчитана от всех заявок выборки с округлением до целого процента. В CSV выгружается список заявок выборки.</p>';
    $('#csv').disabled=!total;
    $('#csv').onclick=()=>{
      // Не позволяем табличному редактору интерпретировать текст как формулу.
      const quote=x=>'"'+(/^[\s]*[=+@-]/.test(String(x))?"'":'')+String(x).replaceAll('"','""')+'"';
      const lines=[['Номер','Дата создания','Клиент','Услуга','Тема','Статус','Приоритет','Исполнитель'],
        ...rows.map(r=>[r.number,date(r.createdAt,true),clients.get(r.clientId).name,services.get(r.serviceId).name,
          r.subject,states[r.status],priorities[r.priority],r.assignee||'Не назначен'])];
      download('ksp-report.csv','text/csv;charset=utf-8','\uFEFF'+lines.map(l=>l.map(quote).join(';')).join('\r\n'));
    };
  }
  function storagePanel(){
    return '<section class="panel block"><h2>Резервная копия</h2>'+
      '<p>JSON хранит все записи и историю. При восстановлении текущая база будет заменена после проверки файла.</p>'+
      '<div class="actions">'+(data?button('backup','Скачать JSON','primary','save'):'')+
      button('choose','Восстановить из файла','','upload')+'<input type="file" id="restore" accept=".json,application/json" hidden></div></section>'+
      '<section class="panel block"><h2>Начальное заполнение</h2><p>При сбросе текущие записи будут заменены исходными.</p>'+
      button('reset','Вернуть демоданные','danger','refresh')+'</section>';
  }
  function bindStorage(){
    if(!$('#reset'))return;
    if($('#backup'))$('#backup').onclick=()=>download('ksp-backup-'+day(Date.now())+'.json','application/json',JSON.stringify(data,null,2));
    $('#choose').onclick=()=>$('#restore').click();
    $('#restore').onchange=async e=>{
      const file=e.target.files[0],revision=data?.revision??null;
      e.target.value='';
      if(!file)return;
      try{
        const text=await file.text();
        if(!e.target.isConnected)return;
        confirmBox('Восстановить базу?', 'Все записи будут заменены данными из файла «'+file.name+'».','Восстановить',()=>{
          db.restore(role,text,revision);afterReplace('База восстановлена');
        });
      }catch{notify('Не удалось прочитать файл. Выберите другой файл JSON.')}
    };
    $('#reset').onclick=()=>confirmBox('Вернуть демоданные?', 'Изменения будут потеряны. Сохраните резервную копию перед сбросом.', 'Вернуть демоданные',()=>{
      db.reset(role,data?.revision??null);afterReplace('Демоданные загружены');
    });
  }
  function afterReplace(message){
    for(const k of Object.keys(filters))filters[k]=initFilters(k);
    from=to=reportService='';
    render();
    notify(message);
  }
  function storage(){
    $('#view').innerHTML=title('Данные','','Для переноса базы в другой браузер или папку используйте резервную копию.')+
      '<section class="panel block"><h2>Локальная база</h2><p>Клиентов — '+data.clients.length+' · услуг — '+data.services.length+
      ' · заявок — '+data.requests.length+'. Версия записи — '+data.revision+'.</p>'+
      '<p>Данные хранятся в localStorage. Очистка данных браузера удалит записи. Используйте вымышленные контакты. Переключатель ролей показывает доступные действия и не заменяет авторизацию.</p></section>'+
      (role==='admin'?storagePanel():'<p>Резервное копирование и восстановление доступны администратору.</p>');
    bindStorage();
  }
  render();
})();
