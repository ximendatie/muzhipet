# 牧之桌宠

使用真实角色照片制作的 macOS 桌面宠物。窗口透明、无边框，可在桌面随机走路或奔跑。

## 功能

- 鼠标左键拖动桌宠，滚轮调整大小
- 在睡着的牧之身上停留约 0.28 秒，牧之会睁眼、抬头看你，再趴下睡觉。移开鼠标再回来可以重新触发
- 点击桌宠触发简单互动和中文对白气泡
- 笑脸待机包含呼吸、眨眼、耳朵和尾巴微动作
- 待机、走路和奔跑动画以约 60fps 播放，窗口移动以 120Hz 采样
- 睡眠、笑脸、走路和奔跑之间使用缓冲与交叉淡化过渡
- 自动随机选择走路或奔跑，并在屏幕内往返移动
- 右键配置宠物大小、自动活动间隔、置顶和退出
- 程序坞菜单支持显示、隐藏、立即走路、立即奔跑和退出
- 自动保存大小、活动间隔和置顶设置

## 本地运行

```bash
npm install
npm start
```

运行 `npm test` 可在隐藏的 Electron 窗口中验证悬停、透明视频解码、播放结束、点击打断和系统「减少动态效果」设置。

## 打包

```bash
npm run dist
```

打包完成后，通用版 DMG、ZIP 和 `.app` 会生成在 `dist/`。应用同时支持 Apple Silicon 和 Intel Mac。
每次发布前先更新 `package.json` 与 `package-lock.json` 中的版本号；功能升级使用次版本号，修复使用补丁版本号。

## 动画素材

### 睡姿唤醒

即梦 Seedance 1.0 Fast 以 `assets/states/sleep-chroma.png` 为首帧生成了绿幕视频 `assets/states/wake-chroma.mp4`。运行时仅使用本地静音透明视频 `wake.webm`（VP9 Alpha，24 fps，约 5 秒），无需联网。开启「减少动态效果」或视频加载失败时保留睡姿图和单击互动。

重新制作透明视频需要 Python 3、NumPy、OpenCV 和带 libvpx 的 FFmpeg。

```bash
python3 scripts/build-wake.py
```

脚本按这条视频的 121 帧逐帧抠绿、去溢色，用光流校正最后 6 帧相对首帧的位置，保留原视频的动作和帧数。更换源视频时，需重新核对脚本中的裁切范围、帧数和 `src/style.css` 中的 `.pet-wake` 对齐参数。

### 坐姿、行走和奔跑

运行时素材位于 `assets/`。奔跑动画可以通过以下命令从保留的绿幕源图重新生成：

```bash
./scripts/build-run-v2.sh
./scripts/build-walk-v2.sh
./scripts/build-idle-v3.sh
```

这些脚本需要 ImageMagick、FFmpeg，以及 Codex imagegen skill 提供的 `remove_chroma_key.py` 抠图工具。
