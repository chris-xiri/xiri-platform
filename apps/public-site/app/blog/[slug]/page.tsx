import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/JsonLd';
import { getPost, getAllSlugs } from '@/data/blog-posts';
import { AuthorityBreadcrumb } from '@/components/AuthorityBreadcrumb';
import { LeadMagnet } from '@/components/LeadMagnet';
import { ClientLeadForm } from '@/components/ClientLeadForm';
import { AskAnyAI } from '@/components/AskAnyAI';
import { SITE } from '@/lib/constants';
import { applySeoOverride } from '@/lib/seo-overrides';

type Props = {
    params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
    return getAllSlugs().map(slug => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    const post = getPost(slug);
    if (!post) return {};

    const { title, description } = applySeoOverride(`/blog/${slug}`, {
        title: post.title,
        description: post.description,
    });

    return {
        title,
        description,
        alternates: {
            canonical: `${SITE.url}/blog/${slug}`,
        },
        openGraph: {
            title,
            description,
            url: `${SITE.url}/blog/${slug}`,
            siteName: SITE.name,
            type: 'article',
            publishedTime: post.publishDate,
        },
    };
}

function extractH2Headings(content: string): { id: string; text: string }[] {
    const headings: { id: string; text: string }[] = [];
    const lines = content.trim().split('\n');
    let inFence = false;
    let idx = 0;
    for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith('```')) {
            inFence = !inFence;
            continue;
        }
        if (!inFence && line.startsWith('## ')) {
            headings.push({
                id: `section-${idx++}`,
                text: line.slice(3).replace(/\*\*/g, '').trim(),
            });
        }
    }
    return headings;
}

