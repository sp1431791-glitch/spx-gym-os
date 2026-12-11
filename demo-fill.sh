#!/bin/bash
cd /downloads/spx-gym-os
B=http://127.0.0.1:8099
J='{"email":"owner.a@demo.test","password":"demo1234"}'
CK=$(curl -s -i -m 8 -X POST $B/api/login -H 'content-type: application/json' -H 'x-requested-with: spx' -d "$J" | grep -i '^set-cookie' | sed 's/.*spx=\([^;]*\).*/\1/')
export CK
python3 - <<'PY'
import json,os,urllib.request
ck=os.environ['CK']; B='http://127.0.0.1:8099'
def call(m,p,b=None):
    d=json.dumps(b).encode() if b is not None else None
    r=urllib.request.Request(B+'/api'+p,data=d,method=m,headers={'content-type':'application/json','x-requested-with':'spx','cookie':'spx='+ck})
    try:
        with urllib.request.urlopen(r,timeout=15) as x: return x.status, json.loads(x.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
plan=call('GET','/plans')[1][0]
print('plan',plan['name'],plan['price_paise'])
existing={m['full_name'] for m in call('GET','/members')[1]}
people=[('Demo Member 3','paid'),('Demo Member 4','pending'),('Demo Member 5','paid'),('Demo Member 6','pending')]
nums={}
for i,(name,pay) in enumerate(people):
    if name in existing: print('skip',name); continue
    s,j=call('POST','/members',{'full_name':name,'whatsapp_number':'+9190000%05d'%(1000+i),'plan_id':plan['id'],'payment_status':pay,'payment_method':'cash'})
    print(name,pay,'->',s, j.get('member_code') or j.get('error'))
ms=call('GET','/members')[1]
print('members now',len(ms))
# a few visits today so attendance and the member app are not empty
for m in ms:
    if m['full_name'] in ('Member A1','Demo Member 3','Demo Member 5'):
        s,j=call('POST','/attendance/manual',{'member_id':m['id'],'direction':'in'})
        print('checkin',m['full_name'],s,j.get('checked') or j.get('error'))
s,j=call('POST','/gym-messages',{'title':'Gym timing','body':'Kal se gym subah 6 baje khulega. Aapka swagat hai.','audience':'all'})
print('message',s,j)
PY
echo "--- fees"
curl -s -m 8 $B/api/fees -H 'x-requested-with: spx' -H "cookie: spx=$CK" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("pending",d["pending_paise"]//100,"count",d["pending_count"],"collected",d["collected_month_paise"]//100)'
echo "--- dash"
curl -s -m 8 "$B/api/dashboard?range=month" -H 'x-requested-with: spx' -H "cookie: spx=$CK" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("total",d["total_members"],"active",d["active_members"],"visits",d["attendance"]["today_visits"],"dues",d["dues"])'
