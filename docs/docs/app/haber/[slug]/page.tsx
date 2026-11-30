"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type Article = {
  sourceName: string;
  title: string;
  link: string;
  summary: string;
  editorialSummary?: string;
  articleBody?: string[];
  whyImportant?: string;
  publishedAt?: string | null;
  sourceArticleAvailable?: boolean;
  articleBodyStatus?: string;
  sourceArticleUrl?: string;
};

function slugify(value: string): string {
  return value.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function ArticlePage() {
  const params = useParams<{ slug: string }>();
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/data/daily.json?t=" + Date.now(), { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Bülten alınamadı");
        return response.json();
      })
      .then((data) => {
        const found = Array.isArray(data.news)
          ? data.news.find((item: Article) => slugify(item.title) === params.slug)
          : null;
        if (active) setArticle(found || null);
      })
      .catch(() => { if (active) setArticle(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.slug]);

  const paragraphs = article?.articleBody?.length ? article.articleBody : [];
  const fallbackSummary = article?.editorialSummary?.trim() || article?.summary?.trim() || "";

  return (
    <main style={{ minHeight: "100vh", background: "#f3eee5", color: "#28231e", padding: "28px 18px 60px" }}>
      <article style={{ maxWidth: 820, margin: "0 auto", background: "#fffaf1", border: "1px solid #ded3c2", padding: "clamp(22px, 5vw, 54px)", boxShadow: "0 12px 40px #382b1b12" }}>
        <header style={{ borderBottom: "3px double #7c6b57", paddingBottom: 18, marginBottom: 28 }}>
          <Link href="/" style={{ color: "#9a5c2c", textDecoration: "none", fontWeight: 800, letterSpacing: 1 }}>← ULAK’TAN HABERLER</Link>
          <div style={{ marginTop: 28, color: "#9a5c2c", fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>ULAK HABER DOSYASI</div>
          {loading ? <h1>Haber yükleniyor…</h1> : article ? (
            <>
              <h1 style={{ fontFamily: "Georgia, serif", fontSize: "clamp(30px, 5vw, 46px)", lineHeight: 1.15, margin: "12px 0" }}>{article.title}</h1>
              <p style={{ color: "#766e64", fontSize: 13 }}>{article.sourceName}{article.publishedAt ? " · " + new Date(article.publishedAt).toLocaleDateString("tr-TR") : ""}</p>
            </>
          ) : <h1>Haber bulunamadı</h1>}
        </header>
        {article ? (
          <>
            {paragraphs.length > 0 ? (
              <div style={{ fontSize: 18, lineHeight: 1.85 }}>
                {paragraphs.map((paragraph, index) => <p key={index} style={{ margin: "0 0 20px" }}>{paragraph}</p>)}
              </div>
            ) : fallbackSummary ? (
              <section aria-labelledby="haber-ozeti" style={{ marginTop: 24, fontSize: 18, lineHeight: 1.85 }}>
                <h2 id="haber-ozeti" style={{ fontFamily: "Georgia, serif", fontSize: 24 }}>Haber özeti</h2>
                <p>{fallbackSummary}</p>
              </section>
            ) : (
              <aside role="status" style={{ marginTop: 24, padding: 20, background: "#f1e8da", borderLeft: "4px solid #b97842", lineHeight: 1.7 }}>
                <strong>{article.articleBodyStatus
                  ? "Asıl haber metnine erişilemedi"
                  : article.sourceArticleAvailable
                    ? "Ayrıntılı özet henüz oluşturulamadı"
                    : "Bu haber henüz tam metin işlemesinden geçirilmedi"}</strong>
                <p style={{ margin: "8px 0 12px" }}>
                  {article.sourceArticleAvailable
                    ? "Kaynak sayfa okundu ancak güvenilir ve yeterli uzunlukta bir özet üretilemedi. Eksik ayrıntılar tahmin edilerek tamamlanmadı."
                    : article.articleBodyStatus
                      ? "Yayıncının sayfasından doğrulanabilir haber gövdesi alınamadı. Kısa RSS açıklaması tam haber gibi sunulmuyor."
                      : "Bu kayıt, tam metin okuma özelliği eklenmeden önce hazırlanmış bir bültenden geliyor. Yeni bülten üretiminde kaynak sayfa yeniden okunacak."}
                </p>
                {article.sourceArticleUrl || article.link ? <a href={article.sourceArticleUrl || article.link} target="_blank" rel="noopener noreferrer" style={{ color: "#9a5c2c", fontWeight: 700 }}>Asıl haberi kaynak sitesinde oku ↗</a> : null}
              </aside>
            )}
            {article.whyImportant && <aside style={{ marginTop: 30, padding: 20, background: "#f1e8da", borderLeft: "4px solid #b97842", lineHeight: 1.7 }}><strong>Neden önemli?</strong><p style={{ margin: "8px 0 0" }}>{article.whyImportant}</p></aside>}
            <footer style={{ marginTop: 36, paddingTop: 18, borderTop: "1px solid #ded3c2", display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
              <Link href="/" style={{ color: "#9a5c2c" }}>← Gazeteye dön</Link>
              {article.link && <a href={article.link} target="_blank" rel="noopener noreferrer" style={{ color: "#766e64" }}>Kaynak: {article.sourceName} ↗</a>}
            </footer>
          </>
        ) : !loading ? <p>Bu haber güncel bültende bulunamadı. <Link href="/">Ana sayfaya dön</Link>.</p> : null}
      </article>
    </main>
  );
}
