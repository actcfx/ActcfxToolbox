// Dev only (added by links-integration.mjs): Astro writes its own script and style URLs without the base
// (/src/…, /@id/…), so add /<slug> to them.
export const onRequest = async (_context, next) => {
    const res = await next();
    if (!res.headers.get("content-type")?.includes("text/html")) return res;
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    const html = (await res.text()).replace(/(["'])\/(@vite|@id|@fs|src|node_modules)\//g, `$1${base}/$2/`);
    return new Response(html, { status: res.status, headers: res.headers });
};
