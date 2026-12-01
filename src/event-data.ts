export type EventStatus = "open" | "full" | "past" | "cancelled";
export type EventKind = "run" | "race";

export type PublicRunEvent = {
  title: string;
  description: string;
  kind?: EventKind;
  status: EventStatus;
  city: string;
  startsAt: string;
  timezone: string;
  distanceMeters?: number;
  distances?: Array<{
    label: string;
    distanceMeters: number;
  }>;
  groupPaceSecondsPerKm?: number;
  allowsWalkers?: boolean;
  capacity?: number;
  attendeeCount: number;
  club?: {
    name: string;
  };
  organizer?: {
    name: string;
  };
  area: {
    name: string;
    label: string;
    detail: string;
    latitude: number;
    longitude: number;
    zoom: number;
    course?: {
      label: string;
      url: string;
    } | null;
  };
  attendeesPreview: Array<{
    firstName: string;
    paceSecondsPerKm?: number;
    isWalker?: boolean;
  }>;
  attendeesHidden: number;
};

export type PublicRunEventWithIdentity = PublicRunEvent & {
  id: number;
  slug: string;
};

export type EventPageMetadata = {
  title: string;
  description: string;
  canonicalUrl: string;
  organizerName: string;
  structuredData: Record<string, unknown>;
};

export const EVENT_FEED_URL =
  "https://backend.pacematcher.com/events/details/?show_all=true";
export const EVENT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const eventStatuses = new Set<EventStatus>(["open", "full", "past", "cancelled"]);
const eventKinds = new Set<EventKind>(["run", "race"]);

