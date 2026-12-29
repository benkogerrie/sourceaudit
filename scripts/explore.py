import json,requests,time,collections,random
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/"
s=requests.Session();s.headers['User-Agent']="SourceAudit (https://sourceaudit.org)"
def ico(n):
    d=[int(c) for c in f"{n:07d}"];r=sum(a*b for a,b in zip(d,range(8,1,-1)))%11;return f"{n:07d}{(11-r)%10}"
pool={}
for term in ("pivovar","textil","energetika","nakladatelství","logistika","software","elektromontáže","strojírny","teplárna","slévárna"):
    st=0
    while True:
        r=s.post(B+"ekonomicke-subjekty/vyhledat",json={"obchodniJmeno":term,"pocet":100,"start":st},timeout=30)
        if r.status_code!=200: break
        d=r.json()
        for e in d['ekonomickeSubjekty']:
            if e.get('ico') and e.get('pravniForma') in('112','121','205'): pool[e['ico']]=e
        st+=100
        if st>=d['pocetCelkem'] or st>=1000: break
        time.sleep(.2)
for e in sorted(pool.values(),key=lambda e:e.get('datumVzniku')or'',reverse=True)[:12]: print('NEW',json.dumps([e['ico'],e['obchodniJmeno'],e.get('sidlo',{}).get('nazevObce'),e['datumVzniku']],ensure_ascii=False))
for path in("ekonomicke-subjekty-res/","ekonomicke-subjekty-vr/"):
    r=s.get(B+path+"06992030",timeout=20);print('FMT',path,r.status_code,r.text[:900])
rnd=random.Random("sourceaudit-cz-dissolved-1");n=0;c=collections.Counter();shown=0
for _ in range(420):
    i=ico(rnd.randint(2500000,2939999));r=s.get(B+"ekonomicke-subjekty/"+i,timeout=20);time.sleep(.1)
    if r.status_code!=404: continue
    q=s.get(B+"ekonomicke-subjekty-res/"+i,timeout=20);time.sleep(.1);c['res',q.status_code]+=1
    if q.status_code!=200: continue
    if shown<1: print('RAW',q.text[:1200]);shown+=1
    z=[x for x in q.json().get('zaznamy',[])]
    x=next((x for x in z if x.get('primarniZaznam')),z[0]) if z else {}
    if x.get('datumZaniku') and x.get('pravniForma') in('112','121','205','111','113'):
        n+=1;print('GONE',json.dumps([i,x.get('obchodniJmeno'),x.get('sidlo',{}).get('nazevObce'),x.get('pravniForma'),x.get('datumVzniku'),x['datumZaniku']],ensure_ascii=False))
        if n==14: break
print(c)
