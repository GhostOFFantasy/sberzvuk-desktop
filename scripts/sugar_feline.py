"""Подгонка сетки костюма к поверхности кошки в нейтральной позе (мм).
Сборка: numpy, scipy. Во время игры ни донор, ни scipy не нужны.
"""
import json
import struct
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix, diags


def unit(v):
    return v / np.maximum(1e-10,np.linalg.norm(v,axis=-1,keepdims=True))


def dot(a,b):
    return np.sum(a*b,axis=-1)


def ramp(v,a,b):
    t=np.clip((v-a)/(b-a),0,1)
    return t*t*(3-2*t)


def curve(v,x,y):
    return PchipInterpolator(x,y)(np.clip(v,x[0],x[-1]))


def read_base(path):
    raw=path.read_bytes()
    tag,version,size,n,chunk=struct.unpack_from('<4sIII4s',raw)
    if (tag,version,size,chunk)!=(b'glTF',2,len(raw),b'JSON'):
        raise ValueError('Нужен исходный GLB кошки')
    doc=json.loads(raw[20:20+n])
    def data(i):
        a=doc['accessors'][i]
        view=doc['bufferViews'][a['bufferView']]
        off=28+n+view.get('byteOffset',0)+a.get('byteOffset',0)
        dtype={5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]
        return np.frombuffer(raw,dtype=dtype,offset=off,
                             count=a['count']*(3 if a['type']=='VEC3' else 1)).reshape(-1,3)
    mesh=max((p for m in doc['meshes'] for p in m['primitives']),
             key=lambda p: doc['accessors'][p['attributes']['POSITION']]['count'])
    x,z,y=data(mesh['attributes']['POSITION']).astype(float).T
    f=data(mesh['indices']).astype(np.int32)
    if (len(x),len(f))!=(35323,70642):
        raise ValueError('Эти опорные точки рассчитаны на Anthro Female Feline Base')
    return np.stack((x,y+7.317,-z-.203),1)*184,f


def register(v):
    x,y,z=v.T
    u=np.abs(x)
    h=curve(y,[0,190,285,350,410,500,600,645,687,735,800,865,915,975,1024,1070,1130,1180,1210,1250],
              [70,235,342,409,475,581,717,785,817,858,910,955,990,1047,1097,1140,1192,1226,1247,1280])
    shift=curve(y,[220,300,350,410,470,550,600,645],[72,67,62,42,30,17,8,0])
    lateral=x*curve(y,[350,520,650,800,913,1040,1110,1190],[.795,.82,.862,.84,.838,.81,.843,.90])
    lateral+=np.sign(x)*shift
    depth=z*curve(y,[240,410,610,700,780,930,1040,1100,1210],
                  [.729,.747,.831,.845,.818,.803,.785,.817,.814])
    depth+=curve(y,[240,315,350,410,520,600,658,718,785,865,925,975,1025,1130,1195],
                  [78,40,31,26,24,21,13,11,8,3,0,2,7,17,26])
    # Развести плечевые и локтевые суставы под исходный угол рук.
    arm=ramp(u,118,192)*ramp(y,760,868)
    lateral+=np.sign(x)*arm*curve(u,[118,160,192,235,290,345,410],[0,28,33,46,52,54,60])
    h+=arm*curve(u,[118,160,195,235,290,345,410],[0,7,14,32,39,42,43])
    depth+=arm*curve(u,[118,190,240,290,345,410],[0,2,7,7,35,55])
    return np.stack((lateral,h,depth),axis=1)


def cross(v,f):
    return np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])


def normals(v,f):
    n=np.zeros_like(v)
    area=cross(v,f)
    for i in range(3):
        np.add.at(n,f[:,i],area)
    return unit(n)


def welded(arr,mesh):
    attrs=mesh['attributes']
    v=arr[attrs['POSITION']].astype(float)*1000
    _,idx,inv=np.unique(v.round(3),axis=0,return_index=True,return_inverse=True)
    inv=inv.ravel()
    f=inv[arr[mesh['indices']].reshape(-1,3)]
    return v[idx],idx,inv,f


