import io
import unittest
import zipfile
from unittest.mock import patch

from PIL import Image, ImageDraw
from pillow_heif import from_pillow

from app.conversion import convert_batch
from app.main import validate_image
from app.selection import select_foreground


def png_bytes(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


class WorkspaceToolTests(unittest.TestCase):
    def test_smart_select_uses_ai_mask_for_grayscale_image(self) -> None:
        image = Image.new("L", (120, 100), 0)
        ImageDraw.Draw(image).rectangle((40, 30, 80, 70), fill=255)
        mask_size = (84, 80)

        def segment_crop(content: bytes) -> bytes:
            with Image.open(io.BytesIO(content)) as crop:
                self.assertEqual(crop.size, mask_size)
            mask = Image.new("RGBA", mask_size, (255, 0, 0, 0))
            ImageDraw.Draw(mask).rectangle((22, 20, 62, 60), fill=(255, 0, 0, 255))
            return png_bytes(mask)

        with patch("app.selection.remove_background", side_effect=segment_crop):
            result = select_foreground(png_bytes(image), (0.15, 0.1, 0.7, 0.8))

        with Image.open(io.BytesIO(result)) as cutout:
            alpha = cutout.getchannel("A")
            self.assertGreater(alpha.getpixel((60, 50)), 240)
            self.assertLess(alpha.getpixel((5, 5)), 15)
            self.assertLess(alpha.getpixel((25, 25)), 15)

    def test_grayscale_preserves_image_dimensions_and_gray_values(self) -> None:
        image = Image.new("RGB", (2, 1))
        image.putpixel((0, 0), (255, 0, 0))
        image.putpixel((1, 0), (0, 0, 255))

        content, media_type, filename = convert_batch(
            [("colors.png", png_bytes(image))],
            "png",
            "combined",
            True,
        )

        self.assertEqual(media_type, "image/png")
        self.assertEqual(filename, "colors.png")
        with Image.open(io.BytesIO(content)) as result:
            self.assertEqual(result.size, (2, 1))
            self.assertEqual(result.mode, "L")
            self.assertGreater(result.getpixel((0, 0)), result.getpixel((1, 0)))

    def test_heif_images_convert_to_jpeg(self) -> None:
        heif = io.BytesIO()
        from_pillow(Image.new("RGB", (12, 9), (200, 80, 20))).save(heif, quality=80)
        validate_image(heif.getvalue(), {"JPEG", "PNG", "WEBP", "HEIF", "HEIC"})

        content, media_type, filename = convert_batch(
            [("photo.heic", heif.getvalue())],
            "jpg",
            "combined",
            False,
        )

        self.assertEqual(media_type, "image/jpeg")
        self.assertEqual(filename, "photo.jpg")
        with Image.open(io.BytesIO(content)) as result:
            self.assertEqual(result.format, "JPEG")
            self.assertEqual(result.size, (12, 9))

    def test_pdf_batch_can_be_combined_or_downloaded_separately(self) -> None:
        files = [
            ("one.png", png_bytes(Image.new("RGB", (8, 8), "red"))),
            ("two.png", png_bytes(Image.new("RGB", (8, 8), "blue"))),
        ]

        combined, combined_type, combined_name = convert_batch(files, "pdf", "combined", False)
        separate, separate_type, separate_name = convert_batch(files, "pdf", "separate", False)

        self.assertEqual((combined_type, combined_name), ("application/pdf", "PBG-fotos.pdf"))
        self.assertTrue(combined.startswith(b"%PDF"))
        self.assertEqual((separate_type, separate_name), ("application/zip", "PBG-conversie.zip"))
        with zipfile.ZipFile(io.BytesIO(separate)) as archive:
            self.assertEqual(len(archive.namelist()), 2)
            self.assertTrue(all(archive.read(name).startswith(b"%PDF") for name in archive.namelist()))
