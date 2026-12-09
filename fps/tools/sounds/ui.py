#!/usr/bin/env python3
"""The placeholder interface sounds of the menus (`assets/audio/ui/`), made by synthesis: short, quiet, mono 16-bit 44.1 kHz WAV files, nothing recorded and nothing taken from anywhere.

    python3 tools/sounds/ui.py

They are placeholders: replace any file with your own (same name), or point the fields of the Game Flow Config (`boot.scn`, "Interface Sounds") to other clips. Run `python3 tools/fps-kit/ensure-sidecars.py <project>` of the
engine (or open the project in the editor) to write the sidecars of new files; a file that is written again keeps its sidecar, so no reference changes.
"""
import math
import os
import struct
import wave

RATE = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'audio', 'ui')


def tone(frequency, seconds, peak, decay, attack=0.003, harmonics=((1, 1.0),)):
    """A sine (with the given harmonics) that rises in `attack` seconds, fades by `decay` (the time to fall to a third) and ends at exactly zero."""
    count = int(RATE * seconds)
    release = int(RATE * 0.004)
    total = sum(level for _, level in harmonics)
    samples = []
    for i in range(count):
        t = i / RATE
        envelope = min(t / attack, 1.0) * math.exp(-t / decay) * min((count - 1 - i) / release, 1.0)
        value = sum(level * math.sin(2 * math.pi * frequency * harmonic * t) for harmonic, level in harmonics) / total
        samples.append(value * envelope * peak)
    return samples


def silence(seconds):
    return [0.0] * int(RATE * seconds)


# One entry per file: the name says when it is heard.
SOUNDS = {
    # The focus moves (keyboard, pad) or the pointer comes onto another row: the softest of them, it is heard the most.
    'ui-move.wav': tone(1450, 0.035, 0.16, 0.010),
    # Something is chosen: two notes going up.
    'ui-confirm.wav': tone(660, 0.045, 0.26, 0.030) + tone(990, 0.085, 0.26, 0.035),
    # A step back, or a menu that closes: two notes going down.
    'ui-back.wav': tone(620, 0.045, 0.24, 0.030) + tone(415, 0.085, 0.24, 0.035),
    # A step of a slider: a tick, shorter than the move.
    'ui-slider.wav': tone(1050, 0.022, 0.15, 0.007),
    # Not possible: two low, rough pulses.
    'ui-error.wav': tone(196, 0.065, 0.28, 0.060, harmonics=((1, 1.0), (3, 0.4), (5, 0.2))) + silence(0.035) + tone(185, 0.090, 0.28, 0.060, harmonics=((1, 1.0), (3, 0.4), (5, 0.2))),
}


def write(name, samples):
    path = os.path.join(OUT, name)
    frames = b''.join(struct.pack('<h', int(round(max(-1.0, min(1.0, sample)) * 32767))) for sample in samples)
    with wave.open(path, 'wb') as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(frames)
    print(f'{name}: {len(samples) / RATE * 1000:.0f} ms, peak {max(abs(s) for s in samples):.2f}')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, samples in SOUNDS.items():
        write(name, samples)
