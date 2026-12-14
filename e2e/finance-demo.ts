import type { Page } from "@playwright/test";
import { demoResponse } from "../apps/web/demo-data";

export async function financeDemo(page: Page) {
  await page.route(/\/(api\/auth|rpc)\//, (route) => {
    const request = route.request();
    const json = demoResponse(
      new URL(request.url()).pathname,
      request.postDataJSON()?.json,
    );
    return json === undefined
      ? route.fulfill({ status: 403 })
      : route.fulfill({ json });
  });
}
