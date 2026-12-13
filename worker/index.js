// Serves https://tasos.ca/byzantine-chant/ from the byzantine-chant Cloudflare Pages project.
// tasos.ca itself is a separate Pages project, so this Worker claims the /byzantine-chant path on
// the tasos.ca zone and passes those requests through to byzantine-chant.pages.dev unchanged
// (the app is built into a byzantine-chant/ folder there, so the paths line up).
const ORIGIN = 'https://byzantine-chant.pages.dev';
const PREFIX = '/byzantine-chant';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === PREFIX) {
      url.pathname = `${PREFIX}/`;
      return Response.redirect(url.toString(), 301);
    }

    const upstream = new URL(url.pathname + url.search, ORIGIN);
    return fetch(new Request(upstream, request), { redirect: 'manual' });
  },
};
