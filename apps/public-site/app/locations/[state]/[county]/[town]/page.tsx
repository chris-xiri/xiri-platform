import Link from 'next/link';
import { getLocationBySlugs, slugify } from '@/lib/location-utils';
import { Hero } from '@/components/Hero';
import { JsonLd } from '@/components/JsonLd';
import { SITE } from '@/lib/constants';
import { applySeoOverride } from '@/lib/seo-overrides';
import { notFound } from 'next/navigation';
import seoData from '@/data/seo-data.json';

type Props = {
    params: Promise<{
        state: string;
        county: string;
        town: string;
    }>;
};

export async function generateMetadata({ params }: Props) {
    const { state, county, town } = await params;
    const location = getLocationBySlugs(state, county, town);
    if (!location) return {};

    const townName = location.name.split(',')[0];
    const canonicalPath = `/locations/${state}/${county}/${town}`;
    const { title, description } = applySeoOverride(canonicalPath, {
        title: `Commercial & Dental Cleaning in ${townName}, ${state.toUpperCase()} | XIRI`,
        description: `NFC-verified commercial, medical & dental office cleaning in ${townName} (${location.region}). $1M insured crews & 7 AM digital logs.`,
    });
    return {
        title,
        description,
        alternates: { canonical: `${SITE.url}${canonicalPath}` },
        openGraph: {
            title,
            description,
            url: `${SITE.url}${canonicalPath}`,
            siteName: SITE.name,
            type: 'website',
        },
    };
}

export default async function LocationsServiceHub({ params }: Props) {
    const { state, county, town } = await params;
    const location = getLocationBySlugs(state, county, town);
    
    if (!location) {
        notFound();
    }
    
    const townName = location.name.split(',')[0];
    
    // Core lead services
    const LEAD_SERVICES = ['commercial-cleaning', 'janitorial-services', 'medical-office-cleaning', 'floor-care', 'office-cleaning'];
    const services = seoData.services.filter(s => LEAD_SERVICES.includes(s.slug));

    // Targeted high-value industries requested for local dominance
    const TARGET_INDUSTRIES = [
        'dental-offices',
        'urgent-care',
        'auto-dealerships',
        'fitness-gyms',
        'medical-offices',
        'physical-therapy',
        'chiropractors',
        'libraries',
        'surgery-centers',
        'dialysis-centers'
    ];
    const industries = seoData.industries.filter((i: any) => TARGET_INDUSTRIES.includes(i.slug));

    return (
        <div className="min-h-screen bg-white">
            <JsonLd data={{
                '@context': 'https://schema.org',
                '@type': 'CollectionPage',
                name: `Commercial & Dental Cleaning in ${townName}, ${state.toUpperCase()}`,
                url: `${SITE.url}/locations/${state}/${county}/${town}`,
                about: {
                    '@type': 'LocalBusiness',
                    name: `${SITE.name} — ${townName}`,
                    areaServed: { '@type': 'City', name: townName },
                    telephone: SITE.phone,
                },
            }} />
            <Hero
                title={`Commercial & Medical Cleaning in ${townName}, ${state.toUpperCase()}`}
                subtitle={location.localInsight || `Comprehensive facility management, dental office sanitation, and commercial cleaning trusted by businesses across ${location.region}.`}
                ctaText="Get a Free Quote"
            />
            
            <div className="max-w-7xl mx-auto px-4 py-16 sm:px-6 lg:px-8 space-y-16">
                {/* Section 1: Core Services */}
                <div>
                    <div className="mb-8 text-center max-w-3xl mx-auto">
                        <h2 className="text-3xl font-bold text-gray-900 mb-4">Primary Services in {townName}</h2>
                        <p className="text-gray-600">
                            From daily janitorial routines to specialized compliance cleaning, we match your facility with vetted, $1M-insured contractors.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {services.map((service: any) => (
                            <Link 
                                key={service.slug} 
                                href={`/locations/${state}/${county}/${town}/${service.slug}`}
                                className="flex flex-col p-6 bg-white border border-gray-200 rounded-xl hover:shadow-lg hover:border-sky-300 transition-all group"
                            >
                                <h3 className="text-xl font-bold text-gray-900 group-hover:text-sky-700 transition-colors mb-2">
                                    {service.name}
                                </h3>
                                <p className="text-sm text-gray-500 mb-4 flex-grow">
                                    {service.shortDescription}
                                </p>
                                <span className="text-sky-600 font-medium text-sm flex items-center">
                                    View Service Details <span className="ml-1">→</span>
                                </span>
                            </Link>
                        ))}
                    </div>
                </div>

                {/* Section 2: Specialized Industry Cleaning (Dental, Urgent Care, Gyms, etc.) */}
                <div>
                    <div className="mb-8 text-center max-w-3xl mx-auto">
                        <h2 className="text-3xl font-bold text-gray-900 mb-4">Specialized Facility & Dental Office Cleaning</h2>
                        <p className="text-gray-600">
                            Tailored sanitation scopes engineered for OSHA, HIPAA, and industry-specific compliance standards in {townName}.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {industries.map((ind: any) => (
                            <Link 
                                key={ind.slug} 
                                href={`/locations/${state}/${county}/${town}/${ind.slug}`}
                                className="flex flex-col p-6 bg-sky-50/50 border border-sky-100 rounded-xl hover:shadow-lg hover:border-sky-300 transition-all group"
                            >
                                <h3 className="text-xl font-bold text-gray-900 group-hover:text-sky-700 transition-colors mb-2">
                                    {ind.name || ind.heroTitle}
                                </h3>
                                <p className="text-sm text-gray-600 mb-4 flex-grow">
                                    {ind.heroSubtitle}
                                </p>
                                <span className="text-sky-600 font-medium text-sm flex items-center">
                                    Explore {ind.name || 'Industry'} Solutions <span className="ml-1">→</span>
                                </span>
                            </Link>
                        ))}
                    </div>
                </div>
            </div>
            
            {location.landmarks && location.landmarks.length > 0 && (
                <div className="bg-gray-50 border-t border-gray-200 py-12">
                    <div className="max-w-4xl mx-auto px-4 text-center">
                        <h3 className="font-semibold text-gray-900 mb-2">Proudly Serving Facilities Near</h3>
                        <p className="text-gray-600 text-sm">
                            {location.landmarks.join(' • ')}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
