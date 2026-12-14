(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // node_modules/@capacitor/core/dist/index.js
  var ExceptionCode, CapacitorException, getPlatformId, createCapacitor, initCapacitorGlobal, Capacitor, registerPlugin, WebPlugin, encode, decode, CapacitorCookiesPluginWeb, CapacitorCookies, readBlobAsBase64, normalizeHttpHeaders, buildUrlParams, buildRequestInit, CapacitorHttpPluginWeb, CapacitorHttp, SystemBarsStyle, SystemBarType, SystemBarsPluginWeb, SystemBars;
  var init_dist = __esm({
    "node_modules/@capacitor/core/dist/index.js"() {
      (function(ExceptionCode2) {
        ExceptionCode2["Unimplemented"] = "UNIMPLEMENTED";
        ExceptionCode2["Unavailable"] = "UNAVAILABLE";
      })(ExceptionCode || (ExceptionCode = {}));
      CapacitorException = class extends Error {
        constructor(message, code, data) {
          super(message);
          this.message = message;
          this.code = code;
          this.data = data;
        }
      };
      getPlatformId = (win) => {
        var _a, _b;
        if (win === null || win === void 0 ? void 0 : win.androidBridge) {
          return "android";
        } else if ((_b = (_a = win === null || win === void 0 ? void 0 : win.webkit) === null || _a === void 0 ? void 0 : _a.messageHandlers) === null || _b === void 0 ? void 0 : _b.bridge) {
          return "ios";
        } else {
          return "web";
        }
      };
      createCapacitor = (win) => {
        const capCustomPlatform = win.CapacitorCustomPlatform || null;
        const cap = win.Capacitor || {};
        const Plugins = cap.Plugins = cap.Plugins || {};
        const getPlatform = () => {
          return capCustomPlatform !== null ? capCustomPlatform.name : getPlatformId(win);
        };
        const isNativePlatform = () => getPlatform() !== "web";
        const isPluginAvailable = (pluginName) => {
          const plugin = registeredPlugins.get(pluginName);
          if (plugin === null || plugin === void 0 ? void 0 : plugin.platforms.has(getPlatform())) {
            return true;
          }
          if (getPluginHeader(pluginName)) {
            return true;
          }
          return false;
        };
        const getPluginHeader = (pluginName) => {
          var _a;
          return (_a = cap.PluginHeaders) === null || _a === void 0 ? void 0 : _a.find((h) => h.name === pluginName);
        };
        const handleError = (err) => win.console.error(err);
        const registeredPlugins = /* @__PURE__ */ new Map();
        const registerPlugin2 = (pluginName, jsImplementations = {}) => {
          const registeredPlugin = registeredPlugins.get(pluginName);
          if (registeredPlugin) {
            console.warn(`Capacitor plugin "${pluginName}" already registered. Cannot register plugins twice.`);
            return registeredPlugin.proxy;
          }
          const platform = getPlatform();
          const pluginHeader = getPluginHeader(pluginName);
          let jsImplementation;
          const loadPluginImplementation = async () => {
            if (!jsImplementation && platform in jsImplementations) {
              jsImplementation = typeof jsImplementations[platform] === "function" ? jsImplementation = await jsImplementations[platform]() : jsImplementation = jsImplementations[platform];
            } else if (capCustomPlatform !== null && !jsImplementation && "web" in jsImplementations) {
              jsImplementation = typeof jsImplementations["web"] === "function" ? jsImplementation = await jsImplementations["web"]() : jsImplementation = jsImplementations["web"];
            }
            return jsImplementation;
          };
          const createPluginMethod = (impl, prop) => {
            var _a, _b;
            if (pluginHeader) {
              const methodHeader = pluginHeader === null || pluginHeader === void 0 ? void 0 : pluginHeader.methods.find((m) => prop === m.name);
              if (methodHeader) {
                if (methodHeader.rtype === "promise") {
                  return (options) => cap.nativePromise(pluginName, prop.toString(), options);
                } else {
                  return (options, callback) => cap.nativeCallback(pluginName, prop.toString(), options, callback);
                }
              } else if (impl) {
                return (_a = impl[prop]) === null || _a === void 0 ? void 0 : _a.bind(impl);
              }
            } else if (impl) {
              return (_b = impl[prop]) === null || _b === void 0 ? void 0 : _b.bind(impl);
            } else {
              throw new CapacitorException(`"${pluginName}" plugin is not implemented on ${platform}`, ExceptionCode.Unimplemented);
            }
          };
          const createPluginMethodWrapper = (prop) => {
            let remove;
            const wrapper = (...args) => {
              const p = loadPluginImplementation().then((impl) => {
                const fn = createPluginMethod(impl, prop);
                if (fn) {
                  const p2 = fn(...args);
                  remove = p2 === null || p2 === void 0 ? void 0 : p2.remove;
                  return p2;
                } else {
                  throw new CapacitorException(`"${pluginName}.${prop}()" is not implemented on ${platform}`, ExceptionCode.Unimplemented);
                }
              });
              if (prop === "addListener") {
                p.remove = async () => remove();
              }
              return p;
            };
            wrapper.toString = () => `${prop.toString()}() { [capacitor code] }`;
            Object.defineProperty(wrapper, "name", {
              value: prop,
              writable: false,
              configurable: false
            });
            return wrapper;
          };
          const addListener = createPluginMethodWrapper("addListener");
          const removeListener = createPluginMethodWrapper("removeListener");
          const addListenerNative = (eventName, callback) => {
            const call = addListener({ eventName }, callback);
            const remove = async () => {
              const callbackId = await call;
              removeListener({
                eventName,
                callbackId
              }, callback);
            };
            const p = new Promise((resolve2) => call.then(() => resolve2({ remove })));
            p.remove = async () => {
              console.warn(`Using addListener() without 'await' is deprecated.`);
              await remove();
            };
            return p;
          };
          const proxy = new Proxy({}, {
            get(_, prop) {
              switch (prop) {
                // https://github.com/facebook/react/issues/20030
                case "$$typeof":
                  return void 0;
                case "toJSON":
                  return () => ({});
                case "addListener":
                  return pluginHeader ? addListenerNative : addListener;
                case "removeListener":
                  return removeListener;
                default:
                  return createPluginMethodWrapper(prop);
              }
            }
          });
          Plugins[pluginName] = proxy;
          registeredPlugins.set(pluginName, {
            name: pluginName,
            proxy,
            platforms: /* @__PURE__ */ new Set([...Object.keys(jsImplementations), ...pluginHeader ? [platform] : []])
          });
          return proxy;
        };
        if (!cap.convertFileSrc) {
          cap.convertFileSrc = (filePath) => filePath;
        }
        cap.getPlatform = getPlatform;
        cap.handleError = handleError;
        cap.isNativePlatform = isNativePlatform;
        cap.isPluginAvailable = isPluginAvailable;
        cap.registerPlugin = registerPlugin2;
        cap.Exception = CapacitorException;
        cap.DEBUG = !!cap.DEBUG;
        cap.isLoggingEnabled = !!cap.isLoggingEnabled;
        return cap;
      };
      initCapacitorGlobal = (win) => win.Capacitor = createCapacitor(win);
      Capacitor = /* @__PURE__ */ initCapacitorGlobal(typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : {});
      registerPlugin = Capacitor.registerPlugin;
      WebPlugin = class {
        constructor() {
          this.listeners = {};
          this.retainedEventArguments = {};
          this.windowListeners = {};
        }
        addListener(eventName, listenerFunc) {
          let firstListener = false;
          const listeners = this.listeners[eventName];
          if (!listeners) {
            this.listeners[eventName] = [];
            firstListener = true;
          }
          this.listeners[eventName].push(listenerFunc);
          const windowListener = this.windowListeners[eventName];
          if (windowListener && !windowListener.registered) {
            this.addWindowListener(windowListener);
          }
          if (firstListener) {
            this.sendRetainedArgumentsForEvent(eventName);
          }
          const remove = async () => this.removeListener(eventName, listenerFunc);
          const p = Promise.resolve({ remove });
          return p;
        }
        async removeAllListeners() {
          this.listeners = {};
          for (const listener in this.windowListeners) {
            this.removeWindowListener(this.windowListeners[listener]);
          }
          this.windowListeners = {};
        }
        notifyListeners(eventName, data, retainUntilConsumed) {
          const listeners = this.listeners[eventName];
          if (!listeners) {
            if (retainUntilConsumed) {
              let args = this.retainedEventArguments[eventName];
              if (!args) {
                args = [];
              }
              args.push(data);
              this.retainedEventArguments[eventName] = args;
            }
            return;
          }
          listeners.forEach((listener) => listener(data));
        }
        hasListeners(eventName) {
          var _a;
          return !!((_a = this.listeners[eventName]) === null || _a === void 0 ? void 0 : _a.length);
        }
        registerWindowListener(windowEventName, pluginEventName) {
          this.windowListeners[pluginEventName] = {
            registered: false,
            windowEventName,
            pluginEventName,
            handler: (event) => {
              this.notifyListeners(pluginEventName, event);
            }
          };
        }
        unimplemented(msg = "not implemented") {
          return new Capacitor.Exception(msg, ExceptionCode.Unimplemented);
        }
        unavailable(msg = "not available") {
          return new Capacitor.Exception(msg, ExceptionCode.Unavailable);
        }
        async removeListener(eventName, listenerFunc) {
          const listeners = this.listeners[eventName];
          if (!listeners) {
            return;
          }
          const index = listeners.indexOf(listenerFunc);
          if (index !== -1) {
            this.listeners[eventName].splice(index, 1);
          }
          if (!this.listeners[eventName].length) {
            this.removeWindowListener(this.windowListeners[eventName]);
          }
        }
        addWindowListener(handle) {
          window.addEventListener(handle.windowEventName, handle.handler);
          handle.registered = true;
        }
        removeWindowListener(handle) {
          if (!handle) {
            return;
          }
          window.removeEventListener(handle.windowEventName, handle.handler);
          handle.registered = false;
        }
        sendRetainedArgumentsForEvent(eventName) {
          const args = this.retainedEventArguments[eventName];
          if (!args) {
            return;
          }
          delete this.retainedEventArguments[eventName];
          args.forEach((arg) => {
            this.notifyListeners(eventName, arg);
          });
        }
      };
      encode = (str) => encodeURIComponent(str).replace(/%(2[346B]|5E|60|7C)/g, decodeURIComponent).replace(/[()]/g, escape);
      decode = (str) => str.replace(/(%[\dA-F]{2})+/gi, decodeURIComponent);
      CapacitorCookiesPluginWeb = class extends WebPlugin {
        async getCookies() {
          const cookies = document.cookie;
          const cookieMap = {};
          cookies.split(";").forEach((cookie) => {
            if (cookie.length <= 0)
              return;
            let [key, value] = cookie.replace(/=/, "CAP_COOKIE").split("CAP_COOKIE");
            key = decode(key).trim();
            value = decode(value).trim();
            cookieMap[key] = value;
          });
          return cookieMap;
        }
        async setCookie(options) {
          try {
            const encodedKey = encode(options.key);
            const encodedValue = encode(options.value);
            const expires = options.expires ? `; expires=${options.expires.replace("expires=", "")}` : "";
            const path = (options.path || "/").replace("path=", "");
            const domain = options.url != null && options.url.length > 0 ? `domain=${options.url}` : "";
            document.cookie = `${encodedKey}=${encodedValue || ""}${expires}; path=${path}; ${domain};`;
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async deleteCookie(options) {
          try {
            document.cookie = `${options.key}=; Max-Age=0`;
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async clearCookies() {
          try {
            const cookies = document.cookie.split(";") || [];
            for (const cookie of cookies) {
              document.cookie = cookie.replace(/^ +/, "").replace(/=.*/, `=;expires=${(/* @__PURE__ */ new Date()).toUTCString()};path=/`);
            }
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async clearAllCookies() {
          try {
            await this.clearCookies();
          } catch (error) {
            return Promise.reject(error);
          }
        }
      };
      CapacitorCookies = registerPlugin("CapacitorCookies", {
        web: () => new CapacitorCookiesPluginWeb()
      });
      readBlobAsBase64 = async (blob) => new Promise((resolve2, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const base64String = reader.result;
          resolve2(base64String.indexOf(",") >= 0 ? base64String.split(",")[1] : base64String);
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(blob);
      });
      normalizeHttpHeaders = (headers = {}) => {
        const originalKeys = Object.keys(headers);
        const loweredKeys = Object.keys(headers).map((k) => k.toLocaleLowerCase());
        const normalized = loweredKeys.reduce((acc, key, index) => {
          acc[key] = headers[originalKeys[index]];
          return acc;
        }, {});
        return normalized;
      };
      buildUrlParams = (params, shouldEncode = true) => {
        if (!params)
          return null;
        const output = Object.entries(params).reduce((accumulator, entry) => {
          const [key, value] = entry;
          let encodedValue;
          let item;
          if (Array.isArray(value)) {
            item = "";
            value.forEach((str) => {
              encodedValue = shouldEncode ? encodeURIComponent(str) : str;
              item += `${key}=${encodedValue}&`;
            });
            item.slice(0, -1);
          } else {
            encodedValue = shouldEncode ? encodeURIComponent(value) : value;
            item = `${key}=${encodedValue}`;
          }
          return `${accumulator}&${item}`;
        }, "");
        return output.substr(1);
      };
      buildRequestInit = (options, extra = {}) => {
        const output = Object.assign({ method: options.method || "GET", headers: options.headers }, extra);
        const headers = normalizeHttpHeaders(options.headers);
        const type = headers["content-type"] || "";
        if (typeof options.data === "string") {
          output.body = options.data;
        } else if (type.includes("application/x-www-form-urlencoded")) {
          const params = new URLSearchParams();
          for (const [key, value] of Object.entries(options.data || {})) {
            params.set(key, value);
          }
          output.body = params.toString();
        } else if (type.includes("multipart/form-data") || options.data instanceof FormData) {
          const form = new FormData();
          if (options.data instanceof FormData) {
            options.data.forEach((value, key) => {
              form.append(key, value);
            });
          } else {
            for (const key of Object.keys(options.data)) {
              form.append(key, options.data[key]);
            }
          }
          output.body = form;
          const headers2 = new Headers(output.headers);
          headers2.delete("content-type");
          output.headers = headers2;
        } else if (type.includes("application/json") || typeof options.data === "object") {
          output.body = JSON.stringify(options.data);
        }
        return output;
      };
      CapacitorHttpPluginWeb = class extends WebPlugin {
        /**
         * Perform an Http request given a set of options
         * @param options Options to build the HTTP request
         */
        async request(options) {
          const requestInit = buildRequestInit(options, options.webFetchExtra);
          const urlParams = buildUrlParams(options.params, options.shouldEncodeUrlParams);
          const url = urlParams ? `${options.url}?${urlParams}` : options.url;
          const response = await fetch(url, requestInit);
          const contentType = response.headers.get("content-type") || "";
          let { responseType = "text" } = response.ok ? options : {};
          if (contentType.includes("application/json")) {
            responseType = "json";
          }
          let data;
          let blob;
          switch (responseType) {
            case "arraybuffer":
            case "blob":
              blob = await response.blob();
              data = await readBlobAsBase64(blob);
              break;
            case "json":
              data = await response.json();
              break;
            case "document":
            case "text":
            default:
              data = await response.text();
          }
          const headers = {};
          response.headers.forEach((value, key) => {
            headers[key] = value;
          });
          return {
            data,
            headers,
            status: response.status,
            url: response.url
          };
        }
        /**
         * Perform an Http GET request given a set of options
         * @param options Options to build the HTTP request
         */
        async get(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "GET" }));
        }
        /**
         * Perform an Http POST request given a set of options
         * @param options Options to build the HTTP request
         */
        async post(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "POST" }));
        }
        /**
         * Perform an Http PUT request given a set of options
         * @param options Options to build the HTTP request
         */
        async put(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "PUT" }));
        }
        /**
         * Perform an Http PATCH request given a set of options
         * @param options Options to build the HTTP request
         */
        async patch(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "PATCH" }));
        }
        /**
         * Perform an Http DELETE request given a set of options
         * @param options Options to build the HTTP request
         */
        async delete(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "DELETE" }));
        }
      };
      CapacitorHttp = registerPlugin("CapacitorHttp", {
        web: () => new CapacitorHttpPluginWeb()
      });
      (function(SystemBarsStyle2) {
        SystemBarsStyle2["Dark"] = "DARK";
        SystemBarsStyle2["Light"] = "LIGHT";
        SystemBarsStyle2["Default"] = "DEFAULT";
      })(SystemBarsStyle || (SystemBarsStyle = {}));
      (function(SystemBarType2) {
        SystemBarType2["StatusBar"] = "StatusBar";
        SystemBarType2["NavigationBar"] = "NavigationBar";
      })(SystemBarType || (SystemBarType = {}));
      SystemBarsPluginWeb = class extends WebPlugin {
        async setStyle() {
          this.unavailable("not available for web");
        }
        async setAnimation() {
          this.unavailable("not available for web");
        }
        async show() {
          this.unavailable("not available for web");
        }
        async hide() {
          this.unavailable("not available for web");
        }
      };
      SystemBars = registerPlugin("SystemBars", {
        web: () => new SystemBarsPluginWeb()
      });
    }
  });

  // node_modules/@capacitor/app/dist/esm/web.js
  var web_exports = {};
  __export(web_exports, {
    AppWeb: () => AppWeb
  });
  var AppWeb;
  var init_web = __esm({
    "node_modules/@capacitor/app/dist/esm/web.js"() {
      init_dist();
      AppWeb = class extends WebPlugin {
        constructor() {
          super();
          this.handleVisibilityChange = () => {
            const data = {
              isActive: document.hidden !== true
            };
            this.notifyListeners("appStateChange", data);
            if (document.hidden) {
              this.notifyListeners("pause", null);
            } else {
              this.notifyListeners("resume", null);
            }
          };
          document.addEventListener("visibilitychange", this.handleVisibilityChange, false);
        }
        exitApp() {
          throw this.unimplemented("Not implemented on web.");
        }
        async getInfo() {
          throw this.unimplemented("Not implemented on web.");
        }
        async getLaunchUrl() {
          return { url: "" };
        }
        async getState() {
          return { isActive: document.hidden !== true };
        }
        async minimizeApp() {
          throw this.unimplemented("Not implemented on web.");
        }
        async toggleBackButtonHandler() {
          throw this.unimplemented("Not implemented on web.");
        }
        async getAppLanguage() {
          return {
            value: navigator.language.split("-")[0].toLowerCase()
          };
        }
      };
    }
  });

  // node_modules/@capacitor/filesystem/dist/esm/definitions.js
  var Directory, Encoding;
  var init_definitions = __esm({
    "node_modules/@capacitor/filesystem/dist/esm/definitions.js"() {
      (function(Directory2) {
        Directory2["Documents"] = "DOCUMENTS";
        Directory2["Data"] = "DATA";
        Directory2["Library"] = "LIBRARY";
        Directory2["Cache"] = "CACHE";
        Directory2["External"] = "EXTERNAL";
        Directory2["ExternalStorage"] = "EXTERNAL_STORAGE";
        Directory2["ExternalCache"] = "EXTERNAL_CACHE";
        Directory2["LibraryNoCloud"] = "LIBRARY_NO_CLOUD";
        Directory2["Temporary"] = "TEMPORARY";
      })(Directory || (Directory = {}));
      (function(Encoding2) {
        Encoding2["UTF8"] = "utf8";
        Encoding2["ASCII"] = "ascii";
        Encoding2["UTF16"] = "utf16";
      })(Encoding || (Encoding = {}));
    }
  });

  // node_modules/@capacitor/filesystem/dist/esm/web.js
  var web_exports2 = {};
  __export(web_exports2, {
    FilesystemWeb: () => FilesystemWeb
  });
  function resolve(path) {
    const posix = path.split("/").filter((item) => item !== ".");
    const newPosix = [];
    posix.forEach((item) => {
      if (item === ".." && newPosix.length > 0 && newPosix[newPosix.length - 1] !== "..") {
        newPosix.pop();
      } else {
        newPosix.push(item);
      }
    });
    return newPosix.join("/");
  }
  function isPathParent(parent, children) {
    parent = resolve(parent);
    children = resolve(children);
    const pathsA = parent.split("/");
    const pathsB = children.split("/");
    return parent !== children && pathsA.every((value, index) => value === pathsB[index]);
  }
  var FilesystemWeb;
  var init_web2 = __esm({
    "node_modules/@capacitor/filesystem/dist/esm/web.js"() {
      init_dist();
      init_definitions();
      FilesystemWeb = class _FilesystemWeb extends WebPlugin {
        constructor() {
          super(...arguments);
          this.DB_VERSION = 1;
          this.DB_NAME = "Disc";
          this._writeCmds = ["add", "put", "delete"];
          this.downloadFile = async (options) => {
            var _a, _b;
            const requestInit = buildRequestInit(options, options.webFetchExtra);
            const response = await fetch(options.url, requestInit);
            let blob;
            if (!options.progress)
              blob = await response.blob();
            else if (!(response === null || response === void 0 ? void 0 : response.body))
              blob = new Blob();
            else {
              const reader = response.body.getReader();
              let bytes = 0;
              const chunks = [];
              const contentType = response.headers.get("content-type");
              const contentLength = parseInt(response.headers.get("content-length") || "0", 10);
              while (true) {
                const { done, value } = await reader.read();
                if (done)
                  break;
                chunks.push(value);
                bytes += (value === null || value === void 0 ? void 0 : value.length) || 0;
                const status = {
                  url: options.url,
                  bytes,
                  contentLength
                };
                this.notifyListeners("progress", status);
              }
              const allChunks = new Uint8Array(bytes);
              let position = 0;
              for (const chunk of chunks) {
                if (typeof chunk === "undefined")
                  continue;
                allChunks.set(chunk, position);
                position += chunk.length;
              }
              blob = new Blob([allChunks.buffer], { type: contentType || void 0 });
            }
            const result = await this.writeFile({
              path: options.path,
              directory: (_a = options.directory) !== null && _a !== void 0 ? _a : void 0,
              recursive: (_b = options.recursive) !== null && _b !== void 0 ? _b : false,
              data: blob
            });
            return { path: result.uri, blob };
          };
        }
        readFileInChunks(_options, _callback) {
          throw this.unavailable("Method not implemented.");
        }
        async initDb() {
          if (this._db !== void 0) {
            return this._db;
          }
          if (!("indexedDB" in window)) {
            throw this.unavailable("This browser doesn't support IndexedDB");
          }
          return new Promise((resolve2, reject) => {
            const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);
            request.onupgradeneeded = _FilesystemWeb.doUpgrade;
            request.onsuccess = () => {
              this._db = request.result;
              resolve2(request.result);
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => {
              console.warn("db blocked");
            };
          });
        }
        static doUpgrade(event) {
          const eventTarget = event.target;
          const db = eventTarget.result;
          switch (event.oldVersion) {
            case 0:
            case 1:
            default: {
              if (db.objectStoreNames.contains("FileStorage")) {
                db.deleteObjectStore("FileStorage");
              }
              const store2 = db.createObjectStore("FileStorage", { keyPath: "path" });
              store2.createIndex("by_folder", "folder");
            }
          }
        }
        async dbRequest(cmd, args) {
          const readFlag = this._writeCmds.indexOf(cmd) !== -1 ? "readwrite" : "readonly";
          return this.initDb().then((conn) => {
            return new Promise((resolve2, reject) => {
              const tx = conn.transaction(["FileStorage"], readFlag);
              const store2 = tx.objectStore("FileStorage");
              const req = store2[cmd](...args);
              req.onsuccess = () => resolve2(req.result);
              req.onerror = () => reject(req.error);
            });
          });
        }
        async dbIndexRequest(indexName, cmd, args) {
          const readFlag = this._writeCmds.indexOf(cmd) !== -1 ? "readwrite" : "readonly";
          return this.initDb().then((conn) => {
            return new Promise((resolve2, reject) => {
              const tx = conn.transaction(["FileStorage"], readFlag);
              const store2 = tx.objectStore("FileStorage");
              const index = store2.index(indexName);
              const req = index[cmd](...args);
              req.onsuccess = () => resolve2(req.result);
              req.onerror = () => reject(req.error);
            });
          });
        }
        getPath(directory, uriPath) {
          const cleanedUriPath = uriPath !== void 0 ? uriPath.replace(/^[/]+|[/]+$/g, "") : "";
          let fsPath = "";
          if (directory !== void 0)
            fsPath += "/" + directory;
          if (uriPath !== "")
            fsPath += "/" + cleanedUriPath;
          return fsPath;
        }
        async clear() {
          const conn = await this.initDb();
          const tx = conn.transaction(["FileStorage"], "readwrite");
          const store2 = tx.objectStore("FileStorage");
          store2.clear();
        }
        /**
         * Read a file from disk
         * @param options options for the file read
         * @return a promise that resolves with the read file data result
         */
        async readFile(options) {
          const path = this.getPath(options.directory, options.path);
          const entry = await this.dbRequest("get", [path]);
          if (entry === void 0)
            throw Error("File does not exist.");
          return { data: entry.content ? entry.content : "" };
        }
        /**
         * Write a file to disk in the specified location on device
         * @param options options for the file write
         * @return a promise that resolves with the file write result
         */
        async writeFile(options) {
          const path = this.getPath(options.directory, options.path);
          let data = options.data;
          const encoding = options.encoding;
          const doRecursive = options.recursive;
          const occupiedEntry = await this.dbRequest("get", [path]);
          if (occupiedEntry && occupiedEntry.type === "directory")
            throw Error("The supplied path is a directory.");
          const parentPath = path.substr(0, path.lastIndexOf("/"));
          const parentEntry = await this.dbRequest("get", [parentPath]);
          if (parentEntry === void 0) {
            const subDirIndex = parentPath.indexOf("/", 1);
            if (subDirIndex !== -1) {
              const parentArgPath = parentPath.substr(subDirIndex);
              await this.mkdir({
                path: parentArgPath,
                directory: options.directory,
                recursive: doRecursive
              });
            }
          }
          if (!encoding && !(data instanceof Blob)) {
            data = data.indexOf(",") >= 0 ? data.split(",")[1] : data;
            if (!this.isBase64String(data))
              throw Error("The supplied data is not valid base64 content.");
          }
          const now = Date.now();
          const pathObj = {
            path,
            folder: parentPath,
            type: "file",
            size: data instanceof Blob ? data.size : data.length,
            ctime: now,
            mtime: now,
            content: data
          };
          await this.dbRequest("put", [pathObj]);
          return {
            uri: pathObj.path
          };
        }
        /**
         * Append to a file on disk in the specified location on device
         * @param options options for the file append
         * @return a promise that resolves with the file write result
         */
        async appendFile(options) {
          const path = this.getPath(options.directory, options.path);
          let data = options.data;
          const encoding = options.encoding;
          const parentPath = path.substr(0, path.lastIndexOf("/"));
          const now = Date.now();
          let ctime = now;
          const occupiedEntry = await this.dbRequest("get", [path]);
          if (occupiedEntry && occupiedEntry.type === "directory")
            throw Error("The supplied path is a directory.");
          const parentEntry = await this.dbRequest("get", [parentPath]);
          if (parentEntry === void 0) {
            const subDirIndex = parentPath.indexOf("/", 1);
            if (subDirIndex !== -1) {
              const parentArgPath = parentPath.substr(subDirIndex);
              await this.mkdir({
                path: parentArgPath,
                directory: options.directory,
                recursive: true
              });
            }
          }
          if (!encoding && !this.isBase64String(data))
            throw Error("The supplied data is not valid base64 content.");
          if (occupiedEntry !== void 0) {
            if (occupiedEntry.content instanceof Blob) {
              throw Error("The occupied entry contains a Blob object which cannot be appended to.");
            }
            if (occupiedEntry.content !== void 0 && !encoding) {
              data = btoa(atob(occupiedEntry.content) + atob(data));
            } else {
              data = occupiedEntry.content + data;
            }
            ctime = occupiedEntry.ctime;
          }
          const pathObj = {
            path,
            folder: parentPath,
            type: "file",
            size: data.length,
            ctime,
            mtime: now,
            content: data
          };
          await this.dbRequest("put", [pathObj]);
        }
        /**
         * Delete a file from disk
         * @param options options for the file delete
         * @return a promise that resolves with the deleted file data result
         */
        async deleteFile(options) {
          const path = this.getPath(options.directory, options.path);
          const entry = await this.dbRequest("get", [path]);
          if (entry === void 0)
            throw Error("File does not exist.");
          const entries = await this.dbIndexRequest("by_folder", "getAllKeys", [IDBKeyRange.only(path)]);
          if (entries.length !== 0)
            throw Error("Folder is not empty.");
          await this.dbRequest("delete", [path]);
        }
        /**
         * Create a directory.
         * @param options options for the mkdir
         * @return a promise that resolves with the mkdir result
         */
        async mkdir(options) {
          const path = this.getPath(options.directory, options.path);
          const doRecursive = options.recursive;
          const parentPath = path.substr(0, path.lastIndexOf("/"));
          const depth = (path.match(/\//g) || []).length;
          const parentEntry = await this.dbRequest("get", [parentPath]);
          const occupiedEntry = await this.dbRequest("get", [path]);
          if (depth === 1)
            throw Error("Cannot create Root directory");
          if (occupiedEntry !== void 0)
            throw Error("Current directory does already exist.");
          if (!doRecursive && depth !== 2 && parentEntry === void 0)
            throw Error("Parent directory must exist");
          if (doRecursive && depth !== 2 && parentEntry === void 0) {
            const parentArgPath = parentPath.substr(parentPath.indexOf("/", 1));
            await this.mkdir({
              path: parentArgPath,
              directory: options.directory,
              recursive: doRecursive
            });
          }
          const now = Date.now();
          const pathObj = {
            path,
            folder: parentPath,
            type: "directory",
            size: 0,
            ctime: now,
            mtime: now
          };
          await this.dbRequest("put", [pathObj]);
        }
        /**
         * Remove a directory
         * @param options the options for the directory remove
         */
        async rmdir(options) {
          const { path, directory, recursive } = options;
          const fullPath = this.getPath(directory, path);
          const entry = await this.dbRequest("get", [fullPath]);
          if (entry === void 0)
            throw Error("Folder does not exist.");
          if (entry.type !== "directory")
            throw Error("Requested path is not a directory");
          const readDirResult = await this.readdir({ path, directory });
          if (readDirResult.files.length !== 0 && !recursive)
            throw Error("Folder is not empty");
          for (const entry2 of readDirResult.files) {
            const entryPath = `${path}/${entry2.name}`;
            const entryObj = await this.stat({ path: entryPath, directory });
            if (entryObj.type === "file") {
              await this.deleteFile({ path: entryPath, directory });
            } else {
              await this.rmdir({ path: entryPath, directory, recursive });
            }
          }
          await this.dbRequest("delete", [fullPath]);
        }
        /**
         * Return a list of files from the directory (not recursive)
         * @param options the options for the readdir operation
         * @return a promise that resolves with the readdir directory listing result
         */
        async readdir(options) {
          const path = this.getPath(options.directory, options.path);
          const entry = await this.dbRequest("get", [path]);
          if (options.path !== "" && entry === void 0)
            throw Error("Folder does not exist.");
          const entries = await this.dbIndexRequest("by_folder", "getAllKeys", [IDBKeyRange.only(path)]);
          const files = await Promise.all(entries.map(async (e) => {
            let subEntry = await this.dbRequest("get", [e]);
            if (subEntry === void 0) {
              subEntry = await this.dbRequest("get", [e + "/"]);
            }
            return {
              name: e.substring(path.length + 1),
              type: subEntry.type,
              size: subEntry.size,
              ctime: subEntry.ctime,
              mtime: subEntry.mtime,
              uri: subEntry.path
            };
          }));
          return { files };
        }
        /**
         * Return full File URI for a path and directory
         * @param options the options for the stat operation
         * @return a promise that resolves with the file stat result
         */
        async getUri(options) {
          const path = this.getPath(options.directory, options.path);
          let entry = await this.dbRequest("get", [path]);
          if (entry === void 0) {
            entry = await this.dbRequest("get", [path + "/"]);
          }
          return {
            uri: (entry === null || entry === void 0 ? void 0 : entry.path) || path
          };
        }
        /**
         * Return data about a file
         * @param options the options for the stat operation
         * @return a promise that resolves with the file stat result
         */
        async stat(options) {
          const path = this.getPath(options.directory, options.path);
          let entry = await this.dbRequest("get", [path]);
          if (entry === void 0) {
            entry = await this.dbRequest("get", [path + "/"]);
          }
          if (entry === void 0)
            throw Error("Entry does not exist.");
          return {
            name: entry.path.substring(path.length + 1),
            type: entry.type,
            size: entry.size,
            ctime: entry.ctime,
            mtime: entry.mtime,
            uri: entry.path
          };
        }
        /**
         * Rename a file or directory
         * @param options the options for the rename operation
         * @return a promise that resolves with the rename result
         */
        async rename(options) {
          await this._copy(options, true);
          return;
        }
        /**
         * Copy a file or directory
         * @param options the options for the copy operation
         * @return a promise that resolves with the copy result
         */
        async copy(options) {
          return this._copy(options, false);
        }
        async requestPermissions() {
          return { publicStorage: "granted" };
        }
        async checkPermissions() {
          return { publicStorage: "granted" };
        }
        /**
         * Function that can perform a copy or a rename
         * @param options the options for the rename operation
         * @param doRename whether to perform a rename or copy operation
         * @return a promise that resolves with the result
         */
        async _copy(options, doRename = false) {
          let { toDirectory } = options;
          const { to, from, directory: fromDirectory } = options;
          if (!to || !from) {
            throw Error("Both to and from must be provided");
          }
          if (!toDirectory) {
            toDirectory = fromDirectory;
          }
          const fromPath = this.getPath(fromDirectory, from);
          const toPath = this.getPath(toDirectory, to);
          if (fromPath === toPath) {
            return {
              uri: toPath
            };
          }
          if (isPathParent(fromPath, toPath)) {
            throw Error("To path cannot contain the from path");
          }
          let toObj;
          try {
            toObj = await this.stat({
              path: to,
              directory: toDirectory
            });
          } catch (e) {
            const toPathComponents = to.split("/");
            toPathComponents.pop();
            const toPath2 = toPathComponents.join("/");
            if (toPathComponents.length > 0) {
              const toParentDirectory = await this.stat({
                path: toPath2,
                directory: toDirectory
              });
              if (toParentDirectory.type !== "directory") {
                throw new Error("Parent directory of the to path is a file");
              }
            }
          }
          if (toObj && toObj.type === "directory") {
            throw new Error("Cannot overwrite a directory with a file");
          }
          const fromObj = await this.stat({
            path: from,
            directory: fromDirectory
          });
          const updateTime = async (path, ctime2, mtime) => {
            const fullPath = this.getPath(toDirectory, path);
            const entry = await this.dbRequest("get", [fullPath]);
            entry.ctime = ctime2;
            entry.mtime = mtime;
            await this.dbRequest("put", [entry]);
          };
          const ctime = fromObj.ctime ? fromObj.ctime : Date.now();
          switch (fromObj.type) {
            // The "from" object is a file
            case "file": {
              const file = await this.readFile({
                path: from,
                directory: fromDirectory
              });
              if (doRename) {
                await this.deleteFile({
                  path: from,
                  directory: fromDirectory
                });
              }
              let encoding;
              if (!(file.data instanceof Blob) && !this.isBase64String(file.data)) {
                encoding = Encoding.UTF8;
              }
              const writeResult = await this.writeFile({
                path: to,
                directory: toDirectory,
                data: file.data,
                encoding
              });
              if (doRename) {
                await updateTime(to, ctime, fromObj.mtime);
              }
              return writeResult;
            }
            case "directory": {
              if (toObj) {
                throw Error("Cannot move a directory over an existing object");
              }
              try {
                await this.mkdir({
                  path: to,
                  directory: toDirectory,
                  recursive: false
                });
                if (doRename) {
                  await updateTime(to, ctime, fromObj.mtime);
                }
              } catch (e) {
              }
              const contents = (await this.readdir({
                path: from,
                directory: fromDirectory
              })).files;
              for (const filename of contents) {
                await this._copy({
                  from: `${from}/${filename.name}`,
                  to: `${to}/${filename.name}`,
                  directory: fromDirectory,
                  toDirectory
                }, doRename);
              }
              if (doRename) {
                await this.rmdir({
                  path: from,
                  directory: fromDirectory
                });
              }
            }
          }
          return {
            uri: toPath
          };
        }
        isBase64String(str) {
          try {
            return btoa(atob(str)) == str;
          } catch (err) {
            return false;
          }
        }
      };
      FilesystemWeb._debug = true;
    }
  });

  // node_modules/@capacitor/share/dist/esm/web.js
  var web_exports3 = {};
  __export(web_exports3, {
    ShareWeb: () => ShareWeb
  });
  var ShareWeb;
  var init_web3 = __esm({
    "node_modules/@capacitor/share/dist/esm/web.js"() {
      init_dist();
      ShareWeb = class extends WebPlugin {
        async canShare() {
          if (typeof navigator === "undefined" || !navigator.share) {
            return { value: false };
          } else {
            return { value: true };
          }
        }
        async share(options) {
          if (typeof navigator === "undefined" || !navigator.share) {
            throw this.unavailable("Share API not available in this browser");
          }
          await navigator.share({
            title: options.title,
            text: options.text,
            url: options.url
          });
          return {};
        }
      };
    }
  });

  // node_modules/@capacitor/network/dist/esm/web.js
  var web_exports4 = {};
  __export(web_exports4, {
    Network: () => Network,
    NetworkWeb: () => NetworkWeb
  });
  function translatedConnection() {
    const connection = window.navigator.connection || window.navigator.mozConnection || window.navigator.webkitConnection;
    let result = "unknown";
    const type = connection ? connection.type || connection.effectiveType : null;
    if (type && typeof type === "string") {
      switch (type) {
        // possible type values
        case "bluetooth":
        case "cellular":
          result = "cellular";
          break;
        case "none":
          result = "none";
          break;
        case "ethernet":
        case "wifi":
        case "wimax":
          result = "wifi";
          break;
        case "other":
        case "unknown":
          result = "unknown";
          break;
        // possible effectiveType values
        case "slow-2g":
        case "2g":
        case "3g":
          result = "cellular";
          break;
        case "4g":
          result = "wifi";
          break;
        default:
          break;
      }
    }
    return result;
  }
  var NetworkWeb, Network;
  var init_web4 = __esm({
    "node_modules/@capacitor/network/dist/esm/web.js"() {
      init_dist();
      NetworkWeb = class extends WebPlugin {
        constructor() {
          super();
          this.handleOnline = () => {
            const connectionType = translatedConnection();
            const status = {
              connected: true,
              connectionType
            };
            this.notifyListeners("networkStatusChange", status);
          };
          this.handleOffline = () => {
            const status = {
              connected: false,
              connectionType: "none"
            };
            this.notifyListeners("networkStatusChange", status);
          };
          if (typeof window !== "undefined") {
            window.addEventListener("online", this.handleOnline);
            window.addEventListener("offline", this.handleOffline);
          }
        }
        async getStatus() {
          if (!window.navigator) {
            throw this.unavailable("Browser does not support the Network Information API");
          }
          const connected = window.navigator.onLine;
          const connectionType = translatedConnection();
          const status = {
            connected,
            connectionType: connected ? connectionType : "none"
          };
          return status;
        }
      };
      Network = new NetworkWeb();
    }
  });

  // Common/src/native.js
  init_dist();

  // node_modules/@capacitor/app/dist/esm/index.js
  init_dist();
  var App = registerPlugin("App", {
    web: () => Promise.resolve().then(() => (init_web(), web_exports)).then((m) => new m.AppWeb())
  });

  // node_modules/@capacitor/filesystem/dist/esm/index.js
  init_dist();

  // node_modules/@capacitor/synapse/dist/synapse.mjs
  function s(t) {
    t.CapacitorUtils.Synapse = new Proxy(
      {},
      {
        get(e, n) {
          return new Proxy({}, {
            get(w, o) {
              return (c, p, r) => {
                const i = t.Capacitor.Plugins[n];
                if (i === void 0) {
                  r(new Error(`Capacitor plugin ${n} not found`));
                  return;
                }
                if (typeof i[o] != "function") {
                  r(new Error(`Method ${o} not found in Capacitor plugin ${n}`));
                  return;
                }
                (async () => {
                  try {
                    const a = await i[o](c);
                    p(a);
                  } catch (a) {
                    r(a);
                  }
                })();
              };
            }
          });
        }
      }
    );
  }
  function u(t) {
    t.CapacitorUtils.Synapse = new Proxy(
      {},
      {
        get(e, n) {
          return t.cordova.plugins[n];
        }
      }
    );
  }
  function f(t = false) {
    typeof window > "u" || (window.CapacitorUtils = window.CapacitorUtils || {}, window.Capacitor !== void 0 && !t ? s(window) : window.cordova !== void 0 && u(window));
  }

  // node_modules/@capacitor/filesystem/dist/esm/index.js
  init_definitions();
  var Filesystem = registerPlugin("Filesystem", {
    web: () => Promise.resolve().then(() => (init_web2(), web_exports2)).then((m) => new m.FilesystemWeb())
  });
  f();

  // node_modules/@capacitor/share/dist/esm/index.js
  init_dist();
  var Share = registerPlugin("Share", {
    web: () => Promise.resolve().then(() => (init_web3(), web_exports3)).then((m) => new m.ShareWeb())
  });

  // node_modules/@capacitor/network/dist/esm/index.js
  init_dist();
  var Network2 = registerPlugin("Network", {
    web: () => Promise.resolve().then(() => (init_web4(), web_exports4)).then((m) => new m.NetworkWeb())
  });

  // Common/modules/record-digest.mjs
  function stableHash128(value) {
    const s2 = String(value || "");
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0, k; i < s2.length; i++) {
      k = s2.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ h1 >>> 18, 597399067);
    h2 = Math.imul(h4 ^ h2 >>> 22, 2869860233);
    h3 = Math.imul(h1 ^ h3 >>> 17, 951274213);
    h4 = Math.imul(h2 ^ h4 >>> 19, 2716044179);
    const out = [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
    return out.map((v) => v.toString(16).padStart(8, "0")).join("");
  }

  // Common/modules/database-journal.mjs
  function valuesStamp(values) {
    return stableHash128(JSON.stringify(values ?? null));
  }
  var replicaMetadata = (database) => ({ replica162: database.replica162 ?? null, preSync162: database.preSync162 ?? null });
  function captureBase(database, generation, hasJournal = false) {
    const records = /* @__PURE__ */ new Map();
    for (const row of database?.records || []) {
      if (!row?.id) return null;
      records.set(row.id, row);
    }
    return { records, valuesStamp: valuesStamp(database.values), updatedAt: database.updatedAt, generation, hasJournal, replicaStamp: valuesStamp(replicaMetadata(database)) };
  }
  function planDatabaseWrite(base, database) {
    if (!base) return { kind: "snapshot" };
    const upserts = [], deletedIds = [], live = /* @__PURE__ */ new Set();
    for (const row of database.records) {
      if (!row?.id) return { kind: "snapshot" };
      live.add(row.id);
      if (base.records.get(row.id) !== row) upserts.push(row);
    }
    for (const id of base.records.keys()) if (!live.has(id)) deletedIds.push(id);
    const values = valuesStamp(database.values) !== base.valuesStamp ? database.values : null;
    const recordChanges = upserts.length + deletedIds.length;
    const replica = replicaMetadata(database);
    const replicaChanged = valuesStamp(replica) !== base.replicaStamp;
    if (recordChanges === 0 && values == null && !replicaChanged && database.updatedAt === base.updatedAt && !base.hasJournal) return { kind: "skip" };
    if (base.records.size === 0 || recordChanges / Math.max(base.records.size, 1) > 0.25) return { kind: "snapshot" };
    return { kind: "journal", journal: {
      schema: "PilotLog Operational Journal",
      schemaVersion: 1,
      baseGeneration: base.generation,
      baseUpdatedAt: base.updatedAt,
      upserts,
      deletedIds,
      values,
      updatedAt: database.updatedAt,
      ...replicaChanged ? { replica } : {}
    } };
  }
  function journalMatches(journal, generation, updatedAt) {
    return !!journal && journal.schema === "PilotLog Operational Journal" && journal.schemaVersion === 1 && journal.baseGeneration === generation && journal.baseUpdatedAt === updatedAt && Array.isArray(journal.upserts) && Array.isArray(journal.deletedIds);
  }
  function applyDatabaseJournal(database, journal) {
    const deleted = new Set(journal.deletedIds);
    const upserts = /* @__PURE__ */ new Map();
    for (const row of journal.upserts) {
      if (!row || typeof row !== "object" || Array.isArray(row) || !row.id || deleted.has(row.id)) throw Error("Invalid journal record");
      upserts.set(row.id, row);
    }
    const records = [], seen = /* @__PURE__ */ new Set();
    for (const row of database.records) {
      if (deleted.has(row.id)) continue;
      records.push(upserts.get(row.id) || row);
      if (row.id) seen.add(row.id);
    }
    for (const [id, row] of upserts) if (!seen.has(id)) records.push(row);
    const restored = { ...database, records, values: journal.values == null ? database.values : journal.values, updatedAt: journal.updatedAt || database.updatedAt };
    if (journal.replica) {
      for (const key of ["replica162", "preSync162"]) {
        if (journal.replica[key] == null) delete restored[key];
        else restored[key] = journal.replica[key];
      }
    }
    return restored;
  }

  // Common/src/storage.mjs
  function createDatabaseStore(fs, directory, encoding) {
    let generation = 0, base = null, openedSnapshot = null;
    const path = (n) => `pilotlog/database-${n}.json`;
    const journalPath = "pilotlog/journal.json";
    const valid = (db) => db?.schema === "PilotLog Operational Database" && Number(db.schemaVersion) === 1 && Array.isArray(db.records) && db.values && typeof db.values === "object" && !Array.isArray(db.values) && db.records.every((row) => row && typeof row === "object" && !Array.isArray(row));
    async function readDatabase() {
      const candidates = [];
      let damaged = false;
      for (let slot = 0; slot < 2; slot++) {
        let text;
        try {
          text = (await fs.readFile({ path: path(slot), directory, encoding })).data;
        } catch (error) {
          if (error.code === "OS-PLUG-FILE-0008" || /does not exist|not found|no such file/i.test(error.message || "")) continue;
          throw error;
        }
        try {
          const item = JSON.parse(text);
          if (!Number.isSafeInteger(item.generation) || item.generation < 1 || !valid(item.database)) throw Error("Invalid database");
          candidates.push(item);
        } catch {
          damaged = true;
        }
      }
      candidates.sort((a, b) => b.generation - a.generation);
      if (candidates.length) {
        generation = candidates[0].generation;
        const snapshot = candidates[0].database;
        openedSnapshot = snapshot;
        const journal = await readJournal();
        const matches = journalMatches(journal, generation, snapshot.updatedAt);
        const live = matches ? applyDatabaseJournal(snapshot, journal) : snapshot;
        base = captureBase(snapshot, generation, matches);
        return live;
      }
      if (damaged) throw Error("Archivio locale non leggibile. Ripristinare un backup prima di continuare.");
      return null;
    }
    async function readText(target) {
      try {
        return (await fs.readFile({ path: target, directory, encoding })).data;
      } catch (error) {
        if (missing2(error)) return null;
        throw error;
      }
    }
    async function readJournal() {
      const text = await readText(journalPath);
      const source = text == null ? await readText(journalPath + ".pending") : text;
      if (source == null) return null;
      try {
        return JSON.parse(source);
      } catch {
        if (text == null) return null;
        throw Error("Il giornale locale non \xE8 leggibile. Lo snapshot precedente \xE8 stato conservato.");
      }
    }
    async function deleteJournal() {
      for (const target of [journalPath, journalPath + ".pending"]) {
        try {
          await fs.deleteFile({ path: target, directory });
        } catch (error) {
          if (!missing2(error)) throw error;
        }
      }
    }
    function remember(database, slot) {
      base = captureBase(database, slot);
    }
    async function writeSnapshot(database) {
      const next = generation + 1;
      await writeVerified(path(next % 2), JSON.stringify({ generation: next, database }));
      generation = next;
      remember(database, generation);
      await deleteJournal();
    }
    async function writeDatabase(database) {
      if (!valid(database)) throw Error("Invalid PilotLog database");
      const plan = planDatabaseWrite(base, database);
      if (plan.kind === "skip") return;
      if (plan.kind === "journal") {
        await writeVerified(journalPath, JSON.stringify(plan.journal));
        base.hasJournal = true;
        return;
      }
      await writeSnapshot(database);
    }
    async function writeVerified(target, data) {
      const pending = target + ".pending";
      await fs.writeFile({ path: pending, directory, encoding, recursive: true, data });
      if ((await fs.readFile({ path: pending, directory, encoding })).data !== data) throw Error("Local write verification failed.");
      try {
        await fs.deleteFile({ path: target, directory });
      } catch (error) {
        if (!missing2(error)) throw error;
      }
      await fs.rename({ from: pending, to: target, directory, toDirectory: directory });
    }
    const vaultPath = "pilotlog/account-vault.json";
    const previousVault = vaultPath + ".previous";
    function missing2(error) {
      return error.code === "OS-PLUG-FILE-0008" || /does not exist|not found|no such file/i.test(error.message || "");
    }
    async function readVaultFile(target) {
      let data;
      try {
        data = (await fs.readFile({ path: target, directory, encoding })).data;
      } catch (error) {
        if (missing2(error)) return null;
        throw error;
      }
      const vault = JSON.parse(data);
      if (!vault?.accounts || typeof vault.accounts !== "object" || Array.isArray(vault.accounts)) throw new SyntaxError("Invalid account vault");
      return vault;
    }
    async function readAccountVault() {
      try {
        const current = await readVaultFile(vaultPath);
        if (current) return current;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        const previous = await readVaultFile(previousVault);
        if (!previous) throw error;
        return previous;
      }
      return await readVaultFile(previousVault) || { accounts: {} };
    }
    async function writeAccountVault(vault) {
      if (!vault?.accounts || typeof vault.accounts !== "object" || Array.isArray(vault.accounts)) throw Error("Invalid account vault");
      let current;
      try {
        current = await readVaultFile(vaultPath);
      } catch (error) {
        if (!(error instanceof SyntaxError) || !await readVaultFile(previousVault)) throw error;
      }
      if (current) await writeVerified(previousVault, JSON.stringify(current));
      await writeVerified(vaultPath, JSON.stringify(vault));
    }
    async function clearDatabase() {
      for (const target of [path(0), path(1), journalPath, vaultPath, previousVault].flatMap((name) => [name, name + ".pending"])) {
        try {
          await fs.deleteFile({ path: target, directory });
        } catch (error) {
          if (!missing2(error)) throw error;
        }
      }
      generation = 0;
      base = null;
      openedSnapshot = null;
    }
    return { readDatabase, writeDatabase, clearDatabase, readAccountVault, writeAccountVault, snapshotDatabase: () => openedSnapshot };
  }

  // Common/src/payslip-storage.mjs
  function createPayslipStore(fs, directory, encoding) {
    const root = "pilotlog-payslips";
    const validId = (id) => /^[a-f0-9]{64}$/.test(id);
    const missing2 = (e) => e.code === "OS-PLUG-FILE-0008" || /does not exist|not found|no such file/i.test(e.message || "");
    const path = (id) => {
      if (!validId(id)) throw Error("Invalid document ID");
      return `${root}/${id}`;
    };
    let queue = Promise.resolve();
    const serial = (fn) => {
      const job = queue.then(fn);
      queue = job.catch(() => {
      });
      return job;
    };
    async function metadata(id) {
      const result = JSON.parse((await fs.readFile({ path: `${path(id)}/metadata.json`, directory, encoding })).data);
      if (result.id !== id || !/^\d{4}-(0[1-9]|1[0-2])$/.test(result.month) || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(result.type)) throw Error("Unreadable payslip metadata");
      return result;
    }
    async function list() {
      let entries;
      try {
        entries = (await fs.readdir({ path: root, directory })).files;
      } catch (e) {
        if (missing2(e)) return [];
        throw e;
      }
      return Promise.all(entries.filter((x) => validId(x.name)).map((x) => metadata(x.name)));
    }
    async function read(id) {
      const meta = await metadata(id);
      const { data } = await fs.readFile({ path: `${path(id)}/document`, directory });
      return { ...meta, data };
    }
    function save(record) {
      return serial(async () => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month) || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(record.type)) throw Error("Invalid payslip metadata");
        const target = path(record.id), stage = `${root}/pending-${record.id}`;
        try {
          const previous = await metadata(record.id);
          return { duplicate: true, record: previous };
        } catch (e) {
          if (!missing2(e)) throw e;
        }
        const { data, ...meta } = record;
        if (typeof data !== "string" || !data.length) throw Error("Empty document");
        try {
          await fs.writeFile({ path: `${stage}/document`, directory, recursive: true, data });
          if ((await fs.readFile({ path: `${stage}/document`, directory })).data !== data) throw Error("Document verification failed");
          await fs.writeFile({ path: `${stage}/metadata.json`, directory, encoding, data: JSON.stringify(meta) });
          await fs.rename({ from: stage, to: target, directory, toDirectory: directory });
          return { duplicate: false, record: meta };
        } catch (e) {
          try {
            await fs.rmdir({ path: stage, directory, recursive: true });
          } catch {
          }
          throw e;
        }
      });
    }
    function remove(id) {
      return serial(() => fs.rmdir({ path: path(id), directory, recursive: true }));
    }
    return { list, read, save, remove };
  }

  // Common/modules/local-crypto.mjs
  var algorithm = "AES-GCM";
  var encoder = new TextEncoder();
  var decoder = new TextDecoder("utf-8", { fatal: true });
  var format = "NexA encrypted data";
  function toBase64(bytes) {
    let text = "";
    for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(text);
  }
  function fromBase64(text) {
    return Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
  }
  function isEncrypted(value) {
    return value?.format === format;
  }
  var random = (size) => crypto.getRandomValues(new Uint8Array(size));
  async function webKey(create) {
    const db = await new Promise((resolve2, reject) => {
      const request = indexedDB.open("nexa-device-protection", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("keys");
      request.onsuccess = () => resolve2(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const candidate = create ? await crypto.subtle.generateKey({ name: algorithm, length: 256 }, false, ["encrypt", "decrypt"]) : null;
      return await new Promise((resolve2, reject) => {
        const tx = db.transaction("keys", create ? "readwrite" : "readonly"), store2 = tx.objectStore("keys");
        const request = store2.get("local-v1");
        let key;
        request.onsuccess = () => {
          key = request.result;
          if (!key && candidate) {
            key = candidate;
            store2.add(key, "local-v1");
          }
        };
        tx.oncomplete = () => key ? resolve2(key) : reject(Error("Device key unavailable."));
        tx.onerror = tx.onabort = () => reject(tx.error || Error("Device key storage failed."));
      });
    } finally {
      db.close();
    }
  }
  var cached;
  async function deviceKey(create) {
    if (!cached) {
      const host = globalThis.window;
      const provider = host?.PilotLogNative?.isNative ? host.PilotLogNative : host?.NexADesktop;
      cached = (provider ? Promise.resolve().then(async () => {
        const raw = fromBase64(await provider.localDataKey(create));
        try {
          return await crypto.subtle.importKey("raw", raw, algorithm, false, ["encrypt", "decrypt"]);
        } finally {
          raw.fill(0);
        }
      }) : webKey(create)).catch((error) => {
        cached = null;
        throw error;
      });
    }
    return cached;
  }
  function parameters(purpose, iv) {
    return { name: algorithm, iv, additionalData: encoder.encode("NexA/v1/" + purpose), tagLength: 128 };
  }
  async function seal(value, key, purpose) {
    const iv = random(12), plain = encoder.encode(JSON.stringify(value));
    const bytes = await crypto.subtle.encrypt(parameters(purpose, iv), key, plain);
    return { format, version: 1, iv: toBase64(iv), data: toBase64(new Uint8Array(bytes)) };
  }
  async function openBytes(value, key, purpose) {
    if (!isEncrypted(value) || value.version !== 1) throw Error("Unsupported protected format.");
    const iv = fromBase64(value.iv);
    if (iv.length !== 12) throw Error("Invalid encryption parameters.");
    return crypto.subtle.decrypt(parameters(purpose, iv), key, fromBase64(value.data));
  }
  async function unseal(value, key, purpose) {
    return JSON.parse(decoder.decode(await openBytes(value, key, purpose)));
  }
  async function protect(value, purpose) {
    const key = await deviceKey(true), envelope = await seal(value, key, purpose);
    await openBytes(envelope, key, purpose);
    return envelope;
  }
  async function reveal(value, purpose) {
    return isEncrypted(value) ? unseal(value, await deviceKey(false), purpose) : value;
  }

  // Common/src/protected-files.mjs
  var missing = (e) => e.code === "OS-PLUG-FILE-0008" || /does not exist|not found|no such file/i.test(e.message || "");
  function protectedFiles(fs, encoding) {
    const suffix = ".nexa";
    function purpose(path) {
      return "file/" + path.replace(/pending-([a-f0-9]{64})/g, "$1").replace(/\.pending$/, "");
    }
    async function readProtected(options) {
      const { data } = await fs.readFile({ ...options, path: options.path + suffix, encoding });
      const envelope = JSON.parse(data);
      if (!isEncrypted(envelope)) throw Error("Invalid protected file.");
      return { data: await reveal(envelope, purpose(options.path)) };
    }
    async function writeFile(options) {
      const envelope = await protect(options.data, purpose(options.path));
      await fs.writeFile({ ...options, path: options.path + suffix, encoding, data: JSON.stringify(envelope) });
      if ((await readProtected(options)).data !== options.data) throw Error("Protected file verification failed.");
    }
    async function migrate(options) {
      let original;
      try {
        original = await fs.readFile(options);
      } catch (error) {
        if (missing(error)) return;
        throw error;
      }
      let verified;
      try {
        verified = await readProtected(options);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      if (!verified) await writeFile({ ...options, data: original.data });
      else if (verified.data !== original.data) throw Error("Conflicting local file copies.");
      await fs.deleteFile(options);
    }
    return {
      readFile: readProtected,
      writeFile,
      migrate,
      deleteFile: async (options) => {
        await fs.deleteFile({ ...options, path: options.path + suffix });
      },
      rename: (options) => fs.rename(options.from.endsWith(".pending") ? { ...options, from: options.from + suffix, to: options.to + suffix } : options),
      readdir: (options) => fs.readdir(options),
      rmdir: (options) => fs.rmdir(options)
    };
  }

  // Common/src/native.js
  var native = Capacitor.isNativePlatform();
  var secureFiles = protectedFiles(Filesystem, Encoding.UTF8);
  var keyPlugin = registerPlugin(Capacitor.getPlatform() === "ios" ? "NexaNative" : "NexaLocalProtection");
  async function migrateProtectedFiles() {
    const directory = Directory.Data, encoding = Encoding.UTF8;
    for (const name of ["database-0.json", "database-1.json", "journal.json", "account-vault.json", "account-vault.json.previous"]) {
      for (const ending of ["", ".pending"]) await secureFiles.migrate({ path: "pilotlog/" + name + ending, directory, encoding });
    }
    let folders;
    try {
      folders = (await Filesystem.readdir({ path: "pilotlog-payslips", directory })).files;
    } catch (e) {
      if (e.code === "OS-PLUG-FILE-0008" || /does not exist|not found|no such file/i.test(e.message || "")) return;
      throw e;
    }
    for (const { name } of folders.filter((item) => /^(pending-)?[a-f0-9]{64}$/.test(item.name))) {
      const root = "pilotlog-payslips/" + name + "/";
      await secureFiles.migrate({ path: root + "metadata.json", directory, encoding });
      await secureFiles.migrate({ path: root + "document", directory });
    }
  }
  var store = createDatabaseStore(secureFiles, Directory.Data, Encoding.UTF8);
  window.PilotLogNative = {
    isNative: native,
    ...store,
    migrateProtectedFiles,
    localDataKey: async (create) => (await keyPlugin.localDataKey({ create })).key,
    payslips: createPayslipStore(secureFiles, Directory.Data, Encoding.UTF8),
    async exportFile(name, content, type = "text/plain") {
      const safeName = String(name).replace(/[^\w.\-]/g, "_");
      const blob = content instanceof Blob ? content : new Blob([content], { type });
      const base64 = await new Promise((resolve2, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve2(String(reader.result).split(",")[1]);
        reader.readAsDataURL(blob);
      });
      const path = `pilotlog-export/${Date.now()}-${safeName}`;
      await Filesystem.writeFile({ path, directory: Directory.Cache, recursive: true, data: base64 });
      const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
      try {
        await Share.share({ title: safeName, files: [uri], dialogTitle: "Salva o condividi il file" });
      } finally {
        await Filesystem.deleteFile({ path, directory: Directory.Cache });
      }
    }
  };
  if (native) {
    document.documentElement.classList.add("native-app");
    App.addListener("appStateChange", ({ isActive }) => {
      window.dispatchEvent(new Event(isActive ? "pilotlog-native-resume" : "pilotlog-native-pause"));
    });
    Network2.addListener("networkStatusChange", ({ connected }) => window.dispatchEvent(new Event(connected ? "online" : "offline")));
    if (Capacitor.getPlatform() === "android") App.addListener("backButton", () => {
      const payslipViewer = document.getElementById("payslipViewer");
      if (payslipViewer && !payslipViewer.classList.contains("hidden")) {
        window.dispatchEvent(new Event("pilotlog-close-payslip"));
        return;
      }
      const dialog = document.querySelector("dialog[open]");
      if (dialog) {
        dialog.close();
        return;
      }
      const roster = document.getElementById("rosterView");
      if (roster?.classList.contains("hidden")) document.querySelector('.nav button[data-view="rosterView"]')?.click();
      else App.minimizeApp();
    });
  }
})();
/*! Bundled license information:

@capacitor/core/dist/index.js:
  (*! Capacitor: https://capacitorjs.com/ - MIT License *)
*/
