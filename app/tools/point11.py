"""Point 11 is printed at the top of page 7 (in Arabic, English, Hindi and Persian), but it is read at the end of the recording of page 6.
Copies that piece of sound, without re-encoding, to the start of the recording of page 7, with its highlights.
Page 6 keeps its own, for the 15 editions that print point 11 there: each edition only plays what it prints (inEdition).
Running it again changes nothing."""
import sys,os,json,subprocess,tempfile
import numpy as np
SR=24000; SPLIT=[(0,1),(1,2),(2,3),(3,4)]
def pcm(f): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(SR),'-f','s16le','-'],capture_output=True,check=True).stdout,np.int16).astype(np.float32)
def where(part,whole):
    """time at which a second of sound is found in a recording: (seconds, likeness)"""
    n=len(whole)+len(part); k=1<<int(np.ceil(np.log2(n))); c=np.fft.irfft(np.fft.rfft(whole,k)*np.conj(np.fft.rfft(part,k)),k)[:len(whole)-len(part)]; i=int(np.argmax(c)); w=whole[i:i+len(part)]; return i/SR,float(np.dot(w,part)/np.linalg.norm(w)/np.linalg.norm(part))
def lines(S):
    """zones of point 11 on page 7: its number, then its three phrases"""
    here=os.getcwd(); argv=sys.argv; sys.argv=['x',S]; sys.path.insert(0,S+'/scripts'); os.chdir(S)
    from align import chars; from letters import W_,H_
    q=[c for c in chars(7) if 60<c[3]<100 and (c[0].isalnum() or c[0] in '،:-')]; os.chdir(here); sys.argv=argv
    y=sorted({round(c[3]) for c in q}); L=[sorted((c for c in q if abs(c[3]-v)<7),key=lambda c:-c[2]) for v in (y[0],y[-1])]
    box=lambda l,v:[round(100*(min(c[1] for c in l)-2)/W_,2),round(100*(v-10.8)/H_,2),round(100*(max(c[2] for c in l)-min(c[1] for c in l)+4)/W_,2),3.19]
    a,b=L; dash=next(i for i,c in enumerate(a) if c[0]=='-'); colon=next(i for i,c in enumerate(a) if c[0]==':'); comma=next(i for i,c in enumerate(a) if c[0]=='،')
    ya,yb=a[0][3],b[0][3]; words=lambda l:[c for c in l if c[0].isalnum()]
    return [[box(words(a[:dash]),ya)],[box(words(a[dash:colon]),ya)],[box(words(a[colon:comma]),ya)],[box(words(a[comma:]),ya),box(words(b),yb)]]
def main(S,F,A):
    book=json.load(open(F,encoding='utf-8')); P={p['n']:p for p in book['pages']}; six,seven=P[6]['u'],P[7]['u']; late=[u for u in six if not u['b'].get('ar')]
    length=lambda u:round(u['a'][0][1]-u['a'][0][0],2)
    if [length(u) for u in late]==[length(u) for u in seven[:4]]: print('already done'); return
    assert len(late)==4 and six[-4:]==late; t0=(six[-5]['a'][0][1]+late[0]['a'][0][0])/2; old6,old7=pcm(f'{A}/006.mp3'),pcm(f'{A}/007.mp3')
    with tempfile.TemporaryDirectory() as T:
        x=['ffmpeg','-v','error','-y']; bare=['-map','0:a','-c','copy','-write_xing','0','-id3v2_version','0','-map_metadata','-1']
        subprocess.run(x+['-ss',f'{t0:.3f}','-to',f"{late[-1]['a'][0][1]+.45:.3f}",'-i',f'{A}/006.mp3']+bare+[f'{T}/a.mp3'],check=True); subprocess.run(x+['-i',f'{A}/007.mp3']+bare+[f'{T}/b.mp3'],check=True)
        open(f'{T}/new.mp3','wb').write(open(f'{T}/a.mp3','rb').read()+open(f'{T}/b.mp3','rb').read()); new=pcm(f'{T}/new.mp3')
        cut=lambda y,s,e:y[int(s*SR):int(e*SR)]
        # where the two pieces really are in the new file, measured on the sound itself
        s,e=late[1]['a'][0]; p6,r6=where(cut(old6,s,e),new); s7,e7=seven[1]['a'][0]; p7,r7=where(cut(old7,s7,e7),new); z,w=seven[-1]['a'][0]; end,r8=where(cut(old7,z,w),new)
        d6,d7=p6-s,p7-s7; print('moved by',round(d6,3),round(d7,3),'likeness',round(r6,4),round(r7,4),round(r8,4),'drift at the end',round(end-z-d7,4)); assert min(r6,r7,r8)>.999 and abs(end-z-d7)<.002
        os.replace(f'{T}/new.mp3',f'{A}/007.mp3') if os.path.splitdrive(T)[0]==os.path.splitdrive(A)[0] else open(f'{A}/007.mp3','wb').write(open(f'{T}/new.mp3','rb').read())
    move=lambda u,d:dict(u,a=[[round(s+d,3),round(e+d,3)] for s,e in u['a']])
    P[7]['u']=[dict(move(u,d6),b=dict(u['b'],ar=z)) for u,z in zip(late,lines(S))]+[move(u,d7) for u in seven]
    json.dump(book,open(F,'w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':')); print('page 6',len(P[6]['u']),'page 7',len(P[7]['u']))
if __name__=='__main__': sys.stdout.reconfigure(encoding='utf-8'); main(sys.argv[1],os.path.abspath(sys.argv[2]),os.path.abspath(sys.argv[3]))
