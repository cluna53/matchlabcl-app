(()=>{
'use strict';
const controls=document.getElementById('newsControls');
if(!controls)return;
const leagueSelect=document.getElementById('newsLeague');
const typeSelect=document.getElementById('newsType');
const status=document.getElementById('newsStatus');
const updated=document.getElementById('newsUpdated');
const list=document.getElementById('newsItems');

const leagueName=name=>name==='Premier'?'Premier League':name;
const tags={lesion:'Posible lesión',sancion:'Posible sanción',alineacion:'Alineaciones',rotacion:'Rotaciones'};
let news=null;
let loading=false;

function safeLink(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}

function element(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text)node.textContent=text;
  return node;
}

function newsCard(item){
  const article=element('article','news-item');
  const link=element('a','',item.title);
  link.href=item.url;
  link.target='_blank';
  link.rel='noopener noreferrer';
  const meta=element('div','news-meta');
  const tag=element('span','news-tag',tags[item.category]||'Noticia');
  meta.append(tag,[item.team,leagueName(item.league),item.source].join(' · '));
  if(typeof item.published==='string'&&item.published){
    const time=element('time','',item.published.slice(0,10));
    time.dateTime=item.published;
    meta.append(' · ',time);
  }
  if(item.stale)meta.append(' · Fuente pendiente de actualizar');
  article.append(link,meta);
  return article;
}

function render(){
  const items=news.filter(item=>(leagueSelect.value==='all'||item.league===leagueSelect.value)&&
    (typeSelect.value==='all'||item.category===typeSelect.value)).slice(0,35);
  status.textContent=`${news.length} noticias detectadas · ${items.length} mostradas`;
  list.replaceChildren(...items.map(newsCard));
  if(!items.length)list.append(element('p','news-empty','No hay noticias disponibles con estos filtros.'));
}

async function load(){
  if(loading||news!==null)return;
  loading=true;
  status.textContent='Consultando noticias publicadas…';
  try{
    const response=await fetch('./data/news.json',{cache:'no-store'});
    if(!response.ok)throw Error('Noticias no disponibles');
    const data=await response.json();
    if(!Array.isArray(data.items))throw Error('Noticias no válidas');
    news=data.items.flatMap(item=>{
      const url=safeLink(item?.url);
      return url?[{...item,url}]:[];
    });

    const leagues=[...new Set(news.map(item=>item.league).filter(Boolean))].sort();
    leagueSelect.append(...leagues.map(name=>new Option(leagueName(name),name)));
    controls.hidden=false;
    const date=Date.parse(data.updatedAt);
    const notes=[];
    if(Number.isFinite(date)){
      notes.push(`Actualización: ${new Date(date).toLocaleString('es-ES',{timeZone:'Europe/Madrid'})} (España)`);
      if(Date.now()-date>30*3600000)notes.push('Noticias desactualizadas');
    }
    if(Number.isInteger(data.feedsFailed)&&data.feedsFailed>0)notes.push(`${data.feedsFailed} consultas fallidas`);
    updated.textContent=notes.join(' · ');
    updated.hidden=!notes.length;
    render();
  }catch{
    news=null;
    status.textContent='No se pudieron cargar las noticias. Vuelve a abrir la sección para reintentar.';
  }finally{
    loading=false;
  }
}
leagueSelect.addEventListener('change',render);
typeSelect.addEventListener('change',render);
window.matchlabLoadNews=load;
})();
