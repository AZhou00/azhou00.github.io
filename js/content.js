const SELF = 'Alan Junzhe Zhou';
const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';

async function load(path, id, render) {
  const target = document.getElementById(id);
  try {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(response.status);
    target.innerHTML = render(await response.text());
  } catch (error) {
    console.error(error);
    target.textContent = `Could not load ${path}.`;
  }
}

// Supports paragraphs, "## " headings, [text](url) links and raw HTML.
function markdown(source) {
  return source
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/^## (.+)$/gm, '\n<h2>$1</h2>\n')
    .trim()
    .split(/\n\s*\n/)
    .map(block => (block.startsWith('<h2>') ? block : `<p>${block}</p>`))
    .join('')
    .replace(/<p>[\s\S]*?(?=<h2>|$)/g, '<div class="quiet">$&</div>'); // each section's paragraphs, see style.css
}

function parseBib(source) {
  return source.split(/^@\w+\{/m).slice(1).map(entry => {
    const field = key => entry.match(new RegExp(`\\b${key}\\s*=\\s*\\{(.*?)\\}`, 's'))?.[1].trim();
    const month = field('month')?.slice(0, 3).toLowerCase();
    return {
      title: field('title'),
      authors: field('author'),
      journal: field('journal') ?? 'Preprint',
      year: Number(field('year')),
      month: month ? MONTHS.indexOf(month) / 3 : 0,
      preview: field('preview'),
      link: field('html') ?? field('url'),
    };
  });
}

function authorList(authors) {
  return authors.split(' and ').map(author => {
    const name = author.split(',').reverse().join(' ').trim();
    return name === SELF ? `<b>${name}</b>` : name;
  }).join(', ');
}

function publications(source) {
  return parseBib(source)
    .sort((a, b) => b.year - a.year || b.month - a.month)
    .map(paper => `
      <article class="paper quiet">
        ${paper.preview ? `<img src="input_image/${paper.preview}" alt="">` : ''}
        <div>
          <h3><a href="${paper.link}" target="_blank" rel="noopener">${paper.title}</a></h3>
          <p class="authors">${authorList(paper.authors)}</p>
          <p class="meta">${paper.journal} (${paper.year})</p>
        </div>
      </article>`)
    .join('');
}

load('input/intro.md', 'intro', markdown);
load('input/papers.bib', 'papers', publications);