def apply(arr,mesh,inv,f,old,new,mask):
    attrs=mesh['attributes']
    n=arr[attrs['NORMAL']]
    t=arr[attrs['TANGENT']]
    # Поворот репера переносит касательную с учётом швов и зеркальных UV.
    a=normals(old,f)
    b=normals(new,f)
    diff=(b-a)[inv]
    normal=unit(n+diff)
    blend=mask[inv,None]
    normal=unit(normal*(1-blend)+b[inv]*blend)
    tangent=t[:,:3].astype(float)
    axis=np.cross(n,normal)
    r=np.cross(axis,tangent)
    tangent+=r+np.cross(axis,r)/np.maximum(.05,1+dot(n,normal))[:,None]
    t[:,:3]=unit(tangent-normal*dot(tangent,normal)[:,None])
    n[:]=normal
    arr[attrs['POSITION']][:]=new[inv]*.001


def graph(v,f):
    i,j=np.vstack((f[:,[0,1]],f[:,[1,2]],f[:,[2,0]])).T
    dist=np.linalg.norm(v[i]-v[j],axis=1)
    w=1/np.maximum(dist,1.3)
    A=coo_matrix((w,(i,j)),shape=(len(v),len(v))).tocsr()
    A=A+A.T
    return diags(1/np.maximum(A.sum(axis=1).A1,1e-9))@A


def target(cloud,tri):
    src=cloud[tri].mean(axis=1)
    x,y,z=src.T
    # В основании хвоста и под подбородком нет подходящей поверхности.
    ok=(y>246)&(y<1220)&(z>-180)&~((y>695)&(y<819)&(abs(x)<39)&(z<-115))
    f=tri[ok]
    q=register(cloud)
    area=cross(q,f)
    c=q[f].mean(axis=1)
    n=unit(area)
    tree=cKDTree(c)
    def project(p,normal):
        d,j=tree.query(p,k=18)
        nn=n[j]
        align=dot(nn,normal[:,None])
        # Скользящее среднее по касательным плоскостям. Поиск соседей
        # ограничен той же стороной конечности и локальным радиусом.
        weights=np.exp(-(d*d-d[:,:1]**2)/62)*ramp(align,.31,.85)*ramp(d,36,16)
        weights/=np.maximum(.35,weights.sum(axis=1,keepdims=True))
        depth=dot(c[j]-p[:,None],nn)
        depth=np.clip(depth,-20,20)
        return (nn*(depth*weights)[:,:,None]).sum(axis=1)
    return project


def fit_tail(arr,mesh,cat):
    v,idx,inv,f=welded(arr,mesh)
    x,y,z=cat.T
    # Сечения кошачьего хвоста поперёк оси. Сохраняем закругление
    # кончика, полосы и все шесть суставов исходного хвоста Sugar.
    centers=np.arange(211,730,40)
    radii=[np.max(abs(x[(abs(z+c)<23)&(abs(x)<50)&(y>560)])) for c in centers]
    t=np.clip((-v[:,2]-93)/580,0,1)
    mult=curve(t,np.linspace(0,1,len(radii)),radii)*.836/18.8
    mult=1+(mult-1)*ramp(t,0,.146)
    dst=v.copy()
    # Невидимое окончание основания остаётся под комбинезоном при сгибе.
    dst[:,2]+=9*ramp(-v[:,2],110,87)
    dst[:,:2]=[0,896.55]+(v[:,:2]-[0,896.55])*mult[:,None]
    apply(arr,mesh,inv,f,v,dst,np.zeros(len(v)))


