import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Package, Plus, Search } from "lucide-react";
import type { ApiProduct } from "../api/client";

const MAX_RESULTS = 50;

/**
 * Text field with a searchable list of devices (from the Devices section).
 * Typing filters by name, model, product line or market; picking a device fills the field.
 * Free text is still allowed — it then means "a new device with this name".
 */
export default function DeviceCombobox({
  devices,
  value,
  selectedId,
  onText,
  onPick,
  placeholder,
  autoFocus,
  /** Small tag shown next to some devices, e.g. "Has questions". */
  tagFor,
}: {
  devices: ApiProduct[];
  value: string;
  selectedId: string | null;
  onText: (text: string) => void;
  onPick: (device: ApiProduct) => void;
  placeholder?: string;
  autoFocus?: boolean;
  tagFor?: (device: ApiProduct) => string | null;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = value.trim().toLowerCase();
    const sorted = [...devices].sort((a, b) => a.name.localeCompare(b.name));
    // When a device is already picked, show the whole list so another can be chosen.
    if (!q || selectedId) return sorted.slice(0, MAX_RESULTS);
    const words = q.split(/\s+/);
    return sorted
      .filter((d) => {
        const hay = `${d.name} ${d.model} ${d.productLine} ${d.markets}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, MAX_RESULTS);
  }, [devices, value, selectedId]);

  const exact = devices.some((d) => d.name.trim().toLowerCase() === value.trim().toLowerCase());
  const showCreate = value.trim().length > 0 && !exact && !selectedId;

  const pick = (d: ApiProduct) => {
    onPick(d);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(0, results.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  // Highlight the typed text inside a result.
  const mark = (text: string) => {
    const q = value.trim();
    if (!q || selectedId) return text;
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <mark>{text.slice(i, i + q.length)}</mark>
        {text.slice(i + q.length)}
      </>
    );
  };

  return (
    <div className={"combo" + (open ? " open" : "")}>
      <div className="combo-field">
        {selectedId ? <Package size={15} className="combo-lead picked" /> : <Search size={15} className="combo-lead" />}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoFocus={autoFocus}
          value={value}
          maxLength={200}
          placeholder={placeholder}
          onChange={(e) => {
            onText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="combo-toggle"
          tabIndex={-1}
          aria-label={open ? "Hide devices" : "Show devices"}
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen((o) => !o);
            inputRef.current?.focus();
          }}
        >
          <ChevronDown size={16} />
        </button>
      </div>

      {open && (
        <div className="combo-menu slim-scroll" id={listId} role="listbox">
          {results.length > 0 && <div className="combo-group">Devices ({results.length}{results.length === MAX_RESULTS ? "+" : ""})</div>}
          {results.map((d, i) => {
            const tag = tagFor?.(d);
            return (
              <div
                key={d.id}
                role="option"
                aria-selected={d.id === selectedId}
                className={"combo-option" + (i === active ? " active" : "") + (d.id === selectedId ? " selected" : "")}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(d);
                }}
              >
                <span className="combo-check">{d.id === selectedId && <Check size={14} />}</span>
                <span className="combo-text">
                  <span className="combo-name">
                    {mark(d.name)}
                    {d.model ? <span className="combo-model"> · {mark(d.model)}</span> : null}
                  </span>
                  {(d.productLine || d.markets) && (
                    <span className="combo-sub">{[d.productLine, d.markets].filter(Boolean).join(" · ")}</span>
                  )}
                </span>
                {tag && <span className="combo-tag">{tag}</span>}
              </div>
            );
          })}
          {results.length === 0 && !showCreate && <div className="combo-empty">No devices yet — type a name to create one.</div>}
          {showCreate && (
            <div className="combo-create" onMouseDown={(e) => e.preventDefault()}>
              <Plus size={14} /> {results.length ? "Or keep" : "No match —"} “{value.trim()}” as a <b>new device</b>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
