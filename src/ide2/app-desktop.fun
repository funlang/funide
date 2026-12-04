// Fun IDE2 host: native WebKit window (Ui2Form on Unix).
//
// Run from the funide repository root with the IDE build:
//
//   ../fun/fun/funcmd-ide2 src/ide2/app-desktop.fun
//
// This serves the same page as app.fun, but shows it in the native window
// instead of an external browser. On Linux it needs libui2webkitgtk.so from
// fun-ui's src/prj/lib.webkitgtk/build.sh; on macOS it needs
// libui2wkwebview.dylib from src/prj/lib.wkwebview/build.sh. Both are also
// prebuilt release assets in fun-ui.

use '../../../fun-ui/fun/lib/lib-ui2-unx.fun';
use 'ide-dispatcher.fun';
use 'lib-os.fun';

var form = Ui2Form();
form.port = 7802;                          // fixed, so the window URL is stable
form.jsDir = '../fun-ui/js';               // fd.js and fun-bridge-ws.js
form.wwwDir = 'src/ide2/www';
form.page = 'src/ide2/www/index.html';
form.dispatcher = IdeDispatcher();
if IsMac() then
  form.hostLib = '../fun-ui/src/prj/lib.wkwebview/libui2wkwebview.dylib';
else
  form.hostLib = '../fun-ui/src/prj/lib.webkitgtk/libui2webkitgtk.so';
end if;
form.requireWebview = true;                // fail loudly instead of a browser
form.SetTitle('Fun IDE2');
form.SetSize(800, 480);                    // compact default for screenshots
form.SetIcon('src/ide2/www/icon.png');     // Fun logo for the window/taskbar

var port = form.Start();
?. 'Fun IDE2 (native webview): ' & form.Url() & ' native=' & form.Native();
if form.Native() then
  form.Run();
else
  raise 'native webview host failed: ' & form.lastError;
end if;
