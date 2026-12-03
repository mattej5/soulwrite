"""SoulWrite launch video: renders video/out/soulwrite-launch.mp4 from the edit list below.

Run: python3 video/edit.py            (full render)
     python3 video/edit.py --stills   (one frame per segment into video/work/stills, for a quick look)

Voiceover: video/vo/vo-NN.(m4a|webm|wav) for line NN. A segment never ends before its line does: if the
line runs longer than the footage, the last frame holds. Missing lines are skipped, so this renders a silent
cut today and the voiced cut once the takes are in.
Music: the first audio file in video/music/ plays under everything at a low level, ducked under the VO."""
import glob, json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW, VO, MUSIC = f'{ROOT}/raw', f'{ROOT}/vo', f'{ROOT}/music'
WORK, OUT = f'{ROOT}/work', f'{ROOT}/out'
FFMPEG, FFPROBE = '/opt/homebrew/bin/ffmpeg', '/opt/homebrew/bin/ffprobe'
FONTS = f'{ROOT}/../node_modules/@expo-google-fonts'
SERIF = f'{FONTS}/literata/600SemiBold/Literata_600SemiBold.ttf'
SANS = f'{FONTS}/inter/400Regular/Inter_400Regular.ttf'
SCRIPT = f'{FONTS}/homemade-apple/400Regular/HomemadeApple_400Regular.ttf'
W, H, FPS = 1920, 1080, 30
PAPER, INK, MUTED, ACCENT, DARK = '#F7F2E8', '#1E1A15', '#625A50', '#9C5A12', '#15120E'
PHONE_H = 1000
MUSIC_DROP = 4.2  # seconds into video/music's track where the beat comes in

# Each segment: vo (line id), kind, and what to show. cuts are (start, end, speed) in source seconds.
EDL = [
    dict(vo='02', kind='screen', src='b03-gemini-rewrites.mov', crop=(950, 600, 1700), cuts=[(1.5, 5.5, 1)],
         caption='Every AI writer has the same problem.'),
    dict(vo='03', kind='screen', src='b03-gemini-rewrites.mov', crop=(950, 230, 1700), cuts=[(8.0, 18.0, 1)],
         caption='You asked for one paragraph.'),
    dict(vo='04', kind='card', card='wordmark', secs=3.0),
    dict(vo='05', kind='phone', src='b05-iphone-one-paragraph.mp4', caption='One paragraph.\nTracked changes.\nYour call.',
         cuts=[(0.0, 3.0, 1), (59.0, 62.0, 1), (63.0, 75.0, 6), (75.0, 82.0, 1.4)]),
    dict(vo='06', kind='phone', src='b06-iphone-bible.mp4', caption='It remembers.',
         cuts=[(1.5, 13.0, 2.5), (29.0, 42.0, 3)]),
    dict(vo='07', kind='phone', src='b07-iphone-continuity-take2.mp4', caption='Continuity,\nbuilt in.',
         cuts=[(132.0, 135.0, 1), (164.0, 170.0, 1.5), (170.0, 188.0, 3)]),
    # Edit and cards run fast, then the line plays over the flame: a cursor glides to it and clicks as the
    # real tap opens the Soul modal. vo_at holds the line until the flame is on screen; fit=False keeps these speeds.
    dict(vo='08', kind='phone', src='b08-iphone-flame.mp4', caption="Prove it's yours.", fit=False, vo_at=5.0,
         cuts=[(0.5, 10.0, 3), (42.0, 47.5, 3), (77.0, 81.2, 1), (81.2, 82.8, 1)],
         cursor=dict(frm=(600, 1500), to=(745, 280), t0=5.3, t1=8.5, click=9.25, hide=10.1)),
    # Holds on the Soul modal so its counts are readable while the line says what raises them. Skipped until vo-08b exists.
    dict(vo='08b', kind='phone', src='b08-iphone-flame.mp4', caption='The more of you,\nthe higher it climbs.', fit=False,
         cuts=[(82.6, 82.8, 1)], optional=True),
    dict(vo='09', kind='phone', src='b09-iphone-post-clean.mp4', caption="It asks.\nYou answer.\nIt's yours.",
         cuts=[(3.0, 6.0, 1), (12.0, 20.0, 3), (58.0, 66.0, 2.5), (140.0, 166.0, 4), (210.0, 227.0, 4)]),
    dict(vo='10', kind='split', src='b10-iphone-sync.mp4', cuts=[(6.0, 12.2, 1)], switch=4.4,
         before='b10-laptop-before.jpg', after='b10-laptop-after.jpg', caption='Everywhere you write.'),
    dict(vo='12', kind='mcp', src='b12-iphone-mcp.mp4', end_still='b12-iphone-mcp-after.png', caption='Bring your own AI.',
         cuts=[(4.0, 12.0, 1), (20.0, 30.0, 2)],
         call=dict(tool='propose_rewrite', where='¶6', intent='End ¶6 on Maren, not the brass.',
                   result='pending: the author keeps or tosses it in SoulWrite')),
    dict(vo='11', kind='card', card='end', secs=4.0),
]


