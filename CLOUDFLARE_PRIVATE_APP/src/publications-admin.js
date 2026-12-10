import { pages, outputsPath, InputError, sections, publicationInput, changePublication } from './publications-model.js';
import { adminHtml } from './publications-admin-ui.js';

const policy = "default-src 'none'; script-src 'nonce-ADMIN'; style-src 'nonce-ADMIN'; connect-src 'self'; img-src blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const accessCache = new Map();
const types = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' };
const json = (data, status = 200) => Response.json(data, {
  status, headers: {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
});
const bytesFrom64 = value => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').replace(/\s/g,'')), c => c.charCodeAt(0));
const decode64 = value => new TextDecoder().decode(bytesFrom64(value));
const base64 = bytes => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
};

async function authorized(req, env) {
  const team = (env.PUBLICATIONS_ACCESS_TEAM || '').trim();
  const audience = (env.PUBLICATIONS_ACCESS_AUD || '').trim();
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !audience) {
    throw new InputError('Publication administration requires Cloudflare Access configuration.', 503);
  }
  const token = req.headers.get('Cf-Access-Jwt-Assertion')?.split('.');
  if (token?.length !== 3) return false;
  let header, user, signature;
  try {
    header = JSON.parse(decode64(token[0]));
    user = JSON.parse(decode64(token[1]));
    signature = bytesFrom64(token[2]);
  } catch { return false; }
  const now = Date.now() / 1000;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' ||
      user.iss !== 'https://' + team || !Array.isArray(user.aud) || !user.aud.includes(audience) ||
      !Number.isFinite(user.exp) || user.exp <= now || (user.nbf && user.nbf > now) || !user.email) return false;
  let cache = accessCache.get(team);
  if (!cache || cache.expires < now || !cache.keys.some(key => key.kid === header.kid)) {
    const res = await fetch('https://' + team + '/cdn-cgi/access/certs');
    if (!res.ok) throw new InputError('Cloudflare Access keys are temporarily unavailable.', 503);
    cache = { keys:(await res.json()).keys || [], expires:now + 300 };
    accessCache.set(team, cache);
  }
  const jwk = cache.keys.find(key => key.kid === header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'}, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,new TextEncoder().encode(token.slice(0,2).join('.')));
}

function github(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
    throw new InputError('GitHub publishing is not configured.', 503);
  }
  const branch = env.GITHUB_BRANCH || 'main';
  const ref = '/git/refs/heads/' + branch.split('/').map(encodeURIComponent).join('/');
  const root = 'https://api.github.com/repos/' + encodeURIComponent(env.GITHUB_OWNER) + '/' + encodeURIComponent(env.GITHUB_REPO);
  async function api(path, method = 'GET', body) {
    const res = await fetch(root + path, {
      method,
      headers: {
        Authorization:'Bearer ' + env.GITHUB_TOKEN, Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28','User-Agent':'AED-Lab-Publications-Admin',
        'Content-Type':'application/json',
      },
      body:body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      if (method === 'PATCH' && (res.status === 409 || res.status === 422)) {
        throw new InputError('The repository changed or the branch rejected this update. Reload before trying again.', 409);
      }
      throw new InputError('GitHub could not complete the request (HTTP ' + res.status + ').', 502);
    }
    return res.json();
  }
  async function read() {
    const revision = (await api(ref)).object.sha;
    const paths = [...new Set([...Object.values(pages), outputsPath])];
    const entries = await Promise.all(paths.map(async path => {
      const encodedPath = path.split('/').map(encodeURIComponent).join('/');
      return [path, decode64((await api('/contents/' + encodedPath + '?ref=' + revision)).content)];
    }));
    const files = Object.fromEntries(entries);
    const html = Object.fromEntries(Object.entries(pages).map(([category, path]) => [category, files[path]]));
    return {revision, html, outputs:JSON.parse(files[outputsPath])};
  }
  async function publish(revision, changes, image, message) {
    const parent = await api('/git/commits/' + revision);
    const tree = Object.entries(changes).map(([path, content]) => ({ path, mode:'100644', type:'blob', content }));
    if (image) {
      const blob = await api('/git/blobs', 'POST', {content:base64(image.bytes), encoding:'base64'});
      tree.push({path:image.path, mode:'100644', type:'blob', sha:blob.sha});
    }
    const nextTree = await api('/git/trees','POST',{base_tree:parent.tree.sha,tree});
    const commit = await api('/git/commits','POST',{message,tree:nextTree.sha,parents:[revision]});
    await api(ref,'PATCH',{sha:commit.sha,force:false});
    return commit.sha;
  }
  return {read,publish};
}

