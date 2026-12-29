/**
 * Body einer Antwort mit höchstens `maxBytes`, auch ohne Content-Length; null, sobald er größer ist (der Rest wird nicht
 * gelesen). `arrayBuffer()` legte dagegen alles in den Speicher, was der Anbieter schickt.
 */
export async function ladeBegrenzt(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const teile: Uint8Array<ArrayBuffer>[] = [];
  const stand = { gelesen: 0 };
  // Ein vorzeitiges return beendet den Strom und damit den Download
  for await (const teil of (response.body ?? []) as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    stand.gelesen += teil.byteLength;
    if (stand.gelesen > maxBytes) return null;
    teile.push(teil);
  }
  return new Uint8Array(await new Blob(teile).arrayBuffer());
}
