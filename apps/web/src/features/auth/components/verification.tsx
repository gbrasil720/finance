import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useState } from "react";
import { destination, unwrap, useAction } from "@/features/company/common";
import { authClient } from "../lib/auth-client";
export function Verification({ onVerified }: { onVerified?: () => void }) {
  const [backup, set] = useState(false);
  const action = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const code = String(new FormData(e.currentTarget).get("code")).trim();
        action.run(async () => {
          if (backup)
            unwrap(await authClient.twoFactor.verifyBackupCode({ code }));
          else unwrap(await authClient.twoFactor.verifyTotp({ code }));
          if (onVerified) onVerified();
          else location.assign(destination());
        }, "Código inválido ou expirado. Tente novamente.");
      }}
    >
      <Label>
        {backup ? "Código de recuperação" : "Código de 6 dígitos do aplicativo"}
        <Input
          key={String(backup)}
          name="code"
          maxLength={backup ? undefined : 6}
          autoComplete="one-time-code"
          required
          inputMode={backup ? "text" : "numeric"}
          pattern={backup ? undefined : "[0-9]{6}"}
        />
      </Label>
      {action.feedback}
      <Button type="submit" disabled={action.busy}>
        {action.busy ? "Verificando…" : "Confirmar código"}
      </Button>
      {!onVerified && (
        <Button
          type="button"
          variant="ghost"
          disabled={action.busy}
          onClick={() => set(!backup)}
        >
          {backup ? "Usar aplicativo" : "Usar código de recuperação"}
        </Button>
      )}
    </form>
  );
}
