import { useRef, useState } from "react";
import { readCapeTexture } from "../../lib/capeTexture";
import "./CapeUpload.css";

type Props = {
  cape?: string;
  disabled?: boolean;
  onChange: (cape: string | undefined) => void;
};

export function CapeUpload({ cape, disabled, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  return (
    <div className="cape-upload">
      <p className="modal-section-copy">Upload a 10 × 16 pixel PNG for your avatar's cape.</p>
      {cape && <img className="cape-upload-preview" src={cape} alt="Cape texture" />}
      <input
        ref={input}
        hidden
        type="file"
        accept=".png,image/png"
        aria-label="Cape texture PNG"
        disabled={disabled || loading}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setLoading(true);
          setError("");
          try {
            onChange(await readCapeTexture(file));
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Unable to read this cape texture.");
          } finally {
            setLoading(false);
          }
        }}
      />
      <div className="cape-upload-actions">
        <button className="toolbar-button" type="button" disabled={disabled || loading} onClick={() => input.current?.click()}>
          {loading ? "Loading cape…" : cape ? "Replace cape" : "Upload cape"}
        </button>
        {cape && <button className="toolbar-button" type="button" disabled={disabled || loading} onClick={() => { setError(""); onChange(undefined); }}>Remove cape</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
