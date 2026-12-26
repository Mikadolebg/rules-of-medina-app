"""Where each letter of a word is on the page. The PDF gives most of them; joined letters (lam-alif, the name of
Allah) and small letters written above the line have no width there, so they are placed between their neighbours,
from the usual width of each letter and the ink really printed."""
import sys,os,json,re,unicodedata,statistics,functools,itertools
import numpy as np
W_,H_=481.89,680.315; Z=4
SAME={'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ى':'ي','ئ':'ي','ؤ':'و','ة':'ه','ۥ':'و','ۦ':'ي','ی':'ي','ک':'ك'}
base=lambda c:SAME.get(c,c)
def split(w):
    """letters of a word, without vowels: the same count as lex.parts"""
    return [c for c in w if not unicodedata.combining(c) and c!='ـ']
def pt(box): return [box[0]*W_/100,box[1]*H_/100,box[2]*W_/100,box[3]*H_/100]
@functools.lru_cache(None)
def picture(doc,i):
    import pymupdf
    x=doc[i].get_pixmap(matrix=pymupdf.Matrix(Z,Z)); a=np.frombuffer(x.samples,np.uint8).reshape(x.height,x.width,x.n)[:,:,:3].astype(int)
    r,g,b=a[:,:,0],a[:,:,1],a[:,:,2]; return (g<150)&~((g>r+14)&(g>b+4)) # letters are black or pink, frames are green
def ink(pic,b,margin=2):
    """columns of the box that hold ink, as a count per column"""
    x0,y0,w,h=b; return pic[int((y0+margin)*Z):int((y0+h-margin)*Z),int(x0*Z):int((x0+w)*Z)].sum(0)
def glyphs(chars,b):
    q=[c for c in chars if b[0]-1<=(c[1]+c[2])/2<=b[0]+b[2]+1 and b[1]-1<=c[3]<=b[1]+b[3]+1]
    return sorted((c for c in q if (c[0] in 'ۥۦ' or not unicodedata.combining(c[0])) and c[0]!='ـ' and re.match('[\u0621-\u064a\u06e5\u06e6]',c[0]) and c[2]-c[1]>1.5),key=lambda c:-c[2])
def match(word,q):
    """longest common run of letters, in order: {index of the letter: glyph}"""
    n,m=len(word),len(q); F=[[0]*(m+1) for _ in range(n+1)]
    for i in range(n-1,-1,-1):
        for j in range(m-1,-1,-1): F[i][j]=max(F[i+1][j],F[i][j+1],F[i+1][j+1]+1 if base(word[i])==base(q[j][0]) else 0)
    i=j=0; o={}
    while i<n and j<m:
        if base(word[i])==base(q[j][0]) and F[i][j]==F[i+1][j+1]+1: o[i]=q[j]; i+=1; j+=1
        elif F[i+1][j]>=F[i][j+1]: i+=1
        else: j+=1
    return o
def place(word,q,cols,b,width):
    """[(left, right)] of each letter, in points from the left of the box; right to left"""
    n=len(word); x=np.nonzero(cols)[0]; lo,hi=x.min()/Z,(x.max()+1)/Z; m=match(word,q); known=sorted(m)
    room=lambda i:(m[i][2]-b[0],m[i][1]-b[0]) if 0<=i<n and i in m else (lo,lo) if i>=n else (hi,hi)
    # letters without a place are drawn with the letter before, with the one after, or in the gap between: the most even choice wins
    runs=[]; i=0
    while i<n:
        j=i
        while j<n and j not in m: j+=1
        if j>i: runs.append((i,j))
        i=j+1
    ways=[[(u,v) for u in range(i,j+1) for v in range(u,j+1) if (i>0 or u==i) and (j<n or v==j)] for i,j in runs] # i..u-1 before, u..v-1 in the gap, v..j-1 after
    need=lambda a,z:sum(width(word,k) for k in range(a,z)); tight=lambda r,a,z:abs(np.log(max(r,.3)/need(a,z)))
    def shares(way):
        """[(first letter, end, right, left)] for each piece of the word"""
        grow={i:[i,i+1] for i in known}; o=[]
        for (i,j),(u,v) in zip(runs,way):
            if u>i: grow[i-1][1]=u
            if v<j: grow[j][0]=v
            if v>u: o.append((u,v,room(i-1)[1],room(j)[0]))
        return sorted(o+[(f,z,*room(i)) for i,(f,z) in grow.items()])
    def cost(way):
        empty=sum(max(0,room(i-1)[1]-room(j)[0]-4)/20 for (i,j),(u,v) in zip(runs,way) if u==v)
        return empty+sum(tight(r-l,f,z)*(z-f) for f,z,r,l in shares(way))
    pos=[None]*n
    for f,z,r,l in shares(min(itertools.product(*ways),key=cost)):
        t=need(f,z); e=r
        for k in range(f,z):
            v=valley(cols,r-(r-l)*need(f,k+1)/t,min(2.5,abs(r-l)/(z-f)*.35)) if k<z-1 else l
            pos[k]=(max(lo,min(v,e)),min(hi,max(v,e))); e=v
    return pos
