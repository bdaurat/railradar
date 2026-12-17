import numpy as np, os, sys
from PIL import Image
src = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)
H, W, _ = src.shape
# Fond : dégradé estimé par un plan (moindres carrés) sur la bordure
yy, xx = np.mgrid[0:H, 0:W]
mask = np.zeros((H, W), bool); mask[:40] = mask[-40:] = True; mask[:, :40] = mask[:, -40:] = True
A = np.stack([xx[mask], yy[mask], np.ones(mask.sum())], 1)
bg = np.zeros_like(src)
for c in range(3):
    coef, *_ = np.linalg.lstsq(A, src[..., c][mask], rcond=None)
    bg[..., c] = coef[0] * xx + coef[1] * yy + coef[2]
alpha = np.clip(((src - bg) / np.maximum(255 - bg, 1)).mean(2), 0, 1)
fg = np.zeros((H, W, 4), np.uint8); fg[..., :3] = 255; fg[..., 3] = (alpha * 255).astype(np.uint8)
glyph = Image.fromarray(fg); bgimg = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8))
res = sys.argv[2]
dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for d, k in dens.items():
    os.makedirs(f'{res}/mipmap-{d}', exist_ok=True)
    n = int(108 * k)
    bgimg.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{d}/ic_launcher_background.png')
    # glyphe à 100 % du dessin d'origine dans la zone sûre (66 dp sur 108)
    g = glyph.resize((int(n * 0.72), int(n * 0.72)), Image.LANCZOS)
    canvas = Image.new('RGBA', (n, n)); canvas.paste(g, ((n - g.width) // 2, (n - g.height) // 2)); canvas.save(f'{res}/mipmap-{d}/ic_launcher_foreground.png')
    # icône classique (avant Android 8) : l'icône d'origine, coins arrondis
    m = int(48 * k); ic = Image.open(sys.argv[1]).convert('RGBA').resize((m, m), Image.LANCZOS)
    r = Image.new('L', (m * 4, m * 4), 0)
    from PIL import ImageDraw; ImageDraw.Draw(r).rounded_rectangle([0, 0, m * 4 - 1, m * 4 - 1], radius=m * 4 // 5, fill=255)
    ic.putalpha(r.resize((m, m), Image.LANCZOS)); ic.save(f'{res}/mipmap-{d}/ic_launcher.png')
os.makedirs(f'{res}/mipmap-anydpi-v26', exist_ok=True)
open(f'{res}/mipmap-anydpi-v26/ic_launcher.xml', 'w').write('''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
''')
# Aperçu de contrôle
prev = Image.alpha_composite(bgimg.convert('RGBA').resize((432, 432)), Image.open(f'{res}/mipmap-xxxhdpi/ic_launcher_foreground.png'))
m = Image.new('L', (432, 432), 0); from PIL import ImageDraw; ImageDraw.Draw(m).ellipse([72, 72, 360, 360], fill=255)
out = Image.new('RGBA', (432, 432), (255, 255, 255, 255)); out.paste(prev, (0, 0), m); out.crop((60, 60, 372, 372)).save('/tmp/gen/icon_check.png')
