import json,requests,time,hashlib,collections
import inventory as inv
from mcpclient import MCP,result_text
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty"
s=requests.Session();s.headers['User-Agent']=inv.UA
def ico(n):
    d=[int(c) for c in f"{n:07d}"];r=sum(a*b for a,b in zip(d,range(8,1,-1)))%11;return f"{n:07d}{(11-r)%10}"
import random
rnd=random.Random("sourceaudit-cz-dissolved-1");dead=[];st=collections.Counter()
for _ in range(420):
    i=ico(rnd.randint(2500000,2939999));r=s.get(f"{B}/{i}",timeout=20)
    if r.status_code!=200: st[r.status_code]+=1;time.sleep(.12);continue
    d=r.json();z=d.get('datumZaniku');f=d.get('pravniForma');st[(f,bool(z))]+=1
    if z and f in("111","112","113","121","205"):
        dead.append(d);print('DEAD',json.dumps([i,d.get('obchodniJmeno'),d.get('sidlo',{}).get('nazevObce'),f,d.get('datumVzniku'),z,d.get('seznamRegistraci',{}).get('stavZdrojeVr'),d.get('seznamRegistraci',{}).get('stavZdrojeRos')],ensure_ascii=False))
    if len(dead)==16: break
    time.sleep(.12)
print('STAT',st.most_common(20))
act=[{'ico':'06992030'}];fake=['96759691']
if not dead: dead=[{'ico':'25083325'}]
S=[("https://ares.cz-agents.dev/mcp","lookup_by_ico","ico",{}),("https://alertviz.com/api/eurokyb/mcp","check_czech_company_kyb","ico",{}),("https://czid.casuyi.com/mcp","company_lookup","id",{}),("https://firmastat.cz/mcp","detail_firmy","ico",{}),("https://icoprosim.cz/api/mcp","lookup_czech_company","ico",{}),("https://mcp.ciad.cz/mcp","get_company","ico",{}),("https://rejstrikdata.cz/mcp","get_company","ico",{}),("https://vidimus.cz/api/v1/mcp","get_company","ico",{"country":"CZ"})]
inv.install_guards()
for u,t,a,x in S:
    c=MCP(u,timeout=25);c.initialize()
    for lab,i in(('ACTIVE',act[-1]['ico']),('DEAD',dead[-1]['ico']),('FAKE',fake[-1])):
        r=c.call(t,{a:i,**x});print('\n@@@',u,lab,i,r.get('status'),r.get('ms'),result_text(r.get('msg')).replace('\n',' ')[:1500]);time.sleep(1)
    if t=="company_lookup":
        r=c.call("entity_status",{"id":dead[-1]['ico']});print('\n@@@ entity_status',result_text(r.get('msg'))[:1200])
