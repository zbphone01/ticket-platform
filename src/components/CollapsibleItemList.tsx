import { useState, type ReactElement } from "react";

const PREVIEW_SIZE = 2;

export function CollapsibleItemList({ children, moreLabel, className }: {
  children: ReactElement[];
  moreLabel: (hiddenCount: number) => string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const hiddenCount = children.length - PREVIEW_SIZE;

  return (
    <div className={className}>
      {expanded ? children : children.slice(0, PREVIEW_SIZE)}
      {hiddenCount > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          className="mt-1 text-sky-700 hover:underline"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? "收起" : moreLabel(hiddenCount)}
        </button>
      )}
    </div>
  );
}
