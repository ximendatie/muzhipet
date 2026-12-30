# 牧之桌宠迭代记录

## v1.6.0 · 睡眠微动作与抬头回应

睡眠时保持闭眼和四爪的位置，胸背随呼吸起伏，偶尔收耳。单击默认轮流播放起身笑脸和趴着抬头。用户也能固定其中一种回应，或单独关闭睡眠微动作。

### 动作来源与播放

- `scripts/build-rest.js` 从仓库已有的 `wake.webm` 提取胸背和耳朵的局部运动，保留 `sleep.png` 的脸、脚掌和尾巴。睡眠以每秒 12 帧循环 13 秒，四次呼吸之间的停顿长短不同，第三次伴有耳部动作。
- 抬头视频缩短了睁眼后等待的时间，结尾接回闭眼睡姿。两段新视频沿用相同的脚底基准。起身笑脸保留原视频，三段视频都没有音轨。
- `src/main.js` 保存回应偏好和微动作开关。渲染进程按需播放，隐藏时暂停。系统开启「减少动态效果」时优先使用静态图。

### 验证与下一步

- `npm test` 检查胸背和耳部轮廓变化、脚底稳定、点击轮换、重复点击、视频缺失和减少动态效果。打包测试另行检查程序坞选择、隐藏暂停及设置保存。指定构建目录时可运行 `node_modules/.bin/electron scripts/test-packaged.js dist/v1.6.0`。
- 待实测长时间播放的 CPU 和能耗，比较微动作开启、关闭和隐藏三种状态。低帧率循环的实际功耗仍需测量。

## v1.5.0 · 减少桌面遮挡

牧之默认趴睡，只有用户主动点击时才起身。此次对照同类项目的公开说明，优先解决常驻桌面时的遮挡和定位问题。继续使用原有睡姿、笑脸和本地视频，无需监听全局键盘或读取其他窗口。

### 同类项目与取舍

- [Deskpet](https://github.com/C6H5Gp/deskpet) 支持整窗穿透，并按指针与窗口中心的距离调节透明度。牧之的睡姿上方留有较大的透明区域，因此沿用逐帧轮廓判断，仅在指针碰到可见身体时淡化。持续穿透由用户开启，默认仍可直接点击。
- [BlueWhitePet](https://github.com/gsx369/BlueWhitePet) 同时提供短暂透明、持续穿透及多屏定位。牧之把临时让开和持续穿透分开，前者只在内存里计时，后者写入设置。两者都可以在程序坞取消，不改置顶偏好。
- [desktop-pet-macos](https://github.com/xiangzi1025/desktop-pet-macos) 提供恢复到屏幕右下角的操作。牧之增加左右下角和按显示器名称选择目标的入口。拖动时用指针所在屏幕确定可用区域，避免旧逻辑在每一步都把窗口限制在原屏幕内。

### 回归检查

- `npm test` 覆盖模拟屏幕和主进程设置、Electron 动画、透明通道、减少动态效果及滚轮事件。窗口定位按工作区计算，缩放以底边中心为锚点，遇到边界时优先留在屏幕内。
- 打包后运行 `node_modules/.bin/electron scripts/test-packaged.js`，检查真实窗口、程序坞、视频加载、10 秒定时和设置落盘。
- 实机复测时，在牧之下方打开可滚动的文档。开启穿透，确认能选中下面的文字、滚动页面，再通过程序坞关闭，确认可重新拖动、单击唤醒。
- 接入不同缩放比例的副屏，分别放在主屏左侧和上方。缓慢跨过交界线、从程序坞切屏、拔除副屏再重启，确认牧之仍能找到且不会误触笑脸。

### 后续候选

优先实测长时间趴睡、隐藏和播放时的 CPU 与能耗，再决定是否调整闲置动画。若继续丰富动作，先比较短暂抬头与现有完整起身的衔接，保留单击触发和减少动态效果的静态回退。

## 历史动画计划

以下步行动画计划早于当前睡姿与笑脸版本。相关素材不随当前版本打包。

| # | Title | Severity | Status |
|---|---|---|---|
| 001 | Replace the stepped gait with a smooth walk cycle | HIGH | DONE |
| 002 | Make desktop movement time-based and continuous | HIGH | DONE |
| 003 | Add a reduced-motion gait fallback | MEDIUM | DONE |

Recommended order: 001, then 002, then 003. Plans 001 and 002 jointly remove
the visible hitch: one fixes pose cadence, the other fixes desktop translation.
Plan 003 depends on the final asset path created by plan 001.
