// Basic-auth gate for the whole site, active when DASHBOARD_PASSWORD is set.
export const config = { matcher: '/((?!_vercel).*)' };

export default function middleware(request) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) return;
  const header = request.headers.get('authorization') || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    try {
      const decoded = atob(encoded);
      const given = decoded.slice(decoded.indexOf(':') + 1);
      if (given === password) return;
    } catch { /* fall through */ }
  }
  return new Response('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Crimson dashboard", charset="UTF-8"' }
  });
}