def run(args):
    # -nostdin: without it ffmpeg waits on the terminal when run from a background shell.
    if args[0] == FFMPEG:
        args = [FFMPEG, '-nostdin', *args[1:]]
    subprocess.run(args, check=True)


def probe_secs(path):
    out = subprocess.run([FFPROBE, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


def vo_file(line):
    found = sorted(glob.glob(f'{VO}/vo-{line}.*'))
    raw = next((f for f in found if f.rsplit('.', 1)[1] in ('webm', 'm4a', 'wav', 'mp3')), None)
    if not raw:
        return None
    # Browser takes carry no duration and start with a beat of silence: trim both ends and even out the level.
    os.makedirs(f'{WORK}/vo', exist_ok=True)
    out = f'{WORK}/vo/vo-{line}.wav'
    trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05'
    run([FFMPEG, '-loglevel', 'error', '-y', '-i', raw, '-af',
         f'{trim},areverse,{trim},areverse,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-ac', '1', out])
    return out


def font(path, size):
    return ImageFont.truetype(path, size)


def draw_lines(d, text, x, y, f, fill, gap=1.18):
    for line in text.split('\n'):
        d.text((x, y), line, font=f, fill=fill)
        y += int(f.size * gap)
    return y


def wordmark(d, cx, cy, size):
    soul, write = font(SCRIPT, int(size * 0.92)), font(SERIF, size)
    ws, ww = d.textlength('Soul', font=soul), d.textlength('Write', font=write)
    x = cx - (ws + ww + size * 0.12) / 2
    d.text((x, cy - size * 0.55), 'Soul', font=soul, fill=ACCENT)
    d.text((x + ws + size * 0.12, cy - size * 0.62), 'Write', font=write, fill=INK)


def make_card(seg, path):
    im = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(im)
    if seg['card'] == 'wordmark':
        d.text((W / 2, H / 2 - 150), 'So we built', font=font(SANS, 44), fill=MUTED, anchor='mm')
        wordmark(d, W / 2, H / 2 + 10, 150)
    else:
        wordmark(d, W / 2, H / 2 - 60, 140)
        d.text((W / 2, H / 2 + 110), 'Keep your soul in the writing.', font=font(SANS, 44), fill=MUTED, anchor='mm')
        d.text((W / 2, H / 2 + 190), 'soulwrite-three.vercel.app', font=font(SANS, 40), fill=ACCENT, anchor='mm')
    im.save(path)


STAGE_TOP, STAGE_BOTTOM, ON_DARK, ON_DARK_MUTED = (44, 37, 30), (20, 17, 13), PAPER, '#B8AC9A'


def stage():
    # A dark warm stage, so the paper-colored app screen reads as the phone and not as more background.
    im = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        k = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * k) for a, b in zip(STAGE_TOP, STAGE_BOTTOM)))
    return im


