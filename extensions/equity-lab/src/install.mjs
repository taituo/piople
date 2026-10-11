import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateEquityManifest} from './domain-contract.mjs';

const project=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** Copies only this domain under the target's extensions directory.
 * Never overwrites Core, host, Piople DB, or global configs. */
export function installDomain({piopleRoot,force=false}){
  validateEquityManifest();
  if(!piopleRoot)throw new Error('Missing --piople-root');
  const root=path.resolve(piopleRoot);
  if(!fs.existsSync(path.join(root,'src','ops.ts'))||!fs.existsSync(path.join(root,'src','core','store.ts')))throw new Error('Not a Piople repo root');
  const target=path.join(root,'extensions','equity-lab');
  if(path.resolve(target)===path.resolve(project))return target;
  if(fs.existsSync(target)&&!force)throw new Error(`Extension exists: ${target}. Re-run with --force true to replace extension files (preserves results).`);
  fs.mkdirSync(target,{recursive:true});
  for(const item of ['src','test','research','templates','README.fi.md','domain.json','package.json','DOMAIN_BUILDER.fi.md']){
    const source=path.join(project,item);
    if(fs.existsSync(source))fs.cpSync(source,path.join(target,item),{recursive:true,force:true});
  }
  return target;
}
