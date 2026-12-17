"""Проверка сборки. Аргументы — исходная Sugar, база кошки, готовый GLB."""
from pathlib import Path
import struct
import json
import sys

import numpy as np
from sugar_feline import read_base, target


class Asset:
    def __init__(self,path):
        self.raw=Path(path).read_bytes()
        n=struct.unpack_from('<I',self.raw,12)[0]
        self.doc=json.loads(self.raw[20:20+n])
        self.start=28+n
        self.mesh=next(p for m in self.doc['meshes'] for p in m['primitives']
                       if self.doc['materials'][p['material']]['name']=='Sugar_Body_Glow_PBR')

    def view(self,k):
        v=self.doc['bufferViews'][k]
        start=self.start+v.get('byteOffset',0)
        return self.raw[start:start+v['byteLength']]

    def print_map(self):
        m=self.doc['materials'][self.mesh['material']]
        texture=m['pbrMetallicRoughness']['baseColorTexture']['index']
        image=self.doc['textures'][texture]['source']
        assert m.get('alphaMode','OPAQUE')=='OPAQUE'
        return self.view(self.doc['images'][image]['bufferView'])

    def attr(self,name):
        k=self.mesh['indices'] if name=='indices' else self.mesh['attributes'][name]
        a=self.doc['accessors'][k]
        dtype={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
        return np.frombuffer(self.view(a['bufferView']),dtype=dtype,
                             offset=a.get('byteOffset',0)).reshape(a['count'],-1)


def check(original,cat,out):
    built=Asset(out)
    assert built.print_map()==Asset(original).print_map(), 'Изменён исходный рисунок'
    assert len(built.doc['skins'][0]['joints'])==93
    p=built.attr('POSITION').astype(float)*1000
    n=built.attr('NORMAL')
    t=built.attr('TANGENT')[:,:3]
    assert np.isfinite(p).all()
    assert np.max(abs(np.sum(n*t,axis=1)))<1e-4
    for v in (t,n):
        assert np.allclose(np.linalg.norm(v,axis=1),1.,atol=.0001)
    weights=built.attr('WEIGHTS_0')
    assert weights.min()>=0 and np.allclose(weights.sum(axis=1),1.,atol=.00001)
    assert built.attr('JOINTS_0').max()<93
    faces=built.attr('indices').reshape(-1,3)
    a,b,c=p[faces].transpose(1,0,2)
    assert np.min(np.linalg.norm(np.cross(a-b,a-c),axis=1))>.0001
    print('Рисунок совпадает, привязка и нормали проверены.',len(p),'вершин,',len(faces),'треугольников')
    project=target(*read_base(Path(cat)))
    x,y,z=p.T
    # Остаточная проекция на касательные плоскости вне зон перехода.
    # Контроль соответствия, не метрика максимальной ошибки всего тела.
    for title,region in [
            ('Торс',(y>934)&(y<1158)&(abs(x)<102)),
            ('Бёдра',(y>560)&(y<746)&(abs(x)>53)&(abs(x)<185))]:
        dist=np.linalg.norm(project(p[region],n[region]),axis=1)
        median,p95=np.percentile(dist,[50,95])
        print(title,'остаточное смещение в мм, медиана и 95-й процентиль',round(median,3),round(p95,3))
        assert median<2 and p95<6


if __name__=='__main__':
    check(*sys.argv[1:])
