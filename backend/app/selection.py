import io
import math

from PIL import Image, ImageChops, ImageOps

from app.removal import remove_background


def select_foreground(image_content: bytes, rectangle: tuple[float, float, float, float]) -> bytes:
    with Image.open(io.BytesIO(image_content)) as image:
        source = ImageOps.exif_transpose(image).convert("RGBA")

    image_width, image_height = source.size
    x, y, width, height = rectangle
    left = max(0, min(image_width - 1, math.floor(x * image_width)))
    top = max(0, min(image_height - 1, math.floor(y * image_height)))
    right = max(left + 1, min(image_width, math.ceil((x + width) * image_width)))
    bottom = max(top + 1, min(image_height, math.ceil((y + height) * image_height)))
    crop = source.crop((left, top, right, bottom))

    model_input = io.BytesIO()
    crop.convert("RGB").save(model_input, format="PNG")
    model_result = remove_background(model_input.getvalue())

    with Image.open(io.BytesIO(model_result)) as model_image:
        if "A" not in model_image.getbands():
            raise RuntimeError("Het segmentatiemodel heeft geen transparant masker teruggegeven.")
        mask = model_image.convert("RGBA")
        if mask.size == (crop.height, crop.width) and crop.width != crop.height:
            mask = mask.transpose(Image.Transpose.ROTATE_270)
        if mask.size != crop.size:
            raise RuntimeError("De afmetingen van het segmentatiemasker komen niet overeen met de selectie.")
        crop_mask = mask.getchannel("A")

    full_mask = Image.new("L", source.size, 0)
    full_mask.paste(crop_mask, (left, top))
    source.putalpha(ImageChops.multiply(full_mask, source.getchannel("A")))

    output = io.BytesIO()
    source.save(output, format="PNG")
    return output.getvalue()
