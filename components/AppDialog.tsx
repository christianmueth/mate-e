"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

/**
 * Mate-E's own confirm and input dialogs, used instead of the browser's confirm(), prompt()
 * and alert(). Call them from anywhere in client code, like toast():
 *
 *   if (!(await confirmDialog({ title: "Delete this?", confirmLabel: "Delete", tone: "danger" }))) return;
 *   const value = await promptDialog({ title: "Add link", label: "Link address" }); // null if canceled
 *
 * <AppDialogHost /> is mounted once in the root layout and shows one dialog at a time.
 */

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for deleting or losing something: a red button, and Cancel gets the focus. */
  tone?: "default" | "danger";
};

type PromptOptions = {
  title: string;
  message?: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  inputType?: "text" | "url" | "number";
  min?: number;
  max?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Return an error to show under the field, or null when the value is fine. */
  validate?: (value: string) => string | null;
};

type Request =
  | { id: number; kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { id: number; kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void };

let queue: Request[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const current = () => queue[0] ?? null;

function finish(id: number, value: boolean | string | null) {
  const request = queue.find((item) => item.id === id);
  if (!request) return;
  queue = queue.filter((item) => item.id !== id);
  if (request.kind === "confirm") request.resolve(value === true);
  else request.resolve(typeof value === "string" ? value : null);
  emit();
}

/** Ask the user to confirm. Resolves true for the confirm button, false otherwise. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind: "confirm", options, resolve }];
    emit();
  });
}

/** Ask the user for a value. Resolves the text entered, or null if they canceled. */
export function promptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind: "prompt", options, resolve }];
    emit();
  });
}

export default function AppDialogHost() {
  const request = useSyncExternalStore(subscribe, current, () => null);
  if (!request) return null;
  return <DialogView key={request.id} request={request} />;
}

function DialogView({ request }: { request: Request }) {
  const titleId = useId();
  const messageId = useId();
  const errorId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState(request.kind === "prompt" ? request.options.defaultValue ?? "" : "");
  const [error, setError] = useState<string | null>(null);
  const options = request.options;
  const danger = request.kind === "confirm" && request.options.tone === "danger";

  // Focus the field (or the safer button), lock page scroll, and give focus back when closed.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (request.kind === "prompt") {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (danger) {
      cancelRef.current?.focus();
    } else {
      confirmRef.current?.focus();
    }
    return () => {
      document.body.style.overflow = overflow;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [request.kind, danger]);

  function cancel() {
    finish(request.id, request.kind === "confirm" ? false : null);
  }

  function submit() {
    if (request.kind === "confirm") return finish(request.id, true);
    const problem = request.options.validate?.(value) ?? null;
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    finish(request.id, value);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    // Keep Tab inside the dialog.
    if (event.key === "Tab" && panelRef.current) {
      const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>("button, input")).filter((element) => !element.hasAttribute("disabled"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-4" onMouseDown={(event) => event.target === event.currentTarget && cancel()}>
      <div
        ref={panelRef}
        role={request.kind === "confirm" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={options.message ? messageId : undefined}
        onKeyDown={onKeyDown}
        className="w-full max-w-md rounded-t-[1.5rem] bg-white p-5 shadow-2xl sm:rounded-[1.5rem]"
      >
        <form
          // The dialog checks values itself; the browser's own validation bubbles are popups too.
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h2 id={titleId} className="text-base font-semibold text-slate-950">{options.title}</h2>
          {options.message ? <p id={messageId} className="mt-2 text-sm leading-6 text-slate-600">{options.message}</p> : null}
          {request.kind === "prompt" ? (
            <label className="mt-3 block text-xs font-medium text-slate-700">
              {request.options.label}
              <input
                ref={inputRef}
                type={request.options.inputType ?? "text"}
                inputMode={request.options.inputType === "url" ? "url" : request.options.inputType === "number" ? "numeric" : undefined}
                value={value}
                min={request.options.min}
                max={request.options.max}
                placeholder={request.options.placeholder}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError(null);
                }}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
              {error ? <span id={errorId} role="alert" className="mt-1 block text-xs font-normal text-rose-700">{error}</span> : null}
            </label>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <button ref={cancelRef} type="button" onClick={cancel} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
              {options.cancelLabel ?? "Cancel"}
            </button>
            <button
              ref={confirmRef}
              type="submit"
              className={`rounded-full px-4 py-2 text-sm font-medium text-white ${danger ? "bg-rose-700 hover:bg-rose-800" : "bg-slate-950 hover:bg-slate-800"}`}
            >
              {options.confirmLabel ?? "OK"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
