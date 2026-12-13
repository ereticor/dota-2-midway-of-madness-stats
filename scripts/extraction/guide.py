import json, re, os, shutil
V='C:/Temp/claude/s/733107266082/scratchpad/vid'
OUT='D:/work/repos/midway-of-madness/public'
cues=json.load(open(f'{V}/cues.json'))
info=json.load(open(f'{V}/v.info.json',encoding='utf8'))
chs=info['chapters']
keys=sorted(os.listdir(f'{V}/keys'))
keyt=[(int(k.split('_')[2].split('.')[0]),k) for k in keys]
os.makedirs(f'{OUT}/guide',exist_ok=True)
FIX={'Kunka':'Kunkka','TimberSaw':'Timbersaw','Marcy':'Marci','Cogliostro':'Cagliostro'}
def fix(t):
    for a,b in FIX.items(): t=t.replace(a,b)
    return t
chapters=[]
for ch in chs:
    if ch['start_time']<368 and ch['title']!='Intro': continue
    s,e=ch['start_time'],ch['end_time']
    cs=[(t,x) for t,x in cues if s<=t<e]
    ks=[(t,k) for t,k in keyt if s<=t<e]
    # blocks: break at each keyframe
    blocks=[]; bounds=[s]+[t for t,_ in ks]+[e]
    # attach text spoken up to and around each keyframe: text between previous keyframe and this one
    prev=s
    for t,k in ks:
        txt=' '.join(x for tt,x in cs if prev<=tt<t)
        blocks.append({'t':round(t),'img':f'guide/{k}','text':fix(txt)})
        shutil.copy(f'{V}/keys/{k}',f'{OUT}/guide/{k}')
        prev=t
    tail=' '.join(x for tt,x in cs if tt>=prev)
    if tail: blocks.append({'t':round(prev),'img':None,'text':fix(tail)})
    chapters.append({'title':ch['title'],'start':s,'end':e,'blocks':blocks})
json.dump({'video':{'id':info['id'],'title':info['title'],'channel':info['channel'],'uploadDate':info['upload_date'],'url':info['webpage_url'],'description':info['description']},'chapters':chapters},open(f'{V}/guide.json','w'),indent=1)
print([ (c['title'],len(c['blocks'])) for c in chapters])