def bind_contours(arr,mesh,idx,inv,v,adj,names):
    """Распределение весов по длинам рёбер новой поверхности под нагрузкой."""
    attrs=mesh['attributes']
    ids=arr[attrs['JOINTS_0']]
    weights=arr[attrs['WEIGHTS_0']]
    x,y,z=v.T
    u=abs(x)
    shoulder=ramp(u,74,134)*ramp(u,248,172)*ramp(y,1060,1130)*ramp(y,1240,1214)
    pelvis=ramp(u,49,93)*ramp(y,670,748)*ramp(y,935,862)
    knee=ramp(y,387,471)*ramp(y,562,492)
    gain=np.maximum.reduce((.62*shoulder,.67*pelvis,.48*knee))
    # Нельзя смешивать соседние поверхности по расстоянию в пространстве.
    # Диффузия идёт только по рёбрам, поэтому вес руки не попадает на рёбра торса.
    active=np.unique(ids[idx[gain>0]].ravel())
    original=np.zeros((len(v),len(names)))
    np.add.at(original,(np.arange(len(v))[:,None],ids[idx]),weights[idx])
    source=original[:,active]
    soft=source
    for _ in range(6):
        soft=.5*soft+.5*(adj@soft)
    mix=source+(soft-source)*gain[:,None]
    order=np.argsort(-mix,axis=1,kind='stable')[:,:4]
    w=np.take_along_axis(mix,order,axis=1)
    w/=np.maximum(1e-8,w.sum(axis=1,keepdims=True))
    keep=gain[inv]>0
    ids[keep]=active[order[inv[keep]]]
    weights[keep]=w[inv[keep]]
    assert np.allclose(weights.sum(axis=1),1.,atol=.00001)


def fit(path,arr,mesh,tail,names):
    cat,tri=read_base(path)
    fit_tail(arr,tail,cat)
    project=target(cat,tri)
    p,idx,inv,f=welded(arr,mesh)
    x,y,z=p.T
    u=np.abs(x)
    # Переход к человеческой стопе, пальцам и шее. Сохраняем разделение
    # ног в узкой зоне, где при широком шаге работают обе бедренные кости.
    mask=ramp(y,318,479)*ramp(y,1242,1198)*ramp(u,325,226)
    mask*=1-ramp(y,691,758)*ramp(y,842,793)*ramp(u,58,21)
    mask*=1-ramp(-z,89,116)*ramp(u,65,21)*ramp(y,802,854)*ramp(y,925,895)
    mask*=1-.76*ramp(u,109,136)*ramp(u,183,149)*ramp(y,1190,1144)*ramp(y,1080,1117)
    a=graph(p,f)
    v=p.copy()
    original=cross(p,f)
    for step in range(4):
        n=normals(v,f)
        delta=project(v,n)*mask[:,None]
        # Сглаживание только поля смещения, не контура позы или швов.
        move=v-p+.79*delta
        for _ in range(6 if step==0 else 3):
            move=.39*move+.61*(a@move)
        move*=np.sqrt(mask[:,None])
        # Не допускаем инверсии мелких полигонов при проекции на изгибах.
        for _ in range(40):
            deformed=cross(p+move,f)
            faulty=(dot(deformed,original)<.19*dot(original,original))
            if not np.any(faulty):
                break
            reject=np.zeros(len(v))
            reject[f[faulty]]=1.
            for j in range(4):
                reject=np.maximum(reject,.84*(a@reject))
            move+=.48*reject[:,None]*(v-p-move)
        else:
            raise ValueError('Недопустимый изгиб полигонов при подгонке')
        v=p+move
    apply(arr,mesh,inv,f,p,v,mask)
    bind_contours(arr,mesh,idx,inv,v,graph(v,f),names)
    print('Feline surface mm',len(v),np.percentile(np.linalg.norm(v-p,axis=1)[mask>.55],[50,95,100]))
    # Тень в углублениях определяется кривизной новой поверхности.
    sm=v.copy()
    for _ in range(6):
        sm=.46*sm+.54*(a@sm)
    curvature=dot(sm-v,normals(v,f))
    ao=1.-mask*.33*ramp(curvature,.04,1.9)
    return np.tile(ao[inv,None],(1,3)).astype('<f4')

