"""Build the public map snapshot. python3 scripts/skydex.py /path/to/macrogrants/skydex"""
import csv, json, re, sys, subprocess, urllib.request
from pathlib import Path
from collections import Counter
from math import isfinite
import yaml

repo = Path(sys.argv[1])
root = repo/'findings'
html = urllib.request.urlopen("https://skydex.org/", timeout=45).read().decode()
flight = ''.join(json.loads(a)[1] for a in re.findall(r'self.__next_f.push\((\[1,.*?\])\)</script>',html))
index = json.JSONDecoder().raw_decode(flight.split('"findings":',1)[1])[0]
assert len(index)>400 and len(index)==len(set(r['slug'] for r in index))
reports=[]
items=[]
def coords(ra,dec):
    try: a,b=float(ra),float(dec)
    except (ValueError,TypeError): return None
    if 0<=a<360 and -90<=b<=90 and (a or b): return [a,b]

def models(raw):
    # Restrict the match to explicit product names, not generic references to AI or statistical models.
    names=[]
    for pattern,label in [
        (r'(?:Opus|Fable|Sonnet) \d+(?:\.\d+)?|Claude(?!stronomy)\b(?:\s+(?:Code|Opus|Fable|Sonnet|Haiku)(?:\s+\d+(?:\.\d+)?)?)?', 'Claude'),
        (r'Codex(?: Astra)?\b','Codex'), (r'(?:Chat)?GPT[- ]?\d(?:\.\d+)?(?: Astra)?\b|ChatGPT\b','GPT'),
        (r'Gemini(?: \d+(?:\.\d+)?(?: Neon| Pro)?)?\b','Gemini')]:
        hits=[]
        for line in raw.splitlines():
            if re.search('github.com/|claude.ai/|gemini (south|north|observatory|telescope)|Gemini-[NS]|Gemini (GMOS|GNIRS)',line,re.I):continue
            if label=='Gemini' and not re.search('AI|agent|Claude|GPT|Codex|Gemini [23]',line,re.I):continue
            hits.extend(re.findall(r'\b(?:'+pattern+r')',line,re.I))
        if hits: names.append(max(hits,key=len).replace('claude','Claude').replace('codex','Codex'))
    return ', '.join(names)

def key(s): return re.sub('[^a-z0-9]','',s.lower())

def table(path):
    with path.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))

def sky_table(folder,batch):
    if not isinstance(batch,int) or batch<2: return []
    for path in sorted(folder.glob('*.csv'),key=lambda p:('catalog' not in p.name,p.name)):
        if path.stat().st_size>5_000_000:continue
        rows=table(path)
        if len(rows)!=batch:continue
        columns={key(k):k for k in rows[0]}
        for ra in ('radeg','ra','ramiddeg','rarefdeg','radeganchor','radegj2016','radegep2015p4','radegep2017p5','radeggaiadr3ep2016','ragal','rafirst'):
            dec='dec'+ra[2:]
            if ra not in columns or dec not in columns:continue
            entries=[]
            for n,r in enumerate(rows,1):
                p=coords(r[columns[ra]],r[columns[dec]])
                if not p:break
                name=next((r[columns[k]] for k in ['designation','trksub','id','name','candidateid','fashidr2','ticid','sourceid','gaiadr3sourceid','tic','target'] if k in columns and r[columns[k]]),None)
                entries.append((name,p))
            if len(entries)==batch:return entries
    return []

for idx,r in enumerate(index):
    slug=r['slug']
    assert re.fullmatch('[a-zA-Z0-9_-]+',slug)
    raw=(root/(slug+'.md')).read_text()
    meta=yaml.load(raw.split('---',2)[1],Loader=yaml.CSafeLoader)
    assert meta.get('status')!='withdrawn'
    v=meta.get('viewer_data') or {}
    folder=root/'code'/slug
    batch=meta.get('batch_count')
    model=models(raw)
    if slug=='2017-ht119':model='Claude, Codex (team announcement)'
    reports.append(dict(slug=slug,name=r['name'],description=r['shortDescription'],team=r['discoverer'],date=str(meta.get('discovered_date') or meta.get('date') or ''),kind=meta['kind'],status=meta.get('status',''),model=model,batch=batch))
    def add(name=None,el=None,point=None,obs=None):
        if el:
            el={k:float(el[k]) for k in ['a','e','i','node','peri','M0','epoch','n'] if k in el}
            assert all(map(isfinite,el.values())) and el['a']>0 and 0<=el['e']<1 and len(el) in (5,8)
        items.append(dict(report=idx,name=name or r['name'],el=el,sky=point,obs=obs))
    ref=v.get('orbits_file','')
    pos=coords(r.get('ra'),r.get('dec')) or coords((meta.get('coords') or {}).get('ra_deg'),(meta.get('coords') or {}).get('dec_deg'))
    if ref.endswith('orbits.json'):
        for ob in json.loads((folder/'orbits.json').read_text())['objects']:add(ob['trk'],ob['el'])
    elif ref.endswith('catalog.csv'):
        sightings={}
        for path in folder.glob('*.psv'):
            for line in path.read_text().splitlines():
                if not line.startswith('GCT') or '|' not in line:continue
                name,_,_,date,ra,dec,*_=line.split('|')
                if date>sightings.get(name,('',))[0]:sightings[name]=(date,coords(ra,dec))
        for row in table(folder/'catalog.csv'):
            name=row['id']
            element={k:row[h] for k,h in zip(['a','e','i','node','peri'],['a_au','e','i_deg','node_deg','peri_deg'])}
            if name=='GCT0136':element=v['el']
            if row.get('M_deg'):element.update(M0=row['M_deg'],epoch=row['epoch_jd_tdb'],n=360/365.25/float(row['period_yr']))
            obs,pt=sightings.get(name,(None,None))
            add(name,element,pt,obs)
    elif slug.startswith('mpc-itf-') and (folder/'orbits_and_checks.json').exists():
        for ob in json.loads((folder/'orbits_and_checks.json').read_text())['candidates']:
            el=ob['elements_bary_ecl_j2000']; el['epoch']=el['epoch_jd']
            add(ob['name'],el)
    elif 'el' in v:add(el=v['el'],point=pos)
    elif slug=='roman-pfac-sn-r1':
        for ob in json.loads((folder/'pfac_6_supernovae_summary.json').read_text())['confirmed_transients']:
            add(ob['id'],point=coords(ob['ra_deg'],ob['dec_deg']))
    elif (series:=sky_table(folder,batch)):
        for j,(label,xy) in enumerate(series,1):add(label or f"{r['name']} · {j}",point=xy)
    elif v.get('dots'):
        for j,(ra,dec,*_) in enumerate(v['dots'],1):add(f"{r['name']} · {j}",point=coords(ra,dec))
    else:add(point=pos)
assert set(range(len(reports)))==set(o['report'] for o in items)
print(len(reports),'reports,',len(items),'items,',sum(bool(r['model']) for r in reports),'with AI mentions')
print(Counter('orbit' if i['el'] and 'M0' in i['el'] else 'path' if i['el'] else 'sky' if i['sky'] else 'index' for i in items))
out=dict(commit=subprocess.check_output(['git','-C',str(repo),'rev-parse','HEAD'],text=True).strip(),reports=reports,items=items)
Path('public/data/skydex.json').write_text(json.dumps(out,ensure_ascii=False,allow_nan=False,separators=(',',':')))
