/* =========================================================
   TIMELINE

   A chronological record of the campaign world, using the
   world's own (fictional) years rather than real dates.

   Events come from three places:

     1. data/timeline.json          (the published events)
     2. Character birthdays that include a fictional year
        ("birthday": "1247-06-21") appear automatically as
        birth events.
     3. Drafts added in the browser with "Add event". These
        are stored only in this browser until they are exported
        and pasted into data/timeline.json.

   Configure it per campaign in campaign.json ("timeline").
   See campaigns/_template/README.md for every option.
   ========================================================= */

const DEFAULT_TIMELINE_TEXT = {
    eyebrow: "THE HISTORY OF THE WORLD",
    title: "Timeline",
    description:
        "The ages, turning points, and births that shaped this world."
};

const DEFAULT_TIMELINE_CONFIG = {
    yearPrefix: "",
    yearSuffix: "",
    currentYear: null,
    showBirths: true,
    spacing: "time",
    pixelsPerYear: 6,
    months: null,
    categories: null
};

/* Standard months. February has 29 days so a leap-day birth is valid. */

const DEFAULT_TIMELINE_MONTHS = [
    { name: "January", days: 31 },
    { name: "February", days: 29 },
    { name: "March", days: 31 },
    { name: "April", days: 30 },
    { name: "May", days: 31 },
    { name: "June", days: 30 },
    { name: "July", days: 31 },
    { name: "August", days: 31 },
    { name: "September", days: 30 },
    { name: "October", days: 31 },
    { name: "November", days: 30 },
    { name: "December", days: 31 }
];

const DEFAULT_TIMELINE_CATEGORIES = [
    { id: "history", label: "History", icon: "❖", color: "var(--gold)" },
    { id: "conflict", label: "Conflict", icon: "⚔", color: "var(--failure)" },
    { id: "story", label: "Campaign", icon: "✦", color: "var(--gold-bright)" },
    { id: "discovery", label: "Discovery", icon: "◈", color: "var(--success)" }
];

const TIMELINE_BIRTH_CATEGORY = {
    id: "birth",
    label: "Births",
    icon: "☼",
    color: "var(--calendar-birthday, var(--burgundy-light))"
};

let timelineState = {
    campaignId: null,
    publishedRaw: [],
    drafts: [],
    characters: [],
    locations: [],
    query: "",
    categories: new Set(),
    sort: "asc",
    expanded: new Set()
};

/* Set by openTimelineEvent() so the page can scroll to an event. */
let pendingTimelineFocus = null;


/* =========================================================
   CONFIGURATION
   ========================================================= */

function getTimelineText() {

    if (typeof activeCampaign === "undefined" || !activeCampaign) {
        return DEFAULT_TIMELINE_TEXT;
    }

    return {
        ...DEFAULT_TIMELINE_TEXT,
        ...(activeCampaign.text?.timeline || {})
    };
}

function getTimelineConfig() {

    if (typeof activeCampaign === "undefined" || !activeCampaign) {
        return DEFAULT_TIMELINE_CONFIG;
    }

    return {
        ...DEFAULT_TIMELINE_CONFIG,
        ...(activeCampaign.timeline || {})
    };
}

function getTimelineMonths() {

    const months = getTimelineConfig().months;

    if (
        Array.isArray(months) &&
        months.length &&
        months.every(month =>
            month &&
            month.name &&
            Number.isInteger(Number(month.days)) &&
            Number(month.days) > 0
        )
    ) {
        return months.map(month => ({
            name: String(month.name),
            days: Number(month.days)
        }));
    }

    return DEFAULT_TIMELINE_MONTHS;
}

function getTimelineCategories() {

    const configured = getTimelineConfig().categories;

    const base =
        Array.isArray(configured) && configured.length
            ? configured
                .filter(category => category && category.id)
                .map(category => ({
                    id: String(category.id),
                    label: String(category.label || category.id),
                    icon: String(category.icon || "◆"),
                    color: category.color || "var(--gold)"
                }))
            : DEFAULT_TIMELINE_CATEGORIES;

    const hasBirths = base.some(category => category.id === "birth");

    return (!hasBirths && getTimelineConfig().showBirths !== false)
        ? [...base, TIMELINE_BIRTH_CATEGORY]
        : base;
}

function getTimelineCategory(id) {

    const categories = getTimelineCategories();

    return (
        categories.find(category => category.id === id) ||
        {
            id,
            label: String(id).replace(/[-_]+/g, " ")
                .replace(/\b\w/g, letter => letter.toUpperCase()),
            icon: "◆",
            color: "var(--gold)"
        }
    );
}

/*
    Editing tools (Add event, Edit, Export) are only offered when the
    site is opened from this computer, e.g. VS Code's Live Server
    (http://127.0.0.1:5500). On the deployed website they are hidden
    and any browser drafts are ignored.
*/

function isTimelineEditingAvailable() {

    const host = window.location.hostname;

    return (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "[::1]" ||
        host === "::1"
    );
}

function isTimelineEnabled() {

    return (
        typeof getEnabledCampaignPages === "function" &&
        getEnabledCampaignPages().includes("timeline")
    );
}


/* =========================================================
   HELPERS
   ========================================================= */

function escapeTimelineHTML(value) {

    return String(value ?? "").replace(
        /[&<>"']/g,
        character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]
    );
}

function toTimelineInteger(value) {

    if (value === null || value === undefined || value === "") {
        return null;
    }

    const number = Number(value);

    return Number.isInteger(number) ? number : null;
}

function toTimelineList(value) {

    return Array.isArray(value)
        ? value.map(item => String(item)).filter(Boolean)
        : [];
}

function formatTimelineYear(year) {

    const config = getTimelineConfig();
    const prefix = String(config.yearPrefix || "").trim();
    const suffix = String(config.yearSuffix || "").trim();

    return [prefix, String(year), suffix].filter(Boolean).join(" ");
}

function formatTimelineDatePart(year, month, day) {

    const months = getTimelineMonths();
    const parts = [];

    if (month) {
        parts.push(
            day
                ? `${months[month - 1].name} ${day}`
                : months[month - 1].name
        );
    }

    parts.push(formatTimelineYear(year));

    return month ? `${parts[0]}, ${parts[1]}` : parts[1];
}

