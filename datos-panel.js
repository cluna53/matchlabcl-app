/* MatchLab Datos: evaluación de mercados, sin modificar el histórico. */
(()=>{'use strict';
const LEAGUES=['LaLiga','Premier','Championship','Champions League','Serie A','Eredivisie'];
const MARKETS=['1X2','Ambos marcan','Más/Menos 2,5'];
const LABEL={Premier:'Premier League','1X2':'Resultado 1X2'};
const CHOICES={'1X2':['Victoria local','Empate','Victoria visitante'],'Ambos marcan':['Ambos marcan · Sí','Ambos marcan · No'],'Más/Menos 2,5':['Más de 2,5 goles','Menos de 2,5 goles']};
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let league='all',market='all',model='all',rows=[],settled=0,source='';
const el=()=>document.getElementById('modelDashboard');
function aggregate(items){
  const n=items.reduce((sum,row)=>sum+row.matches,0);
  const correct=items.reduce((sum,row)=>sum+row.correct,0);
  const brierMatches=items.reduce((sum,row)=>sum+row.brier_matches,0);
  const brierSum=items.reduce((sum,row)=>sum+(row.brier??0)*row.brier_matches,0);
  return {n,correct,accuracy:n?correct/n:null,brierMatches,brier:brierMatches?brierSum/brierMatches:null};
}
const pct=v=>v===null?'—':Math.round(v*100)+'%';
function bar(label,items){const x=aggregate(items);return x.n?`<div class="md-bar-row"><div><span>${safe(label)}</span><span>${x.correct}/${x.n} · ${pct(x.accuracy)}</span></div><div class="md-bar"><span style="width:${Math.round(x.accuracy*100)}%"></span></div></div>`:'';}
function render(){if(!el())return;const selected=rows.filter(r=>(league==='all'||r.league===league)&&(market==='all'||r.market===market)&&(model==='all'||r.model===model));const all=aggregate(selected);
const byMarket=MARKETS.map(m=>({name:m,...aggregate(selected.filter(r=>r.market===m))}));
const leagueBars=LEAGUES.map(l=>bar(LABEL[l]||l,selected.filter(r=>r.league===l))).filter(Boolean).join('');
const title=market==='all'?'Rendimiento por competición':'Rendimiento por competición · '+market;
const versions=[...new Set(rows.map(r=>r.model))].sort();
el().innerHTML=`<div class="md-header"><div><div class="eyebrow">RENDIMIENTO DEL MODELO</div><h2>Datos</h2></div><span class="md-version">MatchLab v1.4</span></div>
<div class="md-subtitle">${versions.length?safe(versions.join(' · ')):'Pronósticos verificados'}</div>
<div class="md-kpis">${byMarket.map(m=>`<div class="md-kpi"><strong>${pct(m.accuracy)}</strong><span>${safe(m.name)} · ${m.correct}/${m.n}</span></div>`).join('')}<div class="md-kpi"><strong>${settled}</strong><span>Partidos evaluados · histórico completo</span></div></div>
<div class="md-filters"><label for="mdLeague">COMPETICIÓN<select id="mdLeague"><option value="all">Todas las competiciones</option>${LEAGUES.map(l=>`<option value="${safe(l)}" ${league===l?'selected':''}>${safe(LABEL[l]||l)}</option>`).join('')}</select></label><label for="mdMarket">MERCADO<select id="mdMarket"><option value="all">Todos los mercados</option>${MARKETS.map(m=>`<option value="${safe(m)}" ${market===m?'selected':''}>${safe(m)}</option>`).join('')}</select></label><label for="mdModel">MODELO<select id="mdModel"><option value="all">Todas las versiones</option>${versions.map(v=>`<option value="${safe(v)}" ${model===v?'selected':''}>${safe(v)}</option>`).join('')}</select></label></div>
<div class="md-selection"><span>SELECCIÓN ACTUAL</span><strong>${pct(all.accuracy)}</strong><small>${all.correct}/${all.n} pronósticos acertados · Brier Score ${all.brier===null?'—':all.brier.toFixed(4)} · ${all.brierMatches}/${all.n} con distribución completa</small></div>
<div class="md-breakdown"><h3>${safe(title)}</h3>${leagueBars||'<p class="md-empty">Todavía no hay partidos evaluados para estos filtros.</p>'}</div>
<p class="md-disclaimer">Fuente: ${safe(source)}. El Brier Score es el error cuadrático medio normalizado de todas las opciones del mercado (menor es mejor). El acierto incluye las selecciones archivadas. El Brier se calcula sobre mercados con distribución completa. Las muestras pequeñas no garantizan resultados futuros. No son cuotas ni consejos de apuesta.</p>`;
document.getElementById('mdLeague').addEventListener('change',e=>{league=e.target.value;render()});document.getElementById('mdMarket').addEventListener('change',e=>{market=e.target.value;render()});
document.getElementById('mdModel').addEventListener('change',e=>{model=e.target.value;render()});
}
function fromArchive(data){
  const out=[];
  settled=0;
  for(const record of Object.values(data.records||{})){
    const result=record.result;
    if(!result||typeof result!=='object'||Array.isArray(result))continue;
    settled++;
    const {homeGoals:h,awayGoals:a}=result;
    if(!Number.isInteger(h)||!Number.isInteger(a)||h<0||a<0)continue;
    const actual={
      '1X2':h>a?'Victoria local':h===a?'Empate':'Victoria visitante',
      'Ambos marcan':h>0&&a>0?'Ambos marcan · Sí':'Ambos marcan · No',
      'Más/Menos 2,5':h+a>2?'Más de 2,5 goles':'Menos de 2,5 goles',
    };
    const predictions=record.predictions||{};
    for(const [market,choices] of Object.entries(CHOICES)){
      const entries=choices.filter(choice=>Object.hasOwn(predictions,choice))
        .map(choice=>[choice,predictions[choice]]);
      if((entries.length!==1&&entries.length!==choices.length)||
        entries.some(([,p])=>!Number.isFinite(p)||p<0||p>1))continue;
      const probabilities=Object.hasOwn(record,'distributions')?(record.distributions||{}):predictions;
      const values=choices.map(choice=>probabilities[choice]);
      let brier=null;
      if(values.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(values.reduce((sum,p)=>sum+p,0)-1)<=.01){
        brier=values.reduce((sum,p,i)=>sum+(p-Number(choices[i]===actual[market]))**2,0)/choices.length;
      }else if(entries.length===choices.length&&!Object.hasOwn(record,'distributions'))continue;
      const [best]=entries.reduce((best,entry)=>entry[1]>best[1]?entry:best);
      out.push({model:record.model??'desconocido',league:record.league??'desconocida',market,
        matches:1,correct:Number(best===actual[market]),brier,brier_matches:Number(brier!==null)});
    }
  }
  return out;
}
async function loadData(path){
  const response=await fetch('./data/'+path,{cache:'no-store'});
  if(!response.ok)throw Error('Datos no disponibles');
  return response.json();
}
function validReport(report){
  return report?.schema===3&&Number.isInteger(report.settled_records)&&
    Array.isArray(report.by_model_league_market)&&report.by_model_league_market.every(row=>
      row&&Number.isInteger(row.matches)&&row.matches>0&&
      Number.isInteger(row.correct)&&row.correct>=0&&row.correct<=row.matches&&
      Number.isInteger(row.brier_matches)&&row.brier_matches>=0&&row.brier_matches<=row.matches&&
      (row.brier_matches?Number.isFinite(row.brier)&&row.brier>=0&&row.brier<=1:row.brier===null));
}
let loadRequest=0;
async function load(){
  if(!el())return;
  const request=++loadRequest;
  el().innerHTML='<p class="md-empty">Cargando evaluación…</p>';
  const [reportResponse,archiveResponse]=await Promise.allSettled([
    loadData('model_evaluation.json'),
    loadData('prediction_history.json'),
  ]);
  if(request!==loadRequest)return;
  const report=reportResponse.value;
  const archive=archiveResponse.value;
  const hasArchive=archive?.records&&typeof archive.records==='object'&&!Array.isArray(archive.records);
  if(validReport(report)&&(!hasArchive||(report.archive_updated_at===archive.updatedAt&&
    report.total_records===Object.keys(archive.records).length))){
    rows=report.by_model_league_market.filter(row=>MARKETS.includes(row.market));
    settled=report.settled_records;
    source=hasArchive?'model_evaluation.json':'model_evaluation.json (histórico no disponible)';
  }else if(hasArchive){
    rows=fromArchive(archive);
    source='prediction_history.json (evaluación local)';
  }else{
    el().innerHTML='<p class="md-empty">No se pudieron cargar las estadísticas.</p>';
    return;
  }
  render();
}
window.matchlabLoadDashboard=load;
})();
