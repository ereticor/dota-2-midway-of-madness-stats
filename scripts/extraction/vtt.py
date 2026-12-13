import re,json
lines=open('../vid/v.en.vtt',encoding='utf8').read().split('\n')
cues=[];t=None
def ts(s):
    h,m,r=s.split(':');return int(h)*3600+int(m)*60+float(r)
for ln in lines:
    m=re.match(r'(\d\d:\d\d:\d\d\.\d+) --> ',ln)
    if m: t=ts(m.group(1));continue
    if t is None or not ln.strip(): continue
    if '<c>' in ln or '<' in ln:
        txt=re.sub(r'<[^>]+>','',ln).strip()
        if txt: cues.append((t,txt))
# auto-subs: lines with <c> contain the new words; plain lines repeat previous. Use tagged lines only.
words=[];last=''
out=[]
for t,txt in cues:
    out.append((t,txt))
json.dump(out,open('../vid/cues.json','w'))
print(len(out)); print(out[:5]); print(out[-3:])
