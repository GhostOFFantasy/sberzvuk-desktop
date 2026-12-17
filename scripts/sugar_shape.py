"""Анатомический рельеф Sugar в исходной позе, до анимации скелета."""
import numpy as np


def refine(arrays, attrs, ind, detail=0):
    """Делим длинные рёбра в области рельефа. Развёртка и веса следуют сетке."""
    pos = arrays[attrs['POSITION']]
    faces = arrays[ind].reshape(-1,3)
    # Решение о делении принимается по положению, включая обе копии швов UV.
    edges = np.sort(np.stack([faces, np.roll(faces,-1,axis=1)],axis=-1),axis=-1)
    pairs, index = np.unique(edges.reshape(-1,2),axis=0,return_inverse=True)
    pa,pb = pos[pairs[:,0]],pos[pairs[:,1]]
    x,y,z = ((pa+pb)*.5).T
    width = np.abs(x)
    limit = np.where((y>.87)&(width<.13), .010, .016)
    length = np.linalg.norm(pa-pb,axis=1)
    split = (y>.235)&(y<1.239)&(width<.303)&(length>limit)
    if detail:
        # Добавляем плотность лишь там, где натяжение ткани меняется на
        # нескольких миллиметрах. Копии вершин на стыках делим одинаково.
        fine = ((width-.053)**2+(y-1.097)**2 < (.028 if detail==1 else .018)**2)&(z>.072)
        fold = ((abs(y-.742)<.046)&(width<.146)|(abs(y-.799)<.072)&(width<.052))&(z<-.041)
        # Центральная линия огибает нижний край таза. Шаг сетки
        # уменьшается к ней, включая обе стороны разреза UV.
        line = (width<(.032,.016,.009)[detail-1])&(y>.742)&(y<.837)&(z>-.062)
        size = np.where(fine,.0043/detail,np.where(line,.0062/detail,.007))
        split = (fine|line|((detail==1)&fold))&(length>size)
        # Второй проход даёт плавный контур в профиль и на сгибах.
        # Нити и строчка остаются в материале, без измельчения всей модели.
        if detail<=2:
            core = (width<.186)&(y>.396)&(y<1.222)
            arm = (width>=.142)&(width<.288)&(y>.982)&(y<1.221)
            bends = ((abs(y-.465)<.051)|(abs(y-.827)<.065)|
                     ((y>.908)&(y<1.051)&(width<.103))|
                     ((width>.108)&(abs(y-1.157)<.061)))
            split |= (core|arm)&(length>np.where(bends,.0068,.0092))
    if not split.any():
        return
    lookup = np.where(split, len(pos)-1+np.cumsum(split), -1)
    mid = lookup[index].reshape(-1,3)
    i,j = pairs[split].T
    # Вдоль закруглённого участка смещаем середину ребра по касательным.
    # На швах используем общую нормаль только для вычисления координат.
    normal = arrays[attrs['NORMAL']]
    _,group = np.unique(pos.round(5),axis=0,return_inverse=True)
    group = group.ravel()
    shared = np.zeros_like(pos)
    np.add.at(shared,group,normal)
    shared = unit(shared[group])
    delta = pos[j]-pos[i]
    def normal_component(n):
        return n*np.sum(n*delta,axis=1,keepdims=True)
    offset = .099*(normal_component(shared[j])-normal_component(shared[i]))
    # Влияния двух концов объединяем по индексу кости.
    w,b = arrays[attrs['WEIGHTS_0']],arrays[attrs['JOINTS_0']]
    blended = np.zeros((len(i),int(b.max())+1),np.float32)
    for k in (i,j):
        np.add.at(blended,(np.arange(len(i))[:,None],b[k]),w[k]*.5)
    joints = np.argsort(-blended,axis=1,kind='stable')[:,:4]
    weights = np.take_along_axis(blended,joints,axis=1)
    weights /= weights.sum(axis=1,keepdims=True)
    for name,key in attrs.items():
        values = arrays[key]
        if name=='WEIGHTS_0':
            extra = weights
        elif name=='JOINTS_0':
            extra = joints
        else:
            extra = (values[i]+values[j])*.5
            if name=='POSITION':
                extra += offset
            elif name=='TANGENT':
                extra[:,3] = values[i,3]
        arrays[key] = np.concatenate((values,extra.astype(values.dtype)))
    result = []
    for (a,b,c),(u,v,w) in zip(faces,mid):
        count = int(u>=0)+int(v>=0)+int(w>=0)
        if count==0:
            result.append((a,b,c))
        elif count==3:
            result.extend(((a,u,w),(u,b,v),(w,v,c),(u,v,w)))
        else:
            # При одном разрезе первым идёт разрезанное ребро, при двух
            # последним идёт целое. Ориентация треугольников сохраняется.
            while (count==1 and u<0) or (count==2 and w>=0):
                a,b,c = b,c,a
                u,v,w = v,w,u
            if count==1:
                result.extend(((a,u,c),(u,b,c)))
            else:
                result.extend(((a,u,c),(u,v,c),(u,b,v)))
    arrays[ind] = np.asarray(result,dtype=arrays[ind].dtype).reshape(-1,1)


