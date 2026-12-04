// Fun IDE2 page controller.
//
// The page only talks to the Fun host through jCAL calls:
//   start(path, source, breakpoints)
//   poll()                 -> newline separated JSON events
//   state()                -> idle/running/paused/done/error/stopped
//   cmd(command)           -> continue/into/over/out/stop/eval<TAB>...
//   bp(path, line, on)
//   read(path)             -> { ok, path, text }
//   write(path, text)      -> { ok, path }
//   mkdir(path)            -> { ok, path }
//   list(path)             -> { ok, path, dirs, files }
//
// Runtime inspection and expression evaluation happen on the worker thread;
// this file only renders events. Files are opened through the host so the
// page gets the same canonical path the kernel uses for breakpoints.

(function (global) {
  'use strict';

  var DEFAULT_SOURCE = `// Fun IDE2 demo.
//
// Click the glyph margin to set a breakpoint, then press Run (F5).
// Pause with a breakpoint, then use Continue / Step In / Step Over / Step Out.

fun sum(n)
  var s = 0;
  for i = 1 to n do
    s = s + i;
  end do;
  result = s;
end fun;

var total = sum(4);
?. 'total=' & total;

fun greet(name)
  result = 'hello, ' & name;
end fun;

?. greet('Fun');
`;

  var KEY_PATH = 'fun-ide2:path';
  var KEY_TABS = 'fun-ide2:tabs';
  var KEY_DIR = 'fun-ide2:dir';
  var KEY_THEME = 'fun-ide2:theme';
  var KEY_KEYMAP = 'fun-ide2:keymap';
  var KEY_SIDE_W = 'fun-ide2:side-width';
  var KEY_OUTPUT_H = 'fun-ide2:output-height';
  var KEY_FILES_H = 'fun-ide2:files-height';
  var KEY_STACK_H = 'fun-ide2:stack-height';
  var KEY_CONTENT = 'fun-ide2:content';   // legacy single-buffer key

  // Resizable panes. Each entry maps a size to a CSS variable and a
  // localStorage key so a drag survives a reload.
  var LAYOUT = {
    side:   { key: KEY_SIDE_W,   css: '--side-w' },
    output: { key: KEY_OUTPUT_H, css: '--output-h' },
    files:  { key: KEY_FILES_H,  css: '--files-h' },
    stack:  { key: KEY_STACK_H,  css: '--stack-h' }
  };

  // Debug-only layouts. The legacy Win32 funide used the Delphi scheme:
  // F7/F8/F10 for into/over/out and F4 for a breakpoint.
  var KEYMAPS = {
    vscode: {
      run: 'F5', stop: 'shift+F5',
      into: 'F11', over: 'F10', out: 'shift+F11', bp: 'F9'
    },
    funide: {
      run: 'F5', stop: 'shift+F5',
      into: 'F7', over: 'F8', out: 'F10', bp: 'F4'
    }
  };

  var IDE = {
    editor: null,
    monaco: null,
    state: 'idle',
    active: false,
    path: '',
    dir: '',
    tabs: [],
    tabByPath: new Map(),
    curFile: '',
    curLine: 0,
    evalSeq: 0,
    pendingEval: '',
    polling: false,
    timer: null,
    bootPath: '',
    keymap: 'vscode',
    suppressDirty: false
  };

  function el(id) { return document.getElementById(id); }
  function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function storageDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function clamp(n, lo, hi) {
    return hi < lo ? lo : Math.max(lo, Math.min(hi, n));
  }

  function layoutPx(kind) {
    var n = parseInt(storageGet(LAYOUT[kind].key), 10);
    return isFinite(n) && n > 0 ? n : null;
  }

  function layoutApply(kind, px) {
    px = Math.round(px);
    document.documentElement.style.setProperty(LAYOUT[kind].css, px + 'px');
    return px;
  }

  function layoutSave(kind, px) {
    storageSet(LAYOUT[kind].key, String(Math.round(px)));
  }

  function layoutReset(kind) {
    document.documentElement.style.removeProperty(LAYOUT[kind].css);
    storageDel(LAYOUT[kind].key);
  }

  function restoreLayout() {
    var viewportW = el('workspace').clientWidth || window.innerWidth;
    var viewportH = document.body.clientHeight || window.innerHeight;
    Object.keys(LAYOUT).forEach(function (kind) {
      var px = layoutPx(kind);
      if (px === null) return;
      if (kind === 'side') px = clamp(px, 180, Math.max(180, viewportW - 240));
      if (kind === 'output') px = clamp(px, 70, Math.max(70, viewportH - 250));
      layoutApply(kind, px);
    });
  }

  // Shared pointer/keyboard driver for a splitter.
  //   pos(e)        current pointer coordinate
  //   size()        current pixel size of the pane being resized
  //   next(sz, d)   new size from the pointer delta
  //   apply(px)     set the CSS variable and return the rounded size
  //   save(px)      persist the size
  //   reset()       restore the CSS default
  function bindSplit(handle, opts) {
    if (!handle) return;
    handle.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      var startPos = opts.pos(e);
      var startSize = opts.size();
      var last = startSize;
      var moved = false;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      handle.classList.add('dragging');
      document.body.classList.add('resizing',
        opts.axis === 'x' ? 'resizing-x' : 'resizing-y');

      function move(ev) {
        moved = true;
        last = opts.apply(opts.next(startSize, opts.pos(ev) - startPos));
      }
      function end() {
        handle.removeEventListener('pointermove', move);
        try {
          if (handle.hasPointerCapture(e.pointerId)) {
            handle.releasePointerCapture(e.pointerId);
          }
        } catch (_) {}
        handle.classList.remove('dragging');
        document.body.classList.remove('resizing', 'resizing-x', 'resizing-y');
        if (moved) opts.save(last);
      }
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end, { once: true });
      handle.addEventListener('pointercancel', end, { once: true });
    });

    handle.addEventListener('dblclick', function (e) {
      e.preventDefault();
      opts.reset();
    });
    handle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === 'Home') {
        e.preventDefault();
        opts.reset();
        return;
      }
      var d = 0;
      if (opts.axis === 'x' && e.key === 'ArrowLeft') d = -16;
      if (opts.axis === 'x' && e.key === 'ArrowRight') d = 16;
      if (opts.axis === 'y' && e.key === 'ArrowUp') d = -16;
      if (opts.axis === 'y' && e.key === 'ArrowDown') d = 16;
      if (!d) return;
      e.preventDefault();
      var px = opts.apply(opts.next(opts.size(), d));
      opts.save(px);
    });
  }

  function bindSplitters() {
    var work = el('workspace');
    var side = el('sidepane');
    var files = el('filespanel');
    var stack = el('stackpanel');
    var output = el('outputpane');

    bindSplit(el('sidesplit'), {
      axis: 'x',
      pos: function (e) { return e.clientX; },
      size: function () { return side.getBoundingClientRect().width; },
      next: function (sz, d) {
        return clamp(sz - d, 180, Math.max(180, work.clientWidth - 240));
      },
      apply: function (px) { return layoutApply('side', px); },
      save: function (px) { layoutSave('side', px); },
      reset: function () { layoutReset('side'); }
    });

    bindSplit(el('outputsplit'), {
      axis: 'y',
      pos: function (e) { return e.clientY; },
      size: function () { return output.getBoundingClientRect().height; },
      next: function (sz, d) {
        var max = Math.max(70, document.body.clientHeight - 250);
        return clamp(sz - d, 70, max);
      },
      apply: function (px) { return layoutApply('output', px); },
      save: function (px) { layoutSave('output', px); },
      reset: function () { layoutReset('output'); }
    });

    bindSplit(el('filessplit'), {
      axis: 'y',
      pos: function (e) { return e.clientY; },
      size: function () { return files.getBoundingClientRect().height; },
      next: function (sz, d) {
        var max = Math.max(60, side.clientHeight - stack.offsetHeight - 90);
        return clamp(sz + d, 60, max);
      },
      apply: function (px) { return layoutApply('files', px); },
      save: function (px) { layoutSave('files', px); },
      reset: function () { layoutReset('files'); }
    });

    bindSplit(el('stacksplit'), {
      axis: 'y',
      pos: function (e) { return e.clientY; },
      size: function () { return stack.getBoundingClientRect().height; },
      next: function (sz, d) {
        var max = Math.max(60, side.clientHeight - files.offsetHeight - 90);
        return clamp(sz + d, 60, max);
      },
      apply: function (px) { return layoutApply('stack', px); },
      save: function (px) { layoutSave('stack', px); },
      reset: function () { layoutReset('stack'); }
    });
  }

  function textKey(p) { return 'fun-ide2:file:' + p; }
  function dirtyKey(p) { return 'fun-ide2:dirty:' + p; }

  function message(text) {
    var m = el('message');
    m.textContent = text || '';
    if (text) {
      clearTimeout(IDE.msgTimer);
      IDE.msgTimer = setTimeout(function () { m.textContent = ''; }, 4000);
    }
  }

  function bridgeReady() {
    return typeof global.Fun === 'function';
  }

  function callFun(name) {
    if (!bridgeReady()) return Promise.reject(new Error('Fun bridge not connected'));
    var args = Array.prototype.slice.call(arguments, 1);
    try {
      var p = global.Fun.apply(null, [name].concat(args));
      return p && typeof p.then === 'function' ? p : Promise.resolve(p);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function basename(p) {
    var i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i >= 0 ? p.slice(i + 1) : p;
  }

  function joinPath(dir, name) {
    if (!dir || dir === '.') return name;
    var last = dir.charAt(dir.length - 1);
    return last === '/' || last === '\\' ? dir + name : dir + '/' + name;
  }

  function currentKeys() {
    return KEYMAPS[IDE.keymap] || KEYMAPS.vscode;
  }

  function keyLabel(combo) {
    return combo.replace('ctrl+', 'Ctrl+').replace('alt+', 'Alt+')
      .replace('shift+', 'Shift+');
  }

  function comboOf(e) {
    var k = e.key;
    if (!k) return '';
    if (k.length === 1) k = k.toUpperCase();
    var parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('ctrl');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    parts.push(k);
    return parts.join('+');
  }

  function updateKeyHints() {
    var keys = currentKeys();
    var runBtn = el('run');
    var paused = IDE.state === 'paused';
    runBtn.title = (paused ? 'Continue (' : 'Run (') + keyLabel(keys.run) + ')';
    el('stop').title = 'Stop (' + keyLabel(keys.stop) + ')';
    el('into').title = 'Step Into (' + keyLabel(keys.into) + ')';
    el('over').title = 'Step Over (' + keyLabel(keys.over) + ')';
    el('out').title = 'Step Out (' + keyLabel(keys.out) + ')';
  }

  function applyKeymap(name) {
    IDE.keymap = KEYMAPS[name] ? name : 'vscode';
    storageSet(KEY_KEYMAP, IDE.keymap);
    var sel = el('keys');
    if (sel) sel.value = IDE.keymap;
    updateKeyHints();
  }

  function setState(st) {
    IDE.state = st;
    var s = el('state');
    s.textContent = st;
    s.className = 'state ' + st;
    var paused = st === 'paused';
    var live = st === 'running' || st === 'paused' || st === 'stopping';
    var runBtn = el('run');
    runBtn.disabled = live && !paused;
    runBtn.title = paused ? 'Continue (F5)' : 'Run (F5)';
    runBtn.setAttribute('aria-label', paused ? 'Continue' : 'Run');
    el('stop').disabled = !live;
    el('into').disabled = !paused;
    el('over').disabled = !paused;
    el('out').disabled = !paused;
    el('evalbtn').disabled = !paused;
    el('evalinput').disabled = !paused;
    if (!live && st !== 'paused') IDE.active = false;
    if (st === 'paused') IDE.active = true;
    updateKeyHints();
  }

  function clearOutput() { el('output').textContent = ''; }
  function appendOutput(text) {
    var out = el('output');
    out.textContent += text;
    out.scrollTop = out.scrollHeight;
  }

  // ------------------------------------------------------------------ tabs

  function activeTab() {
    return IDE.tabByPath.get(IDE.path) || null;
  }

  function rememberTabs() {
    storageSet(KEY_TABS, JSON.stringify(IDE.tabs.map(function (t) { return t.path; })));
  }

  function persistTab(tab) {
    storageSet(textKey(tab.path), tab.model.getValue());
    if (tab.dirty) storageSet(dirtyKey(tab.path), '1');
    else storageDel(dirtyKey(tab.path));
  }

  function markDirty(tab) {
    if (!tab.dirty) {
      tab.dirty = true;
      renderTabs();
    }
  }

  function schedulePersist(tab) {
    clearTimeout(tab.saveTimer);
    tab.saveTimer = setTimeout(function () { persistTab(tab); }, 250);
  }

  function newTab(path, text, model) {
    var tab = {
      path: path,
      model: model || IDE.monaco.editor.createModel(text, 'fun', IDE.monaco.Uri.file(path)),
      view: null,
      dirty: false,
      bps: new Set(),
      bpIds: [],
      curIds: [],
      saveTimer: null
    };
    tab.model.onDidChangeContent(function () {
      if (!IDE.suppressDirty) {
        markDirty(tab);
        schedulePersist(tab);
      }
    });
    IDE.tabs.push(tab);
    IDE.tabByPath.set(path, tab);
    rememberTabs();
    renderTabs();
    return tab;
  }

  function rekeyTab(tab, path) {
    if (tab.path === path) return tab;
    var wasActive = IDE.path === tab.path;
    IDE.tabByPath.delete(tab.path);
    storageDel(textKey(tab.path));
    storageDel(dirtyKey(tab.path));
    tab.path = path;
    IDE.tabByPath.set(path, tab);
    if (wasActive) {
      IDE.path = path;
      el('path').value = path;
      storageSet(KEY_PATH, path);
    }
    rememberTabs();
    renderTabs();
    return tab;
  }

  function closeTab(path) {
    var tab = IDE.tabByPath.get(path);
    if (!tab) return;
    if (tab.dirty && !confirm('Close ' + basename(path) + ' without saving?')) return;
    var index = IDE.tabs.indexOf(tab);
    IDE.tabs.splice(index, 1);
    IDE.tabByPath.delete(path);
    storageDel(textKey(path));
    storageDel(dirtyKey(path));
    var model = tab.model;
    if (IDE.path === path) {
      var next = IDE.tabs[Math.min(index, IDE.tabs.length - 1)];
      IDE.path = '';
      if (next) activateTab(next.path);
      else {
        IDE.editor.setModel(null);
        el('path').value = '';
      }
    }
    if (model) model.dispose();
    rememberTabs();
    renderTabs();
  }

  function saveView(tab) {
    if (tab && IDE.editor && IDE.editor.getModel() === tab.model) {
      tab.view = IDE.editor.saveViewState();
    }
  }

  function activateTab(path) {
    var tab = IDE.tabByPath.get(path);
    if (!tab) return false;
    var old = activeTab();
    if (old && old !== tab) saveView(old);
    IDE.suppressDirty = true;
    IDE.editor.setModel(tab.model);
    IDE.suppressDirty = false;
    if (tab.view) IDE.editor.restoreViewState(tab.view);
    IDE.path = path;
    el('path').value = path;
    storageSet(KEY_PATH, path);
    renderTabs();
    renderBreakpoints();
    renderCurrentLine();
    IDE.editor.focus();
    return true;
  }

  function renderTabs() {
    var box = el('tabs');
    if (!box) return;
    box.textContent = '';
    IDE.tabs.forEach(function (tab) {
      var item = document.createElement('div');
      item.className = 'tab' + (tab.path === IDE.path ? ' active' : '');
      item.title = tab.path;
      var name = document.createElement('span');
      name.textContent = basename(tab.path);
      item.appendChild(name);
      if (tab.dirty) {
        var dot = document.createElement('span');
        dot.className = 'dirty';
        dot.textContent = '\u25cf';
        item.appendChild(dot);
      }
      var close = document.createElement('button');
      close.className = 'close';
      close.textContent = '\u00d7';
      close.title = 'Close';
      close.onclick = function (e) { e.stopPropagation(); closeTab(tab.path); };
      item.appendChild(close);
      item.onclick = function () { activateTab(tab.path); };
      box.appendChild(item);
    });
  }

  // ----------------------------------------------------------- breakpoints

  function renderBreakpoints() {
    var tab = activeTab();
    if (!IDE.editor || !IDE.monaco || !tab) return;
    var decos = [];
    tab.bps.forEach(function (line) {
      decos.push({
        range: new IDE.monaco.Range(line, 1, line, 1),
        options: { glyphMarginClassName: 'bp-glyph', stickiness: 1 }
      });
    });
    // Model-level decorations survive tab switches and only touch this file.
    tab.bpIds = tab.model.deltaDecorations(tab.bpIds, decos);
  }

  function clearCurrentLine() {
    IDE.tabs.forEach(function (tab) {
      if (tab.curIds.length > 0) {
        tab.curIds = tab.model.deltaDecorations(tab.curIds, []);
      }
    });
    IDE.curLine = 0;
  }

  function applyCurrentLine() {
    var tab = activeTab();
    if (!IDE.editor || !IDE.monaco || !tab || !IDE.curLine) return;
    tab.curIds = tab.model.deltaDecorations(tab.curIds, [{
      range: new IDE.monaco.Range(IDE.curLine, 1, IDE.curLine, 1),
      options: {
        isWholeLine: true,
        className: 'debug-current-line',
        marginClassName: 'current-line-gutter',
        glyphMarginClassName: 'current-arrow'
      }
    }]);
    IDE.editor.revealLineInCenterIfOutsideViewport(IDE.curLine);
  }

  function renderCurrentLine() {
    if (!IDE.curLine) return;
    if (activeTab() && IDE.path === IDE.curFile) applyCurrentLine();
  }

  function setPausedLine(file, line) {
    clearCurrentLine();
    IDE.curFile = file || IDE.path;
    IDE.curLine = line || 0;
    if (IDE.curFile && IDE.curFile === IDE.path) applyCurrentLine();
  }

  function toggleBreakpoint(line) {
    var tab = activeTab();
    if (!tab) return;
    if (tab.bps.has(line)) tab.bps.delete(line);
    else tab.bps.add(line);
    renderBreakpoints();
    if (IDE.active) {
      callFun('bp', tab.path, line, tab.bps.has(line) ? 1 : 0).catch(function () {});
    }
    message((tab.bps.has(line) ? 'Breakpoint ' : 'Removed breakpoint ') + line);
  }

  function toggleBreakpointAtCursor() {
    if (!IDE.editor || !activeTab()) return;
    var pos = IDE.editor.getPosition();
    if (pos) toggleBreakpoint(pos.lineNumber);
  }

  function breakpointsText() {
    var out = '';
    IDE.tabs.forEach(function (tab) {
      tab.bps.forEach(function (line) { out += tab.path + '\t' + line + '\n'; });
    });
    return out;
  }

  // --------------------------------------------------------------- console

  function renderStack(frames) {
    var box = el('stack');
    box.textContent = '';
    if (!frames || frames.length === 0) {
      var none = document.createElement('div');
      none.className = 'muted';
      none.textContent = 'no frames';
      box.appendChild(none);
      return;
    }
    frames.forEach(function (f, i) {
      var row = document.createElement('div');
      row.className = 'frame';
      var name = f.name || (i === 0 ? '(current)' : '(top level)');
      var text = document.createElement('span');
      text.textContent = name;
      var where = document.createElement('span');
      where.className = 'where';
      where.textContent = basename(f.file || '') + (f.line ? ':' + f.line : '');
      row.appendChild(text);
      row.appendChild(where);
      row.title = (f.file || '') + ':' + (f.line || 0);
      row.onclick = function () {
        if (!f.line) return;
        openLocation(f.file, f.line);
      };
      box.appendChild(row);
    });
  }

  function handleEvent(ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case 'started':
        if (ev.file) {
          if (IDE.path !== ev.file) {
            if (IDE.tabByPath.has(ev.file)) activateTab(ev.file);
            else openPath(ev.file, { silent: true });
          }
          el('path').value = ev.file;
          renderBreakpoints();
        }
        appendOutput('[started ' + basename(ev.file || '') + ':' + ev.line + ', breakpoints=' + ev.breakpoints + ']\n');
        setState('running');
        break;
      case 'paused':
        setState('paused');
        renderStack(ev.stack || []);
        setPausedLine(ev.file, ev.line);
        el('location').textContent = basename(ev.file || '') + ':' + ev.line;
        if (ev.file && ev.file !== IDE.path) {
          openLocation(ev.file, ev.line);
        } else if (ev.line) {
          applyCurrentLine();
        }
        break;
      case 'resumed':
        setState('running');
        clearCurrentLine();
        break;
      case 'output':
        appendOutput(ev.text || '');
        break;
      case 'eval':
        if (!IDE.pendingEval || ev.id === IDE.pendingEval) {
          el('evalout').textContent = ev.value === undefined ? '' : String(ev.value);
          el('evalout').classList.remove('muted');
        }
        break;
      case 'done':
        setState('done');
        clearCurrentLine();
        appendOutput('\n[done]\n');
        break;
      case 'stopped':
        setState('stopped');
        clearCurrentLine();
        appendOutput('\n[stopped]\n');
        break;
      case 'error':
        setState('error');
        clearCurrentLine();
        appendOutput('\n[error] ' + (ev.message || '') + '\n');
        break;
      default:
        break;
    }
  }

  function handleEvents(raw) {
    if (!raw) return;
    String(raw).split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) return;
      try { handleEvent(JSON.parse(line)); }
      catch (e) { appendOutput('[bad event] ' + line + '\n'); }
    });
  }

  function poll() {
    if (IDE.polling) return;
    IDE.polling = true;
    callFun('poll').then(function (raw) {
      handleEvents(raw);
      return callFun('state');
    }).then(function (st) {
      if (st && (st !== IDE.state || st === 'paused')) setState(st);
    }).catch(function () {
      el('bridge').textContent = 'bridge: offline';
    }).then(function () {
      IDE.polling = false;
    });
  }

  // ---------------------------------------------------------------- files

  function openPath(path, opts) {
    opts = opts || {};
    if (!path) return Promise.reject(new Error('empty path'));
    var existing = IDE.tabByPath.get(path);
    if (existing && !opts.reload) {
      if (!opts.silent) activateTab(path);
      return Promise.resolve(path);
    }
    return callFun('read', path).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.err) || 'cannot read ' + path);
      var canonical = r.path || path;
      var tab = IDE.tabByPath.get(canonical) || existing;
      if (tab) {
        rekeyTab(tab, canonical);
        if (!tab.dirty) {
          if (tab.model.getValue() !== r.text) {
            IDE.suppressDirty = true;
            tab.model.setValue(r.text);
            IDE.suppressDirty = false;
          }
          tab.dirty = false;
          persistTab(tab);
        }
      } else {
        tab = newTab(canonical, r.text);
      }
      if (!opts.silent) activateTab(tab.path);
      return tab.path;
    });
  }

  function openLocation(path, line) {
    if (!path) return;
    var tab = IDE.tabByPath.get(path);
    if (tab) {
      activateTab(path);
      IDE.editor.setPosition({ lineNumber: line, column: 1 });
      IDE.editor.revealLineInCenter(line);
      IDE.editor.focus();
      return;
    }
    openPath(path, { silent: true }).then(function (canonical) {
      activateTab(canonical);
      IDE.editor.setPosition({ lineNumber: line, column: 1 });
      IDE.editor.revealLineInCenter(line);
      IDE.editor.focus();
    }).catch(function (e) {
      message('Cannot open ' + path + ': ' + e.message);
    });
  }

  function saveTab(tab) {
    if (!tab) return Promise.resolve(false);
    return callFun('write', tab.path, tab.model.getValue()).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.err) || 'write failed');
      tab.dirty = false;
      if (r.path && r.path !== tab.path) rekeyTab(tab, r.path);
      persistTab(tab);
      renderTabs();
      return true;
    });
  }

  function saveAll() {
    var dirty = IDE.tabs.filter(function (t) { return t.dirty; });
    if (dirty.length === 0) return Promise.resolve(0);
    return Promise.all(dirty.map(function (t) {
      return saveTab(t).catch(function (e) {
        message('Save failed for ' + basename(t.path) + ': ' + e.message);
        return false;
      });
    })).then(function (xs) {
      return xs.filter(Boolean).length;
    });
  }

  function saveActive() {
    var tab = activeTab();
    if (!tab) return;
    saveTab(tab).then(function () { message('saved ' + basename(tab.path)); })
      .catch(function (e) { message('save failed: ' + e.message); });
  }

  function loadDir(dir) {
    callFun('list', dir || '.').then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.err) || 'cannot list ' + dir);
      IDE.dir = r.path;
      storageSet(KEY_DIR, IDE.dir);
      renderFiles(r.path, r.dirs || [], r.files || []);
    }).catch(function (e) {
      el('filelist').textContent = e.message;
    });
  }

  function renderFiles(dir, dirs, files) {
    var box = el('filelist');
    box.textContent = '';
    el('dir').textContent = dir;
    el('dir').title = dir;

    function entry(name, isDir) {
      var row = document.createElement('div');
      row.className = 'entry' + (isDir ? ' dir' : '');
      row.textContent = (isDir ? '\u25b8 ' : '  ') + name;
      row.title = name;
      row.onclick = function () {
        if (isDir) loadDir(joinPath(dir, name));
        else openPath(joinPath(dir, name)).catch(function (e) { message(e.message); });
      };
      box.appendChild(row);
    }

    // Hidden entries are filtered by the host; keep a parent entry so a
    // project can be browsed without typing paths.
    var parent = dir.replace(/[\\/]+$/, '');
    var up = parent.replace(/[\\/][^\\/]*$/, '');
    if (up && up !== parent && up !== dir) entry('..', true);
    dirs.forEach(function (name) { entry(name, true); });
    files.forEach(function (name) { entry(name, false); });
    if (dirs.length === 0 && files.length === 0) {
      var none = document.createElement('div');
      none.className = 'muted';
      none.textContent = 'empty';
      box.appendChild(none);
    }
  }

  // ------------------------------------------------------------------ run

  function run() {
    if (IDE.active) { message('Stop the current session first'); return; }
    var tab = activeTab();
    if (!tab && !IDE.editor) return;
    if (!tab) {
      message('Open a file first');
      return;
    }
    // The tab path is canonical; the text field is only for opening files.
    var path = tab.path;
    if (!path) { message('Set a file path first'); return; }

    clearOutput();
    clearCurrentLine();
    renderStack([]);
    el('evalout').textContent = 'paused only';
    el('evalout').classList.add('muted');
    setState('running');
    IDE.active = true;

    // `use` reads sibling files from disk, so flush dirty buffers before the
    // worker parses. The main buffer is also passed by value below.
    saveAll().then(function (saved) {
      if (saved > 0) message('saved ' + saved + ' file(s) before run');
      storageSet(KEY_PATH, path);
      var source = tab.model.getValue();
      return callFun('start', path, source, breakpointsText());
    }).then(function (r) {
      if (!r || r.ok === false) {
        IDE.active = false;
        setState('error');
        appendOutput('[start failed] ' + ((r && r.err) || 'unknown error') + '\n');
      }
    }).catch(function (e) {
      IDE.active = false;
      setState('error');
      appendOutput('[start failed] ' + e.message + '\n');
    });
  }

  function command(cmd) {
    callFun('cmd', cmd).catch(function (e) {
      message('command failed: ' + e.message);
    });
  }

  function stop() {
    if (!IDE.active) return;
    command('stop');
    message('stopping...');
  }

  function runOrContinue() {
    if (IDE.state === 'paused') command('continue');
    else run();
  }

  function evaluate() {
    var text = (el('evalinput').value || '').trim();
    if (!text || IDE.state !== 'paused') return;
    IDE.evalSeq += 1;
    IDE.pendingEval = 'e' + IDE.evalSeq;
    el('evalout').textContent = '...';
    el('evalout').classList.remove('muted');
    command('eval\t' + IDE.pendingEval + '\t' + text);
  }

  // ------------------------------------------------------------- chrome UI

  function openFile() { el('file').click(); }

  function onFile(input) {
    var f = input.files && input.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var tab = IDE.tabByPath.get(f.name) || newTab(f.name, String(reader.result));
      IDE.suppressDirty = true;
      tab.model.setValue(String(reader.result));
      IDE.suppressDirty = false;
      tab.dirty = true;
      activateTab(tab.path);
      renderTabs();
      message('opened ' + f.name + ' (save to write it to the project)');
    };
    reader.readAsText(f);
    input.value = '';
  }

  function applyTheme(theme) {
    document.body.classList.toggle('light', theme === 'light');
    if (IDE.monaco) {
      IDE.monaco.editor.setTheme(theme === 'light' ? 'fun-light' : 'fun-dark');
    }
    storageSet(KEY_THEME, theme);
  }

  function bindUI() {
    bindSplitters();
    el('run').onclick = runOrContinue;
    el('stop').onclick = stop;
    el('into').onclick = function () { command('into'); };
    el('over').onclick = function () { command('over'); };
    el('out').onclick = function () { command('out'); };
    el('evalbtn').onclick = evaluate;
    el('evalinput').onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); evaluate(); }
    };
    el('open').onclick = openFile;
    el('save').onclick = saveActive;
    el('clearout').onclick = clearOutput;
    el('file').onchange = function () { onFile(this); };
    el('theme').onclick = function () {
      applyTheme(document.body.classList.contains('light') ? 'dark' : 'light');
    };
    el('path').onkeydown = function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        openPath(this.value.trim()).catch(function (err) { message(err.message); });
      }
    };
    el('keys').onchange = function () {
      applyKeymap(this.value);
      message('debug keys: ' + this.options[this.selectedIndex].text);
    };

    document.addEventListener('keydown', function (e) {
      var combo = comboOf(e);
      var keys = currentKeys();
      if (combo === keys.run) {
        e.preventDefault();
        runOrContinue();
      } else if (combo === keys.stop) {
        e.preventDefault();
        stop();
      } else if (combo === keys.into) {
        e.preventDefault();
        if (IDE.state === 'paused') command('into');
      } else if (combo === keys.over) {
        e.preventDefault();
        if (IDE.state === 'paused') command('over');
      } else if (combo === keys.out) {
        e.preventDefault();
        if (IDE.state === 'paused') command('out');
      } else if (combo === keys.bp) {
        e.preventDefault();
        toggleBreakpointAtCursor();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.shiftKey) {
        e.preventDefault(); saveActive();
      }
    });

    setInterval(poll, 100);
    poll();
  }

  function restoreSession() {
    var wanted = [];
    try {
      var raw = storageGet(KEY_TABS);
      if (raw) wanted = JSON.parse(raw) || [];
    } catch (e) {}
    var active = storageGet(KEY_PATH) || IDE.bootPath;
    if (active && wanted.indexOf(active) < 0) wanted.unshift(active);

    function restored(path, text) {
      var tab = IDE.tabByPath.get(path);
      if (!tab) return;
      var stored = storageGet(textKey(path));
      var dirty = storageGet(dirtyKey(path)) === '1';
      var cached = dirty && stored !== null ? stored : text;
      if (tab.model.getValue() !== cached) {
        IDE.suppressDirty = true;
        tab.model.setValue(cached);
        IDE.suppressDirty = false;
      }
      tab.dirty = dirty;
      persistTab(tab);
    }

    function openOne(path, done) {
      var existing = IDE.tabByPath.get(path);
      if (existing && existing.dirty) { done(); return; }
      callFun('read', path).then(function (r) {
        if (!r || r.ok === false) throw new Error((r && r.err) || 'cannot read');
        var canonical = r.path || path;
        var tab = IDE.tabByPath.get(path);
        if (!tab) tab = newTab(canonical, r.text);
        else if (canonical !== path) rekeyTab(tab, canonical);
        restored(tab.path, r.text);
        done();
      }).catch(function () {
        var stored = storageGet(textKey(path));
        var tab = IDE.tabByPath.get(path);
        if (!tab && stored !== null) tab = newTab(path, stored);
        if (tab) restored(path, tab.model.getValue());
        done();
      });
    }

    // Restore the active buffer first, then the rest of the tab set.
    openOne(active, function () {
      if (IDE.tabByPath.has(active)) activateTab(active);
      else if (IDE.tabs.length > 0) activateTab(IDE.tabs[0].path);
      var rest = wanted.filter(function (p) {
        return p !== active && !IDE.tabByPath.has(p);
      });
      rest.forEach(function (p) { openOne(p, function () {}); });
    });

    loadDir(storageGet(KEY_DIR) || '.');
  }

  function initEditor(monaco) {
    IDE.monaco = monaco;
    global.monaco = monaco;
    global.MonacoLanguages.register(monaco);

    var saved = storageGet(KEY_CONTENT);
    var theme = storageGet(KEY_THEME) === 'light' ? 'light' : 'dark';
    IDE.bootPath = storageGet(KEY_PATH) || el('path').value || 'src/ide2/demo.fun';
    el('path').value = IDE.bootPath;

    IDE.editor = monaco.editor.create(el('editor'), {
      value: saved !== null ? saved : DEFAULT_SOURCE,
      language: 'fun',
      theme: theme === 'light' ? 'fun-light' : 'fun-dark',
      automaticLayout: true,
      fontSize: 14,
      tabSize: 2,
      insertSpaces: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      padding: { top: 12, bottom: 12 },
      wordWrap: 'off',
      glyphMargin: true,
      lineNumbersMinChars: 3,
      fixedOverflowWidgets: true
    });

    // The boot buffer owns the initial Monaco model; openPath() adopts it when
    // the host returns the file, so the model is not leaked or recreated.
    var boot = newTab(IDE.bootPath, IDE.editor.getValue(), IDE.editor.getModel());
    IDE.path = boot.path;

    applyTheme(theme);
    renderTabs();
    renderBreakpoints();

    IDE.editor.onDidChangeCursorPosition(function (e) {
      el('location').textContent = 'Ln ' + e.position.lineNumber + ', Col ' + e.position.column;
    });
    IDE.editor.onMouseDown(function (e) {
      var t = monaco.editor.MouseTargetType;
      if (e.target.type === t.GUTTER_GLYPH_MARGIN) {
        toggleBreakpoint(e.target.position.lineNumber);
      }
    });
    IDE.editor.focus();

    setState('idle');
    bindUI();
    applyKeymap(storageGet(KEY_KEYMAP) || 'vscode');
    el('bridge').textContent = 'bridge: connected';

    // Small automation hook: useful for headless smoke tests and for poking
    // at the session from the browser console.
    IDE.toggleBreakpoint = toggleBreakpoint;
    IDE.run = run;
    IDE.stop = stop;
    IDE.command = command;
    IDE.openPath = openPath;
    IDE.activateTab = activateTab;
    IDE.saveAll = saveAll;
    global.FunIDE = IDE;

    restoreSession();
  }

  function start() {
    if (!global.MonacoLanguages) {
      el('bridge').textContent = 'grammar script missing';
      return;
    }
    restoreLayout();
    require.config({ paths: { vs: '/vendor/monaco/vs' } });
    require(['vs/editor/editor.main'], function () {
      initEditor(monaco);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window);
