"""Contact sheet: one labelled frame every STEP seconds, for picking cut points.
Usage: python3 sheet.py <clip> <out.png> <step> <cols> <thumb_width>"""
import subprocess, sys, tempfile, glob, os
from PIL import Image, ImageDraw, ImageFont

FFMPEG = '/opt/homebrew/bin/ffmpeg'
FONT = os.path.join(os.path.dirname(__file__), '../../node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf')

clip, out, step, cols, w = sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run([FFMPEG, '-loglevel', 'error', '-i', clip, '-vf', f'fps=1/{step},scale={w}:-2', f'{tmp}/f%04d.png'], check=True)
    frames = sorted(glob.glob(f'{tmp}/f*.png'))
    ims = [Image.open(f).convert('RGB') for f in frames]
    h = ims[0].height
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * w, rows * h), 'black')
    font = ImageFont.truetype(FONT, max(14, w // 9))
    for i, im in enumerate(ims):
        d = ImageDraw.Draw(im)
        t = i * step
        label = f'{int(t // 60)}:{t % 60:04.1f}'
        d.rectangle([0, 0, w // 2 + 10, w // 7], fill='black')
        d.text((4, 2), label, fill='white', font=font)
        sheet.paste(im, ((i % cols) * w, (i // cols) * h))
    sheet.save(out)
print(out, len(ims), 'frames')