def unit(x):
    return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-10)


def shape(points):
    # Внутренние размеры в миллиметрах, X симметричен относительно корпуса.
    x,y,z = (points*1000.).T
    u = np.abs(x)
    def smooth(a,b,t):
        f = np.clip((t-a)/(b-a),0.,1.)
        return f*f*(3-2*f)
    def bell(d,r):
        return np.exp(-np.square(d/r))
    side = np.tanh(x/27)
    torso = smooth(156,109,u)
    front = smooth(0,49,z)*torso
    back = smooth(-18,-69,z)*torso

    # Сохраняем исходную проекцию грудной клетки. Мягкая дуга под ключицей.
    bust = front*bell(y-1094,56)*smooth(125,69,u)
    dx = 1.0*bust*side
    dy = 2.8*bust
    dz = (4.0+2.6*bell(u-47,32))*bust
    dz += front*(1.9*bell(y-1193-.12*u,9)-1.0*bell(y-1207-.09*u,10))
    # Две неглубокие линии вдоль живота, переход к косым мышцам таза.
    abdomen = smooth(840,925,y)*smooth(1066,1026,y)
    band = 22+.063*(y-956)
    rectus = 4.45*bell(u-band,22) - 1.18*bell(u,8)
    rectus *= 1-.19*bell(y-974,10)-.17*bell(y-1016,11)
    oblique = 3.92*bell(u-61-.11*(y-948),19)-1.1*bell(u-44,13)
    dz += front*abdomen*(rectus+oblique-3.1)
    dz -= front*(1.8*bell(y-880-.77*u,9)*smooth(14,55,u)+1.2*bell(y-938,6)*bell(u,6))
    dx -= 1.65*side*torso*bell(y-968,55)*smooth(51,84,u)
    # Длинная боковая линия корпуса и плавное натяжение над животом.
    dz += front*(2.8*bell(u-27,45)*bell(y-913,92)-1.9*bell(u,8)*bell(y-942,7))
    dz += front*2.35*bell(u-64,45)*bell(y-1094,52)
    # При скользящем свете рёберная дуга плавно продолжается на боку.
    rib = y-1023+.57*(u-42)
    dz += front*(1.98*bell(rib,20)-1.05*bell(rib+21,15))*bell(u-50,37)
    dx += side*torso*smooth(38,80,u)*(
        1.65*bell(y-1020+.26*z,28)-1.2*bell(y-976+.20*z,19))
    dz += front*(1.85*bell(y-881-.38*u,38)*bell(u,52)
                 -1.6*bell(u-58-.34*(y-924),15)*bell(y-908,43))
    # Лопатки, линия разгибателей спины и боковая линия корпуса.
    dz -= back*(3.3*bell(u-24,16)-2.4*bell(u,9))*bell(y-990,129)
    dz -= back*3.5*bell(u-63,27)*bell(y-1140,48)
    dx += side*torso*3.3*bell(y-1070,67)*smooth(55,90,u)*smooth(4,-58,z)

    blade = bell(y-1123-.42*(u-54),32)*bell(u-65,39)
    dz -= back*(2.7*blade-1.55*bell(y-1084-.53*(u-50),13)*bell(u-61,29))
    dz -= back*bell(y-934,69)*(2.2*bell(u-27,19)-1.4*bell(u-54,18))
    # Ягодичные мышцы переходят в заднюю поверхность бедра без ступеньки.
    hip = smooth(216,177,u)*smooth(640,760,y)*smooth(958,835,y)
    dx -= 2.3*hip*side*smooth(72,159,u)
    rear = hip*smooth(-17,-104,z)
    dy += rear*7.9
    dz -= rear*(5.1*bell(y-812,45)-2.4*bell(y-744,28))*bell(u-78,73)
    # Передняя и наружная головки квадрицепса, мягкая дуга над коленом.
    leg = smooth(476,528,y)*smooth(789,713,y)*smooth(222,177,u)
    axis = 109-.074*(y-485)
    lat = u-axis
    quad = leg*smooth(-2,48,z)
    dz += quad*(5.3*bell(lat-5,24)*bell(y-625,93)+4.1*bell(lat+32,16)*bell(y-546,42)
                +2.6*bell(lat-43,16)*bell(y-616,81)-1.55*bell(lat-29,11))
    dx += side*leg*(3.6*bell(lat-58,23)*bell(y-610,78)+3.2*bell(lat+53,26)*bell(y-680,89))
    dz -= 3.7*leg*smooth(-19,-76,z)*bell(lat-16,35)*bell(y-626,83)
    # Медиальная сторона колена ниже наружной. Рельеф по переднему краю
    # голени продолжается до коленной чашечки без острого перелома.
    kneecap = bell(y-470,27)*bell(lat+3,22)
    shin = smooth(268,331,y)*smooth(489,423,y)*bell(lat+2,14)
    dz += smooth(-15,23,z)*(2.75*kneecap+1.6*shin
            -1.28*bell(y-447-.13*lat,9)*bell(lat,27)
            +2.1*bell(lat+24,14)*bell(y-512,24))
    dx += side*bell(y-464-.22*lat,25)*np.tanh(lat/22)*bell(lat,56)*1.5
    # Две головки икроножной мышцы и переход к ахиллову сухожилию.
    calf = smooth(205,289,y)*smooth(457,385,y)
    dz -= 4.6*calf*smooth(-46,-89,z)*bell(y-354,69)*bell(u-110,29)
    dx += side*calf*(2.2*bell(y-348,56)*bell(u-162,22)-2.4*bell(y-368,51)*bell(u-86,24))
    # Локальная ось плеча направлена от сустава к локтю в исходной позе.
    d = .751*(u-115)-.66*(y-1196)
    h = .66*(u-115)+.751*(y-1196)
    r = z+51+.03*d
    arm = smooth(89,134,u)*smooth(75,48,abs(h))*smooth(81,50,abs(r))*smooth(231,198,d)
    cap = 5.6*bell(d-30,44)
    bend = bell(d-132,50)
    lateral = arm*(cap+2.9*bend)*np.tanh(h/33)
    dx += side*(.66*lateral+2.5*arm*bell(d-10,32))
    dy += .751*lateral
    dz += arm*(cap+4.4*bend)*np.tanh(r/31)
    # Плавная граница между дельтой и бицепсом, с наклоном к локтю.
    ridge = (2.1*bell(d-63+.30*h,27)-1.36*bell(d-94+.26*h,12))*arm
    dx += side*.66*ridge*np.tanh(h/31)
    dy += .751*ridge*np.tanh(h/31)
    dz += ridge*np.tanh(r/32)
    # При поднятой руке плечо сохраняет объём у сустава, предплечье
    # сужается к кисти. Подтягиваем линию трицепса по нижнему контуру.
    taperArm = arm*(1.9*bell(d-128,48)+.72*bell(d-193,39))
    dx -= side*.66*taperArm*np.tanh(h/23)
    dy -= .751*taperArm*np.tanh(h/23)
    dz -= taperArm*np.tanh(r/25)
    # Профиль под натянутой тканью в касательной плоскости. Наклон
    # направлен наружу относительно средней линии. Центр слегка овальный,
    # большая ось следует направлению натяжения, к краю рельеф сходит на нет.
    du = (abs(x+dx)-54.5)*1.025
    dv = y+dy-1101.3-.12*du
    base = (du/16.8)**2+(dv/13.6)**2
    cap = (du/5.45)**2+(dv/4.55)**2
    envelope = 1.65*np.exp(-base)+.85*np.exp(-.32*cap)
    crown = 2.45/(1.+cap**1.74)
    tension = front*(.86*envelope+.54*crown)
    dx += .23*side*tension
    dy += .045*tension
    dz += .972*tension

    # Посадка комбинезона. Выбираем свободный объём на переходе от
    # таза к ноге и по бокам бёдер. Не расширяем внешнюю дугу таза.
    hem = y+dy-746-.0024*(u-53)**2
    seat = smooth(-43,-86,z)*smooth(157,111,u)
    dz += seat*(5.35*bell(hem,18)*bell(u-65,61)
                +9.2*bell(u,16)*bell(y-800,48)
                +2.6*bell(u-110,24)*bell(y-765,41))
    # Натяжение вдоль квадрицепса и сгиба колена.
    taper = smooth(211,171,u)*smooth(420,511,y)*smooth(824,727,y)
    dx -= side*taper*np.tanh(lat/36)*(2.2+1.65*bell(y-716,50))
    dz -= taper*smooth(0,51,z)*(1.55+2.35*bell(lat-26,15)*bell(y-668,93))
    dz += taper*smooth(-9,-70,z)*(1.4+1.65*bell(lat+12,14)*bell(y-681,65))
    fold = bell(y-461+.21*(u-111),22)*bell(u-111,51)
    dz += 2.9*fold*smooth(-12,-47,z)
    # Ткань облегает внешнюю поверхность бедра и уходит внутрь на сгибе.
    # Меняем посадку около таза, сохраняя объём в самой широкой части.
    outer = smooth(201,170,u)*smooth(105,157,u)
    dx -= side*outer*(3.3*bell(y-735,40)+2.5*bell(y-873,39))
    dz += seat*(1.9*bell(hem,15)*bell(u-73,62)
                +2.6*bell(u,15)*bell(y-808,46))
    dz -= seat*3.1*bell(u-72,46)*bell(y-787,40)
    # От крестца к боковой части бедра уводим блик по пологой дуге.
    arch = y-863+.32*(u-95)
    dz -= hip*smooth(-32,-106,z)*bell(u-86,49)*(
        2.85*bell(arch,46)-1.05*bell(arch-57,26))
    dx += side*outer*(1.85*bell(y-829,42)-1.15*bell(y-779,23))
    dx += side*leg*1.35*np.tanh(lat/33)*bell(y-649,103)
    dz -= quad*1.95*bell(lat-31,13)*bell(y-677,68)
    join = smooth(765,796,y)*smooth(852,802,y)*smooth(-5,35,z)
    dz -= 3.4*join*bell(u-44-.82*(y-793),12)
    # Профиль на согнутой ноге. Сохраняем ширину на верхней трети,
    # выводим переднюю поверхность в длинную дугу до коленной чашечки.
    rising = smooth(211,174,u)*smooth(422,538,y)*smooth(830,740,y)
    crown = rising*bell(y-703,93)
    dx += 2.45*crown*side*np.tanh(lat/41)
    dz += 3.65*crown*np.tanh((z+4)/44)
    dz += 1.8*quad*bell(lat-27,23)*bell(y-633,112)
    dz -= 1.3*quad*bell(lat-7,35)*bell(y-538,29)
    dx -= 1.55*side*calf*np.tanh((u-119)/30)
    dz += 1.91*calf*smooth(-24,-88,z)
    dz -= hip*smooth(-38,-112,z)*bell(u-73,74)*(
        2.65*bell(y-779,46)+1.55*bell(hem,19))
    dz += back*1.35*bell(u-28,22)*bell(y-947,64)
    # Складка натяжения по центру. Внизу нормаль постепенно
    # переходит из продольного направления в вертикальное.
    arc = smooth(-17,41,z)*1.48
    settle = smooth(742,760,y)*smooth(-85,-28,z)
    fade = smooth(817,781,y)
    span = 3.8+1.6*fade
    # Вверху углубление сужается, снизу плавно огибает изгиб.
    # Не даём тёмной линии обрываться у стыка с рисунком.
    groove = settle*fade*(2.8*bell(u,span)+1.85*bell(u,2.18*span))
    drape = smooth(-10,26,z)*bell(y-783,24)
    curve = drape*bell(u-14-.16*(y-781),15)
    dy += groove*np.cos(arc)+drape*bell(u,24)*1.9
    dz -= groove*np.sin(arc)-.85*curve
    return np.column_stack((x+dx,y+dy,z+dz))*.001


