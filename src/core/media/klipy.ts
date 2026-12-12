export interface KlipyGifItem {
  id: string;
  title: string;
  previewUrl: string;
  sendUrl: string;
}

interface FetchKlipyParams {
  apiKey: string;
  userId: string;
  query?: string;
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNestedUrl(container: unknown, keys: string[]): string | null {
  let current: unknown = container;
  for (const key of keys) {
    if (!isRecord(current)) {
      return null;
    }
    current = current[key];
  }
  return typeof current === "string" && current.startsWith("http") ? current : null;
}

function extractItemsArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (!isRecord(payload)) {
    return [];
  }
  if (Array.isArray(payload.data)) {
    return payload.data;
  }
  if (isRecord(payload.data)) {
    if (Array.isArray(payload.data.data)) {
      return payload.data.data;
    }
    if (Array.isArray(payload.data.results)) {
      return payload.data.results;
    }
  }
  if (Array.isArray(payload.results)) {
    return payload.results;
  }
  return [];
}

function parseKlipyItem(raw: unknown): KlipyGifItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.type === "string" && raw.type.toLowerCase() === "ad") {
    return null;
  }

  const fileContainer = isRecord(raw.file)
    ? raw.file
    : isRecord(raw.files)
      ? raw.files
      : null;
  if (!fileContainer) {
    return null;
  }

  const previewUrl =
    readNestedUrl(fileContainer, ["md", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["sm", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["xs", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["md", "webp", "url"]) ??
    readNestedUrl(fileContainer, ["sm", "webp", "url"]) ??
    readNestedUrl(fileContainer, ["hd", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["gif", "url"]) ??
    readNestedUrl(fileContainer, ["webp", "url"]);

  const sendUrl =
    readNestedUrl(fileContainer, ["hd", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["md", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["sm", "gif", "url"]) ??
    readNestedUrl(fileContainer, ["gif", "url"]) ??
    readNestedUrl(fileContainer, ["hd", "webp", "url"]) ??
    readNestedUrl(fileContainer, ["webp", "url"]) ??
    previewUrl;

  if (!previewUrl || !sendUrl) {
    return null;
  }

  const idValue = raw.id;
  const id =
    typeof idValue === "string" || typeof idValue === "number"
      ? String(idValue)
      : sendUrl;

  const title =
    typeof raw.title === "string" && raw.title.trim().length > 0
      ? raw.title.trim()
      : typeof raw.slug === "string" && raw.slug.trim().length > 0
        ? raw.slug.trim()
        : "GIF KLIPY";

  return { id, title, previewUrl, sendUrl };
}

async function fetchKlipyEndpoint(url: string, signal?: AbortSignal): Promise<KlipyGifItem[]> {
  const response = await fetch(url, { method: "GET", signal });
  if (!response.ok) {
    throw new Error(`Erreur API KLIPY (${response.status}).`);
  }

  const json: unknown = await response.json();
  if (isRecord(json) && json.result === false) {
    throw new Error("L'API KLIPY a refusé la requête (vérifiez la clé API KLIPY).");
  }
  const rawItems = extractItemsArray(json);
  const items: KlipyGifItem[] = [];
  const seenIds = new Set<string>();

  for (const rawItem of rawItems) {
    const parsed = parseKlipyItem(rawItem);
    if (parsed && !seenIds.has(parsed.id)) {
      seenIds.add(parsed.id);
      items.push(parsed);
    }
  }
  return items;
}

export async function fetchKlipyGifs({
  apiKey,
  userId,
  query,
  signal,
}: FetchKlipyParams): Promise<KlipyGifItem[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error("Clé API KLIPY manquante dans la configuration du serveur.");
  }

  const encodedKey = encodeURIComponent(cleanKey);
  const encodedUser = encodeURIComponent(userId);
  const trimmedQuery = query?.trim() ?? "";

  const url =
    trimmedQuery.length > 0
      ? `https://api.klipy.com/api/v1/${encodedKey}/gifs/search?page=1&per_page=24&q=${encodeURIComponent(trimmedQuery)}&customer_id=${encodedUser}&locale=fr`
      : `https://api.klipy.com/api/v1/${encodedKey}/gifs/trending?page=1&per_page=24&customer_id=${encodedUser}&locale=fr`;

  return fetchKlipyEndpoint(url, signal);
}
