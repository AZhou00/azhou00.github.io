# Alan Junzhe Zhou - personal website

Plain HTML, CSS and JavaScript, with no build step and no dependencies.

| To change | Edit |
| --- | --- |
| Name, titles, links | `index.html` |
| Bio | `input/intro.md` (paragraphs, `##` headings, links, raw HTML; `<img class="photo">` floats right, add `left` for left) |
| Publications | `input/papers.bib` (`preview` names a file in `input_image/`) |
| CV | `input_pdf/AlanZhouCV.pdf` |
| Look | `style.css` |
| Background animation and its default settings | `js/background.js` |
| Sliders behind the wrench in the footer | `js/tune.js` |

After changing `style.css` or a script, raise the `?v=` number after its name in `index.html`, so that a browser
does not mix its saved copy with the new page.

Preview locally with `python -m http.server 8000`, then open `http://localhost:8000`.