def valley(cols,x,near):
    """the thinnest place around x: where two joined letters meet"""
    a,b=max(0,int((x-near)*Z)),min(len(cols),int((x+near)*Z)+1); s=cols[a:b]
    return x if not len(s) else (a+min(range(len(s)),key=lambda i:(s[i],abs(a+i-x*Z))))/Z
def form(word,i):
    """a letter is wider alone or at the end of a word than in the middle"""
    joins=lambda c:base(c) not in 'ادذرزوء'
    return (base(word[i]),bool(i) and joins(word[i-1]),i<len(word)-1 and joins(word[i]))
CELLS={2:[[0,0],[0,9]],3:[[0,0],[1,1],[0,1]],4:[[0,0],[0,1],[2,2],[0,2]],5:[[0,0],[1,1],[0,1],[2,2],[0,2]]}
LONG={(85,'الرَّحْمَنِ'):'الرَّحْمَانِ',(87,'إِلَهَ'):'إِلَاهَ'} # the long vowel is read, but written as a small alif
# page 87: the reader goes over the whole text again, in parts
PARTS={(87,'الْإِسْلَامُ',2):['الْإِسْلَامُ','أَنْ تَشْهَدَ … اللَّهُ'],
 (87,'الْإِسْلَامُ',8):['وَتَحُجَّ … سَبِيلاً','الْإِسْلَامُ','أَنْ تَشْهَدَ … اللَّهُ','وَأَنَّ … اللَّهِ','وَتُقِيمَ الصَّلَاةَ','وَتُؤْتِيَ الزَّكَاةَ','وَتَصُومَ رَمَضَانَ','وَتَحُجَّ … سَبِيلاً'],
 (87,'الْإِيمَانُ',4):['وَتُؤْمِنَ … وَشَرِّهِ','الْإِيمَانُ','أَنْ تُؤْمِنَ … الْآخِرِ','وَتُؤْمِنَ … وَشَرِّهِ'],
 (87,'الْإِحْسَانُ',4):['فَإِنْ لَمْ … يَرَاكَ','الْإِحْسَانُ','أَنْ تَعْبُدَ … تَرَاهُ','فَإِنْ لَمْ … يَرَاكَ']}
def run_of(U,of,text):
    """words of a sentence between two marks: 'first words … last word'"""
    a,_,z=text.partition(' … '); a=a.split(); w=[U[i]['tx'] for i in of]
    s=next(k for k in range(len(w)) if w[k:k+len(a)]==a); e=next(k for k in range(s,len(w)) if w[k]==z) if z else s+len(a)-1
    return of[s:e+1]
def parts_read(p):
    """one unit per part, so that only the words being read light up"""
    U=p['u']; o=[]; at={}
    for i,u in enumerate(U):
        at[i]=len(o); w=U[u['of'][0]]['tx'] if u.get('of') else ''; k=(p['n'],w,len(u['a']))
        if u['k']=='join' and k in PARTS: o+=[dict(u,a=[s],of=run_of(U,u['of'],t)) for s,t in zip(u['a'],PARTS[k])]
        else: o.append(dict(u))
    for u in o:
        if 'of' in u: u['of']=[at[i] for i in u['of']]
    p['u']=o
def long_vowels(p):
    """the last two sounds of these words had been given to the joined reading that follows"""
    U=p['u']
    for i,u in enumerate(U[:-1]):
        n=U[i+1]
        if (p['n'],u['tx']) in LONG and n['k']=='join' and len(n['a'])==2: u['a']=u['a']+n['a']; n['a']=[]
