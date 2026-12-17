"""Стопы Sugar без обуви. Нужен numpy. Размеры профилей в миллиметрах."""
import numpy as np


def bare_feet(doc, binary, feline):
    # Перепаковываем только используемые атрибуты. Меш обуви и старые
    # вершины смокинга не остаются в общих буферах исходного GLB.
    def array(a):
        view = doc['bufferViews'][a['bufferView']]
        n = dict(SCALAR=1,VEC2=2,VEC3=3,VEC4=4,MAT4=16)[a['type']]
        dtype = np.dtype({5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']])
        offset = view.get('byteOffset',0)+a.get('byteOffset',0)
        stride = view.get('byteStride',n*dtype.itemsize)
        return np.ndarray((a['count'],n),dtype,binary,offset,(stride,dtype.itemsize)).copy()
    arrays = [array(a) for a in doc['accessors']]
    primitive = doc['meshes'][-1]['primitives'][0]
    attrs = primitive['attributes']
    skin = doc['skins'][0]
    bind = arrays[skin['inverseBindMatrices']].reshape(-1,4,4).transpose(0,2,1)
    names = [doc['nodes'][i]['name'].rsplit('_',1)[0] for i in skin['joints']]
    p = arrays[attrs['POSITION']]
    # Отрезаем по существующей петле ребер выше лодыжки.
    keep = p[:,1] > .138
    idx = np.cumsum(keep)-1
    old = arrays[primitive['indices']].reshape(-1,3)
    triangles = list(idx[old[keep[old].all(axis=1)]])
    keys = ('POSITION','NORMAL','TANGENT','TEXCOORD_0','JOINTS_0','WEIGHTS_0')
    out = {k:list(arrays[attrs[k]][keep]) for k in keys}
    start = len(out['POSITION'])
    for side,sign in [('L',1),('R',-1)]:
        ankle = names.index('bip_Foot_'+side)
        knee = names.index('bip_Knee_'+side)
        toe = names.index('bip_Toe_'+side)
        center = np.linalg.inv(bind[ankle])[:3,3].astype(float)
        # Перенос шарнира из наклонной колодки к основанию пальцев.
        pivot = center + [sign*.004,-.043,.104]
        toe_node = doc['nodes'][skin['joints'][toe]]
        toe_node['translation'] = (bind[ankle] @ np.r_[pivot,1.])[:3].tolist()
        bind[toe,:3,3] = -bind[toe,:3,:3] @ pivot

        def vertex(x,y,z,shin=0.):
            i = len(out['POSITION'])
            ball = np.clip((z-80)/39,0.,1.)
            ball = ball*ball*(3-2*ball)
            # Развёртка назначается ниже после расчёта нормалей.
            uv = [0.,0.]
            row = (center+np.array([sign*x,y,z])*.001,[0]*3,[0]*4,uv,
                   [ankle,knee,toe,0],[1.-shin-ball,shin,ball,0.])
            for k,value in zip(keys,row):
                out[k].append(value)
            return i

        def face(a,b,c):
            triangles.append((a,b,c) if sign>0 else (a,c,b))

        def link(r,s):
            for i in range(len(r)):
                face(r[i-1],r[i],s[i])
                face(r[i-1],s[i],s[i-1])

        def close(r,mid,reverse=False):
            if reverse:
                r = r[::-1]
            for i in range(len(r)):
                face(r[i-1],r[i],mid)

        edge = np.where(keep & (p[:,1]<.148) & (sign*p[:,0]>0))[0]
        ring = list({tuple(p[i].round(5)):i for i in edge}.values())
        ring.sort(key=lambda i: np.arctan2(p[i,2]+.048,sign*p[i,0]-.128)%(2*np.pi))
        if len(ring) != 15:
            raise ValueError('Изменена граница голени')
        prev = list(idx[ring])
        theta = np.arange(len(prev))*2*np.pi/len(prev)+.15
        # Центр по ширине, полуширина, верх и низ сечения (Y,Z),
        # подъём внутреннего свода и доля движения голени.
        sections = [
            (-2,26,  14,39,  14,-24,0,.63),
            (-1,26,   5,39,   0,-31,0,.34),
            ( 0,27,  -1,41, -16,-36,0,.13),
            ( 0,28,  -5,45, -32,-38,0,.035),
            ( 0,28, -10,50, -49,-33,0,0),
            ( 0,29, -13,54, -58,-22,0,0),
            ( 0,29, -16,58, -61, -8,0,0),
            ( 1,29, -19,62, -61,  8,2,0),
            ( 2,30, -21,66, -60, 25,8,0),
            ( 2,32, -23,72, -59, 43,13,0),
            ( 3,35, -25,78, -59, 61,10,0),
            ( 4,38, -27,86, -60, 77,5,0),
            ( 4,41, -29,94, -61, 93,0,0),
            ( 4,42, -31,102,-61,103,0,0),
            ( 4,41, -34,110,-60,111,0,0),
            ( 2,36, -39,117,-57,117,0,0),
            ( 0,29, -43,121,-53,121,0,0)]
        for offset,rx,yt,zt,yb,zb,arch,shin in sections:
            row = []
            for a in theta:
                u,v = np.cos(a),np.sin(a)
                t = (1+v)*.5
                q = min(1.,max(0.,(zt-55)/40))
                x = offset+rx*u*(1-.055*v)
                # Уплощаем опорную поверхность под пяткой и подушечкой.
                if v<0 and yb<-55:
                    t *= 1-.74*(-v)
                y = yb+(yt-yb)*t+arch*(.5-.5*u)*(1-t)
                z = zb+(zt-zb)*t-q*(3*u+4*u*u)
                row.append(vertex(x,y,z,shin))
            link(prev,row)
            prev = row
        close(prev,vertex(-2,-48,123))

        # Продольные ряды от подушечки до кончика. Большой палец с
        # внутренней стороны. Все пальцы следуют общему перекату плюсны.
        for x,r,end,base in [(-26,10.8,158,99),(-6,8.6,155,100),
                             (10.4,7.8,149,98),(25.3,7.1,140,96),(38,5.9,131,94)]:
            last = None
            for t,scale,h in [(0,.72,0),(.23,1,.6),(.48,.91,1.2),(.68,.97,.4),(.82,1,0),(.93,.8,.25),(.985,.4,.4)]:
                row = []
                for a in np.arange(10)*np.pi/5:
                    dx = np.cos(a)*r*scale
                    dy = np.sin(a)*r*scale*.9
                    row.append(vertex(x*(.87+.13*t)+dx,-59.8+r*.9+h+dy,base+(end-base)*t))
                if last is None:
                    close(row,vertex(x*.87,-59+r*.9,base-1),True)
                else:
                    link(last,row)
                last = row
            close(last,vertex(x,-59+r*.9,end))
    for k in keys:
        arrays[attrs[k]] = np.asarray(out[k],dtype=arrays[attrs[k]].dtype)
    faces = np.array(triangles,dtype='int32')
    ind = primitive['indices']
    # Нормали по площади треугольников, касательная проецируется в плоскость.
    p = arrays[attrs['POSITION']]
    n = arrays[attrs['NORMAL']]
    t = arrays[attrs['TANGENT']]
    a,b,c = p[faces].transpose(1,0,2)
    normals = np.cross(b-a,c-a)
    for col in faces.T:
        mask = col>=start
        np.add.at(n,col[mask],normals[mask])
    normal = n[start:]
    normal /= np.linalg.norm(normal,axis=1,keepdims=True)
    ref = np.eye(3)[np.argmin(abs(normal),axis=1)]
    tangent = np.cross(ref,normal)
    t[start:,:3] = tangent / np.linalg.norm(tangent,axis=1,keepdims=True)
    t[start:,3] = 1

    # На боковинах и подъёме плоская развёртка сильно вытягивает узор.
    # Проецируем вдоль доминирующей оси каждой грани и дублируем только
    # вершины на стыках. Нормали, положение и веса на стыках совпадают.
    mesh = {key:list(arrays[attrs[key]][:start]) for key in keys}
    atlas = {}
    for row in np.where((faces>=start).any(axis=1))[0]:
        face = faces[row]
        k = int(np.argmax(np.abs(normals[row])))
        u,v = ((2,1),(2,0),(0,1))[k]
        origin = p[face].mean(axis=0)
        tx,ty = round(origin[u]/.056),round(origin[v]/.018)
        for corner,i in enumerate(face):
            tag = (i,k,tx,ty)
            if tag not in atlas:
                atlas[tag] = len(mesh['POSITION'])
                for key in keys:
                    mesh[key].append(arrays[attrs[key]][i])
                mesh['TEXCOORD_0'][-1] = [.19+p[i,u]-tx*.056,.884+(p[i,v]-ty*.018)*.87]
                tangent = np.eye(3)[u]-n[i]*n[i,u]
                if np.linalg.norm(tangent)>.001:
                    mesh['TANGENT'][-1] = [*tangent/np.linalg.norm(tangent),1.]
            faces[row,corner] = atlas[tag]
    for k in keys:
        arrays[attrs[k]] = np.array(mesh[k],dtype=arrays[attrs[k]].dtype)
    arrays[ind] = faces.astype(arrays[ind].dtype).reshape(-1,1)

    from sugar_shape import sculpt_body
    sculpt_body(arrays,attrs,ind,names)
    from sugar_feline import fit
    color = fit(feline,arrays,primitive,doc['meshes'][1]['primitives'][0],names)
    attrs['COLOR_0'] = len(arrays)
    arrays.append(color)
    doc['accessors'].append(dict(type='VEC3',componentType=5126,count=len(color)))
    # В исходной Sugar поля с нулевым влиянием хранят произвольные
    # номера костей. Убираем их, не меняя ни одного действующего веса.
    for model in doc['meshes']:
        for part in model['primitives']:
            a=part['attributes']
            arrays[a['JOINTS_0']][arrays[a['WEIGHTS_0']]==0]=0
    # Две взаимно обратные матрицы осей исходного GLB уже учтены в позе.
    # В glTF только кости задают трансформации привязанных поверхностей.
    roots=doc['scenes'][doc['scene']]['nodes']
    for i,node in enumerate(doc['nodes']):
        if 'skin' not in node:
            continue
        for parent in doc['nodes']:
            if i in parent.get('children',[]):
                parent['children'].remove(i)
        if i not in roots:
            roots.append(i)
    source = doc['bufferViews']
    doc['bufferViews'] = []
    packed = bytearray()
    def append(blob):
        view = dict(buffer=0,byteOffset=len(packed),byteLength=len(blob))
        doc['bufferViews'].append(view)
        packed.extend(blob)
        packed.extend(bytes((-len(packed))%4))
        return len(doc['bufferViews'])-1
    for acc,values in zip(doc['accessors'],arrays):
        if not np.isfinite(values).all():
            raise ValueError('Ошибка в геометрии')
        acc.update(bufferView=append(values.tobytes()),byteOffset=0,count=len(values))
        if 'min' in acc:
            acc.update(min=values.min(axis=0).tolist(),max=values.max(axis=0).tolist())
    for image in doc['images']:
        v = source[image['bufferView']]
        offset = v.get('byteOffset',0)
        image['bufferView'] = append(binary[offset:offset+v['byteLength']])
    return packed
