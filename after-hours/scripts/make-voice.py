#!/usr/bin/env python3
"""Render the entity's intro monologue (public/assets/voice/intro.mp3 + intro.json).

Speech comes from Kokoro-82M (Apache-2.0, https://github.com/thewh1teagle/kokoro-onnx),
then ffmpeg (rubberband) drops it ~5 semitones with formants shifted, stacks a
saturated sub-octave "second throat" and a faint dry whisper on top.

    python3 -m venv .venv && .venv/bin/pip install kokoro-onnx soundfile
    # model files from the kokoro-onnx GitHub release "model-files-v1.0":
    #   kokoro-v1.0.int8.onnx  voices-v1.0.bin
    .venv/bin/python scripts/make-voice.py <dir-with-model-files>
"""
import json, os, subprocess, sys, tempfile
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

MODEL_DIR = sys.argv[1] if len(sys.argv) > 1 else '.'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public', 'assets', 'voice')
VOICE, LANG, SPEED = 'bm_george', 'en-gb', 0.9

# (subtitle line, [(phrase, pause-after-seconds), ...])
SCRIPT = [
    ("You stayed late. Again.", [("You stayed late.", 0.6), ("Again.", 1.04)]),
    ("Every door out of this building is locked. The lobby opens for five keycards.",
     [("Every door out of this building is locked.", 0.4), ("The lobby opens for five keycards.", 0.88)]),
    ("They are hidden on every floor. Find them. Carry them down to the lobby. Floor one.",
     [("They are hidden on every floor.", 0.36), ("Find them.", 0.32), ("Carry them down to the lobby.", 0.28), ("Floor one.", 0.96)]),
    ("When the lights stop humming... I am close.", [("When the lights stop humming,", 0.64), ("I am close.", 1.04)]),
    ("Hide under a desk. Inside a locker. Hold your breath. And turn off your light.",
     [("Hide under a desk.", 0.24), ("Inside a locker.", 0.36), ("Hold your breath.", 0.36), ("And turn off your light.", 0.8)]),
    ("I hear you when you run. I see you when you shine.", [("I hear you when you run.", 0.32), ("I see you when you shine.", 0.96)]),
    ("The break room is safe... Mostly.", [("The break room is safe.", 0.72), ("Mostly.", 1.12)]),
    ("Now... get back to work.", [("Now.", 0.72), ("Get back to work.", 1.2)]),
]

def main():
    k = Kokoro(os.path.join(MODEL_DIR, 'kokoro-v1.0.int8.onnx'), os.path.join(MODEL_DIR, 'voices-v1.0.bin'))
    sr = 24000
    lead = 0.6
    parts = [np.zeros(int(sr * lead), np.float32)]
    t = lead
    cues = []
    for text, phrases in SCRIPT:
        start = t
        words = []
        for ph, pause in phrases:
            a, _ = k.create(ph, voice=VOICE, speed=SPEED, lang=LANG)
            a = a.astype(np.float32)
            # trim model's leading/trailing silence
            nz = np.where(np.abs(a) > 0.01)[0]
            if len(nz): a = a[max(0, nz[0] - 240): nz[-1] + 480]
            words.append({'t': round(t - start, 3), 'text': ph})
            parts.append(a); t += len(a) / sr
            parts.append(np.zeros(int(sr * pause), np.float32)); t += pause
        cues.append({'start': round(start, 3), 'end': round(t, 3), 'text': text, 'phrases': words})
    raw = np.concatenate(parts)
    raw /= max(1e-6, np.abs(raw).max()) / 0.8
    with tempfile.TemporaryDirectory() as td:
        rp = os.path.join(td, 'raw.wav'); sf.write(rp, raw, sr)
        wp = os.path.join(td, 'mix.wav')
        fc = (
            '[0:a]asplit=3[a][b][c];'
            '[a]rubberband=pitch=0.74:formant=shifted:transients=smooth,equalizer=f=110:t=q:w=1.1:g=5[l1];'
            '[b]rubberband=pitch=0.5:formant=shifted:transients=smooth,vibrato=f=5.5:d=0.12,'
            "aeval='tanh(3.2*val(0))/1.4',lowpass=f=1300,volume=0.55[l2];"
            '[c]highpass=f=2600,adelay=22,volume=0.11[l3];'
            '[l1][l2][l3]amix=inputs=3:normalize=0,lowpass=f=7000,'
            'acompressor=threshold=-20dB:ratio=3:attack=8:release=180,alimiter=limit=0.89[out]'
        )
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', rp, '-filter_complex', fc, '-map', '[out]', wp], check=True)
        mix, _ = sf.read(wp, dtype='float32')
        if mix.ndim > 1: mix = mix.mean(axis=1)
        mix = mix * (0.9 / max(1e-6, float(np.abs(mix).max())))
        sf.write(wp, mix, sr)
        os.makedirs(OUT, exist_ok=True)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wp, '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '64k',
                        os.path.join(OUT, 'intro.mp3')], check=True)
    # 30 Hz loudness envelope (drives the entity's head + the room lights while it talks)
    hop = sr // 30
    env = [float(np.sqrt(np.mean(mix[i:i + hop] ** 2))) for i in range(0, len(mix), hop)]
    m = max(env) or 1
    env = [round(min(1, e / m * 1.25), 3) for e in env]
    meta = {'duration': round(len(mix) / sr, 3), 'rate': 30, 'envelope': env, 'cues': cues, 'voice': VOICE}
    with open(os.path.join(OUT, 'intro.json'), 'w') as f: json.dump(meta, f, separators=(',', ':'))
    print('intro', meta['duration'], 's,', len(cues), 'cues')

if __name__ == '__main__':
    main()
