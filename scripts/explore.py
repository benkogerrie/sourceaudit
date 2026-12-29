import json,requests,time
import inventory as inv
from mcpclient import MCP
U="""https://ares.cz-agents.dev/mcp https://alertviz.com/api/eurokyb/mcp https://connect.repository.business/c/free https://czid.casuyi.com/mcp https://firmastat.cz/mcp https://icoprosim.cz/api/mcp https://mcp.ciad.cz/mcp https://mcp.richteg.com/mcp/company https://rejstrikdata.cz/mcp https://vidimus.cz/api/v1/mcp https://dd.cz-agents.dev/mcp https://api.strale.io/mcp/company-check https://api.opencheck.world/mcp https://mcp.companyregistryapi.com/mcp https://eubusiness.openkrill.app/mcp""".split()
inv.install_guards()
for u in U:
    c=MCP(u,timeout=20);r=c.initialize();m=(r.get('msg')or{}).get('result')or{}
    t,_=c.list_tools() if c.proto else ([],0)
    print('\n#####',u,r.get('status'),json.dumps(m.get('serverInfo')),str(m.get('instructions'))[:700].replace('\n',' '))
    for x in t:
        n=x['name'].lower()
        if any(k in n for k in('compan','firm','lookup','ico','entity','detail','check_cz','payee','kyb','search','verify')):
            print('  *',x['name'],'|',str(x.get('description'))[:420].replace('\n',' '),'|',json.dumps(x.get('inputSchema',{}).get('properties',{}))[:500],'| req',x.get('inputSchema',{}).get('required'),'|',json.dumps(x.get('annotations')))
B="https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty"
s=requests.Session();s.headers['User-Agent']=inv.UA
for i in ("45274649","00177041","26168685","27082440","99999994"):
    r=s.get(f"{B}/{i}",timeout=20);print('\nARES',i,r.status_code,r.text[:1500]);time.sleep(.3)
for q in ({"obchodniJmeno":"v likvidaci","pocet":5,"start":0},{"obchodniJmeno":"strojírny","pocet":5,"start":0},{"obchodniJmeno":"odštěpný závod","pocet":3,"start":0}):
    r=s.post(B+"/vyhledat",json=q,timeout=30);print('\nSEARCH',q,r.status_code)
    try:
        d=r.json();print(d.get('pocetCelkem'),[(e['ico'],e['obchodniJmeno'],e.get('pravniForma'),e.get('datumVzniku'),e.get('datumZaniku'),e.get('sidlo',{}).get('nazevObce')) for e in d.get('ekonomickeSubjekty',[])],str(d)[:200])
    except Exception as e: print(r.text[:300],e)
