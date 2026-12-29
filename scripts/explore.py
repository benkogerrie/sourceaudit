import json,requests,time,collections,random
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/"
s=requests.Session();s.headers['User-Agent']="SourceAudit (https://sourceaudit.org)"
def ico(n):
    d=[int(c) for c in f"{n:07d}"];r=sum(a*b for a,b in zip(d,range(8,1,-1)))%11;return f"{n:07d}{(11-r)%10}"
rnd=random.Random("sourceaudit-cz-dissolved-1");n=0;c=collections.Counter();shown=0
cur=lambda l:[x for x in l or [] if not x.get('datumVymazu')] or (l or [{}])
for _ in range(420):
    i=ico(rnd.randint(2500000,2939999));r=s.get(B+"ekonomicke-subjekty/"+i,timeout=20);time.sleep(.1)
    if r.status_code!=404: continue
    q=s.get(B+"ekonomicke-subjekty-vr/"+i,timeout=20);time.sleep(.1);c['vr',q.status_code]+=1
    if q.status_code!=200: continue
    z=q.json()['zaznamy'];x=next((x for x in z if x.get('primarniZaznam')),z[0])
    if shown<1: print('RAW',json.dumps({k:(v if not isinstance(v,(list,dict)) else (v[:2] if isinstance(v,list) else v)) for k,v in x.items() if k in('datumVymazu','datumZapisu','stavSubjektu','spisovaZnacka','obchodniJmeno','pravniForma','rejstrik','insolvence','datumAktualizace')},ensure_ascii=False)[:1500],list(x));shown+=1
    n+=1;print('GONE',json.dumps([i,x.get('stavSubjektu'),x.get('datumZapisu'),x.get('datumVymazu'),x['obchodniJmeno'][-1],cur(x.get('pravniForma'))[-1].get('hodnota')],ensure_ascii=False))
    if n==16: break
print(c)
