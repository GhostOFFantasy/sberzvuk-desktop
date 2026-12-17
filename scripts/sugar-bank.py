"""Подготовить сценические фразы из каталога с BVH (numpy, scipy).
E2-Create Motion Bank. D. Bisig, F. Li, A. Koch. CC BY 4.0, doi:10.5281/zenodo.7031672.
Вход c0,2,3,5,6.bvh — Music_Improvisation, исходные mocap_skeleton.bvh по списку в motion-credit.txt.
"""
from pathlib import Path
import base64, json, sys
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.ndimage import gaussian_filter1d
from scipy.interpolate import PchipInterpolator

def sm(x,n=1.6):
    return gaussian_filter1d(x,n,axis=0)

def parse(path):
    head,raw=path.read_text().split("MOTION")
    count,step,raw=raw.strip().split('\n',2)
    assert abs(float(step.split(':')[1])-.02)<1e-6
    names,parents,stack=[],{},[]
    for line in head.splitlines():
        bits=line.split()
        if not bits:continue
        if bits[0] in ('ROOT','JOINT'):
            joint=bits[1]
            parents[joint]=stack[-1] if stack else None
            names.append(joint)
        if bits[0]=='{':stack.append(joint)
        if bits[0]=='}':stack.pop()
        if bits[0]=='CHANNELS':assert bits[1:]=='6 Xposition Yposition Zposition Zrotation Xrotation Yrotation'.split()
    data=np.fromstring(raw,sep=' ').reshape(-1,len(names),6)
    assert len(data)==int(count.split(':')[1])
    pos,rot={},{}
    for j,k in enumerate(names):
        p=parents[k]
        local=Rotation.from_euler('ZXY',data[:,j,3:],degrees=True)
        xyz=data[:,j,:3]*.01
        rot[k]=rot[p]*local if p else local
        pos[k]=pos[p]+rot[p].apply(xyz) if p else xyz
    return pos

def yaw(x):
    return np.unwrap(np.arctan2(-x[:,2],x[:,0]))

def roll(x):
    return np.arctan2(x[:,1],np.hypot(x[:,0],x[:,2]))

def curves(p):
    pelvis=p['LeftUpLeg']-p['RightUpLeg']
    shoulders=p['LeftArm']-p['RightArm']
    neck=p['Neck']
    top=p['Head']-neck
    up=neck-p['Hips']
    feet=(p['LeftFoot']+p['RightFoot'])*.5
    turn=yaw(pelvis)
    heading=sm(turn,16)
    def frame(v):
        x,y,z=v.T
        return np.array([x*np.cos(heading)-z*np.sin(heading),y,x*np.sin(heading)+z*np.cos(heading)])
    def twist(v):
        return np.angle(np.exp(1j*(yaw(v)-heading)))
    dx,h,dz=frame(p['Hips']-feet)
    lx,ly,lz=frame(up)
    nx,ny,nz=frame(top)
    tx,ty,tz=frame(p['Spine2']-p['Hips'])
    # Измерения суставов в локальной системе. Высоту нормализуем по длине ноги.
    stand=np.percentile(h,85)
    raw=[dx,h-stand,dz-np.median(dz),np.arctan2(tz,ty),twist(pelvis),roll(pelvis),
         np.arctan2(lz,ly),twist(shoulders),roll(shoulders),
         np.arctan2(nz,ny),twist(shoulders)*.63,np.arctan2(-nx,ny),
         np.arctan2(-lx,ly)]
    for k in (3,6,9,11):raw[k]=raw[k]-np.median(raw[k])
    for side in ['Left','Right']:
        raw.extend(frame(p[side+'Hand']-neck)*.77)
    for side in ['Right','Left']:
        knee=p[side+'Leg']-(p[side+'Foot']+p[side+'UpLeg'])*.5
        raw.extend([frame(knee)[0],p[side+'Foot'][:,1]-np.percentile(p[side+'Foot'][:,1],12),
                    (p[side+'Foot']-p[side+'ToeBase'])[:,1]-.045])
    raw=sm(np.stack(raw,axis=1))
    limits=np.array([.15,.18,.12,.43,.57,.29,.49,.59,.39,.39,.43,.39,.34]+[.59,.54,.52]*2+[.11,.22,.11]*2)
    y=limits*np.tanh(raw/limits)
    # Отсеиваем перевороты и контакт с полом, несовместимые с микрофоном.
    ok=(ly>.26)&(h>.39)&(ny>-.01)&(abs(np.gradient(heading))<.061)&(np.abs(raw[:,7])<1.17)
    ok &= (np.abs(raw[:,9])<1.35)&(np.abs(raw[:,11])<1.42)
    return y,ok

def collect(source,path):
    y,ok=curves(parse(path))
    speed=np.linalg.norm(np.gradient(y[:,3:19],axis=0),axis=1)*50
    candidates=[]
    for i in range(100,len(y)-320,33):
        if not np.all(ok[i-35:i+256]):continue
        a=y[i:i+216]
        energy=np.mean(speed[i:i+216])
        if not .48<energy<4.2: continue
        arms=np.linalg.norm(a[:,13:16].std(axis=0))
        hip=np.std(a[:,4])+np.std(a[:,5])+np.std(a[:,0])*2
        peaks=np.percentile(speed[i:i+216],94)
        scores=[arms*3+np.std(a[:,6])+.3*np.std(a[:,12])-.14*abs(energy-1.6),
                .19*peaks+.32*arms+.1*energy-np.std(a[:,1]),
                1.8*hip+.38*arms-.18*abs(energy-2.1)-2*np.std(a[:,1])]
        candidates.append((i,scores))
    print(source,len(y),len(candidates),flush=True)
    chosen=[]
    for rank in range(4):
        for style in [0,1,2]:
            valid=[a for a in candidates if all(abs(a[0]-v)>218 for v in chosen)]
            if not valid:break
            i,_=max(valid,key=lambda a:a[1][style])
            chosen.append(i)
            # Упор и остановки рук привязываем к ближайшей доле, сохраняя инерцию между ними.
            knots=np.arange(-2,11)
            x=[]
            for b in knots:
                c=i+27*b
                energy=speed[c-5:c+6]
                x.append(c+(np.argmin(energy)-5)*.81)
            instants=PchipInterpolator(knots,x)(np.arange(-12,109)/12)
            data=np.stack([np.interp(instants,np.arange(len(col)),col) for col in y.T],axis=1)
            assert np.isfinite(data).all()
            payload=base64.b64encode(np.rint(data*10000).astype('<i2').tobytes()).decode('ascii')
            yield [source,i,style,round(min(1.,np.mean(speed[i:i+216])/3.6),3),payload]

if __name__=='__main__':
    folder=Path(sys.argv[1])
    out=[]
    for index in (0,2,3,5,6):
        path=folder/f'c{index}.bvh'
        if path.exists():out.extend(collect(index,path))
    print('Итого',len(out))
    target=Path(__file__).resolve().parents[1]/'src/renderer/resonance/bank.js'
    target.write_text('// E2-Create · CC BY 4.0 · motion-credit.txt · scripts/sugar-bank.py\nexport const bank=[\n'+',\n'.join(json.dumps(r) for r in out)+'\n];\n',encoding='utf8')

