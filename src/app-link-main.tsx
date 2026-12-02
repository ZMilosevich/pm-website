import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Logo } from "./components/Logo";
import { StoreBadges } from "./components/StoreBadges";
import { siteConfig } from "./config";
import { getDevicePlatform } from "./device-platform";
import "./styles/global.css";
import "./styles/app-link.css";

const invite = {
  title: "You’re invited to PaceMatcher",
  description: "Find runners near you who share your pace and goals. Download PaceMatcher to get started.",
};

const tracker = {
  title: "Track your run",
  description: "Open PaceMatcher and tap Tracker to record a run. If you’re new to PaceMatcher, install it from your app store below.",
};

const explore = {
  title: "Explore running stories and tips",
  description: "Explore brings together training stories and fitness tips. Download PaceMatcher and open the Explore tab to start reading.",
};

const connect = {
  title: "Connect with a runner",
  description: "Install or update PaceMatcher on this device. Then open PaceMatcher, open the Find menu, choose My QR code, then tap Scan and scan the runner’s code again.",
};

const pages = { tracker, explore, connect };
const root = document.getElementById("root")!;
const { page: pageName } = root.dataset;
const page = pageName === "tracker" || pageName === "explore" || pageName === "connect"
  ? pages[pageName]
  : invite;

if (pageName === "connect") {
  const platform = getDevicePlatform();
  if (platform === "ios") {
    window.location.replace(siteConfig.appStoreUrl);
  } else if (platform === "android") {
    window.location.replace(siteConfig.googlePlayUrl);
  }
}

createRoot(root).render(
  <StrictMode>
    <header className="site-header site-header--no-nav">
      <div className="site-header__inner">
        <Logo href="/" />
      </div>
    </header>
    <main className="app-link">
      <h1>{page.title}</h1>
      <p>{page.description}</p>
      <StoreBadges />
    </main>
  </StrictMode>,
);
