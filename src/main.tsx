import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";

import App from "./App";
import "./index.css";

const convexUrl = import.meta.env.VITE_CONVEX_URL;
if (typeof convexUrl !== "string" || convexUrl === "") {
  throw new Error(
    "VITE_CONVEX_URL is not set. Run `npx convex dev` to provision a deployment and write .env.local.",
  );
}

const convex = new ConvexReactClient(convexUrl);

const container = document.getElementById("root");
if (container === null) throw new Error("Root element #root is missing from index.html");

createRoot(container).render(
  <StrictMode>
    <ConvexAuthProvider client={convex}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ConvexAuthProvider>
  </StrictMode>,
);
