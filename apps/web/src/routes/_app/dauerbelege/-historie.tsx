import { formatEuro } from "@haben/core";

export function HistorieAngaben(beleg: { status: "neu" | "gebucht" | "wartend"; gross: number; cancelledOn: string | null }) {
  return (
    <>
      <div className="small">
        {beleg.cancelledOn ? "Storniert" : beleg.status === "gebucht" ? "Gebucht" : beleg.status === "wartend" ? "Wartend" : "Zu prüfen"}
      </div>
      <div className="num">{beleg.status === "wartend" ? "–" : formatEuro(beleg.gross)}</div>
    </>
  );
}
