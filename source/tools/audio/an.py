import subprocess, numpy as np, sys, glob, os
def load(f):
    raw = subprocess.run(['ffmpeg','-v','quiet','-i',f,'-ac','1','-ar','44100','-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw,dtype=np.float32)
for f in sorted(glob.glob(sys.argv[1])):
    x=load(f); sr=44100; a=np.abs(x); pk=a.max()+1e-9
    on=np.argmax(a>pk*0.1)/sr; pt=np.argmax(a)/sr
    env=np.sqrt(np.convolve(x*x,np.ones(441)/441,'same'))
    last=len(env)-np.argmax(env[::-1]>pk*0.03); 
    X=np.abs(np.fft.rfft(x)); fr=np.fft.rfftfreq(len(x),1/sr); cen=(X*fr).sum()/X.sum()
    rms=np.sqrt((x*x).mean())
    print(f"{os.path.basename(f):16s} dur {len(x)/sr:5.2f} on {on:4.2f} pk@{pt:4.2f} end {last/sr:5.2f} peak {20*np.log10(pk):6.1f} rms {20*np.log10(rms+1e-9):6.1f} cen {cen:6.0f}")
