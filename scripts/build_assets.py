"""Build the web library (public/kit) from the organized Creator & Press Kit.

    python scripts/build_assets.py "D:/Starvault assets"

Images become WebP, clips become 1080p30 H.264, each with a thumbnail and a ten-frame strip.
Outputs that already exist are kept, so the script can be re-run after adding entries to catalog.py."""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
from catalog import HEROES, VIDEOS, STREAM_VIDEOS, ITEM_KIT, ITEM_TYPES, ITEM_ART, ITEM_WAS, ITEM_FIX, ITEM_PT, OLD_ITEMS

Image.MAX_IMAGE_PIXELS = None
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else 'D:/Starvault assets')
OUT = Path(__file__).resolve().parent.parent / 'public' / 'kit'
for d in ('img', 'thumb', 'video', 'strip', 'audio'): (OUT / d).mkdir(parents=True, exist_ok=True)
entries, jobs = [], []


def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
def words(s): return re.sub(r'\s+', ' ', re.sub(r'(?<=[a-z0-9])(?=[A-Z])', ' ', s.replace('_', ' '))).strip()


def image(path, id, en, pt, cat, limit, heroes=(), tags=(), trim=False, quality=86, **more):
    e = dict(id=id, type='image', cat=cat, name=en, namePt=pt, heroes=list(heroes), tags=list(tags),
             src=f'img/{id}.webp', thumb=f'thumb/{id}.webp', **more)
    entries.append(e)

    def run():
        out = OUT / e['src']
        if not out.exists():
            im = Image.open(path)
            im = im.convert('RGBA') if 'A' in im.getbands() or 'transparency' in im.info else im.convert('RGB')
            if im.mode == 'RGBA':
                lo, _ = im.getchannel('A').getextrema()
                if lo == 255:
                    im = im.convert('RGB')
                elif trim:
                    box = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
                    im = im.crop(box) if box else im
            im.thumbnail((limit, limit), Image.LANCZOS)
            t = im.copy(); t.thumbnail((320, 320), Image.LANCZOS); t.save(OUT / e['thumb'], 'WEBP', quality=78, method=6)
            im.save(out, 'WEBP', quality=quality, method=6, alpha_quality=95)
        im = Image.open(out); e['w'], e['h'] = im.size; e['alpha'] = im.mode == 'RGBA'
    jobs.append(run)


def probe(p):
    o = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', str(p)],
                       capture_output=True, text=True, check=True)
    j = json.loads(o.stdout); v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    return float(j['format']['duration']), v['width'], v['height'], any(s['codec_type'] == 'audio' for s in j['streams'])


def ff(*a): subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, a)], check=True, stdin=subprocess.DEVNULL)


