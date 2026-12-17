# YAMNet in Zvuk Nova

`flow.onnx` is a modified version of [Google YAMNet](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet), originally trained on AudioSet. The upstream [model card](https://www.kaggle.com/models/google/yamnet/tensorFlow2/yamnet/1) identifies the license as Apache 2.0. See the [license and copyright notice](YAMNet-LICENSE.txt). The player includes the same notice under «Мой поток» → «Профиль потока» → «О модели YAMNet».

## Modifications

Zvuk Nova converts the original HDF5 weights to ONNX opset 11, folds batch normalization into convolution, and stores the kernels as per-output-channel signed 8-bit integers with floating-point scales. The fixed batch contains four 96 × 64 log-mel patches in NCHW layout. The graph exposes the 1,024-dimensional pooled representation and 521 event scores per patch. It has no file or network operators.

`src-tauri/src/flow_audio.rs` computes the frontend in Rust. It selects a subset of [AudioSet classes](https://github.com/tensorflow/models/blob/master/research/audioset/yamnet/yamnet_class_map.csv) by index, estimates periodicity and spectral characteristics, then reduces all four frames to one 1,184-byte descriptor per track. This model recognizes general audio events. Pairwise music similarity is a heuristic built on those features. No fine-tuning or remote inference is involved.

## Reproducible export

The normal build embeds the existing ONNX file. To regenerate it, download the [original weights](https://storage.googleapis.com/audioset/yamnet.h5) and use Python with h5py, NumPy and ONNX 1.17.0.

```powershell
python scripts/export-flow-audio.py path/to/yamnet.h5
```

| File | SHA-256 |
| --- | --- |
| yamnet.h5 | `13c3308955bbfaef262f175ac9c40e47b134573a93984f009220dd7cc12a1744` |
| flow.onnx | `c24abd43506c3ec62ee082aba1128f4ab1b8ce1b47ada1ac79df38724b891c8c` |
