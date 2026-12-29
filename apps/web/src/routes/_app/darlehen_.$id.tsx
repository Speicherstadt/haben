import { DARLEHEN_LAUFZEITEN, DARLEHEN_ZWECKE, DARLEHENSGEBER, formatEuro } from "@haben/core";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod/mini";
import { UnterlagenCard } from "../../components/UnterlagenCard.tsx";
import { formatDate } from "../../lib/format.ts";
import { useHeute } from "../../lib/heute.ts";
import { datumImBereich } from "../../lib/jahre.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { getLoan } from "../../server/functions/darlehen.ts";
import { deleteLoanFileFn, saveLoanFile, uploadLoanFile } from "../../server/functions/loan-files.ts";
import { Bestand } from "./-darlehen-liste.tsx";
import { kostenstellenText, zinskontoText } from "./-darlehen-vorgaben.tsx";
import { Zahlungen } from "./-darlehen-zahlungen.tsx";

export const Route = createFileRoute("/_app/darlehen_/$id")({
  /** „Bestand am“ der Liste, für den Weg zurück; die Seite selbst zeigt den Bestand heute */
  validateSearch: z.object({ am: z.optional(datumImBereich()) }),
  loader: ({ params }) => getLoan({ data: params.id }),
  head: ({ loaderData }) => ({ meta: [{ title: tabTitel(loaderData?.loan.name ?? "Darlehen") }] }),
  component: LoanPage,
});

type Data = Awaited<ReturnType<typeof getLoan>>;

/** Ein Darlehen (#325): Bestand und Grundlagen, der Verlauf seiner Zahlungen und die Unterlagen dazu */
function LoanPage() {
  const data = Route.useLoaderData();
  const { am } = Route.useSearch();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/darlehen" search={am ? { am } : {}}>
              Darlehen
            </Link>
          </div>
          <h1>{data.loan.name}</h1>
        </div>
      </div>
      <div className="grid-main">
        <div className="stack" style={{ gap: 16 }}>
          <Angaben data={data} />
          <Zahlungen zahlungen={data.zahlungen} />
        </div>
        <Unterlagen key={data.loan.id} loanId={data.loan.id} files={data.files} />
      </div>
    </>
  );
}

function Angaben({ data: { loan, kostenstellen, ownAccounts } }: { data: Data }) {
  return (
    <section className="card stack" aria-labelledby="bestand-heading">
      <h2 id="bestand-heading">Bestand</h2>
      <dl className="facts facts-lang">
        <dt>Bestand heute</dt>
        <dd>
          <strong className="amount">
            <Bestand bestand={loan.bestand} />
          </strong>
        </dd>
        {loan.openingDate && (
          <>
            <dt>Restschuld am {formatDate(loan.openingDate)}</dt>
            <dd className="amount">{formatEuro(loan.openingBalance)}</dd>
          </>
        )}
        <dt>Darlehensgeber</dt>
        <dd>{DARLEHENSGEBER[loan.lender]}</dd>
        <dt>Restlaufzeit beim Anlegen</dt>
        <dd>{DARLEHEN_LAUFZEITEN[loan.term].replace(/^Restlaufzeit /, "")}</dd>
        <dt>Verwendung</dt>
        <dd>{DARLEHEN_ZWECKE[loan.purpose]}</dd>
        <dt>Konto</dt>
        <dd className="mono">
          <Link to="/konten/$konto" params={{ konto: loan.account }}>
            {loan.account}
          </Link>
        </dd>
        {(loan.defaultKost1Id || loan.defaultKost2Id) && (
          <>
            <dt>Kostenstellen</dt>
            <dd>{kostenstellenText(kostenstellen, loan)}</dd>
          </>
        )}
        {loan.interestOwnAccountId && (
          <>
            <dt>Eigenes Zinskonto</dt>
            <dd>{zinskontoText(ownAccounts, loan.interestOwnAccountId)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

function Unterlagen({ loanId, files }: { loanId: string; files: Data["files"] }) {
  const today = useHeute();
  const upload = useServerFn(uploadLoanFile);
  const save = useServerFn(saveLoanFile);
  const remove = useServerFn(deleteLoanFileFn);
  return (
    <UnterlagenCard
      files={files}
      today={today}
      einleitung="Was zum Darlehen gehört, etwa Darlehensvertrag und Tilgungsplan. In Haben sehen sie nur Inhaber."
      beispiele="Etwa „Darlehensvertrag“ oder „Tilgungsplan“."
      adresse="/api/darlehen-unterlage"
      upload={(form) => {
        form.set("loanId", loanId);
        return upload({ data: form });
      }}
      save={(id, input) => save({ data: { id, input } })}
      remove={(id) => remove({ data: { id } })}
    />
  );
}
