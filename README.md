# naturephotopoetry

A static version of the blog: 31 poems, their photographs, and the About page. No database, no plugins, no ads. `npm run build` writes the finished site to `dist`, which any web host can serve.

## Publishing

Push to the `main` branch on GitHub. `.github/workflows/deploy.yml` builds the site and publishes it to https://advaitapatil.github.io/naturephotopoetry/ a few minutes later. In the repository, Settings > Pages > Source must be set to "GitHub Actions" (once).

If the address changes, edit `url` in `site.config.mjs`.

To look at it on your own computer (Node 20.9 or newer): `npm install`, then `npm run preview`, then open http://localhost:3000

Poem addresses are the same as on WordPress (`/2025/07/04/amplitudes/`), so only the domain part of old links changes.

## Adding a poem

Put the photo in `photos/`, then add a file to `content/`. The file name becomes the address.

    ---
    title: Amplitudes
    date: 2025-07-04
    photo: amplitudes.jpg
    alt: A still mountain lake reflecting a pine forest at dusk
    place: Optional, shown beside the date
    tags: optional, separated by commas
    ---
    First line
    second line

    A blank line starts a new stanza.
    *Asterisks* make italics, and starting a line with spaces indents it.

Commit and push. Page colours, image sizes and search are all generated.

## Poems with their own page design

Two poems have a special layout, set by a `layout:` line in the poem's header: `count` (Pseudorandom Dimensions) and `gaze` (Tenacity). They are defined in `build.mjs` and at the end of `src/style.css`, with pictures in `layouts/`. Delete the `layout:` line to return a poem to the normal page.

## Where things are

- `content/` poems, `photos/` photographs
- `site.config.mjs` title, tagline, About text, address
- `src/style.css` the design, `src/site.js` search and arrow keys
- `build.mjs` the generator

Fonts are Oswald, Karla and Alegreya, included in `fonts/` under the SIL Open Font License.

`photos/` holds the full-resolution originals. They are in the repository but not on the website. The build makes web versions up to 3840 px wide, with camera and location data removed.
