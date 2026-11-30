// Fun IDE2 debug dispatcher.
//
// Shared by the browser host (app.fun) and the native GTK/WebKit host
// (app-desktop.fun). The host forwards short jCAL calls here; the debugged
// script runs on a shared-nothing worker thread, so this file only passes
// strings between the page and the worker handle.

use '../../../fun-ui/fun/lib/lib-fd-dispatcher.fun';
use '../../../fun/fun/lib/fs.fun';
use '../../../fun/fun/lib/lib-host.fun';

var gWorker = nil;
var gPath = '';

fun isTerminal(st)
  result = (st = 'done') or (st = 'error') or (st = 'stopped');
end fun;

fun argAt(args, i, fallback)
  if args.@count() > i then
    result = '' & args[i];
  else
    result = fallback;
  end if;
end fun;

class IdeDispatcher = FdDispatcher()
  fun fd_info(args)
    result = new [service: 'fun-ide2', status: 'connected', version: '0.1'];
  end fun;

  // Project files. The page is served from localhost, so the host can read
  // and write the working tree: that is what makes `use` see editor buffers
  // and what gives the page canonical paths for breakpoints.
  fun fd_read(args)
    var path = argAt(args, 0, '');
    if path = '' then
      result = new [ok: false, err: 'path is empty'];
      return;
    end if;
    try
      var full = HostFullPath(path);
      result = new [ok: true, path: full, text: full.load()];
    except
      result = new [ok: false, err: '' & @];
    end try;
  end fun;

  fun fd_write(args)
    var path = argAt(args, 0, '');
    var text = argAt(args, 1, '');
    if path = '' then
      result = new [ok: false, err: 'path is empty'];
      return;
    end if;
    try
      var full = HostFullPath(path);
      // 10056 = UTF-8 without a BOM, the encoding the parser expects.
      full.save(text, 10056, false);
      result = new [ok: true, path: full];
    except
      result = new [ok: false, err: '' & @];
    end try;
  end fun;

  fun fd_mkdir(args)
    var path = argAt(args, 0, '');
    if path = '' then
      result = new [ok: false, err: 'path is empty'];
      return;
    end if;
    try
      var full = HostFullPath(path);
      fs.mkdirAll(full);
      result = new [ok: true, path: full];
    except
      result = new [ok: false, err: '' & @];
    end try;
  end fun;

  fun fd_list(args)
    var path = argAt(args, 0, '.');
    if path = '' then path = '.'; end if;
    try
      var full = HostFullPath(path);
      var dirs = new [];
      var files = new [];
      for name in fs.list(full) do
        if name <> '' and name[0] <> '.' then
          var child = PathJoin([full, name]);
          if fs.isDir(child) then
            dirs.@add(name);
          else
            files.@add(name);
          end if;
        end if;
      end do;
      result = new [ok: true, path: full, dirs: dirs, files: files];
    except
      result = new [ok: false, err: '' & @];
    end try;
  end fun;

  fun fd_state(args)
    if gWorker = nil then
      result = 'idle';
    else
      result = gWorker.dbgState();
    end if;
  end fun;

  fun fd_poll(args)
    if gWorker = nil then
      result = '';
    else
      result = gWorker.dbgPoll();
    end if;
  end fun;

  fun fd_start(args)
    // A reloaded page can find a stale paused session from the previous
    // connection. Stop it before starting the new one; the CWorker
    // destructor joins the stopped thread.
    if gWorker <> nil then
      if not isTerminal(gWorker.dbgState()) then
        gWorker.dbgCmd('stop');
      end if;
      gWorker = nil;
    end if;

    var path = argAt(args, 0, 'src/ide2/demo.fun');
    var source = argAt(args, 1, '');
    var bps = argAt(args, 2, '');
    if source = '' then
      result = new [ok: false, err: 'source is empty'];
      return;
    end if;

    // One canonical spelling for the module, breakpoints and the page.
    try
      path = HostFullPath(path);
    except
    end try;
    gPath = path;
    gWorker = 'Worker'.debug(source, path, '', '', bps);
    result = new [ok: true, path: path, state: gWorker.dbgState()];
  end fun;

  fun fd_cmd(args)
    if gWorker = nil then
      result = false;
      return;
    end if;
    var cmd = argAt(args, 0, '');
    if cmd = '' then
      result = false;
      return;
    end if;
    result = gWorker.dbgCmd(cmd);
  end fun;

  fun fd_bp(args)
    if gWorker = nil then
      result = false;
      return;
    end if;
    var path = argAt(args, 0, '');
    var line = argAt(args, 1, '0');
    var on = 1;
    if args.@count() > 2 and (args[2] = 0 or args[2] = false) then
      on = 0;
    end if;
    result = gWorker.dbgCmd('bp' & 9.toChar() & path & 9.toChar() & line & 9.toChar() & on);
  end fun;

  fun fd_reset(args)
    if gWorker <> nil then
      if not isTerminal(gWorker.dbgState()) then
        gWorker.dbgCmd('stop');
      end if;
      gWorker = nil;
    end if;
    result = true;
  end fun;
end class;
