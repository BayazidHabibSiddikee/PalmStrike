"""Prepare audited source textures for offline Blender export (Pillow required)."""
from pathlib import Path
from PIL import Image
import hashlib, sys
root = Path(sys.argv[1]).resolve()
manifest = Path(__file__).resolve().parent.parent/'assets/human-fighters/SOURCES.sha256'
for line in manifest.read_text().splitlines():
    expected,name=line.split('  ',1)
    source=root/name
    if hashlib.sha256(source.read_bytes()).hexdigest()!=expected:
        raise ValueError('Unexpected source bytes: '+name)
    if source.suffix != '.tga': continue
    image=Image.open(source)
    dest=source.parent.parent/'Prepared';dest.mkdir(exist_ok=True)
    opacity='opacity' in source.stem
    normal='normal' in source.stem
    size=512 if opacity or normal else 1024
    image=image.convert('RGBA' if opacity else 'RGB').resize((size,size),Image.Resampling.LANCZOS)
    if opacity or normal:
        image.save(dest/(source.stem+'.png'),optimize=True)
    else:
        image.save(dest/(source.stem+'.jpg'),quality=88,optimize=True)
