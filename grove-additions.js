/* Дополнения к «Золотой роще». Все записи запускаются только по нажатию. */
// Воспоминания. Отсчёт начинается, когда блок появляется в поле зрения.
(() => {
  'use strict';
  const section = document.getElementById('memory');
  const windowBox = section?.querySelector('.memory-window');
  if (!windowBox) return;
  const slides = [...windowBox.querySelectorAll('.memory-slide')];
  if (slides.length < 2) return;
  const controls = section.querySelector('.memory-controls');
  const toggle = controls.querySelector('.memory-toggle');
  const dots = controls.querySelector('.memory-dots');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0, timer, touch = null;
  let paused = reduced.matches, visible = false, hovering = false;

  const buttons = slides.map((slide, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.setAttribute('aria-label', 'Цитата ' + (i + 1) + ' — ' + slide.querySelector('cite').textContent);
    dot.setAttribute('aria-current', String(i === index));
    dot.addEventListener('click', () => select(i, Math.sign(i - index)));
    dots.append(dot);
    return dot;
  });

  function schedule(transition = 0) {
    clearTimeout(timer);
    if (paused || !visible || document.hidden || hovering || touch) return;
    const readingTime = Number(slides[index].dataset.seconds) * 1000;
    timer = setTimeout(() => step(1), readingTime + transition);
  }
  function select(next, direction) {
    if (next === index) { schedule(); return; }
    const from = slides[index], to = slides[next];
    windowBox.getAnimations({subtree:true}).forEach(animation => animation.cancel());
    from.setAttribute('aria-hidden', 'true');
    to.setAttribute('aria-hidden', 'false');
    buttons[index].setAttribute('aria-current', 'false');
    buttons[next].setAttribute('aria-current', 'true');
    index = next;
    const duration = reduced.matches ? 0 : 500;
    if (duration) {
      const frame = offset => ({visibility:'visible', transform:'translateX(' + offset + '%)'});
      const timing = {duration, easing:'cubic-bezier(.33,0,.2,1)'};
      from.animate([frame(0),frame(-100 * direction)], timing);
      to.animate([frame(100 * direction),frame(0)], timing);
    }
    schedule(duration);
  }
  function step(direction) {
    select((index + direction + slides.length) % slides.length, direction);
  }
  function setPaused(value) {
    paused = value;
    const title = paused ? 'Продолжить смену цитат' : 'Приостановить смену цитат';
    toggle.setAttribute('aria-label', title);
    toggle.title = title;
    toggle.querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
    windowBox.setAttribute('aria-live', paused ? 'polite' : 'off');
    schedule();
  }
  toggle.addEventListener('click', () => setPaused(!paused));
  controls.querySelector('.memory-prev').addEventListener('click', () => step(-1));
  controls.querySelector('.memory-next').addEventListener('click', () => step(1));
  controls.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) setPaused(true);
  });
  controls.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setPaused(true);
    step(e.key === 'ArrowLeft' ? -1 : 1);
    if (dots.contains(e.target)) buttons[index].focus({preventScroll:true});
  });

  windowBox.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') { hovering = true; schedule(); }
  });
  windowBox.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') { hovering = false; schedule(); }
  });
  windowBox.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.pointerType === 'mouse') return;
    touch = e;
    windowBox.setPointerCapture(e.pointerId);
    schedule();
  });
  windowBox.addEventListener('pointerup', e => {
    if (touch?.pointerId !== e.pointerId) return;
    const dx = e.clientX - touch.clientX, dy = e.clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else schedule();
  });
  windowBox.addEventListener('pointercancel', () => { touch = null; schedule(); });
  document.addEventListener('visibilitychange', () => schedule());
  reduced.addEventListener('change', () => setPaused(true));
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= .4;
    schedule();
  }, {threshold:.4}).observe(windowBox);
  setPaused(paused);
  controls.hidden = false;
})();

