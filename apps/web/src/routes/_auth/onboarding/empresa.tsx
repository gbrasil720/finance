import { createFileRoute } from "@tanstack/react-router";
import { Company } from "@/features/company/company";
export const Route = createFileRoute("/_auth/onboarding/empresa")({
  component: () => <Company create />,
});
