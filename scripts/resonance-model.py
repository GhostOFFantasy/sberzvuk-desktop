"""Подготовка HTDemucs 6s. Зависимости: onnx, numpy.
python scripts/resonance-model.py htdemucs_6s_fp16weights.onnx выход.onnx
Исходный экспорт (MIT):
https://huggingface.co/alekshandru/htdemucs-6s-onnx/resolve/a36ccec2a7d59ef687a435011cf367e52d1e0a86/htdemucs_6s_fp16weights.onnx
Для запуска игры Python не требуется.
"""
import hashlib
from pathlib import Path
import sys
import numpy as np
import onnx as o
from onnx import helper as h

source = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(source).hexdigest() != '7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869':
    raise ValueError('Ожидается исходная модель HTDemucs 6s FP16')
model = o.load_from_string(source)


def tensor(name, shape):
    return h.make_tensor_value_info(name, o.TensorProto.FLOAT, shape)


# Входы и выходы двух ветвей. STFT и iSTFT перенесены в separator.rs.
names = {'/Cast_1_output_0': 'spec', '/Add_3_output_0': 'freq', '/Add_4_output_0': 'time'}
need = {'freq', 'time'}
nodes = []
for n in reversed(model.graph.node):
    if n.name == '/Cast_1':
        continue
    for v in [n.input, n.output]:
        for i, key in enumerate(v):
            v[i] = names.get(key, key)
    if any(v in need for v in n.output):
        nodes.append(n)
        need.update(n.input)
initial = [v for v in model.graph.initializer if v.name in need]
graph = h.make_graph(list(reversed(nodes)), 'Resonance6', [
    tensor('mix', [1, 2, 343980]), tensor('spec', [1, 4, 2048, 336])], [
    tensor('freq', [1, 6, 4, 2048, 336]), tensor('time', [1, 6, 2, 343980])], initial)
m = h.make_model(graph, opset_imports=model.opset_import, ir_version=8)
graph = m.graph
# На DirectML в части драйверов два равных выхода Split дают неверные
# значения. Срезы сохраняют порядок каналов и все веса обоих декодеров.
changed = []
for n in graph.node:
    if n.op_type == 'Split' and len(n.output) == 2 and len(n.input) == 1 and n.attribute[0].i == 1:
        old = n.output[0]
        changed.extend([
            h.make_node('Shape', [n.input[0]], [old+'shape']),
            h.make_node('Gather', [old+'shape', 'ax1'], [old+'ch'], axis=0),
            h.make_node('Div', [old+'ch', 'two'], [old+'half']),
            h.make_node('Slice', [n.input[0], 'zero', old+'half', 'ax1'], [n.output[0]]),
            h.make_node('Slice', [n.input[0], old+'half', old+'ch', 'ax1'], [n.output[1]])])
    else:
        changed.append(n)
constants = [('eps', np.float32(.00001)), ('zero', np.int64([0])), ('ax1', np.int64([1])), ('two', np.int64([2]))]
graph.initializer.extend([o.numpy_helper.from_array(np.array(x), name=k) for k, x in constants])
del graph.node[:]
graph.node.extend(changed)
o.checker.check_model(m)
o.save(m, sys.argv[2])
