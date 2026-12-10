const talksPath = 'Publications/Talks/presentations.html';
export const talkCategories = ['invited', 'seminars', 'contributed'];
export const pages = {
  peer: 'Publications/Peerreviewed/publication.html',
  prep: 'Publications/inpreparation/preparation_and_submitted.html',
  book: 'Publications/book chapter/book_chapters.html',
  invited: talksPath,
  seminars: talksPath,
  contributed: talksPath,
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
function talkBounds(html, category) {
  const start = html.indexOf('<div class="section-title" id="' + category + '">');
  if (start < 0) throw new Error('Missing presentation section: ' + category);
  const tail = html.slice(start + 1);
  const nextSection = tail.indexOf('<div class="section-title" id="');
  const end = nextSection >= 0 ? nextSection : tail.indexOf('</body>');
  if (end < 0) throw new Error('Unclosed presentation section: ' + category);
  return [start, start + 1 + end];
}
export function sections(html, category) {
  const block = talkCategories.includes(category) ? html.slice(...talkBounds(html, category)) : html;
  return [...block.matchAll(rowPattern)].map((match, index) => ({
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
function parseMedia(data) {
  const rows = Array.isArray(data.mediaCoverage)
    ? data.mediaCoverage : [{url:data.mediaUrl}];
  const result = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const outlet = field(row, 'outlet', 160);
    const raw = field(row, 'url', 2000);
    if (!raw) {
      if (outlet) throw new InputError('Enter the article URL for ' + outlet + '.');
      continue;
    }
    const url = link(raw, 'Media coverage');
    if (!result.has(url)) result.set(url, {url, outlet:outlet || new URL(url).hostname.replace(/^www\./i, '')});
  }
  return [...result.values()];
}
export function publicationInput(data) {
  if (!Object.hasOwn(pages, data.category)) throw new InputError('Choose a publication category.');
  const title = field(data, 'title');
  if (!title) throw new InputError('Enter a publication title.');
  const doiValue = field(data, 'doi');
  const doi = doiValue.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  if (doi && !/^10\.\d{4,9}\/\S+$/i.test(doi)) throw new InputError('Enter the DOI or its doi.org URL.');
  const doiUrl = doi ? new URL('https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/')).href : '';
  const isArticle = ['peer', 'prep'].includes(data.category);
  const status = field(data, 'status').replace(/^\((.*)\)$/, '$1').trim();
  if (isArticle && !status) throw new InputError('Choose an article status.');
  const published = /^(?:publish(?:ed)?|online published|published online)$/i.test(status);
  const accepted = /^accepted(?: for publication)?$/i.test(status);
  const category = isArticle ? (published || accepted ? 'peer' : 'prep') : data.category;
  return {
    category, title, doi, doiUrl,
    authors: field(data, 'authors', 4000),
    venue: field(data, 'venue'),
    event: field(data, 'event'),
    organizer: field(data, 'organizer'),
    status: isArticle && !published ? status : '',
    url: link(field(data, 'url', 2000), 'Publication link') || doiUrl,
    coverImage: link(field(data, 'coverImage', 2000), 'Cover image', true),
    coverAlt: field(data, 'coverAlt'),
    coverNote: field(data, 'coverNote'),
    mediaCoverage: parseMedia(data),
    preserveAuthors: data.preserveAuthors === true,
    preserveTitle: data.preserveTitle === true,
  };
}
function renderAuthorText(text) {
  const superscripts = value => escape(value).replace(/[†‡*]+/g, marks => '<sup>' + marks + '</sup>');
  let html = '';
  let end = 0;
  for (const match of text.matchAll(/\[\[([^\[\]\n]+)\]\]/g)) {
    html += superscripts(text.slice(end, match.index)) + '<b class="me">' + superscripts(match[1]) + '</b>';
    end = match.index + match[0].length;
  }
  return html + superscripts(text.slice(end));
}
function renderRow(paper, id, oldHtml) {
  const existingAuthors = oldHtml?.match(/<span class="pub-authors">[\s\S]*?<\/span>/)?.[0];
  const authors = paper.preserveAuthors && existingAuthors
    ? existingAuthors
    : (paper.authors ? '<span class="pub-authors">' + renderAuthorText(paper.authors) + '</span>' : '');
  const oldTitle = paper.preserveTitle && oldHtml?.match(/<span class="pub-title">([\s\S]*?)<\/span>/)?.[1];
  const title = oldTitle || (paper.url && paper.url !== paper.doiUrl
    ? '<a href="' + escape(paper.url) + '">' + escape(paper.title) + '</a>' : escape(paper.title));
  const isTalk = talkCategories.includes(paper.category);
  const venueClass = isTalk ? 'pub-venue' : (paper.category === 'book' ? 'pub-book' : 'pub-journal');
  const lines = [
    '<span class="pub-num">0.</span>',
    '<span class="pub-title">' + title + '</span><br>',
    authors && authors + '<br>',
    isTalk && paper.event && '<span class="pub-event">' + escape(paper.event) + '</span><br>',
    paper.venue && '<span class="' + venueClass + '">' + escape(paper.venue) + '</span><br>',
    isTalk && paper.organizer && '<span class="pub-org">' + escape(paper.organizer) + '</span><br>',
    paper.status && '<span class="pub-status">(' + escape(paper.status.replace(/^\((.*)\)$/, '$1')) + ')</span><br>',
    paper.doi && '<span class="pub-doi">DOI: <a href="' + escape(paper.doiUrl) + '" target="_blank" rel="noopener noreferrer">' + escape(paper.doi) + '</a></span>',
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
  const stored = Array.isArray(outputs.papers) ? outputs.papers : [];
  const belongsToPaper = item => item?.id === id || item?.publicationId === id;
  const metadataIndex = stored.findIndex(belongsToPaper);
  const metadata = stored.filter(item => !belongsToPaper(item));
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
    const { title, url, coverImage, coverAlt, coverNote, mediaCoverage } = paper;
    const toPublicMedia = item => item ? {mediaUrl:item.url, mediaTitle:item.outlet, mediaNote:item.url} : {};
    if (coverImage || mediaCoverage.length) {
      const [first, ...rest] = mediaCoverage;
      const primary = {id,title,url,coverImage,coverAlt,coverNote,mediaCoverage,...toPublicMedia(first)};
      // Additional records keep compatibility with the public site's one-link-per-record renderer.
      const additional = rest.map(item => ({publicationId:id,title,...toPublicMedia(item)}));
      metadata.splice(metadataIndex < 0 ? metadata.length : metadataIndex,0,primary,...additional);
    }
  }
  const changed = {};
  for (const category of new Set([sourceCategory, paper?.category].filter(Boolean))) {
    const rows = lists[category].map((row, index, all) => row.html.replace(numberPattern,
      (_, open, close) => open + (['peer', 'book'].includes(category) ? all.length - index : index + 1) + '.' + close));
    const path = pages[category];
    const page = changed[path] ?? html[category];
    const isTalk = talkCategories.includes(category);
    const [start, end] = isTalk ? talkBounds(page, category) : [0, page.length];
    let inserted = false;
    let block = page.slice(start, end).replace(rowPattern, () => {
      if (inserted) return '';
      inserted = true;
      return rows.join('\n\n');
    });
    if (isTalk) {
      if (!inserted && rows.length) block = block.replace('<div class="pub-list">', '<div class="pub-list">\n' + rows.join('\n\n'));
      block = block.replace(/(<span class="section-count">)\(\d+\)(<\/span>)/,
        (_, open, close) => open + '(' + rows.length + ')' + close);
    } else if (!inserted && rows.length) {
      block = block.replace('</body>', rows.join('\n\n') + '\n</body>');
    }
    block = block.replace(/(<span class="pub-doi">[^<]*<a\b)([^>]*)(>)/g,
      (tag, open, attrs, close) => /\btarget\s*=/.test(attrs)
        ? tag : open + attrs + ' target="_blank" rel="noopener noreferrer"' + close);
    changed[path] = page.slice(0, start) + block + page.slice(end);
    const stamp = new Intl.DateTimeFormat('en-US', {dateStyle:'long', timeZone:'Asia/Seoul'}).format(new Date());
    changed[pages[category]] = changed[pages[category]].replace(/(<div class="updated">)Last updated:[^<]+/,
      '$1Last updated: ' + stamp);
  }
  const nextOutput = JSON.stringify({ ...outputs, papers: metadata }, null, 2) + '\n';
  if (JSON.stringify(outputs) !== JSON.stringify({ ...outputs, papers: metadata })) changed[outputsPath] = nextOutput;
  return changed;
}
