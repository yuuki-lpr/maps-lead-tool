let latestRows = [];
let currentTabId = null;

const statusEl = document.getElementById("status");
const countEl = document.getElementById("count");
const rowsEl = document.getElementById("rows");
const startBtn = document.getElementById("start");
const stopBtn = document.getElementById("stop");
const copyBtn = document.getElementById("copy");
const downloadBtn = document.getElementById("download");
const settingsBtn = document.getElementById("settings");
let abortController = null;

function setStatus(text) {
  statusEl.textContent = text;
}

function escapeCsv(value) {
  const text = cleanCell(value);
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function cleanCell(value) {
  return String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function toCsv(rows) {
  const headers = [
    "Name",
    "Fulladdress",
    "Categories",
    "Phone",
    "Review Count",
    "Average Rating",
    "Google Maps URL",
    "Website",
    "Source Text"
  ];
  const lines = rows.map((row) => [
    row.name,
    row.address,
    row.category,
    row.phone,
    row.reviewCount,
    row.rating,
    row.mapsUrl,
    row.website,
    row.sourceText
  ].map(escapeCsv).join(","));
  return [headers.join(","), ...lines].join("\n");
}

function toSheetTsv(rows) {
  const headers = [
    "Name",
    "Fulladdress",
    "Categories",
    "Phone",
    "Review Count",
    "Average Rating",
    "Google Maps URL",
    "Website"
  ];
  const lines = rows.map((row) => [
    row.name,
    row.address,
    row.category,
    row.phone,
    row.reviewCount,
    row.rating,
    row.mapsUrl,
    row.website
  ].map(cleanCell).join("\t"));
  return [headers.join("\t"), ...lines].join("\n");
}

function crc32(bytes) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c >>> 0;
    }
  }

  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980);
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosDate, dosTime };
}

function writeUint16(target, value) {
  target.push(value & 0xff, (value >>> 8) & 0xff);
}

function writeUint32(target, value) {
  target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

function zipStore(files) {
  const encoder = new TextEncoder();
  const output = [];
  const central = [];
  const now = dosDateTime(new Date());
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(dataBytes);

    const local = [];
    writeUint32(local, 0x04034b50);
    writeUint16(local, 20);
    writeUint16(local, 0);
    writeUint16(local, 0);
    writeUint16(local, now.dosTime);
    writeUint16(local, now.dosDate);
    writeUint32(local, crc);
    writeUint32(local, dataBytes.length);
    writeUint32(local, dataBytes.length);
    writeUint16(local, nameBytes.length);
    writeUint16(local, 0);
    output.push(...local, ...nameBytes, ...dataBytes);

    const entry = [];
    writeUint32(entry, 0x02014b50);
    writeUint16(entry, 20);
    writeUint16(entry, 20);
    writeUint16(entry, 0);
    writeUint16(entry, 0);
    writeUint16(entry, now.dosTime);
    writeUint16(entry, now.dosDate);
    writeUint32(entry, crc);
    writeUint32(entry, dataBytes.length);
    writeUint32(entry, dataBytes.length);
    writeUint16(entry, nameBytes.length);
    writeUint16(entry, 0);
    writeUint16(entry, 0);
    writeUint16(entry, 0);
    writeUint16(entry, 0);
    writeUint32(entry, 0);
    writeUint32(entry, offset);
    central.push(...entry, ...nameBytes);

    offset = output.length;
  }

  const centralOffset = output.length;
  output.push(...central);
  const end = [];
  writeUint32(end, 0x06054b50);
  writeUint16(end, 0);
  writeUint16(end, 0);
  writeUint16(end, files.length);
  writeUint16(end, files.length);
  writeUint32(end, central.length);
  writeUint32(end, centralOffset);
  writeUint16(end, 0);
  output.push(...end);

  return new Uint8Array(output);
}

