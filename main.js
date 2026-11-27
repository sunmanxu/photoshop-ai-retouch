/* ============================================================
 *  AI 选区重绘 — CEP 面板主逻辑
 * ============================================================ */
(function () {
  "use strict";

  var cs = new CSInterface();

  /* ---------------- 配置 ---------------- */
  var DEFAULTS = {
    provider: "volc",
    apiKey: "",
    model: "doubao-seedream-4-0-250828",
    endpoint: "",
    maxSide: 1536
  };

  var CFG = (function () {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    try {
      var raw = localStorage.getItem("ps-ai-retouch");
      if (raw) {
        var p = JSON.parse(raw);
        for (var k2 in p) if (p.hasOwnProperty(k2)) o[k2] = p[k2];
      }
    } catch (e) {}
    return o;
  })();

  function saveCfg() {
    try { localStorage.setItem("ps-ai-retouch", JSON.stringify(CFG)); } catch (e) {}
  }

  /* ---------------- 状态 ---------------- */
  var S = { base: null, busy: false, lastOut: null };

  /* ---------------- 临时目录 ---------------- */
  var TMP = (function () {
    var d = "";
    try { d = window.cep.fs.getTemporaryDirectory(); } catch (e) {}
    if (!d) d = "C:/Windows/Temp";
    d = String(d).replace(/\\/g, "/");
    var dir = d + "/ps_ai_retouch";
    try { window.cep.fs.mkdir(dir); } catch (e) {}
    return dir;
  })();

  /* ---------------- base64 工具 ---------------- */
  function cleanB64(s) {
    return String(s || "").replace(/^data:[^;]+;base64,/, "").replace(/[\r\n\t ]/g, "");
  }

  function ab2b64(buf) {
    var u8 = new Uint8Array(buf);
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function readB64(path) {
    var encs = [];
    try { if (window.cep && window.cep.encoding) encs.push(window.cep.encoding.Base64); } catch (e) {}
    encs.push("base64", "Base64", 1);

    for (var i = 0; i < encs.length; i++) {
      try {
        var r = window.cep.fs.readFile(path, encs[i]);
        if (r && r.err === 0 && r.data && r.data.length > 20 && /^[A-Za-z0-9+/=\r\n\t ]+$/.test(r.data)) {
          return cleanB64(r.data);
        }
      } catch (e) {}
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", "file:///" + String(path).replace(/\\/g, "/"), false);
      xhr.responseType = "arraybuffer";
      xhr.send();
      if (xhr.response && xhr.response.byteLength) return ab2b64(xhr.response);
    } catch (e) {}
    return null;
  }

  function writeB64(path, b64) {
    var data = cleanB64(b64);
    var encs = [];
    try { if (window.cep && window.cep.encoding) encs.push(window.cep.encoding.Base64); } catch (e) {}
    encs.push("base64", "Base64", 1);

    for (var i = 0; i < encs.length; i++) {
      try {
        var r = window.cep.fs.writeFile(path, data, encs[i]);
        if (r && r.err === 0) return true;
      } catch (e) {}
    }
    return false;
  }

  /* ---------------- 调宿主脚本 ---------------- */
  function jsx(script) {
    return new Promise(function (resolve, reject) {
      cs.evalScript(script, function (res) {
        if (!res || res === "EvalScript error." || res === "undefined") {
          reject(new Error("PS 没有响应脚本（可能没打开文档，或宿主脚本未加载）"));
        } else {
          resolve(res);
        }
      });
    });
  }

  /* ---------------- 界面 ---------------- */
  var chat = document.getElementById("chat");
  var input = document.getElementById("input");
  var btnSend = document.getElementById("btnSend");
  var btnRead = document.getElementById("btnRead");

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function scrollBottom() {
    try { chat.scrollTop = chat.scrollHeight; } catch (e) {}
  }

  function makeBubble(kind) {
    var row = document.createElement("div");
    row.className = "row " + (kind === "user" ? "user" : "ai");
    var b = document.createElement("div");
    b.className = "bubble " + kind;
    row.appendChild(b);
    chat.appendChild(row);
    return { row: row, bubble: b };
  }

  function addMsg(kind, text, imgB64, actions) {
    var o = makeBubble(kind);
    o.bubble.innerHTML = esc(text);
    if (imgB64) {
      var im = document.createElement("img");
      im.src = "data:image/png;base64," + cleanB64(imgB64);
      o.bubble.appendChild(im);
    }
    if (actions && actions.length) {
      var act = document.createElement("div");
      act.className = "act";
      actions.forEach(function (a) {
        var btn = document.createElement("button");
        if (a.ghost) btn.className = "ghost";
        if (a.disabled) btn.disabled = true;
        btn.textContent = a.label;
        btn.onclick = function () { a.onClick(btn); };
        act.appendChild(btn);
      });
      o.bubble.appendChild(act);
    }
    scrollBottom();
    return o;
  }

  function addWaiting(text) {
    var o = makeBubble("ai");
    o.bubble.innerHTML = esc(text) + ' <span class="dots"><i></i><i></i><i></i></span>';
    scrollBottom();
    return o.row;
  }

  function drop(el) {
    try { if (el && el.parentNode) el.parentNode.removeChild(el); } catch (e) {}
  }

  function busy(on) {
    S.busy = on;
    btnSend.disabled = on;
    btnRead.disabled = on;
  }

  /* ---------------- 读选区 ---------------- */
  function doRead() {
    var path = TMP + "/sel_" + Date.now() + ".png";
    var maxSide = Math.max(256, Math.min(4096, Number(CFG.maxSide) || 1536));
    var call = "exportSelectionToFile(" + JSON.stringify(path) + ", " + maxSide + ")";

    return jsx(call).then(function (r) {
      r = String(r);
      if (r.indexOf("OK") !== 0) throw new Error(r.replace(/^ERR:/, ""));

      var seg = r.slice(3).split("|");
      var arr = (seg[0] || "").split(",");
      var left = Number(arr[0]), top = Number(arr[1]), right = Number(arr[2]), bottom = Number(arr[3]);
      var realPath = seg[1] || path;

      var b64 = readB64(realPath);
      if (!b64) throw new Error("读不出导出的图片：" + realPath);

      S.base = {
        b64: b64,
        path: realPath,
        bounds: { left: left, top: top, right: right, bottom: bottom },
        w: Math.round(right - left),
        h: Math.round(bottom - top)
      };

      addMsg("user", "已读取选区 " + S.base.w + " × " + S.base.h + " px", b64);
      return S.base;
    });
  }

  /* ---------------- 发送 ---------------- */
  function doSend() {
    var text = String(input.value || "").trim();
    if (!text || S.busy) return;

    if (!S.base) {
      addMsg("err", "先点「读取选区」，把要改的那块圈出来");
      return;
    }

    input.value = "";
    addMsg("user", text);

    var wait = addWaiting("正在生成");
    busy(true);

    callAPI(S.base.b64, text)
      .then(function (outB64) {
        drop(wait);
        var op = TMP + "/out_" + Date.now() + ".png";
        if (!writeB64(op, outB64)) throw new Error("无法写入临时文件：" + op);
        S.lastOut = op;

        addMsg("ai", "改好了。不满意可以继续说，或者点「重读」重新圈选。", outB64, [
          { label: "应用到选区", onClick: function (btn) { applyOut(op, outB64, btn); } },
          { label: "丢弃", ghost: true, onClick: function (btn) { drop(btn.closest(".row")); } }
        ]);
        busy(false);
      })
      .catch(function (e) {
        drop(wait);
        addMsg("err", e && e.message ? e.message : String(e));
        busy(false);
      });
  }

  /* ---------------- 贴回 ---------------- */
  function applyOut(path, b64, btn) {
    if (!S.base) return;
    var b = S.base.bounds;

    writeB64(path, b64);

    var call = "applyImageToSelection(" + JSON.stringify(path) + ", " +
      b.left + ", " + b.top + ", " + S.base.w + ", " + S.base.h + ")";

    btn.disabled = true;
    btn.textContent = "正在贴回…";
    busy(true);

    jsx(call)
      .then(function (r) {
        r = String(r);
        if (r.indexOf("OK") === 0) {
          btn.textContent = "已应用";
          addMsg("ai", "已贴回选区并拉伸到 " + S.base.w + " × " + S.base.h + "，生成在新图层上，可以撤销。");
        } else {
          btn.disabled = false;
          btn.textContent = "应用到选区";
          addMsg("err", r.replace(/^ERR:/, ""));
        }
        busy(false);
      })
      .catch(function (e) {
        btn.disabled = false;
        btn.textContent = "应用到选区";
        addMsg("err", e && e.message ? e.message : String(e));
        busy(false);
      });
  }

  /* ---------------- 接口 ---------------- */
  function postJSON(url, body, key) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open("POST", url, true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Authorization", "Bearer " + key);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var text = xhr.responseText || "";
        var json = null;
        try { json = JSON.parse(text); } catch (e) {}

        if (xhr.status >= 200 && xhr.status < 300) {
          if (!json) return reject(new Error("接口返回不是 JSON：" + text.slice(0, 200)));
          return resolve(json);
        }
        var msg = text.slice(0, 300);
        if (json && json.error) msg = json.error.message || json.error.code || msg;
        if (json && json.message) msg = json.message;
        reject(new Error("接口报错 " + xhr.status + "：" + msg));
      };
      xhr.onerror = function () { reject(new Error("网络请求失败，检查网络或接口地址")); };
      xhr.send(JSON.stringify(body));
    });
  }

  function urlToB64(url) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.responseType = "arraybuffer";
      xhr.onload = function () {
        if (xhr.response && xhr.response.byteLength) resolve(ab2b64(xhr.response));
        else reject(new Error("下载结果图失败"));
      };
      xhr.onerror = function () { reject(new Error("下载结果图失败（网络）")); };
      xhr.send();
    });
  }

  function callAPI(b64, prompt) {
    if (!CFG.apiKey) return Promise.reject(new Error("还没填 API Key，点右上角「设置」"));

    if (CFG.provider === "volc") {
      var url = CFG.endpoint || "https://ark.cn-beijing.volces.com/api/v3/images/generations";
      var body = {
        model: CFG.model || "doubao-seedream-4-0-250828",
        prompt: prompt,
        image: "data:image/png;base64," + b64,
        size: "2K",
        sequential_image_generation: "disabled",
        response_format: "b64_json",
        watermark: false
      };
      return postJSON(url, body, CFG.apiKey).then(function (r) {
        var d = (r.data && r.data[0]) || {};
        if (d.b64_json) return cleanB64(d.b64_json);
        if (d.url) return urlToB64(d.url);
        throw new Error("接口没返回图片：" + JSON.stringify(r).slice(0, 200));
      });
    }

    if (CFG.provider === "dash") {
      var url2 = CFG.endpoint || "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
      var body2 = {
        model: CFG.model || "qwen-image-edit",
        input: {
          messages: [{ role: "user", content: [{ image: "data:image/png;base64," + b64 }, { text: prompt }] }]
        },
        parameters: { n: 1, watermark: false }
      };
      return postJSON(url2, body2, CFG.apiKey).then(function (r) {
        var ch = r.output && r.output.choices && r.output.choices[0];
        var parts = (ch && ch.message && ch.message.content) || [];
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].image) return urlToB64(parts[i].image);
        }
        throw new Error("接口没返回图片：" + JSON.stringify(r).slice(0, 200));
      });
    }

    if (CFG.provider === "openai") {
      if (!CFG.endpoint) return Promise.reject(new Error("自定义接口需要填接口地址"));
      var body3 = {
        model: CFG.model,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: "data:image/png;base64," + b64 } }
          ]
        }]
      };
      return postJSON(CFG.endpoint, body3, CFG.apiKey).then(function (r) {
        var c = r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content;
        var str = typeof c === "string" ? c : JSON.stringify(c);
        var m1 = str.match(/data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)/);
        if (m1) return m1[1];
        var m2 = str.match(/https?:\/\/[^\s"')\]]+\.(png|jpg|jpeg|webp)/);
        if (m2) return urlToB64(m2[0]);
        throw new Error("自定义接口返回里没找到图片");
      });
    }

    return Promise.reject(new Error("未知服务商"));
  }

  /* ---------------- 设置 ---------------- */
  var PROVIDERS = [
    { id: "volc", label: "火山方舟", model: "doubao-seedream-4-0-250828" },
    { id: "dash", label: "阿里百炼", model: "qwen-image-edit" },
    { id: "openai", label: "自定义", model: "" }
  ];

  var picking = CFG.provider;
  var mask = document.getElementById("mask");
  var sheet = document.getElementById("sheet");
  var fKey = document.getElementById("fKey");
  var fModel = document.getElementById("fModel");
  var fEndpoint = document.getElementById("fEndpoint");
  var fMax = document.getElementById("fMax");
  var rowEndpoint = document.getElementById("rowEndpoint");
  var segProvider = document.getElementById("segProvider");

  function buildSegs() {
    segProvider.innerHTML = "";
    PROVIDERS.forEach(function (p) {
      var b = document.createElement("button");
      b.className = "seg" + (p.id === picking ? " on" : "");
      b.textContent = p.label;
      b.onclick = function () {
        picking = p.id;
        Array.prototype.forEach.call(segProvider.children, function (c) { c.className = "seg"; });
        b.className = "seg on";
        rowEndpoint.className = p.id === "openai" ? "field" : "field hide";
        if (!fModel.value || PROVIDERS.some(function (x) { return x.model === fModel.value; })) {
          fModel.value = p.model;
        }
      };
      segProvider.appendChild(b);
    });
  }

  function openSettings() {
    picking = CFG.provider;
    fKey.value = CFG.apiKey || "";
    fModel.value = CFG.model || "";
    fEndpoint.value = CFG.endpoint || "";
    fMax.value = String(CFG.maxSide || 1536);
    buildSegs();
    rowEndpoint.className = CFG.provider === "openai" ? "field" : "field hide";
    mask.classList.remove("hide");
    sheet.classList.remove("hide");
  }

  function closeSettings() {
    mask.classList.add("hide");
    sheet.classList.add("hide");
  }

  function doSaveSettings() {
    CFG.provider = picking;
    CFG.apiKey = String(fKey.value || "").trim();
    CFG.model = String(fModel.value || "").trim();
    CFG.endpoint = String(fEndpoint.value || "").trim();
    var m = Number(fMax.value);
    CFG.maxSide = m && m >= 256 ? Math.min(4096, m) : 1536;
    saveCfg();
    closeSettings();
    addMsg("sys", "设置已保存。");
  }

  /* ---------------- 绑定 ---------------- */
  document.getElementById("btnGear").onclick = openSettings;
  document.getElementById("btnCancel").onclick = closeSettings;
  document.getElementById("btnSave").onclick = doSaveSettings;
  mask.onclick = closeSettings;

  btnRead.onclick = function () {
    if (S.busy) return;
    busy(true);
    doRead()
      .then(function () { busy(false); })
      .catch(function (e) { busy(false); addMsg("err", e && e.message ? e.message : String(e)); });
  };

  document.getElementById("btnAgain").onclick = function () {
    if (S.busy) return;
    S.base = null;
    busy(true);
    doRead()
      .then(function () { busy(false); })
      .catch(function (e) { busy(false); addMsg("err", e && e.message ? e.message : String(e)); });
  };

  document.getElementById("btnClear").onclick = function () {
    chat.innerHTML = "";
  };

  btnSend.onclick = doSend;

  input.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      doSend();
    }
  });

  /* ---------------- 启动 ---------------- */
  function boot() {
    addMsg("ai", "你好。用选框工具圈出要改的一块，点下面「读取选区」，然后直接说想怎么改。");

    jsx("ping()")
      .then(function () {
        if (!CFG.apiKey) addMsg("sys", "还没配置密钥，点右上角「设置」填一下就能用。");
      })
      .catch(function () {
        addMsg("err", "宿主脚本没加载成功，请重启 Photoshop 后再打开本面板。");
      });
  }

  if (document.readyState === "complete" || document.readyState === "interactive") {
    setTimeout(boot, 0);
  } else {
    document.addEventListener("DOMContentLoaded", boot);
  }
})();