function invalid(message: string): never {
  throw new Error(`Invalid public events feed: ${message}`);
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalid(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(
  value: unknown,
  label: string,
  { allowEmpty = true }: { allowEmpty?: boolean } = {},
): string {
  if (typeof value !== "string" || (!allowEmpty && value.trim().length === 0)) {
    invalid(`${label} must be ${allowEmpty ? "a string" : "a non-empty string"}`);
  }
  return value;
}

function asFiniteNumber(
  value: unknown,
  label: string,
  { minimum, integer = false }: { minimum?: number; integer?: boolean } = {},
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (integer && !Number.isInteger(value)) ||
    (minimum !== undefined && value < minimum)
  ) {
    const qualifier = integer ? "an integer" : "a finite number";
    invalid(`${label} must be ${qualifier}${minimum !== undefined ? ` >= ${minimum}` : ""}`);
  }
  return value;
}

function optionalFiniteNumber(
  value: unknown,
  label: string,
  options: { minimum?: number } = {},
): number | undefined {
  return value === undefined ? undefined : asFiniteNumber(value, label, options);
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") invalid(`${label} must be a boolean`);
  return value;
}

function normalizeNamedEntity(
  value: unknown,
  label: string,
): { name: string } | undefined {
  if (value === undefined) return undefined;
  const entity = asRecord(value, label);
  return { name: asString(entity.name, `${label}.name`) };
}

function normalizeAttendees(value: unknown, label: string): PublicRunEvent["attendeesPreview"] {
  if (!Array.isArray(value)) invalid(`${label} must be an array`);

  return value.map((candidate, index) => {
    const attendee = asRecord(candidate, `${label}[${index}]`);
    const paceSecondsPerKm = optionalFiniteNumber(
      attendee.paceSecondsPerKm,
      `${label}[${index}].paceSecondsPerKm`,
      { minimum: 0 },
    );
    const isWalker =
      attendee.isWalker === undefined
        ? undefined
        : asBoolean(attendee.isWalker, `${label}[${index}].isWalker`);

    return {
      firstName: asString(attendee.firstName, `${label}[${index}].firstName`),
      ...(paceSecondsPerKm !== undefined && { paceSecondsPerKm }),
      ...(isWalker !== undefined && { isWalker }),
    };
  });
}

function normalizeArea(value: unknown): PublicRunEvent["area"] {
  const area = asRecord(value, "event.area");
  let course: PublicRunEvent["area"]["course"] = null;

  if (area.course !== undefined && area.course !== null) {
    const courseRecord = asRecord(area.course, "event.area.course");
    const courseUrl = asString(courseRecord.url, "event.area.course.url", {
      allowEmpty: false,
    });
    if (
      !courseUrl.startsWith("/") ||
      courseUrl.startsWith("//") ||
      courseUrl.includes("\\")
    ) {
      invalid("event.area.course.url must be a same-origin root-relative URL");
    }
    let resolvedCourseUrl: URL;
    try {
      resolvedCourseUrl = new URL(courseUrl, "https://pacematcher.com");
    } catch {
      invalid("event.area.course.url must be a valid URL");
    }
    if (resolvedCourseUrl.origin !== "https://pacematcher.com") {
      invalid("event.area.course.url must be a same-origin root-relative URL");
    }
    course = {
      label: asString(courseRecord.label, "event.area.course.label"),
      url: courseUrl,
    };
  }

  const latitude = asFiniteNumber(area.latitude, "event.area.latitude");
  const longitude = asFiniteNumber(area.longitude, "event.area.longitude");
  const zoom = asFiniteNumber(area.zoom, "event.area.zoom");
  if (Math.abs(latitude) > 90) invalid("event.area.latitude must be between -90 and 90");
  if (Math.abs(longitude) > 180) {
    invalid("event.area.longitude must be between -180 and 180");
  }
  if (zoom < 0 || zoom > 22) invalid("event.area.zoom must be between 0 and 22");

  return {
    name: asString(area.name, "event.area.name"),
    label: asString(area.label, "event.area.label"),
    detail: asString(area.detail, "event.area.detail"),
    latitude,
    longitude,
    zoom,
    ...(area.course !== undefined && { course }),
  };
}

export function normalizePublicRunEvent(
  value: unknown,
  index = 0,
): PublicRunEventWithIdentity {
  const label = `event[${index}]`;
  const event = asRecord(value, label);
  const id = asFiniteNumber(event.id, `${label}.id`, { minimum: 1, integer: true });
  const slug = asString(event.slug, `${label}.slug`, { allowEmpty: false });
  if (!EVENT_SLUG_PATTERN.test(slug)) {
    invalid(`${label}.slug must contain only lowercase letters, digits, and single hyphens`);
  }

  const startsAt = asString(event.startsAt, `${label}.startsAt`, { allowEmpty: false });
  if (!Number.isFinite(Date.parse(startsAt))) {
    invalid(`${label}.startsAt must be a valid date`);
  }

  const timezone = asString(event.timezone, `${label}.timezone`, { allowEmpty: false });
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    invalid(`${label}.timezone must be a valid IANA time zone`);
  }

  const status = event.status;
  if (typeof status !== "string" || !eventStatuses.has(status as EventStatus)) {
    invalid(`${label}.status must be open, full, past, or cancelled`);
  }

  const kind = event.kind;
  if (
    kind !== undefined &&
    (typeof kind !== "string" || !eventKinds.has(kind as EventKind))
  ) {
    invalid(`${label}.kind must be run or race`);
  }

  let distances: PublicRunEvent["distances"];
  if (event.distances !== undefined) {
    if (!Array.isArray(event.distances)) invalid(`${label}.distances must be an array`);
    distances = event.distances.map((candidate, distanceIndex) => {
      const distance = asRecord(candidate, `${label}.distances[${distanceIndex}]`);
      return {
        label: asString(distance.label, `${label}.distances[${distanceIndex}].label`),
        distanceMeters: asFiniteNumber(
          distance.distanceMeters,
          `${label}.distances[${distanceIndex}].distanceMeters`,
          { minimum: 0 },
        ),
      };
    });
  }

  const distanceMeters = optionalFiniteNumber(event.distanceMeters, `${label}.distanceMeters`, {
    minimum: 0,
  });
  const groupPaceSecondsPerKm = optionalFiniteNumber(
    event.groupPaceSecondsPerKm,
    `${label}.groupPaceSecondsPerKm`,
    { minimum: 0 },
  );
  const capacity = optionalFiniteNumber(event.capacity, `${label}.capacity`, { minimum: 0 });
  const allowsWalkers =
    event.allowsWalkers === undefined
      ? undefined
      : asBoolean(event.allowsWalkers, `${label}.allowsWalkers`);
  const club = normalizeNamedEntity(event.club, `${label}.club`);
  const organizer = normalizeNamedEntity(event.organizer, `${label}.organizer`);

  return {
    id,
    slug,
    title: asString(event.title, `${label}.title`, { allowEmpty: false }),
    description: asString(event.description, `${label}.description`),
    ...(kind !== undefined && { kind: kind as EventKind }),
    status: status as EventStatus,
    city: asString(event.city, `${label}.city`),
    startsAt,
    timezone,
    ...(distanceMeters !== undefined && { distanceMeters }),
    ...(distances !== undefined && { distances }),
    ...(groupPaceSecondsPerKm !== undefined && { groupPaceSecondsPerKm }),
    ...(allowsWalkers !== undefined && { allowsWalkers }),
    ...(capacity !== undefined && { capacity }),
    attendeeCount: asFiniteNumber(event.attendeeCount, `${label}.attendeeCount`, {
      minimum: 0,
      integer: true,
    }),
    ...(club !== undefined && { club }),
    ...(organizer !== undefined && { organizer }),
    area: normalizeArea(event.area),
    attendeesPreview: normalizeAttendees(event.attendeesPreview, `${label}.attendeesPreview`),
    attendeesHidden: asFiniteNumber(event.attendeesHidden, `${label}.attendeesHidden`, {
      minimum: 0,
      integer: true,
    }),
  };
}