function formatTimelineDate(event) {

    const start =
        formatTimelineDatePart(event.year, event.month, event.day);

    if (event.endYear === null) {
        return start;
    }

    const end =
        formatTimelineDatePart(
            event.endYear,
            event.endMonth,
            event.endDay
        );

    return end === start ? start : `${start} – ${end}`;
}

function compareTimelineEvents(a, b) {

    return (
        a.year - b.year ||
        (a.month || 0) - (b.month || 0) ||
        (a.day || 0) - (b.day || 0) ||
        (a.rank || 0) - (b.rank || 0) ||
        (a.order || 0) - (b.order || 0) ||
        String(a.title).localeCompare(String(b.title))
    );
}

function slugifyTimelineId(text) {

    return (
        String(text || "event")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40) || "event"
    );
}


/* =========================================================
   EVENT NORMALIZATION
   ========================================================= */

function normalizeTimelineEvent(raw, index, source) {

    if (!raw || typeof raw !== "object") {
        return null;
    }

    const months = getTimelineMonths();
    const label = raw.id || raw.title || `#${index}`;
    const title = String(raw.title || "").trim();
    const year = toTimelineInteger(raw.year);

    if (!title || year === null) {

        console.warn(
            `Ignoring timeline event ${label}: it needs a "title" and a whole-number "year".`
        );

        return null;
    }

    const readDate = (monthValue, dayValue) => {

        let month = toTimelineInteger(monthValue);
        let day = toTimelineInteger(dayValue);

        if (month !== null && (month < 1 || month > months.length)) {

            console.warn(
                `Timeline event ${label}: month ${month} is outside 1-${months.length}; using the year only.`
            );

            month = null;
        }

        if (month === null) {
            return { month: null, day: null };
        }

        if (day !== null && (day < 1 || day > months[month - 1].days)) {

            console.warn(
                `Timeline event ${label}: day ${day} does not exist in ${months[month - 1].name}; using the month only.`
            );

            day = null;
        }

        return { month, day };
    };

    const start = readDate(raw.month, raw.day);

    let endYear = toTimelineInteger(raw.endYear);
    const hasEndMonth = toTimelineInteger(raw.endMonth) !== null;

    if (endYear === null && hasEndMonth) {
        endYear = year;
    }

    const end =
        endYear !== null
            ? readDate(raw.endMonth, raw.endDay)
            : { month: null, day: null };

    if (endYear !== null && endYear < year) {

        console.warn(
            `Timeline event ${label}: endYear is before year; ignoring the end date.`
        );

        endYear = null;
    }

    return {
        id: raw.id ? String(raw.id) : `event-${index}`,
        title,
        year,
        month: start.month,
        day: start.day,
        endYear,
        endMonth: endYear !== null ? end.month : null,
        endDay: endYear !== null ? end.day : null,
        category: String(raw.category || "history"),
        importance: raw.importance === "major" ? "major" : "normal",
        summary: String(raw.summary || "").trim(),
        description: String(raw.description || "").trim(),
        characters: toTimelineList(raw.characters),
        locations: toTimelineList(raw.locations),
        quests: toTimelineList(raw.quests),
        source,
        order: index
    };
}

/* The plain object written back to timeline.json. */

function serializeTimelineEvent(event) {

    const output = {
        id: event.id,
        title: event.title,
        year: event.year
    };

    if (event.month) output.month = event.month;
    if (event.day) output.day = event.day;
    if (event.endYear !== null) {
        output.endYear = event.endYear;
        if (event.endMonth) output.endMonth = event.endMonth;
        if (event.endDay) output.endDay = event.endDay;
    }

    output.category = event.category;

    if (event.importance === "major") output.importance = "major";
    if (event.summary) output.summary = event.summary;
    if (event.description) output.description = event.description;
    if (event.characters.length) output.characters = event.characters;
    if (event.locations.length) output.locations = event.locations;
    if (event.quests.length) output.quests = event.quests;

    return output;
}


/* =========================================================
   BIRTHS FROM CHARACTER BIRTHDAYS

   A birthday with a year ("1247-06-21") becomes a birth event.
   The Calendar page ignores the year, so there is no conflict
   with real-world dates.
   ========================================================= */

function getCharacterBirthParts(character) {

    if (
        !character ||
        typeof parseBirthday !== "function" ||
        typeof character.birthday !== "string"
    ) {
        return null;
    }

    const parsed = parseBirthday(character.birthday);

    if (!parsed || parsed.year === null) {
        return null;
    }

    const months = getTimelineMonths();

    if (parsed.month > months.length) {
        return null;
    }

    if (parsed.day > months[parsed.month - 1].days) {
        return null;
    }

    return parsed;
}

function buildTimelineBirths(characters) {

    if (getTimelineConfig().showBirths === false) {
        return [];
    }

    const births = [];

    characters.forEach((character, index) => {

        const parts = getCharacterBirthParts(character);

        if (!parts || !character.id) {
            return;
        }

        births.push({
            id: `birth-${character.id}`,
            title: `${character.name || character.id} is born`,
            year: parts.year,
            month: parts.month,
            day: parts.day,
            endYear: null,
            endMonth: null,
            endDay: null,
            category: "birth",
            importance: "normal",
            summary: "",
            description: "",
            characters: [String(character.id)],
            locations: [],
            quests: [],
            source: "birth",
            order: 100000 + index
        });
    });

    return births;
}

/*
    Used by the character profile: the id of this character's birth
    event on the timeline, or null if there isn't one.
*/

function getCharacterTimelineEventId(character) {

    if (
        !isTimelineEnabled() ||
        getTimelineConfig().showBirths === false ||
        !getCharacterBirthParts(character)
    ) {
        return null;
    }

    return `birth-${character.id}`;
}

function openTimelineEvent(eventId) {

    pendingTimelineFocus = String(eventId);

    if (typeof navigateTo === "function") {
        navigateTo("timeline");
    }
}


/* =========================================================
   DRAFTS (stored in this browser only)
   ========================================================= */

function getTimelineDraftKey() {

    return typeof getCampaignStorageKey === "function"
        ? getCampaignStorageKey("timelineDrafts")
        : "timelineDrafts";
}