def phone_body(im, x, y, w, h):
    # Shadow, then a dark body with a thin rim, sized so the screen sits inside it.
    from PIL import ImageFilter
    b = 16
    shadow = Image.new('L', (W, H), 0)
    ImageDraw.Draw(shadow).rounded_rectangle([x - b, y - b + 24, x + w + b, y + h + b + 24], 62, fill=170)
    shadow = shadow.filter(ImageFilter.GaussianBlur(36))
    im.paste((0, 0, 0), (0, 0), shadow)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([x - b, y - b, x + w + b, y + h + b], 62, fill='#0B0A08', outline='#5A5045', width=3)


def phone_rect(kind):
    ph = PHONE_H if kind != 'split' else 880
    pw = round(ph * 1206 / 2622 / 2) * 2
    return (W - pw - 220, (H - ph) // 2, pw, ph) if kind != 'split' else (W - pw - 120, (H - ph) // 2 + 30, pw, ph)


def make_phone_bg(seg, path):
    im = stage()
    phone_body(im, *phone_rect('phone'))
    d = ImageDraw.Draw(im)
    f = font(SERIF, 84)
    lines = seg['caption'].split('\n')
    y = H / 2 - len(lines) * f.size * 1.18 / 2
    draw_lines(d, seg['caption'], 150, y, f, ON_DARK)
    im.save(path)


def make_split_bg(seg, path, still):
    im = stage()
    phone_body(im, *phone_rect('split'))
    shot = Image.open(f'{RAW}/{still}').convert('RGB')
    sw = 1180
    shot = shot.resize((sw, int(shot.height * sw / shot.width)))
    mask = Image.new('L', shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, shot.width, shot.height], 18, fill=255)
    top = (H - shot.height) // 2 + 30
    im.paste(shot, (90, top), mask)
    d = ImageDraw.Draw(im)
    d.text((90, top - 80), seg['caption'], font=font(SERIF, 56), fill=ON_DARK)
    im.save(path)


def make_mcp_bg(seg, path):
    im = stage()
    phone_body(im, *phone_rect('phone'))
    d = ImageDraw.Draw(im)
    d.text((150, 170), seg['caption'], font=font(SERIF, 84), fill=ON_DARK)
    d.text((150, 290), 'Claude, or any agent that connects over MCP.', font=font(SANS, 34), fill=ON_DARK_MUTED)
    c = seg['call']
    box = [150, 400, 1140, 820]
    d.rounded_rectangle(box, 28, fill='#0E0C0A', outline='#4A4238', width=2)
    mono, small = font(SANS, 30), font(SANS, 26)
    x, y = box[0] + 44, box[1] + 40
    d.text((x, y), 'Your agent  ·  SoulWrite MCP', font=small, fill='#B8AC9A')
    y += 64
    d.text((x, y), f"{c['tool']}  {c['where']}", font=font(SERIF, 44), fill=PAPER)
    y += 80
    d.text((x, y), 'intent', font=small, fill='#B8AC9A')
    d.text((x, y + 36), c['intent'], font=mono, fill=PAPER)
    y += 120
    d.text((x, y), 'result', font=small, fill='#B8AC9A')
    d.text((x, y + 36), c['result'], font=mono, fill='#E0B865')
    im.save(path)


