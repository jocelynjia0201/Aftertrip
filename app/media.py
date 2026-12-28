"""Local imports, clip bounds and video checks for creative previews."""
import json
import math
from pathlib import Path
import shutil
import subprocess as sp
import tempfile
import uuid

from PIL import Image, ImageOps

from services import Problem, check

LIMIT = 2 * 1024**3


def uid():
    return uuid.uuid4().hex


def number(value, lo, hi):
    check(type(value) in (int, float) and lo <= value <= hi, "选段时间超出范围。")
    return float(value)


def run(*args):
    return sp.check_output(["ffmpeg", "-nostdin", "-v", "error", "-xerror", *args],
                           stderr=sp.DEVNULL, timeout=100)


def source(path, seek=0):
    return ["-ss", str(seek), "-protocol_whitelist", "file", "-f", "mov", "-i", path]


def probe(path):
    raw = sp.check_output(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
                           "-show_entries", "stream=codec_type,width,height,duration:stream_side_data=rotation",
                           "-of", "json", path], stderr=sp.DEVNULL, timeout=15)
    streams = json.loads(raw)["streams"]
    video = next((s for s in streams if s["codec_type"] == "video"), None)
    check(video, "找不到视频画面。")
    w,h = video["width"],video["height"]
    check(0 < w*h <= 36000000, "视频尺寸不支持。")
    if any(d.get("rotation",0) % 180 for d in video.get("side_data_list", [])):
        w,h = h,w
    duration = float(video.get("duration", 0))
    check(.6 <= duration <= 14400, "视频至少需要 0.6 秒，最多 4 小时。")
    return dict(kind="video", duration=duration, vertical=h>w,
                audio=any(s["codec_type"]=="audio" for s in streams))


def ingest(folder, stream, count, origin="本机导入"):
    check(0 < count <= LIMIT, "每份素材上限 2 GB。")
    check(shutil.disk_usage(folder).free > count + 512*1024**2, "磁盘空间不足，请为本机副本和合成留出空间。")
    original_size = count
    code = uid()
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        temp = Path(temp)
        path = temp/"data"
        with path.open("wb") as dest:
            while count:
                chunk = stream.read(min(count, 1024*1024))
                check(chunk, "文件传输中断。")
                dest.write(chunk)
                count -= len(chunk)
        with path.open("rb") as f:
            header = f.read(12)
        if header[4:8] in (b"ftyp", b"moov", b"mdat", b"wide"):
            meta = probe(path)
            run(*source(path), "-frames:v","1","-an","-f","null","-")
        else:
            check(original_size <= 512*1024**2, "图片上限 512 MB。")
            try:
                with Image.open(path, formats=["PNG","JPEG","WEBP"]) as image:
                    check(image.width*image.height <= 32000000 and not getattr(image,"is_animated",False),
                          "请使用 3200 万像素以内的静图。")
                    clean = ImageOps.exif_transpose(image).convert("RGB")
                    clean.thumbnail((4096,4096))
                    clean.info.clear()
                    clean.save(temp/"frame.png")
                    meta = dict(kind="image", vertical=clean.height>clean.width, duration=0, audio=False)
                (temp/"frame.png").replace(path)
            except (OSError, Image.DecompressionBombError):
                raise Problem("请选择 MP4、MOV 视频，或 PNG、JPEG、WebP 图片。") from None
        meta.update(id=code, origin=origin)
        (temp/"info.json").write_text(json.dumps(meta,ensure_ascii=False))
        temp.rename(folder/code)
    return meta


def asset(folder, code):
    check(isinstance(code,str) and len(code)==32 and all(x in "0123456789abcdef" for x in code),
          "请选择素材。")
    base = folder/code
    check((base/"info.json").is_file(), "这份素材已不可用，请重新导入。")
    return base/"data", json.loads((base/"info.json").read_text())


def strip_frame(folder, code, idx):
    check(idx in (0, 1, 2, 3), "找不到画面。")
    path, meta = asset(folder, code)
    check(path.is_file() and not path.is_symlink(), "素材不可用。")
    cache = folder/code/f"strip_{idx}.jpg"
    if cache.is_file():
        return cache
    tmp = folder/code/f"strip_{idx}.{uid()[:8]}.jpg"
    try:
        if meta["kind"] == "image":
            with Image.open(path) as image:
                im = ImageOps.exif_transpose(image).convert("RGB")
                im.thumbnail((480, 480))
                im.save(tmp, "JPEG", quality=82)
        else:
            dur = max(0.6, float(meta.get("duration") or 0.6))
            ratios = (0.12, 0.37, 0.63, 0.86)
            at = max(0.0, min(dur - 0.1, dur * ratios[idx]))
            run(*source(path, round(at, 3)), "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", "-an", tmp)
        tmp.replace(cache)
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
    return cache


def segment(folder, spec):
    path, meta = asset(folder, spec.get("source"))
    check(meta["kind"]=="video")
    start = number(spec.get("start"),0,meta["duration"])
    end = number(spec.get("end"),start+.6,min(start+12,meta["duration"]+.001))
    return path, meta, start, end


def inspect_movie(path):
    tracks = json.loads(sp.check_output([
        'ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_type,duration,nb_frames,width,height,sample_rate:format=duration',
        '-of', 'json', path]))
    streams = {s['codec_type']: s for s in tracks['streams']}
    if not {'video', 'audio'} <= streams.keys():
        raise ValueError('交付片缺画面或声音')
    video, audio = streams['video'], streams['audio']
    duration = float(video['duration'])
    if not math.isfinite(duration) or duration <= 0 or abs(duration - float(audio['duration'])) > .12:
        raise ValueError('成片声画长度不符')
    sp.run(['ffmpeg', '-v', 'error', '-nostdin', '-xerror', '-i', path,
                    '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'], check=True)
    return dict(duration=duration, video=video, audio=audio)
