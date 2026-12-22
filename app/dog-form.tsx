import { Camera, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { sizes, type Dog, type NewPhoto } from "../lib/cartilla";
import { DogAvatar, photoUrl, preparePhoto } from "./photos";

// photo sin definir conserva la foto actual; null la quita.
export type DogFields = { name: string; size: string; photo?: NewPhoto | null };

export default function DogForm({ dog, saving, error, onSave, onCancel }: {
  dog?: Dog; saving: boolean; error: string; onSave: (fields: DogFields) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(dog?.name ?? "");
  const [photo, setPhoto] = useState<NewPhoto | null>();
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const hasPhoto = photo === undefined ? Boolean(dog?.photoId) : photo !== null;

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Se vacía para que elegir otra vez el mismo archivo también cuente como cambio.
    event.target.value = "";
    if (!file) return;
    setPreparing(true);
    setPhotoError("");
    try {
      setPhoto(await preparePhoto(file));
    } catch {
      setPhotoError("No se pudo abrir esa imagen. Prueba con una foto JPG o PNG.");
    } finally {
      setPreparing(false);
    }
  }

  function removePhoto() {
    setPhoto(dog?.photoId ? null : undefined);
    setPhotoError("");
    input.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ name, size: String(new FormData(event.currentTarget).get("size")), photo });
  }

  return (
    <form onSubmit={submit}>
      <div>
        <div className="photo-field">
          <DogAvatar name={name || "?"} photoId={photo === undefined ? dog?.photoId ?? null : null} preview={photo ? photoUrl(photo.thumb) : undefined}/>
          <div className="photo-actions">
            <label className="photo-button">
              <input ref={input} type="file" accept="image/*" className="sr-only" disabled={preparing || saving} onChange={choosePhoto}/>
              <span className="secondary"><Camera size={18}/> {preparing ? "Preparando…" : hasPhoto ? "Cambiar foto" : "Agregar foto"}</span>
            </label>
            {hasPhoto && <button type="button" className="text-button remove-photo" disabled={preparing || saving} onClick={removePhoto}><Trash2 size={17}/> Quitar foto</button>}
          </div>
        </div>
        {photoError && <p className="error photo-error" role="alert">{photoError}</p>}
      </div>
      <label>Nombre <input name="name" required maxLength={100} autoComplete="off" autoCapitalize="words" data-autofocus value={name} onChange={event => setName(event.target.value)}/></label>
      <label>Tamaño <select name="size" required defaultValue={dog?.size ?? ""}><option value="" disabled>Selecciona su tamaño</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
      <div className="modal-footer">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" disabled={saving} onClick={onCancel}>Cancelar</button><button className="primary" disabled={saving || preparing}>{saving ? "Guardando…" : "Guardar ficha"}</button></div>
      </div>
    </form>
  );
}
