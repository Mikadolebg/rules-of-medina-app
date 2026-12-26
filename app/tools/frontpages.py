"""Translated pages that have lines instead of paragraphs: title (3), chart (10), preface (11), numbers (98), contents (100).

    python frontpages.py WORKDIR book.json out.json     (after paragraphs.py)
"""
import sys,os,json,statistics,re
from paragraphs import LANGS,RTL,around,doc,drawn,heads,light,lines,percent,pieces,W_,H_
groups=lambda t:[[int(x) for x in g.split(',') if x] for g in t.split('/')]
# lines of each part, checked by reading. Title page: name, subtitle, use of the book, "written by", author, his post
TITLE=dict(en='0,1/2/3,4,5//6/7',fr='0/1,2/3,4,5,6/7/8,9/10',ur='0/1,2/3,4//5/6',id='0,1//2,3//4/5',ms='0,1/2/3,4//5/6',bn='0/1/2,3//4/5',hi='0/1/2,3//4/5',fa='0/1,2///3/4',ru='0/1/2,3,4,5//6,7/8',es='0,1/2/3,4,5,6//7/8,9',it='0,1/2,3/4,5,6/7/8/9',
 pt='0,1/2,3/4,5,6/7/8/9',sq='0,1/2/3,4,5//6/7',ha='0/1/2,3,4/5/6,7/8,9',sw='0,1/2/3,4,5//6/7',ff='0/1/2,3,4/5/6,7/8',ml='0,1,2,3/4,5/6,7//8/9',zh='0/1/2,3//4/5')
# numbers: "for the teacher", then the sentence above the table
NUMBERS={**{l:'0/1' for l in LANGS},'en':'0/1,2',**{l:'0,1/2' for l in ('id','ms','ha','sw')}}
# contents: lines that end a row begun on the line above, rows that are not printed (5 = chart, 20 = contents), lines after the rows: publisher / phone / second publisher
JOINED=dict(en=[17],ru=[9,12,14,16,21,24],es=[9,12,14,16,19,22],it=[15],sq=[19],ha=[19],ml=[15])
MISSING=dict(id=[5,20],fa=[20],it=[20],ml=[20])
UR='1/2/4/5/7/9/11/12/13/14/16/18/19/20/21/22/23/25/27/29/31/32' # drawn page: rows of ink
def title(p,d,l):
    L=lines(pieces(d,l,3)); g=groups(TITLE[l]); assert sum(map(len,g))==len(L)
    light(p,l,[around(sum((L[i] for i in x),[])) if x else [0]*4 for x in g],[([u],[u] if g[u] else []) for u in range(6)])
def preface(p,d,l):
    """title, 'for the teacher', the sentence above the table and the three notes below it"""
    R=l in RTL; cells=[(u['b'].get(l) or u['b']['fr'])[0] for u in p['u'] if u['k']=='cell' and (u['b'].get(l) or u['b'].get('fr'))]; y=lambda x:statistics.median(w[2] for w in x)
    top,end=min(c[1] for c in cells)*H_/100,max(c[1]+c[3] for c in cells)*H_/100; L=[sorted(x,key=(lambda w:-w[1]) if R else (lambda w:w[0])) for x in lines(pieces(d,l,11))]
    above,below=[x for x in L if y(x)<136][:4],[x for x in L if y(x)>end]; note=lambda x:re.match(r'^\W*[1-3१-३১-৩۱-۳¹²³]\s*[\)\-）.]*(?!\S*vogais)',' '.join(w[4] for w in x)); N=[]
    for x in below:
        if note(x) and len(N)<3 and not(l=='pt' and 'vogais' in ' '.join(w[4] for w in x)): N.append([])
        N[-1]+=x
    assert len(above) in (3,4) and len(N)==3,(l,len(above),len(N))
    light(p,l,[around(x) for x in (above[0],above[1],sum(above[2:],[]),*N)],[([0],[0]),([1],[1]),(range(2,5),[2]),(range(89,92),[3]),(range(92,100),[4]),(range(100,103),[5])])
