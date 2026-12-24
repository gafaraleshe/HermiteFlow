import { cn } from "@/lib/utils";

const STYLES: Record<string, [label: string, dot: string, text: string]> = {
  draft: ["Draft", "bg-muted-foreground", "text-muted-foreground"],
  sent: ["Sent", "bg-sky-500", "text-sky-700 dark:text-sky-300"],
  paid: ["Paid", "bg-emerald-500", "text-emerald-700 dark:text-emerald-300"],
  overdue: ["Overdue", "bg-red-500", "text-red-700 dark:text-red-300"],
  void: ["Void", "bg-muted-foreground", "text-muted-foreground line-through"],
};

export function InvoiceStatus({
  status,
  partPaid,
  className,
}: {
  status: string;
  partPaid?: boolean;
  className?: string;
}) {
  const [label, dot, text] = STYLES[status] ?? STYLES.draft;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium",
        text,
        className
      )}
    >
      <span
        className={cn("h-1.5 w-1.5 rounded-full", dot)}
        aria-hidden="true"
      />
      {label}
      {partPaid && status !== "paid" && ", part paid"}
    </span>
  );
}
