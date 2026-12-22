// The island and its session always come from the server. Never cache private pages or replay actions.
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.mode !== 'navigate' || request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || url.pathname !== '/') return;
    event.respondWith(
        fetch(request).catch(
            () =>
                new Response(
                    `<!doctype html>
        <html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Mossbrook Valley</title>
        <style>
        body {margin:0;display:grid;min-height:100dvh;place-items:center;background:#304d41;
              color:#fff6e0;text-align:center;font:1rem/1.4 system-ui,sans-serif;color-scheme:only light}
        main {max-width:22rem;padding:1.25rem} h1 {font-size:1.55rem}
        a {display:inline-block;background:#ffcf69;color:#4c2d1e;text-decoration:none;font-weight:700;
           padding:.8rem 2rem;border-radius:2rem}
        </style>
        <main><h1>Mossbrook Valley</h1><p>We can’t reach the island. Your garden keeps growing while you’re away.</p>
        <a href="">Try again</a></main></html>`,
                    {
                        status: 503,
                        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
                    },
                ),
        ),
    );
});
