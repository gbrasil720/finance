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
      data-over={over}
      data-disabled={!!disabled}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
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
      <span className="file-drop-icon">
        {name ? <Statement /> : <UploadTray />}
      </span>
      <strong>{name ?? "Arraste o arquivo aqui"}</strong>
      <span>
        {name
          ? "Clique ou arraste outro para trocar"
          : "ou clique para escolher"}
      </span>
      <span className="file-drop-hint">{hint}</span>
    </label>
  );
}
