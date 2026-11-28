// Fun IDE2 host: external browser.
//
// Run from the funide repository root with the IDE build:
//
//   ../fun/fun/funcmd-ide2 src/ide2/app.fun
//
// The page is served by fun-ui's Ui2Proxy. For a native GTK/WebKit window
// instead of a browser, use app-desktop.fun. The debugged script runs on a
// shared-nothing worker thread; ide-dispatcher.fun forwards the short command
// and event strings between the WebSocket dispatcher and the worker handle.

use '../../../fun-ui/fun/lib/lib-ui2-proxy.fun';
use 'ide-dispatcher.fun';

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
