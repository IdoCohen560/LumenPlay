"""Build the Night Relay example offline."""
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw
from math import sin, pi, exp
import json, wave, subprocess, array, sys

out = Path('demo/media')
out.mkdir(exist_ok=True)
sheet = Image.new('RGBA', (8*192, 144))
for i in range(8):
    img = Image.new('RGBA', (192,144))
    pen = ImageDraw.Draw(img)
    tip = int(55*sin(i*pi/4))
    pen.polygon([(92,78),(28,72-tip),(74,72-tip//2),(138,77)], '#75c5d1')
    pen.polygon([(8,64),(88,74),(154,58),(183,68),(155,74),(108,91),(8,95),(44,80)], '#fff4d5')
    pen.polygon([(147,70),(156,60),(184,68)], '#f09848')
    pen.polygon([(105,85),(23,73+tip),(83,73+tip//2),(134,74)], '#ff9958')
    pen.polygon([(105,85),(23,73+tip),(84,83+tip//3)], '#df5650')
    sheet.paste(img,(192*i,0))
sheet.save(out/'kite.png')
rate=22050
def render(name,duration,sample):
    data=array.array('h',(int(32000*sample(i/rate)) for i in range(round(duration*rate))))
    if sys.byteorder!='little':
        data.byteswap()
    with wave.open(str(out/(name+'.wav')),'wb') as file:
        file.setparams((1,2,rate,0,'NONE',''))
        file.writeframes(data.tobytes())

def score(t):
    beat=int(t*2)
    phase=t%0.5
    note=[57,64,69,71,72,67,64,60,53,60,65,69,55,62,67,71][beat]
    f=440*2**((note-69)/12)
    return .19*sin(2*pi*f*phase)*sin(pi*2*phase)**2 + .16*sin(2*pi*f/4*phase)*sin(pi*2*phase)
render('score',8,score)
render('ping',.4,lambda t:.48*sin(2*pi*(720*t+600*t*t))*exp(-10*t))
lines=json.loads(Path('lines.json').read_text())
for line in lines:
    name=line['sound']
    if not name.isascii() or not name.isalpha():
        raise ValueError(name)
    with tempfile.NamedTemporaryFile(dir='.',prefix='line') as temp:
        temp.write(line['text'].encode())
        temp.flush()
        subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',
                        f'flite=textfile={Path(temp.name).name}:voice=slt',
                        str(out/(name+'.wav'))],check=True)
(out/'lines.json').write_text(json.dumps(lines))
