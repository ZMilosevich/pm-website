import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  getEventPageMetadata,
  isSafeEventSlug,
  parsePublicEventsFeed,
  serializeStructuredData,
  type PublicRunEventWithIdentity,
} from "./event-data";
import { PublicRunPage } from "./pages/PublicRunPage";
import "./styles/global.css";
import "./styles/public-run.css";

document.documentElement.classList.add("js");

const rootElement = document.getElementById("root")!;
const errorNotice = document.getElementById("run-data-error")!;
const loader = document.getElementById("run-loader")!;

function getRouteSlug() {
  const match = window.location.pathname.match(/^\/r\/([^/]+)\/?$/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function setMetaContent(selector: string, content: string) {
  const element = document.head.querySelector<HTMLMetaElement>(selector);
  if (element) element.content = content;
}

function updatePageMetadata(event: PublicRunEventWithIdentity) {
  const metadata = getEventPageMetadata(event);
  document.title = metadata.title;
  setMetaContent('meta[name="description"]', metadata.description);
  setMetaContent('meta[property="og:title"]', metadata.title);
  setMetaContent('meta[property="og:description"]', metadata.description);
  setMetaContent('meta[property="og:url"]', metadata.canonicalUrl);
  setMetaContent('meta[name="twitter:title"]', metadata.title);
  setMetaContent('meta[name="twitter:description"]', metadata.description);
  document
    .querySelector<HTMLLinkElement>('link[rel="canonical"]')
    ?.setAttribute("href", metadata.canonicalUrl);

  const structuredData = document.head.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"]',
  );
  if (structuredData) structuredData.textContent = serializeStructuredData(metadata);
}

function showError(message?: string, canRetry = true) {
  const notice = errorNotice.querySelector("span");
  if (notice && message) notice.textContent = message;
  const retry = errorNotice.querySelector("button");
  if (retry) retry.hidden = !canRetry;
  errorNotice.hidden = false;
}

async function loadEvent() {
  errorNotice.hidden = true;
  loader.hidden = false;
  rootElement.inert = true;

  try {
    const slug = getRouteSlug();
    if (!isSafeEventSlug(slug)) {
      showError("Event not found.", false);
      return;
    }

    const response = await fetch(`/r/${slug}/event.json`, { cache: "no-cache" });
    if (!response.ok) throw new Error("Could not load the event");

    const event = parsePublicEventsFeed([await response.json()])[0];
    if (event.slug !== slug) throw new Error("The event data does not match the route");

    updatePageMetadata(event);
    createRoot(rootElement).render(
      <StrictMode>
        <PublicRunPage event={event} shareUrl={window.location.href} />
      </StrictMode>,
    );
  } catch {
    showError();
  } finally {
    loader.hidden = true;
    rootElement.inert = false;
  }
}

errorNotice.querySelector("button")?.addEventListener("click", loadEvent);
void loadEvent();
