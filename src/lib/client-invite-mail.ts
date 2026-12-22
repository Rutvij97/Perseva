// Copyright (c) 2026 the Perseva authors.

/** One address and nothing a mail app could read as a second recipient or a header. */
const ONE_ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+$/;

/**
 * A draft in the owner's own mail app, addressed to the client, with the invitation link in it. Nothing is sent from
 * here: the owner reads the draft and sends it. Null when the address is not one plain address.
 * RFC 6068: everything after the address is percent-encoded, and a line break is %0D%0A.
 */
export function clientInviteMailto(email: string, words: { subject: string; body: string }): string | null {
  const address = email.trim();
  if (!ONE_ADDRESS.test(address)) return null;
  const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));
  return `mailto:${encodeURIComponent(address).replace(/%40/g, "@")}?subject=${encode(words.subject)}&body=${encode(words.body)}`;
}
