import io
import re
import zipfile
from pathlib import Path

from PIL import Image, ImageOps


def _open_image(content: bytes, grayscale: bool) -> Image.Image:
    with Image.open(io.BytesIO(content)) as image:
        converted = ImageOps.exif_transpose(image).copy()
    has_alpha = "A" in converted.getbands() or "transparency" in converted.info
    if grayscale:
        alpha = converted.convert("RGBA").getchannel("A") if has_alpha else None
        converted = ImageOps.grayscale(converted)
        if alpha is not None:
            converted = converted.convert("RGBA")
            converted.putalpha(alpha)
    elif has_alpha:
        converted = converted.convert("RGBA")
    else:
        converted = converted.convert("RGB")
    return converted


def _rgb_on_white(image: Image.Image) -> Image.Image:
    if "A" not in image.getbands():
        return image.convert("RGB")
    background = Image.new("RGB", image.size, "white")
    foreground = image.convert("RGBA")
    background.paste(foreground, mask=foreground.getchannel("A"))
    return background


def _encode_image(image: Image.Image, output_format: str) -> bytes:
    output = io.BytesIO()
    if output_format == "jpg":
        image = _rgb_on_white(image)
        image.save(output, format="JPEG", quality=92, optimize=True)
    elif output_format == "png":
        image.save(output, format="PNG", optimize=True)
    elif output_format == "pdf":
        _rgb_on_white(image).save(output, format="PDF", resolution=150.0)
    else:
        raise ValueError("Kies PNG, JPG of PDF als uitvoerformaat.")
    return output.getvalue()


def _safe_stem(filename: str) -> str:
    stem = Path(filename.replace("\\", "/")).stem
    return re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip(".-_") or "afbeelding"


def _zip_outputs(outputs: list[tuple[str, bytes]]) -> bytes:
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zip_file:
        for name, content in outputs:
            zip_file.writestr(name, content)
    return archive.getvalue()


def convert_batch(
    files: list[tuple[str, bytes]],
    output_format: str,
    pdf_mode: str,
    grayscale: bool,
) -> tuple[bytes, str, str]:
    if output_format not in {"png", "jpg", "pdf"}:
        raise ValueError("Kies PNG, JPG of PDF als uitvoerformaat.")
    if pdf_mode not in {"combined", "separate"}:
        raise ValueError("Kies een geldige PDF-uitvoer.")
    if not files:
        raise ValueError("Voeg eerst een of meer foto's toe.")

    extension = "jpg" if output_format == "jpg" else output_format
    if output_format == "pdf" and pdf_mode == "combined":
        images = [_rgb_on_white(_open_image(content, grayscale)) for _, content in files]
        output = io.BytesIO()
        images[0].save(
            output,
            format="PDF",
            save_all=True,
            append_images=images[1:],
            resolution=150.0,
        )
        return output.getvalue(), "application/pdf", "PBG-fotos.pdf"

    outputs = []
    for index, (filename, content) in enumerate(files, start=1):
        image = _open_image(content, grayscale)
        encoded = _encode_image(image, output_format)
        outputs.append((f"{index:02d}-{_safe_stem(filename)}.{extension}", encoded))

    if len(outputs) == 1 and not (output_format == "pdf" and pdf_mode == "separate"):
        return outputs[0][1], {
            "jpg": "image/jpeg",
            "png": "image/png",
            "pdf": "application/pdf",
        }[output_format], outputs[0][0].split("-", 1)[1]

    return _zip_outputs(outputs), "application/zip", "PBG-conversie.zip"
