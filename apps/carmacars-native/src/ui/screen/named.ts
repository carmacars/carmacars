import { createContext } from 'react';

/** What the card around these parts is already headed with (a car's own page): the same name is not written a second time. */
export const NamedCtx = createContext<string>('');
