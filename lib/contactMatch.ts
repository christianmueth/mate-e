export type EmailContact = { email: string; name: string | null };

/** True when what was typed starts the contact's address or one of their names. */
export function matchesContact(contact: EmailContact, typed: string) {
  const q = typed.trim().toLowerCase();
  if (!q) return false;
  const name = (contact.name ?? "").toLowerCase();
  if (contact.email.startsWith(q) || name.startsWith(q)) return true;
  const words = [...name.split(/\s+/), ...contact.email.split("@")[0].split(/[._+-]/)];
  return words.some((word) => word && word.startsWith(q));
}

/** Up to `limit` contacts for what was typed: name or address starts first, then the rest in order. */
export function contactMatches(contacts: EmailContact[], typed: string, limit = 6) {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  const matched = contacts.filter((contact) => matchesContact(contact, q));
  const first = matched.filter((contact) => contact.email.startsWith(q) || (contact.name ?? "").toLowerCase().startsWith(q));
  const rest = matched.filter((contact) => !first.includes(contact));
  return [...first, ...rest].slice(0, limit);
}
