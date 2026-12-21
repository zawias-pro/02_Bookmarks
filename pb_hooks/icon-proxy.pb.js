/// <reference path="../pb_data/types.d.ts" />

// The browser cannot read cross-origin pages, manifests or icon bytes, so they are fetched here
// and streamed back. The route requires a session: otherwise it would be an open proxy into the
// server's network.
// shortcut: $http.send follows redirects, so a public URL that redirects to a private address is
// not caught; close it if the instance ever allows public signup.
routerAdd('GET', '/api/bookmarks/icon-proxy', (e) => {
  const { fetchBody, iconHost } = require(`${__hooks}/icon-fetch.cjs`);
  const { isPrivateHost } = require(`${__hooks}/icon-host.cjs`);

  const target = e.request.url.query().get('url') || '';
  const host = iconHost(target);
  if (!host) throw new BadRequestError('The icon URL must be an absolute http(s) URL.');
  if (isPrivateHost(host)) throw new BadRequestError('The icon URL must point at a public host.');

  const body = fetchBody(target, 4);
  if (!body) throw new BadRequestError('Could not read the icon URL.');

  const type = body.contentType.toLowerCase();
  const allowed = type.indexOf('image/') === 0
    || type.indexOf('text/html') === 0
    || type.indexOf('text/xml') === 0
    || type.indexOf('application/xml') === 0
    || type.indexOf('application/json') === 0
    || type.indexOf('application/manifest+json') === 0;
  if (!allowed) throw new BadRequestError('The URL did not return an image, page or manifest.');
  return e.blob(200, body.contentType, body.body);
}, $apis.requireAuth());
