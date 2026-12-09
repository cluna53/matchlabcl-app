const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const exec = require('node:child_process').execFileSync;
const { chromium, webkit, devices } = require('playwright');
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const os = require('node:os');

const root = path.join(__dirname, '..');
const base = 'f83a30a3685580150a0cb8ec439729610689a05e';
const reference = file => JSON.parse(exec('git', ['show', base+':data/'+file+'.json'], {cwd: root}));
const calendar = reference('football');
const history = reference('prediction_history');
const news = reference('news');
const temp = mkdtempSync(path.join(os.tmpdir(), 'matchlab-browser-'));
let report;
try {
  const evaluation = path.join(temp, 'evaluation.json');
  const archive = path.join(temp, 'history.json');
  writeFileSync(archive, JSON.stringify(history));
  exec(process.env.PYTHON || 'python3', ['-B', 'scripts/evaluate_model.py', archive, '--output', evaluation], {cwd:root});
  report = JSON.parse(readFileSync(evaluation, 'utf8'));
} finally {
  rmSync(temp, {recursive:true,force:true});
}

const match = calendar.matches.find(match =>
  history.records[match.id] && ['TIMED', 'SCHEDULED'].includes(match.status));
assert.ok(match);
const now = Date.parse(calendar.updatedAt) + 3600000;
const unavailable = {...match, id:900000000, utcDate:new Date(now-300000).toISOString(), status:'FINISHED'};
calendar.matches.push(unavailable);
news.items.push({title:'Enlace descartado', url:'javascript:void(0)'});

