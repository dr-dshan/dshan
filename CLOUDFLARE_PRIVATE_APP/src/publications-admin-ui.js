function client() {
  const endpoint = '/api/publications-admin';
  const form = document.querySelector('form');
  const list = document.querySelector('#publication-list');
  const search = document.querySelector('#search');
  const filter = document.querySelector('#filter');
  const navigation = document.querySelectorAll('[data-management-area]');
  const articleTypes = ['peer','prep'];
  const sections = {
    articles: { label:'Articles', types:articleTypes, initial:'prep' },
    books: { label:'Book Chapters', types:['book'], initial:'book' },
    talks: { label:'Talks & Presentations', types:['invited','seminars','contributed'], initial:'invited' },
  };
  let area = 'articles';
  const status = document.querySelector('#message');
  const remove = document.querySelector('#remove');
  const editorTitle = document.querySelector('#editor-title');
  const listTitle = document.querySelector('#list-title');
  const statusField = form.elements.paperStatus;
  const authorField = form.elements.authors;
  const mediaList = form.querySelector('#media-links');
  const addMedia = form.querySelector('#add-media');
  const mediaTemplate = form.querySelector('#media-link-template');
  const authorControls = form.querySelectorAll('[data-author-mark]');
  const currentCover = document.querySelector('#current-cover');
  const save = form.querySelector('[type="submit"]');
  const reload = document.querySelector('#reload');
  const add = document.querySelector('#add');
  const talkCategories = ['invited','seminars','contributed'];
  const categoryNames = {peer:'Peer-reviewed',prep:'Under Review & In Preparation',book:'Book Chapters',
    invited:'Conference Invited Talks',seminars:'Seminars, Colloquiums, Workshops, and Schools',contributed:'Contributed Talks'};
  const fields = ['category','title','authors','venue','event','organizer','status','doi','url',
    'coverImage','coverAlt','coverNote'];
  let revision;
  let entries = [];
  let selected;
  let busy = false;
  let dirty = false;

  function parse(row) {
    const doc = new DOMParser().parseFromString(row.html,'text/html');
    const text = selector => doc.querySelector(selector)?.textContent.replace(/\s+/g,' ').trim() || '';
    const authorNotation = node => {
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1) return '';
      if (node.tagName === 'BR') return ' ';
      const inner = [...node.childNodes].map(authorNotation).join('');
      return node.matches('b, strong, .me') ? '[[' + inner + ']]' : inner;
    };
    return {...row.extras,id:row.id,category:row.category,title:text('.pub-title'),
      authors:authorNotation(doc.querySelector('.pub-authors') || doc.createElement('span')).replace(/\s+/g,' ').trim(),
      venue:text('.pub-journal,.pub-book,.pub-venue'),event:text('.pub-event'),organizer:text('.pub-org'),
      status:text('.pub-status').replace(/^\((.*)\)$/,'$1') ||
        (row.category === 'peer' ? (/\(accepted\)/i.test(text('.pub-journal')) ? 'Accepted' : 'Published') :
          (row.category === 'prep' ? 'In preparation' : '')),
      doi:text('.pub-doi a'),url:doc.querySelector('.pub-title a')?.getAttribute('href') || ''};
  }
  function syncControls() {
    save.disabled = busy || !revision;
    for (const button of authorControls) button.disabled = busy;
    addMedia.disabled = busy;
    for (const button of mediaList.querySelectorAll('button')) button.disabled = busy;
    remove.disabled = busy || !revision || !selected;
    add.disabled = reload.disabled = busy;
    for (const button of navigation) button.disabled = busy;
    for (const button of list.querySelectorAll('button')) button.disabled = busy;
  }
  function drawList() {
    list.replaceChildren();
    const query = search.value.trim().toLowerCase();
    for (const entry of entries) {
      if (!sections[area].types.includes(entry.category) || (area === 'articles' && filter.value && entry.category !== filter.value)) continue;
      if (query && !(entry.title + ' ' + entry.authors + ' ' + entry.status).toLowerCase().includes(query)) continue;
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = entry.title;
      button.disabled = busy;
      if (entry.id === selected?.id) button.setAttribute('aria-current','true');
      button.addEventListener('click', () => {
        if (!dirty || confirm('Discard the current unsaved edits?')) select(entry);
      });
      const group = document.createElement('small');
      group.textContent = [categoryNames[entry.category], /^published$/i.test(entry.status) ? '' : entry.status].filter(Boolean).join(' · ');
      item.append(button,group);
      list.append(item);
    }
    if (!list.children.length) {
      const item = document.createElement('li');
      item.textContent = 'No matching publications.';
      list.append(item);
    }
  }
  function syncCategory() {
    const category = form.elements.category.value;
    const isTalk = talkCategories.includes(category);
    for (const label of form.querySelectorAll('[data-talk-field]')) label.hidden = !isTalk;
    form.querySelector('#venue-label').textContent = isTalk ? 'Venue and date' :
      (category === 'book' ? 'Book title and citation details' : 'Journal or citation details');
  }
  function appendMedia(item = {}) {
    const row = mediaTemplate.content.firstElementChild.cloneNode(true);
    const outlet = row.querySelector('[data-media-outlet]');
    outlet.value = item.outlet || '';
    row.querySelector('[data-media-url]').value = item.url || '';
    row.querySelector('button').addEventListener('click', () => {
      row.remove();
      dirty = true;
      addMedia.focus();
    });
    mediaList.append(row);
    return outlet;
  }
  function select(entry) {
    selected = entry;
    form.reset();
    mediaList.replaceChildren();
    const media = Array.isArray(entry?.mediaCoverage) ? entry.mediaCoverage :
      (entry?.mediaUrl ? [{url:entry.mediaUrl}] : []);
    for (const item of media) appendMedia(item);
    for (const name of fields) {
      const field = form.elements[name === 'status' ? 'paperStatus' : name];
      field.value = entry?.[name] || (name === 'category' ? sections[area].initial : '');
    }
    const article = area === 'articles';
    form.querySelector('#article-status').hidden = !article;
    statusField.required = article;
    form.querySelector('#entry-category').hidden = area !== 'talks';
    syncCategory();
    const name = area === 'articles' ? 'article' : (area === 'books' ? 'book chapter' : 'talk or presentation');
    editorTitle.textContent = (entry ? 'Edit ' : 'New ') + name;
    add.textContent = 'New ' + name;
    listTitle.textContent = sections[area].label;
    filter.closest('label').hidden = !article;
    for (const button of navigation) button.setAttribute('aria-pressed',String(button.dataset.managementArea === area));
    currentCover.textContent = entry?.coverImage ? 'Current cover · ' + entry.coverImage : '';
    dirty = false;
    drawList();
    syncControls();
  }
  async function request(options) {
    const response = await fetch(endpoint, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'The request failed (HTTP ' + response.status + ').');
    return data;
  }
  async function load() {
    busy = true;
    syncControls();
    try {
      const data = await request();
      revision = data.revision;
      entries = data.rows.map(parse);
      select(undefined);
      status.textContent = entries.length + ' publications loaded.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      syncControls();
    }
  }
  async function publish(deleting) {
    const values = Object.fromEntries(fields.map(name => [name,form.elements[name === 'status' ? 'paperStatus' : name].value]));
    const file = form.elements.coverFile.files[0];
    const body = new FormData();
    const mediaCoverage = [...mediaList.children].map(row => ({
      outlet:row.querySelector('[data-media-outlet]').value, url:row.querySelector('[data-media-url]').value,
    }));
    body.set('publication',JSON.stringify({...values,mediaCoverage,revision,id:selected?.id,remove:deleting,
      preserveAuthors:!!selected && values.authors.trim() === selected.authors,
      preserveTitle:!!selected && values.title.trim() === selected.title && values.url.trim() === selected.url}));
    if (file && !deleting) body.set('coverFile',file);
    busy = true;
    syncControls();
    status.textContent = 'Saving to GitHub…';
    try {
      const result = await request({method:'POST',body,headers:{'X-Publications-Editor':'1'}});
      revision = undefined;
      dirty = false;
      await load();
      status.textContent = 'Saved to GitHub (' + result.commit.slice(0,7) + '). The public page updates after GitHub Pages deploys.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      syncControls();
    }
  }
  for (const button of authorControls) {
    button.addEventListener('click', () => {
      const mark = button.dataset.authorMark;
      let start = authorField.selectionStart;
      let end = authorField.selectionEnd;
      const value = authorField.value;
      if (mark === 'member') {
        if (start === end) {
          status.textContent = 'Select the author’s name first.';
          authorField.focus();
          return;
        }
        const selection = value.slice(start,end);
        if (value.slice(start-2,start) === '[[' && value.slice(end,end+2) === ']]') {
          authorField.setRangeText(selection,start-2,end+2,'select');
        } else if (selection.startsWith('[[') && selection.endsWith(']]')) {
          authorField.setRangeText(selection.slice(2,-2),start,end,'select');
        } else {
          authorField.setRangeText('[[' + selection + ']]',start,end,'select');
        }
      } else {
        if (end === start && (end === 0 || /\s|,/.test(value[end-1]))) {
          status.textContent = 'Select the author’s name or place the cursor immediately after it.';
          authorField.focus();
          return;
        }
        if (value.slice(end-2,end) === ']]') end -= 2;
        let markEnd = end;
        while ('†‡*'.includes(value[markEnd] || ' ')) markEnd++;
        let markStart = end;
        while (markStart > 0 && '†‡*'.includes(value[markStart-1])) markStart--;
        const marks = value.slice(markStart,markEnd);
        const next = marks.includes(mark) ? marks.replaceAll(mark,'') : marks + mark;
        authorField.setRangeText(next,markStart,markEnd,'end');
      }
      dirty = true;
      status.textContent = '';
      authorField.focus();
    });
  }
  addMedia.addEventListener('click', () => {
    dirty = true;
    appendMedia().focus();
  });
  form.addEventListener('input',()=>{dirty=true});
  form.elements.category.addEventListener('change',syncCategory);
  form.addEventListener('submit',event=>{event.preventDefault();if(!busy) publish(false)});
  remove.addEventListener('click',()=>{
    if (!busy && selected && confirm('Remove this publication from the public list?')) publish(true);
  });
  add.addEventListener('click',()=>{if(!dirty || confirm('Discard the current unsaved edits?')) select(undefined)});
  reload.addEventListener('click',()=>{if(!dirty || confirm('Discard the current unsaved edits?')) load()});
  for (const button of navigation) {
    button.addEventListener('click', () => {
      const next = button.dataset.managementArea;
      if (next === area || (dirty && !confirm('Discard the current unsaved edits?'))) return;
      area = next;
      search.value = '';
      filter.value = '';
      select(undefined);
    });
  }
  search.addEventListener('input',drawList);
  filter.addEventListener('change',drawList);
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue=''}});
  load();
}

