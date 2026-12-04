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

**It must stay one page.** The content measures 1,049 px against a 1,056 px sheet,
so there are about seven pixels of room. `build.sh` refuses to publish a two-page
result rather than quietly shipping one.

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
- the voltage residual, currently 3.4%

The resume currently describes only the bench model. It does not mention the
flight mission or the robot-joint findings, both of which are on the page.
