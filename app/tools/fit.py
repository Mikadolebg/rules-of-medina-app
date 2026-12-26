"""The Arabic words are drawn the same way in every edition, only bigger or smaller and elsewhere on the page.
Finds the picture of each word in each edition, so that the letters found by letters.py light up there too.
Writes, for each word, where the Arabic box falls in the box of the edition: [offset, scale], in % and as a ratio."""
import sys,os,json,collections,statistics
import numpy as np,cv2
import letters as LT
from letters import Z,pt,W_,H_
SCALES=(.99,1,1.01) # the letters have the same size in all editions (measured: 0.995 to 1.005)
def crop(pic,x,y,w,h):
    """part of the page, white outside it"""
    o=np.zeros((int(h*Z),int(w*Z)),np.uint8); x0,y0=int(x*Z),int(y*Z); a,b=max(0,y0),max(0,x0); q=pic[a:y0+o.shape[0],b:x0+o.shape[1]]; o[a-y0:a-y0+q.shape[0],b-x0:b-x0+q.shape[1]]=q*255; return cv2.GaussianBlur(o,(5,5),0)
def word(pic,b):
    """picture of the word alone, and where it starts in its box"""
    q=pic[int((b[1]+2)*Z):int((b[1]+b[3]-2)*Z),int(b[0]*Z):int((b[0]+b[2])*Z)]; y,x=np.nonzero(q); return (b[0]+x.min()/Z,b[1]+2+y.min()/Z,(x.max()-x.min()+1)/Z,(y.max()-y.min()+1)/Z)
def look(pic,near,there,b,scales,mx,my):
    """best place of the word around the box b of the other edition: (score, scale, x, y) of its top left corner"""
    x,y,w,h=near; T0=crop(pic,x,y,w,h); R=crop(there,b[0]-mx,b[1]-my,b[2]+2*mx,b[3]+2*my); best=(0,)
    for s in scales:
        T=cv2.resize(T0,(max(4,round(T0.shape[1]*s)),max(4,round(T0.shape[0]*s))),interpolation=cv2.INTER_AREA)
        if T.shape[0]>R.shape[0] or T.shape[1]>R.shape[1]: continue
        m=cv2.matchTemplate(R,T,cv2.TM_CCOEFF_NORMED); _,v,_,(i,j)=cv2.minMaxLoc(m)
        if v>best[0]: best=(round(float(v),3),float(s),b[0]-mx+i/Z,b[1]-my+j/Z)
    return best
def edition(a):
    l,S,F=a; sys.path.insert(0,S+'/scripts'); os.chdir(S); import pymupdf; from ed import path,index; pymupdf.TOOLS.mupdf_display_errors(False)
    A=pymupdf.open(S+'/dl/ar1/book.pdf'); E=pymupdf.open(S+'/dl/en/book.pdf' if l=='en' else path(S,l)); book=json.load(open(F,encoding='utf-8')); out={}
    for p in book['pages']:
        n=p['n']; J=[(i,u,(u['b'].get(l) or (None if l=='en' else u['b'].get('fr')))) for i,u in enumerate(p['u']) if u.get('st')]; J=[j for j in J if j[2]]
        if not J: continue
        P,Q=LT.picture(A,n+1),LT.picture(E,n+1 if l=='en' else index(l,n)); W={i:word(P,pt(u['b']['ar'][0])) for i,u,_ in J}
        for i,u,q in J:
            b=pt(q[0]); r=look(P,W[i],Q,b,SCALES,14,10); ab=pt(u['b']['ar'][0]); k=r[1] if len(r)>1 else 1
            if len(r)>1: left=r[2]-(W[i][0]-ab[0])*k; out[f'{n}/{i}']=dict(score=r[0],scale=round(k,3),x=round(left,2),w=round(ab[2]*k,2),ink=[round(r[2],2),round(r[2]+W[i][2]*k,2)],box=[round(v,2) for v in b])
            else: out[f'{n}/{i}']=dict(score=0)
    return l,out
if __name__=='__main__':
    from concurrent.futures import ProcessPoolExecutor
    S,F,OUT,L=sys.argv[1],os.path.abspath(sys.argv[2]),os.path.abspath(sys.argv[3]),sys.argv[4].split(',')
    with ProcessPoolExecutor(3) as ex:
        for l,o in ex.map(edition,[(l,S,F) for l in L]): json.dump(o,open(f'{OUT}/fit_{l}.json','w')); v=[x['score'] for x in o.values()]; print(l,len(v),'median',statistics.median(v),'under .8:',sum(x<.8 for x in v),flush=True)
