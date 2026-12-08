(function buildCleanComp(thisObj) {
    // 1. Lightweight native ScriptUI panel (0% idle CPU/RAM)
    var win = (thisObj instanceof Panel)
        ? thisObj
        : new Window("palette", "CleanComp v1.0", undefined, { resizeable: true });

    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.spacing = 8;
    win.margins = 12;

    // --- SECTION 1: DIAGNOSTICS ---
    win.add("statictext", undefined, "PROJECT DIAGNOSTICS");
    var btnScan = win.add("button", undefined, "1. Scan Project Health");
    var txtReport = win.add("edittext", [0, 0, 260, 145], "Click 'Scan' to analyze project bloat & lag...", {
        multiline: true,
        readonly: true
    });

    // --- SECTION 2: QUICK CLEANUP ---
    win.add("statictext", undefined, "QUICK OPTIMIZERS");
    var btnPurge = win.add("button", undefined, "2. Purge All Memory & Cache");

    // Helper: Recursively check layer properties for heavy expressions
    function countHeavyExpressions(propGroup) {
        var count = 0;
        for (var p = 1; p <= propGroup.numProperties; p++) {
            var prop = propGroup.property(p);
            if (prop.propertyType === PropertyType.PROPERTY) {
                if (prop.canSetExpression && prop.expressionEnabled && prop.expression !== "") {
                    var expr = prop.expression;
                    if (expr.indexOf("sourceRectAtTime") !== -1 ||
                        expr.indexOf("sampleImage") !== -1 ||
                        expr.indexOf("valueAtTime") !== -1) {
                        count++;
                    }
                }
            } else if (prop.propertyType === PropertyType.INDEXED_GROUP || prop.propertyType === PropertyType.NAMED_GROUP) {
                count += countHeavyExpressions(prop);
            }
        }
        return count;
    }

    // Action 1: Full Single-Pass Project Scan
    btnScan.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Project is empty. Open a project to scan.";
            return;
        }

        var totalComps = 0;
        var oversizedCount = 0;
        var unusedCount = 0;
        var duplicateCount = 0;
        var heavyExprCount = 0;
        var footagePaths = {};

        for (var i = 1; i <= proj.numItems; i++) {
            var item = proj.item(i);

            if (item instanceof CompItem) {
                totalComps++;
                for (var l = 1; l <= item.numLayers; l++) {
                    heavyExprCount += countHeavyExpressions(item.layer(l));
                }
            } else if (item instanceof FootageItem && item.mainSource instanceof FileSource) {
                // Check unused footage
                if (item.usedIn.length === 0) {
                    unusedCount++;
                }
                // Check oversized assets (>3000px)
                if (item.width > 3000 || item.height > 3000) {
                    oversizedCount++;
                }
                // Check duplicate file imports
                if (item.file) {
                    var path = item.file.fsName;
                    if (footagePaths[path]) {
                        duplicateCount++;
                    } else {
                        footagePaths[path] = true;
                    }
                }
            }
        }

        txtReport.text =
            "=== CLEANCOMP REPORT ===\n" +
            "Compositions: " + totalComps + "\n" +
            "Unused Footage Items: " + unusedCount + "\n" +
            "Duplicate Imports: " + duplicateCount + "\n" +
            "Oversized Stills (>3K): " + oversizedCount + "\n" +
            "Heavy Expressions: " + heavyExprCount + "\n\n" +
            (unusedCount + duplicateCount + oversizedCount + heavyExprCount === 0
                ? "Status: Project is clean & fast!"
                : "Action Needed: Run Cleanup tools below.");
    };

    // Action 2: Purge Cache
    btnPurge.onClick = function () {
        app.purge(PurgeTarget.ALL_CACHES);
        txtReport.text = "All Memory & Disk Cache purged cleanly!";
    };

    win.layout.layout(true);
    if (win instanceof Window) {
        win.center();
        win.show();
    }
})(this);