function xmlEscape(value) {
  return cleanCell(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function columnName(index) {
  let name = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function buildXlsx(rows) {
  const headers = [
    "Name",
    "Fulladdress",
    "Categories",
    "Phone",
    "Review Count",
    "Average Rating",
    "Google Maps URL",
    "Website"
  ];
  const data = [headers, ...rows.map((row) => [
    row.name,
    row.address,
    row.category,
    row.phone,
    row.reviewCount,
    row.rating,
    row.mapsUrl,
    row.website
  ])];

  const sheetRows = data.map((row, rowIndex) => {
    const cells = row.map((value, colIndex) => {
      const ref = `${columnName(colIndex)}${rowIndex + 1}`;
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");

  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${sheetRows}</sheetData></worksheet>`;

  return zipStore([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Maps Leads" sheetId="1" r:id="rId1"/></sheets></workbook>`
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
    },
    { name: "xl/worksheets/sheet1.xml", data: worksheet }
  ]);
}

function render(rows) {
  latestRows = rows;
  countEl.textContent = rows.length;
  rowsEl.textContent = "";

  for (const row of rows.slice(0, 100)) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${row.name || ""}</td>
      <td>${row.rating || ""}</td>
      <td>${row.reviewCount || ""}</td>
    `;
    rowsEl.appendChild(tr);
  }

  copyBtn.disabled = rows.length === 0;
  downloadBtn.disabled = rows.length === 0;
}

function mergeRows(existing, incoming) {
  const map = new Map();
  for (const row of [...existing, ...incoming]) {
    const key = row.mapsUrl || `${row.name}|${row.address}`;
    const prev = map.get(key);
    if (!prev || cleanCell(row.website).length > cleanCell(prev.website).length || cleanCell(row.sourceText).length > cleanCell(prev.sourceText).length) {
      map.set(key, row);
    }
  }
  return [...map.values()];
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getActiveMapsTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.includes("google.") || !tab.url.includes("/maps")) {
    throw new Error("Google Mapsの検索結果タブを開いてから使ってください");
  }
  return tab;
}

async function ensureContentScript(tabId) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: "MAPS_LEAD_PING" });
    if (ping?.ok) return;
  } catch (_error) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function legacyExtract(tabId, maxScrolls, delayMs) {
  const response = await chrome.tabs.sendMessage(tabId, {
    type: "MAPS_LEAD_EXTRACT",
    maxScrolls,
    delayMs
  });
  if (!response?.ok) throw new Error(response?.error || "抽出に失敗しました");
  return response.rows || [];
}

function compactTypes(types) {
  return Array.isArray(types) ? types.join(", ") : "";
}

async function searchPlaceByApi(row, apiKey, signal) {
  const textQuery = [row.name, row.address].filter(Boolean).join(" ");
  if (!textQuery) return row;

  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.types",
        "places.nationalPhoneNumber",
        "places.rating",
        "places.userRatingCount",
        "places.googleMapsUri",
        "places.websiteUri"
      ].join(",")
    },
    body: JSON.stringify({
      textQuery,
      languageCode: "ja",
      regionCode: "JP",
      maxResultCount: 1
    })
  });

  if (!response.ok) return row;
  const data = await response.json();
  const place = data.places?.[0];
  if (!place) return row;

  return {
    ...row,
    name: place.displayName?.text || row.name,
    address: place.formattedAddress || row.address,
    category: compactTypes(place.types) || row.category,
    phone: place.nationalPhoneNumber || row.phone,
    reviewCount: place.userRatingCount ?? row.reviewCount,
    rating: place.rating ?? row.rating,
    mapsUrl: place.googleMapsUri || row.mapsUrl,
    website: place.websiteUri || row.website,
    placeId: place.id || row.placeId || ""
  };
}

async function enrichWithPlacesApi(rows) {
  const { placesApiKey } = await chrome.storage.local.get("placesApiKey");
  if (!placesApiKey) {
    chrome.runtime.openOptionsPage();
    throw new Error("APIキーを設定してください");
  }

  const enriched = rows.slice();
  let index = 0;

  for (const row of rows) {
    if (abortController?.signal.aborted) break;
    index += 1;
    setStatus(`API補完中 ${index}/${rows.length}`);

    try {
      enriched[index - 1] = await searchPlaceByApi(row, placesApiKey, abortController?.signal);
      render(enriched);
      await new Promise((resolve) => setTimeout(resolve, 120));
    } catch (error) {
      if (abortController?.signal.aborted) break;
      enriched[index - 1] = row;
      render(enriched);
    }
  }

  return enriched;
}

startBtn.addEventListener("click", async () => {
  abortController = new AbortController();
  currentTabId = null;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  setStatus("抽出中...");
  render([]);

  try {
    const tab = await getActiveMapsTab();
    currentTabId = tab.id;
    await ensureContentScript(tab.id);
    const extractMode = document.getElementById("extractMode").value;
    const maxScrolls = extractMode === "quick" ? 8 : 140;
    const delayMs = Number(document.getElementById("delayMs").value || 1200);
    const fetchWebsites = document.getElementById("fetchWebsites").checked;

    let rows = [];
    let lastCount = 0;
    let stalled = 0;

    for (let i = 0; i <= maxScrolls; i += 1) {
      if (abortController.signal.aborted) break;

      const snapshot = await chrome.tabs.sendMessage(tab.id, { type: "MAPS_LEAD_SNAPSHOT" });
      if (!snapshot?.ok) {
        setStatus("古いタブを検出。互換モードで抽出中...");
        rows = mergeRows(rows, await legacyExtract(tab.id, maxScrolls, delayMs));
        render(rows);
        break;
      }
      rows = mergeRows(rows, snapshot.rows || []);
      render(rows);
      setStatus(`抽出中: ${rows.length}件`);

      if (rows.length === lastCount) stalled += 1;
      else stalled = 0;
      lastCount = rows.length;

      if (snapshot.atEnd || stalled >= 8 || i === maxScrolls) break;

      await chrome.tabs.sendMessage(tab.id, { type: "MAPS_LEAD_SCROLL_ONCE" }).catch(() => {});
      await wait(delayMs);
    }

    if (fetchWebsites && rows.length) rows = await enrichWithPlacesApi(rows);
    render(rows);
    setStatus(abortController.signal.aborted ? `停止: ${rows.length}件` : `完了: ${rows.length}件`);
  } catch (error) {
    if (abortController?.signal.aborted) setStatus(`停止: ${latestRows.length}件`);
    else setStatus(error.message);
  } finally {
    startBtn.disabled = false;
    stopBtn.disabled = true;
    abortController = null;
    currentTabId = null;
  }
});

stopBtn.addEventListener("click", () => {
  abortController?.abort();
  setStatus(`停止中... ${latestRows.length}件`);
  const tabId = currentTabId;
  if (tabId) {
    chrome.tabs.sendMessage(tabId, { type: "MAPS_LEAD_STOP" })
      .catch(() => {});
  } else {
    getActiveMapsTab()
      .then((tab) => chrome.tabs.sendMessage(tab.id, { type: "MAPS_LEAD_STOP" }))
    .catch(() => {});
  }
});

copyBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(toSheetTsv(latestRows));
  setStatus("シート貼付用にコピーしました");
});

downloadBtn.addEventListener("click", () => {
  const blob = new Blob([buildXlsx(latestRows)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url,
    filename: `maps-leads-${new Date().toISOString().slice(0, 10)}.xlsx`,
    saveAs: true
  });
  setStatus("Excel保存を開始しました");
});

settingsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
