const URL_BASE = "https://www.xnxx.com";
const HOME_PATH = "/gay";
const PLATFORM = "XNXX";
const PLATFORM_CLAIMTYPE = 3;

// "Straight" is intentionally not excluded: inside XNXX's gay category it
// overwhelmingly labels gay-for-pay / straight-guys content, and excluding it
// also blocked playback of otherwise valid gay-male videos.
const EXCLUDED_TERMS_REGEX = /\b(lesbian|milf|cougar|shemale|ladyboy|trans|tranny|tgirl|ts|ftm|femboy|sissy|crossdresser|pussy|vagina|clit|squirt|cuckold|solo\s*female|female\s*orgasm|pussy\s*licking|big\s*tits|small\s*tits|bbw)\b/i;
const EXCLUDED_URL_REGEX = /\/(lesbian|milf|trans|shemale|ladyboy|female|femboy|sissy)(?:[\/?#_-]|$)/i;

var config = {};
var state = {};

var headers = {
	"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0",
	"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
	"Accept-Language": "en-US,en;q=0.5",
	"Referer": "https://www.xnxx.com/gay",
	"Cookie": "age_verified=1; ageVerified=1; hasVisited=1"
};

function isAllowedGayMale(title, url) {
	const text = String(title || "");
	const href = String(url || "");
	if (EXCLUDED_TERMS_REGEX.test(text)) return false;
	if (EXCLUDED_URL_REGEX.test(href)) return false;
	return true;
}

function normalizeXnxxUrl(url) {
	if (!url) return "";
	let clean = String(url).trim().replace(/&amp;/g, "&");
	if (clean.startsWith("//")) clean = "https:" + clean;
	else if (clean.startsWith("/")) clean = URL_BASE + clean;
	return clean.replace(/^https?:\/\/([a-z0-9-]+\.)?xnxx\.com/i, URL_BASE);
}

function extractVideoId(url) {
	const m = String(url || "").match(/\/video[-_]?([a-z0-9]+)/i) || String(url || "").match(/(\d{5,})/);
	return m ? m[1] : String(url || "");
}

function slugifyTitle(title) {
	return String(title || "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 120)
		.replace(/_+$/g, "");
}

function canonicalVideoUrl(eid, title, rawHref) {
	if (eid) {
		const slug = slugifyTitle(title);
		return URL_BASE + "/video-" + eid + (slug ? "/" + slug : "");
	}
	const href = normalizeXnxxUrl(rawHref);
	return /\/video[-_][a-z0-9]+/i.test(href) ? href : "";
}

function getAttrSafe(el, name) {
	if (!el) return "";
	if (typeof el.getAttribute === "function") {
		const v = el.getAttribute(name);
		if (v !== null && v !== undefined) return String(v);
	}
	if (el.attributes && typeof el.attributes === "object") {
		if (name in el.attributes && el.attributes[name] !== null && el.attributes[name] !== undefined) {
			return String(el.attributes[name]);
		}
	}
	if (name in el && el[name] !== null && el[name] !== undefined && typeof el[name] !== "function") {
		return String(el[name]);
	}
	return "";
}

function textOf(el) {
	return el && el.textContent ? String(el.textContent).replace(/\s+/g, " ").trim() : "";
}

function pickImage(el) {
	if (!el) return "";
	for (const attr of ["data-src", "data-original", "data-thumb", "data-poster", "src"]) {
		let val = getAttrSafe(el, attr);
		if (!val || val.startsWith("data:image/") || val.includes("lightbox-blank")) continue;
		val = val.replace(/&amp;/g, "&");
		if (val.startsWith("//")) return "https:" + val;
		if (val.startsWith("/")) return URL_BASE + val;
		return val;
	}
	return "";
}

function parseDurationSec(str) {
	const raw = String(str || "").trim();
	if (!raw) return 0;

	const colon = raw.match(/\b(?:(\d+):)?([0-5]?\d):([0-5]\d)\b/);
	if (colon) {
		return (parseInt(colon[1] || "0", 10) || 0) * 3600 +
			(parseInt(colon[2], 10) || 0) * 60 +
			(parseInt(colon[3], 10) || 0);
	}

	let total = 0;
	let found = false;
	const hours = raw.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)\b/i);
	const mins = raw.match(/(\d+)\s*(?:min|mins|minute|minutes)\b/i);
	const secs = raw.match(/(\d+)\s*(?:sec|secs|second|seconds)\b/i);
	if (hours) { total += (parseInt(hours[1], 10) || 0) * 3600; found = true; }
	if (mins) { total += (parseInt(mins[1], 10) || 0) * 60; found = true; }
	if (secs) { total += parseInt(secs[1], 10) || 0; found = true; }
	if (found) return total;

	const plain = raw.match(/^\d+$/);
	return plain ? parseInt(raw, 10) || 0 : 0;
}

function parseCount(str) {
	const clean = String(str || "0").trim().replace(/,/g, "");
	const m = clean.match(/^([0-9]+(?:\.[0-9]+)?)\s*([KMB])?$/i);
	if (!m) return 0;
	const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1;
	return Math.round(parseFloat(m[1]) * mult);
}

function parseViewsFromMetadata(text) {
	const raw = String(text || "").replace(/\s+/g, " ").trim();
	const compact = raw.match(/\b([0-9]+(?:\.[0-9]+)?\s*[KMB])\b/i);
	if (compact) return parseCount(compact[1]);

	// Captured XNXX metadata starts with the view count, followed by rating,
	// duration and resolution, e.g. "106.3k 100% 12min - 720p".
	const first = raw.split(" ")[0] || "";
	if (/^[0-9][0-9,]*$/.test(first)) return parseCount(first);
	return 0;
}

function fetchPage(url) {
	const resp = http.GET(url, headers);
	if (!resp || !resp.isOk) {
		throw new ScriptException(`Request failed (${resp ? resp.code : -1}) for ${url}`);
	}
	return resp.body || "";
}

function searchSlug(query) {
	return encodeURIComponent(String(query || "").trim()).replace(/%20/g, "+");
}

function buildXnxxUrl(mode, query, page) {
	const zeroIdx = Math.max(0, (page || 1) - 1);

	// Verified from captured XNXX markup: gay-category search is
	// /search/gay/<term>, with the second page at /search/gay/<term>/1.
	if ((mode === "search" || mode === "playlists") && query) {
		const slug = searchSlug(query);
		return zeroIdx > 0
			? `${URL_BASE}/search/gay/${slug}/${zeroIdx}`
			: `${URL_BASE}/search/gay/${slug}`;
	}

	return zeroIdx > 0 ? `${URL_BASE}${HOME_PATH}/${zeroIdx}` : `${URL_BASE}${HOME_PATH}`;
}

function parseXnxxVideos(dom) {
	const rawCards = dom.querySelectorAll(".mozaique .thumb-block, .thumb-block, [id^='video_']");
	const allCards = Array.from(rawCards).filter(el => el && typeof el.querySelector === "function");

	// Overlapping selectors can return the same card more than once.
	const cards = [];
	const seenCards = {};
	for (const card of allCards) {
		const key = getAttrSafe(card, "data-eid") || getAttrSafe(card, "data-id") || getAttrSafe(card, "id");
		if (key && seenCards[key]) continue;
		if (key) seenCards[key] = true;
		cards.push(card);
	}

	const seen = {};
	const videos = [];
	let skippedNoTitle = 0;
	let skippedFiltered = 0;
	let skippedNoUrl = 0;

	for (const card of cards) {
		// Captured listing cards link to /search-video/<opaque-token>, not
		// /video-<eid>/..., and the title is .thumb-under p a[title] with no
		// title class. The stable video id is on the card as data-eid.
		const titleLink = card.querySelector(
			".thumb-under p a[title], .thumb-under p.title a, .thumb-under .title a, p.title a, .title a, .thumb-under p a"
		);
		const thumbLink = card.querySelector(
			".thumb-inside .thumb a[href*='/search-video/'], .thumb-inside .thumb a[href*='/video'], .thumb a[href*='/search-video/'], .thumb a[href*='/video'], a[href*='/search-video/'], a[href*='/video']"
		);
		const img = (thumbLink ? thumbLink.querySelector("img") : null) || card.querySelector("img");

		const title = (
			getAttrSafe(titleLink, "title") ||
			textOf(titleLink) ||
			getAttrSafe(img, "alt") ||
			getAttrSafe(thumbLink, "title") ||
			""
		).replace(/\s+/g, " ").trim();

		if (!title) { skippedNoTitle++; continue; }

		const eid = getAttrSafe(card, "data-eid") ||
			(getAttrSafe(card, "id").match(/^video_([a-z0-9]+)$/i) || [])[1] ||
			"";
		const rawHref = getAttrSafe(titleLink, "href") || getAttrSafe(thumbLink, "href");
		const href = canonicalVideoUrl(eid, title, rawHref);
		if (!href) { skippedNoUrl++; continue; }
		if (!isAllowedGayMale(title, href)) { skippedFiltered++; continue; }

		const id = getAttrSafe(card, "data-id") || eid || extractVideoId(href);
		if (!id || seen[id]) continue;
		seen[id] = true;

		const thumb = pickImage(img);
		const metaEl = card.querySelector(".thumb-under .metadata, .metadata");
		const metaText = textOf(metaEl);
		const durEl = card.querySelector(".duration, .bg-dark .duration, [class*='duration']");
		const duration = parseDurationSec(durEl ? textOf(durEl) : metaText);

		const authorEl = card.querySelector(
			".uploader a[href*='/porn-maker/'], .uploader a, a[href*='/porn-maker/'], a[href*='/pornstar/'], .thumb-under a[href*='/profiles/'], .thumb-under a[href*='/channels/'], .thumb-under a[href*='/model']"
		);
		const authorNameEl = authorEl ? authorEl.querySelector(".name") : null;
		const authorName = textOf(authorNameEl) || textOf(authorEl) || PLATFORM;
		const authorUrl = authorEl
			? normalizeXnxxUrl(getAttrSafe(authorEl, "href"))
			: URL_BASE + HOME_PATH;

		videos.push(new PlatformVideo({
			id: new PlatformID(PLATFORM, String(id), config.id),
			name: title,
			thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
			author: new PlatformAuthorLink(
				new PlatformID(PLATFORM, authorUrl || authorName, config.id),
				authorName,
				authorUrl || URL_BASE + HOME_PATH,
				""
			),
			datetime: undefined,
			duration: duration,
			viewCount: parseViewsFromMetadata(metaText),
			url: href,
			isLive: false
		}));
	}

	const nextLink = dom.querySelector(
		".pagination a.no-page.next, a.no-page.next, a.next-page, a[rel='next'], .pagination .next a, .pagination a.next"
	);
	const hasMore = Boolean(nextLink) || videos.length >= 20;

	return {
		videos,
		hasMore,
		diagnostics: {
			cards: cards.length,
			skippedNoTitle,
			skippedFiltered,
			skippedNoUrl
		}
	};
}

function parseXnxxPlaylists(dom) {
	const rawCards = dom.querySelectorAll(".thumb-block, .playlist-block, [class*='playlist']");
	const cards = Array.from(rawCards).filter(el => el && typeof el.querySelector === "function");
	const seen = {};
	const playlists = [];

	for (const card of cards) {
		const link = card.querySelector("a[href*='/playlist'], a[href*='/playlists']");
		if (!link) continue;

		const href = normalizeXnxxUrl(getAttrSafe(link, "href"));
		if (!href || seen[href]) continue;

		const img = card.querySelector("img");
		const titleEl = card.querySelector(".thumb-under p a[title], .title a, p.title a, .title, h3, h4");
		const title = (
			getAttrSafe(titleEl, "title") ||
			textOf(titleEl) ||
			getAttrSafe(img, "alt") ||
			getAttrSafe(link, "title") ||
			""
		).trim();

		if (!title || !isAllowedGayMale(title, href)) continue;
		seen[href] = true;

		const thumb = pickImage(img);
		const authorEl = card.querySelector(".uploader a, a[href*='/porn-maker/'], a[href*='/profiles/'], a[href*='/channels/'], a[href*='/model']");
		const authorName = textOf(authorEl) || PLATFORM;
		const authorUrl = authorEl ? normalizeXnxxUrl(getAttrSafe(authorEl, "href")) : URL_BASE + HOME_PATH;

		playlists.push(new PlatformPlaylist({
			id: new PlatformID(PLATFORM, href, config.id),
			name: title,
			thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
			author: new PlatformAuthorLink(new PlatformID(PLATFORM, authorUrl || authorName, config.id), authorName, authorUrl || URL_BASE + HOME_PATH, ""),
			url: href,
			videoCount: 0
		}));
	}

	return playlists;
}

class XnxxPager extends VideoPager {
	constructor(results, hasMore, mode, query, page) {
		super(results, hasMore, { mode, query, page });
	}
	nextPage() {
		return loadXnxxFeed(this.context.mode, this.context.query, (this.context.page ?? 1) + 1);
	}
}

function loadXnxxFeed(mode, query, page) {
	const url = buildXnxxUrl(mode, query, page);
	const html = fetchPage(url);
	const dom = domParser.parseFromString(html, "text/html");
	const parsed = parseXnxxVideos(dom);

	if (parsed.videos.length > 0) {
		return new XnxxPager(parsed.videos, parsed.hasMore, mode, query, page);
	}

	log(
		"XNXX empty feed from " + url +
		" cards=" + parsed.diagnostics.cards +
		" noTitle=" + parsed.diagnostics.skippedNoTitle +
		" filtered=" + parsed.diagnostics.skippedFiltered +
		" noUrl=" + parsed.diagnostics.skippedNoUrl
	);

	if (mode === "home" && (page || 1) === 1) {
		const fallbackQueries = ["gay sex", "men"];
		for (const fallbackQuery of fallbackQueries) {
			const fallbackUrl = buildXnxxUrl("search", fallbackQuery, 1);
			try {
				const fallbackHtml = fetchPage(fallbackUrl);
				const fallbackDom = domParser.parseFromString(fallbackHtml, "text/html");
				const fallbackParsed = parseXnxxVideos(fallbackDom);
				if (fallbackParsed.videos.length > 0) {
					return new XnxxPager(fallbackParsed.videos, fallbackParsed.hasMore, "search", fallbackQuery, 1);
				}
				log("XNXX fallback empty from " + fallbackUrl + " cards=" + fallbackParsed.diagnostics.cards);
			} catch (e) {
				log("XNXX fallback failed " + fallbackUrl + ": " + e);
			}
		}

		throw new ScriptException(
			"XNXX home feed returned no videos. Cards found: " + parsed.diagnostics.cards +
			", filtered: " + parsed.diagnostics.skippedFiltered +
			", missing title: " + parsed.diagnostics.skippedNoTitle + "."
		);
	}

	return new XnxxPager([], false, mode, query, page);
}

source.enable = function (conf, settings, savedStateStr) {
	config = conf ?? {};
	if (savedStateStr) {
		try { state = JSON.parse(savedStateStr); } catch (e) {}
	}
};

source.saveState = function () {
	return JSON.stringify(state);
};

source.getHome = function () {
	return loadXnxxFeed("home", "", 1);
};

source.getSearchCapabilities = () => ({
	types: [Type.Feed.Mixed],
	sorts: [Type.Order.Chronological],
	filters: []
});

source.search = function (query) {
	const q = String(query || "").trim();
	if (!q) return loadXnxxFeed("home", "", 1);
	return loadXnxxFeed("search", q, 1);
};

source.searchPlaylists = function (query) {
	const q = String(query || "").trim();
	const url = buildXnxxUrl("playlists", q || "gay", 1);
	const html = fetchPage(url);
	const dom = domParser.parseFromString(html, "text/html");
	const playlists = parseXnxxPlaylists(dom);
	return new PlaylistPager(playlists, false);
};

source.isPlaylistUrl = function (url) {
	return /xnxx\.com\/(?:profiles|channels|models)\/[^/?#]+\/playlists\/[^/?#]+/i.test(normalizeXnxxUrl(url)) ||
		/xnxx\.com\/playlist\//i.test(normalizeXnxxUrl(url));
};

source.getPlaylist = function (url) {
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");
	const h1 = dom.querySelector("h1, h2");
	const title = textOf(h1) || "Playlist";
	const parsed = parseXnxxVideos(dom);
	const ogThumb = dom.querySelector("meta[property='og:image']");
	const thumb = getAttrSafe(ogThumb, "content") ||
		(parsed.videos[0] && parsed.videos[0].thumbnails && parsed.videos[0].thumbnails.sources && parsed.videos[0].thumbnails.sources[0]
			? parsed.videos[0].thumbnails.sources[0].url
			: "");

	return new PlatformPlaylistDetails({
		id: new PlatformID(PLATFORM, clean, config.id),
		name: title,
		author: new PlatformAuthorLink(new PlatformID(PLATFORM, PLATFORM, config.id), PLATFORM, URL_BASE + HOME_PATH, ""),
		thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
		url: clean,
		videoCount: parsed.videos.length,
		contents: new VideoPager(parsed.videos, parsed.hasMore)
	});
};

source.isChannelUrl = function (url) {
	return /xnxx\.com\/(?:porn-maker|pornstar|profiles|channels|models)\/[^/?#]+(?:\/(?:videos|playlists)?)?\/?(?:[?#].*)?$/i.test(normalizeXnxxUrl(url));
};

source.getChannel = function (url) {
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");
	const nameEl = dom.querySelector("h1, .profile-name, .channel-name, .pornstar-name");
	let name = textOf(nameEl);
	if (!name) {
		const titleEl = dom.querySelector("title");
		name = textOf(titleEl).replace(/\s*[-|].*$/, "").trim() || "Channel";
	}
	const avatar = pickImage(dom.querySelector("img[class*='avatar'], .profile-pic img, .channel-avatar img, img"));
	const slug = clean.split("/").filter(Boolean).pop() || name;

	return new PlatformChannel({
		id: new PlatformID(PLATFORM, slug, config.id, PLATFORM_CLAIMTYPE),
		name: name,
		thumbnail: avatar,
		banner: "",
		subscribers: 0,
		description: "",
		url: clean,
		links: {}
	});
};

source.getChannelContents = function (url) {
	const clean = normalizeXnxxUrl(url).replace(/\/$/, "");
	let html = fetchPage(clean);
	let dom = domParser.parseFromString(html, "text/html");
	let parsed = parseXnxxVideos(dom);

	if (parsed.videos.length === 0 && !/\/videos$/i.test(clean)) {
		try {
			html = fetchPage(clean + "/videos");
			dom = domParser.parseFromString(html, "text/html");
			const retry = parseXnxxVideos(dom);
			if (retry.videos.length > 0) parsed = retry;
		} catch (e) {
			log("XNXX channel /videos fallback failed for " + clean + ": " + e);
		}
	}

	return new VideoPager(parsed.videos, parsed.hasMore);
};

source.isContentDetailsUrl = function (url) {
	return /xnxx\.com\/video[-_]?[a-z0-9]+/i.test(normalizeXnxxUrl(url));
};

function unescapeStreamUrl(url) {
	return String(url || "")
		.replace(/\\u002F/gi, "/")
		.replace(/\\\//g, "/")
		.replace(/&amp;/g, "&")
		.trim();
}

function isPreviewOrThumbUrl(url) {
	return /(?:\/preview\.mp4(?:[?#]|$)|\/mozaique|lightbox-blank|thumb[^/]*\.xnxx-cdn\.com|thumbs-gcore\.xnxx-cdn\.com)/i.test(url);
}

source.getContentDetails = function (url) {
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");

	const titleEl = dom.querySelector(".video-title strong, .video-title, h1");
	const ogTitle = dom.querySelector("meta[property='og:title']");
	const title = (textOf(titleEl) || getAttrSafe(ogTitle, "content") || "Untitled").trim();

	if (!isAllowedGayMale(title, clean)) {
		throw new ScriptException("Filtered out non-gay-male content.");
	}

	const cleanHtml = html
		.replace(/\\u002F/gi, "/")
		.replace(/\\\//g, "/")
		.replace(/&amp;/g, "&");

	const sources = [];
	const seenUrls = {};
	const requestModifier = {
		headers: {
			"Referer": clean,
			"User-Agent": headers["User-Agent"]
		}
	};

	function addHls(rawUrl, name, priority) {
		const streamUrl = unescapeStreamUrl(rawUrl);
		if (!streamUrl || seenUrls[streamUrl] || isPreviewOrThumbUrl(streamUrl)) return;
		seenUrls[streamUrl] = true;
		sources.push(new HLSSource({
			name: name || "HLS",
			url: streamUrl,
			duration: 0,
			priority: Boolean(priority),
			requestModifier: requestModifier
		}));
	}

	function addMp4(rawUrl, name, priority) {
		const streamUrl = unescapeStreamUrl(rawUrl);
		if (!streamUrl || seenUrls[streamUrl] || isPreviewOrThumbUrl(streamUrl)) return;
		seenUrls[streamUrl] = true;
		const quality = (streamUrl.match(/video_(\d+p)\.mp4/i) || [])[1];
		sources.push(new VideoUrlSource({
			name: name || (quality ? "MP4 " + quality : "MP4"),
			url: streamUrl,
			duration: 0,
			priority: Boolean(priority),
			requestModifier: requestModifier
		}));
	}

	// Prefer the exact streams the site's own player is configured with.
	const explicitHls = cleanHtml.match(/setVideoHLS\(\s*['"]([^'"]+)['"]\s*\)/i);
	const explicitHigh = cleanHtml.match(/setVideoUrlHigh\(\s*['"]([^'"]+)['"]\s*\)/i);
	const explicitLow = cleanHtml.match(/setVideoUrlLow\(\s*['"]([^'"]+)['"]\s*\)/i);

	if (explicitHls) addHls(explicitHls[1], "HLS", true);
	if (explicitHigh) addMp4(explicitHigh[1], "MP4 High", sources.length === 0);
	if (explicitLow) addMp4(explicitLow[1], "MP4 Low", sources.length === 0);

	if (sources.length === 0) {
		const hlsMatches = cleanHtml.match(/https?:\/\/[^"'\\\s<>]+\.m3u8[^"'\\\s<>]*/gi) || [];
		for (const raw of hlsMatches) addHls(raw, "HLS", sources.length === 0);
	}

	if (!explicitHigh && !explicitLow) {
		const mp4Matches = cleanHtml.match(/https?:\/\/[^"'\\\s<>]+\.mp4[^"'\\\s<>]*/gi) || [];
		for (const raw of mp4Matches) addMp4(raw, "", sources.length === 0);
	}

	if (sources.length === 0) {
		throw new ScriptException("No playable video streams found on XNXX page.");
	}

	const ogThumb = dom.querySelector("meta[property='og:image']");
	const thumb = getAttrSafe(ogThumb, "content") || pickImage(dom.querySelector("video"));

	const ogDuration = dom.querySelector("meta[property='og:duration']");
	let duration = parseDurationSec(getAttrSafe(ogDuration, "content"));
	if (!duration) {
		const iso = cleanHtml.match(/"duration"\s*:\s*"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/i);
		if (iso) {
			duration = (parseInt(iso[1] || "0", 10) || 0) * 3600 +
				(parseInt(iso[2] || "0", 10) || 0) * 60 +
				(parseInt(iso[3] || "0", 10) || 0);
		}
	}

	const authorEl = dom.querySelector(
		".video-title-container a[href*='/porn-maker/'], .video-metadata a[href*='/porn-maker/'], a.free-plate[href*='/porn-maker/'], a[href*='/porn-maker/']"
	);
	const authorName = textOf(authorEl) || PLATFORM;
	const authorUrl = authorEl ? normalizeXnxxUrl(getAttrSafe(authorEl, "href")) : URL_BASE + HOME_PATH;

	const viewMatch = cleanHtml.match(/"userInteractionCount"\s*:\s*(\d+)/i);
	const viewCount = viewMatch ? parseInt(viewMatch[1], 10) || 0 : 0;

	const uploadMatch = cleanHtml.match(/"uploadDate"\s*:\s*"([^"]+)"/i);
	let datetime = undefined;
	if (uploadMatch) {
		const parsedDate = Date.parse(uploadMatch[1]);
		if (!isNaN(parsedDate)) datetime = Math.floor(parsedDate / 1000);
	}

	const descriptionEl = dom.querySelector("meta[name='description']");
	const description = getAttrSafe(descriptionEl, "content") || "";

	log("XNXX details streams=" + sources.length + " first=" + (sources[0] ? sources[0].name : "none"));

	return new PlatformVideoDetails({
		id: new PlatformID(PLATFORM, extractVideoId(clean), config.id),
		name: title,
		thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
		author: new PlatformAuthorLink(new PlatformID(PLATFORM, authorUrl || authorName, config.id), authorName, authorUrl || URL_BASE + HOME_PATH, ""),
		datetime: datetime,
		duration: duration,
		viewCount: viewCount,
		url: clean,
		isLive: false,
		description: description,
		video: new VideoSourceDescriptor(sources)
	});
};

log("LOADED");
