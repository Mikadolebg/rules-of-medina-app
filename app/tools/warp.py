"""Second step after fit.py. Some words are drawn wider or narrower in a translated edition (longer links between
letters), and the sentences of pages 83 to 87 are spaced differently: there the ink is followed column by column.
Writes into book.json, for each edition: the boxes of the words of the sentences, and where the letters are."""
import sys,os,json
import numpy as np,cv2
import letters as LT
from letters import Z,pt,W_,H_
Q=2      # columns per point
ROWS=26  # height of the picture compared
SURE=.93 # below this, the word is not drawn the same way
def strip(pic,x,y,w,h):
    """part of a line of the page as columns: how much ink at each height, letters only"""
    o=np.zeros((int(h*Z),int(w*Z)),np.float32); a,b=int(y*Z),int(x*Z); q=pic[max(0,a):a+o.shape[0],max(0,b):b+o.shape[1]]; o[max(0,-a):max(0,-a)+q.shape[0],max(0,-b):max(0,-b)+q.shape[1]]=q
    return cv2.GaussianBlur(cv2.resize(o,(int(w*Q),ROWS),interpolation=cv2.INTER_AREA),(3,3),0).T
def follow(A,B,whole=False):
    """for each column of A, the matching column of B. Unless B is the whole word, its start and its end are free (other words)"""
    n,m=len(A),len(B); C=np.abs(A[:,None,:]-B[None,:,:]).sum(2); wide=.12 # a small price for stretching
    F=np.zeros((n,m),np.float32); T=np.zeros((n,m),np.int8); F[0]=C[0] if not whole else np.cumsum(C[0]+wide); T[0]=3
    for i in range(1,n):
        up=F[i-1]+C[i]+wide; di=np.concatenate(([1e9],F[i-1][:-1]))+C[i]; best=np.minimum(up,di); t=np.where(di<=up,1,2).astype(np.int8)
        run=np.cumsum(C[i]+wide); row=run+np.minimum.accumulate(best-run); t[row<best-1e-4]=3
        F[i]=row; T[i]=t
    j=m-1 if whole else int(np.argmin(F[-1])); i=n-1; lo=np.full(n,10**9); hi=np.full(n,-1); cost=float(F[-1][j])/n
    while True:
        lo[i]=min(lo[i],j); hi[i]=max(hi[i],j)
        if i==0 and (not whole or j==0): break
        t=T[i][j]; i-=t in(1,2); j-=t in(1,3)
    return (lo+hi)/2,cost
