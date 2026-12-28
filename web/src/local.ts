/**
 * Switch a view URL into the server's embed mode (`?embed=1`): the same
 * bytes with no media type or filename attached. Download managers such
 * as IDM classify downloads from exactly those cues (plus a `.pdf`-style
 * URL ending) and hijack even programmatic `fetch()` calls for a PDF —
 * in embed mode there is nothing for them to recognise, and the caller
 * re-types the bytes locally as a blob.
 */
export function embedUrl(url: string): string {
  const parsed = new URL(url, window.location.href);
  parsed.searchParams.set('embed', '1');
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Fetch a file in embed mode and return an object URL for the bytes,
 * typed as `mimeType` regardless of what the server sent. The caller
 * owns the URL and must `URL.revokeObjectURL` it when done. Throws an
 * Error carrying the API's detail message on failure.
 */
export async function fetchAsObjectUrl(
  url: string,
  mimeType: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(embedUrl(url), { signal });
  if (!response.ok) {
    let detail = `Could not load the file (${response.status}).`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      /* keep the generic message */
    }
    throw new Error(detail);
  }
  const bytes = await response.arrayBuffer();
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

/**
 * Open a server-hosted local file in a new tab, but only after checking the
 * server can actually serve it. A moved/deleted file then reports its real
 * message ("no longer exists…", "in use…") instead of a raw 404 page.
 */
export async function openLocalResource(
  url: string,
  onError: (message: string) => void,
): Promise<void> {
  try {
    const response = await fetch(url, { method: 'HEAD' });
    if (!response.ok) {
      onError(await errorDetail(url, response.status));
      return;
    }
  } catch {
    /* network hiccup: let the browser show its own page */
  }
  window.open(url, '_blank', 'noopener');
}

/**
 * Read the API's JSON detail for a failed probe. HEAD carries no body, so a
 * one-byte ranged GET fetches the error payload; a successful body (the file
 * itself) is cancelled without being downloaded.
 */
async function errorDetail(url: string, status: number): Promise<string> {
  const fallback = `The local file could not be opened (${status}).`;
  try {
    const response = await fetch(url, { headers: { Range: 'bytes=0-0' } });
    if (!response.ok) {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') return body.detail;
    }
    await response.body?.cancel();
  } catch {
    /* keep the generic message */
  }
  return fallback;
}
