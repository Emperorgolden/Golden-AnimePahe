
const BASE = "https://animepahe.ng";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/json,*/*",
  "Referer": BASE + "/"
};

async function request(url, extra = {}) {
  try {
    return await fetchv2(
      url,
      Object.assign({}, HEADERS, extra),
      "GET",
      null
    );
  } catch (e) {
    console.log("[Golden AnimePahe] Request error:", String(e));
    return null;
  }
}

async function getText(url, extra = {}) {
  const response = await request(url, extra);
  if (!response) return "";

  try {
    return await response.text();
  } catch (e) {
    return "";
  }
}

async function getJson(url, extra = {}) {
  const response = await request(url, extra);
  if (!response) return null;

  try {
    return await response.json();
  } catch (e) {
    return null;
  }
}

function clean(value) {
  return String(value || "")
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
  const rows = data && (
    data.data ||
    data.results ||
    data.items
  );

  if (!Array.isArray(rows)) return [];

  return rows.map(item => {
    const id = item.id || item.anime_id;
    const session =
      item.session ||
      item.anime_session ||
      item.animeSession;

    if (!session && !id) return null;

    return {
      title: clean(item.title || item.name),
      image: absoluteUrl(
        item.poster ||
        item.image ||
        item.cover
      ),
      href: session
        ? BASE + "/anime/" + session
        : BASE + "/a/" + id
    };
  }).filter(item => item && item.title);
}

async function searchResults(keyword) {
  try {
    const query = String(keyword || "").trim();
    if (!query) return JSON.stringify([]);

    const data = await getJson(
      BASE + "/api?m=search&l=8&q=" +
      encodeURIComponent(query),
      {
        "Accept": "application/json, */*",
        "X-Requested-With": "XMLHttpRequest"
      }
    );

    return JSON.stringify(parseSearch(data));
  } catch (e) {
    console.log("[Golden AnimePahe] Search:", String(e));
    return JSON.stringify([]);
  }
}

function getSession(url, html) {
  const pageUrl = String(url || "");
  const source = String(html || "");

  // Current AnimePahe anime URL.
  let match = pageUrl.match(
    /\/anime\/([a-f0-9-]{16,})/i
  );

  if (match) return match[1];

  // Session in query parameters.
  match = pageUrl.match(
    /[?&](?:session|id)=([a-f0-9-]{16,})/i
  );

  if (match) return match[1];

  // Read the canonical URL from the page metadata.
  const metaTags = source.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of metaTags) {
    if (/property=["']og:url["']/i.test(tag)) {
      const content = tag.match(
        /content=["']([^"']+)["']/i
      );

      if (content) {
        const sessionMatch = content[1].match(
          /\/anime\/([a-f0-9-]{16,})/i
        );

        if (sessionMatch) return sessionMatch[1];
      }
    }
  }

  // Other session references in page source.
  const patterns = [
    /(?:animeSession|anime_session|session)\s*[:=]\s*["']([a-f0-9-]{16,})/i,
    /\/anime\/([a-f0-9-]{16,})/i,
    /\/a\/\d+\/([a-f0-9-]{16,})/i
  ];

  for (const pattern of patterns) {
    match = source.match(pattern);
    if (match) return match[1];
  }

  return "";
}

async function extractDetails(url) {
  try {
    const html = await getText(url);

    const titleMatch = html.match(
      /<title[^>]*>([\s\S]*?)<\/title>/i
    );

    const descriptionMatch = html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i
    );

    const description = clean(
      descriptionMatch
        ? descriptionMatch[1]
        : titleMatch
          ? titleMatch[1]
          : ""
    );

    return JSON.stringify([{
      description: description || "No description available",
      aliases: "",
      airdate: ""
    }]);
  } catch (e) {
    console.log("[Golden AnimePahe] Details:", String(e));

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
    const animeSession = getSession(url, html);

    if (!animeSession) {
      console.log(
        "[Golden AnimePahe] Could not find anime session."
      );
      return JSON.stringify([]);
    }

    const episodes = [];
    const seen = {};

    let page = 1;
    let lastPage = 1;

    do {
      const apiUrl =
        BASE +
        "/api?m=release&id=" +
        encodeURIComponent(animeSession) +
        "&sort=episode_asc&page=" +
        page;

      const data = await getJson(apiUrl, {
        "Accept": "application/json, */*",
        "X-Requested-With": "XMLHttpRequest"
      });

      if (!data || !Array.isArray(data.data)) {
        console.log(
          "[Golden AnimePahe] Invalid episode response."
        );
        break;
      }

      for (const item of data.data) {
        const episodeSession =
          item.session ||
          item.episode_session ||
          item.episodeSession;

        const number = parseFloat(
          item.episode ||
          item.episode_number ||
          item.number
        );

        if (
          !episodeSession ||
          isNaN(number) ||
          seen[episodeSession]
        ) {
          continue;
        }

        seen[episodeSession] = true;

        episodes.push({
          href:
            BASE +
            "/play/" +
            animeSession +
            "/" +
            episodeSession,
          number: number
        });
      }

      lastPage = parseInt(data.last_page || page, 10);

      if (!lastPage || lastPage < page) break;

      page++;
    } while (page <= lastPage && page <= 100);

    episodes.sort((a, b) => a.number - b.number);

    console.log(
      "[Golden AnimePahe] Episodes found:",
      episodes.length
    );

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
      if (!/\.(m3u8|mp4)(?:[?#]|$)/i.test(link)) return;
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

    const patterns = [
      /["'](?:file|src|hls|url)["']\s*:\s*["'](https?:[^"']+)["']/gi,
      /(?:file|src|hls|url)\s*[:=]\s*["'](https?:[^"']+)["']/gi
    ];

    for (const pattern of patterns) {
      let match;

      while ((match = pattern.exec(html)) !== null) {
        addStream(match[1]);
      }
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
