export const pages = {
  peer: 'Publications/Peerreviewed/publication.html',
  prep: 'Publications/inpreparation/preparation_and_submitted.html',
};
export const outputsPath = 'data/research-outputs.json';
const rowPattern = /<div class="pub"(?: data-publication-id="([a-f0-9-]+)")?>[\s\S]*?<\/div>/g;
const numberPattern = /(<span class="pub-num">)\s*\d+\.?(<\/span>)/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const escape = text => String(text).replace(/[&<>"']/g, ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[ch]);
export function sections(html, category) {
  return [...html.matchAll(rowPattern)].map((match, index) => ({
    id: match[1] || category + ':' + index,
    html: match[0],
  }));
}
function link(value, label, relative = false) {
  if (!value) return '';
  if (relative && /^Images\/Publications\/[\w.-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  throw new InputError(label + ' requires a valid HTTP or HTTPS URL.');
}
function field(data, name, limit = 600) {
  const value = typeof data[name] === 'string' ? data[name].trim() : '';
  if (value.length > limit) throw new InputError(name + ' is too long.');
  return value;
}
export function publicationInput(data) {
  if (!Object.hasOwn(pages, data.category)) throw new InputError('Choose a publication category.');
  const title = field(data, 'title');
  if (!title) throw new InputError('Enter a publication title.');
  const doiValue = field(data, 'doi');
  const doi = doiValue.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  if (doi && !/^10\.\d{4,9}\/\S+$/i.test(doi)) throw new InputError('Enter the DOI or its doi.org URL.');
  const doiUrl = doi ? new URL('https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/')).href : '';
  return {
    category: data.category, title, doi, doiUrl,
    authors: field(data, 'authors', 4000),
    venue: field(data, 'venue'),
    status: field(data, 'status'),
    url: link(field(data, 'url', 2000), 'Publication link') || doiUrl,
    coverImage: link(field(data, 'coverImage', 2000), 'Cover image', true),
    coverAlt: field(data, 'coverAlt'),
    coverNote: field(data, 'coverNote'),
    mediaUrl: link(field(data, 'mediaUrl', 2000), 'Media coverage'),
    mediaTitle: field(data, 'mediaTitle'),
    mediaNote: field(data, 'mediaNote'),
    preserveAuthors: data.preserveAuthors === true,
    preserveTitle: data.preserveTitle === true,
  };
}
function renderRow(paper, id, oldHtml) {
  const existingAuthors = oldHtml?.match(/<span class="pub-authors">[\s\S]*?<\/span>/)?.[0];
  const authors = paper.preserveAuthors && existingAuthors
    ? existingAuthors
    : (paper.authors ? '<span class="pub-authors">' + escape(paper.authors) + '</span>' : '');
  const oldTitle = paper.preserveTitle && oldHtml?.match(/<span class="pub-title">([\s\S]*?)<\/span>/)?.[1];
  const title = oldTitle || (paper.url && paper.url !== paper.doiUrl
    ? '<a href="' + escape(paper.url) + '">' + escape(paper.title) + '</a>' : escape(paper.title));
  const lines = [
    '<span class="pub-num">0.</span>',
    '<span class="pub-title">' + title + '</span><br>',
    authors && authors + '<br>',
    paper.venue && '<span class="pub-journal">' + escape(paper.venue) + '</span><br>',
    paper.status && '<span class="pub-status">(' + escape(paper.status.replace(/^\((.*)\)$/, '$1')) + ')</span><br>',
    paper.doi && '<span class="pub-doi">DOI: <a href="' + escape(paper.doiUrl) + '">' + escape(paper.doi) + '</a></span>',
  ].filter(Boolean);
  return '<div class="pub" data-publication-id="' + id + '">\n' + lines.join('\n') + '\n</div>';
}
export function changePublication(html, outputs, action) {
  const lists = Object.fromEntries(Object.keys(pages).map(category => [category, sections(html[category], category)]));
  const sourceCategory = Object.keys(lists).find(category => lists[category].some(row => row.id === action.id));
  if (action.id && !sourceCategory) throw new InputError('This publication was changed. Reload the list.', 409);
  if (action.remove && !sourceCategory) throw new InputError('Select a publication to delete.');
  const source = sourceCategory && lists[sourceCategory];
  const index = source ? source.findIndex(row => row.id === action.id) : -1;
  const original = source?.[index];
  const id = uuid.test(action.id || '') ? action.id : crypto.randomUUID();
  const paper = action.paper;
  const metadata = Array.isArray(outputs.papers) ? [...outputs.papers] : [];
  const metadataIndex = metadata.findIndex(item => item?.id === id);
  if (metadataIndex >= 0) metadata.splice(metadataIndex, 1);
  if (action.remove) {
    source.splice(index, 1);
  } else {
    if (paper.coverImage && !paper.url) throw new InputError('Add a publication link or DOI for the cover to link to.');
    const row = { id, html: renderRow(paper, id, original?.html) };
    if (sourceCategory === paper.category) source[index] = row;
    else {
      if (source) source.splice(index, 1);
      lists[paper.category].unshift(row);
    }
    const { title, url, coverImage, coverAlt, coverNote, mediaUrl, mediaTitle, mediaNote } = paper;
    if (coverImage || mediaUrl) metadata.splice(metadataIndex < 0 ? metadata.length : metadataIndex, 0,
      { id, title, url, coverImage, coverAlt, coverNote, mediaUrl, mediaTitle, mediaNote });
  }
  const changed = {};
  for (const category of new Set([sourceCategory, paper?.category].filter(Boolean))) {
    const rows = lists[category].map((row, index, all) => row.html.replace(numberPattern,
      (_, open, close) => open + (category === 'peer' ? all.length - index : index + 1) + '.' + close));
    let inserted = false;
    changed[pages[category]] = html[category].replace(rowPattern, () => {
      if (inserted) return '';
      inserted = true;
      return rows.join('\n\n');
    });
    if (!inserted) changed[pages[category]] = changed[pages[category]].replace('</body>', rows.join('\n\n') + '\n</body>');
    const stamp = new Intl.DateTimeFormat('en-US', {dateStyle:'long', timeZone:'Asia/Seoul'}).format(new Date());
    changed[pages[category]] = changed[pages[category]].replace(/(<div class="updated">)Last updated:[^<]+/,
      '$1Last updated: ' + stamp);
  }
  const nextOutput = JSON.stringify({ ...outputs, papers: metadata }, null, 2) + '\n';
  if (JSON.stringify(outputs) !== JSON.stringify({ ...outputs, papers: metadata })) changed[outputsPath] = nextOutput;
  return changed;
}
