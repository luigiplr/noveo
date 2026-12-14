# The share card's text, as Geist outlines shaped by HarfBuzz, dropped into card.svg.
# Outlines make the PNG the same on every machine: no rasterizer has to find Geist.
# Run through scripts/og-image.mjs, which supplies fonttools and uharfbuzz with uvx.
#   python card.py <geist.woff2> <geist-mono.woff2> <card.svg>  → the finished SVG on stdout
import sys
import uharfbuzz as hb
from io import BytesIO
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

SANS, MONO, TEMPLATE = sys.argv[1:4]


def instance(path, weight):
    """A static TTF at one weight of the variable woff2 the app ships (@fontsource-variable)."""
    font = instantiateVariableFont(TTFont(path), {"wght": weight})
    font.flavor = None
    out = BytesIO()
    font.save(out)
    data = out.getvalue()
    return hb.Font(hb.Face(data)), TTFont(BytesIO(data))


FONTS = {"sans-400": instance(SANS, 400), "sans-600": instance(SANS, 600), "mono-400": instance(MONO, 400)}


def shape(x, y, s, font, size, tracking=0.0):
    """The outline of `s` with its baseline starting at (x, y), and where the text ends."""
    hbfont, tt = FONTS[font]
    scale = size / tt["head"].unitsPerEm
    buf = hb.Buffer()
    buf.add_str(s)
    buf.guess_segment_properties()
    hb.shape(hbfont, buf, {"kern": True, "liga": True})
    glyphs, order = tt.getGlyphSet(), tt.getGlyphOrder()
    pen = SVGPathPen(glyphs)
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        at = (scale, 0, 0, -scale, x + pos.x_offset * scale, y - pos.y_offset * scale)
        glyphs[order[info.codepoint]].draw(TransformPen(pen, at))
        x += pos.x_advance * scale + tracking
    return pen.getCommands(), x - tracking


def text(x, y, s, font, size, fill, tracking=0.0):
    return f'<path fill="{fill}" d="{shape(x, y, s, font, size, tracking)[0]}"/>'


def text_right(right, y, s, font, size, fill, tracking=0.0):
    width = shape(0, 0, s, font, size, tracking)[1]
    return text(right - width, y, s, font, size, fill, tracking)


def pills(x, top, labels, height=40, pad=18, gap=10, size=19):
    """A row of outlined chips, each as wide as its label."""
    out = []
    for label in labels:
        d, end = shape(x + pad, top + height / 2 + size * 0.36, label, "sans-400", size, -0.1)
        w = end - x + pad
        out.append(f'<rect x="{x}" y="{top}" width="{w:.1f}" height="{height}" rx="{height / 2}" fill="#17181c" stroke="#2c2e34" stroke-width="1.5"/>')
        out.append(f'<path fill="{BODY}" d="{d}"/>')
        x += w + gap
    return out


FG, MUTED, BODY, FAINT = "#eceef1", "#7d8089", "#9a9da5", "#5d6068"
paths = [
    text(156, 112, "Noveo", "sans-600", 34, FG, -0.8),
    text_right(1120, 108, "noveo.dev", "mono-400", 22, FAINT),
    text(76, 318, "Build apps with AI.", "sans-600", 68, FG, -2.6),
    text(76, 396, "Privately, in your browser.", "sans-600", 68, MUTED, -2.6),
    text(79, 460, "Next.js apps that run on your own machine.", "sans-400", 28, BODY, -0.3),
    *pills(79, 508, ["No sign-up", "Your own model", "Open source"]),
]
sys.stdout.write(open(TEMPLATE, encoding="utf-8").read().replace("<!--TEXT-->", "\n  ".join(paths)))
