"""The academy lesson videos' voice (REQ-154): each scene's words read aloud, for web/scripts/academy-videos.mjs.

    python scripts/academy-voice.py --model <kokoro-v1.0.onnx> --voices <voices-v1.0.bin> [--voice af_heart] [--speed 1.0]

Kokoro-82M (open weights, Apache 2.0, the investor video's voice af_heart) through ONNX Runtime on the CPU: no API, no
key, no cost. Reads one JSON request a line on stdin: {"out": "<file>.wav", "intro": 2.0, "pause": 0.6, "says": ["..."]},
and answers one JSON line: {"durations": [seconds a scene]}. The WAV (24 kHz mono) is the intro's silence, then each
scene's voice followed by the pause, so scene n starts at intro + the durations before it: the same timeline the video
is drawn with (src/features/academy/video.ts timeline).
"""
import argparse
import json
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

ap = argparse.ArgumentParser()
ap.add_argument('--model', required=True)
ap.add_argument('--voices', required=True)
ap.add_argument('--voice', default='af_heart')
ap.add_argument('--speed', type=float, default=1.0)
a = ap.parse_args()
k = Kokoro(a.model, a.voices)
RATE = 24000


def trim(x, floor=0.01):
    # the silence the model leaves at both ends, so the pause between scenes is the one we set
    idx = np.flatnonzero(np.abs(x) > floor)
    return x[max(0, idx[0] - 240):idx[-1] + 240] if idx.size else x[:0]


print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    if not line.strip():
        continue
    req = json.loads(line)
    parts = [np.zeros(int(RATE * req['intro']), dtype=np.float32)]
    durations = []
    for say in req['says']:
        voice = np.zeros(0, dtype=np.float32)
        if say.strip():
            audio, sr = k.create(say, voice=a.voice, speed=a.speed, lang='en-us')
            assert sr == RATE, f'sample rate {sr}'
            voice = trim(np.asarray(audio, dtype=np.float32))
        pad = np.zeros(int(RATE * req['pause']), dtype=np.float32)
        parts += [voice, pad]
        durations.append(round((voice.size + pad.size) / RATE, 3))
    sf.write(req['out'], np.concatenate(parts), RATE, subtype='PCM_16')
    print(json.dumps({'durations': durations}), flush=True)
