"""Reproduce the Windows ML music descriptor from upstream YAMNet (Apache 2.0).
python scripts/export-flow-audio.py /path/to/yamnet.h5
Requires h5py, numpy and onnx. Input is log mel, the graph has no file or network operators.
"""
import hashlib
from pathlib import Path
import sys
import h5py
import numpy as np
from onnx import helper as h, TensorProto as T, numpy_helper, checker

source = Path(sys.argv[1])
assert hashlib.sha256(source.read_bytes()).hexdigest() == '13c3308955bbfaef262f175ac9c40e47b134573a93984f009220dd7cc12a1744'
weights = h5py.File(source, 'r')
nodes, constants = [], []

def constant(key, a):
    constants.append(numpy_helper.from_array(np.ascontiguousarray(a), key))
    return key

def op(name, inputs, out, **attrs):
    nodes.append(h.make_node(name, inputs, [out], **attrs))
    return out

def kernel(name, w):
    # Per output channel, with float accumulators for older WinML builds.
    axes = tuple(range(1, w.ndim))
    scale = np.maximum(1e-10, np.max(np.abs(w), axis=axes, keepdims=True) / 127)
    quant = np.round(w / scale).clip(-127,127).astype(np.int8)
    f = op('Cast', [constant(name+'i', quant)], name+'f', to=T.FLOAT)
    return op('Mul', [f, constant(name+'s', scale.astype(np.float32))], name+'w')

x = 'mel'
for i in range(1,15):
    for block in (['conv'] if i==1 else ['depthwise_conv','pointwise_conv']):
        name=f'layer{i}/{block}'
        bn=weights[name+'/bn/'+name+'/bn']
        factor=1/np.sqrt(bn['moving_variance:0'][:]+1e-4)
        bias=bn['beta:0'][:]-factor*bn['moving_mean:0'][:]
        dw=block=='depthwise_conv'
        raw=weights[name+'/'+name+('/depthwise_kernel:0' if dw else '/kernel:0')][:]
        w=raw.transpose(2,3,0,1) if dw else raw.transpose(3,2,0,1)
        w=w*factor[:,None,None,None]
        step=2 if i in (1,3,5,7,13) and block!='pointwise_conv' else 1
        pads=([0,0,1,1] if step==2 else [1]*4) if w.shape[-1]==3 else [0]*4
        x=op('Conv',[x,kernel(name,w),constant(name+'b',bias)],name+'con',
             pads=pads, strides=[step]*2, group=len(w) if dw else 1)
        x=op('Relu',[x],name+'act')
x=op('GlobalAveragePool',[x],'pooled')
x=op('Flatten',[x],'features',axis=1)
scores=op('Gemm',[x,kernel('head',weights['logits/logits/kernel:0'][:].T),
          constant('bias',weights['logits/logits/bias:0'][:])],'logits',transB=1)
tags=op('Sigmoid',[scores],'classes')
op('Concat',[x,tags],'embedding',axis=1)
graph=h.make_graph(nodes,'Nova YAMNet', [h.make_tensor_value_info('mel',T.FLOAT,[4,1,96,64])],
                   [h.make_tensor_value_info('embedding',T.FLOAT,[4,1545])],constants)
model=h.make_model(graph,ir_version=7,opset_imports=[h.make_opsetid('',11)])
checker.check_model(model)
out=Path(__file__).resolve().parents[1]/'src-tauri/models/flow.onnx'
out.write_bytes(model.SerializeToString())
print(out.name,out.stat().st_size,hashlib.sha256(out.read_bytes()).hexdigest())
