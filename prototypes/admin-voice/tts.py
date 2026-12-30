"""Persistent local Kokoro worker. JSON lines in, base64 PCM WAV out."""
import base64
import io
import json
import os
import sys
from pathlib import Path

import soundfile as sf
from kokoro_onnx import Kokoro

folder = Path(os.environ.get('MEXICUTS_VOICE_DATA', Path.home() / '.local/share/mexicuts-voice'))
model = Kokoro(str(folder / 'models/kokoro-v1.0.onnx'), str(folder / 'models/voices-v1.0.bin'))
jarvis = 0.75 * model.get_voice_style('bm_george') + 0.25 * model.get_voice_style('bm_fable')
print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    try:
        request = json.loads(line)
        text = request['text']
        if not isinstance(text, str) or not text.strip() or len(text) > 2500:
            raise ValueError('Speech text must contain 1 to 2500 characters.')
        if request.get('personal'):
            audio, rate = model.create(text, voice=jarvis, speed=0.98, lang='en-gb',
                                       sentence_pause=0.32, clause_pause=0.12)
        else:
            audio, rate = model.create(text, voice='af_heart', speed=1.0, lang='en-us')
        output = io.BytesIO()
        sf.write(output, audio, rate, format='WAV', subtype='PCM_16')
        print(json.dumps({'id': request['id'], 'audio': base64.b64encode(output.getvalue()).decode()}), flush=True)
    except Exception:
        print(json.dumps({'id': request.get('id') if isinstance(request, dict) else None, 'error': 'Local voice could not generate audio.'}), flush=True)
