import hashlib
import io
import math
import os
import subprocess
import tempfile
import threading
import urllib.error
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from PIL import Image, ImageOps

DPI = 300
MAX_OUTPUT_PIXELS = 100_000_000
MAX_OUTPUT_DIMENSION = 30_000
MAX_AI_INPUT_PIXELS = 8_000_000
AI_SCALE = 4
AI_ARCHIVE_URL = (
    "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/"
    "realesrgan-ncnn-vulkan-20220424-windows.zip"
)
AI_ARCHIVE_SIZE = 45_474_481
AI_ARCHIVE_SHA256 = "ABC02804E17982A3BE33675E4D471E91EA374E65B70167ABC09E31ACB412802D"
AI_FILES = (
    "realesrgan-ncnn-vulkan.exe",
    "vcomp140.dll",
    "vcomp140d.dll",
    "models/realesrgan-x4plus.bin",
    "models/realesrgan-x4plus.param",
)
AI_RUNTIME_DIRECTORY = (
    Path(os.environ.get("LOCALAPPDATA", str(Path.home())))
    / "PBG"
    / "models"
    / "realesrgan-ncnn-vulkan-20220424"
)
_AI_RUNTIME_LOCK = threading.Lock()


def _normalized_image(image_content: bytes) -> Image.Image:
    with Image.open(io.BytesIO(image_content)) as image:
        oriented = ImageOps.exif_transpose(image)
        has_alpha = "A" in oriented.getbands() or "transparency" in oriented.info
        return oriented.convert("RGBA" if has_alpha else "RGB")


def _target_size(image: Image.Image, print_width_cm: float) -> tuple[int, int]:
    if not math.isfinite(print_width_cm) or print_width_cm <= 0 or print_width_cm > 1000:
        raise ValueError("De afdrukbreedte moet tussen 0 en 1000 cm liggen.")

    width = max(1, round(print_width_cm / 2.54 * DPI))
    height = max(1, round(width * image.height / image.width))
    if max(width, height) > MAX_OUTPUT_DIMENSION or width * height > MAX_OUTPUT_PIXELS:
        raise ValueError("Deze afdrukmaat is te groot. Kies een kleinere breedte.")
    return width, height


def _required_ai_paths(directory: Path) -> dict[str, Path]:
    return {
        member: directory.joinpath(*PurePosixPath(member).parts)
        for member in AI_FILES
    }


def _ai_runtime_ready(directory: Path) -> bool:
    return all(path.is_file() and path.stat().st_size > 0 for path in _required_ai_paths(directory).values())


