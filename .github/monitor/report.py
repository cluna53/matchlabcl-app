"""Read-only, finite news quality audit. Never writes to the checkout."""
import collections
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import statistics
import sys
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
START = dt.date(2026, 12, 20)
END = START + dt.timedelta(days=13)
MADRID = ZoneInfo('Europe/Madrid')
FEEDS = {f'https://www.{host}/feed/news.xml'+suffix: host
         for host in ('vi.nl','voetbalprimeur.nl')
         for suffix in ('','?tagPath=%2Fclubs%2Fajax','?tagPath=%2Fclubs%2Fpsv')}
RULES = {'lesion':r'blessure\w*|geblesseerd|hamstring',
         'sancion':r'geschorst|schorsing','recuperacion':r'hersteld|terug in de selectie|weer fit',
         'duda':r'twijfel\w*|onzeker','alineacion':r'opstelling\w*|basiself','rotacion':r'rotatie\w*'}


def norm(value):
    ascii_value = unicodedata.normalize('NFKD',value.lower()).encode('ascii','ignore').decode()
    return ' '.join(re.findall('[a-z0-9]+',ascii_value))


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def read(url):
    request = urllib.request.Request(url,headers={'User-Agent':'MatchLab/1.0 RSS'})
    with urllib.request.build_opener(NoRedirect).open(request,timeout=10) as response:
        raw = response.read(2000001)
    if len(raw)>2000000 or b'<!ENTITY' in raw.upper():
        raise ValueError('xml')
    return ET.fromstring(raw).findall('./channel/item')[:100]


def roster(path):
    # Runs separately with the existing free football-data credential.
    sys.path.insert(0,str(ROOT/'scripts'))
    from update_data import LEAGUES, TOKEN, get
    squads, errors = {}, {}
    for code,league in LEAGUES.items():
        try:
            if not TOKEN:
                raise ValueError('token')
            for club in get('/competitions/'+code+'/teams')['teams']:
                players = {p['id']:p['name'] for p in club.get('squad',[]) if p.get('id') and p.get('name')}
                if players:
                    squads.setdefault(club['id'],players)
        except Exception as exc:
            errors[league] = type(exc).__name__
    path.write_text(json.dumps(dict(squads=squads,errors=errors)))


def scan(now,calendar,clubs,squads,fetch=read):
    leagues = {league:{str(row['teamId']) for row in rows} for league,rows in calendar['standings'].items()}
    targets = set().union(*leagues.values())
    directory = {key:clubs[key] for key in targets if key in clubs}
    for match in calendar['matches']:
        for side in ('home','away'):
            team = match[side]
            if str(team['id']) in targets:
                directory.setdefault(str(team['id']),dict(name=team['name'],aliases=[norm(team['name'])]))
    stats, evidence, seen, ages = {}, [], set(), []
    mentions, relevant = collections.Counter(), collections.Counter()
    for url,host in FEEDS.items():
        row = stats[url] = dict(read=0,invalid=0,duplicates=0,expired=0,fresh=0,accepted=0)
        try:
            entries = fetch(url)
            if not entries:
                raise ValueError('empty')
            for entry in entries:
                row['read'] += 1
                title = (entry.findtext('title') or '').strip()
                link = (entry.findtext('link') or '').strip()
                try:
                    parts = urllib.parse.urlsplit(link)
                    published = parsedate_to_datetime(entry.findtext('pubDate') or '')
                    if (not title or len(title)>500 or parts.scheme!='https' or parts.netloc not in (host,'www.'+host)
                            or published.utcoffset() is None or published>now):
                        raise ValueError('entry')
                except (TypeError,ValueError,OverflowError):
                    row['invalid'] += 1
                    continue
                hours = (now-published).total_seconds()/3600
                if hours>168:
                    row['expired'] += 1
                    continue
                row['fresh'] += 1
                text = ' '+norm(title)+' '
                key = (host,parts.path,text)
                if key in seen:
                    row['duplicates'] += 1
                    continue
                seen.add(key)
                ages.append(hours)
                ids = sorted(i for i,c in directory.items() if any(' '+a+' ' in text for a in c['aliases']))
                mentions.update(ids)
                if not ids or re.search(r'\b(gerucht\w*|vrouwen|jeugd|niet geblesseerd|geen blessure|niet geschorst|vorig seizoen)\b',text):
                    continue
                tags = [k for k,v in RULES.items() if re.search(r'\b(?:'+v+r')\b',text)]
                if not tags:
                    continue
                relevant.update(ids)
                row['accepted'] += 1
                candidates = [(team,pid) for team in ids for pid,name in squads['squads'].get(team,{}).items()
                              if len(norm(name).split())>1 and ' '+norm(name)+' ' in text]
                evidence.append(dict(source=url,url=link,title=title,observedAt=now.isoformat(),
                    published=published.isoformat(),teams=ids,topics=tags,
                    candidate=candidates[0] if len(candidates)==1 else None,
                    revision=digest(link+title+published.isoformat())))
        except Exception as exc:
            row['error'] = type(exc).__name__
    stamp = dt.datetime.fromisoformat(calendar['updatedAt'])
    return dict(observedAt=now.isoformat(),date=str(now.astimezone(MADRID).date()),sources=stats,
        teams=len(targets),searched=len(directory) if seen else 0,unknown=sorted(targets-directory.keys()),
        mentions=dict(mentions),relevant=dict(relevant),teamsWithNews=len(relevant),
        leagues={l:dict(registered=len(ids),searched=len(ids & directory.keys()) if seen else 0,
                        mentioned=len(ids & mentions.keys()),withNews=len(ids & relevant.keys()))
                 for l,ids in leagues.items()},errors=sum('error' in s for s in stats.values()),
        unavailable=sum(not s['fresh'] for s in stats.values()),duplicates=sum(s['duplicates'] for s in stats.values()),
        medianAgeHours=round(statistics.median(ages),2) if ages else None,
        maxAgeHours=round(max(ages),2) if ages else None,unique=len(seen),evidence=evidence,
        calendarUpdatedAt=calendar['updatedAt'],calendarStale=not 0<=(now-stamp).total_seconds()<=108000,
        calendarErrors=sorted(calendar.get('errors',{})),squads=len(squads['squads']),squadErrors=squads['errors'])


