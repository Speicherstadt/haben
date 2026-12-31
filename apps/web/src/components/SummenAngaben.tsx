import { Fragment } from "react";
import { summenzeilen } from "../lib/preis-worte.ts";

/** Summen eines festgeschriebenen Belegs als Zeilen einer Liste „Angaben“ (`dl.facts`) */
export function SummenAngaben(props: Parameters<typeof summenzeilen>[0]) {
  return summenzeilen(props).map(({ label, value, strong }) => (
    <Fragment key={label}>
      <dt>{label}</dt>
      <dd className="amount" style={strong ? { fontWeight: 600 } : undefined}>
        {value}
      </dd>
    </Fragment>
  ));
}
