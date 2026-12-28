"""Local creative preview workbench. Serve only known assets and pages."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
from urllib.parse import urlsplit
import webbrowser

import director
import itinerary
import media
from services import Codex, Problem, check

HERE = Path(__file__).resolve().parent
RECORDS = HERE.parent / "本机记录"
ID = "[0-9a-f]{32}"


class Desk:
    def __init__(self, folder, codex):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True,exist_ok=True,mode=0o700)
        self.pages = self.folder/"itinerary"
        self.pages.mkdir(mode=0o700,exist_ok=True)
        self.codex = codex
        self.busy = threading.Lock()
        self.progress = director.Progress()

    def status(self):
        versions = []
        files = self.folder.glob("*/preview.json")
        for p in sorted(files,key=lambda f:f.stat().st_mtime,reverse=True)[:20]:
            try:
                version=json.loads(p.read_text())
                choice=p.parent/"choice.txt"
                if choice.is_file():
                    version["choice"]=choice.read_text()
                decision=p.parent/"decision.txt"
                if decision.is_file():
                    version["decision"]=decision.read_text()
                versions.append(version)
            except (ValueError,OSError):
                continue
        return dict(versions=versions, drafts=director.drafts(self.folder),
                    efforts=list(director.EFFORTS), codex=dict(loggedIn=self.codex.logged_in()),
                    director=True, studio=True)

    def action(self, op, d):
        check(isinstance(d,dict))
        if op in ("scripts","direct"):
            check(d.get("via")=="codex" and d.get("consent") is True,
                  "请先确认本次要生成的内容。")
            try:
                if op=="scripts":
                    return director.scripts(self.folder,d,self.codex,self.progress)
                return director.render(self.folder,d,self.codex,self.progress)
            finally:
                self.progress.finish()
        if op=="decision":
            code,answer = d.get("id"),d.get("decision")
            check(isinstance(code,str) and re.fullmatch(ID,code)
                  and answer in ("采用","暂不采用"))
            folder = self.folder/code
            check((folder/"preview.json").is_file() and json.loads((folder/"preview.json").read_text()).get("director"))
            (folder/"decision.txt").write_text(answer)
            return dict(decision=answer)
        if op=="feedback":
            code,answer=d.get("id",""),d.get("answer")
            check(isinstance(code,str) and re.fullmatch(ID,code) and answer in ("可以补拍","不方便补拍"))
            folder=self.folder/code
            check((folder/"preview.json").exists())
            (folder/"choice.txt").write_text(answer)
            return dict(choice=answer)
        raise Problem("工作台不支持这项操作。")


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def headers_for(self, status, mime, length, extra=None):
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(length))
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
        self.send_header("Cross-Origin-Resource-Policy","same-origin")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Cache-Control","no-store")
        for k,v in (extra or {}).items():
            self.send_header(k,v)
        self.end_headers()

    def reply(self, value, status=200):
        raw = json.dumps(value,ensure_ascii=False).encode()
        self.headers_for(status,"application/json; charset=utf-8",len(raw))
        self.wfile.write(raw)

    def file(self, path, mime):
        check(path.is_file() and not path.is_symlink(),"文件不可用。")
        size = path.stat().st_size
        start,end = 0,size-1
        extra = {"Accept-Ranges":"bytes"}
        rng = self.headers.get("Range")
        if rng:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)",rng)
            if match:
                a,b = match.groups()
                start = int(a) if a else max(0,size-int(b or 0))
                end = min(end,int(b)) if a and b else end
            if not match or not 0<=start<=end<size:
                self.headers_for(416,mime,0,{"Content-Range":f"bytes */{size}"})
                return
            extra["Content-Range"]=f"bytes {start}-{end}/{size}"
        count = end-start+1
        self.headers_for(206 if rng else 200,mime,count,extra)
        if self.command=="HEAD":
            return
        with path.open("rb") as f:
            f.seek(start)
            while count:
                chunk = f.read(min(128*1024,count))
                if not chunk:
                    break
                self.wfile.write(chunk)
                count -= len(chunk)

    def get(self, path):
        desk = self.server.desk
        if path=="/status":
            return self.reply(desk.status())
        if path=="/progress":
            return self.reply(desk.progress.status())
        if path in ("/","/desk.js","/desk.css","/favicon.svg"):
            return self.file(HERE/(path[1:] or "index.html"),
                             {"/":"text/html; charset=utf-8","/desk.js":"text/javascript; charset=utf-8",
                              "/desk.css":"text/css; charset=utf-8","/favicon.svg":"image/svg+xml"}[path])
        match = re.fullmatch(f"/draft-cover/({ID})/([0-2])",path)
        if match:
            code,idx = match.groups()
            return self.file(desk.folder/"drafts"/code/f"cover_{idx}.jpg","image/jpeg")
        match = re.fullmatch(f"/(page|movie)/({ID})",path)
        if match:
            part,code = match.groups()
            if part=="page":
                return self.file(desk.pages/(code+".jpg"),"image/jpeg")
            if part=="movie":
                return self.file(desk.folder/code/"movie.mp4","video/mp4")
        fmatch = re.fullmatch(f"/frame/({ID})/([0-3])",path)
        if fmatch:
            code,idx = fmatch.groups()
            return self.file(media.strip_frame(desk.folder,code,int(idx)),"image/jpeg")
        amatch = re.fullmatch(f"/asset/({ID})",path)
        if amatch:
            p,meta = media.asset(desk.folder,amatch.group(1))
            return self.file(p,"image/png" if meta["kind"]=="image" else "video/mp4")
        self.reply(dict(error="找不到文件。"),404)

    def dispatch(self):
        host = f"127.0.0.1:{self.server.server_port}"
        try:
            check(self.headers.get("Host")==host and self.headers.get("Sec-Fetch-Site","none") in ("none","same-origin"),
                  "请从本机页面打开。")
            path = urlsplit(self.path).path
            if self.command!="POST":
                return self.get(path)
            check(self.headers.get("Origin")=="http://"+host and self.headers.get("X-Aftertrip")=="1",
                  "仅接受本机页面操作。")
            length = int(self.headers.get("Content-Length","0"))
            desk = self.server.desk
            if path=="/itinerary":
                return self.reply(itinerary.import_trip(desk.pages,self.rfile,length))
            if path=="/import":
                return self.reply(media.ingest(desk.folder,self.rfile,length))
            check(0<length<=65536 and self.headers.get_content_type()=="application/json")
            d = json.loads(self.rfile.read(length))
            check(desk.busy.acquire(False),"还有操作进行中，请稍后再试。")
            try:
                result = desk.action(path[1:],d)
            finally:
                desk.busy.release()
            self.reply(result)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Problem as e:
            self.reply(dict(error=str(e)),400)
        except (subprocess.SubprocessError,ValueError):
            self.reply(dict(error="文件或内容无法处理。请检查素材格式、时长和选段。"),400)
        except Exception:
            self.reply(dict(error="操作未完成。请检查素材或本地存储。"),500)

    do_GET = do_HEAD = do_POST = dispatch


def server(folder, codex, port):
    httpd = ThreadingHTTPServer(("127.0.0.1",port),Handler)
    httpd.desk = Desk(folder,codex)
    httpd.handle_error = lambda *args: None
    return httpd


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8774)
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    try:
        httpd = server(RECORDS, Codex(), args.port)
    except OSError:
        sys.exit("未能启动工作台。请检查本机记录目录是否可用，或端口是否已被占用。")
    url = f"http://127.0.0.1:{httpd.server_port}/"
    print("Aftertrip  " + url, flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