function loadTimelineDrafts() {

    try {

        const stored =
            JSON.parse(
                localStorage.getItem(getTimelineDraftKey()) || "[]"
            );

        return Array.isArray(stored) ? stored : [];

    } catch (error) {

        console.warn("Timeline drafts could not be read.", error);

        return [];
    }
}

function saveTimelineDrafts() {

    try {

        if (timelineState.drafts.length) {
            localStorage.setItem(
                getTimelineDraftKey(),
                JSON.stringify(timelineState.drafts)
            );
        } else {
            localStorage.removeItem(getTimelineDraftKey());
        }

        return true;

    } catch (error) {

        console.warn("Timeline drafts could not be saved.", error);

        return false;
    }
}


/* =========================================================
   LOAD DATA
   ========================================================= */

async function loadTimelineData() {

    const campaignId =
        typeof activeCampaign !== "undefined" && activeCampaign
            ? activeCampaign.id
            : "default";

    if (timelineState.campaignId !== campaignId) {

        timelineState = {
            campaignId,
            publishedRaw: [],
            drafts: [],
            characters: [],
            locations: [],
            query: "",
            categories: new Set(),
            sort: "asc",
            expanded: new Set()
        };
    }

    const path =
        typeof getCampaignDataPath === "function"
            ? getCampaignDataPath("timeline")
            : null;

    timelineState.publishedRaw = [];

    if (path) {

        try {

            const data = await loadJSON(path);

            timelineState.publishedRaw =
                Array.isArray(data)
                    ? data
                    : Array.isArray(data?.events)
                        ? data.events
                        : [];

        } catch (error) {

            console.warn(
                "Timeline events could not be loaded. Showing an empty timeline.",
                error
            );
        }
    }

    timelineState.drafts =
        isTimelineEditingAvailable()
            ? loadTimelineDrafts()
            : [];

    /* Characters, portraits, and locations only add links and avatars. */

    try {

        timelineState.characters =
            typeof loadCharacters === "function"
                ? await loadCharacters()
                : [];

    } catch (error) {

        console.warn("Timeline characters could not be loaded.", error);

        timelineState.characters = [];
    }

    /* Portraits are optional: characters still work without them. */

    if (
        timelineState.characters.length &&
        typeof loadCharacterPortraits === "function"
    ) {

        try {

            await loadCharacterPortraits(timelineState.characters);

        } catch (error) {

            console.warn("Timeline portraits could not be loaded.", error);
        }
    }

    try {

        timelineState.locations =
            typeof loadMapLocations === "function"
                ? await loadMapLocations()
                : [];

    } catch (error) {

        timelineState.locations = [];
    }
}

/* Every event shown on the page, in a stable order. */

function getTimelineEvents() {

    const byId = new Map();

    timelineState.publishedRaw.forEach((raw, index) => {

        const event =
            normalizeTimelineEvent(raw, index, "published");

        if (event) {
            byId.set(event.id, event);
        }
    });

    timelineState.drafts.forEach((raw, index) => {

        const event =
            normalizeTimelineEvent(raw, 1000 + index, "draft");

        if (!event) {
            return;
        }

        event.overrides = byId.has(event.id);

        byId.set(event.id, event);
    });

    const events = [...byId.values()];

    buildTimelineBirths(timelineState.characters).forEach(birth => {

        if (!byId.has(birth.id)) {
            events.push(birth);
        }
    });

    return events;
}

function findTimelineCharacter(id) {

    return timelineState.characters.find(
        character => String(character.id) === String(id)
    ) || null;
}

function findTimelineLocation(id) {

    const key = String(id).toLowerCase();

    return timelineState.locations.find(location =>
        String(location.id).toLowerCase() === key ||
        String(location.name || "").toLowerCase() === key
    ) || null;
}

function findTimelineQuest(id) {

    return (
        typeof allQuests !== "undefined" && Array.isArray(allQuests)
            ? allQuests
            : []
    ).find(quest => String(quest.id) === String(id)) || null;
}


/* =========================================================
   SHOW TIMELINE
   ========================================================= */

async function showTimeline() {

    const content = document.getElementById("content");

    if (!content) {
        console.error("Timeline could not load: #content was not found.");
        return;
    }

    content.innerHTML = `
        <section class="timeline-page">
            <p class="loading">Unrolling the timeline...</p>
        </section>
    `;

    try {

        await loadTimelineData();

        renderTimelinePage();

    } catch (error) {

        console.error(error);

        content.innerHTML = `
            <section class="timeline-page">
                <p class="error">
                    The timeline could not be loaded.
                    Check <code>data/timeline.json</code> and try again.
                </p>
            </section>
        `;
    }
}

