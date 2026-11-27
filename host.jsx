// ============================================================
//  AI 选区重绘 — ExtendScript 宿主（CEP 版）
//  ExtendScript 是 ES3，注意不能用 const/let/箭头函数
// ============================================================

function _px(v) {
    try { return v.as ? v.as("px") : Number(v); } catch (e) { return Number(v); }
}

function _selBounds(doc) {
    try {
        var b = doc.selection.bounds;
        var l = _px(b[0]), t = _px(b[1]), r = _px(b[2]), bt = _px(b[3]);
        if (r - l < 1 || bt - t < 1) return null;
        return { left: l, top: t, right: r, bottom: bt };
    } catch (e) {
        return null;
    }
}

function ping() { return "pong"; }

// 确保目标文件所在目录存在
function _ensureDir(file) {
    try {
        var p = file.parent;
        if (!p) return false;
        if (!p.exists) return p.create();
        return true;
    } catch (e) {
        return false;
    }
}

// 保存 PNG，多路兜底（PS 2025 对 saveAs 参数比较挑）
function _savePng(doc, file) {
    var oldDlg = app.displayDialogs;
    try { app.displayDialogs = DialogModes.ALL; } catch (e) {}

    var opts = new PNGSaveOptions();
    try { opts.interlaced = false; } catch (e1) {}
    try { opts.compression = 6; } catch (e2) {}

    var ok = false;

    // 1) 四参数（带扩展名类型）
    try { doc.saveAs(file, opts, true, Extension.LOWERCASE); ok = true; } catch (eA) { ok = false; }

    // 2) 三参数
    if (!ok) { try { doc.saveAs(file, opts, true); ok = true; } catch (eB) { ok = false; } }

    // 3) 拼合后再存（最后手段）
    if (!ok) {
        try {
            doc.flatten();
            doc.saveAs(file, opts, true, Extension.LOWERCASE);
            ok = true;
        } catch (eC) { ok = false; }
    }

    try { app.displayDialogs = oldDlg; } catch (e3) {}
    return ok;
}

// ------------------------------------------------------------
// 把当前选区导出成 PNG，返回 OK + 分隔数据
// 返回格式: OK\u0001left,top,right,bottom,outW,outH
// ------------------------------------------------------------
function exportSelectionToFile(path, maxSide) {
    var doc = app.activeDocument;
    if (!doc) return "ERR:请先打开一个文档";

    var sel = _selBounds(doc);
    if (!sel) return "ERR:没有选区，请先用选框或套索圈出一块";

    var oldUnits = app.preferences.rulerUnits;
    var oldDialogs = app.displayDialogs;
    app.preferences.rulerUnits = Units.PIXELS;
    app.displayDialogs = DialogModes.NO;

    var tmpDoc = null;
    try {
        var w = Math.round(sel.right - sel.left);
        var h = Math.round(sel.bottom - sel.top);

        executeAction(charIDToTypeID("copy"), undefined, DialogModes.NO);

        tmpDoc = app.documents.add(w, h, doc.resolution, "选区", NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
        executeAction(charIDToTypeID("past"), undefined, DialogModes.NO);

        var curW = tmpDoc.width, curH = tmpDoc.height;
        if (maxSide && Math.max(curW, curH) > maxSide) {
            var ratio = maxSide / Math.max(curW, curH);
            tmpDoc.resizeImage(Math.round(curW * ratio), Math.round(curH * ratio), doc.resolution, ResampleMethod.BICUBICSHARPER);
        }

        var f = new File(path);
        if (!_ensureDir(f)) return "ERR:无法创建临时目录 " + f.fsName;

        if (!_savePng(tmpDoc, f)) {
            return "ERR:保存选区截图失败（" + f.fsName + "）";
        }
        if (!f.exists || f.length < 10) {
            return "ERR:截图文件写出为空（" + f.fsName + "）";
        }

        var outW = Math.round(tmpDoc.width);
        var outH = Math.round(tmpDoc.height);

        tmpDoc.close(SaveOptions.DONOTSAVECHANGES);
        tmpDoc = null;

        app.activeDocument = doc;

        return "OK|" + sel.left + "," + sel.top + "," + sel.right + "," + sel.bottom + "," + outW + "," + outH + "|" + f.fsName;
    } catch (e) {
        return "ERR:" + e.message + (e.line ? (" (行 " + e.line + ")") : "");
    } finally {
        try { if (tmpDoc) tmpDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
        app.preferences.rulerUnits = oldUnits;
        app.displayDialogs = oldDialogs;
        try { app.activeDocument = doc; } catch (e3) {}
    }
}

// ------------------------------------------------------------
// 把结果图贴回原文档的选区位置，并拉伸到选区原始尺寸
// ------------------------------------------------------------
function applyImageToSelection(path, left, top, width, height) {
    var doc = app.activeDocument;
    if (!doc) return "ERR:原文档已关闭";

    var oldUnits = app.preferences.rulerUnits;
    var oldDialogs = app.displayDialogs;
    app.preferences.rulerUnits = Units.PIXELS;
    app.displayDialogs = DialogModes.NO;

    var srcDoc = null;
    try {
        var f = new File(path);
        if (!f.exists) return "ERR:结果图文件不存在";

        srcDoc = app.open(f);
        srcDoc.resizeImage(width, height, doc.resolution, ResampleMethod.BICUBICSHARPER);
        srcDoc.selection.selectAll();
        srcDoc.selection.copy();
        srcDoc.close(SaveOptions.DONOTSAVECHANGES);
        srcDoc = null;

        app.activeDocument = doc;
        try { doc.selection.deselect(); } catch (eD) {}

        doc.paste();

        var layer = doc.activeLayer;
        var lb = layer.bounds;
        var lw = _px(lb[2]) - _px(lb[0]);
        var lh = _px(lb[3]) - _px(lb[1]);

        if (lw > 0 && lh > 0) {
            var sx = (width / lw) * 100;
            var sy = (height / lh) * 100;
            if (Math.abs(sx - 100) > 0.1 || Math.abs(sy - 100) > 0.1) {
                layer.resize(sx, sy, AnchorPosition.TOPLEFT);
            }
            var nb = layer.bounds;
            var dx = left - _px(nb[0]);
            var dy = top - _px(nb[1]);
            if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) layer.translate(dx, dy);
        }

        return "OK";
    } catch (e) {
        return "ERR:" + e.message;
    } finally {
        try { if (srcDoc) srcDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
        app.preferences.rulerUnits = oldUnits;
        app.displayDialogs = oldDialogs;
    }
}

// ------------------------------------------------------------
// 诊断：报告当前环境
// ------------------------------------------------------------
function diagnose() {
    var info = "version=" + app.version;
    info += "|docs=" + app.documents.length;
    try {
        if (app.documents.length > 0) {
            info += "|doc=" + app.activeDocument.name;
            var sel = _selBounds(app.activeDocument);
            info += "|hasSel=" + (sel ? "1" : "0");
        }
    } catch (e) {}
    return info;
}
