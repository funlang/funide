---

**Windows IDE:** download
[fun.zip](https://www.funlang.org/down/fun.zip) from funlang.org.
The package contains `funide.exe`, `fun.exe`, `lib/` and the
`fun-install.bat` installer; a bare `funide.exe` is not a complete
install.

**Linux IDE2:** `funcmd-ide2-linux-x86_64` (glibc 2.17 baseline) or
`funcmd-ide2-linux-arm64` (glibc 2.28), with `.sha256` files. Run
`chmod +x` after downloading.

**macOS IDE2:** `funcmd-ide2-macos-arm64` or
`funcmd-ide2-macos-x86_64`, with `.sha256` files. Run `chmod +x`
after downloading.

**Native window host:** the GTK/WebKitGTK or WKWebView library is
owned by fun-ui. Download it from
<https://github.com/funlang/fun-ui/releases>, or run
`src/ide2/fetch-host.sh` in a checkout to fetch and verify the right
asset. fun-ui publishes the Linux host for x86_64 and arm64 and the
universal macOS dylib; the browser host needs only the fun-ui
checkout.
