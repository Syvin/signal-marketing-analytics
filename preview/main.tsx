/**
 * Entry point for the static preview build.
 *
 * `MemoryRouter`, not `BrowserRouter`: this bundle is served from wherever it is
 * dropped — a subfolder, a file share, a static host — and a history router
 * would ask that server for `/social` and get a 404. Routing entirely in memory
 * means the sidebar works no matter what the URL underneath says.
 *
 * There is no ConvexAuthProvider here because the mocked `convex/react` needs no
 * client; `Authenticated` simply renders its children.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

import App from "../src/App";
// `preview.css` is `../src/index.css` plus an `@source` pointing Tailwind at
// `src/` — see the comment in that file.
import "./preview.css";

function PreviewBanner() {
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        insetInline: 0,
        top: 0,
        zIndex: 9999,
        boxSizing: "border-box",
        height: "var(--preview-banner-h)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 12px",
        fontSize: "11px",
        letterSpacing: "0.05em",
        // Deliberately not a themed component and deliberately low-contrast: it
        // has to be unmistakably NOT part of the product's own chrome.
        color: "rgba(232,236,242,0.55)",
        background: "rgba(232,236,242,0.045)",
        borderBottom: "1px dashed rgba(232,236,242,0.14)",
        backdropFilter: "blur(4px)",
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
      }}
    >
      PREVIEW — sample data, not live
    </div>
  );
}

const container = document.getElementById("root");
if (container === null) throw new Error("Root element #root is missing from index.html");

createRoot(container).render(
  <StrictMode>
    <PreviewBanner />
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>
  </StrictMode>,
);