def recut(doc,p,chars):
    """sentences: a cut between two words must fall in a real gap, and a comma stays with the word before it"""
    U=p['u']; W=[i for i,u in enumerate(U) if u['k']=='word']; moved=[]
    for i,j in zip(W,W[1:]):
        A,B=pt(U[i]['b']['ar'][0]),pt(U[j]['b']['ar'][0])
        if abs(A[1]-B[1])>2 or abs(B[0]+B[2]-A[0])>1: continue
        s=ink(picture(doc,p['n']+1),[B[0],B[1],A[0]+A[2]-B[0],B[3]],3)>7; cut=A[0]-B[0]; x=int(cut*Z) # a vowel sign may hang over the gap: only letters count
        comma=[c for c in chars if c[0]=='،' and B[1]<=c[3]<=B[1]+B[3] and cut-9<(c[1]+c[2])/2-B[0]<cut]
        if comma: x=int((comma[0][1]-B[0]+1)*Z)
        elif not s[max(0,x-1):x+2].any(): continue
        while x>0 and s[x]: x-=1      # out of the letter, to its left
        e=x
        while e>0 and not s[e-1]: e-=1 # the whole gap
        assert (x-e)/Z>.7 and e>8,(p['n'],U[i]['tx'],U[j]['tx'],x,e)
        d=(x+e)/2/Z-cut; moved.append((U[i]['tx'],U[j]['tx'],round(d,1)))
        for l in ('ar','en'):
            a,b=U[i]['b'][l][0],U[j]['b'][l][0]; k=100*d/W_; U[i]['b'][l]=[[round(a[0]+k,2),a[1],round(a[2]-k,2),a[3]]]; U[j]['b'][l]=[[b[0],b[1],round(b[2]+k,2),b[3]]]
    return moved
def fix(S,book):
    sys.path.insert(0,S+'/scripts'); os.chdir(S)
    from align import chars,D
    from lex import plan
    obs={}; J=[]
    for p in book['pages']:
        if p['n']==11: continue # table of names: nothing is spelled out
        ch=chars(p['n']); long_vowels(p); parts_read(p)
        if 83<=p['n']<=87: print(p['n'],'moved cuts',recut(D,p,ch))
        for i,u in enumerate(p['u']):
            if u['k'] not in('word','cell') or len(u['a'])<2: continue
            tx=LONG.get((p['n'],u['tx']),u['tx']); w=split(tx); b=pt(u['b']['ar'][0]); q=glyphs(ch,b); m=match(w,q); J.append((p['n'],u,tx,w,b,q))
            if len(m)==len(w)==len(q):
                for k,c in m.items(): obs.setdefault(form(w,k),[]).append((c[2]-c[1])/c[4])
    med={k:statistics.median(v) for k,v in obs.items()}; worst=[]; wide=[]
    for n,u,tx,w,b,q in J:
        size=statistics.median([c[4] for c in q] or [31])
        def width(word,k):
            f=form(word,k); return size*(med.get(f) or statistics.median([x for g,x in med.items() if g[0]==f[0]]))
        low=[b[0],b[1]+b[3]*.22,b[2],b[3]*.78]; cols=ink(picture(D,n+1),low); pos=place(w,q,cols,b,width)
        if n!=87: pos[-1]=(np.nonzero(cols)[0].min()/Z,pos[-1][1]) # silent letters written at the end belong to the last sound
        wide+=[(n,tx,k,l,x,width(w,k)) for k,(l,x) in enumerate(pos)]
        pl=plan(tx) if u['k']=='word' else CELLS[len(u['a'])]; end=len(w)-1
        if len(u['a'])==len(pl)+1 and (n==75 or tx=='الشِّتَاءِ'): pl=pl+[[0,end]] # read once more, with a stop
        assert len(pl)==len(u['a']),(n,tx,len(pl),len(u['a']))
        st=[]
        for a,z in pl:
            r=pos[min(a,end):min(z,end)+1]; l=min(x for x,_ in r); st.append([round(100*l/b[2],1),round(100*(max(x for _,x in r)-l)/b[2],1)])
        u['st']=st; worst.append((round(min(y for _,y in st)*b[2]/100,1),n,tx))
    odd=sorted((round((x-l)/wd,2),n,tx,k) for n,tx,k,l,x,wd in wide if not .45<(x-l)/wd<2.1)
    print('letters much wider or narrower than usual:',odd)
    print('words and boxes with letters:',len(J),'| thinnest underlines (points):',sorted(worst)[:12])
if __name__=='__main__':
    S,F=sys.argv[1],os.path.abspath(sys.argv[2]); sys.stdout.reconfigure(encoding='utf-8'); book=json.load(open(F,encoding='utf-8')); sys.argv=['letters',S]; fix(S,book)
    json.dump(book,open(F,'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
