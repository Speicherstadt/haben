import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "../middleware.ts";
import { UserError } from "../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../grenzen.ts";
import { beschlussInputSchema, beschlussUploadSchema, erstelleBeschluss, beschlussUnterschrift } from "../modules/jahreserklaerung/index.ts";
import { today } from "../today.ts";

export const erstelleBeschlussFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(beschlussInputSchema)
  .handler(({ data, context }) => erstelleBeschluss(context.user.id, data, today()));

export const unterschreibeBeschlussFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet.");
    const input = beschlussUploadSchema.parse({ id: data.get("id"), unterschrieben: data.get("unterschrieben") === "true", note: data.get("note") ?? "" });
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_DOCUMENT_SIZE)
      throw new UserError("Bitte ein unterschriebenes PDF mit höchstens 20 MB auswählen.");
    return { input, file };
  })
  .handler(async ({ data, context }) => {
    await beschlussUnterschrift(context.user.id, data.input, { bytes: new Uint8Array(await data.file.arrayBuffer()), filename: data.file.name }, today());
  });
