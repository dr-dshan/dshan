(() => {
  const highlights = document.querySelector(".output-highlights");
  if (!highlights) return;

  function webUrl(value) {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
      const url = new URL(value, document.baseURI);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function renderItem(item, withImage) {
    if (!item || typeof item.title !== "string" || !item.title.trim()) return null;
    const href = webUrl(item.url);
    const imageUrl = webUrl(item.image);
    if (!href || (withImage && (!imageUrl || typeof item.alt !== "string" || !item.alt.trim()))) return null;

    const row = document.createElement("li");
    const link = document.createElement("a");
    link.href = href;
    link.textContent = item.title;

    if (withImage) {
      row.className = "output-card";
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = item.alt;
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", () => image.remove(), { once: true });
      const title = document.createElement("h3");
      title.append(link);
      row.append(image, title);
    } else {
      row.append(link);
    }

    if (typeof item.note === "string" && item.note.trim()) {
      const note = document.createElement("p");
      note.textContent = item.note;
      row.append(note);
    }
    return row;
  }

  fetch("./data/research-outputs.json")
    .then(response => {
      if (!response.ok) throw new Error("Research Outputs data unavailable");
      return response.json();
    })
    .then(data => {
      const papers = Array.isArray(data?.papers) ? data.papers : [];
      const covers = [];
      const press = [];
      for (const paper of papers) {
        if (!paper || typeof paper.title !== "string" || !paper.title.trim()) continue;
        if (paper.coverImage) {
          const alt = typeof paper.coverAlt === "string" && paper.coverAlt.trim();
          covers.push({
            title: paper.title,
            url: paper.url,
            image: paper.coverImage,
            alt: alt || "Journal cover for " + paper.title,
            note: paper.coverNote
          });
        }
        if (paper.mediaUrl) {
          const title = typeof paper.mediaTitle === "string" && paper.mediaTitle.trim();
          press.push({ title: title || paper.title, url: paper.mediaUrl, note: paper.mediaNote });
        }
      }
      const additions = { covers, press };

      for (const section of highlights.querySelectorAll("[data-output-group]")) {
        const group = section.dataset.outputGroup;
        const existing = Array.isArray(data?.[group]) ? data[group] : [];
        const items = [...existing, ...(additions[group] || [])];
        const rows = items.map(item => renderItem(item, group !== "press")).filter(Boolean);
        if (!rows.length) continue;
        section.querySelector("ul").append(...rows);
        section.hidden = false;
        highlights.hidden = false;
      }
    })
    .catch(error => console.warn(error));
})();
