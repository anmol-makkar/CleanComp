# CleanComp
# CleanComp for Adobe After Effects

Lightweight, single-view ScriptUI utility panel for Adobe After Effects (`v1.1.0`, MIT License). Built to audit expressions, merge duplicate footage references, freeze/unfreeze expression-driven properties, toggle draft motion blur, and purge caches without heavy extensions.

![CleanComp v1.1 UI](docs/ui-v1.1.png)

![Demo](demo.gif)

## Lightweight Performance Footprint
Built with native ExtendScript / ScriptUI (no heavy CEP browser processes or background daemons):
- **Idle RAM:** ~5–15 MB above base After Effects
- **Active Click Spike:** ~10–40 MB temporary spike during scans/baking
- **Idle CPU / GPU:** 0% (brief single-core CPU burst only while running an action)

## Features (v1.1)

- **Project & Expression Audit (`Scan`)**: Counts active/JS expressions, flags heavy calls (`sourceRectAtTime`, `sampleImage`, `wiggle`, `loopOut`, etc.), and reports duplicate footage references, unused items, empty comps, and `>4K` assets.
- **Searchable, Filterable Log**: Filter scan and action rows live by keyword or category (`All`, `Heavy`, `Warnings`, `Merged/Clean`, `Expr`), with per-row highlight colors on Windows and prefix tags (`[HEAVY]`, `[EXPR]`, `[MERGED]`, `[BAKED]`, `[RESTORED]`, `[REMOVED UNUSED]`) cross-platform.
- **Pinned Action Banner**: Keeps the latest operation status visible above the log while you scroll.
- **Scope Toggle (`Active comp only (Scan & Freeze)`)**: Limits scanning, freezing, and unfreezing to the active composition when checked; reports scope changes in the footer.
- **Freeze & Unfreeze Expressions**: Bakes eligible animated expressions to keyframes via command `2639`, explicitly reports already-disabled/locked/static properties, and stores per-property restore metadata in `layer.comment` (`/*CLEANCOMP_PROPS_V2:...*/`).
- **Clean & Merge Bins**: Swaps duplicate footage layers to a master reference, removes unused footage items, and logs exact `Comp > [index] Layer` locations plus Project bin paths.
- **Draft Mode & Cache Purge**: Temporarily pauses layer motion blur with snapshot restore, and purges memory/disk caches.
- **Copy Log**: Copies the full text report to the clipboard (`pbcopy` on macOS, `clip` on Windows) when script system calls are enabled.

## Installation

1. Copy `src/CleanComp.jsx` into your After Effects `ScriptUI Panels` folder:
   - **Windows**: `C:\Program Files\Adobe\Adobe After Effects <version>\Support Files\Scripts\ScriptUI Panels\`
   - **macOS**: `/Applications/Adobe After Effects <version>/Scripts/ScriptUI Panels/`
2. Restart After Effects and open **Window > CleanComp.jsx** (or run via **File > Scripts > Run Script File...**).

## Notes & Limitations

- **Comments metadata**: `Freeze Expr` / `Unfreeze Expr` writes restore JSON inside `layer.comment`. Avoid workflows that forbid script comments on layers.
- **Clipboard permissions**: `Copy` requires **Edit > Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network** to be enabled.
- **Platform UI**: Row foreground colors render best on Windows ScriptUI; macOS relies primarily on text tags and filtering.
- **Undo support**: Major edits are wrapped in `app.beginUndoGroup` / `app.endUndoGroup`. Always test destructive merges on a backup copy of critical `.aep` files.