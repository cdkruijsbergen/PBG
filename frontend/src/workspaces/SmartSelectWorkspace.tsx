import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import {
  ArrowDownToLine,
  Brush,
  FileImage,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";

import type { ImageItem } from "../types";

const API_URL = "http://127.0.0.1:8000";
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic|heif)$/i;

type Rectangle = { x: number; y: number; width: number; height: number };

type Props = {
  item: ImageItem | null;
  onChange: (item: ImageItem | null) => void;
  onEdit: (item: ImageItem) => void;
};

function pointerPoint(event: PointerEvent<HTMLCanvasElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
  };
}

function SmartSelectWorkspace({ item, onChange, onEdit }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<Rectangle | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  const previewUrl = item?.previewUrl;

  useEffect(() => {
    if (!previewUrl) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
    };
    image.src = previewUrl;
    image.onerror = () => {
      if (!cancelled) setError("De afbeeldingspreview kon niet worden geladen.");
    };
    return () => { cancelled = true; };
  }, [previewUrl]);

  async function addFile(file: File | undefined) {
    if (!file) return;
    if (!IMAGE_EXTENSION.test(file.name)) {
      setError("Gebruik een JPG-, PNG-, WebP- of HEIC-afbeelding.");
      return;
    }

    onChange(null);
    setSelection(null);
    setError("");
    setPreparing(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`${API_URL}/api/preview`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "De afbeelding kon niet worden geopend.");
      }
      onChange({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(await response.blob()),
        status: "queued",
      });
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : reason instanceof Error
            ? reason.message
            : "De afbeelding kon niet worden geopend.",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function createSmartSelection() {
    if (!item || !selection || processing) return;
    setProcessing(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", item.file);
      formData.append("x", String(selection.x));
      formData.append("y", String(selection.y));
      formData.append("width", String(selection.width));
      formData.append("height", String(selection.height));
      const response = await fetch(`${API_URL}/api/smart-select`, { method: "POST", body: formData });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "Smart-select is mislukt.");
      }
      const resultUrl = URL.createObjectURL(await response.blob());
      onChange({ ...item, resultUrl, status: "ready", error: undefined });
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : reason instanceof Error
            ? reason.message
            : "Smart-select is mislukt.",
      );
    } finally {
      setProcessing(false);
    }
  }

  const canSelect = Boolean(selection && selection.width >= 0.02 && selection.height >= 0.02);

  return (
    <section className="workspace">
      <div className="page-heading">
        <div className="eyebrow"><Sparkles size={14} /> LOKALE SLIMME SELECTIE</div>
        <h1>Selecteer een onderwerp.</h1>
        <p>Trek een kader om het onderwerp. Een lokaal AI-model maakt de eerste selectie; verfijn die daarna met het penseel.</p>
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

      {!item ? (
        <>
          <div
            className={`upload-zone${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void addFile(event.dataTransfer.files[0]);
            }}
          >
            <div className="upload-icon">{preparing ? <LoaderCircle className="spin" size={23} /> : <Upload size={23} />}</div>
            <div className="upload-copy">
              <strong>{preparing ? "Afbeelding voorbereiden..." : "Sleep één foto hierheen"}</strong>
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
              <h2>{item.file.name}</h2>
              <p>{selection ? "Kader staat klaar; versleep om het aan te passen" : "Trek een kader om het onderwerp dat je wilt behouden"}</p>
            </div>
            <div className="section-actions">
              <button className="button button-quiet" onClick={() => onChange(null)}><Trash2 size={16} /> Wissen</button>
              <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Andere foto</button>
              <button className="button button-primary" disabled={!canSelect || processing} onClick={createSmartSelection}>
                {processing ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                {processing ? "Selecteren..." : item.resultUrl ? "Selectie vernieuwen" : "Selecteer onderwerp"}
              </button>
            </div>
          </div>

          <div className={`smart-layout${item.resultUrl ? " has-result" : ""}`}>
            <div className="smart-source-panel">
              <div className="smart-panel-title">Origineel <span>Sleep een kader rond het onderwerp</span></div>
              <div className="smart-canvas-area">
                <div className="smart-canvas-wrap">
                  <canvas
                    ref={canvasRef}
                    aria-label="Originele foto. Sleep een kader rond het onderwerp."
                    onPointerDown={(event) => {
                      const point = pointerPoint(event);
                      startRef.current = point;
                      setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (!startRef.current) return;
                      const point = pointerPoint(event);
                      setSelection({
                        x: Math.min(startRef.current.x, point.x),
                        y: Math.min(startRef.current.y, point.y),
                        width: Math.abs(point.x - startRef.current.x),
                        height: Math.abs(point.y - startRef.current.y),
                      });
                    }}
                    onPointerUp={() => { startRef.current = null; }}
                    onPointerCancel={() => { startRef.current = null; setSelection(null); }}
                  />
                  {selection && (
                    <div
                      className="smart-selection-box"
                      style={{
                        left: `${selection.x * 100}%`,
                        top: `${selection.y * 100}%`,
                        width: `${selection.width * 100}%`,
                        height: `${selection.height * 100}%`,
                      }}
                    />
                  )}
                  {processing && <div className="smart-processing"><LoaderCircle className="spin" size={22} /> AI-selectie maken...</div>}
                </div>
              </div>
            </div>

            {item.resultUrl ? (
              <div className="smart-result-panel">
                <div className="smart-panel-title">Selectie <span>Transparante PNG</span></div>
                <div className="smart-result-preview checkerboard"><img src={item.resultUrl} alt={`Selectie uit ${item.file.name}`} /></div>
                <div className="smart-result-actions">
                  <button className="button button-secondary" onClick={() => onEdit(item)}><Brush size={15} /> Penseel verfijnen</button>
                  <a className="button button-primary" href={item.resultUrl} download={`${item.file.name.replace(/\.[^.]+$/, "")}-selectie.png`}>
                    <ArrowDownToLine size={15} /> Download PNG
                  </a>
                </div>
              </div>
            ) : (
              <div className="smart-help">
                <div className="empty-illustration"><FileImage size={26} /></div>
                <strong>Zo werkt smart-select</strong>
                <span>1. Trek een kader rond het onderwerp.</span>
                <span>2. De achtergrond wordt automatisch ingeschat.</span>
                <span>3. Verfijn randen met herstellen of verwijderen.</span>
              </div>
            )}
          </div>
        </>
      )}

      {item && error && <p className="batch-error smart-error" role="alert">{error}</p>}
      <footer className="workspace-footer">
        <ShieldCheck size={15} />
        <span>De selectie draait lokaal. De eerste keer kan het laden van het AI-model langer duren; resultaten kunnen nog penseelwerk nodig hebben.</span>
      </footer>
    </section>
  );
}

export default SmartSelectWorkspace;
