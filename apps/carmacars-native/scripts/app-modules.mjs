// App tests import pure website files from ../../web. In CI only the app's packages are installed, so a package that a
// website file imports (pdf-lib, react) is looked up in the app's node_modules when Node's own lookup fails.
import { register } from 'node:module';

const hooks = `
const APP = ${JSON.stringify(new URL('../package.json', import.meta.url).href)};
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); } catch (e) {
    // an app file names its neighbours without '.ts', as Metro takes it
    if (e?.code === 'ERR_MODULE_NOT_FOUND' && /^[.]/.test(spec) && !/[.][a-z]+$/.test(spec.replace(/[.]gen$/, ''))) return next(spec + '.ts', ctx);
    if (e?.code !== 'ERR_MODULE_NOT_FOUND' || /^[./]|^[a-z]+:/.test(spec)) throw e;
    return next(spec, { ...ctx, parentURL: APP });
  }
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);
