import { createFileRoute } from "@tanstack/react-router";
import { Verification } from "@/features/auth/components/verification";
import { Center } from "@/features/company/common";
export const Route = createFileRoute("/verificar")({
  component: () => (
    <Center title="Verificação em duas etapas">
      <Verification />
    </Center>
  ),
});
