/* Calendar for Золотая роща. Only the public city name and year-month go to the server. */
(() => {
  'use strict';
  const by = id => document.getElementById('vc-' + id);
  const places = window.vcPlaces;
  let archive = window.vcArchive || {}, snapshot;
  // Download the local calendar only if the live feed is unavailable or slow.
  function loadSnapshot(){
    if(archive.months)return Promise.resolve();
    if(!snapshot)snapshot=new Promise(resolve=>{
      const script=document.createElement('script');
      script.src='calendar-static.js';
      script.onload=()=>{archive=window.vcArchive || {};resolve()};
      script.onerror=()=>{snapshot=null;resolve()};
      document.head.append(script);
    });
    return snapshot;
  }
  const dataKey = 'guru.vcalendar.city';
  const supported = !staticFeeds && /^https?:$/.test(location.protocol);
  const getPlace = slug => places.find(place => place.slug === slug);
  const timeZone = zone => ({'Asia/Calcutta':'Asia/Kolkata','Europe/Kiev':'Europe/Kyiv'}[zone] || zone);
  const zone = timeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const lower = text => text.toLowerCase().replace(/ё/g,'е').replace(/[\s.'\-–\u0301]/g,'');
  const cities = [...places].sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  const storageRead = () => { try {return getPlace(localStorage.getItem(dataKey))} catch {return null} };
  const save = slug => { try {slug ? localStorage.setItem(dataKey,slug) : localStorage.removeItem(dataKey)} catch {} };
  const deviceCity = places.find(x=>lower(x.slug)===lower(zone.split('/').pop().replaceAll('_',' '))) ||
    getPlace({'Asia/Kolkata':'Kolkata W. Bengal','Europe/Kyiv':'Kiev','Asia/Tbilisi':'Tbilisi','Asia/Tashkent':'Tashkent'}[zone]) ||
    places.find(x=>timeZone(x.zone)===zone);
  const localDay = (city,date=new Date()) => {
    const parts = new Intl.DateTimeFormat('en-GB',{timeZone:city.zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
    const part = name => parts.find(x=>x.type===name).value;
    return [part('year'),part('month'),part('day')].join('-');
  };
  const dayAfter = iso => new Date(Date.parse(iso+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  const monthAfter = key => new Date(Date.UTC(+key.slice(0,4),+key.slice(5),1)).toISOString().slice(0,7);
  const pretty = (date,options={day:'numeric',month:'long'}) =>
    new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',...options}).format(new Date(date+'T12:00:00Z'));
  const source = (city,key) => 'https://vcalendar.ru/'+encodeURIComponent(city.slug)+'/'+key.slice(0,4)+'/'+Number(key.slice(5))+'/';
  const create = (tag,text,cls) => {
    const item=document.createElement(tag);
    if(text) item.textContent=text;
    if(cls) item.className=cls;
    return item;
  };
  let current, activeDate, serial=0, controller, locating=0, lastCheck=0;

  async function load(city,key,signal) {
    if(supported) {
      const timeout = setTimeout(()=>signal.abort(),12500);
      try {
        const path = new URL('./api/vcalendar', location.href);
        path.search=new URLSearchParams({city:city.slug,month:key});
        const response=await fetch(path,{signal:signal.signal,cache:'no-store',credentials:'omit'});
        if(!response.ok) throw new Error('calendar unavailable');
        const result=await response.json();
        if(result.city!==city.slug || result.month!==key || !Array.isArray(result.items) ||
           !result.items.every(row=>row[0].startsWith(key+'-') && typeof row[2]==='string')) throw new Error('invalid calendar');
        return {items:result.items,offline:false};
      } catch {
        // Only fall back to a checked snapshot for the same city and month.
      } finally {clearTimeout(timeout)}
    }
    await loadSnapshot();
    return {items:archive.months?.[key]?.[city.slug] || [],offline:true};
  }

  function display(rows,day,offline,missing=false) {
    const fast = rows.find(row=> row[1]===1 && /экадаш|махадвадаш/i.test(row[2]));
    const opening = fast && rows.find(row=>row[0]===dayAfter(fast[0]) && row[1]===7);
    by('break').replaceChildren();
    by('when').textContent='';
    by('kicker').textContent='Ближайший пост';
    if(fast) {
      const [date,,label] = fast;
      by('kicker').textContent=date===day?'Сегодня пост':/махадвадаш/i.test(label)?label.split(':')[0]:'Ближайший пост';
      by('fast').textContent=label.replace(/^.*пост на\s+/i,'');
      by('when').textContent=pretty(date)+' · '+pretty(date,{weekday:'long'});
      if(opening) {
        const times=opening[2].replace(/^Прервать пост\s*/i,'').replace(/ - /g,' – ');
        by('break').append(create('b','Выход из поста'),create('span',pretty(opening[0])+' · '+times));
      } else {
        by('break').textContent='Время выхода уточните в календаре города.';
      }
    } else {
      by('kicker').textContent=rows.length?'Календарь на сегодня':'Вайшнавский календарь';
      by('fast').textContent=pretty(day);
      by('when').textContent=pretty(day,{weekday:'long'});
    }

    const days = new Map();
    for(const [date,kind,label] of rows){
      if(fast && date===fast[0] && kind===1) continue;
      if(opening && date===opening[0] && kind===7) continue;
      if(!days.has(date)) days.set(date,[]);
      days.get(date).push(label);
    }
    const list=by('days');
    list.replaceChildren();
    for(const [date,labels] of [...days].slice(0,3)){
      const entry=create('div','','vc-entry');
      const badge=create('time',String(+date.slice(-2)));
      badge.dateTime=date;
      badge.setAttribute('aria-label',pretty(date));
      badge.append(create('span',pretty(date,{month:'short'}).replace(/\.$/,'')));
      const main=create('div','','vc-entry-main');
      main.append(create('div',labels[0]));
      if(labels.length>1){
        const more=create('div');
        more.hidden=true;
        more.id='vc-extra-'+date;
        labels.slice(1).forEach(label=>more.append(create('div',label)));
        const button=create('button','','vc-expand');
        button.type='button';
        button.setAttribute('aria-controls',more.id);
        const update=()=>{
          button.setAttribute('aria-expanded',String(!more.hidden));
          button.textContent=more.hidden?'Ещё '+(labels.length-1)+' '+(labels.length===2?'событие':labels.length<=5?'события':'событий'):'Свернуть';
        };
        button.addEventListener('click',()=>{more.hidden=!more.hidden;update()});
        update();
        main.append(more,button);
      }
      entry.append(badge,main);
      list.append(entry);
    }
    if(!days.size) list.textContent=missing?'Не удалось получить события для этого города. Откройте календарь по ссылке ниже.':'Ближайшие даты смотрите в календаре города.';
    by('status').textContent=missing?'Часть дат недоступна':offline?'Сохранено '+pretty(archive.checked?.[current.slug] || archive.saved,{dateStyle:'short'}):'Местное время';
    const month=(rows[0]?.[0] || day).slice(0,7);
    by('source').href=source(current,month);
  }

  async function show(city, message) {
    current=city;
    const id=++serial;
    controller?.abort();
    const request=new AbortController();
    controller=request;
    const day=activeDate=localDay(city);
    const key=day.slice(0,7);
    lastCheck=Date.now();
    by('place').textContent=city.name;
    by('choose').setAttribute('aria-label','Выбрать город. Сейчас '+city.name);
    by('location').textContent=message;
    by('source').href=source(city,key);
    by('content').setAttribute('aria-busy','true');
    const upcoming=rows=>rows.filter(r=>r[0]>=day);
    const enough=rows=>rows.some(r=>r[1]===1 && /экадаш|махадвадаш/i.test(r[2])) &&
      rows.some(r=>r[1]===7) && new Set(rows.filter(r=>r[1]!==1&&r[1]!==7).map(r=>r[0])).size>=3;
    const savedRows=()=>upcoming([...(archive.months?.[key]?.[city.slug]||[]),...(archive.months?.[monthAfter(key)]?.[city.slug]||[])]);
    const seed=savedRows();
    if(seed.length) display(seed,day,true);
    else {
      by('kicker').textContent='Календарь';
      by('fast').textContent=pretty(day);
      for(const field of ['break','when','days','status']) by(field).replaceChildren();
      by('days').textContent='Загружаем события…';
    }
    // A late fallback must never replace a newer answer or a different city.
    let pending=true;
    const delayed=!seed.length && supported ? setTimeout(async()=>{
      if(id!==serial)return;
      await loadSnapshot();
      if(pending && id===serial){
        const cached=savedRows();
        if(cached.length)display(cached,day,true);
      }
    },1400):null;
    let {items,offline}=await load(city,key,request);
    if(id!==serial)return;
    let rows=upcoming(items);
    let missing=!items.length;
    if(!missing && !enough(rows)){
      const next=await load(city,monthAfter(key),request);
      if(id!==serial)return;
      rows=rows.concat(next.items);
      offline=offline || next.offline;
      missing=!next.items.length;
    }
    pending=false;
    clearTimeout(delayed);
    display(rows,day,offline,missing);
    by('content').setAttribute('aria-busy','false');
  }

  function drawCities(){
    const term=lower(by('query').value);
    const results=by('options');
    results.replaceChildren();
    const filtered=cities.filter(place=>[place.name,place.title,place.slug].some(x=>lower(x).includes(term)));
    const featured=term?[]:[current,deviceCity,getPlace('Moscow'),getPlace('Saint Petersburg'),getPlace('Vrindavan U.P.'),getPlace('Mayapur W. Bengal')];
    for(const city of new Set([...featured.filter(Boolean),...filtered])){
      const option=create('button',city.name+(city===current?'  ✓':''));
      option.type='button';
      if(city===current)option.setAttribute('aria-current','true');
      option.addEventListener('click',()=>{
        ++locating;
        by('locate').disabled=false;
        save(city.slug);
        by('picker').close();
        show(city,'');
      });
      results.append(option);
    }
    if(!filtered.length) results.textContent='Города нет в списке. Попробуйте ближайший населённый пункт или полный список на vcalendar.ru.';
    results.scrollTop=0;
  }
  by('choose').addEventListener('click',()=>{
    by('query').value='';
    drawCities();
    by('picker').showModal();
    by('query').focus();
  });
  document.querySelector('.vc-close').addEventListener('click',()=>by('picker').close());
  by('query').addEventListener('input',drawCities);
  by('query').addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      e.preventDefault();
      by('picker').close();
      return;
    }
    if(e.key==='Enter'||e.key==='ArrowDown'){
      const button=by('options').querySelector('button');
      if(!button)return;
      e.preventDefault();
      if(e.key==='Enter') button.click();
      else button.focus();
    }
  });
  by('picker').addEventListener('click',e=>{
    const rect=by('picker').getBoundingClientRect();
    if(e.target===by('picker')&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))by('picker').close();
  });

  function distance(a,b){
    const rad=Math.PI/180;
    const d=Math.sin((a.latitude-b.lat)*rad/2)**2+
      Math.cos(a.latitude*rad)*Math.cos(b.lat*rad)*Math.sin((a.longitude-b.lon)*rad/2)**2;
    return 12742*Math.asin(Math.min(1,Math.sqrt(d)));
  }
  function locate(){
    const token=++locating;
    by('locate').disabled=true;
    by('location').textContent='Определяем ближайший город…';
    const fail=()=>{
      if(token!==locating)return;
      by('locate').disabled=false;
      by('location').textContent='Геолокация недоступна. Выберите город вручную.';
    };
    if(!navigator.geolocation){fail();return}
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(token!==locating)return;
      by('locate').disabled=false;
      const nearest=places.filter(x=>x.lat!==null).map(city=>({city,km:distance(coords,city)})).sort((a,b)=>a.km-b.km)[0];
      if(nearest.km>65 || coords.accuracy>70000){
        by('location').textContent='Не нашли рядом город из календаря. Выберите город вручную.';
        return;
      }
      save(null);
      show(nearest.city,nearest.km>15?'Ближайший город в календаре · '+Math.round(nearest.km)+' км. Проверьте выбор.':'Город определён по геолокации');
    },fail,{enableHighAccuracy:false,maximumAge:600000,timeout:8500});
  }
  by('locate').addEventListener('click',locate);
  const preferred=storageRead();
  const fallback=preferred || deviceCity || getPlace('Vrindavan U.P.');
  show(fallback,preferred?'':'Чтобы определить точные даты событий, выберите свой город.');
  if(!preferred && navigator.permissions && navigator.geolocation){
    navigator.permissions.query({name:'geolocation'}).then(p=>{
      if(p.state==='granted' && !locating)locate();
    }).catch(()=>{});
  }
  function refresh(){
    if(!document.hidden && (activeDate!==localDay(current) || Date.now()-lastCheck>6*3600000)){
      if(staticFeeds){archive={};snapshot=null}
      show(current,by('location').textContent);
    }
  }
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,60000);
})();