function renderTimelinePage() {

    const content = document.getElementById("content");
    const text = getTimelineText();
    const categories = getTimelineCategories();

    const hasBirths = getTimelineConfig().showBirths !== false;

    const chips =
        categories
            .filter(category =>
                category.id !== "birth" || hasBirths
            )
            .map(category => `
                <button
                    type="button"
                    class="timeline-chip"
                    data-timeline-category="${escapeTimelineHTML(category.id)}"
                    style="--tl-accent:${escapeTimelineHTML(category.color)}"
                    aria-pressed="false"
                >
                    <span aria-hidden="true">${escapeTimelineHTML(category.icon)}</span>
                    ${escapeTimelineHTML(category.label)}
                </button>
            `)
            .join("");

    content.innerHTML = `
        <section class="timeline-page">

            <header class="timeline-heading">

                <div class="timeline-heading-mark" aria-hidden="true">⧖</div>

                <div>
                    <div class="eyebrow">${escapeTimelineHTML(text.eyebrow)}</div>
                    <h1>${escapeTimelineHTML(text.title)}</h1>
                    <p>${escapeTimelineHTML(text.description)}</p>
                </div>

            </header>

            <div class="timeline-toolbar">

                <label class="timeline-search">
                    <span class="timeline-sr-only">Search the timeline</span>
                    <input
                        id="timeline-search"
                        type="search"
                        placeholder="Search events, people, places, years…"
                        autocomplete="off"
                        value="${escapeTimelineHTML(timelineState.query)}"
                    >
                </label>

                <div class="timeline-actions">
                    <button type="button" class="timeline-button" id="timeline-sort"></button>
                    ${isTimelineEditingAvailable() ? `
                    <button type="button" class="timeline-button timeline-button-primary" id="timeline-add">
                        + Add event
                    </button>
                    <button type="button" class="timeline-button" id="timeline-export">
                        Export
                    </button>` : ""}
                </div>

            </div>

            <div
                class="timeline-filters"
                role="group"
                aria-label="Filter by category"
            >
                ${chips}
            </div>

            <p class="timeline-count" id="timeline-count" aria-live="polite"></p>

            <div id="timeline-list"></div>

        </section>
    `;

    const search = document.getElementById("timeline-search");

    search.addEventListener("input", () => {
        timelineState.query = search.value;
        renderTimelineList();
    });

    document
        .querySelectorAll("[data-timeline-category]")
        .forEach(chip => {

            chip.addEventListener("click", () => {

                const id = chip.dataset.timelineCategory;

                if (timelineState.categories.has(id)) {
                    timelineState.categories.delete(id);
                } else {
                    timelineState.categories.add(id);
                }

                renderTimelineList();
            });
        });

    document
        .getElementById("timeline-sort")
        .addEventListener("click", () => {

            timelineState.sort =
                timelineState.sort === "asc" ? "desc" : "asc";

            renderTimelineList();
        });

    document
        .getElementById("timeline-add")
        ?.addEventListener("click", () => openTimelineEditor(null));

    document
        .getElementById("timeline-export")
        ?.addEventListener("click", openTimelineExport);

    document
        .getElementById("timeline-list")
        .addEventListener("click", handleTimelineListClick);

    renderTimelineList();

    focusPendingTimelineEvent();
}


/* =========================================================
   LIST
   ========================================================= */

function timelineEventMatches(event, query) {

    if (!query) {
        return true;
    }

    const names = [
        ...event.characters.map(id =>
            findTimelineCharacter(id)?.name || id
        ),
        ...event.locations.map(id =>
            findTimelineLocation(id)?.name || id
        ),
        ...event.quests.map(id =>
            findTimelineQuest(id)?.title || id
        )
    ];

    const haystack = [
        event.title,
        event.summary,
        event.description,
        formatTimelineDate(event),
        getTimelineCategory(event.category).label,
        ...names
    ].join(" ").toLowerCase();

    return query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .every(word => haystack.includes(word));
}

function renderTimelineList() {

    const list = document.getElementById("timeline-list");

    if (!list) {
        return;
    }

    /* Sync the controls with the current state. */

    document
        .querySelectorAll("[data-timeline-category]")
        .forEach(chip => {
            chip.setAttribute(
                "aria-pressed",
                String(
                    timelineState.categories.has(
                        chip.dataset.timelineCategory
                    )
                )
            );
        });

    const sortButton = document.getElementById("timeline-sort");

    if (sortButton) {
        sortButton.textContent =
            timelineState.sort === "asc"
                ? "Oldest first ↓"
                : "Newest first ↑";
    }

    const exportButton = document.getElementById("timeline-export");

    if (exportButton) {
        exportButton.textContent =
            timelineState.drafts.length
                ? `Export (${timelineState.drafts.length})`
                : "Export";
    }

    const allEvents = getTimelineEvents();
    const config = getTimelineConfig();

    const visible =
        allEvents
            .filter(event =>
                !timelineState.categories.size ||
                timelineState.categories.has(event.category)
            )
            .filter(event =>
                timelineEventMatches(event, timelineState.query.trim())
            )
            .sort(compareTimelineEvents);

    const currentYear = toTimelineInteger(config.currentYear);

    const filtering =
        timelineState.categories.size > 0 ||
        timelineState.query.trim() !== "";

    /* "Present day" marker, only when the timeline isn't filtered. */

    const items = [...visible];

    if (currentYear !== null && !filtering) {
        items.push({
            kind: "now",
            year: currentYear,
            month: 0,
            day: 0,
            rank: -1,
            order: -1,
            title: ""
        });
        items.sort(compareTimelineEvents);
    }

    if (timelineState.sort === "desc") {
        items.reverse();
    }

    const count = document.getElementById("timeline-count");

    if (count) {
        count.textContent =
            allEvents.length
                ? `${visible.length} of ${allEvents.length} events`
                : "";
    }

    if (!allEvents.length) {

        list.innerHTML = `
            <div class="timeline-empty">
                <div class="timeline-empty-mark" aria-hidden="true">⧖</div>
                <h2>The ages are unwritten</h2>
                <p>
                    No events have been recorded yet.
                    ${isTimelineEditingAvailable()
                ? "Add the first one to begin the timeline."
                : ""}
                </p>
                ${isTimelineEditingAvailable() ? `
                <button type="button" class="timeline-button timeline-button-primary" data-timeline-add>
                    + Add event
                </button>` : ""}
            </div>
        `;

        return;
    }

    if (!visible.length) {

        list.innerHTML = `
            <div class="timeline-empty">
                <h2>Nothing matches</h2>
                <p>Try a different search or clear the category filters.</p>
            </div>
        `;

        return;
    }

    let lastYear = null;
    let lastPosition = null;
    let side = 0;
    const html = [];

    const months = getTimelineMonths();
    const timeSpacing = config.spacing !== "even";

    const pixelsPerYear =
        Number(config.pixelsPerYear) > 0
            ? Number(config.pixelsPerYear)
            : 6;

    const MIN_GAP = 18;
    const MAX_EXTRA = 300;

    /* Position on the timeline in years, including month and day. */

    const positionOf = item =>
        item.year +
        (
            (item.month ? item.month - 1 : 0) +
            (item.day ? (item.day - 1) / months[item.month - 1].days : 0)
        ) / months.length;

    /*
        The space before each entry grows with the time since the
        previous one. Very long gaps are capped and labelled so the
        page doesn't become miles long.
    */

    const spacingFor = item => {

        const position = positionOf(item);

        if (!timeSpacing || lastPosition === null) {

            lastPosition = position;

            return { style: "", note: "" };
        }

        const years = Math.abs(position - lastPosition);
        const extra = years * pixelsPerYear;

        lastPosition = position;

        const capped = extra > MAX_EXTRA;

        return {
            style: `margin-top:${Math.round(MIN_GAP + Math.min(extra, MAX_EXTRA))}px`,
            note:
                capped && years >= 2
                    ? `${Math.round(years).toLocaleString("en-US")} years pass`
                    : ""
        };
    };

    items.forEach(item => {

        const spacing = spacingFor(item);

        if (spacing.note) {

            html.push(`
                <li class="timeline-gap" aria-hidden="true">
                    <span>${escapeTimelineHTML(spacing.note)}</span>
                </li>
            `);
        }

        const style = spacing.style
            ? ` style="${spacing.style}"`
            : "";

        const startsYear = item.year !== lastYear;

        if (startsYear) {

            html.push(`
                <li class="timeline-year-marker"${style}>
                    <span>${escapeTimelineHTML(formatTimelineYear(item.year))}</span>
                </li>
            `);

            lastYear = item.year;
        }

        if (item.kind === "now") {

            html.push(`
                <li class="timeline-now" id="timeline-now">
                    <span>The present day</span>
                </li>
            `);

            return;
        }

        html.push(
            renderTimelineEvent(
                item,
                side % 2 === 0 ? "left" : "right",
                startsYear ? "" : spacing.style
            )
        );

        side += 1;
    });

    list.innerHTML = `
        <ol class="timeline-track">
            ${html.join("")}
        </ol>
    `;
}

