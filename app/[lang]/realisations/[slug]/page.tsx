import type { Metadata } from "next";
import { notFound } from "next/navigation";

import ClientCase from "@/app/components/ClientCase";
import { fetchArticleBySlug } from "@/lib/blog";
import { clientSocialImages } from "@/lib/client-screenshots";
import { isLocale } from "@/lib/i18n/config";
import { getClient, getDictionary } from "@/lib/i18n/dictionaries";
import { pageMetadata } from "@/lib/i18n/metadata";

interface ClientPageProps {
  params: Promise<{ lang: string; slug: string }>;
}

/** Slugs are identical across locales, so `/realisations/billi` and
 *  `/en/realisations/billi` are the same case in two languages. */
export async function generateStaticParams({
  params,
}: {
  params: { lang: string };
}) {
  if (!isLocale(params.lang)) return [{ slug: "_" }];

  const t = await getDictionary(params.lang);
  return t.clients.map((client) => ({ slug: client.slug }));
}

export async function generateMetadata({
  params,
}: ClientPageProps): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};

  const t = await getDictionary(lang);
  const client = getClient(t.clients, slug);

  if (!client) return {};

  const title = `${client.name} — ${client.sector}`;

  return pageMetadata(lang, `/realisations/${slug}`, title, client.lede, {
    image: clientSocialImages[slug],
  });
}

export default async function ClientPage({ params }: ClientPageProps) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();

  const t = await getDictionary(lang);
  const client = getClient(t.clients, slug);

  if (!client) notFound();

  // An article not listed in this environment (a draft, in production) is
  // left out rather than linked to a 404.
  const articles = (
    await Promise.all(
      (client.articles ?? []).map((article) =>
        fetchArticleBySlug(lang, article)
      )
    )
  ).filter((article) => article !== null);

  return (
    <ClientCase
      lang={lang}
      client={client}
      caseUi={t.caseUi}
      articles={articles}
      status={t.blog.status}
    />
  );
}
