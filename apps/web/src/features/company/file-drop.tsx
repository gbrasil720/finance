import { useState } from "react";
import { Statement, UploadTray } from "./icons";
export function FileDrop({
  accept,
  hint,
  disabled,
  onFile,
}: {
  accept: string;
  hint: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const [name, setName] = useState<string>();
  const [over, setOver] = useState(false);
  function pick(file?: File) {
    if (!file || disabled) return;
    setName(file.name);
    onFile(file);
  }
  return (
    <label
      className="file-drop"
      data-over={over && !disabled}
      data-chosen={!!name}
      data-disabled={!!disabled}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        className="sr-only"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {name && !over ? <Statement /> : <UploadTray />}
      <span className="file-drop-copy">
        <strong aria-live="polite">
          {over && !disabled
            ? "Solte o arquivo aqui"
            : (name ?? "Arraste o arquivo aqui")}
        </strong>
        <span className="file-drop-hint">{hint}</span>
      </span>
      <span className="file-drop-action">
        {name ? "Trocar arquivo" : "Escolher arquivo"}
      </span>
    </label>
  );
}
