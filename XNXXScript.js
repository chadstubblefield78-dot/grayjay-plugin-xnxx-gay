const URL_BASE = "https://www.xnxx.com";
const HOME_PATH = "/gay";
const PLATFORM = "XNXX";
const PLATFORM_CLAIMTYPE = 3;

const EXCLUDED_TERMS_REGEX = /\b(straight|hetero|lesbian|milf|cougar|shemale|ladyboy|trans|tranny|tgirl|ts|ftm|femboy|sissy|crossdresser|pussy|vagina|clit|squirt|cuckold|solo\s*female|female\s*orgasm|pussy\s*licking|big\s*tits|small\s*tits|bbw)\b/i;
const EXCLUDED_URL_REGEX = /\/(lesbian|milf|trans|shemale|ladyboy|straight|female|femboy|sissy)(?:[\/?#_-]|$)/i;

var config = {};
var state = {};

var headers = {
	"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0",
	"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
	"Accept-Language": "en-US,en;q=0.5",
	"Referer": "https://www.xnxx.com/",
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
	let clean = String(url).trim();
	if (clean.startsWith("//")) clean = "https:" + clean;
	else if (clean.startsWith("/")) clean = URL_BASE + clean;
	return clean.replace(/^https?:\/\/([a-z0-9-]+\.)?xnxx\.com/i, URL_BASE);
}

function extractVideoId(url) {
	const m = String(url || "").match(/\/video[-_]?([a-z0-9]+)/i) || String(url || "").match(/(\d{5,})/);
	return m ? m[1] : String(url || "");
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

function pickImage(el) {
	if (!el) return "";
	for (const attr of ["data-src", "src", "data-original", "data-thumb", "data-poster"]) {
		let val = getAttrSafe(el, attr);
		if (!val || val.startsWith("data:image/")) continue;
		val = val.replace(/&amp;/g, "&");
		if (val.startsWith("//")) return "https:" + val;
		if (val.startsWith("/")) return URL_BASE + val;
		return val;
	}
	return "";
}

function parseDurationSec(str) {
	const raw = String(str || "").trim();
	const minMatch = raw.match(/(\d+)\s*min/i);
	if (minMatch && !raw.includes(":")) return (parseInt(minMatch[1], 10) || 0) * 60;
	const parts = raw.split(":").map(n => parseInt(n, 10) || 0);
	if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
	if (parts.length === 2) return parts[0] * 60 + parts[1];
	return parts[0] || 0;
}

function parseCount(str) {
	const clean = String(str || "0").trim().replace(/,/g, "");
	const m = clean.match(/^([0-9]+(?:\.[0-9]+)?)\s*([KMB])?$/i);
	if (!m) return 0;
	const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1;
	return Math.round(parseFloat(m[1]) * mult);
}

function fetchPage(url) {
	const resp = http.GET(url, headers);
	if (!resp || !resp.isOk) {
		throw new ScriptException(`Request failed (${resp ? resp.code : -1}) for ${url}`);
	}
	return resp.body || "";
}

function buildXnxxUrl(mode, query, page) {
	const zeroIdx = Math.max(0, (page || 1) - 1);
	if (mode === "search" && query) {
		const slug = encodeURIComponent(String(query).trim() + " gay").replace(/%20/g, "+");
		return zeroIdx > 0 ? `${URL_BASE}/search/${slug}/${zeroIdx}` : `${URL_BASE}/search/${slug}`;
	}
	if (mode === "playlists" && query) {
		const slug = encodeURIComponent(String(query).trim() + " gay").replace(/%20/g, "+");
		return zeroIdx > 0 ? `${URL_BASE}/search/${slug}/${zeroIdx}` : `${URL_BASE}/search/${slug}`;
	}
	return zeroIdx > 0 ? `${URL_BASE}${HOME_PATH}/${zeroIdx}` : `${URL_BASE}${HOME_PATH}`;
}

function parseXnxxVideos(dom) {
	const rawCards = dom.querySelectorAll(".mozaique .thumb-block, .thumb-block, [id^='video_'], .mozaique > div, #content .thumb-block");
	const cards = Array.from(rawCards).filter(el => el && typeof el.querySelector === "function");
	const seen = {};
	const videos = [];

	for (const card of cards) {
		const link = card.querySelector(".thumb-inside .thumb a[href*='/video'], .thumb a[href*='/video'], a[href*='/video']");
		if (!link) continue;

		let rawHref = getAttrSafe(link, "href");
		if (rawHref.includes("/search-video/")) {
			rawHref = rawHref.replace(/^\/search-video\/[^/]+/, "");
		}
		const href = normalizeXnxxUrl(rawHref);
		if (!href || !href.includes("/video")) continue;

		const id = getAttrSafe(card, "data-id") || extractVideoId(href);
		if (!id || seen[id]) continue;

		const img = link.querySelector("img") || card.querySelector("img");
		const titleEl = card.querySelector(".thumb-under p.title a, .thumb-under .title a, p.title a, .title a");
		const title = (
			getAttrSafe(titleEl, "title") ||
			(titleEl ? titleEl.textContent : "") ||
			getAttrSafe(img, "alt") ||
			getAttrSafe(link, "title") ||
			""
		).trim();

		if (!title || !isAllowedGayMale(title, href)) continue;
		seen[id] = true;

		const thumb = pickImage(img);
		const durEl = card.querySelector(".duration, .bg-dark .duration, [class*='duration']");
		const metaEl = card.querySelector(".thumb-under .metadata, .metadata");
		const viewsMatch = metaEl ? metaEl.textContent.match(/([0-9.,]+\s*[KMB]?)\s*(?:views)?/i) : null;

		const authorEl = card.querySelector(".thumb-under a[href*='/profiles/'], .thumb-under a[href*='/channels/'], .thumb-under a[href*='/model']");
		const authorName = authorEl ? authorEl.textContent.trim() : PLATFORM;
		const authorUrl = authorEl ? normalizeXnxxUrl(getAttrSafe(authorEl, "href")) : URL_BASE + HOME_PATH;

		videos.push(new PlatformVideo({
			id: new PlatformID(PLATFORM, String(id), config.id),
			name: title,
			thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
			author: new PlatformAuthorLink(new PlatformID(PLATFORM, authorName || PLATFORM, config.id), authorName || PLATFORM, authorUrl, ""),
			datetime: undefined,
			duration: parseDurationSec(durEl ? durEl.textContent : "0:00"),
			viewCount: parseCount(viewsMatch ? viewsMatch[1] : "0"),
			url: href,
			isLive: false
		}));
	}

	const nextLink = dom.querySelector("a.next-page, a[rel='next'], .pagination .next a");
	const hasMore = Boolean(nextLink) || videos.length >= 20;
	return { videos, hasMore };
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
		const titleEl = card.querySelector(".title a, p.title a, .title, h3, h4");
		const title = (
			getAttrSafe(titleEl, "title") ||
			(titleEl ? titleEl.textContent : "") ||
			getAttrSafe(img, "alt") ||
			getAttrSafe(link, "title") ||
			""
		).trim();

		if (!title || !isAllowedGayMale(title, href)) continue;
		seen[href] = true;

		const thumb = pickImage(img);
		const authorEl = card.querySelector("a[href*='/profiles/'], a[href*='/channels/'], a[href*='/model']");
		const authorName = authorEl ? authorEl.textContent.trim() : PLATFORM;
		const authorUrl = authorEl ? normalizeXnxxUrl(getAttrSafe(authorEl, "href")) : URL_BASE + HOME_PATH;

		playlists.push(new PlatformPlaylist({
			id: new PlatformID(PLATFORM, href, config.id),
			name: title,
			thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
			author: new PlatformAuthorLink(new PlatformID(PLATFORM, authorName || PLATFORM, config.id), authorName || PLATFORM, authorUrl, ""),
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
	const { videos, hasMore } = parseXnxxVideos(dom);
	if (videos.length === 0 && mode === "home") {
		// /gay category page may redirect/age-gate/parse empty; fall back to search feed
		log("XNXX home empty from " + url + ", falling back to search feed");
		const fallbackUrls = [
			URL_BASE + "/search/gay",
			URL_BASE + "/search/gay+male",
			URL_BASE + "/gay/0"
		];
		for (const fb of fallbackUrls) {
			try {
				const fbHtml = fetchPage(fb);
				const fbDom = domParser.parseFromString(fbHtml, "text/html");
				const parsed = parseXnxxVideos(fbDom);
				if (parsed.videos.length > 0) {
					return new XnxxPager(parsed.videos, parsed.hasMore, "search", "gay", page);
				}
			} catch (e) { log("XNXX fallback failed " + fb + ": " + e); }
		}
		throw new ScriptException("XNXX home feed returned no videos from category or search fallback.");
	}
	return new XnxxPager(videos, hasMore, mode, query, page);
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
	const title = (h1 ? h1.textContent.trim() : "Playlist") || "Playlist";
	const { videos, hasMore } = parseXnxxVideos(dom);
	const ogThumb = dom.querySelector("meta[property='og:image']");
	const thumb = getAttrSafe(ogThumb, "content") || (videos[0] && videos[0].thumbnails && videos[0].thumbnails.sources && videos[0].thumbnails.sources[0] ? videos[0].thumbnails.sources[0].url : "");

	return new PlatformPlaylistDetails({
		id: new PlatformID(PLATFORM, clean, config.id),
		name: title,
		author: new PlatformAuthorLink(new PlatformID(PLATFORM, PLATFORM, config.id), PLATFORM, URL_BASE + HOME_PATH, ""),
		thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
		url: clean,
		videoCount: videos.length,
		contents: new VideoPager(videos, hasMore)
	});
};

source.isChannelUrl = function (url) {
	return /xnxx\.com\/(?:profiles|channels|models)\/[^/?#]+(?:\/?$|\/(?:videos|playlists)?)/i.test(normalizeXnxxUrl(url));
};

source.getChannel = function (url) {
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");
	const h1 = dom.querySelector("h1");
	const name = h1 ? h1.textContent.trim() : "Channel";
	const avatar = pickImage(dom.querySelector("img[class*='avatar'], .profile-pic img, img"));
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
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");
	const { videos, hasMore } = parseXnxxVideos(dom);
	return new VideoPager(videos, hasMore);
};

source.isContentDetailsUrl = function (url) {
	return /xnxx\.com\/video[-_]?[a-z0-9]+/i.test(normalizeXnxxUrl(url));
};

source.getContentDetails = function (url) {
	const clean = normalizeXnxxUrl(url);
	const html = fetchPage(clean);
	const dom = domParser.parseFromString(html, "text/html");

	const h1 = dom.querySelector("h1");
	const ogTitle = dom.querySelector("meta[property='og:title']");
	const title = ((h1 ? h1.textContent : "") || getAttrSafe(ogTitle, "content") || "Untitled").trim();

	if (!isAllowedGayMale(title, clean)) {
		throw new ScriptException("Filtered out non-gay-male content.");
	}

	const sources = [];
	const seenUrls = {};
	const cleanHtml = html.replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
	const hlsMatches = cleanHtml.match(/https?:\/\/[^"'\\\s<>]+\.m3u8[^"'\\\s<>]*/gi) || [];
	const mp4Matches = cleanHtml.match(/https?:\/\/[^"'\\\s<>]+\.mp4[^"'\\\s<>]*/gi) || [];

	for (const raw of hlsMatches) {
		const streamUrl = raw.replace(/\\u002F/g, "/").replace(/\\\//g, "/");
		if (seenUrls[streamUrl]) continue;
		seenUrls[streamUrl] = true;
		sources.push(new HLSSource({
			name: "HLS",
			url: streamUrl,
			duration: 0,
			priority: sources.length === 0,
			requestModifier: { headers: { "Referer": clean, "User-Agent": headers["User-Agent"] } }
		}));
	}

	for (const raw of mp4Matches) {
		const mp4Url = raw.replace(/\\u002F/g, "/").replace(/\\\//g, "/");
		if (seenUrls[mp4Url] || mp4Url.includes("/preview/") || mp4Url.includes("_thn")) continue;
		seenUrls[mp4Url] = true;
		sources.push(new VideoUrlSource({
			name: "MP4",
			url: mp4Url,
			duration: 0,
			priority: sources.length === 0,
			requestModifier: { headers: { "Referer": clean, "User-Agent": headers["User-Agent"] } }
		}));
	}

	if (sources.length === 0) {
		throw new ScriptException("No playable video streams found on XNXX page.");
	}

	const ogThumb = dom.querySelector("meta[property='og:image']");
	const thumb = getAttrSafe(ogThumb, "content") || pickImage(dom.querySelector("video"));

	return new PlatformVideoDetails({
		id: new PlatformID(PLATFORM, extractVideoId(clean), config.id),
		name: title,
		thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
		author: new PlatformAuthorLink(new PlatformID(PLATFORM, PLATFORM, config.id), PLATFORM, URL_BASE + HOME_PATH, ""),
		datetime: undefined,
		duration: 0,
		viewCount: 0,
		url: clean,
		isLive: false,
		description: "",
		video: new VideoSourceDescriptor(sources)
	});
};

log("LOADED");
