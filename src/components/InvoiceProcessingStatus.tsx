import { LoaderCircle } from "lucide-react";

export function InvoiceProcessingStatus({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-8 text-sm">
      <LoaderCircle aria-hidden="true" className="size-6 animate-spin text-sky-700" />
      {label}
    </div>
  );
}
