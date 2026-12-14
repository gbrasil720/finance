import { useState } from "react";
import { Statement, UploadTray } from "./icons";
export function FileDrop({
  accept,
  hint,
  disabled,
  onFile,
  onFiles,
}: {
  accept: string;
  hint: string;
  disabled?: boolean;
} & (
  | { onFile: (file: File) => void; onFiles?: never }
  | { onFiles: (files: File[]) => void; onFile?: never }
)) {
  const [name, setName] = useState<string>();
  const [over, setOver] = useState(false);
  function pick(files: FileList | null) {
    const file = files?.[0];
    if (!files || !file || disabled) return;
    if (onFiles) {
      onFiles(Array.from(files));
      return;
    }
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
        pick(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={!!onFiles}
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      {name && !over ? <Statement /> : <UploadTray />}
      <span className="file-drop-copy">
        <strong aria-live="polite">
          {onFiles
            ? over
              ? "Solte os arquivos aqui"
              : "Arraste os XML aqui"
            : over && !disabled
              ? "Solte o arquivo aqui"
              : (name ?? "Arraste o arquivo aqui")}
        </strong>
        <span className="file-drop-hint">{hint}</span>
      </span>
      <span className="file-drop-action">
        {onFiles
          ? "Escolher arquivos"
          : name
            ? "Trocar arquivo"
            : "Escolher arquivo"}
      </span>
    </label>
  );
}
