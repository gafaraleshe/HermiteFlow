import { useState } from "react";
import { cn } from "@/lib/utils";
import { money } from "@/lib/format";

type Month = { month: string; amount: number };

const label = (month: string, style: "short" | "long") =>
  new Intl.DateTimeFormat("en-GB", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01`));

/** A round number at or above the largest value: 1, 2 or 5 × a power of ten. */
function ceiling(max: number): number {
  if (max <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map(n => n * power).find(n => n >= max)!;
}

/** Money received per month. One series, so one colour and no legend. */
export function MonthlyChart({
  data,
  currency,
}: {
  data: Month[];
  currency: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const top = ceiling(Math.max(...data.map(d => d.amount)));
  const compact = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const shown = active === null ? null : data[active];

  return (
    <figure>
      <div className="relative ml-12 h-44" aria-hidden="true">
        {[1, 0.5, 0].map(f => (
          <div
            key={f}
            className="absolute inset-x-0 border-t border-border/70"
            style={{ top: `${(1 - f) * 100}%` }}
          >
            <span className="absolute -left-12 w-10 -translate-y-1/2 text-right text-[11px] tabular-nums text-muted-foreground">
              {compact.format(top * f)}
            </span>
          </div>
        ))}
        <div
          className="absolute inset-0 flex"
          onPointerLeave={() => setActive(null)}
        >
          {data.map((d, i) => (
            <div
              key={d.month}
              className="flex h-full flex-1 items-end justify-center px-[1px]"
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
            >
              <div
                className={cn(
                  "w-full max-w-6 origin-bottom rounded-t-[4px] bg-primary transition-opacity duration-150 motion-safe:animate-[bar-grow_.7s_cubic-bezier(.22,1,.36,1)_both]",
                  active !== null && active !== i && "opacity-40"
                )}
                style={{
                  height: `${(d.amount / top) * 100}%`,
                  animationDelay: `${i * 25}ms`,
                }}
              />
            </div>
          ))}
        </div>
        {shown && (
          <div
            className="pointer-events-none absolute -top-2 z-10 whitespace-nowrap rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
            style={
              active! < data.length / 2
                ? { left: `${((active! + 1) / data.length) * 100}%` }
                : {
                    right: `${((data.length - active!) / data.length) * 100}%`,
                  }
            }
          >
            <span className="block text-sm font-semibold tabular-nums">
              {money(shown.amount, currency)}
            </span>
            {label(shown.month, "long")}
          </div>
        )}
      </div>
      <div
        className="ml-12 mt-2 flex text-[11px] text-muted-foreground"
        aria-hidden="true"
      >
        {data.map((d, i) => (
          <span
            key={d.month}
            className={cn(
              "flex-1 text-center",
              i % 2 === 0 && "max-sm:invisible"
            )}
          >
            {label(d.month, "short")}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Money received each month</caption>
        <tbody>
          {data.map(d => (
            <tr key={d.month}>
              <th scope="row">{label(d.month, "long")}</th>
              <td>{money(d.amount, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