let calendarError = false;
let staleReport = false;
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const server = http.createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.replace(/^\/matchlab\//, '') || 'index.html';
  if (name === 'data/football.json' && calendarError) {
    res.writeHead(503).end();
    return;
  }
  const fixed = {'data/football.json':calendar, 'data/prediction_history.json':history, 'data/news.json':news,
    'data/model_evaluation.json':staleReport?{...report,archive_updated_at:'2000-01-01'}:report};
  const headers = {'Content-Type': types[path.extname(name)], 'Cache-Control':'no-store'};
  try {
    const body = fixed[name] ? JSON.stringify(fixed[name]) : await readFile(path.join(root, name));
    res.writeHead(200, headers).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

async function checkNavigationAndFilters(page, touch){
  const nav = page.getByRole('navigation', {name:'Navegación principal'});
  const destinations = ['Inicio','Histórico','Datos','Noticias'];
  assert.equal(await nav.getByRole('button').count(), destinations.length);
  for(const [index,name] of destinations.entries()){
    assert.equal(await nav.getByRole('button',{name,exact:true}).getAttribute('id'),
      await nav.getByRole('button').nth(index).getAttribute('id'));
  }
  assert.equal(await nav.getByRole('button',{name:'Inicio'}).getAttribute('aria-current'),'page');
  assert.equal(await page.locator('#viewFiltros').count(), 0);

  const filters=page.getByRole('group',{name:'Filtros de partidos',exact:true});
  const competition=filters.locator('#leagueFilter');
  const markets=filters.locator('#marketFilter');
  const leagueSummary=competition.locator('summary');
  const marketSummary=markets.locator('summary');
  const date=filters.getByLabel('Fecha',{exact:true});
  assert.equal(await date.inputValue(),'7');
  assert.equal(await competition.locator('#leagueCount').textContent(),'1 de 6');
  assert.equal(await markets.locator('#marketCount').textContent(),'1 de 6');

  await date.selectOption('all');
  const matching=calendar.matches.filter(item=>item.league===match.league).length;
  assert.equal(await page.locator('[data-match]').count(),matching);
  await leagueSummary.focus();
  await page.keyboard.press('Enter');
  assert.equal(await competition.evaluate(node=>node.open),true);
  await competition.getByRole('button',{name:'Deseleccionar todas'}).click();
  assert.equal(await competition.locator('#leagueCount').textContent(),'0 de 6');
  assert.equal(await page.locator('[data-match]').count(),0);
  await competition.getByRole('button',{name:'Seleccionar todas',exact:true}).click();
  assert.equal(await page.locator('[data-match]').count(),calendar.matches.length);
  assert.equal(await competition.locator('#leagueCount').textContent(),'6 de 6');
  await page.keyboard.press('Escape');
  assert.equal(await competition.evaluate(node=>node.open),false);
  assert.equal(await leagueSummary.evaluate(node=>node===document.activeElement),true);

  if(touch)await marketSummary.tap();
  else await marketSummary.click();
  await markets.getByRole('button',{name:'Seleccionar todas',exact:true}).click();
  assert.equal(await markets.locator('#marketCount').textContent(),'6 de 6');
  await markets.getByRole('button',{name:'Deseleccionar todas'}).click();
  assert.equal(await markets.locator('#marketCount').textContent(),'0 de 6');
  const goals=markets.getByRole('checkbox',{name:'Goles',exact:true});
  await goals.focus();
  await page.keyboard.press('Space');
  assert.equal(await goals.isChecked(),true);
  assert.equal(await markets.locator('#marketCount').textContent(),'1 de 6');
  await page.keyboard.press('Escape');

  await leagueSummary.click();
  await competition.getByRole('button',{name:'Deseleccionar todas'}).click();
  const leagueInputs=competition.locator('[data-league]');
  const selectedLeagues=[];
  for(const index of [0,1]){
    const input=leagueInputs.nth(index);
    await input.check();
    selectedLeagues.push(await input.getAttribute('data-league'));
  }
  assert.equal(await competition.locator('#leagueCount').textContent(),'2 de 6');
  assert.equal(await page.locator('[data-match]').count(),calendar.matches.filter(item=>selectedLeagues.includes(item.league)).length);
  await page.reload();
  await page.locator('#dataStatus').getByText(/Datos reales/).waitFor();
  assert.equal(await date.inputValue(),'all');
  assert.equal(await competition.locator('#leagueCount').textContent(),'2 de 6');
  assert.equal(await markets.locator('#marketCount').textContent(),'1 de 6');
  await marketSummary.click();
  assert.equal(await goals.isChecked(),true);
  await page.locator('#resetFilters').click();
  assert.equal(await markets.evaluate(node=>node.open),false);
  assert.equal(await date.inputValue(),'7');
  assert.equal(await competition.locator('#leagueCount').textContent(),'6 de 6');
  assert.equal(await markets.locator('#marketCount').textContent(),'6 de 6');
  await page.reload();
  await page.locator('#dataStatus').getByText(/Datos reales/).waitFor();
  assert.equal(await date.inputValue(),'7');
  assert.equal(await competition.locator('#leagueCount').textContent(),'6 de 6');
}

async function check(browserType, device, origin) {
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext({...devices[device], timezoneId:'Europe/Madrid'});
    await context.route(url=>new URL(url).origin!==new URL(origin).origin, route=>route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let newsFetches=0;
    page.on('request', request=>{if(request.url().endsWith('/data/news.json'))newsFetches++;});
    await page.addInitScript(seed=>{
      const key='matchlab-filters-v4';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(seed));
    },{leagues:[match.league],markets:['BTTS']});
    await page.clock.setFixedTime(new Date(now));
    await page.goto(origin);
    await page.locator('#dataStatus').getByText(/Datos reales/).waitFor();
    await checkNavigationAndFilters(page,devices[device].hasTouch);
    await page.getByLabel('Fecha',{exact:true}).selectOption('all');
    await page.locator(`[data-match="${match.id}"]`).click();
    await page.getByText('Pronóstico archivado', {exact:true}).waitFor();
    await page.locator('#closeModal').click();
    await page.locator('[data-match="900000000"]').click();
    await page.getByText('Sin pronóstico disponible', {exact:true}).waitFor();
    assert.equal(await page.locator('#modalContent .prediction-card').count(), 0);
    await page.locator('#closeModal').click();
    await page.locator('#navInfo').click();
    await page.selectOption('#mdModel','poisson-v10');
    assert.match(await page.locator('.md-selection').innerText(), /383\/717.*Brier Score —.*0\/717/s);
    await page.locator('.md-disclaimer').getByText(/model_evaluation.json/).waitFor();
    assert.equal(await page.locator('#viewDatos #newsDashboard').count(),0);
    assert.equal(newsFetches,0);
    await page.locator('#navNews').click();
    await page.locator('.news-item').first().waitFor();
    assert.equal(await page.locator('#navNews').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('#modelDashboard').isVisible(),false);
    assert.equal(await page.getByText('Enlace descartado').count(), 0);
    const newsLeague=page.locator('#newsLeague');
    const newsType=page.locator('#newsType');
    const category=news.items.find(item=>item.category==='lesion');
    await newsLeague.selectOption(category.league);
    await newsType.focus();
    await newsType.selectOption('lesion');
    const filtered=news.items.filter(item=>item.league===category.league&&item.category==='lesion').slice(0,35);
    const articles=await page.locator('.news-item a').allTextContents();
    assert.deepEqual(articles,filtered.map(item=>item.title));
    assert.equal(await newsType.evaluate(node=>node===document.activeElement),true);
    assert.match(await page.locator('.news-item').first().innerText(),new RegExp(filtered[0].published.slice(0,10)));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('#navSaved').click();
    await page.locator('.history-card').first().waitFor();
    assert.equal(await page.locator('.history-card').count(),Object.keys(history.records).length);
    await page.locator('#navNews').click();
    assert.equal(await newsLeague.inputValue(),category.league);
    assert.equal(await newsType.inputValue(),'lesion');
    staleReport = true;
    await page.locator('#navInfo').click();
    await page.locator('.md-disclaimer').getByText(/evaluación local/).waitFor();
    assert.match(await page.locator('.md-selection').innerText(), /383\/717/);
    staleReport = false;
    await page.locator('#navSaved').click();

    if (device === 'Pixel 7') {
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.locator('#dataStatus').getByText(/Datos reales/).waitFor();
      calendarError = true;
      await page.locator('#refresh').click();
      await page.getByText(/Sin conexión con la publicación/).waitFor();
      calendarError = false;
      await context.setOffline(true);
      await page.reload();
      await page.locator('#navSaved').click();
      await page.locator('.history-card').first().waitFor();
      await context.setOffline(false);
    }
    assert.deepEqual(errors, []);
    console.log(`${browserType.name()} (${device}): navegación, pronóstico archivado, filtros y datos verificados`);
  } finally {
    await browser.close();
  }
}

server.listen(0, '127.0.0.1', async () => {
  const origin = `http://127.0.0.1:${server.address().port}/matchlab/`;
  try {
    if (process.env.BROWSER !== 'webkit') {
      await check(chromium, 'Pixel 7', origin);
      await check(chromium, 'Desktop Chrome', origin);
    }
    if (process.env.BROWSER !== 'chromium') await check(webkit, 'iPhone 13', origin);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
