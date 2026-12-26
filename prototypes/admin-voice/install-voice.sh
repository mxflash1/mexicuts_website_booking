#!/bin/sh
set -eu
voice_data="${MEXICUTS_VOICE_DATA:-$HOME/.local/share/mexicuts-voice}"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
mkdir -p "$voice_data/models"
python3 -m venv "$voice_data/bootstrap"
"$voice_data/bootstrap/bin/pip" install --no-cache-dir uv==0.13.12
"$voice_data/bootstrap/bin/uv" venv --python 3.12 "$voice_data/venv"
"$voice_data/bootstrap/bin/uv" pip install --python "$voice_data/venv/bin/python" --no-cache -r "$script_dir/requirements-tts.txt"
base=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1
curl -fL --retry 2 "$base/kokoro-v1.0.onnx" -o "$voice_data/models/kokoro-v1.0.onnx"
curl -fL --retry 2 "$base/voices-v1.0.bin" -o "$voice_data/models/voices-v1.0.bin"
(cd "$voice_data/models" && printf '%s\n' 'beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a  kokoro-v1.0.onnx' 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d  voices-v1.0.bin' | shasum -a 256 -c -)
printf '%s\n' 'Kokoro installed. Start the local MexiCuts voice server.'
