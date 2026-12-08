(function buildCleanComp(thisObj) {
    // 1. Lightweight native ScriptUI panel
    var win = (thisObj instanceof Panel)
        ? thisObj
        : new Window("palette", "CleanComp v1.0", undefined, { resizeable: true });

    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.spacing = 8;
    win.margins = 10;

    var C_BG_DARK   = [0.11, 0.12, 0.14, 1];
    var C_TEXT_MAIN = [0.95, 0.96, 0.98, 1];
    var C_TEXT_DIM  = [0.85, 0.88, 0.93, 1];
    var C_ACCENT    = [0.25, 0.62, 1.00, 1];

    var winGfx = win.graphics;
    winGfx.backgroundColor = winGfx.newBrush(winGfx.BrushType.SOLID_COLOR, C_BG_DARK);

    // --- HEADER BAR ---
    var grpHeader = win.add("group");
    grpHeader.orientation = "row";
    grpHeader.alignChildren = ["fill", "center"];
    grpHeader.margins = [2, 0, 2, 2];

    var lblTitle = grpHeader.add("statictext", undefined, "CLEANCOMP");
    lblTitle.alignment = ["left", "center"];
    lblTitle.graphics.font = ScriptUI.newFont("Segoe UI", "BOLD", 14);
    lblTitle.graphics.foregroundColor = lblTitle.graphics.newPen(
        lblTitle.graphics.PenType.SOLID_COLOR, C_TEXT_MAIN, 1
    );

    var lblVersion = grpHeader.add("statictext", undefined, "v1.0");
    lblVersion.alignment = ["right", "center"];
    lblVersion.graphics.font = ScriptUI.newFont("Segoe UI", "BOLD", 10);
    lblVersion.graphics.foregroundColor = lblVersion.graphics.newPen(
        lblVersion.graphics.PenType.SOLID_COLOR, C_ACCENT, 1
    );

    // --- SECTION 1: PROJECT DIAGNOSTICS ---
    var pnlDiag = win.add("panel", undefined, "PROJECT DIAGNOSTICS");
    pnlDiag.orientation = "column";
    pnlDiag.alignChildren = ["fill", "top"];
    pnlDiag.spacing = 6;
    pnlDiag.margins = 8;

    var grpScanRow = pnlDiag.add("group");
    grpScanRow.orientation = "row";
    grpScanRow.alignChildren = ["fill", "center"];
    grpScanRow.spacing = 6;

    var btnScan = grpScanRow.add("button", undefined, "1. Scan Project");
    btnScan.alignment = ["fill", "center"];
    btnScan.preferredSize.height = 28;

    var btnClear = grpScanRow.add("button", undefined, "Clear");
    btnClear.alignment = ["right", "center"];
    btnClear.preferredSize = [55, 28];

    var txtReport = pnlDiag.add("edittext", [0, 0, 300, 220], "Ready. Click '1. Scan Project'.", {
        multiline: true,
        readonly: true,
        scrollable: true
    });
    txtReport.alignment = ["fill", "fill"];
    txtReport.graphics.backgroundColor = txtReport.graphics.newBrush(
        txtReport.graphics.BrushType.SOLID_COLOR, [0.09, 0.10, 0.12, 1]
    );
    txtReport.graphics.foregroundColor = txtReport.graphics.newPen(
        txtReport.graphics.PenType.SOLID_COLOR, C_TEXT_DIM, 1
    );
    txtReport.graphics.font = ScriptUI.newFont("Segoe UI", "REGULAR", 11);

    // --- SECTION 2: ONE-CLICK OPTIMIZERS ---
    var pnlOpt = win.add("panel", undefined, "ONE-CLICK OPTIMIZERS");
    pnlOpt.orientation = "column";
    pnlOpt.alignChildren = ["fill", "top"];
    pnlOpt.spacing = 6;
    pnlOpt.margins = 8;

    var btnClean  = pnlOpt.add("button", undefined, "2. Clean & Merge (AE Bins Only)");
    var btnDraft  = pnlOpt.add("button", undefined, "3. Draft Mode: OFF (All Comps)");
    var btnFreeze = pnlOpt.add("button", undefined, "4. Freeze / Unfreeze Expressions");
    var btnPurge  = pnlOpt.add("button", undefined, "5. Purge All Memory & Cache");

    btnClean.preferredSize.height  = 28;
    btnDraft.preferredSize.height  = 28;
    btnFreeze.preferredSize.height = 28;
    btnPurge.preferredSize.height  = 28;

    var isDraftActive = false;
    var draftStateCache = [];

    // --- HELPER FUNCTIONS ---
    function getProjectFolder(item) {
        var parts = [];
        var parent = item.parentFolder;
        while (parent && parent.name !== "Root") {
            parts.unshift(parent.name);
            parent = parent.parentFolder;
        }
        return parts.length > 0 ? parts.join(" > ") : "Project Root";
    }

    function getUsedComps(item) {
        if (!item.usedIn || item.usedIn.length === 0) {
            return "AE Bin: " + getProjectFolder(item);
        }
        var names = [];
        for (var c = 0; c < item.usedIn.length; c++) {
            names.push(item.usedIn[c].name);
        }
        return "Comp: " + names.join(", ");
    }

    function getSafeFootageKey(item) {
        if (!item.file) return null;
        return item.file.fsName + "::" + item.name;
    }

    function getHeavyExpressionReasons(expr) {
        var reasons = [];
        if (expr.indexOf("sourceRectAtTime") !== -1) {
            reasons.push("measures text or shape bounds");
        }
        if (expr.indexOf("sampleImage") !== -1) {
            reasons.push("reads colors from image pixels");
        }
        if (expr.indexOf("valueAtTime") !== -1) {
            reasons.push("looks up values at another time");
        }
        return reasons;
    }

    function isHeavyExpression(expr) {
        return getHeavyExpressionReasons(expr).length > 0;
    }

    function findHeavyExpressions(propGroup, compName, layerName, issueList) {
        for (var p = 1; p <= propGroup.numProperties; p++) {
            var prop = propGroup.property(p);
            if (prop.propertyType === PropertyType.PROPERTY) {
                if (prop.canSetExpression && prop.expressionEnabled && prop.expression !== "") {
                    if (isHeavyExpression(prop.expression)) {
                        issueList.push("• " + compName + " > " + layerName + " > " + prop.name);
                    }
                }
            } else if (prop.propertyType === PropertyType.INDEXED_GROUP || prop.propertyType === PropertyType.NAMED_GROUP) {
                findHeavyExpressions(prop, compName, layerName, issueList);
            }
        }
    }

    function deselectAllLayers(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            comp.layer(i).selected = false;
        }
    }

    function getPropertyMatchPath(rootLayer, prop) {
        var path = [];
        var curr = prop;
        while (curr && curr !== rootLayer) {
            path.unshift(curr.matchName);
            curr = curr.parentProperty;
        }
        return path.join("|");
    }

    function getPropertyNamePath(rootLayer, prop) {
        var path = [];
        var curr = prop;
        while (curr && curr !== rootLayer) {
            path.unshift(curr.name);
            curr = curr.parentProperty;
        }
        return path.join(" > ");
    }

    function resolvePropertyMatchPath(rootLayer, pathStr) {
        var parts = pathStr.split("|");
        var curr = rootLayer;
        for (var i = 0; i < parts.length; i++) {
            if (!curr) return null;
            curr = curr.property(parts[i]);
        }
        return curr;
    }

    function checkCompHasFrozenExpressions(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if ((comp.layer(i).comment || "").indexOf("[CC_EXPR_START]") !== -1) {
                return true;
            }
        }
        return false;
    }

    function collectAndBakeHeavyExpressions(rootLayer, propGroup, records, bakeCmdId, reportDetails) {
        for (var i = 1; i <= propGroup.numProperties; i++) {
            var prop = propGroup.property(i);

            if (prop.propertyType === PropertyType.PROPERTY) {
                if (prop.canSetExpression && prop.expressionEnabled && prop.expression !== "") {
                    var expr = prop.expression;
                    if (isHeavyExpression(expr)) {
                        var propPath = getPropertyMatchPath(rootLayer, prop);

                        deselectAllLayers(rootLayer.containingComp);
                        prop.selected = true;
                        app.executeCommand(bakeCmdId);
                        prop.selected = false;

                        records.push(propPath + ":::" + encodeURIComponent(expr));
                        reportDetails.push(
                            "Composition: " + rootLayer.containingComp.name +
                            "\nProject folder: " + getProjectFolder(rootLayer.containingComp) +
                            "\nLayer No.: " + rootLayer.index + " - " + rootLayer.name +
                            "\nSetting: " + getPropertyNamePath(rootLayer, prop) +
                            "\nWhy it may slow previews: " +
                            getHeavyExpressionReasons(expr).join("; ") + "."
                        );
                    }
                }
            } else if (prop.propertyType === PropertyType.INDEXED_GROUP || prop.propertyType === PropertyType.NAMED_GROUP) {
                collectAndBakeHeavyExpressions(rootLayer, prop, records, bakeCmdId, reportDetails);
            }
        }
    }

    function freezeHeavyExpressionsInComp(comp, reportDetails) {
        var bakeCmdId = app.findMenuCommandId("Convert Expression to Keyframes");
        if (!bakeCmdId) {
            throw new Error("Could not locate 'Convert Expression to Keyframes' menu command.");
        }

        var totalFrozen = 0;
        deselectAllLayers(comp);

        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.locked) continue;

            var records = [];
            collectAndBakeHeavyExpressions(layer, layer, records, bakeCmdId, reportDetails);

            if (records.length > 0) {
                var payload = "\n[CC_EXPR_START]\n" + records.join("\n[CC_PROP_SPLIT]\n") + "\n[CC_EXPR_END]";
                layer.comment = (layer.comment || "") + payload;
                totalFrozen += records.length;
            }
        }

        deselectAllLayers(comp);
        return totalFrozen;
    }

    function unfreezeExpressionsInComp(comp) {
        var totalRestored = 0;

        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            var comment = layer.comment || "";
            var startIdx = comment.indexOf("[CC_EXPR_START]");
            var endIdx = comment.indexOf("[CC_EXPR_END]");

            if (startIdx !== -1 && endIdx !== -1) {
                var block = comment.substring(startIdx + 15, endIdx).replace(/^\s+|\s+$/g, "");
                var entries = block.split("\n[CC_PROP_SPLIT]\n");

                for (var j = 0; j < entries.length; j++) {
                    var parts = entries[j].split(":::");
                    if (parts.length === 2) {
                        var prop = resolvePropertyMatchPath(layer, parts[0]);
                        var restoredExpr = decodeURIComponent(parts[1]);

                        if (prop && prop.canSetExpression) {
                            while (prop.numKeys > 0) {
                                prop.removeKey(1);
                            }
                            prop.expression = restoredExpr;
                            prop.expressionEnabled = true;
                            totalRestored++;
                        }
                    }
                }

                var before = comment.substring(0, startIdx);
                var after = comment.substring(endIdx + 13);
                layer.comment = (before + after).replace(/\s+$/, "");
            }
        }

        return totalRestored;
    }

    // --- CLEAR LOG ---
    btnClear.onClick = function () {
        txtReport.text = "Log cleared.";
    };

    // --- ACTION 1: SCAN PROJECT HEALTH ---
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

                if (item.usedIn.length === 0 && item.layers.length === 0) {
                    unusedList.push("• Empty Comp: " + item.name + " [" + getProjectFolder(item) + "]");
                }

                for (var l = 1; l <= item.numLayers; l++) {
                    var layer = item.layer(l);
                    findHeavyExpressions(layer, item.name, layer.name, heavyExprList);
                }
            } else if (item instanceof FootageItem && !(item.mainSource instanceof SolidSource)) {
                if (!item.usedIn || item.usedIn.length === 0) {
                    unusedList.push("• Unused: " + item.name + " [" + getProjectFolder(item) + "]");
                }

                var safeKey = getSafeFootageKey(item);
                if (safeKey) {
                    if (footageKeys[safeKey]) {
                        duplicateList.push("• Duplicate: " + item.name + " [" + getProjectFolder(item) + "]");
                    } else {
                        footageKeys[safeKey] = item;
                    }
                }

                if (item.width > 4096 || item.height > 4096) {
                    oversizedList.push("• >4K (" + item.width + "x" + item.height + "): " + item.name + " [" + getProjectFolder(item) + "]");
                }
            }
        }

        var report = [
            "PROJECT HEALTH",
            "Comps: " + totalComps + " | Unused: " + unusedList.length + " | Dupes: " + duplicateList.length,
            ">4K: " + oversizedList.length + " | Heavy Expr: " + heavyExprList.length
        ];

        if (unusedList.length > 0) {
            report.push("\nUNUSED\n" + unusedList.slice(0, 12).join("\n"));
        }
        if (duplicateList.length > 0) {
            report.push("\nDUPLICATES\n" + duplicateList.slice(0, 12).join("\n"));
        }
        if (oversizedList.length > 0) {
            report.push("\nOVERSIZED\n" + oversizedList.slice(0, 12).join("\n"));
        }
        if (heavyExprList.length > 0) {
            report.push("\nHEAVY EXPRESSIONS\n" + heavyExprList.slice(0, 12).join("\n"));
        }

        txtReport.text = report.join("\n");
    };

    // --- ACTION 2: CLEAN & MERGE AE PROJECT ITEMS ---
    btnClean.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Nothing to clean—project is empty.";
            return;
        }

        app.beginUndoGroup("CleanComp: Clean & Merge");
        var masterFiles = {};
        var mergedCount = 0;
        var mergedDetails = [];

        try {
            for (var i = proj.numItems; i >= 1; i--) {
                var item = proj.item(i);
                if (!(item instanceof FootageItem) || (item.mainSource instanceof SolidSource) || !item.file) {
                    continue;
                }

                var safeKey = getSafeFootageKey(item);
                if (!safeKey) continue;

                if (!masterFiles[safeKey]) {
                    masterFiles[safeKey] = item;
                    continue;
                }

                var masterItem = masterFiles[safeKey];
                var compsUsingDup = item.usedIn || [];
                var relinkedComps = [];
                for (var c = 0; c < compsUsingDup.length; c++) {
                    var comp = compsUsingDup[c];
                    var compWasRelinked = false;
                    for (var l = 1; l <= comp.numLayers; l++) {
                        if (comp.layer(l).source === item) {
                            comp.layer(l).replaceSource(masterItem, false);
                            compWasRelinked = true;
                        }
                    }
                    if (compWasRelinked) {
                        relinkedComps.push(comp.name + " [" + getProjectFolder(comp) + "]");
                    }
                }

                mergedDetails.push(
                    "• " + item.name +
                    "\n  Project panel bin: " + getProjectFolder(item) +
                    "\n  Relinked comps: " +
                    (relinkedComps.length > 0 ? relinkedComps.join(", ") : "None (bin-only item)")
                );
                item.remove();
                mergedCount++;
            }
        } finally {
            app.endUndoGroup();
        }

        txtReport.text =
            "CLEAN & MERGE COMPLETE\n" +
            "Duplicate project items merged: " + mergedCount +
            (mergedDetails.length > 0
                ? "\n\nREMOVED ITEMS\n" + mergedDetails.join("\n")
                : "\nNo duplicate items found.") +
            "\n\nSource files remain on disk. Press Ctrl+Z to undo.";
    };

    // --- ACTION 3: DRAFT MODE FOR ALL COMPS ---
    btnDraft.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Project is empty.";
            return;
        }

        var heavyMatchNames = [
            "ADBE Gaussian Blur 2",
            "ADBE Camera Lens Blur",
            "ADBE Glo2",
            "CC Force Motion Blur",
            "ADBE Drop Shadow",
            "ADBE Fractal Noise"
        ];
        var previousDraftState = isDraftActive;
        var nextDraftState = !isDraftActive;
        var affectedEffects = 0;

        app.beginUndoGroup("CleanComp: Toggle Draft Mode");
        try {
            for (var i = 1; i <= proj.numItems; i++) {
                var item = proj.item(i);
                if (!(item instanceof CompItem)) continue;

                item.motionBlur = !nextDraftState;
                for (var l = 1; l <= item.numLayers; l++) {
                    var layer = item.layer(l);
                    if (layer.locked) continue;

                    var fxGroup = layer.property("ADBE Effect Parade");
                    if (!fxGroup) continue;
                    for (var e = 1; e <= fxGroup.numProperties; e++) {
                        var fx = fxGroup.property(e);
                        for (var m = 0; m < heavyMatchNames.length; m++) {
                            if (fx.matchName === heavyMatchNames[m]) {
                                fx.enabled = !nextDraftState;
                                affectedEffects++;
                                break;
                            }
                        }
                    }
                }
            }
        } catch (error) {
            isDraftActive = previousDraftState;
            throw error;
        } finally {
            app.endUndoGroup();
        }

        isDraftActive = nextDraftState;
        btnDraft.text = isDraftActive
            ? "3. Draft Mode: ON (All Comps)"
            : "3. Draft Mode: OFF (All Comps)";
        txtReport.text = isDraftActive
            ? "DRAFT MODE ON\nHeavy effects disabled in all compositions: " + affectedEffects
            : "DRAFT MODE OFF\nHeavy effects restored in all compositions: " + affectedEffects;
    };

    // --- ACTION 4: FREEZE / UNFREEZE HEAVY EXPRESSIONS ---
    btnFreeze.onClick = function () {
        var proj = app.project;
        if (!proj || proj.numItems === 0) {
            txtReport.text = "Project is empty.";
            return;
        }

        var frozenCount = 0;
        var restoredCount = 0;
        var frozenDetails = [];
        app.beginUndoGroup("CleanComp: Freeze or Unfreeze Expressions");
        try {
            var hasFrozenExpressions = false;
            for (var i = 1; i <= proj.numItems; i++) {
                var item = proj.item(i);
                if (item instanceof CompItem && checkCompHasFrozenExpressions(item)) {
                    hasFrozenExpressions = true;
                    break;
                }
            }

            for (var j = 1; j <= proj.numItems; j++) {
                var comp = proj.item(j);
                if (!(comp instanceof CompItem)) continue;
                if (hasFrozenExpressions) {
                    restoredCount += unfreezeExpressionsInComp(comp);
                } else {
                    frozenCount += freezeHeavyExpressionsInComp(comp, frozenDetails);
                }
            }
        } catch (error) {
            txtReport.text = "Freeze/Unfreeze failed:\n" + error.toString();
            return;
        } finally {
            app.endUndoGroup();
        }

        txtReport.text = hasFrozenExpressions
            ? "ORIGINAL EXPRESSIONS RESTORED\nExpressions restored: " + restoredCount
            : "EXPRESSIONS CONVERTED TO KEYFRAMES\nItems converted: " + frozenCount +
                (frozenDetails.length > 0
                    ? "\n\nWHAT CHANGED\n" + frozenDetails.join("\n\n")
                    : "\nNo expressions likely to slow previews were found.");
    };

    // --- ACTION 5: PURGE MEMORY AND CACHE ---
    btnPurge.onClick = function () {
        app.purge(PurgeTarget.ALL_CACHES);
        txtReport.text = "Memory and disk cache purged.";
    };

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