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
    var txtReport = win.add("edittext", [0, 0, 280, 175], "Click 'Scan' to check your AE project...", {
        multiline: true,
        readonly: true,
        scrollable: true
    });

    // --- SECTION 2: ONE-CLICK OPTIMIZERS ---
    win.add("statictext", undefined, "ONE-CLICK OPTIMIZERS");
    var btnClean = win.add("button", undefined, "2. Clean Unused & Merge Duplicates");
    var btnDraft = win.add("button", undefined, "3. Toggle Smart Draft Mode (OFF)");
    var btnPurge = win.add("button", undefined, "4. Purge All Memory & Cache");

    var isDraftActive = false;

    // Helper 1: Get Project Panel folder location
    function getProjectFolder(item) {
        var parts = [];
        var parent = item.parentFolder;
        while (parent && parent.name !== "Root") {
            parts.unshift(parent.name);
            parent = parent.parentFolder;
        }
        return parts.length > 0 ? parts.join(" > ") : "Project Root";
    }

    // Helper 2: Get list of Composition names where an asset is placed
    function getUsedComps(item) {
        if (!item.usedIn || item.usedIn.length === 0) {
            return "Folder: " + getProjectFolder(item);
        }
        var names = [];
        for (var c = 0; c < item.usedIn.length; c++) {
            names.push(item.usedIn[c].name);
        }
        return "Comp: " + names.join(", ");
    }

    // Helper 3: Protects multi-layer PSD/AI layers from false duplicate matches
    function getSafeFootageKey(item) {
        if (!item.file) return null;
        return item.file.fsName + "::" + item.name;
    }

    // Helper 4: Find heavy expressions & show Comp > Layer > Property
    function findHeavyExpressions(propGroup, compName, layerName, issueList) {
        for (var p = 1; p <= propGroup.numProperties; p++) {
            var prop = propGroup.property(p);
            if (prop.propertyType === PropertyType.PROPERTY) {
                if (prop.canSetExpression && prop.expressionEnabled && prop.expression !== "") {
                    var expr = prop.expression;
                    if (expr.indexOf("sourceRectAtTime") !== -1 ||
                        expr.indexOf("sampleImage") !== -1 ||
                        expr.indexOf("valueAtTime") !== -1) {
                        issueList.push("• " + compName + " > " + layerName + " > " + prop.name);
                    }
                }
            } else if (prop.propertyType === PropertyType.INDEXED_GROUP || prop.propertyType === PropertyType.NAMED_GROUP) {
                findHeavyExpressions(prop, compName, layerName, issueList);
            }
        }
    }

    // Action 1: Clean, AE-Only Project Scan
    btnScan.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Project is empty. Open a project to scan.";
            return;
        }

        var totalComps = 0;
        var unusedList = [];
        var duplicateList = [];
        var oversizedList = [];
        var heavyExprList = [];
        var footageKeys = {};

        for (var i = 1; i <= proj.numItems; i++) {
            var item = proj.item(i);

            if (item instanceof CompItem) {
                totalComps++;
                for (var l = 1; l <= item.numLayers; l++) {
                    var layer = item.layer(l);
                    findHeavyExpressions(layer, item.name, layer.name, heavyExprList);
                }
            } else if (item instanceof FootageItem && item.mainSource instanceof FileSource) {
                if (item.usedIn.length === 0) {
                    unusedList.push("• " + item.name + " (" + getProjectFolder(item) + ")");
                }
                if (item.width > 3000 || item.height > 3000) {
                    oversizedList.push("• " + item.name + " [" + item.width + "x" + item.height + "] -> " + getUsedComps(item));
                }
                var safeKey = getSafeFootageKey(item);
                if (safeKey) {
                    if (footageKeys[safeKey]) {
                        duplicateList.push("• " + item.name + " -> " + getUsedComps(item));
                    } else {
                        footageKeys[safeKey] = true;
                    }
                }
            }
        }

        var totalIssues = unusedList.length + duplicateList.length + oversizedList.length + heavyExprList.length;

        var report = "=== CLEANCOMP REPORT ===\n";
        report += "Comps: " + totalComps + " | Issues: " + totalIssues + "\n\n";

        if (unusedList.length > 0) {
            report += "[UNUSED IN PROJECT: " + unusedList.length + "]\n" + unusedList.join("\n") + "\n\n";
        }
        if (duplicateList.length > 0) {
            report += "[DUPLICATES: " + duplicateList.length + "]\n" + duplicateList.join("\n") + "\n\n";
        }
        if (oversizedList.length > 0) {
            report += "[OVERSIZED >3K: " + oversizedList.length + "]\n" + oversizedList.join("\n") + "\n\n";
        }
        if (heavyExprList.length > 0) {
            report += "[HEAVY EXPRESSIONS: " + heavyExprList.length + "]\n" + heavyExprList.join("\n") + "\n\n";
        }

        if (totalIssues === 0) {
            report += "Status: Clean & Optimized!";
        }

        txtReport.text = report;
    };

    // Action 2: Consolidate Duplicate Footage & Remove Unused Items
    btnClean.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Nothing to clean—project is empty.";
            return;
        }

        app.beginUndoGroup("CleanComp: Optimize Project Items");

        var masterFiles = {};
        var mergedCount = 0;
        var removedCount = 0;

        for (var i = proj.numItems; i >= 1; i--) {
            var item = proj.item(i);
            if (item instanceof FootageItem && item.mainSource instanceof FileSource) {
                var safeKey = getSafeFootageKey(item);
                if (safeKey) {
                    if (!masterFiles[safeKey]) {
                        masterFiles[safeKey] = item;
                    } else {
                        var masterItem = masterFiles[safeKey];
                        var compsUsingDup = item.usedIn;
                        for (var c = 0; c < compsUsingDup.length; c++) {
                            var comp = compsUsingDup[c];
                            for (var l = 1; l <= comp.numLayers; l++) {
                                if (comp.layer(l).source === item) {
                                    comp.layer(l).replaceSource(masterItem, false);
                                }
                            }
                        }
                        item.remove();
                        mergedCount++;
                    }
                }
            }
        }

        for (var j = proj.numItems; j >= 1; j--) {
            var checkItem = proj.item(j);
            if (checkItem instanceof FootageItem && checkItem.usedIn.length === 0) {
                checkItem.remove();
                removedCount++;
            }
        }

        app.endUndoGroup();

        txtReport.text =
            "=== CLEANUP COMPLETE ===\n" +
            "Duplicates Merged: " + mergedCount + "\n" +
            "Unused Removed: " + removedCount + "\n\n" +
            "(Only unlinked from AE—disk files stay safe. Ctrl+Z to undo.)";
    };

    // Action 3: Toggle Smart Draft Mode on Active Comp
    btnDraft.onClick = function () {
        var comp = app.project.activeItem;
        if (!(comp instanceof CompItem)) {
            txtReport.text = "Please click inside a Composition first.";
            return;
        }

        app.beginUndoGroup("CleanComp: Toggle Smart Draft Mode");

        var heavyMatchNames = [
            "ADBE Gaussian Blur 2",
            "ADBE Camera Lens Blur",
            "ADBE Glo2",
            "CC Force Motion Blur",
            "ADBE Drop Shadow",
            "ADBE Fractal Noise"
        ];

        isDraftActive = !isDraftActive;
        var affectedEffects = 0;

        comp.motionBlur = !isDraftActive;

        for (var l = 1; l <= comp.numLayers; l++) {
            var layer = comp.layer(l);
            if (layer.locked) continue;

            var fxGroup = layer.property("ADBE Effect Parade");
            if (fxGroup) {
                for (var e = 1; e <= fxGroup.numProperties; e++) {
                    var fx = fxGroup.property(e);
                    for (var m = 0; m < heavyMatchNames.length; m++) {
                        if (fx.matchName === heavyMatchNames[m]) {
                            fx.enabled = !isDraftActive;
                            affectedEffects++;
                        }
                    }
                }
            }
        }

        app.endUndoGroup();

        btnDraft.text = isDraftActive
            ? "3. Toggle Smart Draft Mode (ON)"
            : "3. Toggle Smart Draft Mode (OFF)";

        txtReport.text = isDraftActive
            ? "DRAFT MODE ON:\nDisabled " + affectedEffects + " heavy effects & Motion Blur for fast playback."
            : "DRAFT MODE OFF:\nRestored " + affectedEffects + " heavy effects & Motion Blur for full quality.";
    };

    // Action 4: Purge Cache
    btnPurge.onClick = function () {
        app.purge(PurgeTarget.ALL_CACHES);
        txtReport.text = "All Memory & Disk Cache purged cleanly!";
    };
// Responsive resizing for both dockable panels and floating windows
    win.onResizing = win.onResize = function () {
        this.layout.resize();
    };

    if (win instanceof Window) {
        win.center();
        win.show();
    } else {
        win.layout.layout(true);
    }

})(this);