"""Last step: writes what warp.py found into book.json. A translation is stored only where it differs from the French layout."""
import sys,os,json
import numpy as np
from letters import pt,W_
LANGS='fr ur id ms bn hi fa ru es it pt sq ha sw ff ml zh'.split()
CLOSE=.8 # % of a box: nobody sees a smaller difference
def letters_in(u,fit):
    return [tuple(s) for s in fit['st']] if 'st' in fit else [(fit['by'][0]+a*fit['by'][1],w*fit['by'][1]) for a,w in u['st']]
def sentence_boxes(p,l,X):
    """pages 83 to 87: two words share the middle of the gap between them"""
    L={}
    for i,u in enumerate(p['u']):
        x=X.get(f"{p['n']}/{i}")
        if u['k']=='word' and x: L.setdefault(round(u['b']['ar'][0][1]),[]).append((i,u,x))
    for R in L.values():
        e=[R[0][2]['ink'][1]+5]+[(a[2]['ink'][0]+b[2]['ink'][1])/2 for a,b in zip(R,R[1:])]+[R[-1][2]['ink'][0]-5]
        for (i,u,x),r,q in zip(R,e,e[1:]):
            assert r-q>7,(l,p['n'],u['tx'],r,q); y,h=(u['b'].get(l) or u['b']['fr'])[0][1::2]; x['box'][0],x['box'][2]=q,r-q; u['b'][l]=[[round(100*q/W_,2),y,round(100*(r-q)/W_,2),h]]
def fix(book,FIT):
    n=dict(own=0,like=0,moved=0,drawn=0)
    for l in LANGS:
        X=json.load(open(f'{FIT}/warp_{l}.json'))
        for p in book['pages']:
            if 83<=p['n']<=87: sentence_boxes(p,l,X)
            for i,u in enumerate(p['u']):
                x=X.get(f"{p['n']}/{i}")
                if l!='fr' and u['k']=='word' and 'fr' in u['b'] and l in u['b'] and all(abs(a-b)<.35 for a,b in zip(u['b'][l][0],u['b']['fr'][0])): del u['b'][l]
                if not x or not u.get('st'): continue
                b=pt((u['b'].get(l) or u['b']['fr'])[0]); a=pt(u['b']['ar'][0]); u.setdefault('fit',{})
                if 'at' in x:
                    f=lambda v:100*(float(np.interp(v,range(101),x['at']))-b[0])/b[2]; fit=dict(st=[[round(f(s),1),round(f(s+w)-f(s),1)] for s,w in u['st']])
                else: fit=dict(by=[round(100*(x['x']-b[0])/b[2],1),round(a[2]/b[2],3)])
                if l!='fr' and 'fr' in u['fit'] and max(max(abs(s[0]-t[0]),abs(s[0]+s[1]-t[0]-t[1])) for s,t in zip(letters_in(u,fit),letters_in(u,u['fit']['fr'])))<CLOSE*max(1,100/b[2]): n['like']+=1; continue
                u['fit'][l]=fit; n['drawn' if 'st' in fit else 'moved']+=1
    return n
if __name__=='__main__':
    F,FIT=map(os.path.abspath,sys.argv[1:3]); book=json.load(open(F,encoding='utf-8')); print(fix(book,FIT))
    json.dump(book,open(F,'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':')); print(os.path.getsize(F)//1000,'KB')
