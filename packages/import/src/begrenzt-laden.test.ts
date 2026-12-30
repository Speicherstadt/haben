import { describe, expect, it } from "vitest";
import { ladeBegrenzt } from "./begrenzt-laden.ts";

/** Antwort als Strom ohne Content-Length; `gelesen` zählt, wie viele Teile abgeholt wurden */
function strom(teile: number, groesse: number) {
  const stand = { gelesen: 0, abgebrochen: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (stand.gelesen === teile) return controller.close();
        stand.gelesen++;
        controller.enqueue(new Uint8Array(groesse).fill(stand.gelesen));
      },
      cancel() {
        stand.abgebrochen = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stand, response: new Response(body) };
}

describe("ladeBegrenzt", () => {
  it("setzt die Teile zusammen, auch genau an der Grenze", async () => {
    expect(await ladeBegrenzt(strom(3, 2).response, 6)).toEqual(new Uint8Array([1, 1, 2, 2, 3, 3]));
    expect(await ladeBegrenzt(new Response(null), 6)).toEqual(new Uint8Array());
  });

  it("bricht ohne Content-Length beim ersten Teil über der Grenze ab", async () => {
    const { stand, response } = strom(1000, 4);
    expect(await ladeBegrenzt(response, 10)).toBeNull();
    expect(stand).toEqual({ gelesen: 3, abgebrochen: true });
  });

  it("liest bei angekündigter Übergröße gar nichts", async () => {
    const { stand, response } = strom(1000, 4);
    const angekuendigt = new Response(response.body, { headers: { "content-length": "4000" } });
    expect(await ladeBegrenzt(angekuendigt, 10)).toBeNull();
    expect(stand).toEqual({ gelesen: 0, abgebrochen: true });
  });
});
