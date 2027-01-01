#!/usr/bin/env python3
# The world's climates for a course's nature (world-server/climate.js): the Koeppen-Geiger map of Rubel, Brugger, Haslinger and Auer (2017),
# 100 seconds of arc a cell, as it comes in the Python package kgcpy (BSD-3-Clause, https://github.com/cwru-sdle/kgcpy):
#   pip download kgcpy --no-deps; unzip kgcpy-*.whl; python3 tools/world-map/climate.py <the folder kgcpy>
# Writes data/world/climate.gz: 0.1 degree a cell, rows from the north, from 180 W; a letter a cell, '@' + the number of the climate in
# kg_zoneNum.csv ('A' = 1 = Af ... '_' = 31 = ET), '`' = the sea. A cell with any land in it has the climate most of that land has.
import sys, os, gzip
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
a = np.array(Image.open(os.path.join(sys.argv[1], 'kmz_int_reshape.png'))).astype(np.int64)
H, W = 1800, 3600
at = (np.arange(a.shape[0]) * H // a.shape[0])[:, None] * W + (np.arange(a.shape[1]) * W // a.shape[1])[None, :]
count = np.zeros((H * W, 33), np.int32)
np.add.at(count, (at.ravel(), a.ravel()), 1)
land = count[:, :32]
out = np.where(land.sum(1) > 0, land.argmax(1), 32) + 64
path = os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'world', 'climate.gz')
with open(path, 'wb') as f:
    f.write(gzip.compress(bytes(out.astype(np.uint8)), 9, mtime=0))
print(os.path.getsize(path), 'bytes')
