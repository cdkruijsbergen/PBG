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
type VectorFormat = "svg" | "pdf" | "eps";

function VectorConvertWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [resultFormat, setResultFormat] = useState<VectorFormat>("svg");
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
    setPreparing(true);
    try {
      const formData = new FormData();
      formData.append("file", nextFile);
      const response = await fetch(`${API_URL}/api/preview`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "De afbeelding kon niet worden geopend.");
      }
      const nextPreviewUrl = URL.createObjectURL(await response.blob());
      if (request !== requestId.current) {
        URL.revokeObjectURL(nextPreviewUrl);
        return;
      }
      setFile(nextFile);
      setPreviewUrl(nextPreviewUrl);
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
    setError("");
  }

  async function convertImage() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("output_format", resultFormat);
      const response = await fetch(`${API_URL}/api/vectorize`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "Vectoriseren is mislukt.");
      }
      setResultUrl(URL.createObjectURL(await response.blob()));
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : reason instanceof Error
            ? reason.message
            : "Vectoriseren is mislukt.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace">
      <div className="page-heading">
        <div className="eyebrow"><FileImage size={14} /> DRESSCIE · VECTOR CONVERTER</div>
        <h1>Maak een vector van je logo.</h1>
        <p>Traceer één logo of wapen naar gekleurde vectorpaden die je op elke afmeting kunt drukken.</p>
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
              <p>De vector houdt de oorspronkelijke kleuren bij benadering aan.</p>
            </div>
            <div className="section-actions">
              <button className="button button-quiet" onClick={clearFile}><Trash2 size={16} /> Wissen</button>
              <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Ander bestand</button>
            </div>
          </div>

          <div className="dress-layout">
            <div className="dress-panel">
              <div className="smart-panel-title">Origineel <span>Rasterpreview</span></div>
              <div className="dress-image-preview checkerboard"><img src={previewUrl} alt={file.name} /></div>
            </div>

            <aside className="dress-panel dress-options">
              <label className="option-label" htmlFor="vector-format">Vectorformaat</label>
              <select id="vector-format" value={resultFormat} onChange={(event) => setResultFormat(event.target.value as VectorFormat)}>
                <option value="svg">SVG · bewerkbaar vectorbronbestand</option>
                <option value="pdf">PDF · vector voor drukwerk</option>
                <option value="eps">EPS · vector voor drukwerk</option>
              </select>

              <div className="vector-info">
                <strong>Volle kleur</strong>
                <span>De tracer benadert kleurvlakken met vectorpaden. Controleer het resultaat voor productie; fijne details kunnen vereenvoudigd worden.</span>
              </div>

              <button className="button button-primary batch-submit" disabled={busy} onClick={convertImage}>
                {busy ? <LoaderCircle className="spin" size={16} /> : <FileImage size={16} />}
                {busy ? "Vectoriseren..." : "Maak vectorbestand"}
              </button>
              {error && <p className="batch-error" role="alert">{error}</p>}

              {resultUrl && (
                <a className="button button-secondary result-download" href={resultUrl} download={`${file.name.replace(/\.[^.]+$/, "")}-vector.${resultFormat}`}>
                  <ArrowDownToLine size={16} /> Download {resultFormat.toUpperCase()}
                </a>
              )}
            </aside>
          </div>

          {resultUrl && resultFormat === "svg" && (
            <div className="dress-panel vector-result">
              <div className="smart-panel-title">Vectorpreview <span>SVG-paden</span></div>
              <div className="dress-image-preview checkerboard"><img src={resultUrl} alt={`Vectorpreview van ${file.name}`} /></div>
            </div>
          )}
        </>
      )}

      <footer className="workspace-footer">
        <ShieldCheck size={15} />
        <span>SVG, PDF en EPS zijn vectorformaten die in Adobe Illustrator en andere vectorprogramma's geopend kunnen worden.</span>
      </footer>
    </section>
  );
}

export default VectorConvertWorkspace;