export function parsePublicEventsFeed(value: unknown): PublicRunEventWithIdentity[] {
  if (!Array.isArray(value)) invalid("response must be a JSON array");
  if (value.length === 0) invalid("response must contain at least one event");

  const ids = new Set<number>();
  const slugs = new Set<string>();

  return value.map((candidate, index) => {
    const event = normalizePublicRunEvent(candidate, index);
    if (ids.has(event.id)) invalid(`duplicate event id ${event.id}`);
    if (slugs.has(event.slug)) invalid(`duplicate event slug ${event.slug}`);
    ids.add(event.id);
    slugs.add(event.slug);
    return event;
  });
}

export function isSafeEventSlug(value: string): boolean {
  return EVENT_SLUG_PATTERN.test(value);
}

export function getEventPagePath(slug: string): string {
  return `/r/${slug}/`;
}

export function getEventPageUrl(slug: string): string {
  return `https://pacematcher.com${getEventPagePath(slug)}`;
}

export function getLegacyEventShareUrl(legacySlug: string): string {
  const url = new URL("https://pacematcher.com/");
  url.searchParams.set("runclub_events", legacySlug);
  return url.href;
}

function getOrganizerName(event: PublicRunEvent): string {
  return event.organizer?.name || event.club?.name || "";
}

export function getPublicRunMetadata(
  event: PublicRunEvent,
  canonicalUrl: string,
): EventPageMetadata {
  const title = `${event.title} | PaceMatcher`;
  const organizerName = getOrganizerName(event);
  const location = event.area.label || event.area.name || event.city;
  const summaryParts = [event.description, location, organizerName].filter(
    (part) => part.trim().length > 0,
  );
  const description =
    summaryParts.join(" · ") ||
    `${event.kind === "race" ? "Race" : "Run"} details on PaceMatcher.`;
  const locationName = event.area.name || event.area.label || event.city || "Event venue";
  const address: Record<string, string> = {
    "@type": "PostalAddress",
    ...(event.city && { addressLocality: event.city }),
  };

  const structuredData: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": event.kind === "race" ? "SportsEvent" : "Event",
    name: event.title,
    description: event.description,
    startDate: event.startsAt,
    eventStatus:
      event.status === "cancelled"
        ? "https://schema.org/EventCancelled"
        : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: canonicalUrl,
    image: "https://pacematcher.com/images/og-pacematcher.jpg",
    location: {
      "@type": "Place",
      name: locationName,
      address,
    },
    ...(organizerName && {
      organizer: {
        "@type": "Organization",
        name: organizerName,
      },
    }),
  };

  return {
    title,
    description,
    canonicalUrl,
    organizerName,
    structuredData,
  };
}

export function getEventPageMetadata(event: PublicRunEventWithIdentity): EventPageMetadata {
  return getPublicRunMetadata(event, getEventPageUrl(event.slug));
}

export function serializeStructuredData(metadata: EventPageMetadata): string {
  return JSON.stringify(metadata.structuredData, null, 2)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderEventPageHead(event: PublicRunEventWithIdentity): string {
  const metadata = getEventPageMetadata(event);
  const title = escapeHtml(metadata.title);
  const description = escapeHtml(metadata.description);
  const canonicalUrl = escapeHtml(metadata.canonicalUrl);
  const imageUrl = escapeHtml("https://pacematcher.com/images/og-pacematcher.jpg");

  return [
    `<title>${title}</title>`,
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />',
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${canonicalUrl}" />`,
    '<meta property="og:locale" content="en_US" />',
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${canonicalUrl}" />`,
    '<meta property="og:site_name" content="PaceMatcher" />',
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${imageUrl}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:type" content="image/jpeg" />',
    '<meta property="og:image:alt" content="Runners sharing a run on a waterfront at sunset" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${imageUrl}" />`,
    '<meta name="twitter:image:alt" content="Runners sharing a run on a waterfront at sunset" />',
    `<script type="application/ld+json">${serializeStructuredData(metadata)}</script>`,
  ].join("\n    ");
}

export function injectEventPageHead(
  template: string,
  event: PublicRunEventWithIdentity,
): string {
  const marker = "<!-- EVENT_PAGE_HEAD -->";
  if (!template.includes(marker)) {
    throw new Error("Event page template is missing the EVENT_PAGE_HEAD marker");
  }
  return template.replace(marker, () => renderEventPageHead(event));
}
