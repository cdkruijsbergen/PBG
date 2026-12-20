import asyncio
import io
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw
from starlette.datastructures import UploadFile

from app.main import preview_endpoint
from app.removal import _create_session
from app.upscaling import upscale_image
from app.vectorization import vectorize_image


def image_bytes(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


class DressCieToolTests(unittest.TestCase):
    def test_background_model_uses_half_of_up_to_six_logical_cpus(self) -> None:
        with (
            patch("app.removal.os.cpu_count", return_value=20),
            patch("app.removal.ort.SessionOptions") as session_options,
            patch("app.removal.new_session") as new_session,
        ):
            _create_session()

        self.assertEqual(session_options.return_value.intra_op_num_threads, 6)
        self.assertEqual(session_options.return_value.inter_op_num_threads, 1)
        new_session.assert_called_once_with("u2net", sess_opts=session_options.return_value)

    def test_preview_includes_oriented_source_dimensions(self) -> None:
        image = Image.new("RGB", (37, 19), "white")
        upload = UploadFile(filename="logo.png", file=io.BytesIO(image_bytes(image)))

        response = asyncio.run(preview_endpoint(upload))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["X-Image-Width"], "37")
        self.assertEqual(response.headers["X-Image-Height"], "19")

    def test_upscale_targets_300_dpi_print_width_and_preserves_alpha(self) -> None:
        image = Image.new("RGBA", (100, 50), (0, 0, 0, 0))
        ImageDraw.Draw(image).rectangle((50, 0, 99, 49), fill=(200, 30, 20, 255))

        content, media_type = upscale_image(image_bytes(image), 2.54, "tiff", "lanczos")

        self.assertEqual(media_type, "image/tiff")
        with Image.open(io.BytesIO(content)) as result:
            self.assertEqual(result.format, "TIFF")
            self.assertEqual(result.size, (300, 150))
            self.assertEqual(result.mode, "RGBA")
            self.assertEqual(result.getpixel((20, 75))[3], 0)
            self.assertEqual(result.getpixel((250, 75))[3], 255)
            self.assertAlmostEqual(result.info["dpi"][0], 300, delta=1)

    def test_ai_upscale_is_optional_and_resizes_to_requested_print_size(self) -> None:
        image = Image.new("RGB", (100, 50), "red")

        with patch("app.upscaling._ai_upscale", return_value=image.resize((400, 200))) as ai_upscale:
            content, media_type = upscale_image(image_bytes(image), 2.54, "jpg", "ai")

        self.assertEqual(media_type, "image/jpeg")
        ai_upscale.assert_called_once()
        with Image.open(io.BytesIO(content)) as result:
            self.assertEqual(result.format, "JPEG")
            self.assertEqual(result.size, (300, 150))
            self.assertAlmostEqual(result.info["dpi"][0], 300, delta=1)

    def test_upscale_rejects_output_over_low_memory_pixel_limit(self) -> None:
        image = Image.new("RGB", (100, 100), "red")

        with self.assertRaisesRegex(ValueError, "afdrukmaat is te groot"):
            upscale_image(image_bytes(image), 80, "tiff", "lanczos")

    def test_vector_outputs_are_path_based_svg_pdf_and_eps(self) -> None:
        image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        draw.ellipse((8, 8, 56, 56), fill=(220, 20, 35, 255))
        draw.rectangle((24, 24, 40, 40), fill=(25, 55, 190, 255))
        source = image_bytes(image)

        svg, svg_type = vectorize_image(source, "svg")
        pdf, pdf_type = vectorize_image(source, "pdf")
        eps, eps_type = vectorize_image(source, "eps")

        self.assertEqual(svg_type, "image/svg+xml")
        self.assertIn(b"<path", svg)
        self.assertNotIn(b"<image", svg)
        self.assertEqual((pdf_type, pdf[:5]), ("application/pdf", b"%PDF-"))
        self.assertNotIn(b"/Subtype /Image", pdf)
        self.assertEqual(eps_type, "application/postscript")
        self.assertTrue(eps.startswith(b"%!PS-Adobe-3.0 EPSF-3.0"))
