"""Explanation pages: the paragraphs of each edition. A translation follows the Arabic paragraph by paragraph, not
word by word, so the paragraph lights up while the reader says any part of it.

    python paragraphs.py WORKDIR book.json out.json     then frontpages.py; both can run again on their own result
"""
import sys,os,json,re,statistics
from concurrent.futures import ProcessPoolExecutor
import numpy as np
W_,H_=481.89,680.315
PAGES=(5,6,7,8,9,13,14,21,22,35,36,43,44,51,52,61,62,65,66,69,70,73,74,77,78,81,82,89,90,97)
RTL=('ar','ur','fa'); NUM=re.compile(r'^[\(\[]?[0-9٠-٩۰-۹०-९০-৯]{1,2}\s*[\.\)\-–۔ـ:।]*\s*[-–\.\)]*$'); MARK=re.compile(r'^[·∙•●▪◦\*❊❋✻✽⁕※\-–—]+$')
def doc(S,l):
    import pymupdf; pymupdf.TOOLS.mupdf_display_errors(False); sys.path.insert(0,S+'/scripts'); from ed import path
    return pymupdf.open(f"{S}/dl/{'ar1' if l=='ar' else 'en'}/book.pdf" if l in('ar','en') else path(S,l))
def pink(c): r,g,b=c>>16&255,c>>8&255,c&255; return r>150 and g<110 and b>60 and r>g+80
TOP={('ml',44):58}; LONG={('sw',6),('sw',14),('sw',22),('sw',52),('sw',78),('sw',82),('ml',14),('ha',90)}
def pieces(d,l,n):
    """words with their colour: (left, right, middle, height, text, pink)"""
    from ed import index
    p=d[n+1 if l in('ar','en') else index(l,n)]; o=[]
    for b in p.get_text('rawdict')['blocks']:
        for L in b.get('lines',[]):
            for s in L['spans']:
                w=[]
                for c in s['chars']+[dict(c=' ',bbox=(0,0,0,0))]:
                    if c['c'].strip(): w.append(c); continue
                    v=[x for x in w if x['bbox'][2]-x['bbox'][0]>.2]
                    if v: o.append((min(x['bbox'][0] for x in v),max(x['bbox'][2] for x in v),(L['bbox'][1]+L['bbox'][3])/2,s['size'],''.join(x['c'] for x in w),pink(s['color'])))
                    w=[]
    # lines that separate the parts are typed as characters; a few pages go down to the page number, and beyond
    return [x for x in o if TOP.get((l,n),50)<x[2]<(676 if (l,n) in LONG else 632) and x[4]!='\ufffd' and not re.fullmatch(r'_|\*{3}|[_ـ—–\-]{2,}|B{5,}|ͺ{5,}|˰{5,}',x[4]) and not(x[2]>625 and re.fullmatch(r'\d+|\*+',x[4]))]
def lines(q):
    L=[]
    for w in sorted(q,key=lambda w:w[2]):
        if L and abs(statistics.median(x[2] for x in L[-1])-w[2])<max(5,w[3]*.45): L[-1].append(w)
        else: L.append([w])
    return L
def around(w):
    """zone of some words: [left, top, width, height] in points"""
    h=max(a[3] for a in w)*.62; return [min(a[0] for a in w)-3,min(a[2] for a in w)-h,max(a[1] for a in w)-min(a[0] for a in w)+6,max(a[2] for a in w)-min(a[2] for a in w)+2*h]
LOWEST=8 # points: a smaller zone would be hard to touch
def percent(b):
    x,y,w,h=b; y,h=(y-(LOWEST-h)/2,LOWEST) if h<LOWEST else (y,h); return [round(max(0,100*x/W_),1),round(100*y/H_,1),round(100*w/W_,1),round(100*h/H_,1)]
# the four vowels in a table of two columns: position of the line between them, then the rows of lines
TABLE={('id',22):(248,((120,150),(150,176))),('ms',22):(248,((104,132),(134,162))),('hi',22):(248,((138,157),(157,177)))}; TABLE_STARTS=set()
def cells(L,middle,rows):
    o=[x for x in L if x[0][2]<rows[0][0]]
    for a,b in rows:
        for right in (False,True):
            c=[[w for w in x if (w[0]>=middle)==right] for x in L if a<=x[0][2]<b]; c=[sorted(x,key=lambda w:w[0]) for x in lines(sum(c,[]))]; TABLE_STARTS.add(c[0][0][0:3]); o+=c
    return o+[x for x in L if x[0][2]>=rows[-1][1]]
