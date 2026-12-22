"""
Pulls plain text out of a .pptx, one entry per slide, in slide order.

A .pptx is a zip of XML parts — slide text lives in ppt/slides/slideN.xml as
a sequence of <a:t> runs. No OOXML parser needed: a regex over <a:t>...</a:t>
is enough to get the words on the slide, which is all chunking.py needs.
Same approach as the TypeScript side used (src/lib/rag/pptx-extract.ts, now
removed in favor of this file) — just stdlib zipfile instead of jszip.
"""

import re
import zipfile
from dataclasses import dataclass

_SLIDE_NAME_RE = re.compile(r"^ppt/slides/slide(\d+)\.xml$")
_RUN_RE = re.compile(r"<a:t>([^<]*)</a:t>")

_ENTITIES = (
    ("&amp;", "&"),
    ("&lt;", "<"),
    ("&gt;", ">"),
    ("&quot;", '"'),
    ("&apos;", "'"),
)


@dataclass
class SlideText:
    slide_number: int
    raw_text: str


def _decode_xml_entities(s: str) -> str:
    for entity, char in _ENTITIES:
        s = s.replace(entity, char)
    return s


def _slide_number_of(name: str) -> int:
    m = _SLIDE_NAME_RE.match(name)
    return int(m.group(1)) if m else 0


def extract_slide_texts(pptx_path: str) -> list[SlideText]:
    with zipfile.ZipFile(pptx_path) as zf:
        slide_names = sorted(
            (n for n in zf.namelist() if _SLIDE_NAME_RE.match(n)),
            key=_slide_number_of,
        )
        slides: list[SlideText] = []
        for name in slide_names:
            xml = zf.read(name).decode("utf-8")
            runs = [_decode_xml_entities(m) for m in _RUN_RE.findall(xml)]
            # Each <a:t> run is one text fragment within a paragraph; join on
            # newline so the heuristics in chunking.py (title length, line
            # count) stay meaningful.
            raw_text = "\n".join(runs)
            if raw_text.strip():
                slides.append(SlideText(_slide_number_of(name), raw_text))
        return slides


def deck_title_from_slides(slides: list[SlideText], fallback: str) -> str:
    """Deck title: the title placeholder text of slide 1, falling back to the filename."""
    if not slides:
        return fallback
    first_line = slides[0].raw_text.split("\n")[0].strip()
    if first_line and len(first_line) < 120:
        return first_line
    return fallback