function renderTimelineAvatar(character) {

    const portrait =
        typeof characterPortraits !== "undefined"
            ? characterPortraits[character.id]
            : null;

    return portrait
        ? `<img src="${escapeTimelineHTML(portrait)}" alt="" loading="lazy">`
        : escapeTimelineHTML(
            (character.name || "?").trim().charAt(0).toUpperCase()
        );
}

function renderTimelineEvent(event, side, spacingStyle = "") {

    const category = getTimelineCategory(event.category);
    const expanded = timelineState.expanded.has(event.id);
    const bodyId = `timeline-body-${slugifyTimelineId(event.id)}`;

    const badges = [];

    if (event.source === "draft") {
        badges.push(
            `<span class="timeline-badge">${event.overrides ? "Edited draft" : "Draft"}</span>`
        );
    }

    /* ---- linked characters / locations / quests ---- */

    const links = [];

    event.characters.forEach(id => {

        const character = findTimelineCharacter(id);

        links.push(
            character
                ? `
                    <button type="button" class="timeline-link"
                        data-timeline-character="${escapeTimelineHTML(character.id)}">
                        <span class="timeline-link-avatar" aria-hidden="true">${renderTimelineAvatar(character)}</span>
                        ${escapeTimelineHTML(character.name || character.id)}
                    </button>
                `
                : `<span class="timeline-link timeline-link-static">${escapeTimelineHTML(id)}</span>`
        );
    });

    event.locations.forEach(id => {

        const location = findTimelineLocation(id);

        links.push(
            location
                ? `
                    <button type="button" class="timeline-link"
                        data-timeline-location="${escapeTimelineHTML(location.id)}">
                        <span class="timeline-link-avatar" aria-hidden="true">⌖</span>
                        ${escapeTimelineHTML(location.name || location.id)}
                    </button>
                `
                : `<span class="timeline-link timeline-link-static">${escapeTimelineHTML(id)}</span>`
        );
    });

    event.quests.forEach(id => {

        const quest = findTimelineQuest(id);

        links.push(
            quest
                ? `
                    <button type="button" class="timeline-link"
                        data-timeline-quest="${escapeTimelineHTML(quest.id)}">
                        <span class="timeline-link-avatar" aria-hidden="true">▤</span>
                        ${escapeTimelineHTML(quest.title || quest.id)}
                    </button>
                `
                : `<span class="timeline-link timeline-link-static">${escapeTimelineHTML(id)}</span>`
        );
    });

    /* ---- age (births only, when a present year is set) ---- */

    let ageNote = "";

    const currentYear = toTimelineInteger(getTimelineConfig().currentYear);

    if (event.source === "birth" && currentYear !== null) {

        const age = currentYear - event.year;

        if (age >= 0) {
            ageNote = `
                <p class="timeline-age">
                    Age ${age} in ${escapeTimelineHTML(formatTimelineYear(currentYear))}
                </p>
            `;
        }
    }

    const paragraphs =
        event.description
            ? event.description
                .split(/\n{2,}/)
                .map(paragraph =>
                    `<p>${escapeTimelineHTML(paragraph).replace(/\n/g, "<br>")}</p>`
                )
                .join("")
            : "";

    /* ---- actions ---- */

    const actions = [];

    if (event.source === "birth") {

        const character = findTimelineCharacter(event.characters[0]);

        if (character) {
            actions.push(`
                <button type="button" class="timeline-button"
                    data-timeline-character="${escapeTimelineHTML(character.id)}">
                    Open profile
                </button>
            `);
        }

    } else if (isTimelineEditingAvailable()) {

        actions.push(`
            <button type="button" class="timeline-button"
                data-timeline-edit="${escapeTimelineHTML(event.id)}">
                Edit
            </button>
        `);

        if (event.source === "draft") {
            actions.push(`
                <button type="button" class="timeline-button timeline-button-danger"
                    data-timeline-delete="${escapeTimelineHTML(event.id)}">
                    ${event.overrides ? "Discard changes" : "Delete draft"}
                </button>
            `);
        }
    }

    const hasBody =
        paragraphs || links.length || ageNote || actions.length;

    return `
        <li
            class="timeline-item timeline-${side}
                   ${event.importance === "major" ? "is-major" : ""}
                   ${event.source === "birth" ? "is-birth" : ""}
                   ${event.source === "draft" ? "is-draft" : ""}
                   ${expanded ? "is-open" : ""}"
            data-event-id="${escapeTimelineHTML(event.id)}"
            style="--tl-accent:${escapeTimelineHTML(category.color)};${escapeTimelineHTML(spacingStyle)}"
        >

            <span class="timeline-node" aria-hidden="true">
                ${escapeTimelineHTML(category.icon)}
            </span>

            <div class="timeline-card">

                <button
                    type="button"
                    class="timeline-card-toggle"
                    data-timeline-toggle="${escapeTimelineHTML(event.id)}"
                    aria-expanded="${expanded}"
                    aria-controls="${bodyId}"
                >

                    <span class="timeline-card-meta">
                        <span class="timeline-category">${escapeTimelineHTML(category.label)}</span>
                        <time>${escapeTimelineHTML(formatTimelineDate(event))}</time>
                        ${badges.join("")}
                    </span>

                    <span class="timeline-card-title">${escapeTimelineHTML(event.title)}</span>

                    ${event.summary
            ? `<span class="timeline-card-summary">${escapeTimelineHTML(event.summary)}</span>`
            : ""}

                </button>

                ${hasBody
            ? `
                    <div class="timeline-card-body" id="${bodyId}" ${expanded ? "" : "hidden"}>
                        ${paragraphs}
                        ${ageNote}
                        ${links.length
                ? `<div class="timeline-links">${links.join("")}</div>`
                : ""}
                        ${actions.length
                ? `<div class="timeline-card-actions">${actions.join("")}</div>`
                : ""}
                    </div>
                `
            : ""}

            </div>

        </li>
    `;
}

