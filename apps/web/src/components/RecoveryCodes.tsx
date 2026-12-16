export function RecoveryCodes({ codes }: { codes: string[] }) {
  function download() {
    const url = URL.createObjectURL(
      new Blob(["Haben – Wiederherstellungscodes\nJeder Code gilt nur einmal. Sicher getrennt vom Gerät aufbewahren.\n\n", codes.join("\n")], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "haben-wiederherstellungscodes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="stack">
      <h3>Wiederherstellungscodes sichern</h3>
      <p className="small muted">
        Falls du deine App verlierst, kannst du dich mit einem dieser Codes anmelden. Jeder Code gilt nur einmal. Bewahre sie sicher getrennt vom Gerät auf.
      </p>
      <ul className="two-factor-codes">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" className="btn" onClick={download}>
          Codes herunterladen
        </button>
      </div>
    </div>
  );
}
