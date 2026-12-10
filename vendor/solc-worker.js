"use strict";
self.onmessage = function (e) {
  try {
    if (typeof Module === "undefined" || typeof Module.cwrap !== "function") {
      importScripts("soljson.min.js");
    }
    if (typeof Module === "undefined" || typeof Module.cwrap !== "function") {
      throw new Error("编译器模块未正确加载");
    }
    var version = Module.cwrap("solidity_version", "string", [])();
    var compile = Module.cwrap("solidity_compile", "string", ["string", "number", "number"]);
    var output = compile(e.data.input, 0, 0);
    self.postMessage({ ok: true, version: version, output: output });
  } catch (err) {
    self.postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};
