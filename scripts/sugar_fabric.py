"""Материал костюма Sugar. Все величины привязаны к исходной позе."""
from io import BytesIO

import numpy as np
from PIL import Image


def weave_tile():
    """Периодическое поле нормалей. Четыре грани в ячейке и тонкая вязка."""
    y,x = (np.indices((512,512),dtype=float)+.5)/512
    a = 6*(x+y)
    b = 6*(y-x)
    # Сглаживаем края граней. Мелкие нити проходят над рельефом по диагонали.
    sa,sb = np.sin(np.pi*a),np.sin(np.pi*b)
    left,right = sa**2,sb**2
    gate = .5+.5*np.tanh(7*(right-left))
    du = np.sin(2*np.pi*a)*gate
    dv = np.sin(2*np.pi*b)*(1-gate)
    crossing = np.sin(2*np.pi*42*x)*np.sin(2*np.pi*42*y)
    nx = .105*(du-dv)+.122*np.sin(2*np.pi*84*x)+.059*crossing
    ny = .105*(du+dv)+.105*np.cos(2*np.pi*84*y)-.059*crossing
    n = np.stack((-nx,ny,np.ones_like(nx)),axis=-1)
    n /= np.linalg.norm(n,axis=2,keepdims=True)
    pixels = np.rint(127.5*(1+n)).astype(np.uint8)
    buf = BytesIO()
    Image.fromarray(pixels).save(buf,'PNG',optimize=True)
    return buf.getvalue()


def add_weave(doc,body,suit):
    tile = weave_tile()
    view = len(doc['bufferViews'])
    doc['bufferViews'].append(dict(buffer=0,byteOffset=len(body),byteLength=len(tile)))
    body.extend(tile)
    body.extend(bytes((-len(body))%4))
    doc['images'].append(dict(bufferView=view,mimeType='image/png',name='Nova Weave'))
    doc['textures'].append(dict(source=len(doc['images'])-1,sampler=0))
    suit['normalTexture'] = dict(index=len(doc['textures'])-1,scale=.84,
        extensions={'KHR_texture_transform':{'scale':[45.,45.]}})
    if 'KHR_texture_transform' not in doc['extensionsUsed']:
        doc['extensionsUsed'].append('KHR_texture_transform')

