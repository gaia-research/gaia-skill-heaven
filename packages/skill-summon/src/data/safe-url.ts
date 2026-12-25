/** Addresses as they may be shown: a login or a query string in one can be a secret (#385). */

export function redactUrlCredentials(value: string): string {
  return value.replace(/\b(https?:\/\/)([^/?#\s]+)@/giu, "$1[REDACTED]@");
}

/** One http(s) address without its login, its query string and its fragment. Anything else stays as it is. */
export function displayUrl(value: string): string {
  const scheme = /^\s*(https?:\/\/)/iu.exec(value)?.[1];
  if (scheme === undefined) return value;
  const bare = (text: string) => text.replace(/[?#].*$/su, "");
  if (!value.includes("@")) return bare(value);
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return bare(value);
    return `${scheme}[REDACTED]@${url.host}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    // Not an address, for instance because the password has a character that ends it early.
    return `${scheme}[REDACTED]@${bare(value.slice(value.lastIndexOf("@") + 1))}`;
  }
}

/** Another program's text about one address, which can quote the address as given or as it was parsed. */
export function displayUrlText(text: string, address: string): string {
  const quoted = [address, address.trim()];
  try {
    quoted.push(new URL(address).href);
  } catch {
    // It has no parsed form to quote.
  }
  const shown = displayUrl(address);
  const named = quoted.reduce((rest, form) => (form === "" ? rest : rest.replaceAll(form, () => shown)), text);
  return redactUrlCredentials(named).replace(/(\bhttps?:\/\/[^\s?#'"<>]*)[?#][^\s'"<>]*/giu, "$1");
}
