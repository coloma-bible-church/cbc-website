# The Figma design, kept for reference

The site's design is the Figma file **Coloma Bible Church** by Josh Stanton
(<https://www.figma.com/design/2IT4Lc1iTPImJCnFQwWJWo>). This folder holds exports of it, so the
site can be compared with the design without opening Figma.

The frame pictures stay on your computer, not in git: they contain Adobe Stock previews with
watermarks, and the repository may become public (`design/figma/frames/` is in `.gitignore`).
Anyone with a `FIGMA_TOKEN` can export them again. The logo, the icons and `manifest.json` are
committed.

Nothing here is part of the website: the site doesn't serve `design/`, and the build doesn't read
it.

What's here, once exported:

- `frames/<frame-name>.png` (local only): every top-level frame on Page 1 (Homepage, About, Watch, Resources,
  Contact, the mobile frames, Desktop Scroll State, Web Style Guide, …) at 1x.
- `frames/web-style-guide@2x.png` (local only): the Web Style Guide again at 2x, for its small print.
- `logo/cbc-logo-navy.svg` and `logo/cbc-logo-white.svg`: the logo, "CBC Logo Vector" (committed).
- `make-icons.mjs`: makes the site's icons from the logo (see below).
- `icons/*.svg` and `icons/manifest.json` (committed): Josh's icons (menu, search, arrows, chevrons,
  plus, the bulletin and the play button) as drawn, taken from an SVG export of the page rather than
  by `export.mjs`, and for each its Figma layer, where the design uses it and what on the site it
  replaces. The site draws them from `src/components/Icons/`, without the fixed colors, so a change
  to one goes there too; where the design draws one icon a few slightly different ways (the
  chevrons, the link arrow), the site uses one of them everywhere. The play button's aren't used
  yet: `SermonPlayButton` still draws its own.
- `manifest.json` (committed): which Figma layer each file is (node ids, names, sizes), and when it was
  exported.

## Exporting

You need a Figma personal access token from an account that can view the file: in Figma, **Settings
→ Security → Personal access tokens → Generate new token**, with **File content: Read-only**. Put
it in the `.env` file at the repository's root (never committed):

```sh
FIGMA_TOKEN=figd_…
```

or set `FIGMA_TOKEN` in the environment for one run. A git worktree also finds the main
checkout's `.env`. The script sends the token only to `api.figma.com`, never prints it, and
downloads the rendered images without it.

Then, from the repository's root:

```sh
node design/figma/export.mjs --dry-run   # list what it would save
node design/figma/export.mjs             # save it all
node design/figma/export.mjs --only logo # just the logo
node design/figma/export.mjs --help      # every option
```

It overwrites the files from the last export, removes those of frames that are no longer in the
design, and rewrites `manifest.json`. If Figma can't render a frame (one too big at 2x, say), it
says so, keeps the old picture and marks it `"stale"` in the manifest. Look over `git diff --stat
design/figma` and commit the changes (the logo and manifest) with a message saying what changed
in the design.

## Putting the exported logo on the site

The site shows `public/logo/cbc-logo-navy.svg` and `public/logo/cbc-logo-white.svg` (through
`src/components/Logo/Logo.tsx`: the header, the phone menu, the footer, and the admin's sign-in
page). After a new export:

1. Copy the two files over the old ones:

   ```sh
   cp design/figma/logo/cbc-logo-navy.svg design/figma/logo/cbc-logo-white.svg public/logo/
   ```

2. If the logo's shape changed, set `LOGO_WIDTH` and `LOGO_HEIGHT` in
   `src/components/Logo/Logo.tsx` to the `viewBox` of the new SVGs (now 807 x 664), so the page
   keeps room for it before it loads. The sizes it's drawn at are in `src/Header/Component.client.tsx`
   (94 x 78 at the top of a page, 70 x 58 in the scrolled pill), `src/Header/MobileMenu.tsx` and
   `src/Footer/FooterContent.tsx` (107 x 87, and 93 x 76 on a phone).
3. Make the icons from it, from the repository's root:

   ```sh
   node design/figma/make-icons.mjs
   ```

   This writes `public/favicon.svg` and `public/favicon.ico` (16, 32 and 48px) and the admin's
   small mark `public/logo/cbc-mark-*.svg`, all the cross and Bible without the lettering;
   `public/apple-touch-icon.png` (180 x 180, white on navy); and `public/og-image.png`
   (1200 x 630, the white logo on navy, which shared links show). It takes the mark from the
   first two shapes of the logo SVG, so if Josh reorders the layers, check the result.

4. Look at the header over a hero and scrolled, the phone menu, the footer, and `/admin`'s sign-in
   page.

## Comparing the site with the design

Open a frame's PNG beside the page in a browser window of the same width: 1440px for the desktop
frames. `manifest.json` gives each frame's size.

`compare.mjs` puts a frame and a full-page screenshot of the site side by side, at the frame's
width, so you can look down both together. Take the screenshot at the frame's width (1440, or 390
for the 393-wide phone frames) and write the result outside the repository: like the frames, it
holds the design's stock photos.

```sh
node design/figma/compare.mjs homepage home-1440.png ../compare.png
node design/figma/compare.mjs home-mobile home-390.png ../compare.png --from 1200 --to 2700
```

`--from` and `--to` pick rows, in the frame's pixels, to look at one band closely. The Homepage
frame was exported at 0.54 (Figma's 16384-pixel limit), and the script scales it back to 1440.
