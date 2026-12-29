import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/functions/mail.ts", () => ({}));

const { MailSmtpFields } = await import("./MailSmtpFields.tsx");

type Props = ComponentProps<typeof MailSmtpFields>;
const html = (props: Pick<Props, "bounceCheck"> & { enabled?: boolean }) =>
  renderToStaticMarkup(
    createElement(MailSmtpFields, {
      stored: (props.enabled === undefined ? null : { transport: "smtp", bounceCheck: props.enabled }) as Props["stored"],
      presets: {} as Props["presets"],
      bounceCheck: props.bounceCheck,
      server: { host: "", port: "465", secure: true },
      set: () => {},
    }),
  );
const checkbox = (text: string) => /<input[^>]*name="bounceCheck"[^>]*>/.exec(text)![0];

describe("Suche nach Zustellberichten in den Einstellungen (#4222)", () => {
  it("ist ab Werk aus und nennt die Grenze", () => {
    const text = html({ bounceCheck: null });
    expect(checkbox(text)).not.toContain("checked");
    expect(text).toContain("Keine Meldung heißt nicht, dass die E-Mail angekommen ist:");
    expect(text).not.toContain("durchgesehen");
  });

  it("nennt eingeschaltet den letzten Lauf und, warum er scheiterte", () => {
    const text = html({ enabled: true, bounceCheck: { checkedAt: new Date("2026-12-28T09:12:03Z"), lastError: "Anmeldung abgelehnt, AUTHENTICATIONFAILED" } });
    expect(checkbox(text)).toContain("checked");
    expect(text).toContain("Zuletzt durchgesehen: 28.12.2026, 10:12.");
    expect(text).toContain("Suche nach Zustellberichten: Anmeldung abgelehnt.");
    expect(text).toContain("Prüfe IMAP-Server, Benutzername und Passwort.");
  });

  it("sagt eingeschaltet, dass noch kein Lauf war", () => {
    expect(html({ enabled: true, bounceCheck: null })).toContain("Noch nicht durchgesehen.");
  });
});
