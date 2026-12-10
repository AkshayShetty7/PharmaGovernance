import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

export interface EmptyAction {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
}

/**
 * Friendly "nothing here yet" panel: icon, title, one line of help and an optional main button.
 * Styles: .empty-state* in App.css.
 */
export default function EmptyState({
  title,
  hint,
  icon: Icon = Inbox,
  action,
  inline,
}: {
  title: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  action?: EmptyAction;
  /** Inside a card (no card of its own). */
  inline?: boolean;
}) {
  const ActionIcon = action?.icon;
  return (
    <div className={"empty-state" + (inline ? " inline" : " card")}>
      <span className="empty-state-icon">
        <Icon size={26} />
      </span>
      <div className="empty-state-title">{title}</div>
      {hint && <p className="empty-state-hint">{hint}</p>}
      {action && (
        <button type="button" className="btn btn-primary" onClick={action.onClick}>
          {ActionIcon && <ActionIcon />} {action.label}
        </button>
      )}
    </div>
  );
}