async function readImage(file) {
  if (!file || typeof file === 'string' || !file.size) return null;
  if (!Object.hasOwn(types,file.type) || file.size > 4 * 1024 * 1024) {
    throw new InputError('Choose a JPG, PNG, or WebP image up to 4 MB.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isJpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const isPng = [137,80,78,71,13,10,26,10].every((byte,i) => bytes[i] === byte);
  const isWebp = String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
  if (!({'image/jpeg':isJpg,'image/png':isPng,'image/webp':isWebp})[file.type]) {
    throw new InputError('The cover file does not match its image format.');
  }
  return { bytes, path:'Images/Publications/' + crypto.randomUUID() + '.' + types[file.type] };
}

export async function publicationsRoute(req, env, url) {
  const apiPath = '/api/publications-admin';
  if (![apiPath, '/publications-admin', '/publications-admin/'].includes(url.pathname)) return null;
  try {
    if (!await authorized(req,env)) return json({error:'Sign in through Cloudflare Access.'},403);
    if (url.pathname !== apiPath) {
      if (req.method !== 'GET') return json({error:'Method not allowed.'},405);
      const nonce = crypto.randomUUID();
      return new Response(adminHtml(nonce), {headers:{
        'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store',
        'Content-Security-Policy':policy.replaceAll('ADMIN',nonce), 'X-Content-Type-Options':'nosniff',
      }});
    }
    const repo = github(env);
    if (req.method === 'GET') {
      const {revision,html,outputs} = await repo.read();
      const papers = Array.isArray(outputs.papers) ? outputs.papers : [];
      const rows = Object.keys(pages).flatMap(category => sections(html[category],category).map(row => ({
        ...row, category, extras:papers.find(paper => paper?.id === row.id),
      })));
      return json({revision,rows});
    }
    if (req.method !== 'POST') return json({error:'Method not allowed.'},405);
    if (req.headers.get('Origin') !== url.origin || req.headers.get('X-Publications-Editor') !== '1') {
      return json({error:'Invalid request origin.'},403);
    }
    if (Number(req.headers.get('Content-Length')) > 5 * 1024 * 1024) {
      throw new InputError('The submission is too large.',413);
    }
    const form = await req.formData();
    const input = JSON.parse(String(form.get('publication') || '{}'));
    if (!input || typeof input !== 'object') throw new InputError('Invalid publication.');
    const {revision,html,outputs} = await repo.read();
    if (input.revision !== revision) throw new InputError('The repository changed. Reload the list before publishing.',409);
    const remove = input.remove === true;
    const image = remove ? null : await readImage(form.get('coverFile'));
    const paper = remove ? undefined : publicationInput({...input, ...(image ? {coverImage:image.path} : {})});
    const changes = changePublication(html,outputs,{id:input.id,remove,paper});
    const commit = await repo.publish(revision,changes,image,remove ? 'Remove publication' : 'Save publication: ' + paper.title);
    return json({commit});
  } catch (error) {
    if (error instanceof InputError) return json({error:error.message},error.status);
    if (error instanceof SyntaxError) return json({error:'Invalid publication data.'},400);
    console.error('Publications admin:', error);
    return json({error:'The publication could not be saved or loaded.'},500);
  }
}