def video(path, id, en, pt, cat, heroes=(), tags=()):
    e = dict(id=id, type='video', cat=cat, name=en, namePt=pt, heroes=list(heroes), tags=list(tags),
             src=f'video/{id}.mp4', thumb=f'thumb/{id}.webp', strip=f'strip/{id}.webp')
    entries.append(e)

    def run():
        out = OUT / e['src']
        if not out.exists():
            tmp = out.with_suffix('.part.mp4')
            ff('-i', path, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=-2:1080:flags=lanczos,fps=30,format=yuv420p',
               '-c:v', 'libx264', '-preset', 'slower', '-crf', '27', '-maxrate', '3900k', '-bufsize', '7800k', '-g', '30',
               '-profile:v', 'high', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', tmp)
            tmp.replace(out)
        d, e['w'], e['h'], e['audio'] = probe(out); e['duration'] = round(d, 3)
        if not (OUT / e['thumb']).exists():
            ff('-ss', d * .4, '-i', out, '-frames:v', 1, '-vf', 'scale=320:-2', '-quality', 76, OUT / e['thumb'])
        if not (OUT / e['strip']).exists():
            ff('-i', out, '-an', '-vf', f'fps=10/{d},scale=160:90,tile=10x1', '-frames:v', 1, '-quality', 60, OUT / e['strip'])
        print(id, round(out.stat().st_size / 1e6, 1), 'MB', flush=True)
    return run


def files(*sub, ext=('.png', '.jpg')): return sorted(p for p in SRC.joinpath(*sub).rglob('*') if p.suffix.lower() in ext)
def count(prefix): return len([x for x in entries if x['id'].startswith(prefix)])


# heroes
for folder, (hid, hname, _) in HEROES.items():
    for p in files('05 Herois', folder):
        kind, stem = p.parent.name, p.stem
        if kind == 'Skills':
            n = words(re.sub(r'^(icon_skill|Skill_[^_]+)_', '', stem)).replace('of', ' of ').replace('  ', ' ')
            image(p, f'skill-{hid}-{slug(n)}', f'{hname}: {n}', f'{hname}: {n}', 'skill', 512, [hid], ['skill', 'ability', 'habilidade', 'icon'])
        elif kind == 'Retrato':
            image(p, f'portrait-{hid}', f'{hname}, portrait', f'{hname}, retrato', 'portrait', 640, [hid], ['portrait', 'retrato', 'icon', 'face'])
        elif kind == 'Render':
            i = count(f'render-{hid}'); s = f' {i + 1}' if i else ''
            image(p, f'render-{hid}{s.replace(" ", "-")}', f'{hname}, render{s}', f'{hname}, render{s}', 'render', 1800, [hid],
                  ['render', '3d', 'cutout', 'recorte', 'transparent'], True, 90)
        elif kind == 'Modelo 3D':
            if folder == 'Zara Lex' and stem.endswith('_6'): continue
            i = count(f'model-{hid}') + 1
            image(p, f'model-{hid}-{i}', f'{hname}, model {i}', f'{hname}, modelo {i}', 'model', 1400, [hid], ['model', 'modelo', '3d'])
        else:
            image(p, f'gear-{slug(stem)}', words(stem), words(stem), 'gear', 1400, [hid], ['weapon', 'arma', 'gear', 'equipamento'], True)
for f, hid, hn in (('Caleo/Caleo.png', 'caleo', 'Caleo'), ('Zara Lex/Zara.png', 'zara', 'Zara Lex')):
    image(SRC / '01 Key Art' / f, f'cutout-{hid}', f'{hn}, key art cutout', f'{hn}, recorte da key art', 'render', 1800, [hid],
          ['render', 'cutout', 'recorte', 'transparent', 'key art'], True, 90)

for f, hid, hn in (('Caleo/Icon_2.png', 'caleo', 'Caleo'), ('Caleo/Icon_1.png', 'kali', 'Kali')):
    image(SRC / '01 Key Art' / f, f'portrait-{hid}', f'{hn}, portrait', f'{hn}, retrato', 'portrait', 640, [hid], ['portrait', 'retrato', 'icon', 'face'])

# key art
AH = {'Apex-9': ['apex9'], 'Caleo': ['caleo'], 'Jones': ['jones'], 'Zara Lex': ['zara'], 'Early Access': ['caleo'],
      'Open Beta': ['artheya', 'jones', 'mars', 'stern', 'neiderhorn']}
KN = {'2560_1440(+Logo)': 'landscape, logo', '2560_1440(-Logo)': 'landscape', '6617_3500_Background_ZeroHero(ZeroFire)': 'empty arena',
      '6617_3500_Background_ZeroHero(withFire)': 'empty arena, fire', '1000_1400(-Logo)': 'portrait', '1000_1400(LogoUp)': 'portrait, logo on top',
      '1000_1400(Logo_Down)': 'portrait, logo below', '1870_2240': 'poster', '1870_2493(LogoDown)': 'poster, logo below',
      '3000_900(LogoCenter)': 'banner, logo', '3080_1765(LogoDown)': 'wide, logo below', 'Illustration final base': 'ultrawide',
      'Landscape_NoLogo': 'landscape, no logo', 'Portrait_1': 'portrait, logo', 'Gorilla_1920x1080': 'landscape, no logo', 'Zara_Cover': 'landscape, no logo'}
for p in files('01 Key Art'):
    g = p.relative_to(SRC / '01 Key Art').parts[0]
    if p.name in ('Caleo.png', 'Zara.png', 'Icon_1.png', 'Icon_2.png') and g in ('Caleo', 'Zara Lex'): continue
    n = f'{g}: ' + (KN.get(p.stem) or words(re.sub(r'Promo_Jones_|Gorilla_|Caleo_', '', p.stem)).lower())
    image(p, f'art-{slug(g)}-{slug(n.split(": ")[1])}', n, n, 'keyart', 2560, AH[g], ['key art', 'background', 'fundo', g.lower()])
for p in files('08 Kit de Stream - Torneio 4', 'BreakScreen', 'Background images'):
    n = words(p.stem.replace('_1920x1080', '').replace('Wip_', '').replace('_export', ' banner'))
    n = {'2': 'Kali concept', 'Illustration01': 'Valley illustration', 'Titan Arena Explorations02': 'Titan arena sketches'}.get(n, n)
    hs = [h for h in ('artheya', 'jones', 'zara', 'caleo', 'kali') if h in n.lower()]
    image(p, f'concept-{slug(n)}', f'Concept: {n}', f'Conceito: {n}', 'concept', 2400, hs, ['concept', 'background', 'fundo', 'arte'])
for p in files('04 Screenshots'):
    if 'Copia' in p.stem: continue
    n = {'4': 'Arena view'}.get(p.stem, words(re.sub(r'^Screen\d+', '', p.stem)))
    hs = [h for h in ('artheya', 'jones', 'zara', 'caleo', 'kali', 'smith', 'stern', 'mars', 'hbv', 'nemesis', 'neiderhorn', 'rsd') if h in n.lower()]
    image(p, f'shot-{slug(p.stem)}', n, n, 'screenshot', 2560, hs, ['screenshot', 'captura', 'background', 'fundo'], quality=84)
LOGO = {'Starvault_BlackLogo': ('logo-starvault-black', 'STARVAULT logo, black'), 'Starvault_MainLogo': ('logo-starvault', 'STARVAULT logo, white'),
        'Starvault_MetalLogo': ('logo-starvault-metal', 'STARVAULT logo, metal'), 'TheiaGames_BlackLogo': ('logo-theia-black', 'Theia Games logo, black'),
        'TheiaGames_WhiteLogo': ('logo-theia', 'Theia Games logo, white')}
for p in files('02 Logos'): image(p, *LOGO[p.stem], LOGO[p.stem][1], 'logo', 2000, (), ['logo', 'brand', 'marca'], True, 92)
mods = json.loads((SRC / ITEM_KIT / 'Modules.json').read_text('utf-8-sig'))
assert {m['Nam'] for m in mods} == set(ITEM_PT), 'Modules.json changed: update ITEM_PT in catalog.py'
for m in sorted(mods, key=lambda m: (list(ITEM_TYPES).index(m['Type']), m['Nam'])):
    raw, kind, desc = m['Nam'], m['Type'], m['Description'].strip()
    for x, y in ITEM_FIX.items(): desc = desc.replace(x, y)
    n, (color, kind_pt) = re.sub(r"[A-Z']+", lambda w: w[0].capitalize(), raw), ITEM_TYPES[kind]
    was = [f'item-{ITEM_WAS[raw]}'] if raw in ITEM_WAS else []
    image(SRC / ITEM_KIT / ITEM_ART.get(raw, f"{kind}/{raw.replace(chr(39), '_')}.png"), f"item-{slug(raw.replace(chr(39), ''))}", n, n, 'item', 512, (),
          ['item', 'upgrade', color, kind.lower(), kind_pt.lower(), *(w[5:].replace('-', ' ') for w in was)], **({'was': was} if was else {}),
          item=dict(kind=kind, price=m['Price'], stack=m['MaxStack'], text=desc, textPt=ITEM_PT[raw]))
for c in ('Blue', 'Green', 'Purple', 'Red', 'Yellow'):
    image(SRC / ITEM_KIT / f'Old/UpgradeSlot_{c}.png', f'item-upgrade-slot-{c.lower()}', f'Upgrade slot, {c.lower()}', f'Upgrade slot, {c.lower()}', 'item', 900, (),
          ['item', 'upgrade', c.lower()], True)
for f, (n, c) in OLD_ITEMS.items():
    image(SRC / ITEM_KIT / f'Old/{f}.png', f'item-{slug(n)}', n, n, 'olditem', 512, (), ['item', 'upgrade', c, 'old', 'antigo'])
for p in files('06 Itens, NPCs e Mapa', 'NPCs'):
    n = words(p.stem.replace('_3D', '')); image(p, f'npc-{slug(n)}', n, n, 'npc', 2400, (), ['npc', 'creep', 'titan', 'monster'], True)
image(SRC / '06 Itens, NPCs e Mapa/Mapa/STARVAULT_Map_TopView.png', 'map-top', 'Map, top view', 'Mapa visto de cima', 'npc', 2400, (), ['map', 'mapa', 'minimap'])
ST = SRC / '08 Kit de Stream - Torneio 4'
for f, i, n, pt in (
        ('BreakScreen/Assets/Stream_05_BreakScreen_Final.png', 'break', 'Break screen', 'Tela de intervalo'),
        ('Champion/Assets/Frame_Champion.png', 'champion-frame', 'Champion frame', 'Moldura de campeão'),
        ('Ending/Stream_09_Ending_Final.png', 'ending', 'Ending screen', 'Tela de encerramento'),
        ('InGame Overlay/Assets/LowerThird.png', 'lower-third', 'Lower third', 'Tarja inferior'),
        ('InGame Overlay/Assets/Stream_03_IngameOverlay_Final.png', 'ingame', 'In-game overlay', 'Overlay de partida'),
        ('Starting Soon/Assets/Stream_01_StartingSoon_Final.png', 'starting-soon', 'Starting soon', 'Começa em breve'),
        ('Team vs Team/Assets/Stream_02_TeamVSTeam_Final.png', 'team-vs-team', 'Team vs team', 'Time contra time'),
        ('Victory/Assets/Victory_RedTeam.png', 'victory-frame', 'Victory frame, red', 'Moldura de vitória, vermelha')):
    image(ST / f, f'stream-{i}', n, pt, 'stream', 2560, (), ['stream', 'overlay', 'tournament', 'torneio'], quality=90)

CAT = {'Trailers': 'trailer', 'Breakdowns de Herois': 'breakdown'}
vids = [video(SRC / '03 Videos' / d / (f + '.mp4'), i, en, pt, CAT.get(d, 'gameplay'), hs, ['gameplay', 'clip', 'footage'] + (['fpv'] if 'FPV' in en else []))
        for d, f, i, en, pt, hs in VIDEOS]
vids += [video(ST / f, i, en, pt, 'stream', (), ['stream', 'background', 'fundo', 'torneio', 'loop']) for f, i, en, pt in STREAM_VIDEOS]
ids = [e['id'] for e in entries]
assert len(ids) == len(set(ids)), sorted({i for i in ids if ids.count(i) > 1})
with ThreadPoolExecutor(8) as ex: list(ex.map(lambda j: j(), jobs))
print('images ok', len(jobs), flush=True)


def write():
    ready = [e for e in entries if 'w' in e]
    sfx = OUT / 'audio' / 'index.json'
    if sfx.exists(): ready += json.loads(sfx.read_text('utf8'))
    heroes = [dict(id=i, name=n, accent=a) for i, n, a in HEROES.values()]
    (OUT / 'manifest.json').write_text(json.dumps(dict(version=1, heroes=heroes, assets=ready), ensure_ascii=False, separators=(',', ':')), 'utf8')


write()
with ThreadPoolExecutor(3) as ex: list(ex.map(lambda j: j(), vids))
write()
print('videos ok', len(vids), '| total MB', round(sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file()) / 1e6, 1), flush=True)
