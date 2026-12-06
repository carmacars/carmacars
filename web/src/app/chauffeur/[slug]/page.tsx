import { ChauffeurOwnerPage } from '@/features/chauffeur-owner/ChauffeurOwnerPage';
import { CHAUFFEUR_PATHS } from '@/features/chauffeur-owner/content';
import { metaFor, specFor } from '@/features/chauffeur-owner/page-meta';

// REQ-701: one page per chauffeur search intent and per city. An address that is none of them answers 404.
export const revalidate = 3600;
// dynamicParams stays on: with it off, a page the server cache dropped could not be rebuilt and answered 404 (Dec 5, CI link check); an unknown address still answers notFound()
type Params = { params: Promise<{ slug: string }> };
export const generateStaticParams = () => CHAUFFEUR_PATHS.map((p) => ({ slug: p.split('/')[2]! }));
export async function generateMetadata({ params }: Params) { return metaFor('chauffeur', (await params).slug); }
export default async function Page({ params }: Params) { return <ChauffeurOwnerPage spec={specFor('chauffeur', (await params).slug)} />; }
