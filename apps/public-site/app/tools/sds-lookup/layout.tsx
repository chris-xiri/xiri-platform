import { Metadata } from 'next';
import { SITE } from '@/lib/constants';
import { JsonLd } from '@/components/JsonLd';

export const metadata: Metadata = {
    title: 'SDS & Chemical Risk Lookup for Facility Managers | XIRI',
    description: 'Free SDS and chemical compliance lookup for facility managers and building operators. Review VOC, PPE, and regulatory risk indicators before approving cleaning products.',
    alternates: {
        canonical: `${SITE.url}/tools/sds-lookup`,
    },
    openGraph: {
        title: 'SDS Lookup for Building Operations Teams',
        description: 'Evaluate cleaning chemical risk, compliance flags, and documentation needs for your facility program.',
        url: `${SITE.url}/tools/sds-lookup`,
        siteName: SITE.name,
        type: 'website',
    },
};

export default function SDSLookupLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={{
                '@context': 'https://schema.org',
                '@type': 'WebApplication',
                name: 'Cleaning Chemical SDS & NYS Part 226 VOC Lookup',
                applicationCategory: 'BusinessApplication',
                operatingSystem: 'Web',
                url: `${SITE.url}/tools/sds-lookup`,
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                provider: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name },
            }} />
            {children}
        </>
    );
}
