#!/usr/bin/env python3
"""
Extracts Project Zomboid native BodyDamage, BodyParts (Thermal/Protection),
DamageBar, Heart, and 64px Moodle icons into ClankersRealm's public/assets/pz/
as a single compact RGBA sprite atlas + JSON coordinate manifest.
Zero external Python dependencies (uses stdlib struct + zlib only).
"""

import json
import os
import shutil
import struct
import zlib

PZ_ROOT = "/home/psychopatz/.steam/debian-installation/steamapps/common/ProjectZomboid/projectzomboid/media"
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "public", "assets", "pz")
MOODLES_OUT = os.path.join(OUT_DIR, "moodles")
ATLAS_PNG_OUT = os.path.join(OUT_DIR, "pz-body-atlas.png")
ATLAS_JSON_OUT = os.path.join(REPO_ROOT, "src", "data", "pzBodyAtlas.json")

WANTED_PREFIXES = (
    "male_base",
    "female_base",
    "bps_male_",
    "bps_female_",
    "male_bandage_",
    "female_bandage_",
    "male_bandagedirty_",
    "female_bandagedirty_",
    "male_bite_",
    "female_bite_",
    "male_bone",
    "female_bone",
    "male_bullet_",
    "female_bullet_",
    "male_burn_",
    "female_burn_",
    "male_deepwound_",
    "female_deepwound_",
    "male_glass_",
    "female_glass_",
    "male_infection_",
    "female_infection_",
    "male_scratch_",
    "female_scratch_",
    "male_splint_",
    "female_splint_",
    "male_stitches_",
    "female_stitches_",
    "damagebar_vert",
)
WANTED_EXACT = {"heart_on", "heart2_on", "male_base", "female_base", "male_base_white", "female_base_white"}

WANTED_MOODLES = [
    "_Moodles_BGsolid.png",
    "_Moodles_BGoutline.png",
    "Status_Hunger.png",
    "Status_Thirst.png",
    "Mood_Sleepy.png",
    "Mood_Exhausted.png",
    "Mood_Bored.png",
    "Mood_Stressed.png",
    "Mood_Panicked.png",
    "Mood_Pained.png",
    "Mood_Sad.png",
    "Mood_Ill.png",
    "Mood_Nauseous.png",
    "Mood_Dead.png",
    "Status_Bleeding.png",
    "Status_InjuredMinor.png",
    "Status_InjuredMajor.png",
    "Status_TemperatureLow.png",
    "Status_TemperatureHot.png",
    "Status_Wet.png",
    "Status_Windchill.png",
    "Status_HeavyLoad.png",
]


def is_wanted(name: str) -> bool:
    low = name.lower()
    if low in WANTED_EXACT:
        return True
    if "clothing" in low or "healing" in low or "insulation" in low:
        return False
    return low.startswith(WANTED_PREFIXES)


def paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def decode_png_rgba(png_bytes: bytes):
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n", "Invalid PNG header"
    pos = 8
    width = height = bit_depth = color_type = 0
    idat = bytearray()
    while pos < len(png_bytes):
        length = struct.unpack_from(">I", png_bytes, pos)[0]
        ctype = png_bytes[pos + 4 : pos + 8]
        cdata = png_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type = struct.unpack_from(">IIBB", cdata, 0)
        elif ctype == b"IDAT":
            idat.extend(cdata)
        elif ctype == b"IEND":
            break

    assert bit_depth == 8 and color_type in (2, 6), f"Unsupported PNG format: depth={bit_depth}, type={color_type}"
    bpp = 4 if color_type == 6 else 3
    raw = zlib.decompress(bytes(idat))
    stride = width * bpp
    rows = []
    prev = bytearray(stride)
    idx = 0
    for _ in range(height):
        ftype = raw[idx]
        idx += 1
        row = bytearray(raw[idx : idx + stride])
        idx += stride
        if ftype == 1:  # Sub
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ftype == 2:  # Up
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ftype == 3:  # Average
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:  # Paeth
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                up = prev[i]
                up_left = prev[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + paeth(left, up, up_left)) & 0xFF
        prev = row
        if bpp == 4:
            rows.append(row)
        else:
            rgba = bytearray(width * 4)
            for px in range(width):
                rgba[px * 4 : px * 4 + 3] = row[px * 3 : px * 3 + 3]
                rgba[px * 4 + 3] = 255
            rows.append(rgba)
    return width, height, rows


