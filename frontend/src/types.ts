export type ImageItem = {
  id: string;
  file: File;
  previewUrl: string;
  resultUrl?: string;
  error?: string;
  status: "queued" | "processing" | "ready" | "error";
};
