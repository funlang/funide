// Fun IDE2 host.
//
// Run from the funide repository root with the IDE build:
//
//   ../fun/fun/funcmd-ide2 src/ide2/app.fun
//
// The page is served by fun-ui's Ui2Proxy. The debugged script runs on a
// shared-nothing worker thread; this file only forwards short command and
// event strings between the WebSocket dispatcher and the worker handle.

use '../../../fun-ui/fun/lib/lib-ui2-proxy.fun';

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

var proxy = Ui2Proxy();
proxy.port = 0;
proxy.jsDir = '../fun-ui/js';
proxy.wwwDir = 'src/ide2/www';
proxy.page = 'src/ide2/www/index.html';
proxy.dispatcher = IdeDispatcher();
proxy.autoOpen = true;
proxy.Start();
?. 'Fun IDE2: ' & proxy.Url();
proxy.Run();
