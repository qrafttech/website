import CtaLink from "@/components/CtaLink";
import Eyebrow from "@/components/Eyebrow";
import Section from "@/components/Section";
import type { Dictionary } from "@/lib/i18n/types";

/**
 * The band under every article. A reader who got to the end has no other way
 * to reach us from a post: the contact block lives on the landing only. Two
 * doors, a booked slot or an email, and the same words on every article.
 */
export default function ArticleCta({
  cta,
}: {
  cta: Dictionary["blog"]["cta"];
}) {
  return (
    /* `sand`, as the landing's invitation: the step before the footer's canvas. */
    <Section band="sand" rhythm="py-20 nav:py-28">
      <div className="mx-auto max-w-prose text-center">
        <Eyebrow>{cta.eyebrow}</Eyebrow>
        <h2 className="mt-4 text-section font-bold">{cta.title}</h2>
        <p className="mx-auto mt-5 max-w-[52ch] text-[1.0625rem] leading-[1.65] text-muted">
          {cta.lead}
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          <CtaLink href={cta.book.href}>{cta.book.label}</CtaLink>
          <CtaLink href={cta.write.href} tone="ink">
            {cta.write.label}
          </CtaLink>
        </div>
      </div>
    </Section>
  );
}
