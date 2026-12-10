import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";

/**
 * Drop-in replacement for a native <select>: same `value` / `onChange(e)` / `<option>` /
 * `<optgroup>` API, but renders a styled trigger and a floating listbox that matches
 * the app (rounded menu, check mark on the selected item, highlighted active row).
 * `onChange` receives an event-like object exposing `target.value`, like the native one.
 */

type Item =
  | { kind: "option"; value: string; label: string; disabled: boolean }
  | { kind: "group"; label: string };

type OptionProps = { value?: string | number; disabled?: boolean; children?: ReactNode };
type GroupProps = { label?: string; children?: ReactNode };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

function collect(children: ReactNode, out: Item[] = []): Item[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<OptionProps & GroupProps>;
    if (el.type === Fragment) {
      collect(el.props.children, out);
    } else if (el.type === "optgroup") {
      out.push({ kind: "group", label: el.props.label ?? "" });
      collect(el.props.children, out);
    } else if (el.type === "option") {
      const label = textOf(el.props.children);
      out.push({
        kind: "option",
        value: el.props.value !== undefined ? String(el.props.value) : label,
        label,
        disabled: !!el.props.disabled,
      });
    }
  });
  return out;
}

export interface SelectProps {
  value?: string | number;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  disabled?: boolean;
  className?: string;
  /** Extra class for the floating menu (e.g. "slim-scroll"). */
  menuClassName?: string;
  style?: CSSProperties;
  id?: string;
  title?: string;
  "aria-label"?: string;
  /** Text shown before the selected value on the trigger only (not in the menu), e.g. "Change type: ". */
  prefix?: string;
  /** Small leading icon on the trigger (e.g. a globe for market), so header bars read faster. */
  icon?: LucideIcon;
  children?: ReactNode;
}

export default function Select({
  value,
  onChange,
  disabled,
  className,
  menuClassName,
  style,
  id,
  title,
  "aria-label": ariaLabel,
  prefix,
  icon: Icon,
  children,
}: SelectProps) {
  const items = useMemo(() => collect(children), [children]);
  const options = items.filter((i): i is Extract<Item, { kind: "option" }> => i.kind === "option");
  const current = value === undefined ? undefined : String(value);
  // Like a native controlled <select>: an unknown value shows the first option.
  const selected = options.find((o) => o.value === current) ?? options[0];

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number>(-1); // index into `items`
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number; above: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const listId = useId();

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const gap = 6;
    const below = window.innerHeight - r.bottom - gap - 8;
    const aboveSpace = r.top - gap - 8;
    const above = below < 200 && aboveSpace > below;
    setPos({
      top: above ? r.top - gap : r.bottom + gap,
      left: r.left,
      width: r.width,
      maxHeight: Math.max(120, Math.min(320, above ? aboveSpace : below)),
      above,
    });
  }, []);

  const openMenu = () => {
    if (disabled) return;
    place();
    const idx = items.findIndex((i) => i.kind === "option" && i.value === selected?.value);
    setActive(idx >= 0 ? idx : items.findIndex((i) => i.kind === "option" && !i.disabled));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) triggerRef.current?.focus();
  };

  const choose = (v: string) => {
    close();
    if (v === current) return;
    const target = { value: v, name: "" };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (triggerRef.current?.contains(n) || menuRef.current?.contains(n)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      place();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  // Keep the highlighted row in view while using the keyboard.
  useEffect(() => {
    if (!open || active < 0) return;
    menuRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < items.length; i += dir) {
      const it = items[i];
      if (it.kind === "option" && !it.disabled) return i;
    }
    return from;
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        close();
        return;
      case "Tab":
        close(false);
        return;
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => step(a, 1));
        return;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => step(a, -1));
        return;
      case "Home":
        e.preventDefault();
        setActive(step(-1, 1));
        return;
      case "End":
        e.preventDefault();
        setActive(step(items.length, -1));
        return;
      case "Enter":
      case " ": {
        e.preventDefault();
        const it = items[active];
        if (it && it.kind === "option" && !it.disabled) choose(it.value);
        return;
      }
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      const ta = typeahead.current;
      ta.text = (now - ta.at > 700 ? "" : ta.text) + e.key.toLowerCase();
      ta.at = now;
      const hit = items.findIndex(
        (it) => it.kind === "option" && !it.disabled && it.label.toLowerCase().startsWith(ta.text),
      );
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        title={title ?? (selected ? (prefix ?? "") + selected.label : undefined)}
        className={"ui-select" + (open ? " open" : "") + (Icon ? " has-icon" : "") + (className ? " " + className : "")}
        style={style}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        {Icon && (
          <span className="ui-select-icon" aria-hidden>
            <Icon size={15} />
          </span>
        )}
        <span className="ui-select-value">{selected ? (prefix ?? "") + selected.label :" "}</span>
        <ChevronDown size={16} className="ui-select-chev" aria-hidden />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className={"ui-select-menu" + (pos.above ? " above" : "") + (menuClassName ? " " + menuClassName : "")}
            style={{
              top: pos.top,
              left: pos.left,
              minWidth: pos.width,
              maxHeight: pos.maxHeight,
              transform: pos.above ? "translateY(-100%)" : undefined,
            }}
            onKeyDown={onKeyDown}
          >
            {items.map((it, i) =>
              it.kind === "group" ? (
                <div key={`g${i}`} className="ui-select-group" role="presentation">
                  {it.label}
                </div>
              ) : (
                <div
                  key={`o${i}`}
                  data-idx={i}
                  role="option"
                  aria-selected={it.value === selected?.value}
                  aria-disabled={it.disabled || undefined}
                  className={
                    "ui-select-option" +
                    (it.value === selected?.value ? " selected" : "") +
                    (i === active ? " active" : "") +
                    (it.disabled ? " disabled" : "")
                  }
                  onMouseEnter={() => !it.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => !it.disabled && choose(it.value)}
                >
                  <span className="ui-select-check">{it.value === selected?.value && <Check size={15} />}</span>
                  <span className="ui-select-label">{it.label}</span>
                </div>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}