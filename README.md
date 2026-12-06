# BootPilot

**BootPilot** 是一款跨平台（Ubuntu Linux + Windows，附带 macOS 模拟预览模式）的**主板 UEFI NVRAM 双系统启动管理与切换工具**，提供原生桌面界面、系统托盘和命令行工具 `bootpilot`。

## 核心设计理念

- **唯一配置源在主板 UEFI NVRAM**：Ubuntu 与 Windows 各自保留独立硬盘和独立 EFI 系统分区（ESP），所有启动项（`BootXXXX`）、默认顺序（`BootOrder`）和一次性切换（`BootNext`）均直接读写主板芯片 NVRAM，不寄生在任何操作系统的引导器中。
- **任意系统可安全删除**：两块盘完全解耦。删掉 Windows 盘，Ubuntu 在关闭 `os-prober` 后 0 秒纯净直进；删掉 Ubuntu 盘，主板自动顺延进入 Windows，均无残留菜单或引导崩溃。
- **双端统一管理**：无论当前处于 Ubuntu 还是 Windows，打开 BootPilot 或使用 `bootpilot` CLI 都能看到并修改同一份主板配置。

## 主要功能

1. **快速切换与默认系统管理**
   - 写入主板 `BootNext` 一键重启进入目标系统（生效一次后自动恢复默认系统）。
   - 拖拽/上下移动调整 `BootOrder` 默认启动顺序、启用/禁用条目、调整固件 Timeout。
   - 一键重启进入主板 BIOS / UEFI 设置界面（`OsIndications` / `systemctl reboot --firmware-setup` / `shutdown /r /fw /t 0`）。
2. **双系统防踩坑体检与优化**
   - **EFI 健康校验**：检查 GPT PARTUUID 与已挂载 ESP 分区 `.efi` 二进制是否存在，识别孤立失效条目。
   - **Ubuntu GRUB 纯净单系统模式**：一键切换 `GRUB_DISABLE_OS_PROBER=true` + `0` 秒隐藏菜单（自动备份 `/etc/default/grub.bootpilot.bak`）。
   - **硬件 RTC 时钟同步**：支持在 Linux（`timedatectl set-local-rtc`）与 Windows（`RealTimeIsUniversal`）统一时钟，告别切换后时间差 8 小时。
   - **Windows 快速启动检测与关闭**：在 Windows 下检测/关闭 `HiberbootEnabled`，防止双系统共享 NTFS 分区被锁定为只读。
3. **NVRAM 备份与恢复**
   - 导出主板启动项（含原始二进制 `EFI_LOAD_OPTION` Base64）为 JSON；支持对比差异、Dry-Run 预演及 BIOS 升级清 CMOS 后的恢复。
4. **安全提权（告别明文密码）**
   - **Linux**：普通读写免提权；写入操作优先 `sudo -n`（支持最小权限 `sudoers`），图形会话降级 `pkexec`。
   - **Windows**：通过 `SeSystemEnvironmentPrivilege` 调用 Win32 `Get/SetFirmwareEnvironmentVariableExW`，支持以管理员计划任务免 UAC 启动托盘。

## 目录结构

```text
BootPilot/
├── crates/
│   ├── bootpilot-core/   # UEFI NVRAM、EFI 二进制解析、GRUB/RTC/FastStartup 核心库
│   └── bootpilot-cli/    # 命令行工具 `bootpilot`
├── src-tauri/            # Tauri v2 桌面端与原生系统托盘 (`bootpilot-app`)
├── ui/                   # React + TypeScript + Tailwind CSS 前端
└── scripts/              # Linux sudoers / 编译脚本 & Windows 计划任务脚本
```

## CLI 常用命令

```bash
bootpilot status                      # 查看当前系统、默认系统、BootNext 与顺序
bootpilot list                        # 列出全部 UEFI 启动项与健康状态
bootpilot next win --reboot           # 一次性写入 BootNext=Windows 并立即重启
bootpilot clear-next                  # 取消待生效的 BootNext
bootpilot default ubuntu              # 将 Ubuntu 设为永久默认启动系统
bootpilot bios --reboot               # 重启进入主板 UEFI/BIOS 设置
bootpilot doctor                      # 全面体检（EFI、GRUB、时钟、Fast Startup、权限）
bootpilot grub pure                   # 开启 Ubuntu GRUB 0 秒纯净单系统模式
bootpilot backup nvram-backup.json    # 导出主板 UEFI 备份
bootpilot restore nvram-backup.json --dry-run
```

所有命令均支持 `--json` 输出。

## 运行与编译

### 1. macOS 本地开发与模拟预览

macOS 下自动启用 `MockBackend`（安全模拟主板 NVRAM，不改动宿主机硬件）：

```bash
npm --prefix ui install
npm --prefix ui run build
cargo test --workspace

# 命令行模拟测试（可配合状态文件跨次保留变更）
BOOTPILOT_MOCK=1 BOOTPILOT_MOCK_STATE=/tmp/bp-mock.json cargo run -p bootpilot-cli -- status
BOOTPILOT_MOCK=1 BOOTPILOT_MOCK_STATE=/tmp/bp-mock.json cargo run -p bootpilot-cli -- next win

# 启动桌面界面预览
cargo run -p bootpilot-app
```

### 2. Ubuntu 24.04 编译与免密配置

```bash
sudo apt-get update && sudo apt-get install -y \
  build-essential pkg-config libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev efibootmgr

./scripts/build-linux.sh
sudo install -m 0755 target/release/bootpilot /usr/local/bin/bootpilot
sudo ./scripts/linux/install-sudoers.sh "$USER"
```

### 3. Windows 编译与免 UAC 托盘

在安装了 Rust MSVC 工具链与 Node.js 的 Windows 环境中：

```powershell
npm --prefix ui ci
npm --prefix ui run build
cargo build --release --workspace
```

如需登录自启免 UAC 弹窗，请以管理员身份运行 `scripts/windows/register-elevated-task.ps1`。