function handleTimelineListClick(event) {

    const target = event.target.closest(
        "[data-timeline-toggle], [data-timeline-character], [data-timeline-location], [data-timeline-quest], [data-timeline-edit], [data-timeline-delete], [data-timeline-add]"
    );

    if (!target) {
        return;
    }

    const data = target.dataset;

    const editing = isTimelineEditingAvailable();

    if (
        !editing &&
        (
            data.timelineAdd !== undefined ||
            data.timelineEdit ||
            data.timelineDelete
        )
    ) {
        return;
    }

    if (data.timelineAdd !== undefined) {
        openTimelineEditor(null);
        return;
    }

    if (data.timelineToggle) {

        const id = data.timelineToggle;
        const open = !timelineState.expanded.has(id);

        if (open) {
            timelineState.expanded.add(id);
        } else {
            timelineState.expanded.delete(id);
        }

        const item = target.closest(".timeline-item");
        const body = item?.querySelector(".timeline-card-body");

        item?.classList.toggle("is-open", open);
        target.setAttribute("aria-expanded", String(open));

        if (body) {
            body.hidden = !open;
        }

        return;
    }

    if (data.timelineCharacter) {

        const character = findTimelineCharacter(data.timelineCharacter);

        if (character && typeof openCharacterProfile === "function") {
            openCharacterProfile(character);
        }

        return;
    }

    if (data.timelineLocation) {

        if (typeof openMapLocation === "function") {
            openMapLocation(data.timelineLocation);
        }

        return;
    }

    if (data.timelineQuest) {

        const quest = findTimelineQuest(data.timelineQuest);

        if (quest && typeof navigateTo === "function") {

            if (typeof currentTeam !== "undefined") {
                currentTeam = "all";
            }

            navigateTo("quests");

            if (typeof renderQuestDetail === "function") {
                renderQuestDetail(quest);
            }
        }

        return;
    }

    if (data.timelineEdit) {

        const existing =
            getTimelineEvents().find(item => item.id === data.timelineEdit);

        if (existing) {
            openTimelineEditor(existing);
        }

        return;
    }

    if (data.timelineDelete) {

        const id = data.timelineDelete;
        const draft = timelineState.drafts.find(item => item.id === id);

        if (!draft) {
            return;
        }

        if (!window.confirm(
            "Remove this draft? It only exists in this browser."
        )) {
            return;
        }

        timelineState.drafts =
            timelineState.drafts.filter(item => item.id !== id);

        saveTimelineDrafts();
        renderTimelineList();
    }
}

function focusPendingTimelineEvent() {

    if (!pendingTimelineFocus) {
        return;
    }

    const id = pendingTimelineFocus;

    pendingTimelineFocus = null;

    /* Make sure filters don't hide the event being linked to. */

    const exists =
        getTimelineEvents().some(event => event.id === id);

    if (!exists) {
        return;
    }

    if (timelineState.categories.size || timelineState.query) {
        timelineState.categories.clear();
        timelineState.query = "";

        const search = document.getElementById("timeline-search");

        if (search) {
            search.value = "";
        }
    }

    timelineState.expanded.add(id);
    renderTimelineList();

    const item =
        [...document.querySelectorAll("[data-event-id]")]
            .find(element => element.dataset.eventId === id);

    if (!item) {
        return;
    }

    item.scrollIntoView({ block: "center" });
    item.classList.add("is-focused");

    setTimeout(() => item.classList.remove("is-focused"), 2400);
}


/* =========================================================
   MODALS
   ========================================================= */

function closeTimelineModal() {

    document.getElementById("timeline-modal")?.remove();
    document.removeEventListener("keydown", handleTimelineModalKey);
}

function handleTimelineModalKey(event) {

    if (event.key === "Escape") {
        closeTimelineModal();
    }
}

function openTimelineModal(innerHTML, label) {

    closeTimelineModal();

    const overlay = document.createElement("div");

    overlay.id = "timeline-modal";
    overlay.className = "timeline-modal";

    overlay.innerHTML = `
        <div
            class="timeline-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="${escapeTimelineHTML(label)}"
            tabindex="-1"
        >
            ${innerHTML}
        </div>
    `;

    overlay.addEventListener("mousedown", event => {
        if (event.target === overlay) {
            closeTimelineModal();
        }
    });

    document.body.appendChild(overlay);
    document.addEventListener("keydown", handleTimelineModalKey);

    return overlay;
}


/* =========================================================
   EDITOR
   ========================================================= */

function renderTimelineChecklist(name, options, selected) {

    if (!options.length) {
        return `<p class="timeline-form-hint">None available.</p>`;
    }

    return `
        <div class="timeline-checklist">
            ${options.map(option => `
                <label>
                    <input
                        type="checkbox"
                        name="${name}"
                        value="${escapeTimelineHTML(option.id)}"
                        ${selected.includes(String(option.id)) ? "checked" : ""}
                    >
                    <span>${escapeTimelineHTML(option.label)}</span>
                </label>
            `).join("")}
        </div>
    `;
}

function renderTimelineMonthOptions(selected) {

    return `
        <option value="">—</option>
        ${getTimelineMonths().map((month, index) => `
            <option value="${index + 1}" ${selected === index + 1 ? "selected" : ""}>
                ${escapeTimelineHTML(month.name)}
            </option>
        `).join("")}
    `;
}

