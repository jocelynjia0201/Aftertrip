"""Restrict each job to its inputs and collect validated local previews."""
import json
import os
from pathlib import Path
import stat
import subprocess

import media
from services import check, Problem


def permissions(*readable):
    # Never grant a whole home directory or the project as a readable root.
    python = Path.home()/".cache/codex-runtimes/codex-primary-runtime/dependencies/python"
    rules = {":minimal":"read", ":workspace_roots":"write", "/opt/homebrew/Cellar":"read",
             "/opt/homebrew/opt":"read", "/opt/homebrew/bin":"read", str(python):"read"}
    rules.update({str(path):"read" for path in readable})
    filesystem = ",".join(json.dumps(path)+"="+json.dumps(mode) for path,mode in rules.items())
    return ["-c",'default_permissions="previs"',"-c","permissions.previs.filesystem={"+filesystem+"}",
            "-c","permissions.previs.network.enabled=false","-c",'approval_policy="never"']


def artifact(path, limit):
    # Check the opened file itself. A generated link or pipe must never point outside the job.
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as f:
            info = os.fstat(fd)
            check(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<info.st_size<=limit,
                  "制作文件类型或大小异常。")
            data = f.read(limit+1)
            check(len(data)==info.st_size,"制作文件仍在变化。")
            return data
    except OSError:
        raise Problem("没有收到完整的预演、制作程序和检查说明。") from None


def collect(root, stage, *, report, duration_limit):
    try:
        check(isinstance(report,dict) and all(isinstance(report.get(k),str) and
              0<len(report[k].strip())<=1200 for k in ("method","review")), "制作说明不完整。")
        if (root/"make.py").exists():
            program = artifact(root/"make.py",1024**2).decode()
            # Archive as inert text. Never execute generated code outside Codex.
            (stage/"制作程序.txt").write_text(program)
        raw = stage/"candidate.mp4"
        raw.write_bytes(artifact(root/"movie.mp4",duration_limit*4*1024**2))
        meta = media.probe(raw)
        check(meta["audio"] and 1<=meta["duration"]<=duration_limit,f"预演需有声画两轨，时长 1 到 {duration_limit} 秒。")
        movie = stage/"movie.mp4"
        media.run(*media.source(raw),"-t",str(duration_limit),"-map","0:v:0","-map","0:a:0",
                  "-map_metadata","-1","-map_chapters","-1","-vf",
                  "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                  "-pix_fmt","yuv420p","-c:v","libx264","-crf","16","-preset","veryfast",
                  "-c:a","aac","-movflags","+faststart",movie)
        raw.unlink()
        seconds = media.inspect_movie(movie)["duration"]
        cut = report.get("cut")
        if cut is not None:
            check(type(cut) in (int,float) and 0<cut<seconds,"请检查预演的实际切点。")
        return dict(seconds=seconds,cut=cut,method=report["method"],review=report["review"])
    except (ValueError,KeyError,subprocess.SubprocessError):
        raise Problem("制作说明或影片未通过检查，没有保存失败版本。") from None
