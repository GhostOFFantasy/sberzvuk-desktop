"""Небольшая сеть для границ вокальных нот. Сначала запустить voice-features.mjs.
Ввод: каталог результатов, путь выходного JS. Требуется NumPy.
Использованные записи и разметка: VocalSet и Annotated VocalSet, CC BY 4.0.
"""
import json,sys
from pathlib import Path
import numpy as np

rng=np.random.default_rng(2385)
sets=[[],[],[]]
for path in sorted(Path(sys.argv[1]).glob('*.feat')):
    key=path.stem.split('_')[0]
    if key=='m9':continue # В разметке временные отметки за концом аудио.
    part=2 if key in ['f1','m5'] else 1 if key in ['f3','m7'] else 0
    rate=int(path.stem.split('.')[-1]) if '.' in path.stem else 100
    x=np.fromfile(path,dtype='<f4').reshape(-1,93)
    t=np.arange(len(x))*.008*rate/100
    y=np.zeros_like(t)
    for a,b,p in json.load(open(path.with_name(path.name.split('.')[0]+'.json'))):
        y=np.maximum(y,np.exp(-.5*((t-a)/(.022*rate/100))**2))
    sets[part].append(np.column_stack([x,y]).astype('f'))
train,val,test=[np.concatenate(s) for s in sets]
print('Записи и кадры',list(map(len,sets)),len(train),len(val),len(test),flush=True)
layers=[93,40,16,1]
params=[]
for i,j in zip(layers,layers[1:]):
    params.extend([(rng.normal(size=(i,j))/np.sqrt(i)).astype('f'),np.zeros(j,'f')])
m=[np.zeros_like(a) for a in params]
v=[a.copy() for a in m]
def predict(x):
    a,b,c,d,e,f=params
    h=np.tanh(x@a+b)
    k=np.tanh(h@c+d)
    return h,k,1/(1+np.exp(-(k@e+f)))
def loss(data):
    y=data[:,-1:];p=predict(data[:,:-1])[2]
    return -np.mean(3*y*np.log(p+1e-6)+(1-y)*np.log(1-p+1e-6))
it=0
best=999
for ep in range(15):
    train=rng.permutation(train,axis=0)
    for j in range(0,len(train),512):
        batch=train[j:j+512]
        x=batch[:,:-1].copy()
        x[:,0:66:6]=np.clip(x[:,0:66:6]+rng.uniform(-.12,.12,(len(x),1)),-1,1)
        h,k,p=predict(x)
        y=batch[:,-1:]
        g=(p*(1+2*y)-3*y)/len(y)
        gk=(g@params[4].T)*(1-k*k)
        gh=(gk@params[2].T)*(1-h*h)
        it+=1
        gradients=[x.T@gh,gh.sum(0),h.T@gk,gk.sum(0),k.T@g,g.sum(0)]
        for a,b,c,grad in zip(params,m,v,gradients):
            b*=.9;b+=.1*grad
            c*=.999;c+=.001*grad*grad
            a-=(.002 if ep<9 else .00055)*(b/(1-.9**it))/(np.sqrt(c/(1-.999**it))+1e-7)
    now=loss(val)
    if now<best:
        best=now
        saved=[a.copy() for a in params]
    if ep%4==0:print(ep,float(now),flush=True)
params=saved
print('Контрольная ошибка',float(loss(test)))
out='// VocalSet · Annotated VocalSet · CC BY 4.0 · см. voice-license.txt\nexport const weights=['
out+=',\n'.join('['+','.join(str(round(float(x),6)) for x in a.T.flat)+']' for a in params)
Path(sys.argv[2]).write_text(out+'];\n',encoding='utf8')

