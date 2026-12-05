import { ChauffeurOwnerPage } from '@/features/chauffeur-owner/ChauffeurOwnerPage';
import { CHAUFFEUR_PATHS } from '@/features/chauffeur-owner/content';
import { metaFor, specFor } from '@/features/chauffeur-owner/page-meta';

// REQ-701: one page per chauffeur search intent and per city. An address that is none of them answers 404.
export const revalidate = 3600;
export const dynamicParams = false;
type Params = { params: Promise<{ slug: string }> };
export const generateStaticParams = () => CHAUFFEUR_PATHS.map((p) => ({ slug: p.split('/')[2]! }));
export async function generateMetadata({ params }: Params) { return metaFor('chauffeur', (await params).slug); }
export default async function Page({ params }: Params) { return <ChauffeurOwnerPage spec={specFor('chauffeur', (await params).slug)} />; }