def make_cursor(path):
    # A macOS-style arrow, drawn at 2x and scaled down for clean edges.
    im = Image.new('RGBA', (96, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    arrow = [(6, 6), (6, 100), (30, 78), (46, 116), (62, 108), (46, 72), (80, 72)]
    d.polygon(arrow, fill='white')
    d.line(arrow + [arrow[0]], fill='black', width=6, joint='curve')
    im.resize((48, 64), Image.LANCZOS).save(path)


def make_ring(path):
    im = Image.new('RGBA', (80, 80), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([4, 4, 76, 76], outline=(224, 184, 101, 255), width=6)
    d.ellipse([22, 22, 58, 58], fill=(224, 184, 101, 120))
    im.save(path)


def make_caption(text, path):
    f = font(SERIF, 64)
    probe = ImageDraw.Draw(Image.new('RGBA', (1, 1)))
    tw = int(probe.textlength(text, font=f))
    im = Image.new('RGBA', (tw + 80, 120), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, im.width, im.height], 24, fill=(21, 18, 14, 225))
    d.text((40, 60), text, font=f, fill=PAPER, anchor='lm')
    im.save(path)


def phone_mask(path, w, h):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], 46, fill=255)
    m.save(path)


def cut_chain(cuts, scale):
    parts, labels = [], []
    for i, (a, b, sp) in enumerate(cuts):
        # Simulator recordings only hold frames where the screen changed: make them constant rate before trimming,
        # or a cut starts at the next change instead of where it says.
        parts.append(f'[1:v]fps={FPS},trim=start={a}:end={b},setpts=(PTS-STARTPTS)/{sp},fps={FPS},{scale},setsar=1[c{i}]')
        labels.append(f'[c{i}]')
    parts.append(f'{"".join(labels)}concat=n={len(cuts)}:v=1:a=0[clip]')
    return ';'.join(parts)


def footage_secs(cuts):
    return sum((b - a) / sp for a, b, sp in cuts)