def _ensure_ai_runtime() -> Path:
    if _ai_runtime_ready(AI_RUNTIME_DIRECTORY):
        return AI_RUNTIME_DIRECTORY / AI_FILES[0]

    with _AI_RUNTIME_LOCK:
        if _ai_runtime_ready(AI_RUNTIME_DIRECTORY):
            return AI_RUNTIME_DIRECTORY / AI_FILES[0]

        request = urllib.request.Request(
            AI_ARCHIVE_URL,
            headers={"User-Agent": "PBG-Local-Image-Tools"},
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                archive_content = response.read(AI_ARCHIVE_SIZE + 1)
        except (OSError, urllib.error.URLError) as error:
            raise RuntimeError(
                "De optionele AI-upscaler kon niet worden gedownload. Controleer je internetverbinding."
            ) from error

        if len(archive_content) != AI_ARCHIVE_SIZE:
            raise RuntimeError("De download van de AI-upscaler heeft een onverwachte bestandsgrootte.")
        if hashlib.sha256(archive_content).hexdigest().upper() != AI_ARCHIVE_SHA256:
            raise RuntimeError("De download van de AI-upscaler kon niet veilig worden geverifieerd.")

        try:
            with zipfile.ZipFile(io.BytesIO(archive_content)) as archive:
                names = set(archive.namelist())
                missing = set(AI_FILES) - names
                if missing:
                    raise RuntimeError("Het AI-upscalerpakket mist benodigde modelbestanden.")

                AI_RUNTIME_DIRECTORY.mkdir(parents=True, exist_ok=True)
                for member, destination in _required_ai_paths(AI_RUNTIME_DIRECTORY).items():
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    temporary = destination.with_name(destination.name + ".tmp")
                    temporary.write_bytes(archive.read(member))
                    temporary.replace(destination)
        except zipfile.BadZipFile as error:
            raise RuntimeError("Het AI-upscalerpakket is ongeldig.") from error

    if not _ai_runtime_ready(AI_RUNTIME_DIRECTORY):
        raise RuntimeError("De AI-upscaler kon niet volledig worden geïnstalleerd.")
    return AI_RUNTIME_DIRECTORY / AI_FILES[0]


def _ai_upscale(image: Image.Image) -> Image.Image:
    if image.width * image.height > MAX_AI_INPUT_PIXELS:
        raise ValueError("AI-upscaling ondersteunt afbeeldingen tot 8 megapixels. Gebruik Lanczos voor grotere bestanden.")

    executable = _ensure_ai_runtime()
    with tempfile.TemporaryDirectory(prefix="pbg-upscale-") as directory:
        input_path = Path(directory) / "input.png"
        output_path = Path(directory) / "output.png"
        image.save(input_path, format="PNG")

        try:
            result = subprocess.run(
                [
                    str(executable),
                    "-i",
                    str(input_path),
                    "-o",
                    str(output_path),
                    "-n",
                    "realesrgan-x4plus",
                    "-s",
                    str(AI_SCALE),
                    "-t",
                    "256",
                    "-f",
                    "png",
                ],
                cwd=AI_RUNTIME_DIRECTORY,
                capture_output=True,
                text=True,
                timeout=600,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                check=False,
            )
        except subprocess.TimeoutExpired as error:
            raise RuntimeError("AI-upscaling duurde langer dan 10 minuten. Probeer Lanczos of een kleinere afbeelding.") from error
        except OSError as error:
            raise RuntimeError("De AI-upscaler kon niet worden gestart. Controleer of je GPU/Vulkan-driver actief is.") from error

        if result.returncode != 0:
            detail = (result.stderr or result.stdout).strip()[-500:]
            message = "De AI-upscaler kon niet worden uitgevoerd. Controleer je GPU/Vulkan-driver of kies Lanczos."
            raise RuntimeError(f"{message} {detail}".strip())
        if not output_path.is_file():
            raise RuntimeError("De AI-upscaler heeft geen uitvoerbestand gemaakt.")

        with Image.open(output_path) as output:
            return output.convert("RGBA" if "A" in image.getbands() else "RGB")


def upscale_image(
    image_content: bytes,
    print_width_cm: float,
    output_format: str,
    method: str,
) -> tuple[bytes, str]:
    if output_format not in {"tiff", "jpg"}:
        raise ValueError("Kies TIFF of JPG als rasteruitvoer.")
    if method not in {"lanczos", "ai"}:
        raise ValueError("Kies Lanczos of AI-upscaling.")

    source = _normalized_image(image_content)
    target_size = _target_size(source, print_width_cm)

    if method == "ai" and target_size[0] > source.width:
        if target_size[0] > source.width * AI_SCALE or target_size[1] > source.height * AI_SCALE:
            raise ValueError("De AI-upscaler vergroot maximaal 4×. Kies een kleinere afdrukbreedte of Lanczos.")
        upscaled = _ai_upscale(source)
    else:
        upscaled = source

    if upscaled.size != target_size:
        upscaled = upscaled.resize(target_size, Image.Resampling.LANCZOS)

    output = io.BytesIO()
    if output_format == "jpg":
        if "A" in upscaled.getbands():
            background = Image.new("RGB", upscaled.size, "white")
            background.paste(upscaled, mask=upscaled.getchannel("A"))
            upscaled = background
        upscaled.convert("RGB").save(output, format="JPEG", quality=95, dpi=(DPI, DPI), optimize=True)
        return output.getvalue(), "image/jpeg"

    upscaled.save(output, format="TIFF", compression="tiff_lzw", dpi=(DPI, DPI))
    return output.getvalue(), "image/tiff"