(() => {
  'use strict';
  const by = id => document.getElementById(id);
  const el = (tag, cls, label) => {
    const node=document.createElement(tag);
    if(cls) node.className=cls;
    if(label) node.textContent=label;
    return node;
  };
  const audio=by('katha'), slider=by('seek-katha'), playlist=by('archive-list');
  const more=by('show-archive'), play=by('main-play'), speed=by('speed-katha');
  const online=/^https?:$/.test(location.protocol);
  const read=(k,fallback='')=>{try{return localStorage.getItem('guru-'+k)||fallback}catch{return fallback}};
  const save=(k,v)=>{try{localStorage.setItem('guru-'+k,String(v))}catch{}};
  const day=d=>d?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')).replace(/\s*г\.$/,''):'Дата не указана';
  const pad=x=>String(x).padStart(2,'0');
  function clock(t){
    if(!Number.isFinite(t)||t<0)return '—';
    const n=Math.floor(t), h=Math.floor(n/3600), m=Math.floor(n/60)%60;
    return (h?h+':'+pad(m):m)+':'+pad(n%60);
  }
  const glyph=mode=>'<svg class="icon" aria-hidden="true"><use href="#i-'+mode+'"/></svg>';
  const positionKey=r=>'position-'+r.id;
  const storedRate=read('speed','1');
  speed.value=Array.from(speed.options).some(o=>o.value===storedRate)?storedRate:'1';
  let items=[],current=null,expanded=false,queued=0,loaded=false,waiting=false,savedAt=0,startedId='';
  function length(){
    return loaded && Number.isFinite(audio.duration) ? audio.duration : (current?.duration || 0);
  }
  function setTime(position){
    const len=length();
    slider.disabled=!len;
    slider.max=String(len||1);
    slider.value=String(position);
    slider.setAttribute('aria-valuetext',clock(position)+(len?' из '+clock(len):''));
    slider.style.setProperty('--played',(len?Math.min(100,position/len*100):0)+'%');
    by('song-now').textContent=clock(position);
    by('song-duration').textContent=len?clock(len):'—';
  }
  function persist(){
    if(!current)return;
    const at=loaded?audio.currentTime:queued;
    if(Number.isFinite(at))save(positionKey(current),Math.round(at));
  }
  function buttons(){
    const playing=!!current && !audio.paused && !audio.ended;
    const act=playing?'Пауза':'Воспроизвести';
    const mark=playing?'pause':'play';
    play.innerHTML=glyph(mark);
    play.setAttribute('aria-label',act+(current?' · '+current.title:''));
    for(const row of playlist.children){
      const on=row.dataset.id===current?.id;
      row.classList.toggle('is-playing',on && playing && !waiting && audio.readyState>=3);
      if(on)row.setAttribute('aria-current','true');
      else row.removeAttribute('aria-current');
      row.querySelector('.record-action').innerHTML=glyph(on?mark:'play');
      row.setAttribute('aria-label',(on?act:'Воспроизвести')+' · '+row.querySelector('.record-title').textContent+' · '+row.querySelector('small').textContent);
    }
  }
  function pick(record){
    if(!record || current?.id===record.id)return;
    persist();
    if(startedId){
      audio.pause();audio.removeAttribute('src');audio.load();
    }
    startedId='';
    current=record; loaded=false;waiting=false;
    const pos=Number(read(positionKey(record),0));
    queued=pos>0 && (!record.duration||pos<record.duration-1)?pos:0;
    by('audio-notice').textContent='';
    by('song-date').textContent=day(record.date);
    by('song-name').textContent=record.title;
    setTime(queued);
    buttons();
  }
  function unavailable(){
    waiting=false;
    by('audio-notice').textContent='Не удалось открыть запись. Проверьте подключение и повторите попытку.';
    buttons();
  }
  function toggle(){
    if(!current)return;
    if(!online){
      by('audio-notice').textContent='Для прослушивания запустите сайт через open-calendar.cmd.';
      return;
    }
    if(!audio.paused && !audio.ended){audio.pause();return}
    const id=current.id;
    waiting=true;
    by('audio-notice').textContent='Загружаем запись…';
    if(startedId!==id||audio.error){
      startedId=id;
      loaded=false;
      audio.src=staticFeeds ? 'audio/'+id+'.m4a' : 'api/audio/'+id;
    }
    audio.defaultPlaybackRate=Number(speed.value);
    audio.playbackRate=Number(speed.value);
    audio.play().catch(err=>{if(id===current?.id&&err.name!=='AbortError')unavailable()});
    buttons();
  }
  function jump(next){
    const len=length();
    if(!len || !current)return;
    queued=Math.max(0,Math.min(next,len));
    if(loaded)audio.currentTime=queued;
    setTime(queued);persist();
  }
  function rowFor(record){
    const b=el('button','recording');b.type='button';b.dataset.id=record.id;
    const body=el('span','record-body');
    body.append(el('small',null,day(record.date)),el('span','record-title',record.title));
    const wave=el('span','soundwave');wave.setAttribute('aria-hidden','true');
    for(let i=0;i<22;i++){
      const bar=el('i');bar.style.height=(4+parseInt(record.id[i],16)*1.3)+'px';wave.append(bar);
    }
    const timer=el('time',null,clock(record.duration));
    if(record.duration)timer.dateTime='PT'+record.duration+'S';
    b.append(el('span','record-action'),body,wave,timer);
    b.addEventListener('click',()=>{pick(record);toggle()});
    return b;
  }
  function draw(){
    const subset=expanded?items:items.slice(0,3);
    playlist.replaceChildren(...subset.map(rowFor));
    more.hidden=items.length<=3;
    more.textContent=expanded?'Свернуть список':'Все аудиозаписи · '+items.length;
    more.setAttribute('aria-expanded',String(expanded));
    buttons();
  }
  function showItems(list){
    items=list.slice().sort((a,b)=>b.date.localeCompare(a.date,'ru'));
    if(!items.length){
      persist();audio.pause();audio.removeAttribute('src');audio.load();current=null;startedId='';
      by('song-name').textContent='Записи пока недоступны';by('song-date').textContent='';
      by('audio-notice').textContent='';setTime(0);
    }else if(!current || !items.some(x=>x.id===current.id))pick(items[0]);
    play.disabled=!items.length;
    if(typeof catalog!=='undefined'){
      for(let i=catalog.length-1;i>=0;i--)if(catalog[i].record)catalog.splice(i,1);
      for(const row of items){
        const title=items.some(other=>other.id!==row.id && other.title===row.title)
          ?row.title+' · '+day(row.date):row.title;
        catalog.push({record:row.id,title,type:'Аудио',words:'харикатха хари-катха '+day(row.date),url:'#audio'});
      }
    }
    draw();
  }
  window.addEventListener('guru-record',evt=>{
    const row=items.find(r=>r.id===evt.detail);
    if(!row)return;
    pick(row);expanded=items.indexOf(row)>=3;draw();
  });
  play.addEventListener('click',toggle);
  slider.addEventListener('input',()=>jump(+slider.value));
  for(const button of document.querySelectorAll('.shift'))button.addEventListener('click',()=>{
    jump((loaded?audio.currentTime:queued)+Number(button.dataset.secs));
  });
  speed.addEventListener('change',()=>{
    save('speed',speed.value);
    audio.defaultPlaybackRate=Number(speed.value);audio.playbackRate=Number(speed.value);
  });
  more.addEventListener('click',()=>{
    expanded=!expanded;draw();
    if(!expanded && by('audio').getBoundingClientRect().top<0)by('audio').scrollIntoView();
  });
  audio.addEventListener('loadedmetadata',()=>{
    if(!current||startedId!==current.id)return;
    loaded=true;
    if(queued>0 && queued<length())audio.currentTime=queued;
    audio.playbackRate=Number(speed.value);
    setTime(audio.currentTime);
  });
  audio.addEventListener('timeupdate',()=>{
    if(!loaded)return;
    queued=audio.currentTime;setTime(queued);
    if(Date.now()-savedAt>3000){persist();savedAt=Date.now()}
  });
  audio.addEventListener('waiting',()=>{waiting=true;buttons()});
  audio.addEventListener('playing',()=>{waiting=false;by('audio-notice').textContent='';buttons()});
  audio.addEventListener('pause',()=>{
    if(loaded)persist();
    if(waiting)by('audio-notice').textContent='';
    waiting=false;buttons();
  });
  audio.addEventListener('ended',()=>{
    if(!current)return;
    queued=0;save(positionKey(current),0);setTime(0);buttons();
  });
  audio.addEventListener('error',()=>{if(startedId && audio.hasAttribute('src'))unavailable()});
  window.addEventListener('pagehide',persist);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)persist()});
  showItems(window.guruRecordings||[]);
  async function refresh(){
    try{
      const response=await fetch('api/audio',{cache:'no-store'});
      if(!response.ok)throw Error('catalog');
      const data=await response.json();
      if(!Array.isArray(data.items))throw Error('catalog');
      if(!data.checked && !data.unavailable){setTimeout(refresh,4000);return}
      if(data.checked)showItems(data.items);
      by('archive-notice').textContent=data.unavailable?'Сейчас виден сохранённый список. Обновление временно недоступно.':'';
    }catch{by('archive-notice').textContent='Список сохранён. Для прослушивания нужен локальный сервер сайта.'}
  }
  if(staticFeeds)return;
  if(online){refresh();setInterval(refresh,3600000)}
  else by('archive-notice').textContent='Для прослушивания запустите сайт через open-calendar.cmd.';
})();
