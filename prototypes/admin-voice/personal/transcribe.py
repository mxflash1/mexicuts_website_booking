"""Private utterances, signed 16-bit mono PCM at 16 kHz, entirely in memory."""
import sys
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("base.en", device="cpu", compute_type="int8",
                     local_files_only=True, cpu_threads=4)

def transcribe(pcm):
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    if len(audio) < 3200 or np.max(np.abs(audio)) < 0.005:
        return ""
    segments, _ = model.transcribe(audio, language="en", beam_size=2, vad_filter=True,
                               condition_on_previous_text=False,
                               initial_prompt="Jarvis, open Obsidian on my MacBook Air. Calculator, Safari, Chrome, TextEdit, Mexi Sites, Mexi Study, Mexi Cuts Editor, Barber Hub, Build Log, Balsa Bridge, Football Duels, Spotify Battles and Verity.",
                               vad_parameters={"min_silence_duration_ms": 550})
    return " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.65)


# One bounded, length-prefixed request at a time. EOF when the helper exits.
import json
while True:
    header = sys.stdin.buffer.read(4)
    if len(header) != 4:
        break
    size = int.from_bytes(header, "little")
    if size > 32 * 32000:
        break
    pcm = sys.stdin.buffer.read(size)
    if len(pcm) != size:
        break
    try:
        print(json.dumps({"text": transcribe(pcm)}), flush=True)
    except Exception:
        print(json.dumps({"error": True}), flush=True)
    finally:
        del pcm
