import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

/** Load a local checked-out Piople Core. We deliberately use its public operation table,
 * never write into its SQLite tables ourselves. Requires Piople's Node >=22.19. */
export async function openPiople({piopleRoot,db}) {
  if (!piopleRoot || !db) throw new Error('Missing --piople-root or --db');
  const root = path.resolve(piopleRoot);
  const opsPath = path.join(root,'src','ops.ts');
  const corePath = path.join(root,'src','core','index.ts');
  const hostPath = path.join(root,'src','hosts','host.ts');
  for (const f of [opsPath,corePath,hostPath]) if (!fs.existsSync(f)) throw new Error(`Not a compatible local Piople checkout: ${f}`);
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1]);
  if(major<22 || (major===22 && minor<19)) throw new Error('Piople requires Node >=22.19.0; detected '+process.version);
  const [{Store},{runOp},{Host,LocalCore}] = await Promise.all([
    import(pathToFileURL(corePath).href),
    import(pathToFileURL(opsPath).href),
    import(pathToFileURL(hostPath).href)
  ]);
  const store = new Store(path.resolve(db));
  const client = { async call(as,op,args={}) { return runOp(store,as,op,args); } };
  return {store,client,Host,LocalCore,close(){store.close();}};
}
