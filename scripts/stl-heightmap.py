import struct, sys, zlib

def tris(path):
    with open(path, 'rb') as f: d = f.read()
    n = struct.unpack('<I', d[80:84])[0]; out = []
    for i in range(n):
        b = 84 + i * 50 + 12
        out.append([struct.unpack('<fff', d[b + v * 12:b + v * 12 + 12]) for v in range(3)])
    return out

def heightmap(T, res):
    xs = [p[0] for t in T for p in t]; ys = [p[1] for t in T for p in t]
    x0, y0 = min(xs), min(ys); W = int((max(xs) - x0) / res) + 1; H = int((max(ys) - y0) / res) + 1
    hm = [[-1.0] * W for _ in range(H)]
    for (a, b, c) in T:
        minx = int((min(a[0], b[0], c[0]) - x0) / res); maxx = int((max(a[0], b[0], c[0]) - x0) / res) + 1
        miny = int((min(a[1], b[1], c[1]) - y0) / res); maxy = int((max(a[1], b[1], c[1]) - y0) / res) + 1
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12: continue
        for j in range(max(miny, 0), min(maxy, H)):
            py = y0 + (j + 0.5) * res
            for i in range(max(minx, 0), min(maxx, W)):
                px = x0 + (i + 0.5) * res
                l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den
                l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den
                l3 = 1 - l1 - l2
                if l1 >= -1e-6 and l2 >= -1e-6 and l3 >= -1e-6:
                    z = l1 * a[2] + l2 * b[2] + l3 * c[2]
                    if z > hm[j][i]: hm[j][i] = z
    return hm, W, H

def color(z, zmax):
    if z < 0: return (255, 0, 255)          # 何もない（穴）= マゼンタ
    t = z / zmax
    # 低い=青 → 中=緑 → 高い=赤
    if t < 0.5: return (0, int(510 * t), int(255 * (1 - 2 * t)))
    return (int(510 * (t - 0.5)), int(255 * (1 - (t - 0.5) * 2)), 0)

def write_png(path, pix, W, H):
    raw = b''.join(b'\x00' + bytes(v for px in row for v in px) for row in pix)
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)

src, out = sys.argv[1], sys.argv[2]
res = float(sys.argv[3]) if len(sys.argv) > 3 else 0.5
T = tris(src); hm, W, H = heightmap(T, res)
zmax = max(max(r) for r in hm)
S = 4  # 拡大
pix = []
for j in range(H - 1, -1, -1):  # 上が +Y
    row = [color(hm[j][i], zmax) for i in range(W) for _ in range(S)]
    for _ in range(S): pix.append(row)
# 41.5mm グリッド線（白）
cell = 41.5 / res * S
for k in range(1, 3):
    c = int(k * cell)
    for r in pix:
        if c < len(r): r[c] = (255, 255, 255)
    if c < len(pix): pix[len(pix) - 1 - c] = [(255, 255, 255)] * len(pix[0])
write_png(out, pix, W * S, H * S)
# 高さの分布（どの高さがどれだけあるか）
from collections import Counter
cnt = Counter(round(z) for r in hm for z in r)
print(f"size {W}x{H} res={res}mm zmax={zmax:.2f}")
print("高さ(mm):ピクセル数", sorted(cnt.items()))
