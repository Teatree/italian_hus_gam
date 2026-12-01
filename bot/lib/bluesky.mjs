// The few Bluesky calls Casa Bot needs, straight over HTTP (no SDK).
//
// Posting signs in with the account's handle and an App Password (Settings > Privacy and
// security > App passwords), never the real password. Reading counts uses Bluesky's public
// API, which needs no sign-in.

const PUBLIC = 'https://public.api.bsky.app/xrpc';

async function xrpc(base, method, { token, body, contentType = 'application/json', query } = {}) {
  const url = new URL(`${base}/xrpc/${method}`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.append(k, v);
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body !== undefined ? { 'Content-Type': contentType } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : body,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(`${method} failed (${res.status}): ${data?.message || data?.error || text.slice(0, 200)}`);
  return data;
}

export async function signIn(service, identifier, password) {
  const s = await xrpc(service, 'com.atproto.server.createSession', { body: { identifier, password } });
  // Accounts live on their own server ("PDS"); post there.
  const pds = s.didDoc?.service?.find((x) => x.id === '#atproto_pds')?.serviceEndpoint ?? service;
  return { did: s.did, handle: s.handle, token: s.accessJwt, pds };
}

export async function uploadImage(session, bytes, mime = 'image/jpeg') {
  const r = await xrpc(session.pds, 'com.atproto.repo.uploadBlob', { token: session.token, body: bytes, contentType: mime });
  return r.blob;
}

// Byte offsets of `part` inside `text`, as Bluesky's rich-text facets want them (UTF-8).
function byteRange(text, part, from = 0) {
  const at = text.indexOf(part, from);
  if (at < 0) return null;
  const enc = new TextEncoder();
  const start = enc.encode(text.slice(0, at)).length;
  return { byteStart: start, byteEnd: start + enc.encode(part).length };
}

// Post `text` with one image. `links` turn a piece of the text into a link to another
// address (the shown "guessmy.casa/?day=..." links to the same plus &ref=casabot); `tags`
// make "#Word" in the text a real hashtag.
export async function createPost(session, { text, image, links = [], tags = [], langs = ['en'] }) {
  const facets = [];
  for (const { shown, uri } of links) {
    const index = byteRange(text, shown);
    if (index) facets.push({ index, features: [{ $type: 'app.bsky.richtext.facet#link', uri }] });
  }
  for (const tag of tags) {
    const index = byteRange(text, `#${tag}`);
    if (index) facets.push({ index, features: [{ $type: 'app.bsky.richtext.facet#tag', tag }] });
  }
  const record = {
    $type: 'app.bsky.feed.post',
    text,
    createdAt: new Date().toISOString(),
    langs,
    ...(facets.length ? { facets } : {}),
    ...(image
      ? {
          embed: {
            $type: 'app.bsky.embed.images',
            images: [{ alt: image.alt, image: image.blob, aspectRatio: image.aspectRatio }],
          },
        }
      : {}),
  };
  return xrpc(session.pds, 'com.atproto.repo.createRecord', {
    token: session.token,
    body: { repo: session.did, collection: 'app.bsky.feed.post', record },
  });
}

// Public counts for up to 25 posts per call.
export async function postStats(uris) {
  const out = {};
  for (let i = 0; i < uris.length; i += 25) {
    const url = new URL(`${PUBLIC}/app.bsky.feed.getPosts`);
    uris.slice(i, i + 25).forEach((u) => url.searchParams.append('uris', u));
    const res = await fetch(url);
    if (!res.ok) throw new Error(`getPosts failed (${res.status})`);
    const r = await res.json();
    for (const p of r.posts ?? []) {
      out[p.uri] = {
        likes: p.likeCount ?? 0,
        reposts: p.repostCount ?? 0,
        replies: p.replyCount ?? 0,
        quotes: p.quoteCount ?? 0,
      };
    }
  }
  return out;
}

export async function profile(handle) {
  const url = new URL(`${PUBLIC}/app.bsky.actor.getProfile`);
  url.searchParams.set('actor', handle);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`getProfile failed (${res.status})`);
  const p = await res.json();
  return { followers: p.followersCount ?? 0, following: p.followsCount ?? 0, posts: p.postsCount ?? 0, avatar: p.avatar ?? null, name: p.displayName ?? '' };
}

// "at://did:plc:abc/app.bsky.feed.post/3kxyz" -> "https://bsky.app/profile/<handle>/post/3kxyz"
export function postWebUrl(handle, uri) {
  return `https://bsky.app/profile/${handle}/post/${uri.split('/').pop()}`;
}
