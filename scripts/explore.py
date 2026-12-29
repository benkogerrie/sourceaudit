import json,requests,time,hashlib,collections
import inventory as inv
from mcpclient import MCP,result_text
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty"
s=requests.Session();s.headers['User-Agent']=inv.UA
def ico(n):
    d=[int(c) for c in f"{n:07d}"];r=sum(a*b for a,b in zip(d,range(8,1,-1)))%11;return f"{n:07d}{(11-r)%10}"
pool={}
for term in ("strojírny","pivovar","mlékárna","sklárna","papírna","cukrovar","slévárna","textil","energetika","vodárna","teplárna","lékárna","nakladatelství","logistika","stavební podnik","zemědělské družstvo","software","elektromontáže"):
    st=0
    while True:
        r=s.post(B+"/vyhledat",json={"obchodniJmeno":term,"pocet":100,"start":st},timeout=30)
        if r.status_code!=200: print(term,r.status_code,r.text[:120]);break
        d=r.json()
        for e in d['ekonomickeSubjekty']:
            if e.get('ico'): pool[e['ico']]=e
        st+=100
        if st>=d['pocetCelkem'] or st>=1000: print(term,d['pocetCelkem']);break
        time.sleep(.2)
forms=collections.Counter((e.get('pravniForma'),bool(e.get('datumZaniku'))) for e in pool.values());print(len(pool),forms.most_common(30))
FORMS={"111","112","113","121","205","301","421","141"}
P=[e for e in pool.values() if e.get('pravniForma') in FORMS]
h=lambda e:hashlib.sha256(("sourceaudit-cz-1:"+e['ico']).encode()).hexdigest()
act=sorted([e for e in P if not e.get('datumZaniku')],key=h);dead=sorted([e for e in P if e.get('datumZaniku')],key=h)
print(len(act),len(dead))
for lab,l in(('ACT',act[:26]),('DEAD',dead[:18])):
    for e in l:
        r=s.get(f"{B}/{e['ico']}",timeout=20);d=r.json() if r.status_code==200 else {}
        print(lab,json.dumps([e['ico'],r.status_code,d.get('obchodniJmeno'),d.get('sidlo',{}).get('nazevObce'),d.get('pravniForma'),d.get('datumVzniku'),d.get('datumZaniku')],ensure_ascii=False));time.sleep(.2)
fake=[]
n=9731402
while len(fake)<8:
    i=ico(n);r=s.get(f"{B}/{i}",timeout=20)
    if r.status_code==404: fake.append(i)
    n-=7919;time.sleep(.2)
print('FAKE',fake)
S=[("https://ares.cz-agents.dev/mcp","lookup_by_ico","ico",{}),("https://alertviz.com/api/eurokyb/mcp","check_czech_company_kyb","ico",{}),("https://czid.casuyi.com/mcp","company_lookup","id",{}),("https://firmastat.cz/mcp","detail_firmy","ico",{}),("https://icoprosim.cz/api/mcp","lookup_czech_company","ico",{}),("https://mcp.ciad.cz/mcp","get_company","ico",{}),("https://rejstrikdata.cz/mcp","get_company","ico",{}),("https://vidimus.cz/api/v1/mcp","get_company","ico",{"country":"CZ"})]
inv.install_guards()
for u,t,a,x in S:
    c=MCP(u,timeout=25);c.initialize()
    for lab,i in(('ACTIVE',act[-1]['ico']),('DEAD',dead[-1]['ico']),('FAKE',fake[-1])):
        r=c.call(t,{a:i,**x});print('\n@@@',u,lab,i,r.get('status'),r.get('ms'),result_text(r.get('msg')).replace('\n',' ')[:1500]);time.sleep(1)
    if t=="company_lookup":
        r=c.call("entity_status",{"id":dead[-1]['ico']});print('\n@@@ entity_status',result_text(r.get('msg'))[:1200])
