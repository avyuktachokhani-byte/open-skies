import { connection } from 'next/server';
import { clientIp } from '@/server/clientIp';
import { getGeocodeService } from '@/server/geocode/runtime';
import { handleGeocode } from '@/server/geocode/service';

/**
 * Place search: GET /api/geocode?q=<place, address or coordinates>[&limit=1..10]
 *   200 { query, results: [{ id, kind, name, detail, latDeg, lonDeg, source }], message, note,
 *         nominatim, attribution }
 *   400 { error: { code: 'bad-query', message } }    429 { error: { code: 'rate-limited', message } }
 * Our own gazetteer first; OpenStreetMap Nominatim only for addresses or when nothing matches
 * (src/server/geocode/service.ts). Node.js runtime (the default; Cache Components forbids the
 * `runtime` export).
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const url = new URL(request.url);
  if (url.search.length > 1_024) {
    return Response.json(
      { error: { code: 'bad-query', message: 'Search text is too long.' } },
      { status: 414, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const ip = clientIp({ header: (name) => request.headers.get(name), trustProxy: Boolean(process.env.VERCEL) });
  const reply = await handleGeocode(url.searchParams, ip, getGeocodeService());
  return Response.json(reply.body, { status: reply.status, headers: reply.headers });
}
