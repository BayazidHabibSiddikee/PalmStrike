"""Fetch the pinned free CC0 Poly Haven material for the original arena mesh."""
import hashlib
import pathlib
import urllib.request
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent / ".courtyard-material"
ROOT.mkdir(exist_ok=True)
BASE = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rock_wall_09/"
FILES = [
    ("diff", "stone-diff.jpg", "8bee4bff4a982d7c7cdb0aaba6156586a2d2fbf0f2654dc0ae964e0aab04b218", 1024, 84, 2),
    ("nor_gl", "stone-normal.jpg", "16c1438dfce262835820c197e83797f4e74fa5cebee156da858d8c24dc8af4a9", 512, 92, 0),
    ("rough", "stone-rough.jpg", "cb99fc148b0b1722e203d0167fbcd6a0ca8cb65335303898071589cc33184402", 512, 85, 2),
]
for suffix, filename, digest, max_size, quality, subsampling in FILES:
    target = ROOT / filename
    raw = ROOT / ("original-" + filename)
    if not raw.exists() or hashlib.sha256(raw.read_bytes()).hexdigest() != digest:
        url = BASE + f"rock_wall_09_{suffix}_1k.jpg"
        with urllib.request.urlopen(url, timeout=60) as response:
            content = response.read(5_000_000)
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError(f"Source digest changed: {suffix}")
        raw.write_bytes(content)
    with Image.open(raw) as im:
        im = im.convert("RGB")
        im.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
        im.save(target, quality=quality, optimize=True, subsampling=subsampling)
    print(filename, target.stat().st_size, hashlib.sha256(target.read_bytes()).hexdigest())

# Fighting surface: separate CC0 photo material, retained in web assets.
FLOOR_DIR = ROOT.parents[2] / "public/models/obsidian"
FLOOR_DIR.mkdir(parents=True, exist_ok=True)
FLOOR_BASE = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_floor_08/"
FLOOR_FILES = [
    ("diff", "floor-diff.jpg", "ec131f7a99a1e7f9df25d4725609c55a6dad1df487630685e9a66ecbf41ec33a", 1024, 84, 2),
    ("nor_gl", "floor-normal.jpg", "26bfff70b266a4e86983814c7e56a9b48daf93cd34dcdc16a5db13e4fabcfbb6", 512, 92, 0),
    ("rough", "floor-rough.jpg", "f92bcaf897cd98bc3cf11e6409b3e42145e7d0f659eaaad8807dfb0c5d16afc6", 512, 85, 2),
]
for suffix, filename, digest, max_size, quality, subsampling in FLOOR_FILES:
    target = FLOOR_DIR / filename
    raw = ROOT / ("original-" + filename)
    if not raw.exists() or hashlib.sha256(raw.read_bytes()).hexdigest() != digest:
        url = FLOOR_BASE + f"cobblestone_floor_08_{suffix}_1k.jpg"
        with urllib.request.urlopen(url, timeout=60) as response:
            content = response.read(5_000_000)
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError(f"Floor source digest changed: {suffix}")
        raw.write_bytes(content)
    with Image.open(raw) as im:
        im = im.convert("RGB")
        im.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
        im.save(target, quality=quality, optimize=True, subsampling=subsampling)
    print(filename, target.stat().st_size, hashlib.sha256(target.read_bytes()).hexdigest())

# Natural rock (not the masonry pattern) for basalt outcrops and rubble.
ROCK_BASE = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dark_rock/"
ROCK_FILES = [
    ("diff","rock-diff.jpg","7e1148b1749b2200de463b943d4c8994bb24467c96418aa3c283bf65c30e7300",512,83,2),
    ("nor_gl","rock-normal.jpg","0693d68d1a01b07389c7db22f56f9519ef572135bc2c1e59afbcdb6f52130fcc",512,91,0),
]
for suffix, filename, digest, max_size, quality, subsampling in ROCK_FILES:
    target = ROOT / filename
    raw = ROOT / ("original-" + filename)
    if not raw.exists() or hashlib.sha256(raw.read_bytes()).hexdigest() != digest:
        url = ROCK_BASE + f"dark_rock_{suffix}_1k.jpg"
        with urllib.request.urlopen(url, timeout=60) as response:
            content = response.read(5_000_000)
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError(f"Rock source digest changed: {suffix}")
        raw.write_bytes(content)
    with Image.open(raw) as im:
        im = im.convert("RGB")
        im.thumbnail((max_size,max_size),Image.Resampling.LANCZOS)
        im.save(target,quality=quality,optimize=True,subsampling=subsampling)
    print(filename,target.stat().st_size,hashlib.sha256(target.read_bytes()).hexdigest())

# Original CC0 1K HDR panorama, retained as actual RGBE (not a baked screenshot).
sky=FLOOR_DIR/"wasteland-sky.hdr"
sky_digest="cb5729bca3698ed59078c909a5afea746b198cec30b16be958b2489b4de50702"
if not sky.exists() or hashlib.sha256(sky.read_bytes()).hexdigest()!=sky_digest:
    url="https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/wasteland_clouds_puresky_1k.hdr"
    with urllib.request.urlopen(url,timeout=60) as response:
        content=response.read(3_000_000)
    if hashlib.sha256(content).hexdigest()!=sky_digest:
        raise ValueError("Sky source digest changed")
    sky.write_bytes(content)
print(sky.name,sky.stat().st_size,sky_digest)
