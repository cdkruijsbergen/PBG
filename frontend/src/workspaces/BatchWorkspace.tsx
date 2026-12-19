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

type BatchMode = "grayscale" | "convert";
type OutputFormat = "png" | "jpg" | "pdf";

const API_URL = "http://127.0.0.1:8000";
const FILE_LIMIT = 20;
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic|heif)$/i;

type Props = {
  mode: BatchMode;
};

function BatchWorkspace({ mode }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("png");
  const [pdfMode, setPdfMode] = useState<"combined" | "separate">("combined");
  const [alsoGrayscale, setAlsoGrayscale] = useState(false);
  const [resultUrl, setResultUrl] = useState("");
  const [resultName, setResultName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [resultUrl]);

  const isGrayscale = mode === "grayscale" || alsoGrayscale;
  const title = mode === "grayscale" ? "Maak foto's zwart-wit." : "Zet je foto's om.";
  const description =
    mode === "grayscale"
      ? "Maak in één keer een zwart-witversie van je foto's."
      : "Zet foto's om naar PNG, JPG of PDF, ook vanuit HEIC.";

  function addFiles(fileList: FileList | File[]) {
    const accepted = Array.from(fileList).filter((file) => IMAGE_EXTENSION.test(file.name));
    const rejected = Array.from(fileList).filter((file) => !IMAGE_EXTENSION.test(file.name));
    setFiles((current) => [...current, ...accepted].slice(0, FILE_LIMIT));
    if (rejected.length) setError(`Niet ondersteund: ${rejected.map((file) => file.name).join(", ")}`);
    else if (files.length + accepted.length > FILE_LIMIT) setError(`Je kunt maximaal ${FILE_LIMIT} foto's tegelijk toevoegen.`);
    else setError("");
    setResultUrl("");
    setResultName("");
  }

  function clearFiles() {
    setFiles([]);
    setError("");
    setResultUrl("");
    setResultName("");
  }

  async function convertFiles() {
    if (!files.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      files.forEach((file) => formData.append("files", file));
      formData.append("output_format", outputFormat);
      formData.append("pdf_mode", pdfMode);
      formData.append("grayscale", String(isGrayscale));
      const response = await fetch(`${API_URL}/api/convert`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "Converteren is mislukt.");
      }
      const blob = await response.blob();
      const nextName =
        outputFormat === "pdf" && pdfMode === "combined"
          ? "PBG-fotos.pdf"
          : files.length === 1 && !(outputFormat === "pdf" && pdfMode === "separate")
            ? `${files[0].name.replace(/\.[^.]+$/, "")}.${outputFormat}`
            : "PBG-conversie.zip";
      setResultUrl(URL.createObjectURL(blob));
      setResultName(nextName);
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : reason instanceof Error
            ? reason.message
            : "Converteren is mislukt.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace">
      <div className="page-heading">
        <div className="eyebrow"><FileImage size={14} /> {mode === "grayscale" ? "KLEUR AANPASSEN" : "BESTANDEN OMZETTEN"}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>

      <div
        className={`upload-zone${dragging ? " is-dragging" : ""}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          addFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.heic,.heif"
          multiple
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <div className="upload-icon"><Upload size={23} /></div>
        <div className="upload-copy">
          <strong>Sleep je foto's hierheen</strong>
          <span>of <button className="text-button" onClick={() => inputRef.current?.click()}>blader op je computer</button></span>
        </div>
        <div className="upload-formats">JPG, PNG, WEBP, HEIC of HEIF <i /> Max. 20 MB per foto</div>
      </div>

      <div className="section-header">
        <div>
          <h2>Bestanden <span className="count-pill">{files.length}</span></h2>
          <p>{files.length ? "Klaar om lokaal te verwerken" : "Voeg een of meer foto's toe"}</p>
        </div>
        <div className="section-actions">
          {files.length > 0 && <button className="button button-quiet" onClick={clearFiles}><Trash2 size={16} /> Wissen</button>}
          <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Foto's toevoegen</button>
        </div>
      </div>

      {files.length > 0 ? (
        <div className="batch-layout">
          <div className="file-list">
            {files.map((file, index) => (
              <div className="file-row" key={`${file.name}-${index}`}>
                <span className="file-icon"><FileImage size={18} /></span>
                <span className="file-name" title={file.name}>{file.name}</span>
                <span className="file-size">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
              </div>
            ))}
          </div>

          <aside className="batch-options">
            <label className="option-label" htmlFor="output-format">Uitvoerformaat</label>
            <select id="output-format" value={outputFormat} onChange={(event) => setOutputFormat(event.target.value as OutputFormat)}>
              <option value="png">PNG</option>
              <option value="jpg">JPG</option>
              <option value="pdf">PDF</option>
            </select>

            {outputFormat === "pdf" && (
              <div className="pdf-options">
                <label className="option-label" htmlFor="pdf-mode">PDF-uitvoer</label>
                <select id="pdf-mode" value={pdfMode} onChange={(event) => setPdfMode(event.target.value as "combined" | "separate")}>
                  <option value="combined">Eén PDF met alle foto's</option>
                  <option value="separate">Losse PDF's in een ZIP</option>
                </select>
              </div>
            )}

            {mode === "convert" && (
              <label className="checkbox-option">
                <input type="checkbox" checked={alsoGrayscale} onChange={(event) => setAlsoGrayscale(event.target.checked)} />
                <span>Ook zwart-wit maken</span>
              </label>
            )}

            <button className="button button-primary batch-submit" disabled={!files.length || busy} onClick={convertFiles}>
              {busy ? <LoaderCircle className="spin" size={16} /> : <FileImage size={16} />}
              {busy ? "Bezig met verwerken..." : mode === "grayscale" ? "Zwart-wit maken" : "Converteren"}
            </button>
            {error && <p className="batch-error" role="alert">{error}</p>}
            {resultUrl && (
              <a className="button button-secondary result-download" href={resultUrl} download={resultName}>
                <ArrowDownToLine size={16} /> Download {resultName}
              </a>
            )}
          </aside>
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-illustration"><FileImage size={29} /></div>
          <strong>{mode === "grayscale" ? "Zwart-wit in een paar klikken." : "Klaar om je bestanden om te zetten?"}</strong>
          <span>{mode === "grayscale" ? "Voeg foto's toe en kies hoe je ze wilt bewaren." : "HEIC, JPG, PNG en WebP naar PNG, JPG of PDF."}</span>
          <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Foto's toevoegen</button>
        </div>
      )}

      <footer className="workspace-footer">
        <ShieldCheck size={15} />
        <span>Verwerking gebeurt lokaal. Bij meerdere bestanden krijg je een ZIP, behalve bij een gecombineerde PDF.</span>
      </footer>
    </section>
  );
}

export default BatchWorkspace;
