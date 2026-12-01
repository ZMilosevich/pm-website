import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  getLegacyEventShareUrl,
  getPublicRunMetadata,
  serializeStructuredData,
  type PublicRunEvent,
} from "./event-data";
import { PublicRunPage } from "./pages/PublicRunPage";
import "./styles/global.css";
import "./styles/public-run.css";

document.documentElement.classList.add("js");

const eventSources = new Map([
  ["greenlake-sun-2026", "/r/greenlake-sun/event.json"],
  ["seattle-marathon-2026", "/r/seattle-marathon-2026/event.json"],
]);

const rootElement = document.getElementById("root")!;
const errorNotice = document.getElementById("run-data-error")!;
const loader = document.getElementById("run-loader")!;

function getEventSource() {
  const slug = new URLSearchParams(window.location.search).get("runclub_events") ?? "";
  const eventUrl = eventSources.get(slug);
  if (!eventUrl) return null;

  return { eventUrl, shareUrl: getLegacyEventShareUrl(slug) };
}

function setMetaContent(selector: string, content: string) {
  const element = document.head.querySelector<HTMLMetaElement>(selector);
  if (element) element.content = content;
}

function updatePageMetadata(event: PublicRunEvent, shareUrl: string) {
  const metadata = getPublicRunMetadata(event, shareUrl);

  document.title = metadata.title;
  setMetaContent('meta[name="description"]', metadata.description);
  setMetaContent('meta[name="robots"]', "noindex, nofollow");
  setMetaContent('meta[property="og:title"]', metadata.title);
  setMetaContent('meta[property="og:description"]', metadata.description);
  setMetaContent('meta[property="og:url"]', shareUrl);
  setMetaContent('meta[name="twitter:title"]', metadata.title);
  setMetaContent('meta[name="twitter:description"]', metadata.description);

  document
    .querySelector<HTMLLinkElement>('link[rel="canonical"]')
    ?.setAttribute("href", shareUrl);

  const structuredData = document.head.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"]',
  );
  if (structuredData) structuredData.textContent = serializeStructuredData(metadata);
}

async function loadRun() {
  errorNotice.hidden = true;
  loader.hidden = false;
  rootElement.inert = true;

  try {
    const eventSource = getEventSource();
    if (!eventSource) {
      const message = errorNotice.querySelector("span");
      if (message) message.textContent = "Run event not found.";
      const retry = errorNotice.querySelector("button");
      if (retry) retry.hidden = true;
      errorNotice.hidden = false;
      return;
    }
    const { eventUrl, shareUrl } = eventSource;
    const response = await fetch(eventUrl, { cache: "no-cache" });
    if (!response.ok) throw new Error("Could not load the run event");

    const event: PublicRunEvent = await response.json();
    if (
      !event?.title ||
      !event.area ||
      (!event.club && !event.organizer) ||
      !Array.isArray(event.attendeesPreview)
    ) {
      throw new Error("Invalid run event data");
    }

    updatePageMetadata(event, shareUrl);
    createRoot(rootElement).render(
      <StrictMode>
        <PublicRunPage event={event} shareUrl={shareUrl} />
      </StrictMode>,
    );
  } catch {
    errorNotice.hidden = false;
  } finally {
    loader.hidden = true;
    rootElement.inert = false;
  }
}

errorNotice.querySelector("button")?.addEventListener("click", loadRun);
void loadRun();
