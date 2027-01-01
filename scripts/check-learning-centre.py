"""Run from the project root with ffprobe on PATH."""
import json, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
root = Path("public-site/learn")
lessons = json.loads((root/"catalogue.js").read_text(encoding="utf8").strip().split("=",1)[1].rstrip(";"))
keys = {row[0] for row in lessons}
assert len(keys)==len(lessons) and {k[0] for k in keys}==set("0123456")
assert all(len(row)==5 and all(row) for row in lessons)
def check(path):
    streams = json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",path]))["streams"]
    assert sorted(s["codec_name"] for s in streams)==["aac","h264"], path
    v=next(s for s in streams if s["codec_name"]=="h264")
    assert (v["width"],v["height"])==((720,1280) if path.stem.endswith("-m") else (1280,720)),path
    assert all(abs(float(s["duration"])-17)<.25 for s in streams),path
paths=[root/"media"/f"{k}-{mode}.mp4" for k in keys for mode in "md"]
with ThreadPoolExecutor(4) as pool:
    list(pool.map(check,paths))
print(len(keys),"guides,",len(paths),"media files passed")
