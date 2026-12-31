"""Read selected WordprocessingML parts only. Never extract or fetch relationships."""

from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
from xml.etree import ElementTree as ET
import re

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MAX_BYTES = 5 * 1024 * 1024


def part(z, name, limit):
    info = z.getinfo("word/" + name + ".xml")
    if info.file_size > limit or info.compress_type not in (ZIP_STORED, ZIP_DEFLATED):
        raise ValueError
    raw = z.read(info)
    if b"\x00" in raw or b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
        raise ValueError
    return ET.fromstring(raw)


def value(node, path, default=""):
    elem = node.find("/".join(W + i for i in path.split("/")))
    return elem.get(W + "val", default) if elem is not None else default


def read_lists(z):
    if "word/numbering.xml" not in z.namelist():
        return {}
    root = part(z, "numbering", 1024 * 1024)
    formats = {}
    for abstract in root.findall(W + "abstractNum"):
        for level in abstract.findall(W + "lvl"):
            formats[abstract.get(W + "abstractNumId"), level.get(W + "ilvl")] = value(
                level, "numFmt"
            )
    return {
        n.get(W + "numId"): value(n, "abstractNumId") for n in root.findall(W + "num")
    }, formats


def paragraph(p, lists):
    style = value(p, "pPr/pStyle").replace(" ", "").lower()
    heading = re.fullmatch(r"(?:heading|标题)([1-9])", style)
    level = (
        1
        if style in ("title", "标题")
        else min(3, int(heading[1]))
        if heading
        else None
    )
    num = value(p, "pPr/numPr/numId")
    kind = None
    if num and num != "0" and lists:
        ids, formats = lists
        fmt = formats.get((ids.get(num), value(p, "pPr/numPr/ilvl", "0")))
        kind = "bulletList" if fmt == "bullet" else "orderedList"
    elif style.startswith("listbullet"):
        kind = "bulletList"
    elif style.startswith("listnumber"):
        kind = "orderedList"
    content = []
    for run in p.iter(W + "r"):
        marks = []
        for tag, mark in [
            ("b", "bold"),
            ("i", "italic"),
            ("u", "underline"),
            ("strike", "strike"),
        ]:
            prop = run.find(W + "rPr/" + W + tag)
            if prop is not None and prop.get(W + "val", "1") not in (
                "0",
                "off",
                "false",
                "none",
            ):
                marks.append({"type": mark})
        for item in run:
            if item.tag in (W + "br", W + "cr"):
                content.append({"type": "hardBreak"})
            elif item.tag in (W + "t", W + "tab"):
                text = "\t" if item.tag == W + "tab" else item.text
                if text:
                    content.append({"type": "text", "text": text, "marks": marks})
    block = {"type": "paragraph", "content": content}
    if level and not kind:
        block.update(type="heading", attrs={"level": level})
    return block, kind


def convert(data):
    with ZipFile(BytesIO(data)) as z:
        if (
            len(z.infolist()) > 2000
            or "[Content_Types].xml" not in z.namelist()
            or "word/vbaProject.bin" in z.namelist()
        ):
            raise ValueError
        root = part(z, "document", 6 * 1024 * 1024)
        body = root.find(W + "body")
        if root.tag != W + "document" or body is None:
            raise ValueError
        lists = read_lists(z)
        blocks = []
        total = 0
        for index, p in enumerate(body.iter(W + "p")):
            if index >= 2500:
                raise ValueError
            block, kind = paragraph(p, lists)
            total += sum(len(t.get("text", "")) for t in block["content"])
            if total > 200000:
                raise ValueError
            if kind:
                if not blocks or blocks[-1]["type"] != kind:
                    blocks.append({"type": kind, "content": []})
                blocks[-1]["content"].append({"type": "listItem", "content": [block]})
            else:
                blocks.append(block)
        if not total:
            raise ValueError
        return {"type": "doc", "content": blocks}
