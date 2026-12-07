// The shape of a route of the mobile API and the helpers that declare one (REQ-842 slice 4). contract.ts holds the table;
// a slice keeps its own routes in routes/<area>.ts and the table spreads them in, so parallel work never edits one list.
// No imports besides the request shapes.
import type { Shape } from './shape.ts';

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export interface RouteDef<B = undefined> {
  method: Method;
  /** Under API_PREFIX; ":name" is a path parameter. */
  path: string;
  /** public: no session needed. user: a signed-in account (the database then decides what it may do). */
  auth: 'public' | 'user';
  body?: Shape<B>;
  /** The body is a form with one file (a photo), not JSON. */
  multipart?: boolean;
}
export const get = (path: string, auth: RouteDef['auth'] = 'user'): RouteDef => ({ method: 'GET', path, auth });
export const send = <B = undefined>(method: Exclude<Method, 'GET'>, path: string, body?: Shape<B>, auth: RouteDef['auth'] = 'user'): RouteDef<B> => ({ method, path, auth, body });
/** A write that takes no body. */
export const bare = (method: Exclude<Method, 'GET'>, path: string, auth: RouteDef['auth'] = 'user'): RouteDef => ({ method, path, auth });
export const photo = (path: string): RouteDef => ({ method: 'POST', path, auth: 'user', multipart: true });
export type RouteTable = Record<string, RouteDef<never> | RouteDef<unknown>>;
