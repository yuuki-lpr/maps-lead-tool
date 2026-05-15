const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeText(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getFeed() {
  return document.querySelector('div[role="feed"]') ||
    document.querySelector('[aria-label*="検索結果"]') ||
    document.scrollingElement ||
    document.body;
}

function getResultCards() {
  const links = [...document.querySelectorAll('a[href*="/maps/place/"], a[href*="google.com/maps/place/"]')];
  const cards = new Map();

  for (const link of links) {
    const article = link.closest('[role="article"]');
    const card = article || link.closest("[jsaction]") || link.parentElement;
    if (!card) continue;

    const href = link.href || "";
    if (!href.includes("/maps/place/")) continue;
    cards.set(href.split("?")[0], { card, link, href });
  }

  return [...cards.values()];
}

function parseRating(text) {
  const match = text.match(/([0-5](?:\.\d)?)\s*(?:\n| )?\(?([\d,]+)\)?/);
  if (!match) return { rating: "", reviewCount: "" };
  return { rating: match[1], reviewCount: match[2].replaceAll(",", "") };
}

function parsePhone(lines) {
  const phoneLine = lines.find((line) => /(?:\+81|0\d{1,4})[-\d\s()]{7,}/.test(line));
  return phoneLine?.match(/(?:\+81|0\d{1,4})[-\d\s()]{7,}/)?.[0] || "";
}

function parseAddress(lines) {
  return lines.find((line) =>
    line.includes("〒") ||
    /(?:大阪府|京都府|兵庫県|奈良県|東京都|神奈川県|愛知県|福岡県)/.test(line)
  ) || "";
}

function parseWebsite(card) {
  const siteLink = [...card.querySelectorAll("a[href]")].find((a) => {
    const href = a.href || "";
    return href.startsWith("http") && !href.includes("google.") && !href.includes("/maps/");
  });
  return siteLink?.href || "";
}

function parseCategory(lines, rating, address, phone) {
  const filtered = lines.filter((line) => {
    if (!line || line.length > 80) return false;
    if (line === rating || line === address || line === phone) return false;
    if (/^[\d,.]+$/.test(line)) return false;
    if (/営業|閉店|分|時間|ルート|保存|共有|電話|ウェブサイト/.test(line)) return false;
    return /カフェ|レストラン|アサイ|ヨーグルト|デザート|スイーツ|飲食|専門/.test(line);
  });
  return filtered[0] || "";
}

function extractVisibleResults() {
  const rows = [];

  for (const { card, link, href } of getResultCards()) {
    const rawText = normalizeText(card.innerText || card.textContent || "");
    const lines = rawText.split("\n").map(normalizeText).filter(Boolean);
    const aria = normalizeText(link.getAttribute("aria-label"));
    const firstMeaningful = lines.find((line) => !/^\d+$/.test(line) && !/^広告$/.test(line));
    const name = aria || firstMeaningful || "";
    if (!name) continue;

    const { rating, reviewCount } = parseRating(rawText);
    const address = parseAddress(lines);
    const phone = parsePhone(lines);
    const website = parseWebsite(card);
    const category = parseCategory(lines, rating, address, phone);

    rows.push({
      name,
      rating,
      reviewCount,
      category,
      address,
      phone,
      mapsUrl: href,
      website,
      sourceText: rawText
    });
  }

  return rows;
}

function dedupe(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = row.mapsUrl || `${row.name}|${row.address}`;
    const prev = map.get(key);
    if (!prev || row.sourceText.length > prev.sourceText.length) map.set(key, row);
  }
  return [...map.values()];
}

let stopRequested = false;

async function scrollAndExtract({ maxScrolls, delayMs }) {
  stopRequested = false;
  const feed = getFeed();
  let all = extractVisibleResults();
  let lastCount = all.length;
  let stalled = 0;

  for (let i = 0; i < maxScrolls; i += 1) {
    if (stopRequested) break;
    feed.scrollBy?.(0, 1200);
    if (!feed.scrollBy) window.scrollBy(0, 1200);
    await sleep(delayMs);

    all = dedupe([...all, ...extractVisibleResults()]);
    if (all.length === lastCount) stalled += 1;
    else stalled = 0;
    lastCount = all.length;

    const bodyText = normalizeText(document.body.innerText || "");
    if (bodyText.includes("リストの最後に到達しました")) break;
    if (stalled >= 8) break;
  }

  return all;
}

function isAtEnd() {
  const bodyText = normalizeText(document.body.innerText || "");
  return bodyText.includes("リストの最後に到達しました");
}

function scrollOnce() {
  const feed = getFeed();
  feed.scrollBy?.(0, 1200);
  if (!feed.scrollBy) window.scrollBy(0, 1200);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "MAPS_LEAD_PING") {
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "MAPS_LEAD_STOP") {
    stopRequested = true;
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "MAPS_LEAD_SNAPSHOT") {
    try {
      sendResponse({ ok: true, rows: dedupe(extractVisibleResults()), atEnd: isAtEnd() });
    } catch (error) {
      sendResponse({ ok: false, error: error.message });
    }
    return false;
  }

  if (message?.type === "MAPS_LEAD_SCROLL_ONCE") {
    try {
      stopRequested = false;
      scrollOnce();
      sendResponse({ ok: true });
    } catch (error) {
      sendResponse({ ok: false, error: error.message });
    }
    return false;
  }

  if (message?.type !== "MAPS_LEAD_EXTRACT") return false;

  scrollAndExtract({
    maxScrolls: Number(message.maxScrolls || 18),
    delayMs: Number(message.delayMs || 1200)
  })
    .then((rows) => sendResponse({ ok: true, rows }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});
