// How a route of the mobile API is written down (contract.ts and each slice's routes-*.ts use these). No imports but the
// request shapes, so the app's bundler and both unit test runs read it as it is.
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
