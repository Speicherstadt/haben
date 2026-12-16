import type { getDocumentDetail } from "../../../server/functions/documents.ts";

export type Detail = Awaited<ReturnType<typeof getDocumentDetail>>;
