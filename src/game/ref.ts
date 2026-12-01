// Where a visit came from, when the link says so: Casa Bot's posts link to
// ?day=<slug>&ref=casabot, so its clicks can be counted in the Sessions sheet. The value is
// read once, kept to 40 plain characters, and removed from the address bar so it never ends
// up in a link the player copies.
export function takeRef(): string {
  try {
    const url = new URL(window.location.href);
    const raw = url.searchParams.get('ref');
    if (raw === null) return '';
    url.searchParams.delete('ref');
    window.history.replaceState(null, '', url.toString());
    return raw.replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
  } catch {
    return '';
  }
}

// Read once per page load, when this module is first imported (a React state initializer may
// run twice in development, and the second run would find the address already cleaned).
export const visitRef = takeRef();
