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

    var HEAVY_REGEX = /(sourceRectAtTime|sampleImage|valueAtTime|velocityAtTime|speedAtTime|wiggle|smooth|loopOut|loopIn|length\s*\(|linear\s*\(|ease\s*\(|nearestKey|toComp|fromComp|toWorld|fromWorld)/i;

    var state = {
        draftSnapshot: [],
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
        if (IS_MAC || !ctrl || !ctrl.graphics) return;
        try {
            ctrl.graphics.foregroundColor = ctrl.graphics.newPen(ctrl.graphics.PenType.SOLID_COLOR, rgba, 1);
        } catch (e) {}
    }

    function addDivider(parent) {
        var d = parent.add("panel", undefined, "");
        d.alignment = ["fill", "top"];
        d.minimumSize.height = 1;
        d.maximumSize.height = 1;
        safeSetBg(d, COLORS.border);
        return d;
    }

    function trimStr(s) {
        return String(s || "").replace(/^\s+|\s+$/g, "");
    }

    function getTargetComps(activeCompOnly) {
        var proj = app.project;
        var comps = [];
        if (!proj) return comps;

        if (activeCompOnly) {
            var active = proj.activeItem;
            if (active instanceof CompItem) {
                comps.push(active);
            }
            return comps;
        }

        for (var i = 1; i <= proj.numItems; i++) {
            var item = proj.item(i);
            if (item instanceof CompItem) comps.push(item);
        }
        return comps;
    }

    function getItemBinPath(item) {
        var parts = [];
        var curr = item;
        try {
            while (curr && curr.parentFolder && curr.parentFolder !== app.project.rootFolder) {
                parts.unshift(curr.parentFolder.name);
                curr = curr.parentFolder;
            }
        } catch (e) {}
        return parts.length ? ("/" + parts.join("/") + "/") : "/Root/";
    }

    function hasActiveExpression(prop) {
        if (!prop || prop.propertyType !== PropertyType.PROPERTY) return false;
        try {
            if (!prop.canSetExpression) return false;
            var expr = prop.expression;
            return Boolean(expr && trimStr(expr).length > 0);
        } catch (e) {
            return false;
        }
    }

    function collectExpressionsInGroup(group, comp, layer, outList) {
        if (!group || !group.numProperties) return;
        for (var i = 1; i <= group.numProperties; i++) {
            var prop = null;
            try {
                prop = group.property(i);
            } catch (e) {
                prop = null;
            }
            if (!prop) continue;

            if (prop.propertyType === PropertyType.PROPERTY) {
                if (hasActiveExpression(prop)) {
                    var exprText = prop.expression;
                    outList.push({
                        comp: comp,
                        layer: layer,
                        prop: prop,
                        enabled: Boolean(prop.expressionEnabled),
                        expression: exprText,
                        isHeavy: HEAVY_REGEX.test(exprText)
                    });
                }
            } else if (
                prop.propertyType === PropertyType.INDEXED_GROUP ||
                prop.propertyType === PropertyType.NAMED_GROUP
            ) {
                collectExpressionsInGroup(prop, comp, layer, outList);
            }
        }
    }

    function collectProjectExpressions(activeCompOnly) {
        var items = [];
        var comps = getTargetComps(activeCompOnly);
        for (var i = 0; i < comps.length; i++) {
            var comp = comps[i];
            for (var l = 1; l <= comp.numLayers; l++) {
                var layer = comp.layer(l);
                collectExpressionsInGroup(layer, comp, layer, items);
            }
        }
        return items;
    }

    function getPropertyPath(layer, prop) {
        var steps = [];
        var curr = prop;
        while (curr && curr !== layer) {
            var matchName = "";
            var propIndex = -1;
            try {
                matchName = curr.matchName || "";
                propIndex = curr.propertyIndex;
            } catch (e) {}
            steps.unshift({ m: matchName, i: propIndex, n: curr.name || "" });
            try {
                curr = curr.parentProperty;
            } catch (e2) {
                curr = null;
            }
        }
        return steps;
    }

    function resolvePropertyPath(layer, steps) {
        if (!layer || !steps || steps.length === 0) return null;
        var curr = layer;
        for (var s = 0; s < steps.length; s++) {
            var step = steps[s];
            var next = null;
            if (step.i > 0 && curr.numProperties >= step.i) {
                try {
                    var candidate = curr.property(step.i);
                    if (candidate && (!step.m || candidate.matchName === step.m)) {
                        next = candidate;
                    }
                } catch (e) {}
            }
            if (!next && step.m) {
                try {
                    next = curr.property(step.m);
                } catch (e2) {}
            }
            if (!next) return null;
            curr = next;
        }
        return curr;
    }

    function readFrozenEntries(comment) {
        var text = String(comment || "");
        var start = text.indexOf(FREEZE_JSON_TAG);
        var end = text.indexOf(FREEZE_JSON_END);
        if (start === -1 || end === -1 || end <= start) {
            return { entries: [], rawBlock: null };
        }
        var rawBlock = text.substring(start, end + FREEZE_JSON_END.length);
        var payload = text.substring(start + FREEZE_JSON_TAG.length, end);
        try {
            var parsed = eval("(" + payload + ")");
            if (parsed && parsed.length >= 0) {
                return { entries: parsed, rawBlock: rawBlock };
            }
        } catch (e) {}
        return { entries: [], rawBlock: rawBlock };
    }

    function writeFrozenEntries(layer, entries) {
        var comment = String(layer.comment || "");
        var existing = readFrozenEntries(comment);
        var stripped = existing.rawBlock
            ? trimStr(comment.replace(existing.rawBlock, ""))
            : trimStr(comment);

        if (!entries || entries.length === 0) {
            layer.comment = stripped;
            return;
        }

        function esc(str) {
            return String(str || "")
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\r/g, "\\r")
                .replace(/\n/g, "\\n");
        }

        var serializedItems = [];
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            var pathArr = [];
            for (var p = 0; p < e.path.length; p++) {
                var st = e.path[p];
                pathArr.push('{"m":"' + esc(st.m) + '","i":' + Number(st.i || -1) + ',"n":"' + esc(st.n) + '"}');
            }
            serializedItems.push(
                '{"path":[' + pathArr.join(",") + '],' +
                '"expr":"' + esc(e.expr) + '",' +
                '"prevKeys":' + Number(e.prevKeys || 0) + '}'
            );
        }

        var block = FREEZE_JSON_TAG + "[" + serializedItems.join(",") + "]" + FREEZE_JSON_END;
        layer.comment = stripped ? (stripped + " " + block) : block;
    }

    function auditProject(activeCompOnly) {
        var proj = app.project;
        var lines = [];
        var exprList = collectProjectExpressions(activeCompOnly);
        var heavyCount = 0;
        var disabledExprCount = 0;
        var emptyComps = 0;
        var over4K = 0;
        var unusedItems = 0;
        var footageMap = {};
        var duplicateCount = 0;

        if (!proj) {
            state.lastScan = {
                expressions: 0,
                heavyExpressions: 0,
                duplicates: 0,
                unused: 0,
                emptyComps: 0,
                over4K: 0,
                report: "No open project."
            };
            return state.lastScan;
        }

        for (var e = 0; e < exprList.length; e++) {
            if (exprList[e].isHeavy) heavyCount++;
            if (!exprList[e].enabled) disabledExprCount++;
        }

        var comps = getTargetComps(activeCompOnly);
        for (var c = 0; c < comps.length; c++) {
            var comp = comps[c];
            if (comp.numLayers === 0) {
                emptyComps++;
                lines.push("[Empty Comp] " + comp.name);
            }
            if (comp.width > 4096 || comp.height > 4096) {
                over4K++;
                lines.push("[>4K Comp] " + comp.name + " (" + comp.width + "x" + comp.height + ")");
            }
        }

        for (var i = 1; i <= proj.numItems; i++) {
            var item = proj.item(i);
            if (item instanceof FootageItem && !(item.mainSource instanceof SolidSource)) {
                if (item.usedIn.length === 0) unusedItems++;
                try {
                    if (item.file) {
                        var key = item.file.fsName.toLowerCase();
                        if (footageMap[key]) duplicateCount++;
                        else footageMap[key] = item;
                    }
                } catch (err) {}
                if (item.width > 4096 || item.height > 4096) {
                    over4K++;
                    lines.push("[>4K Footage] " + item.name + " (" + item.width + "x" + item.height + ")");
                }
            }
        }

        var headerLines = [
            "Scope: " + (activeCompOnly ? "Active Comp" : "Entire Project"),
            "Active/JS Expressions: " + exprList.length + " (Heavy: " + heavyCount + ", Disabled: " + disabledExprCount + ")",
            "Duplicate Footage Refs: " + duplicateCount,
            "Unused Project Items: " + unusedItems,
            "Empty Comps: " + emptyComps,
            ">4K Items: " + over4K,
            "----------------------------------------"
        ];

        for (var k = 0; k < exprList.length; k++) {
            var entry = exprList[k];
            lines.push(
                (entry.isHeavy ? "[HEAVY] " : "[EXPR]  ") +
                entry.comp.name + " -> [" + entry.layer.index + "] " + entry.layer.name + " -> " + entry.prop.name
            );
        }

        state.lastScan = {
            expressions: exprList.length,
            heavyExpressions: heavyCount,
            duplicates: duplicateCount,
            unused: unusedItems,
            emptyComps: emptyComps,
            over4K: over4K,
            report: headerLines.concat(lines).join("\n")
        };

        return state.lastScan;
    }

    function cleanAndMergeBins() {
        var proj = app.project;
        if (!proj) return { summary: "No open project.", details: [] };

        var masterByPath = {};
        var merged = 0;
        var removedUnused = 0;
        var details = [];

        app.beginUndoGroup("CleanComp: Clean & Merge Bins");
        try {
            var footageItems = [];
            for (var i = 1; i <= proj.numItems; i++) {
                var it = proj.item(i);
                if (it instanceof FootageItem && !(it.mainSource instanceof SolidSource) && it.file) {
                    footageItems.push(it);
                }
            }

            for (var f = 0; f < footageItems.length; f++) {
                var item = footageItems[f];
                var key = item.file.fsName.toLowerCase();
                if (!masterByPath[key]) {
                    masterByPath[key] = item;
                } else {
                    var master = masterByPath[key];
                    var masterBin = getItemBinPath(master);
                    var dupBin = getItemBinPath(item);
                    var swapped = 0;

                    for (var c = 1; c <= proj.numItems; c++) {
                        var comp = proj.item(c);
                        if (!(comp instanceof CompItem)) continue;
                        for (var l = 1; l <= comp.numLayers; l++) {
                            var layer = comp.layer(l);
                            if (layer instanceof AVLayer && layer.source === item) {
                                layer.replaceSource(master, false);
                                merged++;
                                swapped++;
                                details.push(
                                    "  @ " + comp.name + " > [" + layer.index + "] " + layer.name +
                                    " (" + dupBin + item.name + " -> " + masterBin + master.name + ")"
                                );
                            }
                        }
                    }

                    if (swapped === 0) {
                        details.push("[MERGED BIN REF] " + dupBin + item.name + " -> " + masterBin + master.name);
                    }
                }
            }

            for (var u = proj.numItems; u >= 1; u--) {
                var candidate = proj.item(u);
                if (candidate instanceof FootageItem && !(candidate.mainSource instanceof SolidSource)) {
                    if (candidate.usedIn.length === 0) {
                        details.push("[REMOVED UNUSED] " + getItemBinPath(candidate) + candidate.name);
                        candidate.remove();
                        removedUnused++;
                    }
                }
            }
        } finally {
            app.endUndoGroup();
        }

        return {
            summary: "Merged " + merged + " refs, removed " + removedUnused + " unused",
            details: details
        };
    }

    function toggleDraftMode(enable) {
        var proj = app.project;
        if (!proj) return "No open project.";

        app.beginUndoGroup("CleanComp: Toggle Draft Mode");
        try {
            if (enable) {
                state.draftSnapshot = [];
                for (var i = 1; i <= proj.numItems; i++) {
                    var comp = proj.item(i);
                    if (!(comp instanceof CompItem)) continue;
                    var layerStates = [];
                    for (var l = 1; l <= comp.numLayers; l++) {
                        var layer = comp.layer(l);
                        layerStates.push({ layer: layer, motionBlur: layer.motionBlur });
                        layer.motionBlur = false;
                    }
                    state.draftSnapshot.push({ comp: comp, layers: layerStates });
                }
                return "Draft Mode ON (motion blur paused).";
            } else {
                for (var s = 0; s < state.draftSnapshot.length; s++) {
                    var entry = state.draftSnapshot[s];
                    for (var r = 0; r < entry.layers.length; r++) {
                        try {
                            entry.layers[r].layer.motionBlur = entry.layers[r].motionBlur;
                        } catch (e) {}
                    }
                }
                state.draftSnapshot = [];
                return "Draft Mode OFF (motion blur restored).";
            }
        } finally {
            app.endUndoGroup();
        }
    }

    function freezeExpressions(activeCompOnly) {
        var targets = collectProjectExpressions(activeCompOnly);
        if (targets.length === 0) {
            return activeCompOnly
                ? "No active expressions in active comp."
                : "No active expressions in project.";
        }

        var baked = 0;
        var alreadyDisabled = 0;
        var skipped = [];
        var entriesByLayer = {};

        app.beginUndoGroup("CleanComp: Freeze Expressions");
        try {
            for (var i = 0; i < targets.length; i++) {
                var t = targets[i];
                var prop = t.prop;
                var layer = t.layer;
                var comp = t.comp;
                var label = comp.name + " > [" + layer.index + "] " + layer.name + " -> " + prop.name;

                if (!prop.expressionEnabled) {
                    alreadyDisabled++;
                    skipped.push(label + " (already disabled)");
                    continue;
                }
                if (layer.locked) {
                    skipped.push(label + " (locked)");
                    continue;
                }
                if (!prop.canVaryOverTime) {
                    skipped.push(label + " (static)");
                    continue;
                }

                try {
                    var keysBefore = prop.numKeys;
                    var pathSteps = getPropertyPath(layer, prop);

                    var layerKey = comp.id + "_" + layer.index;
                    if (!entriesByLayer[layerKey]) {
                        entriesByLayer[layerKey] = {
                            layer: layer,
                            list: readFrozenEntries(layer.comment).entries
                        };
                    }

                    var pathSig = pathSteps.length + ":" + (pathSteps.length ? pathSteps[pathSteps.length - 1].m + "#" + pathSteps[pathSteps.length - 1].i : "");
                    var exists = false;
                    for (var r = 0; r < entriesByLayer[layerKey].list.length; r++) {
                        var ex = entriesByLayer[layerKey].list[r];
                        var exLast = ex.path && ex.path.length ? ex.path[ex.path.length - 1] : null;
                        var exSig = (ex.path ? ex.path.length : 0) + ":" + (exLast ? exLast.m + "#" + exLast.i : "");
                        if (exSig === pathSig) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) {
                        entriesByLayer[layerKey].list.push({
                            path: pathSteps,
                            expr: t.expression,
                            prevKeys: keysBefore
                        });
                    }

                    comp.openInViewer();
                    if (app.activeViewer) {
                        try { app.activeViewer.setActive(); } catch (eAct) {}
                    }

                    var prevProps = [];
                    for (var s = 0; s < comp.selectedProperties.length; s++) {
                        prevProps.push(comp.selectedProperties[s]);
                        comp.selectedProperties[s].selected = false;
                    }
                    for (var l = 1; l <= comp.numLayers; l++) {
                        comp.layer(l).selected = (comp.layer(l) === layer);
                    }

                    prop.selected = true;
                    app.executeCommand(2639);

                    if (prop.numKeys > keysBefore || !prop.expressionEnabled) {
                        baked++;
                    } else {
                        skipped.push(label + " (2639 no-op)");
                    }

                    prop.selected = false;
                    for (var p = 0; p < prevProps.length; p++) {
                        try { prevProps[p].selected = true; } catch (eSel) {}
                    }
                } catch (err) {
                    skipped.push(label + " (" + err.toString() + ")");
                }
            }

            for (var k in entriesByLayer) {
                if (!entriesByLayer.hasOwnProperty(k)) continue;
                writeFrozenEntries(entriesByLayer[k].layer, entriesByLayer[k].list);
            }
        } finally {
            app.endUndoGroup();
        }

        if (skipped.length > 0) {
            state.lastScan.report =
                "Freeze summary: baked " + baked + ", disabled " + alreadyDisabled + ", skipped " + (skipped.length - alreadyDisabled) + "\n" +
                skipped.join("\n") +
                "\n========================================\n" +
                (state.lastScan.report || "");
        }

        if (baked === 0 && alreadyDisabled > 0) {
            return "All " + alreadyDisabled + " expression(s) already disabled.";
        }
        return "Baked " + baked + " property(s)" + (alreadyDisabled ? ", " + alreadyDisabled + " already disabled" : "") + ".";
    }

    function unfreezeExpressions(activeCompOnly) {
        var comps = getTargetComps(activeCompOnly);
        if (comps.length === 0) return "No target composition found.";

        var restored = 0;
        var missing = 0;

        app.beginUndoGroup("CleanComp: Unfreeze Expressions");
        try {
            for (var i = 0; i < comps.length; i++) {
                var comp = comps[i];
                for (var l = 1; l <= comp.numLayers; l++) {
                    var layer = comp.layer(l);
                    var parsed = readFrozenEntries(layer.comment);
                    if (!parsed.entries || parsed.entries.length === 0) continue;

                    var remaining = [];
                    for (var e = 0; e < parsed.entries.length; e++) {
                        var entry = parsed.entries[e];
                        var prop = resolvePropertyPath(layer, entry.path);
                        if (!prop || !prop.canSetExpression) {
                            missing++;
                            remaining.push(entry);
                            continue;
                        }
                        try {
                            var keepFrom = Math.max(0, Number(entry.prevKeys || 0));
                            while (prop.numKeys > keepFrom) {
                                prop.removeKey(prop.numKeys);
                            }
                            prop.expression = entry.expr;
                            prop.expressionEnabled = true;
                            restored++;
                        } catch (err) {
                            missing++;
                            remaining.push(entry);
                        }
                    }
                    writeFrozenEntries(layer, remaining);
                }
            }
        } finally {
            app.endUndoGroup();
        }

        if (restored === 0 && missing === 0) {
            return "No CleanComp frozen property records found.";
        }
        return "Restored " + restored + " expression(s)" + (missing ? ", " + missing + " unresolved" : ".");
    }

    function purgeCachesCrossPlatform() {
        try {
            app.purge(PurgeTarget.ALL_CACHES);
            return "Purged memory & disk caches.";
        } catch (e) {
            try {
                app.executeCommand(10200);
                return "Triggered Purge All Memory & Disk Cache.";
            } catch (err) {
                return "Unable to purge caches automatically.";
            }
        }
    }

    function copyToClipboard(text) {
        var str = String(text || "");
        if (!str) return false;

        try {
            if (IS_MAC) {
                var escapedMac = str.replace(/'/g, "'\\''");
                system.callSystem("printf '%s' '" + escapedMac + "' | pbcopy");
                return true;
            } else {
                var escapedWin = str.replace(/"/g, '""');
                system.callSystem('cmd.exe /c echo "' + escapedWin + '" | clip');
                return true;
            }
        } catch (e) {
            return false;
        }
    }

    function buildUI(obj) {
        var win = (obj instanceof Panel)
            ? obj
            : new Window("palette", "CleanComp", undefined, { resizeable: true });

        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 0;
        win.margins = 0;
        safeSetBg(win, COLORS.bg);

        var header = win.add("group");
        header.orientation = "row";
        header.alignChildren = ["fill", "center"];
        header.margins = [12, 10, 12, 8];

        var title = header.add("statictext", undefined, "CleanComp");
        title.graphics.font = ScriptUI.newFont("dialog", "BOLD", 12);
        safeSetFg(title, COLORS.text);

        var ver = header.add("statictext", undefined, SCRIPT_VERSION);
        ver.alignment = ["right", "center"];
        safeSetFg(ver, COLORS.muted);

        addDivider(win);

        var body = win.add("group");
        body.orientation = "column";
        body.alignChildren = ["fill", "top"];
        body.alignment = ["fill", "fill"];
        body.margins = [12, 10, 12, 10];
        body.spacing = 8;

        var card = body.add("group");
        card.orientation = "column";
        card.alignChildren = ["center", "center"];
        card.alignment = ["fill", "top"];
        card.margins = [10, 10, 10, 10];
        card.spacing = 3;
        safeSetBg(card, COLORS.card);

        var heroStat = card.add("statictext", undefined, "Ready to Audit");
        heroStat.alignment = ["fill", "center"];
        heroStat.justify = "center";
        heroStat.graphics.font = ScriptUI.newFont("dialog", "BOLD", 13);
        safe