// What the request form just sent, kept in memory for the sent screen (the website keeps it in the tab's
// sessionStorage, features/booking/Confirmation.tsx). Requests are private: nothing is read back from the server.
// The money lines are the server's words from book.quote.
export interface LastRequest { number: string; car: string; from: string; to: string; tf: string; tt: string; deliver: boolean; total: string | null; deposit: string | null; days: number | null; email: string; first: string; coverage: string; instantNo: boolean }
let last: LastRequest | null = null;
export const keepLast = (r: LastRequest) => { last = r; };
export const lastFor = (number: string): LastRequest | null => (last && last.number === number ? last : null);
