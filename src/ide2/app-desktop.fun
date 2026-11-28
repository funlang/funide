// Fun IDE2 host: native GTK3 + WebKit2GTK window (Ui2Form on Unix).
//
// Run from the funide repository root with the IDE build:
//
//   ../fun/fun/funcmd-ide2 src/ide2/app-desktop.fun
//
// This serves the same page as app.fun, but shows it in the native window
// instead of an external browser. It needs libui2webkitgtk.so from fun-ui's
// src/prj/lib.webkitgtk/build.sh (or the prebuilt release asset).

use '../../../fun-ui/fun/lib/lib-ui2-unx.fun';
use 'ide-dispatcher.fun';

var form = Ui2Form();
form.port = 7802;                          // fixed, so the window URL is stable
form.jsDir = '../fun-ui/js';               // fd.js and fun-bridge-ws.js
form.wwwDir = 'src/ide2/www';
form.page = 'src/ide2/www/index.html';
form.dispatcher = IdeDispatcher();
form.hostLib = '../fun-ui/src/prj/lib.webkitgtk/libui2webkitgtk.so';
form.requireWebview = true;                // fail loudly instead of a browser
form.SetTitle('Fun IDE2');
form.SetSize(1280, 800);

var port = form.Start();
?. 'Fun IDE2 (gtk/webkit): ' & form.Url() & ' native=' & form.Native();
if form.Native() then
  form.Run();
else
  raise 'native webview host failed: ' & form.lastError;
end if;
