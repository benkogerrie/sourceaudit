import json,requests,time,collections,random
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/"
s=requests.Session();s.headers['User-Agent']="SourceAudit (https://sourceaudit.org)"
def ico(n):
    d=[int(c) for c in f"{n:07d}"];r=sum(a*b for a,b in zip(d,range(8,1,-1)))%11;return f"{n:07d}{(11-r)%10}"
rnd=random.Random("sourceaudit-cz-dissolved-2");n=0;c=collections.Counter();end=time.time()+780
while n<9 and time.time()<end:
    i=ico(rnd.randint(2400000,2939999))
    q=s.get(B+"ekonomicke-subjekty-vr/"+i,timeout=20);time.sleep(.22);c[q.status_code]+=1
    if q.status_code!=200: continue
    z=q.json()['zaznamy'];x=next((x for x in z if x.get('primarniZaznam')),z[0]);c[x.get('stavSubjektu')]+=1
    if x.get('stavSubjektu')!='ZANIKLY': continue
    f=(x.get('pravniForma')or[{}])[-1].get('hodnota')
    print('GONE',json.dumps([i,x.get('datumZapisu'),x.get('datumVymazu'),x['obchodniJmeno'][-1]['hodnota'],f],ensure_ascii=False),flush=True)
    n+=f in('112','121','205')
print('COUNT',c)
