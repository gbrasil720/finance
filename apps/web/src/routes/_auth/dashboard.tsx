import { env } from "@gestor-financeiro/env/web";
import { Button } from "@gestor-financeiro/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_auth/dashboard")({
  component: RouteComponent,
});

function RouteComponent() {
  const { session } = Route.useRouteContext();

  return (
    <div>
      <h1>Dashboard</h1>
      <p>Welcome {session.data?.user.name}</p>
      <Button
        onClick={async () => {
          const baseUrl = env.VITE_SERVER_URL;
          const response = await fetch(
            `${baseUrl}/api/payments/abacatepay/checkout`,
            {
              method: "POST",
            },
          );
          if (!response.ok) return;
          const payload = (await response.json()) as {
            data?: { url?: string };
          };
          if (payload.data?.url) {
            window.location.href = payload.data.url;
          }
        }}
      >
        Open Checkout
      </Button>
    </div>
  );
}
