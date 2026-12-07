import { registerClient } from '../../../registry';

// The site keeps a list's last filters in the browser (web/src/features/list-filters/RememberFilters.tsx); the app opens
// each list with the filters its link names, so this part draws nothing.
registerClient('features/list-filters/RememberFilters.tsx#RememberFilters', () => null);
