#!/usr/bin/env python3
"""Gives every Audio Source of the project's prefabs and scenes the Output (mixer channel) of its kind: Music, FX or Voice. The channels are the ones of `audio-mixer.json`.

    python3 tools/set-audio-outputs.py          # edits the files, and says what it did
    python3 tools/set-audio-outputs.py --check  # only says what is missing

The kind of a source is told by its clip: a clip under `assets/audio/voice/`, and the player's hurt cry, are Voice; the menu's music (`Menu Music`) is Music; everything else (the weapons, the
steps, the doors, the pickups) is FX. A source that already has an Output is left as it is, so the tool can be run again after a new source is added. The files are edited as text, one line added or
replaced, so that nothing else of a scene changes: the editor rewrites a scene when it saves, and it must not be open on the project while this runs.
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MIXER = json.load(open(os.path.join(ROOT, 'audio-mixer.json')))
CHANNELS = {channel['name']: channel['id'] for channel in MIXER['channels']['children']}
VOICE_NAMES = {'Player Hurt'}


def clip_paths():
    """The path of every asset by its id, from the sidecars."""
    paths = {}
    for sidecar in glob.glob(os.path.join(ROOT, 'assets', '**', '*.asset'), recursive=True):
        try:
            paths[json.load(open(sidecar))['id']] = os.path.relpath(sidecar[:-len('.asset')], ROOT).replace(os.sep, '/')
        except (ValueError, KeyError):
            pass
    return paths


def kind_of(name, clip):
    if name == 'Menu Music':
        return 'Music'
    if name in VOICE_NAMES or clip.startswith('assets/audio/voice/'):
        return 'Voice'
    return 'FX'


def edit(path, paths, check):
    lines = open(path, encoding='utf-8').read().split('\n')
    out, entity, done, i = [], '', 0, 0
    while i < len(lines):
        line = lines[i]
        match = re.match(r'^(\s*)"name": "(.*)",\s*$', line)
        if match:
            entity = match.group(2)
        if re.match(r'^\s*"\$type": "AudioSource",\s*$', line):
            # The source's own lines: from here to the end of its object (one level of braces deeper than the line with `$type`).
            indent = len(line) - len(line.lstrip())
            end = i + 1
            while end < len(lines) and not re.match(r'^\s{%d}[}\]]' % (indent - 2), lines[end]):
                end += 1
            body = lines[i:end]
            at = next((n for n, text in enumerate(body) if re.match(r'^\s*"_output":', text)), None)
            src = next((re.search(r'"_src": "([^"]*)"', text).group(1) for text in body if '"_src":' in text), '')
            current = re.search(r'"_output": "([^"]*)"', body[at]).group(1) if at is not None else ''
            if not current:
                channel = CHANNELS[kind_of(entity, paths.get(src, ''))]
                row = '%s"_output": "%s",' % (' ' * indent, channel)
                if at is not None:
                    body[at] = row
                else:
                    after = next((n for n, text in enumerate(body) if re.match(r'^\s*"_gain":', text)), 0)
                    body.insert(after + 1, row)
                done += 1
            out.extend(body)
            i = end
            continue
        out.append(line)
        i += 1
    if done and not check:
        open(path, 'w', encoding='utf-8', newline='').write('\n'.join(out))
    return done


def main():
    check = '--check' in sys.argv
    paths = clip_paths()
    total = 0
    for pattern in ('*.fab', '*.scn'):
        for path in sorted(glob.glob(os.path.join(ROOT, 'assets', '**', pattern), recursive=True)):
            count = edit(path, paths, check)
            if count:
                print('%s: %d source(s) %s' % (os.path.relpath(path, ROOT), count, 'without an Output' if check else 'given an Output'))
            total += count
    print('nothing to do' if total == 0 else '%d in all' % total)
    return 1 if check and total else 0


if __name__ == '__main__':
    sys.exit(main())
