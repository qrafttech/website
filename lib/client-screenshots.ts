import type { StaticImageData } from "next/image";

import type { Locale } from "@/lib/i18n/config";

import billi1 from "@/public/images/billi1.png";
import billi2 from "@/public/images/billi2.png";
import cevidentia1 from "@/public/images/cevidentia1.webp";
import cevidentia2 from "@/public/images/cevidentia2.webp";
import cevidentia3 from "@/public/images/cevidentia3.webp";
import easiwareScreenshot from "@/public/images/easiware-screenshot.jpg";
import embarqScreenshot from "@/public/images/embarq-screenshot.jpg";
import brunoScreenshot from "@/public/images/bruno-screenshot.jpg";
import chloeScreenshot from "@/public/images/chloe-screenshot.jpg";
import santeScreenshot from "@/public/images/sante-screenshot.jpg";
/* A 16:10 crop of the map in its article (`carte-prospection.jpg`, 2.56:1):
   uncropped, the case page's 16:10 frame cut its layers panel in half. */
import telaquaScreenshot from "@/public/images/telaqua-screenshot.jpg";
/* Already 16:10: imported from its article's folder rather than copied. */
import chuttScreenshot from "@/content/blog/construire-un-prototype-sig-3d-pour-l-hybridation-urbaine-a-marseille/final-3-surelevation-ortho.jpg";
/* Episto's product is not ours to show: the diagram of its Sentry article
   (Sentry, Worker, Claude routine, GitHub workflow), trimmed and padded to
   16:10, its title just low enough to clear the theme tags of its card.
   Its labels are written, so each language has its own. */
import epistoDiagramFr from "@/public/images/episto-diagram-fr.jpg";
import epistoDiagramEn from "@/public/images/episto-diagram-en.jpg";

/** One image, or one per language when the image carries text. */
type Screenshot = StaticImageData | Readonly<Record<Locale, StaticImageData>>;

const clientScreenshots: Record<string, readonly Screenshot[]> = {
  billi: [billi1, billi2],
  cevidentia: [cevidentia1, cevidentia2, cevidentia3],
  easiware: [easiwareScreenshot],
  embarq: [embarqScreenshot],
  bruno: [brunoScreenshot],
  chloe: [chloeScreenshot],
  sante: [santeScreenshot],
  telaqua: [telaquaScreenshot],
  chutt: [chuttScreenshot],
  episto: [{ fr: epistoDiagramFr, en: epistoDiagramEn }],
};

/** A case's screenshots, in `locale` where they differ by language. The first
 *  one is the case's card on the home page. */
export function screenshotsFor(
  slug: string,
  locale: Locale
): StaticImageData[] {
  return (clientScreenshots[slug] ?? []).map((image) =>
    "src" in image ? image : image[locale]
  );
}

/**
 * The image of a case study's link preview: a card with the Qraft lockup,
 * the client's logo and its screenshot, made by `yarn gen:client-cards`.
 */
export const clientSocialImages: Record<string, string> = {
  billi: "/images/social/billi.jpg",
  cevidentia: "/images/social/cevidentia.jpg",
  easiware: "/images/social/easiware.jpg",
  embarq: "/images/social/embarq.jpg",
  bruno: "/images/social/bruno.jpg",
  chloe: "/images/social/chloe.jpg",
  sante: "/images/social/sante.jpg",
  episto: "/images/social/episto.jpg",
  hellio: "/images/social/hellio.jpg",
};
