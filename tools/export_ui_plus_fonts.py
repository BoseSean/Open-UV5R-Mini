#!/usr/bin/env python3
"""Export original UI+ pixel art as optional Open UV-5R Mini FNT1 uploads.

Uses only Python's standard library. No font rasterizer or firmware build is needed.
The source artwork and exports use LICENSE.md, including its additional conditions.
"""
import argparse
import binascii
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
FONTS = (("9x12", 9, 12), ("6x6", 6, 6))


def preview(fonts):
    """Render the exported bytes, enlarged 4x, using no image dependencies."""
    width, height, scale = 160, 200, 4
    pixels = bytearray(bytes((17, 24, 32)) * width * height)

    def draw(font, text, x, y, color=(244, 246, 250)):
        w, h, bpc = font[4], font[5], font[10]
        for char in text:
            base = 32 + (ord(char) - 32) * w * bpc
            for row in range(h):
                for col in range(w):
                    if font[base + col * bpc + row // 8] & (1 << (row % 8)):
                        pos = ((y + row) * width + x + col) * 3
                        pixels[pos:pos + 3] = bytes(color)
            x += w

    large, small = fonts
    draw(small, "UI+ 9X12 / NAME FONT", 5, 5)
    draw(large, "NORTH COUNTY", 5, 18)
    draw(large, "0123456789 O0", 5, 34)
    draw(small, "UI+ 6X6 / COMPACT FONT", 5, 55)
    draw(small, "146.520  001 LOCAL", 5, 67, (155, 201, 248))
    draw(small, "FM W L SQ3 CT", 5, 77, (155, 201, 248))
    for i in range(4):
        text = ''.join(chr(c) for c in range(32 + i * 16, 48 + i * 16))
        draw(large, text, 5, 94 + i * 14)
        draw(small, text, 5, 158 + i * 9)
    rows = []
    for y in range(height):
        row = pixels[y * width * 3:(y + 1) * width * 3]
        big = b''.join(row[x * 3:x * 3 + 3] * scale for x in range(width))
        rows.extend([b'\x00' + big] * scale)

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', width * scale, height * scale, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b''))


def pack(source, width, height, name):
    glyphs = {}
    current = None
    for line in source.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("# "):
            continue
        if line.startswith("@"):
            current = int(line[1:], 16)
            if current in glyphs:
                raise ValueError("duplicate glyph")
            glyphs[current] = []
        else:
            if current is None or len(line) != width - 1 or set(line) - {".", "#"}:
                raise ValueError("invalid pixel row")
            glyphs[current].append(line)
    if sorted(glyphs) != list(range(32, 96)):
        raise ValueError("expected all 64 characters, ASCII 0x20 through 0x5F")
    if any(len(rows) != height - 1 for rows in glyphs.values()):
        raise ValueError("invalid glyph height")
    label = name.encode("ascii")
    if not label or len(label) > 15 or any(c < 32 or c > 126 for c in label):
        raise ValueError("font name must be 1 to 15 printable ASCII characters")
    bpc = (height + 7) // 8
    header = bytearray(32)
    struct.pack_into("<4sBBHHB", header, 0, b"FNT1", width, height, 32, 64, bpc)
    header[14:14 + len(label)] = label
    pixels = bytearray(width * bpc * 64)
    for code, rows in glyphs.items():
        for y, row in enumerate(rows):
            for x, pixel in enumerate(row):
                if pixel == "#":
                    pixels[(code - 32) * width * bpc + x * bpc + y // 8] |= 1 << (y % 8)
    # The blank right column and bottom row are part of the uploaded cell.
    crc = binascii.crc_hqx(header[:30] + pixels, 0)
    struct.pack_into("<H", header, 30, crc)
    return bytes(header + pixels).ljust(2048, b"\xff")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=ROOT / "assets/fonts/uploadable")
    parser.add_argument("--check", action="store_true", help="verify exports without writing")
    args = parser.parse_args()
    if not args.check:
        args.out_dir.mkdir(parents=True, exist_ok=True)
    fonts = []
    for size, width, height in FONTS:
        source = ROOT / f"assets/fonts/ui-plus-{size}.txt"
        target = args.out_dir / f"ui-plus-{size}.fnt"
        data = pack(source, width, height, f"UI+ {size}")
        fonts.append(data)
        if args.check:
            if not target.exists() or target.read_bytes() != data:
                raise SystemExit(f"stale export: {target}; run tools/export_ui_plus_fonts.py")
        else:
            target.write_bytes(data)
        print(f"{target.name}: 2048 bytes, {width}x{height}, 64 glyphs")
    picture = args.out_dir / 'preview.png'
    data = preview(fonts)
    if args.check:
        if not picture.exists() or picture.read_bytes() != data:
            raise SystemExit('stale preview: run tools/export_ui_plus_fonts.py')
    else:
        picture.write_bytes(data)


if __name__ == "__main__":
    main()
