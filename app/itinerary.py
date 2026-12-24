"""Turn itinerary pages into reviewable images. Never use them as shots."""
from pathlib import Path
import re
import subprocess as sp
from tempfile import TemporaryDirectory
from uuid import uuid4

from PIL import Image, ImageOps
from services import check, Problem

MAX_PAGES = 24
MAX_SIZE = 25*1024*1024


def pdf_pages(path):
    try:
        info = sp.check_output(["pdfinfo",path],stderr=sp.DEVNULL,timeout=15)
        match = re.search(rb"^Pages:\s+(\d+)",info,re.M)
        check(match and int(match[1]),"未找到可阅读的页面。")
        count = int(match[1])
        check(count<=MAX_PAGES,"这份 PDF 超过 24 页，请只导入需要的页面。")
        prefix = path.parent/"sheet"
        sp.run(["pdftoppm","-scale-to","1800","-png",path,prefix],check=True,
               stdout=sp.DEVNULL,stderr=sp.DEVNULL,timeout=100)
        pages = sorted(path.parent.glob("sheet-*.png"),key=lambda p:int(p.stem.split("-")[-1]))
        check(len(pages)==count,"部分页面读取失败，未加入本次行程。")
        return pages
    except FileNotFoundError:
        raise Problem("未找到本机 PDF 阅读工具，可粘贴截图或文字。") from None
    except sp.SubprocessError:
        raise Problem("PDF 无法打开或已加密，可粘贴截图或文字。") from None


def import_trip(folder, stream, count):
    check(0<count<=MAX_SIZE,"单个行程文件请控制在 25 MB 内。")
    with TemporaryDirectory(dir=folder) as tmp:
        raw=stream.read(count)
        check(len(raw)==count,"行程文件传输中断。")
        path=Path(tmp)/"input"
        path.write_bytes(raw)
        pdf=raw.startswith(b"%PDF-")
        pages=pdf_pages(path) if pdf else [path]
        results=[]
        for n,p in enumerate(pages,1):
            try:
                with Image.open(p,formats=["JPEG","PNG","WEBP"]) as image:
                    check(image.width*image.height<=32000000,"截图过大，请分段粘贴。")
                    im=ImageOps.exif_transpose(image).convert("RGBA")
                    im.thumbnail((2048,2048))
                    white=Image.new("RGB",im.size,"white")
                    white.paste(im,mask=im.getchannel("A"))
                    code=uuid4().hex
                    white.save(Path(tmp)/(code+".jpg"),quality=90)
                    results.append(dict(id=code,label=f"PDF 第 {n} 页" if pdf else "行程图片"))
            except (OSError,Image.DecompressionBombError):
                raise Problem("请导入 PDF 或 PNG、JPEG、WebP 行程图片。") from None
        for entry in results:
            name=entry["id"]+".jpg"
            (Path(tmp)/name).rename(folder/name)
        return results


def references(folder, data):
    ids=data.get("pages",[])
    check(isinstance(ids,list) and len(ids)<=MAX_PAGES,"一次最多使用 24 页行程。")
    for code in ids:
        check(isinstance(code,str) and re.fullmatch("[a-f0-9]{32}",code)
              and (folder/(code+".jpg")).is_file(),"行程附件不存在，请重新导入。")
    return ids
