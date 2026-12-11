# The Figma design, kept for reference

The site's design is the Figma file **Coloma Bible Church** by Josh Stanton
(<https://www.figma.com/design/2IT4Lc1iTPImJCnFQwWJWo>). This folder keeps pictures of it in the
repository, so the site can be compared with the design without opening Figma, and so we can see
how the design changed over time (each export is a commit).

Nothing here is part of the website: the site doesn't serve `design/`, and the build doesn't read
it.

What's here, once exported:

- `frames/<frame-name>.png`: every top-level frame on Page 1 (Homepage, About, Watch, Resources,
  Contact, the mobile frames, Desktop Scroll State, Web Style Guide, …) at 1x.
- `frames/web-style-guide@2x.png`: the Web Style Guide again at 2x, for its small print.
- `logo/cbc-logo-navy.svg` and `logo/cbc-logo-white.svg`: the logo, "CBC Logo Vector".
- `manifest.json`: which Figma layer each file is (node ids, names, sizes), and when it was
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
design/figma` and commit the changes with a message saying what changed in the design.

## Putting the exported logo on the site

The site shows `public/logo/cbc-logo-navy.svg` and `public/logo/cbc-logo-white.svg` (through
`src/components/Logo/Logo.tsx`: the header, the phone menu, the footer, and the admin's sign-in
page). Until the logo is exported they are stand-ins: the church's name in text. After an export:

1. Copy the two files over the stand-ins:

   ```sh
   cp design/figma/logo/cbc-logo-navy.svg design/figma/logo/cbc-logo-white.svg public/logo/
   ```

2. If the logo isn't 200 × 48 like the stand-in, set `LOGO_WIDTH` and `LOGO_HEIGHT` in
   `src/components/Logo/Logo.tsx` to the `viewBox` of the new SVGs, so the page keeps room for it
   before it loads. The header shows it 36px tall and the footer 48px. The header's pill should
   come out about 646px wide, as in the design's Desktop Scroll State frame; it widens to fit
   if the logo and links need more.
3. Make the browser-tab icon (`public/favicon.svg`, and `public/favicon.ico` from it) and the
   picture shared links show (`public/og-image.png`, 1200 × 630) from the logo too, if Josh
   hasn't drawn those separately.
4. Look at the header over a hero and scrolled, the phone menu, the footer, and `/admin`'s sign-in
   page.

## Comparing the site with the design

Open a frame's PNG beside the page in a browser window of the same width: 1440px for the desktop
frames. `manifest.json` gives each frame's size.
