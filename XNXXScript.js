const PLATFORM = "XNXX";
const BASE_URL = "https://www.xnxx.com";
const HOME_FEED_URL = `${BASE_URL}/search/gay/sex?top&id=76633101`;
const HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.xnxx.com/gay",
    "Cookie": "age_verified=1; version=gay"
};

const BLOCKED_TERMS_REGEX = /\b(?:straight|str8|hetero|lesbian|girl\s*on\s*girl|f\s*\/\s*f|shemale|ladyboy|trans(?:gender|sexual)?)\b/i;

let config = {};

source.enable = function (conf) {
    config = conf ?? {};
};

source.getHome = function () {
    return getVideos(HOME_FEED_URL, 1);
};

source.search = function (query, type, order, filters, continuationToken) {
    if (!query || !query.trim()) {
        return new VideoPager([], false, {}, function () {
            return new VideoPager([], false, {}, null);
        });
    }
    const page = continuationToken ? (parseInt(continuationToken, 10) || 1) : 1;
    const encodedQuery = encodeURIComponent(query.trim()).replace(/%20/g, "+");
    return getVideos(`${BASE_URL}/search/gay/${encodedQuery}`, page);
};

source.getSearchCapabilities = function () {
    return {
        types: [Type.Feed.Mixed],
        sorts: [Type.Order.Chronological],
        filters: []
    };
};

source.isContentDetailsUrl = function (url) {
    return typeof url === "string" && /xnxx\.com\/(?:search-video|video-|embedframe)/i.test(url);
};

