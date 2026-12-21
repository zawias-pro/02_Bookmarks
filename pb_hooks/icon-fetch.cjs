// Shared by the icon routes. PocketBase runs every handler in its own scope, so helpers live in modules.

// Returns the request host, or '' when the target is not an absolute http(s) URL.
const iconHost = (target) => {
  const match = /^(https?):\/\/([^/?#]+)/i.exec(target);
  if (!match) return '';
  return match[2].replace(/^.*@/, '').replace(/:\d+$/, '').toLowerCase();
};

// The largest body a route copies back. A page is read for its <head> only, and an icon this large
// is not an icon; bounding the copy keeps one bookmark from filling the server's memory.
const maxBodyBytes = 2 * 1024 * 1024;

// Fetches a public URL and returns its content type and bytes, or undefined when it cannot be read.
// Browser-like headers keep sites that reject a bare proxy user agent from refusing their icon.
const fetchBody = (target, timeout) => {
  const origin = /^(https?:\/\/[^/?#]+)/i.exec(target)?.[1];
  let response;
  try {
    response = $http.send({
      url: target,
      timeout,
      headers: {
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'accept': 'text/html,application/xhtml+xml,application/manifest+json,image/*,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        ...(origin ? { referer: `${origin}/` } : {}),
      },
    });
  } catch {
    return undefined;
  }
  if (response.statusCode < 200 || response.statusCode > 299) return undefined;
  return {
    contentType: (response.headers['Content-Type'] || ['application/octet-stream'])[0],
    body: response.body.slice(0, maxBodyBytes),
  };
};

module.exports = { fetchBody, iconHost };
