import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import "./ExportMenu.css";

type Props = {
  disabled: boolean;
  onImage: () => void;
  onModel: (format: "glb" | "fbx") => Promise<void>;
};

export function ExportMenu({ disabled, onImage, onModel }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open && !error) return;
    function dismiss(event: Event) {
      if (menu.current?.contains(event.target as Node)) return;
      setOpen(false);
      setError("");
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open, error]);

  async function choose(format: "image" | "glb" | "fbx") {
    setOpen(false);
    trigger.current?.focus();
    if (format === "image") return onImage();
    setBusy(true);
    try {
      await onModel(format);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not export this model.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="menu-dropdown export-menu" ref={menu} onKeyDown={(event) => {
      if (event.key === "Escape") {
        setOpen(false);
        setError("");
        trigger.current?.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        const index = items.findIndex(item => item === document.activeElement);
        const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? items.length - 1 : index - 1;
        if (open) items[next % items.length]?.focus();
        else setOpen(true);
      }
    }}>
      <button ref={trigger} type="button" disabled={disabled || busy} aria-haspopup="menu" aria-expanded={open}
        className="toolbar-button toolbar-button--accent menu-button--dropdown"
        onClick={() => { setOpen(!open); setError(""); }}>
        {busy ? "Exporting..." : "Export"}
        <FontAwesomeIcon icon={faChevronDown} className={open ? "menu-button-caret is-open" : "menu-button-caret"} />
      </button>
      {open && <div className="menu-dropdown-panel" role="menu" aria-label="Export type">
        <button className="menu-dropdown-item" type="button" role="menuitem" onClick={() => choose("image")}>Image</button>
        <button className="menu-dropdown-item" type="button" role="menuitem" onClick={() => choose("glb")}>
          Blender <span aria-hidden="true">.glb</span>
        </button>
        <button className="menu-dropdown-item" type="button" role="menuitem" onClick={() => choose("fbx")}>
          FBX <span aria-hidden="true">.fbx</span>
        </button>
      </div>}
      {error && <div className="menu-dropdown-panel" role="alert">{error}</div>}
    </div>
  );
}