source.getContentDetails = function (url) {
    let cleanUrl = url
        .replace("://xnxx.com", "://www.xnxx.com")
        .replace(/\/$/, "");

    const bareIdMatch = cleanUrl.match(/\/video-?(\d+)$/i);
    const fetchUrl = bareIdMatch
        ? `${BASE_URL}/embedframe/${bareIdMatch[1]}`
        : cleanUrl;

    const resp = http.GET(fetchUrl, HEADERS, false);
    if (!resp.isOk) {
        throw new ScriptException(`Failed to load video page (${resp.code}) for ${fetchUrl}`);
    }

    const html = resp.body || "";

    const titleMatch = html.match(/setVideoTitle\(['"](.+?)['"]\)/);
    const title = titleMatch ? decodeEntities(titleMatch[1]) : "Untitled Video";

    const hlsMatch = html.match(/setVideoHLS\(['"](.+?)['"]\)/);
    const highMatch = html.match(/setVideoUrlHigh\(['"](.+?)['"]\)/);
    const lowMatch = html.match(/setVideoUrlLow\(['"](.+?)['"]\)/);

    const sources = [];
    if (hlsMatch && hlsMatch[1]) {
        sources.push(new HLSSource({
            name: "HLS",
            url: normalizeUrl(hlsMatch[1])
        }));
    }
    if (highMatch && highMatch[1]) {
        sources.push(new VideoUrlSource({
            name: "High (MP4)",
            url: normalizeUrl(highMatch[1]),
            container: "video/mp4"
        }));
    }
    if (lowMatch && lowMatch[1]) {
        sources.push(new VideoUrlSource({
            name: "Low (MP4)",
            url: normalizeUrl(lowMatch[1]),
            container: "video/mp4"
        }));
    }

    if (sources.length === 0) {
        throw new ScriptException("No playable streams found (page HTML length: " + html.length + ")");
    }

    const thumbMatch = html.match(/setThumbUrl169\(['"](.+?)['"]\)/);
    const thumbnail = thumbMatch && thumbMatch[1] ? normalizeUrl(thumbMatch[1]) : "";

    const uploaderMatch = html.match(/<a[^>]+href="\/(?:channels|profiles|pornstars|models|search)\/([^"]+)"[^>]*>(?:<span[^>]*>)?([^<]+)/);
    const uploaderId = uploaderMatch ? uploaderMatch[1] : "unknown";
    const uploaderName = uploaderMatch ? decodeEntities(uploaderMatch[2].trim()) : "XNXX";

    const author = new PlatformAuthorLink(
        new PlatformID(PLATFORM, uploaderId, config.id),
        uploaderName,
        uploaderId !== "unknown" ? `${BASE_URL}/search/${uploaderId}` : BASE_URL
    );

    return new PlatformVideoDetails({
        id: new PlatformID(PLATFORM, cleanUrl, config.id),
        name: title,
        thumbnails: new Thumbnails(thumbnail ? [new Thumbnail(thumbnail, 0)] : []),
        author: author,
        url: cleanUrl,
        isLive: false,
        video: new VideoSourceDescriptor({
            videoSources: sources
        })
    });
};

function isGayOnlyVideo(title, path) {
    const combined = `${title} ${path}`;
    return !BLOCKED_TERMS_REGEX.test(combined);
}

function buildPagedUrl(pageUrl, page) {
    if (page <= 1) {
        return pageUrl;
    }
    const parts = pageUrl.split("?");
    const basePart = parts[0];
    const queryPart = parts[1] ? `?${parts[1]}` : "";
    const pageIndex = basePart.includes("/search/") ? page - 1 : page;
    return `${basePart}/${pageIndex}${queryPart}`;
}

function getVideos(pageUrl, page) {
    const targetUrl = buildPagedUrl(pageUrl, page);
    const resp = http.GET(targetUrl, HEADERS, false);

    if (!resp.isOk) {
        if (page > 1 && resp.code === 404) {
            return new VideoPager([], false, { pageUrl: pageUrl, page: page }, null);
        }
        throw new ScriptException(`HTTP Error ${resp.code} fetching ${targetUrl}`);
    }

    const html = resp.body || "";
    const videos = [];
    const seenUrls = new Set();
    const blocks = html.split(/<div[^>]+class=["'][^"']*thumb-block(?![^"']*thumb-cat)[^"']*["']/i);
    blocks.shift();

    if (blocks.length === 0) {
        if (page > 1) {
            return new VideoPager([], false, { pageUrl: pageUrl, page: page }, null);
        }
        throw new ScriptException("0 video blocks parsed on " + targetUrl + " (HTML length: " + html.length + ")");
    }

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];

        const hrefMatch = block.match(/href=["']([^"']*\/(?:search-video|video-)[^"']+)["']/i);
        if (!hrefMatch) continue;

        const rawHref = hrefMatch[1];
        const path = rawHref.startsWith("http")
            ? rawHref.replace(/^https?:\/\/(?:www\.)?xnxx\.com/i, "")
            : rawHref;
        const normalizedPath = path.startsWith("/") ? path : `/${path}`;
        const videoUrl = `${BASE_URL}${normalizedPath}`;
        if (seenUrls.has(videoUrl)) continue;

        const attrTitleMatch =
            block.match(/<a[^>]+href=["'][^"']*\/(?:search-video|video-)[^"']+["'][^>]*title=["']([^"']+)["']/i) ||
            block.match(/<a[^>]+title=["']([^"']+)["'][^>]*href=["'][^"']*\/(?:search-video|video-)[^"']+["']/i);
        const thumbUnderMatch = block.match(/<div[^>]*class=["'][^"']*thumb-under[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
        const underLinkTextMatch = thumbUnderMatch
            ? thumbUnderMatch[1].match(/<a[^>]*>([\s\S]*?)<\/a>/i)
            : null;
        const innerTitleMatch = block.match(/<p[^>]*class=["'][^"']*title[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);

        const rawTitle = attrTitleMatch
            ? attrTitleMatch[1]
            : (underLinkTextMatch
                ? underLinkTextMatch[1].replace(/<[^>]+>/g, "").trim()
                : (innerTitleMatch ? innerTitleMatch[1].replace(/<[^>]+>/g, "").trim() : ""));

        const idAttrMatch = block.match(/data-id=["'](\d+)["']/i);
        const fallbackTitle = idAttrMatch ? `XNXX Video ${idAttrMatch[1]}` : "XNXX Video";
        const title = decodeEntities(rawTitle || fallbackTitle);

        if (!isGayOnlyVideo(title, normalizedPath)) continue;

        seenUrls.add(videoUrl);

        const imgMatch =
            block.match(/data-src=["']([^"']+)["']/i) ||
            block.match(/<img[^>]+src=["']([^"']+)["']/i);
        const thumb = imgMatch && imgMatch[1] ? normalizeUrl(imgMatch[1]) : "";

        const durationMatch =
            block.match(/<span[^>]*class=["'][^"']*duration[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
            block.match(/<p[^>]+class=["'][^"']*metadata[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
        const durationStr = durationMatch ? durationMatch[1] : "0";

        videos.push(new PlatformVideo({
            id: new PlatformID(PLATFORM, videoUrl, config.id),
            name: title,
            thumbnails: new Thumbnails(thumb ? [new Thumbnail(thumb, 0)] : []),
            author: new PlatformAuthorLink(new PlatformID(PLATFORM, "xnxx", config.id), "XNXX", BASE_URL),
            uploadDate: 0,
            duration: parseDuration(durationStr),
            viewCount: 0,
            url: videoUrl,
            isLive: false
        }));
    }

    if (videos.length === 0) {
        if (page > 1) {
            return new VideoPager([], false, { pageUrl: pageUrl, page: page }, null);
        }
        throw new ScriptException(`Found ${blocks.length} video blocks on ${targetUrl}, but 0 matched gay-only video links/titles`);
    }

    const nextPageNum = page + 1;
    return new VideoPager(videos, true, { pageUrl: pageUrl, page: nextPageNum }, function () {
        return getVideos(pageUrl, nextPageNum);
    });
}

function normalizeUrl(rawUrl) {
    let cleaned = decodeEntities(rawUrl).replace(/\\\//g, "/").trim();
    if (cleaned.startsWith("//")) {
        cleaned = "https:" + cleaned;
    }
    return cleaned;
}

function parseDuration(str) {
    let seconds = 0;
    const hours = str.match(/(\d+)\s*h/i);
    const mins = str.match(/(\d+)\s*min/i);
    const secs = str.match(/(\d+)\s*sec/i);
    if (hours) seconds += parseInt(hours[1], 10) * 3600;
    if (mins) seconds += parseInt(mins[1], 10) * 60;
    if (secs) seconds += parseInt(secs[1], 10);
    return seconds;
}

function decodeEntities(str) {
    return String(str)
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, "\"")
        .replace(/&#039;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}
