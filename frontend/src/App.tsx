import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import {
  ArrowDownToLine,
  Brush,
  Check,
  Eraser,
  Eye,
  FileImage,
  ImagePlus,
  LoaderCircle,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import BatchWorkspace from "./workspaces/BatchWorkspace";
import LogoUpscaleWorkspace from "./workspaces/LogoUpscaleWorkspace";
import SmartSelectWorkspace from "./workspaces/SmartSelectWorkspace";
import VectorConvertWorkspace from "./workspaces/VectorConvertWorkspace";
import type { ImageItem } from "./types";

type Workspace = "remove" | "smart" | "grayscale" | "convert" | "upscale" | "vectorize";

const API_URL = "http://127.0.0.1:8000";
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_EDITOR_DIMENSION = 1600;
const BACKGROUND_REFERENCE_OPACITY = 0.5;
const HEIC_EXTENSION = /\.(heic|heif)$/i;

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("De afbeelding kon niet worden geladen."));
    image.src = source;
  });
}

function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previousPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastBrushCursorRef = useRef<{ x: number; y: number; scale: number } | null>(null);
  const smartImageRef = useRef<ImageItem | null>(null);
  const drawingRef = useRef(false);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [smartImage, setSmartImage] = useState<ImageItem | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>("remove");
  const [dragging, setDragging] = useState(false);
  const [editingImage, setEditingImage] = useState<ImageItem | null>(null);
  const [brushMode, setBrushMode] = useState<"restore" | "erase">("restore");
  const [brushSize, setBrushSize] = useState(36);
  const [editorLoaded, setEditorLoaded] = useState(false);
  const [editorError, setEditorError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  function replaceSmartImage(next: ImageItem | null) {
    const current = smartImageRef.current;
    if (current && current.id !== next?.id) {
      URL.revokeObjectURL(current.previewUrl);
      if (current.resultUrl) URL.revokeObjectURL(current.resultUrl);
    } else if (current?.resultUrl && current.resultUrl !== next?.resultUrl) {
      URL.revokeObjectURL(current.resultUrl);
    }
    smartImageRef.current = next;
    setSmartImage(next);
  }

  function renderEditorPreview() {
    const preview = previewCanvasRef.current;
    const source = sourceCanvasRef.current;
    const output = outputCanvasRef.current;
    const mask = maskCanvasRef.current;
    const previewContext = preview?.getContext("2d");
    const outputContext = output?.getContext("2d");
    if (!preview || !source || !output || !mask || !previewContext || !outputContext) return;
    outputContext.clearRect(0, 0, output.width, output.height);
    outputContext.globalCompositeOperation = "source-over";
    outputContext.drawImage(source, 0, 0);
    outputContext.globalCompositeOperation = "destination-in";
    outputContext.drawImage(mask, 0, 0);
    outputContext.globalCompositeOperation = "source-over";

    previewContext.clearRect(0, 0, preview.width, preview.height);
    previewContext.globalAlpha = BACKGROUND_REFERENCE_OPACITY;
    previewContext.drawImage(source, 0, 0);
    previewContext.globalAlpha = 1;
    previewContext.drawImage(output, 0, 0);
  }

  function renderEditorRegion(x: number, y: number, width: number, height: number) {
    const preview = previewCanvasRef.current;
    const source = sourceCanvasRef.current;
    const output = outputCanvasRef.current;
    const mask = maskCanvasRef.current;
    const previewContext = preview?.getContext("2d");
    const outputContext = output?.getContext("2d");
    if (!preview || !source || !output || !mask || !previewContext || !outputContext) return;

    outputContext.save();
    outputContext.beginPath();
    outputContext.rect(x, y, width, height);
    outputContext.clip();
    outputContext.globalAlpha = 1;
    outputContext.globalCompositeOperation = "source-over";
    outputContext.drawImage(source, x, y, width, height, x, y, width, height);
    outputContext.globalCompositeOperation = "destination-in";
    outputContext.drawImage(mask, x, y, width, height, x, y, width, height);
    outputContext.restore();

    previewContext.save();
    previewContext.beginPath();
    previewContext.rect(x, y, width, height);
    previewContext.clip();
    previewContext.clearRect(x, y, width, height);
    previewContext.globalAlpha = BACKGROUND_REFERENCE_OPACITY;
    previewContext.globalCompositeOperation = "source-over";
    previewContext.drawImage(source, x, y, width, height, x, y, width, height);
    previewContext.globalAlpha = 1;
    previewContext.drawImage(output, x, y, width, height, x, y, width, height);
    previewContext.restore();
  }

  useEffect(() => {
    const currentImage = editingImage;
    if (!currentImage?.resultUrl) return;
    const previewUrl: string = currentImage.previewUrl;
    const resultUrl: string = currentImage.resultUrl;
    let cancelled = false;
    setEditorLoaded(false);
    if (previewCanvasRef.current) {
      previewCanvasRef.current.width = 0;
      previewCanvasRef.current.height = 0;
    }

    async function prepareEditor() {
      try {
        const [sourceImage, resultImage] = await Promise.all([
          loadImage(previewUrl),
          loadImage(resultUrl),
        ]);
        if (cancelled || !previewCanvasRef.current) return;

        const scale = Math.min(
          1,
          MAX_EDITOR_DIMENSION / Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight),
        );
        const width = Math.max(1, Math.round(sourceImage.naturalWidth * scale));
        const height = Math.max(1, Math.round(sourceImage.naturalHeight * scale));
        const sourceCanvas = document.createElement("canvas");
        sourceCanvas.width = width;
        sourceCanvas.height = height;
        const sourceContext = sourceCanvas.getContext("2d");
        if (!sourceContext) throw new Error("De editor kon niet worden gestart.");
        sourceContext.drawImage(sourceImage, 0, 0, width, height);

        const outputCanvas = document.createElement("canvas");
        outputCanvas.width = width;
        outputCanvas.height = height;
        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = width;
        maskCanvas.height = height;
        const maskContext = maskCanvas.getContext("2d");
        if (!maskContext) throw new Error("De editor kon niet worden gestart.");
        maskContext.drawImage(resultImage, 0, 0, width, height);
        maskContext.globalCompositeOperation = "source-in";
        maskContext.fillStyle = "#fff";
        maskContext.fillRect(0, 0, width, height);
        maskContext.globalCompositeOperation = "source-over";

        sourceCanvasRef.current = sourceCanvas;
        outputCanvasRef.current = outputCanvas;
        maskCanvasRef.current = maskCanvas;
        previewCanvasRef.current.width = width;
        previewCanvasRef.current.height = height;
        renderEditorPreview();
        setEditorLoaded(true);
      } catch (error) {
        if (!cancelled) {
          setEditorError(error instanceof Error ? error.message : "De afbeelding kon niet worden geopend.");
        }
      }
    }

    void prepareEditor();
    return () => {
      cancelled = true;
      sourceCanvasRef.current = null;
      outputCanvasRef.current = null;
      maskCanvasRef.current = null;
    };
  }, [editingImage]);

  function closeEditor() {
    if (savingEdit) return;
    setEditingImage(null);
    setEditorLoaded(false);
    hideBrushCursor();
    setEditorError("");
  }

  function hideBrushCursor() {
    lastBrushCursorRef.current = null;
    if (brushCursorRef.current) brushCursorRef.current.style.visibility = "hidden";
  }

  function updateBrushCursor(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    if (!canvas.width) return;
    const bounds = canvas.getBoundingClientRect();
    const position = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      scale: bounds.width / canvas.width,
    };
    lastBrushCursorRef.current = position;
    const cursor = brushCursorRef.current;
    if (!cursor) return;
    cursor.style.left = `${position.x}px`;
    cursor.style.top = `${position.y}px`;
    cursor.style.width = `${Math.max(2, brushSize * position.scale)}px`;
    cursor.style.height = `${Math.max(2, brushSize * position.scale)}px`;
    cursor.style.visibility = "visible";
  }

  useEffect(() => {
    const position = lastBrushCursorRef.current;
    const cursor = brushCursorRef.current;
    if (!position || !cursor) return;
    const diameter = `${Math.max(2, brushSize * position.scale)}px`;
    cursor.style.width = diameter;
    cursor.style.height = diameter;
  }, [brushSize]);

  function drawMaskStroke(point: { x: number; y: number }) {
    const mask = maskCanvasRef.current;
    const context = mask?.getContext("2d");
    if (!mask || !context) return;
    const previous = previousPointRef.current ?? point;
    context.globalCompositeOperation = brushMode === "restore" ? "source-over" : "destination-out";
    context.globalAlpha = 1;
    context.strokeStyle = "#fff";
    context.lineWidth = brushSize;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    previousPointRef.current = point;

    const radius = brushSize / 2 + 1;
    const left = Math.max(0, Math.floor(Math.min(previous.x, point.x) - radius));
    const top = Math.max(0, Math.floor(Math.min(previous.y, point.y) - radius));
    const right = Math.min(mask.width, Math.ceil(Math.max(previous.x, point.x) + radius));
    const bottom = Math.min(mask.height, Math.ceil(Math.max(previous.y, point.y) + radius));
    if (right > left && bottom > top) {
      renderEditorRegion(left, top, right - left, bottom - top);
    }
  }

  function editorPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
      y: (event.clientY - bounds.top) * (canvas.height / bounds.height),
    };
  }

  async function saveEditedMask() {
    const image = editingImage;
    const maskCanvas = maskCanvasRef.current;
    if (!image || !maskCanvas || savingEdit) return;
    setSavingEdit(true);
    setEditorError("");
    try {
      const maskBlob = await new Promise<Blob>((resolve, reject) => {
        maskCanvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Het selectiemasker kon niet worden opgeslagen."));
        }, "image/png");
      });
      const formData = new FormData();
      formData.append("file", image.file);
      formData.append("mask", maskBlob, "selectie.png");
      const response = await fetch(`${API_URL}/api/apply-mask`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "De aangepaste selectie opslaan is mislukt.");
      }
      const resultUrl = URL.createObjectURL(await response.blob());
      setImages((current) =>
        current.map((item) => {
          if (item.id !== image.id) return item;
          if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
          return { ...item, resultUrl, status: "ready", error: undefined };
        }),
      );
      const currentSmartImage = smartImageRef.current;
      if (currentSmartImage?.id === image.id) {
        replaceSmartImage({ ...currentSmartImage, resultUrl, status: "ready", error: undefined });
      }
      setEditingImage(null);
    } catch (error) {
      setEditorError(
        error instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : error instanceof Error
            ? error.message
            : "Onbekende fout bij het opslaan.",
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function createPreview(file: File): Promise<string> {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch(`${API_URL}/api/preview`, { method: "POST", body: formData });
    if (!response.ok) {
      const body = (await response.json()) as { detail?: string };
      throw new Error(body.detail ?? "De afbeeldingspreview kon niet worden gemaakt.");
    }
    return URL.createObjectURL(await response.blob());
  }

  function addFiles(fileList: FileList | File[]) {
    const additions: ImageItem[] = [];
    for (const file of Array.from(fileList)) {
      if (!ACCEPTED_TYPES.includes(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) continue;
      additions.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: HEIC_EXTENSION.test(file.name) ? "" : URL.createObjectURL(file),
        status: "queued",
      });
    }
    if (additions.length) setImages((current) => [...current, ...additions]);
  }

  function removeImage(id: string) {
    setImages((current) => {
      const item = current.find((image) => image.id === id);
      if (item) {
        URL.revokeObjectURL(item.previewUrl);
        if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
      }
      return current.filter((image) => image.id !== id);
    });
  }

  async function processImage(image: ImageItem) {
    setImages((current) =>
      current.map((item) =>
        item.id === image.id ? { ...item, status: "processing", error: undefined } : item,
      ),
    );
    let previewUrl = image.previewUrl;
    try {
      if (!previewUrl) {
        previewUrl = await createPreview(image.file);
      }
      const formData = new FormData();
      formData.append("file", image.file);
      const response = await fetch(`${API_URL}/api/remove-background`, {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const body = (await response.json()) as { detail?: string };
        throw new Error(body.detail ?? "Verwerken is mislukt.");
      }
      const resultUrl = URL.createObjectURL(await response.blob());
      setImages((current) =>
        current.map((item) => {
          if (item.id !== image.id) return item;
          if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
          return { ...item, previewUrl, resultUrl, status: "ready", error: undefined };
        }),
      );
    } catch (error) {
      const message =
        error instanceof TypeError
          ? "Kan de backend niet bereiken. Controleer of de API actief is."
          : error instanceof Error
            ? error.message
            : "Onbekende fout bij het verwerken.";
      setImages((current) =>
        current.map((item) =>
          item.id === image.id ? { ...item, previewUrl, status: "error", error: message } : item,
        ),
      );
    }
  }

  async function processAll() {
    const queue = images.filter((image) => image.status !== "ready");
    for (const image of queue) {
      await processImage(image);
    }
  }

  const completed = images.filter((image) => image.status === "ready").length;
  const hasWork = images.some((image) => image.status === "queued" || image.status === "error");
  const isProcessing = images.some((image) => image.status === "processing");
  const workspaceName: Record<Workspace, string> = {
    remove: "Achtergrond verwijderen",
    smart: "Smart-select",
    grayscale: "Zwart-wit",
    convert: "Converteren",
    upscale: "Logo's upscalen",
    vectorize: "Vector converter",
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="PBG startpagina">
          <span className="brand-mark"><Scissors size={21} strokeWidth={2.5} /></span>
          <span>PBG<span className="brand-dot">.</span></span>
        </a>
        <div className="sidebar-label">PROMOCIE / INFLUENCIE</div>
        <button className={`nav-item${workspace === "remove" ? " active" : ""}`} onClick={() => setWorkspace("remove")}>
          <ImagePlus size={18} /> Achtergrond verwijderen
        </button>
        <button className={`nav-item${workspace === "smart" ? " active" : ""}`} onClick={() => setWorkspace("smart")}>
          <Sparkles size={18} /> Smart-select
        </button>
        <button className={`nav-item${workspace === "grayscale" ? " active" : ""}`} onClick={() => setWorkspace("grayscale")}>
          <FileImage size={18} /> Zwart-wit
        </button>
        <button className={`nav-item${workspace === "convert" ? " active" : ""}`} onClick={() => setWorkspace("convert")}>
          <ArrowDownToLine size={18} /> Converteren
        </button>
        <div className="sidebar-label">DRESSCIE</div>
        <button className={`nav-item${workspace === "upscale" ? " active" : ""}`} onClick={() => setWorkspace("upscale")}>
          <Plus size={18} /> Logo's upscalen
        </button>
        <button className={`nav-item${workspace === "vectorize" ? " active" : ""}`} onClick={() => setWorkspace("vectorize")}>
          <FileImage size={18} /> Vector converter
        </button>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <ShieldCheck size={19} />
            <div><strong>Jouw foto's blijven privé</strong><span>Alles wordt lokaal verwerkt.</span></div>
          </div>
          <div className="version">PBG Studio <span>v0.1</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Werkruimte <span>/</span> <strong>{workspaceName[workspace]}</strong></div>
          <div className="local-badge"><span /> Lokaal actief</div>
        </header>
        <nav className="mobile-workspace-nav" aria-label="Werkruimtes">
          <div className="mobile-nav-section">
            <span className="mobile-nav-heading">PromoCie / Influencie</span>
            <div className="mobile-nav-items">
              <button className={workspace === "remove" ? "active" : ""} onClick={() => setWorkspace("remove")}><ImagePlus size={16} /> Achtergrond</button>
              <button className={workspace === "smart" ? "active" : ""} onClick={() => setWorkspace("smart")}><Sparkles size={16} /> Smart-select</button>
              <button className={workspace === "grayscale" ? "active" : ""} onClick={() => setWorkspace("grayscale")}><FileImage size={16} /> Zwart-wit</button>
              <button className={workspace === "convert" ? "active" : ""} onClick={() => setWorkspace("convert")}><ArrowDownToLine size={16} /> Converteren</button>
            </div>
          </div>
          <div className="mobile-nav-section">
            <span className="mobile-nav-heading">DressCie</span>
            <div className="mobile-nav-items">
              <button className={workspace === "upscale" ? "active" : ""} onClick={() => setWorkspace("upscale")}><Plus size={16} /> Logo's upscalen</button>
              <button className={workspace === "vectorize" ? "active" : ""} onClick={() => setWorkspace("vectorize")}><FileImage size={16} /> Vector converter</button>
            </div>
          </div>
        </nav>

        {workspace === "remove" ? (
        <section className="workspace">
          <div className="page-heading">
            <div className="eyebrow"><Sparkles size={14} /> AI-ACHTERGRONDVERWIJDERAAR</div>
            <h1>Maak je onderwerp vrij.</h1>
            <p>Verwijder achtergronden uit één of meerdere foto's, direct op je computer.</p>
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
            <div className="upload-formats">JPG, PNG of WEBP <i /> Max. 20 MB per foto</div>
          </div>

          <div className="section-header">
            <div>
              <h2>Jouw foto's <span className="count-pill">{images.length}</span></h2>
              <p>{images.length ? `${completed} van ${images.length} klaar` : "Voeg foto's toe om te beginnen"}</p>
            </div>
            <div className="section-actions">
              {images.length > 0 && (
                <button className="button button-quiet" onClick={() => images.forEach((image) => removeImage(image.id))}>
                  <Trash2 size={16} /> Wissen
                </button>
              )}
              <button className="button button-secondary" onClick={() => inputRef.current?.click()}>
                <Plus size={17} /> Foto's toevoegen
              </button>
              <button className="button button-primary" disabled={!hasWork || isProcessing} onClick={processAll}>
                {isProcessing ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={16} />}
                {isProcessing ? "Bezig..." : "Verwijder achtergronden"}
              </button>
            </div>
          </div>

          {images.length === 0 ? (
            <div className="empty-state">
              <div className="empty-illustration"><ImagePlus size={29} /></div>
              <strong>Klaar voor je eerste foto?</strong>
              <span>Voeg een afbeelding toe en je transparante preview verschijnt hier.</span>
              <button className="button button-secondary" onClick={() => inputRef.current?.click()}><Plus size={17} /> Foto's toevoegen</button>
            </div>
          ) : (
            <div className="image-grid">
              {images.map((image) => (
                <article className="image-card" key={image.id}>
                  <div className={`image-preview${image.resultUrl ? " checkerboard" : ""}${image.status === "ready" ? " is-editable" : ""}`}>
                    {image.resultUrl ? (
                      <img src={image.resultUrl} alt={image.file.name} />
                    ) : image.previewUrl ? (
                      <img src={image.previewUrl} alt={image.file.name} />
                    ) : (
                      <div className="image-placeholder"><FileImage size={25} /><span>HEIC-preview volgt bij verwerking</span></div>
                    )}
                    {image.status === "ready" && (
                      <button
                        className="preview-open"
                        aria-label={`Selectie van ${image.file.name} bewerken`}
                        onClick={() => {
                          setBrushMode("restore");
                          setEditorError("");
                          setEditingImage(image);
                        }}
                      />
                    )}
                    {image.status === "processing" && (
                      <div className="processing-overlay"><LoaderCircle className="spin" size={23} /><span>Achtergrond verwijderen...</span></div>
                    )}
                    <button className="remove-card" aria-label={`${image.file.name} verwijderen`} onClick={(event) => { event.stopPropagation(); removeImage(image.id); }}><X size={15} /></button>
                    {image.status === "ready" && <span className="ready-chip"><Check size={13} /> Klaar</span>}
                    {image.status === "queued" && <span className="queued-chip">In wachtrij</span>}
                    {image.status === "ready" && <span className="edit-hint"><Brush size={13} /> Selectie bewerken</span>}
                  </div>
                  <div className="card-details">
                    <span className="file-name" title={image.file.name}>{image.file.name}</span>
                    {image.status === "ready" && image.resultUrl ? (
                      <a className="download-link" href={image.resultUrl} download={`${image.file.name.replace(/\.[^.]+$/, "")}-zonder-achtergrond.png`} aria-label="Download PNG">
                        <ArrowDownToLine size={17} />
                      </a>
                    ) : image.status === "error" ? (
                      <button className="retry-button" onClick={() => processImage(image)}>Opnieuw</button>
                    ) : (
                      <span className="file-size">{(image.file.size / (1024 * 1024)).toFixed(1)} MB</span>
                    )}
                  </div>
                  {image.error && <div className="card-error">{image.error}</div>}
                </article>
              ))}
            </div>
          )}

          <footer className="workspace-footer">
            <ShieldCheck size={15} />
            <span>Je bestanden verlaten je apparaat niet. Er wordt niets naar een externe server verstuurd.</span>
          </footer>
        </section>
        ) : workspace === "smart" ? (
          <SmartSelectWorkspace item={smartImage} onChange={replaceSmartImage} onEdit={setEditingImage} />
        ) : workspace === "upscale" ? (
          <LogoUpscaleWorkspace />
        ) : workspace === "vectorize" ? (
          <VectorConvertWorkspace />
        ) : (
          <BatchWorkspace mode={workspace} />
        )}
      </main>

      {editingImage && (
        <div className="editor-backdrop">
          <section className="editor-modal" role="dialog" aria-modal="true" aria-labelledby="editor-title">
            <header className="editor-header">
              <div>
                <h2 id="editor-title">Selectie aanpassen</h2>
                <p title={editingImage.file.name}>{editingImage.file.name}</p>
              </div>
              <button className="editor-close" aria-label="Editor sluiten" disabled={savingEdit} onClick={closeEditor}><X size={19} /></button>
            </header>
            <div className="editor-toolbar">
              <div className="editor-tools" aria-label="Selectiegereedschap">
                <button className={`editor-tool${brushMode === "restore" ? " selected" : ""}`} aria-pressed={brushMode === "restore"} onClick={() => setBrushMode("restore")}>
                  <Brush size={16} /> Herstellen
                </button>
                <button className={`editor-tool${brushMode === "erase" ? " selected" : ""}`} aria-pressed={brushMode === "erase"} onClick={() => setBrushMode("erase")}>
                  <Eraser size={16} /> Verwijderen
                </button>
              </div>
              <div className="editor-hint"><Eye size={15} /> Achtergrond zichtbaar op 50% dekking</div>
              <label className="brush-control">
                <span>Penseel <strong>{brushSize}px</strong></span>
                <input type="range" min="4" max="120" value={brushSize} onChange={(event) => setBrushSize(Number(event.target.value))} />
              </label>
            </div>
            <div className="editor-canvas-area checkerboard">
              <div className="editor-canvas-wrap">
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Afbeelding. Schilder om de selectie te herstellen of te verwijderen."
                  onPointerDown={(event) => {
                    if (savingEdit || !maskCanvasRef.current) return;
                    updateBrushCursor(event);
                    drawingRef.current = true;
                    previousPointRef.current = null;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drawMaskStroke(editorPoint(event));
                  }}
                  onPointerMove={(event) => {
                    updateBrushCursor(event);
                    if (drawingRef.current) drawMaskStroke(editorPoint(event));
                  }}
                  onPointerLeave={() => {
                    if (!drawingRef.current) hideBrushCursor();
                  }}
                  onPointerUp={(event) => {
                    drawingRef.current = false;
                    previousPointRef.current = null;
                    if (event.pointerType === "touch") hideBrushCursor();
                  }}
                  onPointerCancel={() => {
                    drawingRef.current = false;
                    previousPointRef.current = null;
                    hideBrushCursor();
                  }}
                />
                {editorLoaded && <div ref={brushCursorRef} className="brush-cursor" aria-hidden="true" />}
              </div>
              {!editorLoaded && !editorError && (
                <div className="editor-loading"><LoaderCircle className="spin" size={22} /> Afbeelding openen...</div>
              )}
            </div>
            <div className="editor-footer">
              <div className={`editor-feedback${editorError ? " has-error" : ""}`} role="status">
                {editorError || "Schilder over de afbeelding om delen te herstellen of te verwijderen."}
              </div>
              <div className="editor-actions">
                <button className="button button-secondary" disabled={savingEdit} onClick={closeEditor}>Annuleren</button>
                <button className="button button-primary" disabled={savingEdit || !editorLoaded} onClick={saveEditedMask}>
                  {savingEdit ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                  {savingEdit ? "Opslaan..." : "Selectie opslaan"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
