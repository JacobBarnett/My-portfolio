# The Atlas resume

`resume-atlas.html` is the source for `public/resume-atlas.pdf`, the tailored
resume linked from the Pathfinder Bench at `/atlas`. The PDF is committed because
it is served; this folder exists so the PDF can be changed without rebuilding its
source from a screenshot.

## Rebuilding

```sh
npm run resume:build
```

Edits go in `resume-atlas.html` — never in the PDF.

## Things that are easy to get wrong

**It must stay one page.** There are single-digit pixels of room against the
1,056 px sheet, so any addition has to be paid for by a cut somewhere else.
`build.sh` refuses to publish a two-page result rather than quietly shipping one.

The build is byte-stable: rebuilding from unchanged source reproduces the
committed PDF exactly, so a change in file size means the content changed.

Rewording rarely helps: merging two bullets into one reclaims the margin between
them and nothing more, because the text reflows to the same number of lines. Only
removing enough words to drop a whole line moves the number. To see the number
before spending a build, render the page with a probe that reports the height of
`.page`; treat it as a comparison against the last version that shipped rather
than as an absolute, because the webfont may not have swapped in when it reads.

**Don't pass a page size or margin to Chrome.** The `@page { size: Letter;
margin: 0 }` rule in the HTML owns the sheet. Passing format and margin on the
command line makes Chrome round the box in points and spill a blank second sheet
from a layout that measures as fitting.

**It needs network.** The page pulls Lato from Google Fonts. Offline, the type
falls back, the layout no longer fits, and the result is wrong in a way that is
easy to miss — so `build.sh` checks that Lato is embedded and refuses if it isn't.

## Numbers that go stale

Figures in the resume are quoted from the model, so they drift when the model
changes. The ones to re-check after any change under `src/atlas/`:

- the test count (`npm run test:atlas` prints it)
- the time to the magnet limit, currently 49-73 seconds
- the current drawn for 900 g of thrust, currently 18.3 A against a 23 A rating
- the voltage residual, currently 3.4%, which `independent.node-test.mjs` pins
  with an assertion so it cannot drift quietly
- the joint figures: 6.4:1 off the current rating, 49.0 A of a 49 A rating,
  46 seconds to the magnet limit, and 16.5:1 to hold indefinitely

The resume covers the bench model and the robot joint. It does not mention the
flight mission, which needs the parts list and the still-air against prop-wash
contrast to mean anything, and that is a paragraph rather than a bullet. It is
on the page at /atlas instead.
