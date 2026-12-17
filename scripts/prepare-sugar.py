"""Сборка Sugar для сцены из двух пользовательских GLB. Нужны NumPy, SciPy, Pillow.
python prepare-sugar.py sugar_fortnite.glb output.glb [--feline anthro_female_feline_base.glb]
Без --feline ищем кошку рядом с исходной Sugar.
"""
from pathlib import Path
from PIL import Image
from io import BytesIO
import json, struct, sys

src, dest = map(Path, sys.argv[1:3])
feline = (Path(sys.argv[sys.argv.index('--feline')+1]) if '--feline' in sys.argv
          else src.with_name('anthro_female_feline_base.glb'))
if src.resolve() == dest.resolve() or feline.resolve()==dest.resolve():
    raise ValueError("Укажи отдельный файл для результата")
with src.open('rb') as stream:
    tag, version, size, n, chunk = struct.unpack('<4sIII4s', stream.read(20))
    assert tag == b'glTF' and version == 2 and chunk == b'JSON'
    doc = json.loads(stream.read(n))
    binary_len, chunk = struct.unpack('<I4s',stream.read(8))
    assert chunk == b'BIN\0'
    raw = stream.read(binary_len)
assert len(doc['skins'][0]['joints']) == 93 and len(doc['meshes']) == 7
# Голова, хвост и комбинезон без бабочки и фрака. В исходном файле два тела и две головы на одном скелете.
keep = [2 if '--plain' in sys.argv else 1, 5, 3]
doc['materials'][doc['meshes'][5]['primitives'][0]['material']]['name'] = 'Sugar_Tail'
for node in doc['nodes']:
    if 'mesh' not in node:
        continue
    if node['mesh'] in keep:
        node['mesh'] = keep.index(node['mesh'])
    else:
        del node['mesh'],node['skin']
doc['meshes'] = [doc['meshes'][i] for i in keep]
def take(which,fields):
    used = sorted(set(x[k] for x,k in fields))
    doc[which] = [doc[which][i] for i in used]
    for x,k in fields:
        x[k] = used.index(x[k])
primitives = [p for m in doc['meshes'] for p in m['primitives']]
attrs = []
for p in primitives:
    a = p['attributes']
    for key in list(a):
        if key.startswith('TEXCOORD') and key != 'TEXCOORD_0':
            # Разрешаем объединение только для идентичных развёрток.
            def uv(k):
                ac=doc['accessors'][a[k]]
                view=doc['bufferViews'][ac['bufferView']]
                start=view.get('byteOffset',0)+ac.get('byteOffset',0)
                return raw[start:start+ac['count']*8]
            if uv(key) == uv('TEXCOORD_0'):
                del a[key]
    attrs.extend((a,k) for k in a)
    attrs.append((p,'indices'))
take('accessors',attrs+[(s,'inverseBindMatrices') for s in doc['skins']])
take('materials',[(p,'material') for p in primitives])
# Сохраняем рисунок на исходной развёртке. Новая фактура добавляется
# после упаковки основной геометрии и использует свой шаг повторения.
suit=doc['materials'][doc['meshes'][2]['primitives'][0]['material']]
assert suit['name']=='Sugar_Body_Glow_PBR'
for key in ('normalTexture','emissiveTexture','emissiveFactor'):
    suit.pop(key,None)
pbr=suit['pbrMetallicRoughness']
pbr.pop('metallicRoughnessTexture',None)
pbr.update(metallicFactor=0.,roughnessFactor=.48)
suit.pop('extensions',None)
tex=[]
for i,m in enumerate(doc['materials']):
    sample=next(p['attributes'] for p in primitives if p['material']==i)
    for scope in [m,m['pbrMetallicRoughness']]:
        for k,v in scope.items():
            if k.endswith('Texture'):
                if 'TEXCOORD_'+str(v.get('texCoord',0)) not in sample:
                    v['texCoord']=0
                tex.append((v,'index'))
take('textures',tex)
take('images',[(t,'source') for t in doc['textures']])
take('bufferViews',[(a,'bufferView') for a in doc['accessors']+doc['images']])
print_view=doc['images'][doc['textures'][pbr['baseColorTexture']['index']]['source']]['bufferView']
images={im['bufferView']:im for im in doc['images']}
body=bytearray()
for i,view in enumerate(doc['bufferViews']):
    offset=view.get('byteOffset',0)
    data=raw[offset:offset+view['byteLength']]
    # Сохраняем исходную текстуру комбинезона без повторного сжатия.
    if i in images and i!=print_view:
        im=Image.open(BytesIO(data))
        # Размер атласов для сцены. Встроенный WebView декодирует JPEG аппаратно при наличии поддержки.
        limit=1536 if 'name' not in images[i] else 1024
        if images[i]['mimeType']=='image/png':limit=768
        im.thumbnail((limit,limit),Image.Resampling.LANCZOS)
        buf=BytesIO()
        im.convert('RGB').save(buf,'JPEG',quality=91,optimize=True,subsampling=0)
        data=buf.getvalue()
        images[i]['mimeType']='image/jpeg'
    view.update(byteOffset=len(body),byteLength=len(data))
    body.extend(data)
    body.extend(bytes((-len(body))%4))
from sugar_feet import bare_feet
body = bare_feet(doc, body, feline)
doc['asset']['extras']={'surface':'Anthro Female Feline Base · SLaD · Sketchfab Standard',
                         'rigAndArtwork':'Sugar Fortnite · photon (that one larry) · CC BY 4.0',
                         'changes':'Retopology, proportions, skinning, textile, tail and feet for Zvuk Nova'}
suit['doubleSided']=False
from sugar_fabric import add_weave
add_weave(doc,body,suit)
doc['buffers']=[{'byteLength':len(body)}]
head=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode()
head+=b' '*((-len(head))%4)
with dest.open('wb') as f:
    f.write(struct.pack('<4sIII4s',b'glTF',2,len(head)+len(body)+28,len(head),b'JSON'))
    f.write(head)
    f.write(struct.pack('<I4s',len(body),b'BIN\0'))
    f.write(body)
print(dest,len(body),[p['attributes'].keys() for p in primitives])
