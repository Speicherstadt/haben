/**
 * Ziel des Backups, wie der Backup-Container es als RESTIC_REPOSITORY in backup_status einträgt. Formen nach der
 * restic-Doku (Abschnitt „Preparing a new repository“) und restic 0.19.1 (internal/backend/location/location.go).
 */

/**
 * Host einer Adresse mit optionalem Port, bis zu Pfad, Abfrage, Leerraum oder Anführungszeichen (auch JSON-escapt \"),
 * oder mit Port und Doppelpunkt vor Leerraum wie in „unable to open repository at %v: %v“ von restic.
 * Ein @ zählt nur als Ende der Zugangsdaten, wenn danach so ein Host folgt.
 */
const HOST = String.raw`(?:\[[0-9a-f:.]*\]|[^/?#\s"\\@:[\]]*)(?::\d+:(?=\s|$)|(?::\d*)?(?:[/?#\s"\\]|$))`;

/**
 * Nutzer und Passwort einer Adresse: wie bei Go url.Parse, das restic nutzt, bis zum letzten @ vor Pfad und Abfrage;
 * hat die Authority kein @, steht oft ein Passwort mit unkodiertem / davor (restic bricht ab und nennt die Adresse),
 * dann nach nutzer: bis zum ersten @, auf das ein Host folgt. Folgt keinem @ ein Host, aber die Authority hat eins
 * (etwa ein Tippfehler im Port), fällt sie bis dorthin trotzdem weg. Ohne nutzer: bleibt ein @ im Pfad stehen.
 */
const ADRESSE = new RegExp(String.raw`([a-z][a-z0-9+.-]*:\/\/)(?:[^/?#\s"]*@(?=${HOST})|[^/?#\s"[]*?:[^\s"]*?@(?=${HOST})|[^/?#\s"]*@)`, "gi");

/**
 * Text in Anführungszeichen am Anfang eines rclone-Parameters oder seines Werts, auch nach Leerraum; ein verdoppeltes gehört
 * zum Text (in JSON steht \" statt "). Fehlt das schließende Zeichen, fällt alles danach weg.
 */
const RCLONE_ZITAT = String.raw`(?:[ \t]*(?:\\"(?:[^"\\]|\\[^"]|\\"\\")*(?:\\"|$)|"(?:[^"]|"")*(?:"|$)|'(?:[^']|'')*(?:'|$)))?`;
/** Ohne Anführungszeichen am Anfang reicht ein Wert bis zum nächsten Komma oder Doppelpunkt, auch über ein ' mittendrin (O'Brien) */
const RCLONE_PARAMETER = String.raw`(?:,${RCLONE_ZITAT}[^=,:\n]*(?:=${RCLONE_ZITAT}[^,:\n]*)?)+`;
const rclone = (name: string) => new RegExp(String.raw`(^|[^\w]|\\[nrt])(rclone::?${name})${RCLONE_PARAMETER}`, "giu");

/**
 * Name einer Verbindung: im Ziel alles bis zum ersten Komma oder Doppelpunkt, auch Zeichen, die rclone nicht zulässt. In
 * einer Meldung endet er zusätzlich an Anführungszeichen, \, [ ] und Steuerzeichen, damit der Text darum stehen bleibt.
 */
const RCLONE_IM_ZIEL = rclone("[^,:]+");
const RCLONE_IN_MELDUNG = rclone(String.raw`[^,:"'\\\[\]\p{Cc}]+`);

/**
 * Zugangsdaten in einem Ziel von restic fallen weg, auch in Fehlermeldungen des Backups: Nutzer und Passwort einer
 * Adresse (ADRESSE), der Nutzer der Kurzform sftp:nutzer@host und die Parameter einer rclone-Verbindungszeichenkette
 * (rclone::sftp,pass=…:pfad), ein Wert ohne Anführungszeichen reicht bis zum Doppelpunkt. Nicht zu unterscheiden sind nutzer:12/ab@h und h:12/ab@h (Port, @ im Pfad); dann fällt
 * lieber das Ziel weg als das Passwort. Kann Go (net/url, das restic nutzt) die Adresse nicht lesen, etwa bei / ? #
 * Leerraum " oder Umlauten im Passwort, nennt seine Meldung sie in Go-Schreibweise samt Passwort, dazu Teile davon als
 * Port oder Escape: parse "https://nutzer:ab cd@host/": net/url: invalid userinfo, parse "https://nutzer:ab": invalid
 * port ":ab" after host. Daraus fallen Adresse und diese Teile ganz weg. Gleiche Regeln im Backup-Image (Speicherstadt/bausteine, images/backup/bin/restic-ziel.sh).
 */
export const ohneZugangsdaten = (text: string, rcloneRegel = RCLONE_IN_MELDUNG) =>
  text
    // Zuerst: Eine Adresse mit @ in den Parametern risse sonst deren Anführungszeichen auseinander
    .replace(rcloneRegel, "$1$2")
    .replace(ADRESSE, "$1")
    // sftp: und rclone: auch direkt hinter \n wie in der JSON-Meldung von restic --json
    .replace(/(^|[^\w]|\\[nrt])(sftp:)(?!\/\/)[^\s/@]+@/gi, "$1$2")
    .replace(/(\bparse \\?"[a-z][a-z0-9+.-]*:\/\/)(?:[^"\\]|\\.)*(\\?": )/gi, "$1$2")
    .replace(/(invalid (?:port|URL escape|character)) \\?"(?:[^"\\]|\\.)*\\?"/g, "$1");

/** Wie ohneZugangsdaten, für das Ziel selbst */
export const ohneZugangsdatenImZiel = (ziel: string) => ohneZugangsdaten(ziel, RCLONE_IM_ZIEL);

/**
 * Liegt das Repository in einem Verzeichnis des Backup-Containers? restic nimmt ein Backend nur mit seinem Namen vor
 * dem Doppelpunkt (sftp:, s3:, rest:, b2:, azure:, gs:, swift:, rclone:); ohne Namen oder mit local: ist es ein Pfad,
 * ein einzelner Buchstabe davor ein Laufwerk.
 */
export function isLocalRepository(repository: string): boolean {
  const scheme = /^([a-z][a-z0-9]+):/i.exec(repository)?.[1];
  return !scheme || scheme.toLowerCase() === "local";
}
