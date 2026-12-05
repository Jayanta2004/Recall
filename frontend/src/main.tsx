import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ToastProvider } from "./components/ui";
import "./styles.css";

// Apply the saved theme before first paint to avoid a flash.
const saved = localStorage.getItem("recall.theme");
document.documentElement.dataset.theme = saved === "dark" || saved === "light" ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

// Get this browser's private storage ID (a cookie) before the app's first requests,
// so parallel requests on a first visit all use the same ID. Offline is handled by the app.
// A sleeping server (free hosting) can take a while to answer, so say so instead of showing a blank page.
const root = document.getElementById("root")!;
const waiting = setTimeout(() => {
  root.innerHTML = `<div class="boot"><span class="spinner"></span><p>Waking up the server…</p><p class="boot-note">This can take up to a minute after a quiet spell.</p></div>`;
}, 1500);
await fetch("/api/me").catch(() => {});
clearTimeout(waiting);

root.replaceChildren();
createRoot(root).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
