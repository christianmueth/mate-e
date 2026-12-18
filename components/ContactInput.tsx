"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { contactMatches, type EmailContact } from "@/lib/contactMatch";

const KEEP_MS = 5 * 60_000;
const SEARCH_AFTER_MS = 350;

/** The user's contacts, loaded once and shared by every "To" box on the page for a few minutes. */
let cache: { at: number; promise: Promise<EmailContact[]> } | null = null;

function loadContacts() {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.promise;
  const promise = fetch("/api/emails/contacts")
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { ok?: boolean; contacts?: EmailContact[] } | null) => (data?.ok ? data.contacts ?? [] : []))
    .catch(() => []);
  cache = { at: Date.now(), promise };
  // A failed load is tried again next time.
  void promise.then((contacts) => {
    if (!contacts.length && cache?.promise === promise) cache = null;
  });
  return promise;
}

/**
 * An email address box that suggests people as you type: from Gmail (who you email and who
 * emails you) and from Mate-E (people you've followed up with or emailed). Arrow keys and Enter
 * pick one; a picked contact's name goes to `onPick`.
 */
export default function ContactInput({
  value,
  onChange,
  onPick,
  className,
  placeholder,
  ariaLabel,
  autoFocus,
  kind = "email",
}: {
  value: string;
  onChange: (value: string) => void;
  onPick?: (contact: EmailContact) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  /** "name": a box for who it is; picking a contact puts their name in it (else the address). */
  kind?: "email" | "name";
}) {
  const [contacts, setContacts] = useState<EmailContact[]>([]);
  const [found, setFound] = useState<EmailContact[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const searched = useRef(new Set<string>());

  function load() {
    void loadContacts().then(setContacts);
  }

  useEffect(() => {
    if (autoFocus) void loadContacts().then(setContacts);
  }, [autoFocus]);

  const typed = value.trim();
  const matches = useMemo(() => {
    const seen = new Set<string>();
    return contactMatches([...contacts, ...found].filter((contact) => !seen.has(contact.email) && seen.add(contact.email)), typed);
  }, [contacts, found, typed]);

  // Few matches in recent mail: ask Gmail about the name or address (older mail too).
  useEffect(() => {
    const q = typed.toLowerCase();
    if (q.length < 3 || matches.length >= 3 || !/^[a-z0-9._%+-]+(@[a-z0-9.-]*)?$/.test(q) || searched.current.has(q)) return;
    const timer = window.setTimeout(() => {
      searched.current.add(q);
      void fetch(`/api/emails/contacts?q=${encodeURIComponent(q)}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { ok?: boolean; contacts?: EmailContact[] } | null) => {
          if (data?.ok && data.contacts?.length) setFound((current) => [...current, ...data.contacts!]);
        })
        .catch(() => undefined);
    }, SEARCH_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [typed, matches.length]);

  const exact = matches.length === 1 && (matches[0].email === typed.toLowerCase() || (kind === "name" && (matches[0].name ?? "").toLowerCase() === typed.toLowerCase()));
  const showing = open && matches.length > 0 && !exact;
  const highlighted = Math.min(active, matches.length - 1);

  function pick(contact: EmailContact) {
    onChange(kind === "name" ? contact.name || contact.email : contact.email);
    onPick?.(contact);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!showing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((highlighted + step + matches.length) % matches.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      if (event.key === "Tab" && event.shiftKey) return;
      event.preventDefault();
      pick(matches[highlighted]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => {
          load();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        type={kind === "name" ? "text" : "email"}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing ? `${listId}-${highlighted}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        placeholder={placeholder}
        maxLength={200}
        autoFocus={autoFocus}
        className={className}
      />
      {showing ? (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 z-20 mt-1 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {matches.map((contact, index) => (
            <li
              key={contact.email}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === highlighted}
              // Keep focus in the box so the click lands before blur closes the list.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(contact)}
              onMouseEnter={() => setActive(index)}
              className={`cursor-pointer px-3 py-1.5 text-sm ${index === highlighted ? "bg-slate-100" : ""}`}
            >
              {contact.name ? (
                <>
                  <span className="text-slate-900">{contact.name}</span> <span className="text-xs text-slate-500">{contact.email}</span>
                </>
              ) : (
                <span className="text-slate-900">{contact.email}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
