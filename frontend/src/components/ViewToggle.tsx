import { NavLink } from "react-router-dom";
import { LayoutList, MessageSquare } from "lucide-react";

/** Switch between the chat-style answer and the step-by-step detailed screens of one change request. */
export default function ViewToggle({ id, active }: { id: string; active: "chat" | "detailed" }) {
  const base = `/change-requests/${encodeURIComponent(id)}`;
  return (
    <div className="view-toggle" role="tablist" aria-label="View">
      <NavLink to={base} end className={"view-toggle-btn" + (active === "chat" ? " active" : "")} role="tab" aria-selected={active === "chat"}>
        <MessageSquare size={14} /> Chat
      </NavLink>
      <NavLink
        to={`${base}/product-knowledge`}
        className={"view-toggle-btn" + (active === "detailed" ? " active" : "")}
        role="tab"
        aria-selected={active === "detailed"}
      >
        <LayoutList size={14} /> Detailed
      </NavLink>
    </div>
  );
}
