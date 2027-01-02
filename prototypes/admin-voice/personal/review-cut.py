"""Render one private alternative from the owner's Jan04 motion project."""
import hashlib
import os
from pathlib import Path
import subprocess as sp
import sys
import tempfile

motion = Path.home() / "Desktop/mexicuts/Local Motion"
source = motion / "Jan04"
os.environ["PATH"] = str(Path.home() / ".local/bin") + ":/usr/bin:/bin"
index = int(sys.argv[1])
day, hook, frames = [
    ("Monday", ["A #1 means 1 mm,", "right?"], 558),
    ("Wednesday", ["A minute of heat", "has to be worse."], 678),
    ("Friday", ["All those hairs", "look grey to me."], 624),
][index]
output = Path(sys.argv[2]).resolve()
assets = source / day

def ff(*args, **options):
    sp.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", *args], check=True, **options)

# Copy only the reviewed renderer code into an isolated scratch folder. No
# generated code, user paths, posting scripts or Studio registration scripts.
with tempfile.TemporaryDirectory() as scratch:
    work = Path(scratch) / "render"
    work.mkdir()
    os.chdir(work)
    for name, digest in [
        ("hooks.py", "3100a299cfea2599e9693e4fed1902bfa62bf9dfe9cbf86cb9e39e0f5fd67a4a"),
        ("layout.py", "cdcd57b621cf048ffe651b51fe43cd984ed5a25bf92c3167e31ab22add979005"),
        ("../Edge-v5/hook.py", "d9f36f1841677ee6536545719e11837f6771d3b3943b9a6a093ad2e9291f04b2"),
    ]:
        data = (source / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Motion template changed")
        Path(name).parent.mkdir(exist_ok=True)
        Path(name).write_bytes(data)
    Path(day).mkdir()
    (Path(day) / "picture.mp4").symlink_to(assets / "picture.mp4")
    script = Path("hooks.py")
    script.write_text(script.read_text().replace("def setup(j):", f"examples[{index}]={hook!r}\ndef setup(j):"))
    with sp.Popen([sys.executable, "hooks.py", str(index)], stdout=sp.PIPE) as render:
        ff("-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1080x1920", "-r", "30", "-i", "-",
           "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709",
           "-color_primaries", "bt709", "-color_trc", "bt709", "-c:v", "libx264", "-preset", "veryfast",
           "-crf", "16", "-maxrate", "19M", "-bufsize", "38M", "-threads", "5", "opening.mp4", stdin=render.stdout)
        if render.wait():
            raise RuntimeError("Opening render failed")
    Path("tail.mp4").symlink_to(assets / "tail.mp4")
    Path("join.txt").write_text("file opening.mp4\nfile tail.mp4\n")
    ff("-f", "concat", "-i", "join.txt", "-i", assets / "mix-v2.wav", "-map", "0:v", "-map", "1:a",
       "-c:v", "copy", "-c:a", "aac", "-b:a", "224k", "-movflags", "faststart", output)
    result = sp.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                              "stream=nb_frames", "-of", "csv=p=0", output], text=True)
    if int(result.strip()) != frames:
        raise ValueError("Incomplete video")
    ff("-i", output, "-map", "0:v", "-map", "0:a", "-f", "null", "-")
    ff("-ss", "1", "-i", output, "-frames:v", "1", output.with_name("Cover.jpg"))