def report(days,until):
    lines=['# MatchLab · Calidad de noticias','',f'Periodo del {START} al {END}. Corte {until}.',
           'Fuentes RSS neerlandesas autorizadas. Una mención no verifica una baja. Sin noticias no significa plantilla completa.',
           '', '| Día Madrid | Equipos buscados | Con noticias | RSS sin datos recientes | Errores | Duplicados | Edad mediana h | Plantillas |',
           '|---|---:|---:|---:|---:|---:|---:|---:|']
    for i in range(14):
        date=START+dt.timedelta(days=i)
        if date>until:
            break
        d=days.get(str(date))
        if not d:
            lines.append(f'|{date}|Sin medición|—|—|—|—|—|—|')
            continue
        lines.append(f"|{date}|{d['searched']}/{d['teams']}|{d['teamsWithNews']}|{d['unavailable']}|{d['errors']}|{d['duplicates']}|{d['medianAgeHours']}|{d['squads']}|")
    lines.extend(['',f'Días medidos {len(days)}/14. Días ausentes sin imputar.','',
                  '## Desglose del último corte'])
    if days:
        last=days[max(days)]
        for league,x in last['leagues'].items():
            lines.append(f"- {league} · {x['searched']}/{x['registered']} buscados, {x['mentioned']} mencionados y {x['withNews']} con noticias.")
        for url,x in last['sources'].items():
            lines.append(f"- {url} · {x['fresh']}/{x['read']} recientes, {x['accepted']} relevantes, {x.get('error','sin error técnico')}.")
        for day,d in sorted(days.items()):
            if d['calendarStale'] or d['calendarErrors'] or d['squadErrors'] or d['unknown'] or d['unavailable'] or d['squads']<d['teams']:
                lines.append(f"- Incidencia {day} · revisar calendario, plantillas o canales incompletos en el JSON diario.")
        lines.append(f"\nEquipos distintos con noticias en el periodo: {len(set().union(*(d['relevant'] for d in days.values())))}.")
    lines.append('Sin etiquetado independiente no se certifican exactitud, identidad ni bajas.')
    return '\n'.join(lines)+'\n'


def main():
    now=dt.datetime.now(dt.timezone.utc)
    day=now.astimezone(MADRID).date()
    if not START-dt.timedelta(days=1)<=day<=END+dt.timedelta(days=1):
        return
    if sys.argv[1]=='roster':
        if day<=END:
            roster(Path(sys.argv[2]))
        return
    out=Path(sys.argv[2])
    out.mkdir(exist_ok=True)
    days={}
    for path in sorted(Path(sys.argv[3]).glob('*/day.json')):
        row=load(path)
        if str(START)<=row['date']<=str(min(day,END)):
            days[row['date']]=row
    if day<=END:
        row=scan(now,load(ROOT/'data/football.json'),load(HERE/'clubs.json'),load(Path(sys.argv[4])))
        (out/'day.json').write_text(json.dumps(row,ensure_ascii=False,indent=2))
        if day>=START:
            days[str(day)]=row
        else:
            print('Prueba previa al periodo',row['searched'],row['teams'],row['errors'],row['squads'])
    content=report(days,min(END,day))
    (out/'informe.md').write_text(content)
    if day>=END:
        (out/'consolidado.json').write_text(json.dumps(days,ensure_ascii=False))
        (out/'consolidado.md').write_text(content)
    print(content)


if __name__=='__main__':
    main()
