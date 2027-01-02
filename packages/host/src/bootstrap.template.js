/* BiliWorkshop bootstrap __VERSION__ */
(function () {
  var fs = require('fs');
  var path = require('path');
  var os = require('os');
  var base = path.join(process.env.APPDATA || os.homedir(), 'BiliWorkshop');
  var hostDir = path.join(base, 'host');
  var preloadDir = path.join(base, 'preload');
  var cacheDir = path.join(base, 'cache');
  var logs = path.join(base, 'logs');
  var pendingDir = path.join(cacheDir, 'runtime-pending');
  var backupDir = path.join(cacheDir, 'runtime-backup');

  try { fs.mkdirSync(logs, { recursive: true }); } catch (e) {}

  function log(msg) {
    try {
      fs.appendFileSync(path.join(logs, 'host.log'), '[' + new Date().toISOString() + '] ' + msg + '\n');
    } catch (e) {}
  }

  function ensureDir(dir) {
    fs.mkdirSync(dir, { recursive: true });
  }

  function readJsonSafe(file) {
    try {
      if (!fs.existsSync(file)) return null;
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      return null;
    }
  }

  function writeJsonAtomic(file, value) {
    ensureDir(path.dirname(file));
    var json = JSON.stringify(value, null, 2);
    var temp = file + '.tmp';
    fs.writeFileSync(temp, json, 'utf8');
    try {
      fs.renameSync(temp, file);
    } catch (e) {
      fs.writeFileSync(file, json, 'utf8');
      try { fs.rmSync(temp, { force: true }); } catch (_) {}
    }
  }

  function isNonEmptyFile(file) {
    try {
      return fs.statSync(file).isFile() && fs.statSync(file).size > 0;
    } catch (e) {
      return false;
    }
  }

  function copyIfExists(src, dst) {
    if (!fs.existsSync(src)) return false;
    ensureDir(path.dirname(dst));
    fs.copyFileSync(src, dst);
    return true;
  }

  function runtimeFilesFrom(rootHost, rootPreload) {
    return [
      [path.join(rootHost, 'host.js'), 'host', 'host.js'],
      [path.join(rootHost, 'bootstrap.js'), 'host', 'bootstrap.js'],
      [path.join(rootHost, 'runtime.json'), 'host', 'runtime.json'],
      [path.join(rootPreload, 'preload.js'), 'preload', 'preload.js'],
      [path.join(rootPreload, 'ui-runtime.js'), 'preload', 'ui-runtime.js']
    ];
  }

  function copyRuntimeLayout(srcHost, srcPreload, dstHost, dstPreload) {
    var list = runtimeFilesFrom(srcHost, srcPreload);
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i];
      var dst = item[1] === 'host' ? path.join(dstHost, item[2]) : path.join(dstPreload, item[2]);
      copyIfExists(item[0], dst);
    }
  }

  function normalizeWinPath(p) {
    return String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  }

  function updateStateRuntimeVersion(version) {
    if (!version) return;
    var stateFile = path.join(base, 'state.json');
    var state = readJsonSafe(stateFile);
    if (!state || state.version !== 1 || !state.clients || typeof state.clients !== 'object') return;
    var exeNorm = normalizeWinPath(process.execPath);
    var dirNorm = normalizeWinPath(path.dirname(process.execPath));
    var changed = false;
    var keys = Object.keys(state.clients);
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      var entry = state.clients[key];
      if (!entry || typeof entry !== 'object') continue;
      if (
        key.toLowerCase() === dirNorm ||
        normalizeWinPath(entry.clientDir) === dirNorm ||
        normalizeWinPath(entry.exePath) === exeNorm
      ) {
        entry.runtimeVersion = version;
        changed = true;
      }
    }
    if (changed) {
      try {
        writeJsonAtomic(stateFile, state);
      } catch (e) {
        log('state.json runtimeVersion update error: ' + (e && e.message || e));
      }
    }
  }

  function backupCurrentRuntime(targetVersion, previousVersion) {
    var backupHost = path.join(backupDir, 'host');
    var backupPreload = path.join(backupDir, 'preload');
    try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (e) {}
    ensureDir(backupHost);
    ensureDir(backupPreload);
    copyRuntimeLayout(hostDir, preloadDir, backupHost, backupPreload);
    writeJsonAtomic(path.join(backupDir, 'backup.json'), {
      version: previousVersion || '',
      targetVersion: targetVersion || '',
      backedUpAt: new Date().toISOString()
    });
  }

  var appliedUpdate = null;
  try {
    var pendingMeta = readJsonSafe(path.join(pendingDir, 'pending.json'));
    if (pendingMeta && typeof pendingMeta.version === 'string' && pendingMeta.version) {
      var pHost = path.join(pendingDir, 'host');
      var pPreload = path.join(pendingDir, 'preload');
      if (
        isNonEmptyFile(path.join(pHost, 'host.js')) &&
        isNonEmptyFile(path.join(pPreload, 'preload.js')) &&
        isNonEmptyFile(path.join(pPreload, 'ui-runtime.js'))
      ) {
        var prevRuntime = readJsonSafe(path.join(hostDir, 'runtime.json'));
        var prevVersion = prevRuntime && typeof prevRuntime.version === 'string' ? prevRuntime.version : '';
        if (isNonEmptyFile(path.join(hostDir, 'host.js'))) {
          backupCurrentRuntime(pendingMeta.version, prevVersion);
        }
        copyRuntimeLayout(pHost, pPreload, hostDir, preloadDir);
        writeJsonAtomic(path.join(hostDir, 'runtime.json'), {
          version: pendingMeta.version,
          source: 'in-app-update',
          updatedAt: new Date().toISOString()
        });
        updateStateRuntimeVersion(pendingMeta.version);
        appliedUpdate = {
          targetVersion: pendingMeta.version,
          previousVersion: prevVersion
        };
        log('applied staged runtime update v' + pendingMeta.version);
      } else {
        log('staged runtime incomplete; skipping pending swap');
      }
      try { fs.rmSync(pendingDir, { recursive: true, force: true }); } catch (e) {}
    }
  } catch (e) {
    log('pending runtime apply error: ' + (e && e.stack || e));
  }

  globalThis.__biliworkshopBootstrapCapabilities = {
    version: '__VERSION__',
    pendingSwap: true,
    rollback: true
  };

  log('bootstrap loaded electron=' + process.versions.electron);

  var hostEntry = path.join(hostDir, 'host.js');
  var loadError = null;
  globalThis.__biliworkshopHostLoaded = false;
  try {
    require(hostEntry);
    if (globalThis.__biliworkshopHostLoaded) {
      log('host loaded');
    } else {
      loadError = new Error('host did not finish registration');
      log('host load incomplete');
    }
  } catch (e) {
    loadError = e;
    log('host load error: ' + (e && e.stack || e));
  }

  if (loadError) {
    var backupHostEntry = path.join(backupDir, 'host', 'host.js');
    var backupPreloadEntry = path.join(backupDir, 'preload', 'preload.js');
    if (isNonEmptyFile(backupHostEntry) && isNonEmptyFile(backupPreloadEntry)) {
      try {
        log('attempting automatic rollback to previous runtime');
        copyRuntimeLayout(
          path.join(backupDir, 'host'),
          path.join(backupDir, 'preload'),
          hostDir,
          preloadDir
        );
        var backupMeta = readJsonSafe(path.join(backupDir, 'backup.json'));
        var restoredRuntime = readJsonSafe(path.join(backupDir, 'host', 'runtime.json'));
        var restoredVersion =
          (restoredRuntime && typeof restoredRuntime.version === 'string' && restoredRuntime.version) ||
          (backupMeta && typeof backupMeta.version === 'string' && backupMeta.version) ||
          '';
        if (restoredVersion) {
          writeJsonAtomic(path.join(hostDir, 'runtime.json'), {
            version: restoredVersion,
            source: 'rollback',
            updatedAt: new Date().toISOString()
          });
          updateStateRuntimeVersion(restoredVersion);
        }
        writeJsonAtomic(path.join(cacheDir, 'runtime-rollback.json'), {
          failedVersion: (appliedUpdate && appliedUpdate.targetVersion) || '',
          restoredVersion: restoredVersion,
          reason: String(loadError && (loadError.stack || loadError.message) || loadError),
          rolledBackAt: new Date().toISOString()
        });
        try {
          var resolved = require.resolve(hostEntry);
          if (require.cache && require.cache[resolved]) delete require.cache[resolved];
        } catch (_) {}
        globalThis.__biliworkshopHostRegistered = false;
        globalThis.__biliworkshopHostLoaded = false;
        require(hostEntry);
        log('runtime rolled back to ' + (restoredVersion || 'previous backup'));
      } catch (rollbackErr) {
        log('runtime rollback failed: ' + (rollbackErr && rollbackErr.stack || rollbackErr));
      }
    }
  }

  try {
    var electron = require('electron');
    var app = electron.app;
    var session = electron.session;
    var preload = path.join(preloadDir, 'preload.js');
    function applyPreloads(quiet) {
      try {
        if (fs.existsSync(preload)) {
          session.defaultSession.setPreloads([preload]);
          log('setPreloads ok: ' + preload);
        } else {
          log('preload missing: ' + preload);
        }
      } catch (e) {
        if (!quiet) log('setPreloads error: ' + (e && e.stack || e));
      }
    }
    var aMode = process.env.BILWORKSHOP_A_MODE === '1' || process.argv.indexOf('--biliworkshop-a-mode') >= 0;
    applyPreloads(true);
    app.whenReady().then(function () {
      log('whenReady aMode=' + aMode);
      applyPreloads(false);
    });
  } catch (e) {
    log('bootstrap error: ' + (e && e.stack || e));
  }
})();