def encode_png_rgba(width: int, height: int, rows) -> bytes:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    raw = bytearray()
    for r in rows:
        raw.append(0)  # Filter None (fast & compresses well with zlib level 9)
        raw.extend(r)
    compressed = zlib.compress(bytes(raw), level=9)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", compressed)
        + chunk(b"IEND", b"")
    )


def load_wanted_sprites(pack_path: str):
    with open(pack_path, "rb") as f:
        data = f.read()
    assert data[:4] == b"PZPK", f"Not PZPK: {pack_path}"
    _, page_count = struct.unpack_from("<II", data, 4)
    pos = 12
    extracted = {}
    for _ in range(page_count):
        nlen = struct.unpack_from("<I", data, pos)[0]
        pos += 4 + nlen
        entry_count, _ = struct.unpack_from("<II", data, pos)
        pos += 8
        page_wanted = []
        for _ in range(entry_count):
            elen = struct.unpack_from("<I", data, pos)[0]
            pos += 4
            ename = data[pos : pos + elen].decode("utf-8", "replace")
            pos += elen
            x, y, w, h, ox, oy, tw, th = struct.unpack_from("<8i", data, pos)
            pos += 32
            if is_wanted(ename) and w > 0 and h > 0:
                page_wanted.append((ename, x, y, w, h, ox, oy, tw, th))
        png_len = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        png_bytes = data[pos : pos + png_len]
        pos += png_len
        if not page_wanted:
            continue
        pw, ph, rows = decode_png_rgba(png_bytes)
        for ename, x, y, w, h, ox, oy, tw, th in page_wanted:
            if x + w > pw or y + h > ph:
                continue
            sprite_rows = [rows[y + r][x * 4 : (x + w) * 4] for r in range(h)]
            extracted[ename] = (w, h, ox, oy, tw, th, sprite_rows)
    return extracted


def pack_atlas(sprites: dict, atlas_w: int = 1024, pad: int = 1):
    # Shelf-pack tallest first for dense compact atlas
    items = sorted(sprites.items(), key=lambda kv: (-kv[1][1], -kv[1][0], kv[0]))
    cur_x = pad
    cur_y = pad
    row_h = 0
    placed = []
    for name, (w, h, ox, oy, tw, th, srows) in items:
        if cur_x + w + pad > atlas_w:
            cur_x = pad
            cur_y += row_h + pad
            row_h = 0
        placed.append((name, cur_x, cur_y, w, h, ox, oy, tw, th, srows))
        cur_x += w + pad
        if h > row_h:
            row_h = h
    atlas_h = cur_y + row_h + pad
    atlas_rows = [bytearray(atlas_w * 4) for _ in range(atlas_h)]
    manifest = {}
    for name, dx, dy, w, h, ox, oy, tw, th, srows in placed:
        for r in range(h):
            atlas_rows[dy + r][dx * 4 : (dx + w) * 4] = srows[r]
        manifest[name] = [dx, dy, w, h, ox, oy, tw, th]
    return atlas_w, atlas_h, atlas_rows, manifest


def main():
    os.makedirs(MOODLES_OUT, exist_ok=True)
    sprites = {}
    for pack_name in ("UI.pack", "UI2.pack"):
        pack_path = os.path.join(PZ_ROOT, "texturepacks", pack_name)
        if os.path.exists(pack_path):
            sprites.update(load_wanted_sprites(pack_path))

    atlas_w, atlas_h, atlas_rows, manifest = pack_atlas(sprites, atlas_w=1024, pad=1)
    png_out = encode_png_rgba(atlas_w, atlas_h, atlas_rows)
    with open(ATLAS_PNG_OUT, "wb") as f:
        f.write(png_out)

    os.makedirs(os.path.dirname(ATLAS_JSON_OUT), exist_ok=True)
    with open(ATLAS_JSON_OUT, "w", encoding="utf-8") as f:
        json.dump(
            {
                "atlasWidth": atlas_w,
                "atlasHeight": atlas_h,
                "sprites": manifest,
            },
            f,
            separators=(",", ":"),
        )

    moodle_src_dir = os.path.join(PZ_ROOT, "ui", "Moodles", "64")
    copied_moodles = 0
    for fn in WANTED_MOODLES:
        src = os.path.join(moodle_src_dir, fn)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(MOODLES_OUT, fn))
            copied_moodles += 1

    print(
        f"Extracted {len(manifest)} PZ body/wound/thermal sprites -> {atlas_w}x{atlas_h} atlas ({len(png_out) / 1024:.1f} KB) + {copied_moodles} Moodles."
    )


if __name__ == "__main__":
    main()
