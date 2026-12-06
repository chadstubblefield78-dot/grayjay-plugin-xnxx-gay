const PLATFORM = "XNXX";
const BASE_URL = "https://www.xnxx.com";
const HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.xnxx.com/gay",
    "Cookie": "age_verified=1; version=gay"
};

const NON_GAY_REGEX = /\b(?:straight|str8|hetero|heterosexual|lesbian|girl\s*on\s*girl|f\s*\/\s*f|trans|transgender|tranny|shemale|ts|mtf|ftm|ladyboy|cd|crossdresser)\b/i;

let config = {};

source.enable = function (conf) {
    config = conf ?? {};
};

source.getHome = function () {
    return getVideos(`${BASE_URL}/gay`, 1);
};

source.search = function (query, type, order, filters) {
    const encodedQuery = encodeURIComponent(query.trim()).replace(/%20/g, "+");
    return getVideos(`${BASE_URL}/search/gay/${encodedQuery}`, 1);
};

source.getSearchCapabilities = function () {
    return {
        types: [Type.Feed.Mixed],
        sorts: [Type.Order.Chronological],
        filters: []
    };
};

source.isContentDetailsUrl = function (url) {
    return /xnxx\.com\/(?:video-|embedframe)/i.test(url);
};

source.getContentDetails = function (url) {
    let cleanUrl = url.replace("://xnxx.com", "://www.xnxx.com").replace(/\/$/, "");

    const bareIdMatch = cleanUrl.match(/\/video-?(\d+)$/i);
    const fetchUrl = bareIdMatch
        ? `${BASE_URL}/embedframe/${bareIdMatch[1]}`
        : cleanUrl;

    const resp = http.GET(fetchUrl, HEADERS, false);
    if (!resp.isOk) {
        throw new ScriptException(`Failed to load video page (${resp.code}) for ${fetchUrl}`);
    }

    const html = resp.body;

    const titleMatch = html.match(/setVideoTitle\(['"](.+?)['"]\)/);
    const title = titleMatch ? decodeEntities(titleMatch[1]) : "Untitled Video";

    const hlsMatch = html.match(/setVideoHLS\(['"](.+?)['"]\)/);
    const highMatch = html.match(/setVideoUrlHigh\(['"](.+?)['"]\)/);
    const lowMatch = html.match(/setVideoUrlLow\(['"](.+?)['"]\)/);

    const sources = [];
    if (hlsMatch) {
        sources.push(new HLSSource({
            name: "HLS",
            url: hlsMatch[1]
        }));
    }
    if (highMatch) {
        sources.push(new VideoUrlSource({
            name: "High (MP4)",
            url: highMatch[1],
            container: "video/mp4"
        }));
    }
    if (lowMatch) {
        sources.push(new VideoUrlSource({
            name: "Low (MP4)",
            url: lowMatch[1],
            container: "video/mp4"
        }));
    }

    if (sources.length === 0) {
        throw new ScriptException("No playable streams found (page HTML length: " + html.length + ")");
    }

    const thumbMatch = html.match(/setThumbUrl169\(['"](.+?)['"]\)/);
    const thumbnail = thumbMatch ? thumbMatch[1] : "";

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
        thumbnails: new Thumbnails([new Thumbnail(thumbnail, 0)]),
        author: author,
        url: cleanUrl,
        video: new VideoSourceDescriptor({
            videoSources: sources
        })
    });
};

function isHomosexualOnly(title, path) {
    return !NON_GAY_REGEX.test(`${title} ${path}`);
}

function getVideos(pageUrl, page) {
    const targetUrl = page > 1 ? `${pageUrl}/${page}` : pageUrl;
    const resp = http.GET(targetUrl, HEADERS, false);

    if (!resp.isOk) {
        throw new ScriptException(`HTTP Error ${resp.code} fetching ${targetUrl}`);
    }

    const videos = [];
    const seenUrls = new Set();

    let blocks = resp.body.split(/<div[^>]+class=["'][^"']*thumb-block[^"']*["']/i);
    blocks.shift();

    if (blocks.length === 0) {
        blocks = resp.body.split(/(?=<a[^>]+href=["']\/video-)/i);
    }

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];

        const hrefMatch = block.match(/href=["'](\/video-[^"']+)["']/i);
        if (!hrefMatch) continue;

        const path = hrefMatch[1];
        const videoUrl = `${BASE_URL}${path}`;
        if (seenUrls.has(videoUrl)) continue;

        const attrTitleMatch =
            block.match(/<a[^>]+href=["']\/video-[^"']+["'][^>]*title=["']([^"']+)["']/i) ||
            block.match(/<a[^>]+title=["']([^"']+)["'][^>]*href=["']\/video-[^"']+["']/i) ||
            block.match(/title=["']([^"']+)["']/i);
        const textTitleMatch = block.match(/<a[^>]+href=["']\/video-[^"']+["'][^>]*>([\s\S]*?)<\/a>/i);

        const candidateTitle = attrTitleMatch
            ? attrTitleMatch[1]
            : (textTitleMatch ? textTitleMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");

        const title = decodeEntities(candidateTitle || path.replace(/^\/video-[^/]+\//, "").replace(/[-_]+/g, " "));
        if (!isHomosexualOnly(title, path)) continue;

        seenUrls.add(videoUrl);

        const imgMatch =
            block.match(/data-src=["']([^"']+)["']/i) ||
            block.match(/data-lazy-src=["']([^"']+)["']/i) ||
            block.match(/<img[^>]+src=["']([^"']+)["']/i);
        const thumb = imgMatch ? decodeEntities(imgMatch[1]) : "";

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
        throw new ScriptException(`No gay-only videos matched on ${targetUrl} (HTML length: ${resp.body.length})`);
    }

    return new VideoPager(videos, true, { pageUrl: pageUrl, page: page }, function () {
        return getVideos(pageUrl, page + 1);
    });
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
    return str
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, "\"")
        .replace(/&#039;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}
