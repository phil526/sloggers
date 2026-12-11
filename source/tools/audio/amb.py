import subprocess, numpy as np, sys, os
sys.path.insert(0,'/tmp/el/tools')
SR=44100
def load(f):
    raw = subprocess.run(['ffmpeg','-v','quiet','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw,dtype=np.float32).copy()
src,dst=sys.argv[1],sys.argv[2]; os.makedirs(dst,exist_ok=True)
for name,take in [('amb_village','amb_village_2'),('amb_seaside','amb_seaside_1'),('amb_stadium','amb_stadium_2')]:
    x=load(f'{src}/{take}.mp3')
    # mp3 adds encoder delay/padding: trim 0.05 s both ends, then crossfade 0.6 s of the tail into the head
    x=x[int(0.05*SR):-int(0.05*SR)]
    w=int(0.6*SR); k=np.linspace(0,1,w)
    head=x[:w]*np.sqrt(k)+x[-w:]*np.sqrt(1-k); y=np.concatenate([head,x[w:-w]])
    rms=np.sqrt((y*y).mean()); y*=10**(-20/20)/rms; y=np.clip(y,-0.98,0.98)
    out=f'{dst}/{name}.mp3'
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a','56k',out],input=y.astype(np.float32).tobytes(),check=True)
    print(name, f'{len(y)/SR:.2f}s', os.path.getsize(out)//1024,'KB', 'jump', abs(y[-1]-y[0]))
