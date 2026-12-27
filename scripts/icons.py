"""Render the three diagonal blades of the monoCut mark for each platform."""
from pathlib import Path
import zlib
from struct import pack

def png(n):
    def chunk(kind, data):
        return pack('>I',len(data)) + kind + data + pack('>I',zlib.crc32(kind+data))
    rows = bytearray()
    for j in range(n):
        rows.append(0)
        y = j*48/n - 11
        for i in range(n):
            x = i*48/n - 8
            t = x + (y-3)*0.35
            white = 0 <= x < 32 and 3 <= y < 23 and (t < 13 or 17 <= t < 22 or t >= 26)
            rows.extend(b'\xf8'*3 if white else b'\x11'*3)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR',pack('>IIBBBBB',n,n,8,2,0,0,0))
            + chunk(b'IDAT',zlib.compress(rows,9)) + chunk(b'IEND',b''))

out = Path('dist')
for n in (192,512):
    (out / f'icon-{n}.png').write_bytes(png(n))
data = png(256)
(out / 'icon.ico').write_bytes(pack('<HHHBBBBHHII',0,1,1,0,0,0,0,1,24,len(data),22)+data)
(out / 'icon.icns').write_bytes(b'icns'+pack('>I',len(data)+16)+b'ic08'+pack('>I',len(data)+8)+data)