# lines that begin a paragraph, and lines that do not, where the look of the page is not enough (heights in points)
CUT={('en',14):[85,129,208,430,608],('fr',14):[149,236],('ur',14):[243,607],('ms',14):[128,225],('bn',14):[150,228],('hi',14):[173,240,437,585],('fa',14):[162,262,420,579],('ru',14):[119,193],('es',14):[118,145,221,593],('it',14):[152,232,423,569],
 ('pt',14):[139,219,406,558],('sq',14):[143,224,437,555],('ha',14):[105,146,243,450,602],('ml',14):[158,243,344,430,605],('sw',14):[113,216],('ff',14):[135,221],('id',14):[233,263],('zh',14):[111,138,206,218,352,490],
 ('en',5):[506],('fa',5):[242,328,409],('ru',5):[316],('bn',5):[223,449,492],('es',5):[484],('ms',5):[229,250],('sw',5):[205],('ff',5):[204],('hi',6):[620],
 ('ml',22):[135,149,164,206,481],('zh',22):[227],('es',22):[518],('it',22):[489],('pt',22):[545],('hi',36):[172],('zh',36):[342,433,475],('ml',44):[167,198,229,291],('zh',44):[347],('ur',52):[89],('hi',52):[91],('ml',52):[122,208,294],('zh',52):[171],
 ('ml',62):[179,312,364],('zh',62):[292,320,376,424],('hi',62):[322,342,386],('es',62):[280,294],('zh',66):[334],('es',66):[183],('ml',66):[163,235,306],('ms',70):[172],('sq',70):[179],('zh',70):[160,223,254],
 ('zh',74):[205,238],('es',74):[307,323],('it',74):[279,293],('ml',74):[241],('zh',78):[195,238,267,349,393],('es',78):[171,183],('ha',78):[160,189],('ur',78):[185],('zh',90):[183,425],('ml',90):[485],
 # page 82: the rule, its first example, its second example
 **{(l,82):v for l,v in dict(en=[412,486],fr=[378,452],ur=[397,451],id=[419,477],ms=[433,494],bn=[381,455],hi=[381,458],fa=[343,386],ru=[341,410],es=[405,484],it=[388,467],pt=[383,447],sq=[343,401],ha=[410,482],sw=[458,538],ff=[349,409],ml=[423,480],zh=[311,353]).items()}}
GLUE={('ur',14):[222,459],('ms',14):[531],('hi',14):[291],('fa',14):[176,507],('ru',14):[315],('pt',14):[232],('ml',22):[403],('id',36):[232],('ml',36):[314],('ur',52):[153,315],('ru',52):[108,138,167],('ur',82):[415,522,594],('fa',82):[444],('ru',82):[535],('ml',82):[453]}
def columns(x,R):
    """page 22: two definitions side by side on one line"""
    for i in range(1,len(x)):
        gap=(x[i-1][0]-x[i][1]) if R else (x[i][0]-x[i-1][1]); t=' '.join(w[4] for w in x[i:i+4])
        if gap>9 and any(re.match(r'^\W*(?:'+TERMS[k]+')',t) for k in 'FKDS'): return [x[:i],x[i:]]
    return [x]