function openTimelineEditor(existing) {

    const editing = existing && existing.source !== "birth" ? existing : null;

    const event = editing || {
        id: "",
        title: "",
        year: "",
        month: null,
        day: null,
        endYear: null,
        endMonth: null,
        endDay: null,
        category: getTimelineCategories()[0]?.id || "history",
        importance: "normal",
        summary: "",
        description: "",
        characters: [],
        locations: [],
        quests: []
    };

    const categories =
        getTimelineCategories()
            .filter(category => category.id !== "birth");

    if (
        event.category &&
        !categories.some(category => category.id === event.category)
    ) {
        categories.push(getTimelineCategory(event.category));
    }

    const characterOptions =
        timelineState.characters
            .filter(character => character.id)
            .map(character => ({
                id: character.id,
                label: character.name || character.id
            }));

    const locationOptions =
        timelineState.locations
            .filter(location => location.id)
            .map(location => ({
                id: location.id,
                label: location.name || location.id
            }));

    const questOptions =
        (typeof allQuests !== "undefined" && Array.isArray(allQuests)
            ? allQuests
            : [])
            .filter(quest => quest.id)
            .map(quest => ({
                id: quest.id,
                label: quest.title || quest.id
            }));

    const hasEnd = event.endYear !== null;

    const modal = openTimelineModal(`

        <form id="timeline-form" novalidate>

            <h2>${editing ? "Edit event" : "Add an event"}</h2>

            <p class="timeline-form-hint">
                Events you add here are saved in this browser as drafts.
                Use <strong>Export</strong> to turn them into
                <code>timeline.json</code> for everyone.
            </p>

            <label class="timeline-field">
                <span>Title</span>
                <input name="title" type="text" required maxlength="120"
                    value="${escapeTimelineHTML(event.title)}">
            </label>

            <div class="timeline-field-row">

                <label class="timeline-field">
                    <span>Year</span>
                    <input name="year" type="number" step="1" required
                        value="${escapeTimelineHTML(event.year)}">
                </label>

                <label class="timeline-field">
                    <span>Month <em>(optional)</em></span>
                    <select name="month">
                        ${renderTimelineMonthOptions(event.month)}
                    </select>
                </label>

                <label class="timeline-field">
                    <span>Day <em>(optional)</em></span>
                    <input name="day" type="number" min="1" step="1"
                        value="${escapeTimelineHTML(event.day ?? "")}">
                </label>

            </div>

            <details class="timeline-details" ${hasEnd ? "open" : ""}>

                <summary>This event spans a period</summary>

                <div class="timeline-field-row">

                    <label class="timeline-field">
                        <span>Ends in year</span>
                        <input name="endYear" type="number" step="1"
                            value="${escapeTimelineHTML(event.endYear ?? "")}">
                    </label>

                    <label class="timeline-field">
                        <span>Month</span>
                        <select name="endMonth">
                            ${renderTimelineMonthOptions(event.endMonth)}
                        </select>
                    </label>

                    <label class="timeline-field">
                        <span>Day</span>
                        <input name="endDay" type="number" min="1" step="1"
                            value="${escapeTimelineHTML(event.endDay ?? "")}">
                    </label>

                </div>

            </details>

            <div class="timeline-field-row">

                <label class="timeline-field">
                    <span>Category</span>
                    <select name="category">
                        ${categories.map(category => `
                            <option value="${escapeTimelineHTML(category.id)}"
                                ${category.id === event.category ? "selected" : ""}>
                                ${escapeTimelineHTML(category.label)}
                            </option>
                        `).join("")}
                    </select>
                </label>

                <label class="timeline-field">
                    <span>Importance</span>
                    <select name="importance">
                        <option value="normal" ${event.importance !== "major" ? "selected" : ""}>Normal</option>
                        <option value="major" ${event.importance === "major" ? "selected" : ""}>Major</option>
                    </select>
                </label>

            </div>

            <label class="timeline-field">
                <span>Summary <em>(one line shown on the card)</em></span>
                <input name="summary" type="text" maxlength="240"
                    value="${escapeTimelineHTML(event.summary)}">
            </label>

            <label class="timeline-field">
                <span>Details <em>(optional, shown when expanded)</em></span>
                <textarea name="description" rows="4">${escapeTimelineHTML(event.description)}</textarea>
            </label>

            <fieldset class="timeline-field">
                <legend>Characters</legend>
                ${renderTimelineChecklist("characters", characterOptions, event.characters)}
            </fieldset>

            <fieldset class="timeline-field">
                <legend>Locations</legend>
                ${renderTimelineChecklist("locations", locationOptions, event.locations)}
            </fieldset>

            <fieldset class="timeline-field">
                <legend>Quests</legend>
                ${renderTimelineChecklist("quests", questOptions, event.quests)}
            </fieldset>

            <p class="timeline-form-error" id="timeline-form-error" role="alert" hidden></p>

            <div class="timeline-modal-actions">
                <button type="button" class="timeline-button" data-timeline-cancel>Cancel</button>
                <button type="submit" class="timeline-button timeline-button-primary">
                    ${editing ? "Save changes" : "Add event"}
                </button>
            </div>

        </form>

    `, editing ? "Edit event" : "Add an event");

    const form = modal.querySelector("#timeline-form");

    modal
        .querySelector("[data-timeline-cancel]")
        .addEventListener("click", closeTimelineModal);

    form.addEventListener("submit", submitEvent => {

        submitEvent.preventDefault();

        saveTimelineEditor(form, editing);
    });

    form.elements.title.focus();
}

