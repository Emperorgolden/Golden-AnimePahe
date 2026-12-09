
const BASE = "https://animepahe.ng";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";

const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/json,*/*",
  "Referer": BASE + "/"
};

async function request(url, extra = {}) {
  try {
    return await fetchv2(url, Object.assign({}, HEADERS, extra), "GET", null);
  } catch (e) {
    console.log("[Golden AnimePahe] Request error:", String(e));
    return null;
  }
}

async function getText(url, extra = {}) {
  const r = await request(url, extra);
  if (!r) return "";
  try { return await r.text(); } catch (e) { return ""; }
}

async function getJson(url, extra = {}) {
  const r = await request(url, extra);
  if (!r) return null;
  try { return await r.json(); }
  catch (e) {
    try { return JSON.parse(await r.text()); }
    catch (x) { return null; }
  }
}

function clean(s) {
  return String(s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("//")) return "https:" + url;
  return BASE + (url.startsWith("/") ? "" : "/") + url;
}

function parseSearch(data) {
  const rows = data && (data.data || data.results || data.items);
  if (!Array.isArray(rows)) return [];

  return rows.map(x => {
    const id = x.id || x.anime_id;
    if (!id) return null;

    return {
      title: clean(x.title || x.name),
      image: absoluteUrl(x.poster || x.image || x.cover),
      href: BASE + "/a/" + id
    };
  }).filter(Boolean);
}

async function searchResults(keyword) {
  try {
    const q = String(keyword || "").trim();
    if (!q) return JSON.stringify([]);

    const data = await getJson(
      BASE + "/api?m=search&l=8&q=" + encodeURIComponent(q),
      {
        "Accept": "application/json, */*",
        "X-Requested-With": "XMLHttpRequest"
      }
    );

    const results = parseSearch(data);
    return JSON.stringify(results);
  } catch (e) {
    console.log("[Golden AnimePahe] Search:", String(e));
    return JSON.stringify([]);
  }
}

function getSession(url, html) {
  let m = String(url).match(/[?&]session=([a-f0-9]+)/i);
  if (m) return m[1];

  const patterns = [
    /\/a\/\d+\/([a-f0-9]{20,})/i,
    /(?:animeSession|anime_session|session)\s*[:=]\s*["']([a-f0-9]{20,})/i,
    /<link[^>]+href=["'][^"']*\/a\/\d+\/([a-f0-9]{20,})/i
  ];

  for (const pattern of patterns) {
    m = String(html || "").match(pattern);
    if (m) return m[1];
  }

  return "";
}

async function extractDetails(url) {
  try {
    const html = await getText(url);

    const title = clean(
      (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]
    );

    const description = clean(
      (html.match(/name=["']description["'][^>]+content=["']([^"']*)/i) || [])[1]
    );

    return JSON.stringify([{
      description: description || title || "No description available",
      aliases: "",
      airdate: ""
    }]);
  } catch (e) {
    return JSON.stringify([{
      description: "No description available",
      aliases: "",
      airdate: ""
    }]);
  }
}

async function extractEpisodes(url) {
  try {
    const html = await getText(url);
    const session = getSession(url, html);

    if (!session) {
      console.log("[Golden AnimePahe] Anime session unavailable.");
      return JSON.stringify([]);
    }

    let page = 1;
    let lastPage = 1;
    const episodes = [];
    const seen = {};

    do {
      const api = BASE +
        "/api?m=release&id=" + encodeURIComponent(session) +
        "&sort=episode_asc&page=" + page;

      const data = await getJson(api, {
        "Accept": "application/json, */*",
        "X-Requested-With": "XMLHttpRequest"
      });

      if (!data) break;

      const rows = data.data || [];
      if (!Array.isArray(rows)) break;

      for (const ep of rows) {
        const epSession = ep.session || ep.episode_session;
        const number = parseFloat(
          ep.episode || ep.episode_number || ep.number
        );

        if (!epSession || isNaN(number) || seen[epSession]) continue;

        seen[epSession] = true;

        episodes.push({
          href: BASE + "/play/" + session + "/" + epSession,
          number: number
        });
      }

      lastPage = parseInt(data.last_page || page, 10);
      page++;
    } while (page <= lastPage && page <= 100);

    episodes.sort((a, b) => a.number - b.number);

    return JSON.stringify(episodes);
  } catch (e) {
    console.log("[Golden AnimePahe] Episodes:", String(e));
    return JSON.stringify([]);
  }
}

async function extractStreamUrl(url) {
  try {
    const html = await getText(url);
    const streams = [];
    const seen = {};

    function addStream(link) {
      if (!link) return;

      link = link.replace(/&amp;/g, "&");

      if (!/^https?:\/\//i.test(link)) return;
      if (seen[link]) return;

      seen[link] = true;

      streams.push({
        title: "Auto",
        streamUrl: link,
        headers: {
          "Referer": BASE + "/"
        }
      });
    }

    const pattern =
      /(?:file|src|hls|url)\s*[:=]\s*["'](https?:[^"']+\.(?:m3u8|mp4)(?:\?[^"']*)?)["']/gi;

    let match;
    while ((match = pattern.exec(html)) !== null) {
      addStream(match[1]);
    }

    return JSON.stringify({
      streams: streams,
      subtitles: []
    });
  } catch (e) {
    console.log("[Golden AnimePahe] Stream:", String(e));

    return JSON.stringify({
      streams: [],
      subtitles: []
    });
  }
}
