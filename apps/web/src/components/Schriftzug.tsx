import type { ReactNode } from "react";
import { produktname } from "../lib/produktname.ts";

/** Der Firmenname steht in der Navigation unter dem Produktnamen. */
export function NavSchriftzug({ children }: { children: ReactNode }) {
  return (
    <span className="brand-text">
      {produktname()}
      {children}
    </span>
  );
}
