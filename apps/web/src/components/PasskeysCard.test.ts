import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PASSKEY_NAME_MAX } from "../lib/passkey-name.ts";

/*
 * Karte Passkeys und Namensdialog (#2301). Der FormDialog hängt sich nur im Browser an den body; hier steht sein Inhalt
 * direkt im Markup. Hinzufügen und Umbenennen im Browser prüft e2e/passwort.spec.ts.
 */
const passkeys = vi.hoisted(() => ({ list: [] as { id: string; name: string | null; createdAt: Date }[], nurPasskey: false }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useRouteContext: () => ({ user: { nurPasskey: passkeys.nurPasskey, role: "inhaber" } }) }),
  useRouter: () => ({ invalidate: async () => {} }),
}));
vi.mock("../lib/auth-client.ts", () => ({ authClient: { useListPasskeys: () => ({ data: passkeys.list }) } }));
vi.mock("./FormDialog.tsx", () => ({
  FormDialog: ({ title, children }: { title: string; children: ReactNode }) => createElement("div", { "data-dialog": title }, children),
}));

const { PasskeysCard } = await import("./PasskeysCard.tsx");
const { PasskeyNameDialog } = await import("./PasskeyNameDialog.tsx");

const knoepfe = (html: string) => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
// Je Zeile bis zum Ende ihrer Knopfzeile, nicht bis zum Ende der Karte
const zeilen = (html: string) =>
  html
    .split('class="history-row"')
    .slice(1)
    .map((zeile) => zeile.slice(0, zeile.indexOf("</div></div>", zeile.indexOf('class="actions"'))));
const passkey = (id: string, name: string | null) => ({ id, name, createdAt: new Date("2026-11-30T10:00:00Z") });

describe("Karte Passkeys (#2301)", () => {
  it("jede Zeile hat „Umbenennen“ vor „Entfernen“, ein Passkey ohne Namen heißt „Passkey“", () => {
    passkeys.list = [passkey("a", "Safari auf iPhone"), passkey("b", null)];
    passkeys.nurPasskey = false;
    const html = renderToStaticMarkup(createElement(PasskeysCard));
    expect(zeilen(html).map(knoepfe)).toEqual([
      ["Umbenennen", "Entfernen"],
      ["Umbenennen", "Entfernen"],
    ]);
    expect(html).toContain("Safari auf iPhone");
    expect(html).toContain(">Passkey</span>");
    // Für Screenreader mit dem Passkey im Namen, die Zeilen heißen sonst alle gleich (WCAG 2.4.6)
    expect(html).toContain('aria-label="Passkey „Safari auf iPhone“ umbenennen"');
    expect(html).toContain('aria-label="Passkey „Passkey“ entfernen"');
  });

  it("umbenennen geht auch, solange „Entfernen“ wegen der Mindestzahl fehlt", () => {
    passkeys.list = [passkey("a", "Haben"), passkey("b", "Haben")];
    passkeys.nurPasskey = true;
    const html = renderToStaticMarkup(createElement(PasskeysCard));
    expect(zeilen(html).map(knoepfe)).toEqual([["Umbenennen"], ["Umbenennen"]]);
  });
});

describe("Namensdialog (#2301)", () => {
  const render = (target: Parameters<typeof PasskeyNameDialog>[0]["target"]) =>
    renderToStaticMarkup(createElement(PasskeyNameDialog, { target, save: async () => {}, onDone: () => {}, onClose: () => {} }));

  it("Hinzufügen: Feld „Name“ mit dem Vorschlag, Höchstlänge aus der Konstante, ohne Autofill des Browsers", () => {
    const html = render({ kind: "add", name: "Firefox auf Linux" });
    expect(html).toContain('data-dialog="Passkey hinzufügen"');
    expect(html).toMatch(/<label[^>]*>Name<\/label>/);
    const input = html.match(/<input[^>]*>/)?.[0];
    expect(input).toContain('value="Firefox auf Linux"');
    expect(input).toContain(`maxlength="${PASSKEY_NAME_MAX}"`);
    expect(input).toContain('autocomplete="off"');
    expect(html).toContain(`Höchstens ${PASSKEY_NAME_MAX} Zeichen.`);
    expect(knoepfe(html)).toEqual(["Abbrechen", "Hinzufügen"]);
  });

  it("Umbenennen: derselbe Dialog mit dem bisherigen Namen, die Hauptaktion nimmt den Titel auf", () => {
    const html = render({ kind: "rename", id: "a", name: "Haben" });
    expect(html).toContain('data-dialog="Passkey umbenennen"');
    expect(html.match(/<input[^>]*>/)?.[0]).toContain('value="Haben"');
    expect(knoepfe(html)).toEqual(["Abbrechen", "Umbenennen"]);
  });
});