def edition(a):
    l,S,F,FIT=a; sys.path.insert(0,S+'/scripts'); os.chdir(S); import pymupdf; from ed import path,index; pymupdf.TOOLS.mupdf_display_errors(False)
    Ad=pymupdf.open(S+'/dl/ar1/book.pdf'); Ed=pymupdf.open(path(S,l)); book=json.load(open(F,encoding='utf-8')); fit=json.load(open(f'{FIT}/fit_{l}.json')); out={}
    only=os.environ.get('PAGES'); old=f'{FIT}/warp_{l}.json'
    if only: out=json.load(open(old)); only=set(map(int,only.split(',')))
    for p in book['pages']:
        if only and p['n'] not in only: continue
        n=p['n']; J=[(i,u,u['b'].get(l) or u['b'].get('fr')) for i,u in enumerate(p['u']) if u.get('st') or (u['k']=='word' and 83<=n<=87)]; J=[j for j in J if j[2]]
        if not J: continue
        A,B=LT.picture(Ad,n+1),LT.picture(Ed,index(l,n))
        if 83<=n<=87:
            L={}
            for i,u,q in J: L.setdefault(round(u['b']['ar'][0][1]),[]).append((i,pt(u['b']['ar'][0]),pt(q[0])))
            for R in L.values():
                x0,x1=min(a[0] for _,a,_ in R),max(a[0]+a[2] for _,a,_ in R); y,h=R[0][1][1],R[0][1][3]; X0,X1=min(b[0] for *_,b in R)-22,max(b[0]+b[2] for *_,b in R)+22; Y,HH=R[0][2][1],R[0][2][3]
                # the line starts and ends where its ink does, in both editions
                (l0,l1),(r0,r1)=body(A,[x0-6,y,x1-x0+12,h],.25,.86),body(B,[X0,Y,X1-X0,HH],.25,.86); k=min(h,HH); s=strip(A,l0,y+h/2-k/2,l1-l0,k)
                best=min((follow(s,strip(B,r0,Y+HH/2-k/2+dy,r1-r0,k),True) for dy in (-3,-1.5,0,1.5,3)),key=lambda r:r[1]); m=best[0]; xs=l0+np.arange(len(m))/Q; ys=r0+m/Q
                at=lambda x:x-l0+r0 if x<l0 else x-l1+r1 if x>l1 else float(np.interp(x,xs,ys))
                for i,a,b in R: w=ink(A,a); out[f'{n}/{i}']=dict(cost=round(best[1],2),at=[round(at(a[0]+t*a[2]/100),2) for t in range(101)],ink=[round(at(w[0]),2),round(at(w[0]+w[2]),2)],box=b)
            continue
        for i,u,q in J:
            f=fit.get(f'{n}/{i}'); a=pt(u['b']['ar'][0]); b=pt(q[0])
            if not f: continue
            if f['score']>=SURE: out[f'{n}/{i}']=dict(x=f['x'],box=b); continue
            # alone in its box: the word starts and ends where the ink does
            (l0,l1),(r0,r1)=body(A,a),body(B,b); k=min(a[3],b[3])*.8; T=strip(A,l0,a[1]+a[3]/2-k/2,l1-l0,k)
            m,c=min((follow(T,strip(B,r0,b[1]+b[3]/2-k/2+dy,r1-r0,k),True) for dy in (-4,-3,-2,-1,0,1,2,3,4)),key=lambda r:r[1]); xs=l0+np.arange(len(m))/Q; ys=r0+m/Q
            at=lambda x:x-l0+r0 if x<l0 else x-l1+r1 if x>l1 else float(np.interp(x,xs,ys))
            out[f'{n}/{i}']=dict(cost=round(c,2),at=[round(at(a[0]+t*a[2]/100),2) for t in range(101)],box=b)
    return l,out
def body(pic,b,top=.3,low=.78):
    """left and right end of the letters, looking at the middle of the box: a caption may touch its top"""
    x=np.nonzero(pic[int((b[1]+b[3]*top)*Z):int((b[1]+b[3]*low)*Z),int((b[0]+3)*Z):int((b[0]+b[2]-3)*Z)].sum(0)>1)[0]; return b[0]+3+x[0]/Z,b[0]+3+(x[-1]+1)/Z
def ink(pic,b):
    q=pic[int((b[1]+3)*Z):int((b[1]+b[3]-3)*Z),int((b[0]+2)*Z):int((b[0]+b[2]-2)*Z)]; y,x=np.nonzero(q); return b[0]+2+x.min()/Z,b[1]+3+y.min()/Z,(x.max()-x.min()+1)/Z,(y.max()-y.min()+1)/Z
if __name__=='__main__':
    from concurrent.futures import ProcessPoolExecutor
    S,F,FIT,L=sys.argv[1],os.path.abspath(sys.argv[2]),os.path.abspath(sys.argv[3]),sys.argv[4].split(',')
    with ProcessPoolExecutor(3) as ex:
        for l,o in ex.map(edition,[(l,S,F,FIT) for l in L]): json.dump(o,open(f'{FIT}/warp_{l}.json','w')); c=[(v['cost'],k) for k,v in o.items() if 'cost' in v]; print(l,len(o),'followed',len(c),'worst',sorted(c,reverse=True)[:8],flush=True)
