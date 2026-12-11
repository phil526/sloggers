import subprocess, numpy as np, sys, os
SR=44100
def load(f):
    raw = subprocess.run(['ffmpeg','-v','quiet','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw,dtype=np.float32).copy()
def save(x,out,br='64k'):
    p=subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a',br,'-ac','1',out],input=x.astype(np.float32).tobytes())
    assert p.returncode==0
# name: (take, peak, tail_after_end_s or None for keep all)
PICK={'bat':('bat_2',0.9,0.25),'batBig':('batBig_1',0.9,0.45),'bounce':('bounce_2',0.7,0.2),'stumps':('stumps_3',0.9,0.6),
'glove':('glove_1',0.8,0.2),'whoosh':('whoosh_1',0.5,0.1),'cheer':('cheer_1',0.7,None),'roar':('roar_1',0.85,None),
'groan':('groan_1',0.6,None),'ooh':('ooh_3',0.6,None),'applause':('applause_1',0.6,None),'glass':('glass_1',0.9,0.5),
'alarm':('alarm_2',0.4,None),'pop':('pop_1',0.9,0.9),'thud':('thud_2',0.9,0.2),'fire':('fire_1',0.6,0.3),'super':('super_2',0.7,0.4),
'win':('win_3',0.8,0.8),'lose':('lose_1',0.6,None),'release':('release_1',0.35,0.1)}
src,dst=sys.argv[1],sys.argv[2]; os.makedirs(dst,exist_ok=True)
for name,(take,peak,tail) in PICK.items():
    f=f'{src}/{take}.mp3'
    if not os.path.exists(f): print('skip',name); continue
    x=load(f); a=np.abs(x); pk=a.max()
    on=max(0,np.argmax(a>pk*0.08)-int(0.004*SR)); x=x[on:]
    if tail is not None:
        env=np.sqrt(np.convolve(x*x,np.ones(441)/441,'same')); last=len(env)-np.argmax(env[::-1]>pk*0.03)
        x=x[:min(len(x),last+int(tail*SR))]
    n=min(len(x)//3,int(0.06*SR)); x[-n:]*=np.linspace(1,0,n)**2
    n0=int(0.002*SR); x[:n0]*=np.linspace(0,1,n0)
    x=x-x.mean(); x*=peak/np.abs(x).max()
    save(x,f'{dst}/{name}.mp3'); print(f'{name:9s} {len(x)/SR:5.2f}s {os.path.getsize(f"{dst}/{name}.mp3")//1024}KB')
