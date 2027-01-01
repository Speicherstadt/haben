import { useServerFn } from "@tanstack/react-start";
import { deleteContactFileFn, saveContactFile, uploadContactFile } from "../server/functions/contact-files.ts";
import type { Unterlage } from "../server/modules/unterlagen/index.ts";
import { UnterlagenCard } from "./UnterlagenCard.tsx";

/** Unterlagen am Kontakt (#4066), etwa Vertrag, AVV oder Vollmacht */
export function ContactFilesCard({ contactId, files, today }: { contactId: string; files: Unterlage[]; today: string }) {
  const upload = useServerFn(uploadContactFile);
  const save = useServerFn(saveContactFile);
  const remove = useServerFn(deleteContactFileFn);
  return (
    <UnterlagenCard
      files={files}
      today={today}
      einleitung="Was zu keinem Beleg gehört, etwa Vertrag, Vollmacht oder Vertrag zur Auftragsverarbeitung (AVV). In Haben sehen sie nur Inhaber, und sie gehen mit keiner E-Mail hinaus."
      beispiele="Etwa „Wartungsvertrag“ oder „AVV“."
      adresse="/api/unterlage"
      upload={(form) => {
        form.set("contactId", contactId);
        return upload({ data: form });
      }}
      save={(id, input) => save({ data: { id, input } })}
      remove={(id) => remove({ data: { id } })}
    />
  );
}
