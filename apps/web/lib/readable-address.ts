/**
 * The decoded form of a request path, or null when it can't be decoded, such as /news/%ff.
 * Next's router answers such an address with a bare "Internal Server Error", so the proxy
 * turns it away first.
 */
export function readableAddress(pathname: string): string | null {
  if (!pathname.includes("%")) return pathname;
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

/**
 * The page shown for an address that can't be read. It is sent from the proxy, before any
 * page can render, so it is plain HTML in the same style as the not-found page.
 */
export function badAddressResponse(home = "/"): Response {
  return new Response(badAddressPage(home), {
    status: 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function badAddressPage(home: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>That address isn't valid</title>
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:1.5rem;padding:0 1.5rem;background:#09090f;color:#f8fafc;font-family:"Instrument Sans Variable",ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
@media(min-width:640px){body{padding:0 12vw}}
p{margin:0;font-family:"JetBrains Mono Variable",ui-monospace,monospace;font-size:.875rem;color:#a78bfa}
h1{margin:.5rem 0 0;font-family:"Bricolage Grotesque Variable",ui-sans-serif,system-ui,sans-serif;font-size:2.25rem;font-weight:600;letter-spacing:-.025em;line-height:1.1}
.about{font-family:inherit;color:#94a3b8;font-size:1rem;margin-top:1rem;max-width:34rem}
a{display:inline-block;padding:.625rem 1rem;border:1px solid rgba(148,163,184,.32);border-radius:.5rem;color:#f8fafc;text-decoration:none;font-size:.875rem;font-weight:500}
a:hover{border-color:rgba(167,139,250,.6)}
</style>
</head>
<body>
<div>
<p>400 · Bad signal</p>
<h1>That address isn't valid.</h1>
<p class="about">It has characters in it that can't be read, so there is nothing to show. Check the link you followed, or start again from the homepage.</p>
</div>
<a href="${home}">Back to the homepage</a>
</body>
</html>
`;
}