def fit_hips(arrays,attrs,names):
    """Непрерывная привязка нижней части костюма к тазу и бёдрам."""
    x,y,z = (1000*arrays[attrs['POSITION']]).T
    def smooth(a,b,t):
        f = np.clip((t-a)/(b-a),0.,1.)
        return f*f*(3-2*f)
    u = abs(x)
    influence = smooth(96,39,u)*smooth(670,735,y)*smooth(882,824,y)*smooth(-101,-47,z)
    mask = influence>0
    idx = arrays[attrs['JOINTS_0']]
    weights = arrays[attrs['WEIGHTS_0']]
    joints = [names.index('bip_'+name) for name in ('Pelvis','Hip_L','Hip_R')]
    old = np.stack([(weights[mask]*(idx[mask]==k)).sum(1) for k in joints],axis=1)
    if not np.allclose(old.sum(1),1.,atol=1.e-5):
        raise ValueError('Неожиданные суставы в области посадки комбинезона')
    # Чем ближе к средней линии, тем равномернее распределяется нагрузка.
    # Внутренний край штанины ниже сгиба движется уже со своей ногой.
    left = .5+.5*np.tanh(x/(20*(1-.63*smooth(757,688,y))))
    legs = .40+.60*smooth(768,660,y)-.40*smooth(755,885,y)+.19*smooth(14,69,u)
    legs = np.clip(legs,0,1)
    target = np.column_stack((1-legs,legs*left,legs*(1-left)))[mask]
    mix = old+(target-old)*influence[mask,None]
    order = np.argsort(-mix,axis=1,kind='stable')
    idx[mask,:3] = np.asarray(joints)[order]
    weights[mask,:3] = np.take_along_axis(mix,order,axis=1)
    idx[mask,3] = weights[mask,3] = 0


