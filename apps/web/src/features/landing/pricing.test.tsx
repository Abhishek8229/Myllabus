// @vitest-environment happy-dom

import { lifetimePacks } from "@myllabus/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppProviders } from "../app/providers.client.tsx";
import { HeaderActions } from "../app/shell.client.tsx";
import type { Viewer } from "../auth/session.ts";
import { PricingCards } from "./pricing.client.tsx";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const sdkUrl = "https://checkout.razorpay.com/v1/checkout.js";
const learner: Viewer = {
  id: "buyer",
  name: "Buyer",
  email: "buyer@example.test",
  image: null,
};
const order = {
  orderId: "order_fixture",
  amount: 17900,
  currency: "INR",
  keyId: "rzp_test_fixture",
};
const proof = {
  razorpay_order_id: order.orderId,
  razorpay_payment_id: "pay_fixture",
  razorpay_signature: "a".repeat(64),
};
const opened = vi.fn();
type CheckoutOptions = ConstructorParameters<
  NonNullable<Window["Razorpay"]>
>[0];
let options: CheckoutOptions | undefined;
let requestedScript: HTMLScriptElement | undefined;
let initialRead: boolean;
let container: HTMLDivElement;
let root: Root;
const fetchApi = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
  (url) => {
    switch (url) {
      case "/api/billing/razorpay/order":
        return Promise.resolve(Response.json(order, { status: 201 }));
      case "/api/billing/razorpay/verify":
        return Promise.resolve(
          Response.json({
            status: "paid",
            balances: { courseCredits: 7, tutorMessages: 43, unlimited: false },
          }),
        );
      case "/api/me/limits":
        if (initialRead) {
          initialRead = false;
          return Promise.resolve(
            Response.json({
              courseCredits: 2,
              tutorMessages: 3,
              unlimited: false,
            }),
          );
        }
        break;
    }
    return Promise.resolve(new Response(null, { status: 503 }));
  },
);

beforeEach(() => {
  initialRead = true;
  options = undefined;
  requestedScript = undefined;
  opened.mockClear();
  fetchApi.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchApi);
  vi.spyOn(document.head, "append").mockImplementation((element) => {
    if (element instanceof HTMLScriptElement) requestedScript = element;
  });
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  delete window.Razorpay;
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function render(viewer: Viewer | null) {
  return act(() => {
    root.render(
      <AppProviders viewer={viewer} authAvailable>
        <HeaderActions />
        <PricingCards packs={lifetimePacks} forks={20} />
      </AppProviders>,
    );
    return Promise.resolve();
  });
}

function click(label: string) {
  const button = [...container.querySelectorAll("button")].find(
    (item) => item.textContent === label,
  );
  if (!button) throw new Error("Missing button " + label);
  button.click();
}

it("shows rupee prices and prompts guests to sign in before starting checkout", async () => {
  await render(null);
  expect(container.querySelector('[aria-label="₹179"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="₹269"]')).not.toBeNull();
  act(() => {
    click("Buy Builder");
  });
  expect(container.querySelector("dialog[open]")?.textContent).toContain(
    "Sign in to buy a credit pack",
  );
  expect(requestedScript).toBeUndefined();
  expect(fetchApi).not.toHaveBeenCalled();
});

it("opens checkout with the server order and updates the navbar and toast from verification", async () => {
  await render(learner);
  expect(container.textContent).toContain("2 credits");
  act(() => {
    click("Buy Starter");
  });
  const element = requestedScript;
  if (!element) throw new Error("Checkout script was not loaded");
  expect(element.src).toBe(sdkUrl);
  await act(() => {
    window.Razorpay = class {
      constructor(value: CheckoutOptions) {
        options = value;
      }
      open = opened;
    };
    element.dispatchEvent(new Event("load"));
    return Promise.resolve();
  });
  expect(opened).toHaveBeenCalledOnce();
  expect(options).toMatchObject({
    order_id: order.orderId,
    amount: 17900,
    currency: "INR",
    key: order.keyId,
  });
  expect(fetchApi).toHaveBeenCalledWith(
    "/api/billing/razorpay/order",
    expect.objectContaining({ body: JSON.stringify({ packId: "starter" }) }),
  );
  await act(() => {
    options?.handler(proof);
    return Promise.resolve();
  });
  expect(fetchApi).toHaveBeenCalledWith(
    "/api/billing/razorpay/verify",
    expect.objectContaining({ body: JSON.stringify(proof) }),
  );
  expect(container.textContent).toContain("7 credits");
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Starter pack added",
  );
});
