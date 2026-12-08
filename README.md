# CleanComp
\# CleanComp for Adobe After Effects

A lightweight, dockable ScriptUI panel to clean messy After Effects projects and speed up timeline playback without heavy background plugin overhead.

![CleanComp Demo](demo.gif)

## Features
- **1. Scan Project:** Finds unused items, duplicate imports, >4K footage, and heavy expressions.
- **2. Clean & Merge:** Merges duplicate footage and removes unused items inside the **AE Project panel only** (never deletes files on your hard drive).
- **3. Draft Mode:** Pauses motion blur across all comps and pre-comps for smooth scrubbing, then restores your original settings in one click.
- **4. Freeze / Unfreeze Expressions:** Bakes heavy expressions (`sourceRectAtTime`, `sampleImage`, `valueAtTime`) into keyframes for faster previews and backs up the code in layer comments so you can restore it anytime.
- **5. Purge All Memory & Cache:** Clears AE memory and disk caches immediately.

## Lightweight Performance Footprint
Built with native ExtendScript / ScriptUI (no heavy CEP browser processes or background daemons):
- **Idle RAM:** ~5–15 MB above base After Effects
- **Active Click Spike:** ~10–40 MB temporary spike during scans/baking
- **Idle CPU / GPU:** 0% (brief single-core CPU burst only while running an action)

## Install
1. Download `CleanComp.jsx` from [Releases](../../releases/latest).
2. Drop it into your After Effects **ScriptUI Panels** folder:
   - **Windows:** `C:\Program Files\Adobe\Adobe After Effects <version>\Support Files\Scripts\ScriptUI Panels\`
   - **macOS:** `/Applications/Adobe After Effects <version>/Scripts/ScriptUI Panels/`
3. Restart After Effects and open **Window → CleanComp.jsx**.

## Notes
- **Disk Safe:** Only edits references in the After Effects Project panel; local files stay untouched.
- **Compatibility:** After Effects 2024–2026 (Windows & macOS).

## License
MIT
