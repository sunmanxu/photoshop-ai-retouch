/* 精简版 CSInterface（只保留本项目用到的能力） */
(function () {
  function CSInterface() {}

  CSInterface.prototype.evalScript = function (script, callback) {
    var cb = callback || function () {};
    if (window.__adobe_cep__ && window.__adobe_cep__.evalScript) {
      window.__adobe_cep__.evalScript(script, cb);
    } else {
      cb("EvalScript error.");
    }
  };

  CSInterface.prototype.getSystemPath = function (type) {
    try {
      return decodeURI(window.__adobe_cep__.getSystemPath(type));
    } catch (e) {
      return "";
    }
  };

  CSInterface.prototype.getHostEnvironment = function () {
    try {
      return JSON.parse(window.__adobe_cep__.getHostEnvironment());
    } catch (e) {
      return null;
    }
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    try {
      window.__adobe_cep__.addEventListener(type, listener, obj);
    } catch (e) {}
  };

  window.CSInterface = CSInterface;

  window.SystemPath = window.SystemPath || {
    USER_DATA: "userData",
    COMMON_FILES: "commonFiles",
    MY_DOCUMENTS: "myDocuments",
    APPLICATION: "application",
    EXTENSION: "extension",
    HOST_APPLICATION: "hostApplication",
    TEMP: "temp"
  };
})();