def numbers(p,d,l,names):
    L=lines(pieces(d,l,98)); g=groups(NUMBERS[l]); light(p,l,[around(sum((L[i] for i in x),[])) for x in g],[([2],[0]),([3],[1])])
    for u,b in zip(p['u'],names): u['b'][l]=b
def contents(p,d,l):
    tops=sorted({u['b']['ar'][0][1] for u in p['u'][1:72]}); units=[[i for i,u in enumerate(p['u']) if 0<i<72 and u['b']['ar'][0][1]==t] for t in tops]; assert len(units)==20
    if l=='ur': Z=[b['box'] for b in drawn(d,l,100,UR)]; rows,rest=Z[1:21],Z[21:]; first=Z[0]
    else:
        L=lines(pieces(d,l,100)); stop=next(i for i,x in enumerate(L) if re.search('0966|966 50',' '.join(w[4] for w in x))); first=around(L[0]); G=[]
        for i in range(1,stop-(2 if l=='en' else 1)):
            if i in JOINED.get(l,()): G[-1]+=L[i]
            else: G.append(list(L[i]))
        rows=[around(x) for x in G]; side=lambda k:sum(([w for w in x if (w[0]>W_*.5)==k] for x in L[stop-2:stop]),[])
        rest=[around(side(False)),around(L[stop]),around(side(True))] if l=='en' else [around(L[stop-1]),around(L[stop])]
    printed=[k for k in range(1,21) if k not in MISSING.get(l,())]; assert len(rows)==len(printed),(l,len(rows),len(printed)); at={k:i+1 for i,k in enumerate(printed)}; n=len(rows)
    light(p,l,[first,*rows,*rest],[([0],[0])]+[(units[k-1],[at[k]] if k in at else []) for k in range(1,21)]+[([72],[n+1]),(range(73,79),[n+2]),([79,80],[n+3] if len(rest)>2 else [])])
def chart(p,d,l):
    """the name of each chapter is written beside its step: odd chapters on the right, even ones on the left"""
    from ed import index
    page=d[11 if l=='en' else index(l,10)]; words=[]
    for b in page.get_text('dict')['blocks']:
        for x in b.get('lines',[]):
            for s in x['spans']:
                c=s['color']; r,g=c>>16&255,c>>8&255
                if s['text'].strip(): x0,y0,x1,y1=s['bbox']; words.append((x0,x1,(y0+y1)/2,s['size'],s['text'],g>r+60))
    head=[w for w in words if 55<w[2]<92 and .2*W_<(w[0]+w[1])/2<.8*W_]; names={}
    for right,chapters in ((True,range(13,0,-2)),(False,range(12,0,-2))):
        side=sorted((w for w in words if 130<w[2]<630 and ((w[0]+w[1])/2>.66*W_ if right else (w[0]+w[1])/2<.34*W_)),key=lambda w:w[2]); B=[]
        for x in lines(side):
            green=any(w[5] for w in x)
            if green and (not B or not B[-1][1]): B.append([[],True])
            B[-1][0].extend(x); B[-1][1]=green
        assert len(B)==len(chapters),(l,right,len(B)); names.update({k:around(b[0]) for k,b in zip(chapters,B)})
    p['u'][0]['b'][l]=[percent(around(head))]
    for k in range(1,14): u=p['u'][k]; step=(u['b'].get(l) or u['b']['fr'])[-1]; assert u['tx']==str(k); names[k]=[percent(names[k]),step]
    return names
def write(S,book):
    P={p['n']:p for p in book['pages']}; found={}
    for l in LANGS:
        d=doc(S,l); title(P[3],d,l); preface(P[11],d,l); numbers(P[98],d,l,heads(book,P[98],l)); contents(P[100],d,l); found[l]=chart(P[10],d,l)
    for l,names in found.items(): # last, since the other editions take their steps from the French one
        for k,b in names.items(): P[10]['u'][k]['b'][l]=b
    return book
if __name__=='__main__':
    S,F,OUT=sys.argv[1],os.path.abspath(sys.argv[2]),os.path.abspath(sys.argv[3]); sys.stdout.reconfigure(encoding='utf-8')
    book=write(S,json.load(open(F,encoding='utf-8'))); json.dump(book,open(OUT,'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':')); print(os.path.getsize(OUT)//1000,'KB')
