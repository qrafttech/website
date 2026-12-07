import Image, { type StaticImageData } from "next/image";
import Link from "next/link";

import Diptych from "@/components/Diptych";
import Eyebrow from "@/components/Eyebrow";
import MonoLink from "@/components/MonoLink";
import Rich from "@/components/Rich";
import Section from "@/components/Section";
import SectionLead from "@/components/SectionLead";
import SectionTitle from "@/components/SectionTitle";

import { clientScreenshots } from "@/lib/client-screenshots";
import { getClient } from "@/lib/i18n/dictionaries";
import { type Locale, localePath } from "@/lib/i18n/config";
import type { CaseFigure, Client, Dictionary } from "@/lib/i18n/types";

/**
 * A case says what it proves and shows it; the detail (stack, integrations,
 * the articles) is on its page. Joined to `clients` by slug, for the name, the
 * sector and the screenshot: a case whose client cannot be resolved is
 * dropped rather than shown without a name.
 */
function resolve<T extends { slug: string }>(
  entries: readonly T[],
  clients: readonly Client[]
) {
  return entries.flatMap((entry) => {
    const client = getClient(clients, entry.slug);
    if (!client) return [];

    return [
      {
        ...entry,
        name: client.name,
        sector: client.sector,
        image: clientScreenshots[entry.slug]?.[0] as
          | StaticImageData
          | undefined,
      },
    ];
  });
}

/** The screenshot, a second way into the case page. Hidden from assistive
 *  technology: the headline beside it is the same link. */
function Shot({
  href,
  image,
  sizes,
}: {
  href: string;
  image: StaticImageData;
  sizes: string;
}) {
  return (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden="true"
      className="relative block aspect-[16/10] overflow-hidden border border-line bg-tint"
    >
      <Image
        src={image}
        alt=""
        fill
        placeholder="blur"
        sizes={sizes}
        className="object-cover object-top"
      />
    </Link>
  );
}

/**
 * The image of a case with no screenshot: its first figure, as large as the
 * frame allows, over one square per unit when the figure is a count. The
 * squares are the pixels of the Q in the wordmark.
 */
function Count({ href, figure }: { href: string; figure: CaseFigure }) {
  const count = /^\d+$/.test(figure.value) ? Number(figure.value) : 0;

  return (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden="true"
      className="flex aspect-[16/10] flex-col justify-between overflow-hidden bg-ink p-[clamp(1.25rem,3vw,2.5rem)] text-canvas"
    >
      {count > 0 && count <= 100 ? (
        <span className="grid w-fit grid-cols-11 gap-[clamp(0.25rem,0.7vw,0.5rem)]">
          {Array.from({ length: count }, (_, index) => (
            <span
              key={index}
              className="block h-[clamp(0.625rem,1.5vw,1.125rem)] w-[clamp(0.625rem,1.5vw,1.125rem)] bg-canvas"
            />
          ))}
        </span>
      ) : (
        <span />
      )}
      <span>
        <span className="block font-display text-[clamp(4.5rem,12vw,9.5rem)] font-bold leading-[0.85] tracking-[-0.04em]">
          {figure.value}
        </span>
        <span className="text-stream-dim mt-3 block font-mono text-xs uppercase tracking-[0.08em]">
          {figure.label}
        </span>
      </span>
    </Link>
  );
}

/** Value first on screen, label first in the markup, as `<dl>` wants. */
function Figures({ figures }: { figures: readonly CaseFigure[] }) {
  return (
    <dl className="mt-8 grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-4">
      {figures.map((figure) => (
        <div
          key={figure.value}
          className="col-span-2 grid items-baseline [grid-template-columns:subgrid]"
        >
          <dt className="col-start-2 row-start-1 text-[0.9375rem] leading-[1.45] text-muted">
            {figure.label}
          </dt>
          <dd className="col-start-1 row-start-1 whitespace-nowrap font-display text-[clamp(1.75rem,2.6vw,2.375rem)] font-semibold leading-none tracking-[-0.03em]">
            {figure.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function Victoires({
  lang,
  victoires,
  clients,
}: {
  lang: Locale;
  victoires: Dictionary["victoires"];
  clients: readonly Client[];
}) {
  const featured = resolve(victoires.featured, clients);
  const more = resolve(victoires.more, clients);
  const caseHref = (slug: string) => localePath(lang, `/realisations/${slug}`);

  return (
    <Section id={victoires.id} band="sand">
      <SectionTitle className="max-w-[15ch]">
        <Rich content={victoires.title} />
      </SectionTitle>
      <SectionLead>{victoires.lead}</SectionLead>

      {/* One diptych per case, the image on alternate sides (design.md:19-21)
          and first on a phone, where the image is what stops the scroll. */}
      <ol className="mt-[clamp(3rem,8vh,5rem)] space-y-[clamp(4.5rem,11vh,7.5rem)]">
        {featured.map((entry, index) => {
          const href = caseHref(entry.slug);
          // Without a screenshot, the first figure becomes the image and
          // leaves the list beside it.
          const figures = entry.image ? entry.figures : entry.figures.slice(1);

          return (
            <li key={entry.slug}>
              <Diptych
                side={index % 2 === 0 ? "right" : "left"}
                emphasis="proof"
                proofFirst
                className="nav:items-center"
                proof={
                  entry.image ? (
                    <Shot
                      href={href}
                      image={entry.image}
                      sizes="(min-width: 900px) 58vw, 100vw"
                    />
                  ) : (
                    <Count href={href} figure={entry.figures[0]} />
                  )
                }
                text={
                  <>
                    <Eyebrow>
                      {entry.name} · {entry.sector}
                    </Eyebrow>
                    <h3 className="mt-3 font-display text-[clamp(1.625rem,2.4vw,2.25rem)] font-semibold leading-[1.1]">
                      <Link
                        href={href}
                        className="transition-colors ease-epure hover:text-blue"
                      >
                        {entry.headline}
                      </Link>
                    </h3>
                    <Figures figures={figures} />
                    <MonoLink
                      href={href}
                      className="group mt-8 inline-flex items-center gap-2 text-ink"
                    >
                      {victoires.caseLabel}
                      <span
                        aria-hidden="true"
                        className="transition-transform ease-epure group-hover:translate-x-1"
                      >
                        →
                      </span>
                    </MonoLink>
                  </>
                }
              />
            </li>
          );
        })}
      </ol>

      <ul className="mt-[clamp(4.5rem,11vh,7.5rem)] grid gap-x-[clamp(1.5rem,3.2vw,3.25rem)] gap-y-12 border-t border-line pt-[clamp(2.5rem,6vh,4rem)] sm:grid-cols-2 nav:grid-cols-3">
        {more.map((entry) => {
          const href = caseHref(entry.slug);

          return (
            <li key={entry.slug}>
              {entry.image ? (
                <Shot
                  href={href}
                  image={entry.image}
                  sizes="(min-width: 900px) 30vw, (min-width: 640px) 50vw, 100vw"
                />
              ) : null}
              <Eyebrow className="mt-5">{entry.name}</Eyebrow>
              <h3 className="mt-2 font-display text-[1.25rem] font-semibold leading-[1.25]">
                <Link
                  href={href}
                  className="transition-colors ease-epure hover:text-blue"
                >
                  {entry.headline}
                </Link>
              </h3>
            </li>
          );
        })}
      </ul>

      <p className="mt-14 max-w-[62ch] text-[0.9375rem] leading-[1.7] text-muted">
        <Rich content={victoires.others} />
      </p>
    </Section>
  );
}
