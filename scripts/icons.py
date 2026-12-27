"""Generate antialiased monoCut icons from the three-blade brand mark."""
from pathlib import Path
from struct import pack
import zlib

OUT = Path('dist')
POLYGONS = (
    ((0, 23), (0, 3), (13, 3), (6, 23)),
    ((10, 23), (17, 3), (22, 3), (15, 23)),
    ((19, 23), (26, 3), (32, 3), (32, 23)),
)

def inside(x, y, polygon):
    hit = False
    prev = polygon[-1]
    for cur in polygon:
        if (cur[1] > y) != (prev[1] > y) and x < (prev[0] - cur[0]) * (y - cur[1]) / (prev[1] - cur[1]) + cur[0]:
            hit = not hit
        prev = cur
    return hit

def png(size):
    scale = 3
    pad_x, pad_y = 8, 3
    rows = bytearray()
    for py in range(size):
        rows.append(0)
        for px in range(size):
            white = 0
            for sy in range(scale):
                for sx in range(scale):
                    x = (px + (sx + .5) / scale) * 48 / size - pad_x
                    y = (py + (sy + .5) / scale) * 32 / size - pad_y
                    white += any(inside(x, y, p) for p in POLYGONS)
            shade = round(17 + (248 - 17) * white / (scale * scale))
            rows.extend((shade, shade, shade, 255))
    def chunk(kind, data):
        return pack('>I', len(data)) + kind + data + pack('>I', zlib.crc32(kind + data))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))

OUT.mkdir(exist_ok=True)
sizes = (16, 24, 32, 48, 64, 128, 180, 192, 256, 512)
images = {size: png(size) for size in sizes}
for size, data in images.items():
    (OUT / f'icon-{size}.png').write_bytes(data)

# ICO uses embedded PNGs and advertises the full practical Windows size range.
ico_sizes = (16, 24, 32, 48, 64, 128, 256)
offset = 6 + 16 * len(ico_sizes)
entries = bytearray(pack('<HHH', 0, 1, len(ico_sizes)))
payload = bytearray()
for size in ico_sizes:
    data = images[size]
    entries.extend(pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32, len(data), offset))
    payload.extend(data)
    offset += len(data)
(OUT / 'icon.ico').write_bytes(entries + payload)

# ICNS carries separate PNG chunks for Finder's standard icon sizes.
icns_types = ((16, b'icp4'), (32, b'icp5'), (64, b'icp6'),
              (128, b'ic07'), (256, b'ic08'), (512, b'ic09'))
chunks = b''.join(kind + pack('>I', len(images[size]) + 8) + images[size] for size, kind in icns_types)
(OUT / 'icon.icns').write_bytes(b'icns' + pack('>I', len(chunks) + 8) + chunks)

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32">
<rect width="48" height="32" rx="6" fill="#111"/>
<path transform="translate(8 3)" fill="#f8f8f8" d="M0 23V3h13L6 23zm10 0 7-20h5l-7 20zm9 0 7-20h6v20z"/>
</svg>'''
(OUT / 'icon.svg').write_text(svg)
