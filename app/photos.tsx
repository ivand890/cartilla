import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { photoLimits, type NewPhoto } from "../lib/cartilla";

const imageSide = 1200;
const thumbSide = 160;

export const photoUrl = (base64: string) => "data:image/jpeg;base64," + base64;

function drawJpeg(source: CanvasImageSource, crop: { x: number; y: number; width: number; height: number }, width: number, height: number, quality: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  // JPEG no tiene transparencia: sin fondo, un PNG recortado saldría sobre negro.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  return { canvas, base64: canvas.toDataURL("image/jpeg", quality).split(",")[1] };
}

// Reduce la foto en el dispositivo. Volver a codificarla también quita sus
// metadatos, entre ellos la ubicación donde se tomó.
export async function preparePhoto(file: File): Promise<NewPhoto> {
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    const { naturalWidth: width, naturalHeight: height } = source;
    const scale = Math.min(1, imageSide / Math.max(width, height));
    const full = drawJpeg(source, { x: 0, y: 0, width, height }, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), .82);
    const side = Math.min(full.canvas.width, full.canvas.height);
    const center = { x: (full.canvas.width - side) / 2, y: (full.canvas.height - side) / 2, width: side, height: side };
    const thumb = drawJpeg(full.canvas, center, thumbSide, thumbSide, .8);
    if (!full.base64 || full.base64.length > photoLimits.image || !thumb.base64) throw new Error();
    return { id: crypto.randomUUID(), image: full.base64, thumb: thumb.base64 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type LoadPhoto = (path: string) => Promise<string>;
const PhotoContext = createContext<LoadPhoto>(() => Promise.reject(new Error()));

// La API pide el token en cada petición, así que las fotos no pueden ir directo en src.
// Se guardan en memoria mientras la sesión está abierta y nunca en el dispositivo.
export function PhotoProvider({ sessionToken, children }: { sessionToken: () => Promise<string>; children: ReactNode }) {
  const token = useRef(sessionToken);
  token.current = sessionToken;
  const cache = useRef(new Map<string, Promise<string>>());
  const [load] = useState(() => (path: string) => {
    const known = cache.current.get(path);
    if (known) return known;
    const request = (async () => {
      const response = await fetch("/api/fotos/" + path, { headers: { Authorization: "Bearer " + await token.current() } });
      if (!response.ok) throw new Error();
      return URL.createObjectURL(await response.blob());
    })();
    cache.current.set(path, request);
    request.catch(() => cache.current.delete(path));
    return request;
  });
  useEffect(() => {
    const photos = cache.current;
    return () => {
      for (const request of photos.values()) request.then(URL.revokeObjectURL, () => undefined);
      photos.clear();
    };
  }, []);
  return <PhotoContext value={load}>{children}</PhotoContext>;
}

function usePhoto(path: string | null) {
  const load = useContext(PhotoContext);
  const [photo, setPhoto] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    load(path).then(url => { if (active) setPhoto({ path, url }); }, () => { if (active) setPhoto({ path, url: null }); });
    return () => { active = false; };
  }, [path, load]);
  const current = photo?.path === path ? photo : null;
  return { url: current?.url ?? null, failed: current?.url === null };
}

// La inicial queda debajo mientras llega la foto, y se ve si no hay o no carga.
export function DogAvatar({ name, photoId, preview }: { name: string; photoId: string | null; preview?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  // Solo se piden las fotos cercanas a la pantalla.
  useEffect(() => {
    if (near || !photoId) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); }, { rootMargin: "300px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [near, photoId]);
  const { url } = usePhoto(near && photoId ? photoId + "/mini" : null);
  const source = preview ?? url;
  return (
    <span className="dog-avatar" aria-hidden="true" ref={ref}>
      {Array.from(name.trim())[0]?.toUpperCase()}
      {source && <img src={source} alt=""/>}
    </span>
  );
}

export function DogPhoto({ name, photoId }: { name: string; photoId: string }) {
  const { url, failed } = usePhoto(photoId);
  return (
    <div className="dog-photo">
      {url ? <img src={url} alt={"Foto de " + name}/> : <span className="missing" role="status">{failed ? "No se pudo cargar la foto." : "Cargando foto…"}</span>}
    </div>
  );
}