def paragraphs(d,l,n):
    """[dict(box, text, start)] from top to bottom"""
    R=l in RTL; o=[]; prev=None; q=pieces(d,l,n); L=[sorted(x,key=(lambda w:-w[1]) if R else (lambda w:w[0])) for x in lines(q)]; L=[z for x in L for z in columns(x,R)] if n==22 else L; y=[statistics.median(w[2] for w in x) for x in L]
    if (l,n) in TABLE: L=cells(L,*TABLE[l,n]); y=[statistics.median(w[2] for w in x) for x in L]
    here=lambda T,x:any(abs(w[2]-v)<2.6 for v in T.get((l,n),()) for w in x[:1])
    step=statistics.median(sorted(b-a for a,b in zip(y,y[1:]))[:max(1,len(y)*2//3)]) if len(y)>1 else 20
    wide=max((max(w[1] for w in x)-min(w[0] for w in x) for x in L),default=1)
    last=0
    for i,x in enumerate(L):
        first=next((w for w in x if re.search(r'\w|[•●▪❊✽\*]',w[4])),x[0]); num=bool(NUM.match(first[4]) or re.match(r'^[0-9٠-٩۰-۹०-९০-৯]{1,2}[\.\)\-–]',first[4])); mark=bool(MARK.match(x[0][4]) and len(x)>1)
        real=lambda z:[w for w in z if re.search(r'\w',w[4])]; tail=real(prev)[-1] if prev and real(prev) else None; far=i and y[i]-y[i-1]>step*1.42
        # a short line that ends with a colon is a title; black text after a pink title is its explanation
        title=prev and re.search(r'[:：]\W*$',''.join(w[4] for w in prev)) and max(w[1] for w in prev)-min(w[0] for w in prev)<wide*.62
        body=prev and all(w[5] for w in real(prev)) and real(x) and not first[5] and (max(w[1] for w in prev)-min(w[0] for w in prev)<wide*.85 or re.search(r'[:：]\W*$',''.join(w[4] for w in prev)))
        no=lead(' '.join(w[4] for w in x)) if num else None; num=num and (no is None or no in(1,11,12,last+1) and no<25) # not "(p. 23, 26 and / 29)" cut by the end of a line
        if num and no: last=no
        quote=not R and re.search('[\u0621-\u064a]',''.join(w[4] for w in real(x)[:1])) # an Arabic example at the start of a line is not a title
        side=i and abs(y[i]-y[i-1])<4 # second column
        named=re.match(r'^\W*(?:'+TERMS['M']+'|'+TERMS['N']+')',' '.join(w[4] for w in x)) and first[5]
        edge=lambda z:-max(w[1] for w in z) if R else min(w[0] for w in z); indent=n==5 and i and edge(x)-min(edge(z) for z in L)>9 # page 5: each paragraph starts with a short space
        cue='mark' if side or named and i or indent else 'number' if num else 'mark' if mark else 'pink' if first[5] and not quote and not(prev and prev[-1][5] and not far and not title) else 'gap' if far else 'title' if title else 'body' if body and not quote else 'top' if not i else ''
        cue='mark' if here(CUT,x) or (l,n) in TABLE and x[0][0:3] in TABLE_STARTS else '' if here(GLUE,x) else cue
        if cue: o.append(dict(cue=cue,words=[]))
        o[-1]['words']+=x; prev=x
    for p in o:
        w=p['words']; p['box']=around(w); p['text']=' '.join(a[4] for a in w)
    return o
# first unit of each paragraph of the Arabic pages; units 0 and 1 of the teacher pages are the two names in the header
START={5:[0,1,2,4,5,8,18,20,22,25],6:[0,1,3,5,7,10,12,14,16,18,20,23,27,30,32,36,38,41,45],7:[0,4,9,11,14,18,21,24,28,32,34,37,39,44],8:[0,1,3,5,7,9,11,13,15,17,20,23],9:range(20),13:range(11),
 14:[2,3,4,6,9,23,25,27,30,35,37,45,47,49,52,54,59,71,73,75],22:[2,3,5,7,9,11,13,14,19,26,31,34,42,49,51,52,56,57,62,68],36:[2,3,7,9,11,13,14,18,22,24,27,29,31,34,39,48,57],44:[2,3,9,11,13,15,16,19,23,28,36,45,47],
 52:[2,3,5,7,9,10,13,17,20,30,31,37,41],62:[2,3,10,15,16,17,18,19,20,22,24,26,29,32,40],66:[2,3,7,8,14,15,18,19,20,28],70:[2,3,7,13,14,15,17],74:[2,3,8,9,12,14,16,18],78:[2,3,6,9,10,12,13,14,15,19,24,26,27,35,43,45,46,51],
 82:[2,3,5,8,11,14,19,23,25,26,30,40,48,53,57],90:[2,3,6,9,11,16,19,23,25,27,30,31,38],**{n:range(6) for n in (21,35,43,51,61,65,73,77)},**{n:range(5) for n in (69,81,97)},89:range(8)}
DIGIT={ord(c):str(i%10) for i,c in enumerate('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹०१२३४५६७८९০১২৩৪৫৬৭৮৯')}
# words that name a paragraph, in every language (Bengali is typed in an old font, Urdu comes out letter by letter from the right)
TERMS={'T':r"Teacher|enseignant|Pengajar|wkÿ‡Ki|शिक्षक|शिक्षकके|वशक्षक|برای معلم|دمرنیس|учителя|maestro|insegnant|Professor|m.suesin|MALAMI|mwalimu|jangin+oowo|അദ്ധയാ|老 ?师",'F':r"Fat.?.?h|Fetha|Fet'ha|Фатх|ہحتف|\bhei|फतह|ത്ഹ|开口|FAT.?HA|fatha",'K':r"Kasr|Kesr|Кясра|رسکہ|†hi|कसर|किरा|കസ്|启|KASR|kasra",'D':r"[DḌ][aâw]+m|Дамма|ہمض|†ck|ज़म|जम्म|ദമ്മ|合口|DWAM|dammah",'S':r"S[uo][uû]?k|Сукун|وکسن|QvwKb|सुकून|സുകൂ|静符|SUKUN",
 'O':r"[Oo]bjecti|Objetivo|Target|Tujuan|jÿ¨|उद्देश्य|اهداف|Цели|Obbiettivi|Objektivat|MANUFOFI|Malengo|Immaa|െക്ഷയ|目 ?标|اقمدص",'Q':r"[?؟？]",'P':r"Introduction|L.introduction|Mukadimah|f‚wgKv|प्रस्त|مقدمه|Введение|Prefa|Prefácio|Parath|GABATARWA|Tiitoode|ആമുഖ|前言|Mukaddimah|Utangulizi|Introducc|دقمہم",
 'M':r"Reading Method|mani.re d|M.todo de [Ll]ec|M.todo de [Ll]eit|metodo di lett|Cara membaca|cv‡Vi c|पठन *का|Метод чтения|M.nyra e lex|YANDA AKE|Njia ya kus|haani jang|Laawol no jang|[Nn]o jag?n?g?inirte|No jangirte|വായിഡക്കണ്ട|诵读方法|ڑپےنھ",'N':r"^\W*(?:Note|Remarque|Nota|Peringatan|we.? ?`ª|अवश्यक|आवश्यक|नोट|Примечание|V.rejt|TAMBIHI|Tanbihi|Angalizo|-?Tanabahisho|-?تذکر|-?توجه|-?تو ْه|[Ff]inndinde|രേദ്ധി|注意|المہظح|Observa|Avver)"}
TAGS={14:{1:'M',8:'N',14:'N'},22:{2:'F',3:'K',4:'D',5:'S',6:'M',19:'N'},36:{2:'F',3:'K',4:'D',5:'M',8:'N'},44:{2:'F',3:'K',4:'D',5:'M'},52:{1:'F',2:'K',3:'D',4:'M'},62:{7:'M'},66:{6:'M'},70:{3:'M'},74:{2:'M'},78:{6:'M',15:'N'},82:{8:'N'},90:{9:'N'}}
for _n in (13,21,35,43,51,61,65,69,73,77,81,89,97): TAGS[_n]={2:'O'}
TAGS[5]={1:'P'}; TAGS[78][3]='Q'; TAGS[62][3]='Q'; TAGS[66].update({2:'Q',4:'Q'})
for _n in (14,22,36,44,52,62,66,70,74,78,82,90): TAGS[_n][0]='T'
def tags(t): o={k for k,v in TERMS.items() if re.search(v,t[:75 if k in 'FKDS' else 200 if k=='Q' else 42],re.I if k in 'FKD' else 0)}; return {'T'} if 'T' in o else o
def numbers(t,both=False):
    f=re.findall(r'\d+',t.translate(DIGIT)); return {int(x) for x in f+([y[::-1] for y in f] if both else []) if 0<int(x)<101} # some Persian pages give the digits backwards
def lead(t):
    """number of a numbered point"""
    m=re.match(r'\W*(\d{1,2})\s*(?:[\.\)\-–:।۔ـ،、]|$|\s\D)',t.translate(DIGIT)); return int(m[1]) if m else None
def bare(t): return re.sub('[^\u0621-\u064a]','',re.sub('[أإآٱ]','ا',t))
def examples(ws):
    """Arabic words quoted in a paragraph, in pink"""
    return {bare(w) for w in ws if bare(w) and len(bare(w))<8}
def arabic(d,book,n):
    U=[u for u in next(p for p in book['pages'] if p['n']==n)['u'] if u['b'].get('ar')]; q=pieces(d,'ar',n); st=list(START[n]); o=[]
    for a,z in zip(st,st[1:]+[len(U)]):
        w=[]
        for u in U[a:z]:
            for x,y,ww,h in u['b'].get('ar',[]): r=[x*W_/100-2,y*H_/100-1,(x+ww)*W_/100+2,(y+h)*H_/100+1]; w+=[c for c in q if r[0]<=(c[0]+c[1])/2<=r[2] and r[1]<=c[2]<=r[3]]
        x,y,ww,h=U[a]['b']['ar'][0]; first=''.join(c[4] for c in q if x*W_/100-2<=(c[0]+c[1])/2<=(x+ww)*W_/100+2 and y*H_/100<=c[2]<=(y+h)*H_/100).translate(DIGIT); m=re.fullmatch(r'\D*(\d{1,2})\D*',first)
        t=' '.join(c[4] for c in w); o.append(dict(units=(a,z),lead=int(m[1]) if m and ww<8 else None,tag=TAGS.get(n,{}).get(len(o)),num=numbers(t),ex=examples([c[4] for c in w if c[5]]),plain=n==6 and len(o)>10,size=max(3,len(bare(t)))))
    if n==78: o[16]['lead']=1
    if n==8:
        for i,a in enumerate(o): a['lead']=i or None # two digits on two lines
    return o
def link(A,B,rtl):
    """pairs of runs ((i,i2),(j,j2)): paragraphs of the translation for paragraphs of the original"""
    k=sum(b['size'] for b in B)/sum(a['size'] for a in A); known=set().union(*(b['tag'] for b in B)); n,m=len(A),len(B); F=[[-1e9]*(m+1) for _ in range(n+1)]; T={}; F[0][0]=0
    def score(a,b):
        x,y=set().union(*(p['num'] for p in a)),set().union(*(p['num'] for p in b)); e,f=set().union(*(p['ex'] for p in a)),set().union(*(p['ex'] for p in b)); v=1.2*len(x&y)-.5*len(x^y)
        if not rtl or len(f)<6: v+=.9*len(e&f)
        for p in a: # a named paragraph goes with the same name, when the edition uses it
            if p['tag'] and p['tag'] in known: v+=(3 if any(p['tag'] in q['tag'] for q in b) else -3)-(2.5 if p['tag'] in 'QOP' and len(b)+len(a)>2 and not all(q['tag']&{'Q','O','P'} for q in b) else 0)
        for p in a: # a numbered point only goes with the same number
            if p['lead']: v+=1.5 if p['lead'] in [q['lead'] for q in b] else -2.5 if any(q['lead'] for q in b) else -1
        if a[0].get('plain') and any(q['lead'] for q in b): v-=4 # page 6: a lettered point never goes with a numbered one
        return v-1.1*abs(np.log(sum(p['size'] for p in b)/(k*sum(p['size'] for p in a))))
    for i in range(n+1):
        for j in range(m+1):
            if F[i][j]<-1e8: continue
            for di,dj,c in ((1,1,0),(1,2,.7),(1,3,1.1),(2,1,.9),(3,1,2.2),(2,2,2.8),(0,1,1.3),(1,0,1.5)):
                if i+di<=n and j+dj<=m:
                    v=F[i][j]-c+(score(A[i:i+di],B[j:j+dj]) if di and dj else 0)
                    if v>F[i+di][j+dj]: F[i+di][j+dj]=v; T[i+di,j+dj]=(di,dj)
    o=[]; i,j=n,m
    while i or j: di,dj=T[i,j]; o.append(((i-di,i),(j-dj,j))); i-=di; j-=dj
    return o[::-1],F[n][m]
def match(A,B,rtl,n):
    """page 22 lists the vowels in two columns: some editions follow the rows, others the columns"""
    if n==36 and not any('N' in b['tag'] for b in B): # most translations leave out the remark on the letter hamzah
        o,v=match(A[:8]+A[13:],B,rtl,0); return [([i if i<8 else i+5 for i in a],c) for a,c in o]+[([i],[]) for i in range(8,13)],v
    if n in OPEN and any('O' in b['tag'] for b in B): return opener(A,B),0
    o,v=link(A,B,rtl); perm=list(range(len(A)))
    if n==22:
        q=[0,1,2,4,3]+perm[5:]; o2,v2=link([A[i] for i in q],B,rtl)
        if v2>v: o,v,perm=o2,v2,q
    o=[([perm[i] for i in range(a,b)],list(range(c,e))) for (a,b),(c,e) in o]
    for (a,c),(a2,c2) in zip(o,o[1:]): # points 1 and 2 told together in one paragraph without a number
        if a and not c and c2 and a2 and A[a[0]]['lead'] and A[a2[0]]['lead']==A[a[0]]['lead']+1 and not any(B[x]['lead'] for x in c2): c+=c2
    return o,v
OPEN=(13,21,35,43,51,61,65,69,73,77,81,89,97)
def opener(A,B):
    """first page of a chapter: number, name, 'objectives', the sentence that opens the list, then the list"""
    listed=lambda b:re.match(r'^\s*[•∙●·x]\s',b['text']); k=next(i for i,b in enumerate(B) if 'O' in b['tag']); o=[([0],[0]),([1],list(range(1,k)) or [0]),([2],[k])]; rest=list(range(k+1,len(B))); left=list(range(4,len(A)))
    o.append(([3],[k] if not rest or listed(B[rest[0]]) or len(rest)<len(left)+(len(B[-1]['tag']&{'N'})==0 or len(A)!=8) else [rest.pop(0)]))
    if len(rest)==len(left): return o+[([i],[j]) for i,j in zip(left,rest)]
    if not rest: return o+[(left,[k])]
    n=min(len(rest),len(left)); return o+[([i],[j]) for i,j in zip(left[:n-1],rest[:n-1])]+[(left[n-1:],rest[n-1:])]
def translated(d,l,n):
    B=paragraphs(d,l,n); dots=0
    for b in B:
        b['tag']=tags(b['text']); dots=dots+1 if b['text'].lstrip()[:1]=='·' else 0; b['lead']=dots if l=='zh' and dots and n not in(62,74,78) else lead(b['text']) # the Chinese points have dots, not numbers
        b['num']=numbers(b['text'],l=='fa'); b['ex']=examples([w[4] for w in b['words'] if re.search('[\u0621-\u064a]',w[4]) and (w[5] or l not in RTL)]); b['size']=max(3,sum(c.isalpha() for c in b['text']))
    if l=='hi' and n==7:
        for b in B: b['lead']=b['lead']-80 if (b['lead'] or 0)>90 else b['lead'] # the font of this page writes 13 as 93
    return sorted(B,key=lambda b:n in range(14,91) and b['tag']!={'T'}) # the title 'for the teacher' always comes first
LANGS='en fr ur id ms bn hi fa ru es it pt sq ha sw ff ml zh'.split()
# checked by reading: paragraphs of page 5 (basmala, title, praise, "to proceed", the community and the verse, the book, prayer, blessings, name, date)
PAGE5=dict(en='0/1/2/3/4,5/6,7,8/9/10/11,12/13,14',fr='0,1/2/3/4/5,6/7/8/9/10,11/12,13',ur='0/1/2/3/4/5/6/7/8/9',id='0/1/2/3/4,5/6/7/8/9,10/11',ms='0/1/2/3/4,5,6/7/8/9/10,11/12',bn='0/1/2/3/4,5,6/6/7/8/9,10/11',
 hi='0/1/2/2/3,4,5/6/7/8/9,10/11',fa='0/1/2/3/4/5/6/7/8/9,10',ru='0/1/2/3/4,5,6/7/8/9,10/11,12/13,14',es='0/1/2/3/4,5/5/6/7/8,9/10,11',it='0/1/2/3/4,5,6/6,7/8/9/10,11/12,13',pt='0/1/2/3/4,5,6/6/7/8/9,10/11,12',
 sq='0/1/2//3,4/4,5/6/7/8,9/10,11',ha='0/1/2/3/4,5,6/7,8/9/10/11,12/13,14',sw='0/1/2/3/4,5/5/6/7,8/9,10/11,12',ff='0/1/2/3/4,5/6,7,8,9/10/11/12,13/14',ml='/0/1/1/2,3,4/5/5/6/7/7',zh='0/1/2,3/3/4,5/6/7/8/9,10/11,12')
_same=lambda n:[[i] for i in range(n)]
_from=lambda a,b:[[i] for i in range(a,b)]
# the same for the other pages where the numbers and the words are not enough to find the pairs
P14B=_same(15)+[[15],[15],[16],[17],[18]]; P14C=_same(14)+[[14],[14],[14],[15],[16],[17]]; P22=[[0],[1],[2],[4],[3]]+_from(5,20); P78=_same(4)+[[4,5]]+_from(6,19); P82=[[0,1]]+_from(2,16)
FIXED={**{(l,5):[[int(x) for x in p.split(',') if x] for p in t.split('/')] for l,t in PAGE5.items()},**{(l,9):_same(20) for l in LANGS},**{(l,9):_same(10)+[[],[]]+_from(10,18) for l in ('fr','ff')},
 ('ur',9):_same(4)+[[]]+_from(4,19),('ru',9):[[0],[1,2]]+_from(3,21),('ml',9):_same(16)+[[],[16],[17],[18]],**{(l,6):_same(19) for l in ('hi','ml','zh')},('es',7):[[],[0],[1],[2],[3],[3]]+_from(4,12),('ml',8):_same(10)+[[],[10]],
 **{(l,14):_same(20) for l in ('en','ms','fa','zh')},**{(l,14):P14B for l in ('id','bn','hi','it','pt','sq','ha','ml')},('fr',14):P14C,('ff',14):P14C,('sw',14):[[2],[1],[0]]+P14B[3:],('ur',14):P14B,('es',14):_same(13)+[[12]]+_from(13,19),
 ('ru',14):[[0],[]]+_from(1,15)+[[14],[15],[16],[17]],**{(l,22):P22 for l in ('es','it','pt','zh','id','ms')},('hi',22):P22[:7]+[[6]]+_from(7,19),('ml',22):_same(20),('zh',36):_same(17),**{(l,36):_same(8)+[[]]*5+_from(8,12) for l in ('ru','fr','es','pt','id','hi','ha','sw','ff')},('bn',36):_same(7)+[[7,8]]+[[]]*5+[[9],[10,11],[12,13,14],[15]],('hi',66):_same(7)+[[],[7],[8]],('ml',36):_same(5)+[[6],[5],[7],[],[],[],[],[],[8],[9],[10],[11]],
 ('zh',44):_same(9)+[[],[9],[10],[11]],('ml',44):_same(13),**{(l,52):_same(13) for l in ('ur','hi','ru','ml','zh')},('ml',62):_same(5)+[[4]]+_from(5,14),**{(l,62):_same(15) for l in ('zh','hi','es')},**{(l,66):_same(10) for l in ('zh','es','ml')},
 **{(l,70):_same(7) for l in ('ms','sq','zh')},**{(l,74):_same(8) for l in ('zh','es','it','ml')},**{(l,78):P78 for l in ('zh','es','ha')},**{(l,82):P82 for l in LANGS},('zh',82):_same(15),('ur',78):_same(4)+[[4,5],[6],[7],[8],[9,10],[11],[12],[13],[14],[15,16],[17],[18],[19,20],[21]],('ml',89):[[0],[1,2],[3],[4],[4],[4],[5],[5]],
 ('zh',90):_same(13),('ml',90):[[0],[1,2],[3,4],[5],[6,7],[8,9],[10],[11,12]]+_from(13,18)}
# the Persian text of these pages is drawn: rows of ink of each paragraph, in the order of the Arabic ones (18.0 and 18.5 = first and second half)
DRAWN={22:'2/3/4/5/6/8/9/10,11/13/15/17,18/19,21/22/24/25,26/28/29,31/32,34/37,39',36:'3,4/5/7/8/10/11/13/15/16/18.0/18.5/19/21/23,25,26/27,29,31/33,34',44:'2,3/4/5/6/8/9/11,12/14/15,16,17/18,19,20/21,23/25,26,27,28',
 52:'2/4/5/7/8/9,10/12/14,17,19,21/23/24,25,26,28,29/31/33,34',90:'3,5/7,9/10/12,14/15,17/18,19/20,21/22/25/27,29/30,31/33,34,35,36'}
DRAWN5=dict(ur='1/2/3/4/5,6/7,8/9/10/11,12/13,14',ml='1/2,3,4/5,6,7/8/9,10/11,12,13,14,15,16,17,18,19/20,21,22/23,24,25')
def drawn(d,l,n,groups,z=3,title=True):
    """paragraphs of a page found on its picture; the first is the title 'for the teacher', the only pink words above them"""
    import numpy as np,pymupdf; from ed import index
    x=d[index(l,n)].get_pixmap(matrix=pymupdf.Matrix(z,z)); a=np.frombuffer(x.samples,np.uint8).reshape(x.height,x.width,x.n)[:,:,:3].astype(int); ink=a.min(2)<150
    ink[:int(.075*x.height)]=0; ink[int(.93*x.height):]=0; ink[:,:int(.03*x.width)]=0; ink[:,int(.97*x.width):]=0; rows=[]; i=0; r=ink.any(1)
    while i<len(r):
        j=i
        while r[j]: j+=1
        if j>i: c=np.flatnonzero(ink[i:j].any(0)); rows.append((c[0]/z,i/z,(c[-1]+1)/z,j/z))
        i=j+1
    def row(t):
        a,b,c,e=rows[int(t.split('.')[0])]; m=(b+e)/2; return (a,b,c,m) if t.endswith('.0') else (a,m,c,e) if t.endswith('.5') else (a,b,c,e)
    top=row(groups.split('/')[0].split(',')[0])[1]; P=(a[:,:,0]>150)&(a[:,:,1]<110)&(a[:,:,2]>60); P[:int(.075*x.height)]=0; P[int(top*z)-6:]=0; v,h=np.nonzero(P)
    Q=([(h.min()/z,v.min()/z,(h.max()+1)/z,(v.max()+1)/z)] if title else [])+[(min(q[0] for q in g),min(q[1] for q in g),max(q[2] for q in g),max(q[3] for q in g)) for g in ([row(t) for t in k.split(',')] for k in groups.split('/'))]
    return [dict(box=[a-2,b-1.5,c-a+4,e-b+3]) for a,b,c,e in Q]
def linked(ar,book,d,l,n):
    """paragraphs of the translation, and for each Arabic paragraph those that say the same"""
    A=arabic(ar,book,n)
    if l=='fa' and n in DRAWN: B=drawn(d,l,n,DRAWN[n]); assert len(A)==len(B),(n,len(A),len(B)); return A,B,[(i,[i]) for i in range(len(A))]
    B=drawn(d,l,n,DRAWN5[l],title=False) if n==5 and l in DRAWN5 else translated(d,l,n)
    if (l,n) in FIXED:
        m=FIXED[l,n]; spare=n==6 and l!='hi'; assert len(m)==len(A) and max(x for c in m for x in c)+1+spare==len(B),(l,n,len(m),len(A),max(x for c in m for x in c)+1,len(B)); return A,B,[(i,c) for i,c in enumerate(m)]
    return A,B,sorted(x for a,c in match(A,B,l in RTL,n)[0] for x in (zip(a,([k] for k in c)) if n==78 and len(a)==len(c) else [(i,c) for i in a]))
FRAME=(3.13,3.45) # top and height inside the frames, for names on two lines
def heads(book,p,l):
    """the two names in the header of a teacher page (always an even page) are in the same frames on every even page of the translations; the English edition has one frame, on the outer side"""
    if l!='en': y=5.5 if (l,p['n'])==('ml',44) else FRAME[0]; return ([[12.7,y,15.29,FRAME[1]]],[[41.59,y,24.48,FRAME[1]]])
    x,y,w,h=next(q['u'][0]['b']['en'][0] for q in book['pages'] if q['ch']==p['ch'] and q['u'] and q['u'][0]['k']=='head'); return ([[round(89-w,2),y,w,h]],)*2
def light(p,l,zones,links):
    """p['t'][edition] = zones of the paragraphs: left, top, width, height in % of the page, then the first and the last unit read there; links = [(units, zones)]"""
    read={}
    for us,c in links:
        for x in c: read.setdefault(x,set()).update(us)
    assert all(max(u)-min(u)+1==len(u) for u in read.values()),(l,p['n']) # a paragraph is read in one go
    Z={x:list(zones[x]) for x in read}
    for a in sorted(Z,key=lambda x:Z[x][1]): # a zone ends where the next one begins, or a touch would go to the wrong one
        for b in Z:
            (x,y,w,h),(x2,y2,w2,h2)=Z[a],Z[b]; over=y+h-y2
            if read[a]!=read[b] and y<y2 and over>0 and min(x+w,x2+w2)-max(x,x2)>6:
                assert y2+h2>=y+h-1 or l=='sw',(l,p['n'],a,b); cut=over/2 if over<=6 else over
                Z[a][3]-=cut
                if over<=6: Z[b][1]+=cut; Z[b][3]-=cut
    p.setdefault('t',{})[l]=sorted((percent(Z[x])+[min(u),max(u)] for x,u in read.items()),key=lambda z:(z[4],z[5],z[1]))
def edition(job):
    """the pages of one edition: {page: its zones}"""
    S,book,l=job; ar,d=doc(S,'ar'),doc(S,l); done={}
    for p in book['pages']:
        if p['n'] in START: A,B,o=linked(ar,book,d,l,p['n']); light(p,l,[b['box'] for b in B],[(range(*A[i]['units']),c) for i,c in o]+([(range(50,54),[19])] if p['n']==6 and len(B)==20 else [])); done[p['n']]=p['t'][l]
    return done
def write(S,book):
    for p in book['pages']:
        for u in p['u']:
            if u['k']=='head':
                for l in u['b']:
                    if l not in('ar','en'): u['b'][l]=[[b[0],FRAME[0],b[2],FRAME[1]] for b in u['b'][l]]
    with ProcessPoolExecutor(6) as pool: editions=dict(zip(LANGS,pool.map(edition,[(S,book,l) for l in LANGS])))
    for p in book['pages']:
        if p['n'] not in START: continue
        p['t']={l:editions[l][p['n']] for l in LANGS}
        if START[p['n']][0]==2:
            for l in LANGS:
                for u,b in zip(p['u'],heads(book,p,l)): u['b'][l]=b
    return book
if __name__=='__main__':
    S,F=sys.argv[1],os.path.abspath(sys.argv[2]); sys.stdout.reconfigure(encoding='utf-8'); book=write(S,json.load(open(F,encoding='utf-8')))
    print('paragraphs',sum(len(z) for p in book['pages'] for z in p.get('t',{}).values()))
    json.dump(book,open(sys.argv[3],'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':')); print(os.path.getsize(sys.argv[3])//1000,'KB')