def render_segment(i, seg, target, out):
    tmp = f'{WORK}/seg{i:02d}'
    pad = f'tpad=stop_mode=clone:stop_duration={max(0.0, target - footage_secs(seg.get("cuts", [])) + 0.1)}'
    if seg['kind'] == 'card':
        make_card(seg, f'{tmp}-card.png')
        run([FFMPEG, '-loglevel', 'error', '-y', '-loop', '1', '-t', str(target), '-i', f'{tmp}-card.png',
             '-vf', f'fps={FPS},format=yuv420p,fade=in:st=0:d=0.4', '-c:v', 'libx264', '-crf', '18', out])
        return
    src = f'{RAW}/{seg["src"]}'
    if seg['kind'] == 'screen':
        make_caption(seg['caption'], f'{tmp}-cap.png')
        cx, cy, cw = seg['crop']
        chain = cut_chain(seg['cuts'], f'crop={cw}:{cw * 9 // 16}:{cx}:{cy},scale={W}:{H}')
        filt = f'{chain};[clip]{pad}[v];[v][0:v]overlay=(W-w)/2:H-h-70,format=yuv420p[o]'
        inputs = ['-loop', '1', '-i', f'{tmp}-cap.png', '-i', src]
    elif seg['kind'] in ('phone', 'mcp'):
        (make_mcp_bg if seg['kind'] == 'mcp' else make_phone_bg)(seg, f'{tmp}-bg.png')
        pw = round(PHONE_H * 1206 / 2622 / 2) * 2
        phone_mask(f'{tmp}-mask.png', pw, PHONE_H)
        chain = cut_chain(seg['cuts'], f'scale={pw}:{PHONE_H}')
        inputs = ['-loop', '1', '-i', f'{tmp}-bg.png', '-i', src, '-loop', '1', '-i', f'{tmp}-mask.png']
        if seg.get('end_still'):
            # The settled screen, captured right after the recording stopped, closes the shot.
            inputs += ['-loop', '1', '-t', '2', '-i', f'{RAW}/{seg["end_still"]}']
            chain = chain.replace('[clip]', '[clip0]') + f';[3:v]fps={FPS},scale={pw}:{PHONE_H},setsar=1[still];[clip0][still]concat=n=2:v=1:a=0[clip]'
        px, py = W - pw - 220, (H - PHONE_H) // 2
        filt = (f'{chain};[clip]{pad},format=rgba[p];[2:v]format=gray[m];[p][m]alphamerge[pm];'
                f'[0:v][pm]overlay={px}:{py}:shortest=1,format=yuv420p[o]')
        if seg.get('cursor'):
            c = seg['cursor']
            k = pw / 1206  # recording pixels to on-screen pixels
            (x1, y1), (x2, y2) = [(px + a * k, py + b * k) for a, b in (c['frm'], c['to'])]
            make_cursor(f'{tmp}-cursor.png')
            make_ring(f'{tmp}-ring.png')
            n = inputs.count('-i')
            inputs += ['-loop', '1', '-i', f'{tmp}-cursor.png', '-loop', '1', '-i', f'{tmp}-ring.png']
            e = f"(st(0,clip((t-{c['t0']})/{c['t1'] - c['t0']},0,1))*0+ld(0)*ld(0)*(3-2*ld(0)))"
            # The cursor tip is its top-left pixel; the ring is centred on the tip.
            filt = filt.replace(',format=yuv420p[o]', '[v0]')
            filt += (f";[v0][{n}:v]overlay=x='{x1}+({x2 - x1})*{e}':y='{y1}+({y2 - y1})*{e}'"
                     f":enable='between(t,{c['t0'] - 0.3},{c['hide']})'[v1]"
                     f";[{n + 1}:v]format=rgba,fade=in:st={c['click']}:d=0.08:alpha=1,fade=out:st={c['click'] + 0.12}:d=0.35:alpha=1[rg]"
                     f";[v1][rg]overlay={x2 - 40}:{y2 - 40}:enable='between(t,{c['click']},{c['click'] + 0.5})',format=yuv420p[o]")
    else:  # split: laptop still swaps from before to after while the phone plays
        make_split_bg(seg, f'{tmp}-bg1.png', seg['before'])
        make_split_bg(seg, f'{tmp}-bg2.png', seg['after'])
        ph = 880
        pw = round(ph * 1206 / 2622 / 2) * 2
        phone_mask(f'{tmp}-mask.png', pw, ph)
        chain = cut_chain(seg['cuts'], f'scale={pw}:{ph}')
        filt = (f'{chain};[clip]{pad},format=rgba[p];[3:v]format=gray[m];[p][m]alphamerge[pm];'
                f"[0:v][1:v]overlay=0:0:enable='gte(t,{seg['switch']})'[bg];"
                f'[bg][pm]overlay={W - pw - 120}:{(H - ph) // 2 + 30}:shortest=1,format=yuv420p[o]')
        inputs = ['-loop', '1', '-i', f'{tmp}-bg1.png', '-loop', '1', '-i', f'{tmp}-bg2.png', '-i', src,
                  '-loop', '1', '-i', f'{tmp}-mask.png']
        filt = filt.replace('[1:v]fps', '[2:v]fps')
    run([FFMPEG, '-loglevel', 'error', '-y', *inputs, '-filter_complex', filt, '-map', '[o]', '-t', str(target),
         '-r', str(FPS), '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', out])