function saveTimelineEditor(form, editing) {

    const errorBox = document.getElementById("timeline-form-error");
    const months = getTimelineMonths();

    const fail = message => {
        errorBox.textContent = message;
        errorBox.hidden = false;
    };

    const checked = name =>
        [...form.querySelectorAll(`input[name="${name}"]:checked`)]
            .map(input => input.value);

    const title = form.elements.title.value.trim();
    const year = toTimelineInteger(form.elements.year.value);

    if (!title) {
        return fail("Give the event a title.");
    }

    if (year === null) {
        return fail("Enter the year as a whole number (it can be 0 or negative).");
    }

    const readDate = (monthName, dayName, label) => {

        const month = toTimelineInteger(form.elements[monthName].value);
        const day = toTimelineInteger(form.elements[dayName].value);

        if (day !== null && month === null) {
            return { error: `Choose a month for the ${label} day, or clear the day.` };
        }

        if (month !== null && day !== null && (day < 1 || day > months[month - 1].days)) {
            return {
                error: `${months[month - 1].name} has ${months[month - 1].days} days, so the ${label} day must be between 1 and ${months[month - 1].days}.`
            };
        }

        return { month, day };
    };

    const start = readDate("month", "day", "start");

    if (start.error) {
        return fail(start.error);
    }

    let endYear = toTimelineInteger(form.elements.endYear.value);
    const end = readDate("endMonth", "endDay", "end");

    if (end.error) {
        return fail(end.error);
    }

    if (endYear === null && (end.month !== null)) {
        endYear = year;
    }

    if (endYear !== null) {

        if (endYear < year) {
            return fail("The end year can't be before the start year.");
        }

        if (
            endYear === year &&
            end.month !== null &&
            start.month !== null &&
            (
                end.month < start.month ||
                (end.month === start.month &&
                    end.day !== null && start.day !== null &&
                    end.day < start.day)
            )
        ) {
            return fail("The end date can't be before the start date.");
        }
    }

    const id =
        editing
            ? editing.id
            : `${slugifyTimelineId(title)}-${Date.now().toString(36)}`;

    const draft = serializeTimelineEvent({
        id,
        title,
        year,
        month: start.month,
        day: start.day,
        endYear,
        endMonth: endYear !== null ? end.month : null,
        endDay: endYear !== null ? end.day : null,
        category: form.elements.category.value,
        importance: form.elements.importance.value,
        summary: form.elements.summary.value.trim(),
        description: form.elements.description.value.trim(),
        characters: checked("characters"),
        locations: checked("locations"),
        quests: checked("quests")
    });

    const existingIndex =
        timelineState.drafts.findIndex(item => item.id === id);

    if (existingIndex >= 0) {
        timelineState.drafts[existingIndex] = draft;
    } else {
        timelineState.drafts.push(draft);
    }

    if (!saveTimelineDrafts()) {
        return fail(
            "This browser wouldn't save the draft (private browsing or full storage). Export it right away so it isn't lost."
        );
    }

    timelineState.expanded.add(id);

    closeTimelineModal();
    renderTimelineList();

    pendingTimelineFocus = id;
    focusPendingTimelineEvent();
}


/* =========================================================
   EXPORT

   Produces the full timeline.json: the published events with
   any drafts merged in. Birth events are generated from
   character birthdays and are never written to the file.
   ========================================================= */

function buildTimelineExport() {

    const merged = new Map();

    timelineState.publishedRaw.forEach((raw, index) => {

        const event = normalizeTimelineEvent(raw, index, "published");

        if (event) {
            merged.set(event.id, serializeTimelineEvent(event));
        }
    });

    timelineState.drafts.forEach((raw, index) => {

        const event = normalizeTimelineEvent(raw, 1000 + index, "draft");

        if (event) {
            merged.set(event.id, serializeTimelineEvent(event));
        }
    });

    return [...merged.values()]
        .map((event, index) => ({ ...event, _order: index }))
        .sort((a, b) =>
            a.year - b.year ||
            (a.month || 0) - (b.month || 0) ||
            (a.day || 0) - (b.day || 0) ||
            a._order - b._order
        )
        .map(({ _order, ...event }) => event);
}

function openTimelineExport() {

    const json = JSON.stringify(buildTimelineExport(), null, 4) + "\n";
    const draftCount = timelineState.drafts.length;

    const campaignId =
        typeof activeCampaign !== "undefined" && activeCampaign
            ? activeCampaign.id
            : "your-campaign";

    const modal = openTimelineModal(`

        <h2>Export timeline</h2>

        <p class="timeline-form-hint">
            ${draftCount
            ? `This includes your ${draftCount} local draft${draftCount === 1 ? "" : "s"}.`
            : "You have no local drafts, so this is the current published timeline."}
            To publish it, replace
            <code>campaigns/${escapeTimelineHTML(campaignId)}/data/timeline.json</code>
            with this and commit the change.
        </p>

        <textarea class="timeline-export" id="timeline-export-text"
            readonly rows="14" spellcheck="false">${escapeTimelineHTML(json)}</textarea>

        <p class="timeline-form-hint" id="timeline-export-status" role="status"></p>

        <div class="timeline-modal-actions">
            ${draftCount
            ? `<button type="button" class="timeline-button timeline-button-danger" data-timeline-clear>Clear drafts</button>`
            : ""}
            <button type="button" class="timeline-button" data-timeline-close>Close</button>
            <button type="button" class="timeline-button" data-timeline-download>Download</button>
            <button type="button" class="timeline-button timeline-button-primary" data-timeline-copy>Copy JSON</button>
        </div>

    `, "Export timeline");

    const status = modal.querySelector("#timeline-export-status");
    const textarea = modal.querySelector("#timeline-export-text");

    modal
        .querySelector("[data-timeline-close]")
        .addEventListener("click", closeTimelineModal);

    modal
        .querySelector("[data-timeline-copy]")
        .addEventListener("click", async () => {

            try {
                await navigator.clipboard.writeText(json);
                status.textContent = "Copied to the clipboard.";
            } catch (error) {
                textarea.select();
                status.textContent =
                    "Select all and copy the text above (Ctrl/Cmd + C).";
            }
        });

    modal
        .querySelector("[data-timeline-download]")
        .addEventListener("click", () => {

            const blob = new Blob([json], { type: "application/json" });
            const link = document.createElement("a");

            link.href = URL.createObjectURL(blob);
            link.download = "timeline.json";

            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        });

    modal
        .querySelector("[data-timeline-clear]")
        ?.addEventListener("click", () => {

            if (!window.confirm(
                "Clear all local drafts? Only do this after you've published them in timeline.json."
            )) {
                return;
            }

            timelineState.drafts = [];
            saveTimelineDrafts();

            closeTimelineModal();
            renderTimelineList();
        });
}
