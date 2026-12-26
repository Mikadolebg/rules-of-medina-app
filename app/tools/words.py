import os,sys,json,glob,subprocess,time; os.environ['HF_HUB_OFFLINE']='1'; c=r'C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v12.6\bin'
if os.path.isdir(c): os.add_dll_directory(c); os.environ['PATH']=c+';'+os.environ['PATH']
from faster_whisper import WhisperModel; import numpy as np; sys.stdout.reconfigure(encoding='utf-8')
A,OUT=sys.argv[1:3]; m=glob.glob(os.path.expanduser('~/.cache/huggingface/hub/models--Systran--faster-whisper-large-v3/snapshots/*'))[0]; t0=time.time()
M=WhisperModel(m,device='cuda',compute_type='int8_float16'); print('model',round(time.time()-t0,1),'s',flush=True); R={}
for j in sys.argv[3:]:
    n,i,a,b=j.split('/'); a,b=float(a),float(b); r=subprocess.run(['ffmpeg','-v','error','-ss',str(max(0,a-.15)),'-t',str(b-a+.35),'-i',f'{A}/{int(n):03d}.mp3','-ac','1','-ar','16000','-f','s16le','-'],capture_output=True).stdout; y=np.frombuffer(r,np.int16).astype(np.float32)/32768
    g,_=M.transcribe(y,language='ar',beam_size=5,word_timestamps=True,condition_on_previous_text=False,temperature=0.0); W=[(round(w.start+max(0,a-.15),2),round(w.end+max(0,a-.15),2),w.word.strip()) for s in g for w in s.words]; R[f'{n}/{i}']=W; print(n,i,' '.join(f'{x[2]}@{x[0]}' for x in W),flush=True)
json.dump(R,open(OUT,'w',encoding='utf-8'),ensure_ascii=False)
