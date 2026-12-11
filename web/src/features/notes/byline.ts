import { NOTES } from './config';

/** The team name a post is signed with (a voice, never an invented person). */
export const bylineOf = (personaId: string) => NOTES.personas.find((p) => p.id === personaId)?.byline ?? 'The CarmaCars desk';
