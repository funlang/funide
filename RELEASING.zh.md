# 发布 funide

维护者发版检查清单。

[English](RELEASING.md) - **简体中文**（本文件）

## 1. 准备

- 确认 `.github/workflows/ci.yml` 在 `main` 上两个 job 全部通过：
  `linux-ide2` 和 `static`。
- 检查 [`src/ide2/fun-ref.txt`](src/ide2/fun-ref.txt) 中固定的 Fun 版本。
  它决定 IDE2 编译和测试所依据的解释器。当 Fun 发布包含 IDE2 构建模式的
  版本（`src/prj/fun/make-linux-x86_64-ide2.sh`）时更新它，优先写新的
  `v*` tag，而不是原始提交 SHA。
- 如果本次发布改动了 Win32 IDE，先手工构建 `funide.exe`（见第 4 节），
  等 tag 发布后再附加。
- 可选：更新 `README.md` 和 `README.zh.md` 中的版本号。
- 把这些文件提交为 `release: funide X.Y.Z`。

## 2. 打带摘要的注解 tag，不要打空 tag

发布页没有描述时，GitHub 会把 tag 的注解当作 release 正文显示。只写标题的
tag 或轻量 tag 会让发布页一片空白。

每个 release tag 都必须是**注解 tag**，格式如下：

```text
funide X.Y.Z

<一句话概括本版主题>

Highlights since v<上一版>:

- <2-6 条面向用户的改动摘要，按主题合并>

Full list: git log v<上一版>..vX.Y.Z.
```

把说明写到文件里再打 tag，保留空行和换行：

```bash
git tag -a -F /tmp/vX.Y.Z.txt vX.Y.Z
git push origin main
git push origin vX.Y.Z
```

- tag 必须打在 release 提交上，不要打在其后的提交。
- 单独推送 tag；`git push --tags` 会把无关或过期的 tag 一起推上去。
- 发布前检查：`git tag -n99 -l vX.Y.Z`。
- 修订版说明可以短，但要写清修了什么问题、用户能看到什么变化。

## 3. 发布

- 推送 tag 会触发 `release` workflow，用 tag 注解自动创建 GitHub release
  （标题为 `<tag> released`），并在末尾追加固定的 Windows `fun.zip` 下载
  链接。正文就是注解，追加的只有这一段。
- 注意该 run 的结果。如果仓库没有给 `GITHUB_TOKEN` 创建 release 的权限
  （Settings > Actions > General > Workflow permissions），先授予读写权限，
  或者手工用同样的摘要创建。
- 某个 tag 的 release 没有创建成功时，手动运行 `release` workflow 并填入
  该 tag 名即可补建。
- `assets` workflow 每次运行结束都会按 tag 注解加
  `.github/release-footer.md` 重写 release 正文。因此补发附件时新增的平台
  会自动出现在说明里，不需要移动 tag。也可以在本地用
  `sh .github/scripts/release-notes.sh <tag>` 检查正文。

同一次运行还会编译 `funcmd-ide2` 并附加到 release（`assets.yml`）：

| 附件 | 平台 |
| ---- | ---- |
| `funcmd-ide2-linux-x86_64` | Linux x86_64（glibc 2.17 基线） |
| `funcmd-ide2-linux-x86_64.sha256` | 校验和 |
| `funcmd-ide2-linux-arm64` | Linux arm64/aarch64（glibc 2.28 基线） |
| `funcmd-ide2-linux-arm64.sha256` | 校验和 |
| `funcmd-ide2-macos-arm64` | Apple Silicon（macOS 11+） |
| `funcmd-ide2-macos-x86_64` | Intel Mac（macOS 11+） |
| `funcmd-ide2-macos-*.sha256` | 校验和 |

Fun 自己的发版不包含这个二进制。构建使用 tag 中
`src/ide2/fun-ref.txt` 固定的 Fun 版本，保证 IDE2 与随附的调试器一致。
把它放进 Fun 发行目录的 `fun/funcmd-ide2`（与 `fun/lib` 同级；下载后先
`chmod +x`，release 下载不会保留可执行位），然后：