def sculpt_body(arrays,attrs,ind,names):
    for detail in range(4):
        refine(arrays,attrs,ind,detail)
    p = arrays[attrs['POSITION']]
    normal = arrays[attrs['NORMAL']]
    tangent = arrays[attrs['TANGENT']]
    active = (p[:,1]>.19)&(p[:,1]<1.276)&(abs(p[:,0])<.312)
    v = p[active].astype(float)
    # Касательные преобразуются матрицей деформации, нормали — её
    # обратной транспонированной матрицей. Выполняется при сборке GLB.
    eps = 2e-5
    jac = np.stack([(shape(v+h)-shape(v-h))/(2*eps) for h in np.eye(3)*eps],axis=2)
    if np.min(np.linalg.det(jac))<=0:
        raise ValueError('Переворот поверхности при изменении рельефа')
    n = unit(np.linalg.solve(jac.transpose(0,2,1),normal[active,:,None])[:,:,0])
    t = (jac@tangent[active,:3,None])[:,:,0]
    normal[active] = n
    tangent[active,:3] = unit(t-n*np.sum(t*n,axis=1,keepdims=True))
    p[active] = shape(v)
    fit_hips(arrays,attrs,names)
    # Геометрия на этом этапе — промежуточный шаблон подгонки к донору.
