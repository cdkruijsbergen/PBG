import io

import vtracer
from PIL import Image, ImageOps
from reportlab.graphics import renderPDF, renderPS
from svglib.svglib import svg2rlg


def vectorize_image(image_content: bytes, output_format: str) -> tuple[bytes, str]:
    if output_format not in {"svg", "pdf", "eps"}:
        raise ValueError("Kies SVG, PDF of EPS als vectoruitvoer.")

    with Image.open(io.BytesIO(image_content)) as image:
        oriented = ImageOps.exif_transpose(image)
        has_alpha = "A" in oriented.getbands() or "transparency" in oriented.info
        normalized = oriented.convert("RGBA" if has_alpha else "RGB")

    normalized_png = io.BytesIO()
    normalized.save(normalized_png, format="PNG")

    config = vtracer.Config(mode="spline", filter_speckle=2, max_colors=64, optimize=2)
    svg = config.convert_bytes(normalized_png.getvalue())
    if not svg:
        raise ValueError("Er konden geen vectorvormen uit deze afbeelding worden gehaald.")

    if output_format == "svg":
        return svg.encode("utf-8"), "image/svg+xml"

    drawing = svg2rlg(io.BytesIO(svg.encode("utf-8")))
    if drawing is None or drawing.width <= 0 or drawing.height <= 0:
        raise ValueError("De vectorpreview kon niet naar het gekozen formaat worden omgezet.")

    output = io.BytesIO()
    if output_format == "pdf":
        renderPDF.drawToFile(drawing, output)
        return output.getvalue(), "application/pdf"

    renderPS.drawToFile(drawing, output, fmt="eps")
    return output.getvalue(), "application/postscript"
