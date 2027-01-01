import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

/**
 * Der Abschnitt „Fremdwährung“ der Firmendaten (`#company-currency`) ist seit #2459 der Bereich Fremdwährung; ältere Links
 * und Lesezeichen führen dorthin. Im Browser, weil der Anker nie zum Server gelangt.
 */
export function useAlterFremdwaehrungsAnker() {
  const hash = useLocation({ select: (location) => location.hash });
  const navigate = useNavigate();
  useEffect(() => {
    if (hash === "company-currency") void navigate({ to: "/einstellungen", search: { bereich: "waehrung" }, hash: undefined, replace: true });
  }, [hash, navigate]);
}
