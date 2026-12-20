import asyncio
import io
import unittest
from unittest.mock import patch

from PIL import Image, ImageChops
from starlette.datastructures import UploadFile

from app.main import apply_mask, normalize_image_orientation, remove_background_endpoint


def make_oriented_jpeg() -> bytes:
    image = Image.new("RGB", (4, 2), (220, 30, 40))
    exif = Image.Exif()
    exif[274] = 8
    output = io.BytesIO()
    image.save(output, format="JPEG", exif=exif)
    return output.getvalue()


class ImageOrientationTests(unittest.TestCase):
    def test_normalize_image_applies_exif_orientation_and_removes_metadata(self) -> None:
        normalized, size = normalize_image_orientation(make_oriented_jpeg())

        self.assertEqual(size, (2, 4))
        with Image.open(io.BytesIO(normalized)) as image:
            self.assertEqual(image.format, "PNG")
            self.assertEqual(image.size, (2, 4))
            self.assertIsNone(image.getexif().get(274))

    def test_mask_is_applied_in_display_orientation(self) -> None:
        mask = Image.new("RGBA", (2, 4), (255, 255, 255, 0))
        mask.putpixel((0, 0), (255, 255, 255, 255))
        mask_bytes = io.BytesIO()
        mask.save(mask_bytes, format="PNG")

        result = apply_mask(make_oriented_jpeg(), mask_bytes.getvalue())

        with Image.open(io.BytesIO(result)) as image:
            self.assertEqual(image.size, (2, 4))
            self.assertEqual(image.getchannel("A").getpixel((0, 0)), 255)
            self.assertEqual(image.getchannel("A").getpixel((1, 3)), 0)

    def test_remove_endpoint_sends_normalized_image_to_model(self) -> None:
        image_bytes = make_oriented_jpeg()

        def fake_remove_background(content: bytes) -> bytes:
            with Image.open(io.BytesIO(content)) as image:
                self.assertEqual(image.format, "PNG")
                self.assertEqual(image.size, (2, 4))
                self.assertIsNone(image.getexif().get(274))
            return content

        upload = UploadFile(filename="oriented.jpg", file=io.BytesIO(image_bytes))
        with patch("app.removal.remove_background", side_effect=fake_remove_background):
            response = asyncio.run(remove_background_endpoint(upload))

        self.assertEqual(response.status_code, 200)
        with Image.open(io.BytesIO(response.body)) as image:
            self.assertEqual(image.size, (2, 4))

    def test_remove_endpoint_corrects_quarter_turned_model_output(self) -> None:
        image_bytes = make_oriented_jpeg()
        normalized, expected_size = normalize_image_orientation(image_bytes)
        with Image.open(io.BytesIO(normalized)) as image:
            rotated = image.transpose(Image.Transpose.ROTATE_90)
            rotated_bytes = io.BytesIO()
            rotated.save(rotated_bytes, format="PNG")

        upload = UploadFile(filename="oriented.jpg", file=io.BytesIO(image_bytes))
        with patch("app.removal.remove_background", return_value=rotated_bytes.getvalue()):
            response = asyncio.run(remove_background_endpoint(upload))

        self.assertEqual(response.status_code, 200)
        with Image.open(io.BytesIO(normalized)) as expected, Image.open(io.BytesIO(response.body)) as actual:
            self.assertEqual(actual.size, expected_size)
            self.assertIsNone(ImageChops.difference(expected, actual).getbbox())