```sh
FUNCMD=/path/to/fun/fun/funcmd-ide2 src/ide2/run.sh
```

Fun 只在 Linux 的 `make-linux-x86_64-ide2.sh` 中提供专用 `FUN_IDE2` 入口。
脚本名是历史遗留，实际只传 `-Tlinux`，按构建机架构出包。x86_64 附件在
manylinux2014（CentOS 7，glibc 2.17）中构建，arm64 附件在
manylinux_2_28_aarch64（glibc 2.28）中构建，因此也能运行在麒麟 V10、
UOS 20 等较老的发行版上。macOS 附件由 setup action 在原生 arm64 与 Intel
runner 上构建（`FUN_THREADS=1 make-macos.sh -dIDE2`）。

浏览器宿主（`app.fun`）只需要这个附件；原生窗口（`app-desktop.fun`）还需要
对应 fun-ui release 中的宿主库（Linux 为 `libui2webkitgtk-linux-x86_64.so`
或 `libui2webkitgtk-linux-arm64.so`，macOS 为
`libui2wkwebview-macos-universal.dylib`）。不要在 funide 里重复
附加这些文件，它们由 fun-ui 维护。`src/ide2/fetch-host.sh` 会下载对应平台
的库并校验校验和。fun-ui 已同时提供 Linux x86_64/arm64 与 macOS 通用宿主库，
三个原生窗口目标都可用。发布页：<https://github.com/funlang/fun-ui/releases>。

用 `GITHUB_TOKEN` 创建的 release 不会触发新的 workflow，所以这一步做成
release 运行内的 job，而不是单独的 workflow。附件缺失时，手动运行
`assets` workflow 并填入 tag，或在 `main` 上改动
`.github/workflows/assets.yml`（会为最新 release 重新发布附件，不需要
移动 tag）。

打开发布页确认说明正常渲染。

## 4. Win32：链接官网 `fun.zip`，不单独附加 exe

旧版 VCL IDE 无法在 GitHub 托管 runner 上构建：它需要 Delphi 2006/2009
以及 SynEdit、VirtualTrees 源码，runner 上都没有。也没有能编译这套 VCL
工程的免费工具链，所以 Win32 二进制仍然由维护者手工构建。

它也不适合单独作为 release 附件：一个可用的 Windows 安装不只是
`funide.exe`，还需要 `fun.exe`、`funu.exe`、`lib/`、示例以及注册文件关联的
`fun-install.bat`。官网已经提供完整包：

<https://www.funlang.org/down/fun.zip>

所以 release workflow 会在每个发布页追加这个链接，而不是再上传一份残缺的
副本。不要把 `funide.exe` 提交进仓库；仓库只放源码。

Win32 IDE 有改动时，在装有 Delphi 工具链的机器上手工构建
（`src\prj\ide\make-2009.bat`），并更新官网的 `fun.zip`。GitHub release
仍然只提供链接。如果以后确实要在发布页镜像 Windows 包，请附加整个 zip，
不要只放 exe。

## 修补已发布的 tag

如果某个 tag 已经推上去但没有摘要：

```bash
git update-ref refs/tags-backup/vX.Y.Z vX.Y.Z
git tag -f -a -F /tmp/vX.Y.Z.txt vX.Y.Z vX.Y.Z^{commit}
git push origin vX.Y.Z --force
```

- 保持提交不变，只更新注解。
- 本地 `refs/tags-backup/*` 保留旧 tag 对象。
- 已经拉取过旧 tag 的人下次 fetch 时可能看到 "tag changed" 提示，代码不会
  变动。

如果 release 已存在但 IDE2 附件缺失或错误：

```bash
gh workflow run assets.yml -f tag=vX.Y.Z
# 对于在 src/ide2/fun-ref.txt 出现之前打的 tag：
gh workflow run assets.yml -f tag=vX.Y.Z -f fun_ref=v9.6.0
```

重跑会以 `--clobber` 覆盖附件；tag 本身不移动。
