import Image from "next/image";
import Link from "next/link";

import StackIcon from "@/app/components/StackIcon";
import ThemeTags from "@/app/components/ThemeTags";
import Rich from "@/components/Rich";
import Section from "@/components/Section";
import SectionLead from "@/components/SectionLead";
import SectionTitle from "@/components/SectionTitle";

import { screenshotsFor } from "@/lib/client-screenshots";
import { getClient } from "@/lib/i18n/dictionaries";
import { type Locale, localePath } from "@/lib/i18n/config";
import type { Client, Dictionary } from "@/lib/i18n/types";

/** Icons on a card before the rest of the stack folds into `+N`: four fit
 *  the narrowest column beside the count without wrapping. */
const ICONS = 4;

/**
 * One card per case: the image, the themes, the name, the result and the
 * stack, all of it one link to the case page. Everything but the result comes
 * from the client, so the card and the case page cannot disagree; a case
 * whose client cannot be resolved is dropped rather than shown without a name.
 */
function buildCases(
  lang: Locale,
  cases: Dictionary["victoires"]["cases"],
  clients: readonly Client[]
) {
  return cases.flatMap((entry) => {
    const client = getClient(clients, entry.slug);
    if (!client) return [];

    const stack = client.stack ?? [];
    const icons = stack.filter((item) => item.icon).slice(0, ICONS);

    return [
      {
        ...entry,
        name: client.name,
        themes: client.themes,
        image: screenshotsFor(entry.slug, lang)[0],
        stack: stack.map((item) => item.label),
        icons,
        more: stack.length - icons.length,
      },
    ];
  });
}

export default function Victoires({
  lang,
  victoires,
  clients,
  caseUi,
}: {
  lang: Locale;
  victoires: Dictionary["victoires"];
  clients: readonly Client[];
  caseUi: Dictionary["caseUi"];
}) {
  const cases = buildCases(lang, victoires.cases, clients);

  return (
    <Section id={victoires.id} band="sand">
      <SectionTitle className="max-w-[15ch]">
        <Rich content={victoires.title} />
      </SectionTitle>
      <SectionLead>{victoires.lead}</SectionLead>

      {/* All six at once: a carousel would hide five of them, and six fit
          two rows. The whole card is the link — the name's link stretches
          over it — and hover keeps the ledger rows' one signal, the name
          turning blue and its arrow stepping right (design.md, hover). */}
      <ul className="mt-[clamp(2.5rem,6vh,4rem)] grid gap-x-[clamp(1.5rem,3.2vw,3.25rem)] gap-y-14 sm:grid-cols-2 nav:grid-cols-3">
        {cases.map((entry) => (
          <li key={entry.slug} className="group relative flex flex-col">
            <div className="relative aspect-[16/10] overflow-hidden border border-line bg-tint">
              {entry.image ? (
                <Image
                  src={entry.image}
                  alt=""
                  fill
                  placeholder="blur"
                  sizes="(min-width: 900px) 30vw, (min-width: 640px) 50vw, 100vw"
                  className="object-cover object-top"
                />
              ) : null}
              <ThemeTags
                themes={entry.themes}
                labels={caseUi.themes}
                className="absolute left-3 top-3"
              />
            </div>

            <h3 className="mt-5 font-display text-[1.375rem] font-semibold leading-tight">
              <Link
                href={localePath(lang, `/realisations/${entry.slug}`)}
                className="transition-colors ease-epure before:absolute before:inset-0 before:content-[''] group-hover:text-blue"
              >
                {entry.name}
                <span
                  aria-hidden="true"
                  className="ml-2.5 inline-block font-mono text-base text-muted transition-transform ease-epure group-hover:translate-x-1"
                >
                  →
                </span>
              </Link>
            </h3>
            <p className="mt-2 max-w-[40ch] text-[1.0625rem] leading-[1.5] text-ink2">
              {entry.result}
            </p>

            <div className="mt-auto pt-5">
              <p className="flex items-center gap-3.5 border-t border-hair pt-4 text-muted">
                <span className="sr-only">
                  {caseUi.stack} : {entry.stack.join(", ")}
                </span>
                {entry.icons.map((item) => (
                  <StackIcon
                    key={item.label}
                    slug={item.icon}
                    className="h-[1.125rem] w-[1.125rem]"
                  />
                ))}
                {entry.more > 0 ? (
                  <span
                    aria-hidden="true"
                    className="font-mono text-xs tracking-[0.04em]"
                  >
                    +{entry.more}
                  </span>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-14 max-w-[62ch] text-[0.9375rem] leading-[1.7] text-muted">
        <Rich content={victoires.others} />
      </p>
    </Section>
  );
}
