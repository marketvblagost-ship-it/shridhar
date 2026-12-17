'use strict';
const one = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const art = document.documentElement.dataset.art;
// GitHub Pages serves the approved recordings and refreshed feeds as static files.
const staticFeeds = location.hostname.endsWith('.github.io');
const fold = txt => txt.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/g,' ').trim();
const matches = (txt, query) => fold(query).split(' ').every(word=>fold(txt).includes(word));
const menu = one('#menu'), menuBtn = one('.menuBtn');
function toggleMenu(open) {
  menu.classList.toggle('is-open',open);
  menuBtn.setAttribute('aria-expanded',String(open));
  menuBtn.setAttribute('aria-label',open?'Закрыть меню':'Открыть меню');
}
menuBtn.addEventListener('click',()=>toggleMenu(!menu.classList.contains('is-open')));
document.addEventListener('click', event=>{
  if (!menuBtn.contains(event.target)) toggleMenu(false);
});
document.addEventListener('keydown', event=>{
  if(event.key==='Escape' && menu.classList.contains('is-open')){ toggleMenu(false); menuBtn.focus(); }
});
matchMedia('(max-width:1010px)').addEventListener('change',()=>toggleMenu(false));
all('a[href^="articles/"]').forEach(a=>a.search='?art='+art);
const sections=all('main section[id]');
const navLinks=all('#menu a');
let lastSection;
function updateNav(){
  const target=sections.filter(s=>s.getBoundingClientRect().top<=Math.min(260,innerHeight*.32)).at(-1)?.id||'top';
  if(target===lastSection) return;
  lastSection=target;
  navLinks.forEach(link=>{
    if(link.hash==='#'+target) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  });
  if(parent!==window) parent.postMessage({type:'guru-section',art,section:target},'*');
}
addEventListener('scroll',updateNav,{passive:true});
addEventListener('resize',updateNav);
addEventListener('load',updateNav);
for(let n=0;n<(art==='syama'?7:18);n++){
  const spark=document.createElement('i');
  spark.style.cssText='left:'+(1+(n*31.7)%98)+'%;top:'+(15+(n*13.9)%77)+'%;animation-delay:-'+((n*2.7)%8)+'s;animation-duration:'+(5+n%7)+'s';
  one('.lights').append(spark);
}
const library=one('#library-search'),filters=all('[data-filter]'),entries=all('[data-topics]');
function filterLibrary(){
  const topic=filters.find(button=>button.getAttribute('aria-pressed')==='true').dataset.filter;
  entries.forEach(a=>{
    a.hidden=!( (!topic||a.dataset.topics.split(' ').includes(topic)) && matches(a.textContent+' '+a.dataset.keywords,library.value) );
  });
  one('#no-results').hidden=entries.some(a=>!a.hidden);
}
library.addEventListener('input',filterLibrary);
filters.forEach(b=>b.addEventListener('click',()=>{
  filters.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  filterLibrary();
}));
one('#reset').addEventListener('click',()=>{library.value=''; filters[0].click();library.focus()});
const finder=one('#finder'),query=one('#find'),results=one('.results');
const catalog=sections.map(section=>({
  title:one('h2',section).textContent.trim(),type:'Раздел',url:'#'+section.id,
  words:(navLinks.find(a=>a.hash==='#'+section.id)?.textContent||'')+' '+(section.id==='about'?one('h1').innerText:'')
}));
// Карточки в новостях заменили отдельные разделы о турах и храме.
for (const item of all('#news .report[id]')) {
  const button=one('.read-temple',item);
  catalog.push({
    title:one('h3',item).textContent.trim(), type:'Новости', url:'#'+item.id, button,
    words:item.textContent+' '+one('img',item).alt
  });
}
for(const link of all('.film:not([data-youtube]),.track:not([data-youtube]),.story')){
  const type=link.matches('.film')?'Видео':link.matches('.track')?'Аудио':'Статья';
  catalog.push({title:one('h3',link).textContent.trim(),type,url:link.getAttribute('href'),
    words:(one('small',link)?.textContent||'')+' '+(entries.find(x=>x.href===link.href)?.dataset.keywords||''),external:link.target==='_blank'});
}
function drawResults(){
  results.replaceChildren();
  // Use the current selection even if the channel refreshed after page load.
  const media=all('[data-youtube],[data-vk]').map(button=>({
    title:one('h3',button).textContent.trim(),type:button.matches('.track')?'Аудио':'Видео',
    words:[button.dataset.original,one('small',button)?.textContent,one('.when',button)?.textContent].join(' '),
    url:'#site-player',button
  }));
  const found=catalog.concat(media).filter(item=>matches([item.title,item.type,item.words].join(' '),query.value));
  for (const item of found){
    const row=document.createElement('a');
    row.setAttribute('role','listitem');
    row.href=item.url;
    if(item.external){row.target='_blank';row.rel='noopener'}
    row.innerHTML='<svg class="icon book" aria-hidden="true"><use href="#i-book"/></svg><span></span><small></small><svg class="icon arrow" aria-hidden="true"><use href="#i-'+(item.external?'external':'arrow')+'"/></svg>';
    one('span',row).textContent=item.title;
    one('small',row).textContent=item.type+(item.external?' · YouTube':'');
    if(item.button)row.setAttribute('aria-haspopup','dialog');
    row.addEventListener('click',event=>{
      finder.close();
      if(item.button){event.preventDefault();item.button.click();return}
      if(item.record)window.dispatchEvent(new CustomEvent('guru-record',{detail:item.record}));
    });
    results.append(row);
  }
  if(!found.length) results.textContent='Ничего не найдено. Попробуйте другое слово.';
  results.scrollTop=0;
}
one('.searchbtn').addEventListener('click',()=>{toggleMenu(false);query.value='';drawResults();finder.showModal();query.focus()});
one('.close').addEventListener('click',()=>finder.close());
finder.addEventListener('click',e=>{
  if(e.target!==finder) return;
  const r=finder.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) finder.close();
});
query.addEventListener('input',drawResults);
query.addEventListener('keydown',e=>{if(e.key==='Enter'&&one('a',results)) one('a',results).focus()});

// Биография и рассказ о храме читаются на главной странице.
for (const trigger of all('.reader-open, .read-temple')) {
  const panel=document.getElementById(trigger.getAttribute('aria-controls'));
  const paper=one('.bio-scroll',panel);
  const mark=one('.read-length',panel);
  let pagePosition=0;
  function showProgress(){
    if(!panel.open)return;
    pagePosition=paper.scrollTop;
    const available=paper.scrollHeight-paper.clientHeight;
    mark.style.transform='scaleX('+(available>0?Math.max(0,Math.min(1,pagePosition/available)):0)+')';
  }
  function closeReader(){
    showProgress();
    panel.close();
  }
  trigger.addEventListener('click',()=>{
    panel.showModal();
    paper.scrollTop=pagePosition;
    paper.focus({preventScroll:true});
    showProgress();
  });
  one('.bio-bar button',panel).addEventListener('click',closeReader);
  panel.addEventListener('cancel',showProgress);
  one('.bio-fin button',panel).addEventListener('click',()=>{
    paper.scrollTop=0;
    paper.focus({preventScroll:true});
    showProgress();
  });
  panel.addEventListener('click',event=>{
    if(event.target!==panel)return;
    const r=panel.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeReader();
  });
  paper.addEventListener('scroll',showProgress,{passive:true});
  for(const detail of all('details',paper))detail.addEventListener('toggle',showProgress);
  window.addEventListener('resize',showProgress);
}
