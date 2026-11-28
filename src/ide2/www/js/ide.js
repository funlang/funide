// Fun IDE2 page controller.
//
// The page only talks to the Fun host through jCAL calls:
//   start(path, source, breakpoints)
//   poll()                 -> newline separated JSON events
//   state()                -> idle/running/paused/done/error/stopped
//   cmd(command)           -> continue/into/over/out/stop/eval<TAB>...
//   bp(path, line, on)
//
// Runtime inspection and expression evaluation happen on the worker thread;
// this file only renders the events.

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

  var KEY_CONTENT = 'fun-ide2:content';
  var KEY_PATH = 'fun-ide2:path';
  var KEY_THEME = 'fun-ide2:theme';

  var IDE = {
    editor: null,
    monaco: null,
    state: 'idle',
    active: false,
    path: '',
    bps: new Map(),          // path -> Set(line)
    bpIds: [],
    curIds: [],
    evalSeq: 0,
    polling: false,
    timer: null
  };

  function el(id) { return document.getElementById(id); }
  function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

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
  }

  function clearOutput() { el('output').textContent = ''; }
  function appendOutput(text) {
    var out = el('output');
    out.textContent += text;
    out.scrollTop = out.scrollHeight;
  }

  function basename(p) {
    var i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i >= 0 ? p.slice(i + 1) : p;
  }

  function currentBps() {
    var set = IDE.bps.get(IDE.path);
    if (!set) { set = new Set(); IDE.bps.set(IDE.path, set); }
    return set;
  }

  function renderBreakpoints() {
    if (!IDE.editor || !IDE.monaco) return;
    var set = IDE.bps.get(IDE.path) || new Set();
    var decos = [];
    set.forEach(function (line) {
      decos.push({
        range: new IDE.monaco.Range(line, 1, line, 1),
        options: { glyphMarginClassName: 'bp-glyph', stickiness: 1 }
      });
    });
    IDE.bpIds = IDE.editor.deltaDecorations(IDE.bpIds, decos);
  }

  function clearCurrentLine() {
    if (!IDE.editor) return;
    IDE.curIds = IDE.editor.deltaDecorations(IDE.curIds, []);
  }

  function setCurrentLine(line) {
    if (!IDE.editor || !IDE.monaco) return;
    IDE.curIds = IDE.editor.deltaDecorations(IDE.curIds, [{
      range: new IDE.monaco.Range(line, 1, line, 1),
      options: {
        isWholeLine: true,
        className: 'current-line',
        glyphMarginClassName: 'current-arrow'
      }
    }]);
    IDE.editor.revealLineInCenterIfOutsideViewport(line);
  }

  function toggleBreakpoint(line) {
    var set = currentBps();
    var on = !set.has(line);
    if (on) set.add(line); else set.delete(line);
    renderBreakpoints();
    if (IDE.active) {
      callFun('bp', IDE.path, line, on ? 1 : 0).catch(function () {});
    }
    message((on ? 'Breakpoint ' : 'Removed breakpoint ') + line);
  }

  function breakpointsText(path) {
    var set = IDE.bps.get(path);
    if (!set || set.size === 0) return '';
    var out = '';
    set.forEach(function (line) { out += path + '\t' + line + '\n'; });
    return out;
  }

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
        if (!IDE.editor || !f.line) return;
        if (f.file && IDE.path && f.file !== IDE.path) {
          message('Only the active file is shown in this prototype');
          return;
        }
        IDE.editor.setPosition({ lineNumber: f.line, column: 1 });
        IDE.editor.revealLineInCenter(f.line);
        IDE.editor.focus();
      };
      box.appendChild(row);
    });
  }

  function handleEvent(ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case 'started':
        if (ev.file) {
          var old = IDE.path;
          if (old !== ev.file) {
            var set = IDE.bps.get(old);
            if (set) IDE.bps.set(ev.file, set);
            IDE.path = ev.file;
            el('path').value = ev.file;
            renderBreakpoints();
          }
        }
        appendOutput('[started ' + basename(ev.file || '') + ':' + ev.line + ', breakpoints=' + ev.breakpoints + ']\n');
        setState('running');
        break;
      case 'paused':
        setState('paused');
        renderStack(ev.stack || []);
        if (ev.line) setCurrentLine(ev.line);
        if (ev.file && ev.file !== IDE.path) {
          message('Paused in ' + basename(ev.file));
        }
        el('location').textContent = basename(ev.file || '') + ':' + ev.line;
        break;
      case 'resumed':
        setState('running');
        clearCurrentLine();
        break;
      case 'output':
        appendOutput(ev.text || '');
        break;
      case 'eval':
        el('evalout').textContent = ev.value === undefined ? '' : String(ev.value);
        el('evalout').classList.remove('muted');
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
      case 'breakpoints':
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
      if (st) {
        if (st !== IDE.state || st === 'paused') setState(st);
      }
    }).catch(function () {
      el('bridge').textContent = 'bridge: offline';
    }).then(function () {
      IDE.polling = false;
    });
  }

  function run() {
    if (IDE.active) { message('Stop the current session first'); return; }
    if (!IDE.editor) return;
    var path = (el('path').value || '').trim() || 'src/ide2/demo.fun';
    IDE.path = path;
    storageSet(KEY_PATH, IDE.path);
    storageSet(KEY_CONTENT, IDE.editor.getValue());
    var source = IDE.editor.getValue();
    var bps = breakpointsText(path);
    clearOutput();
    clearCurrentLine();
    renderStack([]);
    el('evalout').textContent = 'paused only';
    el('evalout').classList.add('muted');
    setState('running');
    IDE.active = true;
    callFun('start', path, source, bps).then(function (r) {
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
    var id = 'e' + IDE.evalSeq;
    el('evalout').textContent = '...';
    el('evalout').classList.remove('muted');
    command('eval\t' + id + '\t' + text);
  }

  function openFile() { el('file').click(); }

  function onFile(input) {
    var f = input.files && input.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      IDE.editor.setValue(String(reader.result));
      IDE.path = f.name;
      el('path').value = IDE.path;
      IDE.bps.set(IDE.path, IDE.bps.get(IDE.path) || new Set());
      renderBreakpoints();
      message('opened ' + f.name);
    };
    reader.readAsText(f);
    input.value = '';
  }

  function saveFile() {
    var path = (el('path').value || 'untitled.fun').trim();
    var blob = new Blob([IDE.editor.getValue()], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = basename(path);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    message('downloaded ' + a.download);
  }

  function applyTheme(theme) {
    document.body.classList.toggle('light', theme === 'light');
    if (IDE.monaco) {
      IDE.monaco.editor.setTheme(theme === 'light' ? 'fun-light' : 'fun-dark');
    }
    storageSet(KEY_THEME, theme);
  }

  function bindUI() {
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
    el('save').onclick = saveFile;
    el('clearout').onclick = clearOutput;
    el('file').onchange = function () { onFile(this); };
    el('theme').onclick = function () {
      applyTheme(document.body.classList.contains('light') ? 'dark' : 'light');
    };
    el('path').onchange = function () {
      IDE.path = (this.value || '').trim();
      storageSet(KEY_PATH, IDE.path);
      renderBreakpoints();
    };

    document.addEventListener('keydown', function (e) {
      if (e.key === 'F5') {
        e.preventDefault();
        if (e.shiftKey) stop();
        else runOrContinue();
      } else if (e.key === 'F10') {
        e.preventDefault(); if (IDE.state === 'paused') command('over');
      } else if (e.key === 'F11') {
        e.preventDefault();
        if (IDE.state === 'paused') command(e.shiftKey ? 'out' : 'into');
      }
    });

    setInterval(poll, 100);
    poll();
  }

  function initEditor(monaco) {
    IDE.monaco = monaco;
    global.monaco = monaco;
    global.MonacoLanguages.register(monaco);

    var saved = storageGet(KEY_CONTENT);
    var theme = storageGet(KEY_THEME) === 'light' ? 'light' : 'dark';
    IDE.path = storageGet(KEY_PATH) || el('path').value || 'src/ide2/demo.fun';
    el('path').value = IDE.path;
    IDE.bps.set(IDE.path, IDE.bps.get(IDE.path) || new Set());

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

    applyTheme(theme);
    renderBreakpoints();

    IDE.editor.onDidChangeCursorPosition(function (e) {
      el('location').textContent = 'Ln ' + e.position.lineNumber + ', Col ' + e.position.column;
    });
    IDE.editor.onDidChangeModelContent(function () {
      clearTimeout(IDE.saveTimer);
      IDE.saveTimer = setTimeout(function () {
        storageSet(KEY_CONTENT, IDE.editor.getValue());
      }, 250);
    });
    IDE.editor.onMouseDown(function (e) {
      var t = monaco.editor.MouseTargetType;
      if (e.target.type === t.GUTTER_GLYPH_MARGIN) {
        toggleBreakpoint(e.target.position.lineNumber);
      }
    });
    IDE.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, saveFile);
    IDE.editor.focus();

    setState('idle');
    bindUI();
    el('bridge').textContent = 'bridge: connected';

    // Small automation hook: useful for headless smoke tests and for poking
    // at the session from the browser console.
    IDE.toggleBreakpoint = toggleBreakpoint;
    IDE.run = run;
    IDE.stop = stop;
    IDE.command = command;
    global.FunIDE = IDE;
  }

  function start() {
    if (!global.MonacoLanguages) {
      el('bridge').textContent = 'grammar script missing';
      return;
    }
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
