import { getEventPagePath, type PublicRunEventWithIdentity } from "./event-data";

const raceDirectoryUrl = "https://pacematcher.com/races/";
const headMarker = "<!-- RACE_DIRECTORY_HEAD -->";
const bodyMarker = "<!-- RACE_DIRECTORY_BODY -->";

type RaceGroups = {
  upcoming: PublicRunEventWithIdentity[];
  past: PublicRunEventWithIdentity[];
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function serializeStructuredData(value: Record<string, unknown>): string {
  return JSON.stringify(value, null, 2)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function getRaceGroups(
  events: PublicRunEventWithIdentity[],
  now: Date,
): RaceGroups {
  const nowMs = now.getTime();
  const races = events.filter((event) => event.kind === "race");
  const upcoming: PublicRunEventWithIdentity[] = [];
  const past: PublicRunEventWithIdentity[] = [];

  for (const event of races) {
    if (event.status === "past" || Date.parse(event.startsAt) < nowMs) {
      past.push(event);
    } else {
      upcoming.push(event);
    }
  }

  upcoming.sort(
    (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
  );
  past.sort(
    (left, right) => Date.parse(right.startsAt) - Date.parse(left.startsAt),
  );

  return { upcoming, past };
}

function getEventLocation(event: PublicRunEventWithIdentity): string {
  const venue = event.area.label.trim() || event.area.name.trim();
  const city = event.city.trim();

  if (!venue) return city;
  if (!city || venue.toLocaleLowerCase().includes(city.toLocaleLowerCase())) {
    return venue;
  }
  return `${venue}, ${city}`;
}

function formatEventDate(event: PublicRunEventWithIdentity): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: event.timezone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(event.startsAt));
}

function getStatusLabel(
  event: PublicRunEventWithIdentity,
  isPast: boolean,
): string {
  if (event.status === "cancelled") return "Cancelled";
  if (isPast || event.status === "past") return "Past";
  if (event.status === "full") return "Full";
  return "Open";
}

function renderRaceGroup(
  title: string,
  id: string,
  description: string,
  races: PublicRunEventWithIdentity[],
  isPast: boolean,
): string {
  if (races.length === 0) return "";

  const items = races
    .map((event) => {
      const titleId = `race-title-${event.slug}`;
      const location = getEventLocation(event);
      const status = getStatusLabel(event, isPast);
      const statusClass =
        status === "Cancelled" || status === "Past" || status === "Full"
          ? "race-entry__status race-entry__status--muted"
          : "race-entry__status";
      const locationMarkup = location
        ? `<p class="race-entry__location">${escapeHtml(location)}</p>`
        : "";

      return [
        "<li>",
        `<a class="race-entry" href="${escapeHtml(getEventPagePath(event.slug))}" aria-labelledby="${titleId}">`,
        '<div class="race-entry__main">',
        `<time class="race-entry__date" datetime="${escapeHtml(event.startsAt)}">${escapeHtml(formatEventDate(event))}</time>`,
        `<span class="${statusClass}">${escapeHtml(status)}</span>`,
        `<span class="race-entry__title" id="${titleId}">${escapeHtml(event.title)}</span>`,
        locationMarkup,
        "</div>",
        '<span class="race-entry__action" aria-hidden="true">View race <span>&rarr;</span></span>',
        "</a>",
        "</li>",
      ]
        .filter(Boolean)
        .join("");
    })
    .join("\n");

  return [
    `<section class="races-group" aria-labelledby="${id}">`,
    '<div class="races-group__heading">',
    "<div>",
    `<p class="races-group__label">${races.length} ${races.length === 1 ? "race" : "races"}</p>`,
    `<h2 id="${id}">${escapeHtml(title)}</h2>`,
    "</div>",
    `<p>${escapeHtml(description)}</p>`,
    "</div>",
    `<ol class="race-list">${items}</ol>`,
    "</section>",
  ].join("\n");
}

function renderRaceDirectoryHead(): string {
  const title = "Races | PaceMatcher";
  const description = "Browse upcoming and past races listed on PaceMatcher.";
  const imageUrl = "https://pacematcher.com/images/og-pacematcher.jpg";
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Races on PaceMatcher",
    description,
    url: raceDirectoryUrl,
    isPartOf: {
      "@type": "WebSite",
      name: "PaceMatcher",
      url: "https://pacematcher.com/",
    },
  };

  return [
    `<title>${escapeHtml(title)}</title>`,
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />',
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${raceDirectoryUrl}" />`,
    '<meta property="og:locale" content="en_US" />',
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${raceDirectoryUrl}" />`,
    '<meta property="og:site_name" content="PaceMatcher" />',
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${imageUrl}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:type" content="image/jpeg" />',
    '<meta property="og:image:alt" content="Runners sharing a run on a waterfront at sunset" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${imageUrl}" />`,
    '<meta name="twitter:image:alt" content="Runners sharing a run on a waterfront at sunset" />',
    `<script type="application/ld+json">${serializeStructuredData(structuredData)}</script>`,
  ].join("\n    ");
}

export function renderRaceDirectoryBody(
  events: PublicRunEventWithIdentity[],
  now = new Date(),
): string {
  const races = events.filter((event) => event.kind === "race");
  const { upcoming, past } = getRaceGroups(events, now);
  const raceCountLabel = `${races.length} ${races.length === 1 ? "race" : "races"}`;

  if (races.length === 0) {
    return [
      '<section class="races-intro" aria-labelledby="races-title">',
      '<p class="eyebrow">Race directory</p>',
      '<h1 id="races-title">Races</h1>',
      "<p>Upcoming and past races on PaceMatcher.</p>",
      `<p class="races-count" aria-label="${raceCountLabel} listed">${raceCountLabel}</p>`,
      "</section>",
      '<section class="races-empty" aria-labelledby="races-empty-title">',
      '<h2 id="races-empty-title">No races listed yet.</h2>',
      "<p>New races will appear here as they are added to PaceMatcher.</p>",
      '<a class="button button--outline" href="/">Explore PaceMatcher</a>',
      "</section>",
    ].join("\n");
  }

  return [
    '<section class="races-intro" aria-labelledby="races-title">',
    '<p class="eyebrow">Race directory</p>',
    '<h1 id="races-title">Races</h1>',
    "<p>Upcoming and past races on PaceMatcher.</p>",
    `<p class="races-count" aria-label="${raceCountLabel} listed">${raceCountLabel}</p>`,
    "</section>",
    renderRaceGroup(
      "Upcoming",
      "upcoming-races",
      "Soonest first.",
      upcoming,
      false,
    ),
    renderRaceGroup(
      "Past",
      "past-races",
      "Most recent first.",
      past,
      true,
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

export function injectRaceDirectoryPage(
  template: string,
  events: PublicRunEventWithIdentity[],
  now = new Date(),
): string {
  if (!template.includes(headMarker) || !template.includes(bodyMarker)) {
    throw new Error("Race directory template is missing its render markers");
  }

  return template
    .replace(headMarker, () => renderRaceDirectoryHead())
    .replace(bodyMarker, () => renderRaceDirectoryBody(events, now));
}
