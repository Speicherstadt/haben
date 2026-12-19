/**
 * Zeile einer Betragstabelle; kz = Feldkennung (in --mono), teile = Beträge, aus denen sich der Wert zusammensetzt (in
 * --sans wie jeder Betrag, DESIGN.md), extra = Zusatzspalte (Bemessungsgrundlage), text = Wert ist Text statt Betrag. Die data-label beschriften die Werte, wenn die Tabelle auf dem Handy gestapelt ist.
 */
export function Row({
  label,
  kz,
  teile = [],
  value,
  extra,
  total,
  text,
}: {
  label: string;
  kz?: string;
  teile?: string[];
  value: string;
  extra?: string;
  total?: boolean;
  text?: boolean;
}) {
  return (
    <tr style={total ? { fontWeight: 600 } : undefined}>
      <th scope="row" style={total ? { fontWeight: 600 } : undefined}>
        {label}
        {kz && <span className="small muted mono"> {kz}</span>}
        {teile.length > 0 && (
          <span className="small muted">
            {teile.map((teil, i) => (
              <span key={teil}>
                {i > 0 ? " · " : " "}
                <span className="amount">{teil}</span>
              </span>
            ))}
          </span>
        )}
      </th>
      {extra !== undefined && (
        <td className="num" data-label="Bemessung">
          {extra}
        </td>
      )}
      <td
        className={text ? undefined : "num"}
        style={text ? { textAlign: "right" } : total ? { fontWeight: 600 } : undefined}
        data-label={extra !== undefined ? "Steuer" : text ? undefined : "Betrag"}
      >
        {value}
      </td>
    </tr>
  );
}
