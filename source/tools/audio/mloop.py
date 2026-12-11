import subprocess, numpy as np, sys, os
SR=44100
def load(f):
    raw=subprocess.run(['ffmpeg','-v','quiet','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw,dtype=np.float32).copy()
def onset_env(x,hop=441):
    n=len(x)//hop; fr=x[:n*hop].reshape(n,hop)
    e=np.log(np.sqrt((fr**2).mean(1))+1e-4); d=np.maximum(0,np.diff(e,prepend=e[0])); return d
src,dst=sys.argv[1],sys.argv[2]; os.makedirs(dst,exist_ok=True)
for name,take in [('music_menu','menu_2'),('music_match','match_3'),('music_boss','boss_1')]:
    x=load(f'{src}/{take}.mp3'); x=x[int(0.03*SR):]  # encoder delay
    env=onset_env(x); hop=441; L=int(6*SR/hop)
    ref=env[200:200+L]; ref=(ref-ref.mean())/(ref.std()+1e-9)  # 2 s in, 6 s window
    best=(-9,0)
    for p in range(int(40*SR/hop), len(env)-L-10):
        w=env[p:p+L]; c=((w-w.mean())/(w.std()+1e-9)*ref).mean()
        if c>best[0]: best=(c,p)
    c,p=best; cut=(p-200)*hop  # sample where the loop returns to the start
    # refine to nearest zero-ish: crossfade 0.25 s of x[cut:cut+xf] into head
    xf=int(0.25*SR); k=np.linspace(0,1,xf)
    y=x[:cut].copy(); y[:xf]=x[:xf]*np.sqrt(k)+x[cut:cut+xf]*np.sqrt(1-k)
    rms=np.sqrt((y*y).mean()); y*=10**(-16/20)/rms; y=np.clip(y,-0.99,0.99)
    out=f'{dst}/{name}.mp3'
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a','64k',out],input=y.astype(np.float32).tobytes(),check=True)
    print(name,take,f'loop {cut/SR:.2f}s corr {c:.2f}',os.path.getsize(out)//1024,'KB')
