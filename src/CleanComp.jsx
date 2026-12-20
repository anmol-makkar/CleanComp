/*
 * CleanComp v1.1.0
 * Lightweight cross-platform ScriptUI panel for Adobe After Effects
 * License: MIT
 */
(function (thisObj) {
    var SCRIPT_VERSION = "v1.1";
    var IS_MAC = ($.os.toLowerCase().indexOf("mac") !== -1);
    var FREEZE_JSON_TAG = "/*CLEANCOMP_PROPS_V2:";
    var FREEZE_JSON_END = ":END_CLEANCOMP_PROPS*/";

    var COLORS = {
        bg: [0.10, 0.10, 0.10, 1],
        card: [0.14, 0.14, 0.14, 1],
        border: [0.22, 0.22, 0.22, 1],
        text: [0.95, 0.95, 0.95, 1],
        muted: [0.62, 0.62, 0.62, 1]
    };

    var HEAVY_REGEX = /(sourceRectAtTime|sampleImage|valueAtTime|velocityAtTime|speedAtTime|wiggle|smooth|loopOut|loopIn|length\s*\(|linear\s*\(|ease\s*\()/;

    var state = {
        draftSnapshot: [],
        allEntries: [],
        lastScan: {
            expressions: 0,
            heavyExpressions: 0,
            duplicates: 0,
            unused: 0,
            emptyComps: 0,
            over4K: 0,
            report: ""
        }
    };

    function safeSetBg(ctrl, rgba) {
        if (IS_MAC || !ctrl || !ctrl.graphics) return;
        try {
            ctrl.graphics.backgroundColor = ctrl.graphics.newBrush(ctrl.graphics.BrushType.SOLID_COLOR, rgba);
        } catch (e) {}
    }

    function safeSetFg(ctrl, rgba) {
        if (!ctrl || !ctrl.graphics) return;
        try {
            ctrl.graphics.foregroundColor = ctrl.graphics.newPen(ctrl.graphics.PenType.SOLID_COLOR, rgba, 1);
        } catch (e) {}
    }

    function getTargetComps(activeOnly) {
        var comps = [];
        if (activeOnly) {
            if (app.project && app.project.activeItem && app.project.activeItem instanceof CompItem) {
                comps.push(app.project.activeItem);
            }
            return comps;
        }
        if (!app.project) return comps;
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem) comps.push(item);
        }
        return comps;
    }

    function getItemPath(item) {
        var parts = [];
        var cur = item;
        while (cur && cur.parentFolder && cur.parentFolder !== app.project.rootFolder) {
            parts.unshift(cur.parentFolder.name);
            cur = cur.parentFolder;
        }
        parts.push(item.name);
        return parts.join(" / ");
    }

    function getPropertyIndexPath(prop, layer) {
        var indices = [];
        var cur = prop;
        while (cur && cur !== layer) {
            indices.unshift(cur.propertyIndex);
            cur = cur.parentProperty;
        }
        return indices;
    }

    function resolvePropertyByPath(layer, indices) {
        if (!layer || !indices || !indices.length) return null;
        var cur = layer;
        for (var i = 0; i < indices.length; i++) {
            var idx = indices[i];
            if (!cur || !cur.numProperties || idx < 1 || idx > cur.numProperties) return null;
            cur = cur.property(idx);
        }
        return cur;
    }

    function collectExprProps(propGroup, comp, layer, outList) {
        if (!propGroup || !propGroup.numProperties) return;
        for (var i = 1; i <= propGroup.numProperties; i++) {
            var p = propGroup.property(i);
            if (!p) continue;
            if (p.propertyType === PropertyType.PROPERTY) {
                if (p.canSetExpression && p.expressionEnabled && p.expression !== "") {
                    var isHeavy = HEAVY_REGEX.test(p.expression);
                    outList.push({
                        comp: comp,
                        layer: layer,
                        prop: p,
                        heavy: isHeavy,
                        label: (isHeavy ? "[HEAVY] " : "[EXPR] ") + comp.name + " -> [" + layer.index + "] " + layer.name + " -> " + p.name
                    });
                }
            } else if (p.propertyType === PropertyType.INDEXED_GROUP || p.propertyType === PropertyType.NAMED_GROUP) {
                collectExprProps(p, comp, layer, outList);
            }
        }
    }

    function quoteShell(str) {
        return "'" + String(str).replace(/'/g, "'\\''") + "'";
    }

    function copyToClipboard(text) {
        var cmd = IS_MAC
            ? "printf %s " + quoteShell(text) + " | pbcopy"
            : "cmd /c clip";
        try {
            if (IS_MAC) {
                system.callSystem(cmd);
                return true;
            }
            var tempFile = new File(Folder.temp.fsName + "/cleancomp_log.txt");
            if (tempFile.open("w")) {
                tempFile.encoding = "UTF-8";
                tempFile.write(text);
                tempFile.close();
                system.callSystem('cmd /c type "' + tempFile.fsName + '" | clip');
                tempFile.remove();
                return true;
            }
        } catch (e) {}
        return false;
    }

    function encodeMeta(obj) {
        if (typeof JSON !== "undefined" && JSON.stringify) {
            return JSON.stringify(obj);
        }
        return obj.toSource();
    }

    function parseFreezeMeta(comment) {
        if (!comment) return null;
        var sIdx = comment.indexOf(FREEZE_JSON_TAG);
        var eIdx = comment.indexOf(FREEZE_JSON_END);
        if (sIdx === -1 || eIdx === -1 || eIdx <= sIdx) return null;
        var raw = comment.substring(sIdx + FREEZE_JSON_TAG.length, eIdx);
        try {
            if (typeof JSON !== "undefined" && JSON.parse) {
                return JSON.parse(raw);
            }
        } catch (eJson) {}
        try {
            return eval("(" + raw + ")");
        } catch (eEval) {
            return null;
        }
    }

    function writeFreezeMeta(layer, metaObj) {
        var baseComment = layer.comment || "";
        var sIdx = baseComment.indexOf(FREEZE_JSON_TAG);
        var eIdx = baseComment.indexOf(FREEZE_JSON_END);
        if (sIdx !== -1 && eIdx !== -1) {
            baseComment = baseComment.substring(0, sIdx) + baseComment.substring(eIdx + FREEZE_JSON_END.length);
        }
        baseComment = baseComment.replace(/\s+$/, "");
        var payload = FREEZE_JSON_TAG + encodeMeta(metaObj) + FREEZE_JSON_END;
        layer.comment = baseComment ? (baseComment + "\n" + payload) : payload;
    }

    function clearFreezeMeta(layer) {
        var comment = layer.comment || "";
        var sIdx = comment.indexOf(FREEZE_JSON_TAG);
        var eIdx = comment.indexOf(FREEZE_JSON_END);
        if (sIdx === -1 || eIdx === -1) return;
        var cleaned = (comment.substring(0, sIdx) + comment.substring(eIdx + FREEZE_JSON_END.length))
            .replace(/^\s+|\s+$/g, "");
        layer.comment = cleaned;
    }

    function buildUI(obj) {
        var pal = (obj instanceof Panel)
            ? obj
            : new Window("palette", "CleanComp", undefined, { resizeable: true });

        pal.orientation = "column";
        pal.alignChildren = ["fill", "top"];
        pal.spacing = 8;
        pal.margins = 10;
        safeSetBg(pal, COLORS.bg);

        // Header
        var header = pal.add("group");
        header.orientation = "row";
        header.alignChildren = ["left", "center"];
        var titleTxt = header.add("statictext", undefined, "CleanComp");
        titleTxt.graphics.font = ScriptUI.newFont("dialog", "BOLD", 14);
        safeSetFg(titleTxt, COLORS.text);

        var spacer = header.add("group");
        spacer.alignment = ["fill", "center"];

        var verTxt = header.add("statictext", undefined, SCRIPT_VERSION);
        safeSetFg(verTxt, COLORS.muted);

        // Summary Card
        var summaryCard = pal.add("panel", undefined, undefined);
        summaryCard.orientation = "column";
        summaryCard.alignChildren = ["center", "center"];
        summaryCard.margins = 10;
        safeSetBg(summaryCard, COLORS.card);

        var summaryMain = summaryCard.add("statictext", undefined, "0 Active Expressions");
        summaryMain.graphics.font = ScriptUI.newFont("dialog", "BOLD", 12);
        safeSetFg(summaryMain, COLORS.text);

        var summarySub = summaryCard.add("statictext", undefined, "0 heavy  ·  0 dupes  ·  0 unused");
        safeSetFg(summarySub, COLORS.muted);

        // Pinned Action Banner
        var bannerTxt = pal.add("statictext", undefined, "Ready to scan");
        safeSetFg(bannerTxt, [0.35, 0.80, 0.45, 1]);

        // Filter Bar
        var filterRow = pal.add("group");
        filterRow.orientation = "row";
        filterRow.alignChildren = ["fill", "center"];
        filterRow.spacing = 6;

        var searchInput = filterRow.add("edittext", undefined, "");
        searchInput.characters = 18;

        var categoryDrop = filterRow.add("dropdownlist", undefined, [
            "All",
            "Heavy",
            "Warnings",
            "Merged/Clean",
            "Expr"
        ]);
        categoryDrop.selection = 0;

        // Log ListBox
        var logList = pal.add("listbox", undefined, [], { multiselect: false });
        logList.preferredSize = [-1, 180];
        logList.alignment = ["fill", "fill"];

        // Scope & Draft Row
        var optsRow = pal.add("group");
        optsRow.orientation = "row";
        optsRow.alignChildren = ["left", "center"];
        optsRow.spacing = 12;

        var draftChk = optsRow.add("checkbox", undefined, "Draft Mode");
        var activeOnlyChk = optsRow.add("checkbox", undefined, "Active comp only (Scan & Freeze)");

        // Action Buttons
        var grid1 = pal.add("group");
        grid1.orientation = "row";
        grid1.alignChildren = ["fill", "center"];
        grid1.spacing = 6;
        var freezeBtn = grid1.add("button", undefined, "Freeze Expr");
        var unfreezeBtn = grid1.add("button", undefined, "Unfreeze Expr");

        var grid2 = pal.add("group");
        grid2.orientation = "row";
        grid2.alignChildren = ["fill", "center"];
        grid2.spacing = 6;
        var cleanMergeBtn = grid2.add("button", undefined, "Clean & Merge");
        var purgeBtn = grid2.add("button", undefined, "Purge Cache");

        // Footer
        var footerRow = pal.add("group");
        footerRow.orientation = "row";
        footerRow.alignChildren = ["fill", "center"];
        footerRow.spacing = 6;

        var statusTxt = footerRow.add("statictext", undefined, "Scope: All comps");
        statusTxt.alignment = ["fill", "center"];
        safeSetFg(statusTxt, COLORS.muted);

        var copyBtn = footerRow.add("button", undefined, "Copy");
        var clearBtn = footerRow.add("button", undefined, "Clear");
        var scanBtn = footerRow.add("button", undefined, "Scan");

        function pushLog(category, text) {
            state.allEntries.push({ category: category, text: text });
            refreshLogList();
        }

        function setBanner(text, isWarn) {
            bannerTxt.text = text;
            safeSetFg(bannerTxt, isWarn ? [0.95, 0.72, 0.25, 1] : [0.35, 0.80, 0.45, 1]);
        }

        function refreshLogList() {
            var q = (searchInput.text || "").toLowerCase();
            var cat = categoryDrop.selection ? categoryDrop.selection.text : "All";
            logList.removeAll();

            for (var i = 0; i < state.allEntries.length; i++) {
                var entry = state.allEntries[i];
                if (cat !== "All" && entry.category !== cat) continue;
                if (q && entry.text.toLowerCase().indexOf(q) === -1) continue;

                var item = logList.add("item", entry.text);
                if (!IS_MAC && item.graphics) {
                    if (entry.category === "Heavy") safeSetFg(item, [1.0, 0.65, 0.25, 1]);
                    else if (entry.category === "Warnings") safeSetFg(item, [1.0, 0.40, 0.40, 1]);
                    else if (entry.category === "Merged/Clean") safeSetFg(item, [0.40, 0.88, 0.55, 1]);
                }
            }
        }

        function updateScopeLabel() {
            statusTxt.text = activeOnlyChk.value ? "Scope: Active comp" : "Scope: All comps";
        }

        function runScan() {
            if (!app.project) {
                setBanner("No project open", true);
                return;
            }
            var comps = getTargetComps(activeOnlyChk.value);
            var exprList = [];
            var heavyCount = 0;
            var emptyComps = 0;
            var over4K = 0;

            state.allEntries = [];

            for (var c = 0; c < comps.length; c++) {
                var comp = comps[c];
                if (comp.numLayers === 0) {
                    emptyComps++;
                    pushLog("Warnings", "[WARN] Empty comp: " + comp.name);
                }
                if (comp.width > 4096 || comp.height > 4096) {
                    over4K++;
                    pushLog("Warnings", "[WARN] >4K comp: " + comp.name + " (" + comp.width + "x" + comp.height + ")");
                }
                for (var l = 1; l <= comp.numLayers; l++) {
                    var layer = comp.layer(l);
                    collectExprProps(layer, comp, layer, exprList);
                }
            }

            for (var e = 0; e < exprList.length; e++) {
                if (exprList[e].heavy) heavyCount++;
                pushLog(exprList[e].heavy ? "Heavy" : "Expr", exprList[e].label);
            }

            var footageMap = {};
            var dupes = 0;
            var unused = 0;
            for (var i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FootageItem && it.mainSource && it.file) {
                    var key = it.file.fsName.toLowerCase();
                    if (footageMap[key]) {
                        dupes++;
                        pushLog("Warnings", "[DUPE] " + getItemPath(it));
                    } else {
                        footageMap[key] = it;
                    }
                    if (it.usedIn.length === 0) {
                        unused++;
                    }
                }
            }

            state.lastScan = {
                expressions: exprList.length,
                heavyExpressions: heavyCount,
                duplicates: dupes,
                unused: unused,
                emptyComps: emptyComps,
                over4K: over4K
            };

            summaryMain.text = exprList.length + " Active Expressions";
            summarySub.text = heavyCount + " heavy  ·  " + dupes + " dupes  ·  " + unused + " unused";
            setBanner("Scan complete", false);
        }

        function freezeExpressions() {
            if (!app.project) return;
            var comps = getTargetComps(activeOnlyChk.value);
            var frozen = 0;
            var layersWithoutActive = 0;

            app.beginUndoGroup("CleanComp: Freeze Expressions");
            try {
                for (var c = 0; c < comps.length; c++) {
                    var comp = comps[c];
                    for (var l = 1; l <= comp.numLayers; l++) {
                        var layer = comp.layer(l);
                        var props = [];
                        collectExprProps(layer, comp, layer, props);
                        if (props.length === 0) {
                            layersWithoutActive++;
                            continue;
                        }
                        var existing = parseFreezeMeta(layer.comment) || [];
                        for (var p = 0; p < props.length; p++) {
                            var prop = props[p].prop;
                            var path = getPropertyIndexPath(prop, layer);
                            existing.push({
                                matchName: prop.matchName,
                                path: path,
                                expr: prop.expression
                            });
                            prop.expressionEnabled = false;
                            frozen++;
                        }
                        writeFreezeMeta(layer, existing);
                    }
                }
                pushLog("Merged/Clean", "Frozen " + frozen + " expression(s); " + layersWithoutActive + " layer(s) had no active expressions.");
                setBanner("Freeze complete", false);
            } catch (err) {
                setBanner("Freeze error: " + err.toString(), true);
            } finally {
                app.endUndoGroup();
            }
        }

        function unfreezeExpressions() {
            if (!app.project) return;
            var comps = getTargetComps(activeOnlyChk.value);
            var restored = 0;
            var missed = 0;

            app.beginUndoGroup("CleanComp: Unfreeze Expressions");
            try {
                for (var c = 0; c < comps.length; c++) {
                    var comp = comps[c];
                    for (var l = 1; l <= comp.numLayers; l++) {
                        var layer = comp.layer(l);
                        var meta = parseFreezeMeta(layer.comment);
                        if (!meta || !meta.length) continue;

                        var layerRestored = 0;
                        for (var m = 0; m < meta.length; m++) {
                            var entry = meta[m];
                            var target = resolvePropertyByPath(layer, entry.path);
                            if (!target && entry.matchName) {
                                try { target = layer.property(entry.matchName); } catch (e0) {}
                            }
                            if (target && target.canSetExpression) {
                                try {
                                    if (entry.expr && target.expression !== entry.expr) {
                                        target.expression = entry.expr;
                                    }
                                    target.expressionEnabled = true;
                                    restored++;
                                    layerRestored++;
                                } catch (e1) {
                                    missed++;
                                }
                            } else {
                                missed++;
                            }
                        }
                        if (layerRestored > 0 && missed === 0) {
                            clearFreezeMeta(layer);
                        }
                    }
                }
                var msg = "Restored " + restored + " frozen expression(s).";
                if (missed > 0) msg += " (" + missed + " could not be matched)";
                pushLog("Merged/Clean", msg);
                setBanner(missed > 0 ? "Unfreeze partial (" + missed + " missed)" : "Unfreeze complete", missed > 0);
            } catch (err) {
                setBanner("Unfreeze error: " + err.toString(), true);
            } finally {
                app.endUndoGroup();
            }
        }

        function cleanAndMerge() {
            if (!app.project) return;
            var canonicalByPath = {};
            var mergedCount = 0;

            app.beginUndoGroup("CleanComp: Clean & Merge");
            try {
                for (var i = 1; i <= app.project.numItems; i++) {
                    var item = app.project.item(i);
                    if (item instanceof FootageItem && item.mainSource && item.file) {
                        var key = item.file.fsName.toLowerCase();
                        if (!canonicalByPath[key]) {
                            canonicalByPath[key] = item;
                        }
                    }
                }

                for (var c = 1; c <= app.project.numItems; c++) {
                    var comp = app.project.item(c);
                    if (!(comp instanceof CompItem)) continue;
                    for (var l = 1; l <= comp.numLayers; l++) {
                        var layer = comp.layer(l);
                        if (layer instanceof AVLayer && layer.source instanceof FootageItem && layer.source.file) {
                            var key = layer.source.file.fsName.toLowerCase();
                            var canonical = canonicalByPath[key];
                            if (canonical && canonical !== layer.source) {
                                layer.replaceSource(canonical, false);
                                mergedCount++;
                                pushLog("Merged/Clean", comp.name + " -> [" + l + "] " + layer.name + " => " + getItemPath(canonical));
                            }
                        }
                    }
                }
                setBanner("Merged " + mergedCount + " duplicate reference(s)", false);
            } catch (err) {
                setBanner("Merge error: " + err.toString(), true);
            } finally {
                app.endUndoGroup();
            }
        }

        function toggleDraftMode() {
            if (!app.project) return;
            var enabled = draftChk.value;
            app.beginUndoGroup("CleanComp: Draft Mode");
            try {
                if (enabled) {
                    state.draftSnapshot = [];
                    for (var i = 1; i <= app.project.numItems; i++) {
                        var comp = app.project.item(i);
                        if (!(comp instanceof CompItem)) continue;
                        var compSnap = { comp: comp, layers: [] };
                        for (var l = 1; l <= comp.numLayers; l++) {
                            var layer = comp.layer(l);
                            compSnap.layers.push({ layer: layer, mb: layer.motionBlur });
                            layer.motionBlur = false;
                        }
                        state.draftSnapshot.push(compSnap);
                    }
                    setBanner("Draft Mode ON (motion blur paused)", false);
                } else {
                    for (var s = 0; s < state.draftSnapshot.length; s++) {
                        var snap = state.draftSnapshot[s];
                        for (var k = 0; k < snap.layers.length; k++) {
                            try {
                                snap.layers[k].layer.motionBlur = snap.layers[k].mb;
                            } catch (e) {}
                        }
                    }
                    state.draftSnapshot = [];
                    setBanner("Draft Mode OFF (motion blur restored)", false);
                }
            } finally {
                app.endUndoGroup();
            }
        }

        function purgeCache() {
            try {
                app.purge(PurgeTarget.ALL_CACHES);
                pushLog("Merged/Clean", "Purged all memory & disk caches.");
                setBanner("Cache purged", false);
            } catch (err) {
                setBanner("Purge failed: " + err.toString(), true);
            }
        }

        // Events
        searchInput.onChanging = refreshLogList;
        categoryDrop.onChange = refreshLogList;
        activeOnlyChk.onClick = updateScopeLabel;
        draftChk.onClick = toggleDraftMode;
        scanBtn.onClick = runScan;
        freezeBtn.onClick = freezeExpressions;
        unfreezeBtn.onClick = unfreezeExpressions;
        cleanMergeBtn.onClick = cleanAndMerge;
        purgeBtn.onClick = purgeCache;

        clearBtn.onClick = function () {
            state.allEntries = [];
            logList.removeAll();
            setBanner("Log cleared", false);
        };

        copyBtn.onClick = function () {
            var lines = [];
            for (var i = 0; i < logList.items.length; i++) {
                lines.push(logList.items[i].text);
            }
            if (lines.length === 0) {
                setBanner("Nothing to copy", true);
                return;
            }
            var ok = copyToClipboard(lines.join("\n"));
            setBanner(ok ? "Copied " + lines.length + " line(s)" : "Clipboard failed (enable script system calls)", !ok);
        };

        pal.onResizing = pal.onResize = function () {
            this.layout.resize();
        };

        updateScopeLabel();
        pal.layout.layout(true);

        if (pal instanceof Window) {
            pal.center();
            pal.show();
        }
        return pal;
    }

    buildUI(thisObj);
})(typeof thisObj !== "undefined" ? thisObj : this);