export function adminHtml(nonce) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Manage Publications | AED Lab</title>
<style nonce="${nonce}">
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;color:#102039;background:#f4f7f9;font:1rem/1.55 system-ui,sans-serif}main{max-width:76rem;margin:auto;padding:clamp(1rem,3vw,2rem)}
h1,h2{font-family:Georgia,serif;line-height:1.2;margin:.4em 0}h1{font-size:clamp(2rem,4vw,3rem)}h2{font-size:1.45rem}a{color:#075675}
.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.45fr);gap:1.25rem;align-items:start}.panel{padding:1rem;background:#fff;border:1px solid #d6e0e6}
.actions{display:flex;align-items:center;flex-wrap:wrap;gap:.55rem}label{display:grid;gap:.25rem;margin:.55rem 0;font-weight:600}input,select,textarea,button{font:inherit}
input,select,textarea{width:100%;padding:.45rem .55rem;border:1px solid #8fa2af;border-radius:2px;color:inherit;background:#fff}textarea{min-height:4.75rem}
button{cursor:pointer;border:1px solid #8399a5;padding:.45rem .65rem;background:#fff;color:#132f43;border-radius:2px}button:disabled{opacity:.55;cursor:default}
button[type=submit]{background:#075675;color:#fff;border-color:#075675}#remove{color:#8a2434}#publication-list{list-style:none;padding:0;margin:.8rem 0 0;max-height:38rem;overflow:auto}
#publication-list li{padding:.55rem 0;border-top:1px solid #d6e0e6}#publication-list button{display:block;width:100%;text-align:left;border:0;padding:.3rem;line-height:1.35}#publication-list button[aria-current]{background:#eaf2f6}
small,#current-cover{display:block;color:#425d70;overflow-wrap:anywhere}fieldset{border:1px solid #d6e0e6;margin:1rem 0;padding:.5rem .75rem}legend{font-weight:600}
.management-nav{margin:.8rem 0 1rem}.management-nav button[aria-pressed=true]{border-color:#075675;background:#eaf2f6;font-weight:600}.media-link{padding:.45rem 0 .75rem;border-bottom:1px solid #d6e0e6;margin:0 0 .65rem}#message{min-height:1.6em} :focus-visible{outline:2px solid #188294;outline-offset:2px}@media(max-width:720px){.layout{grid-template-columns:1fr}#publication-list{max-height:15rem}}
</style></head><body><main>
<a href="https://dshanlab.org/publications.html">Back to Research Outputs</a><h1>Manage Publications</h1>
<nav class="actions management-nav" aria-label="Manage research outputs">
<button type="button" data-management-area="articles" aria-pressed="true">Articles</button>
<button type="button" data-management-area="books" aria-pressed="false">Book Chapters</button>
<button type="button" data-management-area="talks" aria-pressed="false">Talks &amp; Presentations</button>
</nav>
<p id="message" role="status" aria-live="polite">Loading publications…</p>
<div class="layout">
<section class="panel" aria-labelledby="list-title"><h2 id="list-title">Publications</h2>
<div class="actions"><button id="add" type="button">New publication</button><button id="reload" type="button">Reload list</button></div>
<label>Search<input id="search" type="search"></label>
<label>Category<select id="filter"><option value="">All publications</option><option value="peer">Peer-reviewed</option><option value="prep">Under Review &amp; In Preparation</option></select></label>
<ul id="publication-list"></ul></section>
<section class="panel" aria-labelledby="editor-title"><h2 id="editor-title">New publication</h2>
<form>
<label id="entry-category" hidden>Presentation type<select name="category"><option value="peer">Peer-reviewed</option><option value="prep">Under Review &amp; In Preparation</option><option value="book">Book Chapters</option><optgroup label="Talks &amp; Presentations"><option value="invited">Conference Invited Talks</option><option value="seminars">Seminars, Colloquiums, Workshops, and Schools</option><option value="contributed">Contributed Talks</option></optgroup></select></label>
<label>Title<input name="title" required maxlength="600"></label>
<label>Authors<textarea name="authors" maxlength="4000" aria-describedby="author-format-help"></textarea></label>
<div class="actions" role="group" aria-label="Author formatting">
<button type="button" data-author-mark="member"><b>Lab member</b></button>
<button type="button" data-author-mark="†">† First author</button>
<button type="button" data-author-mark="*">* Corresponding author</button>
</div>
<small id="author-format-help">Select a name to mark it. [[Name]] appears in bold. † and * appear as superscripts.</small>
<label data-talk-field hidden>Event<input name="event" maxlength="600"></label>
<label><span id="venue-label">Journal or citation details</span><input name="venue" maxlength="600"></label>
<label data-talk-field hidden>Organizer<input name="organizer" maxlength="600"></label>
<label id="article-status">Status<input name="paperStatus" list="statuses" maxlength="600" required></label>
<datalist id="statuses"><option value="In preparation"><option value="Submitted"><option value="Under review"><option value="In revision"><option value="Accepted"><option value="Published"></datalist>
<label>DOI<input name="doi" maxlength="600"></label>
<label>Publication link<input name="url" type="url" maxlength="2000"></label>
<fieldset><legend>Cover Image (optional)</legend>
<label>Upload cover image<input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp"></label>
<small>JPG, PNG, or WebP · up to 4 MB. A DOI or publication link is required for a cover.</small>
<label>Cover image path or URL<input name="coverImage" maxlength="2000"></label><small id="current-cover"></small>
<label>Image description<input name="coverAlt" maxlength="600"></label>
<label>Cover note<input name="coverNote" maxlength="600" placeholder="Inside Cover · Journal name"></label>
</fieldset>
<fieldset><legend>Media Coverage (optional)</legend>
<div id="media-links"></div>
<button id="add-media" type="button">Add media link</button>
<template id="media-link-template">
  <div class="media-link">
    <label>Media outlet<input data-media-outlet maxlength="160"></label>
    <label>Article URL<input data-media-url type="url" maxlength="2000"></label>
    <button type="button">Remove link</button>
  </div>
</template>
</fieldset>
<div class="actions"><button type="submit" disabled>Save and publish</button><button id="remove" type="button" disabled>Remove publication</button></div>
</form></section></div></main><script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}

