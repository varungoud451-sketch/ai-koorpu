// Descriptive User-Agent for API requests (Wikimedia's policy requires contact info).
export function userAgent() {
  const contact = process.env.ASSET_CONTACT || 'set ASSET_CONTACT in .env';
  return `AI-Koorpu/1.0 (self-hosted video editor; contact: ${contact}) node`;
}
