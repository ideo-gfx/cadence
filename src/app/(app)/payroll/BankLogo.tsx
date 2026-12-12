"use client";

import { useEffect, useRef, useState } from "react";
import { bankByName, bankLogoUrl } from "@/lib/banks";
import { cx } from "@/components/ui";

/** A bank's logo from the internet, or its initials if it can't load. */
export function BankLogo({ name, className }: { name: string; className?: string }) {
  const bank = bankByName(name);
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before this component hydrated never fires onError.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth === 0) setFailed(true);
  }, [name]);
  const initials = (bank?.short ?? name).slice(0, 3).toUpperCase();
  return (
    <span className={cx("grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-line-subtle bg-white", className)}>
      {bank && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={img} src={bankLogoUrl(bank.domain)} alt="" width={32} height={32} className="size-8 object-contain" onError={() => setFailed(true)} />
      ) : (
        <span className="text-xs font-semibold text-brand-fg">{initials}</span>
      )}
    </span>
  );
}
