/**
 * fetch() for Gemini calls that retries when Google is briefly overloaded
 * (HTTP 429 / 500 / 502 / 503 / 504): up to 3 tries, waiting 1 s then 2 s.
 * Any other answer (success or a real error) is returned as is.
 */
export async function fetchGeminiWithRetry(url: string, init: RequestInit, tries = 3): Promise<Response> {
  let res: Response | null = null;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    res = await fetch(url, init);
    if (![429, 500, 502, 503, 504].includes(res.status) || attempt === tries) return res;
    console.log(`[gemini] HTTP ${res.status}, retrying (${attempt}/${tries - 1})`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
  return res as Response;
}
