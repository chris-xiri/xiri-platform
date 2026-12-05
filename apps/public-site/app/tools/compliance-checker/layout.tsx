import { Metadata } from 'next';
import { SITE } from '@/lib/constants';
import { JsonLd } from '@/components/JsonLd';

export const metadata: Metadata = {
    title: 'Facility Compliance Readiness Checker for Owners & Managers | XIRI',
    description: 'Free tool for facility managers, business owners, and property operators: assess cleaning compliance risk across OSHA, HIPAA, CMS, AAAHC, and NYS rules in minutes.',
    alternates: {
        canonical: `${SITE.url}/tools/compliance-checker`,
    },
    openGraph: {
        title: 'Compliance Readiness Checker for Facility Managers',
        description: 'Assess facility-level cleaning compliance risk and identify gaps before inspections, citations, or operational disruption.',
        url: `${SITE.url}/tools/compliance-checker`,
        siteName: SITE.name,
        type: 'website',
    },
};

export default function ComplianceCheckerLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={{
                '@context': 'https://schema.org',
                '@type': 'WebApplication',
                name: 'Facility Cleaning Compliance Readiness Checker',
                applicationCategory: 'BusinessApplication',
                operatingSystem: 'Web',
                url: `${SITE.url}/tools/compliance-checker`,
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                provider: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name },
            }} />
            {children}
        </>
    );
}
