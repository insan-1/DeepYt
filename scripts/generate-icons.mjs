import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(ROOT_DIR, 'assets', 'icons');
const SIZES = [16, 32, 48, 128];

const PREFERRED_NAMES = ['DeepYtlogojpeg.jpeg', 'DeepYtlogo.jpeg'];
const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

function findLatestLogoFile() {
  const entries = fs.readdirSync(ROOT_DIR, { withFileTypes: true });
  const candidates = entries
    .filter((entry) => entry.isFile() && IMAGE_EXT_RE.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(ROOT_DIR, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (candidates.length === 0) {
    throw new Error('Proje kök dizininde logo görseli (.jpg/.jpeg/.png/.webp) bulunamadı.');
  }

  // En güncel dosyayı seç; tarihler eşitse bilinen logo adlarını öne al
  const top = candidates[0];
  const preferred = candidates.find(
    (c) => PREFERRED_NAMES.includes(c.name) && Math.abs(c.mtimeMs - top.mtimeMs) < 1000
  );
  return preferred || top;
}

function generateWithPythonPil(logoPath, outDir, sizes) {
  const pyScript = `
import os, sys
from PIL import Image, ImageChops

logo_path = sys.argv[1]
out_dir = sys.argv[2]
sizes = [int(s) for s in sys.argv[3].split(',')]

im = Image.open(logo_path).convert('RGBA')
rgb = im.convert('RGB')

# Köşe rengini referans alarak kenar boşluklarını temizle
corner = rgb.getpixel((0, 0))
bg = Image.new('RGB', rgb.size, corner)
diff = ImageChops.difference(rgb, bg).convert('L')
mask = diff.point(lambda x: 255 if x > 22 else 0)
bbox = mask.getbbox()

if bbox:
    x0, y0, x1, y1 = bbox
    w = x1 - x0
    h = y1 - y0
    side = max(w, h)
    pad = max(4, int(round(side * 0.04)))
    target_side = side + pad * 2
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0

    canvas = Image.new('RGBA', (target_side, target_side), (corner[0], corner[1], corner[2], 255))
    crop_box = (x0, y0, x1, y1)
    cropped = im.crop(crop_box)
    paste_x = int(round((target_side - w) / 2.0))
    paste_y = int(round((target_side - h) / 2.0))
    canvas.paste(cropped, (paste_x, paste_y), cropped)
else:
    side = min(im.width, im.height)
    left = (im.width - side) // 2
    top = (im.height - side) // 2
    canvas = im.crop((left, top, left + side, top + side))

os.makedirs(out_dir, exist_ok=True)
for size in sizes:
    resized = canvas.resize((size, size), Image.Resampling.LANCZOS)
    out_path = os.path.join(out_dir, f'icon-{size}.png')
    resized.save(out_path, format='PNG', optimize=True)
    print(f'WROTE {out_path} ({size}x{size})')
`.trim();

  execFileSync('python', ['-c', pyScript, logoPath, outDir, sizes.join(',')], {
    stdio: 'inherit',
  });
}

function main() {
  const logo = findLatestLogoFile();
  console.log(`Using logo: ${logo.name}`);
  generateWithPythonPil(logo.fullPath, ICONS_DIR, SIZES);
}

main();
