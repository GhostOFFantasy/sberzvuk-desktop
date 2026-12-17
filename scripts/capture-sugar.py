"""Кривые для скелета Sugar. Запуск с каталогом двух файлов CMU 60_01.c3d и 60_02.c3d.
Зависимости для подготовки: ezc3d, numpy, scipy. В самой игре Python не нужен.
The data used in this project was obtained from mocap.cs.cmu.edu.
The database was created with funding from NSF EIA-0196217.
"""
import json
import sys
from pathlib import Path
import ezc3d
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.interpolate import PchipInterpolator

# Вершины переноса стопы из двух дублей. Одно движение каждой ногой
# за четыре игровые доли. Зазор слева и справа нужен для склейки восьмёрок.
PHRASES = {
    1: [[382,416,445,470,515], [682,701,719,774,789],
        [865,885,910,956,971], [1434,1473,1504,1540,1581],
        [1794,1832,1859,1892,1927], [1859,1892,1927,1950,1970]],
    2: [[345,382,414,442,475], [414,442,475,497,514],
        [514,547,574,611,651], [1021,1058,1088,1107,1128],
        [1128,1172,1191,1211,1258], [1782,1810,1836,1872,1917]],
}

def smooth(x, std=2.1):
    return gaussian_filter1d(x, std, axis=0)

def yaw(v):
    return np.unwrap(np.arctan2(-v[:,2], v[:,0]))

def roll(v):
    return np.arctan2(v[:,1], np.hypot(v[:,0], v[:,2]))

def extract(path):
    c = ezc3d.c3d(str(path))
    assert c['header']['points']['frame_rate'] == 60
    p = {}
    for i,name in enumerate(c['parameters']['POINT']['LABELS']['value']):
        if not name.startswith('dancerfemale:'):
            continue
        v = c['data']['points'][:,i].T
        valid = (v[:,3]>=0) & np.isfinite(v[:,:3]).all(axis=1) & (np.linalg.norm(v[:,:3],axis=1)>0)
        ids = np.flatnonzero(valid)
        raw = np.stack([np.interp(np.arange(len(v)),ids,v[ids,k]) for k in [0,2,1]],axis=1)
        p[name.split(':')[1]] = smooth(raw*np.array([.001,.001,-.001]))
    def pair(a,b):
        return (p[a]+p[b])*.5
    pelvis = pair('LFWT','LBWT')-pair('RFWT','RBWT')
    front = pair('LFWT','RFWT')
    back = pair('LBWT','RBWT')
    center = .5*(front+back)
    shoulders = p['LSHO']-p['RSHO']
    face = pair('LFHD','LBHD')-pair('RFHD','RBHD')
    # Убираем траекторию пары по залу и медленные повороты относительно партнёра.
    heading = smooth(yaw(pelvis),12)
    def offset(v):
        angle=yaw(v)-heading
        return np.arctan2(np.sin(angle),np.cos(angle))
    def project(v):
        x,z = v[:,0],v[:,2]
        return x*np.cos(heading)-z*np.sin(heading), x*np.sin(heading)+z*np.cos(heading)
    dx,dz = project(center-pair('LANK','RANK'))
    lean = pair('LSHO','RSHO')-center
    lx,lz = project(lean)
    def ac(x):
        return x-smooth(x,18)
    def centered(x):
        return x-np.median(x)
    channels = [ac(dx), ac(center[:,1]), ac(dz),
                -centered(roll(front-back)), offset(pelvis), centered(roll(pelvis)),
                centered(np.arctan2(lz,lean[:,1])), offset(shoulders), centered(roll(shoulders)),
                -centered(roll(pair('LFHD','RFHD')-pair('LBHD','RBHD'))), offset(face), centered(roll(face)),
                ac(lean[:,1]), -centered(np.arctan2(lx,lean[:,1]))]
    curves = smooth(np.stack(channels,axis=-1),1.75)
    limit = np.array([.095,.039,.074,.235,.40,.255,.24,.40,.24,.22,.50,.24,.026,.26])
    return limit*np.tanh(curves/limit)

def main():
    result = []
    for take,segments in PHRASES.items():
        curves = extract(Path(sys.argv[1])/f'60_0{take}.c3d')
        for marks in segments:
            # Максимум подъёма ступни за 0.66 доли до опоры. Реальные интервалы
            # между шагами сохраняют форму при нерегулярной сетке темпа.
            knots = np.arange(0,9,2)-.66
            remap = PchipInterpolator(np.r_[knots[0]-2,knots,knots[-1]+2],
                                      [2*marks[0]-marks[1],*marks,2*marks[-1]-marks[-2]])
            frames = remap(np.arange(-16,145)/16)
            assert frames.min() >= 0 and frames.max() < len(curves)
            data = np.stack([np.interp(frames,np.arange(len(row)),row) for row in curves.T],axis=1)
            result.append(np.rint(data*10000).astype(int).ravel().tolist())
    target = Path(__file__).resolve().parents[1]/'src/renderer/resonance/capture.js'
    target.write_text('// Sugar · CMU 60 · см. motion-credit.txt и scripts/capture-sugar.py\n'
                      'export const takes=[\n'+',\n'.join(json.dumps(row,separators=(',',':')) for row in result)+'\n];\n', encoding='utf8')

if __name__=='__main__':
    main()
