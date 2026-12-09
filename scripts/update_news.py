#!/usr/bin/env python3
"""Public RSS headline discovery only. No injury confirmation or probability adjustment."""
import json, re, time, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

from archive_integrity import atomic_json, instant

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data'
DATA.mkdir(exist_ok=True)
CATS=[('lesion',r'\b(lesi[oó]n|lesionado|injur(?:y|ed)|hamstring|knee injury|out injured|infortunio|blessure|geblesseerd)\b'),('sancion',r'\b(sanci[oó]n|suspend(?:ed|ed for)|suspensi[oó]n|squalificat|geschorst|red card ban)\b'),('alineacion',r'\b(alineaci[oó]n|line.?up|starting xi|formazione|opstelling|titulares)\b'),('rotacion',r'\b(rotaci[oó]n|rotation|rested|descanso|rotazioni|turnover)\b')]
def classify(s):
 for cat,pattern in CATS:
  if re.search(pattern,s,re.I):return cat
 return 'general'
def read_rss(query):
 url='https://news.google.com/rss/search?'+urllib.parse.urlencode({'q':query+' when:7d','hl':'es','gl':'ES','ceid':'ES:es'})
 req=urllib.request.Request(url,headers={'User-Agent':'MatchLab/1.0 (RSS headline reader)'})
 with urllib.request.urlopen(req,timeout=12) as r:return ET.fromstring(r.read(700000))
def safe_link(value):
 try:
  parts=urllib.parse.urlsplit(value)
  return not any(char in value for char in '\\ \r\n\t') and parts.scheme=='https' and bool(parts.hostname) and parts.username is None and parts.password is None
 except ValueError:
  return False

def main():
 calendar=json.loads((DATA/'football.json').read_text(encoding='utf-8'))
 now=datetime.now(timezone.utc);limit=now+timedelta(days=7)
 if not timedelta(0)<=now-instant(calendar['updatedAt'])<=timedelta(hours=30):
  print('::warning::Calendario desactualizado; se conservan las noticias')
  return
 matches=calendar['matches']
 target=DATA/'news.json'
 previous=json.loads(target.read_text(encoding='utf-8')) if target.exists() else {}

 teams={}
 for m in matches:
  try:date=instant(m['utcDate'])
  except (ValueError,KeyError,TypeError):continue
  if m['league'] in calendar.get('errors',{}):continue
  if not now-timedelta(hours=3)<=date<=limit:continue
  for side in ('home','away'):
   team=(m.get(side) or {}).get('name','').strip()
   if len(team)>=4:teams.setdefault(team,m.get('league',''))
  if len(teams)>=24:break
 items=[];seen=set();failed_teams=set()
 for team,league in list(teams.items())[:24]:
  try:
   rss=read_rss('"'+team+'" (lesión OR baja OR sanción OR injury OR suspended OR alineación OR lineup)')
   for entry in rss.findall('./channel/item')[:5]:
    title=(entry.findtext('title') or '').strip();url=(entry.findtext('link') or '').strip()
    if not title or not safe_link(url) or url in seen:continue
    seen.add(url);source=(entry.findtext('source') or 'Google News RSS').strip()
    pub=(entry.findtext('pubDate') or '').strip()
    try:date=parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat()
    except (ValueError,TypeError):date=''
    items.append({'title':title[:250],'url':url,'source':source[:100],'published':date,'team':team,'league':league,'category':classify(title),'status':'unverified'})
  except Exception as e:
   failed_teams.add(team);print(f'::warning::Consulta RSS fallida ({type(e).__name__})')
  time.sleep(.15)
 if teams and len(failed_teams)==len(teams):
  print('::warning::Todas las consultas RSS fallaron; se conservan las noticias')
  return
 if not teams and any(match['league'] in calendar.get('errors',{}) for match in matches):
  print('::warning::Calendario parcial; se conservan las noticias')
  return
 for item in previous.get('items',[]):
  if item.get('team') in failed_teams and item.get('url') not in seen and safe_link(item.get('url','')):
   items.append({**item,'stale':True})
 items.sort(key=lambda item:item['published'],reverse=True)
 atomic_json(target,{'updatedAt':now.isoformat(),'source':'Google News RSS headlines',
                     'calendarUpdatedAt':calendar['updatedAt'],'items':items[:120],'feedsFailed':len(failed_teams)})
 print(f'Noticias: {len(items)}, equipos: {len(teams)}, consultas fallidas: {len(failed_teams)}')
if __name__=='__main__':main()
