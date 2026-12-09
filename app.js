/* MatchLab v1.2. Real fixtures and transparent experimental Poisson probabilities. */
const ALL_LEAGUES=['LaLiga','Premier','Championship','Champions League','Serie A','Eredivisie'];
const ALL_MARKETS=['1X2','Goles','BTTS','Córners','Tarjetas','Jugadores'];
const MODEL_VERSION='poisson-v10';
const MAX_SNAPSHOT_AGE=30*60*60*1000;
const STORAGE_KEY='matchlab-filters-v4';
const DATE_OPTIONS=['today','tomorrow','7','all'];
let snapshot=null;
let predictionArchive={records:{}};
let archiveUnavailable=false, calendarUnavailable=false;
let archiveCached=false, calendarCached=false, refreshRequest=0;
let historyFilter='all';
let filters=loadFilters();
function defaultFilters(){
  return {leagues:new Set(ALL_LEAGUES),markets:new Set(ALL_MARKETS),date:'7'};
}
function loadFilters(){
  const defaults=defaultFilters();
  try{
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));
    if(Array.isArray(saved?.leagues))defaults.leagues=new Set(saved.leagues.filter(value=>ALL_LEAGUES.includes(value)));
    if(Array.isArray(saved?.markets))defaults.markets=new Set(saved.markets.filter(value=>ALL_MARKETS.includes(value)));
    if(DATE_OPTIONS.includes(saved?.date))defaults.date=saved.date;
  }catch{}
  return defaults;
}
function saveFilters(){
  try{
    localStorage.setItem(STORAGE_KEY,JSON.stringify({leagues:[...filters.leagues],markets:[...filters.markets],date:filters.date}));
  }catch{}
}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function externalImage(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}
function crest(team){
  const name=team?.name||'Equipo';
  const initials=name.split(' ').map(part=>part[0]).slice(0,2).join('').toUpperCase();
  const url=externalImage(team?.crest);
  return `<span class="crest" title="${esc(name)}"><span class="crest-fallback">${esc(initials)}</span>${url?`<img src="${esc(url)}" alt="Escudo de ${esc(name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:''}</span>`;
}
function formatDate(value){if(!value)return 'Hora pendiente';const d=new Date(value);return Number.isNaN(d.valueOf())?'Hora pendiente':new Intl.DateTimeFormat('es-ES',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(d)+' (España)';}
function syncFilters(){
  for(const [attribute,selected,countId,total] of [
    ['league',filters.leagues,'leagueCount',ALL_LEAGUES.length],
    ['market',filters.markets,'marketCount',ALL_MARKETS.length],
  ]){
    document.querySelectorAll(`[data-${attribute}]`).forEach(input=>{
      input.checked=selected.has(input.dataset[attribute]);
    });
    const count=document.getElementById(countId);
    const label=`${selected.size} de ${total}`;
    if(count.textContent!==label)count.textContent=label;
  }
  document.getElementById('dateFilter').value=filters.date;
}
function statusMessage(){const box=document.querySelector('#dataStatus');if(!snapshot||!snapshot.updatedAt){box.innerHTML='<strong>Configuración pendiente</strong><div>Para mostrar partidos reales, añade la clave gratuita en GitHub → Settings → Secrets and variables → Actions y ejecuta la actualización. No mostramos partidos inventados.</div>';return;}const time=new Date(snapshot.updatedAt);const stamp=Number.isNaN(time.valueOf())?'desconocida':time.toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'});const errors=Object.keys(snapshot.errors||{});box.innerHTML=`<strong>Datos reales · ${esc(snapshot.source||'football-data.org')}</strong><div>Última sincronización: ${esc(stamp)}. Calendario de los próximos 14 días; no es información en directo.</div>${snapshotIsFresh(snapshot.updatedAt)?'':'<div>Datos desactualizados. Los pronósticos nuevos requieren una sincronización reciente.</div>'}${errors.length?`<div>Advertencia: algunos datos no se pudieron obtener (${esc(errors.join(', '))}).</div>`:''}<div>La disponibilidad de cada competición depende de la cobertura y permisos de tu cuenta API.</div>`;}
function render(){syncFilters();statusMessage();const list=(snapshot?.matches||[]).filter(m=>filters.leagues.has(m.league)&&matchDateVisible(m));document.querySelector('#resultCount').textContent=`(${list.length})`;document.querySelector('#matches').innerHTML=list.length?list.map(m=>`<article class="match-card"><div class="match-top"><span class="league-label">${esc(m.league.toUpperCase())}</span><span class="kickoff">${esc(formatDate(m.utcDate))}</span></div><div class="teams"><div class="team">${crest(m.home)}<span>${esc(m.home?.name)}</span></div><span class="vs">VS</span><div class="team away"><span>${esc(m.away?.name)}</span>${crest(m.away)}</div></div><div class="match-bottom"><span class="demo-chip">${esc(m.status==='FINISHED'?'FINALIZADO':'PARTIDO REAL')}</span><button class="analyze" data-match="${esc(m.id)}">Ver análisis ↗</button></div></article>`).join(''):`<div class="empty-state">${!snapshot?.updatedAt?'Todavía no hay datos sincronizados. Configura la API en GitHub.':!filters.leagues.size?'Selecciona alguna liga.':'No hay encuentros disponibles para los filtros elegidos en los próximos 14 días. Comprueba el estado de la sincronización y la cobertura de tu cuenta API.'}</div>`;document.querySelectorAll('[data-match]').forEach(b=>b.addEventListener('click',()=>{const m=list.find(x=>String(x.id)===b.dataset.match);if(m)openMatch(m);}));renderHistory();}
function tableRow(m,side){const id=m[side]?.id;return (snapshot?.standings?.[m.league]||[]).find(r=>r.teamId===id);}
function fmt(v){return Number.isFinite(v)?String(v):'—';}
function factorial(n){let out=1;for(let i=2;i<=n;i++)out*=i;return out;}
function poisson(k,lambda){return Math.exp(-lambda)*Math.pow(lambda,k)/factorial(k);}
function isPrematch(match, now=Date.now()){
  const kickoff=Date.parse(match.utcDate);
  return Number.isInteger(match.id)&&['SCHEDULED','TIMED'].includes(match.status)&&kickoff>now;
}
function snapshotIsFresh(updatedAt, now=Date.now()){
  const age=now-Date.parse(updatedAt);
  return age>=0&&age<=MAX_SNAPSHOT_AGE;
}
function canForecast(match, data, now=Date.now()){
  if(!isPrematch(match,now)||!snapshotIsFresh(data?.updatedAt,now))return false;
  if(data.history?.[match.league]?.some(result=>result.id===match.id))return false;
  if(!data.freshness)return !data.errors?.[match.league]&&!data.errors?.[match.league+' history'];
  const {fixtures,history}=data.freshness[match.league]||{};
  return !data.errors?.[match.league]&&!data.errors?.[match.league+' history']&&
    snapshotIsFresh(fixtures,now)&&snapshotIsFresh(history,now);
}
function predict(m,data=snapshot,markets=filters.markets){
  const kickoff=Date.parse(m.utcDate||'');
  const history=(data?.history?.[m.league]||[]).filter(r=>Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&Number.isInteger(r.homeId)&&Number.isInteger(r.awayId)&&Number.isFinite(Date.parse(r.date))&&(!Number.isFinite(kickoff)||Date.parse(r.date)<kickoff));
  const hId=m.home?.id,aId=m.away?.id;
  const home=history.filter(r=>r.homeId===hId||r.awayId===hId);
  const away=history.filter(r=>r.homeId===aId||r.awayId===aId);
  if(!Number.isInteger(hId)||!Number.isInteger(aId)||home.length<6||away.length<6||history.length<30)return {error:`Histórico insuficiente: ${home.length} partidos del local, ${away.length} del visitante y ${history.length} en la competición. Se requieren al menos 6 por equipo y 30 en total.`};
  const leagueHome=history.reduce((s,r)=>s+r.homeGoals,0)/history.length;
  const leagueAway=history.reduce((s,r)=>s+r.awayGoals,0)/history.length;
  if(leagueHome<=0||leagueAway<=0)return {error:'No hay suficientes goles registrados para estimar el partido.'};
  const leagueAvg=(leagueHome+leagueAway)/2;
  const venueHome=home.filter(r=>r.homeId===hId),venueAway=away.filter(r=>r.awayId===aId);
  const now=Number.isFinite(kickoff)?kickoff:Date.now();
  function weightedRate(rows,fn,prior,priorWeight){
    let sum=0,wSum=0;
    for(const r of rows){const days=Math.max(0,(now-Date.parse(r.date))/86400000);const w=Math.pow(0.5,days/45);sum+=w*fn(r);wSum+=w;}
    return (sum+priorWeight*prior)/(wSum+priorWeight);
  }
  // Combine venue-specific evidence with overall team form. Both are shrunk toward league norms.
  const overallHomeFor=weightedRate(home,r=>r.homeId===hId?r.homeGoals:r.awayGoals,leagueAvg,5);
  const overallHomeAgainst=weightedRate(home,r=>r.homeId===hId?r.awayGoals:r.homeGoals,leagueAvg,5);
  const overallAwayFor=weightedRate(away,r=>r.awayId===aId?r.awayGoals:r.homeGoals,leagueAvg,5);
  const overallAwayAgainst=weightedRate(away,r=>r.awayId===aId?r.homeGoals:r.awayGoals,leagueAvg,5);
  const hFor=weightedRate(venueHome,r=>r.homeGoals,overallHomeFor,5);
  const hAgainst=weightedRate(venueHome,r=>r.awayGoals,overallHomeAgainst,5);
  const aFor=weightedRate(venueAway,r=>r.awayGoals,overallAwayFor,5);
  const aAgainst=weightedRate(venueAway,r=>r.homeGoals,overallAwayAgainst,5);
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  // Geometric combination avoids amplifying both attack and defence ratios multiplicatively.
  const rawHome=leagueHome*Math.sqrt((hFor/leagueHome)*(aAgainst/leagueHome));
  const rawAway=leagueAway*Math.sqrt((aFor/leagueAway)*(hAgainst/leagueAway));
  const xh=clamp(rawHome,0.35,Math.min(3.5,leagueHome*1.9));
  const xa=clamp(rawAway,0.35,Math.min(3.5,leagueAway*1.9));
  const ph=Array.from({length:16},(_,k)=>poisson(k,xh)),pa=Array.from({length:16},(_,k)=>poisson(k,xa));
  let win=0,draw=0,loss=0,over=0,btts=0;
  for(let i=0;i<16;i++)for(let j=0;j<16;j++){const pr=ph[i]*pa[j];if(i>j)win+=pr;else if(i===j)draw+=pr;else loss+=pr;if(i+j>=3)over+=pr;if(i>0&&j>0)btts+=pr;}
  const candidates=[{market:'1X2',name:'Victoria local',p:win},{market:'1X2',name:'Empate',p:draw},{market:'1X2',name:'Victoria visitante',p:loss},{market:'Goles',name:'Más de 2,5 goles',p:over},{market:'Goles',name:'Menos de 2,5 goles',p:1-over},{market:'BTTS',name:'Ambos marcan · Sí',p:btts},{market:'BTTS',name:'Ambos marcan · No',p:1-btts}];
  const selected=['1X2','BTTS','Goles'].filter(market=>markets.has(market)).map(market=>candidates.filter(x=>x.market===market).sort((a,b)=>b.p-a.p)[0]).filter(Boolean);
  // Cards and corners require verified event-level data and a separately validated model.
  const limited=Math.min(home.length,away.length)<10||Math.min(venueHome.length,venueAway.length)<4;
  return {selected,candidates,xh,xa,homeCount:home.length,awayCount:away.length,total:history.length,limited,venueHomeCount:venueHome.length,venueAwayCount:venueAway.length,leagueHome,leagueAway,hFor,hAgainst,aFor,aAgainst,adjusted:Math.abs(xh-rawHome)>0.001||Math.abs(xa-rawAway)>0.001};
}
function explainPrediction(x,p,m){
 const total=p.xh+p.xa;
 const hn=esc(m.home?.name||'El local'),an=esc(m.away?.name||'El visitante');
 const t=total.toFixed(2).replace('.',',');
 if(x.market==='Goles')return x.name.startsWith('Más')
  ? `Se esperan <b>${t} goles</b> entre ambos equipos. Con esa media, el modelo calcula la probabilidad de que haya <b>3 o más goles</b>. No es una garantía de un partido goleador.`
  : `Se esperan <b>${t} goles</b> en total. Esta opción requiere <b>0, 1 o 2 goles</b>; por eso su probabilidad disminuye cuando sube la expectativa total.`;
 if(x.market==='BTTS')return x.name.endsWith('Sí')
  ? `${hn} tiene una expectativa de <b>${p.xh.toFixed(2)}</b> goles y ${an} de <b>${p.xa.toFixed(2)}</b>. El porcentaje estima la posibilidad de que <b>ambos marquen al menos una vez</b>.`
  : `La probabilidad refleja que <b>al menos uno de los dos equipos no marque</b>, según las expectativas individuales de ${p.xh.toFixed(2)} y ${p.xa.toFixed(2)} goles.`;
 if(x.name==='Empate')return `El modelo calcula la probabilidad de que ambos terminen <b>con los mismos goles</b>. Las expectativas son ${p.xh.toFixed(2)} para ${hn} y ${p.xa.toFixed(2)} para ${an}.`;
 const local=x.name==='Victoria local',winner=local?hn:an,own=local?p.xh:p.xa,other=local?p.xa:p.xh;
 return `${winner} tiene una expectativa de <b>${own.toFixed(2)}</b> goles frente a <b>${other.toFixed(2)}</b> de su rival. El porcentaje suma los marcadores simulados en los que <b>${winner} gana</b>.`;
}
function teamHistory(m,market,side,venueOnly=false,model=null){
 const id=side==='home'?m.home?.id:m.away?.id;
 const relevant=Object.values(predictionArchive.records||{}).filter(r=>{
  if(r.id===m.id||r.league!==m.league||!r.result||!r.result.hits)return false;
  if(model!==null&&r.model!==model)return false;
  if(venueOnly?r[side+'Id']!==id:(r.homeId!==id&&r.awayId!==id))return false;
  // Count the actual prematch choice, not both opposing options saved by v0.7.
  const choice=canonicalEntries(r).find(([name])=>canonicalMarket(name)===canonicalMarket(market));
  return choice&&choice[0]===market&&typeof r.result.hits[market]==='boolean';
 });
 const hits=relevant.filter(r=>r.result.hits[market]).length;
 return {hits,total:relevant.length};
}
function marketHistory(m,market){
 const label=r=>r.total?`${r.hits} de ${r.total} (${Math.round(100*r.hits/r.total)}%)`:'Sin resultados evaluados';
 const team=(side)=>{
  const name=esc(m[side]?.name);
  const general=teamHistory(m,market,side,false);
  const venue=teamHistory(m,market,side,true);
  const older=teamHistory(m,market,side,false,'poisson-v07');
  return `<div class="prediction-history-team"><span>${name}<small>Todos sus partidos · ${esc(market)}</small></span><strong>${label(general)}</strong></div><div class="prediction-history-team"><span>${name}<small>Solo como ${side==='home'?'local':'visitante'}</small></span><strong>${label(venue)}</strong></div>${older.total?`<small>${name}: ${older.total} registro(s) del modelo anterior incluidos en el total general.</small>`:''}`;
 };
 return `<div class="prediction-history"><div class="prediction-history-title">Historial de aciertos · ${esc(market)}</div>${team('home')}${team('away')}<small>Una selección original por mercado y partido. Se incluyen modelos anteriores, sin confundirlos con el rendimiento exclusivo de v1.0. El histórico mide aciertos de esta selección, no todas las predicciones del equipo. Las muestras pequeñas no prueban fiabilidad.</small></div>`;
}
function openMatch(m){
  document.querySelector('#modalLeague').textContent=m.league.toUpperCase()+' · MODELO EXPERIMENTAL';
  document.querySelector('#modalTitle').textContent=`${m.home?.name||'Local'} vs ${m.away?.name||'Visitante'}`;
  document.querySelector('#modalSub').textContent=`${formatDate(m.utcDate)} · Jornada ${fmt(m.matchday)}`;
  const home=tableRow(m,'home'),away=tableRow(m,'away');
  const rows=[['Posición','position'],['Jugados','played'],['Victorias','won'],['Empates','draw'],['Derrotas','lost'],['Goles a favor','goalsFor'],['Goles en contra','goalsAgainst'],['Puntos','points']];
  let html='<p class="analysis-paragraph">Datos reales de la competición. Las probabilidades son estimaciones experimentales, no cuotas ni recomendaciones de apuesta.</p>';
  const blockTimes=snapshot?.freshness?.[m.league];
  const errors=snapshot?.errors||{};
  if(errors[m.league]||errors[m.league+' history']||errors[m.league+' standings']){
    html+=`<p class="analysis-paragraph">Actualización parcial. Calendario: ${esc(formatDate(blockTimes?.fixtures))}. Resultados: ${esc(formatDate(blockTimes?.history))}. Clasificación: ${esc(formatDate(blockTimes?.standings))}.</p>`;
  }
  const archived=predictionArchive.records[String(m.id)];
  const p=archived||calendarUnavailable||calendarCached||!canForecast(m,snapshot)?null:predict(m);
  if(archived){
    const selections=canonicalEntries(archived).filter(([name])=>filters.markets.has(canonicalMarket(name)));
    html+=`<div class="prediction-warning"><strong>Pronóstico archivado</strong><p>${esc(archived.model)} · ${esc(formatDate(archived.capturedAt))}</p></div>`;
    html+=selections.map(([name,probability])=>`<article class="prediction-card"><div class="prediction-card-main"><strong>${esc(name)}</strong><span class="prediction-percent">${Math.round(probability*100)}%</span></div></article>`).join('')
      ||'<p class="analysis-paragraph">Activa los mercados correspondientes en Filtros para ver las selecciones.</p>';
  }
  else if(!p){
    const reason=isPrematch(m)?'Los datos de la competición requieren una actualización.':'El partido ha comenzado o carece de un horario y estado válidos.';
    const archiveNotice=archiveUnavailable?'No se pudo consultar el histórico.':'No hay pronóstico archivado.';
    html+=`<div class="prediction-warning"><strong>Sin pronóstico disponible</strong><p>${reason} ${archiveNotice}</p></div>`;
  }
  else if(p.error){html+=`<div class="prediction-warning"><strong>Sin pronóstico</strong><p>${esc(p.error)}</p></div>`;}
  else if(!p.selected.length){html+='<div class="prediction-warning">Selecciona 1X2, Goles o BTTS en los filtros para ver predicciones.</div>';}
  else{
    html+=`<div class="prediction-summary prediction-summary-v6"><div class="prediction-summary-top"><span class="eyebrow">PROYECCIÓN DE GOLES</span><span class="sample-pill">${p.limited?'Muestra reducida':'Modelo experimental'}</span></div><div class="expected-total"><strong>${(p.xh+p.xa).toFixed(2).replace('.',',')}</strong><span>goles esperados<br>en total</span></div><div class="expected-split"><div><span>${esc(m.home?.name)}</span><b>${p.xh.toFixed(2).replace('.',',')}</b></div><div class="expected-divider">+</div><div><span>${esc(m.away?.name)}</span><b>${p.xa.toFixed(2).replace('.',',')}</b></div></div><small>Basado en ${p.total} resultados de la competición, ${p.homeCount} del local y ${p.awayCount} del visitante (histórico disponible de hasta 120 días). ${p.limited?'La muestra por equipo es reducida: incertidumbre elevada.':'El modelo todavía no está calibrado con resultados futuros.'}</small></div>`;
    html+=`<details class="model-breakdown"><summary>¿Cómo se calculan estos goles? <span>Ver estadísticas</span></summary><div class="model-breakdown-grid"><div><span>Media de la liga (local / visitante)</span><b>${p.leagueHome.toFixed(2)} / ${p.leagueAway.toFixed(2)}</b></div><div><span>${esc(m.home?.name)} en casa: goles a favor / en contra*</span><b>${p.hFor.toFixed(2)} / ${p.hAgainst.toFixed(2)}</b></div><div><span>${esc(m.away?.name)} fuera: goles a favor / en contra*</span><b>${p.aFor.toFixed(2)} / ${p.aAgainst.toFixed(2)}</b></div><div><span>Partidos en casa / fuera disponibles</span><b>${p.venueHomeCount} / ${p.venueAwayCount}</b></div></div><p>*Tasas suavizadas con la forma general del equipo y la media de la liga. Los partidos recientes pesan más (semivida 45 días). ${p.adjusted?'Se ha limitado una estimación extrema para reducir inestabilidad.':''} Son estimaciones experimentales sin validación retrospectiva.</p></details>`;
    html+='<h3 class="prediction-heading">Pronósticos por mercado</h3>';
    html+=p.selected.map((x,i)=>`<article class="prediction-card"><div class="prediction-card-top"><span class="prediction-market">${esc(x.market==='BTTS'?'AMBOS MARCAN':x.market==='Goles'?'GOLES':'RESULTADO 1X2')}</span><span class="prediction-number">0${i+1}</span></div><div class="prediction-card-main"><strong>${esc(x.name)}</strong><span class="prediction-percent">${Math.round(x.p*100)}%</span></div><div class="prediction-meter" aria-hidden="true"><span style="width:${Math.max(0,Math.min(100,x.p*100)).toFixed(1)}%"></span></div><details class="prediction-detail"><summary>Ver análisis <span class="detail-chevron" aria-hidden="true">⌄</span></summary><div class="prediction-detail-content"><p class="prediction-explanation">${explainPrediction(x,p,m)}</p>${marketHistory(m,x.name)}</div></details></article>`).join('');
    html+='<p class="analysis-paragraph">Una selección por mercado: 1X2, ambos marcan y goles. Tarjetas y córners se añadirán cuando existan datos contrastados. Las probabilidades no garantizan aciertos ni representan valor frente a cuotas.</p>';
  }
  html+=`<h3 class="prediction-heading">Estadísticas de temporada</h3><div class="analysis-row"><strong>${esc(m.home?.name)}</strong><span>vs</span><strong>${esc(m.away?.name)}</strong></div>`;
  html+=rows.map(([label,field])=>`<div class="analysis-row"><b>${fmt(home?.[field])}</b><span>${esc(label)}</span><b>${fmt(away?.[field])}</b></div>`).join('');
  if(!home||!away)html+='<p class="analysis-paragraph">La clasificación puede no estar disponible para esta competición.</p>';
  html+='<p class="analysis-paragraph">Córners, tarjetas y jugadores no tienen datos suficientes en esta API. El modelo usa un supuesto Poisson independiente, no incorpora alineaciones, lesiones ni cuotas, y no está validado con backtesting.</p>';
  document.querySelector('#modalContent').innerHTML=html;document.querySelector('#modal').hidden=false;
}
async function loadJSON(url){
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const data=await response.json();
  const cached=response.headers?.get('X-MatchLab-Cache')==='offline';
  return {data,cached};
}
async function refresh(){
  const request=++refreshRequest;
  const box=document.querySelector('#dataStatus');
  box.textContent='Cargando la última publicación…';
  const [calendar,archive]=await Promise.allSettled([
    loadJSON('./data/football.json').then(({data,cached})=>{
      if(!Array.isArray(data?.matches))throw new Error('Calendario no válido');
      return {data,cached};
    }),
    loadJSON('./data/prediction_history.json').then(({data,cached})=>{
      if(!data?.records||typeof data.records!=='object'||Array.isArray(data.records))throw new Error('Histórico no válido');
      return {data,cached};
    }),
  ]);
  if(request!==refreshRequest)return;
  archiveUnavailable=archive.status==='rejected';
  calendarUnavailable=calendar.status==='rejected';
  if(!archiveUnavailable){
    predictionArchive=archive.value.data;
    archiveCached=archive.value.cached;
  }
  if(!calendarUnavailable){
    snapshot=calendar.value.data;
    calendarCached=calendar.value.cached;
  }
  render();
  if(calendar.value?.cached||archive.value?.cached){
    box.insertAdjacentHTML('beforeend','<div>Sin conexión con la publicación. Se muestran datos guardados en este dispositivo.</div>');
  }
  if(calendar.status==='rejected'){
    box.insertAdjacentHTML('beforeend',`<div role="alert">No se pudo actualizar el calendario. ${snapshot?'Se muestran los datos de la última carga.':'Consulta el Histórico para ver los pronósticos registrados.'}</div>`);
  }
}

function matchDateVisible(m){
 if(filters.date==='all')return true;
 const t=Date.parse(m.utcDate);if(!Number.isFinite(t))return false;
 const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 const plus=n=>{const d=new Date(start);d.setDate(d.getDate()+n);return d.getTime()};
 if(filters.date==='today')return t>=plus(0)&&t<plus(1);
 if(filters.date==='tomorrow')return t>=plus(1)&&t<plus(2);
 return t>=plus(0)&&t<plus(7);
}
function marketGroup(name){if(name.startsWith('Victoria')||name==='Empate')return '1X2';if(name.includes('2,5 goles'))return 'Goles';if(name.startsWith('Ambos marcan'))return 'BTTS';return 'Otro'}
function canonicalMarket(name){return marketGroup(name);}
function canonicalEntries(record){
 const entries=Object.entries(record.predictions||{}).filter(([name,p])=>['1X2','Goles','BTTS'].includes(canonicalMarket(name))&&Number.isFinite(Number(p)));
 // Legacy archives saved both sides of the same market. Display only the most probable
 // original option per market, without rewriting or changing the stored historical record.
 return ['1X2','BTTS','Goles'].map(group=>entries.filter(([name])=>canonicalMarket(name)===group).sort((a,b)=>Number(b[1])-Number(a[1]))[0]).filter(Boolean);
}
function renderHistory(){
 const all=Object.values(predictionArchive.records||{}).filter(r=>filters.leagues.has(r.league)).sort((a,b)=>Date.parse(b.utcDate||0)-Date.parse(a.utcDate||0));
 const evaluated=all.filter(r=>r.result&&r.result.hits);
 const current=evaluated.filter(r=>r.model==='poisson-v10');
 const results=current.flatMap(r=>canonicalEntries(r).filter(([name])=>filters.markets.has(canonicalMarket(name))&&typeof r.result.hits?.[name]==='boolean').map(([name])=>r.result.hits[name]));
 const hits=results.filter(Boolean).length;
 document.querySelector('#historyCount').textContent=`(${all.length})`;
 document.querySelector('#historySummary').innerHTML=`${archiveUnavailable?'<p role="alert">No se pudo actualizar el histórico. Vuelve a intentarlo en Inicio.</p>':''}${archiveCached?'<p>Histórico guardado en este dispositivo.</p>':''}<div class="history-stat"><b>${current.length}</b><span>Partidos evaluados · modelo v1.0</span></div><div class="history-stat"><b>${results.length?Math.round(hits/results.length*100)+'%':'—'}</b><span>Aciertos v1.0 · ${hits}/${results.length} mercados</span></div>`;
 const rows=all.filter(r=>historyFilter==='all'||(historyFilter==='settled'?!!r.result:!r.result));
 document.querySelector('#historyList').innerHTML=rows.length?rows.map(r=>{
  const done=!!r.result,score=done?`${r.result.homeGoals}–${r.result.awayGoals}`:'Pendiente';
  const entries=canonicalEntries(r).filter(([name])=>filters.markets.has(canonicalMarket(name)));
  const legacy=r.model!=='poisson-v10';
  return `<details class="history-card"><summary><div class="history-top"><span class="league-label">${esc(r.league||'')}</span><span class="kickoff">${esc(formatDate(r.utcDate))}</span></div><div class="history-title">${esc(r.homeName||'Local')} – ${esc(r.awayName||'Visitante')}</div><div class="history-top"><span>${esc(score)}</span><span>${legacy?'Histórico anterior · ':''}Ver ${entries.length} mercados ▾</span></div></summary><div class="history-markets">${legacy?'<p class="history-legacy">Registro de una versión anterior. Se muestra la opción de mayor probabilidad por mercado; no se incluye en el porcentaje de aciertos de v1.0.</p>':''}${entries.map(([name,prob])=>{const hit=r.result?.hits?.[name],state=hit===true?'hit':hit===false?'miss':'pending';return `<div class="history-market ${state}"><div><strong>${esc(name)}</strong><small>${Math.round(Number(prob)*100)}% antes del partido</small></div><span>${state==='hit'?'✓ Acertado':state==='miss'?'✕ Fallado':'◷ Pendiente'}</span></div>`}).join('')||'<p>Sin mercados seleccionados.</p>'}</div></details>`;
 }).join(''):'<div class="empty-state">No hay pronósticos en esta categoría. Los partidos se evalúan después de finalizar.</div>';
}
if(typeof module==='object'&&module.exports)module.exports={MODEL_VERSION,canForecast,isPrematch,predict};
if(typeof document!=='undefined'){
document.querySelectorAll('[data-hstatus]').forEach(button=>button.addEventListener('click',()=>{
  historyFilter=button.dataset.hstatus;
  document.querySelectorAll('[data-hstatus]').forEach(other=>other.classList.toggle('active',other===button));
  renderHistory();
}));

const disclosures=[...document.querySelectorAll('.filter-dropdown')];
function closeFilters(except=null){
  disclosures.forEach(filter=>{if(filter!==except)filter.open=false;});
}
disclosures.forEach(filter=>filter.addEventListener('toggle',()=>{
  if(filter.open)closeFilters(filter);
}));
document.addEventListener('click',event=>{
  if(!disclosures.some(filter=>filter.contains(event.target)))closeFilters();
});
function applyFilters(){
  saveFilters();
  render();
}
for(const [attribute,group] of [['league','leagues'],['market','markets']]){
  document.querySelectorAll(`[data-${attribute}]`).forEach(input=>input.addEventListener('change',()=>{
    const option=input.dataset[attribute];
    if(input.checked)filters[group].add(option);
    else filters[group].delete(option);
    applyFilters();
  }));
}
document.querySelectorAll('[data-filter-group]').forEach(button=>button.addEventListener('click',()=>{
  const {filterGroup,selection}=button.dataset;
  const options=filterGroup==='leagues'?ALL_LEAGUES:ALL_MARKETS;
  filters[filterGroup]=new Set(selection==='all'?options:[]);
  applyFilters();
}));
document.getElementById('dateFilter').addEventListener('change',event=>{
  filters.date=event.target.value;
  applyFilters();
});
document.getElementById('resetFilters').addEventListener('click',()=>{
  filters=defaultFilters();
  applyFilters();
});
document.querySelector('#closeModal').addEventListener('click',()=>document.querySelector('#modal').hidden=true);
document.querySelector('#modal').addEventListener('click',e=>{if(e.target.id==='modal')e.currentTarget.hidden=true;});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented)return;
  const modal=document.getElementById('modal');
  if(!modal.hidden){
    modal.hidden=true;
    return;
  }
  const expanded=disclosures.find(filter=>filter.open);
  if(expanded){
    event.preventDefault();
    expanded.open=false;
    expanded.querySelector('summary').focus();
  }
});
document.querySelector('#refresh').addEventListener('click',refresh);
const navButtons=[...document.querySelectorAll('.bottom-nav button')];
function showView(view){
  closeFilters();
  document.querySelectorAll('.app-view').forEach(element=>element.hidden=element.id!==view);
  navButtons.forEach(button=>{
    const active=button.getAttribute('aria-controls')===view;
    button.classList.toggle('selected',active);
    if(active)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  window.scrollTo({top:0,behavior:'instant'});
  if(view==='viewDatos')window.matchlabLoadDashboard?.();
  if(view==='viewNoticias')window.matchlabLoadNews?.();
}
navButtons.forEach(button=>button.addEventListener('click',()=>showView(button.getAttribute('aria-controls'))));
refresh();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});

}
