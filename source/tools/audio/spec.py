import subprocess, numpy as np, sys, os
from PIL import Image, ImageDraw
def load(f):
    raw = subprocess.run(['ffmpeg','-v','quiet','-i',f,'-ac','1','-ar','22050','-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw,dtype=np.float32)
files=sys.argv[2:]; tiles=[]
for f in files:
    x=load(f); n=512; hop=64
    fr=[np.abs(np.fft.rfft(x[i:i+n]*np.hanning(n))) for i in range(0,max(1,len(x)-n),hop)]
    S=20*np.log10(np.array(fr).T+1e-6); S=np.clip((S-S.max()+70)/70,0,1)
    im=Image.fromarray((255*S[::-1]).astype(np.uint8)).resize((300,120)).convert('RGB')
    ImageDraw.Draw(im).text((3,3),os.path.basename(f),fill=(255,80,80)); tiles.append(im)
cols=4; rows=(len(tiles)+cols-1)//cols; g=Image.new('RGB',(300*cols,120*rows))
for i,t in enumerate(tiles): g.paste(t,((i%cols)*300,(i//cols)*120))
g.save(sys.argv[1])
