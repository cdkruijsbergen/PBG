import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  FileImage,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";

const API_URL = "http://127.0.0.1:8000";
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic|heif)$/i;

function LogoUpscaleWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [printWidth, setPrintWidth] = useState("");
  const [sourceSize, setSourceSize] = useState<{ width: number; height: number } | null>(null);
  const [outputFormat, setOutputFormat] = useState<"tiff" | "jpg">("tiff");
  const [method, setMethod] = useState<"lanczos" | "ai">("lanczos");
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  async function addFile(nextFile: File | undefined) {
    if (!nextFile) return;
    const request = ++requestId.current;
    setError("");
    setResultUrl("");
    if (!IMAGE_EXTENSION.test(nextFile.name)) {
      setError("Gebruik een JPG-, PNG-, WebP- of HEIC-afbeelding.");
      return;
    }
    if (nextFile.size > 20 * 1024 * 1024) {
      setError("Afbeeldingen mogen maximaal 20 MB zijn.");
      return;
    }

    setFile(null);
    setPreviewUrl("");
    setSourceSize(null);
    setPreparing(true);
    try {
      const formData = new FormData();
      formData.append("file", nextFile);
      const response = await fetch(`${API_URL}/api/preview`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "De afbeelding kon niet worden geopend.");
      }
      const width = Number(response.headers.get("X-Image-Width"));
      const height = Number(response.headers.get("X-Image-Height"));
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
        throw new Error("De afmetingen van de afbeelding konden niet worden gelezen.");
      }
      const nextPreviewUrl = URL.createObjectURL(await response.blob());
      if (request !== requestId.current) {
        URL.revokeObjectURL(nextPreviewUrl);
        return;
      }
      setFile(nextFile);
      setPreviewUrl(nextPreviewUrl);
      setSourceSize({ width, height });
      setPrintWidth(((width / 300) * 2.54 * 1.5).toFixed(1));
    } catch (reason) {
      if (request === requestId.current) {
        setError(
          reason instanceof TypeError
            ? "Kan de backend niet bereiken. Controleer of de API actief is."
            : reason instanceof Error
              ? reason.message
              : "De afbeelding kon niet worden geopend.",
        );
      }
    } finally {
      if (request === requestId.current) setPreparing(false);
    }
  }

  function clearFile() {
    requestId.current += 1;
    setFile(null);
    setPreviewUrl("");
    setResultUrl("");
    setPrintWidth("");
    setSourceSize(null);
    setError("");
  }

  async function processImage() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("print_width_cm", printWidth);
      formData.append("output_format", outputFormat);
      formData.append("method", method);
      const response = await fetch(`${API_URL}/api/upscale`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "Upscalen is mislukt.");
      }
      setResultUrl(URL.createObjectURL(await response.blob()));
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : reason instanceof Error
            ? reason.message
            : "Upscalen is mislukt.",
      );
    } finally {
      setBusy(false);
    }
  }

  const nativePrintWidth = sourceSize ? (sourceSize.width / 300 * 2.54).toFixed(1) : "";

  return (
    <section className="workspace">
      <div className="page-heading">
        <div className="eyebrow"><FileImage size={14} /> DRESSCIE · LOGO UPSCALER</div>
        <h1>Maak je logo druk-klaar.</h1>
        <p>Vergroot één logo of wapen voor rasterdruk. De uitvoer krijgt 300 DPI en behoudt de oorspronkelijke verhouding.</p>
      </div>

      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.heic,.heif"
        onChange={(event) => {
          void addFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {!file ? (
        <>
          <div
            className="upload-zone"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              void addFile(event.dataTransfer.files[0]);
            }}
          >
            <div className="upload-icon">{preparing ? <LoaderCircle className="spin" size={23} /> : <Upload size={23} />}</div>
            <div className="upload-copy">
              <strong>{preparing ? "Afbeelding voorbereiden..." : "Sleep één logo of wapen hierheen"}</strong>
              {!preparing && <span>of <button className="text-button" onClick={() => inputRef.current?.click()}>blader op je computer</button></span>}
            </div>
            <div className="upload-formats">JPG, PNG, WEBP, HEIC of HEIF <i /> Max. 20 MB</div>
          </div>
          {error && <p className="batch-error smart-error" role="alert">{error}</p>}
        </>
      ) : (
        <>
          <div className="section-header smart-heading">
            <div>
              <h2>{file.name}</h2>
              <p>{sourceSize?.width} × {sourceSize?.height} px · native 300-DPI-breedte {nativePrintWidth} cm</p>
            </div>
            <div className="section-actions">
              <button className="button button-quiet" onClick={clearFile}><Trash2 size={16} /> Wissen</button>
              <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Ander bestand</button>
            </div>
          </div>

          <div className="dress-layout">
            <div className="dress-panel">
              <div className="smart-panel-title">Origineel <span>Preview</span></div>
              <div className="dress-image-preview checkerboard"><img src={previewUrl} alt={file.name} /></div>
            </div>

            <aside className="dress-panel dress-options">
              <label className="option-label" htmlFor="print-width">Afdrukbreedte in cm (300 DPI)</label>
              <input
                id="print-width"
                className="dress-number-input"
                type="number"
                min="0.1"
                max="1000"
                step="0.1"
                value={printWidth}
                onChange={(event) => setPrintWidth(event.target.value)}
              />
              <span className="dress-hint">De hoogte schaalt mee. 300 DPI is geschikt als richtlijn voor drukwerk.</span>

              <label className="option-label" htmlFor="raster-format">Rasteruitvoer</label>
              <select id="raster-format" value={outputFormat} onChange={(event) => setOutputFormat(event.target.value as "tiff" | "jpg")}>
                <option value="tiff">TIFF (behoudt transparantie)</option>
                <option value="jpg">JPG</option>
              </select>

              <label className="option-label" htmlFor="upscale-method">Vergrotingsmethode</label>
              <select id="upscale-method" value={method} onChange={(event) => setMethod(event.target.value as "lanczos" | "ai")}>
                <option value="lanczos">Lanczos · snel, geen extra download</option>
                <option value="ai">AI ×4 · optioneel, eenmalig circa 45 MB + Vulkan-GPU</option>
              </select>
              {method === "ai" && <span className="dress-hint">AI is begrensd op 8 megapixels invoer en maximaal 4× vergroting.</span>}

              <button className="button button-primary batch-submit" disabled={busy || !Number(printWidth)} onClick={processImage}>
                {busy ? <LoaderCircle className="spin" size={16} /> : <FileImage size={16} />}
                {busy ? "Bezig met upscalen..." : "Maak rasterbestand"}
              </button>
              {error && <p className="batch-error" role="alert">{error}</p>}
              {resultUrl && (
                <a className="button button-secondary result-download" href={resultUrl} download={`${file.name.replace(/\.[^.]+$/, "")}-300dpi.${outputFormat}`}>
                  <ArrowDownToLine size={16} /> Download {outputFormat.toUpperCase()}
                </a>
              )}
            </aside>
          </div>
        </>
      )}

      <footer className="workspace-footer">
        <ShieldCheck size={15} />
        <span>AI-upscaling downloadt bij het eerste gebruik optioneel een lokale runtime van circa 45 MB. Lanczos werkt direct; vectoriseren schaalt zonder DPI-verlies.</span>
      </footer>
    </section>
  );
}

export default LogoUpscaleWorkspace;