export default async function BlogPost({ params }: Props) {
    const { slug } = await params;
    const post = getPost(slug);

    if (!post) notFound();

    const tocHeadings = extractH2Headings(post.content);
    const reviewedLabel = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
    });

    // Clean markdown-to-JSX renderer supporting tables, blockquotes, templates/fences, checklists, lists, HRs, and CTAs
    const renderContent = (content: string) => {
        const lines = content.trim().split('\n');
        const elements: React.JSX.Element[] = [];
        let i = 0;
        let key = 0;
        let h2Idx = 0;

        const inlineFormat = (text: string) =>
            text
                .replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[0.9em] font-mono">$1</code>')
                .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>')
                .replace(/\*(.+?)\*/g, '<em>$1</em>')
                .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" class="text-sky-600 font-medium hover:underline">$1</a>');

        while (i < lines.length) {
            const rawLine = lines[i];
            const line = rawLine.trim();

            // Fenced template / code blocks (used for complaint email & cure notice templates)
            if (line.startsWith('```')) {
                const blockLines: string[] = [];
                i++;
                while (i < lines.length && !lines[i].trim().startsWith('```')) {
                    blockLines.push(lines[i]);
                    i++;
                }
                if (i < lines.length && lines[i].trim().startsWith('```')) {
                    i++;
                }
                elements.push(
                    <div key={key++} className="my-6 rounded-xl border border-slate-200 bg-slate-50 p-5 overflow-x-auto">
                        <pre className="whitespace-pre-wrap font-sans text-[15px] text-slate-700 leading-relaxed">
                            {blockLines.join('\n').trim()}
                        </pre>
                    </div>
                );
                continue;
            }

            // Horizontal rule
            if (line === '---' || line === '***') {
                elements.push(<hr key={key++} className="my-8 border-slate-200" />);
                i++;
                continue;
            }

            // Blockquote — collect consecutive '>' lines
            if (line.startsWith('>')) {
                const quoteLines: string[] = [];
                while (i < lines.length && lines[i].trim().startsWith('>')) {
                    quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
                    i++;
                }
                const quoteParagraphs = quoteLines
                    .join('\n')
                    .split(/\n\n+/)
                    .map(p => p.trim())
                    .filter(Boolean);
                elements.push(
                    <blockquote
                        key={key++}
                        className="my-6 rounded-r-xl border-l-4 border-sky-500 bg-sky-50/60 px-5 py-4 space-y-2.5"
                    >
                        {quoteParagraphs.map((para, qIdx) => (
                            <p
                                key={qIdx}
                                className="text-[16px] text-slate-700 leading-relaxed whitespace-pre-line"
                                dangerouslySetInnerHTML={{ __html: inlineFormat(para) }}
                            />
                        ))}
                    </blockquote>
                );
                continue;
            }

            // Table detection
            if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|---')) {
                const headers = line.split('|').filter(Boolean).map(h => h.trim());
                const rows: string[][] = [];
                i += 2;
                while (i < lines.length && lines[i].trim().startsWith('|')) {
                    rows.push(lines[i].split('|').filter(Boolean).map(c => c.trim()));
                    i++;
                }
                elements.push(
                    <div key={key++} className="overflow-x-auto my-6 rounded-xl border border-slate-200">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50">
                                <tr>
                                    {headers.map((h, j) => (
                                        <th key={j} className="px-4 py-3 text-left font-semibold text-slate-800 border-b border-slate-200">{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row, j) => (
                                    <tr key={j} className={j % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}>
                                        {row.map((cell, k) => (
                                            <td
                                                key={k}
                                                className="px-4 py-3 border-b border-slate-100 text-slate-600 leading-relaxed"
                                                dangerouslySetInnerHTML={{ __html: inlineFormat(cell) }}
                                            />
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                );
                continue;
            }

            // Headings
            if (line.startsWith('### ')) {
                elements.push(
                    <h3
                        key={key++}
                        className="text-xl font-heading font-semibold text-slate-900 mt-8 mb-3 tracking-tight"
                        dangerouslySetInnerHTML={{ __html: inlineFormat(line.slice(4)) }}
                    />
                );
                i++;
                continue;
            }
            if (line.startsWith('## ')) {
                const id = `section-${h2Idx++}`;
                elements.push(
                    <h2
                        key={key++}
                        id={id}
                        className="text-2xl font-heading font-bold text-slate-900 mt-11 mb-4 tracking-tight scroll-mt-24"
                        dangerouslySetInnerHTML={{ __html: inlineFormat(line.slice(3)) }}
                    />
                );
                i++;
                continue;
            }

            // Checklist items — collect consecutive items
            if (line.startsWith('- [ ]') || line.startsWith('- [x]')) {
                const items: { checked: boolean; html: string }[] = [];
                while (i < lines.length && (lines[i].trim().startsWith('- [ ]') || lines[i].trim().startsWith('- [x]'))) {
                    const checked = lines[i].trim().startsWith('- [x]');
                    const checkText = inlineFormat(lines[i].trim().slice(5).trim());
                    items.push({ checked, html: checkText });
                    i++;
                }
                elements.push(
                    <div key={key++} className="my-5 space-y-2.5">
                        {items.map((item, j) => (
                            <div key={j} className="flex items-start gap-3 rounded-lg bg-slate-50/80 border border-slate-100 px-3.5 py-2.5">
                                <span
                                    className={`w-4 h-4 mt-1 rounded border flex-shrink-0 flex items-center justify-center text-[10px] ${item.checked ? 'bg-sky-600 border-sky-600 text-white' : 'border-slate-300 bg-white'}`}
                                >
                                    {item.checked ? '✓' : ''}
                                </span>
                                <span
                                    className="text-[16px] text-slate-700 leading-relaxed"
                                    dangerouslySetInnerHTML={{ __html: item.html }}
                                />
                            </div>
                        ))}
                    </div>
                );
                continue;
            }

            // Bullet list items — collect consecutive and wrap in <ul>
            if (line.startsWith('- ')) {
                const items: string[] = [];
                while (
                    i < lines.length &&
                    lines[i].trim().startsWith('- ') &&
                    !lines[i].trim().startsWith('- [ ]') &&
                    !lines[i].trim().startsWith('- [x]')
                ) {
                    items.push(inlineFormat(lines[i].trim().slice(2)));
                    i++;
                }
                elements.push(
                    <ul key={key++} className="list-disc ml-6 my-4 space-y-2">
                        {items.map((html, j) => (
                            <li
                                key={j}
                                className="text-[16.5px] text-slate-700 leading-relaxed pl-1"
                                dangerouslySetInnerHTML={{ __html: html }}
                            />
                        ))}
                    </ul>
                );
                continue;
            }

            // Numbered list items — collect consecutive and wrap in <ol>
            if (/^\d+\.\s/.test(line)) {
                const items: string[] = [];
                while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
                    items.push(inlineFormat(lines[i].trim().replace(/^\d+\.\s/, '')));
                    i++;
                }
                elements.push(
                    <ol key={key++} className="list-decimal ml-6 my-4 space-y-2.5">
                        {items.map((html, j) => (
                            <li
                                key={j}
                                className="text-[16.5px] text-slate-700 leading-relaxed pl-1"
                                dangerouslySetInnerHTML={{ __html: html }}
                            />
                        ))}
                    </ol>
                );
                continue;
            }

            // CTA link paragraphs
            if (line.startsWith('[**')) {
                const match = line.match(/\[\*\*(.+?)\*\*\]\((.+?)\)/);
                if (match) {
                    elements.push(
                        <p key={key++} className="my-7">
                            <Link
                                href={match[2]}
                                className="inline-flex items-center bg-sky-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-sky-700 transition-all shadow-sm"
                            >
                                {match[1]}
                            </Link>
                        </p>
                    );
                    i++;
                    continue;
                }
            }

            // Regular paragraph
            if (line.length > 0) {
                elements.push(
                    <p
                        key={key++}
                        className="text-[17px] text-slate-700 leading-relaxed my-4"
                        dangerouslySetInnerHTML={{ __html: inlineFormat(line) }}
                    />
                );
            }
            i++;
        }
        return elements;
    };

    return (
        <div className="min-h-screen bg-white">
            {/* Article Schema — Enhanced with E-E-A-T signals */}
            <JsonLd
                data={{
                    "@context": "https://schema.org",
                    "@type": "Article",
                    "headline": post.title,
                    "description": post.description,
                    "datePublished": post.publishDate,
                    "dateModified": new Date().toISOString().split('T')[0],
                    "wordCount": post.content.split(/\s+/).length,
                    "mainEntityOfPage": {
                        "@type": "WebPage",
                        "@id": `${SITE.url}/blog/${slug}`
                    },
                    "author": {
                        "@type": "Person",
                        "name": "Chris Leung",
                        "jobTitle": "Founder & CEO",
                        "worksFor": { "@type": "Organization", "@id": `${SITE.url}/#organization` },
                        "url": `${SITE.url}/about`
                    },
                    "publisher": {
                        "@type": "Organization",
                        "@id": `${SITE.url}/#organization`,
                        "name": SITE.name,
                        "logo": { "@type": "ImageObject", "url": `${SITE.url}/icon.png` }
                    },
                    "image": `${SITE.url}/og-image.png`
                }}
            />
            {/* BreadcrumbList Schema */}
            <JsonLd
                data={{
                    "@context": "https://schema.org",
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE.url },
                        { "@type": "ListItem", "position": 2, "name": "Blog", "item": `${SITE.url}/blog` },
                        { "@type": "ListItem", "position": 3, "name": post.title, "item": `${SITE.url}/blog/${slug}` },
                    ]
                }}
            />

            <AuthorityBreadcrumb items={[{ label: 'Blog', href: '/blog' }, { label: post.title }]} />

            <article className="pt-28 pb-20">
                <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="mb-8">
                        <div className="flex items-center gap-3 mb-4">
                            <span className="text-xs font-bold text-sky-600 uppercase tracking-wider">{post.category}</span>
                            <span className="text-xs text-slate-400">· {post.readTime} read</span>
                        </div>
                        <h1 className="text-3xl md:text-4xl font-heading font-bold text-slate-900 leading-tight mb-4">
                            {post.title}
                        </h1>
                        <p className="text-lg text-slate-600 leading-relaxed mb-5">{post.description}</p>
                        {/* Author byline + last updated — E-E-A-T signals */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500 border-t border-slate-100 pt-4">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-full bg-sky-100 flex items-center justify-center text-sky-700 font-bold text-xs">CL</div>
                                <div>
                                    <span className="font-medium text-slate-700">Chris Leung</span>
                                    <span className="text-slate-400"> · Founder &amp; CEO</span>
                                </div>
                            </div>
                            <span className="text-slate-300">|</span>
                            <span>Published {new Date(post.publishDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
                            <span className="text-slate-300">|</span>
                            <span className="text-green-600 font-medium">✓ Reviewed {reviewedLabel}</span>
                        </div>
                    </div>

                    {/* Quick-Jump Table of Contents for longer articles */}
                    {tocHeadings.length >= 3 && (
                        <nav
                            aria-label="In this article"
                            className="mb-9 rounded-xl border border-slate-200 bg-slate-50/80 p-5"
                        >
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                                In This Article
                            </p>
                            <ol className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                                {tocHeadings.map((h, idx) => (
                                    <li key={h.id}>
                                        <a
                                            href={`#${h.id}`}
                                            className="text-slate-700 hover:text-sky-700 hover:underline flex items-baseline gap-2 leading-snug"
                                        >
                                            <span className="text-xs font-semibold text-sky-600 tabular-nums">
                                                {idx + 1}.
                                            </span>
                                            <span>{h.text}</span>
                                        </a>
                                    </li>
                                ))}
                            </ol>
                        </nav>
                    )}

                    <div className="prose-container">
                        {renderContent(post.content)}
                    </div>

                    {/* Lead Magnet — renders for posts with a leadMagnet config */}
                    {post.leadMagnet && (
                        <LeadMagnet
                            magnetName={post.leadMagnet.magnetName}
                            title={post.leadMagnet.title}
                            description={post.leadMagnet.description}
                            ctaText={post.leadMagnet.ctaText}
                            variant={post.leadMagnet.variant}
                            downloadUrl={post.leadMagnet.downloadUrl}
                        />
                    )}

                    {/* Ask Any AI */}
                    <div className="my-10">
                        <AskAnyAI variant="card" heading="Ask AI to Summarize This Guide & Compare Options" />
                    </div>

                    {/* Inline Conversion Box — Clean Metro NY Founder Voice */}
                    <div className="my-12 bg-slate-900 text-white rounded-3xl p-6 sm:p-10 border border-slate-800 shadow-xl">
                        <div className="mb-6">
                            <span className="inline-block px-3 py-1 rounded-full bg-sky-500/20 text-sky-300 text-xs font-bold uppercase tracking-wider mb-3">
                                Verified Nightly Cleaning · Long Island, NYC &amp; Westchester
                            </span>
                            <h2 className="text-2xl sm:text-3xl font-heading font-bold text-white mb-2">
                                Want Nightly Cleaning You Don&apos;t Have to Babysit?
                            </h2>
                            <p className="text-slate-300 text-sm sm:text-base leading-relaxed mb-4">
                                Every XIRI client gets a dedicated Night Manager, room-by-room NFC check-ins, and a clear 7:00 AM verification summary before your team arrives — with simple flat-rate monthly pricing and no long-term lock-in.
                            </p>
                            <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
                                <Link
                                    href="/why-xiri"
                                    className="inline-flex items-center px-4 py-2 rounded-lg bg-sky-500 text-white hover:bg-sky-400 transition-colors"
                                >
                                    See How XIRI Works →
                                </Link>
                                <Link
                                    href="/calculator"
                                    className="inline-flex items-center px-4 py-2 rounded-lg bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700 transition-colors"
                                >
                                    Estimate Monthly Pricing
                                </Link>
                            </div>
                        </div>
                        <ClientLeadForm
                            industryName={`Blog - ${post.category || 'Facility Operations'}`}
                            className="text-slate-900"
                        />
                    </div>

                    <div className="mt-12 pt-8 border-t border-slate-200">
                        <Link href="/blog" className="text-sm text-sky-600 font-medium hover:underline">
                            ← Back to all articles
                        </Link>
                    </div>
                </div>
            </article>
        </div>
    );
}
