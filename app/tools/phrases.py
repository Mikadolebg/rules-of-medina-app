"""Text pages: chapter bands and titles that lit up in the wrong place, and long passages cut into phrases.
The time of each word comes from words.json (Whisper with word timestamps), made by words.py for the segments over 6.5 s."""
import sys,os,json,difflib,subprocess
import numpy as np
from letters import W_,H_
OPENERS=(21,35,51,61,73,77,81,97) # the band was looked for in the header, which these pages do not have
pc=lambda b:[round(100*b[0]/W_,2),round(100*b[1]/H_,2),round(100*b[2]/W_,2),round(100*b[3]/H_,2)]
BOX={(9,0):[[152,74,180,26]],(11,0):[[203,55,77,25]]} # framed titles, read once: the header had been chosen
MIN_PHRASE=1.3
def band(ch,norm):
    q=[c for c in ch if 195<c[3]<270 and norm(c[0])]; y=next(c[3] for c in q if abs(c[4]-max(x[4] for x in q if abs(x[3]-c[3])<4))<9 and 'باب' in norm(''.join(x[0] for x in sorted((x for x in q if abs(x[3]-c[3])<5),key=lambda x:-x[2]))))
    l=[c for c in q if abs(c[3]-y)<5]; x0,x1=min(c[1] for c in l),max(c[2] for c in l); return [x0-5,y-14,x1-x0+10,27]
def printed(ch,boxes):
    """letters and punctuation of these boxes, in reading order: (character, left, right, line)"""
    o=[]
    for k,(x,y,w,h) in enumerate(boxes):
        b=[x*W_/100,y*H_/100,w*W_/100,h*H_/100]; o+=[(c[0],c[1],c[2],k) for c in sorted((c for c in ch if b[0]-.5<=(c[1]+c[2])/2<=b[0]+b[2]+.5 and b[1]-1<=c[3]<=b[1]+b[3]+1),key=lambda c:-(c[1]+c[2]))]
    return o
def phrases(q,words,norm,span,quiet):
    """[(start, end, characters)]: a phrase ends at a punctuation mark or at the end of a reading of an example"""
    L=[(i,x) for i,c in enumerate(q) for x in norm(c[0])]; V=[(k,x) for k,w in enumerate(words) for x in norm(w[2])]
    m=difflib.SequenceMatcher(None,''.join(x for _,x in L),''.join(x for _,x in V),autojunk=False); at={}
    for a,b,n in m.get_matching_blocks():
        for t in range(n): at[L[a+t][0]]=V[b+t][0]
    cuts=[]; last=span[0]
    for i,c in enumerate(q):
        if c[0] not in '،؛:.' or i>=len(q)-2: continue
        before=[at[k] for k in range(max(0,i-14),i) if k in at]; after=[at[k] for k in range(i+1,min(len(q),i+15)) if k in at]
        if not before or not after or after[0]-before[-1] not in(1,2): continue # not sure where it is in the recording
        e,s=words[before[-1]][1],words[after[0]][0]; t=quiet(min(e,s)-.12,max(e,s)+.12)
        if t-last<MIN_PHRASE or span[1]-t<MIN_PHRASE: continue
        cuts.append((i+1,t)); last=t
    e=[(0,span[0])]+cuts+[(len(q),span[1])]
    return [(round(e[k][1],2),round(e[k+1][1],2),q[e[k][0]:e[k+1][0]]) for k in range(len(e)-1)]
def zones(q,boxes):
    """one box per line, around the characters"""
    o=[]
    for k in sorted({c[3] for c in q}):
        l=[c for c in q if c[3]==k and c[0] not in '،؛:.«»-–']; 
        if l: x0,x1=min(c[1] for c in l),max(c[2] for c in l); o.append([round(100*(x0-2)/W_,2),boxes[k][1],round(100*(x1-x0+4)/W_,2),boxes[k][3]])
    return o
def fix(S,book,audio,words):
    sys.path.insert(0,S+'/scripts'); os.chdir(S); from align import chars,norm
    for p in book['pages']:
        n,U=p['n'],p['u']; ch=chars(n)
        if n in OPENERS: U[0]['b']['ar']=[pc(band(ch,norm))]
        for (m,i),b in BOX.items():
            if m==n: U[i]['b']['ar']=[pc(x) for x in b]
        if n==11: U[3]['b']['ar']=U[3]['b']['ar'][:1] # (1) in the table is not read here
        if n==77: U[1]['b']['ar']=U[1]['b']['ar'][1:]
        if n==5: x,y,w,h=U[7]['b']['ar'][0]; U[7]['b']['ar']=[[x,y,round(100*361/W_-x,2),h]] # first letters of the verse
        if n==52:
            U[31]['b']['ar'][2]=[round(100*323.5/W_,2),U[31]['b']['ar'][2][1],round(88.38-100*323.5/W_,2),U[31]['b']['ar'][2][3]]
            a,b=U[37]['b']['ar'],U[38]['b']['ar']; l=[c for c in printed(ch,[[a[0][0],a[1][1],76.6,a[1][3]]])]; k=next(i for i,c in enumerate(l) if c[0]=='،'); cut=100*l[k][1]/W_
            U[37]['b']['ar'][1]=[round(cut+1,2),a[1][1],round(a[1][0]+a[1][2]-cut-1,2),a[1][3]]; U[38]['b']['ar'][0]=[b[0][0],b[0][1],round(cut-b[0][0]-.3,2),b[0][3]]
        o=[]; pcm=None
        for i,u in enumerate(U):
            W=words.get(f'{n}/{i}')
            if u['k']!='text' or not W or len(u['a'])!=1: o.append(u); continue
            if pcm is None: pcm=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f'{audio}/{n:03d}.mp3','-ac','1','-ar','16000','-f','s16le','-'],capture_output=True).stdout,np.int16).astype(float)
            def quiet(a,b): # least noisy moment around the end of a word
                t=np.arange(a,b,.01); e=[np.abs(pcm[int((x-.03)*16000):int((x+.03)*16000)]).mean() for x in t]; return float(t[int(np.argmin(e))])
            B=u['b']['ar']; P=[x for x in phrases(printed(ch,B),W,norm,u['a'][0],quiet)]; P=[(s,e,zones(q,B)) for s,e,q in P]
            if len(P)<2 or not all(z for *_,z in P): o.append(u); print('kept whole',n,i,round(u['a'][0][1]-u['a'][0][0],1),'s'); continue
            print(n,i,round(u['a'][0][1]-u['a'][0][0],1),'s ->',[round(e-s,1) for s,e,_ in P]); o+=[dict(u,a=[[s,e]],b=dict(u['b'],ar=z)) for s,e,z in P]
        p['u']=o
if __name__=='__main__':
    S,F,A,W=sys.argv[1],*map(os.path.abspath,sys.argv[2:5]); sys.stdout.reconfigure(encoding='utf-8'); book=json.load(open(F,encoding='utf-8')); w=json.load(open(W,encoding='utf-8')); sys.argv=['phrases',S]; fix(S,book,A,w)
    json.dump(book,open(F,'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