def main():
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    stills = '--stills' in sys.argv
    plan, t = [], 0.0
    global EDL
    EDL = [seg for seg in EDL if not seg.get('optional') or vo_file(seg['vo'])]
    for i, seg in enumerate(EDL):
        vo = vo_file(seg['vo'])
        vo_len = probe_secs(vo) if vo else 0.0
        if vo and seg['kind'] in ('phone', 'mcp', 'screen') and seg.get('fit', True):
            # Fit the footage to the read: a shot ends about 1.2s after its line, playing up to 3x faster.
            have, want = footage_secs(seg['cuts']), vo_len + 1.2
            if have > want:
                k = min(3.0, have / want)
                seg['cuts'] = [(a, b, sp * k) for a, b, sp in seg['cuts']]
        base = seg.get('secs') or footage_secs(seg['cuts']) + (2 if seg.get('end_still') else 0)
        vo_at = seg.get('vo_at', 0.0)
        target = round(max(base, vo_at + vo_len + (1.2 if vo_at else 0.6)), 2)
        plan.append(dict(i=i, vo=vo, start=round(t, 2), secs=target, vo_at=vo_at))
        t += target
    print(json.dumps([dict(seg=p['i'], start=p['start'], secs=p['secs'], vo=os.path.basename(p['vo']) if p['vo'] else None) for p in plan], indent=1))
    print(f'total {t:.1f}s')

    files = []
    for p, seg in zip(plan, EDL):
        out = f'{WORK}/seg{p["i"]:02d}.mp4'
        render_segment(p['i'], seg, p['secs'], out)
        files.append(out)
        if stills:
            os.makedirs(f'{WORK}/stills', exist_ok=True)
            run([FFMPEG, '-loglevel', 'error', '-y', '-ss', str(p['secs'] * 0.6), '-i', out, '-frames:v', '1',
                 '-vf', 'scale=960:-2', f'{WORK}/stills/seg{p["i"]:02d}.png'])
    if stills:
        return

    with open(f'{WORK}/list.txt', 'w') as fh:
        fh.writelines(f"file '{f}'\n" for f in files)
    silent = f'{WORK}/video.mp4'
    run([FFMPEG, '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{WORK}/list.txt', '-c', 'copy', silent])

    # Audio: each VO line at its segment start, music under it.
    inputs, filters, mix = ['-i', silent], [], []
    n = 1
    for p in plan:
        if p['vo']:
            inputs += ['-i', p['vo']]
            ms = int((p['start'] + p['vo_at'] + 0.25) * 1000)
            filters.append(f'[{n}:a]aresample=48000,adelay={ms}|{ms},volume=1.0[v{n}]')
            mix.append(f'[v{n}]')
            n += 1
    music = next(iter(sorted(glob.glob(f'{MUSIC}/*.mp3') + glob.glob(f'{MUSIC}/*.m4a') + glob.glob(f'{MUSIC}/*.wav'))), None)
    final = f'{OUT}/soulwrite-launch.mp4'
    if not mix and not music:
        os.replace(silent, final)
    else:
        if mix:
            filters.append(f'{"".join(mix)}amix=inputs={len(mix)}:normalize=0[vo]')
        if music:
            inputs += ['-i', music]
            # The track's first kick (MUSIC_DROP seconds in) lands on the wordmark card; the soft intro plays under Gemini.
            card = next(p['start'] for p, sg in zip(plan, EDL) if sg.get('card') == 'wordmark')
            lead = max(0.0, card - MUSIC_DROP)
            ms = int(lead * 1000)
            filters.append(f'[{n}:a]aresample=48000,adelay={ms}|{ms},atrim=0:{t},volume=0.28,'
                           f'afade=out:st={max(0, t - 2.5)}:d=2.5[mu]')
            if mix:
                filters.append('[vo]asplit[vo1][vo2];[mu][vo2]sidechaincompress=threshold=0.03:ratio=6:release=400[duck];[vo1][duck]amix=inputs=2:normalize=0[a]')
            else:
                filters.append('[mu]anull[a]')
        else:
            filters.append('[vo]anull[a]')
        audio = f'{WORK}/audio.wav'
        run([FFMPEG, '-loglevel', 'error', '-y', *inputs, '-filter_complex', ';'.join(filters), '-map', '[a]',
             '-t', str(t), '-vn', audio])
        run([FFMPEG, '-loglevel', 'error', '-y', '-i', silent, '-i', audio, '-map', '0:v', '-map', '1:a',
             '-af', 'loudnorm=I=-14:TP=-1:LRA=11,aresample=48000',
             '-c:v', 'copy', '-c:a', 'aac', '-ac', '2', '-b:a', '160k', final])
    print('wrote', final)


if __name__ == '__main__':
    main()
