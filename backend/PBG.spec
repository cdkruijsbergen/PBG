from pathlib import Path

from PyInstaller.utils.hooks import collect_all, copy_metadata


spec_location = Path(SPECPATH).resolve()
project_root = next(
    (path for path in (spec_location, *spec_location.parents) if (path / "frontend" / "dist").is_dir()),
    None,
)
if project_root is None:
    raise SystemExit("Kan de projectmap met frontend/dist niet vinden.")

frontend_dist = project_root / "frontend" / "dist"
if not frontend_dist.is_dir():
    raise SystemExit("Build eerst de frontend voordat je PBG.exe bouwt.")

datas = [(str(frontend_dist), "frontend/dist")]
binaries = []
hiddenimports = []
for package in ("rembg", "onnxruntime", "pillow_heif", "vtracer", "reportlab", "svglib"):
    package_datas, package_binaries, package_hiddenimports = collect_all(package)
    datas.extend(package_datas)
    binaries.extend(package_binaries)
    hiddenimports.extend(package_hiddenimports)
datas.extend(copy_metadata("pymatting"))

a = Analysis(
    [str(project_root / "backend" / "launcher.py")],
    pathex=[str(project_root / "backend")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["cv2"],
    noarchive=False,
    optimize=1,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="PBG",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=True,
    contents_directory="PBG_runtime",
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    name="PBG",
)
